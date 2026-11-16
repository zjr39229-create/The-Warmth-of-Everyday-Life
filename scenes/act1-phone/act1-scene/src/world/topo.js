// 拓扑（设计数据）—— 光球 / walkPath / bot 的路线来源。
//
// 用户/Lead 2026-11-13：不要再从 collider 几何反推路线（已连续踩 5 次坑）。
// 这里按布局规则（layout.js 的列类型）生成**确定性的拓扑节点与连接**：
//   corridor(cx,f) ──walk── corridor(cx±1,f)
//   corridor(cx,f) ──down── landing(cx,f) ──down── flightB[0..n] ──down── mid(cx,f)
//        ──down── flightA[0..n] ──down── lowerLanding(cx,f-1) ──walk── corridor(cx,f-1)
// 节点 y 是**设计值**（楼层/踏步），与 collider 无关；楼梯中平台有独立节点（mid）。
// 无限向下：从任意走廊节点沿 down 可一直下到任意层。
import { isStairColumn, chunkType } from './layout.js';

/** 该 (列,层) 是否真的有楼梯几何（chunk 类型为 stair）。
 *  不能只看列号：例如 cx=-5 列号满足 isStairColumn，但 chunkType 是 atrium，
 *  按列号造楼梯会把玩家/光球带进"没有台阶的黑空间"（用户 2026-11-14 反馈）。 */
function isRealStair(cx, f) {
  const t = chunkType(cx, 0, f);
  return t === 'stair' || t === 'roof_stair';
}

const CH = 24;
const FH = 4.2;
const Z = 12;              // 走廊中心线
const HALF = 12;

export const corridorX = (cx) => (cx + 0.5) * CH;

function node(id, kind, x, y, z, cx, f, extra = {}) {
  return { id, kind, x, y, z, cx, f, ...extra };
}

export function corridorNode(cx, f) {
  return node(`C:${cx}:${f}`, 'corridor', corridorX(cx), f * FH, Z, cx, f);
}
export function landingNode(cx, f) {
  return node(`L:${cx}:${f}`, 'landing', corridorX(cx), f * FH, 13.75, cx, f);
}
export function lowerLandingNode(cx, f) {
  // f = 该 landing 所在楼层（从 f+1 下来的终点）
  return node(`LL:${cx}:${f}`, 'lowerLanding', corridorX(cx), f * FH, 13.75, cx, f);
}
export function midNode(cx, f) {
  return node(`M:${cx}:${f}`, 'mid', corridorX(cx), f * FH - 2.1, 19.6, cx, f);
}
const STAIR_TOP = 15.5, STAIR_MID = 19.6, STAIR_STEPS = 12, STAIR_RUN = (STAIR_MID - STAIR_TOP) / STAIR_STEPS;
function flightB(cx, f) {
  const x = corridorX(cx) + 1.13;
  const pts = [];
  // 线性坡道节点（每级一个）：弦高≈0、光球下降平滑（不会每级跳 0.175m）
  for (let i = 1; i <= STAIR_STEPS; i++) {
    const u = i / STAIR_STEPS;
    pts.push(node(`FB:${cx}:${f}:${i - 1}`, 'flight', x, f * FH - 2.1 * u, STAIR_TOP + STAIR_RUN * i, cx, f));
  }
  return pts;
}
function flightA(cx, f) {
  const x = corridorX(cx) - 1.13;
  const pts = [];
  for (let i = 1; i <= STAIR_STEPS; i++) {
    const u = i / STAIR_STEPS;
    pts.push(node(`FA:${cx}:${f}:${i - 1}`, 'flight', x, f * FH - 2.1 - 2.1 * u, STAIR_MID - STAIR_RUN * i, cx, f));
  }
  return pts;
}

/** 一层楼梯的全部节点（从上层 landing 到下层 landing） */
export function stairNodes(cx, f) {
  return [landingNode(cx, f), ...flightB(cx, f), midNode(cx, f), ...flightA(cx, f), lowerLandingNode(cx, f - 1)];
}

