// walkPath 楼梯段弦高门禁（Lead 2026-11-13）：
// 折线近似楼梯踏面时，中间节点到"相邻两点连线"的最大偏差（弦高）必须 ≤0.05m，
// 否则光球沿弧长走会"切角"（视觉上贴墙/穿踏步）。
// 用 topo 的 per-tread 节点（每级前沿/后缘）计算。
//
// 用法：node test/walkpath-chord.mjs
import { stairNodes } from '../src/world/topo.js';

function sagitta(p, a, b) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const L2 = abx * abx + aby * aby + abz * abz;
  if (L2 < 1e-12) return Math.hypot(p.x - a.x, p.y - a.y, p.z - a.z);
  let u = ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / L2;
  u = Math.max(0, Math.min(1, u));
  const q = { x: a.x + abx * u, y: a.y + aby * u, z: a.z + abz * u };
  return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
}

let maxAll = 0, worst = null;
for (const f of [1, 2, 3, 4]) {
  for (const cx of [1, 7]) {
    const nodes = stairNodes(cx, f);
    for (let i = 1; i < nodes.length - 1; i++) {
      // 只测"同一跑梯段内"的弦高（跨 mid/landing 的拐角不算切角）
      const pre = (nd) => String(nd.id).slice(0, 2);
      if (pre(nodes[i - 1]) !== pre(nodes[i]) || pre(nodes[i]) !== pre(nodes[i + 1])) continue;
      const s = sagitta(nodes[i], nodes[i - 1], nodes[i + 1]);
      if (s > maxAll) { maxAll = s; worst = { floor: f, cx, i, kind: nodes[i].kind, s: +s.toFixed(4) }; }
    }
  }
}
console.log('stair polyline max sagitta =', maxAll.toFixed(4), 'm', worst ? JSON.stringify(worst) : '');
if (maxAll <= 0.05) { console.log('PASS  楼梯段弦高 ≤0.05m（弧长插值不会切角）'); console.log('RESULT: PASS'); process.exit(0); }
console.log('FAIL  楼梯段弦高 >0.05m，需要加密 topo 节点'); console.log('RESULT: FAIL (1)'); process.exit(1);
