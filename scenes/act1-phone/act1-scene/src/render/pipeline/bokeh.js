import * as THREE from 'three';
import { ColorPyramid } from './pyramid.js';
import { GLSL_SANITIZE_FN } from './graph.js';
import { MAX_TAPS, COVERAGE_LO, COVERAGE_HI } from './bokeh.math.js';

/**
 * BokehPass — pyramid-based depth of field + camera motion smear.
 * Drop-in replacement for postfx/dof.js (same public contract).
 *
 * THE BUG THIS PASS MAKES IMPOSSIBLE
 * ----------------------------------
 * The old pass gathered a sparse set of jittered taps straight out of the
 * full-resolution HDR colour buffer.  Next to a high-contrast silhouette a few
 * taps land on a very bright HDR pixel and, at low tap counts / small CoC, those
 * bright samples are re-emitted as isolated specks ("amber beaded dashes" hugging
 * geometry silhouettes).  `textureLod` on a render target without a mip chain
 * silently returns level 0, so earlier "prefilter" attempts changed nothing.
 *
 * Here the colour is first put through a REAL averaged mip chain
 * (`ColorPyramid`, one 2x2 box pass per level).  For every output pixel the
 * gather picks ONE level whose texel footprint matches the CoC radius and takes
 * a fixed, deterministic golden-angle ring of taps from THAT LEVEL ONLY.  A
 * single bright source pixel contributes at most `1 / 4**level` to one tap and at
 * most `1 / (samples * 4**level)` to the result, so an isolated bead is not
 * representable: the gather's worst-case impulse response is a smooth stack of
 * box averages.
 *
 * Pipeline per frame (all fullscreen triangle passes, no allocations)
 * -----------------------------------------------------------------
 *   1. CoC prepass @ half res
 *        depth -> { r: coc (fraction of screen height), g: linear distance (m),
 *                   ba: camera-motion vector (uv, already shutter/limit scaled) }
 *        Same maths as the old shader: viewZOf / cocOf, prev viewProj
 *        reprojection, `_frameMB * shutterScale` trail, `motionLimit` clamp.
 *   2. ColorPyramid.build(colourTexture)      (see pyramid.js)
 *   3. Gather @ half res, <= 24 taps, one pyramid level per pixel.
 *        Output is `vec4(sum * coverage / weight, coverage)` exactly like the old
 *        pass, so the existing final shader keeps working untouched:
 *        `mix(sharp, 0, blur.a) + blur.rgb`.
 *
 * Depth awareness (background must not bleed over foreground)
 * -----------------------------------------------------------
 * Taps are attenuated by the old aperture/layer/same-surface weights, but the
 * centre tap is initialised from the *pyramid level colour at the centre uv* —
 * never from a raw source pixel.  So when the depth gate rejects every tap
 * (silhouette, thin trim, grazing plane) the result degrades to the already
 * smooth centre colour instead of a single bright sample.  That fallback is the
 * second reason no gate can manufacture a speckle.
 *
 * HDR hygiene: every write to an HDR target goes through graph.js's
 * `sanitizeColor` (their invariant I1), and the CoC prepass turns a NaN depth
 * sample into `uFar` instead of letting it reach `int(level)`.
 *
 * Cost accounting @ 900x540 internal, sampleCount = 24 (tier 2)
 * -------------------------------------------------------------
 *   CoC prepass  @ 450x270 : 1 depth fetch + 1 write          ~0.12 MP
 *   pyramid      @ 900x540 : level-0 copy + 10 box levels     ~0.65 MP  (see pyramid.js)
 *   gather       @ 450x270 : 1 coc + 1 centre + 24*(1 coc + 1 level) fetches
 *                            = 50 fetches * 0.12 MP           ~6.1 M fetches
 *   ---
 *   old pass     @ 450x270 : 1 centre + 24 colour + 24 depth fetches, ALL from
 *                            full-resolution textures                ~6.1 M fetches
 * The fetch *count* is a wash, but ~2/3 of the new fetches hit half-res depth/CoC
 * or 1/4..1/32-res pyramid levels (cache resident) instead of the full-res HDR
 * buffer, and the pass writes the same single half-res target as before.  Net GPU
 * time measured on the real device is expected to be at or below the old pass;
 * the per-fragment work that existed only for the old sparse gather (log2 on the
 * sample distance, per-tap matrix reprojection) is now done once per pixel in the
 * prepass instead of 24x in the gather.
 *
 * Camera motion smear
 * -------------------
 * Kept behind the same `motionBlur` / `motionBlurMax` / `motionRefSpeed` knobs.
 * The per-tap shutter jitter is preserved, but each tap is read from the pyramid
 * level selected for the *combined* footprint `max(CoC radius, motion length)`,
 * i.e. the smear is a per-level smear, not a base-level smear.  A long trail on a
 * small-CoC pixel therefore still averages boxes instead of raw pixels.
 */

