// 奶奶：一直在场上（站立发呆 / 时而踱两步）→ 听完那段就走到孩子旁边 → 转身面向他
// → 左手轻轻抚摸后背（两次）→ 顺势坐到身后的凳子上 → 前倾、双手搭腿、发呆。
//
// ── 为什么是"一条 motion 而不是几段替换"
// 她现在的**全部**行为都在这一条里：等待（在场）、踱步、走、停、转身、抚摸、坐下、坐定。
// 段与段之间的姿态必须连续（停下来的重心、转身时脚钉在哪、坐下时髋从哪个高度落下去），
// 拆成多个 motion 会在切换处跳。
//
// ── 腿/走姿不重写：内部委托给 gait.js
// 相位由位移驱动、贴地逐帧修正、停步用库里的 stop 片段（见 gait.js 的文件头）。
// 本文件只管：相位调度、转身（根朝向）、上身表演（抚摸）、坐下过渡和坐姿。
//
// ── 2026-11-21 三处重大修正（都在文件里留了原因）
//   ① **不再淡入/隐身**：原来"触发前 fade=0、触发后淡入再走"，读起来像"被孩子的声音召唤"。
//      现在她从第一帧就在场上（fade 恒 1），等待时站立发呆 + 偶尔踱两步；
//      触发后只是"从站姿起步"，没有出现/消失。
//   ② **走姿不再靠加快播放来压速度**：以前写 speed=0.55 覆盖了 gait 的"按片段实测支撑脚速度"
//      （0.31），播放倍率因此 1.77×、步频 204 步/分 —— 位移是慢的，腿在快倒腾。
//      现在 autoSpeed:true（gait 的 speed=0）→ 0.31 m/s / 116 步/分 / 零滑步。
//   ③ **收步用停步片段**：以前 walk→stop 直接把腿 IK 摁回站姿，实测单帧脚跳 118 mm。
//      现在 inst.state='stop' + stopP 推进，由 gait 交叉淡化到库里的停步片段。
//   ④ 新增**转身**（停下后原地转向小孩）—— 不转身左手根本够不到他的后背（他从她右手边过）。
//
// ── 坐标（2026-11-21 纠正过一次，别再搞反）
// 模型空间：**+x = 她的左手边**（UpperArm.L 在 x=+0.185）、−y = 前、+z = 上，脚底 z=0。
// 世界 = origin + right·x + (−fwd)·y + UP·z，right = cross(UP, fwd)（与 layout 的 basis 一致）。
// "前倾"是绕 **X** 转；绕 Z 是扭腰（以前坐下/抚摸写成绕 Z，肩位只走 0.01 m，等于没弯腰）。
//
// 触发：inst.walkInAt（由 src/rig/walk-in.js 按"听完那段 + 街道让行"排出来）；
//       inst.gmStartAt / inst.gmStroke 仍可用（控制台调试）。
import * as THREE from 'three';
import { GaitMotion } from './gait.js';
import { solveLeg, solveArm } from '../ik.js';
import { RIG } from '../../gfx/lightrig.js';

const UP = new THREE.Vector3().fromArray(RIG.up || [0, -1, 0]);
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const _d = new THREE.Vector3(), _r = new THREE.Vector3(), _f = new THREE.Vector3();
const _t = new THREE.Vector3(), _w = new THREE.Vector3(), _P = new THREE.Vector3();
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);

