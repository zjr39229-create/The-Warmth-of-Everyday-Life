// 演出层 · 灰影行人（pedestrians.js）纯 node 单测 —— **不开浏览器**
//
// 覆盖用户/契约验收点：
//   · U12：原地静止 60s impact=0（且人群照常生成/靠近 → 不是"没人可撞"）
//   · 撞人：玩家移动穿过人群 → 有 impact；撞人只出事件，不触发 trip（静态扫描守）
//   · U7：楼梯段/井道内 impact=0、不生成
//   · PD-08：t≥66s 后新生成=0、已有淡出
//   · 锚点：feetY + height*0.92 + 世界→屏幕投影（用 shared/subtitle-core 的 projectWorld）
//   · 确定性：同 seed 同结果；不同 seed 不同
//   · 无越界：走廊车道/楼层/alpha/NaN；事件数组复用（无撞击帧零分配）
//
//   node test/unit/actors-pedestrians.mjs
import { test, testAsync, check, eq, near, ok, report, reportAsync } from './_lib.mjs';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import {
  Pedestrians, PED, LAB_RENDER, GATE, GATE_REASONS, impactGate, headAnchorY, headAnchor,
  playerInStairZone, playerOnCorridorGround, SEED,
} from '../../src/actors/pedestrians.js';
import { initLabFull, createNPCAnimator, stepNPCAnimator } from '../../src/actors/mocap/labRuntime.js';
import { projectWorld } from '../../../../../shared/subtitle-core.js';
import { projectAnchor } from '../../src/ui/subtitles.js';
import { CORRIDOR_Z, CORRIDOR_HALF, CORRIDOR_SAFE, FLOOR_H, STAIR_Z_MIN } from '../../src/actors/corridorGate.js';

const DT = 1 / 60;

// ---------------------------------------------------------------- 合成世界 / 玩家
function makeWorld({ stairs = null, blocked = false } = {}) {
  return {
    isOnStairs(x, z, feet) {
      if (!stairs) return false;
      return x >= stairs[0] && x <= stairs[1];
    },
    collidersNear(x, y, z) {
      const f = Math.round(y / FLOOR_H) * FLOOR_H;
      return [
        // 无限地板（走廊）：walk=true，顶面 = 本层地面
        { minX: -1e6, maxX: 1e6, minY: f - 0.25, maxY: f, minZ: -1e6, maxZ: 1e6, walk: true, solid: false },
        // 南/北墙（比走廊净宽更远，保证车道内不会被判阻挡）
        { minX: -1e6, maxX: 1e6, minY: f, maxY: f + 3.2, minZ: CORRIDOR_Z + CORRIDOR_HALF, maxZ: 1e6, walk: false, solid: true },
        { minX: -1e6, maxX: 1e6, minY: f, maxY: f + 3.2, minZ: -1e6, maxZ: CORRIDOR_Z - CORRIDOR_HALF, walk: false, solid: true },
      ];
    },
    segmentBlocked() { return blocked; },
  };
}

function makePlayer({ x = 0, z = CORRIDOR_Z, feet = 0 } = {}) {
  return { pos: { x, y: feet, z }, feet, vel: { x: 0, y: 0, z: 0 } };
}

/** 推进一帧：玩家按速度位移（speed 单位 m/s），保证"实际位移速度"与输入一致 */
function step(peds, player, { dt = DT, speedX = 0, speedZ = 0, ctx = null, stairTest = false } = {}) {
  player.pos.x += speedX * dt;
  player.pos.z += speedZ * dt;
  player.vel.x = speedX;
  player.vel.z = speedZ;
  const c = ctx || { t: 0 };
  if (!stairTest) c.t = c.t === undefined ? 0 : c.t + dt;
  else c.t = (c.t || 0) + dt;
  return peds.update(dt, c);
}

function runSeconds(peds, player, seconds, opts = {}) {
  const frames = Math.round(seconds / DT);
  const ctx = { t: opts.t0 || 0 };
  let impacts = 0;
  let minDist = Infinity;
  for (let i = 0; i < frames; i++) {
    const ev = step(peds, player, { ...opts, dt: DT, ctx });
    impacts += ev.length;
    const snap = peds; // 直接扫，避免每帧分配
    for (let k = 0; k < PED.MAX; k++) {
      const ped = snap.peds[k];
      if (!ped.active) continue;
      const d = Math.hypot(ped.x - player.pos.x, ped.z - player.pos.z);
      if (d < minDist) minDist = d;
    }
  }
  return { impacts, minDist };
}

// ---------------------------------------------------------------- 1) 常量 / 纯判据
test('常量：撞人判据与走廊几何一致', () => {
  eq(PED.IMPACT_DIST, 0.61, '撞人距离 0.61');
  eq(PED.MIN_CLOSING_SPEED, 1.5, '相对接近速度阈值 1.5m/s');
  eq(PED.HEAD_RATIO, 0.92, '头部锚点比例 0.92');
  ok(PED.PLAYER_RADIUS + PED.RADIUS < PED.IMPACT_DIST, '碰撞半径和 < 撞人距离（有余量）');
  ok(PED.WALK_MAX < PED.MIN_CLOSING_SPEED, '灰影自身速度上限 < 阈值（灰影自己走过来撞不了站定玩家）');
  ok(PED.LANE_MAX <= CORRIDOR_SAFE, `车道 ${PED.LANE_MAX} 不越走廊净宽 ${CORRIDOR_SAFE}`);
  eq(STAIR_Z_MIN, 13.1, '楼梯区起点（corridorGate 常量，唯一源）');
});

