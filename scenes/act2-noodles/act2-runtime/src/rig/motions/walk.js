// 走路：程序化步态 + 两骨 IK 锁脚。
//
// 为什么脚一定不会滑：
//   相位不是按时间推的，是按**位移**推的（phase += 速度·dt / 步幅）。
//   支撑期的踝目标在模型空间里以恒定速度从"前"走到"后"，而身体以同样的速度往前走，
//   两者相消 ⇒ 踝在世界里是钉住的。不需要接触检测、不需要惯性化、不需要脚锁状态机。
//
// 坐标系（模型空间）：x=右, y=后, z=上。前进 = −y。
import * as THREE from 'three';
import { solveLeg } from '../ik.js';

export const WALK_DEFAULTS = {
  stride: 0.62,        // 一个循环（两步）走多远，米
  speed: 0.62,         // 米/秒（默认 = stride / 1.0 s）
  duty: 0.62,          // 支撑期占比（0.5~0.7 之间最像人走）
  stepH: 0.055,        // 摆动期抬脚高度
  ankleZ: 0.10,        // 踝关节离地高度（= 烘焙时的绑定值）
  heelStrike: -14,     // 脚跟着地时的脚掌角（度，负 = 脚尖上翘）
  toeOff: 20,          // 脚尖蹬地时的脚掌角
  pelvisBob: 0.022,    // 骨盆上下起伏幅度
  pelvisSway: 0.012,   // 骨盆左右摆
  pelvisYaw: 3.0,      // 骨盆扭转（度）
  pelvisRoll: 1.5,     // 骨盆侧倾（度）
  shoulderCounter: 0.55, // 脊柱反向扭转系数（肩与髋反向）
  armSwing: 20,        // 手臂前后摆幅（度，绕模型 X 轴 = 真正的"前后"）
  armOut: 2.5,         // 手臂自然外张（度）
  elbow: 14,           // 肘部常弯（度）
  lean: 3.0,           // 躯干前倾（度）
  chestBob: 1.2,       // 胸腔随步频的小起伏（度）
  headBob: 1.0,        // 头部反向小起伏（度）
  headStab: 0.6,       // 头部稳定系数（0=跟着躯干晃，1=完全稳定）
  reach: 0.985,        // 腿长使用比例（防直腿锁死）
  // 插兜：'L' / 'R' / null。插兜的那只手臂不参与摆动
  pocket: null,
  pocketIn: 14,        // 上臂内收（度，绕 Y 轴）
  pocketBack: 8,       // 上臂后摆（度）
  pocketElbow: -62,    // 前臂内折（度）
};

const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (u) => u * u * (3 - 2 * u);
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

export class WalkMotion {
  constructor(params = {}) {
    this.p = { ...WALK_DEFAULTS, ...params };
    this.name = 'walk';
    this._tl = new THREE.Vector3();
    this._tr = new THREE.Vector3();
    this._hipZ = 0;
    this._footX = null;
  }

  enter(sk, inst) {
    inst.phase = 0;
    inst.laps = 0;
    inst.travel = 0;
    // 左右脚的固有横向位置（从绑定姿势取，避免硬编码 0.105）
    const l = sk.bone('Foot.L'), r = sk.bone('Foot.R');
    this._footX = {
      L: l >= 0 ? sk.restP[l].x : 0.105,
      R: r >= 0 ? sk.restP[r].x : -0.105,
    };
    sk.update();
    const hi = sk.bone('UpperLeg.L'), ki = sk.bone('LowerLeg.L'), fi = sk.bone('Foot.L');
    if (hi >= 0 && ki >= 0 && fi >= 0) {
      const L1 = sk.pos(hi, new THREE.Vector3()).distanceTo(sk.pos(ki, new THREE.Vector3()));
      const L2 = sk.pos(ki, new THREE.Vector3()).distanceTo(sk.pos(fi, new THREE.Vector3()));
      this._legLen = (L1 + L2) * this.p.reach;
    } else {
      this._legLen = 0.77;
    }
    this._hipRest = sk.bone('Hips') >= 0 ? sk.restP[sk.bone('Hips')].z : 0.88;
  }

