// Round4 8.5（task-29）：电量清零 → 必生成可下楼梯 + 坠落点长井道预加载
//   world.ensureFallStair / preloadShaft / preloadStep / shaftReady / fallInfo / clearFallState
//
// 用法：node test/unit/world-fall-stair.mjs
import { test, check, eq, near, ok, report } from './_lib.mjs';
import * as THREE from 'three';
import { World } from '../../src/world/stream.js';
import { isStairColumn, columnKind, columnOverride, clearColumnKind } from '../../src/world/layout.js';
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

/** COLUMN_OVERRIDE 是模块级全局：跨 test 清理，保证每个 test 从正常布局开始 */
function resetColumnOverrides() {
  for (let cx = -48; cx <= 48; cx++) clearColumnKind(cx);
}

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

// ---------------------------------------------------------------------------
// ⑥ R13-B forceStairNearPlayer：任意列/朝向都能在 1 列内得到 stair 列 + fallInfo target
// ---------------------------------------------------------------------------
test('⑥ forceStairNearPlayer：任意列/朝向 1 列内得到楼梯列 + target/fallInfo', () => {
  resetColumnOverrides();
  const { world } = makeWorld(60, 3 * FH);   // cx2（非楼梯），朝 +x 时 cx3 也非楼梯 → 会触发 force
  let cases = 0, forcedCases = 0, rebuiltCases = 0;
  for (let cx = -6; cx <= 6; cx++) {
    for (const dir of [1, -1]) {
      const x = (cx + 0.5) * CH;
      const feet = (3 + (cx % 3)) * FH;
      const floor = Math.floor((feet + 0.4) / FH);
      const r = world.forceStairNearPlayer({ x, z: Z, feet, dirX: dir, dirZ: 0, floors: 8 });
      cases++;
      ok(r.ok === true, `⑥ cx=${cx} dir=${dir} ok`);
      ok(isStairColumn(r.column), `⑥ cx=${cx} dir=${dir} 返回列 ${r.column} 是 stair`);
      const pcx = Math.floor(x / CH);
      const ahead = (r.column - pcx) * dir;
      ok(ahead === 0 || ahead === 1, `⑥ 列在当前/正前 1 列内（pcx=${pcx} col=${r.column} dir=${dir}）`);
      eq(r.cx, r.column, '⑥ cx=column');
      eq(r.floor, floor, `⑥ floor=${floor}`);
      if (r.forced) forcedCases++;
      if (r.rebuilt) rebuiltCases++;
      check('⑥ target 有效（列中心/floor 地面/楼梯口 z=CH/2+2.68）',
        Number.isFinite(r.target.x) && Math.abs(r.target.x - (r.column + 0.5) * CH) < 1e-6
        && Math.abs(r.target.y - floor * FH) < 1e-6
        && Math.abs(r.target.z - (CH / 2 + 2.68)) < 1e-6, JSON.stringify(r.target));
      const info = world.fallInfo();
      ok(info.active === true && info.column === r.column && info.target
        && Math.abs(info.target.x - r.target.x) < 1e-9, `⑥ fallInfo 标记 column=${r.column} target 一致`);
      // 幂等：同输入重复调用不重建、target 不变
      const r2 = world.forceStairNearPlayer({ x, z: Z, feet, dirX: dir, dirZ: 0, floors: 8 });
      ok(r2.ok === true && r2.rebuilt === false && r2.rebuildMs === 0, '⑥ 重复调用幂等（无重建）');
      ok(JSON.stringify(r2.target) === JSON.stringify(r.target), '⑥ 重复调用 target 不变');
    }
  }
  ok(cases === 26, `⑥ 共测 ${cases} 组`);
  ok(forcedCases >= 1 || rebuiltCases >= 1, `⑥ 至少覆盖一次 force/rebuild 分支（forced=${forcedCases} rebuilt=${rebuiltCases}）`);
  // 非走廊位置拒绝（防误调用把布局改坏）
  const bad = world.forceStairNearPlayer({ x: 60, z: 2, feet: 3 * FH, dirX: 1, dirZ: 0 });
  ok(bad.ok === false && bad.reason === 'not-corridor', '⑥ z 不在走廊带 → ok:false reason=not-corridor');
  resetColumnOverrides();
});

