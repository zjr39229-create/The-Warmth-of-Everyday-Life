// 第一幕 · 镜头演出层（CamFX）—— 撞人镜头 + 撞墙/撞边/落地/台阶的**质量感**反馈（唯一实现）
//
// 两套通道，都是"player.update 把相机放好之后"的**纯叠加**（每帧 player 重写相机，不会累积误差）：
//   A. impact({intensity})：撞人镜头（旧口径不变）
//      快速上抬（惊一下）→ 阻尼回弹 + 侧滚振荡（失衡）→ 眼睛下沉（踩空感）→ 重新对焦（先糊后清）。
//   B. bump(kind, intensity, normal)：第二轮（用户优化 9）
//      player 的 bump 事件 → 短促**方向性**冲击：
//        · wall   ：沿墙法线反推 + 侧滚 + 低头 + 眼高下沉 + 拉焦（撞墙/"撞边"就是 ledge，更强）
//        · ledge  ：踩到断边/矮墙，前倾 + 眼高下沉 + 短后撤
//        · stepUp ：上台阶的"提一下"（微升 + 抬头）随后回落，有重量
//        · land   ：落地的重量下沉（最大 eyeDrop + 一次很小的阻尼余振，不游戏化）
//      持续贴墙：低频 contact rumble（1.35Hz、≤1.4cm、≤0.5°；不烦人但有质量）。
//
// 手机 shake 不在这里做（用户要求 app 调 phone.shake）：本模块导出纯函数 `bumpShake(kind,intensity)`
// 给 app 复用强度映射，保证"相机抖多少、手机抖多少"同一套数值。
//
// 时序/叠加纪律：
//   · 所有通道都在 update(dt) 里推进；**任何 early-return 之前**先推进计时（收敛量不冻结）；
//   · trip 接管相机期间 setTripActive(true) → impact/bump 都不再叠加（trip 完全覆写相机）；
//   · impact 与 bump 同时存在时各自叠加，DOF 取"更强的拉焦"（不互相覆盖成怪值）；
//   · 结束后所有偏移必须归零（末段收窗），post.dof 恢复触发前的基准值。
//
// 接口（契约 §15.2 + 第二轮扩展）：
//   new CameraFX({ player, camera, post })
//   camera.impact({ intensity })                  → boolean
//   camera.bump(kind, intensity, normal)          → boolean（kind: 'wall'|'ledge'|'stepUp'|'land'；normal:{x,y,z}）
//   camera.contact(intensity, normal)             → boolean（持续贴墙的低频 rumble 刷新；不重复起振）
//   camera.update(dt) / setTripActive(bool) / reset() / snapshot()
//   export bumpShake(kind, intensity) → {amp(0..2), dur}（给 phone.shake 复用）
//   export bumpSample(t, kind, intensity) → 纯函数包络（测试/复用）
//
// 调试：camera.snapshot() 可序列化（含 bump/contact 状态）。

import { clamp01, sampleKeys } from '../core/math.js';

// ---------------------------------------------------------------- A. 撞人镜头
const DUR = 1.15;             // 撞击镜头总时长（秒）
const RISE = 0.12;            // 上抬到位时间
const PITCH_ADD = 0.115;      // 最大上抬（rad，≈6.6°）
const ROLL_AMP = 0.052;       // 最大侧滚（rad，≈3°）
const ROLL_FREQ = 2.6;        // 侧滚振荡频率（Hz）
const ROLL_DECAY = 4.6;       // 侧滚衰减（1/s）
const EYE_DROP = 0.085;       // 眼睛下沉（米）
const DOLLY_BACK = 0.06;      // 相机后撤（米）——"身体被撞得后仰"
const FOCUS_NEAR = 3.0;       // 撞击瞬间焦点（米）
const FOCUS_HOLD = 0.6;       // 保持近距离焦点
const FOCUS_RETURN = 0.35;    // 回到基础焦点

