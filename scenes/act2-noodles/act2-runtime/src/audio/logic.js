// 音频混音逻辑（纯函数，不碰 WebAudio，可在 node 里单测）。
//
// 设计上同时支持两种做法，靠 manifest 决定，不用改代码：
//   A. 一大段采样做背景  → beds 只放一条，from = 0
//   B. 分阶段 / 跟情节走 → beds 放多条，各自 from = 0 / 0.33 / 0.67 / 1.0
// 以后要第三种（比如按时间而不是按 clarity），加一个 source 类型即可。

export const DEFAULT_FADE = 1.2;

/** 某条 bed 在给定 clarity 下应该达到的增益（0 = 静音） */
export function bedTargetGain(bed, clarity) {
  const from = bed.from ?? 0;
  if (clarity + 1e-6 < from) return 0;
  return bed.gain ?? 1;
}

/** 线性淡入淡出：`fade` 的单位是"秒走完全程"，不是时间常数 */
export function approach(current, target, dt, fade = DEFAULT_FADE) {
  if (fade <= 0) return target;
  const step = dt / fade;
  if (current < target) return Math.min(target, current + step);
  return Math.max(target, current - step);
}

/**
 * 整理 manifest：补默认值、去重、按 from 排序（后面的层压前面的）。
 *
 * 2026-11-21 起多了两样跟"背景音接进来"有关的东西，**都是可选的**，不写就是老行为：
 *   quality    全局质感链（闷 / 噪点 / 抖动），见 audio/bed-quality.js
 *   loopXfade  每条 bed 的循环接缝交叉淡化秒数（0 = 老样子，整段硬循环）
 */
export function normalizeManifest(raw) {
  const m = raw || {};
  const beds = (m.beds || []).filter(b => b && b.id && b.src)
    .map(b => ({ loop: true, gain: 0.6, from: 0, fade: DEFAULT_FADE, loopXfade: 0, offset: 0, dur: 0, ...b }))
    .sort((a, b) => a.from - b.from);
  const cues = {};
  for (const [k, list] of Object.entries(m.cues || {})) {
    cues[k] = (Array.isArray(list) ? list : [list]).filter(c => c && c.src);
  }
  return {
    master: m.master ?? 0.8,
    beds,
    cues,
    quality: m.quality || null,
  };
}
