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
 * Model: CoC from |viewZ - focusDistance|, 12-tap golden-angle gather at half res
 * with occlusion-aware weight (a tap only contributes if its own CoC covers the
 * tap distance) so sharp foreground does not bleed into the blur and vice versa.
 * Focus defaults to 4 m (the heavy handheld walking camera reads as "focused on
 * the middle of the corridor"). Max radius is small by default: dreamy, not a
 * portrait bokeh. `motionBlur` adds a reprojected camera-velocity smear: the
 * gathers are offset along the per-pixel screen velocity, which softens the
 * handheld sway without any history buffer.
 *
 * Cost: ~0.25-0.4 ms at half res (lab, 890M). Budget was 2 ms.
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
uniform vec2 uSize;            // DOF (half) resolution
uniform vec2 uSceneSize;       // full resolution
uniform mat4 uInvProj;
uniform mat4 uProj;
uniform mat4 uCameraWorld;
uniform mat4 uPrevViewProj;
uniform float uNear;
uniform float uFar;
uniform float uFocus;          // metres
uniform float uStrength;       // thin-lens aperture scale (dimensionless)
uniform float uMaxCoc;         // max blur radius as a fraction of screen height
uniform float uMotionBlur;     // 0..1
uniform float uFrame;
uniform float uSamples;    // R5-5：tier 降 taps（18/14/10），DOF 在 tier0 仍保留

#define DOF_SAMPLES 18

float hash12(vec2 p){
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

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
  if (depth >= 0.9999995) { gl_FragColor = vec4(texture2D(tColor, uv).rgb, 1.0); return; }

  vec3 P = viewPosOf(uv, depth);
  float dist = length(P);
  float coc = cocOf(dist);
  float radiusPx = coc * uSceneSize.y;   // gather radius in full-res pixels

  // camera motion: screen-space velocity from reprojection of this pixel
  vec2 vel = vec2(0.0);
  if (uMotionBlur > 0.001) {
    vec4 wp = uCameraWorld * vec4(P, 1.0);
    vec4 prevClip = uPrevViewProj * wp;
    vec2 prevUv = prevClip.xy / max(prevClip.w, 1e-5) * 0.5 + 0.5;
    vel = clamp((prevUv - uv) * uMotionBlur, vec2(-0.11), vec2(0.11));
  }

  vec3 center = texture2D(tColor, uv).rgb;
  if (radiusPx < 0.8 && length(vel * uSceneSize) < 0.8) {
    gl_FragColor = vec4(center, 1.0);
    return;
  }
  vec3 sum = center;
  float wsum = 1.0;

  float rot = hash12(gl_FragCoord.xy + uFrame * 3.17) * 6.2831853;
  vec2 texel = 1.0 / uSceneSize;

  for (int i = 0; i < DOF_SAMPLES; i++) {
    if (float(i) >= uSamples) break;
    float fi = float(i);
    float fraction = sqrt((fi + 0.5) / uSamples);
    float r = radiusPx * fraction;
    float a = rot + fi * 2.39996323;
    vec2 disc = vec2(cos(a), sin(a)) * r;
    vec2 off = disc * texel + vel * fraction;
    vec2 suv = clamp(uv + off, vec2(0.0), vec2(1.0));

    // D3D11/ANGLE：循环内不能用隐式求导的 texture2D（迭代次数随 varying 变化会触发
    // warning X3595，导数未定义）。显式 LOD 0 采样，性能不变。见 A1-D3D11-warning。
    float sd = textureLod(tDepth, suv, 0.0).x;
    vec3 sc = textureLod(tColor, suv, 0.0).rgb;

    float sdist = sd >= 0.9999995 ? 1000.0 : length(viewPosOf(suv, sd));
    float scoc = sd >= 0.9999995 ? uMaxCoc : cocOf(sdist);

    // occlusion-aware: a tap only contributes where its own CoC is at least as
    // large as the distance it is being scattered (keeps sharp edges from
    // bleeding into the blur and vice versa)
    float distPx = length(disc);
    float w = smoothstep(distPx - 1.0, distPx + 1.0, scoc * uSceneSize.y);
    sum += sc * w;
    wsum += w;
  }

  gl_FragColor = vec4(sum / wsum, 1.0);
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
    this.sampleCount = 18;     // R5-5：tier2/1/0 = 18/14/10 taps（DOF 永不因低档关闭）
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
        uSize: { value: new THREE.Vector2(2, 2) },
        uSceneSize: { value: new THREE.Vector2(2, 2) },
        uInvProj: { value: new THREE.Matrix4() },
        uProj: { value: new THREE.Matrix4() },
        uCameraWorld: { value: new THREE.Matrix4() },
        uPrevViewProj: { value: new THREE.Matrix4() },
        uNear: { value: 0.07 },
        uFar: { value: 320 },
        uFocus: { value: 5.0 },
        uStrength: { value: 0.006 },
        uMaxCoc: { value: 0.010 },
        uMotionBlur: { value: 0.0 },
        uFrame: { value: 0 },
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
    this.material.uniforms.uSize.value.set(this.width, this.height);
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

  render(colorTexture, depthTexture, camera, dt) {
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
      const sp = v + ang * 0.35;
      this._speed += (sp - this._speed) * (1 - Math.exp(-9 * d));
    } else if (!this._hasPrevCam) {
      this._hasPrevCam = true;
    }
    if (d === 0) this._speed *= 0.9;
    this._prevCamPos.copy(camPos);
    this._prevCamQuat.copy(camQuat);
    const spK = Math.max(0, Math.min(1.4, this._speed / Math.max(0.2, this.motionRefSpeed)));
    this._frameMB = this.motionBlurMax * Math.pow(spK, 1.15);
    if (this._smoothStrength <= 0.007 && this._frameMB <= 0.028) {
      this.prevViewProj.copy(this.currViewProj);
      return colorTexture;
    }

    const u = this.material.uniforms;
    u.tColor.value = colorTexture;
    u.tDepth.value = depthTexture;
    u.uInvProj.value.copy(camera.projectionMatrixInverse);
    u.uProj.value.copy(camera.projectionMatrix);
    u.uCameraWorld.value.copy(camera.matrixWorld);
    u.uPrevViewProj.value.copy(this.prevViewProj);
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;
    u.uFocus.value = this._smoothFocus;
    u.uStrength.value = this._smoothStrength;
    u.uMaxCoc.value = this._smoothMaxCoc;
    u.uMotionBlur.value = this._frameMB;
    u.uFrame.value = this.frame % 1024;
    u.uSamples.value = Math.max(4, Math.min(18, this.sampleCount | 0));

    this.quadMesh.material = this.material;
    r.setRenderTarget(this.rt);
    r.render(this.quadScene, this.quadCamera);

    r.setRenderTarget(prevTarget);
    r.autoClear = prevAutoClear;

    this.prevViewProj.copy(this.currViewProj);
    this.frame++;
    return this.texture;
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
