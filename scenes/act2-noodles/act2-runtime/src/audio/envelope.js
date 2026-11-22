// 播放增益包络（纯函数，node 可测）：把"淡入淡出 + 峰值压制"算成一条曲线。
//
// 为什么要有这个文件：录音本身的动态是钉死的（**不许处理文件**），但"听起来太炸"必须解决。
// 能动的只有播放侧：增益节点上的自动化曲线。这条曲线 = 三样东西相乘：
//   ① 基础增益 gain（整段音量）
//   ② 淡入淡出（默认线性；'cos' = 余弦，起收都没有折角，听感更柔）
//   ③ 峰值压制 tame（一个只看播放的软压缩：超过 thresholdDb 的部分按 ratio 压下去，
//      安静段落**一点不动** —— 所以咀嚼声还在，只有最响的那几下被按平）
//
// 三样都在**播放参数**里，音频字节一个都不动。

const DEFAULTS = {
  pointsPerSec: 200,   // 曲线采样率（够细，又不会把自动化曲线撑爆）
  winSec: 0.02,        // 峰值检测窗（20 ms 短时 RMS）
  hopSec: 0.01,        // 检测步进
  attackSec: 0.005,    // 压下去多快
  releaseSec: 0.10,    // 松回来多慢
};

const dbToLin = (d) => (d <= -120 ? 0 : 10 ** (d / 20));
const linToDb = (v) => (v > 0 ? 20 * Math.log10(v) : -120);

/**
 * 峰值压制增益（逐检测点，0..1 乘数）。
 * @param {Float32Array} mono 窗口内的单声道样本
 * @param {number} sr
 * @param {{thresholdDb:number, ratio:number, attackSec?:number, releaseSec?:number, winSec?:number, hopSec?:number}} o
 * @returns {{hop:number, gains:Float32Array}} hop = 每个检测点间隔的样本数
 */
export function tameGains(mono, sr, o) {
  const th = Number.isFinite(o.thresholdDb) ? o.thresholdDb : -26;
  const ratio = Math.max(1, Number.isFinite(o.ratio) ? o.ratio : 1.4);
  const win = Math.max(1, Math.round((o.winSec ?? DEFAULTS.winSec) * sr));
  const hop = Math.max(1, Math.round((o.hopSec ?? DEFAULTS.hopSec) * sr));
  const atk = 1 - Math.exp(-hop / sr / Math.max(0.001, o.attackSec ?? DEFAULTS.attackSec));
  const rel = 1 - Math.exp(-hop / sr / Math.max(0.001, o.releaseSec ?? DEFAULTS.releaseSec));

  const n = mono.length;
  const count = Math.max(1, Math.ceil(n / hop));
  const gains = new Float32Array(count);
  let cur = 1;
  for (let k = 0; k < count; k++) {
    const c = k * hop;
    const i0 = Math.max(0, c - (win >> 1));
    const i1 = Math.min(n, c + (win >> 1));
    let sum = 0;
    for (let i = i0; i < i1; i++) sum += mono[i] * mono[i];
    const rms = i1 > i0 ? Math.sqrt(sum / (i1 - i0)) : 0;
    const st = linToDb(rms);
    // 超过阈值的部分按 ratio 压缩；返回的永远是 ≤ 1 的乘数
    const target = st > th ? th + (st - th) / ratio : st;
    const want = dbToLin(Math.min(0, target - st));
    cur += (want - cur) * (want < cur ? atk : rel);
    gains[k] = cur;
  }
  return { hop, gains };
}

/**
 * 一条完整的播放增益曲线（base × fade × tame），覆盖窗口的 [0, dur]。
 * @param {object} o
 *   mono / sr / gain / fadeIn / fadeOut / fadeShape / tame / pointsPerSec / dur
 * @returns {Float32Array} 长度 ≥ 2，值在 [0, gain]
 */
export function buildWindowCurve(o) {
  const sr = o.sr || 48000;
  const mono = o.mono || new Float32Array(0);
  const dur = Number.isFinite(o.dur) && o.dur > 0
    ? o.dur
    : (mono.length ? mono.length / sr : 0);
  const pps = Math.max(10, Math.min(1000, o.pointsPerSec ?? DEFAULTS.pointsPerSec));
  const count = Math.max(2, Math.ceil(dur * pps) + 1);
  const gain = Number.isFinite(o.gain) ? o.gain : 1;
  const shape = o.fadeShape === 'cos' ? 'cos' : 'linear';
  // 淡入淡出都不许超过窗口的一半（否则两头叠在一起变成"中间最大"）
  const fin = Math.max(0, Math.min(o.fadeIn ?? 0, dur * 0.5));
  const fout = Math.max(0, Math.min(o.fadeOut ?? 0, dur * 0.5));
  const tame = o.tame && dur > 0 && mono.length ? tameGains(mono, sr, o.tame) : null;

  const fade = (t) => {
    let f = 1;
    if (fin > 0 && t < fin) {
      const p = t / fin;
      f *= shape === 'cos' ? 0.5 - 0.5 * Math.cos(Math.PI * p) : p;
    }
    if (fout > 0 && t > dur - fout) {
      const p = (dur - t) / fout;
      f *= shape === 'cos' ? 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, p)) : Math.max(0, p);
    }
    return Math.max(0, Math.min(1, f));
  };
  const tameAt = (t) => {
    if (!tame) return 1;
    const k = Math.min(tame.gains.length - 1, Math.max(0, Math.round((t * sr) / tame.hop)));
    return tame.gains[k];
  };

  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const t = (i / (count - 1)) * dur;
    out[i] = gain * fade(t) * tameAt(t);
  }
  // 端点归零：硬起硬收的"咔"就是从这两个点来的
  if (fin > 0) out[0] = 0;
  if (fout > 0) out[count - 1] = 0;
  return out;
}

/** 从 AudioBuffer 里取窗口的单声道样本（给建曲线用；缺声道/越界都夹住） */
export function windowMono(buf, from, dur) {
  const sr = buf.sampleRate;
  const n = buf.length;
  const i0 = Math.max(0, Math.min(n, Math.round((from || 0) * sr)));
  const i1 = Math.max(i0, Math.min(n, i0 + Math.round((dur == null ? n / sr : dur) * sr)));
  const len = Math.max(0, i1 - i0);
  const out = new Float32Array(len);
  const ch = buf.numberOfChannels || 1;
  for (let c = 0; c < ch; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) out[i] += d[i0 + i] / ch;
  }
  return out;
}
