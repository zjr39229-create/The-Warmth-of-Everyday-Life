// 光球预设路线门禁（纯 node）：
//   ① 路线采样点到最近墙面（高墙/栏杆）距离 ≥ 0.8m（绝不穿墙）
//   ② 光球实际飞行路径与"玩家将走的路"重合度 ≥ 80%
//   ③ 沿路线飞行：起飞距离 3–4.5m、飞行 2.5–3.5s、落点=等待节点
// 用法：node test/orb-route.mjs
import * as THREE from 'three';
import { planPath } from '../src/world/guidePath.js';
import { buildRoute, sampleRoute, pointAt, polylineLen, cumLen, nearestPointIndex, dist } from '../src/world/orbRoute.js';
import { createOrbState, orbStep, TRIGGER_DIST } from '../src/world/orbLogic.js';
import { buildChunk } from '../src/world/generator.js';
import { CFG } from '../src/config.js';

const fails = [];
const lines = [];
const check = (n, ok, d = '') => { lines.push(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  ' + d : ''}`); if (!ok) fails.push(n); };
const CH = CFG.chunk, FH = CFG.floorH, OY = (f) => f * FH;

// ---- 构造一条"走廊 + 下两层楼梯 + 走廊"的路线（真实 Dijkstra 输出）----
const start = { cx: 0, f: 3 }, goal = { cx: 5, f: 0 };
const res = planPath(start, goal);
check('① 前置：Dijkstra 路径有效（含楼梯换层）', res.found && res.path.length >= 4 && res.path.some((n, i) => i > 0 && n.f !== res.path[i - 1].f),
  `len=${res.path.length} path=${res.path.map((n) => n.cx + ',' + n.f).join(' -> ')}`);
const route = buildRoute(res.path);
const walkPts = route.points; // 玩家将走的路（同一张图的中心线折线 = ground truth）
const samples = sampleRoute(route, 0.25);
console.log(`route: ${route.points.length} pts, len=${route.length.toFixed(2)}m, samples=${samples.length}`);

// ---- 收集路线经过的 chunk 的"墙类" collider ----
const wallColliders = [];
const cxSet = new Set(), fSet = new Set();
for (const p of samples) {
  const cx = Math.floor(p.x / CH);
  const f = Math.round((p.y - 1.4) / FH);
  cxSet.add(cx); fSet.add(f);
}
for (const cx of cxSet) for (const f of fSet) {
  const rec = buildChunk(cx, 0, f);
  for (const c of rec.colliders) {
    if (!c.solid) continue;
    const h = c.maxY - c.minY;
    const tx = c.maxX - c.minX, tz = c.maxZ - c.minZ;
    // 墙/栏杆/挡板：足够高且某个水平方向很薄（排除地板、台阶、家具面）
    if (h >= 1.2 && Math.min(tx, tz) <= 0.8) wallColliders.push(c);
  }
}
function wallDistance(p) {
  let best = Infinity;
  for (const c of wallColliders) {
    const dx = Math.max(c.minX - p.x, 0, p.x - c.maxX);
    const dy = Math.max(c.minY - p.y, 0, p.y - c.maxY);
    const dz = Math.max(c.minZ - p.z, 0, p.z - c.maxZ);
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < best) best = d;
  }
  return best;
}
let minWall = Infinity, worst = null;
for (const p of samples) {
  const d = wallDistance(p);
  if (d < minWall) { minWall = d; worst = p; }
}
check('① 路线采样点到最近墙面 ≥ 0.8m（不穿墙）', minWall >= 0.8,
  `min=${minWall.toFixed(2)}m @ (${worst ? worst.x.toFixed(1) + ',' + worst.y.toFixed(1) + ',' + worst.z.toFixed(1) : '-'}) walls=${wallColliders.length}`);

// ---- 重合度工具：采样点到"玩家路线"折线的距离 ----
function distToPolyline(p, pts) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const abx = b.x - a.x, aby = (b.y || 0) - (a.y || 0), abz = b.z - a.z;
    const L2 = abx * abx + aby * aby + abz * abz;
    let u = L2 > 1e-9 ? ((p.x - a.x) * abx + ((p.y || 0) - (a.y || 0)) * aby + (p.z - a.z) * abz) / L2 : 0;
    u = Math.max(0, Math.min(1, u));
    const q = { x: a.x + abx * u, y: (a.y || 0) + aby * u, z: a.z + abz * u };
    best = Math.min(best, dist(p, q));
  }
  return best;
}
function overlapFrac(samplePts, refPts, tol = 0.9) {
  if (!samplePts.length) return 0;
  let ok = 0;
  for (const p of samplePts) if (distToPolyline(p, refPts) <= tol) ok++;
  return ok / samplePts.length;
}
check('② 路线本身与玩家路线重合度（基准）', overlapFrac(samples, walkPts) >= 0.99, `overlap=${(100 * overlapFrac(samples, walkPts)).toFixed(1)}%`);

