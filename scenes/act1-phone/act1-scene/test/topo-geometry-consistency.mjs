// topo-geometry-consistency 门禁（Lead 2026-11-14）：
// 断言"拓扑里的 down 楼梯"在真实 chunk 里确实存在梯段几何。
// 规则：凡是 rec.topo 里含 kind==='down' 的 link →
//   rec.type 必须是 stair/roof_stair，且该 chunk 里至少有 20 个"踏步级" walk collider
//   （y 在 f..f+4.2 之间、宽 <2.6m、进深 <0.6m、位于楼梯井 z∈[15,20]）。
// 背景：cx=-5 这类列号满足 isStairColumn 但 chunkType='atrium' 的情况，会让人走进"按规则有楼梯、
// 实际是中庭"的黑空间；这条门禁防重演。
//
// 用法：node test/topo-geometry-consistency.mjs
import { buildChunk } from '../src/world/generator.js';

const CH = 24, FH = 4.2;
function treadCount(rec) {
  const ox = (rec.cx + 0.5) * CH;
  const fy = rec.f * FH;
  return (rec.colliders || []).filter((c) => c.walk
    && c.maxZ > 15.0 && c.minZ < 20.0
    && c.maxX > ox - 2.6 && c.minX < ox + 2.6
    && c.maxY > fy + 0.05 && c.maxY < fy + 4.15
    && (c.maxX - c.minX) < 2.6 && (c.maxZ - c.minZ) < 0.6).length;
}
const fails = [];
let chunks = 0, downChunks = 0;
for (let f = 0; f <= 4; f++) {
  for (let cx = -8; cx <= 8; cx++) {
    const rec = buildChunk(cx, 0, f);
    chunks++;
    const topo = rec.topo;
    if (!topo) { fails.push({ cx, f, why: '无 topo' }); continue; }
    const downs = (topo.links || []).filter((L) => L.kind === 'down');
    if (!downs.length) continue;
    downChunks++;
    const isStairType = rec.type === 'stair' || rec.type === 'roof_stair';
    const treads = treadCount(rec);
    if (!isStairType) fails.push({ cx, f, type: rec.type, treads, down: downs.length, why: '有 down link 但 chunk 不是 stair 类型' });
    else if (treads < 20) fails.push({ cx, f, type: rec.type, treads, down: downs.length, why: `stair 类型但踏步几何不足 (${treads}<20)` });
  }
}
if (!fails.length) {
  console.log(`PASS  topo-几何一致性：${downChunks}/${chunks} 个含 down link 的 chunk 都是真实 stair 类型且踏步几何 ≥20`);
  console.log('RESULT: PASS');
  process.exit(0);
}
console.log(`FAIL  ${fails.length} 处拓扑/几何不一致：`);
for (const r of fails.slice(0, 20)) console.log('  ', JSON.stringify(r));
console.log('RESULT: FAIL (' + fails.length + ')');
process.exit(1);
