// C 回合：充电宝 / 手机时间线（独立状态机，不塞进 director）。
//
// 分工：
//   · **编排**（怎么动、转到多少度、什么时候落地）全在 scene/charge-choreo.js ——
//     纯几何、可单测；配方在 CONFIG.charge.choreo，调参台见 dev/charge-tune.js；
//   · **这里**只做三件事：状态机（等待/播放/充电/充满）、把位姿写进 uniform、对外报锚点。
//
// 为什么位姿能这么写：PWR / PHN 在 props.json 里都是 `space: "local"` 的小物件，
// 顶点着色器算的是 `world = uBasis * local + uOrigin`（materials.js:358），法线也乘同一个
// uBasis（:433/:549）。所以"挪 + 转"= 改这两个 uniform，**不用碰几何、不用改 props**。
//
// 三条必须守住的约定：
//   ① 必须**原地改** uOrigin / uBasis.value（copy/set），不能替换成新对象 ——
//      outline 的 mask 材质、充好电的白色粒子高光都直接**共用这两个 uniform 对象**
//      （见 gfx/outline.js 与下面的 makeChargeSparkle），换新对象等于让它们停在原地。
//   ② 每帧先 update 再 stage.frame（main 的 loop 已经是这个顺序），否则 mask 与主渲染差一帧。
//   ③ 不碰 exposure / fog / curve：充电的视觉变化只有"两件东西的位姿 + 充满后的粒子高光"，
//      全片亮度仍由情节层/关键帧说了算（导演口径：别把世界亮度接进来）。
import * as THREE from 'three';
import { makeSparkleMaterial } from '../gfx/materials.js';
import { ChargeChoreo, CHARGE_CHOREO_DEFAULTS } from './charge-choreo.js';

const _v = new THREE.Vector3();
const _b = new THREE.Box3();

/** 一件 local-space 点云的局部包围盒 → [x0,y0,z0,x1,y1,z1]（从几何现算，不读 json） */
export function localBox(rec) {
  const g = rec && rec.pts && rec.pts.geometry;
  const at = g && g.getAttribute && g.getAttribute('position');
  if (!at) return null;
  _b.setFromBufferAttribute(at);
  return [_b.min.x, _b.min.y, _b.min.z, _b.max.x, _b.max.y, _b.max.z];
}

/** 从 rec 取"局部 → 世界"的 3×3（列主序 9 元组）+ 原点。空间不是 local 时返回 null。 */
function basisOf(rec) {
  const u = rec && rec.mat && rec.mat.uniforms;
  if (!u || !u.uBasis || !u.uOrigin) return null;
  const e = u.uBasis.value.elements;
  return { b: [e[0], e[1], e[2], e[3], e[4], e[5], e[6], e[7], e[8]], o: u.uOrigin.value };
}

/**
 * 充电动画时间线。
 *
 * state: idle → play（编排播放中）→ charging（等真实时间）→ ready（充满，粒子高光）
 */
export class ChargeTimeline {
  /**
   * @param {object} o
   * @param {number} o.chargeMs    充满所需真实毫秒（默认 120000；?chargeSec=N 覆盖）
   * @param {THREE.Vector3} o.up   世界"上"（桌面法向）
   * @param {object} [o.choreo]    配方对象（CONFIG.charge.choreo；**引用**，可热改）
   * @param {Function} [o.onReady]
   */
  constructor(o) {
    this.chargeMs = o.chargeMs ?? 120000;
    this.up = o.up.clone();
    this.cfg = o.choreo || { ...CHARGE_CHOREO_DEFAULTS };
    this.onReady = o.onReady || null;
    this.state = 'idle';      // idle → play → charging → ready
    this.t0 = 0;              // 本状态的起点（performance.now 的毫秒）
    this.playT = 0;           // 编排已播放的秒数（暂停/倍速都不用，直接算）
    this.pose = null;         // 最近一帧的位姿（centers() 读）
    this.power = null; this.phone = null; this.sparkle = null;
    this.choreo = null;
    this.lastLift = 0;
    // 调参台用：非 null 时**不按真实时间走**，直接按这个秒数出位姿（拖动时间轴 / 定格）
    this.scrubSec = null;
  }

