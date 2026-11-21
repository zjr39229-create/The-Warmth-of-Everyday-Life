// 奶奶：从第一帧就**坐在**孩子旁边那张凳子（`S_grandma`）上，面朝店面、身子微微偏向孩子那侧。
//
// 两个发呆变体轮流（用户 2026-11-21 定稿的"两个动作"）：
//   ① 略微前倾、双手搭在腿上发呆
//   ② 略微前倾、扭头环顾四方
// 孩子那段（聆听槽 `child-1`）**听完之后**做一次**一次性动作**：
//   扭头看向孩子 → 左手从后方绕过去、在他后背上抚摸两下 → 左手绕回来、头也回正 → 继续发呆。
//
// ── 为什么这条 motion 只剩坐姿（2026-11-21 大改）
// 用户原话：「做不出来算了，把之前奶奶的所有走路全部取消；奶奶一直坐在旁边的凳子」。
// 于是走路（gait 相位 / 让行排点 / 收步 / 转身 / 坐下过渡）**全部删掉**：
// 她不动地方，就没有"段与段之间必须接上位移"这件事，姿态完全由参数决定，最不容易出错。
// 现在只剩两件事：坐着（几何 + 呼吸 + 环顾）和那一套抚摸。
//
// ── 坐标（2026-11-21 纠正过一次，别再搞反）
// 模型空间：**+x = 她的左手边**、−y = 前、+z = 上，脚底 z = 0；**模型 y 正 = 往后**。
// 坐到凳上时骨盆在 (0, hipBack, seatH)，所以**凳心 = 模型原点后面 hipBack**，
// 也就是 props 里 `at = 凳心 + 朝前 × hipBack`（由 `seat:{id}` 反推，别手改 at）。
// 世界 = origin + right·x + (−fwd)·y + UP·z，right = cross(UP, fwd)。
// "前倾"是绕 **X** 转；绕 Z 是扭腰/转头（+Z = 转向她的左手边 = 孩子那一侧）。
//
// ── 抚摸为什么要"绕到后方"
// 她坐在孩子的**右后方**（他的背朝着她），所以左手的路径是「从自己左前方伸出去、绕到孩子背后」。
// 直线插值会让手从自己大腿里穿过去，所以路径要过"身后 + 偏下"的中间点（arcOut / arcBack / arcDown）。
// solveArm 只负责把**腕**钉到目标点上，手掌朝哪由 _handRoll 绕小臂自转决定。
//
// ── 触发
// `props.motion.cue = { when: 'end', onListen: 'child-1' }` → src/rig/walk-in.js 在
// 「听完那一刻」把 `inst.walkInAt` 写成当前时间（`when:'plan'` 才是老那套排点，已不用）。
// 调试：`inst.gmPatAt`（控制台直接给一个时刻）优先于 walkInAt。
import * as THREE from 'three';
import { solveLeg, solveArm } from '../ik.js';
import { RIG } from '../../gfx/lightrig.js';

const UP = new THREE.Vector3().fromArray(RIG.up || [0, -1, 0]);
const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
const _d = new THREE.Vector3(), _r = new THREE.Vector3(), _f = new THREE.Vector3();
const _t = new THREE.Vector3(), _arc = new THREE.Vector3();
const _vA = new THREE.Vector3(), _vB = new THREE.Vector3(), _vC = new THREE.Vector3();
const _tgt = new THREE.Vector3();
const _pole = new THREE.Vector3();          // 抚摸时肘的方位（喂 solveArm）
// 臂长读数专用（不能和 _vA.._vC 抢：那三个在 solveArm 前后都还在用）
const _sS = new THREE.Vector3(), _sK = new THREE.Vector3(), _sH = new THREE.Vector3();
// 抚摸目标的"位置旋钮"专用（_patPoints 里用，别和 _vA.._vC 抢）
const _pA = new THREE.Vector3(), _pB = new THREE.Vector3();
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
/** 数值兜底：props 里可能出现 null / 缺省（"跟另一个旋钮一样"），那就退回 fallback */
const num = (v, fb) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);