test('判据：impactGate 各拒绝分支顺序（同层/走廊/视线/悬空/站立/接近速度）', () => {
  const p = makePlayer();
  const ped = { x: 0.2, z: CORRIDOR_Z, feetY: 0 };
  eq(impactGate(p, ped, 0.2, 2.5, 3.5, false, false), GATE.OK, 'OK');
  eq(impactGate(p, ped, 0.2, 2.5, 3.5, false, true), GATE.ON_STAIRS, '世界判定楼梯 → on-stairs');
  eq(impactGate(p, ped, 0.2, 2.5, 3.5, true, false), GATE.LOS_BLOCKED, '视线遮挡 → los');
  eq(impactGate(p, ped, 1.2, 2.5, 3.5, false, false), GATE.TOO_FAR, '距离远 → too-far');
  eq(impactGate(p, { ...ped, feetY: 0.8 }, 0.2, 2.5, 3.5, false, false), GATE.DIFFERENT_FLOOR, '不同层');
  eq(impactGate(p, { ...ped, z: CORRIDOR_Z + 2 }, 0.2, 2.5, 3.5, false, false), GATE.PED_NOT_CORRIDOR, '灰影不在车道');
  eq(impactGate(p, ped, 0.2, 0.05, 3.5, false, false), GATE.PLAYER_IDLE, '玩家站定 → player-idle');
  eq(impactGate(p, ped, 0.2, 2.5, 1.2, false, false), GATE.CLOSING_TOO_SLOW, '接近太慢 → closing');
  // 玩家在楼梯间平台（z=14.68）
  const stairP = makePlayer({ z: 14.68 });
  eq(impactGate(stairP, ped, 0.2, 2.5, 3.5, false, false), GATE.ON_STAIRS, '玩家在楼梯间 → on-stairs');
  // 玩家踩在梯段上（feet 高于本层地面）
  const steppedP = { pos: { x: 0, y: 0.9, z: CORRIDOR_Z }, feet: 0.9, vel: { x: 2, z: 0 } };
  eq(impactGate(steppedP, ped, 0.2, 2.5, 3.5, false, false), GATE.ON_STAIRS, '踩在梯段上 → on-stairs');
  ok(GATE_REASONS[GATE.OK] === 'ok' && GATE_REASONS.length === 10, '原因表完整（调试/断言用）');
});

test('走廊/楼梯几何判据（纯函数）', () => {
  ok(playerOnCorridorGround(makePlayer()));
  ok(!playerOnCorridorGround(makePlayer({ z: 14.68 })), '楼梯间不算走廊地面');
  ok(!playerInStairZone(makePlayer()), '走廊里不在楼梯区');
  ok(playerInStairZone(makePlayer({ z: 14.68 })), '楼梯间 → 楼梯区');
  ok(playerInStairZone({ pos: { x: 0, y: 0.9, z: CORRIDOR_Z }, feet: 0.9 }), '梯段 → 楼梯区');
  ok(playerInStairZone(makePlayer({ z: CORRIDOR_Z - CORRIDOR_HALF - 0.1 })), '南墙外 → 楼梯区（兜底）');
});

test('锚点：feetY + height*0.92（PD-07）', () => {
  near(headAnchorY(8.4, 1.7), 8.4 + 1.564, 1e-9, '8.4 + 1.7*0.92');
  near(headAnchorY(0, 1.65), 1.518, 1e-9, '最矮 1.65');
  near(headAnchorY(0, 1.85), 1.702, 1e-9, '最高 1.85');
  const a = headAnchor({ x: 1, z: 2, feetY: 8.4, height: 1.7 });
  near(a.x, 1); near(a.z, 2); near(a.y, 9.964, 1e-9);
  ok(Number.isFinite(headAnchorY(NaN, NaN)), '坏输入不产生 NaN 锚点');
});

// ---------------------------------------------------------------- 2) 确定性
test('确定性：同 seed 同结果，不同 seed 不同', () => {
  const mk = (seed) => new Pedestrians({ world: makeWorld(), player: makePlayer(), seed });
  const a = mk(1234);
  const b = mk(1234);
  const c = mk(9999);
  const pa = makePlayer();
  const pb = makePlayer();
  const pc = makePlayer();
  for (let i = 0; i < 20 * 60; i++) { a.update(DT, { t: i * DT }); b.update(DT, { t: i * DT }); c.update(DT, { t: i * DT }); }
  eq(a.stats.spawns, b.stats.spawns, '同 seed 生成数一致');
  for (let i = 0; i < PED.MAX; i++) {
    const x = a.peds[i]; const y = b.peds[i];
    eq(x.active, y.active, `槽 ${i} active 一致`);
    if (x.active) {
      eq(x.x, y.x, `槽 ${i} x 位一致`);
      eq(x.z, y.z, `槽 ${i} z 位一致`);
      eq(x.speed, y.speed, `槽 ${i} 速度一致`);
      eq(x.height, y.height, `槽 ${i} 身高一致`);
    }
  }
  const diff = a.peds.some((p, i) => p.active !== c.peds[i].active || (p.active && Math.abs(p.x - c.peds[i].x) > 1e-9));
  ok(diff || a.stats.spawns !== c.stats.spawns, '不同 seed → 不同结果');
});

