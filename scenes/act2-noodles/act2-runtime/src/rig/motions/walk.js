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
  shoulderCounter: 0.55, // 脊柱反向扭转系数（肩与髋反向）
  armSwing: 16,        // 手臂前后摆幅（度）
  elbow: 12,           // 肘部常弯（度）
  lean: 3.0,           // 躯干前倾（度）
  headStab: 0.6,       // 头部稳定系数（0=跟着躯干晃，1=完全稳定）
  reach: 0.985,        // 腿长使用比例（防直腿锁死）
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
    // 骨盆扭转
    sk.rotate('Hips', Z, p.pelvisYaw * Math.sin(2 * Math.PI * ph));
    // 躯干：反向扭转 + 前倾
    sk.rotate('Spine', Z, -p.pelvisYaw * p.shoulderCounter * Math.sin(2 * Math.PI * ph));
    sk.rotate('Spine', X, p.lean);
    // 头：抵消一部分躯干晃动（"3A 味"就在这条）
    sk.rotate('Neck', Z, p.pelvisYaw * p.shoulderCounter * p.headStab * Math.sin(2 * Math.PI * ph));
    sk.rotate('Neck', X, -p.lean * 0.5);

    // ③ 手臂反摆（与同侧腿反相）
    for (const side of ['L', 'R']) {
      const lp = this._legPhase(ph, side);
      const sw = Math.cos(2 * Math.PI * lp);
      sk.rotate(`UpperArm.${side}`, X, p.armSwing * sw);
      sk.rotate(`LowerArm.${side}`, X, -p.elbow - Math.max(0, sw) * p.elbow * 0.6);
      sk.rotate(`Shoulder.${side}`, X, p.armSwing * sw * 0.15);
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