/** 起点最近的拓扑节点（用 3D 距离；楼梯同 (x,z) 靠 y 区分中平台/上下层） */
export function nearestNode(start) {
  const cx0 = start.cx !== undefined ? start.cx : Math.floor(start.x / CH);
  const f0 = start.f !== undefined ? start.f : Math.floor((start.feet + 0.45) / FH);
  const cands = [];
  for (let dcx = -1; dcx <= 1; dcx++) {
    for (let df = -1; df <= 1; df++) {
      const cx = cx0 + dcx, f = f0 + df;
      cands.push(corridorNode(cx, f));
      if (isRealStair(cx, f)) cands.push(landingNode(cx, f), lowerLandingNode(cx, f - 1), midNode(cx, f), ...flightB(cx, f), ...flightA(cx, f));
    }
  }
  let cur = null, best = Infinity;
  for (const n of cands) {
    const d = Math.hypot(n.x - start.x, n.z - start.z, (n.y + 1.4) - start.feet);
    if (d < best) { best = d; cur = n; }
  }
  return cur || corridorNode(cx0, f0);
}

/**
 * 拓扑游标的核心：给当前节点 + 方向，返回下一节点与新的 skipDown。
 * 这是光球"游标模型"唯一的前进规则（不依赖玩家位置/路径数组）。
 */
export function nextNode(node, dir, skipDown = false) {
  const n = node;
  let next = null, nextSkip = skipDown;
  if (n.kind === 'corridor') {
    if (isRealStair(n.cx, n.f) && !skipDown) next = landingNode(n.cx, n.f);
    else { next = corridorNode(n.cx + dir, n.f); nextSkip = false; }
  } else if (n.kind === 'landing') {
    next = flightB(n.cx, n.f)[0];
  } else if (n.kind === 'flight') {
    const isB = n.id.startsWith('FB:');
    const idx = Number(n.id.split(':')[3]);
    const arr = isB ? flightB(n.cx, n.f) : flightA(n.cx, n.f);
    next = idx < arr.length - 1 ? arr[idx + 1] : (isB ? midNode(n.cx, n.f) : lowerLandingNode(n.cx, n.f - 1));
  } else if (n.kind === 'mid') {
    next = flightA(n.cx, n.f)[0];
  } else if (n.kind === 'lowerLanding') {
    next = corridorNode(n.cx, n.f);
    nextSkip = true;
  }
  return { node: next, skipDown: nextSkip };
}

/** 从起点沿"向下/向前"走，产出拓扑节点序列（walkPath/门禁用） */
export function walkNodes(start, maxNodes = 160) {
  const dir = start.dir >= 0 ? 1 : -1;
  let cur = nearestNode(start);
  let skipDown = false;
  const out = [cur];
  for (let step = 0; step < maxNodes; step++) {
    const r = nextNode(cur, dir, skipDown);
    if (!r.node) break;
    out.push(r.node);
    skipDown = r.skipDown;
    cur = r.node;
  }
  return out;
}

/** 连续向下多少层（用于门禁） */
export function floorDrop(nodes) {
  if (!nodes.length) return 0;
  let minF = Infinity;
  for (const n of nodes) minF = Math.min(minF, n.f);
  return nodes[0].f - minF;
}

/** 每个 chunk 的 topo（设计数据）：节点 + 本地 links；跨 chunk 用节点 id 引用。
 *  corridor ↔ corridor(cx±1) walk；楼梯列：corridor ─down→ landing → flightB… → mid → flightA… → lowerLanding → corridor(f-1)。
 *  房间类 chunk 第一版只挂走廊节点（门/课桌段仍由 walkPath 的几何段处理）。 */
export function chunkTopo(cx, cz, f, type) {
  const corridor = corridorNode(cx, f);
  const nodes = [corridor];
  const links = [
    { to: corridorNode(cx + 1, f).id, kind: 'walk' },
    { to: corridorNode(cx - 1, f).id, kind: 'walk' },
  ];
  if (type === 'window' || type === 'classroom') {
    // 房间 chunk：门/过道拓扑（阶段 2）
    const room = roomNodes(cx, cz, f);
    for (const n of room.nodes) if (!nodes.find((q) => q.id === n.id)) nodes.push(n);
    for (const L of room.links) links.push(L);
  }
  if (type === 'stair' || type === 'roof_stair') {
    const landing = landingNode(cx, f);
    const fb = flightB(cx, f);
    const mid = midNode(cx, f);
    const fa = flightA(cx, f);
    const lower = lowerLandingNode(cx, f - 1);
    nodes.push(landing, ...fb, mid, ...fa, lower);
    links.push({ to: landing.id, kind: 'down' });
    let prev = landing;
    for (const n of [...fb, mid, ...fa, lower]) { links.push({ to: n.id, kind: n.kind === 'mid' || n.kind === 'flight' ? 'down' : 'down' }); void prev; prev = n; }
    // lowerLanding → 下层走廊（walk）
    links.push({ to: corridorNode(cx, f - 1).id, kind: 'walk' });
  }
  return { id: `${cx},${cz},${f}`, type: type || 'corridor', nodes, links };
}
/** 房间 chunk 的门/过道拓扑（阶段 2）：
 *  corridor ─walk→ door(走廊侧) ─walk→ door(房间侧) ─walk→ 前部过道链 ─walk→ 侧通道/中过道/后过道。
 *  房间内只铺"设计上的净空带"：前部 z=13.9、中过道 z=oz+6.5、后过道 z=oz+11.2、两侧 x=X0+1.9 / X1-1.9。
 *  这样 room/exist 不再靠临时几何判断，门位置来自设计数据（rooms.js DOOR_A/B = ox±4）。 */