// ---------------------------------------------------------------- B. 撞墙/撞边/落地/台阶
// wall/ledge/stepUp/land 是 task-16 的四个契约 kind；stepDown/scrape 是 player 现有碰撞事件的扩展
// （下矮台阶 / 持续贴墙侧擦），一并支持以免 app 把未知 kind 误降级成撞墙。
export const BUMP_KINDS = Object.freeze(['wall', 'ledge', 'stepUp', 'stepDown', 'land', 'scrape']);

// 每类事件的时长/幅度（米/弧度）。
// ★ round3（用户反馈①②：重量感抖动过狠/过生硬）：在 round2 基础上**幅度降 40–55%**、
//   时长略放长、attack 放缓、去掉回弹 osc、末段收窗加长 → 只保留"可感知的方向性轻推"。
//   task-21 上限：wall roll≤0.030/eye≤0.010/push≤0.035；land eye≤0.045/roll≤0.024。
const BUMP_CFG = Object.freeze({
  //           dur   push    eye     pitch    roll    focus  shake  attack
  wall: Object.freeze({ dur: 0.40, push: 0.032, eye: 0.0075, pitch: +0.0155, roll: 0.0300, focus: 3.4, shake: 0.26, attack: 0.085 }),
  ledge: Object.freeze({ dur: 0.50, push: 0.027, eye: 0.017, pitch: -0.030, roll: 0.034, focus: 2.9, shake: 0.34, attack: 0.095 }),
  stepUp: Object.freeze({ dur: 0.34, push: 0.006, eye: 0.007, pitch: +0.028, roll: 0.0085, focus: 4.4, shake: 0.13, attack: 0.080 }),
  stepDown: Object.freeze({ dur: 0.34, push: 0.008, eye: 0.016, pitch: -0.012, roll: 0.0105, focus: 4.0, shake: 0.17, attack: 0.085 }),
  land: Object.freeze({ dur: 0.60, push: 0.014, eye: 0.044, pitch: -0.018, roll: 0.020, focus: 3.0, shake: 0.45, attack: 0.100 }),
  scrape: Object.freeze({ dur: 0.24, push: 0.010, eye: 0.0035, pitch: +0.006, roll: 0.011, focus: 4.5, shake: 0.09, attack: 0.075 }),
});

// 持续贴墙的低频 contact rumble（round3：1.35→0.90Hz、幅度减半、起停 0.18s 渐变）
const CONTACT_HOLD = 0.45;   // 持续贴墙保持窗（>刷新间隔 0.13s，起停包络能到满幅）
const CONTACT_FREQ = 0.90;
const CONTACT_SCALE = 0.0100;  // 最大眼高位移（米；round2=2.0cm，应用峰值≈0.8cm）
const CONTACT_ROLL = 0.0055;   // 最大侧滚（rad；round2=0.011，经起停包络后**应用峰值 0.63°→0.34°，约 -46%**）
const CONTACT_PITCH = 0.0028;
const CONTACT_FADE = 0.18;     // 起/停渐变时长（秒）
const CONTACT_FOLLOW_RATE = 12;

const round4 = (v) => (Number.isFinite(v) ? +v.toFixed(4) : 0);

/**
 * 撞墙/撞边/落地/台阶的**纯函数包络**（帧率无关，便于测试与复用）。
 * 返回长度方向使用 `push`（方向由 update 按 normal/前向决定），眼高用 `eyeDrop`（负=下沉）。
 * @param {number} t 秒（自事件起）
 * @param {string} kind 'wall'|'ledge'|'stepUp'|'land'
 * @param {number} intensity 0.15..2
 * @returns {{push:number,eyeDrop:number,pitch:number,roll:number,focusPull:number,strengthMul:number}|null}
 */
