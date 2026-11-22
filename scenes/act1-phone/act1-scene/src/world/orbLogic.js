// 光球逻辑（纯逻辑：不直接依赖 THREE / DOM，可 node 单测）。
//
// 本文件有两层：
//   ① 纯状态机 + "被看见"判据 + 飞行参数（可确定性重放 / 单测）；
//   ② `OrbCore` —— 光球**位置的唯一拥有者**：拓扑游标 + 程序化滚动窗口 + 存在感状态机。
//      OrbCore 不碰渲染/灯光/材质（那是 world/orb.js），也不读 narrative/director：
//      位置只能由 `step()` 从游标算出来，外部只能通过 spawnAhead/reseatTo/hide/hold 影晌它。
//
// 行为规范（设计 §4 + 契约 §6 + 用户口述 U30）：
//   WAIT_SEEN → FLY → WAIT_SEEN（异常自恢复）；
//   · 玩家不动 → 悬停等待，不催、不横跳（起飞要求"被看见 ≥0.4s + 玩家在靠近 + 距离 ≤8.6m"）；
//   · 被看见 = 视锥内 && 屏幕内(留 10%) && 视线夹角<25°，连续 ≥0.4s；
//   · 起飞后 8–12m / 2.5–3.5s（ease-in-out，无回弹）；落后 >12m → 停住等；
//   · 3s 没人看 → LOOK_BACK；8s 不来 → PATIENT（升高 15cm、亮度 ×0.75）；
//   · 贴脸 <2.5m 无条件飞走；站 3m 内不动 6s → 主动走开（6s 兜底）；
//   · 无瞬移：单帧位移 ≤ MAX_STEP（0.45m）；玩家传送/离开 >30m 才走"淡出-重放-淡入"正规入口。
//
// 确定性：飞行距离来自 seeded Rng（core/rng.js），绝不 Math.random；同一 seed 可重放。
import { CFG } from '../config.js';
import { Rng, seedOf } from '../core/rng.js';
import { ORB_H, advanceCursor, cursorPointInto, buildWalkPath, buildRoute } from './orbRoute.js';
import { windowFromCursor, cursorRouteKey, isRealStairColumn, playerNodeOf } from './orbGuide.js';
import { nearestNode, nextNode, corridorNode } from './topo.js';

// ---------------------------------------------------------------------------
// 常量（验收判据直接引用这里，别在别处散落魔数）
// ---------------------------------------------------------------------------
export const ST = Object.freeze({
  HIDDEN: 'HIDDEN',
  IDLE_WAIT: 'IDLE_WAIT',
  WAIT_SEEN: 'WAIT_SEEN',
  FLY: 'FLY',
  LOOK_BACK: 'LOOK_BACK',
  PATIENT: 'PATIENT',
  RETURN: 'RETURN',
});
export const WAIT_STATES = Object.freeze([ST.IDLE_WAIT, ST.WAIT_SEEN, ST.LOOK_BACK, ST.PATIENT]);
export const ORB_RADIUS = 0.125;

export const ORB_TUNE = Object.freeze({
  // 被看见判据
  seenHoldSec: 0.4,          // 连续被看见 ≥0.4s 才起飞
  viewAngleDeg: 25,          // 视线夹角 <25°
  screenMargin: 0.10,        // 屏幕内（NDC 留 10% 边）
  // 距离 / 飞行
  followMaxDist: 12.0,       // 玩家落后 >12m → 停住等（OR 验收口径）
  hoverAhead: 8.0,           // 悬停/出现位置 = 玩家前方 8m（OR-03 "目标永远是前方 8m"）
  triggerDist: 7.6,          // 弧长差 ≤7.6m 才起飞（目标≈前方 8m；留出楼梯角点/12m 飞行段的上限余量）
  minFlyGap: 5.5,            // 弧长差 <5.5m 不飞（否则玩家会在起飞加速段追上来贴脸）
  recoveryAheadGap: 3.0,     // 弧长差 < -3m（玩家已走到光球前面）→ 追赶恢复
  chainMaxLen: 45,           // 弧长参考链长度（米）
  flyMinDist: 8.0,           // 每段飞 8–12m
  flyMaxDist: 12.0,
  flyMinSec: 2.5,            // 每段 2.5–3.5s
  flyMaxSec: 3.5,
  maxStepPerUpdate: 0.45,    // 单帧位移上限（<0.5m 门禁）
  // 存在感
  lookBackSec: 3.0,          // 3s 没人看 → 回头
  patientSec: 8.0,           // 8s 不来 → 耐心等
  patientLift: 0.15,         // PATIENT 升高 15cm（视觉偏移，不改 pos）
  patientDim: 0.75,          // PATIENT 亮度 ×0.75
  closeDist: 2.5,            // 贴脸 <2.5m 无条件飞走
  idleCloseDist: 3.0,        // 站 3m 内不动 …
  idleCloseSec: 6.0,         // … 6s 兜底主动走开
  closeFlyDist: 9.5,         // 贴脸/兜底起飞距离（仍落在 8–12m）
  // 恢复（不瞬移的正规入口）
  recoveryAheadM: 8.0,       // 玩家走到光球前面 → 飞回玩家前方 8m 重新铺路
  recoverySpeed: 5.5,        // 追赶速度（比普通飞行快，但不瞬移）
  regroupDist: 30.0,         // 玩家瞬移/走丢 >30m → 淡出-重放-淡入
  regroupOutSec: 0.3,
  regroupInSec: 0.45,
  // 过场停等
  holdMaxSec: 2.0,
  // ---- Round4 双目标物理（用户反馈 13）----
  seekPrimary: 2.2,          // 朝主目标位置 seek（弱：只给趋势）
  seekPrimaryVel: 3.2,       // 主目标速度前馈（跟随路线推进，不硬拉轨迹）
  seekSecondary: 9.0,        // 朝次目标 seek（强：真实运动/停止方向由它决定）
  seekSecondaryReturn: 5.0,  // 回找(RETURN)时次目标权重（主目标在玩家前方，避免绕圈绕丢）
  dampAccel: 2.4,            // 线性阻尼（1/s）
  secCycleSec: 7.0,          // 次目标周期（8字/绕圈 + 回中心包络）
  secCenterHold: 0.72,       // 周期前 72% 自由游走，后 28% 平滑收敛回中心
  secSmoothRate: 12.0,       // 次目标自身平滑积分速率（1/s，不跳变）
  secLateralWanted: 2.6,     // R5 期望"自由半径"（用户要求 2.2–2.8m）：横向名义上限
  secLateral: 1.15,          // 走廊实际横向上限（净宽 3.1m，墙内表面 z=12±1.55 → 物理上限 ~1.2）
  secLateralStairs: 0.20,    // 楼梯间：横向半径（楼梯井更窄，防穿墙）
  secAlong: 2.80,            // R5 沿路方向半径（2.0–3.0m，走廊内自由）
  secAlongStairs: 1.00,      // 楼梯井沿路半径（窄井防切墙角）
  secVertical: 0.50,         // R5 垂直半径（0.35–0.6m）
  secFlyScale: 0.45,         // 飞行时次目标振幅缩放（顺流，不抖）
  // ---- R14 疾跑前瞻（用户反馈：Shift 4.35 / 低电快走 5.87 会超过光球）----
  sprintSpeed: 3.35,          // 玩家速度 > 该值视为疾跑/低电快走（走路 2.55，Shift 4.35，低电 ×1.35≈5.87）
  sprintRamp: 2.2,            // 冲刺因子平滑速率（1/s）→ 平滑起停，不瞬移
  sprintLeadExtra: 5.0,       // 疾跑时在 hoverAhead 基础上额外前瞻（m）
  sprintLeadMax: 15.0,        // 疾跑目标弧长差上限（普通 8m 目标）
  sprintLeadMinGap: 3.0,      // 疾跑时允许起飞的最小弧长差（普通 5.5；疾跑需要更早补位）
  sprintFlyMaxDist: 18.0,     // 疾跑段最长飞行距离（≈2–3 个 guide route 点）
  sprintFlySpeed: 6.4,        // 疾跑段平均速度（> 玩家 5.87，才能重新拉开领先量）
  sprintFlyMaxSec: 3.8,       // 疾跑段最长时长
  sprintMoveMaxSpeed: 7.2,    // 疾跑时物理速度上限（普通 4.6）
  sprintMoveAccel: 9.0,       // 疾跑时加速度上限（普通 6.0）
  // ---- R17 疾跑楼梯分支保护（紧急：疾跑时光球不能越过楼梯间入口）----
  sprintBranchHold: 1.0,      // 疾跑前瞻在楼梯间分支前提前刹车的余量（m）
  sprintBranchReleaseDist: 6.0,  // 玩家到"楼梯分支入口"的直线距离 ≤ 该值 → 放行（一起进楼梯）// 玩家离楼梯分支入口 ≤该距离 / 玩家已在楼梯上 → 解除刹车，和玩家一起进楼梯
  // ---- 物理漂浮运动（round2 优化6）----
  moveAccel: 6.0,            // 速度积分加速度上限（m/s²）→ 起停 ease、无速度突跳
  moveMaxSpeed: 4.6,         // 物理速度上限（略高于飞行平均速度，飞行中允许追赶）
  lookaheadMin: 0.55,        // pure-pursuit 预瞄下限（m）
  lookaheadMax: 2.8,         // pure-pursuit 预瞄上限（m，= 圆角半径观感）
  lookaheadSpeedK: 0.5,      // 预瞄随速度增长（m per m/s）
  leash: 0.45,               // 物理位置距 ghost（路线参考点）的最大偏移，超出拉回（防切墙角）
  hoverSpring: 1.7,          // 等待时向悬停点的弹簧系数（1/s）
  hoverMaxSpeed: 0.42,       // 等待漂浮速度上限（m/s）——不机械静止
  swayAmp: 0.16,             // 悬停侧偏幅度（m）
  swayFreq: 0.21,            // 悬停侧偏频率（Hz）
  alongAmp: 0.10,            // 悬停前后漂移（m）
  alongFreq: 0.13,
  bobAmp: 0.04,              // 悬停上下浮动（m）
  bobFreq: 0.43,
  cornerAngle: 0.42,         // 前方 2m 路线方向变化超过该角度（rad）→ 减速圆角
  cornerSpeedMul: 0.45,
  gapMargin: 1.2,           // 弧长差上限的物理裕量（quaternion 滞后/侧偏后仍满足 ≤12m 门禁）
  returnGap: 13.0,           // 玩家落后超过该弧长差 → 回来找（持续 returnWaitSec 后）
  returnWaitSec: 2.0,
  returnPatientSec: 3.0,     // PATIENT（等 8s 没人来）后再等 3s → 飞回玩家面前
  returnAheadM: 5.0,         // 回找落点 = 玩家前方 5m
  returnSpeed: 3.4,          // 回找飞行速度（m/s）
  returnArrive: 9.0,         // 距玩家 < 该值（3D）→ 到达，切回 WAIT_SEEN
  // ---- 物理漂浮（round2 优化 6）----
});

const DEG = Math.PI / 180;
const SPEED_WALK = 2.55;  // 玩家普通走路速度（区分疾跑前瞻的基准）
const DEFAULT_SEED = seedOf('act1-orb-presence-v2');
const FLOOR_H = CFG.floorH;
const CHUNK = CFG.chunk;
const Z = 12;

