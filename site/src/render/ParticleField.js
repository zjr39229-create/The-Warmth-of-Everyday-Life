import * as THREE from "three";

/**
 * Pixel-ink point renderer with two independently fadeable layers.
 *
 * A = the current street. B = the street ahead during a continuous forward
 * transition. Both use the same hard-square, depth-tested pixel grain; B is
 * pushed deeper into the scene and approaches while the camera flies forward,
 * so a new street emerges out of the point cloud instead of being cut in.
 */

const vertexShader = /* glsl */ `
precision highp float;

attribute vec3 aPosA;
attribute vec3 aColorA;
attribute vec3 aScaleA;
attribute vec4 aRotA;
attribute float aOpA;
attribute float aSeedA;
attribute vec3 aPosB;
attribute vec3 aColorB;
attribute vec3 aScaleB;
attribute vec4 aRotB;
attribute float aOpB;

uniform float uLayer;
uniform float uZOffset;
uniform float uDepthStretch;
uniform float uCrossOpacity;
uniform float uSettle;
uniform float uTravel;
uniform float uIdle;
uniform float uFocusYaw;
uniform float uFocusStrength;
uniform float uTime;
uniform vec2 uFocal;
uniform vec2 uResolution;
uniform vec2 uLogRange;
uniform float uSizeScale;
uniform float uMinSize;
uniform float uMaxSize;
uniform float uPixelRatio;
uniform float uAngle;

varying vec3 vColor;
varying float vOpacity;
varying float vStretch;
varying float vSeed;
varying vec2 vLocal;
varying float vViewZ;

const float PI = 3.141592653589793;

void main() {
  bool isB = uLayer > 0.5;
  vec3 pos = isB ? aPosB : aPosA;
  vec3 col = isB ? aColorB : aColorA;
  vec3 scaleU = isB ? aScaleB : aScaleA;
  float opacity = isB ? aOpB : aOpA;
  float seed = aSeedA;
  float t = uTime;

  if (isB) {
    // the incoming street first appears as a depth-extruded version of itself;
    // as the camera closes in, the stretch relaxes to 1 and it becomes the
    // standard projection again
    pos.z *= uDepthStretch;
    pos.z += (seed - 0.5) * (uDepthStretch - 1.0) * 3.0;
    pos.z += uZOffset;
  }

  // gentle ink drift; during a flight the old street streams past the camera
  vec3 drift = vec3(
    sin(seed * 31.0 + t * 0.9 + pos.y * 0.25),
    cos(seed * 23.0 + t * 0.7 + pos.x * 0.22),
    sin(seed * 17.0 + t * 0.55 + pos.x * 0.18)
  );
  float angularDistance = abs(atan(-pos.x, -pos.z) - uFocusYaw);
  float attention = (1.0 - smoothstep(0.04, 0.2, angularDistance)) * uFocusStrength;
  pos += drift * (uIdle * (1.0 - attention) + uTravel * (0.15 + 0.85 * seed));

  // a tiny lateral scatter when a new street arrives — no whirlpool rotation
  if (!isB && uSettle > 0.001) {
    pos.x += (seed - 0.5) * uSettle * 0.9;
    pos.y += (fract(seed * 7.13) - 0.5) * uSettle * 0.6;
  }

  vec4 viewPos = viewMatrix * vec4(pos, 1.0);
  vViewZ = viewPos.z;
  if (viewPos.z > -0.15) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  vec3 s = exp(mix(vec3(uLogRange.x), vec3(uLogRange.y), scaleU));

  vec4 clip = projectionMatrix * viewPos;
  vec2 ndc = clip.xy / max(clip.w, 0.0001);
  vec2 aspect = vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
  vec2 radial = normalize(ndc * aspect + vec2(1e-5));
  vec2 tangent = vec2(-radial.y, radial.x);

  // fixed optical footprint: grain size follows gaussian scale at depth, but is
  // clamped hard so the field stays a pixel lattice instead of a soft ellipse
  float worldSize = max(s.x, max(s.y, s.z));
  float projected = worldSize * uFocal.y / max(-viewPos.z, 0.1);
  float px = clamp(projected * uSizeScale, uMinSize, uMaxSize) * uPixelRatio;

  // off-axis motion streaks: each grain stretches along the radial direction
  float stretch = 1.0 + uAngle * 2.6;
  vec2 corner = position.xy;
  vec2 offsetPx = (radial * corner.x * stretch + tangent * corner.y) * px;
  clip.xy += offsetPx * (2.0 / uResolution) * clip.w;
  gl_Position = clip;

  vLocal = corner;
  vStretch = stretch;
  vColor = col;
  vOpacity = opacity * uCrossOpacity * smoothstep(0.05, 1.0, -viewPos.z);
  vSeed = seed;
}
`;

