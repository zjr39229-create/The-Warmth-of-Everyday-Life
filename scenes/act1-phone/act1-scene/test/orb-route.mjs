// 光球程序化窗口 / 路线几何门禁（纯 node，不碰浏览器）。
//
// 重写原因（recon 03 §7.2 T-08）：旧版 `orb-route.mjs` 用 guidePath.planPath（Dijkstra 到固定终点）
// 验证的是"预设路线"语义，和新的"程序化滚动窗口、无终点、遇楼梯下行"不是一回事。
//
// 新判据：
//   ① 从任意起始拓扑节点展开的滚动窗口 ≥ 2 层下行、无终点（继续调用仍有节点）；
//   ② 折线采样点到墙面（结构性墙）距离 ≥0.8m（不穿墙；glitch 特技 chunk 的贴中线装饰碎片按设计排除）；
//   ③ 折线连续：相邻采样点间距 ≤0.25m（沿弧长等距）；总长 ≥120m；
//   ④ 走廊段严格沿 z=12 中心线；楼梯段在楼梯列内（|x-col| ≤1.15）且有连续下降；
//   ⑤ 窗口"下完一段楼梯后不会立刻在同一列再下一段"（skip 语义回归：曾经会在同列反复下楼/灯往回头指）；
//   ⑥ 确定性：同一 (cursor,dir) 两次展开逐点一致；
//   ⑦ 节点单调：窗口内 (cx,f) 只向 dir 前进、层数不回升。
//
// 用法：node test/orb-route.mjs
import { buildRoute, denseResample, polylineLen, dist } from '../src/world/orbRoute.js';
import { windowFromCursor, cursorRouteKey, isRealStairColumn } from '../src/world/orbGuide.js';
import { nearestNode, nextNode, corridorNode } from '../src/world/topo.js';
import { buildChunk } from '../src/world/generator.js';
import { CFG } from '../src/config.js';

