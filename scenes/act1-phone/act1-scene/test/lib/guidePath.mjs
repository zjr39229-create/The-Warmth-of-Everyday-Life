// 【测试专用 · 不是运行时模块】走廊图寻路纯函数（不依赖 THREE / WebGL / DOM）。
//
// 2026-11-17 重构后，生产路径的**唯一真相源是 orb**（topo 游标 + orbRoute.buildRoute，
// 程序化滚动窗口、无终点、遇楼梯下行）；本文件是旧"目标点 Dijkstra"的保留实现，
// 只被 `test/guide-path.mjs`（纯 node 门禁）使用，用来守住图/代价/可达性这些纯数学不变量。
// 因此从 `src/world/` 下沉到 `test/lib/`（不进 bundle、不参与运行时）。
//
// 图：节点 = (cx, f)，只在走廊上（z = chunk 中心行）。
// 边：同层 cx±1（24m）；楼梯列 (isStairColumn) 可上下层（约 7.4m 等效代价）。
//
// 输出：
//   planPath(start, goal) -> { path:[{cx,f}], cost, found }
//   directions(path)      -> [{ kind:'walk'|'stair', dir:+1|-1 }]（走廊只有左右）
//   routeSet(path)        -> Set<'cx,f'>

import { CFG } from '../../src/config.js';
import { isStairColumn, ROOF } from '../../src/world/layout.js';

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

