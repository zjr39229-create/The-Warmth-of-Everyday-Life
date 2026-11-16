// topo 门禁（Lead 2026-11-13）：拓扑是设计数据，必须能"无限向下"，且中平台有节点。
//   ① 任意走廊节点，按 down links 至少能下 3 层；
//   ② 每一跑楼梯的**中平台**必须有独立节点（mid），不能只有上下 landing；
//   ③ 节点序列连续可走（相邻节点水平/垂直距离合理，不瞬移）；
//   ④ 从 mid 节点继续能继续向下（不卡死）。
//
// 用法：node test/topo-walk.mjs
import { walkNodes, corridorX, floorDrop } from '../src/world/topo.js';

const FH = 4.2;
const fails = [];
const rows = [];
for (const cx of [1, 7, -5]) {
  for (const f of [3, 5]) {
    const start = { x: corridorX(cx), z: 12, feet: f * FH, dir: 1, cx, f };
    const nodes = walkNodes(start, 260);
    const drop = floorDrop(nodes);
    let maxSeg = 0, midCount = 0, badKind = false;
    for (let i = 1; i < nodes.length; i++) {
      const a = nodes[i - 1], b = nodes[i];
      const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      // 走廊节点间距 24m 是设计值；其余（landing/flight/mid）不允许大跳变
      const corridorStep = a.kind === 'corridor' && b.kind === 'corridor';
      if (!corridorStep && d > maxSeg) maxSeg = d;
      if (!['corridor', 'landing', 'flight', 'mid', 'lowerLanding'].includes(b.kind)) badKind = true;
    }
    for (const n of nodes) if (n.kind === 'mid') midCount++;
    const row = { cx, f, n: nodes.length, drop, maxSeg: +maxSeg.toFixed(2), midCount, badKind };
    rows.push(row);
    if (drop < 3) fails.push({ ...row, why: '向下不足 3 层' });
    if (midCount < 1) fails.push({ ...row, why: '缺少中平台节点' });
    if (maxSeg > 5.5) fails.push({ ...row, why: '节点间跳变过大' });
    if (badKind) fails.push({ ...row, why: '未知节点 kind' });
    // ④ 从第一个 mid 节点继续向下
    const midIdx = nodes.findIndex((n) => n.kind === 'mid');
    if (midIdx >= 0) {
      const rest = walkNodes({ x: nodes[midIdx].x, z: nodes[midIdx].z, feet: nodes[midIdx].y, dir: 1, cx, f: nodes[midIdx].f }, 180);
      const restDrop = floorDrop(rest);
      if (restDrop < 2) fails.push({ ...row, why: `从 mid 继续向下不足 2 层 (${restDrop})` });
    }
  }
}
console.log('topo walk samples:');
for (const r of rows) console.log('  ', JSON.stringify(r));
if (!fails.length) {
  console.log('PASS  拓扑无限向下：走廊节点可下 ≥3 层、中平台有 mid 节点、节点连续、从 mid 可继续向下');
  console.log('RESULT: PASS');
  process.exit(0);
}
for (const f of fails) console.log('FAIL ', JSON.stringify(f));
console.log(`RESULT: FAIL (${fails.length})`);
process.exit(1);