export function roomNodes(cx, cz, f) {
  const ox = (cx + 0.5) * CH, oz = (cz + 0.5) * CH;
  const X0 = ox - HALF, X1 = ox + HALF;
  const nodes = [], links = [];
  const push = (id, kind, x, z) => { const n = node(id, kind, x, f * FH, z, cx, f); nodes.push(n); return n; };
  const link = (a, b, kind = 'walk') => { links.push({ from: a.id, to: b.id, kind }); links.push({ from: b.id, to: a.id, kind }); };
  const corridor = corridorNode(cx, f);
  // 两扇门（设计值 ox±4，与 rooms.js 一致）
  const doorXs = [ox - 4, ox + 4];
  const zFront = 13.9, zMid = oz + 6.5, zRear = oz + 11.2;
  const frontXs = [];
  for (const dx of doorXs) frontXs.push(dx);
  const laneW = X0 + 1.9, laneE = X1 - 1.9;
  frontXs.push(laneW, laneE);
  frontXs.sort((a, b) => a - b);
  const frontChain = [];
  for (let i = 0; i < frontXs.length; i++) frontChain.push(push(`RF:${cx}:${f}:${i}`, 'door', frontXs[i], zFront));
  for (let i = 1; i < frontChain.length; i++) link(frontChain[i - 1], frontChain[i]);
  // 门节点：走廊侧 / 房间侧
  for (let d = 0; d < doorXs.length; d++) {
    const dc = push(`DC:${cx}:${f}:${d}`, 'door', doorXs[d], Z);
    const dr = push(`DR:${cx}:${f}:${d}`, 'door', doorXs[d], 13.45);
    link(dc, corridor);
    link(dc, dr);
    // 房间门 → 前部过道链里最近的点
    let best = frontChain[0], bd = Infinity;
    for (const fn of frontChain) { const dd = Math.abs(fn.x - doorXs[d]); if (dd < bd) { bd = dd; best = fn; } }
    link(dr, best);
  }
  // 侧通道（垂直）+ 中/后过道（水平）
  const laneNodes = { W: [], E: [] };
  for (const [key, lx] of [['W', laneW], ['E', laneE]]) {
    let prev = null;
    for (let i = 0; i < 6; i++) {
      const z = zFront + (zRear - zFront) * (i / 5);
      const n = push(`RL:${cx}:${f}:${key}:${i}`, 'lane', lx, z);
      laneNodes[key].push(n);
      if (prev) link(prev, n);
      prev = n;
    }
  }
  // 把前部过道链的 laneW/laneE 点接到侧通道第一点
  for (const [key, lx] of [['W', laneW], ['E', laneE]]) {
    let fc = frontChain[0], bd = Infinity;
    for (const fn of frontChain) { const dd = Math.abs(fn.x - lx); if (dd < bd) { bd = dd; fc = fn; } }
    link(fc, laneNodes[key][0]);
  }
  for (const [key] of [['W'], ['E']]) {
    link(laneNodes[key][2], laneNodes[key][2]); // no-op 占位，保持结构可扩展
  }
  // 中/后过道水平连接 W/E 侧通道
  for (const [midIdx] of [[2], [4]]) {
    link(laneNodes.W[midIdx], laneNodes.E[midIdx]);
  }
  // 走廊节点也放进节点表（便于覆盖率门禁/诊断）
  nodes.push(corridor);
  return { nodes, links };
}