export class GrandmaMotion {
  constructor(params = {}) {
    this.p = {
      // ---- 走 ----
      // autoSpeed = 用 gait 实测的支撑脚速度（她 0.31 m/s / 116 步/分，构造上零滑步）。
      // walkSpeed 只给"让行排点"（walk-in 的 laneSpeed）用，必须与实测值一致。
      autoSpeed: true, walkSpeed: 0.31, walkDist: 4.93,
      decelDist: 0.34,            // 停步片段覆盖的距离（0.31 m/s × 2.2 s ÷ 2），离终点这么远开始收
      blend: 0.3,
      lean: 4, toeOut: 6, headDown: 4, armSwing: 0.45,
      // ---- 等待（在场）：呼吸 + 环视 + 偶尔踱两步 ----
      paceOn: true, paceEvery: [6.0, 10.0], paceDist: 0.42, paceSettle: 1.0,
      // 停步片段的根速度是"收到 0"而不是"立刻 0"，所以每端都会多滑出这么远。
      // 回程要提前这么多开始收，才刚好走回原位（否则一次一次踱步会把她挪走 —— 实测第一版每次 -0.15 m）。
      settleDist: 0.145,
      lookEvery: [3.0, 6.5], lookHold: [1.0, 2.2], lookYaw: 24, lookPitch: 3,
      // ---- 转身：停下之后面向小孩（不转身，左手够不到他的后背）
      faceTarget: true, turnT: 0.9,
      // ---- 抚摸（世界坐标）----
      strokeTarget: [4.738, 0.593, -1.432], strokeDown: [0, 0.181, 0],
      strokeHand: 'L',            // 用户明确要左手；'auto' = 按哪边肩近当场选
      strokeCount: 2, strokeDownT: 1.0, strokeUpT: 0.7,
      reachIn: 0.6, reachOut: 0.5, headTurn: 22, leanIn: 18,
      // 弯腰的量（实测 overshoot，2026-11-21）：30/0.12 → 差 15 cm；38/0.18 → 差 6 cm；
      // **45/0.22 → 0**（手正好落在后背上）；50/0.26 也是 0，但没必要弯那么深。
      // 为什么必须弯这么深：目标 z 0.59，她的肩 z 1.28 —— 差 0.69 m，而臂展只有 0.48 m。
      hipLean: 45, hipDrop: 0.22, twistIn: 12,
      strokeNear: 0.0,            // 兜底：还差一点时把手往自己这边收（面向之后应该用不到）
      // ---- 坐下（和 seat.js 同一套凳子几何）----
      seatH: 0.38, hipBack: 0.35, ankleZ: 0.1166, ankleY: 0.20, ankleX: 0.14,
      kneeOut: 0.30, footOut: 0.20, sitT: 1.8, seatLean: 14, seatHeadDown: 10,
      restThighUp: 0.07, restThighFwd: 0.08, restThighSide: 0.12,
      breath: 0.8, breathHz: 0.22, sway: 1.0, swayHz: 0.07,
      reach: 0.985, ...params,
    };
    this.gait = new GaitMotion({
      // ★ speed: 0 = 由 gait 按"这条片段在这具骨架上的实测支撑脚速度"推进 —— 不滑步的唯一口径
      speed: this.p.autoSpeed ? 0 : this.p.walkSpeed,
      rate: 1, strideBias: 1.0, blend: this.p.blend,
      armSwingAmp: this.p.armSwing,      // ⚠ gait 的字段名是 armSwingAmp（写 armSwing 会静默无效）
      lean: this.p.lean, toeOut: this.p.toeOut, headDown: this.p.headDown,
      ankleZ: 0.1171,
    });
    this.ph = 'idle';
    this.tPh = 0;             // 本阶段用时（阶段内曲线用它）
    this._t = 0;              // 全局时钟（呼吸/摇摆/环视用它 —— 否则每换一段呼吸相位会跳）
    this._hipsI = -1;
    this._standHip = null;
    this._standHipY = 0.033;
    this._strokeT = 0;
    this._strokeSide = null;
    this._reachWarned = false;
    this._idleDur = 7;
    this._look = null;
    this._pace = null;
    this._feet = null;        // 站姿：两只脚在模型空间的 [x, y, z]
    this._footWorld = [];     // 转身时钉在世界里的两只脚
    this._yaw0 = 0;
    this._stopDur = 2.2;
    this.lastOvershoot = 0;
  }

  get phase() { return this.ph; }

