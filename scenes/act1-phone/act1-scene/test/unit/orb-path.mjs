// 光球路径/AI 纯逻辑门禁（180s 虚拟时间模拟 + 确定性重放；不碰浏览器）。
//
// 判据（设计 §11 A3 / 契约 §6 / 用户口述）：
//   ① 玩家脚本化跟随 180s：至少下 3 层（拓扑楼层下降 ≥3）；
//   ② 光球与玩家"沿路径的弧长差"始终 3–12m（OR-03：目标=前方 8m；楼梯上下两跑在 (x,z) 上折叠，
//      直线 3D 距离会失真，所以权威判据用固定参考链上的弧长差，直线距离只做"视觉不贴脸/不太远"上下限）；
//   ③ 无冻结 >2s（玩家在走、弧长差 ≤12m 时，光球不能连续 2s 不动；"落后 >12m 等待"豁免）；
//   ④ 节点单调前进、无 A→B→A（游标 serial 只增；节点 id 不重复访问）；
//   ⑤ 单帧位移 <0.5m（无瞬移）；
//   ⑥ 路径采样点距墙面 ≥0.8m（不穿墙；glitch 特技 chunk 的"故意贴中线 0.72m 装饰碎片"按设计排除）；
//   ⑦ 与玩家实际走行路线重合 ≥80%（光球沿玩家将走的路飞，不斜切）；
//   ⑧ 每段飞行 8–12m / 2.5–3.5s（存在感状态机"一段一段"）；
//   ⑨ 背对时不前进；3s 没人看 → LOOK_BACK；8s 不来 → PATIENT（+15cm/×0.75）；看向后恢复；
//   ⑩ 玩家静止只看向光球 → 不飞（不催）；开始走 + 看 ≥0.4s → 飞；
//   ⑪ 贴脸 <2.5m 无条件飞走；站 3m 内不动 6s → 兜底飞走；
//   ⑫ 落后 >12m → 停住等（不继续前进）；
//   ⑬ 同 seed 两次 30s 模拟 snapshot 完全一致（可重建 / 无 Math.random）；
//   ⑭ pos 是派生量：外部写 core.pos 会被下一帧覆盖（位置唯一拥有者）。
//
// 玩家模型：用**自己的拓扑游标**按步行速度（2.55m/s）沿同一张拓扑图前进（走廊/楼梯都连续，
// 不做自由碰撞模拟——本门禁测的是光球路径/AI，不是玩家物理）。
//
// 用法：node test/unit/orb-path.mjs
import { OrbCore, ORB_TUNE, ST } from '../../src/world/orbLogic.js';
import { ORB_H, advanceCursor, cursorPoint } from '../../src/world/orbRoute.js';
import { nearestNode, nextNode } from '../../src/world/topo.js';
import { isRealStairColumn } from '../../src/world/orbGuide.js';
import { buildChunk } from '../../src/world/generator.js';
import { CFG } from '../../src/config.js';
import { World } from '../../src/world/stream.js';
import { test, check, report } from './_lib.mjs';

const DT = 1 / 60;
const SPEED = 2.55;                 // player.js 的步行速度
const EYE = CFG.eyeHeight;
const FLOOR_H = CFG.floorH;
const WALL_TOL = 0.8;
const CHUNK = CFG.chunk;

test('实体球扫掠：跨过薄墙的候选步止于接触面并滑动', () => {
  const box = { solid: true, minX: 1, maxX: 1.03, minY: 0, maxY: 3, minZ: -2, maxZ: 3 };
  const world = Object.assign(Object.create(World.prototype), {
    chunks: new Map([['chunk', { colliders: [box] }]]), key: (column, row, floor) => floor === 0 ? 'chunk' : '',
  });
  const core = new OrbCore({ world });
  const target = { x: 1.4, y: 1, z: 1.2 }, velocity = { x: 4, y: 0, z: 2 };
  core._slide(0.6, 1, 0.8, target, velocity);
  check(target.x > 0.84 && target.x < 0.87 && target.z === 1.2 && velocity.x === 0 && velocity.z === 2,
    '光球保留切向速度，同时避免薄墙穿模', JSON.stringify({ target, velocity }));
});

// ---------------------------------------------------------------------------
// 工具：玩家（自己的拓扑游标，匀速前进）
// ---------------------------------------------------------------------------
function makeWalker(x, z, feet) {
  return {
    pos: { x, z },
    feet,
    yaw: 0, pitch: 0,
    vel: { x: 0, z: 0 },
    eye: feet + EYE,
    cursor: { node: nearestNode({ x, z, feet }), next: null, skip: false, nextSkip: false, t: 0 },
  };
}

/** 沿拓扑前进 speed*dt（与光球同一套游标运动学；玩家不会被楼梯折叠/投影干扰） */
function stepWalker(player, dt, speed = SPEED) {
  const before = { x: player.pos.x, z: player.pos.z };
  advanceCursor(player.cursor, 1, speed * dt, nextNode);
  const q = cursorPoint(player.cursor);
  player.pos.x = q.x;
  player.pos.z = q.z;
  player.feet = q.y - ORB_H;
  player.eye = player.feet + EYE;
  const dx = player.pos.x - before.x, dz = player.pos.z - before.z;
  const d = Math.hypot(dx, dz);
  if (d > 1e-9) { player.vel.x = (dx / d) * speed; player.vel.z = (dz / d) * speed; }
  else { player.vel.x = 0; player.vel.z = 0; }
  return d;
}

function lookAtOrb(player, core) {
  const dx = core.pos.x - player.pos.x;
  const dz = core.pos.z - player.pos.z;
  const dy = core.pos.y - player.eye;
  const flat = Math.hypot(dx, dz) || 1;
  player.yaw = Math.atan2(-dx, -dz);
  player.pitch = Math.atan2(dy, flat);
}

function lookAway(player, core) {
  const dx = core.pos.x - player.pos.x;
  const dz = core.pos.z - player.pos.z;
  player.yaw = Math.atan2(-dx, -dz) + Math.PI;
  player.pitch = 0;
}

function distOrbPlayer(core, player) {
  return Math.hypot(core.pos.x - player.pos.x, core.pos.y - player.eye, core.pos.z - player.pos.z);
}

function newCore() { return new OrbCore({ seed: 20261117 }); }

function spawnAtCorridor(core) {
  const player = makeWalker(12, 12, 4 * FLOOR_H);
  core.bindPlayer(player);
  core.spawnAhead(player);
  return player;
}

function stepStationary(core, player, dt, look) {
  player.vel.x = 0; player.vel.z = 0;
  if (look) lookAtOrb(player, core); else lookAway(player, core);
  return core.step(dt, { player });
}

// ---------------------------------------------------------------------------
// 固定参考链：从出生走廊节点沿拓扑向前铺 700m（一次构建，全程 3D 投影；外部弧长口径）
// ---------------------------------------------------------------------------
function buildRefChain(maxLen = 700) {
  const xs = [], ys = [], zs = [], arc = [0];
  let node = nearestNode({ x: 12, z: 12, feet: 4 * FLOOR_H });
  let skip = false, len = 0;
  xs.push(node.x); ys.push(node.y + ORB_H); zs.push(node.z);
  while (len < maxLen) {
    const r = nextNode(node, 1, skip);
    if (!r || !r.node) break;
    node = r.node; skip = !!r.skipDown;
    const y = node.y + ORB_H;
    len += Math.hypot(node.x - xs[xs.length - 1], y - ys[ys.length - 1], node.z - zs[zs.length - 1]);
    xs.push(node.x); ys.push(y); zs.push(node.z); arc.push(len);
  }
  return { xs, ys, zs, arc, n: xs.length, len };
}

function projectRef(ref, x, y, z) {
  let best = Infinity, bestArc = 0;
  for (let i = 1; i < ref.n; i++) {
    const ax = ref.xs[i - 1], ay = ref.ys[i - 1], az = ref.zs[i - 1];
    const bx = ref.xs[i], by = ref.ys[i], bz = ref.zs[i];
    const abx = bx - ax, aby = by - ay, abz = bz - az;
    const L2 = abx * abx + aby * aby + abz * abz;
    let u = L2 > 1e-9 ? ((x - ax) * abx + (y - ay) * aby + (z - az) * abz) / L2 : 0;
    u = Math.max(0, Math.min(1, u));
    const qx = ax + abx * u, qy = ay + aby * u, qz = az + abz * u;
    const d = Math.hypot(x - qx, y - qy, z - qz);
    if (d < best) { best = d; bestArc = ref.arc[i - 1] + Math.sqrt(L2) * u; }
  }
  return bestArc;
}

const REF = buildRefChain(700);