export class GrandmaMotion {
  constructor(params = {}) {
    // ★ 别的动作都有这一行，改写的时候漏了 —— 后果不是"少个标签"：
    //   调参台按 motion.name 去 dev/motion-tune.js 的注册表里找旋钮，
    //   name 是 undefined 就整组找不到，面板上直接变成「动作（未知）· 没有开放调参项」，
    //   人还照常站着/坐着演，看不出哪里不对。任何新动作都必须写 this.name。
    this.name = 'grandma';
    this.p = {
      // ---- 坐姿几何（和 seat.js / 蓝袄小伙同一套；0.38 = 凳面 0.30 + 髋半径 0.08）----
      seatH: 0.38, hipBack: 0.35,
      // 调参台的「暂停」：时间停住（相位 / 抚摸进度 / 呼吸都不走），但**姿势仍然每帧按当前
      // 参数重算** —— 所以能停在抚摸的某一帧上慢慢拖手位/肘角。只在面板里用，不写进导出。
      paused: false,
      ankleX: 0.14, ankleY: 0.20, ankleZ: 0.1166,   // ankleY：脚在髋前面 0.15 m（模型 y 正 = 后）
      kneeOut: 0.30, footOut: 0.20, reach: 0.985,
      // ---- 上身（两个变体共用）----
      lean: 12,                    // 略微前倾（spine 绕 X）
      headDown: 12,                // 略微低头
      breath: 0.9, breathHz: 0.22, // 呼吸
      sway: 0.8, swayHz: 0.05,     // 重心左右（很慢，幅度 1° 级）
      // ---- 双手搭在腿上（restThigh*：髋 → 手 的前/上/外 偏移）----
      handSide: 0.10, restThighUp: 0.07, restThighFwd: 0.08, restThighSide: 0.12,
      handRoll: -18, elbowBend: 16,
      // ---- 两个变体的轮播：发呆 ↔ 环顾（单位：秒）----
      dazeSec: 9.0, gazeSec: 0,    // gazeSec = 0 → 由 gazeKeys 自动算
      // 环顾的关键帧：[转到哪个角(度), 停多久(秒)]；正 = 她的左手边（孩子那侧）。
      // 每一帧从上一个角转过去用 gazeIn，最后再转回 0（正对店面）。
      gazeKeys: [[32, 1.6], [-30, 1.6], [0, 0]],
      gazeIn: 0.85,
      gazeChest: 0.12,             // 转头的"分层"比例（胸口/颈/头），和 instance._gaze 同一套
      // ---- 抚摸（世界坐标；她坐着不动，所以目标进来时换算一次就够）----
      // ⚠ strokeTarget 是**手腕**的目标，不是"手摸到哪"：手掌还从小臂那头往外出 0.21 m
      //   （Hand 骨的绑定长度）。所以目标要比"想摸的位置"再**低**差不多一个手掌，
      //   否则手掌会顶到他的下巴/脸 —— 2026-11-21 用户看到的"像在摸孩子的脸"就是这个原因。
      strokeTarget: [4.738, 0.593, -1.432],   // 手腕目标（世界坐标，props 可覆盖）
      strokeDown: [0, 0.12, 0],               // 一下的方向（世界 y 正 = 往下，因为 UP ≈ −y）
      strokeLen: 0,                           // >0 时用它当"一下"的长度（m），direction 仍取 strokeDown
      tgtUp: 0,                               // 目标再往上抬多少（m，世界 UP 方向；负 = 压低）
      strokeHand: 'L',
      strokeCount: 2,
      strokeDownT: 0.50, strokeUpT: 0.36,
      turnT: 0.60, reachT: 0.80, backT: 0.90,
      headTurn: 34,                // 扭头看他（度，+ = 朝孩子那侧）
      chestTurn: 7,                // 胸口跟着带一点（头的分层之外再补一点）
      headDownPat: 6,              // 看他时略微加低头
      leanPat: 34,                 // 抚摸时前倾到多少（发呆是 lean 12）
      twistPat: 8,                 // 抚摸时腰朝孩子那侧带一点
      // ================= 抚摸·**贴在他背上的那一段**（真正在摸的时候）=================
      // 用户 2026-11-21：「你只给了绕行过程中的极值，没给真正抚摸时手、肘的位置角度」——
      // 所以这一组是**手已经停在背上滑**的时候用的，和下面「绕行（去/回的路上）」分开。
      // 生效时机：手一离开腿就按 w 渐入，到 patStroke 时 w = 1，收手（patBack）再渐出，
      //   所以路上/背上不会突变（w 就是 _patHandW）。
      // 手腕位置（在 strokeTarget 之上再加，模型空间：+x 她的左手边 / +y 往后 / +z 上）
      strokeIn: 0,                 // 往**他的后背**压进多少（m；负 = 离开/悬空几厘米）
      strokeSide: 0,               // 往**她的左手边**横移多少（m；负 = 往她右手边）
      // 肘（抚摸时用这两个；绕行时用下面的 armWrap / elbowDrop）
      strokeArmWrap: 55,           // 抚摸·大臂与肩膀的水平夹角（度）
      strokeElbowDrop: -0.05,      // 抚摸·肘相对"肩→腕"的高度（m，负 = 压低）
      // 手掌朝向（除了 handRollPat 那个"绕小臂自转"之外还差的两维）
      strokePalmBend: 0,           // 手腕上下折（度）：让掌心贴平他的背 / 立起来
      strokePalmTurn: 0,           // 手掌绕竖轴转（度）：掌心朝他的头侧 / 脚侧
      // ★ 两个"关节角"旋钮（用户 2026-11-21：「肘能不能动起来，允许调大臂小臂夹角；
      //   肩膀能不能动起来，允许调大臂与胸腔的夹角」）
      // 它们是**在 IK 解出来的姿势上再转一个角**（0 = 完全保持 IK 的自然姿势），
      // 所以拖它们会让手离开 strokeTarget —— 面板会报"手腕离目标多远"。
      // 想看绝对角度：状态行报实测「大臂 vs 垂下」和「大臂小臂夹角（180 = 直）」，拖到读到想要的数就行。
      patShoulder: 0,              // 肩再抬/压多少（度，正 = 大臂往上抬、负 = 往躯干里收）
      patElbow: 0,                 // 肘再折多少（度，正 = 往伸直方向、负 = 折起来）
      // ------------------------------ 绕行（去/回的路上） ------------------------------
      // 路线：手腕从腿上出发，先经过一个"身后 + 偏下"的中间点，再进到后背上
      //   （模型空间：+x = 她的左手边、+y = 往后、+z = 上）
      arcOut: 0.10,                // 往她左手边绕出去多少（m）
      arcBack: 0.16,               // 往身后退多少（m）—— 手从背后过去，不从前面穿
      arcDown: 0.10,               // 比目标低多少（m）—— "从下面绕"
      // ★ 大臂与肩膀的**水平夹角**（度）：绕"肩→腕"轴把肘甩到背后；0 = 原来的"肘朝下外"
      armWrap: 55,
      // ★ 绕过去时肘相对"肩→腕 连线"的高度（m，负 = 肘压低 = 从下面钻过去）
      elbowDrop: -0.05,
      handRollPat: 55,             // 抚摸时手掌再翻多少（在小臂轴上转）
      ...params,
    };
    // 环顾的关键帧展开成「时刻 → 角」的表（构造时一次算完，逐帧只查表）
    const kf = this._gazeKeys();
    this.gazeKF = kf.kf;
    this.gazeDur = kf.dur;
    this.ph = 'seated';          // seated | patTurn | patReach | patStroke | patBack
    this.tPh = 0;                // 本阶段用时
    this._t = 0;                 // 全局时钟（呼吸/重心用它，换段不跳）
    this._hips = -1;
    this._strokeT = 0;
    this._seg = { variant: 'daze', t: 0, dur: this.p.dazeSec };
    this._patA = null;           // 一次抚摸的起点/终点（模型空间，enter 时换算）
    this._patB = null;
    this._gazeHold = 0;          // 环顾段内最后一帧的角（出段时靠它慢慢收回去）
    this._gazeW = 0;
    this._patHeadW = 0;
    this._patLeanW = 0;
    this._patHandW = 0;
    this._patDown = 0;
    this._lastAt = null;         // 已经触发过的那一刻（同一刻不重放；换了时刻才会再演一遍）
    this.lastOvershoot = 0;
    this.lastArmDist = 0;
    this.lastArmMax = 0;
    this.lastWrapDeg = 0;        // 实测：大臂在水平面里偏离肩膀轴的角度（+ = 往身后）
    this.lastElbowDrop = 0;      // 实测：肘比"肩→腕 连线"高/低多少米（负 = 低）
    this.lastElbowUp = 0;        // 实测：肘离地高（m，模型 +z）
    this.lastWristUp = 0;        // 实测：手腕离地高（m）
    this.lastElbowRadius = 0;    // 实测：肘能转的圆的半径（m）—— 0 = 手臂拉直、肘旋钮没行程
    this.lastShoulderDeg = 0;    // 实测：大臂与"躯干垂下"方向的夹角（0 = 垂下，90 = 平举）
    this.lastElbowDeg = 180;     // 实测：大臂小臂夹角（180 = 完全伸直）
    this.lastWristGap = 0;       // 实测：手腕离 strokeTarget 多远（拖 patShoulder / patElbow 时变大）
    this._armLen = null;         // { L1 上臂, L2 小臂 }（enter 时量一次）
  }

