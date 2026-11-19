// 光球程序化滚动窗口（纯逻辑：不依赖 THREE / DOM，可 node 单测）。
//
// 职责（且仅此）：把"玩家当前拓扑节点 {cx,f} + 前进方向"展开成一条
// **无限向前、遇楼梯列下行**的拓扑节点序列，供 orbRoute.buildRoute 铺折线。
//
// 不变量（重写后必须保持）：
//   ① 没有终点 / 没有 FINAL / 没有"沉进某个指定楼梯口"——窗口只描述"未来的几列 + 下一层"；
//   ② 楼梯列判据与 topo.js **完全同源**（都走 layout.chunkType）：不能按列号猜。
//      历史事故：列号满足 isStairColumn、但 chunkType 是 atrium 的列上按列号造楼梯，
//      光球会把玩家带进"没有台阶的黑空间"（topo.js 里 isRealStair 的注释）；
//   ③ 纯函数、无随机、确定性：同一 (playerNode, dir) 永远同一序列（seek/回归可复现）。
//
// 调试开关：WINDOW_AHEAD_COLS / WINDOW_FLOORS_DOWN 只是"窗口铺多长"；不影响语义。
import { chunkType } from './layout.js';
import { nextNode } from './topo.js';

/** 下到下一层后继续铺几列（保证光球一直有目标、灯引导一直有路径） */
export const WINDOW_AHEAD_COLS = 8;
/** 窗口向下的层数（够光球/灯引导用；不是"剧情终点"） */
export const WINDOW_FLOORS_DOWN = 2;

/**
 * 该 (列,层) 是否有**真实楼梯几何**。
 * 与 topo.js 的 isRealStair 同源：都调用 layout.chunkType（多列判定唯一来源）。
 * 用 f=0 判列属性：chunkType 里 stair/atrium 只由列决定，楼层参数只影响 roof/pool。
 */
export function isRealStairColumn(cx, f = 0) {
  const t = chunkType(cx, 0, f);
  return t === 'stair' || t === 'roof_stair';
}

/** 从 cx 沿 dir 方向找最近的"真实楼梯列"；已在楼梯列直接返回。 */
export function nextStairColumn(cx, dir, maxScan = 12) {
  if (isRealStairColumn(cx)) return cx;
  for (let k = 1; k <= maxScan; k++) {
    const cand = cx + dir * k;
    if (isRealStairColumn(cand)) return cand;
  }
  // 兜底（layout 规则被运行时覆盖打乱时）：按 layout 的列号规则再找，绝不返回 null。
  for (let k = 1; k <= 64; k++) {
    const cand = cx + dir * k;
    if (isRealStairColumn(cand)) return cand;
  }
  return cx + dir * 6;
}

/** dir 方向上、从 cx 到下一段楼梯中"走廊列"的数量（0 = 已在楼梯列） */
export function corridorColsToStair(cx, dir) {
  const col = nextStairColumn(cx, dir);
  return Math.abs(col - cx);
}

/**
 * 滚动窗口节点序列（guidePath/topo 兼容的 [{cx,f}]）。
 * `playerNode` 的 f 是玩家当前所在层（脚所在层）。
 * 结构：本层走廊（到楼梯列）→ 下一层 → 同方向再下几层 → 每层继续铺 aheadCols 列。
 * 无终点：调用方可以从任意深度的节点再调用一次，窗口会继续无界向下铺。
 */
export function proceduralNodes(playerNode, dir = 1, aheadCols = WINDOW_AHEAD_COLS) {
  const cx = playerNode.cx;
  const f = playerNode.f;
  const d = dir >= 0 ? 1 : -1;
  const nodes = [];
  const col = nextStairColumn(cx, d);
  const push = (a, b) => nodes.push({ cx: a, f: b });

  push(cx, f);
  // 本层：走到楼梯列（已在楼梯列则不重复推当前列）
  if (col !== cx) {
    for (let c = cx + d; d > 0 ? c <= col : c >= col; c += d) push(c, f);
  }
  // 下到下一层并继续铺 aheadCols 列
  let curF = f;
  for (let floor = 0; floor < WINDOW_FLOORS_DOWN; floor++) {
    curF -= 1;
    if (floor === 0) {
      push(col, curF);
      for (let k = 1; k <= aheadCols; k++) push(col + d * k, curF);
    } else {
      // 更深层：从上一层的末端列向前找下一段楼梯，继续下行
      const startCx = col + d * aheadCols;
      const c2 = nextStairColumn(startCx, d);
      for (let c = startCx + d; d > 0 ? c <= c2 : c >= c2; c += d) push(c, curF);
      curF -= 1;
      push(c2, curF);
      for (let k = 1; k <= aheadCols; k++) push(c2 + d * k, curF);
      return nodes; // 两层足够（再深由下一帧的窗口续上）
    }
  }
  return nodes;
}

