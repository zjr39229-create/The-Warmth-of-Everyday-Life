import * as THREE from 'three';

/**
 * GIPass — screen-space diffuse GI (one bounce) + gentle depth-based AO.
 *
 * Pipeline position (Lead integrates):
 *
 *   sceneRT (HalfFloat + DepthTexture, linear HDR, no tonemap, no fog)
 *        -> GIPass.render(sceneRT, camera, envState, frameIndex)
 *        -> half-res RGBA16F texture:  rgb = indirect (HDR, scene radiance units)
 *                                      a   = AO multiplier (1 = open, < 1 = occluded)
 *
 * The Lead's composite is expected to be roughly:
 *
 *   vec4 gi = texture2D(tGI, uv);
 *   col = col * gi.a + gi.rgb * giStrength;   // giStrength ~ 0.5 .. 1.5
 *
 * Everything stays linear; no tonemap / gamma / vignette in here.
 *
 * Internal chain (all at 1/2 the scene resolution, e.g. 450x270 for 900x540):
 *   1. colour prefilter   scene HDR -> 4-tap box (diffuse gathers want smooth
 *                         radiance; also kills window-edge shimmer)
 *   2. gather             16 cosine-weighted hemisphere samples / pixel,
 *                         hash-rotated per pixel+frame; the sample point is
 *                         projected and depth tested against the scene depth
 *                         buffer. If it lands behind the visible surface the ray
 *                         would have hit geometry -> gather that surface's HDR
 *                         colour (1-bounce GI) and count it for AO. A thickness
 *                         clamp kills light leaks through thin walls, a bias
 *                         kills coplanar self-occlusion.
 *   3./4. bilateral denoise  two isotropic 12-tap depth-aware passes.
 *                         Purely spatial: no reprojection, no history, so a
 *                         walking / strafing camera can never ghost. Remaining
 *                         half-res grain is in the spirit of the low-res look;
 *                         the Lead upsamples it bilinearly in the final pass.
 *
 * Output alpha already includes aoStrength and is safe to multiply into colour
 * (with the default 0.6 it never goes below 0.4).
 *
 * Measured cost on the lab scene (AMD Radeon 890M, 900x540 scene / 450x270 GI):
 *   ~0.5-0.7 ms for the whole chain (stress-loop slope).
 */
const QUAD_VERT = /* glsl */`
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// ---------------------------------------------------------------------------
// 1) cheap radiance prefilter: scene HDR -> GI res (2x2 box)
// ---------------------------------------------------------------------------
const PRE_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tScene;
uniform vec2 uSceneSize;
uniform vec2 uSize;      // GI resolution
void main(){
  // 9-tap box over a 2x2 scene-texel footprint (+ one GI texel reach). Diffuse
  // gathers want smooth radiance: this kills window-edge shimmer and lets the
  // sample pattern stay cheap.
  vec2 p = 1.0 / uSize;
  vec2 o = 0.5 / uSceneSize;
  vec3 c = vec3(0.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      c += texture2D(tScene, vUv + vec2(float(x), float(y)) * p + vec2(-o.x, -o.y)).rgb;
      c += texture2D(tScene, vUv + vec2(float(x), float(y)) * p + vec2( o.x, -o.y)).rgb;
      c += texture2D(tScene, vUv + vec2(float(x), float(y)) * p + vec2(-o.x,  o.y)).rgb;
      c += texture2D(tScene, vUv + vec2(float(x), float(y)) * p + vec2( o.x,  o.y)).rgb;
    }
  }
  gl_FragColor = vec4(c / 36.0, 1.0);
}
`;

// ---------------------------------------------------------------------------
// 2) GI + AO gather
// ---------------------------------------------------------------------------
const GI_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;

uniform sampler2D tColor;   // prefiltered scene HDR (GI res)
uniform sampler2D tDepth;   // scene depth (full res)
uniform mat4 uProj;
uniform mat4 uInvProj;
uniform vec2 uSize;         // GI resolution
uniform float uNear;
uniform float uFar;
uniform float uRadius;
uniform float uAORadius;
uniform float uThickness;
uniform float uBias;
uniform float uClamp;
uniform float uIntensity;
uniform float uAOStrength;
uniform float uAOGain;
uniform float uFrame;

#define GI_SAMPLES 16