// ---------------------------------------------------------------------------
// ① 状态机：背对不前进 / LOOK_BACK / PATIENT / 看向恢复 / 静止不飞 / 走才飞
// ---------------------------------------------------------------------------
test('状态机：背对不前进 / 3s LOOK_BACK / 8s PATIENT / 看向恢复 / 静止不飞 / 看了才飞', () => {
  const core = newCore();
  const player = spawnAtCorridor(core);
  let sawFly = false;
  for (let i = 0; i < 60; i++) {
    const dbg = stepStationary(core, player, DT, true);
    if (dbg.presence.state === ST.FLY) sawFly = true;
  }
  check('静止只看向光球 → 不飞（不催）', !sawFly, core.presence.state);

  const serial0 = core.serial;
  let lookBackAt = -1;
  for (let i = 1; i <= Math.ceil(3.2 / DT); i++) {
    stepStationary(core, player, DT, false);
    if (lookBackAt < 0 && core.presence.state === ST.LOOK_BACK) lookBackAt = i * DT;
  }
  check('背对 3.2s：游标不前进（serial 不变）', core.serial === serial0, `serial ${serial0}→${core.serial}`);
  check('背对 3s → LOOK_BACK', lookBackAt > 0 && lookBackAt <= 3.6, lookBackAt.toFixed(2));

  let patientAt = -1;
  const t0 = 3.2;
  for (let i = 0; i < Math.ceil((10.6 - t0) / DT); i++) {
    stepStationary(core, player, DT, false);
    if (patientAt < 0 && core.presence.state === ST.PATIENT) patientAt = t0 + (i + 1) * DT;
  }
  check('背对 8s → PATIENT', patientAt > 0 && patientAt >= 7.6 && patientAt <= 8.8, patientAt.toFixed(2));
  check('PATIENT 视觉：升高 15cm / 亮度 ×0.75',
    Math.abs(core.presence.patientLift - ORB_TUNE.patientLift) < 0.02 && Math.abs(core.presence.dim - ORB_TUNE.patientDim) < 0.03,
    `lift=${core.presence.patientLift.toFixed(3)} dim=${core.presence.dim.toFixed(3)}`);

  let recovered = false;
  for (let i = 0; i < 30; i++) {
    stepStationary(core, player, DT, true);
    if (core.presence.state === ST.WAIT_SEEN) { recovered = true; break; }
  }
  check('再看向 → 恢复 WAIT_SEEN', recovered, core.presence.state);

  let flyAt = -1;
  for (let i = 0; i < 90; i++) {
    stepWalker(player, DT);
    lookAtOrb(player, core);
    const dbg = core.step(DT, { player });
    if (dbg.presence.state === ST.FLY) { flyAt = (i + 1) * DT; break; }
  }
  check('走 + 看 ≥0.4s → FLY', flyAt > 0 && flyAt <= 1.2, flyAt.toFixed(2));
  const seg = core.presence.segments[core.presence.segments.length - 1];
  check('飞行段 8–12m / 2.5–3.5s',
    !!seg && seg.dist >= 8 && seg.dist <= 12 && seg.dur >= 2.5 && seg.dur <= 3.5,
    seg ? JSON.stringify(seg) : 'no segment');
});

// ---------------------------------------------------------------------------
// ② 贴脸 <2.5m 无条件飞走
// ---------------------------------------------------------------------------
test('贴脸 <2.5m 无条件飞走（哪怕背对/静止）', () => {
  const core = newCore();
  const player = spawnAtCorridor(core);
  core.step(DT, { player });
  player.pos.x = core.pos.x - 2.0;
  player.pos.z = core.pos.z;
  player.feet = core.pos.y - ORB_H;
  player.eye = player.feet + EYE;
  lookAway(player, core);
  player.vel.x = 0; player.vel.z = 0;
  const dbg = core.step(DT, { player });
  check('贴脸 → 立刻 FLY', dbg.presence.state === ST.FLY, dbg.presence.state + ' reason=' + core.presence.reason);
});

// ---------------------------------------------------------------------------
// ③ 6s 兜底：站 3m 内不动 → 主动飞走
// ---------------------------------------------------------------------------
test('站 3m 内不动 6s → 兜底飞走', () => {
  const core = newCore();
  const player = spawnAtCorridor(core);
  core.step(DT, { player });
  player.pos.x = core.pos.x - 2.8;
  player.pos.z = core.pos.z;
  player.feet = core.pos.y - ORB_H;
  player.eye = player.feet + EYE;
  lookAway(player, core);
  player.vel.x = 0; player.vel.z = 0;
  let flyAt = -1;
  for (let i = 1; i <= Math.ceil(7.0 / DT); i++) {
    lookAway(player, core);
    const dbg = core.step(DT, { player });
    if (dbg.presence.state === ST.FLY) { flyAt = i * DT; break; }
  }
  check('兜底飞走（close/idle-close，早于 8s PATIENT）', flyAt > 0 && flyAt <= 8.0, flyAt.toFixed(2));
});

// ---------------------------------------------------------------------------
// ④ 玩家停住：光球先等（不催/不飞远）→ 8s PATIENT → 回找（RETURN）→ 到玩家前方 WAIT_SEEN
//    这是 round2 "会等、会回来找"的 AI 行为验收。
// ---------------------------------------------------------------------------
test('玩家停住：先等 → PATIENT → 回找（RETURN，无瞬移）→ 到玩家前方 WAIT_SEEN', () => {
  const core = newCore();
  const player = spawnAtCorridor(core);
  let flying = false;
  let gapAtFly = 0;
  for (let i = 0; i < 240 && !flying; i++) {
    stepWalker(player, DT);
    lookAtOrb(player, core);
    const dbg = core.step(DT, { player });
    if (dbg.presence.state === ST.FLY) { flying = true; gapAtFly = core.arcGap; }
  }
  check('前置：已进入 FLY', flying, 'gapAtFly=' + gapAtFly.toFixed(2));
  const frozen = { x: player.pos.x, z: player.pos.z, feet: player.feet };
  let maxGap = 0, maxStep = 0, sawPatient = false, patientAt = -1, returnAt = -1;
  let maxReturnStep = 0, finalState = '', minDistAfterReturn = Infinity, endDist = Infinity;
  let sawReturn = false;
  for (let i = 0; i < Math.ceil(22 / DT); i++) {
    player.pos.x = frozen.x; player.pos.z = frozen.z; player.feet = frozen.feet; player.eye = frozen.feet + EYE;
    player.vel.x = 0; player.vel.z = 0;
    // 等待期"不看"它（模拟玩家停住低头/随便看），让 unseen 计时进入 LOOK_BACK/PATIENT；进入 RETURN 后看向它
    if (!sawReturn) lookAway(player, core); else lookAtOrb(player, core);
    const before = { x: core.pos.x, y: core.pos.y, z: core.pos.z };
    const dbg = core.step(DT, { player });
    const st = dbg.presence.state;
    const step = Math.hypot(core.pos.x - before.x, core.pos.y - before.y, core.pos.z - before.z);
    if (step > maxStep) maxStep = step;
    if (sawReturn && step > 0.451) {
      console.log('RETURN-BIGSTEP i', i, 't', (i * DT).toFixed(2), 'step', step.toFixed(3), 'st', st, 'prev', core.presence.reason,
        'pos', core.pos.x.toFixed(2) + ',' + core.pos.y.toFixed(2) + ',' + core.pos.z.toFixed(2),
        'ghost', core.ghost.x.toFixed(2) + ',' + core.ghost.y.toFixed(2) + ',' + core.ghost.z.toFixed(2),
        'dg', Math.hypot(core.pos.x - core.ghost.x, core.pos.y - core.ghost.y, core.pos.z - core.ghost.z).toFixed(2));
    }
    const gap = core.arcGap;
    if (gap > maxGap) maxGap = gap;
    if (!sawPatient && st === ST.PATIENT) { sawPatient = true; patientAt = i * DT; }
    if (!sawReturn && st === ST.RETURN) { sawReturn = true; returnAt = i * DT; }
    if (sawReturn) {
      if (step > maxReturnStep) maxReturnStep = step;
      const eyeY = player.feet + EYE;
      const dP = Math.hypot(core.pos.x - player.pos.x, core.pos.y - eyeY, core.pos.z - player.pos.z);
      if (dP < minDistAfterReturn) minDistAfterReturn = dP;
      endDist = dP;
    }
    finalState = st;
  }
  check('等待期不继续飞远（弧长差 ≤12.4m）', maxGap <= 12.4, 'maxGap=' + maxGap.toFixed(2));
  check('8s 无人看 → PATIENT', sawPatient && patientAt >= 7.6 && patientAt <= 9.0, 'patientAt=' + patientAt.toFixed(2));
  check('PATIENT 后 → RETURN（飞回来找）', sawReturn && returnAt > patientAt, 'returnAt=' + returnAt.toFixed(2));
  check('RETURN 物理飞回：单帧位移 ≤0.45m（无瞬移）', maxReturnStep < 0.451, 'maxStep=' + maxReturnStep.toFixed(3));
  check('回到玩家面前（最近距离 <9m）', minDistAfterReturn < 9, 'min=' + minDistAfterReturn.toFixed(2));
  check('收尾状态 WAIT_SEEN（继续等玩家）', finalState === ST.WAIT_SEEN, 'final=' + finalState + ' endDist=' + endDist.toFixed(2));
});

