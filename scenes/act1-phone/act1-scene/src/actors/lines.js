// 撞人字幕的文案池。
//
// ★ 项目铁律是"所有中文文案在 src/phone/ui/content.js"，但 content.js 属于手机线的
//   写入范围（act1-phone 正在改）。演出层文案先独立在这里，等 content.js 开出
//   "演出文案"段后再整体迁过去；接口保持不变（pickImpactLine 返回 {text, weight}）。
//
// 规则（Lead 2026-11-12 确认）：
//   · 固定 3 条循环，权重 45 / 35 / 20
//   · 电量 <10% 时只发「……」（人已经没劲吵了，也避免关键期刷屏）
//   · 绊倒不出字幕（黑太快，来不及读）
export const IMPACT_LINES = [
  { text: '小心点', weight: 45 },
  { text: '烦死了', weight: 35 },
  { text: '……', weight: 20 },
];

const SILENT_LINE = { text: '……', weight: 100 };

let _seq = 0;

/**
 * 取一条撞人字幕。
 * @param {number} battery 当前电量（<10 时只出「……」）
 * @param {() => number} rng 可选随机源（测试可注入）
 */
export function pickImpactLine(battery = 21, rng = Math.random) {
  if (Number.isFinite(battery) && battery < 10) return SILENT_LINE;
  // 轮转 + 权重：保证 3 条都会出现，同时保留配置的权重手感
  const total = IMPACT_LINES.reduce((s, l) => s + l.weight, 0);
  let r = (rng() * total + (_seq++ % IMPACT_LINES.length) * 0.17) % total;
  for (const line of IMPACT_LINES) {
    if (r < line.weight) return line;
    r -= line.weight;
  }
  return IMPACT_LINES[0];
}
