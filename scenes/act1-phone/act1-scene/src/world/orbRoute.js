// 光球预设路线（纯逻辑，不依赖 THREE / DOM）。
//
// 用户验收反馈（2026-11-13）：光球不能"直线飞向 waypoint"（会穿墙/穿栏杆）。
// 必须沿"玩家将要走的那条路"的折线飞：
//   走廊中心线（z = chunk 中心） → 转角（楼梯列）→ 楼梯口平台 → 梯段中心线 →
//   中间平台 → 下段梯 → 下层楼梯口 → 下层走廊中心线；
// 等待节点 = 路线上的关键点（路口/转角/楼梯口平台）。
//
// 本模块：
//   buildRoute(path)   guidePath 的节点序列 [{cx,f}] → { points, waypoints, length }
//   sampleRoute(route, step)  → 等距采样点（门禁用）
//   polylineLen / pointAt  → 沿线插值（飞行用）
//   rootPathOf(points) … 调试

export const ORB_H = 1.4;      // 悬浮高度（地面上方）
const CHUNK = 24, FLOOR_H = 4.2;
const Z = 12;                  // 走廊中心线（chunk 列中心行）
const CORR = 12;

const X = (cx) => (cx + 0.5) * CHUNK;         // 列中心世界坐标
const Y = (f) => f * FLOOR_H + ORB_H;

function addPoint(pts, wp, p, kind) {
  pts.push(p);
  if (kind) wp.push({ pi: pts.length - 1, kind, ...p });
}

/** 楼梯段折线（沿真实可走中心线：landing→flightB→中间平台→flightA→下层 landing）
 *  注意中缝墙（两段梯之间的分隔壁）在 z 15.2~18.8、x≈col±0.05 处，路上必须绕开：
 *  先在本层平台内走到梯段中心线（z=14.2 处横移，距中缝墙 >=0.8），再上/下梯。 */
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
  addPoint(pts, wp, { x: col, y: y0, z: Z }, 'corner');
  addPoint(pts, wp, { x: col, y: y0, z: zLand }, 'stairEntry');
  addPoint(pts, wp, { x: xA, y: y0, z: zSafe }, null);
  // 第一段梯：平台 → 中间平台
  addPoint(pts, wp, { x: xA, y: y0, z: zTop }, null);
  addPoint(pts, wp, { x: xA, y: yMid, z: zMid }, 'midLanding');
  // 中间平台横移（z=19.6，距中缝墙端 18.8 有 0.8m）
  addPoint(pts, wp, { x: xB, y: yMid, z: zMid }, null);
  // 第二段梯：中间平台 → 下层平台
  addPoint(pts, wp, { x: xB, y: y1, z: zTop }, null);
  addPoint(pts, wp, { x: xB, y: y1, z: zSafe }, null);
  addPoint(pts, wp, { x: col, y: y1, z: zLand }, 'stairEntry');
  addPoint(pts, wp, { x: col, y: y1, z: Z }, 'corner');
}

/**
 * guidePath 节点序列 → 折线路线。
 * @param {Array<{cx:number,f:number}>} path
 * @returns {{points:Array<{x,y,z}>, waypoints:Array<{pi,kind}>, length:number}}
 */
export function buildRoute(path) {
  const points = [], waypoints = [];
  if (!path || path.length === 0) return { points, waypoints, length: 0 };
  let prev = null;
  for (const n of path) {
    if (!prev) {
      addPoint(points, waypoints, { x: X(n.cx), y: Y(n.f), z: Z }, 'start');
      prev = n;
      continue;
    }
    if (n.f === prev.f) {
      // 走廊段：每 4m 一个等待节点（新设计：玩家跟上就继续前进，不长时间停）。
      // 为什么不是"chunk 中心 24m"：光球在 3.5m 内起飞、飞到下一个等待点后停下，
      // 若下一个点远在 24m 外，玩家落地时距离会 >12m（追不上）；8m 让跟随距离始终 3–12m。
      const targetPt = { x: X(n.cx), y: Y(n.f), z: Z };
      const prevPt = points[points.length - 1];
      const segLen = dist(prevPt, targetPt);
      const nSub = Math.max(1, Math.ceil(segLen / 4));
      for (let k = 1; k <= nSub; k++) {
        const u = k / nSub;
        addPoint(points, waypoints, {
          x: prevPt.x + (targetPt.x - prevPt.x) * u,
          y: prevPt.y + (targetPt.y - prevPt.y) * u,
          z: prevPt.z + (targetPt.z - prevPt.z) * u,
        }, 'node');
      }
    } else if (n.cx === prev.cx) {
      stairChain(points, waypoints, n.cx, prev.f, Math.sign(n.f - prev.f));
    } else {
      // 理论上 Dijkstra 不会斜跨列+层；兜底拆成两段
      addPoint(points, waypoints, { x: X(n.cx), y: Y(prev.f), z: Z }, 'node');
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

/** 子折线：从 route 的 fromPi 到 toPi（用于一次飞行） */
export function subRoute(route, fromPi, toPi) {
  const a = Math.max(0, Math.min(fromPi, toPi));
  const b = Math.min(route.points.length - 1, Math.max(fromPi, toPi));
  return route.points.slice(a, b + 1);
}

/** 最近路线点索引（给"当前在路线哪个位置"用） */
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