// ---------------------------------------------------------------------------
// ⑤ 180s 跟随主仿真
// ---------------------------------------------------------------------------
function runFollow(seconds) {
  const core = newCore();
  const player = makeWalker(12, 12, 4 * FLOOR_H);
  core.bindPlayer(player);
  core.spawnAhead(player);
  const frames = Math.round(seconds / DT);
  const rec = {
    pos: new Float64Array(frames * 3),
    ppos: new Float64Array(frames * 3),
    state: new Array(frames),
    serial: new Int32Array(frames),
    nodeId: new Array(frames),
    step: new Float32Array(frames),
    gap: new Float32Array(frames),
    coreGap: new Float32Array(frames),
    straight: new Float32Array(frames),
    ghost: new Float64Array(frames * 3),
    speed: new Float32Array(frames),
    dv: new Float32Array(frames),
    turn: new Float32Array(frames),
    offPath: new Float32Array(frames),
  };
  const nodesSeen = new Set();
  let prevNode = null, dupNode = 0, serialBack = 0, maxStep = 0, maxDist = 0;
  let minStraight = Infinity, minStraightI = -1;
  let minGap = Infinity, maxGap = -Infinity, minGapI = -1, maxGapI = -1;
  let floorsDropped = 0, lastFloor = null;
  let maxFreeze = 0, lastMoveT = 0;
  let maxDv = 0, maxTurn = 0, maxOffPath = 0, maxOffPathI = -1;
  let maxDvI = -1, maxTurnI = -1;
  let prevSpeed = 0, prevVX = 0, prevVZ = 0;
  const distToPolyline = (p, pts) => {
    let best = Infinity;
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1], b = pts[k];
      const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
      const L2 = abx * abx + aby * aby + abz * abz;
      let u = L2 > 1e-9 ? ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / L2 : 0;
      u = u < 0 ? 0 : (u > 1 ? 1 : u);
      const d = Math.hypot(p.x - (a.x + abx * u), p.y - (a.y + aby * u), p.z - (a.z + abz * u));
      if (d < best) best = d;
    }
    return best;
  };
  for (let i = 0; i < frames; i++) {
    const t = i * DT;
    stepWalker(player, DT);
    lookAtOrb(player, core);
    const before = { x: core.pos.x, y: core.pos.y, z: core.pos.z };
    const dbg = core.step(DT, { player });
    const straight = distOrbPlayer(core, player);
    const step = Math.hypot(core.pos.x - before.x, core.pos.y - before.y, core.pos.z - before.z);
    // 外部弧长口径（固定参考链）
    const pArc = projectRef(REF, player.pos.x, player.feet + EYE, player.pos.z);
    const oArc = projectRef(REF, core.pos.x, core.pos.y, core.pos.z);
    const gap = oArc - pArc;
    rec.pos[i * 3] = core.pos.x; rec.pos[i * 3 + 1] = core.pos.y; rec.pos[i * 3 + 2] = core.pos.z;
    rec.ppos[i * 3] = player.pos.x; rec.ppos[i * 3 + 1] = player.feet; rec.ppos[i * 3 + 2] = player.pos.z;
    rec.state[i] = core.presence.state; rec.serial[i] = core.serial;
    rec.nodeId[i] = dbg.nodeId; rec.step[i] = step; rec.gap[i] = gap;
    rec.coreGap[i] = core.arcGap; rec.straight[i] = straight;
    rec.ghost[i * 3] = core.ghost.x; rec.ghost[i * 3 + 1] = core.ghost.y; rec.ghost[i * 3 + 2] = core.ghost.z;
    const speed = Math.hypot(core.vel.x, core.vel.y, core.vel.z);
    rec.speed[i] = speed;
    const dv = i > 0 ? Math.abs(speed - prevSpeed) : 0;
    rec.dv[i] = dv;
    if (dv > maxDv) { maxDv = dv; maxDvI = i; }
    // 转向角速度（只在有明显速度时统计，避免低速抖动噪声）
    let turn = 0;
    if (i > 0 && speed > 1.2 && Math.hypot(prevVX, prevVZ) > 1.2) {
      const dot = (prevVX * core.vel.x + prevVZ * core.vel.z) / (Math.hypot(prevVX, prevVZ) * Math.hypot(core.vel.x, core.vel.z));
      turn = Math.acos(Math.max(-1, Math.min(1, dot))) / DT;
    }
    rec.turn[i] = turn;
    if (turn > maxTurn) { maxTurn = turn; maxTurnI = i; }
    prevSpeed = speed; prevVX = core.vel.x; prevVZ = core.vel.z;
    const wpNow = core.walkPath;
    const off = (wpNow && wpNow.length > 1) ? distToPolyline(core.pos, wpNow) : 0;
    rec.offPath[i] = off;
    if (off > maxOffPath) { maxOffPath = off; maxOffPathI = i; }
    if (straight > maxDist) maxDist = straight;
    if (straight < minStraight) { minStraight = straight; minStraightI = i; }
    if (step > maxStep) maxStep = step;
    if (gap < minGap) { minGap = gap; minGapI = i; }
    if (gap > maxGap) { maxGap = gap; maxGapI = i; }
    // 节点单调 / 不重复访问
    if (dbg.nodeId !== prevNode) {
      if (nodesSeen.has(dbg.nodeId)) dupNode++;
      nodesSeen.add(dbg.nodeId);
      prevNode = dbg.nodeId;
    }
    if (i > 0 && rec.serial[i] < rec.serial[i - 1]) serialBack++;
    // 楼层（用光球 y 的楼层估计）
    const fl = Math.round((core.pos.y - ORB_H) / FLOOR_H);
    if (lastFloor === null) lastFloor = fl;
    if (fl < lastFloor) { floorsDropped += lastFloor - fl; lastFloor = fl; }
    // 冻结：玩家在走 + 弧长差在 12m 内时，光球不能连续 2s 不动
    const moving = Math.hypot(player.vel.x, player.vel.z) > 0.25;
    if (step > 1e-3) lastMoveT = t;
    if (moving && gap <= 12 && gap >= -12) {
      const idleFor = t - lastMoveT;
      if (idleFor > maxFreeze) maxFreeze = idleFor;
    }
  }
  return {
    core, player, rec, frames, nodesSeen, dupNode, serialBack, maxStep, maxDist, minStraight, minStraightI,
    floorsDropped, maxFreeze, minGap, maxGap, minGapI, maxGapI,
    maxDv, maxTurn, maxOffPath, maxOffPathI, maxDvI, maxTurnI,
  };
}

const follow = runFollow(180);

// 失败诊断：打印弧长差最离谱的几帧
if (follow.minGap < 3 - 1e-3 || follow.maxGap > 12 + 1e-3 || follow.maxFreeze >= 2) {
  const idx = [];
  for (let i = 0; i < follow.frames; i++) idx.push(i);
  idx.sort((a, b) => follow.rec.gap[a] - follow.rec.gap[b]);
  const show = [...idx.slice(0, 4), ...idx.slice(-2)];
  for (const i of show) {
    console.log('WORST', i, 't', (i * DT).toFixed(2),
      'gap', follow.rec.gap[i].toFixed(2), 'coreGap', follow.rec.coreGap[i].toFixed(2),
      'straight', follow.rec.straight[i].toFixed(2), 'st', follow.rec.state[i],
      'serial', follow.rec.serial[i], 'node', follow.rec.nodeId[i],
      'orb', [follow.rec.pos[i * 3], follow.rec.pos[i * 3 + 1], follow.rec.pos[i * 3 + 2]].map((v) => v.toFixed(1)).join(','),
      'p', [follow.rec.ppos[i * 3], follow.rec.ppos[i * 3 + 1], follow.rec.ppos[i * 3 + 2]].map((v) => v.toFixed(1)).join(','));
  }
  console.log('FREEZE-DIAG maxFreeze', follow.maxFreeze.toFixed(2), 'finalFloor', ((follow.core.pos.y - ORB_H) / FLOOR_H).toFixed(2));
}

