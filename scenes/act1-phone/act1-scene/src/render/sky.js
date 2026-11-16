import * as THREE from 'three';
import { env } from '../env.js';

/**
 * Procedural sky rendered into an HDR cubemap (refreshed when the sun moves or
 * slowly for cloud drift). Contains: layered atmosphere gradient, warm Mie glow
 * around the sun, sun disc + halo, two layers of domain-warped fbm clouds with
 * sun-lit edges / silver lining / soft shadowed bases, a moon disc at night,
 * a star field with brightness variation + twinkle + a faint milky band, and
 * atmospheric dithering against 8-bit banding.
 *
 * Cubemap is 1024 (was 512) and only re-rendered when the sun moves or every
 * ~2 s (see update()), so the per-frame cost stays zero.
 *
 * The cloud shader early-outs below the horizon (that half of the cube is cheap
 * fog gradient) to keep the refresh cost down on integrated GPUs.
 */
const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_FRAG = /* glsl */`
precision highp float;
varying vec3 vDir;

uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform vec3 uSunColor;
uniform vec3 uSkyTop;
uniform vec3 uSkyMid;
uniform vec3 uSkyHorizon;
uniform vec3 uCloudLit;
uniform vec3 uCloudDark;
uniform vec3 uFog;
uniform float uTime;
uniform float uSunVisible;
uniform float uStar;
uniform float uHaze;
uniform float uSunI;
uniform float uMoonI;
uniform float uNight;
uniform float uElevation;

// ---------------------------------------------------------------------------
// noise
// ---------------------------------------------------------------------------
float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float hash31(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }

float noise2(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm4(vec2 p){
  float v = 0.0, a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p = rot * p * 2.03 + 11.7;
    a *= 0.5;
  }
  return v;
}

float fbm3(vec2 p){
  float v = 0.0, a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 3; i++) {
    v += a * noise2(p);
    p = rot * p * 2.07 + 17.3;
    a *= 0.5;
  }
  return v;
}

float fbm2(vec2 p){
  float v = 0.0, a = 0.55;
  for (int i = 0; i < 2; i++) {
    v += a * noise2(p);
    p = p * 2.09 + 13.1;
    a *= 0.45;
  }
  return v;
}

// ---------------------------------------------------------------------------
// atmosphere
// ---------------------------------------------------------------------------
vec3 skyGradient(vec3 d){
  float h = d.y;
  float up = clamp(h, 0.0, 1.0);

  // horizon -> mid -> zenith, with an extra warm haze band hugging the horizon
  vec3 col = mix(uSkyHorizon, uSkyMid, smoothstep(0.015, 0.24, up));
  col = mix(col, uSkyTop, smoothstep(0.2, 0.8, up));

  float band = exp(-max(h, 0.0) * 7.5) * smoothstep(-0.06, 0.015, h);
  col = mix(col, uFog * 0.9 + uSkyHorizon * 0.25, band * 0.45 * uHaze);

  // below the horizon: settle into fog (only visible through gaps/roof edges)
  col = mix(uFog * 0.82, col, smoothstep(-0.22, 0.0, h));

  // anti-solar warm band: low sun lights the opposite horizon
  if (uElevation < 14.0 && uElevation > -8.0) {
    vec3 sunXZ = normalize(vec3(uSunDir.x, 0.0, uSunDir.z) + vec3(1e-4));
    float anti = max(dot(normalize(vec3(d.x, 0.0, d.z) + vec3(1e-4)), -sunXZ), 0.0);
    float lift = smoothstep(14.0, 0.0, uElevation);
    col += uSunColor * pow(anti, 3.0) * exp(-max(h, 0.0) * 6.0) * 0.06 * lift * smoothstep(-0.05, 0.04, h) * uHaze;
  }
  return col;
}

vec3 sunScatter(vec3 d, float sol){
  float s = max(sol, 0.0);
  vec3 c = uSunColor * uSunI;
  // wide Mie glow + tight forward glow
  vec3 col = c * uHaze * (0.05 * pow(s, 2.0) + 0.20 * pow(s, 12.0) + 0.60 * pow(s, 220.0));

  float ang = acos(clamp(sol, -1.0, 1.0));
  // solar disc ~0.62 deg radius with limb darkening
  float disk = smoothstep(0.0135, 0.0088, ang);
  float limb = smoothstep(0.0135, 0.0025, ang);
  col += c * disk * (34.0 + 26.0 * limb) * uSunVisible;
  // aureole just outside the disc
  col += c * exp(-ang * 26.0) * 1.9 * uSunVisible * uHaze;
  return col;
}

vec3 moonScatter(vec3 d, float mdot){
  float ang = acos(clamp(mdot, -1.0, 1.0));
  vec3 c = vec3(0.74, 0.83, 1.0);
  float disk = smoothstep(0.0110, 0.0072, ang);
  // a little surface variation so the moon is not a flat sticker
  float mott = 0.82 + 0.18 * hash31(floor(d * 900.0));
  vec3 col = c * disk * 8.5 * mott * uMoonI;
  col += vec3(0.42, 0.52, 0.78) * exp(-ang * 17.0) * 0.7 * uMoonI;
  col += vec3(0.30, 0.40, 0.68) * exp(-ang * 5.0) * 0.12 * uMoonI;
  return col;
}

// premultiplied cloud colour, alpha = coverage
vec4 clouds(vec3 d, float sol){
  if (d.y < 0.012) return vec4(0.0);

  float t = 1.0 / d.y;
  vec2 p = d.xz * t;

  // layer 1: cumulus, one cheap warp + 4 octaves of billowy detail.
  // Base scale chosen so the finest octave is a few degrees across — big soft
  // forms up close but still reading as cloud texture, not blur.
  vec2 p1 = p * 1.05 + vec2(uTime * 0.0018, uTime * 0.0008);
  float w1 = noise2(p1 * 0.35 + 4.3);
  float base = fbm4(p1 + vec2(w1 * 0.8 - 0.4, w1 * 0.55 - 0.28));
  // layer 2: higher-frequency wisps modulate the coverage for broken edges
  vec2 p2 = p * 2.5 + vec2(-uTime * 0.0010, uTime * 0.0020);
  float det = fbm2(p2) * 0.9 + noise2(p * 6.0 + 3.7) * 0.12;
  float shape = base * 0.80 + det * 0.42 + w1 * 0.05;
  float cov1 = smoothstep(0.56, 0.72, shape);

  float dens = cov1;
  if (dens < 0.004) return vec4(0.0);

  // shading: thin edges catch the sun, thick bases are soft/shadowed (keep the
  // bodies luminous — they are white clouds in a bright sky, not smoke)
  float thick = smoothstep(0.4, 1.0, dens);
  vec3 col = mix(uCloudLit * 1.04, uCloudDark, thick * 0.5);
  // internal texture: the same detail noise that shapes the edges also shades
  // the bodies so they don't read as flat airbrushed blobs
  float tex = clamp(det * 1.4 + w1 * 0.6, 0.0, 1.2);
  col *= 0.88 + 0.24 * tex;
  // sun-facing bias: the side toward the sun is brighter / warmer
  vec3 sunFlat = normalize(vec3(uSunDir.x, 0.18, uSunDir.z) + vec3(1e-4));
  float facing = pow(max(dot(normalize(vec3(d.x, 0.22, d.z)), sunFlat), 0.0), 3.0);
  col = mix(col, uCloudLit * 1.18, facing * 0.38);
  // silver lining on medium-density edges looking toward the sun
  float edge = smoothstep(0.32, 0.55, dens) * (1.0 - smoothstep(0.7, 0.95, dens));
  col += uSunColor * edge * pow(max(sol, 0.0), 5.0) * 0.7 * uHaze * uSunI * 0.4;
  // forward scatter through the cloud
  col += uSunColor * dens * pow(max(sol, 0.0), 4.0) * 0.1 * uHaze * uSunI;

  // aerial perspective: clouds dissolve into the horizon haze
  float horizonFade = smoothstep(0.012, 0.14, d.y);
  col = mix(uFog * 0.92, col, smoothstep(0.0, 0.5, horizonFade));
  float alpha = clamp(dens * (0.6 + 0.4 * horizonFade), 0.0, 1.0);
  return vec4(col * alpha, alpha);
}

vec3 stars(vec3 d){
  if (uStar < 0.01) return vec3(0.0);
  // Cells are ~0.6 deg so a star's glow is a couple of cube texels wide instead
  // of vanishing below one texel (which made the old field look sparse).
  vec3 p = d * 160.0;
  vec3 cell = floor(p);
  vec3 f = fract(p) - 0.5;
  float h = hash31(cell);
  float exists = step(0.9955, h);
  vec3 jitter = vec3(hash31(cell + 1.3), hash31(cell + 2.7), hash31(cell + 5.1)) - 0.5;
  float r = length(f - jitter * 0.9);
  float core = exp(-r * r * 15.0);
  float tw = 0.62 + 0.38 * sin(uTime * (1.1 + h * 3.0) + h * 55.0);
  float bright = 0.16 + pow(fract(h * 137.0), 6.0) * 2.2;
  float band = exp(-pow(dot(d, normalize(vec3(0.15, 0.55, 0.82))) / 0.30, 2.0));
  float up = smoothstep(0.0, 0.32, d.y);
  vec3 tint = mix(vec3(0.72, 0.82, 1.0), vec3(1.0, 0.88, 0.72), fract(h * 31.7));
  return tint * exists * core * tw * bright * (1.0 + band * 1.8) * up * uStar;
}

void main(){
  vec3 d = normalize(vDir);
  float sol = dot(d, normalize(uSunDir));
  float mdot = dot(d, normalize(uMoonDir));

  vec3 col = skyGradient(d);
  col += sunScatter(d, sol);
  col += moonScatter(d, mdot);

  // clouds only above the horizon (half of the cube is cheap)
  float cloudOcc = 0.0;
  if (d.y > 0.012) {
    vec4 cl = clouds(d, sol);
    col = col * (1.0 - cl.a) + cl.rgb;
    cloudOcc = cl.a;
  }
  // stars are occluded by cloud cover (but a few shine through thin wisps)
  col += stars(d) * (1.0 - cloudOcc * 0.93);

  // atmospheric dithering (kills 8-bit banding in the gradient after tonemap)
  float dith = (hash21(gl_FragCoord.xy + fract(uTime) * 731.0) - 0.5) * 0.006;
  gl_FragColor = vec4(max(col + dith, 0.0), 1.0);
}
`;

