// 第二幕 · 脉冲计时（景深 / 暗角共用一套）
//
// 导演口径（2026-11-21）：S0 刚摔完"一会糊一会清晰"比一直糊真实；
// **清晰的时长随电量变长**（电量 0→5% 线性，超过 5% 直接取 5% 的值）；
// 吃第一口的过程中缓慢消失，吃完就没有脉冲感了。
//
// 这个文件只回答两件事：
//   ① 这一刻的**清晰段 / 模糊段各多长**（随电量变）→ pulseTiming()
//   ② 给定相位，此刻的脉冲量是 0 还是 1、中间怎么过渡 → pulse01()
// 谁吃它（景深 base / 暗角 strength）由调用方决定 —— 两套视觉共用同一套计时，
// 想让它们错开就改 `phaseSec`，想同步就用同一份配方。
//
//   shape 'blink'   —— 明/糊交替（方波带圆角，景深用）
//   shape 'breathe' —— 余弦呼吸（暗角默认就是它，和旧公式逐位一致）
//
// 全是纯函数：node 里可以直接 import 做自检，不依赖时钟/浏览器/DOM。

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const frac = (x) => x - Math.floor(x);
const lerp = (a, b, p) => a + (b - a) * p;

export const PULSE_SHAPES = ['breathe', 'blink'];

/**
 * 脉冲包络。
 * @param {number} tSec      连续时间（秒）；调用方一般传 phase * periodSec
 * @param {object} o
 *   periodSec  clearSec + blurSec
 *   phaseSec   相位偏移（秒）：多个通道想错开就各自给不同的值
 *   shape      'breathe' | 'blink'
 *   duty       'blink' 里"清楚"占的比例（0..1）；不给 = 0.5
 *   edge       交界柔和度（占一个周期的比例，0.005..1）；越大越柔、峰值越低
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
  //
  // 形状 = **方波 与 Hann 核的解析卷积**（不是采样近似）：
  //   · edge/周期 小 → 几乎方波（眨眼）
  //   · edge/周期 大 → 连续的正弦状起伏（呼吸）
  //   · edge = 1 个周期 → 最柔：低谷被抬到 0.5 左右、峰值 ~0.97，摆幅只剩一半
  //
  // 为什么不用"斜坡 + 平台"：那样 ramp 一旦长过较短那一段就没平台了，
  // 拖到顶格再往上拖没有反应（导演 2026-11-21 的原话是"过渡还是硬了"）。
  // 卷积模型对 edge **单调**：拖多大都真的更柔；代价是峰值也会跟着降
  //（物理上等价于"把整条脉冲先糊一遍"，正是"柔"该有的样子）。
  //
  // 解析式：核 w(x) = (1 + cos(πx/h))/2 在 [-h,h]，其原函数
  //   W(u) = (u+h)/2 + (h/2π)·sin(πu/h)
  // 于是 A(p) = 1 − (窗口内落在"清晰段"的那部分 W 面积)/h。
  //
  // 相位习惯：t=0 落在"清晰窗口的正中间"（刚摔倒先给一下清楚，然后才糊）。
  const clear = clamp(duty, 0, 1);
  const p = frac(raw + clear * 0.5);
  const w = clamp(edge, 0.005, 1);      // 卷积宽度（占一个周期）
  const h = w * 0.5;
  if (h <= 1e-4) return p >= clear ? 1 : 0;      // 极窄：就是方波（省掉 sin）
  const W = (u) => (u + h) / 2 + (h / TAU) * Math.sin(Math.PI * u / h);
  let inClear = 0;
  const k0 = Math.floor(p - h) - 1;
  for (let k = k0; k <= k0 + 2; k++) {
    // 第 k 个"清晰窗口"在 u = x − p 坐标里是 [k − p, k − p + clear)
    const ua = Math.max(-h, k - p);
    const ub = Math.min(h, k - p + clear);
    if (ub > ua) inClear += W(ub) - W(ua);
  }
  return clamp(1 - inClear / h, 0, 1);
}

/**
 * 这一刻的节奏：清晰段 / 模糊段各多长（秒），随电量线性变化。
 *
 * 配方形状（数据表 STORY.pulse.dof）：
 *   spanBattery: 5            // 电量 0 → 5% 走完全程；>5% 取 5% 的值（导演口径）
 *   clearSec: { from, to }    // 清晰段时长：电量 0% 的初始值 → 电量 5% 的结束值
 *   blurSec:  { from, to }    // 模糊段时长：同上
 *
 * @returns {{u:number, clearSec:number, blurSec:number, periodSec:number, duty:number}}
 *   u = 这一段被电量推到多远（0..1）
 */
export function pulseTiming(cfg = {}, battery = 0) {
  const span = Math.max(1e-3, cfg.spanBattery ?? 5);
  const b = Number.isFinite(battery) ? battery : 0;
  const u = clamp(b / span, 0, 1);
  const pair = (o, dflt) => (o && Number.isFinite(o.from) && Number.isFinite(o.to)
    ? lerp(o.from, o.to, u) : dflt);
  const clearSec = clamp(pair(cfg.clearSec, 1.2), 0.05, 20);
  const blurSec = clamp(pair(cfg.blurSec, 2.8), 0.05, 20);
  const periodSec = clearSec + blurSec;
  return { u, clearSec, blurSec, periodSec, duty: clearSec / periodSec };
}

/**
 * 一步到位：配方 + 电量 + 相位（0..1），返回此刻的 { k, duty } 与节奏。
 * 相位由调用方累加（`phase += dt / periodSec`），这样改时长**不会**让画面跳一下。
 */
export function pulseEnv(phase01, cfg = {}, battery = 0) {
  const t = pulseTiming(cfg, battery);
  const k = pulse01(frac(phase01) * t.periodSec, {
    periodSec: t.periodSec,
    phaseSec: cfg.phaseSec,
    shape: cfg.shape,
    duty: t.duty,
    edge: cfg.edge,
  });
  return { k, ...t };
}
