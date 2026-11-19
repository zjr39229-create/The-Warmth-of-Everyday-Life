// Round4 8.5（task-29）：电量清零 → 必生成可下楼梯 + 坠落点长井道预加载
//   world.ensureFallStair / preloadShaft / preloadStep / shaftReady / fallInfo / clearFallState
//
// 用法：node test/unit/world-fall-stair.mjs
import { test, check, eq, near, ok, report } from './_lib.mjs';
import * as THREE from 'three';
import { World } from '../../src/world/stream.js';
import { isStairColumn, columnKind, columnOverride } from '../../src/world/layout.js';
import { CFG } from '../../src/config.js';

const CH = CFG.chunk;      // 24
const FH = CFG.floorH;     // 4.2
const Z = 14;

/** 建世界并加载到稳定（玩家站在 x, feet 处） */
function makeWorld(x = 12, feet = 3 * FH) {
  const world = new World(new THREE.Scene());
  let n = 0;
  while ((world.pending() > 0 || world.chunks.size === 0) && n < 400) { world.update(x, feet, Z); n++; }
  world.update(x, feet, Z);
  return { world, settleFrames: n };
}

const key = (w, cx, f) => w.key(cx, 0, f);

// ---------------------------------------------------------------------------
// ① 任意列 / 任意朝向都能确保楼梯列 + fallColumn
// ---------------------------------------------------------------------------
test('① ensureFallStair：任意列/朝向都返回楼梯列 + fallColumn/target/floor', () => {
  const { world } = makeWorld();
  let cases = 0;
  let forcedCount = 0;
  for (let cx = -7; cx <= 7; cx++) {
    for (const dir of [1, -1]) {
      const x = (cx + 0.5) * CH;
      const feet = (3 + (cx % 3)) * FH;   // 不同楼层也测
      const r = world.ensureFallStair({ x, z: Z, feet, dirX: dir, dirZ: 0 });
      const pf = Math.floor((feet + 0.4) / FH);
      cases++;
      ok(r.ok === true, `① cx=${cx} dir=${dir} ok`);
      ok(Number.isInteger(r.column), `① cx=${cx} dir=${dir} column 是整数列号`);
      ok(isStairColumn(r.column), `① cx=${cx} dir=${dir} column=${r.column} 是楼梯列（${columnKind(r.column)}）`);
      eq(r.cx, r.column, '① cx 与 column 一致');
      eq(r.floor, pf, `① floor=${pf}`);
      if (r.forced) forcedCount++;
      check(`① 强制覆盖时该列已被改成 stair（forced=${r.forced}）`,
        r.forced ? (isStairColumn(r.column) && columnOverride(r.column) === 'stair') : true,
        `columnKind=${columnKind(r.column)}`);
      check(`① target 世界坐标有效（列中心 x / floor 地面 y / 楼梯口 z）`,
        Number.isFinite(r.target.x) && Math.abs(r.target.x - (r.column + 0.5) * CH) < 1e-6
        && Number.isFinite(r.target.y) && Math.abs(r.target.y - pf * FH) < 1e-6
        && Math.abs(r.target.z - (CH / 2 + 2.68)) < 1e-6,
        JSON.stringify(r.target));
      const info = world.fallInfo();
      ok(info.active === true && info.column === r.column && info.floor === pf, `① fallInfo 已标记 fallColumn=${r.column} floor=${pf}`);
      // 前方 1–2 列内（或当前列已是楼梯列）
      const pcx = Math.floor(x / CH);
      const ahead = (r.column - pcx) * dir;
      ok(ahead === 0 || (ahead >= 1 && ahead <= 2), `① 楼梯列在正前 1–2 列内（pcx=${pcx} col=${r.column} dir=${dir} ahead=${ahead}）`);
    }
  }
  // 朝水平分量为 0（朝 ±z）也要有兜底
  const rz = world.ensureFallStair({ x: 60, z: Z, feet: 3 * FH, dirX: 0, dirZ: -1 });
  ok(rz.ok === true && isStairColumn(rz.column), '① dirX=0,dirZ=-1 也有兜底楼梯列');
  ok(cases === 30, `① 共测 ${cases} 组（任意列/朝向）`);
  ok(forcedCount <= 6, `① 强制覆盖仅少量布局特例（atrium 覆盖列），共 ${forcedCount}/30`);
});

