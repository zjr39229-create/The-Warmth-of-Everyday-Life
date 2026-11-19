// 光球路线几何（纯逻辑：不依赖 THREE / DOM，可 node 单测）。
//
// 职责：
//   · 把拓扑节点序列 [{cx,f}] 铺成"玩家将要走的那条路"的折线（走廊中心线 → 楼梯列 →
//     楼梯口平台 → 梯段中心线 → 中间平台 → 下层平台 → 下层走廊）；
//   · 拓扑游标（node/next/t/skip）的**一维运动学**：cursorPoint / advanceCursor；
//   · 兼容面 `walkPath` 的构造（从玩家位置 → 门口 → 游标前方，采样 ≤1.2m）。
//
// 不变量：
//   ① 折线只经过设计好的可走中心线：走廊 z=12；楼梯列沿 stairChain 的净空带
//      （中缝墙 z 15.2~18.8 / x≈col±0.05 必须绕开，见 stairChain 注释）；
//   ② 光球位置永远在这条折线上（单帧位移上限由 advanceCursor 的调用方控制）；
//   ③ walkPath 相邻采样点间距 ≤1.2m（bot 的 4m 前视不会跳过门口/拐角，历史事故 2f0dce5）；
//   ④ 本模块不做世界查询（需要门位置时由调用方给 doorXs），保证 node 可测。
//
// 调试开关：ORB_H（悬浮高度）。
export const ORB_H = 1.4;      // 悬浮高度（地面上方）
const CHUNK = 24;
const FLOOR_H = 4.2;
const Z = 12;                  // 走廊中心线（chunk 行中心）

const X = (cx) => (cx + 0.5) * CHUNK;         // 列中心世界坐标
const Y = (f) => f * FLOOR_H + ORB_H;
const fOfY = (y) => (y - ORB_H) / FLOOR_H;

function addPoint(pts, wp, p, kind) {
  if (typeof p.f !== 'number') p.f = Math.round(fOfY(p.y) * 1000) / 1000;
  pts.push(p);
  if (kind) wp.push({ pi: pts.length - 1, kind, x: p.x, y: p.y, z: p.z, cx: p.cx, f: p.f });
}

/** 楼梯段折线（沿真实可走中心线：landing→flightB→中间平台→flightA→下层 landing）
 *  注意中缝墙（两段梯之间的分隔壁）在 z 15.2~18.8、x≈col±0.05 处，路上必须绕开：
 *  先在本层平台内走到梯段中心线（z=14.2 处横移，距中缝墙 >=0.8），再下梯。 */
function stairChain(pts, wp, cx, f, dir) {
  const col = X(cx);
  const y0 = Y(f);                 // 本层悬浮高度
  const y1 = Y(f + dir);           // 目标层悬浮高度
  const zLand = Z + 1.75;          // 楼梯口平台（走廊北墙内侧）
  const zSafe = Z + 2.6;           // 平台内安全横移线（离楼梯口两侧墙与中缝墙都 >=0.8m）
  const zTop = Z + 3.5;            // flightB top / flightA start
  const zMid = Z + 7.6;            // 中间平台横移线（避开中缝墙）
  const xA = col + (dir < 0 ? 1.13 : -1.13);  // 下楼先 east 半段（flightB）
  const xB = col + (dir < 0 ? -1.13 : 1.13);
  const yMid = (y0 + y1) / 2;
  // 转角：本层走廊中心 → 楼梯口平台 → 平台内横移到梯段中心线
  addPoint(pts, wp, { x: col, y: y0, z: Z, cx, f }, 'corner');
  addPoint(pts, wp, { x: col, y: y0, z: zLand, cx, f }, 'stairEntry');
  addPoint(pts, wp, { x: xA, y: y0, z: zSafe, cx, f }, null);
  // 第一段梯：平台 → 中间平台
  addPoint(pts, wp, { x: xA, y: y0, z: zTop, cx }, null);
  addPoint(pts, wp, { x: xA, y: yMid, z: zMid, cx }, 'midLanding');
  // 中间平台横移（z=19.6，距中缝墙端 18.8 有 0.8m）
  addPoint(pts, wp, { x: xB, y: yMid, z: zMid, cx }, null);
  // 第二段梯：中间平台 → 下层平台
  addPoint(pts, wp, { x: xB, y: y1, z: zTop, cx }, null);
  addPoint(pts, wp, { x: xB, y: y1, z: zSafe, cx, f: f + dir }, null);
  addPoint(pts, wp, { x: col, y: y1, z: zLand, cx, f: f + dir }, 'stairEntry');
  addPoint(pts, wp, { x: col, y: y1, z: Z, cx, f: f + dir }, 'corner');
}