/** 灯引导用的滚动目标节点：前方楼梯（本层）或下一层入口（已在楼梯列） */
export function proceduralGoal(playerNode, dir = 1) {
  const d = dir >= 0 ? 1 : -1;
  const col = nextStairColumn(playerNode.cx, d);
  return col === playerNode.cx
    ? { cx: col, f: playerNode.f - 1 }
    : { cx: col, f: playerNode.f };
}

/**
 * 从**拓扑游标当前位置**向前展开滚动窗口（guide 用的 [{cx,f}]）。
 *
 * 为什么不能从"玩家节点"展开：玩家刚下完一段楼梯时站在楼梯列的 corridor 上，
 * 若再按"最近楼梯列 = 当前列"展开，会立刻把同一段楼梯再下一次（错层/灯往回头指）。
 * 游标自带 skip 语义：跨过 lowerLanding → corridor 时 skip=true，会先横向前进再下下一列。
 *
 * @param {{node:object,next:object|null,skip:boolean}} cursor 拓扑游标（只读，不修改）
 * @param {number} dir 前进方向 ±1
 * @param {number} maxNodes 安全上限（防御异常拓扑）
 * @returns {Array<{cx:number,f:number}>} 去重后的 guide 节点序列（buildRoute 直接吃）
 */
export function windowFromCursor(cursor, dir = 1, maxNodes = 160) {
  const out = [];
  if (!cursor || !cursor.node) return out;
  const d = dir >= 0 ? 1 : -1;
  const emit = (cx, f) => {
    const last = out[out.length - 1];
    if (last && last.cx === cx && last.f === f) return;
    out.push({ cx, f });
  };
  // 游标所在的楼梯节点 → 先补"这一层的楼梯入口"，让 buildRoute 展开整段楼梯
  const n0 = cursor.node;
  if (n0.kind === 'landing' || n0.kind === 'flight' || n0.kind === 'mid') emit(n0.cx, n0.f);
  else if (n0.kind === 'lowerLanding') { emit(n0.cx, n0.f + 1); emit(n0.cx, n0.f); }
  else emit(n0.cx, n0.f);

  // 若游标已经选定 next，先把它接上（skip 用 cursor.nextSkip，与 advanceCursor 一致）
  let node = n0;
  let next = cursor.next || null;
  let skip = !!cursor.skip;
  if (next) skip = !!cursor.nextSkip;
  let guard = 0;
  while (out.length < maxNodes && guard++ < 400) {
    if (!next) {
      const r = nextNode(node, d, skip);
      if (!r || !r.node) break;
      next = r.node;
      skip = !!r.skipDown;
    }
    // 只发射 guide 粒度节点：corridor 与 lowerLanding（楼梯中间节点由 buildRoute 自己展开）
    if (next.kind === 'corridor') emit(next.cx, next.f);
    else if (next.kind === 'lowerLanding') emit(next.cx, next.f + 1);
    node = next;
    next = null;
  }
  return out;
}

/** 游标 → 路线缓存 key（只在 guide 粒度发生变化时重建路线；楼梯踏步级不重建） */
export function cursorRouteKey(cursor, dir = 1) {
  if (!cursor || !cursor.node) return '';
  const n = cursor.node;
  const d = dir >= 0 ? 1 : -1;
  const suffix = n.kind === 'corridor' ? (cursor.skip ? 's' : 'n') : 't';
  return d + '|' + n.cx + ',' + n.f + '|' + suffix;
}

/** 玩家位置 → 拓扑节点 {cx,f}（与 topo.nearestNode 的粗定位一致，纯算术、无分配） */
export function playerNodeOf(player, chunk = 24, floorH = 4.2) {
  const cx = Math.floor(player.pos.x / chunk);
  const f = Math.floor((player.feet + 0.45) / floorH);
  return { cx, f };
}
