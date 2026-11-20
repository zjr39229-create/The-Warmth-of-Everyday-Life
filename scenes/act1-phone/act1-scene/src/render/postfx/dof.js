import * as THREE from 'three';

/**
 * DofPass — thin-lens depth of field (+ optional subtle camera-motion smear).
 *
 * Pipeline position (Lead integrates):
 *
 *   dof.render(compositeHDRTexture, sceneRT.depthTexture, camera, dt);
 *   dof.texture;     // RGBA16F at HALF the internal res, already softly upscaled by
 *                    // the final pass's linear filtering
 *
 *   final: vec3 col = texture2D(tDof, uv).rgb;  (instead of the composite texture)
 *   Bloom can be fed either the composite (sharper glow) or dof.texture (softer).
 *
 * Model: a fixed circular aperture with depth-aware reconstruction at half res.
 * Exposure motion is accumulated separately so sharp, panning objects also blur.
 */
const QUAD_VERT = /* glsl */`
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const DOF_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;

uniform sampler2D tColor;      // full-res HDR composite
uniform sampler2D tDepth;      // full-res scene depth
uniform vec2 uSceneSize;       // full resolution
uniform mat4 uInvProj;
uniform mat4 uCameraWorld;
uniform mat4 uPrevViewProj;
uniform float uNear;
uniform float uFar;
uniform float uFocus;          // metres
uniform float uStrength;       // thin-lens aperture scale (dimensionless)
uniform float uMaxCoc;         // max blur radius as a fraction of screen height
uniform float uMotionBlur;     // 0..1
uniform float uShutterScale;
uniform float uMotionLimit;
uniform float uSamples;    // R5-5：tier 降 taps（18/14/10），DOF 在 tier0 仍保留

#define DOF_SAMPLES 24

float viewZOf(float d){
  return (uNear * uFar) / ((uFar - uNear) * d - uFar);   // negative
}

vec3 viewPosOf(vec2 uv, float d){
  vec4 ndc = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec4 v = uInvProj * ndc;
  return v.xyz / v.w;
}

// blur radius in units of screen-height fraction, thin-lens-ish falloff
float cocOf(float dist){
  float d = max(dist, 0.05);
  float c = uStrength * abs(d - uFocus) / (d * max(uFocus, 0.1));
  return clamp(c, 0.0, uMaxCoc);
}

void main(){
  vec2 uv = vUv;
  float depth = texture2D(tDepth, uv).x;
  float dist = -viewZOf(depth);
  float radiusPx = cocOf(dist) * uSceneSize.y;
  vec2 motion = vec2(0.0);
  if (uMotionBlur > .001) {
    vec4 world = uCameraWorld * vec4(viewPosOf(uv,depth), depth < .9999995 ? 1. : 0.);
    vec4 prevClip = uPrevViewProj * world;
    if (prevClip.w > uNear) {
      vec2 delta = prevClip.xy / prevClip.w * .5 + .5 - uv;
      vec2 trail = delta * (uMotionBlur * uShutterScale);
      motion = trail * min(1., uMotionLimit / max(length(trail), .0001));
    }
  }

  float motionPx = length(motion * uSceneSize);
  float footprint = max(radiusPx, motionPx);
  float coverage = smoothstep(.85, 2.3, footprint);
  if (coverage <= 0.) { gl_FragColor = vec4(0.); return; }

  vec3 center = texture2D(tColor,uv).rgb;
  vec3 sum = center;
  float weight = 1.;
  vec2 texel = 1. / uSceneSize;
  // Keep an identical aperture across pixels. Prefilter wide taps to eliminate
  // bright speckles between taps while retaining the geometry-guided boundary.
  float lod = clamp(log2(max(radiusPx / sqrt(uSamples) * .76, 1.)), 0., 2.5);
  for (int i=0; i<DOF_SAMPLES; i++) {
    if (float(i) >= uSamples) break;
    float index = float(i);
    float r = sqrt((index + .5) / uSamples);
    float angle = index * 2.39996323;
    vec2 disc = vec2(cos(angle),sin(angle)) * radiusPx * r;
    float shutter = fract(index * .75487767 + .21) - .27;
    vec2 suv = clamp(uv + disc * texel + motion * shutter, texel * .5, 1. - texel * .5);
    float sampleDist = -viewZOf(textureLod(tDepth,suv,0.).x);
    float sampleRadius = cocOf(sampleDist) * uSceneSize.y;
    float depthRatio = abs(log2(sampleDist / dist));
    float sameSurface = 1. - smoothstep(.11,.43,depthRatio);
    float aperture = smoothstep(radiusPx * r - 2.2, radiusPx * r + 1.8, sampleRadius);
    float sameLayer = sampleDist >= uFocus && dist >= uFocus ? 1. : .08;
    float w = (1. - .32 * r * r) * mix(aperture * sameLayer, 1., sameSurface);
    sum += textureLod(tColor,suv,lod * sameSurface).rgb * w;
    weight += w;
  }
  gl_FragColor = vec4(sum * (coverage / weight),coverage);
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

export class DofPass {
  constructor(renderer) {
    this.renderer = renderer;

    // ---- tunables (Lead can tune these live) ---------------------------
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

    this.prevViewProj = new THREE.Matrix4();
    this.currViewProj = new THREE.Matrix4();
    this.hasPrev = false;

    const q = makeQuad();
    this.quadScene = q.scene;
    this.quadMesh = q.mesh;
    this.quadCamera = q.camera;

    this.material = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: DOF_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: null },
        tDepth: { value: null },
        uSceneSize: { value: new THREE.Vector2(2, 2) },
        uInvProj: { value: new THREE.Matrix4() },
        uCameraWorld: { value: new THREE.Matrix4() },
        uPrevViewProj: { value: new THREE.Matrix4() },
        uNear: { value: 0.07 },
        uFar: { value: 320 },
        uFocus: { value: 5.0 },
        uStrength: { value: 0.006 },
        uMaxCoc: { value: 0.010 },
        uMotionBlur: { value: 0.0 },
        uShutterScale: { value: 0 },
        uMotionLimit: { value: 0.14 },
        uSamples: { value: 18 },
      },
    });

    this._makeTargets(900, 540);
  }

  _makeTargets(sw, sh) {
    this.sceneWidth = sw;
    this.sceneHeight = sh;
    this.width = Math.max(2, Math.floor(sw / 2));
    this.height = Math.max(2, Math.floor(sh / 2));
    if (this.rt) this.rt.dispose();
    this.rt = new THREE.WebGLRenderTarget(this.width, this.height, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.rt.texture.generateMipmaps = false;
    this.material.uniforms.uSceneSize.value.set(sw, sh);
    this.hasPrev = false;
  }

  resize(width, height) {
    this._makeTargets(width, height);
  }

  /** R4-5：app 每帧把 control pose 的 dofFocus/dofStrength 写进来（平滑映射） */
  setBaseline(focusMeters, strength01) {
    const sb = Number.isFinite(strength01) ? strength01 : 0.006;
    const phoneK = Math.max(0, Math.min(1, (sb - 0.005) / 0.016));
    this.baselineStrength = sb;
    this.baselinePhone = phoneK;
    this.baselineFocus = Number.isFinite(focusMeters) && focusMeters > 0 ? focusMeters : null;
    const focusPhone = this.baselineFocus ?? this.phoneFocusMeters;
    const nearK = phoneK * phoneK;
    this.targetFocus = 1 / ((1 - nearK) / 5.0 + nearK / focusPhone);
    // 映射：看路 0.005→~0.005 轻模糊；看手机 0.021→~0.06 粗重模糊；maxCoc 同步放大
    this.targetStrength = Math.max(0.004, Math.min(0.095, sb * 3.4 - 0.012));
    this.targetMaxCoc = 0.010 + 0.016 * phoneK;
    return { phoneK, focus: this.targetFocus, strength: this.targetStrength, maxCoc: this.targetMaxCoc };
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
    if (Math.abs(this.focusDistance - this._smoothFocus) > 1e-6) { this._smoothFocus = this.focusDistance; this.targetFocus = this.focusDistance; }
    if (Math.abs(this.strength - this._smoothStrength) > 1e-6) { this._smoothStrength = this.strength; this.targetStrength = this.strength; }
    if (Math.abs(this.maxCoc - this._smoothMaxCoc) > 1e-6) { this._smoothMaxCoc = this.maxCoc; this.targetMaxCoc = this.maxCoc; }

    const d = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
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
    this._frameMB = Math.min(1.18, this.motionBlurMax * (Math.max(0, this.motionBlur) / 0.7) * Math.pow(spK, 1.15));
    const inactive = this._smoothStrength <= 0.007 && this._frameMB <= 0.028;
    // Exercise the shader on the loading frame before players can pan or focus.
    if (inactive && this.frame > 0) {
      this.prevViewProj.copy(this.currViewProj);
      return colorTexture;
    }

    const u = this.material.uniforms;
    u.tColor.value = colorTexture;
    u.tDepth.value = depthTexture;
    u.uInvProj.value.copy(camera.projectionMatrixInverse);
    u.uCameraWorld.value.copy(camera.matrixWorld);
    u.uPrevViewProj.value.copy(this.prevViewProj);
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;
    u.uFocus.value = this._smoothFocus;
    u.uStrength.value = this._smoothStrength;
    u.uMaxCoc.value = this._smoothMaxCoc;
    u.uMotionBlur.value = this._frameMB;
    const shutter = (1 - fall) / 48 + fall / 22;
    u.uShutterScale.value = d > 0 ? Math.min(5, shutter / d) : 0;
    u.uMotionLimit.value = 0.052 + 0.168 * fall;
    u.uSamples.value = Math.max(4, Math.min(24, this.sampleCount | 0));

    this.quadMesh.material = this.material;
    r.setRenderTarget(this.rt);
    r.render(this.quadScene, this.quadCamera);

    r.setRenderTarget(prevTarget);
    r.autoClear = prevAutoClear;

    this.prevViewProj.copy(this.currViewProj);
    this.frame++;
    return inactive ? colorTexture : this.texture;
  }

  /** RGBA16F half-res, linearly upsampled by the Lead's final pass. */
  get texture() {
    return this.rt ? this.rt.texture : null;
  }

  dispose() {
    if (this.rt) this.rt.dispose();
    this.material.dispose();
  }
}