// ---------------------------------------------------------------- 3) U12：站定 60s → 0 撞
test('U12：原地静止 60s → impact=0（人群照常生成且会靠近）', () => {
  const peds = new Pedestrians({ world: makeWorld(), player: makePlayer(), seed: SEED });
  const player = makePlayer();
  const { impacts, minDist } = runSeconds(peds, player, 60);
  const snap = peds.snapshot();
  eq(impacts, 0, '60s 零撞击事件');
  eq(snap.impacts, 0, 'stats.impacts=0');
  ok(snap.spawns >= 3, `静止期间灰影照常生成（spawns=${snap.spawns}）`);
  ok(minDist < 2.0, `有灰影靠近过（最近 ${minDist.toFixed(2)}m）`);
  ok(!playerInStairZone(player), '玩家一直在走廊');
  eq(peds.lastBlocked.reason === 'player-idle' || peds.lastBlocked.reason === 'closing-too-slow' || peds.lastBlocked.reason === 'none', true,
    `被拒原因=${peds.lastBlocked.reason}`);
});

test('U12：灰影自己朝站定玩家走过来（贴脸）→ 0 撞', () => {
  const player = makePlayer();
  const peds = new Pedestrians({ world: makeWorld(), player, seed: 7 });
  peds.autoSpawn = false;
  peds.forceSpawn({ dx: 1.2, lane: 0, dir: -1, speed: 1.35 });
  const { impacts } = runSeconds(peds, player, 3);
  eq(impacts, 0, '灰影单方面走过来（closing=1.35<1.5）不算撞');
});

// ---------------------------------------------------------------- 4) 玩家移动穿过人群 → 撞
test('撞人：玩家移动穿过人群 → 产出 impact 事件（含头部锚点，不惩罚）', () => {
  const player = makePlayer();
  const peds = new Pedestrians({ world: makeWorld(), player, seed: 42 });
  peds.autoSpawn = false;
  const ped = peds.forceSpawn({ dx: 3.0, lane: 0, dir: -1, speed: 1.2, height: 1.7 });
  ok(!!ped, '强制生成成功');
  let events = [];
  let frames = 0;
  while (frames < 240 && events.length === 0) {
    events = step(peds, player, { speedX: 2.5 });
    frames++;
  }
  ok(events.length >= 1, `玩家移动穿过 → 撞上（${frames} 帧后）`);
  const e = events[0];
  ok(!!e && !!e.anchor, '事件带 anchor');
  near(e.anchor.x, ped.x, 1e-9, 'anchor.x = 灰影 x');
  near(e.anchor.z, ped.z, 1e-9, 'anchor.z = 灰影 z');
  near(e.anchor.y, ped.feetY + ped.height * PED.HEAD_RATIO, 1e-9, 'anchor.y = feetY + h*0.92');
  ok(e.anchor.y - player.feet > 1.45 && e.anchor.y - player.feet < 1.75, `锚点高度 ${(e.anchor.y - player.feet).toFixed(2)}m`);
  eq(e.intensity, 1, '撞人强度 = 1');
  eq(e.pedId, ped.id, 'pedId 指向事件行人');
  eq(peds.stats.impacts, 1, 'stats.impacts=1');
  // 不惩罚：玩家速度没被改、灰影仍在走（继续穿过）
  eq(player.vel.x, 2.5, '玩家速度未被修改（不减速）');
  const beforeX = ped.x;
  step(peds, player, { speedX: 2.5 });
  ok(ped.x !== beforeX, '灰影继续行走（不阻挡）');
});

test('楼层无关：任意楼层（如 3 层 feet=12.6）都能生成/撞人（不硬编码楼层）', () => {
  const feet = 3 * FLOOR_H;                     // 12.6m
  const player = makePlayer({ feet });
  player.pos.y = feet;
  const peds = new Pedestrians({ world: makeWorld(), player, seed: 61 });
  peds.autoSpawn = false;
  const ped = peds.forceSpawn({ dx: 3.0, lane: 0, dir: -1, speed: 1.2 });
  ok(!!ped && ped.feetY === feet, `灰影生成在 3 层（feetY=${ped && ped.feetY}）`);
  let hit = 0;
  for (let i = 0; i < 240 && hit === 0; i++) hit += step(peds, player, { speedX: 2.5 }).length;
  eq(hit, 1, '3 层上移动同样会撞人');
  // 自动生成也应在 3 层玩家同层
  const p2 = makePlayer({ feet });
  p2.pos.y = feet;
  const peds2 = new Pedestrians({ world: makeWorld(), player: p2, seed: 62 });
  for (let i = 0; i < 20 * 60; i++) peds2.update(DT, { t: i * DT });
  ok(peds2.stats.spawns >= 2, `3 层自动生成 ${peds2.stats.spawns} 只`);
  ok(peds2.peds.every((p) => !p.active || p.feetY === feet), '3 层生成的灰影都在 3 层地面');
});

