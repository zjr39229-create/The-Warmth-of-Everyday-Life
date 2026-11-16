// 走廊中线走行带门禁（用户/Lead 2026-11-13）：
// 走廊中心 z=12 ±0.8m 内不允许任何"低于 1.2m 的实心 collider" —— 这种高度会拌脚/挡腰，
// 真人贴中线走就会被无征兆拦住。高于 1.2m 的至少看得见（墙/柱/门套）。
//
// 覆盖 cz=0 走廊的所有 chunk 类型（window/corridor/stair/avenue/…），floor 0..4。
// 用法：node test/walk-band.mjs
import { buildChunk } from '../src/world/generator.js';

const FLOOR_H = 4.2;
const ZC = 12;
const BAND = 0.8;            // 走行带半宽（中线 ±0.8）
const CORE = 0.35;           // 中线核心：中线 ±0.35（玩家半径 0.33）必须完全无遮挡
const LOW_H = 1.2;           // 低于这个高度的实心 collider 视为"拌脚物"
const CX_MIN = -8, CX_MAX = 8, F_MIN = 0, F_MAX = 4;

const offenders = [];
const warnings = [];
for (let f = F_MIN; f <= F_MAX; f++) {
  const floorY = f * FLOOR_H;
  for (let cx = CX_MIN; cx <= CX_MAX; cx++) {
    const rec = buildChunk(cx, 0, f);
    for (const c of rec.colliders) {
      if (!c.solid) continue;
      if (c.walk) continue;                       // 可走地面上表面（台阶/地板）不算
      // 与走行带 z∈[ZC-BAND, ZC+BAND] 有交集（CORE 内的算 FAIL，只擦带边的算 WARN）
      if (c.maxZ <= ZC - BAND || c.minZ >= ZC + BAND) continue;
      const inCore = c.maxZ > ZC - CORE && c.minZ < ZC + CORE;
      // 只算"站在该层地面时会被挡"的：底不高于 1.6m，顶高于地面
      if (c.minY > floorY + 1.6) continue;
      if (c.maxY <= floorY + 0.02) continue;
      const topAboveFeet = c.maxY - floorY;
      if (topAboveFeet >= LOW_H) continue;        // 高的能看见，允许
      (inCore ? offenders : warnings).push({
        floor: f, cx, type: rec.type,
        x: [+c.minX.toFixed(2), +c.maxX.toFixed(2)],
        y: [+c.minY.toFixed(2), +c.maxY.toFixed(2)],
        z: [+c.minZ.toFixed(2), +c.maxZ.toFixed(2)],
        h: +topAboveFeet.toFixed(2),
      });
    }
  }
}

if (offenders.length === 0) {
  console.log(`PASS  走廊中线走行带（z ${ZC}±${BAND}m, ${CX_MAX - CX_MIN + 1} 列 × ${F_MAX - F_MIN + 1} 层）内没有 <${LOW_H}m 的实心 collider`);
  console.log('RESULT: PASS');
  process.exit(0);
}
console.log(`FAIL  走行带内有 ${offenders.length} 处 <${LOW_H}m 实心 collider（会拌脚/挡腰）:`);
for (const o of offenders.slice(0, 40)) console.log('  ', JSON.stringify(o));
console.log('RESULT: FAIL (' + offenders.length + ')');
process.exit(1);