  get phase() { return this.ph; }

  /** 立刻演一遍那套抚摸（调参台的按钮/控制台用）。演出中调用无效，演完自动回发呆。
   *  调参台按钮写法（dev/motion-tune.js 的 grandma 组里加一行就够）：
   *    { type: 'button', label: '演一遍抚摸', run: (m) => m.triggerPat() } */
  triggerPat() {
    if (this.ph !== 'seated') return false;
    this._force = true;
    return true;
  }

  /** 环顾的关键帧：[{t, yaw}] —— 0 → 每个关键帧（转过去 + 停）→ 最后转回 0 */
  _gazeKeys() {
    const p = this.p;
    const mov = Math.max(0.05, p.gazeIn);
    const kf = [{ t: 0, yaw: 0 }];
    let t = 0;
    for (const [yaw, hold] of p.gazeKeys || []) {
      t += mov; kf.push({ t, yaw });
      t += Math.max(0, hold); kf.push({ t, yaw });
    }
    t += mov; kf.push({ t, yaw: 0 });      // 回正（正对店面）
    return { kf, dur: t };
  }

  /** 环顾表在 t 时刻的角（关键帧之间 smoothstep，两端速度为 0，不会"啪"） */
  _gazeAt(t) {
    const kf = this.gazeKF;
    if (!kf.length) return 0;
    if (t <= kf[0].t) return kf[0].yaw;
    for (let i = 1; i < kf.length; i++) {
      const a = kf[i - 1], b = kf[i];
      if (t <= b.t) {
        const span = b.t - a.t;
        return lerp(a.yaw, b.yaw, span > 1e-6 ? smooth((t - a.t) / span) : 1);
      }
    }
    return kf[kf.length - 1].yaw;
  }

  /** 本阶段的名义时长（调参台/HUD 做分母；seated 报当前变体还剩多久） */
  phaseDur() {
    const p = this.p;
    return ({
      seated: Math.max(0.01, this._seg.dur - this._seg.t),
      patTurn: p.turnT,
      patReach: p.reachT,
      patStroke: p.strokeCount * (p.strokeDownT + p.strokeUpT),
      patBack: p.backT,
    })[this.ph] ?? 1;
  }

  enter(sk, inst) {
    this._hips = sk.bone('Hips');
    inst.fade = 1;                 // 一直在场上，不淡入
    inst.speed = 0;
    inst.travel = 0;
    // 抚摸目标：世界 → 模型空间（她坐着不动，所以只在参数变了的时候重算一次）
    this._patKey = null;
    this._patPoints(inst);
    this._t = 0;
    this.tPh = 0;
    this.ph = 'seated';
    this._strokeT = 0;
    this._seg = { variant: 'daze', t: 0, dur: this.p.dazeSec };
    this._gazeHold = 0;
    this._gazeW = 0;
    this._patHeadW = 0;
    this._patLeanW = 0;
    this._patHandW = 0;
    this._patDown = 0;
    this._lastAt = null;
    this.lastOvershoot = 0;
    this._armLen = this._measureArmLen(sk);
  }

  /** 量一次臂长（上臂 / 小臂），抚摸时算"肘离轴多远"要用它。骨长是常量，量一次就够。 */
  _measureArmLen(sk) {
    const ua = sk.bone('UpperArm.L'), la = sk.bone('LowerArm.L'), hd = sk.bone('Hand.L');
    if (ua < 0 || la < 0 || hd < 0) return null;
    sk.pos(ua, _sS);
    sk.pos(la, _sK);
    sk.pos(hd, _sH);
    return { L1: _sS.distanceTo(_sK), L2: _sK.distanceTo(_sH) };
  }

  // ---------------------------------------------------------------- 坐标

  /** 把"手腕目标（世界坐标 + tgtUp / strokeLen 两个旋钮）"换算到模型空间。
   *
   *  为什么每帧检查而不是只在 enter 里算一次：调参台拖 `tgtUp` / `strokeLen` 要立刻看到效果
   *  （`strokeTarget` 和 `strokeDown` 是数组，不进滑条，所以那两个旋钮就是它们的"活旋钮"）。
   *  参数没变时整段是几次数值比较，不重算。 */
  _patPoints(inst) {
    const p = this.p;
    const a = p.strokeTarget, b = p.strokeDown || [0, 0, 0];
    const up = Number(p.tgtUp) || 0;
    const sLen = Number(p.strokeLen) || 0;
    const sIn = Number(p.strokeIn) || 0;
    const sSide = Number(p.strokeSide) || 0;
    const key = `${a[0]},${a[1]},${a[2]}|${b[0]},${b[1]},${b[2]}|${up}|${sLen}|${sIn}|${sSide}`;
    if (this._patKey === key && this._patA) return;
    this._patKey = key;
    // "一下"的方向：strokeDown 的方向 × （strokeLen > 0 ? strokeLen : 它自己的长度）
    let bv = [b[0] || 0, b[1] || 0, b[2] || 0];
    if (sLen > 0) {
      const bl = Math.hypot(bv[0], bv[1], bv[2]) || 1;
      bv = [bv[0] / bl * sLen, bv[1] / bl * sLen, bv[2] / bl * sLen];
    }
    const base = [a[0] + UP.x * up, a[1] + UP.y * up, a[2] + UP.z * up];
    if (!this._patA) this._patA = new THREE.Vector3();
    if (!this._patB) this._patB = new THREE.Vector3();
    this.worldToModel(inst, base, this._patA);
    // ★ 抚摸阶段的**位置旋钮**：这里的坐标全是模型空间（+x 她的左手边 / +y 往后 / +z 上），
    //   所以两个偏移量直接加就行 —— "往他后背压进多少" = 沿"她骨盆 → 目标"这个水平方向再推。
    if (sIn || sSide) {
      // 她骨盆在模型空间是 (0, hipBack, seatH)；水平指向目标
      const dx = this._patA.x;
      const dy = this._patA.y - (Number(p.hipBack) || 0);
      const hl = Math.hypot(dx, dy) || 1;
      const inx = dx / hl, iny = dy / hl;        // "她 → 他"
      const sx = -iny, sy = inx;                 // ⊥ 它、朝她的左手边（cross(up, 方向)）
      this._patA.x += inx * sIn + sx * sSide;
      this._patA.y += iny * sIn + sy * sSide;
    }
    // 一下的终点 = 起点 + 世界方向换算到模型空间（**平移**：两个位置旋钮不改变行程方向/长度）
    this._modelDelta(inst, bv, _pB);
    this._patB.copy(this._patA).add(_pB);
  }

