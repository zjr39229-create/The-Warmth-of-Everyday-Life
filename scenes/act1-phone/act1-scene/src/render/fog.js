import * as THREE from 'three';
import { createShadowFallback } from './shadowFallback.js';

// Shared by the volume integrator and translucent subjects in world coordinates.
// x = base extinction, y = height falloff, z = corridor cloud gain.
export const MEDIUM = /* glsl */`
uniform vec3 uMedium;
float dustDensity(vec3 p) {
  float base = uMedium.x * exp(-max(0.,p.y)*uMedium.y);
  float hall = (1.-smoothstep(1.18,1.88,abs(p.z-12.))) * (1.-smoothstep(20.,21.,p.y));
  float lobes = sin(p.x*.48+p.y*.74+sin(p.z*.81)) + .64*cos(p.x*.29-p.z*.87+p.y*.51);
  return base + hall * uMedium.z * (.008+.049*smoothstep(-1.25,1.35,lobes));
}
float pathTransmission(vec3 eye, vec3 subject) {
  vec3 delta=subject-eye;
  float depth=0.;
  for(int i=0;i<8;i++) depth+=dustDensity(eye+delta*((float(i)+.5)/8.));
  return exp(-depth*length(delta)/8.);
}
`;

const FOG_VERT = /* glsl */`
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const FOG_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tDepth;
uniform highp sampler2DShadow tShadow;
uniform highp samplerCubeShadow tOrbShadow;
uniform mat4 uShadowMatrix, uInvProjection, uCameraWorld;
uniform vec3 uCameraPos, uSunDir, uSunColor, uGlowColor;
uniform vec3 uOrbPosition, uOrbShadowOrigin, uOrbColor;
uniform float uOrbRange, uOrbShadowBias;
uniform vec2 uOrbClip;
uniform float uSigma, uFalloff, uHeightBase, uMaxDist, uShadowTexel, uHasShadow;
uniform float uPhaseG, uFogSat, uSteps;
uniform vec3 uWindowColor;
uniform vec4 uWindow[6];
uniform float uWindowWeight[6];
${MEDIUM}

float hg(float cosine, float anisotropy) {
  float squared = anisotropy * anisotropy;
  return (1.0-squared) / pow(1.0+squared-2.0*anisotropy*cosine,1.5);
}
float sunVisibility(vec3 wp) {
  if (uHasShadow < .5) return 0.0;
  vec3 uvz = (uShadowMatrix * vec4(wp,1.)).xyz;
  if (any(lessThan(uvz, vec3(.001))) || any(greaterThan(uvz,vec3(.999)))) return 0.0;
  vec2 offset = vec2(uShadowTexel * 2.2,0.);
  float visibility = texture(tShadow,uvz) * .4;
  visibility += .15 * (texture(tShadow,uvz+vec3(offset,0.)) + texture(tShadow,uvz-vec3(offset,0.))
    + texture(tShadow,uvz+vec3(offset.yx,0.)) + texture(tShadow,uvz-vec3(offset.yx,0.)));
  vec2 border = min(uvz.xy, 1. - uvz.xy);
  return visibility * smoothstep(0.,.09,min(border.x,border.y));
}
vec3 orbScatter(vec3 wp, vec3 ray) {
  if (uOrbRange < .01) return vec3(0.);
  vec3 delta = wp - uOrbPosition;
  float distanceToLight = length(delta);
  if (distanceToLight >= uOrbRange || distanceToLight < .06) return vec3(0.);
  vec3 shadowRay = wp - uOrbShadowOrigin;
  vec3 v = abs(shadowRay);
  float z = max(max(v.x,v.y),v.z);
  float near = uOrbClip.x, far = uOrbClip.y;
  float visibility = z <= near ? 1. : texture(tOrbShadow,vec4(shadowRay,
    (far - (near*far)/z)/(far-near) + uOrbShadowBias));
  float falloff = 1. - smoothstep(uOrbRange*.42,uOrbRange,distanceToLight);
  float phase = .72 + .28 * hg(-dot(ray,delta/distanceToLight),.32);
  return uOrbColor * (visibility * falloff * phase / (1.0 + distanceToLight*distanceToLight));
}
void main() {
  float depth = texture2D(tDepth,vUv).r;
  vec4 view = uInvProjection * vec4(vUv * 2.0 - 1.0,depth * 2.0 - 1.0,1.0);
  vec3 position = view.xyz / view.w;
  vec3 ray = normalize((uCameraWorld * vec4(position,0.)).xyz);
  float dist = min(length(position),uMaxDist);
  float marchStep = 1. / clamp(dist / .57,4.,uSteps);
  vec3 eyeToOrb = uOrbPosition - uCameraPos;
  float orbAlongRay = dot(ray,eyeToOrb);
  float orbSpan = uOrbRange*uOrbRange - dot(eyeToOrb,eyeToOrb) + orbAlongRay*orbAlongRay;
  float orbHalf = sqrt(max(0.,orbSpan));
  float orbEntry = orbAlongRay - orbHalf, orbExit = orbAlongRay + orbHalf;
  float cosine = dot(ray,uSunDir);
  float phase = hg(cosine,uPhaseG)*.055 + hg(cosine,-.22)*.028;
  vec3 sun = mix(vec3(dot(uSunColor,vec3(.2126,.7152,.0722))),uSunColor,uFogSat);
  vec3 scatter = vec3(0.);
  float trans = 1.;
  float start=0.;
  for (int k=0; k<128; k++) {
    if (start>=dist || trans<.003) break;
    // Clip the fractional final interval instead of rounding the step count.
    // Adjacent ray lengths now change the sampling grid continuously.
    float s=min(1.,(float(k)+1.)*marchStep);
    float end=dist*s*(.64+.36*s);
    float t=(start+end)*.5;
    float segmentLength=end-start;
    start=end;
    vec3 wp = uCameraPos + ray*t;
    float sigma = dustDensity(wp);
    float vis = t < 65. ? sunVisibility(wp) : 0.;
    vec3 source = uGlowColor + sun*(phase*vis);
    // Diffuse skylight through real apertures. Restrict the lobe to its own storey
    // and to the room side of the facade, including when the sun misses the window.
    float daylight = 0.;
    for (int i=0;i<6;i++) {
      vec4 win = uWindow[i];
      vec3 delta = wp-win.xyz;
      if (abs(delta.y)>2.1 || abs(delta.z)>8. || win.w==0.) continue;
      float inward = delta.z*sign(win.w);
      float edge = max(abs(delta.x)-abs(win.w),0.);
      float lobe = (1.-smoothstep(1.25,2.1,abs(delta.y))) * smoothstep(-.18,.35,inward)
        / (1.+.095*inward*inward+.36*edge*edge);
      daylight = max(daylight,lobe*uWindowWeight[i]);
    }
    source += uWindowColor*daylight;
    if (uOrbRange > .01 && t > orbEntry && t < orbExit) source += orbScatter(wp,ray);
    float segment = exp(-sigma*segmentLength);
    scatter += trans * source * (1.0-segment);
    trans *= segment;
  }
  gl_FragColor = vec4(scatter,trans);
}
`;