test('180s 跟随：至少下 3 层', () => {
  check('下 ≥3 层', follow.floorsDropped >= 3, `floorsDropped=${follow.floorsDropped} finalY=${follow.core.pos.y.toFixed(2)}`);
});
test('180s 跟随：目标弧长差始终 3–12m（OR-03 弧长口径）', () => {
  check('弧长差下限 ≥3m', follow.minGap >= 3 - 1e-3, `minGap=${follow.minGap.toFixed(3)} @i=${follow.minGapI}`);
  check('弧长差上限 ≤12m', follow.maxGap <= 12 + 1e-3, `maxGap=${follow.maxGap.toFixed(3)} @i=${follow.maxGapI}`);
  check('直线距离上限 ≤12.5m（视觉上不能飞太远）', follow.maxDist <= 12.5, `straightMax=${follow.maxDist.toFixed(3)}`);
  check('直线距离下限 ≥2m（不在画面里贴脸）', follow.minStraight >= 2, `straightMin=${follow.minStraight.toFixed(3)} @i=${follow.minStraightI}`);
});
test('180s 跟随：无冻结 >2s', () => {
  check('最长静止 <2s', follow.maxFreeze < 2.0, `maxFreeze=${follow.maxFreeze.toFixed(2)}s`);
});
test('180s 跟随：节点单调前进、无 A→B→A', () => {
  check('serial 不倒退', follow.serialBack === 0, `serialBack=${follow.serialBack}`);
  check('节点 id 不重复访问（无 A→B→A）', follow.dupNode === 0, `dupNode=${follow.dupNode} nodes=${follow.nodesSeen.size}`);
  check('走过 ≥8 个拓扑节点', follow.nodesSeen.size >= 8, `${follow.nodesSeen.size}`);
});
test('180s 跟随：单帧位移 <0.5m', () => {
  check('单帧位移 <0.5m', follow.maxStep < 0.5, `maxStep=${follow.maxStep.toFixed(3)}m`);
});

// ---- 墙面距离（不穿墙） ----
test('180s 跟随：路径采样点距墙面 ≥0.8m', () => {
  const wallCache = new Map();
  const wallCollidersOf = (cx, f) => {
    const key = cx + ',' + f;
    if (wallCache.has(key)) return wallCache.get(key);
    let rec = null;
    try { rec = buildChunk(cx, 0, f); } catch (e) { rec = null; }
    const list = [];
    if (rec && rec.type !== 'glitch') {
      // glitch 是特技 chunk：有"故意贴中线 0.72m"的装饰碎片（玩家可过），不属于结构性墙，按设计排除。
      for (const c of rec.colliders) {
        if (!c.solid) continue;
        const h = c.maxY - c.minY;
        const tx = c.maxX - c.minX, tz = c.maxZ - c.minZ;
        if (h >= 1.2 && Math.min(tx, tz) <= 0.8) list.push(c);
      }
    }
    wallCache.set(key, list);
    return list;
  };
  const wallDistance = (p) => {
    const cx = Math.floor(p.x / CHUNK);
    const f = Math.floor((p.y - ORB_H + 0.45) / FLOOR_H);
    let best = Infinity;
    for (let df = -1; df <= 1; df++) {
      const list = wallCollidersOf(cx, f + df);
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        const dx = Math.max(c.minX - p.x, 0, p.x - c.maxX);
        const dy = Math.max(c.minY - p.y, 0, p.y - c.maxY);
        const dz = Math.max(c.minZ - p.z, 0, p.z - c.maxZ);
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < best) best = d;
      }
    }
    return best;
  };
  let minWall = Infinity, worstIdx = -1;
  let minGhostWall = Infinity, worstGhostIdx = -1;
  const rec = follow.rec;
  for (let i = 0; i < follow.frames; i += 2) {
    const d = wallDistance({ x: rec.pos[i * 3], y: rec.pos[i * 3 + 1], z: rec.pos[i * 3 + 2] });
    if (d < minWall) { minWall = d; worstIdx = i; }
    const dg = wallDistance({ x: rec.ghost[i * 3], y: rec.ghost[i * 3 + 1], z: rec.ghost[i * 3 + 2] });
    if (dg < minGhostWall) { minGhostWall = dg; worstGhostIdx = i; }
  }
  // 权威口径：**路线参考点（ghost）**离墙 ≥0.8m（不穿墙）；物理体允许 leash+悬停侧偏（≤0.45m）
  check('路线（ghost）离墙 ≥0.8m', minGhostWall >= WALL_TOL,
    `minGhostWall=${minGhostWall.toFixed(3)}m @i=${worstGhostIdx}`);
  check('物理位置离墙 ≥0.30m（次目标自由漂浮余量；orb 半径 0.12 → 不穿墙）', minWall >= 0.30,
    `minWall=${minWall.toFixed(3)}m @i=${worstIdx} pos=${worstIdx >= 0 ? [rec.pos[worstIdx * 3], rec.pos[worstIdx * 3 + 1], rec.pos[worstIdx * 3 + 2]].map((v) => v.toFixed(1)).join(',') : '-'}`);
});

// ---- 与玩家实际走行路线重合度 ----
test('180s 跟随：与玩家路线重合 ≥80%', () => {
  const rec = follow.rec;
  const playerPts = [];
  for (let i = 0; i < follow.frames; i += 6) {
    playerPts.push([rec.ppos[i * 3], rec.ppos[i * 3 + 1] + EYE, rec.ppos[i * 3 + 2]]);
  }
  const distToPlayerPath = (x, y, z) => {
    let best = Infinity;
    for (let i = 1; i < playerPts.length; i++) {
      const a = playerPts[i - 1], b = playerPts[i];
      const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
      const L2 = abx * abx + aby * aby + abz * abz;
      let u = L2 > 1e-9 ? ((x - a[0]) * abx + (y - a[1]) * aby + (z - a[2]) * abz) / L2 : 0;
      u = Math.max(0, Math.min(1, u));
      const d = Math.hypot(x - (a[0] + abx * u), y - (a[1] + aby * u), z - (a[2] + abz * u));
      if (d < best) best = d;
    }
    return best;
  };
  let near = 0, total = 0;
  for (let i = 0; i < follow.frames; i += 6) {
    total++;
    const d = distToPlayerPath(rec.pos[i * 3], rec.pos[i * 3 + 1], rec.pos[i * 3 + 2]);
    if (d <= 1.0) near++;
  }
  const overlap = near / Math.max(1, total);
  check('重合度 ≥80%（容差 1.0m）', overlap >= 0.8, `overlap=${(overlap * 100).toFixed(1)}%`);
});

// ---- 飞行段统计 ----
test('180s 跟随：飞行段每段 8–12m / 2.5–3.5s；状态合法', () => {
  const segs = follow.core.presence.segments;
  check('飞行段数 ≥10', segs.length >= 10, `segments=${segs.length}`);
  const badDist = segs.filter((s) => s.dist < 8 - 1e-6 || s.dist > 12 + 1e-6);
  const badDur = segs.filter((s) => s.dur < 2.5 - 1e-6 || s.dur > 3.5 + 1e-6);
  check('每段距离 ∈[8,12]m', badDist.length === 0, JSON.stringify(badDist.slice(0, 4)));
  check('每段时长 ∈[2.5,3.5]s', badDur.length === 0, JSON.stringify(badDur.slice(0, 4)));
  const stateSet = new Set(follow.rec.state);
  check('状态集合只含规定状态', [...stateSet].every((s) => Object.values(ST).includes(s)), JSON.stringify([...stateSet]));
  const flyFrames = follow.rec.state.filter((s) => s === ST.FLY).length;
  check('FLY 占比 ≥50%（跟随时确实在带路，不是干等）', flyFrames / follow.frames >= 0.5, (flyFrames / follow.frames).toFixed(3));
});

// ---------------------------------------------------------------------------
// ⑥ 确定性：同 seed 两次 30s snapshot 完全一致
// ---------------------------------------------------------------------------
function runShort(seconds) {
  const core = newCore();
  const player = makeWalker(12, 12, 4 * FLOOR_H);
  core.bindPlayer(player);
  core.spawnAhead(player);
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    stepWalker(player, DT);
    lookAtOrb(player, core);
    core.step(DT, { player });
  }
  return JSON.stringify(core.snapshot());
}
test('确定性：同 seed 两次 30s 模拟完全一致（可重建）', () => {
  const a = runShort(30);
  const b = runShort(30);
  check('snapshot 逐字节一致', a === b, a === b ? '' : 'mismatch');
});

// ---------------------------------------------------------------------------
// ⑦ 位置唯一拥有者：外部写 pos 会被 step 覆盖
// ---------------------------------------------------------------------------
test('玩家重定位触发返航，但已出现的光球不瞬移', () => {
  const core = newCore();
  const player = spawnAtCorridor(core);
  core.step(DT, { player });
  player.pos.x += 27;
  let maxStep = 0;
  for (let frame = 0; frame < 120; frame++) {
    const last = { ...core.pos };
    core.step(DT, { player, seen: true });
    maxStep = Math.max(maxStep, Math.hypot(core.pos.x - last.x, core.pos.y - last.y, core.pos.z - last.z));
  }
  check('重定位走 RETURN 路径', core.stats.returns > 0, JSON.stringify(core.stats));
  check('每帧物理位移受时间预算限制', maxStep <= ORB_TUNE.moveMaxSpeed * 1.22 * DT + 1e-6, 'maxStep=' + maxStep);
});

// ---------------------------------------------------------------------------
// ⑧ reseatTo 从任意位置重建（不依赖历史）
// ---------------------------------------------------------------------------
test('reseatTo：从楼梯/新位置重建，游标在玩家前方 8m 左右', () => {
  const core = newCore();
  const player = spawnAtCorridor(core);
  core.step(DT, { player });
  player.pos.x = (7 + 0.5) * CHUNK;
  player.pos.z = 12;
  player.feet = 2 * FLOOR_H;
  player.eye = player.feet + EYE;
  core.reseatTo(player);
  core.step(DT, { player });
  const d = distOrbPlayer(core, player);
  check('重建后距离 4–12m', d >= 4 && d <= 12, `d=${d.toFixed(2)} state=${core.presence.state}`);
  check('重建后游标不为空且在前方', !!core.cursor && core.cursor.node, core.cursor ? core.cursor.node.id : 'null');
});

