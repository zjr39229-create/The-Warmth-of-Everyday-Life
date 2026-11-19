// World.isOnStairs 纯 node 门禁（portable，无浏览器）
//
// 判据（2026-11-17 重构后唯一口径）：**真实楼梯几何 bbox**（generator.stairBoxOf 从踏步
// collider 反推），chunk 类型只做快速排除，**不是判据**。
// 历史 bug：旧口径"整格 24m 都算楼梯"→ 走廊里手机沉底 / 误触发摔倒（U37 / S11）。
//
//   ① 已加载 stair chunk：走廊部分 z=12 必须 false；landing/井道内必须 true（bbox）
//   ② 已加载非 stair chunk：永远 false
//   ③ 未加载时空间兜底：楼梯列 + 井道 z / 本层高度范围内 true；走廊 z 仍 false
//   ④ 边界：bbox 的 z 前缘 13.54 false / 13.62 true；bbox 的 x 外侧 false
//   ⑤ ★ 12240 采样反向覆盖：cx -8..8 × f 0..4 × x 每 1m（24 点/块）× 6 个 z（10.5–13.54）
//      必须**全部 false**（走廊上绝不能被判在楼梯上）
//   ⑥ 交替查询 50 次结果稳定（无历史依赖）
//
// 用法：node test/world-query.mjs
import * as THREE from 'three';
import { World } from '../src/world/stream.js';
import { chunkType } from '../src/world/layout.js';
import { CFG } from '../src/config.js';

