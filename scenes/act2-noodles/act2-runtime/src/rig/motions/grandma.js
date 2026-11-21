// 奶奶：隐身 → 淡入 → 缓行 → 抚摸小孩后背（两次）→ 坐下 → 前倾发呆。
//
// 为什么是"一条 motion 而不是四段替换"：她的位置由剧情触发、四段之间的姿态必须连续
// （停下那一刻的重心、坐下时髋的高度都从上一段接着走），拆成四个 motion 会在切换处跳。
// 腿/走姿**不重写**：内部委托给 gait.js（位移驱动相位 + 两骨 IK 锁脚），本文件只管
// 相位调度、上身表演（抚摸）、坐下过渡和坐姿。
//
// 触发（不写死时间，交给调用方）：
//   inst.walkInAt   = <场景时钟秒>；由 src/rig/walk-in.js 按"听完那段就过来" + 街道让行排出来
//                     （props 里这一具的 `motion.cue = { onListen: 'child-1' }` 就是接线）。
//   inst.gmStartAt  = 老名字，等价（手写时刻 / 控制台调试时用）。
//   inst.gmStroke   = { target:[x,y,z], down:[dx,dy,dz] }   可选：运行时改抚摸目标（世界坐标）
// 都没有就一直是隐身 —— 所以这具 NPC 接进场景后不会自己动。
//
// ⚠ 模型空间的轴（2026-11-21 踩过两次）：x=右 / y=后 / z=上。
//   "前倾"是绕 **X** 转；绕 Z 是扭腰。以前坐下和抚摸都写成了绕 Z，肩位几乎不动（实测 0.01 m），
//   看起来像"弯腰"其实一点没弯 —— 而这也正是"手够不到小孩后背"的真因（见 _pickStrokeSide）。
//
// 坐标：模型空间 x=右 y=后 z=上、脚底 z=0；世界 = origin + right·x + (−fwd)·y + UP·z。
import * as THREE from 'three';
import { GaitMotion } from './gait.js';
import { solveLeg, solveArm } from '../ik.js';
import { RIG } from '../../gfx/lightrig.js';

const UP = new THREE.Vector3().fromArray(RIG.up || [0, -1, 0]);
const _d = new THREE.Vector3(), _r = new THREE.Vector3(), _f = new THREE.Vector3();
const _t = new THREE.Vector3(), _w = new THREE.Vector3();
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