// ---------------------------------------------------------------------------
// ⑦ forceStairNearPlayer → 24 层预载 + 墙边开口可用（无阻挡） + fall target 可用
// ---------------------------------------------------------------------------
test('⑦ force 后 24 层预载完成、楼梯口可走进（北墙开口无阻挡）、target 可用于硬保底', () => {
  resetColumnOverrides();
  const { world } = makeWorld(60, 3 * FH);   // cx2 非楼梯，朝 +x → cx3 强改
  const r = world.forceStairNearPlayer({ x: 60, z: Z, feet: 3 * FH, dirX: 1, dirZ: 0, floors: 24 });
  ok(r.ok === true && r.column === 3 && r.forced === true && r.rebuilt === true, `⑦ 强制建成 cx3（rebuild=${r.rebuildMs}ms）`);
  check('⑦ 同步重建成本可控（一次 ≤80ms）', r.rebuildMs >= 0 && r.rebuildMs <= 80, `rebuildMs=${r.rebuildMs}`);
  const floor = r.floor;
  const mouthKey = world.key(r.column, 0, floor);
  const mouth = world.chunks.get(mouthKey);
  ok(!!mouth && mouth.type === 'stair', '⑦ 楼梯口 chunk 类型 = stair');
  ok(!!mouth.stairBox && mouth.stairBox.maxZ >= 13.55, '⑦ stairBox 覆盖北侧井道（z≥13.55）');
  ok(world.isOnStairs(r.target.x, 14.2, floor * FH + 0.05), '⑦ 楼梯口地面 isOnStairs=true（可站立）');
  const blocked = world.segmentBlocked(r.target.x, floor * FH + 0.9, CH / 2, r.target.x, floor * FH + 0.9, r.target.z - 0.3);
  ok(blocked === false, '⑦ 走廊→楼梯口路径无 solid 阻挡（北墙开口可用）');
  // 预载 24 层
  let frames = 0, maxBuilt = 0, maxFallMs = 0, maxChunkMs = 0, first20 = -1;
  while (frames < 90 && !world.fallInfo().done) {
    world.update(60, 3 * FH, Z);
    frames++;
    maxBuilt = Math.max(maxBuilt, world.stats.fallLastBuilt);
    maxFallMs = Math.max(maxFallMs, world.stats.fallLastMs);
    maxChunkMs = Math.max(maxChunkMs, world.stats.genMs);
    if (first20 < 0 && world.fallInfo().readyFloors >= 20) first20 = frames;
  }
  const info = world.fallInfo();
  eq(info.readyFloors, 24, '⑦ 24 层井道就绪');
  eq(info.done, true, '⑦ done=true');
  eq(world.shaftReady(), 24, '⑦ shaftReady()=24');
  check('⑦ 分帧完成（≤60 帧）且每帧 ≤1 chunk', frames <= 60 && maxBuilt <= 1, `frames=${frames} maxBuilt=${maxBuilt}`);
  check('⑦ 单帧耗时 ≤ max(genBudget, 单块生成)+3ms', maxFallMs <= Math.max(CFG.genBudgetMs, maxChunkMs) + 3,
    `maxFallMs=${maxFallMs.toFixed(2)} maxChunkMs=${maxChunkMs.toFixed(2)}`);
  check('⑦ 首批 ≥20 层 ≤36 帧', first20 > 0 && first20 <= 36, `first20=${first20}`);
  eq(info.target.x, r.target.x, '⑦ fallInfo target.x = 返回 target（硬保底直接可用）');
  eq(info.target.z, r.target.z, '⑦ fallInfo target.z = 返回 target');
});

// ---------------------------------------------------------------------------
// ⑧ clearFallState 恢复被强改列布局（seek 确定性）+ 同输入复现同列/target
// ---------------------------------------------------------------------------
test('⑧ clearFallState 恢复布局 override + 同输入复现同列/target', () => {
  resetColumnOverrides();
  const { world } = makeWorld(60, 3 * FH);   // cx2
  const beforeStair = isStairColumn(3), beforeOverride = columnOverride(3);
  const r1 = world.forceStairNearPlayer({ x: 60, z: Z, feet: 3 * FH, dirX: 1, dirZ: 0, floors: 12 });
  ok(r1.forced === true && r1.rebuilt === true, '⑧ 首次调用强制重建');
  eq(isStairColumn(3), true, '⑧ 强改后 cx3 是 stair');
  eq(columnOverride(3), 'stair', '⑧ layout override=stair');
  let n = 0;
  while (n < 20 && !world.fallInfo().done) { world.update(60, 3 * FH, Z); n++; }
  eq(world.clearFallState(), true, '⑧ clearFallState 返回 true');
  eq(world.fallInfo().active, false, '⑧ clear 后 fallInfo inactive');
  eq(columnOverride(3), null, '⑧ clear 后 override 已清（布局恢复）');
  eq(isStairColumn(3), beforeStair, `⑧ clear 后 cx3 恢复原始布局（before=${beforeStair}）`);
  const r2 = world.forceStairNearPlayer({ x: 60, z: Z, feet: 3 * FH, dirX: 1, dirZ: 0, floors: 12 });
  eq(r2.column, r1.column, '⑧ 同输入复现同列');
  eq(r2.floor, r1.floor, '⑧ 同输入复现同 floor');
  eq(JSON.stringify(r2.target), JSON.stringify(r1.target), '⑧ 同输入复现同 target');
  const p2 = world.preloadShaft({ cx: r2.column, floors: 12, budgetMsPerFrame: 4 });
  eq(p2.topFloor, r2.floor, '⑧ 复现同 topFloor');
  eq(p2.floors, 12, '⑧ 层数一致');
  eq(beforeOverride, null, '⑧ 初始 override 为 null（正常布局）');
});