  /** 世界方向 → 模型方向（没有 origin 那一项；worldToModel 的"方向版"） */
  _modelDelta(inst, v, out) {
    _f.copy(inst.fwd).normalize();
    _r.crossVectors(UP, _f).normalize();
    return out.set(v[0] * _r.x + v[1] * _r.y + v[2] * _r.z,
      -(v[0] * _f.x + v[1] * _f.y + v[2] * _f.z),
      v[0] * UP.x + v[1] * UP.y + v[2] * UP.z);
  }

  /** 世界 → 模型空间（uBasis 的逆） */
  worldToModel(inst, w, out = _t) {
    _f.copy(inst.fwd).normalize();
    _r.crossVectors(UP, _f).normalize();
    _d.set(w[0] - inst.origin.x, w[1] - inst.origin.y, w[2] - inst.origin.z);
    return out.set(_d.dot(_r), -_d.dot(_f), _d.dot(UP));
  }

  // ---------------------------------------------------------------- 姿势零件

  /** 骨盆 + 两条腿（脚钉在地上）。每帧先摆这个，上身和手都挂在它上面。 */
  _seatBase(sk) {
    const p = this.p;
    if (this._hips >= 0) {
      // 重心极慢地左右移一点（4 mm；凳面很窄，别晃多了）
      sk.p[this._hips].set(0.004 * Math.sin(2 * Math.PI * this._t * p.swayHz), p.hipBack, p.seatH);
    }
    for (const side of ['L', 'R']) {
      const sx = side === 'L' ? 1 : -1;
      _t.set(sx * p.ankleX, p.ankleY, p.ankleZ);
      solveLeg(sk, side, _t, 0, p.reach, p.kneeOut);
      if (p.footOut) sk.rotateWorld('Foot.' + side, Z, sx * p.footOut);
    }
  }

  /** 手在腿上的目标（模型空间） */
  _restHand(side, out) {
    const p = this.p;
    const sx = side === 'L' ? 1 : -1;
    return out.set(sx * (p.handSide + p.restThighSide),
      p.hipBack - p.restThighFwd, p.seatH + p.restThighUp);
  }

  /** 手骨绕**小臂轴**自转（腕不动，只翻手掌）：solveArm 解出来的掌心朝向是"顺手"的，
   *  放在大腿上常常是手背朝前，看着像在用背蹭腿；给一个固定的滚转就自然了。 */
  _handRoll(sk, side, deg) {
    if (!deg) return;
    const la = sk.bone(`LowerArm.${side}`);
    const hd = sk.bone(`Hand.${side}`);
    if (la < 0 || hd < 0) return;
    sk.pos(la, _vA);
    sk.pos(hd, _vB);
    _vC.copy(_vB).sub(_vA);
    if (_vC.lengthSq() < 1e-10) return;
    sk.rotateWorld(`Hand.${side}`, _vC.normalize(), deg);
  }

  /** 在肘部再折一个角（度）：绕「肩→肘→手」三点平面的法线转小臂，
   *  让"手放腿上"不是一条直胳膊（和 seat.js 的同名函数一个做法） */
  _elbowBend(sk, side, deg) {
    if (!deg) return;
    const ua = sk.bone(`UpperArm.${side}`);
    const la = sk.bone(`LowerArm.${side}`);
    const hd = sk.bone(`Hand.${side}`);
    if (ua < 0 || la < 0 || hd < 0) return;
    sk.pos(ua, _vA);
    sk.pos(la, _vB);
    sk.pos(hd, _vC);
    const ax = _d.copy(_vB).sub(_vA).cross(_vC.sub(_vB));
    if (ax.lengthSq() < 1e-12) return;
    sk.rotateWorld(`LowerArm.${side}`, ax.normalize(), deg);
  }

  /** 抚摸时手腕的路径：腿上的点 → **身后偏下**的中间点 → 后背上的一点。
   *
   *  为什么不是"两点之间加一个鼓包"：那样手是**穿/跨**过去的，肘横在胸前，
   *  读起来像在摸对方的脸（2026-11-21 用户指出）。现在是三点（过中间点的二次贝塞尔）：
   *  中间点 = 目标再往她左手边 arcOut、往身后 arcBack、往下 arcDown ——
   *  手先绕到"他背后、偏下"的位置，再升上来贴到后背上。
   *  返程（退出阶段）用同一条曲线倒着走 ⇒ **原路返回**，不会从身上穿回来。
   *
   *  @param {number} w 0 = 还在腿上，1 = 到了后背
   *  @param {number} down 0..1 沿 strokeDown 滑到哪儿（两下抚摸用它） */
  _patHand(w, down, out) {
    const p = this.p;
    const rest = this._restHand('L', _vA);
    if (!(w > 0)) return out.copy(rest);
    const tgt = _vB.copy(this._patA).lerp(this._patB, clamp01(down));
    const k = smooth(w);
    // 中间点（模型空间：+x 她的左手边 / +y 往后 / +z 上）
    const wp = _vC.copy(tgt).add(_arc.set(p.arcOut, Math.abs(p.arcBack), -Math.abs(p.arcDown)));
    // 过 wp 的二次贝塞尔：B(0.5) = wp ⇒ ctrl = 2·wp − (rest+tgt)/2
    const ctrl = _arc.copy(rest).add(tgt).multiplyScalar(-0.5).addScaledVector(wp, 2);
    const a = 1 - k;
    return out.copy(rest).multiplyScalar(a * a)
      .addScaledVector(ctrl, 2 * a * k)
      .addScaledVector(tgt, k * k);
  }