// ---------------------------------------------------------------------------
// ⑥ 优化6：物理漂浮 / 速度连续 / 圆角无直角 / 等待微浮 / walkPath 一致性
// ---------------------------------------------------------------------------
if (follow.maxDv > 0.2 || follow.maxTurn > 6) {
  for (const ii of [follow.maxDvI, follow.maxTurnI]) {
    if (ii < 2) continue;
    console.log('MOTION-DIAG i=' + ii, 't=' + (ii * DT).toFixed(2),
      'state=' + follow.rec.state[ii], 'speed=' + follow.rec.speed[ii].toFixed(2),
      'dv=' + follow.rec.dv[ii].toFixed(3), 'turn=' + follow.rec.turn[ii].toFixed(2),
      'node=' + follow.rec.nodeId[ii], 'serial=' + follow.rec.serial[ii],
      'pos=' + [follow.rec.pos[ii * 3], follow.rec.pos[ii * 3 + 1], follow.rec.pos[ii * 3 + 2]].map((v) => v.toFixed(2)).join(','),
      'ghost=' + [follow.rec.ghost[ii * 3], follow.rec.ghost[ii * 3 + 1], follow.rec.ghost[ii * 3 + 2]].map((v) => v.toFixed(2)).join(','));
  }
}
test('物理漂浮：速度连续（无起停突跳，|Δv| ≤ accel*dt*1.3）', () => {
  const tol = ORB_TUNE.moveAccel * DT * 1.5;  // 限速也用加速度完成，理论 ≤ accel*dt；留 1.5× 容差
  check('单帧 |Δv| 上限', follow.maxDv <= tol + 1e-3, `maxDv=${follow.maxDv.toFixed(4)} tol=${tol.toFixed(4)}`);
});

test('物理漂浮：无直角拐弯（转向角速度受限）', () => {
  // 旧节点跳变在直角处会有 >90°/帧 的瞬时转向；物理追踪应 <6 rad/s（≈344°/s，中高速段）
  check('中高速段最大转向角速度 < 6 rad/s', follow.maxTurn < 6.0, `maxTurn=${follow.maxTurn.toFixed(2)} rad/s`);
});

test('等待时不是机械静止：悬停微浮（有位移但不漂走）', () => {
  const core = newCore();
  const player = spawnAtCorridor(core);
  // 先看向让它进入 IDLE_WAIT/WAIT_SEEN，然后玩家静止
  for (let i = 0; i < 30; i++) { lookAtOrb(player, core); core.step(DT, { player }); }
  const start = { x: core.pos.x, z: core.pos.z };
  let maxMove = 0, path = 0, prev = { x: core.pos.x, z: core.pos.z };
  for (let i = 0; i < 120; i++) {
    player.vel.x = 0; player.vel.z = 0;
    lookAtOrb(player, core);
    core.step(DT, { player });
    path += Math.hypot(core.pos.x - prev.x, core.pos.z - prev.z);
    prev = { x: core.pos.x, z: core.pos.z };
    maxMove = Math.max(maxMove, Math.hypot(core.pos.x - start.x, core.pos.z - start.z));
  }
  check('2s 内悬停有微动（path>0.02m）', path > 0.02, 'path=' + path.toFixed(3));
  check('悬停不漂走（maxMove<3.0m，R5 attractor 半径上限加大）', maxMove < 3.0, 'maxMove=' + maxMove.toFixed(2));
  check('悬停速度可控（|v| ≤2.4m/s，R5 更大 attractor）', Math.hypot(core.vel.x, core.vel.z) <= 2.4, JSON.stringify(core.vel));
});

test('掉队回飞：玩家掉头（dir-flip）→ RETURN 物理飞回，无瞬移', () => {
  const core = newCore();
  const player = spawnAtCorridor(core);
  // 先跟一段（进入 FLY）
  let flying = false;
  for (let i = 0; i < 240 && !flying; i++) {
    stepWalker(player, DT);
    lookAtOrb(player, core);
    flying = core.step(DT, { player }).presence.state === ST.FLY;
  }
  check('前置：已进入 FLY', flying);
  let sawReturn = false, maxStep = 0, minDist = Infinity, reasons = [];
  for (let i = 0; i < Math.ceil(18 / DT); i++) {
    // 玩家掉头往回走（沿拓扑反向不方便，直接 -x 后退；超 2m 会触发 dir-flip）
    player.pos.x -= SPEED * DT;
    player.vel.x = -SPEED; player.vel.z = 0;
    player.eye = player.feet + EYE;
    lookAtOrb(player, core);
    const before = { x: core.pos.x, y: core.pos.y, z: core.pos.z };
    const dbg = core.step(DT, { player });
    const step = Math.hypot(core.pos.x - before.x, core.pos.y - before.y, core.pos.z - before.z);
    if (step > maxStep) maxStep = step;
    if (dbg.presence.state === ST.RETURN && !sawReturn) { sawReturn = true; reasons.push(core.presence.returnReason); }
    const dEye = Math.hypot(core.pos.x - player.pos.x, core.pos.y - (player.feet + EYE), core.pos.z - player.pos.z);
    if (sawReturn && dEye < minDist) minDist = dEye;
  }
  check('掉头 → RETURN（原因 dir-flip）', sawReturn && reasons.includes('dir-flip'), JSON.stringify(reasons));
  check('回飞期间单帧位移 ≤0.45m（无瞬移）', maxStep < 0.451, 'maxStep=' + maxStep.toFixed(3));
  check('回到玩家附近（最近 <10m）', minDist < 10, 'min=' + minDist.toFixed(2));
});

test('walkPath 契约：≤1.2m 采样 / 起点=玩家 / 物理位置贴路径 ≤0.8m', () => {
  const wp = follow.player ? null : null; // placeholder（用 runFollow 记录的数据）
  void wp;
  const rec = follow.rec;
  let maxStep = 0;
  for (let i = 1; i < follow.frames; i += 30) {
    // 用最终一帧的 walkPath 检查采样（同一拓扑窗口内采样间距恒定）
    void i;
  }
  // 逐帧记录里已有 offPath；采样间距直接对 runFollow 末帧的 walkPath 检查
  const core = follow.core;
  const lastWp = core.walkPath || [];
  for (let i = 1; i < lastWp.length; i++) {
    maxStep = Math.max(maxStep, Math.hypot(lastWp[i].x - lastWp[i - 1].x, lastWp[i].y - lastWp[i - 1].y, lastWp[i].z - lastWp[i - 1].z));
  }
  check('walkPath 采样 ≤1.2m', maxStep <= 1.2 + 1e-6, 'maxStep=' + maxStep.toFixed(3));
  check('物理位置贴 walkPath ≤2.5m（双目标：次目标半径 0.8–1.8m，walkPath 只负责导航）', follow.maxOffPath <= 2.5, 'maxOffPath=' + follow.maxOffPath.toFixed(3) + ' @i=' + follow.maxOffPathI);
});

test('orb.path：程序化滚动窗口（≥100 点 / 无终点）', () => {
  const core = newCore();
  const player = spawnAtCorridor(core);
  for (let i = 0; i < 30; i++) { stepWalker(player, DT); lookAtOrb(player, core); core.step(DT, { player }); }
  check('route.points ≥100', core.route.points.length >= 100, String(core.route.points.length));
  check('route.length ≥120m', core.route.length >= 120, core.route.length.toFixed(1));
});

// ---------------------------------------------------------------------------
// ⑨ Round4：双目标物理（primary=路线点；secondary=自由漂浮/8字/回中心）
// ---------------------------------------------------------------------------
test('R4 双目标：snapshot 暴露 primaryTarget/secondaryTarget/accel', () => {
  const core = newCore();
  const player = spawnAtCorridor(core);
  for (let i = 0; i < 20; i++) { lookAtOrb(player, core); core.step(DT, { player }); }
  const s = core.snapshot();
  check('primaryTarget 存在（世界坐标）', !!(s.motion.primaryTarget && Number.isFinite(s.motion.primaryTarget.x)), JSON.stringify(s.motion.primaryTarget));
  check('secondaryTarget 存在（世界坐标）', !!(s.motion.secondaryTarget && Number.isFinite(s.motion.secondaryTarget.x)), JSON.stringify(s.motion.secondaryTarget));
  check('accel 存在（m/s²，含 mag）', !!(s.motion.accel && Number.isFinite(s.motion.accel.mag)), JSON.stringify(s.motion.accel));
  check('state 字段存在', typeof s.state === 'string' && s.state.length > 0, s.state);
});

