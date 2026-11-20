// 料碟加料：**抬碟 → 抛洒 → 回正放下**（导演 2026-11-21 定稿的三段式）
//
//   0.0 – 0.5 s  料碟抬起 3.2 cm + 朝碗倾斜 13°（"有人在动手"的因果）
//   0.5 – 1.5 s  80 颗粒子沿弧线飞进碗（辣椒 62% / 葱花 38%，大小/透明度/出发先后都错开）
//   1.5 – 2.0 s  料碟回正 + 轻轻放下；落碗那一刻往碗里追加一层永久料
//
// 料碟是 `space:'local'` 的道具：位置/朝向不在 Object3D 上，而在材质的
// `uOrigin` / `uBasis` 两个 uniform 里（见 scene/layout.js 的 `pr.space === 'local'`）。
// 所以"抬/倾"就是每帧改这两个 uniform，结束时逐位还原 —— 不碰几何、不碰别的系统。
import * as THREE from 'three';

const PI = Math.PI;
const LIFT_SEC = 0.5;      // 抬碟
const FLY_SEC = 1.0;       // 抛洒
const SETTLE_SEC = 0.5;    // 回正放下
const LIFT_H = 0.060;      // 抬起高度（米）
const TILT_DEG = 20;       // 倾斜角度（朝碗那侧压低）