test('冷却：同一行人 2s 内不重复出事件', () => {
  const player = makePlayer();
  const peds = new Pedestrians({ world: makeWorld(), player, seed: 11 });
  peds.autoSpawn = false;
  const ped = peds.forceSpawn({ dx: 1.0, lane: 0, dir: -1, speed: 1.2 });
  let n = 0;
  for (let i = 0; i < 30; i++) n += step(peds, player, { speedX: 2.5 }).length;
  eq(n, 1, '第一次撞人只出 1 次事件');
  // 把人影直接摆回玩家身上（最坏情况），冷却内不再触发
  ped.x = player.pos.x + 0.1; ped.z = player.pos.z; ped.feetY = player.feet; ped.hitCd = Math.max(0, ped.hitCd);
  for (let i = 0; i < 30; i++) n += step(peds, player, { speedX: 2.5 }).length;
  eq(n, 1, '2s 冷却内不重复');
  ped.hitCd = 0;
  ped.x = player.pos.x + 0.1; ped.z = player.pos.z; ped.feetY = player.feet;   // 再贴脸一次
  n += step(peds, player, { speedX: 2.5 }).length;
  eq(n, 2, '冷却归零后可再次触发（impact.js 还有一层 2s/行人冷却）');
});

// ---------------------------------------------------------------- 5) U7：楼梯段/井道
test('U7：玩家在楼梯段/井道 → impact=0 且不生成', () => {
  const world = makeWorld({ stairs: [5, 20] });     // x∈[5,20] 是楼梯列
  const player = makePlayer({ x: 10 });             // 玩家正踩在楼梯几何里（但 feet 仍在地面）
  const peds = new Pedestrians({ world, player, seed: 5 });
  peds.autoSpawn = true;
  peds.forceSpawn({ dx: 0.05, lane: 0, dir: -1, speed: 1.2 });
  const before = peds.stats.spawns;
  const { impacts } = runSeconds(peds, player, 5, { speedX: 0.4 });   // 始终留在楼梯列（x 10→12）
  eq(impacts, 0, '楼梯段内 0 impact（即使贴脸移动）');
  eq(peds.stats.spawns - before, 0, '楼梯段内不生成');
  ok(peds.peds.filter((x) => x.active).every((x) => x.leave || x.fading), '已有行人进入 leave（走远后视野外淡出）');
});

test('U7：玩家走进楼梯口（z≥13.1）→ 不判定', () => {
  const world = makeWorld({ stairs: null });
  const player = makePlayer({ z: 13.4 });           // 走廊口喉道（北侧）
  const peds = new Pedestrians({ world, player, seed: 9 });
  peds.autoSpawn = false;
  peds.forceSpawn({ dx: 0.05, lane: 0, dir: -1, speed: 1.2 });
  const { impacts } = runSeconds(peds, player, 2, { speedX: 2.0 });
  eq(impacts, 0, '楼梯口喉道内 0 impact');
});

// ---------------------------------------------------------------- 6) PD-08：t≥66s 停生成 + 淡出
test('PD-08：t≥66s（ctx.t 驱动）→ 不再生成、已有淡出', () => {
  const player = makePlayer();
  const peds = new Pedestrians({ world: makeWorld(), player, seed: 21 });
  // 先正常跑 8s 攒出人群（t=0..8）
  runSeconds(peds, player, 8, { t0: 0 });
  ok(peds.snapshot().count > 0, `停生成前有行人（count=${peds.snapshot().count}）`);
  const spawnsBefore = peds.stats.spawns;
  // 跨过 66s：一帧 ctx.t=66.02 → setSpawnEnabled(false) → 已有 NPC 走远，视野外淡出（不原地消失）
  peds.update(DT, { t: 66.02 });
  eq(peds.spawnEnabled, false, 'spawnEnabled=false');
  ok(peds.peds.filter((x) => x.active).every((x) => x.leave || x.fading), 't66 后已有行人标记 leave');
  // 跑 30s 让其走出视野后再淡出
  const ctx = { t: 66.02 };
  for (let i = 0; i < 30 * 60; i++) peds.update(DT, ctx);
  eq(peds.stats.spawns, spawnsBefore, 't≥66s 后新生成=0');
  eq(peds.snapshot().count, 0, '已有行人全部走出视野后淡出');
});

test('PD-08 兜底：不传 ctx.t 时按内部模拟时间在 66s 停生成', () => {
  const player = makePlayer();
  const peds = new Pedestrians({ world: makeWorld(), player, seed: 22 });
  for (let i = 0; i < 70 * 60; i++) peds.update(DT);   // 无 ctx
  eq(peds.spawnEnabled, false, '内部时间 ≥66s 自动停生成');
  const spawns = peds.stats.spawns;
  for (let i = 0; i < 5 * 60; i++) peds.update(DT);
  eq(peds.stats.spawns, spawns, '停止后不再生成');
});

test('setSpawnEnabled(false) 后 restore true 可恢复（seek/调试）', () => {
  const player = makePlayer();
  const peds = new Pedestrians({ world: makeWorld(), player, seed: 31 });
  peds.setSpawnEnabled(false);
  for (let i = 0; i < 5 * 60; i++) peds.update(DT, { t: 1 });
  eq(peds.snapshot().count, 0, '关闭后清空');
  const n = peds.stats.spawns;
  peds.setSpawnEnabled(true);
  for (let i = 0; i < 8 * 60; i++) peds.update(DT, { t: 2 });
  ok(peds.stats.spawns > n, '重新开启后恢复生成');
});