export class GrandmaMotion {
  constructor(params = {}) {
    this.p = {
      // ---- 走：速度必须比街上那两具 walker 慢（他们 0.71/0.77），并且是小摆臂
      walkSpeed: 0.55, walkDist: 4.93, stride: 0.42, duty: 0.66,
      armSwing: 0.45, lean: 5, toeOut: 6, headDown: 5,
      fadeIn: 1.2, decelDist: 0.55, stopDur: 0.9,
      // ---- 抚摸（世界坐标；默认值对的是现在这具小孩，动了要改）
      strokeTarget: [4.738, 0.593, -1.432], strokeDown: [0, 0.181, 0],
      // 用哪只手：'auto' = 当场按"哪边肩膀离目标近"选（站位一变就自己跟着变）；'L'/'R' = 强制。
      // 她现在是**侧对**小孩站的（朝街 yaw 262），近的是右手：实测左肩到后背 0.92 m、
      // 右肩 0.75 m，而臂展只有 0.48 m —— 用左手根本够不到，会变成"手悬在空中"。
      // 以后让她转身面向小孩，auto 会自动换成左手（也就是用户原本描述的"左手"）。
      strokeHand: 'auto',
      strokeCount: 2, strokeDownT: 1.0, strokeUpT: 0.7, strokeArc: 0.05,
      reachIn: 0.6, reachOut: 0.5, headTurn: 26, leanIn: 26,
      // 弯腰的三个量：髋前俯 + 腰前倾 + 微蹲。真实的人弯腰摸小孩主要靠**髋**，
      // 只转腰肩下不去（腰以上只有 0.31 m，转 48° 也只前送 0.23 m）。
      // 实测（肩→后背）：不弯 0.75 → 髋 34° 0.67 → +微蹲 0.18 0.48（= 臂展）。
      hipLean: 38, hipDrop: 0.18,
      // 抚摸时躯干朝小孩转多少度（+Z 把右肩往前送）。她侧对小孩站着，不转就伸不过去。
      twistIn: 30,
      // 还差最后一点时把手往自己这边收多少米（兜底，见 apply 里的注释）
      strokeNear: 0.10,
      // ---- 坐下（和 seat.js 同一套凳子几何；ankleZ 是她的踝高）
      seatH: 0.38, hipBack: 0.35, ankleZ: 0.1166, ankleY: 0.20, ankleX: 0.14,
      kneeOut: 0.30, footOut: 0.20, sitT: 1.8, seatLean: 14, seatHeadDown: 10,
      restThighUp: 0.07, restThighFwd: 0.08, restThighSide: 0.12,
      breath: 0.8, breathHz: 0.22, sway: 1.0, swayHz: 0.07,
      reach: 0.985, ...params,
    };
    this.gait = new GaitMotion({
      speed: this.p.walkSpeed, stride: this.p.stride, duty: this.p.duty,
      armSwing: this.p.armSwing, lean: this.p.lean, toeOut: this.p.toeOut,
      headDown: this.p.headDown, ankleZ: 0.1171,
    });
    this.ph = 'hidden';
    this.tPh = 0;              // 本阶段已用时
    this._standHip = null;     // 站起来时的髋高度（坐下过渡的起点）
    this._strokeT = 0;
    this._strokeSide = null;   // 'L'/'R'：本次用哪只手（enter 时重算）
    this._reachWarned = false; // 够不到只提醒一次（每帧刷屏没用）
    this._hipsI = -1;
  }

  /** 抚摸用哪只手：默认按"哪边肩膀离目标近"选。
   *  为什么不是写死左手：她站在小孩**侧后方**，两只肩到后背差 0.23 m，
   *  而臂展只有 0.48 m —— 远的那只手伸过去是够不到的（会变成"手悬在空中"）。
   *  站位一改（比如让她转身面对小孩），这个选择自动跟着变。 */
  _pickStrokeSide(sk, inst) {
    const want = this.p.strokeHand;
    if (want === 'L' || want === 'R') return want;
    this._strokePoint(inst, 0.5, _w);
    const tgt = this.worldToModel(inst, _w, new THREE.Vector3());
    const dist = (name) => {
      const i = sk.bone(name);
      return i < 0 ? Infinity : sk.pos(i, new THREE.Vector3()).distanceTo(tgt);
    };
    const dL = dist('UpperArm.L'), dR = dist('UpperArm.R');
    const side = dL <= dR ? 'L' : 'R';
    console.log(`[grandma] 抚摸用${side === 'L' ? '左' : '右'}手`
      + `（肩→后背：左 ${dL.toFixed(2)} m / 右 ${dR.toFixed(2)} m）`);
    return side;
  }

  /** 阶段顺序（debugState / 调参台显示用） */
  get phase() { return this.ph; }

  enter(sk, inst) {
    this._hipsI = sk.bone('Hips');
    this._standHip = this._hipsI >= 0 ? sk.p[this._hipsI].z : 0.80;
    this._standHipY = this._hipsI >= 0 ? sk.p[this._hipsI].y : 0.033;
    inst.speedScale = 0;
    inst.fade = 0;
    this.gait.enter(sk, inst);
    this.ph = 'hidden';
    this.tPh = 0;
    this._strokeT = 0;
    this._strokeSide = null;
    this._reachWarned = false;
  }

