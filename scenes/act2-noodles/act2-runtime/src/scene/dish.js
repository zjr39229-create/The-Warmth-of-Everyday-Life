// 料碟加料：抬碟 → 抛洒 → 回正放下；粒子**走场景实时受光**，落碗的料会被吃面吃掉一半
//
//   0.0 – 0.5 s  料碟抬起 6 cm + 朝碗倾斜 20°（"有人在动手"的因果）
//   0.5 – 1.5 s  80 颗粒子沿弧线飞进碗（辣椒 62% / 葱花 38%，大小/透明度/出发先后都错开）
//   1.5 – 2.0 s  料碟回正 + 轻轻放下；落碗那一刻往碗里追加一层永久料
//   吃面时        碗里的料**随机缓慢消失一半**（eatAway）
//
// 两个关键接线（2026-11-21）：
//   ① 受光：自己算不出一套和场景一致的光，所以**每帧从场景里找一份 lit 材质**，
//      把它的光照 uniform（uLAmb/uLKeyC/uLKeyD/uLSgnC/uLSgnD/环境半球/up/暴露/fog）
//      原样抄过来（bindLight + _mirrorLight）。场景换灯、mood 变亮、tune 调 lit，粒子跟着变。
//   ② 时间 uniform 叫 `uFxT`：`gfx/stage.js` 每帧会给所有点云材质写 `uTime = 全局秒数`，
//      撞名的话动画会被覆盖成绝对时间 —— 之前两段粒子"从来没显示过"就是这个原因。
import * as THREE from 'three';
import { RIG } from '../gfx/lightrig.js';

const PI = Math.PI;
const LIFT_SEC = 0.5;      // 抬碟
const FLY_SEC = 1.0;       // 抛洒
const SETTLE_SEC = 0.5;    // 回正放下
const LIFT_H = 0.060;      // 抬起高度（米）
const TILT_DEG = 20;       // 倾斜角度（朝碗那侧压低）
const FLOAT_AMP = 0.006;   // 碗里料的自由漂浮幅度（米）——场景 drift 是 0.012，这里小一半
const SINK_PER_BITE = 0.006; // 每吃一口，剩下一半的料整体往下沉（米）

// 逐帧从参考材质抄过来的光照 uniform（名字 → 类型）
const LIGHT_VEC3 = ['uLAmb', 'uLKeyC', 'uLKeyD', 'uLSgnC', 'uLSgnD', 'uLEnv', 'uLEnvUp', 'uLEnvDown', 'uLUp'];
const LIGHT_FLOAT = ['uLKeyI', 'uLSgnI', 'uLHem', 'uLDir', 'uLWrap', 'uLitGain'];

const VERT = /* glsl */`
precision highp float;
in vec3 position; in vec3 aCol; in float aJit; in float aLife; in float aAlpha; in float aOp;
uniform vec3 uEye,uRight,uUp,uFwd,uFrom,uTo;
uniform float uFxT,uFocal,uW,uH,uDpr,uFly,uStag;
// 漂：uTime 是 stage 每帧写的全局秒数（只读、不自己写）；uFloatAmp 是碗里料的漂浮幅度（米）
uniform float uTime, uFloatAmp;
out vec3 vC; out float vA; out vec3 vP; out float vRnd;
void main(){
  vec3 p;
  float sz;
  if (uFly > 0.5) {
    // 出发先后错开：aJit 小的先走，aJit 大的晚 0.4 个行程出发（"一把撒出去"不是一个整体）
    float t = clamp((uFxT - uStag * aJit) / (1.0 - uStag), 0.0, 1.0);
    p = mix(uFrom, uTo, t);
    p += uUp * (sin(3.14159 * t) * (0.060 + 0.050 * aLife));
    p += uRight * (aJit - 0.5) * (0.038 + 0.038 * aLife);
    p += uFwd * (aLife - 0.5) * 0.040;
    vA = aOp * smoothstep(0.0, 0.10, t) * smoothstep(1.0, 0.80, t);
    // 大小不一：8 ~ 24 px（pow 让小的偏多、大的偏少，像真的碎屑）
    sz = 8.0 + 16.0 * pow(aLife, 1.6);
    sz *= (1.0 - 0.30 * t);
  } else {
    // 碗里的料不钉死：三轴正弦 + 每颗自己的相位（和 gfx/materials.js 的 drift 同一个做法）
    float seed = aJit;
    // 每颗自己的速度（0.55~1.45 倍）：相位不同 + 频率不同 ⇒ 不会排成同一个节拍
    float spd = 0.55 + 0.90 * aLife;
    vec3 dr = vec3(
      sin(seed * 57.0 + uTime * 0.90 * spd + position.y * 0.9),
      cos(seed * 41.0 + uTime * 0.70 * spd + position.x * 0.8),
      sin(seed * 33.0 + uTime * 0.55 * spd + position.x * 0.7));
    p = position + dr * uFloatAmp;
    vA = aAlpha * aOp;
    sz = 4.0 + 11.0 * pow(aLife, 1.5);
  }
  vec3 q = p - uEye; float z = dot(q, uFwd);
  if (z <= 0.05 || vA <= 0.001) { gl_Position = vec4(2.0); gl_PointSize = 0.0; vA = 0.0; return; }
  // 近处更大：1/z 稍微放大，贴脸的颗粒不会缩成一点
  sz *= clamp(0.55 / max(z, 0.12), 0.75, 1.6) * uDpr;
  gl_PointSize = clamp(sz, 3.0, 44.0);
  vec2 scr = vec2(uFocal * dot(q,uRight) / z, uFocal * dot(q,uUp) / z);
  gl_Position = vec4(scr.x/(uW*0.5), scr.y/(uH*0.5), 0.0, 1.0);
  vC = aCol; vP = p; vRnd = aLife;
}`;

