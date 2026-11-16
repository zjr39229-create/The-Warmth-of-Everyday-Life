// U6 楼梯口 junction 门禁（纯 node）：
//   ① 楼梯口"进入喉道"（landing 入口 → 梯段起点）玩家可走体积内不得有任何实心 collider；
//   ② 旧版"隐形大板"（一整块 0.11×3.15×3.57 的扶手碰撞盒）必须不存在；
//   ③ 扶手碰撞必须沿梯段分段、每段不高于 1.6m、长度 ≤0.8m；
//   ④ junction 半径 3m 内的 collider 只能是：侧墙/北墙、踏步、扶手（楼梯本体）。
// 用法：node test/stair-junction.mjs
import { buildChunk } from '../src/world/generator.js';
import { chunkType } from '../src/world/layout.js';
import { CFG } from '../src/config.js';

const fails = [];
const lines = [];
const check = (n, ok, d = '') => { lines.push(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  ' + d : ''}`); if (!ok) fails.push(n); };
const F = 3, FH = CFG.floorH, CH = CFG.chunk, OY = F * FH;
let cx = null;
for (let i = -60; i <= 60; i++) if (chunkType(i, 0, F) === 'stair') { cx = i; break; }
const rec = buildChunk(cx, 0, F);
const ox = (cx + 0.5) * CH, oz = 12, feet = OY;
const r = 0.33, yHigh = feet + 1.55;
const blocks = (x, z) => rec.colliders.filter((c) => {
  if (!c.solid) return false;
  if (c.maxY < feet + ((c.maxY - c.minY) < 0.35 ? 0.02 : 0.3)) return false;
  if (c.minY > yHigh) return false;
  if (c.maxY - feet <= 0.36 && c.maxY - c.minY < 0.8) return false;
  if (x + r <= c.minX || x - r >= c.maxX) return false;
  if (z + r <= c.minZ || z - r >= c.maxZ) return false;
  return true;
});

// ① 进入喉道：只允许"楼梯本体（z>=15.4 的梯段/扶手）"和"楼梯口墙带"，其它异物一律 FAIL
const throat = [];
for (let dx = -1.3; dx <= 1.3001; dx += 0.2) {
  for (let dz = 1.9; dz <= 3.4; dz += 0.1) {
    for (const c of blocks(ox + dx, oz + dz)) {
      const stairBody = c.minZ >= oz + 3.4;
      const wallBand = c.minZ > oz + 1.5 && c.maxZ < oz + 1.9;
      if (!stairBody && !wallBand) throat.push({ dx: +dx.toFixed(1), dz: +dz.toFixed(1), box: [c.minX, c.maxX, c.minY, c.maxY, c.minZ, c.maxZ].map((v) => +v.toFixed(2)) });
    }
  }
}
check('① 楼梯口进入喉道（x ±1.3, z 13.9~15.4）除楼梯本体/墙带外无阻挡', throat.length === 0,
  throat.length ? JSON.stringify(throat.slice(0, 2)) : 'clear');

// ② 旧隐形大板不存在（z 跨 >1.5 且高 >2.0 的扶手碰撞盒）
const slab = rec.colliders.filter((c) => c.solid
  && Math.abs((c.minX + c.maxX) / 2 - ox) < 0.5
  && (c.maxZ - c.minZ) > 1.5 && (c.maxY - c.minY) > 2.0
  && c.minZ < oz + 3.5);
check('② 旧"隐形大板"扶手碰撞盒已不存在', slab.length === 0,
  slab.length ? JSON.stringify(slab.map((c) => [c.minX, c.maxX, c.minY, c.maxY, c.minZ, c.maxZ])) : 'none');

// ③ 扶手碰撞：分段、矮（<=1.6m）、短（z 长 <=0.8m）
// 内侧扶手在两段梯的内侧边缘：x ≈ ox ±0.1~0.2（不是梯段中心线）
const rails = rec.colliders.filter((c) => c.solid && Math.abs((c.minX + c.maxX) / 2 - ox) < 0.3
  && (c.maxY - c.minY) <= 1.6 && c.minZ >= oz + 3.2);
const railBad = rails.filter((c) => (c.maxY - c.minY) > 1.6 || (c.maxZ - c.minZ) > 0.8);
check('③ 扶手碰撞沿梯段分段、每段 ≤1.6m 高且 ≤0.8m 长', rails.length >= 6 && railBad.length === 0,
  `rails=${rails.length} bad=${railBad.length}`);

// ④ junction 半径 3m 内的 collider 只允许楼梯本体
const near = rec.colliders.filter((c) => c.solid
  && c.maxZ > oz + 0.5 && c.minZ < oz + 5.5
  && Math.abs((c.minX + c.maxX) / 2 - ox) < 3.2);
const forbidden = [];
for (const c of near) {
  const inWallBand = c.minZ > oz + 1.5 && c.maxZ < oz + 1.9;          // 楼梯口两侧墙/过梁
  const isSideWall = Math.abs(c.maxX - c.minX) < 0.6 && Math.abs((c.minX + c.maxX) / 2 - ox) > 1.7;
  const isTread = (c.maxY - c.minY) <= 0.35 && c.minZ > oz + 3.4;      // 踏步
  const isRail = rails.includes(c);
  const isLandingRail = c.maxZ > oz + 5.5;                             // 中间平台栏杆（区域外）
  if (!(inWallBand || isSideWall || isTread || isRail || isLandingRail)) forbidden.push(c);
}
check('④ junction 半径 3m 内 collider 只有楼梯本体/墙/扶手', forbidden.length === 0,
  forbidden.length ? JSON.stringify(forbidden.map((c) => [c.minX, c.maxX, c.minY, c.maxY, c.minZ, c.maxZ])) : `ok (${near.length} colliders)`);

console.log('\n===== stair-junction (pure node) =====');
for (const l of lines) console.log(l);
if (fails.length) { console.log(`\nRESULT: FAIL (${fails.length})`); process.exit(1); }
console.log('\nRESULT: PASS');