test('fadeAll(sec)：按秒淡出（半程仍在、全程结束清空）', () => {
  const player = makePlayer();
  const peds = new Pedestrians({ world: makeWorld(), player, seed: 8 });
  peds.autoSpawn = false;
  peds.forceSpawn({ dx: 4, lane: -0.5, dir: -1 });
  peds.forceSpawn({ dx: -5, lane: 0.5, dir: 1 });
  eq(peds.snapshot().count, 2);
  peds.fadeAll(1.0);
  for (let i = 0; i < 30; i++) peds.update(DT);      // 0.5s
  const half = peds.snapshot();
  eq(half.count, 2, '半程仍在（alpha>0）');
  ok(peds.peds.some((p) => p.active && p.alpha > 0 && p.alpha < 1), 'alpha 在 0..1 之间');
  for (let i = 0; i < 40; i++) peds.update(DT);      // 再 0.67s
  eq(peds.snapshot().count, 0, '1s 后清空');
});

// ---------------------------------------------------------------- 7) 无越界 / NaN / 零分配
test('无越界：120s 行走模拟中所有行人状态合法', () => {
  const player = makePlayer();
  const peds = new Pedestrians({ world: makeWorld(), player, seed: 77 });
  let bad = 0;
  const speed = 1.2;
  for (let i = 0; i < 120 * 60; i++) {
    // 来回走（模拟玩家在走廊里来回踱步），始终在走廊带内
    const dir = Math.sin(i * DT * 0.35) >= 0 ? 1 : -1;
    peds.update(DT, { t: i * DT });
    player.pos.x += dir * speed * DT;
    player.vel.x = dir * speed;
    for (let k = 0; k < PED.MAX; k++) {
      const p = peds.peds[k];
      if (!p.active) continue;
      if (!Number.isFinite(p.x) || !Number.isFinite(p.z) || !Number.isFinite(p.alpha) || !Number.isFinite(p.speed)) bad++;
      if (Math.abs(p.z - CORRIDOR_Z) > CORRIDOR_HALF) bad++;
      if (Math.abs(p.lane) > PED.LANE_MAX + 1e-9) bad++;
      if (p.alpha < -1e-9 || p.alpha > 1 + 1e-9) bad++;
      if (p.height < 1.6 || p.height > 1.9) bad++;
      if (Math.abs(p.feetY - Math.round(p.feetY / FLOOR_H) * FLOOR_H) > 1e-6) bad++;
    }
  }
  eq(bad, 0, '越界/NaN 计数为 0');
  ok(peds.stats.spawns > 5, `模拟期间有生成（${peds.stats.spawns}）`);
  ok(peds.snapshot().count <= PED.MAX, '同屏不超上限');
});

test('NaN/坏输入安全：dt=NaN、player.vel=NaN、坏世界接口都不崩', () => {
  const player = makePlayer();
  const world = makeWorld();
  world.segmentBlocked = () => { throw new Error('boom'); };
  const peds = new Pedestrians({ world, player, seed: 3 });
  peds.autoSpawn = false;
  peds.forceSpawn({ dx: 1.0, lane: 0, dir: -1 });
  let threw = null;
  try {
    player.vel.x = NaN;
    peds.update(NaN, { t: 1 });
    peds.update(1 / 60, null);
    player.vel.x = 2.5;
    peds.update(1 / 60, { t: 2 });
  } catch (e) { threw = e; }
  eq(threw, null, `不抛异常（${threw && threw.message}）`);
  ok(Number.isFinite(peds._actualSpeed), '实际速度有限');

  // 坏 world：接口全部缺失也能跑（降级不生成失败）
  const peds2 = new Pedestrians({ world: null, player: makePlayer(), seed: 4 });
  let threw2 = null;
  try { for (let i = 0; i < 300; i++) peds2.update(DT, { t: i * DT }); } catch (e) { threw2 = e; }
  eq(threw2, null, 'world=null 不崩');
});

test('零分配：无撞击帧返回同一个共享空数组（不 new）', () => {
  const player = makePlayer();
  const peds = new Pedestrians({ world: makeWorld(), player, seed: 6 });
  peds.autoSpawn = false;
  const a = peds.update(DT, { t: 0.1 });
  const b = peds.update(DT, { t: 0.2 });
  ok(a === b, '两帧返回同一数组引用');
  ok(Object.isFrozen(a), '共享空数组已冻结（防止误改）');
  eq(a.length, 0, '长度 0');
});

test('snapshot()：契约字段（count/impacts/nearest）', () => {
  const player = makePlayer();
  const peds = new Pedestrians({ world: makeWorld(), player, seed: 13 });
  peds.autoSpawn = false;
  const s0 = peds.snapshot();
  eq(s0.count, 0); eq(s0.impacts, 0); eq(s0.nearest, null);
  peds.forceSpawn({ dx: 5, lane: 0, dir: -1 });
  const s1 = peds.snapshot();
  eq(s1.count, 1);
  near(s1.nearest, 5, 0.01, 'nearest = 5m');
  ok(typeof s1.spawnEnabled === 'boolean' && typeof s1.enabled === 'boolean');
});

// ---------------------------------------------------------------- 8) 投影（世界锚点 → 屏幕）
/** 合成透视相机：视线朝 -Z，原点在 (0,0,0)，FOV 60°，1280×720 */
function makeCam() {
  const f = 1 / Math.tan((60 * Math.PI) / 360);
  const aspect = 1280 / 720;
  const near = 0.1, far = 100;
  const proj = new Float32Array(16);
  proj[0] = f / aspect; proj[5] = f;
  proj[10] = (far + near) / (near - far); proj[11] = -1;
  proj[14] = (2 * far * near) / (near - far);
  const view = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  return {
    matrixWorldInverse: { elements: view },
    projectionMatrix: { elements: proj },
  };
}

