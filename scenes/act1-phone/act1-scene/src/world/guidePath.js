// 纯逻辑寻路 / 引导守卫（不依赖 THREE / WebGL / DOM，可纯 node 单测）。
//
// 图：节点 = (cx, f)，只在走廊上（z = chunk 中心行）。
// 边：同层 cx±1（24m）；楼梯列 (isStairColumn) 可上下层（约 7.4m 等效代价）。
// 目标：光球/剧情节点所在列 + 楼层；FINAL 快走时改走"最近可下楼梯"。
//
// 输出：
//   planPath(start, goal) -> { path:[{cx,f}], cost, found }
//   directions(path)      -> [{ kind:'walk'|'stair', dir:+1|-1 }]（走廊只有左右）
//   routeSet(path)        -> Set<'cx,f'>（点灯用）
//   computeGuards({...})  -> { airWalls:[AABB], seals:[{x,y,z,r}] }（雾封 + 空气墙）

import { CFG } from '../config.js';
import { isStairColumn, ROOF } from './layout.js';

export const CHUNK = CFG.chunk;
export const FLOOR_H = CFG.floorH;
const WALK_COST = CHUNK;
const STAIR_COST = FLOOR_H + 3.2;   // 楼梯要走到北侧 landing 再上下，等效多 ~3m
const MAX_EXPAND = 4000;

export function nodeKey(cx, f) { return cx + ',' + f; }
export function nodeOfPlayer(pos) {
  return { cx: Math.floor(pos.x / CHUNK), f: Math.floor((pos.y + 0.4) / FLOOR_H) };
}
export function nodeWorldX(cx) { return (cx + 0.5) * CHUNK; }
export function nodeWorldY(f) { return f * FLOOR_H; }

/** 目标世界坐标 → 节点（targetPos 是光球位置，y 在目标楼层 +1.6） */
export function goalNodeOf(targetPos, beatFloor = null) {
  const f = (beatFloor !== null && beatFloor !== undefined)
    ? beatFloor
    : Math.floor((targetPos.y - 1.6) / FLOOR_H);
  return { cx: Math.floor(targetPos.x / CHUNK), f };
}

/**
 * Dijkstra（图很小：走廊是 1D，楼层有限）。窗口围绕起点/终点各留 4 列、8 层。
 */
export function planPath(start0, goal0) {
  // 玩家不会在屋顶以上；对越界起点做钳制，保证一定落在图里
  const start = { cx: start0.cx, f: Math.min(start0.f, ROOF) };
  const goal = { cx: goal0.cx, f: Math.min(goal0.f, ROOF) };
  const cxLo = Math.min(start.cx, goal.cx) - 4;
  const cxHi = Math.max(start.cx, goal.cx) + 4;
  const fLo = Math.min(start.f, goal.f) - 8;
  const fHi = Math.min(ROOF, Math.max(start.f, goal.f) + 8);
  const startKey = nodeKey(start.cx, start.f);
  const goalKey = nodeKey(goal.cx, goal.f);
  const dist = new Map([[startKey, 0]]);
  const prev = new Map();
  const open = [{ key: startKey, cx: start.cx, f: start.f, d: 0 }];
  let expanded = 0;
  while (open.length && expanded < MAX_EXPAND) {
    // 小顶堆可用数组排序代替：节点数 < 2k，代价很小
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].d < open[bi].d) bi = i;
    const cur = open.splice(bi, 1)[0];
    if (dist.get(cur.key) < cur.d - 1e-9) continue;
    expanded++;
    if (cur.key === goalKey) break;
    const push = (cx, f, cost) => {
      if (cx < cxLo || cx > cxHi || f < fLo || f > fHi) return;
      if (f > ROOF) return;
      const k = nodeKey(cx, f);
      const nd = cur.d + cost;
      if (!dist.has(k) || nd < dist.get(k) - 1e-9) {
        dist.set(k, nd);
        prev.set(k, cur.key);
        open.push({ key: k, cx, f, d: nd });
      }
    };
    push(cur.cx + 1, cur.f, WALK_COST);
    push(cur.cx - 1, cur.f, WALK_COST);
    if (isStairColumn(cur.cx)) {
      push(cur.cx, cur.f + 1, STAIR_COST);
      push(cur.cx, cur.f - 1, STAIR_COST);
    }
  }
  if (!dist.has(goalKey)) return { path: [], cost: Infinity, found: false };
  const path = [];
  let k = goalKey;
  let guard = 0;
  while (k && guard++ < 5000) {
    const [cx, f] = k.split(',').map(Number);
    path.push({ cx, f });
    if (k === startKey) break;
    k = prev.get(k);
  }
  path.reverse();
  return { path, cost: dist.get(goalKey), found: true };
}