/**
 * guidePath/topo 节点序列 → 折线路线。
 * @param {Array<{cx:number,f:number}>} path
 * @returns {{points:Array<{x,y,z,cx?,f?}>, waypoints:Array<{pi,kind}>, length:number}}
 */
export function buildRoute(path) {
  const points = [], waypoints = [];
  if (!path || path.length === 0) return { points, waypoints, length: 0 };
  let prev = null;
  for (const n of path) {
    if (!prev) {
      addPoint(points, waypoints, { x: X(n.cx), y: Y(n.f), z: Z, cx: n.cx, f: n.f }, 'start');
      prev = n;
      continue;
    }
    if (n.f === prev.f) {
      // 走廊段：每 4m 一个点（旧设计"等待节点 4m 一档"，光球 3.5m 内起飞后能连续跟进）
      const targetPt = { x: X(n.cx), y: Y(n.f), z: Z, cx: n.cx, f: n.f };
      const prevPt = points[points.length - 1];
      const segLen = dist(prevPt, targetPt);
      const nSub = Math.max(1, Math.ceil(segLen / 4));
      for (let k = 1; k <= nSub; k++) {
        const u = k / nSub;
        addPoint(points, waypoints, {
          x: prevPt.x + (targetPt.x - prevPt.x) * u,
          y: prevPt.y + (targetPt.y - prevPt.y) * u,
          z: prevPt.z + (targetPt.z - prevPt.z) * u,
          cx: n.cx, f: n.f,
        }, 'node');
      }
    } else if (n.cx === prev.cx) {
      stairChain(points, waypoints, n.cx, prev.f, Math.sign(n.f - prev.f));
    } else {
      // 理论上拓扑不会斜跨"列+层"；兜底拆成两段（先同层走到列，再下楼）
      addPoint(points, waypoints, { x: X(n.cx), y: Y(prev.f), z: Z, cx: n.cx, f: prev.f }, 'node');
      stairChain(points, waypoints, n.cx, prev.f, Math.sign(n.f - prev.f));
    }
    prev = n;
  }
  return { points, waypoints, length: polylineLen(points) };
}

export function polylineLen(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += dist(pts[i - 1], pts[i]);
  return L;
}