export class Sky {
  constructor(renderer) {
    this.renderer = renderer;
    this.size = 768;
    this.rt = new THREE.WebGLCubeRenderTarget(this.size, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      generateMipmaps: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.camera = new THREE.CubeCamera(0.1, 1000, this.rt);
    this.scene = new THREE.Scene();
    this.material = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunColor: { value: new THREE.Color(1, 1, 1) },
        uSkyTop: { value: new THREE.Color() },
        uSkyMid: { value: new THREE.Color() },
        uSkyHorizon: { value: new THREE.Color() },
        uCloudLit: { value: new THREE.Color() },
        uCloudDark: { value: new THREE.Color() },
        uFog: { value: new THREE.Color() },
        uTime: { value: 0 },
        uSunVisible: { value: 1 },
        uStar: { value: 0 },
        uHaze: { value: 1 },
        uSunI: { value: 1 },
        uMoonI: { value: 0 },
        uNight: { value: 0 },
        uElevation: { value: 5 },
      },
    });
    this.sphere = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 20), this.material);
    this.sphere.frustumCulled = false;
    this.scene.add(this.sphere);
    this.lastEnvVersion = -1;
    this.lastSun = -999;
    this.lastUpdate = -999;
    this.time = 0;
    this.updateMs = 0;
  }

  update(envState, time, force = false) {
    this.time = time;
    const du = this.material.uniforms;
    const sunMoved = Math.abs(envState.elevation - this.lastSun) > 0.05;
    const periodic = time - this.lastUpdate > 2.0;
    if (!force && !sunMoved && !periodic) return;
    this.lastSun = envState.elevation;
    this.lastUpdate = time;

    du.uSunDir.value.copy(envState.sunDir).normalize();
    du.uMoonDir.value.copy(envState.moonDir).normalize();
    du.uSunColor.value.copy(envState.sunColor);
    du.uSkyTop.value.copy(envState.skyTop);
    du.uSkyMid.value.copy(envState.skyMid);
    du.uSkyHorizon.value.copy(envState.skyHorizon);
    du.uCloudLit.value.copy(envState.cloudLit);
    du.uCloudDark.value.copy(envState.cloudDark);
    du.uFog.value.copy(envState.fogColor);
    du.uTime.value = time;

    // fade the disc out as the sun crosses the horizon instead of popping
    const elev = envState.elevation;
    du.uSunVisible.value = THREE.MathUtils.clamp((elev + 1.2) / 3.2, 0, 1);
    du.uElevation.value = elev;
    du.uSunI.value = Math.max(0.05, (envState.sunColor.r + envState.sunColor.g + envState.sunColor.b) / 3) * (envState.sunAbove ? 1 : 0.1);
    du.uMoonI.value = envState.night;
    du.uStar.value = envState.star;
    du.uHaze.value = envState.haze;
    du.uNight.value = envState.night;

    const t0 = performance.now();
    this.camera.update(this.renderer, this.scene);
    this.updateMs = performance.now() - t0;
  }
}