const CH = CFG.chunk;
const FH = CFG.floorH;
const ORB_H = 1.4;
const lines = [];
const fails = [];
const check = (n, ok, d = '') => { lines.push(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  ' + d : ''}`); if (!ok) fails.push(n); };

// ---------------------------------------------------------------------------
// 工具
// ---------------------------------------------------------------------------
function makeCursor(node) {
  return { node, next: null, skip: false, nextSkip: false, t: 0 };
}

/** 沿拓扑前进 dist 米（只用于构造测试用游标；半径走的是真实拓扑） */
function advance(cursor, dir, distMeters) {
  let remain = distMeters, guard = 0;
  while (remain > 1e-6 && guard++ < 400) {
    if (!cursor.next) {
      const r = nextNode(cursor.node, dir, !!cursor.skip);
      if (!r || !r.node) break;
      cursor.next = r.node;
      cursor.nextSkip = !!r.skipDown;
    }
    const edge = dist(cursor.node, cursor.next);
    const rem = (1 - cursor.t) * edge;
    if (remain < rem) { cursor.t += remain / edge; remain = 0; }
    else {
      remain -= rem;
      cursor.node = cursor.next; cursor.next = null; cursor.t = 0;
      cursor.skip = !!cursor.nextSkip; cursor.nextSkip = false;
    }
  }
  return cursor;
}

// 墙类 collider（结构性墙：足够高 + 薄；glitch chunk 的"贴中线装饰碎片"按设计排除）
const wallCache = new Map();
function wallsOf(cx, f) {
  const key = cx + ',' + f;
  if (wallCache.has(key)) return wallCache.get(key);
  let rec = null;
  try { rec = buildChunk(cx, 0, f); } catch (e) { rec = null; }
  const list = [];
  if (rec && rec.type !== 'glitch') {
    for (const c of rec.colliders) {
      if (!c.solid) continue;
      const h = c.maxY - c.minY;
      const tx = c.maxX - c.minX, tz = c.maxZ - c.minZ;
      if (h >= 1.2 && Math.min(tx, tz) <= 0.8) list.push(c);
    }
  }
  wallCache.set(key, list);
  return list;
}
function wallDistance(p) {
  const cx = Math.floor(p.x / CH);
  const f = Math.floor((p.y - ORB_H + 0.45) / FH);
  let best = Infinity;
  for (let df = -1; df <= 1; df++) {
    for (const c of wallsOf(cx, f + df)) {
      const dx = Math.max(c.minX - p.x, 0, p.x - c.maxX);
      const dy = Math.max(c.minY - p.y, 0, p.y - c.maxY);
      const dz = Math.max(c.minZ - p.z, 0, p.z - c.maxZ);
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < best) best = d;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// ① 从多个起始位置展开窗口：≥2 层、无终点
// ---------------------------------------------------------------------------
const starts = [
  { x: 12, z: 12, feet: 4 * FH, label: 'spawn-cx0-f4' },
  { x: (7 + 0.5) * CH, z: 12, feet: 2 * FH, label: 'staircol7-f2' },
  { x: (10 + 0.5) * CH, z: 12, feet: 0 * FH, label: 'cx10-f0' },
  { x: (19 + 0.5) * CH, z: 12, feet: -1 * FH, label: 'cx19-f-1' },
];
const windows = [];
for (const st of starts) {
  const node = nearestNode(st);
  for (const dir of [1, -1]) {
    const w = windowFromCursor(makeCursor(node), dir);
    windows.push({ st, dir, nodes: w });
    const fs = w.map((n) => n.f);
    const drop = Math.max(...fs) - Math.min(...fs);
    check(`① ${st.label} dir=${dir} 窗口 ≥2 层下行`, drop >= 2, `nodes=${w.length} f:${Math.max(...fs)}→${Math.min(...fs)}`);
    check(`① ${st.label} dir=${dir} 无终点（≥12 个 guide 节点）`, w.length >= 12, `${w.length}`);
    // ⑦ 单调：同侧 cx 不回头、f 不回升
    let mono = true, lastF = w[0].f, lastCx = w[0].cx;
    for (const n of w) {
      if (n.f > lastF) mono = false;
      if (dir > 0 && n.cx < lastCx) mono = false;
      if (dir < 0 && n.cx > lastCx) mono = false;
      lastF = n.f; lastCx = n.cx;
    }
    check(`⑦ ${st.label} dir=${dir} 节点单调（列不回头/层不回升）`, mono, w.slice(0, 6).map((n) => `${n.cx},${n.f}`).join(' → '));
  }
}

// ---------------------------------------------------------------------------
// ② 路线折线：不穿墙 / 不悬空
// ---------------------------------------------------------------------------
for (const { st, dir, nodes } of windows) {
  if (nodes.length < 3) continue;
  const route = buildRoute(nodes);
  const samples = denseResample(route.points, 0.25);
  let minWall = Infinity, worst = null;
  for (const p of samples) {
    const d = wallDistance(p);
    if (d < minWall) { minWall = d; worst = p; }
  }
  check(`② ${st.label} dir=${dir} 路线离墙 ≥0.8m`, minWall >= 0.8,
    `min=${minWall.toFixed(3)} @${worst ? worst.x.toFixed(1) + ',' + worst.y.toFixed(1) + ',' + worst.z.toFixed(1) : '-'}`);
  check(`③ ${st.label} dir=${dir} 折线长度 ≥120m / 采样连续`,
    route.length >= 120 && samples.length >= 400,
    `len=${route.length.toFixed(1)}m samples=${samples.length}`);
  // 相邻采样点间距 ≤0.25m（不跳点）
  let maxStep = 0;
  for (let i = 1; i < samples.length; i++) maxStep = Math.max(maxStep, dist(samples[i - 1], samples[i]));
  check(`③ ${st.label} dir=${dir} 采样间距 ≤0.25m`, maxStep <= 0.25 + 1e-6, `maxStep=${maxStep.toFixed(3)}`);
  // ④ 走廊段 z=12 ±0.02；楼梯段在楼梯列内
  let corridorBad = 0, stairBad = 0, stairSegments = 0;
  const corridorOffenders = [];
  for (const p of samples) {
    const dz = Math.abs(p.z - 12);
    const cx = Math.floor(p.x / CH);
    // 非楼梯列：路线必须严格沿走廊中心线 z=12（±2cm 采样误差）
    if (!isRealStairColumn(cx) && dz > 0.02) {
      corridorBad++;
      if (corridorOffenders.length < 5) corridorOffenders.push([p.x, p.y, p.z].map((v) => +v.toFixed(2)));
    }
    // 楼梯列：离开走廊后必须仍在楼梯列内（|x-col| ≤1.2，含两跑梯 ±1.13 与中间平台）
    if (dz > 0.3 && isRealStairColumn(cx)) {
      const col = (cx + 0.5) * CH;
      if (Math.abs(p.x - col) > 1.2) stairBad++;
    }
  }
  // 数楼梯段数（f 连续下降的段）
  for (let i = 1; i < nodes.length; i++) if (nodes[i].f < nodes[i - 1].f) stairSegments++;
  check(`④ ${st.label} dir=${dir} 走廊沿中心线 z=12`, corridorBad === 0, `${corridorBad} bad`);
  check(`④ ${st.label} dir=${dir} 楼梯段在楼梯列内`, stairBad === 0, `${stairBad} bad`);
  check(`④ ${st.label} dir=${dir} 窗口含 ≥2 段楼梯下行`, stairSegments >= 2, `stairSegments=${stairSegments}`);
}

// ---------------------------------------------------------------------------
// ⑤ skip 语义：下完一段楼梯后，不应立刻在同一列再下一段
// ---------------------------------------------------------------------------
{
  // 从楼梯列 7、层 3 的 corridor 节点出发（现实中这里就是"刚下完楼梯"的位置）
  const node = corridorNode(7, 3);
  const c = makeCursor(node);
  c.skip = true;                    // 刚下完 -> skip
  const w = windowFromCursor(c, 1);
  const descents = [];
  for (let i = 1; i < w.length; i++) if (w[i].f < w[i - 1].f) descents.push(`${w[i - 1].cx},${w[i - 1].f}→${w[i].cx},${w[i].f}`);
  check('⑤ skip=true 时首段楼梯不在同列重复（先横向前进）', descents.length > 0 && !descents[0].startsWith('7,3→7,'), descents.slice(0, 3).join(' | '));
  // 对照：skip=false（正常行进到楼梯列）会从本列下
  const w2 = windowFromCursor(makeCursor(corridorNode(7, 3)), 1);
  const d2 = [];
  for (let i = 1; i < w2.length; i++) if (w2[i].f < w2[i - 1].f) d2.push(`${w2[i - 1].cx},${w2[i - 1].f}→${w2[i].cx},${w2[i].f}`);
  check('⑤ skip=false 时从本列楼梯下行（对照）', d2.length > 0 && d2[0].startsWith('7,3→7,'), d2.slice(0, 2).join(' | '));
}

// ---------------------------------------------------------------------------
// ⑥ 确定性 + cursorRouteKey 稳定
// ---------------------------------------------------------------------------
{
  const c = makeCursor(nearestNode({ x: 12, z: 12, feet: 4 * FH }));
  const a = JSON.stringify(windowFromCursor(c, 1));
  const b = JSON.stringify(windowFromCursor(c, 1));
  check('⑥ 同一游标两次展开逐点一致（确定性）', a === b && a.length > 100, `len=${a.length}`);
  const k0 = cursorRouteKey(c, 1);
  advance(c, 1, 30);
  const k1 = cursorRouteKey(c, 1);
  check('⑥ 路线缓存 key 随 guide 粒度变化（不会每踏步重建）', k0 !== k1 && k1.includes('|'), `${k0} → ${k1}`);
}

// ---------------------------------------------------------------------------
// 输出
// ---------------------------------------------------------------------------
console.log('\n===== orb-route (pure node, programmatic window) =====');
for (const l of lines) console.log(l);
console.log(`\nwindows=${windows.length} routes=${windows.filter((x) => x.nodes.length >= 3).length} polylineLen=${polylineLen}`);
if (fails.length) { console.log(`\nRESULT: FAIL (${fails.length})`); process.exit(1); }
console.log('\nRESULT: PASS');