  /** 本阶段的名义时长（调参台状态行做分母；以前永远返回 sitT，走的时候显示 3.1 / 1.8 s） */
  phaseDur() {
    const p = this.p;
    return ({
      idle: this._idleDur, pace: (p.paceDist / 0.31) * 2 + p.paceSettle * 2,
      walk: Math.max(0.1, p.walkDist / Math.max(0.05, p.walkSpeed)),
      stop: this._stopDur, turn: p.turnT,
      reach: p.reachIn, stroke: p.strokeCount * (p.strokeDownT + p.strokeUpT),
      unreach: p.reachOut, sit: p.sitT, seated: 0,
    })[this.ph] ?? 1;
  }

  enter(sk, inst) {
    this._hipsI = sk.bone('Hips');
    this._standHip = this._hipsI >= 0 ? sk.p[this._hipsI].z : 0.80;
    this._standHipY = this._hipsI >= 0 ? sk.p[this._hipsI].y : 0.033;
    // ★ 不再淡入：她从头到尾都在场上（用户 2026-11-21：别再像被召唤出来的）
    inst.fade = 1;
    inst.speedScale = 1;
    inst.speed = this.p.walkSpeed;
    this.gait.enter(sk, inst);
    // 站姿 = gait 的"停步片段末帧"（prog=1、sw=1、根速度 0）。
    // 用它的末帧而不是自己 IK 一个站姿：这样"站 → 走"和"走 → 站"走同一条链路，
    // 两端都不会出现半帧的姿势跳变（以前 walk→stop 那一帧脚跳 118 mm 就是自己 IK 摁下去的）。
    inst.state = 'stop';
    inst.stopT = 99;
    inst.stopP = 1;
    inst.didStop = true;
    this._feet = null;
    this._footWorld.length = 0;
    this._strokeT = 0;
    this._strokeSide = null;
    this._reachWarned = false;
    this.lastOvershoot = 0;
    this._t = 0;
    this.ph = 'idle';
    this.tPh = 0;
    this._idleDur = rnd(this.p.paceEvery[0], this.p.paceEvery[1]);
    this._look = null;
    this._pace = null;
  }

  // ---------------------------------------------------------------- 坐标/工具

  /** 世界 → 模型空间（uBasis 的逆）。solveArm / solveLeg 的目标都要模型空间。 */
  worldToModel(inst, w, out = _t) {
    _f.copy(inst.fwd).normalize();
    _r.crossVectors(UP, _f).normalize();
    _d.copy(w).sub(inst.origin);
    return out.set(_d.dot(_r), -_d.dot(_f), _d.dot(UP));
  }

  /** 模型空间 (x,y,z) → 世界 */
  modelToWorld(inst, x, y, z, out) {
    _f.copy(inst.fwd).normalize();
    _r.crossVectors(UP, _f).normalize();
    return out.copy(inst.origin)
      .addScaledVector(_r, x).addScaledVector(_f, -y).addScaledVector(UP, z);
  }

  /** 抚摸目标（世界）。优先 inst.gmStroke，其次 props 里的默认值。 */
  _strokePoint(inst, u, out = _w) {
    const g = inst.gmStroke || this.p;
    const a = g.target || this.p.strokeTarget;
    const b = g.down || this.p.strokeDown;
    return out.set(a[0] + b[0] * u, a[1] + b[1] * u, a[2] + b[2] * u);
  }

  /** 抚摸用哪只手。'L'/'R' 强制；'auto' 按"哪边肩膀离目标近"（模型 +x = 她的左手边）。 */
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

  /** 站立/环视的随机时刻（每次都带一点变化，否则循环看得出来） */
  _rollLook() {
    const p = this.p;
    this._look = {
      t0: this._t, dur: rnd(p.lookHold[0], p.lookHold[1]),
      wait: rnd(0, p.lookEvery[1] - p.lookEvery[0]),
      yaw: rnd(-1, 1) * p.lookYaw, pitch: rnd(-1, 1) * p.lookPitch,
    };
  }