export function bumpSample(t, kind = 'wall', intensity = 1) {
  const kindKey = BUMP_KINDS.includes(kind) ? kind : 'wall';
  const cfg = BUMP_CFG[kindKey];
  const I = Math.max(0.15, Math.min(2, Number.isFinite(intensity) ? intensity : 1));
  const tt = Number.isFinite(t) && t > 0 ? t : 0;
  if (tt >= cfg.dur) return null;
  // round3 柔化曲线：
  //   · attack 45ms → 70–100ms（按 kind），起振不再"顶一下"
  //   · 指数衰减放慢（tau=dur/2.0），且**去掉 round2 的 settle osc**（用户：过狠过生硬）
  //   · 末段 38% 用 smoothstep 收窗（两端导数为 0，无台阶）
  const attack = Number.isFinite(cfg.attack) ? cfg.attack : 0.085;
  const rise = 1 - Math.exp(-tt / attack);
  const tau = cfg.dur / 2.0;
  let env = rise * Math.exp(-tt / tau);
  const tailStart = cfg.dur * 0.62;
  const tail = 1 - clamp01((tt - tailStart) / Math.max(1e-6, cfg.dur - tailStart));
  env *= tail * tail * (3 - 2 * tail);
  const pull = clamp01(rise * Math.exp(-tt / (cfg.dur * 0.85)));
  const dir = kindKey === 'stepUp' ? +1 : -1;     // 上台阶：提一下；其余：单向下沉
  return {
    push: cfg.push * env,
    eyeDrop: dir * cfg.eye * env,
    pitch: cfg.pitch * env,
    roll: cfg.roll * env,
    focusPull: pull,
    strengthMul: 1 + 0.22 * I * pull,
  };
}

/** 手机晃动强度映射（给 app 调 phone.shake 复用；amp 已 clamp 到 0..2） */
export function bumpShake(kind = 'wall', intensity = 1) {
  const cfg = BUMP_CFG[BUMP_KINDS.includes(kind) ? kind : 'wall'];
  const I = Math.max(0.15, Math.min(2, Number.isFinite(intensity) ? intensity : 1));
  return { amp: +Math.min(2, Math.max(0, cfg.shake * I)).toFixed(3), dur: +(0.28 + 0.16 * I).toFixed(3) };
}

export class CameraFX {
  constructor({ player = null, camera = null, post = null } = {}) {
    this.player = player;
    this.camera = camera;
    this.post = post;
    this.t = -1;                // impact：<0 = 未激活
    this.intensity = 0;
    this.baseFocus = 5.0;
    this.baseStrength = 0.011;
    this.tripActive = false;
    this.lastImpactAt = -Infinity;
    this.stats = { impacts: 0, bumps: 0 };
    this._phase = 0;            // 侧滚相位（每次撞击随机化一点，避免机械重复）

    // bump / contact 状态（热路径复用对象，零分配）
    this.bumpT = -1;
    this.bumpKind = null;
    this.bumpI = 1;
    this.bumpDur = 0;
    this.bumpNorm = { x: 0, z: 0 };
    this.bumpBaseFocus = 5.0;
    this.bumpBaseStrength = 0.011;
    this._bumpSign = 1;
    this.contactT = 0;
    this.contactAmp = 0;
    this.contactTargetAmp = 0;
    this.contactSign = 1;
    this.contactRollAmp = 0;
    this.contactPhase = 0;
    this.contactAge = 0;      // 本次贴墙已持续时长（起停渐变用）
    this.lastBump = null;
  }

  get active() { return this.t >= 0; }
  get bumpActive() { return this.bumpT >= 0; }
  get contactActive() { return this.contactT > 0; }

