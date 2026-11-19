import * as THREE from 'three';
import { MEDIUM } from './fog.js';

/**
 * Dust — airborne dust motes + a few flies for the liminal corridors.
 *
 * Two THREE.Points draws, no render-target dependency, no post-process coupling:
 *   1. dust: additive, depth-tested soft sprites, ~900 particles in a 24x8x24 m
 *      box that wraps around the camera. Sub-pixel..3px at 1080p, slow drift +
 *      per-particle twinkle, brighter close to the camera and when looking toward
 *      the sun/window side (cheap Mie forward-scatter approximation), tinted by
 *      the environment's ambient / sun / lamp colours so it follows time of day.
 *   2. flies: 6 tiny dark specks (normal blend) orbiting erratically in the air
 *      above the camera, near the ceiling-light / window band height. Occasional
 *      flicker and dart. Subtle.
 *
 * All motion runs in the vertex shaders from per-particle random attributes, so
 * update() is a handful of uniform writes (CPU cost ~0.01 ms, GPU ~0.03 ms).
 *
 * Integration (Lead):
 *   import { Dust } from './render/particles.js';
 *   this.dust = new Dust(engine.renderer, engine.scene);
 *   // in the frame loop, after camera/player update:
 *   this.dust.update(engine.camera, dt, env.state);
 *   // env.state may be null -> neutral fallback. dust.enabled = false -> no-op.
 */
const DUST_VERT = /* glsl */`
precision highp float;
${MEDIUM}
uniform float uTime;
uniform vec3 uCamPos;
uniform vec3 uBoxSize;
uniform vec3 uLight;      // environment light tint (HDR-ish)
uniform vec3 uSunDir;     // view direction toward the sun
uniform float uSunPower;  // 0..1 how much forward-scatter to add
uniform float uPixelScale; // internalHeight / 900 (sprite size in pixels)
uniform float uSizePx;
uniform float uIntensity;
uniform float uMaxDist;
attribute vec4 aRand;

varying vec3 vTint;
varying float vSoft;

void main(){
  float t = uTime;
  vec3 bp = position;                      // base position inside [0, box)
  // drift: slow per-particle sine wander + a very gentle global wind
  bp += vec3(
    sin(t * 0.11 + aRand.x * 6.2831) * 0.55,
    sin(t * 0.07 + aRand.y * 6.2831) * 0.35,
    cos(t * 0.09 + aRand.z * 6.2831) * 0.55);
  bp += vec3(0.10, 0.015, 0.05) * t;

  // wrap the box around the camera so dust is always around the player
  vec3 center = uCamPos + vec3(0.0, 1.5, 0.0);
  vec3 rel = mod(bp - center + uBoxSize * 0.5, uBoxSize) - uBoxSize * 0.5;
  vec3 world = center + rel;

  vec4 mv = viewMatrix * vec4(world, 1.0);
  float dist = -mv.z;
  gl_Position = projectionMatrix * mv;

  if (dist < 0.05 || dist > uMaxDist * 1.3) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);   // clip away
    gl_PointSize = 0.0;
    vTint = vec3(0.0);
    vSoft = 0.0;
    return;
  }

  float sizePx = clamp(uSizePx * (1.6 / max(dist, 0.35)), 0.7, 3.2) * uPixelScale;
  gl_PointSize = sizePx;

  // twinkle (per particle speed/phase), strong proximity falloff
  float tw = 0.5 + 0.5 * sin(t * (0.7 + aRand.x * 2.2) + aRand.y * 40.0);
  float prox = pow(clamp(1.0 - dist / uMaxDist, 0.0, 1.0), 1.6);
  float nearFade = smoothstep(0.18, 0.9, dist);

  // cheap forward scatter: dust lights up when the sun/window is behind it
  vec3 viewDir = normalize(world - uCamPos);
  float mie = pow(max(dot(viewDir, uSunDir), 0.0), 4.0) * uSunPower;
  float lit = 0.22 + 0.28 * length(uLight) + 1.5 * mie;

  vTint = uLight * uIntensity * (0.25 + 1.55 * prox) * (0.45 + 0.55 * tw) * nearFade * lit;
  vSoft = pathTransmission(cameraPosition,world);
}
`;

const DUST_FRAG = /* glsl */`
precision highp float;
varying vec3 vTint;
varying float vSoft;
uniform sampler2D tSceneDepth;
void main(){
  if (gl_FragCoord.z > texelFetch(tSceneDepth,ivec2(gl_FragCoord.xy),0).r) discard;
  vec2 q = gl_PointCoord - 0.5;
  float r2 = dot(q, q);
  if (r2 > 0.25) discard;
  float a = smoothstep(0.25, 0.0, r2);
  a *= a;
  gl_FragColor = vec4(vTint * a * vSoft, 1.0);
}
`;