  /** 上身的"活着"：呼吸 + 重心左右 +（可选）环视转头。任何阶段都能叠。 */
  _upperIdle(sk, w = 1, look = true) {
    const p = this.p;
    if (!(w > 0)) return;
    sk.rotateWorld('Chest', X, p.breath * w * 0.7 * Math.sin(2 * Math.PI * this._t * p.breathHz));
    // 重心换脚：很慢的左右摆，幅度 1° 级。站着不动的人也不是雕像。
    sk.rotateWorld('Hips', Y, p.sway * w * 0.5 * Math.sin(2 * Math.PI * this._t * p.swayHz));
    sk.rotateWorld('Spine', Y, p.sway * w * 0.35 * Math.sin(2 * Math.PI * this._t * p.swayHz + 0.8));
    if (!look) return;
    if (!this._look && this._t > 1.5) this._rollLook();
    const L = this._look;
    if (!L) return;
    const t = this._t - L.t0;
    if (t > L.wait + L.dur * 2) { this._look = null; return; }
    // 过去 → 停 → 回来，全部平滑（不会一帧到位）
    const k = t < L.wait ? 0
      : t < L.wait + L.dur ? smooth((t - L.wait) / (L.dur * 0.45))
        : Math.max(0, 1 - smooth((t - L.wait - L.dur) / (L.dur * 0.55)));
    if (!(k > 0)) return;
    const y = L.yaw * k, pt = L.pitch * k;
    // 分层转头：真人不是只拧脖子（比例和 instance._gaze 同一套）
    sk.rotateWorld('Chest', Z, y * 0.12 * w);
    sk.rotateWorld('Neck', Z, y * 0.35 * w);
    sk.rotateWorld('Head', Z, y * 0.53 * w);
    sk.rotateWorld('Neck', X, pt * 0.4 * w);
    sk.rotateWorld('Head', X, pt * 0.6 * w);
  }

  /** 站定：脚钉在模型空间的目标上（转身之后目标会变），髋回站姿高度。
   *  @param {number} [hipLean] 髋前俯（度，绕模型 X 轴，+ = 前倾）
   *  @param {number} [hipDrop] 髋下蹲（米）。两者都**必须在解腿之前**给：
   *         腿根跟着髋走，先解腿再转髋/降髋会把脚从地上带起来。 */
  _standPose(sk, inst, hipLean = 0, hipDrop = 0) {
    const p = this.p;
    if (this._hipsI >= 0) sk.p[this._hipsI].set(0, this._standHipY, this._standHip - hipDrop);
    if (hipLean) sk.rotateWorld('Hips', X, hipLean);
    const ft = this._feet;
    for (const side of ['L', 'R']) {
      const sx = side === 'L' ? 1 : -1;
      const f = ft && ft[side] ? ft[side] : [sx * 0.105, 0.06, p.ankleZ];
      _t.set(f[0], f[1], f[2]);
      solveLeg(sk, side, _t, 0, p.reach, 0);
    }
    sk.rotateWorld('Spine', X, p.lean * 0.5);
  }

  /** 把这一帧的两只脚（模型空间 x,y,z）和站姿髋高记下来 —— 停步片段末帧的样子。 */
  _captureStance(sk) {
    const out = { L: [0.105, 0.06, this.p.ankleZ], R: [-0.105, 0.06, this.p.ankleZ] };
    for (const side of ['L', 'R']) {
      const i = sk.bone('Foot.' + side);
      if (i < 0) continue;
      sk.pos(i, _P);
      out[side] = [_P.x, _P.y, _P.z];
    }
    this._feet = out;
    if (this._hipsI >= 0) { this._standHip = sk.p[this._hipsI].z; this._standHipY = sk.p[this._hipsI].y; }
    return out;
  }

  /** gait 的停步阶段：推进 stopP → gait 交叉淡化到停步片段、根速度收到 0。 */
  _gaitStop(sk, inst, dt, dur) {
    inst.state = 'stop';
    inst.stopT = (inst.stopT || 0) + dt;
    inst.stopP = clamp01(inst.stopT / Math.max(0.05, dur));
    this.gait.apply(sk, inst, dt);
    return inst.stopP >= 1;
  }

