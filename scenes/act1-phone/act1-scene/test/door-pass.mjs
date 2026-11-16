// 门洞通行门禁 v2（Lead 2026-11-13）：
// 不再假设"门在 chunk 中心 ±4"——直接从**北墙 collider 的缺口**反推门洞：
//   1. 找出走廊北墙平面（z≈oz+northWallCenter，厚 0.28、高 3.35）的整段墙 collider；
//   2. 合并 x 区间，chunk 范围内相邻墙段之间的空隙 = 门洞（classroom 2 个、storage 1 个…）；
//   3. 对每个门洞沿法线 z∈[12.0, 15.5]、高度 [floor+0.2, floor+1.9] 检查无其他实心 collider。
// 这条门禁直接回答"哪面墙、第几段 collider、跨了哪个门洞"。
//
// 用法：node test/door-pass.mjs
import { buildChunk } from '../src/world/generator.js';

const FLOOR_H = 4.2;
const Z0 = 12.0, Z1 = 15.5;
const fails = [];
let doorsTotal = 0, chunkCount = 0;

for (let f = 0; f <= 4; f++) {
  const floorY = f * FLOOR_H;
  for (let cx = -8; cx <= 8; cx++) {
    const rec = buildChunk(cx, 0, f);
    const ox = (cx + 0.5) * 24;
    const X0 = ox - 12, X1 = ox + 12;
    chunkCount++;
    // 1. 北墙分段
    const segs = [];
    for (const c of rec.colliders) {
      if (!c.solid || c.walk) continue;
      const zc = (c.minZ + c.maxZ) / 2;
      if (Math.abs(zc - 13.69) > 0.25) continue;
      if (c.maxY - c.minY < 2.5) continue;
      if (c.maxY < floorY + 2.0) continue;
      segs.push([Math.max(X0, c.minX), Math.min(X1, c.maxX)]);
    }
    segs.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const s of segs) {
      if (!merged.length || s[0] > merged[merged.length - 1][1] + 1e-4) merged.push([...s]);
      else merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], s[1]);
    }
    // 2. 缺口 = 门洞
    const gaps = [];
    if (!merged.length) {
      gaps.push([X0, X1]);
    } else {
      if (merged[0][0] - X0 > 0.6) gaps.push([X0, merged[0][0]]);
      for (let i = 1; i < merged.length; i++) {
        if (merged[i][0] - merged[i - 1][1] > 0.6) gaps.push([merged[i - 1][1], merged[i][0]]);
      }
      if (X1 - merged[merged.length - 1][1] > 0.6) gaps.push([merged[merged.length - 1][1], X1]);
    }
    const doors = gaps.filter(([a, b]) => b - a >= 1.0 && b - a <= 3.2);
    // classroom 一定有门：如果墙 collider 里找不到缺口，说明 collider 是整段墙（视觉开门但碰撞挡人）
    if (rec.type === 'classroom' && !doors.length) {
      fails.push({ floor: f, cx, type: rec.type, error: 'classroom 北墙 collider 没有门洞缺口（整段墙 collider）', segs: merged.map(([a, b]) => [+a.toFixed(1), +b.toFixed(1)]) });
      continue;
    }
    if (!doors.length) continue;
    // 3. 门洞净空
    for (const [a, b] of doors) {
      doorsTotal++;
      const dc = (a + b) / 2, half = (b - a) / 2 - 0.15;
      const blockers = [];
      for (const c of rec.colliders) {
        if (!c.solid || c.walk) continue;
        if (c.maxX < dc - half || c.minX > dc + half) continue;
        if (c.maxZ < Z0 || c.minZ > Z1) continue;
        if (c.maxY <= floorY + 0.20) continue;
        if (c.minY >= floorY + 1.90) continue;
        blockers.push({ x: [+c.minX.toFixed(2), +c.maxX.toFixed(2)], y: [+c.minY.toFixed(2), +c.maxY.toFixed(2)], z: [+c.minZ.toFixed(2), +c.maxZ.toFixed(2)] });
      }
      if (blockers.length) fails.push({ floor: f, cx, type: rec.type, door: [+a.toFixed(1), +b.toFixed(1)], blockers: blockers.slice(0, 3) });
    }
  }
}

if (fails.length === 0) {
  console.log(`PASS  门洞通行检查：${chunkCount} 个 chunk、${doorsTotal} 个门洞（由北墙 collider 缺口反推）全部无 collider 阻挡`);
  console.log('RESULT: PASS');
  process.exit(0);
}
console.log(`FAIL  ${fails.length}/${doorsTotal} 个门洞有实心 collider 挡人:`);
for (const r of fails.slice(0, 25)) console.log('  ', JSON.stringify(r));
console.log('RESULT: FAIL (' + fails.length + ')');
process.exit(1);