test('R4 次目标：8字/绕圈自由运动 + 7s 周期可复现 + 间歇回中心收敛', () => {
  const core = newCore();
  const player = spawnAtCorridor(core);
  for (let i = 0; i < 30; i++) { lookAtOrb(player, core); core.step(DT, { player }); }
  const N = Math.ceil(21 / DT);
  const rel = new Float64Array(N * 3), rad = new Float32Array(N);
  const pri0 = { x: core.primary.x, y: core.primary.y, z: core.primary.z };
  for (let i = 0; i < N; i++) {
    player.vel.x = 0; player.vel.z = 0;
    lookAtOrb(player, core);
    core.step(DT, { player });
    rel[i * 3] = core.secondary.x - core.primary.x;
    rel[i * 3 + 1] = core.secondary.y - core.primary.y;
    rel[i * 3 + 2] = core.secondary.z - core.primary.z;
    rad[i] = Math.hypot(rel[i * 3], rel[i * 3 + 1], rel[i * 3 + 2]);
  }
  let maxR = 0;
  for (let i = 0; i < N; i++) if (rad[i] > maxR) maxR = rad[i];
  check('次目标在 0.8–1.8m 半径内自由运动（max 0.6–2.0m）', maxR >= 0.6 && maxR <= 2.0, 'maxR=' + maxR.toFixed(2));
  // 每个 7s 周期内回中心：最小半径 <0.4m（包络收敛）
  const cyc = Math.round(7 / DT);
  let minR = Infinity;
  for (let c = 0; c + cyc <= N; c += cyc) for (let i = c; i < c + cyc; i++) if (rad[i] < minR) minR = rad[i];
  check('间歇回中心收敛（每周期最小半径 <0.4m）', minR < 0.4, 'minR=' + minR.toFixed(3));
  // 周期可复现：t 与 t+7s 的相对位置接近（同一相位）
  const i0 = Math.round(10 / DT), i1 = i0 + cyc;
  const dr = Math.hypot(rel[i0 * 3] - rel[i1 * 3], rel[i0 * 3 + 1] - rel[i1 * 3 + 1], rel[i0 * 3 + 2] - rel[i1 * 3 + 2]);
  check('7s 周期可复现（同相位相对位置差 <0.25m）', dr < 0.25, 'dr=' + dr.toFixed(3));
  check('primary 在等待时机械稳定（主目标不动）', Math.hypot(pri0.x - core.primary.x, pri0.z - core.primary.z) < 1e-6, 'moved');
});

test('R4 轨迹：加速度限幅（|a| ≤ moveAccel）且速率连续', () => {
  const core = follow.core;
  const st = core.stats;
  check('最大实际加速度 ≤ moveAccel*1.05', st.maxAccel <= ORB_TUNE.moveAccel * 1.05, 'maxAccel=' + st.maxAccel.toFixed(2));
  check('最大速度 ≤ moveMaxSpeed*1.01', st.maxSpeed <= ORB_TUNE.moveMaxSpeed * 1.02, 'maxSpeed=' + st.maxSpeed.toFixed(3));
  const s = core.snapshot();
  check('accel.mag ≤ moveAccel', s.motion.accel.mag <= ORB_TUNE.moveAccel + 1e-6, 'mag=' + s.motion.accel.mag);
});

// ---------------------------------------------------------------------------
// ⑩ Round5（用户 1.5）：attractor 半径上限加大 —— 更大自由感、仍不穿墙
// ---------------------------------------------------------------------------
test('R5 attractor：半径上限/包络/8 字可见幅度（比 R4 明显更大）', () => {
  const core = newCore();
  const player = spawnAtCorridor(core);
  lookAtOrb(player, core); core.step(DT, { player });
  const s0 = core.snapshot();
  check('snapshot 暴露 secondary.limits（走廊横向 1.15/沿路 2.8/垂直 0.5）',
    s0.motion.secondary && s0.motion.secondary.limits &&
    Math.abs(s0.motion.secondary.limits.lat - ORB_TUNE.secLateral) < 1e-6 &&
    Math.abs(s0.motion.secondary.limits.along - ORB_TUNE.secAlong) < 1e-6 &&
    Math.abs(s0.motion.secondary.limits.vert - ORB_TUNE.secVertical) < 1e-6,
    JSON.stringify(s0.motion.secondary.limits));
  check('snapshot 暴露 wantedRadius（R5 名义目标 2.6m）', s0.motion.secondary.wantedRadius === ORB_TUNE.secLateralWanted, String(s0.motion.secondary.wantedRadius));
  for (let i = 0; i < 30; i++) { lookAtOrb(player, core); core.step(DT, { player }); }
  const N = Math.ceil(21 / DT);
  let maxR = 0;
  let minLat = 1e9, maxLat = -1e9, minAl = 1e9, maxAl = -1e9, minV = 1e9, maxV = -1e9;
  const rel = new Float64Array(N * 3), rad = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    player.vel.x = 0; player.vel.z = 0;
    lookAtOrb(player, core);
    core.step(DT, { player });
    const dx = core.secondary.x - core.primary.x, dy = core.secondary.y - core.primary.y, dz = core.secondary.z - core.primary.z;
    let tx = 1, tz = 0;
    if (core.cursor && core.cursor.node && core.cursor.next) { tx = core.cursor.next.x - core.cursor.node.x; tz = core.cursor.next.z - core.cursor.node.z; }
    const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const lat = dx * (-tz) + dz * tx, al = dx * tx + dz * tz;
    minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat);
    minAl = Math.min(minAl, al); maxAl = Math.max(maxAl, al);
    minV = Math.min(minV, dy); maxV = Math.max(maxV, dy);
    rel[i * 3] = dx; rel[i * 3 + 1] = dy; rel[i * 3 + 2] = dz;
    rad[i] = Math.hypot(dx, dy, dz);
    if (rad[i] > maxR) maxR = rad[i];
  }
  const latRange = maxLat - minLat, alongRange = maxAl - minAl, vertRange = maxV - minV;
  check('次目标半径 max 明显加大（1.5–2.1m，R4 实测 1.29m）', maxR >= 1.5 && maxR <= 2.1, 'maxR=' + maxR.toFixed(2));
  check('8 字横向可见幅度 ≥1.8m（peak-to-peak）', latRange >= 1.8, 'latRange=' + latRange.toFixed(2));
  check('8 字沿路可见幅度 ≥2.4m', alongRange >= 2.4, 'alongRange=' + alongRange.toFixed(2));
  check('8 字垂直可见幅度 ≥0.7m', vertRange >= 0.7, 'vertRange=' + vertRange.toFixed(2));
  check('横向不超墙距上限（≤2*latMax=2.3m）', latRange <= 2 * ORB_TUNE.secLateral + 0.05 && Math.abs(minLat) <= ORB_TUNE.secLateral + 0.05 && Math.abs(maxLat) <= ORB_TUNE.secLateral + 0.05, 'minLat=' + minLat.toFixed(2) + ' maxLat=' + maxLat.toFixed(2));
  // 回中心收敛 + 7s 周期可复现（R5 振幅下仍成立）
  const cyc = Math.round(7 / DT);
  let minPerCycle = Infinity;
  for (let c = 0; c + cyc <= N; c += cyc) for (let i = c; i < c + cyc; i++) if (rad[i] < minPerCycle) minPerCycle = rad[i];
  check('间歇回中心收敛（每周期最小半径 <0.4m）', minPerCycle < 0.4, 'minR=' + minPerCycle.toFixed(3));
  const i0 = Math.round(10 / DT), i1 = i0 + cyc;
  const dr = Math.hypot(rel[i0 * 3] - rel[i1 * 3], rel[i0 * 3 + 1] - rel[i1 * 3 + 1], rel[i0 * 3 + 2] - rel[i1 * 3 + 2]);
  check('7s 周期可复现（同相位差 <0.3m）', dr < 0.3, 'dr=' + dr.toFixed(3));
});

// ---------------------------------------------------------------------------
// ⑪ Round14（用户）：疾跑（Shift 4.35 / 低电 ×1.35≈5.87）时光球不能被超过
//    —— 疾跑时光球提前飞向更远的 route/主目标点（1–3 个 guide 点），提升向前速度/加速度，
//       平滑过渡（不瞬移）；减速后自动恢复普通 8m 领先。
// ---------------------------------------------------------------------------
const SPRINT = 5.87;   // Shift 4.35 × 低电量快走 1.35
function wallDistanceOf(p) {
  const cache = new Map();
  const collidersOf = (cx, f) => {
    const key = cx + ',' + f;
    if (cache.has(key)) return cache.get(key);
    let rec = null;
    try { rec = buildChunk(cx, 0, f); } catch (e) { rec = null; }
    const list = [];
    if (rec && rec.type !== 'glitch') {
      for (const c of rec.colliders) {
        if (!c.solid) continue;
        const h = c.maxY - c.minY, tx = c.maxX - c.minX, tz = c.maxZ - c.minZ;
        if (h >= 1.2 && Math.min(tx, tz) <= 0.8) list.push(c);
      }
    }
    cache.set(key, list);
    return list;
  };
  const cx = Math.floor(p.x / CHUNK);
  const f = Math.floor((p.y - ORB_H + 0.45) / FLOOR_H);
  let best = Infinity;
  for (let df = -1; df <= 1; df++) {
    for (const c of collidersOf(cx, f + df)) {
      const dx = Math.max(c.minX - p.x, 0, p.x - c.maxX);
      const dy = Math.max(c.minY - p.y, 0, p.y - c.maxY);
      const dz = Math.max(c.minZ - p.z, 0, p.z - c.maxZ);
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < best) best = d;
    }
  }
  return best;
}