// ⚠ 时间 uniform 叫 `uFxT` 而不是 `uTime`：`gfx/stage.js` 的 applyUniforms 每帧会给
// **所有**点云材质写 `uTime = 全局秒数`（场景 drift 用的）。撞名的话它会被覆盖成绝对时间，
// shader 里 clamp 到 1 之后就永远停在终点 → 粒子"从来没显示过"（2026-11-21 定位）。
const VERT = /* glsl */`
precision highp float;
in vec3 position; in vec3 aCol; in float aJit; in float aLife;
uniform vec3 uEye,uRight,uUp,uFwd,uFrom,uTo;
uniform float uFxT,uFocal,uW,uH,uDpr,uFly,uStag;
out vec3 vC; out float vA;
void main(){
  vec3 p;
  if (uFly > 0.5) {
    // 出发先后错开：aJit 小的先走，aJit 大的晚 0.18 个行程出发（"一把撒出去"不是一个整体）
    float t = clamp((uFxT - uStag * aJit) / (1.0 - uStag), 0.0, 1.0);
    p = mix(uFrom, uTo, t);
    // 抛物线高度、左右/前后散开都按 aLife 逐颗不同 —— 错落有致
    p += uUp * (sin(3.14159 * t) * (0.060 + 0.050 * aLife));
    p += uRight * (aJit - 0.5) * (0.038 + 0.038 * aLife);
    p += uFwd * (aLife - 0.5) * 0.040;
    vA = (0.45 + 0.55 * aLife) * smoothstep(0.0, 0.10, t) * smoothstep(1.0, 0.80, t);
    // 颗粒：9 ~ 17 px（按 aLife 分布），飞行中略微收小，但仍比旧版大一倍多
    vec3 q0 = p - uEye; float z0 = dot(q0, uFwd);
    float px = (11.0 + 9.0 * aLife) * (1.0 - 0.32 * t) * uDpr;
    // 近处更大：8 cm 的最近端按 1/z 放大，避免"贴脸也看不见"
    px *= clamp(0.55 / max(z0, 0.12), 0.75, 1.6);
    gl_PointSize = clamp(px, 3.5, 40.0);
  } else {
    p = position;
    vA = 1.0;
    gl_PointSize = clamp((6.0 + 5.0 * aLife) * uDpr, 3.5, 18.0);
  }
  vec3 q = p - uEye; float z = dot(q, uFwd);
  if (z <= 0.05) { gl_Position = vec4(2.0); gl_PointSize = 0.0; vA = 0.0; return; }
  vec2 scr = vec2(uFocal * dot(q,uRight) / z, uFocal * dot(q,uUp) / z);
  gl_Position = vec4(scr.x/(uW*0.5), scr.y/(uH*0.5), 0.0, 1.0);
  vC = aCol;
}`;
const FRAG = /* glsl */`
precision highp float;
in vec3 vC; in float vA; out vec4 o;
void main(){
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.10, d) * vA;
  if (a < 0.01) discard;
  o = vec4(vC, a);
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
    let s = 424242;
    const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let i = 0; i < N; i++) {
      jit[i] = rnd(); life[i] = rnd();
      const spicy = rnd() < 0.62;
      // 比旧版提亮一档：深红/深绿在深色碗面上几乎不可见
      const c = spicy ? [0.86, 0.17, 0.08] : [0.24, 0.66, 0.16];
      col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aJit', new THREE.BufferAttribute(jit, 1));
    g.setAttribute('aLife', new THREE.BufferAttribute(life, 1));
    this.matFly = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG,
      uniforms: {
        uEye: { value: new THREE.Vector3() }, uRight: { value: new THREE.Vector3() },
        uUp: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3() },
        uFrom: { value: new THREE.Vector3() }, uTo: { value: new THREE.Vector3() },
        uFxT: { value: 0 }, uFocal: { value: 1000 }, uW: { value: 1 }, uH: { value: 1 },
        uDpr: { value: 1 }, uFly: { value: 1 }, uStag: { value: 0.40 },
      },
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.NormalBlending,
    });
    this.fly = new THREE.Points(g, this.matFly);
    this.fly.frustumCulled = false;
    this.fly.visible = false;

    // 碗里永久增加的料（按次 append）
    const gp = new Float32Array(MAX_PERSIST * 3);
    const gc = new Float32Array(MAX_PERSIST * 3);
    const gj = new Float32Array(MAX_PERSIST);
    const gl = new Float32Array(MAX_PERSIST);
    const gpGeo = new THREE.BufferGeometry();
    gpGeo.setAttribute('position', new THREE.BufferAttribute(gp, 3));
    gpGeo.setAttribute('aCol', new THREE.BufferAttribute(gc, 3));
    gpGeo.setAttribute('aJit', new THREE.BufferAttribute(gj, 1));
    gpGeo.setAttribute('aLife', new THREE.BufferAttribute(gl, 1));
    gpGeo.setDrawRange(0, 0);
    this.matPersist = this.matFly.clone();
    this.matPersist.uniforms.uFly.value = 0;
    this.persist = new THREE.Points(gpGeo, this.matPersist);
    this.persist.frustumCulled = false;
    this.persistCount = 0;
    this.persistPos = gp; this.persistCol = gc;
    this.geoP = gpGeo;
    this._rnd = rnd;

    this.t0 = null;
    this.busy = false;
    this.saucer = null;        // { mat, restAt, restBasis[9], cols[3] }
    this._q = new THREE.Quaternion();
    this._v = new THREE.Vector3();
    this._axis = new THREE.Vector3(1, 0, 0);
  }

  /**
   * 绑上料碟（`space:'local'` 的道具：位置/朝向在材质 uniform 里）。
   * @param {object} rec layout 的记录（要有 rec.mat / rec.pr.at）
   * @param {THREE.Vector3} up 世界"上"
   */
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
    dir.addScaledVector(S.up, -dir.dot(S.up));     // 只取水平分量
    if (dir.lengthSq() < 1e-8) return this._axis.set(1, 0, 0);
    return this._axis.copy(S.up).cross(dir).normalize();
  }

  /** 每帧把料碟摆到 {抬起高度 h, 倾角 deg} */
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

  /**
   * 开始一次加料。正在播的时候再点会被忽略（不叠加、不跳相位）。
   * @returns {boolean} 是否真的开始了
   */
  sprinkle(now, from, to) {
    if (this.busy) return false;
    this.busy = true;
    this.t0 = now;
    this.restFrom = from.clone();
    this.to = to.clone();
    const S = this.saucer;
    this.axis = S ? this._tiltAxis(to) : this._axis.set(1, 0, 0);
    // 起飞点 = 碟心 + 抬起高度（碟子已经抬起来了）
    this.matFly.uniforms.uFrom.value.copy(from).addScaledVector(S ? S.up : this._v.set(0, 1, 0), LIFT_H);
    this.matFly.uniforms.uTo.value.copy(to);
    this.fly.visible = false;
    this._persistDone = false;
    return true;
  }

  _addPersist(n) {
    const rnd = this._rnd;
    for (let k = 0; k < n && this.persistCount < MAX_PERSIST; k++) {
      const i = this.persistCount++;
      const a = rnd() * Math.PI * 2, r = rnd() * 0.055;
      this.persistPos[i * 3] = this.matFly.uniforms.uTo.value.x + r * Math.cos(a);
      this.persistPos[i * 3 + 1] = this.matFly.uniforms.uTo.value.y + r * Math.sin(a);
      this.persistPos[i * 3 + 2] = this.matFly.uniforms.uTo.value.z + 0.010 + rnd() * 0.014;
      const spicy = rnd() < 0.6;
      this.persistCol[i * 3] = spicy ? 0.86 : 0.24;
      this.persistCol[i * 3 + 1] = spicy ? 0.17 : 0.66;
      this.persistCol[i * 3 + 2] = spicy ? 0.08 : 0.16;
    }
    this.geoP.setDrawRange(0, this.persistCount);
    this.geoP.attributes.position.needsUpdate = true;
    this.geoP.attributes.aCol.needsUpdate = true;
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
    if (this.t0 === null) return;

    const t = (now - this.t0) / 1000;
    const flyStart = LIFT_SEC;
    const flyEnd = LIFT_SEC + FLY_SEC;
    const total = flyEnd + SETTLE_SEC;

    // ① 抬 + 倾（0 → 0.5 s），② 飞的时候保持，③ 最后 0.5 s 回正放下
    let k = 0;
    if (t <= flyStart) k = smooth(clamp01(t / LIFT_SEC));
    else if (t <= flyEnd) k = 1;
    else k = 1 - smooth(clamp01((t - flyEnd) / SETTLE_SEC));
    this._poseSaucer(LIFT_H * k, TILT_DEG * k, this.axis);

    // ② 抛洒
    const flying = t >= flyStart && t < flyEnd;
    this.fly.visible = flying;
    if (flying) u.uFxT.value = (t - flyStart) / FLY_SEC;

    // 落碗：飞完那一刻往碗里追加一层永久料
    if (t >= flyEnd && !this._persistDone) {
      this._persistDone = true;
      this._addPersist(44);
    }

    // 收尾：逐位还原料碟
    if (t >= total) {
      this._poseSaucer(0, 0, this.axis);
      this.fly.visible = false;
      this.t0 = null;
      this.busy = false;
    }
  }
}