const fragmentShader = /* glsl */ `
precision highp float;

uniform float uBrightness;
uniform float uGlobalFade;
uniform vec3 uWarm;
uniform float uAngle;
uniform float uTime;
uniform float uDither;
uniform float uAlpha;
uniform float uGrainAmt;

varying vec3 vColor;
varying float vOpacity;
varying float vStretch;
varying float vSeed;
varying vec2 vLocal;
varying float vViewZ;

float bayer4(vec2 p) {
  mat4 bm = mat4(
    0.0, 8.0, 2.0, 10.0,
    12.0, 4.0, 14.0, 6.0,
    3.0, 11.0, 1.0, 9.0,
    15.0, 7.0, 13.0, 5.0
  );
  int x = int(mod(p.x, 4.0));
  int y = int(mod(p.y, 4.0));
  return bm[x][y] / 16.0;
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  // hard square grain; no smooth gaussian falloff
  if (max(abs(vLocal.x), abs(vLocal.y)) > 1.0) discard;

  // at rest the grain is solid; off-axis it breaks into sparse ink spray
  float dither = uAngle * 0.55 * uDither;
  if (dither > 0.001 && hash21(gl_FragCoord.xy * 0.7 + vSeed * 53.0) < dither) discard;

  vec3 col = vColor;

  // far ink settles into the warm paper atmosphere
  float haze = smoothstep(90.0, 330.0, -vViewZ);
  col = mix(col, uWarm * 0.42, haze * 0.32);

  // pixel grain + warm lift
  float grain = hash21(gl_FragCoord.xy * 0.5 + vSeed * 91.0);
  col *= 0.975 + grain * 0.05 * uGrainAmt;
  col = pow(max(col, 0.0), vec3(0.94, 0.98, 1.03));
  col *= uBrightness;
  col = mix(col, col * vec3(1.05, 1.0, 0.9), 0.35);
  col = mix(col, uWarm, 0.02);

  gl_FragColor = vec4(col * uGlobalFade, uAlpha * vOpacity);
}
`;

const MAX_POINTS = 300000;

function baseUniforms(layer) {
  return {
    uLayer: { value: layer },
    uZOffset: { value: 0 },
    uDepthStretch: { value: 1 },
    uCrossOpacity: { value: layer === 0 ? 1 : 0 },
    uSettle: { value: 0 },
    uTravel: { value: 0 },
    uIdle: { value: 0.014 },
    uFocusYaw: { value: 0 },
    uFocusStrength: { value: 0 },
    uTime: { value: 0 },
    uFocal: { value: new THREE.Vector2(1070, 1070) },
    uResolution: { value: new THREE.Vector2(1920, 1080) },
    uLogRange: { value: new THREE.Vector2(-8.0, 0.6) },
    uSizeScale: { value: 1.15 },
    uMinSize: { value: 1.7 },
    uMaxSize: { value: 5.0 },
    uPixelRatio: { value: 1 },
    uBrightness: { value: 1.05 },
    uGlobalFade: { value: 1 },
    uWarm: { value: new THREE.Color("#2a1f16") },
    uAngle: { value: 0 },
    uDither: { value: 1.0 },
    uAlpha: { value: 1.0 },
    uGrainAmt: { value: 1.0 },
  };
}

