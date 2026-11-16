// 程序化"无限向下"引导窗口（纯逻辑，不依赖 THREE/DOM）。
//
// 用户 2026-11-13 设计：时间是唯一控制器；光球**永远指向前方下一个 8m**，
// 遇到楼梯列就指向楼梯下行，一直往下、往不存在的方向前进；玩家不动它就等。
// 所以不需要固定剧情点/终点/FINAL/sink —— 只需要一个"滚动窗口"：
//   玩家所在列 → 沿当前方向走到下一个楼梯列 → 下到下一层 → 下层继续同方向几列。
// 玩家前进/换层后窗口自动重算（滚动），世界本身无限向下生成，窗口也就无限延伸。
import { isStairColumn } from './layout.js';

export const WINDOW_AHEAD_COLS = 12;   // 下到下一层后继续铺几列（保证光球一直有目标）

/** 玩家当前列前方（dir 方向）最近的楼梯列；已在楼梯列上就直接用当前列 */
export function nextStairColumn(cx, dir) {
  if (isStairColumn(cx)) return cx;
  for (let k = 1; k <= 12; k++) {
    const c = cx + dir * k;
    if (isStairColumn(c)) return c;
  }
  // 理论上每 6 列必有楼梯；兜底：退一格继续找
  return cx + dir * 6;
}

/** 滚动窗口：guidePath 兼容的节点序列 [{cx,f}]（buildRoute 可直接吃） */
export function proceduralNodes(playerNode, dir = 1, aheadCols = WINDOW_AHEAD_COLS) {
  const { cx, f } = playerNode;
  const nodes = [];
  const col = nextStairColumn(cx, dir);
  if (col === cx) {
    // 已站在楼梯列：直接下楼 + 下层继续
    nodes.push({ cx, f });
    nodes.push({ cx, f: f - 1 });
    for (let k = 1; k <= aheadCols; k++) nodes.push({ cx: cx + dir * k, f: f - 1 });
    return nodes;
  }
  nodes.push({ cx, f });
  for (let c = cx + dir; dir > 0 ? c <= col : c >= col; c += dir) nodes.push({ cx: c, f });
  nodes.push({ cx: col, f: f - 1 });
  for (let k = 1; k <= aheadCols; k++) nodes.push({ cx: col + dir * k, f: f - 1 });
  return nodes;
}

/** 给"灯光引导"用的滚动目标节点：前方楼梯（本层）——灯带把玩家带向下一段楼梯 */
export function proceduralGoal(playerNode, dir = 1) {
  const col = nextStairColumn(playerNode.cx, dir);
  return col === playerNode.cx ? { cx: col, f: playerNode.f - 1 } : { cx: col, f: playerNode.f };
}