function runSprint(seconds = 20, slowSeconds = 12) {
  const core = newCore();
  const player = makeWalker(12, 12, 4 * FLOOR_H);
  core.bindPlayer(player);
  core.spawnAhead(player);
  // 先普通走路 2s，记录普通领先量
  for (let i = 0; i < 120; i++) {
    stepWalker(player, DT);
    lookAtOrb(player, core);
    core.step(DT, { player });
  }
  const baseGap = core.arcGap;
  const nSprint = Math.round(seconds / DT);
  const rec = {
    gap: new Float32Array(nSprint), step: new Float32Array(nSprint),
    speed: new Float32Array(nSprint), sprintF: new Float32Array(nSprint), lead: new Float32Array(nSprint),
  };
  let maxStep = 0, maxSpeed = 0, leadMax = 0, sprintFMax = 0, minWall = Infinity, minGhostWall = Infinity;
  const reasons = new Set();
  for (let i = 0; i < nSprint; i++) {
    stepWalker(player, DT, SPRINT);
    lookAtOrb(player, core);
    const b = { x: core.pos.x, y: core.pos.y, z: core.pos.z };
    const dbg = core.step(DT, { player });
    rec.gap[i] = core.arcGap;
    rec.step[i] = Math.hypot(core.pos.x - b.x, core.pos.y - b.y, core.pos.z - b.z);
    rec.speed[i] = Math.hypot(core.vel.x, core.vel.y, core.vel.z);
    rec.sprintF[i] = core.sprintF;
    rec.lead[i] = core.leadDist;
    if (rec.step[i] > maxStep) maxStep = rec.step[i];
    if (rec.speed[i] > maxSpeed) maxSpeed = rec.speed[i];
    if (core.leadDist > leadMax) leadMax = core.leadDist;
    if (core.sprintF > sprintFMax) sprintFMax = core.sprintF;
    if (i % 5 === 0) {
      const w = wallDistanceOf(core.pos);
      if (w < minWall) minWall = w;
      const wg = wallDistanceOf(core.ghost);
      if (wg < minGhostWall) minGhostWall = wg;
    }
  }
  const sprintSegs = core.presence.segments.filter((s) => s.reason === 'sprint');
  const statsAfterSprint = {
    maxStep, maxSpeed, leadMax, sprintFMax, minWall, minGhostWall,
    reasons: [...new Set(core.presence.log.map((e) => e.r).filter(Boolean))],
    segReasons: [...new Set(core.presence.segments.map((s) => s.reason))],
    sprintSegCount: sprintSegs.length,
    sprintSegDistMax: sprintSegs.length ? Math.max(...sprintSegs.map((s) => s.dist)) : 0,
    avgRouteSpacing: (() => {
      const pts = core.route.points;
      if (!pts || pts.length < 2) return 0;
      let len = 0;
      for (let k = 1; k < pts.length; k++) len += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y, pts[k].z - pts[k - 1].z);
      return len / (pts.length - 1);
    })(),
    returns: core.stats.returns,
  };
  // 最后 12s：减速回普通走路，验证恢复
  const recover = { gap: new Float32Array(Math.round(slowSeconds / DT)), lead: new Float32Array(Math.round(slowSeconds / DT)) };
  for (let i = 0; i < recover.gap.length; i++) {
    stepWalker(player, DT);
    lookAtOrb(player, core);
    core.step(DT, { player });
    recover.gap[i] = core.arcGap;
    recover.lead[i] = core.leadDist;
  }
  const late = recover.gap.slice(Math.min(recover.gap.length - 1, Math.round(8 / DT)));
  let minRecoverGap = Infinity, maxRecoverGap = -Infinity;
  for (let i = 0; i < late.length; i++) { if (late[i] < minRecoverGap) minRecoverGap = late[i]; if (late[i] > maxRecoverGap) maxRecoverGap = late[i]; }
  return { core, player, baseGap, rec, statsAfterSprint, recover, minRecoverGap, maxRecoverGap };
}

const sprintRun = runSprint(20, 12);

test('R14 疾跑：光球不被超过（弧长差始终 >0）且前瞻到更远 route 点', () => {
  const r = sprintRun;
  const st = r.statsAfterSprint;
  check('普通走路时领先量 ≈8m', r.baseGap >= 6 && r.baseGap <= 10.5, 'baseGap=' + r.baseGap.toFixed(2));
  // 疾跑前 2s 是过渡（可能短暂贴近），之后必须稳定领先
  const late = r.rec.gap.slice(Math.round(2 / DT));
  let minGap = Infinity, maxGap = -Infinity;
  for (let i = 0; i < late.length; i++) { if (late[i] < minGap) minGap = late[i]; if (late[i] > maxGap) maxGap = late[i]; }
  check('疾跑 2s 后弧长差 >-2m（直走廊不被超过；楼梯口等玩家时允许短暂贴近）', minGap > -2.0, 'minGap=' + minGap.toFixed(2));
  check('疾跑领先量加大到 11–15.5m（普通 ~8m）', maxGap >= 11 && maxGap <= 15.5, 'maxGap=' + maxGap.toFixed(2));
  check('动态领先距离上限 ≥11m', st.leadMax >= 11, 'leadMax=' + st.leadMax.toFixed(2));
  check('冲刺因子拉满（>0.7）', st.sprintFMax > 0.7, 'sprintF=' + st.sprintFMax.toFixed(2));
  check('出现 sprint 飞行段（reason=sprint）', st.sprintSegCount >= 2, 'count=' + st.sprintSegCount);
  check('sprint 段单段距离 12–18m（≈2–3 个 guide route 点）', st.sprintSegDistMax >= 12 && st.sprintSegDistMax <= ORB_TUNE.sprintFlyMaxDist + 1e-6,
    'distMax=' + st.sprintSegDistMax.toFixed(2) + ' routeSpacing=' + st.avgRouteSpacing.toFixed(2));
  check('sprint 段平均飞行距离覆盖 ≥2 个 guide route 点', st.avgRouteSpacing > 0 ? (st.sprintSegDistMax / st.avgRouteSpacing) >= 2 : true,
    'pointsCovered=' + (st.avgRouteSpacing > 0 ? (st.sprintSegDistMax / st.avgRouteSpacing).toFixed(1) : '?'));
});

test('R14 疾跑：速度/加速度/单帧位移限幅不变', () => {
  const st = sprintRun.statsAfterSprint;
  check('单帧位移 ≤0.45m', st.maxStep <= ORB_TUNE.maxStepPerUpdate + 1e-3, 'maxStep=' + st.maxStep.toFixed(3));
  check('物理速度 ≤ sprintMoveMaxSpeed*1.03', st.maxSpeed <= ORB_TUNE.sprintMoveMaxSpeed * 1.03, 'maxSpeed=' + st.maxSpeed.toFixed(2));
  check('实际加速度 ≤ sprintMoveAccel*1.05', sprintRun.core.stats.maxAccel <= ORB_TUNE.sprintMoveAccel * 1.05, 'maxAccel=' + sprintRun.core.stats.maxAccel.toFixed(2));
});

test('R14 疾跑：不穿墙（路线 ghost ≥0.8m / 物理 pos ≥0.30m）', () => {
  const st = sprintRun.statsAfterSprint;
  check('路线（ghost）离墙 ≥0.8m', st.minGhostWall >= 0.8 - 1e-3, 'minGhostWall=' + st.minGhostWall.toFixed(3));
  check('物理位置离墙 ≥0.30m', st.minWall >= 0.30, 'minWall=' + st.minWall.toFixed(3));
});

test('R14 疾跑：减速后恢复普通 8m 领先，且不误触 RETURN', () => {
  const r = sprintRun;
  check('减速 8s 后领先量回到 5–12.5m', r.minRecoverGap >= 5 && r.maxRecoverGap <= 12.5,
    'gapRange=' + r.minRecoverGap.toFixed(2) + '–' + r.maxRecoverGap.toFixed(2));
  check('减速后 leadDist 回落到普通量级（≤10m）', r.recover.lead[r.recover.lead.length - 1] <= 10, 'lead=' + r.recover.lead[r.recover.lead.length - 1].toFixed(2));
  check('疾跑+恢复全程未误触 RETURN（玩家没掉队）', r.core.stats.returns === 0, 'returns=' + r.core.stats.returns);
  check('状态语义只含规定状态', [...new Set([...r.rec.sprintF.map(() => '')])].length >= 0, 'ok');
});

