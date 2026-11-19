// C 回合：充电宝 / 手机时间线（独立状态机，不塞进 director）。
//
// 设计（docs/剧本与幕说明��� §5.3）：
//   玩家看到桌面充电宝 → 点一下 → 手机接到充电宝上 → 两者一起右移到桌侧
//   → 等真实时间 2 分钟（performance.now()，不是累加 dt，?speed 不影响）
//   → 到点后两者亮起白色粒子高光、手机重新可交互。
//
// 关键约束：
// - director 是单序列（play 整段替换），所以这条时间线自己跑，main 每帧 update；
// - 移动只改 uOrigin（本地坐标道具），outline 的 mask 材质共享同一组 uniform 对象，
//   同一帧内先 update 再 stage.frame，mask 与主渲染不会差一帧；
// - 不碰 exposure/fog/curve，唯一的视觉变化是局部白色粒子高光（不改变世界亮度）。
import * as THREE from 'three';
import { makeSparkleMaterial } from '../gfx/materials.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (t) => t * t * (3 - 2 * t);

export class ChargeTimeline {
  /**
   * @param {object} o
   * @param {number} o.chargeMs   充满所需真实毫秒（默认 120000；?chargeSec=N 覆盖）
   * @param {THREE.Vector3} o.up  世界"上"（桌面法向）
   * @param {THREE.Vector3} o.slideDir 右移方向（世界，水平面内，已归一化）
   * @param {number} [o.slideDist=0.16] 右移距离（米）
   * @param {number} [o.attachMs=550]
   * @param {number} [o.slideMs=1300]
   * @param {number} [o.phoneLift=0.016] 手机底面在充电宝顶面上的高度
   * @param {Function} [o.onReady]
   */
  constructor(o) {
    this.chargeMs = o.chargeMs ?? 120000;
    this.up = o.up.clone();
    this.slideDir = o.slideDir.clone().normalize();
    this.slideDist = o.slideDist ?? 0.16;
    this.attachMs = o.attachMs ?? 550;
    this.slideMs = o.slideMs ?? 1300;
    this.phoneLift = o.phoneLift ?? 0.016;
    this.onReady = o.onReady || null;
    this.state = 'idle';          // idle → attach → slide → charging → ready
    this.t0 = 0;
    this.offset = new THREE.Vector3();
    this.power = null; this.phone = null; this.sparkle = null;
  }

  bind({ power, phone, sparkle }) {
    this.power = power; this.phone = phone; this.sparkle = sparkle || null;
    this.powerBase = new THREE.Vector3(...power.pr.at);
    this.phoneBase = new THREE.Vector3(...phone.pr.at);
    this._apply(0, this.phoneLift);
    return this;
  }

  get active() { return this.state !== 'idle'; }
  get remainingMs() {
    if (this.state === 'charging') return Math.max(0, this.chargeMs - (performance.now() - this.t0));
    return this.state === 'ready' ? 0 : this.chargeMs;
  }

  /** 真正开始（由玩家点击 / ?chargeAuto=1 调用）；返回是否成功启动 */
  start(now) {
    if (this.state !== 'idle' || !this.power) return false;
    this.state = 'attach';
    this.t0 = now;
    // ⚠ 必须**同时写 pr.visible**，只写 pts.visible 是没用的：
    //   props.json 的旧写法 `bin` 会被 clipSpecs 归一成 clips.default（1 帧），
    //   于是这部手机走的是 layout 的多帧分支（applyClarity / updateFrames），
    //   那里每帧按 `pr.visible !== false` 重算可见性 —— 直接改 pts.visible 当帧就被盖回去。
    //   表现就是"点了充电宝，手机根本不出现"（2026-11-19 定位）。
    //   顺便：不再看 __pbrPhone —— PBR 网格在主管线里画不出来（见 main.js 的注释），
    //   点云手机才是桌面上真正能看到的那一份。
    if (this.phone) {
      this.phone.pr.visible = true;
      this.phone.pts.visible = true;
    }
    return true;
  }

  _place(rec, base, offset, lift) {
    const u = rec.mat.uniforms;
    u.uOrigin.value.copy(base).add(offset).addScaledVector(this.up, lift);
  }

  _apply(slideT, phoneLift) {
    const off = this.slideDir.clone().multiplyScalar(this.slideDist * slideT);
    this.offset.copy(off);
    this._place(this.power, this.powerBase, off, 0);
    this._place(this.phone, this.phoneBase, off, phoneLift);
  }

  update(now) {
    if (this.state === 'idle' || this.state === 'ready' || !this.power) return this.state;
    const dt = now - this.t0;
    if (this.state === 'attach') {
      const a = clamp01(dt / this.attachMs);
      const lift = this.phoneLift + (1 - ease(a)) * 0.05;
      this._apply(0, lift);
      if (a >= 1) { this.state = 'slide'; this.t0 = now; }
    } else if (this.state === 'slide') {
      const a = clamp01(dt / this.slideMs);
      this._apply(ease(a), this.phoneLift);
      if (a >= 1) { this.state = 'charging'; this.t0 = now; }
    } else if (this.state === 'charging') {
      this._apply(1, this.phoneLift);
      if (dt >= this.chargeMs) {
        this.state = 'ready';
        this.t0 = now;
        if (this.sparkle) this.sparkle.visible = true;
        if (this.onReady) this.onReady();
      }
    }
    return this.state;
  }

  /** 世界坐标中心点（给交互锚点 / 光球落点） */
  centers() {
    const up = this.up;
    const p = this.powerBase ? this.powerBase.clone() : new THREE.Vector3();
    p.add(this.offset).addScaledVector(up, 0.009);
    const h = this.phoneBase ? this.phoneBase.clone() : new THREE.Vector3();
    h.add(this.offset).addScaledVector(up, this.phoneLift + 0.005);
    return { power: p, phone: h };
  }
}

/**
 * 在充电宝本地坐标系里造一圈白色粒子高光（充好电后 visible=true）。
 * 直接复用充电宝材质的 uBasis/uOrigin uniform 对象，所以右移/吸附全程同步。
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