// ---------------------------------------------------------------------------
// ⑨ R14-W preferCurrent：当前列（墙边）立即变 stair —— 允许顶掉已有结构、不传送玩家
// ---------------------------------------------------------------------------
test('⑨ preferCurrent：当前列变 stair、已有结构被替换、fallInfo target/开口可用', () => {
  resetColumnOverrides();
  const { world } = makeWorld(60, 3 * FH);   // cx2 = avenue（非 stair），当前列即墙边列
  const floor = 3;
  const key = world.key(2, 0, floor);
  const beforeRec = world.chunks.get(key);
  const beforeType = beforeRec && beforeRec.type;
  ok(isStairColumn(2) === false, '⑨ 前置：当前列 cx2 不是 stair');
  ok(!!beforeRec && beforeType !== 'stair', `⑨ 前置：已有结构 type=${beforeType}（会被顶掉）`);
  const r = world.forceStairNearPlayer({ x: 60, z: Z, feet: 3 * FH, dirX: 1, dirZ: 0, preferCurrent: true, floors: 24 });
  ok(r.ok === true && r.mode === 'current' && r.column === 2, `⑨ preferCurrent 返回当前列 cx2（column=${r.column} mode=${r.mode}）`);
  eq(r.cx, 2, '⑨ cx=2');
  eq(r.forced, true, '⑨ 当前列被强制改成 stair');
  eq(r.rebuilt, true, '⑨ 发生同步重建（替换已有结构）');
  check('⑨ 重建耗时 ≤30ms（任务目标）', r.rebuildMs <= 30, `rebuildMs=${r.rebuildMs}ms`);
  const afterRec = world.chunks.get(key);
  eq(afterRec && afterRec.type, 'stair', '⑨ 当前列 chunk 已替换为 stair');
  ok(afterRec !== beforeRec, '⑨ 已有 chunk 记录被替换（结构顶掉，不是叠加）');
  eq(isStairColumn(2), true, '⑨ layout override: cx2 → stair');
  eq(columnOverride(2), 'stair', '⑨ columnOverride=stair');
  // fall target 可用：x=当前列中心、y=floor*4.2、z=14.68；可直接给 trip
  check('⑨ target = 当前列楼梯口世界坐标', Number.isFinite(r.target.x)
    && Math.abs(r.target.x - (2 + 0.5) * CH) < 1e-6
    && Math.abs(r.target.y - floor * FH) < 1e-6
    && Math.abs(r.target.z - (CH / 2 + 2.68)) < 1e-6, JSON.stringify(r.target));
  const info = world.fallInfo();
  ok(info.active === true && info.column === 2 && info.target
    && Math.abs(info.target.x - r.target.x) < 1e-9, '⑨ fallInfo target 与返回一致（硬保底可用）');
  // 开口可走/无穿模：目标点可站 + 走廊→楼梯口无 solid 阻挡 + stairBox 覆盖北侧井道
  ok(world.isOnStairs(r.target.x, 14.2, floor * FH + 0.05), '⑨ 楼梯口地面 isOnStairs=true（可走进去）');
  ok(world.segmentBlocked(r.target.x, floor * FH + 0.9, CH / 2, r.target.x, floor * FH + 0.9, r.target.z - 0.3) === false,
    '⑨ 走廊→楼梯口无 solid 阻挡（墙边开口可用/无穿模）');
  ok(!!afterRec.stairBox && afterRec.stairBox.maxZ >= 13.55, '⑨ stairBox 覆盖北侧井道（z≥13.55）');
  // 幂等：重复调用不重建、target 不变
  const r2 = world.forceStairNearPlayer({ x: 60, z: Z, feet: 3 * FH, preferCurrent: true, floors: 24 });
  ok(r2.forced === false && r2.rebuilt === false && r2.rebuildMs === 0, '⑨ 重复调用幂等（无重建）');
  eq(JSON.stringify(r2.target), JSON.stringify(r.target), '⑨ 重复调用 target 不变');
  // 24 层预载
  let frames = 0, maxBuilt = 0, maxFallMs = 0, maxChunkMs = 0, first20 = -1;
  while (frames < 90 && !world.fallInfo().done) {
    world.update(60, 3 * FH, Z);
    frames++;
    maxBuilt = Math.max(maxBuilt, world.stats.fallLastBuilt);
    maxFallMs = Math.max(maxFallMs, world.stats.fallLastMs);
    maxChunkMs = Math.max(maxChunkMs, world.stats.genMs);
    if (first20 < 0 && world.fallInfo().readyFloors >= 20) first20 = frames;
  }
  eq(world.fallInfo().readyFloors, 24, '⑨ 24 层井道就绪');
  eq(world.shaftReady(), 24, '⑨ shaftReady()=24');
  check('⑨ 预载分帧：每帧 ≤1 chunk、单帧 ≤max(genBudget,单块)+3ms、首批20层 ≤36 帧',
    maxBuilt <= 1 && maxFallMs <= Math.max(CFG.genBudgetMs, maxChunkMs) + 3 && first20 > 0 && first20 <= 36,
    `frames=${frames} maxBuilt=${maxBuilt} maxFallMs=${maxFallMs.toFixed(2)} maxChunkMs=${maxChunkMs.toFixed(2)} first20=${first20}`);
  // 当前列已是 stair 时复用（0 成本）：切到 cx1（布局 stair）
  const r3 = world.forceStairNearPlayer({ x: (1 + 0.5) * CH, z: Z, feet: 3 * FH, preferCurrent: true });
  ok(r3.ok === true && r3.column === 1 && r3.forced === false && r3.rebuilt === false && r3.rebuildMs === 0,
    `⑨ 当前列已 stair（cx1）→ 复用不重建（rebuildMs=${r3.rebuildMs}）`);
  // 非走廊位置拒绝
  const bad = world.forceStairNearPlayer({ x: 60, z: 2, feet: 3 * FH, preferCurrent: true });
  ok(bad.ok === false && bad.reason === 'not-corridor', '⑨ 非走廊 z → ok:false reason=not-corridor');
  resetColumnOverrides();
});