  /** 触发一次撞击（可叠加：取更强的一次，重置时间轴） */
  impact({ intensity = 1 } = {}) {
    if (this.tripActive) return false;
    const raw = Number(intensity);
    const v = Number.isFinite(raw) ? raw : 1;
    const I = Math.max(0.25, Math.min(2.0, v));
    // 记录撞击瞬间的"基础焦点/景深"（由 phone control 每帧写 post.dof），回焦时回到它
    const post = this.post;
    if (post && post.dof) {
      this.baseFocus = post.dof.focusDistance;
      this.baseStrength = post.dof.strength;
    }
    // 叠加：如果同一时刻连撞，取较强；否则重新开始
    this.intensity = Math.max(I, this.active ? this.intensity * 0.6 : 0);
    this.t = 0;
    this._phase = (this.stats.impacts * 1.7) % (Math.PI * 2);
    this.stats.impacts++;
    this.lastImpactAt = nowSec();
    return true;
  }

  /**
   * 撞墙/撞边/落地/台阶的相机反馈（唯一入口）。
   * @param {string} kind 'wall'|'ledge'|'stepUp'|'land'
   * @param {number} intensity 0.15..2（player 事件给多少用多少，内部 clamp）
   * @param {{x:number,y:number,z:number}|null} normal 碰撞法线（世界空间；wall/ledge 用）
   * @returns {boolean} 是否生效（trip 接管时 false）
   */
  bump(kind = 'wall', intensity = 1, normal = null) {
    if (this.tripActive) return false;
    const k = BUMP_KINDS.includes(kind) ? kind : 'wall';
    const P = BUMP_CFG[k];
    const I = Math.max(0.15, Math.min(2, Number.isFinite(intensity) ? intensity : 1));
    const post = this.post;
    if (post && post.dof) {
      this.bumpBaseFocus = post.dof.focusDistance;
      this.bumpBaseStrength = post.dof.strength;
    }
    this.bumpKind = k;
    this.bumpI = I;
    this.bumpT = 0;
    this.bumpDur = P.dur;
    const nx = normal && Number.isFinite(normal.x) ? normal.x : 0;
    const nz = normal && Number.isFinite(normal.z) ? normal.z : 0;
    this.bumpNorm.x = nx;
    this.bumpNorm.z = nz;
    // 侧滚方向：法线相对视线的左右侧（玩家 yaw）；无 yaw 时用 normal.x 符号
    const yaw = this.player && Number.isFinite(this.player.yaw) ? this.player.yaw : 0;
    const lateral = nx * Math.cos(yaw) - nz * Math.sin(yaw);
    this._bumpSign = Math.abs(lateral) > 1e-4 ? Math.sign(lateral) : (nx !== 0 ? Math.sign(nx) : -1);
    // 持续贴墙：低频 contact rumble 刷新（不重复起振，只维持）
    if (k === 'wall' || k === 'ledge' || k === 'scrape') {
      this._holdContact(Math.min(1.4, 0.5 + 0.6 * I), this._bumpSign);
    }
    this.stats.bumps++;
    this.lastBump = { kind: k, intensity: I, at: nowSec(), normal: { x: round4(nx), z: round4(nz) } };
    return true;
  }

  /** 持续贴墙：只刷新低频 rumble（不重新触发冲击；app 可按 120ms 冷却调） */
  contact(intensity = 1, normal = null) {
    if (this.tripActive) return false;
    const I = Math.max(0.15, Math.min(2, Number.isFinite(intensity) ? intensity : 1));
    let sign = this.contactSign;
    if (normal && Number.isFinite(normal.x)) {
      const yaw = this.player && Number.isFinite(this.player.yaw) ? this.player.yaw : 0;
      const lateral = normal.x * Math.cos(yaw) - (normal.z || 0) * Math.sin(yaw);
      if (Math.abs(lateral) > 1e-4) sign = Math.sign(lateral);
    }
    this._holdContact(Math.min(1.4, 0.35 + 0.7 * I), sign);
    return true;
  }

  _holdContact(amp, sign) {
    if (this.contactT <= 0) {
      this.contactAge = 0;
      this.contactAmp = amp;
      this.contactRollAmp = amp * sign;
    }
    this.contactT = CONTACT_HOLD;
    this.contactTargetAmp = amp;
    this.contactSign = sign;
  }