export class FogPass {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);

    this.fallback = createShadowFallback(renderer);
    const dummyDepth = this.fallback.depthTexture;
    this.dummyDepth = dummyDepth;
    const cubeDepth = new THREE.CubeDepthTexture(1);
    cubeDepth.compareFunction = THREE.AlwaysCompare;
    this.orbFallback = new THREE.WebGLCubeRenderTarget(1);
    this.orbFallback.depthTexture = cubeDepth;
    renderer.initRenderTarget?.(this.orbFallback);

    const params = typeof location !== 'undefined' && location.search
      ? new URLSearchParams(location.search) : null;

    this.material = new THREE.ShaderMaterial({
      vertexShader: FOG_VERT,
      fragmentShader: FOG_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDepth: { value: null },
        tShadow: { value: dummyDepth },
        tOrbShadow: { value: cubeDepth },
        uOrbPosition: { value: new THREE.Vector3() },
        uOrbShadowOrigin: { value: new THREE.Vector3() },
        uOrbColor: { value: new THREE.Color() },
        uOrbClip: { value: new THREE.Vector2(0.1,10) },
        uOrbRange: { value: 0 },
        uOrbShadowBias: { value: 0 },
        uShadowMatrix: { value: new THREE.Matrix4() },
        uInvProjection: { value: new THREE.Matrix4() },
        uCameraWorld: { value: new THREE.Matrix4() },
        uCameraPos: { value: new THREE.Vector3() },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunColor: { value: new THREE.Color() },
        uGlowColor: { value: new THREE.Color() },
        uSigma: { value: 0.04 },
        uFalloff: { value: 0.03 },
        uHeightBase: { value: 0.0 },
        uMaxDist: { value: 72 },
        uShadowTexel: { value: 1 / 2048 },
        uHasShadow: { value: 0 },
        uPhaseG: { value: 0.62 },
        uFogSat: { value: 0.45 },
        uSteps: { value: 104 },
        uMedium: { value: new THREE.Vector3() },
        uWindowWeight: { value: new Float32Array(6) },
        uWindowColor: { value: new THREE.Color() },
        uWindow: { value: Array.from({length:6},()=>new THREE.Vector4(0,0,0,0)) },
      },
    });

    this.rt = null;
    this.steps = 104;
    // tunables (Lead look-dev)
    this.sigmaScale = 1.1;
    this.sunScale = 1.75;
    this.ambScale = 0.52;
    // 云（R3 双层）
    this.cloudEnabled = !(params && params.get('clouds') === '0');
    this.cloudGain = 1.0;
    this.windowSources = Array(6).fill(null);
  }

  resize(w, h) {
    const fw = Math.max(2, w);
    const fh = Math.max(2, h);
    if (this.rt) this.rt.dispose();
    this.rt = new THREE.WebGLRenderTarget(fw, fh, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
    this.width = fw;
    this.height = fh;
  }

  /** 最近一帧云层状态（调试/QA 快照；含世界坐标，用于"玩家移动但云不动"断言） */
  snapshot() {
    return { enabled: this.cloudEnabled, gain: this.cloudGain, steps: this.steps, distribution: 'corridor' };
  }

  render(sceneRT, camera, engine, envState, dt) {
    if (!sceneRT || !camera || !envState) return;
    if (!this.rt) this.resize(sceneRT.width, sceneRT.height);
    const u = this.material.uniforms;
    u.tDepth.value = sceneRT.depthTexture;
    const active = engine ? (engine._sunAbove ? engine.sun : engine.moon) : null;
    if (active && active.shadow && active.shadow.map && active.shadow.map.depthTexture) {
      u.tShadow.value = active.shadow.map.depthTexture;
      u.uShadowMatrix.value.copy(active.shadow.matrix);
      u.uShadowTexel.value = 1 / active.shadow.mapSize.x;
      u.uHasShadow.value = 1;
    } else {
      u.tShadow.value = this.dummyDepth;
      u.uHasShadow.value = 0;
    }
    u.uInvProjection.value.copy(camera.projectionMatrixInverse);
    u.uCameraWorld.value.copy(camera.matrixWorld);
    u.uCameraPos.value.setFromMatrixPosition(camera.matrixWorld);
    const orb = this.orbLight;
    const orbShadow = orb?.shadow.map?.depthTexture;
    u.uOrbRange.value = 0;
    if (orbShadow && orb.intensity > .03) {
      u.tOrbShadow.value = orbShadow;
      orb.getWorldPosition(u.uOrbPosition.value);
      // The orb is a PointLight: its shadow is a 6-face cube whose "origin" is the light
      // itself. PointLightShadow never writes `shadow.matrix` (it stays identity), so the
      // old read always yielded (0,0,0) and the cube lookup was done from the world origin —
      // the volumetric glow then ignored real occlusion (bright patches where the orb is
      // blocked). Use the light's world position, exactly like uOrbPosition.
      u.uOrbShadowOrigin.value.copy(u.uOrbPosition.value);
      u.uOrbColor.value.copy(orb.color).multiplyScalar(Math.min(orb.userData.volumeLimit ?? .92, orb.intensity * .096));
      u.uOrbClip.value.set(orb.shadow.camera.near, orb.shadow.camera.far);
      u.uOrbShadowBias.value = orb.shadow.bias;
      u.uOrbRange.value = Math.min(9, orb.distance);
    } else {
      u.tOrbShadow.value = this.orbFallback.depthTexture;
    }
    const d = envState.dir;
    u.uSunDir.value.copy(d.dir).normalize();
    u.uSunColor.value.copy(d.color).multiplyScalar(d.directionalIntensity * (this.sunScale ?? 1));
    u.uGlowColor.value.copy(envState.fogGlow).multiplyScalar(0.65 * (this.ambScale ?? 1));
    u.uSigma.value = envState.fogSigma * (this.sigmaScale ?? 1);
    u.uFalloff.value = envState.fogFalloff;
    u.uSteps.value = Math.max(4, Math.min(128, this.steps | 0));
    u.uPhaseG.value = 0.48;

    u.uMedium.value.set(u.uSigma.value, u.uFalloff.value, this.cloudEnabled ? this.cloudGain : 0);
    u.uWindowColor.value.copy(envState.windowColor).multiplyScalar(.80);
    const follow = 1 - Math.exp(-9 * Math.min(.15,Math.max(0,dt || 0)));
    const weights = u.uWindowWeight.value;
    for (let i=0; i<weights.length; i++) {
      const win = engine?._rectSlots?.[i]?.win || null;
      const window = u.uWindow.value[i];
      if (win !== this.windowSources[i] && weights[i] < .008) {
        this.windowSources[i] = win;
        if (win) window.set(win.pos.x,win.pos.y,win.pos.z,win.normal.z*win.width*.5);
        else window.w = 0;
      }
      const target = win && win === this.windowSources[i] ? 1 : 0;
      weights[i] += (target-weights[i])*follow;
    }

    this.quad.material = this.material;
    const r2 = this.renderer;
    r2.setRenderTarget(this.rt);
    r2.render(this.scene, this.camera);
  }

  get texture() { return this.rt ? this.rt.texture : null; }

  get transmittanceTexture() { return this.rt ? this.rt.texture : null; }

  dispose() {
    if (this.rt) { this.rt.dispose(); this.rt = null; }
    this.material.dispose();
    this.quad.geometry.dispose();
    this.fallback.dispose();
    this.orbFallback.dispose();
  }
}