const FLY_VERT = /* glsl */`
precision highp float;
${MEDIUM}
uniform float uTime;
uniform float uPixelScale;
uniform float uSizePx;
uniform float uIntensity;
attribute vec4 aRand;   // x: phase, y: radius, z: speed, w: height bias
// position = world-space anchor (CPU respawns these near the camera / window band)

varying float vAlpha;

void main(){
  float t = uTime;
  float ph = aRand.x * 6.2831;
  float sp = 0.5 + aRand.z * 1.4;

  // erratic orbit: three out-of-phase sines + a slow dart, around the anchor
  vec3 orbit = vec3(
    sin(t * sp * 1.7 + ph),
    sin(t * sp * 2.3 + ph * 1.7) * 0.55,
    cos(t * sp * 1.3 + ph * 0.6)) * (0.2 + aRand.y * 0.45);
  orbit += vec3(sin(t * 0.37 + ph), 0.0, cos(t * 0.29 + ph * 2.0)) * 0.22;
  vec3 world = position + orbit;

  vec4 mv = viewMatrix * vec4(world, 1.0);
  float dist = -mv.z;
  gl_Position = projectionMatrix * mv;

  if (dist < 0.35) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vAlpha = 0.0; return; }

  float fade = smoothstep(0.7, 2.0, dist) * (1.0 - smoothstep(6.5, 9.5, dist));
  float flick = 0.55 + 0.45 * sin(t * 2.1 + ph * 3.0);
  vAlpha = pathTransmission(cameraPosition,world) * clamp(uIntensity * fade * flick * (0.35 + 0.65 * aRand.y), 0.0, 1.0);
  gl_PointSize = clamp(uSizePx * (1.9 / max(dist, 0.6)), 1.0, 3.4) * uPixelScale;
}
`;

const FLY_FRAG = /* glsl */`
precision highp float;
varying float vAlpha;
uniform sampler2D tSceneDepth;
void main(){
  if (gl_FragCoord.z > texelFetch(tSceneDepth,ivec2(gl_FragCoord.xy),0).r) discard;
  vec2 q = gl_PointCoord - 0.5;
  float r2 = dot(q, q);
  if (r2 > 0.25) discard;
  float a = smoothstep(0.25, 0.06, r2);
  gl_FragColor = vec4(vec3(0.015, 0.014, 0.018), a * vAlpha * 0.85);
}
`;