export function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
export function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
export function dist2(a, b) { const dx = a.x - b.x, dz = a.z - b.z; return Math.sqrt(dx * dx + dz * dz); }
export function dist3(a, b) {
  const dx = a.x - b.x, dy = (a.y || 0) - (b.y || 0), dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
/** 三次 ease-in-out：两端速度 0，中间快，无回弹 */
export function easeInOut(t) {
  const u = clamp01(t);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}
/** 飞行时长：按距离给 2.5–3.5s（保证 8–12m 段的平均速度 2.8–3.5m/s，玩家 2.55 跟得上） */
export function flightDuration(dist) {
  return clamp(2.1 + 0.11 * dist, ORB_TUNE.flyMinSec, ORB_TUNE.flyMaxSec);
}

// ---------------------------------------------------------------------------
// "被看见"判据（纯数学，node 可测）
// ---------------------------------------------------------------------------
/**
 * 相机状态（player 相机是 YXZ：先 yaw 后 pitch，无 roll 时下面的基向量是精确的）。
 * cam = {x,y,z,yaw,pitch,fovDeg,aspect}
 */
export function makeCamState() {
  return { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, fovDeg: CFG.fov, aspect: 16 / 9 };
}

/**
 * 判断光球是否被玩家"看见"。
 * out = {seen, onScreen, angle, ndcX, ndcY, dist}（复用对象，热路径零分配）
 */
export function seenInfo(out, cam, orb) {
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
  // 前向 / 右向 / 上向（YXZ，无 roll）
  const fx = -sy * cp, fy = sp, fz = -cy * cp;
  const rx = cy, ry = 0, rz = -sy;
  const ux = sy * sp, uy = cp, uz = cy * sp;
  const vx = orb.x - cam.x, vy = (orb.y || 0) - cam.y, vz = orb.z - cam.z;
  const zf = vx * fx + vy * fy + vz * fz;
  const d = Math.sqrt(vx * vx + vy * vy + vz * vz);
  out.dist = d;
  out.ndcX = 0; out.ndcY = 0;
  if (zf <= 0.05 || d < 1e-6) {
    out.seen = false; out.onScreen = false; out.angle = Math.PI;
    return out;
  }
  const halfTan = Math.tan(cam.fovDeg * DEG * 0.5);
  const xc = vx * rx + vy * ry + vz * rz;
  const yc = vx * ux + vy * uy + vz * uz;
  out.ndcX = xc / (zf * halfTan * cam.aspect);
  out.ndcY = yc / (zf * halfTan);
  const cosA = clamp(zf / d, -1, 1);
  out.angle = Math.acos(cosA);
  const lim = 1 - ORB_TUNE.screenMargin;
  out.onScreen = Math.abs(out.ndcX) <= lim && Math.abs(out.ndcY) <= lim;
  out.seen = out.angle < ORB_TUNE.viewAngleDeg * DEG && out.onScreen;
  return out;
}

// ---------------------------------------------------------------------------
// 存在感状态机（纯函数式：输入 seen/距离/速度，输出状态 + 事件）
// ---------------------------------------------------------------------------
export function createPresence(seed = DEFAULT_SEED) {
  const p = {
    state: ST.IDLE_WAIT,
    stateTime: 0, seenTime: 0, unseen: 0,
    flyDist: 0, flyDur: 0, flyTime: 0, flyTraveled: 0, flyPausedT: 0,
    flightCount: 0, segments: [], log: [], reason: '',
    lookT: 0, patientLift: 0, dim: 1,
    holdT: 0, holdKind: '',
    idleClose: 0, closeWait: 0, maxCloseWait: 0,
    recoveryTravel: 0, recoveryDur: 0,
    returnCount: 0, returnReason: '',
    rng: new Rng(seed), seed,
    events: { started: false, ended: false, aborted: false, lookBack: false, patient: false, recovered: false, regrouped: false, returned: false },
  };
  return p;
}

/** 重新开始（保留 seed，确定性重放） */
export function resetPresence(p, opts = {}) {
  const seed = opts.seed ?? p.seed ?? DEFAULT_SEED;
  const rng = new Rng(seed);
  p.state = opts.state || ST.IDLE_WAIT;
  p.stateTime = 0; p.seenTime = 0; p.unseen = 0;
  p.flyDist = 0; p.flyDur = 0; p.flyTime = 0; p.flyTraveled = 0; p.flyPausedT = 0;
  p.flightCount = 0; p.segments = []; p.log = []; p.reason = '';
  p.lookT = 0; p.patientLift = 0; p.dim = 1;
  p.holdT = 0; p.holdKind = '';
  p.idleClose = 0; p.closeWait = 0; p.maxCloseWait = 0;
  p.recoveryTravel = 0; p.recoveryDur = 0;
  p.returnCount = 0; p.returnReason = '';
  p.rng = rng; p.seed = seed;
  const ev = p.events;
  ev.started = false; ev.ended = false; ev.aborted = false;
  ev.lookBack = false; ev.patient = false; ev.recovered = false; ev.regrouped = false; ev.returned = false;
  return p;
}

function pushBounded(arr, v, max) {
  arr.push(v);
  if (arr.length > max) arr.shift();
  return arr;
}

function startFly(p, reason, distOverride) {
  const isSprint = reason === 'sprint';
  const dist = distOverride != null
    ? distOverride
    : (reason === 'close' || reason === 'idle-close' ? ORB_TUNE.closeFlyDist : p.rng.range(ORB_TUNE.flyMinDist, ORB_TUNE.flyMaxDist));
  p.flyDist = clamp(dist, isSprint ? 12.0 : ORB_TUNE.flyMinDist, isSprint ? ORB_TUNE.sprintFlyMaxDist : ORB_TUNE.flyMaxDist);
  p.flyDur = isSprint
    ? clamp(p.flyDist / ORB_TUNE.sprintFlySpeed, 2.2, ORB_TUNE.sprintFlyMaxSec)
    : flightDuration(p.flyDist);
  p.flyTime = (reason === 'close' || reason === 'idle-close') ? p.flyDur * 0.22 : 0;
  p.flyTraveled = 0;
  p.flyPausedT = 0;
  p.state = ST.FLY;
  p.stateTime = 0;
  p.reason = reason;
  p.flightCount++;
  p.events.started = true;
  pushBounded(p.segments, { dist: +p.flyDist.toFixed(3), dur: +p.flyDur.toFixed(3), reason }, 40);
  pushBounded(p.log, { s: 'FLY', r: reason, dist: +p.flyDist.toFixed(2) }, 60);
  p.idleClose = 0;
  p.closeWait = 0;
}

/**
 * 推进一步（原地修改 p）。
 * inp = {seen, d3, spd, moving, closing, canFly}
 * 返回 p.events（当帧事件，bool；由调用方消费后忽略）。
 */
export function stepPresence(p, inp, dt) {
  const ev = p.events;
  ev.started = false; ev.ended = false; ev.aborted = false;
  ev.lookBack = false; ev.patient = false; ev.recovered = false; ev.regrouped = false; ev.returned = false;
  const d = Math.max(0, Math.min(0.1, Number(dt) || 0));
  p.stateTime += d;
  if (p.holdT > 0) p.holdT = Math.max(0, p.holdT - d);

  // seen / unseen 计时（FLY 期间也累计，用于落地后的等待判定）
  if (inp.seen) { p.seenTime += d; p.unseen = 0; } else { p.seenTime = 0; p.unseen += d; }

  const inMotion = p.state === ST.FLY || p.state === ST.RETURN;
  // 静止/等待态之外的"注意力"状态迁移（FLY/RETURN 期间不切换）
  if (!inMotion) {
    if (p.unseen >= ORB_TUNE.patientSec) {
      if (p.state !== ST.PATIENT) { p.state = ST.PATIENT; p.stateTime = 0; p.reason = 'timeout'; ev.patient = true; }
    } else if (p.unseen >= ORB_TUNE.lookBackSec) {
      if (p.state !== ST.LOOK_BACK && p.state !== ST.PATIENT) { p.state = ST.LOOK_BACK; p.stateTime = 0; p.reason = 'timeout'; ev.lookBack = true; }
    } else if (p.state === ST.LOOK_BACK || p.state === ST.PATIENT) {
      if (inp.seen) { p.state = ST.WAIT_SEEN; p.stateTime = 0; p.reason = 'seen'; ev.recovered = true; }
    }
  }

  // 视觉量平滑（视觉层直接读；不改 pos）
  const wantLift = p.state === ST.PATIENT ? ORB_TUNE.patientLift : 0;
  p.patientLift += (wantLift - p.patientLift) * (1 - Math.exp(-4 * d));
  const wantDim = p.state === ST.PATIENT ? ORB_TUNE.patientDim : 1;
  p.dim += (wantDim - p.dim) * (1 - Math.exp(-4 * d));
  const wantLook = p.state === ST.LOOK_BACK ? 1 : (p.state === ST.PATIENT ? 1 : 0);
  p.lookT += (wantLook - p.lookT) * (1 - Math.exp(-5 * d));

  // 贴脸/兜底计时
  p.closeWait = (!inMotion && inp.d3 < 4 && inp.spd > 0.3) ? p.closeWait + d : 0;
  if (p.closeWait > p.maxCloseWait) p.maxCloseWait = p.closeWait;
  p.idleClose = (!inMotion && inp.d3 < ORB_TUNE.idleCloseDist && inp.spd < 0.2) ? p.idleClose + d : 0;

  // 起飞判定（只在等待态且允许飞行时；RETURN 由 OrbCore 自己收尾）
  if (!inMotion && inp.canFly !== false && p.holdT <= 0) {
    if (!inp.sprint && inp.d3 < ORB_TUNE.closeDist) startFly(p, 'close');
    else if (!inp.sprint && p.idleClose > ORB_TUNE.idleCloseSec) startFly(p, 'idle-close');
    else if (p.seenTime >= ORB_TUNE.seenHoldSec && inp.gap <= ORB_TUNE.triggerDist && inp.gap >= ORB_TUNE.minFlyGap && inp.moving) {
      // 疾跑时把"被看见"飞行升级成更远更快的前瞻飞行（保持 seen 语义，只是距离/速度更大）
      const dOver = inp.sprint
        ? clamp((inp.leadDist || ORB_TUNE.hoverAhead) + 2.0 - inp.gap, 12.0, ORB_TUNE.sprintFlyMaxDist)
        : undefined;
      startFly(p, inp.sprint ? 'sprint' : 'seen', dOver);
    } else if (inp.sprint && inp.moving && inp.gap <= ORB_TUNE.triggerDist && inp.gap > ORB_TUNE.sprintLeadMinGap) {
      // 疾跑补位：玩家冲得太快（可能没在 0.4s 窗口内被看见）→ 提前飞向更远 route 点
      const dOver = clamp((inp.leadDist || ORB_TUNE.hoverAhead) + 2.0 - inp.gap, 12.0, ORB_TUNE.sprintFlyMaxDist);
      startFly(p, 'sprint', dOver);
    }
  }
  return ev;
}

// ---------------------------------------------------------------------------
// OrbCore —— 位置唯一拥有者
// ---------------------------------------------------------------------------
export class OrbCore {
  constructor(opts = {}) {
    this.seed = opts.seed ?? DEFAULT_SEED;
    this.fovDeg = opts.fovDeg ?? CFG.fov;
    this.aspect = opts.aspect ?? 16 / 9;
    this.eyeHeight = opts.eyeHeight ?? CFG.eyeHeight;
    this.world = opts.world ?? null;
    this._collision = { fraction: 1, axis: '' };
    this.cursor = null;
    this.dir = 0;
    this.dirAnchorX = 0;
    this.dirLockUntil = 0;
    this.elapsed = 0;
    this.serial = 0;
    this.pos = { x: 0, y: ORB_H, z: 0 };
    this.visible = false;
    this.spawned = false;
    this.fade = 0;                 // 0..1（由 step 驱动；Orb 渲染层直接用）
    this.presence = createPresence(this.seed);
    this.route = { points: [], waypoints: [], length: 0 };
    this.routeKey = '';
    this.playerNode = { cx: 0, f: 0 };
    this.holdKind = '';
    this.recovery = false;
    this.regroup = { phase: 'none', t: 0, pendingCursor: null };
    this.walkPathCache = [];
    this.walkPathKey = '';
    this._seen = { seen: false, onScreen: false, angle: 0, ndcX: 0, ndcY: 0, dist: 0 };
    this._histStepBase = 0;
    this._onCross = (node, traveled) => this._pushHist(node, traveled);
    this._cam = makeCamState();
    this._prevPlayer = { x: 0, feet: 0, z: 0, valid: false };
    this._lastDist = 0;
    this._lastStepArc = 0;
    this.arcGap = 0;                 // 光球相对玩家沿路径的弧长差（+ = 光球在前）
    this.totalArc = 0;               // 游标累计前进弧长（spawn 后从 0 起）
    // 游标历史链：最近 128 个"已经走过的拓扑节点"（位置 + 该节点处的累计弧长）。
    // gap 估计 = 游标弧长 - 玩家在"历史链 + 当前边"上的投影弧长；
    // 历史链是**实际走过的路**，不会像"从玩家节点重新铺链"那样在楼梯/升降列上分叉。
    this._hist = { xs: new Float64Array(128), ys: new Float64Array(128), zs: new Float64Array(128), arc: new Float64Array(128), n: 0 };
    this.debugDetail = false;      // 打开后 dbg.target 才每帧算（热路径默认零分配）
    this._camp = { x: 0, y: 0, z: 0 };
    // ---- 物理漂浮（round2 优化6）：pos 不再是游标点的直接值，而是"追踪 ghost 的物理体" ----
    this.vel = { x: 0, y: 0, z: 0 };
    this.speed = 0;
    this.ghost = { x: 0, y: 0, z: 0 };       // 路线参考点（游标派生） = 主目标点
    // Round4 双目标：primary = 路线主目标（机械准确）；secondary = 真实运动目标（自由漂浮）
    this.primary = { x: 0, y: 0, z: 0 };
    this.secondary = { x: 0, y: 0, z: 0 };
    this._sec = { x: 0, y: 0, z: 0, valid: false, mode: 'figure8', cycle: 0, env: 1, radius: 0, latMax: 0, alongMax: 0, vertMax: 0 };
    this._acc = { x: 0, y: 0, z: 0, mag: 0 };
    this._aim = { x: 0, y: 0, z: 0 };
    this._aim2 = { x: 0, y: 0, z: 0 };
    this._tanA = { x: 0, y: 0, z: 0 };
    this._tanB = { x: 0, y: 0, z: 0 };
    this._scratch = { node: null, next: null, skip: false, nextSkip: false, t: 0 };
    this._scratch2 = { node: null, next: null, skip: false, nextSkip: false, t: 0 };
    this._prevVel = { x: 0, y: 0, z: 0 };
    this._prevGhost = { x: 0, y: 0, z: 0, valid: false };
    // R14：疾跑前瞻状态（平滑因子 + 动态领先距离）
    this.sprintF = 0;                 // 0..1 疾跑因子（平滑）
    this.leadDist = ORB_TUNE.hoverAhead;  // 当前动态领先距离（弧长差目标）
    this._sprint = { active: false, factor: 0, speed: 0, lead: 0 };
    this._branchHold = 0;            // >0 = 当前帧被楼梯分支刹车限制的推进量（调试）
    this._branchDist = Infinity;     // 距下一个"会下楼梯"的分支入口（m）
    this._branchWaitT = 0;           // 在楼梯入口等待玩家的时间（s，>3s 兜底放行）
    this._lastTurnRate = 0;
    this._lastAccel = 0;
    this._return = { active: false, reseatT: 0, seatX: 0, seatZ: 0, count: 0, reason: '', gapT: 0 };
    this.stats = {
      flights: 0, arrived: 0, aborts: 0, regroups: 0, recoveries: 0, sprintFlights: 0,
      returns: 0, returnArrived: 0,
      maxStep: 0, maxAccel: 0, maxSpeed: 0, maxTurnRate: 0, snaps: 0, reseats: 0,
      walkPathBuilds: 0, flips: 0,
    };
    // 调试对象（预分配，每帧只改字段）
    this.dbg = {
      nodeId: '', nextId: null, t: 0, vel: 0, dPlayer: 0, dPlayer3: 0,
      offPath: 0, reseated: 0, dt: 0, dir: 1, serial: 0,
      speed: 0, accel: 0, turnRate: 0, state: ST.IDLE_WAIT, snapped: false,
      velX: 0, velY: 0, velZ: 0,
      target: { x: 0, y: 0, z: 0 }, orb: { x: 0, y: 0, z: 0 },
      ghost: { x: 0, y: 0, z: 0 },
      primary: { x: 0, y: 0, z: 0 },
      secondary: { x: 0, y: 0, z: 0 },
      accVec: { x: 0, y: 0, z: 0, mag: 0 },
      secMode: 'figure8', secRadius: 0,
      return: { count: 0, reason: '', active: false },
      seen: false, onScreen: false, angle: 0,
      presence: {
        state: ST.IDLE_WAIT, stateTime: 0, seen: 0, towards: 0, unnoticed: 0,
        flyDist: 0, flyTraveled: 0, segments: [], serial: 0, waitTime: 0,
        reason: '', closeWait: 0, maxCloseWait: 0, blocked: 0, idleClose: 0,
        reversals: 0, log: [],
      },
    };
  }

  get state() { return (this.spawned && this.visible) ? this.presence.state : ST.HIDDEN; }
  get isVisible() { return this.spawned && this.visible && this.fade > 0.02; }

  /** 方向初值：朝最近的"真实楼梯列"（不依赖相机/瞬时速度，避免正反馈翻转） */
  _initialDir(player) {
    const cx = Math.floor(player.pos.x / CHUNK);
    let plus = 99, minus = 99;
    for (let k = 1; k <= 12; k++) {
      if (isRealStairColumn(cx + k)) { plus = k; break; }
    }
    for (let k = 1; k <= 12; k++) {
      if (isRealStairColumn(cx - k)) { minus = k; break; }
    }
    return plus <= minus ? 1 : -1;
  }

  /**
   * R5：次目标可用空间包络（纯几何，不需要 world）。
   *  · 走廊：净宽 3.1m（墙内表面 z=12±1.55），orb 半径+余量 → 横向实际 ~1.15m；
   *          沿路 2.80m / 垂直 0.50m 可以给足，视觉上半径上限 ~1.9m。
   *  · 楼梯井：横向 0.20 / 沿路 1.00 / 垂直 0.20（窄井防穿墙/切角）。
   */
  _spaceLimits() {
    if (this._inStairSpace()) {
      return { latMax: ORB_TUNE.secLateralStairs, alongMax: ORB_TUNE.secAlongStairs, vertMax: ORB_TUNE.secVertical * 0.4 };
    }
    return { latMax: ORB_TUNE.secLateral, alongMax: ORB_TUNE.secAlong, vertMax: ORB_TUNE.secVertical };
  }

  /**
   * R17：从当前游标沿拓扑向前，找"下一个会下楼的楼梯间入口"分支点。
   * 返回：从游标当前位置到该分支入口的弧长（m）；无分支 / 已在楼梯上 → Infinity。
   * 语义：corridor(cx,f) 且 isRealStairColumn 且 skip 不跳过该列 → nextNode 会走 landing（下楼）。
   */
  _stairBranchInfo(limit = 48) {
    const src = this.cursor;
    if (!src || !src.node) return null;
    const c = {
      node: src.node, next: src.next, skip: !!src.skip,
      nextSkip: !!src.nextSkip, t: src.t,
    };
    const atBranch = (nd, skip) => nd.kind === 'corridor' && isRealStairColumn(nd.cx, nd.f) && !skip;
    // 当前节点本身就是"会下楼的楼梯 corridor"（skip=false）→ 已在分支入口
    if (atBranch(c.node, c.skip)) return { dist: 0, x: c.node.x, y: c.node.y + ORB_H, z: c.node.z };
    let acc = 0, guard = 0;
    while (acc < limit && guard++ < 90) {
      if (!c.next) {
        const r = nextNode(c.node, this.dir, !!c.skip);
        if (!r || !r.node) return null;
        c.next = r.node;
        c.nextSkip = !!r.skipDown;
      }
      const edge = Math.hypot(c.next.x - c.node.x, c.next.y - c.node.y, c.next.z - c.node.z);
      acc += (1 - c.t) * edge;
      if (atBranch(c.next, c.nextSkip)) {
        return { dist: acc, x: c.next.x, y: c.next.y + ORB_H, z: c.next.z };
      }
      c.node = c.next; c.next = null; c.t = 0;
      c.skip = !!c.nextSkip; c.nextSkip = false;
    }
    return null;
  }

  /** 光球（ghost）是否在楼梯井空间：y 离本层地面 0.45~FLOOR_H-0.45 */
  _inStairSpace() {
    const y = this.ghost.y - ORB_H;
    const off = Math.abs(y - Math.round(y / FLOOR_H) * FLOOR_H);
    return off > 0.45 && off < FLOOR_H - 0.45;
  }

  /** 玩家是否站在楼梯段（用 topo 设计值判据：脚离本层地面 0.45~3.75m） */
  _onStairs(player) {
    const off = Math.abs(player.feet - Math.round(player.feet / FLOOR_H) * FLOOR_H);
    return off > 0.45 && off < FLOOR_H - 0.45;
  }

  /** 玩家是否在房间里（不在楼梯段、z 深入 chunk 内部） */
  _inRoom(player) {
    const cx = Math.floor(player.pos.x / CHUNK);
    const f = Math.floor((player.feet + 0.45) / FLOOR_H);
    if (isRealStairColumn(cx, f) && player.pos.z > Z + 1.55) return false; // 楼梯间里
    return player.pos.z > Z + 1.55 || player.pos.z < Z - 1.55;
  }

  /** 初始化游标：房间内锚定到门；否则最近拓扑节点 + 前方 4.5m */
  _initCursor(player, dir, aheadM = ORB_TUNE.hoverAhead) {
    const f = Math.floor((player.feet + 0.45) / FLOOR_H);
    if (this._inRoom(player)) {
      const cx = Math.floor(player.pos.x / CHUNK);
      const ox = (cx + 0.5) * CHUNK;
      const doorXs = [ox - 4, ox + 4].sort((a, b) => Math.abs(a - player.pos.x) - Math.abs(b - player.pos.x));
      const start = (doorXs[0] - ox) * dir >= 0 ? cx : cx - dir;
      const node = corridorNode(start, f), next = corridorNode(start + dir, f);
      const t = (doorXs[0] - node.x) / (next.x - node.x);
      return { node, next, skip: false, nextSkip: false, t };
    }
    const n0 = nearestNode({ x: player.pos.x, z: player.pos.z, feet: player.feet });
    const c = { node: n0, next: null, skip: false, nextSkip: false, t: 0 };
    advanceCursor(c, dir, Number.isFinite(aheadM) ? aheadM : ORB_TUNE.hoverAhead, nextNode);
    return c;
  }

  /** 正规入口：在玩家前方出现（点「进入」后的 10s 过场 cue 调用） */
  spawnAhead(player, opening = false) {
    if (!player) return false;
    if (this.spawned && this.cursor && (!opening || this.visible)) { this.visible = true; return true; }
    this.dir = this._initialDir(player);
    this.dirAnchorX = player.pos.x;
    this.dirLockUntil = this.elapsed + 3;
    this.cursor = this._initCursor(player, this.dir);
    cursorPointInto(this.pos, this.cursor);
    cursorPointInto(this.ghost, this.cursor);
    this._resetMotion();
    this.spawned = true;
    this.visible = true;
    this.fade = opening ? 0.86 : Math.min(this.fade, 1e-3);
    this.presence = createPresence(this.seed);
    this.serial = 0;
    this.routeKey = '';
    this.walkPathKey = '';
    this._resetHist(-this._spawnGap(player));
    this._prevPlayer.valid = false;
    return true;
  }

  /** 兼容旧 API：show(x,y,z) —— 已出现则只保证可见（不重锚位置，防旧剧情点把光球拽走） */
  show(x, y, z) {
    if (!this.spawned) {
      const px = Number.isFinite(x) ? x : this.pos.x;
      const pz = Number.isFinite(z) ? z : this.pos.z;
      const feet = (Number.isFinite(y) ? y : ORB_H) - ORB_H;
      const player = { pos: { x: px, z: pz }, feet, yaw: 0, pitch: 0, vel: { x: 0, z: 0 } };
      this.spawnAhead(player);
    }
    this.visible = true;
  }

  hide() { this.visible = false; }

  /**
   * 过场停等（director 的窄接口）：dur 秒内不前进、不催；kind='sink' 时只做姿态下沉
   * （设计 §14-5：下沉是姿态，不是路径终点，≤0.6s 低浮）。
   */
  hold(dur, kind = 'hold') {
    const d = clamp(Number(dur) || 0, 0, ORB_TUNE.holdMaxSec);
    this.presence.holdT = Math.max(this.presence.holdT, d);
    this.holdKind = kind;
    return d;
  }

  /** 正规入口：玩家瞬移/传送后重新安放游标（测试 __TEST.setPose 也走这里）。
   *  ⚠ 只同步游标，不改变"是否已经出现"（出现只由 spawnAhead/show 决定）。 */
  reseatTo(player) {
    if (!player) return;
    if (!this.dir) this.dir = this._initialDir(player);
    this.cursor = this._initCursor(player, this.dir);
    cursorPointInto(this.pos, this.cursor);
    cursorPointInto(this.ghost, this.cursor);
    this._resetMotion();
    this.presence = createPresence(this.seed);
    this.serial = 0;
    this.routeKey = '';
    this.walkPathKey = '';
    this.regroup.phase = 'none';
    this._resetHist(-this._spawnGap(player));
    this._prevPlayer.valid = false;
  }

  /** seek/调试：清空全部推导状态（保留可见性），下一步从当前玩家位置重建 */
  reset(player) {
    this.presence = createPresence(this.seed);
    this._resetMotion();
    this.regroup.phase = 'none';
    this.serial = 0;
    this.routeKey = '';
    this.walkPathKey = '';
    this._prevPlayer.valid = false;
    if (player) this.reseatTo(player);
  }

  /** 重建程序化滚动窗口（只在 guide 粒度变化时执行；楼梯踏步级不重建） */
  _ensureRoute() {
    if (!this.cursor || !this.cursor.node) return;
    const wantKey = cursorRouteKey(this.cursor, this.dir);
    if (wantKey === this.routeKey) return;
    this.routeKey = wantKey;
    const nodes = windowFromCursor(this.cursor, this.dir);
    this.route = buildRouteCached(nodes);
  }

  /** 初始 gap：玩家到游标点的直线距离（spawn = hoverAhead=8m；房间/传送时按实际距离） */
  _spawnGap(player) {
    if (!player) return ORB_TUNE.hoverAhead;
    const d = Math.hypot(this.pos.x - player.pos.x, this.pos.y - (player.feet + this.eyeHeight), this.pos.z - player.pos.z);
    return d > 0.5 ? d : ORB_TUNE.hoverAhead;
  }

  /** 清空/重置历史链：firstArc = 链首节点的弧长（spawn 时 = -hoverAhead，使 gap 初值 = 8m） */
  _resetHist(firstArc) {
    const h = this._hist;
    h.n = 0;
    this.totalArc = 0;
    this._histFirstArc = Number.isFinite(firstArc) ? firstArc : 0;
    if (this.cursor && this.cursor.node) {
      h.xs[0] = this.cursor.node.x; h.ys[0] = this.cursor.node.y + ORB_H; h.zs[0] = this.cursor.node.z;
      h.arc[0] = this._histFirstArc;
      h.n = 1;
    }
  }

  /** 游标跨过节点时记录（advanceCursor 的 onCross 回调；arc = 该节点处的累计弧长） */
  _pushHist(node, traveledFromStepStart) {
    const h = this._hist;
    if (!node) return;
    if (h.n >= h.xs.length) {
      // 满了：丢掉最旧的一半（罕见，~64 次跨节点一次）
      const half = h.xs.length >> 1;
      for (let i = half; i < h.n; i++) {
        h.xs[i - half] = h.xs[i]; h.ys[i - half] = h.ys[i]; h.zs[i - half] = h.zs[i]; h.arc[i - half] = h.arc[i];
      }
      h.n -= half;
    }
    const arc = this._histStepBase + traveledFromStepStart;
    h.xs[h.n] = node.x; h.ys[h.n] = node.y + ORB_H; h.zs[h.n] = node.z; h.arc[h.n] = arc;
    h.n++;
  }

  /**
   * 刷新弧长差 gap（+ = 光球在前）：
   *   历史链（实际走过的节点）+ 当前游标点；把玩家眼睛位置投影到链上。
   * 若玩家不在链附近（在房间/被传送/跑到光球前面），用"玩家到游标点的距离"兜底（负 gap = 玩家在前）。
   */
  _refreshGap(player) {
    const h = this._hist;
    if (h.n === 0) { this._resetHist(-ORB_TUNE.hoverAhead); }
    // 当前游标点（链尾）
    const cx = this.pos.x, cy = this.pos.y, cz = this.pos.z;
    const eyeX = player.pos.x, eyeY = player.feet + this.eyeHeight, eyeZ = player.pos.z;
    let best = Infinity, bestArc = h.arc[0];
    let px = h.xs[0], py = h.ys[0], pz = h.zs[0];
    const n = h.n;
    for (let i = 1; i <= n; i++) {
      const bx = i < n ? h.xs[i] : cx;
      const by = i < n ? h.ys[i] : cy;
      const bz = i < n ? h.zs[i] : cz;
      const bArc = i < n ? h.arc[i] : this.totalArc;
      const ax = px, ay = py, az = pz;
      const abx = bx - ax, aby = by - ay, abz = bz - az;
      const L2 = abx * abx + aby * aby + abz * abz;
      let u = L2 > 1e-9 ? ((eyeX - ax) * abx + (eyeY - ay) * aby + (eyeZ - az) * abz) / L2 : 0;
      u = u < 0 ? 0 : (u > 1 ? 1 : u);
      const qx = ax + abx * u, qy = ay + aby * u, qz = az + abz * u;
      const d = Math.hypot(eyeX - qx, eyeY - qy, eyeZ - qz);
      if (d < best) {
        best = d;
        bestArc = (i < n ? h.arc[i - 1] : h.arc[n - 1]) + (bArc - (i < n ? h.arc[i - 1] : h.arc[n - 1])) * u;
      }
      px = bx; py = by; pz = bz;
    }
    // 玩家离链太远（房间内 / 传送到别处 / 跑到光球前面 / 倒退出链）→ 兜底
    if (!Number.isFinite(bestArc) || best > 2.5 || !Number.isFinite(this.totalArc)) {
      const dCursor = Math.hypot(eyeX - cx, eyeY - cy, eyeZ - cz);
      const ahead = this.dir > 0 ? (eyeX - cx) : (cx - eyeX);
      if (ahead > 1.0) {
        this.arcGap = -dCursor;                                   // 玩家已经走到光球前面
      } else {
        // 玩家在链首后方（后退/出生房间）：沿 dir 反方向外推
        const dBack = this.dir > 0 ? (h.xs[0] - eyeX) : (eyeX - h.xs[0]);
        this.arcGap = this.totalArc - h.arc[0] + (dBack > 0 ? dBack : 0);
      }
      if (!Number.isFinite(this.arcGap)) this.arcGap = dCursor;
      return;
    }
    this.arcGap = this.totalArc - bestArc;
    if (!Number.isFinite(this.arcGap)) this.arcGap = Math.hypot(eyeX - cx, eyeY - cy, eyeZ - cz);
  }

  _beginRegroup(nextCursor) {
    if (this.regroup.phase !== 'none') return;
    this.regroup.phase = 'out';
    this.regroup.t = 0;
    this.regroup.pendingCursor = nextCursor || null;
    this.stats.regroups++;
    this.presence.events.regrouped = true;
  }

  /** 重建游标到"玩家前方 aheadM 米"（regroup/追赶落点） */
  _cursorAheadOfPlayer(player, aheadM = ORB_TUNE.hoverAhead) {
    return this._initCursor(player, this.dir, Number.isFinite(aheadM) ? aheadM : ORB_TUNE.hoverAhead);
  }

  /** 追赶恢复：玩家已经走到光球前面 >12m，或偏离 >30m */
  // =====================================================================
  //  物理漂浮运动（round2 优化6）：游标 = 路线参考（canonical），pos = 物理体
  //  · pure pursuit：预瞄 0.55–2.8m（随速度增长）→ 转角自然圆滑，不再直角拐弯；
  //  · 速度/加速度积分 + 单帧位移上限 → 起停 ease、速度连续；
  //  · 悬停微浮：低频侧偏/前后漂移/上下浮动（等待时不机械静止，但幅度受控）；
  //  · leash：pos 距 ghost 最多 leash 米，超出拉回（防切墙角/穿墙）；
  //  · RETURN：等久了/掉队 → 物理飞回玩家前方（不是瞬移）。
  // =====================================================================

  _resetMotion() {
    this.vel.x = 0; this.vel.y = 0; this.vel.z = 0;
    this.speed = 0;
    this._prevVel.x = 0; this._prevVel.y = 0; this._prevVel.z = 0;
    if (this._prevGhost) this._prevGhost.valid = false;
    this._lastTurnRate = 0;
    this._lastAccel = 0;
    if (this._return) { this._return.active = false; this._return.gapT = 0; this._return.reseatT = 0; }
    if (this._sec) this._sec.valid = false;
    if (this._acc) { this._acc.x = 0; this._acc.y = 0; this._acc.z = 0; this._acc.mag = 0; }
  }

  _copyCursor(dst) {
    const c = this.cursor;
    if (!c || !c.node) { dst.node = null; dst.next = null; dst.skip = false; dst.nextSkip = false; dst.t = 0; return dst; }
    dst.node = c.node; dst.next = c.next; dst.skip = c.skip; dst.nextSkip = c.nextSkip; dst.t = c.t;
    return dst;
  }

  /** 从游标向前 dist 米的路线点 → 写进 out（预分配 scratch，热路径零分配） */
  _routeAheadInto(out, dist) {
    const sc = this._copyCursor(this._scratch);
    advanceCursor(sc, this.dir, Math.max(0, dist), nextNode);
    return cursorPointInto(out, sc);
  }

  /** 转角系数：前方 2m 方向突变越大越减速（圆角观感 + 减小切角） */
  _cornerFactor() {
    const g = this.ghost;
    this._routeAheadInto(this._tanA, 0.45);
    this._routeAheadInto(this._tanB, 2.0);
    const ax = this._tanA.x - g.x, ay = this._tanA.y - g.y, az = this._tanA.z - g.z;
    const bx = this._tanB.x - this._tanA.x, by = this._tanB.y - this._tanA.y, bz = this._tanB.z - this._tanA.z;
    const al = Math.hypot(ax, ay, az) || 1, bl = Math.hypot(bx, by, bz) || 1;
    const dot = (ax * bx + ay * by + az * bz) / (al * bl);
    const ang = Math.acos(clamp(dot, -1, 1));
    if (ang <= ORB_TUNE.cornerAngle) return 1;
    return clamp(1 - (ang - ORB_TUNE.cornerAngle) * 1.05, ORB_TUNE.cornerSpeedMul, 1);
  }

  /** 悬停点：ghost + 低频侧偏/前后漂移/上下浮动 + PATIENT 抬升 + LOOK_BACK 朝玩家轻微漂近 */
  _hoverAim(out, player) {
    const g = this.ghost;
    const c = this.cursor;
    let tx = 0, tz = 0;
    if (c && c.node && c.next) { tx = c.next.x - c.node.x; tz = c.next.z - c.node.z; }
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl; tz /= tl;
    const nx = -tz, nz = tx;
    const ph = this.elapsed;
    const lat = Math.sin(ph * 2 * Math.PI * ORB_TUNE.swayFreq) * ORB_TUNE.swayAmp
      + Math.sin(ph * 2 * Math.PI * ORB_TUNE.swayFreq * 0.37 + 1.7) * ORB_TUNE.swayAmp * 0.35;
    const alo = Math.sin(ph * 2 * Math.PI * ORB_TUNE.alongFreq) * ORB_TUNE.alongAmp;
    const bob = Math.sin(ph * 2 * Math.PI * ORB_TUNE.bobFreq + 0.7) * ORB_TUNE.bobAmp;
    out.x = g.x + nx * lat + tx * alo;
    out.y = g.y + bob + (this.presence.patientLift || 0);
    out.z = g.z + nz * lat + tz * alo;
    // 等待姿态：LOOK_BACK/PATIENT 时朝玩家方向轻微漂近（可读的"我在这等你"）
    const look = this.presence.lookT || 0;
    if (player && look > 0.001) {
      const dx = player.pos.x - g.x, dz = player.pos.z - g.z;
      const dl = Math.hypot(dx, dz) || 1;
      out.x += (dx / dl) * 0.18 * look;
      out.z += (dz / dl) * 0.18 * look;
    }
    return out;
  }

  /**
   * Round4 次目标（真实运动目标）：在主目标周围 0.8–1.8m 内自由运动。
   * 参数化吸引子：等待=8 字（1:2 Lissajous），飞行/回找=绕圈；每 7s 周期后 28% 平滑收敛回中心。
   * 次目标自身也按指数平滑积分（不跳变）；横向/沿路半径按走廊/楼梯分档限制（不穿墙）。
   */
  _updateSecondary(d, player) {
    const g = this.ghost;
    this.primary.x = g.x; this.primary.y = g.y; this.primary.z = g.z;
    const c = this.cursor;
    let tx = 0, tz = 0;
    if (c && c.node && c.next) { tx = c.next.x - c.node.x; tz = c.next.z - c.node.z; }
    const tl = Math.hypot(tx, tz);
    if (tl > 1e-6) { tx /= tl; tz /= tl; } else { tx = 1; tz = 0; }
    const nx = -tz, nz = tx;
    const st = this.presence.state;
    const inMotion = st === ST.FLY || st === ST.RETURN;
    const w = 2 * Math.PI / ORB_TUNE.secCycleSec;
    const ph = this.elapsed * w;
    let lat, along, up;
    if (inMotion) { lat = Math.cos(ph); along = Math.sin(ph) * 0.8; up = Math.sin(ph * 2) * 0.4; }
    else { lat = Math.sin(ph); along = Math.sin(ph * 2) * 0.55; up = Math.sin(ph * 2 + 1.1); }  // 8 字（R5：垂直满振幅；2× 频率→7s 周期可复现）
    // 间歇回中心包络：前 72% 自由游走，后 28% 平滑收敛到中心（自然"回中心"）
    const cyc = (this.elapsed % ORB_TUNE.secCycleSec) / ORB_TUNE.secCycleSec;
    let env;
    if (cyc < ORB_TUNE.secCenterHold) env = 1;
    else { const u = (cyc - ORB_TUNE.secCenterHold) / (1 - ORB_TUNE.secCenterHold); env = 1 - u * u * (3 - 2 * u); }
    if (st === ST.RETURN) env = Math.min(env, 0.25);
    const inStairs = this._inStairSpace();
    const space = this._spaceLimits();
    const flyScale = inMotion ? ORB_TUNE.secFlyScale : 1;
    const ampLat = space.latMax * flyScale * env;
    const ampAlong = space.alongMax * flyScale * env;
    const ampUp = space.vertMax * env;
    const patientLift = this.presence.patientLift || 0;
    let txx = g.x + nx * lat * ampLat + tx * along * ampAlong;
    let tyy = g.y + up * ampUp + patientLift;
    let tzz = g.z + nz * lat * ampLat + tz * along * ampAlong;
    // LOOK_BACK/PATIENT：次目标朝玩家方向轻微漂近（可读的等待姿态）
    const look = this.presence.lookT || 0;
    if (player && look > 0.001) {
      const dx = player.pos.x - g.x, dz = player.pos.z - g.z;
      const dl = Math.hypot(dx, dz) || 1;
      txx += (dx / dl) * 0.18 * look;
      tzz += (dz / dl) * 0.18 * look;
    }
    // 次目标自身平滑积分（一阶低通；不跳变）
    if (!this._sec.valid) {
      this._sec.x = txx; this._sec.y = tyy; this._sec.z = tzz; this._sec.valid = true;
    } else {
      const k = 1 - Math.exp(-ORB_TUNE.secSmoothRate * d);
      this._sec.x += (txx - this._sec.x) * k;
      this._sec.y += (tyy - this._sec.y) * k;
      this._sec.z += (tzz - this._sec.z) * k;
    }
    this.secondary.x = this._sec.x; this.secondary.y = this._sec.y; this.secondary.z = this._sec.z;
    this._sec.mode = st === ST.RETURN ? 'return' : (inMotion ? 'orbit' : 'figure8');
    this._sec.cycle = cyc;
    this._sec.env = env;
    this._sec.radius = Math.hypot(this.secondary.x - g.x, this.secondary.y - g.y, this.secondary.z - g.z);
    this._sec.latMax = space.latMax; this._sec.alongMax = space.alongMax; this._sec.vertMax = space.vertMax;
  }

  /** Round4 物理积分：纯加速度（速度/加速度限幅 + 阻尼），朝向主/次两个目标 */
  _integrateMotion(player, d) {
    const pres = this.presence;
    const pos = this.pos, vel = this.vel, sec = this.secondary, pri = this.primary;
    const startX = pos.x, startY = pos.y, startZ = pos.z;
    const dSafe = Math.max(1e-4, d);
    this.dbg.snapped = false;
    // 主目标速度前馈（主目标是"机械准确"的推进目标，但轨迹仍是物理积分出来的）
    let pvx = 0, pvy = 0, pvz = 0;
    if (this._prevGhost.valid) {
      const cap = ORB_TUNE.moveMaxSpeed + (ORB_TUNE.sprintMoveMaxSpeed - ORB_TUNE.moveMaxSpeed) * (this._inStairSpace() ? (this.sprintF || 0) * 0.1 : (this.sprintF || 0));
      pvx = clamp((this.ghost.x - this._prevGhost.x) / dSafe, -cap, cap);
      pvy = clamp((this.ghost.y - this._prevGhost.y) / dSafe, -cap, cap);
      pvz = clamp((this.ghost.z - this._prevGhost.z) / dSafe, -cap, cap);
    }
    // 纯加速度：朝主目标(弱位置+速度匹配) + 朝次目标(强) - 阻尼
    const secGain = pres.state === ST.RETURN ? ORB_TUNE.seekSecondaryReturn : ORB_TUNE.seekSecondary;
    let ax = ORB_TUNE.seekPrimary * (pri.x - pos.x) + ORB_TUNE.seekPrimaryVel * (pvx - vel.x)
      + secGain * (sec.x - pos.x) - ORB_TUNE.dampAccel * (vel.x - pvx);
    let ay = ORB_TUNE.seekPrimary * (pri.y - pos.y) + ORB_TUNE.seekPrimaryVel * (pvy - vel.y)
      + secGain * (sec.y - pos.y) - ORB_TUNE.dampAccel * (vel.y - pvy);
    let az = ORB_TUNE.seekPrimary * (pri.z - pos.z) + ORB_TUNE.seekPrimaryVel * (pvz - vel.z)
      + secGain * (sec.z - pos.z) - ORB_TUNE.dampAccel * (vel.z - pvz);
    // 加速度限幅（起停完全靠加速度）
    const am = Math.hypot(ax, ay, az);
    const sprintF = this.sprintF || 0;
    // 楼梯井内疾跑速度/加速度收敛到普通值（窄井防切墙，保不穿墙）
    const sprintEff = this._inStairSpace() ? sprintF * 0.1 : sprintF;
    const aMax = ORB_TUNE.moveAccel + (ORB_TUNE.sprintMoveAccel - ORB_TUNE.moveAccel) * sprintEff;
    if (am > aMax && am > 1e-9) { const f = aMax / am; ax *= f; ay *= f; az *= f; }
    this._acc.x = ax; this._acc.y = ay; this._acc.z = az;
    this._acc.mag = Math.min(am, aMax);
    this._prevVel.x = vel.x; this._prevVel.y = vel.y; this._prevVel.z = vel.z;
    // 速度上限保护：已在 cap 以上时，扣掉加速度里"继续加速"的径向分量（防止被加速度顶穿上限）
    const curSp = Math.hypot(vel.x, vel.y, vel.z);
    if (curSp > 1e-6) {
      const sprintF0 = this._inStairSpace() ? (this.sprintF || 0) * 0.2 : (this.sprintF || 0);
      const vMax0 = ORB_TUNE.moveMaxSpeed + (ORB_TUNE.sprintMoveMaxSpeed - ORB_TUNE.moveMaxSpeed) * sprintF0;
      const spCap0 = pres.state === ST.FLY
        ? vMax0 * (0.25 + 0.75 * this._cornerFactor())
        : vMax0;
      if (curSp >= spCap0) {
        const nx = vel.x / curSp, ny = vel.y / curSp, nz = vel.z / curSp;
        const along = ax * nx + ay * ny + az * nz;
        if (along > 0) { ax -= nx * along; ay -= ny * along; az -= nz * along; }
      }
    }
    vel.x += ax * d; vel.y += ay * d; vel.z += az * d;
    const dvxActual = vel.x - this._prevVel.x, dvyActual = vel.y - this._prevVel.y, dvzActual = vel.z - this._prevVel.z;
    let sp = Math.hypot(vel.x, vel.y, vel.z);
    const sprintF2 = this._inStairSpace() ? (this.sprintF || 0) * 0.2 : (this.sprintF || 0);
    const vMax = ORB_TUNE.moveMaxSpeed + (ORB_TUNE.sprintMoveMaxSpeed - ORB_TUNE.moveMaxSpeed) * sprintF2;
    let spCap = vMax;
    if (pres.state === ST.FLY) {
      const cf = this._cornerFactor();
      spCap = vMax * (0.25 + 0.75 * cf);
    }
    if (sp > spCap && sp > 1e-9) {
      // 限速也用加速度完成：每帧最多降 moveAccel*d，速度连续（|Δv| ≤ accel*dt）
      const minSp = Math.min(sp, Math.max(spCap, sp - 0.04));
      const f = minSp / sp;
      vel.x *= f; vel.y *= f; vel.z *= f; sp = minSp;
    }
    const pv = Math.hypot(this._prevVel.x, this._prevVel.y, this._prevVel.z);
    if (pv > 1.2 && sp > 1.2) {
      const dot = (this._prevVel.x * vel.x + this._prevVel.y * vel.y + this._prevVel.z * vel.z) / (pv * sp);
      this._lastTurnRate = Math.acos(clamp(dot, -1, 1)) / dSafe;
      if (this._lastTurnRate > this.stats.maxTurnRate) this.stats.maxTurnRate = this._lastTurnRate;
    } else {
      this._lastTurnRate = 0;
    }
    // 积分
    pos.x += vel.x * d; pos.y += vel.y * d; pos.z += vel.z * d;
    // 不穿墙修正（切线坐标系软约束，走廊/楼梯不同横向限幅；只修 pos，不改速度 → 连续）
    if (pres.state !== ST.RETURN) {
      const c = this.cursor;
      let tx = 0, tz = 0;
      if (c && c.node && c.next) { tx = c.next.x - c.node.x; tz = c.next.z - c.node.z; }
      const tl = Math.hypot(tx, tz);
      if (tl > 1e-6) { tx /= tl; tz /= tl; }
      const gx = this.ghost.x, gy = this.ghost.y, gz = this.ghost.z;
      const dgx = pos.x - gx, dgy = pos.y - gy, dgz = pos.z - gz;
      const along = dgx * tx + dgz * tz;
      const latX = dgx - tx * along, latZ = dgz - tz * along;
      const lat = Math.hypot(latX, latZ);
      const k = Math.min(1, 20 * dSafe);
      const inStairs = this._inStairSpace();
      const space = this._spaceLimits();
      const latMax = space.latMax + 0.05;
      const alongMax = space.alongMax + 0.35;
      let corrX = 0, corrY = 0, corrZ = 0;
      if (along > alongMax) {
        const pull = (along - alongMax) * k;
        corrX -= tx * pull; corrZ -= tz * pull;
      } else if (along < -alongMax) {
        const pull = (-along - alongMax) * k;
        corrX += tx * pull; corrZ += tz * pull;
      }
      if (lat > latMax && lat > 1e-9) {
        const pull = (lat - latMax) * k;
        corrX -= (latX / lat) * pull; corrZ -= (latZ / lat) * pull;
      }
      const dyExcess = Math.abs(dgy) - 2.0;
      if (dyExcess > 0) corrY -= Math.sign(dgy) * dyExcess * k;
      // 距主目标过远（物理独立飞行可能滞后/绕圈）→ 朝主目标收敛式拉回（楼梯更紧，防切墙）
      const tube = inStairs ? 0.30 : Math.max(1.0, space.latMax * 1.6);
      const devX = pos.x - gx, devY = pos.y - gy, devZ = pos.z - gz;
      const dev = Math.hypot(devX, devY, devZ);
      if (dev > tube && dev > 1e-9) {
        const pull = Math.min(dev - tube, 0.30);
        corrX -= (devX / dev) * pull; corrY -= (devY / dev) * pull; corrZ -= (devZ / dev) * pull;
      }
      if (corrX || corrY || corrZ) {
        const cm = Math.hypot(corrX, corrY, corrZ);
        const cmax = ORB_TUNE.maxStepPerUpdate * 0.6;
        if (cm > cmax) { const f = cmax / cm; corrX *= f; corrY *= f; corrZ *= f; }
        pos.x += corrX; pos.y += corrY; pos.z += corrZ;
      }
      // 硬 tube 限位（兜底）：修正后仍超出安全半径 → 沿径向拉回 tube 边界（每帧 ≤0.32m，不瞬移）
      {
        const dX = pos.x - gx, dY = pos.y - gy, dZ = pos.z - gz;
        const d = Math.hypot(dX, dY, dZ);
        if (d > tube && d > 1e-9) {
          const pull = Math.min(d - tube, 0.32);
          pos.x -= (dX / d) * pull; pos.y -= (dY / d) * pull; pos.z -= (dZ / d) * pull;
        }
      }
    }
    {
      const dxf = pos.x - startX, dyf = pos.y - startY, dzf = pos.z - startZ;
      const df = Math.hypot(dxf, dyf, dzf);
      const cap = Math.min(ORB_TUNE.maxStepPerUpdate, ORB_TUNE.moveMaxSpeed * 1.22 * d);
      if (df > cap && df > 1e-9) {
        const f = cap / df;
        pos.x = startX + dxf * f; pos.y = startY + dyf * f; pos.z = startZ + dzf * f;
      }
    }
    this._slide(startX, startY, startZ, pos, vel);
    this._prevGhost.x = this.ghost.x; this._prevGhost.y = this.ghost.y; this._prevGhost.z = this.ghost.z;
    this._prevGhost.valid = true;
    this.speed = Math.hypot(vel.x, vel.y, vel.z);
    if (this.speed > this.stats.maxSpeed) this.stats.maxSpeed = this.speed;
    this._lastAccel = Math.hypot(dvxActual, dvyActual, dvzActual) / dSafe;
    if (this._lastAccel > this.stats.maxAccel) this.stats.maxAccel = this._lastAccel;
  }

  _slide(fromX, fromY, fromZ, target, velocity = null) {
    const hit = this._collision;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (!this.world?.sweepOrb?.(fromX, fromY, fromZ, target.x, target.y, target.z, ORB_RADIUS + 0.012, hit)) break;
      fromX += (target.x - fromX) * hit.fraction;
      fromY += (target.y - fromY) * hit.fraction;
      fromZ += (target.z - fromZ) * hit.fraction;
      target[hit.axis] = hit.axis === 'x' ? fromX : hit.axis === 'y' ? fromY : fromZ;
      if (velocity) velocity[hit.axis] = 0;
    }
  }

  /**
   * RETURN 的下一步目标：在**自己来时的历史链**上往回退 ~2.2m。
   * 这样回找轨迹与来时完全重合 → 不会为抄近路切楼梯角/穿墙。
   * @returns {boolean} false = 历史链已耗尽（调用方用 ghost=玩家前方点兜底）
   */
  _returnAim(out) {
    const h = this._hist;
    if (h.n < 2) return false;
    // pos 投影到历史链（含链尾→pos 一段）取弧长
    let best = Infinity, bestArc = h.arc[0];
    let px = h.xs[0], py = h.ys[0], pz = h.zs[0];
    for (let i = 1; i <= h.n; i++) {
      const bx = i < h.n ? h.xs[i] : this.pos.x;
      const by = i < h.n ? h.ys[i] : this.pos.y;
      const bz = i < h.n ? h.zs[i] : this.pos.z;
      const bArc = i < h.n ? h.arc[i] : this.totalArc;
      const abx = bx - px, aby = by - py, abz = bz - pz;
      const L2 = abx * abx + aby * aby + abz * abz;
      let u = L2 > 1e-9 ? ((this.pos.x - px) * abx + (this.pos.y - py) * aby + (this.pos.z - pz) * abz) / L2 : 0;
      u = clamp01(u);
      const qx = px + abx * u, qy = py + aby * u, qz = pz + abz * u;
      const d = Math.hypot(this.pos.x - qx, this.pos.y - qy, this.pos.z - qz);
      if (d < best) { best = d; bestArc = (i < h.n ? h.arc[i - 1] : h.arc[h.n - 1]) + (bArc - (i < h.n ? h.arc[i - 1] : h.arc[h.n - 1])) * u; }
      px = bx; py = by; pz = bz;
    }
    const targetArc = bestArc - 2.2;
    if (targetArc <= h.arc[0] + 0.2) return false;   // 历史已耗尽 → 用玩家前方点
    // 在历史链上按弧长插值
    for (let i = 1; i < h.n; i++) {
      if (h.arc[i] >= targetArc) {
        const a0 = h.arc[i - 1], a1 = h.arc[i];
        const u = a1 > a0 ? (targetArc - a0) / (a1 - a0) : 0;
        out.x = h.xs[i - 1] + (h.xs[i] - h.xs[i - 1]) * u;
        out.y = h.ys[i - 1] + (h.ys[i] - h.ys[i - 1]) * u;
        out.z = h.zs[i - 1] + (h.zs[i] - h.zs[i - 1]) * u;
        return true;
      }
    }
    return false;
  }

  /** 开始"回来找玩家"（物理飞回，非瞬移）：游标重锚到玩家前方 returnAheadM 米 */
  _beginReturn(player, reason) {
    if (!player || this.regroup.phase !== 'none') return false;
    const pres = this.presence;
    this.cursor = this._cursorAheadOfPlayer(player, ORB_TUNE.returnAheadM);
    this._resetHist(-this._spawnGap(player));
    pres.state = ST.RETURN;
    pres.stateTime = 0;
    pres.reason = reason || 'return';
    pres.flyTime = 0; pres.flyPausedT = 0; pres.seenTime = 0; pres.unseen = 0;
    this._return.active = true;
    this._return.reseatT = 99;
    this._return.seatX = player.pos.x;
    this._return.seatZ = player.pos.z;
    this._return.count++;
    pres.returnCount = (pres.returnCount || 0) + 1;
    pres.returnReason = pres.reason;
    this.stats.returns++;
    pushBounded(pres.log, { s: 'RETURN', r: pres.reason }, 60);
    return true;
  }

  /** 回找 AI：等太久（PATIENT）或玩家掉队（gap>13 持续）→ RETURN；RETURN 中追踪玩家、到达切 WAIT */
  _updateReturnAI(player, d, gap) {
    const pres = this.presence;
    if (!this.visible || this.regroup.phase !== 'none') return;
    if (pres.state !== ST.RETURN) {
      if (pres.state === ST.FLY) { this._return.gapT = 0; return; }
      if (pres.state === ST.PATIENT && pres.stateTime > ORB_TUNE.returnPatientSec) {
        this._beginReturn(player, 'patient');
        return;
      }
      const behind = gap > Math.max(ORB_TUNE.returnGap, this.leadDist + 2.0);
      this._return.gapT = behind ? this._return.gapT + d : 0;
      if (behind && this._return.gapT > ORB_TUNE.returnWaitSec) this._beginReturn(player, 'left-behind');
      return;
    }
    // RETURN 进行中：玩家在移动 → 周期性重锚"玩家前方 5m"（保持 walkPath 指向玩家前进方向）
    this._return.reseatT += d;
    const moved = Math.hypot(player.pos.x - this._return.seatX, player.pos.z - this._return.seatZ);
    if (this._return.reseatT > 0.35 || moved > 1.2) {
      // 只重锚 canonical 游标（walkPath 指向玩家前进方向）；**保留历史链**用于回找轨迹
      this.cursor = this._cursorAheadOfPlayer(player, ORB_TUNE.returnAheadM);
      this._return.reseatT = 0;
      this._return.seatX = player.pos.x;
      this._return.seatZ = player.pos.z;
    }
    // 到达玩家附近 → 恢复"等待玩家"（WAIT_SEEN + 前方 8m 的 canonical 游标）
    const eyeY = player.feet + this.eyeHeight;
    const dP = Math.hypot(this.pos.x - player.pos.x, this.pos.y - eyeY, this.pos.z - player.pos.z);
    if (dP < ORB_TUNE.returnArrive) {
      // 游标落在"玩家前方 ≈ 光球当前位置"处；若落点离光球仍太远，继续 RETURN（避免切 WAIT 后 snap 大位移）
      const aheadM = clamp(dP * 0.9, 3.0, ORB_TUNE.hoverAhead);
      const cand = this._cursorAheadOfPlayer(player, aheadM);
      cursorPointInto(this._aim2, cand);
      const dgCand = Math.hypot(this.pos.x - this._aim2.x, this.pos.y - this._aim2.y, this.pos.z - this._aim2.z);
      if (dgCand > 7.5) return;
      this.cursor = cand;
      pres.state = ST.WAIT_SEEN;
      pres.stateTime = 0;
      pres.seenTime = 0; pres.unseen = 0;
      pres.reason = 'return-arrive';
      this._return.active = false;
      this._return.gapT = 0;
      this.stats.returnArrived++;
      pushBounded(pres.log, { s: 'WAIT_SEEN', r: 'return-arrive' }, 60);
    }
  }

  _tryRecovery(player, d3, gap) {
    const pres = this.presence;
    if (!this.visible || pres.state === ST.FLY || pres.state === ST.RETURN || this.regroup.phase !== 'none') return;
    if (d3 > ORB_TUNE.regroupDist) {
      this._beginReturn(player, 'out-of-range');
      return;
    }
    if (gap < -ORB_TUNE.recoveryAheadGap) {
      // 沿拓扑向前追（不瞬移）：目标 = 玩家前方 recoveryAheadM 米（玩家已经走到光球前面了）
      const target = this._cursorAheadOfPlayer(player, ORB_TUNE.recoveryAheadM);
      const want = cursorPointInto({ x: 0, y: 0, z: 0 }, target);
      const tmp = { node: this.cursor.node, next: this.cursor.next, skip: this.cursor.skip, nextSkip: this.cursor.nextSkip, t: this.cursor.t };
      const q = { x: 0, y: 0, z: 0 };
      let walked = 0, guard = 0;
      for (; guard < 200; guard++) {
        const a = advanceCursor(tmp, this.dir, 1.0, nextNode);
        if (a.traveled < 1e-4) break;
        walked += a.traveled;
        cursorPointInto(q, tmp);
        if (Math.hypot(q.x - want.x, q.y - want.y, q.z - want.z) < 1.2) break;
      }
      const flyDist = clamp(walked, ORB_TUNE.flyMinDist, 30);
      pres.state = ST.FLY;
      pres.stateTime = 0;
      pres.reason = 'recovery';
      pres.flyDist = flyDist;
      const recSpeed = Math.max(ORB_TUNE.recoverySpeed, (this._sprint.speed || 0) + 1.5);
    pres.flyDur = clamp(flyDist / recSpeed, 1.5, 8);
      pres.flyTime = 0;
      pres.flyTraveled = 0;
      pres.flyPausedT = 0;
      pres.flightCount++;
      pushBounded(pres.segments, { dist: +flyDist.toFixed(3), dur: +pres.flyDur.toFixed(3), reason: 'recovery' }, 40);
      this.recovery = true;
      this.stats.recoveries++;
      return;
    }
    this.recovery = false;
  }

  /**
   * 每帧唯一入口。
   * ctx = { player, camera?, seen?, cutscene? }
   * 返回 this.dbg（同一对象，每帧覆盖字段；测试直接读）。
   */
  step(dt, ctx) {
    const d = Math.max(0, Math.min(0.1, Number(dt) || 0));
    this.elapsed += d;
    const player = ctx && ctx.player;
    this.dbg.dt = d;
    if (!player || !player.pos) return this.dbg;

    // ---- regroup：淡出 → 重放游标 → 淡入（不瞬移的正规入口） ----
    if (this.regroup.phase !== 'none') {
      this.regroup.t += d;
      if (this.regroup.phase === 'out') {
        this.fade = Math.max(0, 1 - this.regroup.t / ORB_TUNE.regroupOutSec);
        if (this.fade <= 0.001) {
          if (this.regroup.pendingCursor) this.cursor = this.regroup.pendingCursor;
          cursorPointInto(this.pos, this.cursor);
          this.presence = createPresence(this.seed);
          this.presence.events.regrouped = true;
          this.regroup.phase = 'in';
          this.regroup.t = 0;
        }
      } else {
        this.fade = Math.min(1, this.regroup.t / ORB_TUNE.regroupInSec);
        if (this.fade >= 0.999) { this.regroup.phase = 'none'; this.fade = 1; }
      }
      this._writeDbg(player, d);
      return this.dbg;
    }

    if (!this.cursor) {
      this.cursor = this._initCursor(player, this.dir || (this.dir = this._initialDir(player)));
      cursorPointInto(this.pos, this.cursor);
    }

    // ---- 玩家瞬移（测试 setPose / 剧情传送）安全网：>20m/帧 视为传送 ----
    if (this._prevPlayer.valid) {
      const jump = Math.hypot(player.pos.x - this._prevPlayer.x, player.feet - this._prevPlayer.feet, player.pos.z - this._prevPlayer.z);
      if (jump > 20) {
        this.stats.reseats++;
        this._beginReturn(player, 'player-relocated');
      }
    }
    this._prevPlayer.x = player.pos.x;
    this._prevPlayer.feet = player.feet;
    this._prevPlayer.z = player.pos.z;
    this._prevPlayer.valid = true;

    // ---- 玩家节点 / 方向锁 / 滚动窗口 ----
    this.playerNode = playerNodeOf(player, CHUNK, FLOOR_H);
    const onStairs = this._onStairs(player);
    if (!onStairs && this.elapsed > this.dirLockUntil) {
      if (this.dir > 0 && player.pos.x < this.dirAnchorX - 2.0) {
        this.dir = -1; this.dirAnchorX = player.pos.x; this.dirLockUntil = this.elapsed + 3;
        this.stats.flips++;
        // 玩家掉头：游标切到新方向，**物理飞回玩家面前**（不瞬移、不淡入淡出）
        this._beginReturn(player, 'dir-flip');
        this._writeDbg(player, d);
        return this.dbg;
      }
      if (this.dir < 0 && player.pos.x > this.dirAnchorX + 2.0) {
        this.dir = 1; this.dirAnchorX = player.pos.x; this.dirLockUntil = this.elapsed + 3;
        this.stats.flips++;
        this._beginReturn(player, 'dir-flip');
        this._writeDbg(player, d);
        return this.dbg;
      }
    }
    this._ensureRoute();

    // ---- 相机状态 / 被看见判据 ----
    const cam = this._cam;
    const camera = (ctx && ctx.camera) || null;
    if (camera && camera.position && camera.rotation) {
      cam.x = camera.position.x; cam.y = camera.position.y; cam.z = camera.position.z;
      cam.yaw = camera.rotation.y; cam.pitch = camera.rotation.x;
      cam.fovDeg = Number.isFinite(camera.fov) ? camera.fov : this.fovDeg;
      cam.aspect = Number.isFinite(camera.aspect) ? camera.aspect : this.aspect;
    } else {
      cam.x = player.pos.x;
      cam.y = player.feet + this.eyeHeight;
      cam.z = player.pos.z;
      cam.yaw = Number.isFinite(player.yaw) ? player.yaw : 0;
      cam.pitch = Number.isFinite(player.pitch) ? player.pitch : 0;
      cam.fovDeg = this.fovDeg;
      cam.aspect = this.aspect;
    }
    const orbPos = { x: this.pos.x, y: this.pos.y, z: this.pos.z };
    const si = seenInfo(this._seen, cam, orbPos);
    let seen = si.seen;
    if (ctx && typeof ctx.seen === 'boolean') seen = seen && ctx.seen;

    const d3 = Math.hypot(this.pos.x - cam.x, this.pos.y - cam.y, this.pos.z - cam.z);
    const dFlat = Math.hypot(this.pos.x - player.pos.x, this.pos.z - player.pos.z);
    const spd = Math.hypot(player.vel ? player.vel.x : 0, player.vel ? player.vel.z : 0);
    const closing = this._lastDist > 0 ? (this._lastDist - d3) / d : 0;
    this._lastDist = d3;
    this._refreshGap(player);
    const gap = this.arcGap;

    // ---- R14 疾跑前瞻：平滑冲刺因子 + 动态领先距离（普通 8m；疾跑最多 +5m） ----
    const sprintWant = spd > ORB_TUNE.sprintSpeed ? 1 : 0;
    this.sprintF += (sprintWant - this.sprintF) * (1 - Math.exp(-ORB_TUNE.sprintRamp * d));
    const leadWant = ORB_TUNE.hoverAhead + this.sprintF * clamp((spd - SPEED_WALK) * 1.4, 0, ORB_TUNE.sprintLeadExtra);
    this.leadDist += (leadWant - this.leadDist) * (1 - Math.exp(-2.2 * d));
    this._sprint.speed = spd;
    this._sprint.factor = this.sprintF;
    this._sprint.lead = this.leadDist;
    this._sprint.active = this.sprintF > 0.15;

    // ---- 存在感状态机 ----
    const ev = stepPresence(this.presence, {
      seen, d3, spd, gap,
      moving: spd > 0.25,
      closing: closing > 0.15,
      canFly: this.visible,
      sprint: this.sprintF > 0.25,
      leadDist: this.leadDist,
    }, d);
    if (ev.started) { this.stats.flights++; this.recovery = false; }

    // ---- R14 疾跑连续前瞻：冲刺时把光球持续推到 leadDist 前方（连续速度，平滑不瞬移） ----
    const pres = this.presence;
    let stepArc = 0;
    const sprintLeadMode = this.sprintF > 0.25 && this.visible && pres.state !== ST.RETURN &&
      pres.holdT <= 0 && gap < this.leadDist;
    if (sprintLeadMode) {
      if (pres.state !== ST.FLY || pres.reason !== 'sprint-cont') {
        pres.state = ST.FLY;
        pres.stateTime = 0;
        pres.reason = 'sprint-cont';
        pres.flyTime = 0; pres.flyTraveled = 0; pres.flyPausedT = 0;
        pres.flightCount++;
        this.stats.flights++;
        this.stats.sprintFlights++;
        const est = clamp(this.leadDist - gap + 5.0, 12.0, ORB_TUNE.sprintFlyMaxDist);
        pushBounded(pres.segments, { dist: +est.toFixed(3), dur: +(est / ORB_TUNE.sprintFlySpeed).toFixed(3), reason: 'sprint' }, 40);
        pushBounded(pres.log, { s: 'FLY', r: 'sprint-cont', dist: +est.toFixed(2) }, 60);
      }
      const need = this.leadDist - gap;
      const cf = this._cornerFactor();
      const vWant = clamp((spd * 1.10 + Math.min(Math.max(0, need), 4) * 0.7) * Math.max(0.55, cf), 0, ORB_TUNE.sprintMoveMaxSpeed * 0.92);
      stepArc = Math.min(ORB_TUNE.maxStepPerUpdate, vWant * d);
      // （楼梯分支刹车在下面统一处理，所有推进途径都受保护）
      pres.flyTime += d;
      pres.flyTraveled += stepArc;
    } else if (pres.state === ST.FLY && (pres.reason === 'sprint-cont' || pres.reason === 'sprint-branch')) {
      // 冲刺结束/已回到目标领先量：恢复普通等待语义（保留等/被看见/回找）
      pres.state = ST.WAIT_SEEN;
      pres.stateTime = 0;
      pres.seenTime = 0; pres.unseen = 0;
      pres.reason = 'sprint-settle';
      this._branchHold = 0;
      pres.flyPausedT = 0;
    } else if (pres.state === ST.FLY) {
      // 过场停等（hold）：原地停住看玩家，不推进游标/不推进飞行计时（姿态下沉由渲染层做）
      if (pres.holdT > 0) {
        pres.flyPausedT = 0;
      } else {
      const followMaxNow = ORB_TUNE.followMaxDist + this.sprintF * (ORB_TUNE.sprintLeadMax - ORB_TUNE.followMaxDist);
      const gapMarginNow = ORB_TUNE.gapMargin * (1 - 0.35 * this.sprintF);
      const tooFar = !this.recovery && gap > followMaxNow - gapMarginNow;
      if (tooFar) {
        // 落后 >12m：停住等（不继续飞走）。等太久就退回 WAIT_SEEN（等待态，不是冻结）
        pres.flyPausedT += d;
        if (pres.flyPausedT > 1.5) {
          pres.state = ST.WAIT_SEEN;
          pres.stateTime = 0;
          pres.reason = 'far-wait';
          pres.flyPausedT = 0;
          this.stats.aborts++;
        }
      } else {
        pres.flyPausedT = 0;
        pres.flyTime += d;
        const u = clamp01(pres.flyTime / Math.max(1e-3, pres.flyDur));
        const want = pres.flyDist * easeInOut(u);
        stepArc = want - pres.flyTraveled;
        if (stepArc > ORB_TUNE.maxStepPerUpdate) stepArc = ORB_TUNE.maxStepPerUpdate;
        // 弧长差上限硬约束：离 12m 只剩多少就最多走多少（避免单帧越界）
        const roomToMax = (followMaxNow - gapMarginNow) - gap;
        if (roomToMax > 0 && stepArc > roomToMax) stepArc = roomToMax;
        if (roomToMax <= 0) stepArc = 0;
        if (u >= 1) {
          pres.state = ST.WAIT_SEEN;
          pres.stateTime = 0;
          pres.seenTime = 0;
          pres.unseen = 0;
          pres.reason = 'arrive';
          pres.flyPausedT = 0;
          this.recovery = false;
          this.stats.arrived++;
        }
      }
      }
    }
    // ---- R17 楼梯分支刹车（统一）：疾跑状态时，任何推进都不得越过"会下楼"的楼梯分支 ----
    if (stepArc > 0 && this.sprintF > 0.2 && pres.state === ST.FLY) {
      const onStairsNow = onStairs || this._inStairSpace();
      const info = this._stairBranchInfo();
      this._branchDist = info ? info.dist : Infinity;
      // 放行条件：玩家已在楼梯上 / 玩家接近分支入口（直线距离）/ 近 3s 内玩家明显靠近（防卡死）
      let release = true;
      if (info && !onStairsNow) {
        const dP = Math.hypot(player.pos.x - info.x, player.pos.z - info.z);
        release = dP <= ORB_TUNE.sprintBranchReleaseDist;
        if (!release) {
          this._branchWaitT += d;
          if (this._branchWaitT > 3.0) release = true;   // 兜底：等太久放行（不卡死）
        } else {
          this._branchWaitT = 0;
        }
      } else {
        this._branchWaitT = 0;
      }
      if (info && !release) {
        const room = Math.max(0, info.dist - ORB_TUNE.sprintBranchHold);
        if (stepArc > room) {
          this._branchHold = stepArc - room;
          stepArc = room;
          if (pres.reason === 'sprint-cont') pres.reason = 'sprint-branch';
        }
      }
    }
    if (stepArc > 0) {
      this._histStepBase = this.totalArc;
      const adv = advanceCursor(this.cursor, this.dir, stepArc, nextNode, this._onCross);
      pres.flyTraveled += adv.traveled;
      this.totalArc += adv.traveled;
      this.serial += adv.crossings;
      if (adv.traveled > this.stats.maxStep) this.stats.maxStep = adv.traveled;
    }

    // ---- AI：等太久/掉队 → 回来找玩家；然后物理漂浮积分（pos 追踪 ghost） ----
    this._updateReturnAI(player, d, gap);
    cursorPointInto(this.ghost, this.cursor);
    this._updateSecondary(d, player);
    this._integrateMotion(player, d);

    // ---- 可见/淡入淡出 ----
    const target = this.visible ? 1 : 0;
    this.fade += (target - this.fade) * (1 - Math.exp(-6 * d));
    this.fade = clamp01(this.fade);

    // ---- 追赶恢复 / 重新铺路（在 pos 更新后判断） ----
    this._refreshGap(player);
    this._tryRecovery(player, d3, this.arcGap);

    this._writeDbg(player, d);
    void dFlat;
    return this.dbg;
  }

  _writeDbg(player, d) {
    const dbg = this.dbg;
    const pres = this.presence;
    dbg.state = pres.state;
    dbg.vel = +this.speed.toFixed(3);
    dbg.speed = +this.speed.toFixed(3);
    dbg.velX = +this.vel.x.toFixed(3); dbg.velY = +this.vel.y.toFixed(3); dbg.velZ = +this.vel.z.toFixed(3);
    dbg.accel = +(this._lastAccel || 0).toFixed(3);
    dbg.turnRate = +(this._lastTurnRate || 0).toFixed(3);
    dbg.ghost.x = +this.ghost.x.toFixed(3); dbg.ghost.y = +this.ghost.y.toFixed(3); dbg.ghost.z = +this.ghost.z.toFixed(3);
    dbg.primary.x = +this.primary.x.toFixed(3); dbg.primary.y = +this.primary.y.toFixed(3); dbg.primary.z = +this.primary.z.toFixed(3);
    dbg.secondary.x = +this.secondary.x.toFixed(3); dbg.secondary.y = +this.secondary.y.toFixed(3); dbg.secondary.z = +this.secondary.z.toFixed(3);
    dbg.accVec.x = +this._acc.x.toFixed(3); dbg.accVec.y = +this._acc.y.toFixed(3); dbg.accVec.z = +this._acc.z.toFixed(3);
    dbg.accVec.mag = +this._acc.mag.toFixed(3);
    dbg.sprint = this.sprintF;
    dbg.leadDist = +this.leadDist.toFixed(3);
    dbg.branchDist = Number.isFinite(this._branchDist) ? +this._branchDist.toFixed(3) : null;
    dbg.branchHold = +this._branchHold.toFixed(3);
    this._branchHold = 0;
    dbg.secMode = this._sec.mode;
    dbg.secRadius = +this._sec.radius.toFixed(3);
    dbg.return.count = this._return.count;
    dbg.return.reason = this._return.reason;
    dbg.return.active = pres.state === ST.RETURN;
    dbg.nodeId = this.cursor && this.cursor.node ? this.cursor.node.id : '';
    dbg.nextId = this.cursor && this.cursor.next ? this.cursor.next.id : null;
    dbg.t = this.cursor ? +this.cursor.t.toFixed(3) : 0;
    dbg.dPlayer = +Math.hypot(this.pos.x - player.pos.x, this.pos.z - player.pos.z).toFixed(3);
    dbg.dPlayer3 = +Math.hypot(this.pos.x - player.pos.x, this.pos.y - (player.feet + this.eyeHeight), this.pos.z - player.pos.z).toFixed(3);
    dbg.dir = this.dir;
    dbg.serial = this.serial;
    dbg.reseated = this.stats.regroups;
    dbg.seen = this._seen.seen;
    dbg.onScreen = this._seen.onScreen;
    dbg.angle = +(this._seen.angle * 180 / Math.PI).toFixed(2);
    dbg.arcGap = +this.arcGap.toFixed(3);
    dbg.orb.x = +this.pos.x.toFixed(3); dbg.orb.y = +this.pos.y.toFixed(3); dbg.orb.z = +this.pos.z.toFixed(3);
    if (this.debugDetail) {
      const tgt = cursorAheadDebug(this.cursor, this.dir);
      dbg.target.x = tgt.x; dbg.target.y = tgt.y; dbg.target.z = tgt.z;
    }
    const p = dbg.presence;
    p.state = pres.state;
    p.stateTime = +pres.stateTime.toFixed(3);
    p.seen = +pres.seenTime.toFixed(3);
    p.towards = +(pres.lookT || 0).toFixed(3);
    p.unnoticed = +pres.unseen.toFixed(3);
    p.flyDist = +pres.flyDist.toFixed(3);
    p.flyTraveled = +pres.flyTraveled.toFixed(3);
    p.segments = pres.segments;
    p.serial = this.serial;
    p.waitTime = +(pres.state !== ST.FLY ? pres.stateTime : 0).toFixed(2);
    p.reason = pres.reason;
    p.closeWait = +pres.closeWait.toFixed(2);
    p.maxCloseWait = +pres.maxCloseWait.toFixed(2);
    p.idleClose = +pres.idleClose.toFixed(2);
    p.blocked = this.stats.aborts;
    p.reversals = this.stats.flips;
    p.log = pres.log;
    void d;
  }

  /** 位置派生量（唯一来源 = 游标；外部只读） */
  get walkPath() {
    const player = this._playerRef;
    if (!player) return [];
    const key = this._walkKey(player);
    if (key !== this.walkPathKey) {
      this.walkPathKey = key;
      this.walkPathCache = buildWalkPath({
        start: { x: player.pos.x, y: player.feet + ORB_H, z: player.pos.z },
        cursor: this.cursor,
        dir: this.dir || 1,
        nextFn: nextNode,
        inRoom: this._inRoom(player),
        maxLen: 45,
        maxStep: 1.2,
      });
      this.stats.walkPathBuilds++;
    }
    return this.walkPathCache;
  }

  _walkKey(player) {
    const c = this.cursor;
    return Math.round(player.pos.x * 4) + ',' + Math.round(player.pos.z * 4) + ',' + Math.round(player.feet * 4)
      + '|' + (c && c.node ? c.node.id : '') + ':' + (c ? c.t.toFixed(3) : '0')
      + ':' + (c && c.next ? c.next.id : '') + '|' + this.dir;
  }

  /** Orb 每帧把 player 引用交给 core（walkPath 惰性构造要用） */
  bindPlayer(player) { this._playerRef = player; }

  snapshot() {
    const pres = this.presence;
    return {
      state: this.state,
      spawned: this.spawned,
      visible: this.visible,
      fade: +this.fade.toFixed(3),
      dir: this.dir,
      serial: this.serial,
      totalArc: +this.totalArc.toFixed(3),
      arcGap: +this.arcGap.toFixed(3),
      motion: {
        speed: +this.speed.toFixed(3),
        vel: { x: +this.vel.x.toFixed(3), y: +this.vel.y.toFixed(3), z: +this.vel.z.toFixed(3) },
        ghost: { x: +this.ghost.x.toFixed(3), y: +this.ghost.y.toFixed(3), z: +this.ghost.z.toFixed(3) },
        primaryTarget: { x: +this.primary.x.toFixed(3), y: +this.primary.y.toFixed(3), z: +this.primary.z.toFixed(3) },
        secondaryTarget: { x: +this.secondary.x.toFixed(3), y: +this.secondary.y.toFixed(3), z: +this.secondary.z.toFixed(3) },
        accel: { x: +this._acc.x.toFixed(3), y: +this._acc.y.toFixed(3), z: +this._acc.z.toFixed(3), mag: +this._acc.mag.toFixed(3) },
        sprint: { factor: +this.sprintF.toFixed(3), lead: +this.leadDist.toFixed(3), speed: +this._sprint.speed.toFixed(2), active: this.sprintF > 0.15,
          branchDist: Number.isFinite(this._branchDist) ? +this._branchDist.toFixed(3) : null,
          branchHold: +this._branchHold.toFixed(3) },
        secondary: {
          mode: this._sec.mode, cycle: +this._sec.cycle.toFixed(3), env: +this._sec.env.toFixed(3),
          radius: +this._sec.radius.toFixed(3),
          limits: { lat: this._sec.latMax, along: this._sec.alongMax, vert: this._sec.vertMax },
          wantedRadius: ORB_TUNE.secLateralWanted,
        },
        maxAccel: +this.stats.maxAccel.toFixed(2),
        snaps: this.stats.snaps,
        reseats: this.stats.reseats,
        maxTurnRate: +this.stats.maxTurnRate.toFixed(2),
        returns: this.stats.returns,
        returnArrived: this.stats.returnArrived,
        returnCount: pres.returnCount || 0,
        returnReason: pres.returnReason || '',
      },
      pos: { x: +this.pos.x.toFixed(3), y: +this.pos.y.toFixed(3), z: +this.pos.z.toFixed(3) },
      cursor: this.cursor && this.cursor.node ? {
        node: this.cursor.node.id,
        next: this.cursor.next ? this.cursor.next.id : null,
        t: +this.cursor.t.toFixed(3),
        skip: !!this.cursor.skip,
      } : null,
      presence: {
        state: pres.state, stateTime: +pres.stateTime.toFixed(3), seenTime: +pres.seenTime.toFixed(3),
        unseen: +pres.unseen.toFixed(3), flightCount: pres.flightCount,
        segments: pres.segments.map((s) => ({ ...s })),
        flyDist: +pres.flyDist.toFixed(3), flyTraveled: +pres.flyTraveled.toFixed(3),
        reason: pres.reason, holdT: +pres.holdT.toFixed(3), lookT: +pres.lookT.toFixed(3),
        patientLift: +pres.patientLift.toFixed(3), dim: +pres.dim.toFixed(3),
      },
      route: { points: this.route.points.length, length: +this.route.length.toFixed(2), key: this.routeKey },
      walkPath: this.walkPathCache.length,
      seen: { seen: this._seen.seen, onScreen: this._seen.onScreen, angle: +((this._seen.angle || 0) * 180 / Math.PI).toFixed(1) },
      stats: { ...this.stats },
    };
  }
}