export class ParticleField {
  constructor() {
    this.count = 0;
    this.quality = 1;
    this.travel = 0;
    this.time = 0;

    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0],
        3,
      ),
    );
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    geo.instanceCount = 0;
    this.geo = geo;

    this.attrs = {
      aPosA: new THREE.InstancedBufferAttribute(
        new Float32Array(MAX_POINTS * 3),
        3,
      ).setUsage(THREE.DynamicDrawUsage),
      aColorA: new THREE.InstancedBufferAttribute(
        new Uint8Array(MAX_POINTS * 3),
        3,
        true,
      ).setUsage(THREE.DynamicDrawUsage),
      aScaleA: new THREE.InstancedBufferAttribute(
        new Uint8Array(MAX_POINTS * 3),
        3,
        true,
      ).setUsage(THREE.DynamicDrawUsage),
      aRotA: new THREE.InstancedBufferAttribute(
        new Int8Array(MAX_POINTS * 4),
        4,
        true,
      ).setUsage(THREE.DynamicDrawUsage),
      aOpA: new THREE.InstancedBufferAttribute(
        new Uint8Array(MAX_POINTS),
        1,
        true,
      ).setUsage(THREE.DynamicDrawUsage),
      aSeedA: new THREE.InstancedBufferAttribute(
        new Uint8Array(MAX_POINTS),
        1,
        true,
      ).setUsage(THREE.DynamicDrawUsage),
      aPosB: new THREE.InstancedBufferAttribute(
        new Float32Array(MAX_POINTS * 3),
        3,
      ).setUsage(THREE.DynamicDrawUsage),
      aColorB: new THREE.InstancedBufferAttribute(
        new Uint8Array(MAX_POINTS * 3),
        3,
        true,
      ).setUsage(THREE.DynamicDrawUsage),
      aScaleB: new THREE.InstancedBufferAttribute(
        new Uint8Array(MAX_POINTS * 3),
        3,
        true,
      ).setUsage(THREE.DynamicDrawUsage),
      aRotB: new THREE.InstancedBufferAttribute(
        new Int8Array(MAX_POINTS * 4),
        4,
        true,
      ).setUsage(THREE.DynamicDrawUsage),
      aOpB: new THREE.InstancedBufferAttribute(
        new Uint8Array(MAX_POINTS),
        1,
        true,
      ).setUsage(THREE.DynamicDrawUsage),
    };
    Object.entries(this.attrs).forEach(([name, attr]) =>
      geo.setAttribute(name, attr),
    );

    this.uniA = baseUniforms(0);
    this.uniB = baseUniforms(1);
    this.uniforms = this.uniA;

    const makeMat = (uniforms, order) => {
      const m = new THREE.ShaderMaterial({
        uniforms,
        vertexShader,
        fragmentShader,
        transparent: true,
        depthTest: true,
        depthWrite: order === 2,
        side: THREE.DoubleSide,
      });
      return m;
    };

    this.materialA = makeMat(this.uniA, 2);
    this.materialB = makeMat(this.uniB, 1);
    this.material = this.materialA;

    this.mesh = new THREE.Mesh(geo, this.materialA);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 2;

    this.meshB = new THREE.Mesh(geo, this.materialB);
    this.meshB.frustumCulled = false;
    this.meshB.matrixAutoUpdate = false;
    this.meshB.renderOrder = 1;
    this.meshB.visible = false;

    this.crossA = 1;
    this.crossB = 0;
  }

  get meshes() {
    return [this.meshB, this.mesh];
  }

  setScene(data) {
    this.count = data.count;
    this._write(
      data,
      this.attrs.aPosA,
      this.attrs.aColorA,
      this.attrs.aScaleA,
      this.attrs.aRotA,
      this.attrs.aOpA,
      this.attrs.aSeedA,
    );
    this._write(
      data,
      this.attrs.aPosB,
      this.attrs.aColorB,
      this.attrs.aScaleB,
      this.attrs.aRotB,
      this.attrs.aOpB,
      null,
    );
    this.geo.instanceCount = Math.floor(this.count * this.quality);
    this.setCrossfade(1, 0);
    this.setBOffset(0);
    this.setSettle(0);
    this.endFlight();
  }

  setNext(data) {
    this._write(
      data,
      this.attrs.aPosB,
      this.attrs.aColorB,
      this.attrs.aScaleB,
      this.attrs.aRotB,
      this.attrs.aOpB,
      null,
    );
    this.nextData = data;
  }

  beginFlight() {
    this.meshB.visible = true;
    this.materialA.depthWrite = false;
    this.materialB.depthWrite = false;
    this.setDepthStretch(1);
    this.setCrossfade(1, 0.0);
  }

  endFlight() {
    this.meshB.visible = false;
    this.materialA.depthWrite = true;
    this.materialB.depthWrite = false;
    this.setBOffset(0);
    this.setDepthStretch(1);
  }

  commitNext() {
    if (!this.nextData) return;
    const d = this.nextData;
    this._write(
      d,
      this.attrs.aPosA,
      this.attrs.aColorA,
      this.attrs.aScaleA,
      this.attrs.aRotA,
      this.attrs.aOpA,
      this.attrs.aSeedA,
    );
    this.count = d.count;
    this.geo.instanceCount = Math.floor(this.count * this.quality);
    this.setCrossfade(1, 0);
    this.setSettle(0);
    this.endFlight();
  }

  _write(data, pos, color, scale, rot, op, seed) {
    pos.array.set(data.positions);
    pos.needsUpdate = true;
    color.array.set(data.colors);
    color.needsUpdate = true;
    if (scale) {
      scale.array.set(data.scales);
      scale.needsUpdate = true;
    }
    rot.array.set(data.rots);
    rot.needsUpdate = true;
    op.array.set(data.opacity);
    op.needsUpdate = true;
    if (seed) {
      seed.array.set(data.seed);
      seed.needsUpdate = true;
    }
  }

  setPixelRatio(dpr, w, h) {
    for (const u of [this.uniA, this.uniB]) {
      u.uPixelRatio.value = dpr;
      u.uResolution.value.set(w, h);
    }
  }

  setQuality(q) {
    this.quality = q;
    this.geo.instanceCount = Math.floor(this.count * q);
  }

  setSettle(v) {
    this.uniA.uSettle.value = v;
  }
  setTravel(v) {
    this.travel = v;
    this.uniA.uTravel.value = v;
    this.uniB.uTravel.value = v;
  }
  setFade(v) {
    this.uniA.uGlobalFade.value = v;
    this.uniB.uGlobalFade.value = v;
  }
  setAngle(v) {
    this.uniA.uAngle.value = v;
    this.uniB.uAngle.value = v;
  }
  setCrossfade(a, b) {
    this.crossA = a;
    this.crossB = b;
    this.uniA.uCrossOpacity.value = a;
    this.uniB.uCrossOpacity.value = b;
  }
  setBOffset(v) {
    this.uniB.uZOffset.value = v;
  }
  setDepthStretch(v) {
    this.uniB.uDepthStretch.value = v;
  }

  update(dt, camera, time) {
    this.time = time;
    this.travel *= Math.pow(0.06, Math.min(dt, 0.05));
    const proj = camera.projectionMatrix.elements;
    const w = this.uniA.uResolution.value.x;
    const h = this.uniA.uResolution.value.y;
    const fx = 0.5 * w * proj[0];
    const fy = 0.5 * h * proj[5];
    for (const u of [this.uniA, this.uniB]) {
      u.uTime.value = time;
      u.uTravel.value = this.travel;
      u.uIdle.value = 0.012 + 0.006 * Math.sin(time * 0.4);
      u.uFocal.value.set(fx, fy);
    }
  }
}