// ---------------------------------------------------------------------------
// ② preloadShaft：24 层在预算内分帧完成，单帧生成不超过 1 chunk，≥20 层在 ~0.35s 内
// ---------------------------------------------------------------------------
test('② preloadShaft：24 层分帧完成、每帧 ≤1 chunk、首批 ≥20 层快于 0.6s', () => {
  const { world } = makeWorld();
  const r = world.ensureFallStair({ x: 12, z: Z, feet: 3 * FH, dirX: 1, dirZ: 0 });
  const top = r.floor;
  const p0 = world.preloadShaft({ cx: r.column, floors: 24, budgetMsPerFrame: 4 });
  ok(p0.ok === true && p0.column === r.column && p0.topFloor === top && p0.floors === 24, JSON.stringify(p0));
  let frames = 0;
  let first20 = -1;
  let maxBuilt = 0;
  let maxFrameMs = 0;
  let maxChunkMs = 0;
  while (frames < 90 && !world.fallInfo().done) {
    world.update(12, 3 * FH, Z);
    frames++;
    maxBuilt = Math.max(maxBuilt, world.stats.fallLastBuilt);
    maxFrameMs = Math.max(maxFrameMs, world.stats.fallLastMs);
    maxChunkMs = Math.max(maxChunkMs, world.stats.genMs);
    if (first20 < 0 && world.fallInfo().readyFloors >= 20) first20 = frames;
  }
  const info = world.fallInfo();
  eq(info.readyFloors, 24, '② 24 层全部就绪（向下连续）');
  eq(info.done, true, '② done=true');
  eq(info.readyTo, top - 24, '② readyTo = topFloor-24');
  check('② 分帧完成（≤60 帧 / ~1s）', frames > 0 && frames <= 60, `frames=${frames}`);
  check('② 每帧最多 1 个井道 chunk（不批量卡帧）', maxBuilt <= 1, `maxBuilt=${maxBuilt}`);
  check('② 单帧耗时不超过单 chunk 生成成本（预算只在开始下一块前检查）',
    maxFrameMs <= Math.max(CFG.genBudgetMs, maxChunkMs) + 3,
    `maxFrameMs=${maxFrameMs.toFixed(2)} maxChunkMs=${maxChunkMs.toFixed(2)} budget=${CFG.genBudgetMs}`);
  check('② drained 前首批 ≥20 层就绪（~0.6s 内）', first20 > 0 && first20 <= 36, `first20=${first20} frames (~${(first20 / 60).toFixed(2)}s)`);
  // 每层 chunk 真实存在（含楼梯/楼板/墙）
  let missing = 0;
  for (let k = 1; k <= 24; k++) if (!world.chunks.has(key(world, r.column, top - k))) missing++;
  eq(missing, 0, '② 24 层 chunk 均真实生成');
  eq(world.shaftReady(), 24, '② shaftReady()=24');
  const rec = world.chunks.get(key(world, r.column, top - 2));
  ok(!!rec && rec.type === 'stair', '② 井道内 chunk 类型为 stair（可直接下坠）');
});

// ---------------------------------------------------------------------------
// ③ 幂等：重复 preloadShaft 不重建已有层；update 不再产生井道生成
// ---------------------------------------------------------------------------
test('③ preloadShaft 幂等：重复调用 pending=0，不再生成/不重复计层', () => {
  const { world } = makeWorld();
  const r = world.ensureFallStair({ x: 12, z: Z, feet: 3 * FH, dirX: 1, dirZ: 0 });
  world.preloadShaft({ cx: r.column, floors: 24, budgetMsPerFrame: 4 });
  let frames = 0;
  while (frames < 90 && !world.fallInfo().done) { world.update(12, 3 * FH, Z); frames++; }
  const builtOnce = world.stats.fallBuilt;
  const chunksOnce = world.chunks.size;
  const p1 = world.preloadShaft({ cx: r.column, floors: 24, budgetMsPerFrame: 4 });
  ok(p1.ok === true && p1.pending === 0 && p1.done === true && p1.ready === 24, JSON.stringify(p1));
  for (let i = 0; i < 5; i++) world.update(12, 3 * FH, Z);
  eq(world.stats.fallBuilt, builtOnce, '③ 重复调用后不再生成井道 chunk');
  eq(world.chunks.size, chunksOnce, '③ chunk 数量不变（无重复加载）');
  eq(world.fallInfo().readyFloors, 24, '③ readyFloors 保持 24');
});