  /** trip 接管相机时暂停叠加（避免和直坠运镜打架） */
  setTripActive(v) {
    this.tripActive = !!v;
    if (this.tripActive) { this.t = -1; this.bumpT = -1; this.contactT = 0; this.contactAge = 0; }
  }

  update(dt) {
    const d = Math.max(0, Math.min(0.1, Number(dt) || 0));
    const bumpWasActive = this.bumpT >= 0;
    // ---- 收敛量：三个计时器在任何 early-return 之前推进 ----
    if (this.t >= 0) {
      this.t += d;
      if (this.t >= DUR) { this.t = -1; this.intensity = 0; }
    }
    if (this.bumpT >= 0) {
      this.bumpT += d;
      if (this.bumpT >= this.bumpDur) this.bumpT = -1;
    }
    if (this.contactT > 0) {
      this.contactT = Math.max(0, this.contactT - d);
      this.contactPhase += d;
      this.contactAge += d;
      const follow = -Math.expm1(-CONTACT_FOLLOW_RATE * d);
      this.contactAmp += (this.contactTargetAmp - this.contactAmp) * follow;
      this.contactRollAmp += (this.contactTargetAmp * this.contactSign - this.contactRollAmp) * follow;
      if (this.contactT <= 0) { this.contactAmp = 0; this.contactAge = 0; }
    }
    const impactOn = this.t >= 0;
    const bumpOn = this.bumpT >= 0;
    const contactOn = this.contactT > 0 && this.contactAmp > 0;
    const post0 = this.post;
    // bump 结束：把 DOF 恢复到触发前基准（不留永久拉焦；impact 仍在时让 impact 接管）
    if (bumpWasActive && !bumpOn && !impactOn && post0 && post0.dof) {
      post0.dof.focusDistance = this.bumpBaseFocus;
      if (Number.isFinite(this.bumpBaseStrength)) post0.dof.strength = this.bumpBaseStrength;
    }
    if (!impactOn && !bumpOn && !contactOn) return null;

    const p = this.player;
    const cam = this.camera || (p && p.camera);
    const post = this.post;
    let focusWant = Infinity;
    let strengthMul = 1;
    let apply = false;

    // ---- A. 撞击镜头（口径不变） ----
    if (impactOn && cam) {
      const t = this.t;
      const I = this.intensity;
      const u = t / DUR;
      const rise = sampleKeys([[0, 0], [RISE, 1], [0.55, 0.42], [DUR, 0]], t);
      const pitchAdd = PITCH_ADD * rise * I;
      const roll = ROLL_AMP * I * Math.exp(-ROLL_DECAY * t) * Math.sin((Math.PI * 2 * ROLL_FREQ) * t + this._phase);
      const bell = Math.sin(Math.PI * clamp01(u / 0.9));
      const eyeDrop = -EYE_DROP * bell * I;
      const dolly = DOLLY_BACK * bell * I;
      cam.position.y += eyeDrop;
      cam.position.x += Math.sin(p ? p.yaw : 0) * dolly;
      cam.position.z += Math.cos(p ? p.yaw : 0) * dolly;
      cam.rotation.x += pitchAdd;
      cam.rotation.z += roll;
      const near = sampleKeys([[0, 0], [0.05, 1], [FOCUS_HOLD, 1], [FOCUS_HOLD + FOCUS_RETURN, 0]], t);
      focusWant = Math.min(focusWant, this.baseFocus + (FOCUS_NEAR - this.baseFocus) * near);
      strengthMul = Math.max(strengthMul, 1 + 0.35 * near);
      apply = true;
      if (t >= DUR) { this.t = -1; this.intensity = 0; }
    }

    // ---- B. bump（方向性冲击；法线/前向由事件给） ----
    if (bumpOn && cam) {
      const s = bumpSample(this.bumpT, this.bumpKind, this.bumpI);
      if (s) {
        const I = this.bumpI;
        const yaw = p && Number.isFinite(p.yaw) ? p.yaw : 0;
        const nX = this.bumpNorm.x, nZ = this.bumpNorm.z;
        const nLen = Math.hypot(nX, nZ);
        // 沿法线**反推**（被墙挡回来的方向）；没有法线时沿玩家后向
        const backX = nLen > 1e-4 ? -nX / nLen : Math.sin(yaw);
        const backZ = nLen > 1e-4 ? -nZ / nLen : Math.cos(yaw);
        const push = s.push * I;
        cam.position.x += backX * push;
        cam.position.z += backZ * push;
        cam.position.y += s.eyeDrop;
        cam.rotation.x += s.pitch;
        cam.rotation.z += s.roll * I * this._bumpSign;
        focusWant = Math.min(focusWant, this.bumpBaseFocus + (BUMP_CFG[this.bumpKind].focus - this.bumpBaseFocus) * s.focusPull);
        strengthMul = Math.max(strengthMul, s.strengthMul);
        apply = true;
      }
    }

    // ---- C. contact rumble（贴墙低频；只做很小的位置/角度抖动） ----
    if (contactOn && cam) {
      const w = Math.PI * 2 * CONTACT_FREQ;
      // 起停渐变（0.18s）：贴墙不会"啪"地满幅，离开也不会骤停（用户：过生硬）
      const ease = (v) => { const x = clamp01(v); return x * x * (3 - 2 * x); };
      const envC = Math.min(ease(this.contactAge / CONTACT_FADE), ease(this.contactT / CONTACT_FADE));
      const a = this.contactAmp * envC;
      const nx = Math.sin(w * this.contactPhase);
      const nz = Math.cos(w * this.contactPhase * 0.87);
      cam.position.y += nx * CONTACT_SCALE * a * 0.55;
      cam.position.x += nz * CONTACT_SCALE * a * 0.35;
      cam.rotation.z += nx * CONTACT_ROLL * envC * this.contactRollAmp;
      cam.rotation.x += nz * CONTACT_PITCH * a;
      apply = true;
    }

    // ---- D. DOF：每帧写绝对值 = 更强的那个拉焦目标（impact / bump 不互相覆盖成怪值） ----
    if (apply && post && post.dof && Number.isFinite(focusWant)) {
      const dof = post.dof;
      dof.focusDistance = focusWant;
      const baseS = impactOn ? this.baseStrength : this.bumpBaseStrength;
      if (Number.isFinite(baseS)) dof.strength = Math.max(0.001, baseS * strengthMul);
    }
    this.last = apply ? { impact: impactOn, bump: bumpOn ? this.bumpKind : null, contact: contactOn } : null;
    return this.last;
  }

  reset() {
    this.t = -1;
    this.intensity = 0;
    this.tripActive = false;
    this.bumpT = -1;
    this.bumpKind = null;
    this.bumpDur = 0;
    this.bumpNorm.x = 0;
    this.bumpNorm.z = 0;
    this.contactT = 0;
    this.contactAmp = 0;
    this.contactTargetAmp = 0;
    this.contactSign = 1;
    this.contactRollAmp = 0;
    this.contactPhase = 0;
    this.contactAge = 0;
    this.last = null;
    this.lastBump = null;
  }

  snapshot() {
    return {
      active: this.active,
      t: +Math.max(0, this.t).toFixed(3),
      intensity: +this.intensity.toFixed(3),
      impacts: this.stats.impacts,
      tripActive: this.tripActive,
      bump: this.bumpActive ? {
        kind: this.bumpKind,
        t: +this.bumpT.toFixed(3),
        intensity: +this.bumpI.toFixed(3),
        dur: this.bumpDur,
      } : null,
      contact: this.contactActive ? { t: +this.contactT.toFixed(3), amp: +this.contactAmp.toFixed(3) } : null,
      bumps: this.stats.bumps,
      lastBump: this.lastBump,
    };
  }
}

function nowSec() {
  return (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
}