  apply(sk, inst, dt) {
    const p = this.p;
    const cycleT = p.stride / p.speed;

    // ① 相位按位移推进
    let ph = inst.phase + (cycleT > 0 ? dt / cycleT : 0);
    if (ph >= 1) { ph -= Math.floor(ph); inst.laps += 1; }
    inst.phase = ph;
    inst.speed = p.speed;
    inst.travel = (inst.laps + ph) * p.stride;

    // ② 脚的横向目标 + 支撑/摆动轨迹
    const A = p.stride * p.duty * 0.5;          // 支撑期踝在模型空间里走过的半幅
    // 骨盆高度：保证"最前的那只脚"够得着（腿伸直但不锁死）
    const hMax = p.ankleZ + Math.sqrt(Math.max(0.02, this._legLen * this._legLen - A * A));
    const bob = p.pelvisBob * (0.5 - 0.5 * Math.cos(4 * Math.PI * ph));
    this._hipZ = Math.min(this._hipRest, hMax) - bob;

    const hips = sk.bone('Hips');
    if (hips >= 0) {
      sk.p[hips].set(p.pelvisSway * Math.sin(2 * Math.PI * ph), 0, this._hipZ);
    }
    //  pelvis 扭转 / 侧倾，脊柱反向，脖子再抵消一部分 —— 全部用模型空间轴
    const w = 2 * Math.PI * ph;
    sk.rotateWorld('Hips', Z, p.pelvisYaw * Math.sin(w));
    sk.rotateWorld('Hips', Y, p.pelvisRoll * Math.cos(w));
    sk.update();
    sk.rotateWorld('Spine', Z, -p.pelvisYaw * p.shoulderCounter * Math.sin(w));
    sk.rotateWorld('Spine', X, p.lean);
    sk.rotateWorld('Chest', X, p.lean * 0.4 + p.chestBob * Math.cos(2 * w));
    sk.rotateWorld('Neck', Z, -p.pelvisYaw * p.shoulderCounter * p.headStab * Math.sin(w));
    sk.rotateWorld('Neck', X, -p.lean * 0.6 - p.chestBob * 0.5 * Math.cos(2 * w));
    sk.rotateWorld('Head', X, -p.headBob * Math.cos(2 * w));

    // ③ 手臂：前后摆（绕模型空间 X 轴），不是左右甩
    for (const side of ['L', 'R']) {
      const lp = this._legPhase(ph, side);
      const swing = Math.cos(2 * Math.PI * lp);
      if (p.pocket === side) {
        // 插兜：上臂内收（绕 Y 轴，把手臂往身体内侧带）+ 略后摆，前臂前折，手落在髋前
        sk.rotateWorld(`UpperArm.${side}`, Y, (side === 'L' ? 1 : -1) * p.pocketIn);
        sk.rotateWorld(`UpperArm.${side}`, X, p.pocketBack);
        sk.rotateWorld(`LowerArm.${side}`, X, p.pocketElbow);
        sk.rotateWorld(`Hand.${side}`, X, -8);
        continue;
      }
      sk.rotateWorld(`UpperArm.${side}`, X, p.armSwing * swing);
      sk.rotateWorld(`UpperArm.${side}`, Z, (side === 'L' ? 1 : -1) * p.armOut);
      sk.rotateWorld(`LowerArm.${side}`, X, -p.elbow - Math.max(0, swing) * p.elbow * 0.5);
      sk.rotateWorld(`Shoulder.${side}`, X, p.armSwing * swing * 0.12);
    }
    sk.update();

    // ④ 腿：IK 钉踝
    let over = 0;
    for (const side of ['L', 'R']) {
      const lp = this._legPhase(ph, side);
      const t = side === 'L' ? this._tl : this._tr;
      let y, z, pitch;
      if (lp < p.duty) {
        const u = lp / p.duty;
        y = -A + 2 * A * u;                       // 相对身体从"前"走到"后"
        z = p.ankleZ;
        pitch = lerp(p.heelStrike, p.toeOff, smooth(u));
      } else {
        const u = (lp - p.duty) / (1 - p.duty);
        y = A - 2 * A * smooth(u);                // 摆回前面
        z = p.ankleZ + p.stepH * Math.sin(Math.PI * u);
        pitch = lerp(p.toeOff, p.heelStrike, u);
      }
      t.set(this._footX[side], y, z);
      over = Math.max(over, solveLeg(sk, side, t, pitch, p.reach));
    }
    inst.reachOver = over;
    inst.hipZ = this._hipZ;
  }

  _legPhase(ph, side) {
    let lp = ph + (side === 'R' ? 0.5 : 0);
    lp -= Math.floor(lp);
    return lp;
  }
}