test('投影：人影头部世界锚点 → 屏幕坐标（正前方偏上）', () => {
  const cam = makeCam();
  const anchor = { x: 0, y: 1.6, z: -5 };            // 正前方 5m、比眼高 1.6m 处
  const s = projectWorld(cam, anchor.x, anchor.y, anchor.z);
  ok(s.visible, '可见');
  near(s.x, 640, 1.0, '水平居中（±1px）');
  ok(s.y > 100 && s.y < 320, `在屏幕上半部（y=${s.y.toFixed(1)}）`);
  // 偏右的锚点 → 偏右
  const sr = projectWorld(cam, 1.2, 1.6, -5);
  ok(sr.x > s.x + 50, '偏右锚点投影更右');
  // 身后 → 不可见（返回中心兜底）
  const behind = projectWorld(cam, 0, 1.6, 5);
  eq(behind.visible, false, '身后锚点不可见');
  near(behind.x, 640); near(behind.y, 360);
});

test('投影：projectAnchor 纯函数封装（subtitles.js 导出）', () => {
  const cam = makeCam();
  const s = projectAnchor(cam, { x: 0, y: 1.6, z: -5 });
  ok(s && s.visible, '返回可见投影');
  eq(projectAnchor(cam, null), null, '空锚点 → null');
  eq(projectAnchor(cam, { x: NaN, y: 1, z: 1 }), null, 'NaN 锚点 → null');
  // 撞人事件里的锚点直接可投影（端到端：event.anchor → 屏幕）
  const player = makePlayer();
  const peds = new Pedestrians({ world: makeWorld(), player, seed: 55 });
  peds.autoSpawn = false;
  const ped = peds.forceSpawn({ dx: 3.0, lane: 0, dir: -1, speed: 1.2 });
  let ev = [];
  for (let i = 0; i < 240 && ev.length === 0; i++) ev = step(peds, player, { speedX: 2.5 });
  ok(ev.length === 1, '取到撞击事件');
  // 用事件锚点构造一个"相机在玩家眼位看向 -Z"的世界投影（把锚点旋转到 -Z 方向）
  const dx = ev[0].anchor.x - player.pos.x;
  const cam2 = makeCam();
  const view2 = new Float32Array(cam2.matrixWorldInverse.elements);
  // 简化：把锚点平移到 (0, dy, dz<0) 再投影，验证链路不抛且可见
  const local = { x: 0, y: ev[0].anchor.y - (player.feet + 1.62), z: -Math.abs(dx) };
  const s2 = projectWorld(cam2, local.x, local.y, local.z);
  ok(s2.visible && Number.isFinite(s2.x) && Number.isFinite(s2.y), '撞击锚点可投影到屏幕');
  ok(ped.active, '灰影仍在场');
});