  /** 抚摸时肘朝哪边（喂给 solveArm 的 opts.pole，模型空间）。
   *
   *  两骨 IK 里肘的位置只剩一个自由度：**绕着"肩→腕"轴转**（半径 h 由臂长和距离定死）。
   *  所以用户要的两个旋钮正好对上这两步：
   *   · `armWrap`（度）—— 肘绕轴转多少。0 = 默认的"肘朝下外"（肘横在胸前、手从上面下来 ⇒
   *     像在摸脸）；正 = 往**身后**转，手才像是从背后绕过去的。
   *   · `elbowDrop`（米）—— 转完之后再把肘往上/下压：负 = 压低（从下面钻）。
   *     注意：它是"沿竖直方向"的量，但受肘半径限制，实际值以面板状态行的实测肘高为准
   *     （拖到想要的厘米数即可，不必让两个数字相等）。
   *
   *  ⚠ 为什么不是"给一个水平方向再投影到 ⊥轴"：手一伸远，"肩→腕"轴就基本朝着前方，
   *  水平方向几乎和轴平行，一投影就没了 —— 旋钮转了 90° 肘却几乎不动（实测过）。
   *  绕轴旋转没有这个退化问题。
   *
   *  @param {number} w 0 = 还在"绕行"（用 armWrap / elbowDrop），1 = 已经贴在背上摸
   *                    （用 strokeArmWrap / strokeElbowDrop）。中间按 w 插值 ⇒ 路上不会跳。 */
  _patPole(S, T, out, w = 1) {
    const p = this.p;
    const k = clamp01(w);
    // 两组旋钮：绕行 armWrap/elbowDrop，抚摸 strokeArmWrap/strokeElbowDrop
    const wrapDeg = lerp(num(p.armWrap, 0), num(p.strokeArmWrap, num(p.armWrap, 0)), k);
    const dropM = lerp(num(p.elbowDrop, 0), num(p.strokeElbowDrop, num(p.elbowDrop, 0)), k);
    const arm = this._armLen || { L1: 0.2683, L2: 0.2115 };
    const dir = _d.copy(T).sub(S);
    const dist = dir.length() || 1e-6;
    dir.divideScalar(dist);
    const dd = Math.min(Math.max(dist, Math.abs(arm.L1 - arm.L2) + 1e-3), (arm.L1 + arm.L2) * 0.995);
    const a = (arm.L1 * arm.L1 - arm.L2 * arm.L2 + dd * dd) / (2 * dd);
    const h = Math.sqrt(Math.max(0, arm.L1 * arm.L1 - a * a));       // 肘离轴的长度
    // 记下来给面板用：**h 就是"肘能转的圆的半径"**。手臂越直 h 越小，两根肘旋钮就越没行程：
    //   dd ≈ 0.477（伸直）→ h ≈ 0、dd ≈ 0.44 → h ≈ 4 cm、dd ≈ 0.41 → h ≈ 12 cm。
    // 所以"拖了旋钮不动"十有八九不是旋钮坏了，是 h 太小 —— 面板会直接报这个数。
    this.lastElbowRadius = h;
    const upv = _vB.set(0, 0, 1).addScaledVector(dir, -dir.z);       // 模型 +z = 上（⊥轴）
    if (upv.lengthSq() < 1e-9) upv.set(0, 1, 0).addScaledVector(dir, -dir.y);
    upv.normalize();
    // p0 = 默认那套"肘朝下外"（左手：+x 外、−z 下），投影到 ⊥ 轴
    const p0 = _vA.set(0.5, 0.15, -1);
    p0.addScaledVector(dir, -p0.dot(dir));
    if (p0.lengthSq() < 1e-9) p0.copy(upv);
    p0.normalize();
    // 绕轴转 armWrap 度：q = dir × p0（正交、同长）。
    // 取 −sin 是量出来的方向：+sin 会把肘转到**身前**（那正是"像摸脸"的姿势），−sin 才是往身后。
    const q = _arc.crossVectors(dir, p0).normalize();
    const wr = wrapDeg * Math.PI / 180;
    const rot = _t.copy(p0).multiplyScalar(Math.cos(wr)).addScaledVector(q, -Math.sin(wr));
    // 再按 elbowDrop 沿"竖直"方向压/抬（drop 是米，按肘半径归一）
    const drop = Math.max(-0.95 * h, Math.min(0.95 * h, dropM));
    const sinB = h > 1e-6 ? drop / h : 0;
    const cosB = Math.sqrt(Math.max(0, 1 - sinB * sinB));
    return out.copy(rot).multiplyScalar(cosB).addScaledVector(upv, sinB).normalize();
  }

  /** 上身的"活着"：呼吸 + 极慢的重心。任何阶段都能叠（w = 权重） */
  _breath(sk, w = 1) {
    const p = this.p;
    if (!(w > 0)) return;
    sk.rotateWorld('Chest', X, p.breath * w * Math.sin(2 * Math.PI * this._t * p.breathHz));
    sk.rotateWorld('Spine', Z, p.sway * w * 0.5 * Math.sin(2 * Math.PI * this._t * p.swayHz + 0.8));
  }

  /** 分层转头（和 instance._gaze 同一套比例）：胸口 0.12 / 颈 0.35 / 头 0.53 */
  _turnHead(sk, yawDeg) {
    if (!yawDeg) return;
    sk.rotateWorld('Chest', Z, yawDeg * this.p.gazeChest);
    sk.rotateWorld('Neck', Z, yawDeg * 0.35);
    sk.rotateWorld('Head', Z, yawDeg * 0.53);
  }