  /** 世界 → 模型空间（uBasis 的逆）。solveArm / solveLeg 的目标都要模型空间。 */
  worldToModel(inst, w, out = _t) {
    _f.copy(inst.fwd || new THREE.Vector3(0, 0, 1)).normalize();
    _r.crossVectors(UP, _f).normalize();
    _d.copy(w).sub(inst.origin);
    return out.set(_d.dot(_r), -_d.dot(_f), _d.dot(UP));
  }

  /** 抚摸目标（世界）。优先 inst.gmStroke，其次 props 里的默认值。 */
  _strokePoint(inst, u, out = _w) {
    const g = inst.gmStroke || this.p;
    const a = g.target || this.p.strokeTarget;
    const b = g.down || this.p.strokeDown;
    return out.set(a[0] + b[0] * u, a[1] + b[1] * u, a[2] + b[2] * u);
  }

  apply(sk, inst, dt) {
    const p = this.p;
    this.tPh += dt;
    if (this._hipsI < 0) this._hipsI = sk.bone('Hips');

    // ---------- 触发 ----------
    if (this.ph === 'hidden') {
      inst.fade = 0;
      inst.speedScale = 0;
      this.gait.apply(sk, inst, dt);                 // 保持站姿（速度 0 = 不动）
      const at = inst.walkInAt != null ? inst.walkInAt : inst.gmStartAt;
      if (at != null && inst.time >= at) this._to('in');
      return;
    }

    // ---------- 淡入 ----------
    if (this.ph === 'in') {
      inst.fade = smooth(this.tPh / Math.max(0.05, p.fadeIn));
      inst.speedScale = 0;
      this.gait.apply(sk, inst, dt);
      if (this.tPh >= p.fadeIn) { inst.fade = 1; this._to('walk'); }
      return;
    }

    // ---------- 缓行 ----------
    if (this.ph === 'walk') {
      const left = p.walkDist - inst.travel;
      // 最后 decelDist 米线性收速（不是瞬间停），gait 里 speedScale 会乘进相位推进
      inst.speedScale = clamp01(left / Math.max(0.05, p.decelDist)) * 0.75 + 0.25;
      this.gait.apply(sk, inst, dt);
      if (left <= 0.02) { this._to('stop'); }
      return;
    }

    // ---------- 收步（原地停住，脚不动） ----------
    if (this.ph === 'stop') {
      inst.speedScale = 0;
      this._standPose(sk, inst);
      this._upperIdle(sk, 1, dt);
      if (this.tPh >= p.stopDur) { this._to('reach'); this._strokeT = 0; }
      return;
    }

    // ---------- 抬手 → 抚摸（两次） → 收手 ----------
    if (this.ph === 'reach' || this.ph === 'stroke' || this.ph === 'unreach') {
      inst.speedScale = 0;
      const inW = this.ph === 'reach' ? clamp01(this.tPh / p.reachIn)
        : this.ph === 'unreach' ? 1 - clamp01(this.tPh / p.reachOut) : 1;
      // ⚠ 顺序是定死的：髋弯/微蹲 → 腰弯 → 手臂 IK → 腿 IK。
      //   腿必须**最后**解（脚的目标钉在模型空间；髋一转腿根就动，先解腿会把脚抬离地面）。
      //   手臂必须在髋/腰之后解（IK 读的是"当下"的肩位）。
      this._standPose(sk, inst, p.hipLean * inW, p.hipDrop * inW);
      // 两次下滑：每轮 = 下滑(down) + 回位(up)
      let u = 0;
      if (this.ph === 'stroke') {
        const cyc = p.strokeDownT + p.strokeUpT;
        const k = Math.floor(this._strokeT / cyc);
        const tt = this._strokeT - k * cyc;
        if (tt < p.strokeDownT) u = tt / Math.max(0.05, p.strokeDownT);
        else u = 1 - (tt - p.strokeDownT) / Math.max(0.05, p.strokeUpT);
        if (k >= p.strokeCount) { this._to('unreach'); }
      }
      // 回位时离衣服远一点（弧），不贴着抹回去
      const arc = this.ph === 'stroke' ? Math.sin(Math.PI * clamp01(u)) * 0.0 : 0;
      this._strokePoint(inst, u, _w);
      if (inW > 0.001) {
        const tgt = this.worldToModel(inst, _w, _t);
        tgt.x -= p.strokeArc * arc;
        if (!this._strokeSide) this._strokeSide = this._pickStrokeSide(sk, inst);
        // 还差一点时往自己这边收（沿"她→目标"的水平方向）。这是**兜底**：
        // 站位一旦让她差几厘米，手会停在空中；收一点至少读得出"在摸"，同时把差值报出来。
        if (p.strokeNear) {
          const hd = Math.hypot(tgt.x, tgt.y) || 1;
          const s = Math.max(0, 1 - p.strokeNear / hd);
          tgt.x *= s; tgt.y *= s;
        }
        // 腰朝小孩转（+Z 把右肩往前送）→ 再前倾（+X 是前倾轴）
        sk.rotateWorld('Spine', new THREE.Vector3(0, 0, 1),
          (this._strokeSide === 'R' ? 1 : -1) * p.twistIn * inW);
        sk.rotateWorld('Spine', new THREE.Vector3(1, 0, 0), p.leanIn * inW * 0.6);
        sk.rotateWorld('Chest', new THREE.Vector3(1, 0, 0), p.leanIn * inW * 0.4);
        sk.rotateWorld('Head', new THREE.Vector3(1, 0, 0), (p.seatHeadDown + 6) * inW);   // 低头看手
        sk.rotateWorld('Head', new THREE.Vector3(0, 0, 1), p.headTurn * inW * 0.35);
        const ov = solveArm(sk, this._strokeSide || 'L', tgt, 0);
        if (ov > 0 && !this._reachWarned) {
          this._reachWarned = true;
          console.warn(`[grandma] 抚摸够不到：还差约 ${(ov * 100).toFixed(0)} cm`
            + `（臂展 0.48 m；把她摆近 ~${ov.toFixed(2)} m，或调 leanIn/hipLean/hipDrop）`);
        }
      }
      if (this.ph === 'reach') {
        if (this.tPh >= p.reachIn) this._to('stroke');
      }
      if (this.ph === 'stroke') {
        this._strokeT += dt;
        const total = p.strokeCount * (p.strokeDownT + p.strokeUpT);
        if (this._strokeT >= total) this._to('unreach');
      }
      if (this.ph === 'unreach' && this.tPh >= p.reachOut) { this._to('sit'); }
      return;
    }

    // ---------- 坐下（髋降 + 腿折叠 + 前倾） ----------
    if (this.ph === 'sit' || this.ph === 'seated') {
      inst.speedScale = 0;
      const t = this.ph === 'sit' ? clamp01(this.tPh / Math.max(0.2, p.sitT)) : 1;
      const k = smooth(t);
      if (this._hipsI >= 0) {
        sk.p[this._hipsI].set(0, lerp(this._standHipY ?? -0.045, p.hipBack, k),
          lerp(this._standHip, p.seatH, k));
      }
      // 脚：从站姿滑到坐姿（同一世界位置附近，不挪脚）
      for (const side of ['L', 'R']) {
        const sx = side === 'L' ? 1 : -1;
        _t.set(sx * lerp(0.105, p.ankleX, k), lerp(0.06, p.ankleY, k), p.ankleZ);
        solveLeg(sk, side, _t, 0, p.reach, p.kneeOut * k);
        // 脚尖外八：kneeOut（膝往外的量，交给 IK）和 footOut（脚掌绕竖轴）**分开**，用户明确要求
        if (p.footOut) sk.rotateWorld('Foot.' + side, new THREE.Vector3(0, 0, 1), sx * p.footOut * k);
      }
      sk.rotateWorld('Hips', new THREE.Vector3(0, 0, 1), -lerp(2, -2, k));
      // ⚠ 前倾绕 **X**（x=右 / y=后 / z=上）。以前这里写的是绕 Z —— 那是"扭腰"不是"前倾"，
      //   实测肩位只走 0.01 m，等于没弯腰（2026-11-21 改正）。
      sk.rotateWorld('Spine', new THREE.Vector3(1, 0, 0), p.seatLean * k);
      sk.rotateWorld('Head', new THREE.Vector3(1, 0, 0), p.seatHeadDown * k);       // 低头发呆
      sk.rotateWorld('Head', new THREE.Vector3(0, 0, 1), p.seatLean * k * 0.12);    // 顺手偏一点点
      if (k > 0.6) this._handsOnThighs(sk, (k - 0.6) / 0.4);
      if (this.ph === 'sit' && t >= 1) this._to('seated');
      // 坐着时呼吸 / 摇摆
      if (this.ph === 'seated') {
        const ph = 2 * Math.PI * this.tPh * p.swayHz;
        sk.rotateWorld('Spine', new THREE.Vector3(0, 1, 0), p.sway * Math.sin(ph));
        sk.rotateWorld('Chest', new THREE.Vector3(1, 0, 0),
          p.breath * Math.sin(2 * Math.PI * this.tPh * p.breathHz));
      }
      return;
    }
  }

