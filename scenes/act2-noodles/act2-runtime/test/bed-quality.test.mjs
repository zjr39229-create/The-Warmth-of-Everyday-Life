// 背景音质感链的自检（纯函数，不依赖浏览器）。node test/bed-quality.test.mjs
//
// 为什么值得单测：S0 的"闷 + 噪点"是**听感**，听感参数最怕悄悄失效 ——
// 频率插值写成线性、量化曲线写错步长、循环周期算错，全都不报错，只是"听着不对"。
// 这里把四件事钉死：
//   ① clarity 两端必须**恰好**等于音频同学/导演定稿的锚点；
//   ② 频率是等比插值（800→18k 的中点是 3.8k，不是 9.4k）；
//   ③ 量化曲线：mix=0 必须是恒等（不然 S3 也不干净），mix=1 的误差落在 8 bit 的理论值上；
//   ④ 循环交叉淡化：周期 = dur − xfade，两条曲线等功率（中点 sin²+cos²=1）。
import {
  QUALITY_DEFAULTS, qualityAt, crushCurve, fadeCurves, loopPlan, mergeQuality,
} from '../src/audio/bed-quality.js';

let fails = 0;
const ok = (cond, msg, extra) => {
  if (!cond) { fails++; console.log('  x', msg, extra ?? ''); } else console.log('  v', msg);
};
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

console.log('\n[1] clarity 两端 = 定稿锚点');
{
  const q0 = qualityAt(QUALITY_DEFAULTS, 0);
  const q1 = qualityAt(QUALITY_DEFAULTS, 1);
  ok(q0.lowpass.freq === 800, `S0 端低通 800 Hz（实际 ${q0.lowpass.freq}）`);
  ok(q0.lowpass.stages === 2, `低通串 2 级（24 dB/oct，实际 ${q0.lowpass.stages}）`);
  ok(q0.crush.bits === 7.5 && q0.crush.mix === 0.55, 'S0 端 7.5 bit / 干湿 0.55');
  ok(q0.flutter.depth === 0.12 && q0.flutter.rate === 0.19, 'S0 端抖动 0.19 Hz / 0.12');
  ok(q1.lowpass.freq === 18000, 'S3 端低通 18 kHz（= 透明）');
  ok(q1.crush.bits === 16 && q1.crush.mix === 0, 'S3 端 16 bit / 干湿 0（完全干净）');
  ok(q1.flutter.depth === 0, 'S3 端不抖');
}

console.log('\n[2] 频率等比插值 / 其余线性 / 两端夹住');
{
  const mid = qualityAt(QUALITY_DEFAULTS, 0.5);
  const want = Math.sqrt(800 * 18000);
  ok(near(mid.lowpass.freq, want, 1e-6), `中点 ${mid.lowpass.freq.toFixed(1)} Hz = √(800×18000) = ${want.toFixed(1)}`);
  ok(near(mid.crush.bits, 11.75, 1e-9), `中点位深 11.75 bit（线性）`);
  ok(near(mid.crush.mix, 0.275, 1e-9), '中点干湿 0.275（线性）');
  const lo = qualityAt(QUALITY_DEFAULTS, -3);
  const hi = qualityAt(QUALITY_DEFAULTS, 7);
  ok(lo.lowpass.freq === 800 && hi.lowpass.freq === 18000, 'clarity 超出 0..1 被夹住');
  // S0 实际 clarity = 0.05：比锚点略高，但应当只差几个百分点（不是差一倍）
  const s0 = qualityAt(QUALITY_DEFAULTS, 0.05);
  ok(s0.lowpass.freq > 800 && s0.lowpass.freq < 1100,
    `S0（clarity 0.05）实际低通 ${s0.lowpass.freq.toFixed(0)} Hz —— 和锚点 800 相差 < 35%`);
}