// ---------------------------------------------------------------------------
// ④ clearFallState / 确定性：清空后 fallInfo 无状态；同输入重建同一列/target
// ---------------------------------------------------------------------------
test('④ clearFallState + 确定性：清空恢复 inactive；同输入复现同列/target/层数', () => {
  const { world } = makeWorld();
  const r1 = world.ensureFallStair({ x: 12, z: Z, feet: 3 * FH, dirX: 1, dirZ: 0 });
  world.preloadShaft({ cx: r1.column, floors: 12, budgetMsPerFrame: 4 });
  let n = 0;
  while (n < 40 && !world.fallInfo().done) { world.update(12, 3 * FH, Z); n++; }
  const snap1 = world.fallInfo();
  eq(world.clearFallState(), true, '④ clearFallState 返回 true');
  const cleared = world.fallInfo();
  ok(cleared.active === false && cleared.column === null && cleared.readyFloors === 0, JSON.stringify(cleared));
  // 同输入重建：列/楼层/target/层数完全一致（确定性）
  const r2 = world.ensureFallStair({ x: 12, z: Z, feet: 3 * FH, dirX: 1, dirZ: 0 });
  eq(r2.column, r1.column, '④ 确定性：同输入得到同一楼梯列');
  eq(r2.floor, r1.floor, '④ 确定性：同一楼层');
  eq(JSON.stringify(r2.target), JSON.stringify(r1.target), '④ 确定性：同一 target 世界坐标');
  const p2 = world.preloadShaft({ cx: r2.column, floors: 12, budgetMsPerFrame: 4 });
  eq(p2.topFloor, snap1.floor, '④ 同输入 topFloor 一致');
  eq(p2.floors, 12, '④ 层数一致');
});

// ---------------------------------------------------------------------------
// ⑤ 井道卸载保护：玩家下落到低层时，fall 列 [topFloor-24, topFloor] 不被 unloadFar 卸载
// ---------------------------------------------------------------------------
test('⑤ 坠落期间井道 chunk 不被卸载（玩家跨 12 层后仍存在）', () => {
  const { world } = makeWorld();
  const r = world.ensureFallStair({ x: 12, z: Z, feet: 3 * FH, dirX: 1, dirZ: 0 });
  const top = r.floor;
  world.preloadShaft({ cx: r.column, floors: 24, budgetMsPerFrame: 4 });
  let n = 0;
  while (n < 90 && !world.fallInfo().done) { world.update(12, 3 * FH, Z); n++; }
  eq(world.fallInfo().readyFloors, 24, '⑤ 预载完成');
  const probeFloor = top - 20;
  ok(world.chunks.has(key(world, r.column, probeFloor)), `⑤ 预载后 ${r.column},${probeFloor} 存在`);
  // 模拟坠落经过 12 层：玩家 pf 下移，update 会触发 rebuildDesired/unloadFar
  const lowFeet = (top - 12) * FH;
  for (let i = 0; i < 6; i++) world.update(12, lowFeet, Z);
  ok(world.chunks.has(key(world, r.column, probeFloor)), `⑤ 下落到 f=${top - 12} 后 ${r.column},${probeFloor} 仍在（未被卸载）`);
  ok(world.chunks.has(key(world, r.column, top - 1)), '⑤ 顶层井道 chunk 仍在');
  eq(world._isFallKey(key(world, r.column, probeFloor)), true, '⑤ _isFallKey 保护判定为 true');
  ok(world._isFallKey(key(world, r.column + 3, probeFloor)) === false, '⑤ 非该列不受保护');
});

report();