  /** 转身：保持原点不动（先记 origin、改 fwd、再把 baseOrigin 反推），脚钉在世界里。
   *  只改 fwd 不反推 baseOrigin 的话，`origin = baseOrigin + fwd×travel` 会让人沿半径甩出去
   *  （走完 4.93 m 时这一下就是 4.9 m 的位移）。 */
  _turnTo(sk, inst, yaw, k) {
    const a = lerp(this._yaw0, yaw, k) * Math.PI / 180;
    const prev = inst.origin.clone();
    inst.fwd.set(Math.sin(a), 0, Math.cos(a));
    inst.fwd.addScaledVector(UP, -inst.fwd.dot(UP)).normalize();
    inst.baseOrigin.copy(prev).addScaledVector(inst.fwd, -inst.travel);
    if (this._footWorld.length === 2) {
      for (const side of ['L', 'R']) {
        this.worldToModel(inst, this._footWorld[side === 'L' ? 0 : 1], _t);
        solveLeg(sk, side, _t, 0, this.p.reach, 0);
      }
    }
    if (this._hipsI >= 0) sk.p[this._hipsI].set(0, this._standHipY, this._standHip);
    this._upperIdle(sk, 0.6, false);
  }

  _to(ph) { this.ph = ph; this.tPh = 0; }

  // ---------------------------------------------------------------- 主循环