// 片段：按 gl_PointCoord 造一个**球面法线**，用场景同一套光照算色 —— 于是颗粒有明暗面，
// 不是一块高亮的纯色贴片。公式与 gfx/materials.js 的 litShade() 同构（省掉 AO/阴影/反弹）。
const FRAG = /* glsl */`
precision highp float;
in vec3 vC; in float vA; in vec3 vP; in float vRnd;
uniform vec3 uEye,uRight,uUp,uFwd;
uniform vec3 uLAmb, uLKeyC, uLKeyD, uLSgnC, uLSgnD;
uniform float uLKeyI, uLSgnI, uLHem, uLDir, uLitGain;
uniform vec3 uLEnv, uLEnvUp, uLEnvDown, uLUp;
uniform float uFxExp, uFxFog;
out vec4 o;
void main(){
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(d, d);
  if (r2 > 1.0) discard;
  // 屏幕空间球 → 世界法线（屏幕右/上/朝向相机）
  vec3 nW = normalize(d.x * uRight + (-d.y) * uUp - sqrt(max(1.0 - r2, 0.0)) * uFwd);
  float lam = max((dot(nW, -uLKeyD) + 0.2) / 1.2, 0.0);
  float top = max(dot(nW, -uLSgnD), 0.0);
  vec3 vw = normalize(uEye - vP);
  float rim = pow(1.0 - max(dot(nW, vw), 0.0), 3.0) * 0.35;
  float hemi = clamp(0.5 + 0.5 * dot(nW, uLUp), 0.0, 1.0);
  vec3 envC = mix(uLEnv, mix(uLEnvDown, uLEnvUp, hemi), uLHem);
  vec3 col = vC * (envC + uLDir * (uLAmb + (uLKeyC * lam * uLKeyI + uLSgnC * (top * uLSgnI + rim)))) * uLitGain;
  float z = max(dot(vP - uEye, uFwd), 0.0);
  col *= uFxExp * exp(-uFxFog * max(0.0, z - 1.5));
  // 边缘一点点软，别是硬方块
  float a = smoothstep(1.0, 0.42, sqrt(r2)) * vA;
  if (a < 0.01) discard;
  o = vec4(col, a);
}`;

