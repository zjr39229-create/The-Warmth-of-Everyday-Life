// 播放增益包络自检：淡入淡出 + 峰值压制（纯函数），以及"三口实际会得到什么电平"。
//   node test/audio-envelope.test.mjs
//
// 为什么值得单测：这两样都是"听感"，错了不报错：
//   · 淡入淡出写反了 → 一开口就是满音量（还是硬切）；
//   · 软压缩的阈值/比值搞反 → 越压越响，或者把咀嚼段也一起按没了；
//   · 曲线越界（> gain 或 NaN）→ 直接爆音。
// 最后一段用**真素材**跑一遍，把三口的 100 ms 短时电平打出来（导演就是按这个说"太炸"的）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildWindowCurve, tameGains } from '../src/audio/envelope.js';
import { EAT } from '../src/core/eat-config.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

let fails = 0;
const ok = (cond, msg, extra) => {
  if (!cond) { fails++; console.log('  x', msg, extra ?? ''); } else console.log('  v', msg);
};
const near = (a, b, eps = 1e-3) => Math.abs(a - b) <= eps;

// 正弦测试信号
function tone(sec, sr, f = 440, amp = 0.5) {
  const n = Math.round(sec * sr);
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = amp * Math.sin((2 * Math.PI * f * i) / sr);
  return a;
}
// 安静段 + 响段（测软压缩：只有响段被压）
function loudQuiet(sr) {
  const n = Math.round(2 * sr);
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const amp = i < sr ? 0.02 : 0.6;          // 前 1 s 安静，后 1 s 很响
    a[i] = amp * Math.sin((2 * Math.PI * 440 * i) / sr);
  }
  return a;
}

const SR = 48000;

console.log('\n[1] 淡入淡出：端点必须归零，中段是 gain');
{
  const c = buildWindowCurve({ mono: tone(2, SR), sr: SR, dur: 2, gain: 0.5, fadeIn: 0.5, fadeOut: 0.5 });
  ok(c[0] === 0, '起点 = 0');
  ok(c[c.length - 1] === 0, '终点 = 0');
  const mid = c[Math.floor(c.length / 2)];
  ok(near(mid, 0.5, 1e-3), `中段 = gain（${mid.toFixed(4)}）`);
  ok(Math.max(...c) <= 0.5 + 1e-6, '任何一点都不超过 gain');
  ok(c.every((v) => Number.isFinite(v) && v >= 0), '没有 NaN / 负值');
}

console.log('\n[2] 余弦形状比线性更平（起手没有折角）');
{
  const lin = buildWindowCurve({ mono: tone(2, SR), sr: SR, dur: 2, gain: 1, fadeIn: 0.5, fadeOut: 0, fadeShape: 'linear' });
  const cos = buildWindowCurve({ mono: tone(2, SR), sr: SR, dur: 2, gain: 1, fadeIn: 0.5, fadeOut: 0, fadeShape: 'cos' });
  const d0 = (arr) => arr[1] - arr[0];
  ok(d0(cos) < d0(lin) / 2, `余弦起手变化量 ${d0(cos).toFixed(5)} < 线性 ${d0(lin).toFixed(5)} 的一半`);
  // 淡入走到 1/4 处（0.5 s 淡入 / 2 s 窗口 → 6.25% 位置）：线性 0.25，余弦 0.146
  const q = Math.floor(lin.length * 0.0625);
  ok(cos[q] < lin[q] * 0.9, `淡入前段余弦更慢起：${cos[q].toFixed(3)} < ${lin[q].toFixed(3)}`);
}

console.log('\n[3] 软压缩：只压响的地方，安静段不动');
{
  const sig = loudQuiet(SR);
  const t = tameGains(sig, SR, { thresholdDb: -26, ratio: 1.4 });
  const quiet = t.gains[Math.floor(t.gains.length * 0.2)];
  const loud = Math.min(...t.gains.slice(Math.floor(t.gains.length * 0.6)));
  ok(near(quiet, 1, 0.02), `安静段的增益保持 1（${quiet.toFixed(3)}）`);
  ok(loud < 0.85 && loud > 0.2, `响段被压下来了（${loud.toFixed(3)} = ${(20 * Math.log10(loud)).toFixed(1)} dB）`);
  const peak = Math.max(...sig);
  ok(peak * loud < peak, '压完的峰值确实更低');
}

console.log('\n[4] 没有 tame 时曲线就是"gain × 淡入淡出"（老行为不变）');
{
  const c = buildWindowCurve({ mono: tone(1, SR), sr: SR, dur: 1, gain: 1, fadeIn: 0, fadeOut: 0 });
  ok(c.every((v) => near(v, 1, 1e-6)), '不淡不压 → 全 1');
}

console.log('\n[5] 退化输入不炸');
{
  const c0 = buildWindowCurve({ mono: new Float32Array(0), sr: SR, dur: 0.01, gain: 1, fadeIn: 0, fadeOut: 0 });
  ok(c0.length >= 2 && c0.every((v) => Number.isFinite(v)), '空 mono / 极短窗口也能给出合法曲线');
  const c1 = buildWindowCurve({ mono: tone(1, SR), sr: SR, dur: 1, gain: 1, fadeIn: 3, fadeOut: 3 });
  ok(Math.max(...c1) <= 1 + 1e-6, '淡入淡出超过窗口一半时被夹住（不会叠成中间最大）');
}