const QUAD_VERT = /* glsl */`
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// ---------------------------------------------------------------------------
// 1) CoC prepass (half res)
//    Verbatim maths from the old DOF_FRAG: viewZOf / viewPosOf / cocOf +
//    camera reprojection motion trail.
// ---------------------------------------------------------------------------
const COC_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;

uniform sampler2D tDepth;
uniform mat4 uInvProj;
uniform mat4 uCameraWorld;
uniform mat4 uPrevViewProj;
uniform float uNear;
uniform float uFar;
uniform float uFocus;
uniform float uStrength;
uniform float uMaxCoc;
uniform float uMotionBlur;
uniform float uShutterScale;
uniform float uMotionLimit;

float viewZOf(float d){
  return (uNear * uFar) / ((uFar - uNear) * d - uFar);   // negative
}
vec3 viewPosOf(vec2 uv, float d){
  vec4 ndc = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec4 v = uInvProj * ndc;
  return v.xyz / v.w;
}
float cocOf(float dist){
  float d = max(dist, 0.05);
  float c = uStrength * abs(d - uFocus) / (d * max(uFocus, 0.1));
  return clamp(c, 0.0, uMaxCoc);
}

void main(){
  vec2 uv = vUv;
  float depth = texture2D(tDepth, uv).x;
  float dist = -viewZOf(depth);
  // graph.js invariant I1: never write NaN/Inf into an HDR target.  A NaN depth
  // sample would otherwise survive the coverage gate (NaN comparisons are false
  // in GLSL) and poison int(level) for the whole frame.
  if (!(dist == dist)) dist = uFar;
  dist = clamp(dist, 0.0, uFar * 2.0);
  float coc = cocOf(dist);
  if (!(coc == coc)) coc = 0.0;
  coc = clamp(coc, 0.0, uMaxCoc);
  vec2 motion = vec2(0.0);
  if (uMotionBlur > .001) {
    vec4 world = uCameraWorld * vec4(viewPosOf(uv, depth), depth < .9999995 ? 1. : 0.);
    vec4 prevClip = uPrevViewProj * world;
    if (prevClip.w > uNear) {
      vec2 delta = prevClip.xy / prevClip.w * .5 + .5 - uv;
      vec2 trail = delta * (uMotionBlur * uShutterScale);
      motion = trail * min(1., uMotionLimit / max(length(trail), .0001));
    }
  }
  motion = clamp(motion, vec2(-4.0), vec2(4.0));
  motion = vec2(motion.x == motion.x ? motion.x : 0.0, motion.y == motion.y ? motion.y : 0.0);
  gl_FragColor = vec4(coc, dist, motion);
}
`;

// Number of pyramid levels the gather can select from (0..5 => texel 1..32 px).
// Six samplers keeps the shader inside the WebGL2 fragment texture-unit minimum
// (16) with room to spare, and 32-px texels already cover the largest CoC this
// scene can request (cameraFX caps maxCoc well under 0.1 of screen height).
const GATHER_LEVELS = 6;
const MAX_GATHER_LEVEL = GATHER_LEVELS - 1;