  /**
   * 绑定两件道具。**必须在 props 摆位（applyShift）之后调** ——
   * 编排的起点就是它们此刻的 uOrigin / uBasis。
   * @returns {this}
   */
  bind({ power, phone, sparkle }) {
    this.power = power; this.phone = phone; this.sparkle = sparkle || null;
    const pb = basisOf(power), qb = basisOf(phone);
    const pbox = localBox(power), qbox = localBox(phone);
    if (!pb || !qb || !pbox || !qbox) {
      console.warn('[charge] 充电宝/手机不是 local-space 物件或缺几何，充电动画不启用');
      this.choreo = null;
      return this;
    }
    this.powerRest = { o: pb.o.clone(), b: pb.b.slice() };
    this.phoneRest = { o: qb.o.clone(), b: qb.b.slice() };
    this.choreo = new ChargeChoreo({
      up: [this.up.x, this.up.y, this.up.z],
      power: { origin: [pb.o.x, pb.o.y, pb.o.z], basis: pb.b, bbox: pbox },
      phone: { origin: [qb.o.x, qb.o.y, qb.o.z], basis: qb.b, bbox: qbox },
      cfg: this.cfg,
    });
    // 静置时也写一遍：保证"编排的 t=0"与画面上的位置是同一份数据
    this._write(this.choreo.at(0));
    return this;
  }

  get active() { return this.state !== 'idle'; }
  /** 编排总时长（秒）；没绑定时 0 */
  get animSec() { return this.choreo ? this.choreo.totalSec : 0; }
  /** 充电还剩多少（毫秒）。**从编排播完那一刻开始计时**，所以播放动画的时间不算充电时间 */
  get remainingMs() {
    if (this.state === 'idle') return this.chargeMs + this.animSec * 1000;
    if (this.state === 'ready') return 0;
    if (this.state === 'play') {
      return this.chargeMs + Math.max(0, this.animSec - this.playT) * 1000;
    }
    return Math.max(0, this.chargeMs - (performance.now() - this.chargeT0));
  }

  /** 真正开始（由玩家点击 / ?chargeAuto=1 调用）；返回是否成功启动 */
  start(now) {
    if (this.state !== 'idle' || !this.choreo) return false;
    this.state = 'play';
    this.t0 = now;
    this.playT = 0;
    // ⚠ 必须**同时写 pr.visible**，只写 pts.visible 是没用的：
    //   props.json 的旧写法 `bin` 会被 clipSpecs 归一成 clips.default（1 帧），
    //   于是这部手机走的是 layout 的多帧分支（applyClarity / updateFrames），
    //   那里每帧按 `pr.visible !== false` 重算可见性 —— 直接改 pts.visible 当帧就被盖回去。
    //   表现就是"点了充电宝，手机根本不出现"（2026-11-19 定位）。
    if (this.phone) {
      this.phone.pr.visible = true;
      this.phone.pts.visible = true;
    }
    return true;
  }

  /** 从头再播一遍（调参台/验收用；就算已经充满也能重放 —— 只看画面，不改电量） */
  restart(now) {
    if (!this.choreo) return false;
    this.scrubSec = null;
    this.state = 'play';
    this.t0 = now ?? performance.now();
    this.playT = 0;
    if (this.sparkle) this.sparkle.visible = false;
    if (this.phone) { this.phone.pr.visible = true; this.phone.pts.visible = true; }
    return true;
  }

  /** 位姿 → uniform（原地写，见文件头约定①） */
  _write(pose) {
    const wp = (rec, dst) => {
      const u = rec.mat.uniforms;
      u.uOrigin.value.set(dst.o[0], dst.o[1], dst.o[2]);
      u.uBasis.value.elements[0] = dst.b[0]; u.uBasis.value.elements[1] = dst.b[1];
      u.uBasis.value.elements[2] = dst.b[2]; u.uBasis.value.elements[3] = dst.b[3];
      u.uBasis.value.elements[4] = dst.b[4]; u.uBasis.value.elements[5] = dst.b[5];
      u.uBasis.value.elements[6] = dst.b[6]; u.uBasis.value.elements[7] = dst.b[7];
      u.uBasis.value.elements[8] = dst.b[8];
    };
    if (this.power) wp(this.power, pose.power);
    if (this.phone) wp(this.phone, pose.phone);
    this.pose = pose;
  }

