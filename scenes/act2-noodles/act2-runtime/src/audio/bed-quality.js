// 背景音（bed）的**质感链**：全部是播放侧参数，音频文件一个字节都不动。
//
// S0 的口径是"人刚摔下来、听不清、耳朵里全是噪点"。三个旋钮各管一件事：
//
//   lowpass  截止频率    把高频砍掉 = 闷、像隔着一层墙／被子。这是"模糊"的主旋钮。
//   crush    位深 + 干湿 量化噪点 = 颗粒感。这是"噪点"的主旋钮：把原声量化到低位深，
//                        量化误差就是噪声，**噪声是从原声里长出来的**，不是另加一条噪声轨。
//   flutter  速率 + 深度 极慢的音量抖动（0.19 Hz ≈ 5 s 一次）= 世界在轻轻晃，眩晕感。
//
// 三条都按 clarity 插值：clarity 0 = S0，1 = S3。S0 实际是 0.05、S1 0.40、S2 0.72、S3 1.00
// （见 core/story-data.js 的 states[].audio.clarity），所以数值不是"在 0 处取到"，
// 而是"在 0.05 处取到"—— 差别只有几个百分点，不用管。
//
// 为什么能这么干：这三个都是**播放管线上的节点参数**（BiquadFilter / WaveShaper / 振荡器），
// 和嗦面那套 high-shelf 是同一条规矩 —— 文件原样入库，效果只活在这次播放里。
// 真要做到"恒定底噪"（像磁带嘶声那种一直有的噪声）必须另加一条合成噪声轨，那是**做音频**，
// 不在这一层做（要的话得导演点头，见 docs 里"能做但没做"那条）。

/** 缺省质感链。数值 = 建议起点，落盘在 audio.json 的 quality 段，这里只是兜底。 */
export const QUALITY_DEFAULTS = {
  fade: 1.2,                        // 换档时截止频率爬多久（秒）；0 = 立刻
  lowpass: { freq: [800, 18000], q: 0.8, stages: 2 },
  crush: { bits: [7.5, 16], mix: [0.55, 0] },
  flutter: { rate: 0.19, depth: [0.12, 0] },
};

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** 数值或 [起点, 终点] 都接受；不是数组就当常量。 */
function at(v, u) {
  if (Array.isArray(v)) {
    const a = Number(v[0]);
    const b = Number(v[1] ?? v[0]);
    if (!Number.isFinite(a)) return 0;
    return a + (b - a) * u;
  }
  return Number.isFinite(v) ? v : 0;
}

/** 频率按**等比**插值：900 → 18000 Hz 的中点听感上是 4 kHz，不是 9.5 kHz。 */
function expAt(v, u) {
  if (!Array.isArray(v)) return Number.isFinite(v) ? v : 0;
  const a = Math.max(1, Number(v[0]) || 1);
  const b = Math.max(1, Number(v[1] ?? v[0]) || a);
  return a * Math.pow(b / a, u);
}

/**
 * 给定 clarity，算出三个节点的参数。
 * 只要 base 里有这一段就**一定**返回这一段（哪怕已经在"全开"端）——
 * 节点集合在开播时就建好、之后只改参数，换档时不会重连、不会咔哒。
 */
export function qualityAt(base, clarity) {
  const q = base || QUALITY_DEFAULTS;
  const u = clamp01(Number.isFinite(clarity) ? clarity : 0);
  const out = { fade: Number.isFinite(q.fade) ? q.fade : QUALITY_DEFAULTS.fade };
  if (q.lowpass) {
    out.lowpass = {
      freq: expAt(q.lowpass.freq, u),
      q: at(q.lowpass.q ?? 0.8, u),
      // 级数：1 级 = 12 dB/oct（"有点远"），2 级 = 24 dB/oct（"隔一堵墙"）。
      // 为什么需要多级：素材本身可能已经很暗（白噪音版的重心才 665 Hz），
      // 一级 935 Hz 只把重心压到 315 Hz，听感是"闷一点"不是"听不清"。
      stages: Math.max(1, Math.min(4, Math.round(at(q.lowpass.stages ?? 1, u)))),
    };
  }
  if (q.crush) {
    out.crush = {
      bits: Math.max(1, Math.min(24, at(q.crush.bits ?? 16, u))),
      mix: clamp01(at(q.crush.mix ?? 0, u)),
    };
  }
  if (q.flutter) {
    out.flutter = {
      rate: Math.max(0.01, at(q.flutter.rate ?? 0.19, u)),
      depth: clamp01(at(q.flutter.depth ?? 0, u)),
    };
  }
  return out;
}

/**
 * 量化曲线（WaveShaper 用）。`mix` 是干湿：0 = 原样（恒等曲线），1 = 全量化。
 *
 * 位深的定义和 PCM 一致：`bits` 位 → 满幅 ±1 分成 2^(bits−1) 个台阶。
 * 8 bit 的台阶是 1/128，对一条 −30 dBFS 的环境声来说，量化误差约 −20 dB 相对电平
 * —— 听得见"沙沙的颗粒"，但不会盖过内容。
 */
export function crushCurve(bits = 16, mix = 0, n = 2049) {
  const curve = new Float32Array(n);
  const m = clamp01(mix);
  const b = Math.max(1, Math.min(24, Number.isFinite(bits) ? bits : 16));
  const steps = Math.pow(2, b - 1);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    if (m <= 0) { curve[i] = x; continue; }
    const q = Math.round(x * steps) / steps;
    curve[i] = x + (q - x) * m;
  }
  return curve;
}

/**
 * 循环接缝的交叉淡化：两条等功率曲线（sin / cos），中点处 sin²+cos²=1。
 * 素材是同一段录音的不同位置，去相关，等功率比等幅更不容易出现"接缝处音量凹一下"。
 */
export function fadeCurves(points = 33) {
  const n = Math.max(5, points | 0);
  const fin = new Float32Array(n);
  const fout = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * Math.PI / 2;
    fin[i] = Math.sin(t);
    fout[i] = Math.cos(t);
  }
  fin[0] = 0; fin[n - 1] = 1;
  fout[0] = 1; fout[n - 1] = 0;
  return { fin, fout };
}

/**
 * 循环排期：一段 `dur` 的素材、接缝交叉 `xfade` 秒，则**每段提前 xfade 起下一段**，
 * 于是两次接缝之间的间隔 = dur − xfade（周期变短一点，这是交叉淡化的必然代价）。
 * `xfade` 超过素材的 40% 会夹住（再长就没有"本体"了），小于 20 ms 视为不交叉。
 */
export function loopPlan(dur, xfade = 0) {
  const d = Math.max(0.05, Number(dur) || 0);
  const want = Number(xfade) || 0;
  const xf = want > 0.02 ? Math.min(want, d * 0.4) : 0;
  return { xf, period: Math.max(0.02, d - xf) };
}

/** 全局质感链 + 单条 bed 的覆盖（只覆盖它写了的字段）。返回新对象，不改入参。 */
export function mergeQuality(base, over) {
  if (!over) return base;
  const out = { ...base, ...over };
  for (const k of ['lowpass', 'crush', 'flutter']) {
    if (base && base[k] && over[k]) out[k] = { ...base[k], ...over[k] };
  }
  return out;
}