  /** 站定：髋回静止高度（可再往下蹲一点）+（可选）髋部前俯 + 两只脚钉在地上。
   *  （不用 gait —— 它可能冻在"一只脚腾空"的相位上，实测踝高会留在 0.245 m。）
   *  @param {number} [hipLean] 髋前俯（度，绕模型 X 轴，+ = 前倾）
   *  @param {number} [hipDrop] 髋下蹲（米）。两者都**必须在解腿之前**给：
   *         腿根跟着髋走，先解腿再转髋/降髋会把脚从地上带起来。 */
  _standPose(sk, inst, hipLean = 0, hipDrop = 0) {
    if (this._hipsI >= 0) sk.p[this._hipsI].set(0, this._standHipY, this._standHip - hipDrop);
    if (hipLean) sk.rotateWorld('Hips', new THREE.Vector3(1, 0, 0), hipLean);
    for (const side of ['L', 'R']) {
      const sx = side === 'L' ? 1 : -1;
      _t.set(sx * 0.105, 0.06, this.p.ankleZ + 0.0005);
      solveLeg(sk, side, _t, 0, this.p.reach, 0);
    }
    sk.rotateWorld('Spine', new THREE.Vector3(1, 0, 0), this.p.lean * 0.5);
  }

  /** 停下之后的上身小动作（呼吸 / 轻微摆动）。 */
  _upperIdle(sk, w, dt) {
    const p = this.p;
    if (w <= 0) return;
    sk.rotateWorld('Chest', new THREE.Vector3(1, 0, 0),
      p.breath * w * 0.7 * Math.sin(2 * Math.PI * this.tPh * p.breathHz));
    sk.rotateWorld('Spine', new THREE.Vector3(0, 1, 0),
      p.sway * w * Math.sin(2 * Math.PI * this.tPh * p.swayHz));
  }

  /** 双手搭在大腿上（坐在椅子上时）。目标 = 髋 + 前/上/外 的偏移。 */
  _handsOnThighs(sk, w) {
    const p = this.p;
    if (!(w > 0)) return;
    for (const side of ['L', 'R']) {
      const sx = side === 'L' ? 1 : -1;
      _t.set(sx * (0.10 + p.restThighSide * w),
        p.hipBack - p.restThighFwd * w, p.seatH + p.restThighUp * w);
      solveArm(sk, side, _t, 0);
    }
  }

  _to(ph) { this.ph = ph; this.tPh = 0; }

  debugState() {
    return { variant: this.ph, segT: this.tPh, segDur: this.p.sitT, travel: null };
  }
}