  _to(ph) { this.ph = ph; this.tPh = 0; }

  // ---------------------------------------------------------------- 主循环

  apply(sk, inst, dt) {
    const p = this.p;
    // 「暂停」：dt 归零 ⇒ 相位 / 抚摸进度 / 呼吸全停，但下面照常摆姿势。
    // 不这么写的话，暂停时骨架没被重新摆（instance 每帧 sk.reset()），人会瞬间弹回 A-pose。
    const frozen = p.paused === true;
    if (frozen) dt = 0;
    this.tPh += dt;
    this._t += dt;
    if (this._hips < 0) this._hips = sk.bone('Hips');

    // 触发：听完孩子那段 → 做一次抚摸（gmPatAt 优先，控制台调试用）。
    // 用"时刻变没变"做一次性判定：同一刻只演一遍，换一个时刻（重播/手动）才会再演。
    const at = inst.gmPatAt != null ? inst.gmPatAt : inst.walkInAt;
    if (this.ph === 'seated' && !frozen && at != null && at !== this._lastAt && inst.time >= at) {
      this._lastAt = at;
      this._to('patTurn');
      this._strokeT = 0;
      this._patDown = 0;
    }
    // 调参台按钮（或控制台）直接起演：不依赖 gmPatAt 的时刻。
    // 暂停中按了无效（否则会卡在 patTurn 第 0 帧，看不出东西），标记直接丢掉。
    if (this._force) {
      this._force = false;
      if (!frozen && this.ph === 'seated') {
        this._to('patTurn');
        this._strokeT = 0;
        this._patDown = 0;
      }
    }
    // 调参台随时可能改 tgtUp / strokeLen / strokeTarget：进抚摸前后都要保证目标是新的
    if (this.ph !== 'seated') this._patPoints(inst);

    // ---------- 发呆 / 环顾：两个变体轮播 ----------
    if (this.ph === 'seated') {
      const seg = this._seg;
      seg.t += dt;
      // 环顾权重：0.35 s 内涨/落（头不会一帧到位）；权重归零后角度也归零
      const wantW = seg.variant === 'gaze' ? 1 : 0;
      this._gazeW += (wantW - this._gazeW) * Math.min(1, dt / 0.35);
      if (this._gazeW < 1e-3) this._gazeW = 0;
      if (seg.variant === 'gaze') this._gazeHold = this._gazeAt(seg.t);
      if (seg.t >= seg.dur) {
        seg.variant = seg.variant === 'daze' ? 'gaze' : 'daze';
        seg.t = 0;
        seg.dur = seg.variant === 'daze' ? p.dazeSec
          : (p.gazeSec > 0 ? p.gazeSec : this.gazeDur);
        if (seg.variant === 'gaze') this._gazeHold = 0;
      }
      // 姿势：骨盆 + 腿 → 前倾/低头 → 环顾转头 → 呼吸 → 手搭腿
      this._seatBase(sk);
      sk.rotateWorld('Spine', X, p.lean);
      sk.rotateWorld('Chest', X, p.lean * 0.25);
      sk.rotateWorld('Head', X, p.headDown);
      this._turnHead(sk, this._gazeHold * this._gazeW);
      this._breath(sk, 1);
      this._arms(sk);
      return;
    }

    // ---------- 一次性动作：扭头 → 伸手 → 摸两下 → 收手回正 ----------
    // 三条权重各走各的曲线（头 / 前倾 / 手），互不牵连
    const T = this.tPh;
    if (this.ph === 'patTurn') {
      this._patHeadW = smooth(T / Math.max(0.05, p.turnT));
      this._patLeanW = 0.45 * this._patHeadW;
      this._patHandW = 0;
      if (T >= p.turnT) this._to('patReach');
    } else if (this.ph === 'patReach') {
      const k = smooth(T / Math.max(0.05, p.reachT));
      this._patHeadW = 1;
      this._patLeanW = lerp(0.45, 1, k);
      this._patHandW = k;
      if (T >= p.reachT) { this._to('patStroke'); this._strokeT = 0; }
    } else if (this.ph === 'patStroke') {
      this._patHeadW = 1;
      this._patLeanW = 1;
      this._patHandW = 1;
      this._strokeT += dt;
      const cyc = p.strokeDownT + p.strokeUpT;
      const n = Math.floor(this._strokeT / cyc);
      const tt = this._strokeT - n * cyc;
      this._patDown = tt < p.strokeDownT ? smooth(tt / Math.max(0.05, p.strokeDownT))
        : 1 - smooth((tt - p.strokeDownT) / Math.max(0.05, p.strokeUpT));
      if (n >= p.strokeCount) {
        this._patDown = 0;
        this._to('patBack');
      }
    } else if (this.ph === 'patBack') {
      const k = smooth(T / Math.max(0.05, p.backT));
      this._patHeadW = 1 - k;
      this._patLeanW = 1 - k;
      this._patHandW = 1 - k;
      this._patDown = 0;
      if (T >= p.backT) {
        this._patHeadW = 0; this._patLeanW = 0; this._patHandW = 0;
        this._seg = { variant: 'daze', t: 0, dur: p.dazeSec };
        this._gazeHold = 0;
        this._to('seated');
        return;
      }
    }

    // 顺序定死：先摆躯干（肩的位置才定）→ 再转头 → 最后解手（手才会落在目标上）
    this._seatBase(sk);
    sk.rotateWorld('Spine', X, p.lean + (p.leanPat - p.lean) * this._patLeanW);
    sk.rotateWorld('Chest', X, p.lean * 0.25 + p.leanPat * 0.22 * this._patLeanW);
    sk.rotateWorld('Spine', Z, p.twistPat * this._patLeanW);
    sk.rotateWorld('Chest', Z, p.chestTurn * this._patHeadW);
    sk.rotateWorld('Head', X, p.headDown + p.headDownPat * this._patHeadW);
    this._turnHead(sk, p.headTurn * this._patHeadW);      // 头回正也走这条：权重落 0 = 正对店面
    this._breath(sk, 1 - 0.5 * this._patHandW);
    this._arms(sk);
  }