// ---------------------------------------------------------------------------
// ⑩ preferCurrent + clearFallState：恢复原结构（seek 确定性）+ 同输入复现
// ---------------------------------------------------------------------------
test('⑩ preferCurrent clearFallState 恢复原结构 + 同输入复现同列/target/topFloor', () => {
  resetColumnOverrides();
  const { world } = makeWorld(60, 3 * FH);   // cx2 avenue
  const floor = 3;
  const beforeType = (world.chunks.get(world.key(2, 0, floor)) || {}).type;
  const beforeKind = columnKind(2);
  const r1 = world.forceStairNearPlayer({ x: 60, z: Z, feet: 3 * FH, preferCurrent: true, floors: 12 });
  eq(world.chunks.get(world.key(2, 0, floor)).type, 'stair', '⑩ 强改后当前列是 stair');
  eq(columnOverride(2), 'stair', '⑩ override 已设置');
  // seek 到更早时间：清状态并恢复原结构
  eq(world.clearFallState(), true, '⑩ clearFallState 返回 true');
  eq(world.fallInfo().active, false, '⑩ clear 后 fallInfo inactive');
  eq(columnOverride(2), null, '⑩ clear 后 override 清除');
  eq(isStairColumn(2), false, '⑩ clear 后 cx2 不再被视作 stair');
  eq(world.chunks.get(world.key(2, 0, floor)).type, beforeType, `⑩ clear 后当前列恢复原结构（${beforeType}）`);
  eq(columnKind(2), beforeKind, '⑩ 列原始 kind 不变');
  // 同输入再次 force → 同列/floor/target/topFloor（确定性）
  const r2 = world.forceStairNearPlayer({ x: 60, z: Z, feet: 3 * FH, preferCurrent: true, floors: 12 });
  eq(r2.column, r1.column, '⑩ 同输入复现同列');
  eq(r2.floor, r1.floor, '⑩ 同输入复现同 floor');
  eq(JSON.stringify(r2.target), JSON.stringify(r1.target), '⑩ 同输入复现同 target');
  const p2 = world.preloadShaft({ cx: r2.column, floors: 12, budgetMsPerFrame: 4 });
  eq(p2.topFloor, r2.floor, '⑩ 复现同 topFloor');
  eq(p2.floors, 12, '⑩ 层数一致');
  eq(r2.mode, 'current', '⑩ mode=current 保持');
  resetColumnOverrides();
});

report();