console.log('\n[3] 量化曲线：干湿 0 = 恒等，干湿 1 = 真量化');
{
  const id = crushCurve(8, 0);
  let maxDiff = 0;
  for (let i = 0; i < id.length; i++) {
    const x = (i / (id.length - 1)) * 2 - 1;
    maxDiff = Math.max(maxDiff, Math.abs(id[i] - x));
  }
  ok(maxDiff < 1e-7, `mix=0 恒等曲线（最大偏差 ${maxDiff.toExponential(1)}）—— 所以 S3 是真干净`);

  const q = crushCurve(8, 1, 4097);
  let maxErr = 0, sum2 = 0, n = 0, offGrid = 0;
  for (let i = 0; i < q.length; i++) {
    const x = (i / (q.length - 1)) * 2 - 1;
    const e = q[i] - x;
    maxErr = Math.max(maxErr, Math.abs(e));
    sum2 += e * e; n++;
    const steps = 128;                       // 8 bit = ±1 分 128 级
    if (Math.abs(q[i] * steps - Math.round(q[i] * steps)) > 1e-4) offGrid++;
  }
  const rms = Math.sqrt(sum2 / n);
  ok(maxErr <= 1 / 256 + 1e-6, `8 bit 最大误差 ${maxErr.toFixed(5)} ≤ 半个台阶 ${(1 / 256).toFixed(5)}`);
  ok(near(rms, 1 / (128 * Math.sqrt(12)), 1e-4), `误差 RMS ${rms.toFixed(5)} = 理论值 ${(1 / (128 * Math.sqrt(12))).toFixed(5)}`);
  ok(offGrid === 0, '输出全部落在 1/128 的格子上（没有被曲线插值糊掉）');

  const half = crushCurve(8, 0.5, 4097);
  let s2 = 0;
  for (let i = 0; i < half.length; i++) {
    const x = (i / (half.length - 1)) * 2 - 1;
    s2 += (half[i] - x) ** 2;
  }
  const rmsHalf = Math.sqrt(s2 / half.length);
  ok(near(rmsHalf, rms / 2, 1e-4), `干湿 0.5 的误差是满量化的 1/2（${rmsHalf.toFixed(5)} vs ${(rms / 2).toFixed(5)}）`);

  const q16 = crushCurve(16, 1, 4097);
  let e16 = 0;
  for (let i = 0; i < q16.length; i++) {
    const x = (i / (q16.length - 1)) * 2 - 1;
    e16 = Math.max(e16, Math.abs(q16[i] - x));
  }
  ok(e16 <= 1 / 65536 + 1e-9, '16 bit 的误差已经听不出来（≤ 半个 −96 dB 台阶）');
}

console.log('\n[4] 单调：越清楚 → 越不闷、越不噪、越不晃');
{
  let prevF = 0, prevMix = 2, prevD = 2, bad = 0;
  for (let u = 0; u <= 1.0001; u += 0.05) {
    const q = qualityAt(QUALITY_DEFAULTS, u);
    if (q.lowpass.freq < prevF - 1e-9) bad++;
    if (q.crush.mix > prevMix + 1e-9) bad++;
    if (q.flutter.depth > prevD + 1e-9) bad++;
    prevF = q.lowpass.freq; prevMix = q.crush.mix; prevD = q.flutter.depth;
  }
  ok(bad === 0, '21 个采样点全部单调（截止升、干湿降、抖动降）');
}

console.log('\n[5] 循环交叉淡化：周期 = dur − xfade');
{
  const p = loopPlan(60, 1.5);
  ok(near(p.xf, 1.5) && near(p.period, 58.5), `60 s 素材交叉 1.5 s → 每 ${p.period} s 一个接缝`);
  const hard = loopPlan(60, 0);
  ok(hard.xf === 0 && hard.period === 60, 'xfade=0 → 老行为（整段循环）');
  const tiny = loopPlan(60, 0.01);
  ok(tiny.xf === 0, '小于 20 ms 的交叉视为 0（不值得多起一个 source）');
  const over = loopPlan(60, 120);
  ok(near(over.xf, 24) && near(over.period, 36), 'xfade 超过素材 40% 被夹住（不会把本体吃光）');
  const short = loopPlan(1.0, 5);
  ok(short.xf <= 0.4 && short.period > 0, '短素材也不会算出 ≤0 的周期');
}

console.log('\n[6] 等功率曲线');
{
  const { fin, fout } = fadeCurves(33);
  ok(fin[0] === 0 && fin[fin.length - 1] === 1, '淡入：0 → 1');
  ok(fout[0] === 1 && fout[fout.length - 1] === 0, '淡出：1 → 0');
  let worst = 0;
  for (let i = 0; i < fin.length; i++) worst = Math.max(worst, Math.abs(fin[i] ** 2 + fout[i] ** 2 - 1));
  ok(worst < 1e-6, `整条曲线上 sin²+cos² 恒为 1（最大偏差 ${worst.toExponential(1)}）—— 接缝不掉音量`);
}

console.log('\n[7] 单条 bed 覆盖全局质感');
{
  const base = QUALITY_DEFAULTS;
  const merged = mergeQuality(base, { lowpass: { freq: [500, 12000] } });
  ok(merged.lowpass.freq[0] === 500 && merged.lowpass.q === 0.8, '只覆盖写了的字段（q 保留）');
  ok(base.lowpass.freq[0] === 800, '没有改到全局对象');
  ok(merged.crush === base.crush, '没覆盖的段保持同一个引用');
  ok(mergeQuality(base, null) === base, '没有覆盖时原样返回');
}

console.log(fails === 0 ? '\n全部通过' : `\n${fails} 项失败`);
process.exit(fails ? 1 : 0);