// ---------------------------------------------------------------- 9) 静态不变量：撞人绝不触发 trip
test('静态：pedestrians/impact 不 import 剧情/trip，撞人绝不触发 trip（U16）', () => {
  const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const pedSrc = src('../../src/actors/pedestrians.js');
  const impSrc = src('../../src/actors/impact.js');
  for (const [name, s] of [['pedestrians.js', pedSrc], ['impact.js', impSrc]]) {
    ok(!/from\s+['"][^'"]*(trip|director|narrative)/.test(s), `${name} 不 import trip/director/narrative`);
    ok(!/import\s*\(\s*['"][^'"]*(trip|director|narrative)/.test(s), `${name} 无动态 import trip/director/narrative`);
    ok(!/\btriggerTrip\b/.test(s), `${name} 无 triggerTrip`);
    ok(!/\btrip\s*\.\s*begin\b/.test(s), `${name} 无 trip.begin`);
    ok(!/\bbeginTrip\b/.test(s), `${name} 无 beginTrip`);
  }
  // impact.js 四件套接口都在（镜头/手机/字幕/音频）
  ok(/camera\.impact/.test(impSrc) && /\.shake\(/.test(impSrc) && /\.emit\(/.test(impSrc) && /\.cue\('impact'/.test(impSrc),
    'impact.js 编排 镜头+手机+字幕+音频');
});


// ============================================================ Round11：剪影拖影（弃粒子）+ 生成/消失稳定
test('R11 渲染路径：弃用 Points 点云，改 lab SkinnedMesh 静态剪影拖影', () => {
  const src = readFileSync('src/actors/pedestrians.js', 'utf8');
  ok(!/new THREE\.Points/.test(src), '无 Points 点云渲染');
  ok(!/LAB_POINTS_VERT|LAB_POINTS_FRAG/.test(src), '无粒子 shader');
  ok(/MeshStandardMaterial/.test(src), '剪影用受光材质 MeshStandardMaterial');
  eq(LAB_RENDER.mode, 'lab-silhouette-afterimage', '渲染模式 lab-silhouette-afterimage');
  eq(LAB_RENDER.afterimage, 'frozen-skinned-silhouette', '静态剪影拖影');
  ok(PED.AFTER_MIN >= 0.10 && PED.AFTER_MAX <= 0.30, `留影间隔 ${PED.AFTER_MIN}–${PED.AFTER_MAX}s`);
  ok(PED.AFTER_LIFE_MIN >= 1.5 && PED.AFTER_LIFE_MAX <= 3.0, `淡出 ${PED.AFTER_LIFE_MIN}–${PED.AFTER_LIFE_MAX}s`);
  ok(PED.GHOSTS_PER_NPC >= 6 && PED.GHOSTS_PER_NPC <= 10, `每 NPC 影子池 ${PED.GHOSTS_PER_NPC}`);
  ok(PED.GHOST_TOTAL_MAX <= 32, `影子总数上限 ${PED.GHOST_TOTAL_MAX}≤32`);
});

testAsync('R11 lab 完整系统：25 clips + Layered D/IK，手臂/脚姿态自然（node 可跑）', async () => {
  const lab = await initLabFull();
  eq(lab.extraClips, 25, 'clips-cmu 全部 25 条');
  ok(lab.rt.char.db.order.length >= 29, `动作库 ${lab.rt.char.db.order.length} 条`);
  eq(lab.rt.info.n, 49, 'soldier 49 骨');
  eq(lab.rt.fwdSign, -1, 'soldier forward -Z');
  ok(Math.abs(lab.rt.height - 1.832203) < 1e-4, 'soldier 身高');
  const anim = createNPCAnimator(lab, 0.37);
  for (let f = 0; f < 90; f++) stepNPCAnimator(anim, DT, 1.15, -1, 0.37);
  const skinned = (anim.clone.skinnedList || []).sort((x, y) => y.geometry.attributes.position.count - x.geometry.attributes.position.count);
  ok(skinned.length >= 1 && skinned[0].geometry.attributes.position.count >= 7000, `平滑蒙皮 ${skinned[0].geometry.attributes.position.count} verts`);
  ok(skinned[0].skeleton.bones.length === 49, '蒙皮绑定 49 骨');
  ok(anim.bones.some((x) => x.name.includes('Foot')) && anim.bones.some((x) => x.name.includes('Hand')), '含手/脚骨（IK 可用）');
  let badQ = 0;
  for (const x of anim.bones) if (!Number.isFinite(x.quaternion.x + x.quaternion.y + x.quaternion.z + x.quaternion.w)) badQ++;
  eq(badQ, 0, '骨骼姿态全有限');
});

testAsync('R11 剪影影子：3D SkinnedMesh 副本、冻结姿态、受光剪影材质、池化复用、1.5–3s 淡出', async () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, 1280 / 720, .1, 300);
  const player = makePlayer();
  camera.position.set(player.pos.x, player.pos.y + 1.6, player.pos.z);
  camera.updateMatrixWorld();
  const peds = new Pedestrians({ scene, camera, player, world: makeWorld(), seed: SEED, allowHeadless: true });
  peds.autoSpawn = false;
  peds.setSpawnEnabled(false);
  await peds._labReady;
  const ped = peds.forceSpawn({ dx: 16, lane: 0, dir: -1, speed: 1.2, height: 1.75 });
  ok(!!ped, 'forceSpawn 成功');
  // 推进 2s 生成影子
  for (let f = 0; f < 120; f++) peds.update(DT, { t: 40 + f * DT });
  const snap = peds.snapshot();
  eq(snap.render.mode, 'lab-silhouette-afterimage', 'snapshot 模式');
  eq(snap.render.liveVisible, false, 'live 身体不可见（只有影子）');
  ok(snap.render.ghosts.total > 0 && snap.render.ghosts.total <= PED.GHOSTS_PER_NPC, `影子池 ${snap.render.ghosts.total}`);
  ok(snap.render.ghosts.active > 0, `活动影子 ${snap.render.ghosts.active}`);
  const vis = ped.visual;
  ok(!!vis && vis.ghosts.length >= 2, '影子池对象存在');
  const g = vis.ghosts.find((x) => x.active);
  ok(!!g, '有活动影子');
  // 3D SkinnedMesh 副本
  let skinnedCount = 0, meshes = 0;
  g.root.traverse((o) => { if (o.isMesh) meshes++; if (o.isSkinnedMesh) skinnedCount++; });
  ok(skinnedCount >= 1, `影子是真 SkinnedMesh（${skinnedCount}）`);
  ok(g.bones.length === 49, '影子独立骨骼 49（soldier）');
  ok(vis.ghosts[0].blur.length === PED.BLUR_COPIES - 1, '方向模糊子副本数');
  ok(meshes >= 1, '影子有网格');
  // 受光剪影材质 + 场景光照/雾/深度规则
  const mat = g.mat;
  ok(mat && mat.isMeshStandardMaterial, 'MeshStandardMaterial 受光材质');
  ok(mat.transparent === true, '透明淡出');
  ok(mat.depthTest === true, '受场景深度遮挡');
  ok(mat.color.r < 0.3, '深色剪影颜色');
  ok(g.root.parent === scene, '影子在主场景（不是独立浮层）');
  // 冻结：live 继续走，影子骨骼不变
  const q0 = g.bones[0].quaternion.clone();
  for (let f = 0; f < 60; f++) peds.update(DT, { t: 42 + f * DT });
  const q1 = g.bones[0].quaternion;
  near(q0.x, q1.x, 1e-9, '影子骨骼被冻结（x）');
  near(q0.y, q1.y, 1e-9, '影子骨骼被冻结（y）');
  // 淡出：推进 >3.2s，活动影子减少/消失
  const activeBefore = peds.snapshot().render.ghosts.active;
  for (let f = 0; f < 220; f++) peds.update(DT, { t: 45 + f * DT });
  const activeAfter = peds.snapshot().render.ghosts.active;
  ok(activeAfter <= activeBefore, `影子随时间淡出（${activeBefore}→${activeAfter}）`);
  // 池化：影子对象数量不随时间增长
  const total = peds.snapshot().render.ghosts.total;
  for (let f = 0; f < 120; f++) peds.update(DT, { t: 48 + f * DT });
  eq(peds.snapshot().render.ghosts.total, total, '影子池复用（不新建）');
  peds.dispose();
  eq(scene.children.length, 0, 'dispose 清理影子模型');
});

testAsync('R11 生成/消失稳定：远距+视野外刷新；仅远且久未见才消失；进视野取消淡出', async () => {
  // 生成距离/人口/多列双向/间距
  const player = makePlayer();
  const peds = new Pedestrians({ world: makeWorld(), player, seed: 4242 });
  peds.update(DT, { t: 0 });
  const spawnSnap = peds.snapshot();
  ok(spawnSnap.count >= 4 && spawnSnap.count <= 5, `目标人口 ${spawnSnap.count}（4–5）`);
  for (const ped of peds.peds.filter((x) => x.active)) {
    const dist = Math.abs(ped.x - player.pos.x);
    ok(dist >= PED.SPAWN_MIN - 0.05, `生成距离 ${dist.toFixed(1)}m ≥14m`);
  }
  for (let i = 0; i < 3 * 60; i++) peds.update(DT, { t: i * DT });
  const snap = peds.snapshot();
  const act = peds.peds.filter((x) => x.active);
  ok(new Set(act.map((x) => x.dir)).size >= 2, '双向分布');
  ok(new Set(act.map((x) => Math.round(x.baseLane * 100))).size >= 2, '多列分布');
  // 消失规则：视野内不淡出；远处+久未见才淡出；靠近/进视野取消
  peds.autoSpawn = false;
  peds.clear();
  peds.setSpawnEnabled(false);
  const ped = peds.forceSpawn({ dx: 20, lane: 0, dir: 1, speed: 1.0 });
  // 远离视野（无相机 fallback: |x|<18 内才算可见）→ 20m 外；连续未见 0.8s 后允许淡出
  for (let i = 0; i < 90; i++) peds.update(DT, { t: i * DT });
  ok(ped.fading || !ped.active || ped.alpha < 1, '远离视野+久未见后开始淡出');
  // 玩家靠近（<13m）→ 取消淡出，保留
  ped.fading = false; ped.alpha = 1;
  player.pos.x = ped.x - 10;
  ped.dir = -1;
  for (let i = 0; i < 60; i++) peds.update(DT, { t: i * DT });
  ok(ped.active && !ped.fading, '玩家靠近时取消淡出并保留');
  // 视野内（10m）即使 leave 也不淡出
  ped.leave = true;
  for (let i = 0; i < 120; i++) peds.update(DT, { t: i * DT });
  ok(ped.active && !ped.fading, '视野内不中途消失');
  // 确定性 seed：同 seed 初始人口/位置/方向一致
  const mk = (seed) => {
    const pl = makePlayer();
    const p = new Pedestrians({ world: makeWorld(), player: pl, seed });
    for (let i = 0; i < 120; i++) p.update(DT, { t: i * DT });
    return p.peds.filter((x) => x.active).map((x) => [x.x.toFixed(3), x.z.toFixed(3), x.dir, x.baseLane.toFixed(3)]);
  };
  const A = mk(777), B = mk(777);
  eq(A.length, B.length, '同 seed 生成数量一致');
  let same = true;
  for (let i = 0; i < A.length; i++) if (A[i].join('|') !== B[i].join('|')) same = false;
  ok(same, '同 seed 生成位置/方向/车道一致');
});


// ============================================================ R12：方向模糊 + 18Hz 随机低强度闪烁
test('R12 方向模糊：每影子 3 份（主+2 子副本）、消散中向后拉长', () => {
  eq(PED.BLUR_COPIES, 3, '每影子 3 份');
  ok(PED.BLUR_OFFSET > 0 && PED.BLUR_GROW > 0, '后向偏移/拉长参数为正');
  ok(PED.BLUR_ALPHA[1] < 0.5 && PED.BLUR_ALPHA[2] < 0.5, '子副本低 alpha');
  ok(PED.BLUR_GROW > PED.BLUR_OFFSET, '消散期间偏移持续增加');
});

test('R12 18Hz 闪烁：15–21Hz、±5–15%、每影子独立相位', () => {
  ok(PED.FLICKER_MIN_HZ >= 15 && PED.FLICKER_MAX_HZ <= 21, '频率 15–21Hz');
  ok(PED.FLICKER_AMP_MIN >= 0.05 && PED.FLICKER_AMP_MAX <= 0.15, '幅度 ±5–15%');
  const src = readFileSync('src/actors/pedestrians.js', 'utf8');
  ok(/flickerF = PED\.FLICKER_MIN_HZ/.test(src), '阴影独立随机频率');
  ok(/flickerP = this\._rng\(\) \* Math\.PI \* 2/.test(src), '每影子独立相位');
});

await reportAsync();