  /** 两条胳膊：右手一直在腿上；左手按 _patHandW 从腿上走到后背 */
  _arms(sk) {
    const p = this.p;
    const w = this._patHandW;
    if (w <= 0.001) {
      for (const side of ['L', 'R']) {
        this._restHand(side, _t);
        solveArm(sk, side, _t, 0);
        this._elbowBend(sk, side, p.elbowBend);
        this._handRoll(sk, side, p.handRoll);
      }
      return;
    }
    // 右手不动
    this._restHand('R', _t);
    solveArm(sk, 'R', _t, 0);
    this._elbowBend(sk, 'R', p.elbowBend);
    this._handRoll(sk, 'R', p.handRoll);
    // 左手：先读"肩在哪 / 够不够得着"，再解 IK
    this._patHand(w, this._patDown, _tgt);
    const ua = sk.bone('UpperArm.L');
    if (ua >= 0) {
      sk.pos(ua, _sS);
      this.lastArmDist = _sS.distanceTo(_tgt);
      this.lastArmMax = this._armMax(sk);
      // 肘朝哪边：由 armWrap / elbowDrop（绕行）与 strokeArmWrap / strokeElbowDrop（抚摸）算出来，
      // 按 w 在两组之间插值 —— 见 _patPole
      this._patPole(_sS, _tgt, _pole, w);
      this.lastOvershoot = solveArm(sk, 'L', _tgt, 0, { pole: _pole });
      // ★ 在 IK 解出来的姿势上再转两个关节角（肩 / 肘）—— 用户要的"肩膀和肘能动起来"
      this._patAngles(sk, w);
      // 实测读数（调参台状态行用）：大臂相对肩膀的水平夹角、肘相对"肩→腕"的高度
      this._measureArm(sk);
      // 绝对关节角 + 手离开目标多远（拖 patShoulder / patElbow 之后这两个数才是"真的"
      // 注意：_measureAngles 里会先 sk.update()，所以下边这句拿到的 _sH 是**转完**之后的
      this._measureAngles(sk);
      sk.pos(sk.bone('Hand.L'), _sH);
      this.lastWristGap = _sH.distanceTo(_tgt);
    }
    // 手心朝他的背：绕小臂翻一个角（腿上那份手 roll 是 -18，抚摸时再翻 handRollPat）
    this._handRoll(sk, 'L', p.handRoll - p.handRollPat * w);
    // 另外两维（"掌心贴平/立起来"与"绕竖轴转"）：只有抚摸那一段才开
    this._palmTilt(sk, 'L', num(p.strokePalmBend, 0) * w, num(p.strokePalmTurn, 0) * w);
  }

  /** 两个**关节角**旋钮（在 IK 结果上叠加；w = 抚摸权重，所以路上不会动）
   *  · patShoulder：绕「大臂 × 上」再转 → 大臂相对**躯干垂下方向**的夹角变大/变小
   *    （正 = 抬起来，负 = 收进躯干；此刻的大臂方向取自 IK 的解，所以 0 = 完全不动）
   *  · patElbow：绕「大臂 × 小臂」再转 → 大臂小臂夹角（180 = 伸直）
   *    **正 = 折起来、负 = 往伸直方向打开**。实测（2026-11-21）：+60° ⇒ 170° → 110°；
   *    −60° 会转过 180° 变成"反折"（几何上 230° ≡ 130°，看着像胳膊肘朝后拐），
   *    所以这里把行程夹在 18°…178° —— 只做人体能做的范围。
   *  ⚠ 它们转的是**关节**，所以手会离开 `strokeTarget`——面板会报「手腕离目标 x cm」。 */
  _patAngles(sk, w) {
    const p = this.p;
    const dS = num(p.patShoulder, 0) * clamp01(w);
    const dE = num(p.patElbow, 0) * clamp01(w);
    if (!dS && !dE) return;
    const ua = sk.bone('UpperArm.L'), la = sk.bone('LowerArm.L'), hd = sk.bone('Hand.L');
    if (ua < 0 || la < 0 || hd < 0) return;
    if (dS) {
      sk.pos(ua, _sS);
      sk.pos(la, _sK);
      _vA.copy(_sK).sub(_sS);                 // 大臂方向
      if (_vA.lengthSq() > 1e-10) {
        _vA.normalize();
        // 绕 (大臂 × 上) 转 +δ ⇒ 大臂往上抬（Rodrigues：n×u 正是"上"在 ⊥u 上的分量）
        _vB.crossVectors(_vA, Z);
        if (_vB.lengthSq() > 1e-8) sk.rotateWorld('UpperArm.L', _vB.normalize(), dS);
      }
    }
    if (dE) {
      sk.pos(ua, _sS);
      sk.pos(la, _sK);
      sk.pos(hd, _sH);
      _vA.copy(_sK).sub(_sS);
      _vB.copy(_sH).sub(_sK);
      if (_vA.lengthSq() > 1e-10 && _vB.lengthSq() > 1e-10) {
        _vA.normalize();
        _vB.normalize();
        // 当前的大臂小臂夹角（180 = 伸直）。正 dE 让这个角变小（折起来），负 dE 让它变大。
        const cur = 180 - Math.acos(Math.max(-1, Math.min(1, _vA.dot(_vB)))) * 180 / Math.PI;
        // 行程夹住：折到 18° 为止，伸到 178° 为止（再往前就"反折"成肘朝后，人做不到）
        const d = dE > 0 ? Math.min(dE, cur - 18) : Math.max(dE, cur - 178);
        if (Math.abs(d) > 1e-6) {
          // 绕 (大臂 × 小臂) 转 +δ ⇒ 两段的夹角变小
          _vC.crossVectors(_vA, _vB);
          if (_vC.lengthSq() > 1e-8) sk.rotateWorld('LowerArm.L', _vC.normalize(), d);
        }
      }
    }
  }