const fails = [];
const lines = [];
const check = (n, ok, d = '') => { lines.push(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  ' + d : ''}`); if (!ok) fails.push(n); };
const CH = CFG.chunk, FH = CFG.floorH;
const world = new World(new THREE.Scene());

/** 一次性把查询域内的 chunk 都真的建出来（走 buildChunk 的 stairBox 分支） */
function loadDomain(cxLo, cxHi, fLo, fHi) {
  for (let cx = cxLo; cx <= cxHi; cx++) {
    for (let f = fLo; f <= fHi; f++) {
      const k = world.key(cx, 0, f);
      if (!world.chunks.has(k)) world.load(k);
    }
  }
}
const domain = { cxLo: -8, cxHi: 8, fLo: 0, fHi: 4 };
loadDomain(domain.cxLo, domain.cxHi, domain.fLo, domain.fHi);

const stairCols = [];
const normalCols = [];
for (let cx = domain.cxLo; cx <= domain.cxHi; cx++) {
  const t = chunkType(cx, 0, 3);
  if (t === 'stair') stairCols.push(cx);
  else if (t === 'window' || t === 'classroom' || t === 'avenue') normalCols.push(cx);
}
check('域内已加载 chunk 数量正确', world.chunks.size === (domain.cxHi - domain.cxLo + 1) * (domain.fHi - domain.fLo + 1),
  `chunks=${world.chunks.size} stairCols=${stairCols.join(',')}`);

// ---------------------------------------------------------------------------
// ① 已加载 stair chunk：走廊 false / landing+井道 true（bbox 判据）
// ---------------------------------------------------------------------------
{
  const bad = [];
  for (const cx of stairCols) {
    const ox = (cx + 0.5) * CH;
    for (const f of [0, 1, 2, 3, 4]) {
      const feet = f * FH;
      const rec = world.chunks.get(world.key(cx, 0, f));
      if (!rec || !rec.stairBox) { bad.push({ cx, f, why: 'no stairBox' }); continue; }
      if (world.isOnStairs(ox, 12, feet)) bad.push({ cx, f, why: 'corridor z=12 judged on stairs' });
      if (!world.isOnStairs(ox, 13.75, feet)) bad.push({ cx, f, why: 'landing false' });
      if (!world.isOnStairs(ox, 14.0, feet)) bad.push({ cx, f, why: 'well 14 false' });
      if (!world.isOnStairs(ox, 16.5, feet + 1.0)) bad.push({ cx, f, why: 'flight 16.5 false' });
      if (!world.isOnStairs(ox, 19.0, feet + 2.1)) bad.push({ cx, f, why: 'mid 19 false' });
    }
  }
  check('① 已加载 stair chunk：走廊 z=12 false、landing/井道/梯段 true（bbox 判据）',
    bad.length === 0, JSON.stringify(bad.slice(0, 4)));
}

// ---------------------------------------------------------------------------
// ② 已加载非 stair chunk：永远 false
// ---------------------------------------------------------------------------
{
  let hits = 0, samples = 0;
  for (const cx of normalCols) {
    const ox = (cx + 0.5) * CH;
    for (const f of [0, 2, 4]) {
      for (const z of [12, 13.4, 14.5, 16.5]) {
        samples++;
        if (world.isOnStairs(ox, z, f * FH)) hits++;
      }
    }
  }
  check('② 已加载非 stair chunk 全部 false', hits === 0, `hits=${hits}/${samples}`);
}

// ---------------------------------------------------------------------------
// ③ 未加载：空间兜底（不是"整格 24m"）
// ---------------------------------------------------------------------------
{
  const bad = [];
  let n = 0;
  for (let cx = -8; cx <= 8; cx++) {
    const ox = (cx + 0.5) * CH;
    for (const f of [-5, -3, -1, 0, 2, 3]) {
      const isStair = chunkType(cx, 0, f) === 'stair';
      const k = world.key(cx, 0, f);
      const had = world.chunks.has(k);
      if (had) world.chunks.delete(k); // 强制走"未加载 → 空间兜底"
      // 走廊中心：无论 chunk 类型都必须 false
      n++;
      if (world.isOnStairs(ox, 12, f * FH)) bad.push({ cx, f, z: 12, isStair });
      // 井道入口：只有真实楼梯列才 true
      n++;
      if (world.isOnStairs(ox, 14.0, f * FH) !== isStair) bad.push({ cx, f, z: 14, isStair });
      // 井道 x 外侧 3m：false
      n++;
      if (world.isOnStairs(ox + 3.0, 14.0, f * FH)) bad.push({ cx, f, x: '+3', isStair });
      if (had) world.load(k); // 还原
    }
  }
  check('③ 未加载时按空间兜底（走廊 false / 仅楼梯列井道 true / x 外侧 false）',
    bad.length === 0, `${bad.length}/${n} ${JSON.stringify(bad.slice(0, 4))}`);
  // 交替查询：不能依赖上一次查询/floor 变化的历史
  const cxStair = stairCols[0];
  const cxWin = normalCols[0];
  let stable = true;
  for (let k = 0; k < 50; k++) {
    if (!world.isOnStairs((cxStair + 0.5) * CH, 14, 3 * FH)) stable = false;
    if (world.isOnStairs((cxWin + 0.5) * CH, 14, 3 * FH)) stable = false;
  }
  check('③ 交替查询 50 次结果稳定（无历史依赖）', stable);
}

// ---------------------------------------------------------------------------
// ④ 边界：bbox z 前缘 / x 外侧
// ---------------------------------------------------------------------------
{
  const bad = [];
  for (const cx of stairCols) {
    const ox = (cx + 0.5) * CH;
    const f = 3;
    const feet = f * FH;
    const rec = world.chunks.get(world.key(cx, 0, f));
    const b = rec.stairBox;
    if (world.isOnStairs(ox, 13.54, feet)) bad.push({ cx, why: 'z=13.54 误判楼梯' });
    if (!world.isOnStairs(ox, 13.62, feet)) bad.push({ cx, why: 'z=13.62 未判楼梯' });
    if (world.isOnStairs(b.minX - 0.1, (b.minZ + b.maxZ) / 2, feet + 1.0)) bad.push({ cx, why: 'bbox x 外侧误判' });
    if (!world.isOnStairs((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2, feet + 1.0)) bad.push({ cx, why: 'bbox 中心 false' });
    if (world.isOnStairs(ox, 12, feet)) bad.push({ cx, why: '走廊仍判在楼梯上' });
    // chunk x 边界（走廊）：两侧都 false
    if (world.isOnStairs(cx * CH + 0.01, 12, feet)) bad.push({ cx, why: 'chunk 东边界走廊 true' });
    if (world.isOnStairs((cx + 1) * CH - 0.01, 12, feet)) bad.push({ cx, why: 'chunk 西边界走廊 true' });
  }
  check('④ 边界：z=13.54 false / 13.62 true；bbox x 外侧 false；chunk 边界走廊 false',
    bad.length === 0, JSON.stringify(bad.slice(0, 4)));
}

// ---------------------------------------------------------------------------
// ⑤ ★ 12240 采样反向覆盖：走廊上（z 10.5–13.54）绝不能被判在楼梯上
// ---------------------------------------------------------------------------
{
  let samples = 0, hits = 0;
  const bad = [];
  const zs = [10.5, 11.5, 12.0, 13.0, 13.4, 13.54];
  for (let f = 0; f <= 4; f++) {
    for (let cx = -8; cx <= 8; cx++) {
      for (let x = cx * CH + 0.5; x < (cx + 1) * CH; x += 1) {
        for (const z of zs) {
          samples++;
          if (world.isOnStairs(x, z, f * FH)) {
            hits++;
            if (bad.length < 10) bad.push({ cx, f, x: +x.toFixed(2), z });
          }
        }
      }
    }
  }
  check(`⑤ 12240 采样反向覆盖：走廊全部 false（samples=${samples}）`,
    samples === 12240 && hits === 0, `samples=${samples} hits=${hits} ${JSON.stringify(bad.slice(0, 5))}`);
}

console.log('\n===== world-query (pure node, bbox 判据) =====');
for (const l of lines) console.log(l);
if (fails.length) { console.log(`\nRESULT: FAIL (${fails.length})`); process.exit(1); }
console.log('\nRESULT: PASS');