  /** 每帧调用（main 的 loop 在 stage.frame 之前） */
  update(now) {
    if (this.state === 'idle' || this.state === 'ready' || !this.choreo) {
      // 调参台拖时间轴：即使还没"点下去"，也要能看到位姿（只影响画面，不推进状态机）
      if (this.scrubSec !== null && this.choreo) {
        this.playT = Math.max(0, Math.min(this.choreo.totalSec, this.scrubSec));
        this._write(this.choreo.at(this.playT));
      }
      return this.state;
    }
    if (this.scrubSec !== null) {
      // 定格：位姿按拖动的位置出，状态机不动（充满/计时都不推进）
      this.playT = Math.max(0, Math.min(this.choreo.totalSec, this.scrubSec));
      this._write(this.choreo.at(this.playT));
      return this.state;
    }
    if (this.state === 'play') {
      this.playT = Math.max(0, (now - this.t0) / 1000);
      const pose = this.choreo.at(this.playT);
      this._write(pose);
      if (this.playT >= this.choreo.totalSec) {
        this.state = 'charging';
        this.chargeT0 = now;
      }
      return this.state;
    }
    // charging：位姿固定在最后一帧（每帧重写，代价可以忽略，好处是调参改了立刻能看到）
    this._write(this.choreo.at(this.choreo.totalSec));
    if (now - this.chargeT0 >= this.chargeMs) {
      this.state = 'ready';
      if (this.sparkle) this.sparkle.visible = true;
      if (this.onReady) this.onReady();
    }
    return this.state;
  }

  /** 当前世界坐标（给交互锚点 / 光球落点 / 音频声道）。返回的是**新建**的 Vector3 */
  centers() {
    if (this.pose) {
      const p = this.pose.power.o, q = this.pose.phone.o;
      return {
        power: new THREE.Vector3(p[0], p[1], p[2]),
        phone: new THREE.Vector3(q[0], q[1], q[2]),
      };
    }
    // 还没绑定时退回 props 的 at（调用方里有 boot 早期就取锚点的）
    const pa = (this.power && this.power.pr && this.power.pr.at) || [0, 0, 0];
    const qa = (this.phone && this.phone.pr && this.phone.pr.at) || [0, 0, 0];
    return { power: new THREE.Vector3(...pa), phone: new THREE.Vector3(...qa) };
  }

  /** 几何体检 + 状态（调参台状态栏 / 自动验收读这一个函数） */
  info() {
    return {
      state: this.state,
      playing: this.state === 'play',
      playT: +this.playT.toFixed(2),
      chargeSec: +(this.chargeMs / 1000).toFixed(1),
      remainingSec: +(this.remainingMs / 1000).toFixed(1),
      metrics: this.choreo ? this.choreo.metrics() : null,
      phase: this.pose ? this.pose.phase : 'idle',
    };
  }
}

/**
 * 在充电宝本地坐标系里造一圈白色粒子高光（充好电后 visible=true）。
 * 直接复用充电宝材质的 uBasis/uOrigin uniform 对象，所以升起/倾斜/落位全程同步。
 */
export function makeChargeSparkle(powerRec, opts = {}) {
  const n = opts.count ?? 420;
  const rng = (() => { let s = 1234567; return () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff; })();
  const pos = new Float32Array(n * 3);
  const spr = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    // 浮在「手机顶面」上方一圈（z 高于手机 10.3 mm），避免被手机本体深度遮掉；
    // x/y 覆盖充电宝+手机外沿，看起来是两者一起亮起来。
    const face = Math.floor(rng() * 4);
    const a = rng() * Math.PI * 2;
    const rad = 0.055 + rng() * 0.045;
    let x = Math.cos(a) * rad, y = Math.sin(a) * rad;
    let z = 0.030 + rng() * 0.016;
    if (face === 0) { x = (rng() - 0.5) * 0.18; y = (rng() - 0.5) * 0.18; }
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    spr[i * 2] = rng();                 // 闪烁相位
    spr[i * 2 + 1] = 0.9 + rng() * 1.2; // 尺寸倍率
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSprite', new THREE.BufferAttribute(spr, 2));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0.02), 0.3);
  const m = makeSparkleMaterial();
  m.uniforms.uBasis = powerRec.mat.uniforms.uBasis;
  m.uniforms.uOrigin = powerRec.mat.uniforms.uOrigin;
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  pts.visible = false;
  return pts;
}
