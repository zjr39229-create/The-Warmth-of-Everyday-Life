// 第二幕 · 脉冲计时（景深 / 暗角共用一套）
//
// 导演口径（2026-11-21）：S0 刚摔完，"一会糊一会清楚"比一直糊更真实；
// 而且**清晰的时间占比跟着电量涨**，吃完第一口取消（那一段 pulseAmp = 0）。
//
// 这个文件只回答一件事：**此刻的脉冲量是 0 还是 1、中间怎么过渡**。
// 谁吃它（景深 base / 暗角 strength）由调用方决定 —— 所以两套视觉共用同一套计时，
// 想让它们错开就改 `phaseSec`，想同步就同一个配方。
//
//   shape 'breathe' —— 余弦呼吸（暗角 S0 现在就是这个形状，0→1→0 一小节）
//   shape 'blink'   —— 明/糊交替的方波，交界用 smoothstep 圆角（景深用）
//
// 全是纯函数：node 里可以直接 import 做自检，不依赖时钟/浏览器/DOM。

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (p) => p * p * (3 - 2 * p);
const frac = (x) => x - Math.floor(x);

export const PULSE_SHAPES = ['breathe', 'blink'];

/**
 * 脉冲包络。
 * @param {number} tSec      连续时间（秒，调用方自己的剧情时钟）
 * @param {object} o
 *   periodSec  一个完整周期的秒数
 *   phaseSec   相位偏移（秒）：多个通道想错开就各自给不同的值
 *   shape      'breathe' | 'blink'
 *   duty       'blink' 里"清楚"占的比例（0..1）；不给 = 0.5
 *   edge       交界处的圆角宽度（周期占比，0.01..0.45）
 * @returns {number} 0 = 最清楚，1 = 最糊
 */
export function pulse01(tSec, { periodSec = 2.4, phaseSec = 0, shape = 'breathe', duty = 0.5, edge = 0.12 } = {}) {
  const T = Math.max(0.05, periodSec);
  const raw = frac((tSec + (phaseSec || 0)) / T);    // 0..1 的相位

  if (shape !== 'blink') {
    // 余弦呼吸：t=0 从"最清楚"出发（0），半个周期最糊（1）——和旧暗角公式逐位一致
    return 0.5 - 0.5 * Math.cos(raw * TAU);
  }

  // 明/糊交替：清晰窗口 [0, clear)，其余是糊。
  // 两处交界（clear 处进糊、1 处回清）都用**居中**的 smoothstep ——
  // 这样"k < 0.5 的时间占比"严格等于 duty，面板上写的数字就是眼睛看到的。
  const clear = clamp(duty, 0, 1);
  // 相位习惯：t=0 落在"清晰窗口的正中间"（刚摔倒先给一下清楚，然后才糊）。
  const p = frac(raw + clear * 0.5);
  const cap = Math.max(0.02, Math.min(clear, 1 - clear));   // 圆角不许吃穿自己那一段
  const w = clamp(edge, 0.01, Math.min(0.45, cap));
  const half = w * 0.5;
  // 单个"糊窗口"的包络（不 wrap）：rise 在 clear 处、fall 在 1 处各占 w
  const oneAt = (x) => smooth(clamp((x - (clear - half)) / w, 0, 1))
    * (1 - smooth(clamp((x - (1 - half)) / w, 0, 1)));
  // 相位是圆的：把 p−1 / p / p+1 三个副本取 max，交界跨过周期起点时也算对
  return Math.max(oneAt(p - 1), oneAt(p), oneAt(p + 1));
}

/**
 * 清晰占比 → 电量：分段线性（和 battery.map 的锚点同一套写法，加一档只加一行）。
 * @param {{atBattery:number, clear:number}[]} anchors 按 atBattery 升序（函数内部会排序）
 * @param {number} battery 0..100
 */
export function dutyAtBattery(anchors, battery) {
  if (!Array.isArray(anchors) || !anchors.length) return 0.5;
  const a = [...anchors].sort((x, y) => x.atBattery - y.atBattery);
  const b = Number.isFinite(battery) ? battery : 0;
  if (b <= a[0].atBattery) return clamp(a[0].clear, 0, 1);
  const last = a[a.length - 1];
  if (b >= last.atBattery) return clamp(last.clear, 0, 1);
  for (let i = 1; i < a.length; i++) {
    if (b <= a[i].atBattery) {
      const span = Math.max(1e-6, a[i].atBattery - a[i - 1].atBattery);
      const p = (b - a[i - 1].atBattery) / span;
      return clamp(a[i - 1].clear + (a[i].clear - a[i - 1].clear) * p, 0, 1);
    }
  }
  return clamp(last.clear, 0, 1);
}

/**
 * 一步到位：给一份配方 + 当前电量，返回 { k, duty }。
 * k 就是 pulse01 的值（0 清楚 / 1 糊），duty 是这一刻的清晰占比（面板上要显示）。
 */
export function pulseEnv(tSec, cfg = {}, battery = 0) {
  const duty = Number.isFinite(cfg.duty) ? clamp(cfg.duty, 0, 1) : dutyAtBattery(cfg.clearAnchors, battery);
  const k = pulse01(tSec, {
    periodSec: cfg.periodSec, phaseSec: cfg.phaseSec, shape: cfg.shape, duty, edge: cfg.edge,
  });
  return { k, duty };
}