/** 调试：游标前方 8m 的点（不分配游标副本的简化版，仅 debug 用） */
function cursorAheadDebug(cursor, dir) {
  if (!cursor || !cursor.node) return { x: 0, y: 0, z: 0 };
  const c = { node: cursor.node, next: cursor.next, skip: cursor.skip, nextSkip: cursor.nextSkip, t: cursor.t };
  advanceCursor(c, dir, 8, nextNode);
  const q = { x: 0, y: 0, z: 0 };
  cursorPointInto(q, c);
  return { x: +q.x.toFixed(2), y: +q.y.toFixed(2), z: +q.z.toFixed(2) };
}

// buildRoute 在 orbRoute.js；这里做模块级缓存复用（同一窗口只 build 一次）
const _routeCache = new Map();
function buildRouteCached(nodes) {
  const key = nodes.map((n) => n.cx + ',' + n.f).join(';');
  const hit = _routeCache.get(key);
  if (hit) {
    // LRU 简单上限
    _routeCache.delete(key);
    _routeCache.set(key, hit);
    return hit;
  }
  const r = buildRoute(nodes);
  _routeCache.set(key, r);
  if (_routeCache.size > 24) {
    const first = _routeCache.keys().next().value;
    _routeCache.delete(first);
  }
  return r;
}
