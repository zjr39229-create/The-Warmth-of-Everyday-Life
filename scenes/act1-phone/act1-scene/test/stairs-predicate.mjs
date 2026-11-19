// stairs-predicate 门禁（可移植版，纯 node，无浏览器/GPU 依赖）
//
// 判据唯一口径：isOnStairs = 真实楼梯几何 bbox（generator.stairBoxOf 从踏步 collider 反推）。
// 历史 bug（U37/S11）：旧口径"整格 24m 都算楼梯"→ 走廊里手机沉底 / 误触发摔倒。
//
//   ① 所有 chunk 走廊中心（z=12）任意层 → false
//   ② ★ 12240 采样反向覆盖：走廊 x 每 1m × 6 个 z（10.5–13.54）× 每层 × cx -8..8 → 全 false
//   ③ 真实楼梯井内（z≥13.9，x=井中心，各层）→ true
//   ④ 梯段中段（feet 在两层之间）→ true
//   ⑤ 过渡连续：楼梯列 z=13.7..19.9 无断点；走廊 z=10.5..13.5 全 false
//   ⑥ 边界：z=13.54（走廊内）false、z=13.62（井内）true
//
// 用法：node test/stairs-predicate.mjs
import * as THREE from 'three';
import { World } from '../src/world/stream.js';
import { chunkType } from '../src/world/layout.js';
import { CFG } from '../src/config.js';

const fails = [];
const lines = [];
const check = (n, ok, d = '') => { lines.push(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  ' + d : ''}`); if (!ok) fails.push(n); };
const CH = CFG.chunk, FH = CFG.floorH;
const world = new World(new THREE.Scene());
const cxLo = -8, cxHi = 8, fLo = 0, fHi = 4;
for (let cx = cxLo; cx <= cxHi; cx++) {
  for (let f = fLo; f <= fHi; f++) {
    const k = world.key(cx, 0, f);
    if (!world.chunks.has(k)) world.load(k);   // 真建几何 → 走 stairBox 判据（不是 layout 兜底）
  }
}
const stairCols = [];
for (let cx = cxLo; cx <= cxHi; cx++) if (chunkType(cx, 0, 3) === 'stair') stairCols.push(cx);
check('域内真实楼梯列已加载（含 stairBox）', stairCols.length >= 2 && stairCols.every((cx) => {
  const rec = world.chunks.get(world.key(cx, 0, 3));
  return rec && rec.stairBox;
}), `stairCols=${stairCols.join(',')}`);

// ---- ① 走廊中心：全部 chunk × 层 ----
{
  const bad = [];
  for (let f = 0; f <= fHi; f++) {
    for (let cx = cxLo; cx <= cxHi; cx++) {
      const x = (cx + 0.5) * CH;
      for (const z of [12.0, 11.2, 12.8]) {
        if (world.isOnStairs(x, z, f * FH)) bad.push({ cx, f, z });
      }
    }
  }
  check('① 所有 chunk 走廊中心（z=12）任意层 → false', bad.length === 0, JSON.stringify(bad.slice(0, 5)));
}

// ---- ② ★ 12240 采样反向覆盖：走廊上沿 x 每 1m × 6 个 z × 每层 ----
{
  let samples = 0, hits = 0;
  const bad = [];
  for (let f = 0; f <= fHi; f++) {
    for (let cx = cxLo; cx <= cxHi; cx++) {
      for (let x = cx * CH + 0.5; x < (cx + 1) * CH; x += 1) {
        for (const z of [10.5, 11.5, 12.0, 13.0, 13.4, 13.54]) {
          samples++;
          if (world.isOnStairs(x, z, f * FH)) {
            hits++;
            if (bad.length < 10) bad.push({ cx, f, x: +x.toFixed(2), z });
          }
        }
      }
    }
  }
  check(`② 12240 采样反向覆盖：走廊全部 false（samples=${samples}）`, samples === 12240 && hits === 0,
    `samples=${samples} hits=${hits} ${JSON.stringify(bad.slice(0, 5))}`);
}

// ---- ③ 楼梯井内：x=井中心，各层 z=14/16.5/19 ----
{
  const bad = [];
  for (const cx of stairCols) {
    const x = (cx + 0.5) * CH;
    for (let f = 0; f <= fHi; f++) {
      for (const [z, feet] of [[14.0, f * FH], [16.5, f * FH + 1.0], [19.0, f * FH + 2.1]]) {
        if (!world.isOnStairs(x, z, feet)) bad.push({ cx, f, z });
      }
    }
  }
  check('③ 真实楼梯井内（z≥13.9，x=井中心，各层）→ true', bad.length === 0, JSON.stringify(bad.slice(0, 5)));
}

// ---- ④ 梯段中段（feet 在两层之间）→ true ----
{
  const bad = [];
  for (const cx of stairCols) {
    const x = (cx + 0.5) * CH;
    for (let f = 1; f <= 4; f++) {
      const base = (f - 1) * FH;
      for (const dz of [0, 1.0, 2.1, 3.0]) {
        if (!world.isOnStairs(x, 16.0, base + dz)) bad.push({ cx, f, feet: base + dz });
      }
    }
  }
  check('④ 梯段中段（feet 在两层之间）→ true', bad.length === 0, JSON.stringify(bad.slice(0, 5)));
}

// ---- ⑤ 过渡连续：楼梯列走廊段全 false / 井道段无断点 ----
{
  const continuity = [];
  const bad = [];
  for (const cx of stairCols.slice(0, 3)) {
    const x = (cx + 0.5) * CH;
    const f = 3;
    let corridorHits = 0, corridorSamples = 0, wellMiss = 0, wellSamples = 0;
    for (let z = 10.5; z <= 13.5 + 1e-9; z += 0.2) { corridorSamples++; if (world.isOnStairs(x, z, f * FH)) corridorHits++; }
    for (let z = 13.7; z <= 19.9 + 1e-9; z += 0.2) { wellSamples++; if (!world.isOnStairs(x, z, f * FH + 0.9)) wellMiss++; }
    continuity.push({ cx, corridorHits, corridorSamples, wellMiss, wellSamples });
    if (corridorHits) bad.push({ cx, why: '走廊仍判在楼梯上', corridorHits });
    if (wellMiss) bad.push({ cx, why: '楼梯井出现断点', wellMiss });
  }
  check('⑤ 连续过渡：楼梯列走廊（10.5–13.5）全 false、井道（13.7–19.9）无断点', bad.length === 0,
    JSON.stringify(bad.length ? bad : continuity));
}

// ---- ⑥ 边界：z=13.54 走廊 / z=13.62 井内 ----
{
  const bad = [];
  for (const cx of stairCols) {
    const x = (cx + 0.5) * CH;
    for (let f = 0; f <= fHi; f++) {
      if (world.isOnStairs(x, 13.54, f * FH)) bad.push({ cx, f, why: 'z=13.54 误判为楼梯' });
      if (!world.isOnStairs(x, 13.62, f * FH)) bad.push({ cx, f, why: 'z=13.62 未判为楼梯' });
    }
  }
  check('⑥ 边界：z=13.54（走廊）false、z=13.62（井内）true', bad.length === 0, JSON.stringify(bad.slice(0, 5)));
}

console.log('\n===== stairs-predicate (pure node / portable) =====');
for (const l of lines) console.log(l);
if (fails.length) { console.log(`\nRESULT: FAIL (${fails.length})`); process.exit(1); }
console.log('\nRESULT: PASS');