const MAX_PERSIST = 320;
const smooth = (p) => p * p * (3 - 2 * p);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export class SaucerFx {
  constructor() {
    // 飞行粒子
    const N = 80;
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    const jit = new Float32Array(N);
    const life = new Float32Array(N);
    const alpha = new Float32Array(N).fill(1);
    const op = new Float32Array(N);
    let s = 424242;
    const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let i = 0; i < N; i++) {
      jit[i] = rnd(); life[i] = rnd(); op[i] = 0.22 + 0.70 * rnd();
      const spicy = rnd() < 0.62;
      const c = spicy ? [0.95, 0.20, 0.10] : [0.30, 0.72, 0.20];
      col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aJit', new THREE.BufferAttribute(jit, 1));
    g.setAttribute('aLife', new THREE.BufferAttribute(life, 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    g.setAttribute('aOp', new THREE.BufferAttribute(op, 1));

    const uniforms = {
      uEye: { value: new THREE.Vector3() }, uRight: { value: new THREE.Vector3() },
      uUp: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3() },
      uFrom: { value: new THREE.Vector3() }, uTo: { value: new THREE.Vector3() },
      uFxT: { value: 0 }, uFocal: { value: 1000 }, uW: { value: 1 }, uH: { value: 1 },
      uDpr: { value: 1 }, uFly: { value: 1 }, uStag: { value: 0.40 },
      uTime: { value: 0 }, uFloatAmp: { value: FLOAT_AMP },
      // 光照（每帧从参考 lit 材质抄；先给一份 RIG 默认值，拿不到参考时也不会黑）
      uLAmb: { value: new THREE.Vector3(...RIG.ambient.colour) },
      uLKeyC: { value: new THREE.Vector3(...RIG.key.colour) },
      uLKeyD: { value: new THREE.Vector3(...RIG.key.direction).normalize() },
      uLSgnC: { value: new THREE.Vector3(...RIG.sign.colour) },
      uLSgnD: { value: new THREE.Vector3(...RIG.sign.direction).normalize() },
      uLKeyI: { value: RIG.key.intensity }, uLSgnI: { value: RIG.sign.intensity },
      uLEnv: { value: new THREE.Vector3(0.12, 0.10, 0.085) },
      uLEnvUp: { value: new THREE.Vector3(0.14, 0.115, 0.095) },
      uLEnvDown: { value: new THREE.Vector3(0.07, 0.058, 0.048) },
      uLHem: { value: 1 }, uLUp: { value: new THREE.Vector3(...RIG.up).normalize() },
      uLDir: { value: 0.55 }, uLWrap: { value: 0.2 }, uLitGain: { value: 1 },
      uFxExp: { value: 1 }, uFxFog: { value: 0.02 },
    };
    this.matFly = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG,
      uniforms: { ...uniforms },
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.NormalBlending,
    });
    this.fly = new THREE.Points(g, this.matFly);
    this.fly.frustumCulled = false;
    this.fly.visible = false;

    // 碗里永久增加的料（按次 append，可被吃面吃掉一半）
    const gp = new Float32Array(MAX_PERSIST * 3);
    const gc = new Float32Array(MAX_PERSIST * 3);
    const gj = new Float32Array(MAX_PERSIST);
    const gl = new Float32Array(MAX_PERSIST);
    const ga = new Float32Array(MAX_PERSIST).fill(1);
    const go = new Float32Array(MAX_PERSIST);
    const gpGeo = new THREE.BufferGeometry();
    gpGeo.setAttribute('position', new THREE.BufferAttribute(gp, 3));
    gpGeo.setAttribute('aCol', new THREE.BufferAttribute(gc, 3));
    gpGeo.setAttribute('aJit', new THREE.BufferAttribute(gj, 1));
    gpGeo.setAttribute('aLife', new THREE.BufferAttribute(gl, 1));
    gpGeo.setAttribute('aAlpha', new THREE.BufferAttribute(ga, 1));
    gpGeo.setAttribute('aOp', new THREE.BufferAttribute(go, 1));
    gpGeo.setDrawRange(0, 0);
    // 受光 uniform 用**同一批对象**（不是拷贝）：抄一次全网都动
    this.matPersist = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG,
      uniforms: { ...uniforms, uFly: { value: 0 } },
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.NormalBlending,
    });
    this.persist = new THREE.Points(gpGeo, this.matPersist);
    this.persist.frustumCulled = false;
    this.persistCount = 0;
    this.persistPos = gp; this.persistCol = gc; this.persistAlpha = ga; this.persistOp = go; this.persistJit = gj; this.persistLife = gl;
    this.geoP = gpGeo;
    this._rnd = rnd;

    this.t0 = null;
    this.busy = false;
    this.eating = null;        // { t0, dur, chosen: [{i, delay}], fade }
    this._lightRef = null;
    this.saucer = null;
    this._q = new THREE.Quaternion();
    this._v = new THREE.Vector3();
    this._axis = new THREE.Vector3(1, 0, 0);
  }

  /**
   * 绑一份**场景里的 lit 材质**当光照来源（表/静物都行）。
   * 拿不到也没关系：构造时已经用 lightrig.RIG 填了默认值。
   */
  bindLight(refMat) {
    if (!refMat || !refMat.uniforms || !refMat.uniforms.uLAmb) return false;
    this._lightRef = refMat;
    return true;
  }

  /** 每帧把参考材质的光照值抄过来（场景换灯 / mood / ?tune=lit 都会跟着变） */
  _mirrorLight() {
    const ref = this._lightRef;
    if (!ref) return;
    const ru = ref.uniforms;
    for (const m of [this.matFly, this.matPersist]) {
      const u = m.uniforms;
      for (const k of LIGHT_VEC3) {
        if (ru[k] && u[k]) u[k].value.copy(ru[k].value);
      }
      for (const k of LIGHT_FLOAT) {
        if (ru[k] && u[k] && Number.isFinite(ru[k].value)) u[k].value = ru[k].value;
      }
      if (ru.uExposure) u.uFxExp.value = ru.uExposure.value;
      if (ru.uFog) u.uFxFog.value = ru.uFog.value;
    }
  }

  bindSaucer(rec, up) {
    if (!rec || !rec.mat || !rec.mat.uniforms || !rec.mat.uniforms.uBasis) return;
    const u = rec.mat.uniforms;
    const e = u.uBasis.value.elements;
    this.saucer = {
      u,
      restAt: new THREE.Vector3(rec.pr.at[0], rec.pr.at[1], rec.pr.at[2]),
      restBasis: [...e],
      up: up.clone(),
      cols: [
        new THREE.Vector3(e[0], e[1], e[2]),
        new THREE.Vector3(e[3], e[4], e[5]),
        new THREE.Vector3(e[6], e[7], e[8]),
      ],
    };
  }

  /** 倾斜轴：绕它转 = 把碟子朝碗那侧压低（up × 朝向碗的方向） */
  _tiltAxis(to) {
    const S = this.saucer;
    const dir = this._v.copy(to).sub(S.restAt);
    dir.addScaledVector(S.up, -dir.dot(S.up));
    if (dir.lengthSq() < 1e-8) return this._axis.set(1, 0, 0);
    return this._axis.copy(S.up).cross(dir).normalize();
  }

  _poseSaucer(h, deg, axis) {
    const S = this.saucer;
    if (!S) return;
    const u = S.u;
    u.uOrigin.value.copy(S.restAt).addScaledVector(S.up, h);
    if (Math.abs(deg) < 1e-4) {
      u.uBasis.value.set(S.restBasis[0], S.restBasis[1], S.restBasis[2],
                         S.restBasis[3], S.restBasis[4], S.restBasis[5],
                         S.restBasis[6], S.restBasis[7], S.restBasis[8]);
      return;
    }
    const q = this._q.setFromAxisAngle(axis, deg * PI / 180);
    const c0 = S.cols[0].clone().applyQuaternion(q);
    const c1 = S.cols[1].clone().applyQuaternion(q);
    const c2 = S.cols[2].clone().applyQuaternion(q);
    u.uBasis.value.set(c0.x, c1.x, c2.x, c0.y, c1.y, c2.y, c0.z, c1.z, c2.z);
  }

  sprinkle(now, from, to) {
    if (this.busy) return false;
    this.busy = true;
    this.t0 = now;
    this.restFrom = from.clone();
    this.to = to.clone();
    const S = this.saucer;
    this.axis = S ? this._tiltAxis(to) : this._axis.set(1, 0, 0);
    this.matFly.uniforms.uFrom.value.copy(from).addScaledVector(S ? S.up : this._v.set(0, 1, 0), LIFT_H);
    this.matFly.uniforms.uTo.value.copy(to);
    this.fly.visible = false;
    this._persistDone = false;
    return true;
  }

  /**
   * 吃一口：碗里的料**随机缓慢消失一半**。
   * @param {number} now performance.now()
   * @param {number} dur 整口时长（默认一口面 5.2 s）
   * @returns {number} 这一口要消失多少颗
   */
  eatAway(now, dur = 5.2) {
    if (!this.persistCount) return 0;
    const n = this.persistCount;
    // 洗牌取一半（每次吃面都是新的随机）
    const idx = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) {
      const j = (this._rnd() * (i + 1)) | 0;
      const t = idx[i]; idx[i] = idx[j]; idx[j] = t;
    }
    const kill = Math.max(1, Math.round(n / 2));
    const chosen = idx.slice(0, kill);
    const chosenSet = new Set(chosen);
    // 幸存者：透明度渐变到**原来的一半**，位置沿 -UP 缓慢下沉 SINK_PER_BITE
    const survivors = [];
    for (let i = 0; i < n; i++) {
      if (chosenSet.has(i)) continue;
      survivors.push({
        i, op0: this.persistOp[i],
        p0: [this.persistPos[i * 3], this.persistPos[i * 3 + 1], this.persistPos[i * 3 + 2]],
      });
    }
    this.eating = {
      t0: now, dur: Math.max(0.5, dur),
      chosen: chosen.map((i) => ({ i, delay: this._rnd() * 0.55, fade: 0.20 + this._rnd() * 0.15 })),
      survivors, up: (this.saucer ? this.saucer.up.clone() : new THREE.Vector3(0, 1, 0)),
      sink: SINK_PER_BITE,
    };
    return kill;
  }

  /** 碗口平面里的两个正交方向（世界坐标里 y 是"竖直"，不能拿 x/y 当平面用） */
  _bowlBasis() {
    const up = this.saucer ? this.saucer.up : new THREE.Vector3(0, 1, 0);
    const a = new THREE.Vector3(1, 0, 0);
    if (Math.abs(a.dot(up)) > 0.9) a.set(0, 0, 1);
    const ax = new THREE.Vector3().crossVectors(up, a).normalize();
    const az = new THREE.Vector3().crossVectors(up, ax).normalize();
    return { up, ax, az };
  }

  _addPersist(n) {
    const rnd = this._rnd;
    const { up, ax, az } = this._bowlBasis();
    const to = this.matFly.uniforms.uTo.value;
    for (let k = 0; k < n && this.persistCount < MAX_PERSIST; k++) {
      const i = this.persistCount++;
      // 在碗口平面内撒开（半径 5 cm），再**沿 -UP 往下压** 1.2~4.2 cm 落到料面上
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 0.050;
      const drop = 0.012 + rnd() * 0.030;
      const cx = ax.x * r * Math.cos(a) + az.x * r * Math.sin(a);
      const cy = ax.y * r * Math.cos(a) + az.y * r * Math.sin(a);
      const cz = ax.z * r * Math.cos(a) + az.z * r * Math.sin(a);
      this.persistPos[i * 3] = to.x + cx - up.x * drop;
      this.persistPos[i * 3 + 1] = to.y + cy - up.y * drop;
      this.persistPos[i * 3 + 2] = to.z + cz - up.z * drop;
      const spicy = rnd() < 0.6;
      this.persistCol[i * 3] = spicy ? 0.95 : 0.30;
      this.persistCol[i * 3 + 1] = spicy ? 0.20 : 0.72;
      this.persistCol[i * 3 + 2] = spicy ? 0.10 : 0.20;
      this.persistAlpha[i] = 1;
      this.persistOp[i] = 0.30 + 0.63 * rnd();
      this.persistJit[i] = rnd();                    // 相位：每颗独立
      this.persistLife[i] = 0.15 + 0.85 * rnd();     // 大小
    }
    this.geoP.setDrawRange(0, this.persistCount);
    this.geoP.attributes.position.needsUpdate = true;
    this.geoP.attributes.aCol.needsUpdate = true;
    this.geoP.attributes.aAlpha.needsUpdate = true;
    this.geoP.attributes.aOp.needsUpdate = true;
    this.geoP.attributes.aJit.needsUpdate = true;
    this.geoP.attributes.aLife.needsUpdate = true;
  }

  /** 把已经淡出完的粒子从数组里压掉（原地压缩，保持前 persistCount 个有效） */
  _compact(chosen) {
    const dead = new Set(chosen.map((c) => c.i));
    let w = 0;
    for (let i = 0; i < this.persistCount; i++) {
      if (dead.has(i)) continue;
      if (w !== i) {
        this.persistPos[w * 3] = this.persistPos[i * 3];
        this.persistPos[w * 3 + 1] = this.persistPos[i * 3 + 1];
        this.persistPos[w * 3 + 2] = this.persistPos[i * 3 + 2];
        this.persistCol[w * 3] = this.persistCol[i * 3];
        this.persistCol[w * 3 + 1] = this.persistCol[i * 3 + 1];
        this.persistCol[w * 3 + 2] = this.persistCol[i * 3 + 2];
      }
      this.persistAlpha[w] = 1;
      this.persistOp[w] = this.persistOp[i];
      this.persistJit[w] = this.persistJit[i];
      this.persistLife[w] = this.persistLife[i];
      w++;
    }
    this.persistCount = w;
    this.geoP.setDrawRange(0, w);
    this.geoP.attributes.position.needsUpdate = true;
    this.geoP.attributes.aCol.needsUpdate = true;
    this.geoP.attributes.aAlpha.needsUpdate = true;
    this.geoP.attributes.aOp.needsUpdate = true;
    this.geoP.attributes.aJit.needsUpdate = true;
    this.geoP.attributes.aLife.needsUpdate = true;
  }

  update(now, view) {
    const u = this.matFly.uniforms;
    const { fwd, right, up } = view.basis();
    const dpr = Math.min(2, (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1) || 1);
    for (const m of [this.matFly, this.matPersist]) {
      const uu = m.uniforms;
      uu.uEye.value.copy(view.eye);
      uu.uRight.value.copy(right); uu.uUp.value.copy(up); uu.uFwd.value.copy(fwd);
      uu.uFocal.value = (innerHeight * 0.5) / Math.tan(view.fov * Math.PI / 360);
      uu.uW.value = innerWidth; uu.uH.value = innerHeight; uu.uDpr.value = dpr;
    }
    this._mirrorLight();

    // 吃面：碗里的料随机缓慢消失一半
    if (this.eating) {
      const el = (now - this.eating.t0) / 1000;
      const D = this.eating.dur;
      const prog = clamp01(el / D);
      let allDone = true;
      for (const c of this.eating.chosen) {
        const p = clamp01((el - c.delay * D) / Math.max(0.1, c.fade * D));
        this.persistAlpha[c.i] = 1 - p;
        if (p < 1) allDone = false;
      }
      // 幸存者：不透明度 → 原来的一半；高度同步往下沉
      const up = this.eating.up;
      const sink = this.eating.sink * prog;
      for (const sv of this.eating.survivors) {
        this.persistOp[sv.i] = sv.op0 * (1 - 0.5 * prog);
        const i3 = sv.i * 3;
        this.persistPos[i3] = sv.p0[0] - up.x * sink;
        this.persistPos[i3 + 1] = sv.p0[1] - up.y * sink;
        this.persistPos[i3 + 2] = sv.p0[2] - up.z * sink;
      }
      this.geoP.attributes.aAlpha.needsUpdate = true;
      this.geoP.attributes.aOp.needsUpdate = true;
      this.geoP.attributes.position.needsUpdate = true;
      if (allDone && el >= D) { this._compact(this.eating.chosen); this.eating = null; }
    }

    if (this.t0 === null) return;

    const t = (now - this.t0) / 1000;
    const flyStart = LIFT_SEC;
    const flyEnd = LIFT_SEC + FLY_SEC;
    const total = flyEnd + SETTLE_SEC;

    let k = 0;
    if (t <= flyStart) k = smooth(clamp01(t / LIFT_SEC));
    else if (t <= flyEnd) k = 1;
    else k = 1 - smooth(clamp01((t - flyEnd) / SETTLE_SEC));
    this._poseSaucer(LIFT_H * k, TILT_DEG * k, this.axis);

    const flying = t >= flyStart && t < flyEnd;
    this.fly.visible = flying;
    if (flying) u.uFxT.value = (t - flyStart) / FLY_SEC;

    if (t >= flyEnd && !this._persistDone) {
      this._persistDone = true;
      this._addPersist(44);
    }

    if (t >= total) {
      this._poseSaucer(0, 0, this.axis);
      this.fly.visible = false;
      this.t0 = null;
      this.busy = false;
    }
  }
}