export function dist(a, b) {
  const dx = a.x - b.x, dy = (a.y || 0) - (b.y || 0), dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** 点到折线的最短距离（判断玩家是否走离路线） */
export function distToPolyline(p, pts) {
  if (!pts || pts.length === 0) return Infinity;
  if (pts.length === 1) return dist(p, pts[0]);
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

/** 每个点的累计弧长 */
export function cumLen(pts) {
  const out = [0];
  for (let i = 1; i < pts.length; i++) out.push(out[i - 1] + dist(pts[i - 1], pts[i]));
  return out;
}

/** 弧长 s 处的插值点 */
export function pointAt(pts, s) {
  if (pts.length === 0) return { x: 0, y: 0, z: 0 };
  if (pts.length === 1) return { ...pts[0] };
  let acc = 0;
  const target = Math.max(0, Math.min(polylineLen(pts), s));
  for (let i = 1; i < pts.length; i++) {
    const d = dist(pts[i - 1], pts[i]);
    if (acc + d >= target) {
      const u = d > 1e-9 ? (target - acc) / d : 0;
      return {
        x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * u,
        y: (pts[i - 1].y || 0) + ((pts[i].y || 0) - (pts[i - 1].y || 0)) * u,
        z: pts[i - 1].z + (pts[i].z - pts[i - 1].z) * u,
      };
    }
    acc += d;
  }
  return { ...pts[pts.length - 1] };
}

/** 等距采样（含首尾） */
export function sampleRoute(routeOrPts, step = 0.25) {
  const pts = Array.isArray(routeOrPts) ? routeOrPts : routeOrPts.points;
  const L = polylineLen(pts);
  const n = Math.max(2, Math.ceil(L / step));
  const out = [];
  for (let i = 0; i <= n; i++) out.push(pointAt(pts, (i / n) * L));
  return out;
}

/** 子折线：从 route 的 fromPi 到 toPi（调试/旧调用兼容） */
export function subRoute(route, fromPi, toPi) {
  const a = Math.max(0, Math.min(fromPi, toPi));
  const b = Math.min(route.points.length - 1, Math.max(fromPi, toPi));
  return route.points.slice(a, b + 1);
}

/** 最近路线点索引 */
export function nearestPointIndex(route, pos) {
  let best = 0, bd = Infinity;
  for (let i = 0; i < route.points.length; i++) {
    const d = dist(route.points[i], pos);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

/** 位置在折线上的投影弧长（起点/子折线用；避免从"身后顶点"开始走） */
export function projectArc(pts, pos) {
  if (pts.length < 2) return 0;
  let best = 0, bestD = Infinity, acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const abx = b.x - a.x, aby = (b.y || 0) - (a.y || 0), abz = b.z - a.z;
    const L2 = abx * abx + aby * aby + abz * abz;
    let u = L2 > 1e-9 ? ((pos.x - a.x) * abx + ((pos.y || 0) - (a.y || 0)) * aby + (pos.z - a.z) * abz) / L2 : 0;
    u = Math.max(0, Math.min(1, u));
    const q = { x: a.x + abx * u, y: (a.y || 0) + aby * u, z: a.z + abz * u };
    const d = dist(q, pos);
    if (d < bestD) { bestD = d; best = acc + dist(a, b) * u; }
    acc += dist(a, b);
  }
  return best;
}

// ---------------------------------------------------------------------------
// 拓扑游标（一维运动学）—— 光球位置唯一来源
//
// cursor = { node, next, skip, nextSkip, t }：位于 node→next 边上 t∈[0,1] 处。
// 相邻节点由调用方给的 nextFn(node, dir, skip) 决定（= topo.nextNode），
// 本模块只做纯运动学，不 import topo，避免纯几何测试拖入世界依赖。
//
// 角点净空：拓扑边是"节点直线"，但 landing→flight / flight→lowerLanding 这两类
// 边在楼梯口是直角弯，直线插值会贴楼梯侧墙（实测 0.59/0.72m < 0.8m 门禁）。
// 这两类边改用与 buildRoute.stairChain 相同的净空折线（z=14.6 处先横移再进梯段）。
// ---------------------------------------------------------------------------
const CORNER_Z = 14.6;         // 楼梯口平台安全横移线（buildRoute.stairChain 的 zSafe）
const _via1 = { x: 0, y: 0, z: 0 };
const _via2 = { x: 0, y: 0, z: 0 };

function edgeVias(A, B) {
  if (A.kind === 'landing' && B.kind === 'flight') {
    _via1.x = B.x; _via1.y = A.y; _via1.z = CORNER_Z;
    return 1;
  }
  if (A.kind === 'flight' && B.kind === 'lowerLanding') {
    _via1.x = A.x; _via1.y = A.y; _via1.z = CORNER_Z;
    _via2.x = B.x; _via2.y = B.y; _via2.z = CORNER_Z;
    return 2;
  }
  return 0;
}

/** 游标当前世界点（含悬浮高度）。 */
export function cursorPoint(cursor) {
  const out = { x: 0, y: 0, z: 0 };
  return cursorPointInto(out, cursor);
}

/** 把游标点写进已有对象（热路径零分配用）。 */
export function cursorPointInto(out, cursor) {
  const c = cursor;
  if (!c || !c.node) { out.x = 0; out.y = ORB_H; out.z = 0; return out; }
  const a = c.node, b = c.next;
  if (!b) { out.x = a.x; out.y = a.y + ORB_H; out.z = a.z; return out; }
  const t = Math.max(0, Math.min(1, c.t));
  const viaN = edgeVias(a, b);
  if (viaN === 0) {
    out.x = a.x + (b.x - a.x) * t;
    out.y = a.y + (b.y - a.y) * t + ORB_H;
    out.z = a.z + (b.z - a.z) * t;
    return out;
  }
  // 折线：A → (via1) → (via2) → B，按弧长比例映射 t
  if (viaN === 1) {
    const L1 = Math.hypot(_via1.x - a.x, _via1.y - a.y, _via1.z - a.z);
    const L2 = Math.hypot(b.x - _via1.x, b.y - _via1.y, b.z - _via1.z);
    const total = L1 + L2;
    let s = t * total;
    if (s <= L1) {
      const u = L1 > 1e-9 ? s / L1 : 1;
      out.x = a.x + (_via1.x - a.x) * u;
      out.y = a.y + (_via1.y - a.y) * u + ORB_H;
      out.z = a.z + (_via1.z - a.z) * u;
    } else {
      s -= L1;
      const u = L2 > 1e-9 ? Math.min(1, s / L2) : 1;
      out.x = _via1.x + (b.x - _via1.x) * u;
      out.y = _via1.y + (b.y - _via1.y) * u + ORB_H;
      out.z = _via1.z + (b.z - _via1.z) * u;
    }
    return out;
  }
  const L1 = Math.hypot(_via1.x - a.x, _via1.y - a.y, _via1.z - a.z);
  const L2 = Math.hypot(_via2.x - _via1.x, _via2.y - _via1.y, _via2.z - _via1.z);
  const L3 = Math.hypot(b.x - _via2.x, b.y - _via2.y, b.z - _via2.z);
  const total = L1 + L2 + L3;
  let s = t * total;
  let seg;
  if (s <= L1 || L1 < 1e-6) { seg = 0; }
  else if (s <= L1 + L2 || L2 < 1e-6) { seg = 1; s -= L1; }
  else { seg = 2; s -= L1 + L2; }
  if (seg === 0) {
    const u = L1 > 1e-9 ? Math.min(1, s / L1) : 1;
    out.x = a.x + (_via1.x - a.x) * u;
    out.y = a.y + (_via1.y - a.y) * u + ORB_H;
    out.z = a.z + (_via1.z - a.z) * u;
  } else if (seg === 1) {
    const u = L2 > 1e-9 ? Math.min(1, s / L2) : 1;
    out.x = _via1.x + (_via2.x - _via1.x) * u;
    out.y = _via1.y + (_via2.y - _via1.y) * u + ORB_H;
    out.z = _via1.z + (_via2.z - _via1.z) * u;
  } else {
    const u = L3 > 1e-9 ? Math.min(1, s / L3) : 1;
    out.x = _via2.x + (b.x - _via2.x) * u;
    out.y = _via2.y + (b.y - _via2.y) * u + ORB_H;
    out.z = _via2.z + (b.z - _via2.z) * u;
  }
  return out;
}

/**
 * 沿拓扑前进 dist 米（原地修改 cursor）。
 * @returns {{traveled:number, crossings:number}} traveled=实际前进的弧长，crossings=跨过的节点数
 */
export function advanceCursor(cursor, dir, advanceDist, nextFn, onCross) {
  const c = cursor;
  if (!c || !c.node || !(advanceDist > 0)) return { traveled: 0, crossings: 0 };
  let remain = advanceDist, guard = 0, crossings = 0, traveled = 0;
  while (remain > 1e-6 && guard++ < 64) {
    if (!c.next) {
      const r = nextFn(c.node, dir, !!c.skip);
      if (!r || !r.node) break;
      c.next = r.node;
      // nextSkip = 跨入该边后"新节点自己的 skip 语义"（topo: lowerLanding→corridor 为 true）
      c.nextSkip = !!r.skipDown;
    }
    const edge = dist(c.node, c.next);
    if (edge < 1e-4) {
      c.node = c.next; c.next = null; c.t = 0;
      c.skip = !!c.nextSkip; c.nextSkip = false;
      if (onCross) onCross(c.node, traveled);
      crossings++;
      continue;
    }
    const rem = (1 - c.t) * edge;
    if (remain < rem) {
      c.t += remain / edge;
      traveled += remain;
      remain = 0;
    } else {
      remain -= rem;
      traveled += rem;
      c.node = c.next;
      c.next = null;
      c.t = 0;
      c.skip = !!c.nextSkip;
      c.nextSkip = false;
      if (onCross) onCross(c.node, traveled);
      crossings++;
    }
  }
  return { traveled, crossings };
}

/** 从游标向前看 dist 米的点（只读；调试/视觉预测用）。 */
export function cursorAhead(cursor, dir, dist, nextFn) {
  if (!cursor || !cursor.node) return { x: 0, y: ORB_H, z: 0 };
  const c = { node: cursor.node, next: cursor.next, skip: cursor.skip, t: cursor.t };
  advanceCursor(c, dir, dist, nextFn);
  return cursorPoint(c);
}

/** 游标序列号（节点单调性判据；跨节点 +1） */
export function cursorSerial(serial) { return serial | 0; }

// ---------------------------------------------------------------------------
// walkPath（兼容面：shell WALK bot / 门禁的唯一导航路径源）
// ---------------------------------------------------------------------------

/**
 * 从玩家位置构造 walkPath 折线（密集采样 ≤ maxStep）。
 *
 * ⚠ 契约：**相邻采样点间距必须 ≤1.2m**。消费方（bot/玩家引导）用 4m 前视；
 *   采样稀疏时前视会跳过"门口/拐角"点、直接瞄远处节点 → 斜切撞墙
 *   （2026-11-14 实测：去掉 ≤1.2m 加密后 room-exit 5/5 全红）。
 *
 * @param {object} o
 *   o.start      玩家起点 {x,y,z}（y 用 feet+ORB_H，与光球同高）
 *   o.cursor     当前拓扑游标
 *   o.dir        前进方向 ±1
 *   o.nextFn     (node,dir,skip)=>{node,skipDown}，通常传 topo.nextNode
 *   o.inRoom     玩家是否在房间内（房间内需要先走"房间→门→走廊"的轴对齐段）
 *   o.doorXs     该列两扇门的世界 x（设计值 ox±4；可省略 = 用设计值）
 *   o.maxLen     向前裁剪长度（默认 45m）
 *   o.maxStep    采样上限（默认 1.2m，契约）
 */
export function buildWalkPath(o) {
  const start = o.start;
  const cursor = o.cursor;
  const dir = o.dir >= 0 ? 1 : -1;
  const maxLen = o.maxLen ?? 45;
  const maxStep = o.maxStep ?? 1.2;
  const out = [{ x: start.x, y: start.y, z: start.z }];
  let doorX = null;

  // ---- 房间 → 门 → 走廊（轴对齐，避免斜切课桌/墙） ----
  if (o.inRoom) {
    const cx = Math.floor(start.x / CHUNK);
    const oz = (Math.floor(start.z / CHUNK) + 0.5) * CHUNK;
    const ox = (cx + 0.5) * CHUNK;
    const south = start.z > Z + 1.55;
    const doorXs = o.doorXs && o.doorXs.length >= 2 ? o.doorXs : [ox - 4, ox + 4];
    // 选择"方向一致"的门：dir>0 优先取不小于玩家的门，dir<0 反之；否则取最近的
    const sorted = doorXs.slice().sort((a, b) => Math.abs(a - start.x) - Math.abs(b - start.x));
    let pick = null;
    for (const cand of sorted) {
      if (dir > 0 ? cand >= start.x - 0.5 : cand <= start.x + 0.5) { pick = cand; break; }
    }
    doorX = pick == null ? sorted[0] : pick;
    const zDoor = south ? Z + 1 : Z - 1;      // 走廊侧门口
    if (south) {
      const zAisle = oz + 6.5;
      const nearDoor = Math.abs(start.x - doorX) < 2.0 && start.z <= zAisle + 0.5;
      if (!nearDoor) {
        const X0 = ox - 12;
        const clearX = start.x < X0 + 2.4 ? X0 + 1.9 : (start.x > X0 + 19.0 ? X0 + 21.0 : start.x);
        if (Math.abs(clearX - start.x) > 0.05) out.push({ x: clearX, y: start.y, z: start.z });
        out.push({ x: clearX, y: start.y, z: zAisle });
        out.push({ x: doorX, y: start.y, z: zAisle });
      } else if (Math.abs(start.x - doorX) > 0.05) {
        out.push({ x: doorX, y: start.y, z: start.z });
      }
    }
    out.push({ x: doorX, y: start.y, z: zDoor });
    out.push({ x: doorX, y: start.y, z: Z });
  }

  // ---- 从游标向前投影（与光球实际运动同源） ----
  if (cursor && cursor.node) {
    const dirSign = dir;
    const prefixLen = out.length;
    let doorAligned = doorX === null;
    const pastDoor = (q) => doorAligned || (dirSign > 0 ? q.x >= doorX - 0.5 : q.x <= doorX + 0.5);
    const pushPt = (q) => {
      if (!doorAligned) {
        if (!pastDoor(q)) return;
        doorAligned = true;
      }
      out.push(q);
    };
    const pushCursorChain = () => {
      pushPt(cursorPoint(cursor));
      // 沿拓扑前进，skip 语义与 advanceCursor 完全一致：
      // 跨入 next 后，新节点的 skip = cursor.nextSkip（lowerLanding→corridor 为 true）。
      let n = cursor.node, nx = cursor.next, skip = !!cursor.skip;
      if (nx) { skip = !!cursor.nextSkip; }
      for (let i = 0; i < 60; i++) {
        if (!nx) {
          const r = o.nextFn(n, dirSign, skip);
          if (!r || !r.node) break;
          nx = r.node;
          skip = !!r.skipDown;
        }
        pushPt({ x: nx.x, y: nx.y + ORB_H, z: nx.z });
        n = nx;
        nx = null;
      }
    };
    pushCursorChain();
    // 兜底：门口过滤后一个点都没有（例如游标在楼梯井里）→ 用未过滤的点
    if (out.length === prefixLen && doorX !== null) {
      doorAligned = true;
      pushCursorChain();
    }
  }

  // ---- 向后裁到 maxLen ----
  const trimmed = [out[0]];
  let L = 0;
  for (let i = 1; i < out.length; i++) {
    const d = dist(out[i], out[i - 1]);
    if (L + d > maxLen && trimmed.length >= 2) break;
    L += d;
    trimmed.push(out[i]);
  }
  // ---- 加密到 ≤maxStep ----
  const dense = [trimmed[0]];
  for (let i = 1; i < trimmed.length; i++) {
    const a = trimmed[i - 1], b = trimmed[i];
    const seg = dist(a, b);
    const n = Math.max(1, Math.ceil(seg / maxStep));
    for (let k = 1; k <= n; k++) {
      const u = k / n;
      dense.push({
        x: a.x + (b.x - a.x) * u,
        y: a.y + (b.y - a.y) * u,
        z: a.z + (b.z - a.z) * u,
      });
    }
  }
  return dense;
}


/**
 * 按弧长加密：相邻点间距 ≤maxStep（保留原有顶点；门禁采样/纯几何测试复用）。
 */
export function denseResample(pts, maxStep = 0.25) {
  if (!pts || pts.length === 0) return [];
  const out = [{ x: pts[0].x, y: pts[0].y || 0, z: pts[0].z }];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const seg = dist(a, b);
    const n = Math.max(1, Math.ceil(seg / maxStep));
    for (let k = 1; k <= n; k++) {
      const u = k / n;
      out.push({
        x: a.x + (b.x - a.x) * u,
        y: (a.y || 0) + ((b.y || 0) - (a.y || 0)) * u,
        z: a.z + (b.z - a.z) * u,
      });
    }
  }
  return out;
}
