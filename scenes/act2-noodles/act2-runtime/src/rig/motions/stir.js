// 老板：站在灶台后，右手握长勺在锅里画圈，左手撑台面，偶尔抬头看客人。
//
// 长勺 100% 蒙在 Hand.R 上（烘进同一个点云），所以"手到哪，勺到哪"是白送的 ——
// 只要把手放到锅的上方，勺子自然会伸进锅里。勺子的**指向**由前臂方向决定
// （A-pose 里勺子顺着小臂垂下来），所以 handBack / handRise 一改，勺尖的入锅深度就变。
//
// 抬头不是切动作，是在头上叠一条曲线 —— 切动作会跳一下。
// 想要"情节让他抬头"：inst.motion.forceLookUp()，或者播一幕（见 forceLookUp 注释）。
import * as THREE from 'three';
import { solveArm } from '../ik.js';

export const STIR_DEFAULTS = {
  // ── 锅（模型空间，x 右 / y 后 / z 上；由旧 cook 动画里勺尖轨迹反解，已乘 0.97 缩放）
  potX: -0.087,
  potY: -0.30,        // 锅沉在柜台里：锅沿比柜台台面低，勺尖进门就看不见
  potZ: 0.78,
  // ── 搅动
  radius: 0.030,      // 手画的圈半径（米）；手够不着大圈，勺尖的圈另有 tipR
  hz: 0.55,           // 每秒几圈
  handBack: 0.20,     // 手在锅心后面多远（越大勺越浅）
  handRise: 0.48,     // 手比锅心高多少：手要抬到柜台台面之上，勺柄才露出来
  handSide: 0.0,      // 手左右偏（米）
  wristRoll: 0,       // 手腕绕长勺轴拧（度）：只转勺子朝向，不改位置
  wristTilt: 0,       // 额外俯仰（度）：让勺尖翘起/扎下
  armReach: 0.985,
  // 勺子方向修正（默认值由烘焙结果算出：勺尖 − 手骨，都是中立姿势的模型空间坐标）
  ladleVec: [-0.2038, -0.0194, -0.6548],
  aimLadle: 1,        // 1 = 主动把勺尖指向锅（不加这句勺子会横着甩）
  tipR: 0.060,        // 勺尖在锅里画的圈半径（真正的搅拌幅度）
  tipPhase: Math.PI / 2,  // 勺尖与手位的相位差：错开 90° 才会真的在锅里扫
  // ── 左手撑台
  leftOnCounter: 1,
  leftX: 0.233,
  leftY: -0.20,
  leftZ: 1.14,
  // ── 身体
  lean: 6,            // 前倾
  sway: 1.6,          // 随搅动左右摆（度）
  bob: 1.0,           // 随搅动上下（度）
  headDown: 8,        // 平时低头看锅
  breathHz: 0.2,
  // ── 抬头（偶发 + 强制）
  lookUpEvery: 9.0,   // 每隔多少秒自己抬一次
  lookUpDur: 2.2,     // 抬起来停多久
  lookUpEase: 0.55,   // 抬起/放下各占多少秒
  lookUpPitch: 26,    // 抬起角度（度）
  lookUpTurn: 6,      // 抬起时头稍微转一点
};

const X = new THREE.Vector3(1, 0, 0);
const Z = new THREE.Vector3(0, 0, 1);

export class StirMotion {
  constructor(params = {}) {
    this.p = { ...STIR_DEFAULTS, ...params };
    this.name = 'stir';
    this._t = 0;
    this._forced = 0;      // 强制抬头剩余秒数
    this._dur = this.p.lookUpDur;   // 当前这次抬头的总时长（_forced 从它往下减）
    this._nextLook = this.p.lookUpEvery * 0.6;
  }

  enter(sk, inst) {
    inst.phase = 0;
    inst.travel = 0;
    this._t = 0;
    // 长勺在**手骨局部**里的方向：中立姿势下 手骨世界朝向⁻¹ × (勺尖−手骨)。
    // 算一次就够，之后每帧只要把当前手骨朝向转过去。
    const hi = sk.bone('Hand.R');
    if (hi >= 0) {
      const q0 = sk.restWorldQ[hi].clone();
      const d = new THREE.Vector3().fromArray(this.p.ladleVec).normalize();
      this._ladleLocal = d.applyQuaternion(q0.clone().invert()).normalize();
      this._handIdx = hi;
    } else {
      this._ladleLocal = null;
      this._handIdx = -1;
      console.warn('[stir] 没有 Hand.R，勺子朝向不做修正');
    }
  }