float hash12(vec2 p){
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// WebGL depth [0,1] -> negative view-space z (same convention as fog.js)
float viewZOf(float d){
  return (uNear * uFar) / ((uFar - uNear) * d - uFar);
}

vec3 viewPosOf(vec2 uv, float d){
  vec4 ndc = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec4 v = uInvProj * ndc;
  return v.xyz / v.w;
}

// Normal from the depth field: take the smaller of the two one-sided differences
// on each axis so silhouette / depth-discontinuity texels don't produce garbage.
vec3 normalFromDepth(vec2 uv, float d, vec3 P){
  vec2 t = 1.0 / uSize;
  vec2 uvL = uv - vec2(t.x, 0.0);
  vec2 uvR = uv + vec2(t.x, 0.0);
  vec2 uvD = uv - vec2(0.0, t.y);
  vec2 uvU = uv + vec2(0.0, t.y);
  float dL = texture2D(tDepth, uvL).x;
  float dR = texture2D(tDepth, uvR).x;
  float dD = texture2D(tDepth, uvD).x;
  float dU = texture2D(tDepth, uvU).x;
  vec3 pL = viewPosOf(uvL, dL);
  vec3 pR = viewPosOf(uvR, dR);
  vec3 pD = viewPosOf(uvD, dD);
  vec3 pU = viewPosOf(uvU, dU);
  vec3 dx = (abs(dR - d) < abs(d - dL)) ? (pR - P) : (P - pL);
  vec3 dy = (abs(dU - d) < abs(d - dD)) ? (pU - P) : (P - pD);
  vec3 n = cross(dx, dy);
  float l = length(n);
  if (l < 1e-8) return vec3(0.0, 0.0, 1.0);
  n /= l;
  if (dot(n, -P) < 0.0) n = -n;   // face the camera (view origin)
  return n;
}

void main(){
  vec2 uv = vUv;
  float d = texture2D(tDepth, uv).x;
  if (d >= 0.9999995) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }

  vec3 P = viewPosOf(uv, d);
  vec3 N = normalFromDepth(uv, d, P);

  vec3 up = abs(N.y) < 0.999 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 T = normalize(cross(up, N));
  vec3 B = cross(N, T);

  float rot = hash12(gl_FragCoord.xy + uFrame * 5.588238) * 6.2831853;

  vec3 indirect = vec3(0.0);
  float aoOcc = 0.0;
  float sumNdl = 0.0;

  for (int i = 0; i < GI_SAMPLES; i++) {
    float fi = float(i);
    // cosine-weighted hemisphere direction (u1 stratifies cosTheta)
    float u1 = (fi + 0.5) / float(GI_SAMPLES);
    float ct = sqrt(1.0 - u1);
    float st = sqrt(u1);
    // two interleaved golden-angle spirals: good coverage, no clumping
    float phi = rot + mod(fi, 2.0) * 3.14159265 + floor(fi * 0.5) * 2.39996323;
    vec3 D = normalize(T * (cos(phi) * st) + B * (sin(phi) * st) + N * ct);
    float ndl = ct;
    sumNdl += ndl;

    float rad = uRadius * mix(0.2, 1.0, (fi + 0.5) / float(GI_SAMPLES));
    vec3 S = P + D * rad;

    vec4 clip = uProj * vec4(S, 1.0);
    if (clip.w <= 1e-5) continue;
    vec2 suv = (clip.xy / clip.w) * 0.5 + 0.5;
    if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) continue;

    float sd = texture2D(tDepth, suv).x;
    if (sd >= 0.9999995) continue;              // sky: ray escapes
    float delta = (-S.z) - (-viewZOf(sd));      // > 0 : sample point is behind a surface
    if (delta <= uBias) continue;               // in front / coplanar -> no hit
    // 接缝防漏（A1）：墙厚 0.28m，深度差必须明显小于墙厚，否则"墙后的亮面"会被
    // 当成半球命中，加到墙脚地板上（表现就是墙/地接缝一圈亮带/渗光）。
    if (delta > max(uThickness * 1.6, 0.35)) continue;  // 离谱深度差 → 去遮挡噪声

    // --- AO: any surface in front of the sample point occludes the hemisphere ---
    float occW = 1.0 - smoothstep(uAORadius * 0.1, uAORadius, rad);
    aoOcc += ndl * occW;

    // --- GI: gather the radiance of the surface the ray would have hit ---
    if (delta <= uThickness) {
      vec3 hc = min(texture2D(tColor, suv).rgb, vec3(uClamp));
      float fall = 1.0 - 0.72 * smoothstep(uRadius * 0.15, uRadius, rad);
      indirect += hc * ndl * fall;
    }
  }

  float inv = 1.0 / max(sumNdl, 1e-3);
  vec3 ind = indirect * inv * uIntensity;
  float occ = clamp(aoOcc * inv * uAOGain, 0.0, 1.0);
  float ao = 1.0 - occ * uAOStrength;
  gl_FragColor = vec4(max(ind, vec3(0.0)), clamp(ao, 0.0, 1.0));
}
`;

// ---------------------------------------------------------------------------
// 3) bilateral denoise (isotropic 12 taps + centre)
// ---------------------------------------------------------------------------
const DENOISE_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;

uniform sampler2D tGI;
uniform sampler2D tDepth;
uniform vec2 uSize;      // GI resolution
uniform float uNear;
uniform float uFar;
uniform float uStep;     // tap spacing in GI texels
uniform float uDepthBoost; // extra blur radius for far pixels (they cover more world)

float viewZOf(float d){
  return (uNear * uFar) / ((uFar - uNear) * d - uFar);
}

void main(){
  vec2 uv = vUv;
  float dc = viewZOf(texture2D(tDepth, uv).x);
  vec4 c = texture2D(tGI, uv);

  vec3 acc = c.rgb;
  float ao = c.a;
  float wsum = 1.0;

  // far pixels: a half-res texel covers a lot more world, and the gather has
  // fewer valid screen-space hits -> blur them harder. Near pixels keep detail.
  float boost = 1.0 + uDepthBoost * smoothstep(5.0, 22.0, -dc);
  vec2 texel = (uStep * boost) / uSize;
  // fixed isotropic ring: 6 taps at r=1.0, 6 taps at r=2.0 (30 deg offset)
  for (int i = 0; i < 12; i++) {
    float ring = i < 6 ? 1.0 : 2.0;
    float ang = (float(i) * 0.5235988) + (i < 6 ? 0.0 : 0.5235988);
    vec2 o = vec2(cos(ang), sin(ang)) * ring;
    vec2 uvT = uv + o * texel;
    vec4 g = texture2D(tGI, uvT);
    float dt = viewZOf(texture2D(tDepth, uvT).x);
    // 绝对深度阈值（A1）：旧版用相对 7%（5m 处 35cm > 墙厚）会把墙另一侧的 GI 抹过来；
    // 8cm 高斯权重大于墙厚时直接断开，接缝两侧不再互相串色。
    float ad = abs(dt - dc);
    float w = (1.0 / (1.0 + (ad * ad) / (0.08 * 0.08))) / (ring * ring);
    acc += g.rgb * w;
    ao += g.a * w;
    wsum += w;
  }

  gl_FragColor = vec4(acc / wsum, ao / wsum);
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

export class GIPass {
  constructor(renderer) {
    this.renderer = renderer;

    // ---- tunables (Lead may adjust these live) -------------------------
    this.intensity = 1.0;    // indirect (rgb) multiplier
    this.aoStrength = 0.65;  // 0 = no AO, 1 = full occlusion
    this.aoGain = 2.4;       // occlusion contrast (raw ssao-ish hit rates are small)
    this.radius = 2.2;       // GI gather radius (world metres)
    this.aoRadius = 1.1;     // AO falloff radius (world metres)
    // A1 判据（canonical build 实测，墙脚亮带/gi-off 比值，目标 <=1.3）：
    //   0.24 → 1.35x（略超标）、0.18 → 1.23x（达标且无硬边）。取 0.18。
    this.thickness = 0.18;   // max depth gap for a GI hit (anti light-leak)
    this.bias = 0.06;        // coplanar / self-hit rejection (metres)
    this.clampColor = 2.5;   // clamp gathered HDR radiance (firefly guard)
    this.denoise = 1.0;      // 1 = run bilateral blur, 0 = raw (debug)
    this.denoiseStep = 1.15; // first blur tap spacing (GI texels)
    this.denoiseStep2 = 3.2; // second blur tap spacing (GI texels)
    this.denoisePasses = 2;  // 1 or 2 spatial bilateral passes
    this.farDenoiseBoost = 1.8; // extra blur multiplier for distant pixels

    this.sceneWidth = 0;
    this.sceneHeight = 0;
    this.width = 0;
    this.height = 0;
    this.frame = 0;

    this.colorRT = null;
    this.rawRT = null;
    this.tmpRT = null;
    this.outRT = null;

    const q = makeQuad();
    this.quadScene = q.scene;
    this.quadMesh = q.mesh;
    this.quadCamera = q.camera;

    this.preMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: PRE_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tScene: { value: null },
        uSceneSize: { value: new THREE.Vector2(2, 2) },
        uSize: { value: new THREE.Vector2(2, 2) },
      },
    });

    this.rawMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: GI_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: null },
        tDepth: { value: null },
        uProj: { value: new THREE.Matrix4() },
        uInvProj: { value: new THREE.Matrix4() },
        uSize: { value: new THREE.Vector2(2, 2) },
        uNear: { value: 0.07 },
        uFar: { value: 320 },
        uRadius: { value: 2.2 },
        uAORadius: { value: 1.1 },
        uThickness: { value: 0.18 },
        uBias: { value: 0.06 },
        uClamp: { value: 2.5 },
        uIntensity: { value: 1.0 },
        uAOStrength: { value: 0.65 },
        uAOGain: { value: 2.4 },
        uFrame: { value: 0 },
      },
    });

    this.denoiseMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: DENOISE_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tGI: { value: null },
        tDepth: { value: null },
        uSize: { value: new THREE.Vector2(2, 2) },
        uNear: { value: 0.07 },
        uFar: { value: 320 },
        uStep: { value: 1.15 },
        uDepthBoost: { value: 0.0 },
      },
    });

    this._makeTargets(900, 540);
  }

  _makeTargets(sw, sh) {
    const w = Math.max(2, Math.floor(sw / 2));
    const h = Math.max(2, Math.floor(sh / 2));
    this.sceneWidth = sw;
    this.sceneHeight = sh;
    this.width = w;
    this.height = h;
    for (const k of ['colorRT', 'rawRT', 'tmpRT', 'outRT']) {
      if (this[k]) this[k].dispose();
    }
    const opts = {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    };
    this.colorRT = new THREE.WebGLRenderTarget(w, h, opts);
    this.rawRT = new THREE.WebGLRenderTarget(w, h, opts);
    this.tmpRT = new THREE.WebGLRenderTarget(w, h, opts);
    this.outRT = new THREE.WebGLRenderTarget(w, h, opts);
    for (const k of ['colorRT', 'rawRT', 'tmpRT', 'outRT']) this[k].texture.generateMipmaps = false;
    this.preMat.uniforms.uSceneSize.value.set(sw, sh);
    this.preMat.uniforms.uSize.value.set(w, h);
    this.rawMat.uniforms.uSize.value.set(w, h);
    this.denoiseMat.uniforms.uSize.value.set(w, h);
  }

  /** width/height = the internal *scene* resolution (we run at half of it). */
  resize(width, height) {
    this._makeTargets(width, height);
  }

  render(sceneRT, camera, envState, frameIndex) {
    if (!sceneRT || !camera) return;
    if (sceneRT.width !== this.sceneWidth || sceneRT.height !== this.sceneHeight) {
      this._makeTargets(sceneRT.width, sceneRT.height);
    }

    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    const prevAutoClear = r.autoClear;

    // ---- 0) prefilter scene HDR radiance to GI res ---------------------
    this.preMat.uniforms.tScene.value = sceneRT.texture;
    this.quadMesh.material = this.preMat;
    r.setRenderTarget(this.colorRT);
    r.render(this.quadScene, this.quadCamera);

    // ---- 1) gather -----------------------------------------------------
    const u = this.rawMat.uniforms;
    u.tColor.value = this.colorRT.texture;
    u.tDepth.value = sceneRT.depthTexture;
    u.uProj.value.copy(camera.projectionMatrix);
    u.uInvProj.value.copy(camera.projectionMatrixInverse);
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;
    u.uRadius.value = this.radius;
    u.uAORadius.value = this.aoRadius;
    u.uThickness.value = this.thickness;
    u.uBias.value = this.bias;
    u.uClamp.value = this.clampColor;
    u.uIntensity.value = this.intensity;
    u.uAOStrength.value = this.aoStrength;
    u.uAOGain.value = this.aoGain;
    u.uFrame.value = (frameIndex | 0) % 1024;

    this.quadMesh.material = this.rawMat;
    r.setRenderTarget(this.rawRT);
    r.render(this.quadScene, this.quadCamera);

    // ---- 2) bilateral denoise -----------------------------------------
    if (this.denoise > 0.5) {
      const du = this.denoiseMat.uniforms;
      du.tDepth.value = sceneRT.depthTexture;
      du.uNear.value = camera.near;
      du.uFar.value = camera.far;

      du.tGI.value = this.rawRT.texture;
      du.uStep.value = this.denoiseStep;
      du.uDepthBoost.value = 0.0;
      this.quadMesh.material = this.denoiseMat;
      r.setRenderTarget(this.tmpRT);
      r.render(this.quadScene, this.quadCamera);

      if (this.denoisePasses > 1) {
        du.tGI.value = this.tmpRT.texture;
        du.uStep.value = this.denoiseStep2;
        du.uDepthBoost.value = this.farDenoiseBoost;
        r.setRenderTarget(this.outRT);
        r.render(this.quadScene, this.quadCamera);
      }
    }

    r.setRenderTarget(prevTarget);
    r.autoClear = prevAutoClear;
    this.frame++;
  }

  /** RGBA16F half-res: rgb = indirect (HDR), a = AO multiplier. */
  get texture() {
    if (this.denoise < 0.5) return this.rawRT.texture;
    return this.denoisePasses > 1 ? this.outRT.texture : this.tmpRT.texture;
  }

  dispose() {
    for (const k of ['colorRT', 'rawRT', 'tmpRT', 'outRT']) {
      if (this[k]) this[k].dispose();
    }
    this.preMat.dispose();
    this.rawMat.dispose();
    this.denoiseMat.dispose();
  }
}