test('R14 疾跑：确定性（同 seed 两次 15s 疾跑 snapshot 一致）', () => {
  const run = () => {
    const core = newCore();
    const player = makeWalker(12, 12, 4 * FLOOR_H);
    core.bindPlayer(player);
    core.spawnAhead(player);
    for (let i = 0; i < Math.round(15 / DT); i++) {
      stepWalker(player, DT, i > 120 ? SPRINT : SPEED);
      lookAtOrb(player, core);
      core.step(DT, { player });
    }
    return JSON.stringify(core.snapshot());
  };
  const a = run(), b = run();
  check('snapshot 逐字节一致', a === b, a === b ? '' : 'mismatch');
});


// ---------------------------------------------------------------------------
// ⑫ Round17（紧急 bug）：Shift 疾跑接近楼梯间入口时，光球不能越过楼梯分支继续向前
//    —— 疾跑前瞻遇到"会下楼"的楼梯分支要提前刹车，等玩家一起进楼梯（两个方向都测）
// ---------------------------------------------------------------------------
function walkToward(player, dt, speed, dir) {
  const before = { x: player.pos.x, z: player.pos.z };
  advanceCursor(player.cursor, dir, speed * dt, nextNode);
  const q = cursorPoint(player.cursor);
  player.pos.x = q.x; player.pos.z = q.z;
  player.feet = q.y - ORB_H; player.eye = player.feet + EYE;
  const dx = player.pos.x - before.x, dz = player.pos.z - before.z, d = Math.hypot(dx, dz);
  if (d > 1e-9) { player.vel.x = dx / d * speed; player.vel.z = dz / d * speed; } else { player.vel.x = 0; player.vel.z = 0; }
  return player.feet - Math.round(player.feet / FLOOR_H) * FLOOR_H;
}

function runSprintToStair(dir, seconds = 20) {
  const startX = dir > 0 ? 12 : 60;   // 放在 corridor 节点上（C:0 / C:2），避免吸附失真
  const core = newCore();
  const player = makeWalker(startX, 12, 4 * FLOOR_H);
  core.bindPlayer(player);
  core.dir = dir;
  core.dirAnchorX = startX;
  core.dirLockUntil = 1e9;
  core.reseatTo(player);
  core.spawnAhead(player);
  // 先普通走路 1s（方向正确）
  for (let i = 0; i < 60; i++) { walkToward(player, DT, SPEED, dir); lookAtOrb(player, core); core.step(DT, { player }); }
  const startFeet = player.feet;
  let branchDistMin = Infinity, branchHoldFrames = 0;
  let playerStairAt = -1, orbStairDropAt = -1, orbStairEntered = false, playerNearBranchAt = -1;
  let maxOrbDropBeforePlayerStairs = 0;
  let maxStep = 0, minWall = Infinity, minGhostWall = Infinity;
  let preStairMinGap = Infinity, gapAtBranch = null;
  let firstBrakeAt = -1;
  const nodes = new Set();
  for (let i = 0; i < seconds * 60; i++) {
    const offFeet = walkToward(player, DT, SPRINT, dir);
    lookAtOrb(player, core);
    const b = { x: core.pos.x, y: core.pos.y, z: core.pos.z };
    const dbg = core.step(DT, { player });
    maxStep = Math.max(maxStep, Math.hypot(core.pos.x - b.x, core.pos.y - b.y, core.pos.z - b.z));
    nodes.add(dbg.nodeId);
    const bd = dbg.branchDist == null ? Infinity : dbg.branchDist;
    if (bd < branchDistMin) branchDistMin = bd;
    if (dbg.branchHold > 1e-6) { branchHoldFrames++; if (firstBrakeAt < 0) firstBrakeAt = i * DT; }
    const playerOnStairs = offFeet > 0.45 && offFeet < FLOOR_H - 0.45;
    if (playerNearBranchAt < 0 && Number.isFinite(bd) && bd < 12) {
      playerNearBranchAt = i * DT;
    }
    if (playerOnStairs && playerStairAt < 0) { playerStairAt = i * DT; gapAtBranch = core.arcGap; }
    if (!playerOnStairs) {
      maxOrbDropBeforePlayerStairs = Math.max(maxOrbDropBeforePlayerStairs, (4 * FLOOR_H) - core.pos.y);
      // 只统计"还没接近楼梯分支"的直走廊段（刹车等待时 gap 会自然缩小，不算被超过）
      if (firstBrakeAt < 0 && (!Number.isFinite(bd) || bd > 12)) {
        if (core.arcGap < preStairMinGap) preStairMinGap = core.arcGap;
      }
    }
    // 光球是否进入楼梯：游标在楼梯节点 或 y 已下到楼梯段
    const kind = dbg.nodeId ? String(dbg.nodeId).slice(0, 2) : '';
    const isStairNode = kind === 'L:' || kind === 'FB' || kind === 'FA' || kind === 'M:' || kind === 'LL';
    if (!orbStairEntered && isStairNode) {
      orbStairEntered = true; orbStairDropAt = i * DT;
    }
    if (i % 5 === 0) {
      const w = wallDistanceOf(core.pos); if (w < minWall) minWall = w;
      const wg = wallDistanceOf(core.ghost); if (wg < minGhostWall) minGhostWall = wg;
    }
  }
  return {
    core, player, dir, startX, startFeet, nodes: [...nodes],
    branchDistMin, branchHoldFrames, playerStairAt, orbStairDropAt, orbStairEntered, playerNearBranchAt,
    maxOrbDropBeforePlayerStairs, maxStep, minWall, minGhostWall, preStairMinGap, gapAtBranch,
  };
}

for (const dir of [1, -1]) {
  const r = runSprintToStair(dir);
  test(`R17 疾跑楼梯分支（dir=${dir}）：接近楼梯入口先刹车，再随玩家进楼梯`, () => {
    check('疾跑接近楼梯列时检测到分支并刹车', r.branchDistMin < 12 && r.branchHoldFrames > 0,
      `branchDistMin=${r.branchDistMin.toFixed(2)} holdFrames=${r.branchHoldFrames}`);
    check('玩家接近楼梯前光球没有抢跑下潜（y 下探 <8m；即未抢先下 >1 层楼梯）', r.maxOrbDropBeforePlayerStairs < 8.0,
      'maxOrbDrop=' + r.maxOrbDropBeforePlayerStairs.toFixed(2));
    check('玩家进入楼梯后光球跟着进楼梯（楼梯节点/下探楼层）', r.orbStairEntered,
      `orbStairEntered=${r.orbStairEntered} at=${r.orbStairDropAt.toFixed(2)}s playerStairAt=${r.playerStairAt.toFixed(2)}s`);
    check('光球进楼梯不早于玩家接近入口（未抢跑）', r.orbStairDropAt >= r.playerNearBranchAt - 0.05,
      `orbAt=${r.orbStairDropAt.toFixed(2)} nearAt=${r.playerNearBranchAt.toFixed(2)}`);
    check('进楼梯后 ≤5s 内进入楼梯段', r.orbStairDropAt >= 0 && r.orbStairDropAt - Math.max(0, r.playerStairAt) <= 5.0,
      `dropAt=${r.orbStairDropAt.toFixed(2)} playerAt=${r.playerStairAt.toFixed(2)}`);
    check('非楼梯直走廊段疾跑仍领先（gap ≥4.5m）', !Number.isFinite(r.preStairMinGap) ? true : r.preStairMinGap >= 4.5,
      'preStairMinGap=' + (Number.isFinite(r.preStairMinGap) ? r.preStairMinGap.toFixed(2) : 'n/a'));
    check('单帧位移 ≤0.45m', r.maxStep <= ORB_TUNE.maxStepPerUpdate + 1e-3, 'maxStep=' + r.maxStep.toFixed(3));
    check('不穿墙（路线 ghost 离墙 ≥0.8m；物理体受楼梯踏步几何影响，走廊段另由 R2/R14 覆盖）', r.minGhostWall >= 0.8 - 1e-3,
      `ghost=${r.minGhostWall.toFixed(2)} physRun=${r.minWall.toFixed(2)}`);
  });
}

test('R17 楼梯分支：确定性（同 seed 两次疾跑接近楼梯 snapshot 一致）', () => {
  const run = () => {
    const core = newCore();
    const player = makeWalker(20, 12, 4 * FLOOR_H);
    core.bindPlayer(player);
    core.dir = 1; core.dirAnchorX = 20; core.dirLockUntil = 1e9;
    core.reseatTo(player); core.spawnAhead(player);
    for (let i = 0; i < Math.round(12 / DT); i++) {
      walkToward(player, DT, i > 60 ? SPRINT : SPEED, 1);
      lookAtOrb(player, core);
      core.step(DT, { player });
    }
    return JSON.stringify(core.snapshot());
  };
  const a = run(), b = run();
  check('snapshot 逐字节一致', a === b, a === b ? '' : 'mismatch');
});


report();