  apply(sk, inst, dt) {
    const p = this.p;
    this.tPh += dt;
    this._t += dt;
    if (this._hipsI < 0) this._hipsI = sk.bone('Hips');

    // 触发：walkInAt 到点就起步（等待/踱步中都能直接起）
    const at = inst.walkInAt != null ? inst.walkInAt : inst.gmStartAt;
    const go = at != null && inst.time >= at && (this.ph === 'idle' || this.ph === 'pace');

    /** 从当前姿态起步：交给 gait，并把相位对齐到最近的触地帧（不会先飘一脚） */
    const startWalk = () => {
      this._to('walk');
      inst.state = 'walk';
      inst.speedScale = 1;
      inst.stopT = 0;
      inst.stopP = 0;
      inst._snapPhase = true;
    };

    // ---------- 等待：站定 + 呼吸/环视，偶尔踱两步 ----------
    if (this.ph === 'idle') {
      if (go) { startWalk(); return; }
      inst.state = 'stop';
      inst.stopP = 1;
      inst.stopT = 99;
      this.gait.apply(sk, inst, dt);           // 一直停在停步片段末帧（站姿）
      this._upperIdle(sk, 1, true);
      if (p.paceOn && this.tPh >= this._idleDur) {
        const t0 = inst.travel || 0;
        this._pace = { mode: 'go', dir: 1, end: t0 + p.paceDist, start: t0 };
        this._to('pace');
      }
      return;
    }

    // ---------- 踱步：走一小段 → 站住 → 原路走回 → 站住 ----------
    if (this.ph === 'pace') {
      if (go) { startWalk(); return; }
      const pc = this._pace;
      if (pc.mode === 'go') {
        inst.state = 'walk';
        inst.speedScale = pc.dir;               // 负 = 反向播放同一段步态（脚同样不打滑）
        this.gait.apply(sk, inst, dt);
        const done = pc.dir > 0 ? inst.travel >= pc.end : inst.travel <= pc.end;
        this._upperIdle(sk, 0.7, false);
        if (done) { inst.stopT = 0; inst.stopP = 0; pc.mode = 'settle'; }
        return;
      }
      if (this._gaitStop(sk, inst, dt, p.paceSettle)) {
        this._captureStance(sk);
        if (pc.dir > 0) {
          // 回程：目标 = 起点 + settleDist（停步片段自己还会往回滑这么远）
          this._pace = { mode: 'go', dir: -1, end: pc.start + p.settleDist, start: pc.start };
        } else {
          // ⚠ 这里**不 rebase**：baseOrigin 必须一直等于 props.at，否则"walk 到 travel=walkDist"
          //   就不再落在凳子上（`origin = baseOrigin + fwd × travel`）。踱步的残差只有几厘米，
          //   留着比动 baseOrigin 安全 —— 动它等于把人悄悄挪走。
          this._pace = null;
          this._to('idle');
          this._idleDur = rnd(p.paceEvery[0], p.paceEvery[1]);
        }
      }
      this._upperIdle(sk, 0.9, true);
      return;
    }

    // ---------- 走到小孩旁边（travel → walkDist） ----------
    if (this.ph === 'walk') {
      inst.speedScale = 1;
      inst.speed = p.walkSpeed;
      this._upperIdle(sk, 0.8, true);           // 走路时也有一点环视
      if (p.walkDist - inst.travel <= p.decelDist) {
        this._stopDur = Math.max(0.4, (this.gait.stopDuration && this.gait.stopDuration(1)) || 2.2);
        inst.stopT = 0;
        inst.stopP = 0;
        this._to('stop');
        return;
      }
      inst.state = 'walk';
      this.gait.apply(sk, inst, dt);
      return;
    }

    // ---------- 收步（停步片段；不再硬切） ----------
    if (this.ph === 'stop') {
      const done = this._gaitStop(sk, inst, dt, this._stopDur);
      this._upperIdle(sk, 0.4, false);
      if (!done) return;
      // 站定了：记住脚位和髋高（停步片段末帧），准备转身
      this._captureStance(sk);
      if (p.faceTarget) {
        this._strokePoint(inst, 0.5, _w);
        const want = Math.atan2(_w.x - inst.origin.x, _w.z - inst.origin.z) * 180 / Math.PI;
        const cur = Math.atan2(inst.fwd.x, inst.fwd.z) * 180 / Math.PI;
        let d = want - cur;
        while (d > 180) d -= 360;
        while (d < -180) d += 360;
        this._yaw0 = cur;
        this._turnYaw = cur + d;
        this._footWorld.length = 0;
        for (const side of ['L', 'R']) {
          this._footWorld.push(this.modelToWorld(inst,
            this._feet[side][0], this._feet[side][1], this._feet[side][2], new THREE.Vector3()));
        }
        this._to('turn');
      } else {
        this._to('reach');
        this._strokeT = 0;
      }
      return;
    }

    // ---------- 转身面向小孩（脚钉在地上，原地转） ----------
    if (this.ph === 'turn') {
      inst.state = 'stop';
      inst.stopP = 1;
      inst.stopT = 99;
      this._turnTo(sk, inst, this._turnYaw, smooth(this.tPh / Math.max(0.15, p.turnT)));
      if (this.tPh >= p.turnT) {
        this._footWorld.length = 0;
        this._feet = null;                     // 转过之后脚在模型空间的坐标变了，重新采
        this._captureStance(sk);
        this._to('reach');
        this._strokeT = 0;
      }
      return;
    }

    // ---------- 抬手 → 抚摸（两次） → 收手 ----------
    if (this.ph === 'reach' || this.ph === 'stroke' || this.ph === 'unreach') {
      inst.state = 'stop';
      inst.stopP = 1;
      inst.stopT = 99;
      const inW = this.ph === 'reach' ? clamp01(this.tPh / p.reachIn)
        : this.ph === 'unreach' ? 1 - clamp01(this.tPh / p.reachOut) : 1;
      // ⚠ 顺序定死：髋弯/微蹲 → 腰弯 → 手臂 IK → 腿 IK（腿最后解，脚才不会被带起来）
      this._standPose(sk, inst, p.hipLean * inW, p.hipDrop * inW);
      let u = 0;
      if (this.ph === 'stroke') {
        const cyc = p.strokeDownT + p.strokeUpT;
        const k = Math.floor(this._strokeT / cyc);
        const tt = this._strokeT - k * cyc;
        if (tt < p.strokeDownT) u = tt / Math.max(0.05, p.strokeDownT);
        else u = 1 - (tt - p.strokeDownT) / Math.max(0.05, p.strokeUpT);
        if (k >= p.strokeCount) this._to('unreach');
      }
      this._strokePoint(inst, u, _w);
      if (inW > 0.001) {
        const tgt = this.worldToModel(inst, _w, new THREE.Vector3());
        if (!this._strokeSide) this._strokeSide = this._pickStrokeSide(sk, inst);
        if (p.strokeNear) {
          const hd = Math.hypot(tgt.x, tgt.y) || 1;
          const s = Math.max(0, 1 - p.strokeNear / hd);
          tgt.x *= s; tgt.y *= s;
        }
        const sx = this._strokeSide === 'L' ? 1 : -1;
        // 腰朝小孩转（+Z 把一侧肩往前送）→ 再前倾（+X 是前倾轴）
        sk.rotateWorld('Spine', Z, sx * p.twistIn * inW);
        sk.rotateWorld('Spine', X, p.leanIn * inW * 0.6);
        sk.rotateWorld('Chest', X, p.leanIn * inW * 0.4);
        sk.rotateWorld('Head', X, (p.seatHeadDown + 6) * inW);        // 低头看手
        sk.rotateWorld('Head', Z, p.headTurn * inW * 0.35 * sx);
        const ov = solveArm(sk, this._strokeSide, tgt, 0);
        this.lastOvershoot = ov;
        if (ov > 0 && !this._reachWarned) {
          this._reachWarned = true;
          console.warn(`[grandma] 抚摸够不到：还差约 ${(ov * 100).toFixed(0)} cm`
            + `（臂展 0.48 m；调 hipLean/hipDrop/leanIn/twistIn，或把 strokeTarget 往她这边挪）`);
        }
      }
      if (this.ph === 'reach' && this.tPh >= p.reachIn) { this._to('stroke'); this._strokeT = 0; }
      if (this.ph === 'stroke') {
        this._strokeT += dt;
        const total = p.strokeCount * (p.strokeDownT + p.strokeUpT);
        if (this._strokeT >= total) this._to('unreach');
      }
      if (this.ph === 'unreach' && this.tPh >= p.reachOut) this._to('sit');
      return;
    }

    // ---------- 坐下（髋降 + 腿折叠 + 前倾） ----------
    if (this.ph === 'sit' || this.ph === 'seated') {
      inst.speedScale = 0;
      const t = this.ph === 'sit' ? clamp01(this.tPh / Math.max(0.2, p.sitT)) : 1;
      const k = smooth(t);
      if (this._hipsI >= 0) {
        sk.p[this._hipsI].set(0, lerp(this._standHipY, p.hipBack, k),
          lerp(this._standHip, p.seatH, k));
      }
      const ft = this._feet || { L: [0.105, 0.06], R: [-0.105, 0.06] };
      for (const side of ['L', 'R']) {
        const sx = side === 'L' ? 1 : -1;
        _t.set(lerp(ft[side][0], sx * p.ankleX, k), lerp(ft[side][1], p.ankleY, k), p.ankleZ);
        solveLeg(sk, side, _t, 0, p.reach, p.kneeOut * k);
        if (p.footOut) sk.rotateWorld('Foot.' + side, Z, sx * p.footOut * k);
      }
      sk.rotateWorld('Hips', Z, -lerp(2, -2, k));
      sk.rotateWorld('Spine', X, p.seatLean * k);
      sk.rotateWorld('Head', X, p.seatHeadDown * k);
      sk.rotateWorld('Head', Z, p.seatLean * k * 0.12);
      if (k > 0.6) this._handsOnThighs(sk, (k - 0.6) / 0.4);
      if (this.ph === 'sit' && t >= 1) this._to('seated');
      if (this.ph === 'seated') {
        const ph = 2 * Math.PI * this._t * p.swayHz;
        sk.rotateWorld('Spine', Y, p.sway * Math.sin(ph));
        sk.rotateWorld('Chest', X, p.breath * Math.sin(2 * Math.PI * this._t * p.breathHz));
        this._upperIdle(sk, 0.35, true);
      }
      return;
    }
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

  debugState() {
    return {
      variant: this.ph,
      segT: +this.tPh.toFixed(2),
      segDur: +this.phaseDur().toFixed(2),
      overshoot: +this.lastOvershoot.toFixed(3),
      hand: this._strokeSide || this.p.strokeHand,
    };
  }
}