// ---- 飞行仿真：玩家沿 walkPts 走，光球按 orb.js 的"路点 + 子折线"驱动 ----
const st = createOrbState();
st.state = 'follow';
st.pos = { ...walkPts[0] };
const cum = cumLen(walkPts);
const totalLen = polylineLen(walkPts);
const player = { x: walkPts[0].x, y: 0, z: walkPts[0].z, floorY: 0 };
let sPlayer = 0;
const DT = 1 / 60, PLAYER_SPEED = 2.55;
const orbSamples = [];
const flights = [];
let prevState = st.state;
let guard = 0;
while (sPlayer < totalLen - 0.5 && guard++ < 20000) {
  // 玩家前进
  sPlayer = Math.min(totalLen - 0.2, sPlayer + PLAYER_SPEED * DT);
  const pp = pointAt(walkPts, sPlayer);
  player.x = pp.x; player.z = pp.z; player.floorY = pp.y - 1.4;
  // 玩家节点（用于 floorY/地面）
  // 悬停点 = 玩家前方 7m（沿路线）
  const hover = pointAt(walkPts, Math.min(totalLen, sPlayer + 7));
  // 下一个等待节点：路线上第一个"路点"且离光球 >2m
  const orbPi = nearestPointIndex(route, st.pos);
  let target = null;
  for (const w of route.waypoints) {
    if (w.pi <= orbPi) continue;
    if (dist(route.points[w.pi], st.pos) <= 2.0) continue;
    target = w; break;
  }
  let nextWaypoint = null, nextPath = null;
  if (target) {
    const tp = route.points[target.pi];
    nextWaypoint = { x: tp.x, y: tp.y, z: tp.z };
    const a = Math.min(orbPi, target.pi);
    nextPath = [{ ...st.pos }, ...route.points.slice(a, target.pi + 1)];
  }
  const ev = orbStep(st, DT, {
    player: { x: player.x, z: player.z, floorY: player.floorY },
    hoverPoint: { x: hover.x, y: hover.y, z: hover.z },
    nextWaypoint, nextPath, finalStair: null, wantFinal: false,
    playerInStairRegion: false, canFly: true,
  });
  if (st.state === 'fly' && prevState !== 'fly') {
    flights.push({ dur: st.dur, kind: st.kind, from: { ...st.from }, to: { ...st.to } });
  }
  if (st.state === 'fly' || st.state === 'wait' || st.state === 'follow') orbSamples.push({ x: st.pos.x, y: st.pos.y, z: st.pos.z });
  prevState = st.state;
}
const ov = overlapFrac(orbSamples, walkPts, 0.9);
let orbMinWall = Infinity;
for (const p of orbSamples) orbMinWall = Math.min(orbMinWall, wallDistance(p));
check('② 飞行路径与玩家路线重合度 ≥ 80%', ov >= 0.8, `overlap=${(100 * ov).toFixed(1)}% (${orbSamples.length} samples)`);
check('① 飞行路径采样到墙面也 ≥ 0.8m（实际飞行不穿墙）', orbMinWall >= 0.8, `min=${orbMinWall.toFixed(2)}m`);
const wpFlights = flights.filter((f) => f.kind === 'waypoint');
check('③ 飞行段数 ≥ 2（走廊 → 楼梯 → 走廊）', wpFlights.length >= 2, `waypointFlights=${wpFlights.length} all=${flights.length}`);
check('③ 飞行时长 2.5–3.5s', wpFlights.every((f) => f.dur >= 2.5 - 1e-6 && f.dur <= 3.5 + 1e-6),
  wpFlights.map((f) => f.dur.toFixed(2)).join(','));
check('③ 每个 waypoint 段落点都在路线等待节点上（距路点 <0.6m）',
  wpFlights.every((f) => route.waypoints.some((w) => dist(route.points[w.pi], f.to) < 0.6)),
  wpFlights.map((f) => `(${f.to.x.toFixed(0)},${f.to.y.toFixed(1)},${f.to.z.toFixed(0)})`).join(' '));

console.log('\n===== orb-route (pure node) =====');
for (const l of lines) console.log(l);
if (fails.length) { console.log(`\nRESULT: FAIL (${fails.length})`); process.exit(1); }
console.log('\nRESULT: PASS');
