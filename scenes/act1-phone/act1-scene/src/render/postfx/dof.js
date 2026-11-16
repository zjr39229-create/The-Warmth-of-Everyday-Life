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

#define DOF_SAMPLES 12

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
    vel = clamp((prevUv - uv) * uMotionBlur, vec2(-0.06), vec2(0.06));
  }

  vec3 center = texture2D(tColor, uv).rgb;
  vec3 sum = center;
  float wsum = 1.0;

  float rot = hash12(gl_FragCoord.xy + uFrame * 3.17) * 6.2831853;
  vec2 texel = 1.0 / uSceneSize;

  for (int i = 0; i < DOF_SAMPLES; i++) {
    float fi = float(i);
    float r = radiusPx * sqrt((fi + 0.5) / float(DOF_SAMPLES));
    float a = rot + fi * 2.39996323;
    vec2 disc = vec2(cos(a), sin(a)) * r;
    vec2 off = disc * texel + vel * sqrt((fi + 0.5) / float(DOF_SAMPLES));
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
    this.focusDistance = 4.0;  // metres
    this.strength = 0.013;     // thin-lens aperture scale (bigger = more blur)
    this.maxCoc = 0.009;       // max blur radius as fraction of screen height
    this.motionBlur = 0.12;    // 0 = off
    this.enabled = true;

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
        uFocus: { value: 4.0 },
        uStrength: { value: 0.013 },
        uMaxCoc: { value: 0.009 },
        uMotionBlur: { value: 0.12 },
        uFrame: { value: 0 },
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

    const u = this.material.uniforms;
    u.tColor.value = colorTexture;
    u.tDepth.value = depthTexture;
    u.uInvProj.value.copy(camera.projectionMatrixInverse);
    u.uProj.value.copy(camera.projectionMatrix);
    u.uCameraWorld.value.copy(camera.matrixWorld);
    u.uPrevViewProj.value.copy(this.prevViewProj);
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;
    u.uFocus.value = this.focusDistance;
    u.uStrength.value = this.strength;
    u.uMaxCoc.value = this.maxCoc;
    u.uMotionBlur.value = this.motionBlur;
    u.uFrame.value = this.frame % 1024;

    this.quadMesh.material = this.material;
    r.setRenderTarget(this.rt);
    r.render(this.quadScene, this.quadCamera);

    r.setRenderTarget(prevTarget);
    r.autoClear = prevAutoClear;

    this.prevViewProj.copy(this.currViewProj);
    this.frame++;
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