  /** 情节里让他抬头：调一次就抬一次（dur 省略用 lookUpDur）。
   *  已经在抬的时候再调：**保持已经抬起的进度不变**，只把剩余时间拉长，
   *  不会"先放下再重新抬"（那是之前 `_forced` 被直接覆盖 + `_dur` 没跟着改的 bug）。 */
  forceLookUp(dur) {
    const d = Math.max(0.4, dur ?? this.p.lookUpDur);
    if (this._forced > 0) {
      const elapsed = Math.max(0, this._dur - this._forced);   // 已经抬了多久
      this._dur = Math.max(d, elapsed + 0.4);
      this._forced = this._dur - elapsed;                      // 剩余 = 新总时长 − 已抬
    } else {
      this._dur = d;
      this._forced = d;
    }
    return this;
  }

  apply(sk, inst, dt) {
    const p = this.p;
    this._t += dt;
    const t = this._t;

    // ① 上身：前倾 + 随搅动轻微起伏
    const w = 2 * Math.PI * p.hz * t;
    sk.rotateWorld('Spine', X, p.lean + p.bob * 0.4 * Math.sin(w));
    sk.rotateWorld('Spine', Z, p.sway * 0.5 * Math.sin(w));
    sk.rotateWorld('Chest', X, p.lean * 0.3 + p.bob * 0.3 * Math.cos(w));
    sk.rotateWorld('Chest', Z, p.sway * 0.5 * Math.sin(w));
    sk.update();

    // ② 右手：在锅上方画圈
    const cx = p.potX + p.handSide + p.radius * Math.cos(w);
    const cy = p.potY + p.handBack + p.radius * Math.sin(w);
    const cz = p.potZ + p.handRise;
    const hand = new THREE.Vector3(cx, cy, cz);
    const over = solveArm(sk, 'R', hand, 0);
    sk.update();

    // ③ 把勺子拧进锅
    //    IK 只保证"手在哪"，手绕小臂轴的转角是任意的 —— 不管它，勺尖会横到身体另一侧去。
    //    所以这里显式把手骨朝向转成"勺尖指向锅里那一点"。
    if (p.aimLadle > 0.5 && this._ladleLocal && this._handIdx >= 0) {
      const hp = sk.pos(this._handIdx, new THREE.Vector3());
      const qc = sk.worldQuat(this._handIdx, new THREE.Quaternion());
      const dcur = this._ladleLocal.clone().applyQuaternion(qc).normalize();
      const target = new THREE.Vector3(
        p.potX + p.tipR * Math.cos(w + p.tipPhase),
        p.potY + p.tipR * Math.sin(w + p.tipPhase),
        p.potZ);
      const dwant = target.sub(hp).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(dcur, dwant);
      sk.setWorldQuat(this._handIdx, q.multiply(qc));
      sk.update();
    }

    // 手腕微调（位置不动，只转勺子朝向）
    if (p.wristRoll) sk.rotate('Hand.R', new THREE.Vector3(0, 1, 0), p.wristRoll);
    if (p.wristTilt) sk.rotateWorld('Hand.R', X, p.wristTilt);
    sk.update();

    // ③ 左手撑台面
    if (p.leftOnCounter > 0.5) {
      const lh = new THREE.Vector3(p.leftX, p.leftY, p.leftZ);
      solveArm(sk, 'L', lh, 0);
    }

    // ④ 抬头：偶发（定时）+ 强制（事件），合成一条 0..1 的曲线叠在脖子上
    if (this._forced > 0) this._forced = Math.max(0, this._forced - dt);
    // 定时触发只在"没在抬"时生效：否则会把 _dur 压回 lookUpDur，
    // 而 _forced 还停在更长的一次强制抬头上，elapsed 变负 → 头会突然放下。
    if (t >= this._nextLook) {
      if (this._forced <= 0) { this._dur = p.lookUpDur; this._forced = p.lookUpDur; }
      this._nextLook = t + p.lookUpEvery;
    }
    const ease = Math.max(0.15, p.lookUpEase);
    // 已抬起多久 = 本次总时长 − 剩余；两端各用 ease 做淡入淡出，中间保持
    const elapsed = this._dur - this._forced;
    const amt = this._forced > 0
      ? Math.max(0, Math.min(1, Math.min(elapsed, this._forced) / ease))
      : 0;
    const look = amt * amt * (3 - 2 * amt);      // smoothstep，抬起/放下都不会跳
    sk.rotateWorld('Neck', X, -p.headDown + p.lookUpPitch * look * 0.45);
    sk.rotateWorld('Neck', Z, p.lookUpTurn * look * 0.4);
    sk.rotateWorld('Head', X, -p.headDown * 0.6 + p.lookUpPitch * look * 0.55);
    sk.rotateWorld('Head', Z, p.lookUpTurn * look * 0.6);
    sk.update();

    inst.reachOver = Math.max(0, over);
    inst.hipZ = sk.restP[sk.bone('Hips')] ? sk.restP[sk.bone('Hips')].z : 0.88;
    inst.lookUp = look;                          // 调试面板/探针可读
  }
}