function rand(seed) {
  // deterministic hash so the particle field is stable between reloads
  let t = (seed + 0x6D2B79F5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export class Dust {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.enabled = true;
    this.time = 0;

    this.dustCount = 1100;
    this.flyCount = 6;
    this.boxSize = new THREE.Vector3(24, 8, 24);
    this.dustIntensity = 0.95;
    this.flyIntensity = 1.0;
    this.dustSizePx = 2.4;
    this.flySizePx = 3.6;
    this.maxDist = 16.0;
    this.sunPower = 1.0;

    this.pixelScale = 1.0;
    this._tmp = new THREE.Vector3();
    this._sunDir = new THREE.Vector3(0, 1, 0);
    this._light = new THREE.Color(0.32, 0.32, 0.32);

    if (!renderer || !scene) {
      this._noop = true;
      return;
    }
    this._noop = false;

    // ---- dust ---------------------------------------------------------
    const dGeo = this._buildDustGeometry(this.dustCount);
    this._dustGeo = dGeo;

    this.dustMat = new THREE.ShaderMaterial({
      vertexShader: DUST_VERT,
      fragmentShader: DUST_FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthTest: true,
      depthWrite: false,
      uniforms: {
        uMedium: { value: new THREE.Vector3() }, tSceneDepth: { value: null },
        uTime: { value: 0 },
        uCamPos: { value: new THREE.Vector3() },
        uBoxSize: { value: this.boxSize.clone() },
        uLight: { value: new THREE.Color(0.32, 0.32, 0.32) },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunPower: { value: 1.0 },
        uPixelScale: { value: 1.0 },
        uSizePx: { value: this.dustSizePx },
        uIntensity: { value: this.dustIntensity },
        uMaxDist: { value: this.maxDist },
      },
    });
    this.dustPoints = new THREE.Points(dGeo, this.dustMat);
    this.dustPoints.frustumCulled = false;
    this.dustPoints.renderOrder = 2;
    scene.add(this.dustPoints);

    // ---- flies --------------------------------------------------------
    const fGeo = new THREE.BufferGeometry();
    const fPos = new Float32Array(this.flyCount * 3);
    const fRand = new Float32Array(this.flyCount * 4);
    for (let i = 0; i < this.flyCount; i++) {
      // anchors are respawned around the camera on the CPU; start in front of it
      fPos[i * 3 + 0] = 0;
      fPos[i * 3 + 1] = 2.4;
      fPos[i * 3 + 2] = -2.0 - i * 0.7;
      fRand[i * 4 + 0] = rand(i * 31 + 33);
      fRand[i * 4 + 1] = rand(i * 131 + 55);
      fRand[i * 4 + 2] = rand(i * 8191 + 77);
      fRand[i * 4 + 3] = rand(i * 313 + 99);
    }
    fGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
    fGeo.setAttribute('aRand', new THREE.BufferAttribute(fRand, 4));

    this.flyMat = new THREE.ShaderMaterial({
      vertexShader: FLY_VERT,
      fragmentShader: FLY_FRAG,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      uniforms: {
        uMedium: { value: new THREE.Vector3() }, tSceneDepth: { value: null },
        uTime: { value: 0 },
        uPixelScale: { value: 1.0 },
        uSizePx: { value: this.flySizePx },
        uIntensity: { value: this.flyIntensity },
      },
    });
    this.flyPoints = new THREE.Points(fGeo, this.flyMat);
    this.flyPoints.frustumCulled = false;
    this.flyPoints.renderOrder = 2;
    scene.add(this.flyPoints);

    // flies are world-anchored and respawned around the camera (near the window
    // band / ceiling-lamp height) when they fall behind or out of range
    this._flyState = [];
    for (let i = 0; i < this.flyCount; i++) {
      this._flyState.push({
        anchor: new THREE.Vector3(),
        age: 0,
        spawned: false,
        life: 8 + rand(i * 911 + 5) * 16,
      });
    }
    this._flyFwd = new THREE.Vector3();
    this._flyRight = new THREE.Vector3();
    this._flyUp = new THREE.Vector3();
    this._flyDelta = new THREE.Vector3();
    this._rng = 0x1a2b3c4d;
    this._spawnFly = (i) => {
      const st = this._flyState[i];
      const camPos = this._tmp;
      const fwd = this._flyFwd;
      const right = this._flyRight;
      const up = this._flyUp;
      const rnd = () => {
        // xorshift32 — cheap and enough for spawn variety
        let x = this._rng | 0;
        x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
        this._rng = x | 0;
        return (x >>> 0) / 4294967296;
      };
      const dist = 1.6 + rnd() * 3.4;
      const side = (rnd() * 2 - 1) * 0.85;
      const upOff = 0.45 + rnd() * 1.0;
      st.anchor.copy(camPos).addScaledVector(fwd, dist).addScaledVector(right, side).addScaledVector(up, upOff);
      st.age = 0;
      st.spawned = true;
      st.life = 8 + rnd() * 16;
    };

    // renderer size -> sprite pixel scale (so 1-3 px is 1080p-relative)
    this.setViewportHeight(1080);
  }

  /** 构建一份确定性尘埃几何（位置 + 每粒子随机属性）。画质换档时重建成不同数量。 */
  _buildDustGeometry(count) {
    const n = Math.max(1, count | 0);
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3);
    const rnd = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      pos[i * 3 + 0] = rand(i * 7919 + 13) * this.boxSize.x;
      pos[i * 3 + 1] = rand(i * 104729 + 3) * this.boxSize.y;
      pos[i * 3 + 2] = rand(i * 15485863 + 71) * this.boxSize.z;
      rnd[i * 4 + 0] = rand(i * 31 + 7);
      rnd[i * 4 + 1] = rand(i * 131 + 17);
      rnd[i * 4 + 2] = rand(i * 8191 + 29);
      rnd[i * 4 + 3] = rand(i * 313 + 11);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aRand', new THREE.BufferAttribute(rnd, 4));
    this._dustRand = rnd;
    return geo;
  }

  /** 粒子数（画质档）：重建一次几何，其余运行参数不变。 */
  setParticleCount(count) {
    if (this._noop || !this.dustPoints) return;
    const n = Math.max(80, Math.min(2400, count | 0));
    if (n === this.dustCount) return;
    this.dustCount = n;
    const old = this._dustGeo;
    this._dustGeo = this._buildDustGeometry(n);
    this.dustPoints.geometry = this._dustGeo;
    if (old) old.dispose();
  }

  /**
   * 画质档（quality.js 裁决后调用）：粒子数 1100 / 700 / 380，低档隐藏飞虫、减弱前向散射。
   * 与 post.setQualityTier 同档位（0=低 / 1=中 / 2=高）。
   */
  setQuality(tier) {
    if (this._noop) return;
    const t = tier >= 2 ? 2 : tier <= 0 ? 0 : 1;
    this.qualityTier = t;
    this.setParticleCount(t === 2 ? 1100 : t === 1 ? 700 : 380);
    this.setFliesEnabled(t >= 1);
    this.sunPower = t >= 2 ? 1.0 : 0.8;
  }

  /** Call when the internal render height changes: keep sprite sizes in pixels. */
  setViewportHeight(h) {
    if (this._noop) return;
    this.pixelScale = Math.max(0.5, h / 1080);
    const d = this.dustMat.uniforms;
    const f = this.flyMat.uniforms;
    d.uPixelScale.value = this.pixelScale;
    f.uPixelScale.value = this.pixelScale;
  }

  /**
   * @param {THREE.Camera} camera
   * @param {number} dt seconds
   * @param {object} envState env.state (may be null)
   */
  update(camera, dt, envState) {
    if (this._noop || !this.enabled || !camera) return;
    this.time += Math.min(Math.max(dt || 0, 0), 0.1);

    // camera pose may not have been flushed yet this frame (renderer would do it
    // later), so make sure our matrices are current
    camera.updateMatrixWorld();
    this._tmp.setFromMatrixPosition(camera.matrixWorld);
    const s = envState || null;

    // environment light tint: ambient sky + a little sun + lamps (all HDR)
    let lr = 0.32, lg = 0.32, lb = 0.32;
    if (s) {
      const amb = s.ambSky || s.skyMid;
      const ambI = (s.ambI ?? 0.22) * 1.35;
      if (amb) { lr = amb.r * ambI; lg = amb.g * ambI; lb = amb.b * ambI; }
      const dl = s.dir;
      if (dl && dl.color) {
        const sunI = (dl.directionalIntensity || 0) * 0.055;
        lr += dl.color.r * sunI; lg += dl.color.g * sunI; lb += dl.color.b * sunI;
      }
      const lamp = s.lampColor;
      if (lamp) {
        const lampI = (s.lampPower ?? 0) * 0.035;
        lr += lamp.r * lampI; lg += lamp.g * lampI; lb += lamp.b * lampI;
      }
    }
    this._light.setRGB(lr, lg, lb);

    if (s && s.dir && s.dir.dir) this._sunDir.copy(s.dir.dir).normalize();
    else if (s && s.sunDir) this._sunDir.copy(s.sunDir).normalize();

    const du = this.dustMat.uniforms;
    du.uTime.value = this.time;
    du.uCamPos.value.copy(this._tmp);
    du.uLight.value.copy(this._light);
    du.uSunDir.value.copy(this._sunDir);
    du.uSunPower.value = s && s.sunAbove ? this.sunPower : this.sunPower * 0.25;
    du.uIntensity.value = this.dustIntensity;
    du.uSizePx.value = this.dustSizePx;
    du.uMaxDist.value = this.maxDist;
    du.uPixelScale.value = this.pixelScale;

    const fu = this.flyMat.uniforms;
    fu.uTime.value = this.time;
    fu.uIntensity.value = this.flyIntensity;
    fu.uSizePx.value = this.flySizePx;
    fu.uPixelScale.value = this.pixelScale;

    // ---- flies: respawn world anchors around the camera -----------------
    camera.getWorldDirection(this._flyFwd);
    this._flyRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    this._flyUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const posAttr = this.flyPoints.geometry.attributes.position;
    const camPos = this._tmp;
    let dirty = false;
    for (let i = 0; i < this._flyState.length; i++) {
      const st = this._flyState[i];
      st.age += Math.min(Math.max(dt || 0, 0), 0.1);
      let needSpawn = !st.spawned || st.age > st.life;
      if (!needSpawn) {
        this._flyDelta.copy(st.anchor).sub(camPos);
        const dist = this._flyDelta.length();
        const behind = this._flyDelta.dot(this._flyFwd) < 0.4;
        if (dist > 9.0 || (behind && st.age > 2.5)) needSpawn = true;
      }
      if (needSpawn) {
        this._spawnFly(i);
        dirty = true;
      }
      posAttr.setXYZ(i, st.anchor.x, st.anchor.y, st.anchor.z);
      dirty = true;
    }
    if (dirty) posAttr.needsUpdate = true;
  }

  setIntensity(dust, flies) {
    if (this._noop) return;
    if (dust !== undefined) this.dustIntensity = dust;
    if (flies !== undefined) this.flyIntensity = flies;
  }

  setFliesEnabled(on) {
    if (this._noop) return;
    this.flyPoints.visible = !!on;
  }

  dispose() {
    if (this._noop) return;
    this.scene.remove(this.dustPoints);
    this.scene.remove(this.flyPoints);
    this.dustPoints.geometry.dispose();
    this.flyPoints.geometry.dispose();
    this.dustMat.dispose();
    this.flyMat.dispose();
  }
}

/** Safe factory — returns a working Dust or a harmless no-op. */
export function createDust(renderer, scene) {
  try {
    return new Dust(renderer, scene);
  } catch (e) {
    return {
      enabled: false,
      setViewportHeight() {},
      update() {},
      setIntensity() {},
      setFliesEnabled() {},
      dispose() {},
    };
  }
}
