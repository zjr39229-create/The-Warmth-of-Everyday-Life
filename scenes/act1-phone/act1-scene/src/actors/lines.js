// 撞人字幕的文案池（第一幕演出层唯一文案来源）
//
// 规则（Lead 2026-11-12 确认 + 设计 v2 §6）：
//   · 固定 3 条循环，权重 45 / 35 / 20；
//   · 电量 <10% 时只发「……」（人已经没劲吵了，也避免关键期刷屏）；
//   · 绊倒不出字幕（黑太快，来不及读）—— 由 trip 侧保证，本池不参与。
//
// 文案取自 `docs/ACT1-DESIGN-v2.md` §6 的示例（"看路啊"/"手机拿稳"）。
// ★ 项目铁律是"所有中文文案在 phone/ui/content.js"，但那是手机线写域；
//   演出层文案暂独立在这里，等 content.js 开出"演出文案"段后整体迁过去（接口不变）。
export const IMPACT_LINES = Object.freeze([
  { text: '看路啊', weight: 45 },
  { text: '手机拿稳', weight: 35 },
  { text: '……', weight: 20 },
]);

export const SILENT_LINE = Object.freeze({ text: '……', weight: 100 });

const TOTAL_WEIGHT = IMPACT_LINES.reduce((s, l) => s + l.weight, 0);

let _fallback = 0;

/**
 * 取一条撞人字幕（确定性：同一个 rng 序列 → 同一串文案）。
 * @param {number} battery 当前电量（<10 时只出「……」）
 * @param {() => number} rng 可选随机源（测试/seek 注入；缺省用 Math.random）
 */
export function pickImpactLine(battery = 21, rng = Math.random) {
  if (Number.isFinite(battery) && battery < 10) return SILENT_LINE;
  const r = rng();
  // rng 异常（NaN/越界）时退化成轮转，保证永远能出字
  const x = Number.isFinite(r) ? Math.abs(r) % 1 : ((_fallback++ % IMPACT_LINES.length) / IMPACT_LINES.length);
  let acc = x * TOTAL_WEIGHT;
  for (const line of IMPACT_LINES) {
    if (acc < line.weight) return line;
    acc -= line.weight;
  }
  return IMPACT_LINES[IMPACT_LINES.length - 1];
}