/** 路径 → 走廊左右/楼梯指令（中间可能因为找楼梯反向） */
export function directions(path) {
  const out = [];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    if (b.cx !== a.cx) out.push({ kind: 'walk', dir: Math.sign(b.cx - a.cx) });
    else if (b.f !== a.f) out.push({ kind: 'stair', dir: Math.sign(b.f - a.f) });
  }
  return out;
}

/** 点灯用：路径上的 (cx,f) 集合 */
export function routeSet(path) {
  const s = new Set();
  for (const n of path) s.add(nodeKey(n.cx, n.f));
  return s;
}

/** 路径上水平净位移（走廊左右性：应该等于终点-起点） */
export function netWalk(path) {
  if (path.length < 2) return 0;
  return path[path.length - 1].cx - path[0].cx;
}

/** 路径中用于下楼的楼梯列（没有则 null） */
export function stairColumnOf(path) {
  for (let i = 1; i < path.length; i++) {
    if (path[i].cx === path[i - 1].cx && path[i].f !== path[i - 1].f) return path[i].cx;
  }
  return null;
}

const box = (x, y, z, w, h, d) => ({
  minX: x - w / 2, maxX: x + w / 2,
  minY: y - h / 2, maxY: y + h / 2,
  minZ: z - d / 2, maxZ: z + d / 2,
});

/**
 * 空气墙 + 雾封。
 * 只封"非路线方向"：身后、目标前方、当前层非路线的楼梯口。不封侧房（避免被关起来）。
 *
 * 关键：身后的墙必须是**锚定**的，不能每帧跟着玩家跑（跟着跑就永远追不上、永远不会挡人）。
 * 调用方（guide.js）维护 backCx（只随玩家前进向后跳，绝不后退）；这里只负责放墙。
 * @param {{player:object, path:Array, goal:object, backCx?:number, aheadCx?:number}} o
 */
export function computeGuards({ player, path, goal, backCx = null, aheadCx = null, wallZ = CHUNK / 2, halfCorr = CFG.corrHalf }) {
  const airWalls = [];
  const seals = [];
  if (!path || path.length < 2) return { airWalls, seals };
  const p0 = path[0];
  const p1 = path[1];
  let dirX = p1.cx - p0.cx;
  if (dirX === 0) dirX = Math.sign(goal.cx - p0.cx) || 1;
  dirX = Math.sign(dirX) || 1;
  const py = nodeWorldY(p0.f);
  const goalDir = Math.sign(goal.cx - p0.cx) || dirX;
  const last = path[path.length - 1];
  const lastY = nodeWorldY(last.f);
  // 身后的墙：锚定列（guide 维护，只随玩家前进向后跳，绝不后退）；默认"玩家后 2 列"
  const backChunk = Number.isFinite(backCx) ? backCx : p0.cx - goalDir * 2;
  const behindX = nodeWorldX(backChunk);
  airWalls.push(box(behindX, py + 1.2, wallZ, 0.3, 2.6, 2 * halfCorr + 0.3));
  seals.push({ x: behindX, y: py + 1.7, z: wallZ, r: 5.5 });
  // 目标前方的墙：锚定在目标列再前 2 列（SEARCH 时静止，FINAL 时随光球前进）
  const aheadChunk = Number.isFinite(aheadCx) ? aheadCx : goal.cx + goalDir * 2;
  const aheadX = nodeWorldX(aheadChunk);
  airWalls.push(box(aheadX, lastY + 1.2, wallZ, 0.3, 2.6, 2 * halfCorr + 0.3));
  seals.push({ x: aheadX, y: lastY + 1.7, z: wallZ, r: 5.5 });
  // U6（用户验收）：不再给"非路线的楼梯口"放空气墙/雾封。
  // 之前这堵墙是隐形的，玩家从走廊进楼梯口会被"无征兆挡住"（还以为是建模挡板），
  // 而且 U3 要求玩家能自由走进楼梯触发摔倒 —— 楼梯口必须始终可通行，只用灯光做引导。
  return { airWalls, seals, dirX, goalDir, backChunk, aheadChunk };
}

/** 点灯目标：路径上的区块亮，玩家所在区块正常，其余接近熄灭 */
export function routeLampTarget({ onRoute, isCurrent, sensor = 0, active = false, base = 0.06, routeGain = 2.2 }) {
  if (!active) return base + (1 - base) * Math.max(0, Math.min(1, sensor));
  if (isCurrent) return 1.0;
  if (onRoute) return routeGain;
  return base;
}