// ---------------- 真素材：把三口的最终电平算出来 ----------------
function readWav(file) {
  const raw = fs.readFileSync(file);
  let pos = 12, fmt = null, data = null;
  while (pos + 8 <= raw.length) {
    const id = raw.toString('latin1', pos, pos + 4);
    const size = raw.readUInt32LE(pos + 4);
    if (id === 'fmt ') fmt = { ch: raw.readUInt16LE(pos + 10), sr: raw.readUInt32LE(pos + 12), bits: raw.readUInt16LE(pos + 22) };
    else if (id === 'data') data = raw.subarray(pos + 8, pos + 8 + size);
    pos += 8 + size + (size & 1);
  }
  const n = data.length / (fmt.ch * (fmt.bits / 8));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let c = 0; c < fmt.ch; c++) {
      const off = (i * fmt.ch + c) * 2;
      sum += data.readInt16LE(off) / 32768;
    }
    out[i] = sum / fmt.ch;
  }
  return { mono: out, sr: fmt.sr };
}

console.log('\n[6] 真素材：三口最终会是什么电平（100 ms 短时 RMS，dB）');
const rows = [];
for (let i = 0; i < EAT.audio.takes.length; i++) {
  const t = EAT.audio.takes[i];
  const w = readWav(path.join(ROOT, t.src.replace(/^\.\//, '')));
  const i0 = Math.round(t.from * w.sr);
  const i1 = Math.min(w.mono.length, i0 + Math.round(t.dur * w.sr));
  const mono = w.mono.subarray(i0, i1);
  const curve = buildWindowCurve({
    mono, sr: w.sr, dur: (i1 - i0) / w.sr, gain: t.gain,
    fadeIn: t.fadeIn, fadeOut: t.fadeOut, fadeShape: t.fadeShape, tame: t.tame,
  });
  // 把曲线应用到信号，算 100 ms 短时电平
  const n = mono.length;
  const out = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const p = (k / (n - 1)) * (curve.length - 1);
    const i = Math.floor(p), f = p - i;
    out[k] = mono[k] * (curve[i] * (1 - f) + curve[Math.min(curve.length - 1, i + 1)] * f);
  }
  const win = Math.round(0.1 * w.sr);
  const lv = [];
  for (let s = 0; s + win < n; s += win >> 1) {
    let e = 0;
    for (let k = 0; k < win; k++) e += out[s + k] * out[s + k];
    lv.push(20 * Math.log10(Math.sqrt(e / win) || 1e-9));
  }
  lv.sort((a, b) => a - b);
  const p90 = lv[Math.min(lv.length - 1, Math.floor(lv.length * 0.9))];
  rows.push({ i: i + 1, max: lv[lv.length - 1], p90 });
  console.log(`     第 ${i + 1} 口：峰值 ${lv[lv.length - 1].toFixed(1)} dB　90 分位 ${p90.toFixed(1)} dB　` +
    `（gain ${t.gain}${t.tame ? `，压 ${t.tame.thresholdDb} dB / ${t.tame.ratio}:1` : '，不压'}）`);
}
const ref = rows[2].p90;
ok(rows[0].p90 < ref && rows[1].p90 < ref,
  `第 1、2 口的 90 分位都在"舒服的"第 3 口之下（${rows[0].p90.toFixed(1)} / ${rows[1].p90.toFixed(1)} < ${ref.toFixed(1)}）`);
ok(rows[0].max < rows[2].max && rows[1].max < rows[2].max,
  `第 1、2 口的峰值也都在第 3 口之下（${rows[0].max.toFixed(1)} / ${rows[1].max.toFixed(1)} < ${rows[2].max.toFixed(1)}）`);

console.log('\n[7] 播放侧频率整形：三口都挂 high-shelf，前两口重、第 3 口只压一半');
{
  const withFilter = EAT.audio.takes.map((t, i) => (t.filter ? i + 1 : 0)).filter(Boolean);
  ok(withFilter.join(',') === '1,2,3', `三口都挂了 filter（实际：${withFilter.join(',') || '无'}）`);
  const f1 = EAT.audio.takes[0].filter;
  const f2 = EAT.audio.takes[1].filter;
  const f3 = EAT.audio.takes[2].filter;
  ok(JSON.stringify(f1) === JSON.stringify(f2), '第 1、2 口的滤波参数一致（导演："第一口也一样的压一下"）');
  ok(f1.type === 'highshelf' || f1.type === 'lowpass', `滤波器类型 ${f1.type}（削高频）`);
  ok(f1.freq >= 2000 && f1.freq <= 8000, `拐点 ${f1.freq} Hz 落在"齿音/水声"那一段`);
  ok(f1.gainDb < 0 && f1.gainDb >= -12, `第 1、2 口高频降 ${f1.gainDb} dB（只压一点，不闷）`);
  ok(f3.type === f1.type && f3.freq === f1.freq, '第 3 口用同一条曲线（只差降的幅度）');
  ok(f3.gainDb < 0 && f3.gainDb > f1.gainDb,
    `第 3 口降得比前两口轻（${f3.gainDb} dB vs ${f1.gainDb} dB；导演："不需要前两口那么大"）`);
}

console.log(fails ? `\nFAIL ${fails} 项没过\n` : '\nPASS 全部通过\n');
process.exit(fails ? 1 : 0);