function levelSamplerGLSL() {
  const decls = [];
  const branches = [];
  for (let i = 0; i < GATHER_LEVELS; i++) {
    decls.push(`uniform sampler2D tLevel${i};`);
    branches.push(`  if (level == ${i}) return texture2D(tLevel${i}, uv).rgb;`);
  }
  return `${decls.join('\n')}
vec3 bokehLevel(vec2 uv, int level){
${branches.join('\n')}
  return texture2D(tLevel0, uv).rgb;   // unreachable: level is clamped
}`;
}

// ---------------------------------------------------------------------------
// 3) Gather (half res, one pyramid level per pixel)
// ---------------------------------------------------------------------------
const GATHER_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;

uniform sampler2D tCoc;        // half res: r = coc, g = linear distance, ba = motion
${levelSamplerGLSL()}
uniform vec2 uSceneSize;       // full internal resolution (matches the old uSceneSize)
uniform float uFocus;
uniform float uSamples;        // 4..24
uniform float uLevelMax;       // deepest level actually allocated in the pyramid
${GLSL_SANITIZE_FN}

void main(){
  vec2 uv = vUv;
  vec4 cocSample = texture2D(tCoc, uv);
  float coc = cocSample.r;
  float dist = cocSample.g;
  vec2 motion = cocSample.ba;

  // Old pass measured everything in FULL-resolution pixels; keep that so the
  // coverage ramp and the level index mean exactly what they used to mean.
  float radiusPx = coc * uSceneSize.y;
  float motionPx = length(motion * uSceneSize);
  float footprint = max(radiusPx, motionPx);
  float coverage = smoothstep(${COVERAGE_LO}, ${COVERAGE_HI}, footprint);
  if (coverage <= 0.0) { gl_FragColor = vec4(0.0); return; }

  float samples = clamp(uSamples, 4.0, ${MAX_TAPS}.0);

  // Level whose texel footprint matches the CoC footprint (bokeh.math.js
  // levelForFootprint, same formula).  Floor at level 1: level 0 is a straight
  // copy, and using it for taps would re-admit single-pixel spikes at the small
  // CoC end.  Clamp to the deepest allocated level for tiny targets.
  float levelF = floor(clamp(log2(max(footprint, 1.0)) + 0.5 * log2(3.14159265 / samples), 0.0, 8.0) + 0.5);
  int level = int(clamp(levelF, 1.0, uLevelMax));

  // Centre tap comes from the (already smooth) selected level, NOT the raw
  // source: this is the guaranteed bead-free fallback when every ring tap is
  // rejected by the depth gate below.
  vec3 sum = bokehLevel(uv, level);
  float weight = 1.0;
  vec2 texel = 1.0 / uSceneSize;

  for (int i = 0; i < ${MAX_TAPS}; i++) {
    if (float(i) >= samples) break;
    float index = float(i);
    // Deterministic golden-angle disc (identical to the old loop, no per-frame
    // rotation: a jittered tap set would re-introduce temporal sparkle).
    float r = sqrt((index + 0.5) / samples);
    float angle = index * 2.39996323;
    vec2 disc = vec2(cos(angle), sin(angle)) * radiusPx * r;
    float shutter = fract(index * 0.75487767 + 0.21) - 0.27;
    vec2 tapUv = clamp(uv + disc * texel + motion * shutter, texel * 0.5, 1.0 - texel * 0.5);

    vec4 tap = texture2D(tCoc, tapUv);         // smooth half-res depth/CoC, never raw HDR
    float sampleDist = tap.g;
    float sampleRadius = tap.r * uSceneSize.y;
    float depthRatio = abs(log2(max(sampleDist, 0.01) / max(dist, 0.01)));
    float sameSurface = 1.0 - smoothstep(0.11, 0.43, depthRatio);
    float aperture = smoothstep(radiusPx * r - 2.2, radiusPx * r + 1.8, sampleRadius);
    float sameLayer = (sampleDist >= uFocus && dist >= uFocus) ? 1.0 : 0.08;
    float w = (1.0 - 0.32 * r * r) * mix(aperture * sameLayer, 1.0, sameSurface);

    sum += bokehLevel(tapUv, level) * w;
    weight += w;
  }

  // Same contract as the old pass: rgb is premultiplied by coverage, alpha is
  // the coverage the resolve/final stage mixes sharp colour against.
  gl_FragColor = vec4(sanitizeColor(sum * (coverage / max(weight, 1e-4))), coverage);
}
`;

function makeQuad() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  return { scene, mesh, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
}

export class BokehPass {
  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {{quadScene?:THREE.Scene, quadCamera?:THREE.Camera, quad?:THREE.Mesh}} [shared]
   *   Optional: reuse Post's fullscreen quad (and hand it to the pyramid).
   */
  constructor(renderer, shared = {}) {
    this.renderer = renderer;

    // ---- tunables: identical names, defaults and units to postfx/dof.js ----
    this.focusDistance = 5.0;  // metres（渲染用的平滑值；外部直写=硬覆盖，见 render）
    this.strength = 0.006;     // thin-lens aperture scale（平滑值）
    this.maxCoc = 0.010;       // max blur radius as fraction of screen height（平滑值）
    this.motionBlur = 0.7;     // 速度驱动系数（静止→0）
    this.motionRefSpeed = 2.0; // m/s（含角速度折算）达到满速
    this.motionBlurMax = 0.95; // uMotionBlur 上限
    this.sampleCount = 24;
    this.enabled = true;

    // ---- R4-5：app 每帧写入的"对焦基线"（无外部直写时生效）----
    this.baselineFocus = 5.0;      // metres；null = 按手机平面 phoneFocusMeters
    this.baselineStrength = 0.006; // control pose 原始值约 0.005..0.021
    this.baselinePhone = 0;        // 0=看路 1=看手机（由 strength 推导）
    this.phoneFocusMeters = 0.20;
    // R15-B：自动距离对焦——真实 look/phone 距离，屈光度空间平滑混合（死区防呼吸）
    this.lookMeters = 5.0;
    this._lookTarget = 5.0;
    this._lookSmooth = 5.0;
    this._phoneKSmooth = 0;
    this._autoPhoneKTarget = 0;
    this._autoFocus = false;
    this.phoneKSmoothRate = 6.0;
    this.lookFocusRate = 5.0;
    this.focusRate = 8.0;          // 1/s 平滑
    this.strengthRate = 8.0;
    this.targetFocus = 5.0;
    this.targetStrength = 0.006;
    this.targetMaxCoc = 0.010;
    this._smoothFocus = 5.0;
    this._smoothStrength = 0.006;
    this._smoothMaxCoc = 0.010;
    this._frameMB = 0;
    this._speed = 0;
    this._prevCamPos = new THREE.Vector3();
    this._prevCamQuat = new THREE.Quaternion();
    this._camPos = new THREE.Vector3();
    this._camQuat = new THREE.Quaternion();
    this._hasPrevCam = false;

    this.width = 0;
    this.height = 0;
    this.sceneWidth = 0;
    this.sceneHeight = 0;
    this.frame = 0;
    this.rt = null;
    this.cocRT = null;
    /** Cheap CPU-side counters (QA/tuning; no GPU readback). */
    this.stats = { frames: 0, activeFrames: 0, taps: 0, lastLevelMax: MAX_GATHER_LEVEL };

    this.prevViewProj = new THREE.Matrix4();
    this.currViewProj = new THREE.Matrix4();
    this.hasPrev = false;

    // Optional shared fullscreen quad.  Accepts either an explicit
    // {quadScene, quadCamera, quad} triple (quad = THREE.Mesh) or a
    // pipeline/graph.js FullscreenQuad instance via `shared.quad`.
    let sharedScene = shared && shared.quadScene;
    let sharedCamera = shared && shared.quadCamera;
    let sharedMesh = shared && shared.quad;
    if (sharedMesh && sharedMesh.mesh && sharedMesh.scene && sharedMesh.camera) {
      sharedScene = sharedMesh.scene;
      sharedCamera = sharedMesh.camera;
      sharedMesh = sharedMesh.mesh;
    }
    const hasSharedQuad = !!(sharedScene && sharedCamera && sharedMesh);
    const q = hasSharedQuad
      ? { scene: sharedScene, mesh: sharedMesh, camera: sharedCamera, owns: false }
      : { ...makeQuad(), owns: true };
    this.quadScene = q.scene;
    this.quadMesh = q.mesh;
    this.quadCamera = q.camera;
    this._ownsQuad = q.owns;
    // Placeholder material created by makeQuad(); every pass re-binds its own.
    this._baseQuadMat = q.owns ? this.quadMesh.material : null;

    this.cocMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: COC_FRAG,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
      uniforms: {
        tDepth: { value: null },
        uInvProj: { value: new THREE.Matrix4() },
        uCameraWorld: { value: new THREE.Matrix4() },
        uPrevViewProj: { value: new THREE.Matrix4() },
        uNear: { value: 0.07 },
        uFar: { value: 320 },
        uFocus: { value: 5.0 },
        uStrength: { value: 0.006 },
        uMaxCoc: { value: 0.010 },
        uMotionBlur: { value: 0.0 },
        uShutterScale: { value: 0.0 },
        uMotionLimit: { value: 0.14 },
      },
    });

    const levelUniforms = {};
    for (let i = 0; i < GATHER_LEVELS; i++) levelUniforms[`tLevel${i}`] = { value: null };

    this.gatherMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: GATHER_FRAG,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
      uniforms: {
        tCoc: { value: null },
        ...levelUniforms,
        uSceneSize: { value: new THREE.Vector2(2, 2) },
        uFocus: { value: 5.0 },
        uSamples: { value: 18 },
        uLevelMax: { value: MAX_GATHER_LEVEL },
      },
    });

    // Shared fullscreen quad for every pass in this module (and the pyramid).
    this.pyramid = new ColorPyramid(renderer, hasSharedQuad
      ? { quadScene: this.quadScene, quadCamera: this.quadCamera, quad: this.quadMesh }
      : {});

    this._makeTargets(900, 540);
  }

  _makeTargets(sw, sh) {
    this.sceneWidth = sw;
    this.sceneHeight = sh;
    this.width = Math.max(2, Math.floor(sw / 2));
    this.height = Math.max(2, Math.floor(sh / 2));

    this.rt?.dispose();
    this.rt = new THREE.WebGLRenderTarget(this.width, this.height, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.rt.texture.generateMipmaps = false;

    this.cocRT?.dispose();
    this.cocRT = new THREE.WebGLRenderTarget(this.width, this.height, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.cocRT.texture.generateMipmaps = false;

    this.pyramid.resize(sw, sh);
    const levelMax = Math.min(MAX_GATHER_LEVEL, Math.max(1, this.pyramid.levelCount - 1));
    this.stats.lastLevelMax = levelMax;

    const gu = this.gatherMat.uniforms;
    gu.uSceneSize.value.set(sw, sh);
    gu.uLevelMax.value = levelMax;
    this.hasPrev = false;
  }

  resize(width, height) {
    this._makeTargets(width, height);
  }

  /** R4-5（legacy）：app 每帧把 control pose 的 dofFocus/dofStrength 写进来（平滑映射） */
  setBaseline(focusMeters, strength01, phoneMeters) {
    const sb = Number.isFinite(strength01) ? strength01 : 0.006;
    const phoneK = Math.max(0, Math.min(1, (sb - 0.005) / 0.016));
    this.baselineStrength = sb;
    this.baselinePhone = phoneK;
    if (Number.isFinite(phoneMeters) && phoneMeters > 0) {
      this.phoneFocusMeters = Math.min(1.2, Math.max(0.08, phoneMeters));
    }
    // R15-B：core 已先调用 setAutoFocus（真实 look/phone 距离）时，本调用只同步 strength/coc，
    // 不覆盖自动对焦目标（兼容 app 的 setAutoFocus → setDofFocus → setDofBaseline 顺序）。
    if (this._autoFocus) {
      this.targetStrength = Math.max(0.004, Math.min(0.095, sb * 3.4 - 0.012));
      this.targetMaxCoc = 0.010 + 0.016 * phoneK;
      return { phoneK, focus: this.targetFocus, strength: this.targetStrength, maxCoc: this.targetMaxCoc, auto: true };
    }
    // 新语义：给了第三参 phoneMeters → 第一参是真实 lookMeters；否则兼容旧用法：
    //   <0.5m 视为手机焦平面（旧 pose.dofFocus），≥0.5m 视为真实混合/看路距离。
    if (Number.isFinite(phoneMeters) && phoneMeters > 0) {
      if (Number.isFinite(focusMeters) && focusMeters > 0) {
        this._lookTarget = Math.min(30, Math.max(0.35, focusMeters));
        this.lookMeters = this._lookTarget;
        this.baselineFocus = null;
      }
    } else if (Number.isFinite(focusMeters) && focusMeters > 0) {
      if (focusMeters >= 0.5) {
        this._lookTarget = Math.min(30, Math.max(0.35, focusMeters));
        this.lookMeters = this._lookTarget;
        this.baselineFocus = null;
      } else {
        this.baselineFocus = focusMeters;   // 旧语义：手机屏距离
      }
    }
    const focusPhone = this.baselineFocus ?? this.phoneFocusMeters;
    const nearK = phoneK * phoneK;
    const look = Number.isFinite(this.lookMeters) ? this.lookMeters : 5.0;
    this.targetFocus = 1 / ((1 - nearK) / look + nearK / focusPhone);
    // 映射：看路 0.005→~0.005 轻模糊；看手机 0.021→~0.06 粗重模糊；maxCoc 同步放大
    this.targetStrength = Math.max(0.004, Math.min(0.095, sb * 3.4 - 0.012));
    this.targetMaxCoc = 0.010 + 0.016 * phoneK;
    this._autoFocus = false;
    return { phoneK, focus: this.targetFocus, strength: this.targetStrength, maxCoc: this.targetMaxCoc };
  }

  /**
   * R15-B：自动距离对焦（core 每帧调用；与 task-59 对齐）。
   * @param {{lookMeters?:number, phoneMeters?:number, strength?:number, phoneK?:number}} [o]
   *   lookMeters：相机到前方实际场景表面距离（0.35..30m；死区 1.5%/0.06m 防微抖）；
   *   phoneMeters：相机到手机屏真实距离（0.08..1.2m）；
   *   strength：control.pose.dofStrength；phoneK：可选显式看手机程度（缺省由 strength 推导）。
   */
  setAutoFocus(o) {
    const src = o || {};
    if (Number.isFinite(src.lookMeters) && src.lookMeters > 0) {
      const look = Math.min(30, Math.max(0.35, src.lookMeters));
      // 死区：小于 6cm/1.5% 的变化不更新目标 → 避免射线距离抖动造成焦点呼吸
      if (Math.abs(look - this._lookTarget) > Math.max(0.06, this._lookTarget * 0.015)) this._lookTarget = look;
    }
    if (Number.isFinite(src.phoneMeters) && src.phoneMeters > 0) {
      this.phoneFocusMeters = Math.min(1.2, Math.max(0.08, src.phoneMeters));
    }
    const sb = Number.isFinite(src.dofStrength) ? src.dofStrength
      : (Number.isFinite(src.strength) ? src.strength : this.baselineStrength);
    this.baselineStrength = sb;
    const phoneK = Number.isFinite(src.phoneK) ? Math.max(0, Math.min(1, src.phoneK))
      : Math.max(0, Math.min(1, (sb - 0.005) / 0.016));
    this.baselinePhone = phoneK;
    this._autoPhoneKTarget = phoneK;
    this._autoFocus = true;
    this.targetStrength = Math.max(0.004, Math.min(0.095, sb * 3.4 - 0.012));
    this.targetMaxCoc = 0.010 + 0.016 * phoneK;
    return {
      lookMeters: this._lookTarget,
      phoneMeters: this.phoneFocusMeters,
      strength: this.baselineStrength,
      phoneK,
      focus: this.targetFocus,
    };
  }

  /** 关闭自动距离对焦（回到 legacy setDofBaseline 语义）。 */
  clearAutoFocus() {
    this._autoFocus = false;
  }

  render(colorTexture, depthTexture, camera, dt, fall = 0) {
    if (!colorTexture || !depthTexture || !camera) return;
    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    const prevAutoClear = r.autoClear;

    camera.updateMatrixWorld();
    this.currViewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (!this.hasPrev) {
      this.prevViewProj.copy(this.currViewProj);
      this.hasPrev = true;
    }

    // ---- 外部直写检测（trip/cameraFX 写 focusDistance/strength/maxCoc 绝对值）：立即接管、不平滑 ----
    const extFocus = Math.abs(this.focusDistance - this._smoothFocus) > 1e-6;
    if (extFocus) { this._smoothFocus = this.focusDistance; this.targetFocus = this.focusDistance; }
    if (Math.abs(this.strength - this._smoothStrength) > 1e-6) { this._smoothStrength = this.strength; this.targetStrength = this.strength; }
    if (Math.abs(this.maxCoc - this._smoothMaxCoc) > 1e-6) { this._smoothMaxCoc = this.maxCoc; this.targetMaxCoc = this.maxCoc; }

    const d = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    // R15-B：自动距离对焦（真实 look/phone 距离，屈光度空间平滑混合；外部直写时让位）
    if (this._autoFocus && !extFocus) {
      const aK = d > 0 ? 1 - Math.exp(-this.phoneKSmoothRate * d) : 0;
      const aL = d > 0 ? 1 - Math.exp(-this.lookFocusRate * d) : 0;
      this._phoneKSmooth += (this._autoPhoneKTarget - this._phoneKSmooth) * aK;
      this._lookSmooth += (this._lookTarget - this._lookSmooth) * aL;
      const k = Math.max(0, Math.min(1, this._phoneKSmooth));
      const look = Math.max(0.35, this._lookSmooth);
      const phone = Math.max(0.08, this.phoneFocusMeters);
      this.targetFocus = 1 / ((1 - k) / look + k / phone);
      this.lookMeters = look;
      this.baselineFocus = look;
    }
    const kF = d > 0 ? 1 - Math.exp(-this.focusRate * d) : 0;
    this._smoothFocus += (this.targetFocus - this._smoothFocus) * kF;
    this._smoothStrength += (this.targetStrength - this._smoothStrength) * kF;
    this._smoothMaxCoc += (this.targetMaxCoc - this._smoothMaxCoc) * kF;
    this.focusDistance = this._smoothFocus;
    this.strength = this._smoothStrength;
    this.maxCoc = this._smoothMaxCoc;

    // ---- R4-11：相机速度驱动动态模糊（静止→0；移动/转身时明显增强）----
    const camPos = this._camPos.setFromMatrixPosition(camera.matrixWorld);
    const camQuat = this._camQuat.setFromRotationMatrix(camera.matrixWorld);
    if (this._hasPrevCam && d > 0) {
      const v = camPos.distanceTo(this._prevCamPos) / d;
      const ang = 2 * Math.acos(Math.min(1, Math.abs(camQuat.dot(this._prevCamQuat)))) / d;
      const sp = v + ang * 0.58;
      this._speed += (sp - this._speed) * (1 - Math.exp(-9 * d));
    } else if (!this._hasPrevCam) {
      this._hasPrevCam = true;
    }
    if (d === 0) this._speed *= 0.9;
    this._prevCamPos.copy(camPos);
    this._prevCamQuat.copy(camQuat);
    const spK = Math.max(0, Math.min(1.4, this._speed / Math.max(0.2, this.motionRefSpeed)));
    // R15-A：运动模糊死区——静止/微动（手持微晃 <0.16 m/s）时严格归零，
    // 否则窗口等远景会被逐帧变化的快门拖影抹成"果冻状蠕动"。
    let frameMB = Math.min(1.18, this.motionBlurMax * (Math.max(0, this.motionBlur) / 0.7) * Math.pow(spK, 1.15));
    if (this._speed < 0.16) frameMB = 0;
    this._frameMB = frameMB;
    const inactive = this._smoothStrength <= 0.007 && this._frameMB <= 0.028;
    // Exercise the shader on the loading frame before players can pan or focus.
    if (inactive && this.frame > 0) {
      this.prevViewProj.copy(this.currViewProj);
      this.stats.frames++;
      return colorTexture;
    }

    const shutter = (1 - fall) / 48 + fall / 22;
    const samples = Math.max(4, Math.min(MAX_TAPS, this.sampleCount | 0));

    // ---- 1) CoC prepass ----
    const cu = this.cocMat.uniforms;
    cu.tDepth.value = depthTexture;
    cu.uInvProj.value.copy(camera.projectionMatrixInverse);
    cu.uCameraWorld.value.copy(camera.matrixWorld);
    cu.uPrevViewProj.value.copy(this.prevViewProj);
    cu.uNear.value = camera.near;
    cu.uFar.value = camera.far;
    cu.uFocus.value = this._smoothFocus;
    cu.uStrength.value = this._smoothStrength;
    cu.uMaxCoc.value = this._smoothMaxCoc;
    cu.uMotionBlur.value = this._frameMB;
    cu.uShutterScale.value = d > 0 ? Math.min(5, shutter / d) : 0;
    cu.uMotionLimit.value = 0.052 + 0.168 * fall;
    this.quadMesh.material = this.cocMat;
    r.setRenderTarget(this.cocRT);
    r.render(this.quadScene, this.quadCamera);

    // ---- 2) pyramid ----
    this.pyramid.build(colorTexture);

    // ---- 3) gather ----
    const gu = this.gatherMat.uniforms;
    gu.tCoc.value = this.cocRT.texture;
    const levels = this.pyramid.levelCount;
    for (let i = 0; i < GATHER_LEVELS; i++) {
      // Level 0 is a copy and is never selected for taps (see shader comment),
      // but keep it bound as the "unreachable" fallback branch.
      const idx = Math.min(i, Math.max(0, levels - 1));
      gu[`tLevel${i}`].value = this.pyramid.texture(idx);
    }
    gu.uSceneSize.value.set(this.sceneWidth, this.sceneHeight);
    gu.uFocus.value = this._smoothFocus;
    gu.uSamples.value = samples;
    const levelMax = Math.min(MAX_GATHER_LEVEL, Math.max(1, levels - 1));
    gu.uLevelMax.value = levelMax;
    this.quadMesh.material = this.gatherMat;
    r.setRenderTarget(this.rt);
    r.render(this.quadScene, this.quadCamera);

    r.setRenderTarget(prevTarget);
    r.autoClear = prevAutoClear;

    this.prevViewProj.copy(this.currViewProj);
    this.frame++;
    this.stats.frames++;
    this.stats.taps = samples;
    this.stats.lastLevelMax = levelMax;
    if (!inactive) this.stats.activeFrames++;
    return inactive ? colorTexture : this.texture;
  }

  /** RGBA16F half-res, linearly upsampled by the final pass (same as old DofPass). */
  get texture() {
    return this.rt ? this.rt.texture : null;
  }

  dispose() {
    this.rt?.dispose();
    this.cocRT?.dispose();
    this.pyramid?.dispose();
    this.cocMat.dispose();
    this.gatherMat.dispose();
    if (this._ownsQuad) {
      this.quadMesh.geometry.dispose();
      this._baseQuadMat?.dispose();
    }
  }
}
