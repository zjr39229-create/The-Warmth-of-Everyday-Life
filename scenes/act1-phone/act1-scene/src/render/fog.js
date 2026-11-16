import * as THREE from 'three';
import { guideState } from '../world/guideState.js';

/**
 * Volumetric fog + sun shafts.
 * Renders at half resolution: ray-marches height fog, samples the active
 * directional light's shadow map for visibility (god rays through windows),
 * and outputs (inscatter.rgb, transmittance).
 */
const FOG_VERT = /* glsl */`
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const FOG_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;

uniform sampler2D tDepth;
uniform sampler2DShadow tShadow;
uniform mat4 uShadowMatrix;
uniform mat4 uInvProjection;
uniform mat4 uCameraWorld;
uniform vec3 uCameraPos;
uniform vec3 uSunDir;      // direction FROM scene TO sun
uniform vec3 uSunColor;    // HDR sun color (already includes intensity)
uniform vec3 uGlowColor;   // ambient fog in-scatter
uniform float uSigma;
uniform float uFalloff;
uniform float uHeightBase;
uniform float uTime;
uniform float uMaxDist;
uniform float uShadowTexel;
uniform float uPhaseG;
uniform float uFogSat;
uniform float uDensityNoise;
uniform float uJitter;
// C：引导系统的体积雾封（最多 3 团；xyz=中心，w=半径）。空气墙由 world 侧合并。
uniform vec4 uSeals[3];
uniform float uSealCount;
uniform float uSealDensity;

float hash12(vec2 p){
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.0-2.0*f);
  float a = hash12(i), b = hash12(i+vec2(1,0)), c = hash12(i+vec2(0,1)), d = hash12(i+vec2(1,1));
  return mix(mix(a,b,f.x), mix(c,d,f.x), f.y);
}
float fbm(vec2 p){
  float v = 0.0, a = 0.5;
  for(int i=0;i<3;i++){ v += a*vnoise(p); p = p*2.07 + 17.3; a *= 0.5; }
  return v;
}

float viewZFromDepth(float d){
  // WebGL [0,1] depth -> negative view-space z
  return (0.07 * 320.0) / ((320.0 - 0.07) * d - 320.0);
}

float sunVisibility(vec3 wp, float ang){
  vec4 sc = uShadowMatrix * vec4(wp, 1.0);
  vec3 uvz = sc.xyz / sc.w;
  if (uvz.x < 0.0 || uvz.x > 1.0 || uvz.y < 0.0 || uvz.y > 1.0 || uvz.z > 1.0 || uvz.z < 0.0) return 0.0;
  // rotated 4-tap PCF: per-step rotation turns shadow-texel blockiness into a
  // fine dither that averages out over the march.
  float ca = cos(ang), sa = sin(ang);
  vec2 o1 = vec2(ca, sa) * uShadowTexel * 1.25;
  vec2 o2 = vec2(-sa, ca) * uShadowTexel * 1.25;
  float z = uvz.z - 0.0008;
  float s = 0.0;
  s += texture(tShadow, vec3(uvz.xy + o1, z));
  s += texture(tShadow, vec3(uvz.xy - o1, z));
  s += texture(tShadow, vec3(uvz.xy + o2, z));
  s += texture(tShadow, vec3(uvz.xy - o2, z));
  return s * 0.25;
}

float phaseHG(float cosT, float g){
  float g2 = g*g;
  return (1.0 - g2) / (4.0 * 3.14159265 * pow(1.0 + g2 - 2.0*g*cosT, 1.5));
}

void main(){
  float depth = texture2D(tDepth, vUv).x;
  // reconstruct the true camera ray through the near/far frustum. Using the
  // raw NDC as a direction is wrong for wide FOV: it makes the fog volume slide
  // against the geometry whenever the view is not centred.
  vec4 vpos = uInvProjection * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec3 viewDir = normalize(vpos.xyz / vpos.w);
  vec3 rayDir = normalize((uCameraWorld * vec4(viewDir, 0.0)).xyz);

  if (depth >= 0.999999) {
    // Sky pixels are never fogged. For open ends of the world where there is
    // no geometry at all, add a dim, never-sun-lit haze fill so holes in the
    // streamed world read as distance fog instead of black voids.
    if (rayDir.y > 0.10) {
      gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
      return;
    }
    gl_FragColor = vec4(uGlowColor * 1.1, 0.90);
    return;
  }
  float vz = viewZFromDepth(depth);
  vec3 camFwd = -normalize((uCameraWorld * vec4(0.0,0.0,-1.0,0.0)).xyz);
  float dist = vz / dot(rayDir, camFwd);
  dist = clamp(dist, 0.0, uMaxDist);

  const int STEPS = 40;
  float stepLen = dist / float(STEPS);
  // stable interleaved-gradient dither (no per-frame flicker, no visible banding)
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * stepLen;
  float t = 0.12 + jitter;

  vec3 scatter = vec3(0.0);
  float trans = 1.0;
  float cosT = dot(rayDir, uSunDir);
  // fairly diffuse phase + a constant multiple-scattering term so the shafts
  // read from every viewing direction, not only when looking into the sun
  float phase = phaseHG(cosT, uPhaseG) * 2.4 + 0.10;

  for (int i = 0; i < STEPS; i++) {
    vec3 wp = uCameraPos + rayDir * t;
    float h = max(0.0, wp.y - uHeightBase);
    float dens = uSigma * exp(-h * uFalloff);
    if (uDensityNoise > 0.0) {
      float n = fbm(vec2(wp.x*0.11 + uTime*0.02, wp.z*0.11 - uTime*0.012) + wp.y*0.07);
      dens *= mix(1.0, 0.35 + n*1.3, uDensityNoise);
    }
    // C：引导雾封 —— 路线外的方向被浓雾堵住（空气墙在雾里兜底，玩家看到的是"白墙"）
    if (uSealCount > 0.5) {
      for (int si = 0; si < 3; si++) {
        if (float(si) >= uSealCount) break;
        vec3 sd = wp - uSeals[si].xyz;
        float sr = max(uSeals[si].w, 1e-3);
        float q = dot(sd, sd) / (sr * sr);
        dens += uSealDensity * max(0.0, 1.0 - q);
      }
    }
    if (dens > 0.00001) {
      float vis = sunVisibility(wp, float(i) * 2.39996323 + jitter * 4.0);
      vec3 sunLight = uSunColor * phase * vis;
      float sl = dot(sunLight, vec3(0.299,0.587,0.114));
      sunLight = mix(vec3(sl), sunLight, uFogSat);
      float stepT = exp(-dens * stepLen);
      float fogAmount = (1.0 - stepT);
      scatter += (sunLight + uGlowColor) * fogAmount * trans;
      trans *= stepT;
    }
    t += stepLen;
    if (trans < 0.01) break;
  }
  // soft-compress the in-scatter so open, fully sun-lit volumes (atriums,
  // bridge lookouts) keep their structure instead of clipping to white
  scatter = scatter / (1.0 + scatter * 0.5);
  gl_FragColor = vec4(scatter, trans);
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

    const dummyDepth = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    dummyDepth.compareFunction = THREE.AlwaysCompare;
    dummyDepth.minFilter = THREE.LinearFilter;
    dummyDepth.magFilter = THREE.LinearFilter;
    this.dummyDepth = dummyDepth;

    this.material = new THREE.ShaderMaterial({
      vertexShader: FOG_VERT,
      fragmentShader: FOG_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDepth: { value: null },
        tShadow: { value: dummyDepth },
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
        uTime: { value: 0 },
        uMaxDist: { value: 90 },
        uShadowTexel: { value: 1 / 2048 },
        uPhaseG: { value: 0.62 },
        uFogSat: { value: 0.45 },
        uDensityNoise: { value: 0.35 },
        uJitter: { value: 0 },
        uSeals: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
        uSealCount: { value: 0 },
        uSealDensity: { value: 0.0 },
      },
    });

    this.rt = null;
    this.frame = 0;
    // tunables (Lead look-dev)
    this.sigmaScale = 1.1;
    this.sunScale = 2.2;
    this.ambScale = 0.13;
  }

  resize(w, h) {
    const fw = Math.max(2, Math.floor(w / 2));
    const fh = Math.max(2, Math.floor(h / 2));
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

  render(sceneRT, camera, engine, envState, time) {
    if (!this.rt) this.resize(sceneRT.width, sceneRT.height);
    const u = this.material.uniforms;
    u.tDepth.value = sceneRT.depthTexture;
    const active = engine._sunAbove ? engine.sun : engine.moon;
    if (active && active.shadow && active.shadow.map && active.shadow.map.depthTexture) {
      u.tShadow.value = active.shadow.map.depthTexture;
      u.uShadowMatrix.value.copy(active.shadow.matrix);
      u.uShadowTexel.value = 1 / active.shadow.mapSize.x;
    } else {
      u.tShadow.value = this.dummyDepth;
    }
    u.uInvProjection.value.copy(camera.projectionMatrixInverse);
    u.uCameraWorld.value.copy(camera.matrixWorld);
    u.uCameraPos.value.setFromMatrixPosition(camera.matrixWorld);
    const d = envState.dir;
    u.uSunDir.value.copy(d.dir).normalize();
    u.uSunColor.value.copy(d.color).multiplyScalar(d.directionalIntensity * 2.1 * (this.sunScale ?? 1));
    u.uGlowColor.value.copy(envState.fogGlow).multiplyScalar(0.07 * (this.ambScale ?? 1));
    u.uSigma.value = envState.fogSigma * (this.sigmaScale ?? 1);
    u.uFalloff.value = envState.fogFalloff;
    u.uTime.value = time;
    u.uJitter.value = (this.frame++ % 64) * 7.13;
    u.uDensityNoise.value = 0.55;
    u.uPhaseG.value = 0.48;
    // C：引导雾封（guide.js 写 guideState.seals）
    const seals = guideState && guideState.active ? guideState.seals : null;
    const nSeal = seals ? Math.min(3, seals.length) : 0;
    u.uSealCount.value = nSeal;
    for (let i = 0; i < nSeal; i++) {
      u.uSeals.value[i].set(seals[i].x, seals[i].y, seals[i].z, seals[i].r);
    }
    u.uSealDensity.value = nSeal ? 0.34 : 0.0;
    this.quad.material = this.material;
    const r = this.renderer;
    r.setRenderTarget(this.rt);
    r.render(this.scene, this.camera);
  }

  get texture() { return this.rt ? this.rt.texture : null; }
}