  /** 实测两个关节角（给面板读数）：大臂 vs 垂下、大臂小臂夹角（180 = 完全伸直）
   *  ⚠ 必须先 `sk.update()`：`sk.pos()` 读的是 `world` 矩阵，而 `rotateWorld()` 是"先 update
   *  再改四元数"，所以刚转完那一下 world 还是**转之前**的。不补这一步，读数会比真实姿势慢一次
   *  （2026-11-21 踩过：旋钮转了 60°，状态行却一直显示 170°，看着像"旋钮没接上"）。 */
  _measureAngles(sk) {
    const ua = sk.bone('UpperArm.L'), la = sk.bone('LowerArm.L'), hd = sk.bone('Hand.L');
    if (ua < 0 || la < 0 || hd < 0) return;
    sk.update();
    sk.pos(ua, _sS);
    sk.pos(la, _sK);
    sk.pos(hd, _sH);
    _vA.copy(_sK).sub(_sS);
    _vB.copy(_sH).sub(_sK);
    const nu = _vA.length() || 1, nf = _vB.length() || 1;
    this.lastShoulderDeg = Math.acos(Math.max(-1, Math.min(1, -_vA.z / nu))) * 180 / Math.PI;
    const phi = Math.acos(Math.max(-1, Math.min(1, _vA.dot(_vB) / (nu * nf)))) * 180 / Math.PI;
    this.lastElbowDeg = 180 - phi;
  }

  /** 手腕的两维额外朝向（抚摸时用；模型空间）
   *  · bend：绕「小臂 × 上」的轴折腕 → 掌心从"立着切进他的背"变成"平贴在他背上"
   *  · turn：绕竖直轴（模型 +z）转手掌 → 掌心朝他的头侧 / 脚侧
   *  和 _handRoll（绕小臂自转，handRollPat）合起来就是完整的三维：滚转 / 俯仰 / 偏航。 */
  _palmTilt(sk, side, bendDeg, turnDeg) {
    const hd = sk.bone(`Hand.${side}`);
    if (hd < 0) return;
    if (bendDeg) {
      const la = sk.bone(`LowerArm.${side}`);
      if (la >= 0) {
        sk.pos(la, _vA);
        sk.pos(hd, _vB);
        _vC.copy(_vB).sub(_vA);
        if (_vC.lengthSq() > 1e-10) {
          _vC.normalize();
          _d.crossVectors(_vC, Z).normalize();       // ⊥ 小臂、水平的那根轴
          if (_d.lengthSq() > 1e-9) sk.rotateWorld(`Hand.${side}`, _d, bendDeg);
        }
      }
    }
    if (turnDeg) sk.rotateWorld(`Hand.${side}`, Z, turnDeg);
  }

  /** 量两个数回填给调试面板：`wrapDeg` = 肘绕她身体竖轴的方位角（从"她的左手边"量，+ = 往身后），
   *  `elbowDrop` = 肘比"肩→腕 连线"高/低多少米。旋钮调完之后看这两个数才知道摆成什么样。 */
  _measureArm(sk) {
    const ua = sk.bone('UpperArm.L'), la = sk.bone('LowerArm.L'), hd = sk.bone('Hand.L');
    if (ua < 0 || la < 0) return;
    sk.update();              // 同上：先刷新 world，否则读到的是"上一次旋转之前"的位置
    sk.pos(ua, _sS);
    sk.pos(la, _sK);
    // 方位角：模型空间里 肩→肘 的水平分量，0° = 正对她左手边、+90° = 正后方、负 = 跑到身前
    this.lastWrapDeg = Math.atan2(_sK.y - _sS.y, _sK.x - _sS.x) * 180 / Math.PI;
    // 肘相对 肩→腕 连线的垂直偏移（沿模型 +z = 上）
    const t = _vA.copy(_tgt).sub(_sS);
    const len2 = t.lengthSq() || 1;
    const k = _vB.copy(_sK).sub(_sS).dot(t) / len2;
    const foot = _vC.copy(_sS).addScaledVector(t, k);
    this.lastElbowDrop = _sK.z - foot.z;
    // 高度读数（模型 +z 就是"离地高度"：她 sitting 时脚的 z 就是地面）
    this.lastElbowUp = _sK.z;
    if (hd >= 0) {
      sk.pos(hd, _sH);
      this.lastWristUp = _sH.z;
    }
  }

  /** 上臂 + 小臂的实际长度（"够不够得着"的分母；0 = 这具骨架没有手臂） */
  _armMax(sk) {
    const ua = sk.bone('UpperArm.L'), la = sk.bone('LowerArm.L'), hd = sk.bone('Hand.L');
    if (ua < 0 || la < 0 || hd < 0) return 0;
    sk.pos(ua, _sS);
    sk.pos(la, _sK);
    sk.pos(hd, _sH);
    return (_sS.distanceTo(_sK) + _sK.distanceTo(_sH)) * 0.995;
  }

  debugState() {
    return {
      variant: this.ph === 'seated' ? this._seg.variant : this.ph,
      // seated 时报**变体自己的**进度（_seg.t），不是阶段总时长 —— 否则跨变体累加，
      // 面板上会出现 15.3 / 0.3 s 这种读不懂的数。
      segT: +(this.ph === 'seated' ? this._seg.t : this.tPh).toFixed(2),
      segDur: +this.phaseDur().toFixed(2),
      gaze: +(this._gazeHold * this._gazeW).toFixed(1),
      head: +(this.p.headTurn * this._patHeadW).toFixed(1),
      lean: +(this.p.lean + (this.p.leanPat - this.p.lean) * this._patLeanW).toFixed(1),
      hand: this.ph.startsWith('pat') ? (this._patHandW > 0.001 ? 'L' : '-') : '-',
      overshoot: +this.lastOvershoot.toFixed(3),
      armDist: +this.lastArmDist.toFixed(3),
      armMax: +this.lastArmMax.toFixed(3),
      // 两个旋钮的**实测**结果（调 armWrap / elbowDrop / strokeArmWrap / strokeElbowDrop 时看这两个数）
      wrapDeg: +this.lastWrapDeg.toFixed(0),
      elbowDrop: +this.lastElbowDrop.toFixed(3),
      // 抚摸那一段的**绝对位置**（米）：手腕离地 / 肘离地 —— "手贴在他背上哪个高度"就看这两个
      wristUp: +this.lastWristUp.toFixed(3),
      elbowUp: +this.lastElbowUp.toFixed(3),
      elbowR: +this.lastElbowRadius.toFixed(3),
      shoulderDeg: +this.lastShoulderDeg.toFixed(1),
      elbowDeg: +this.lastElbowDeg.toFixed(1),
      wristGap: +this.lastWristGap.toFixed(3),
      paused: this.p.paused === true,
      patW: +this._patHandW.toFixed(2),
    };
  }
}
