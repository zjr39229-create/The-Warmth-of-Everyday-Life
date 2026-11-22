// core/pulse.js 的自检 —— 纯函数，node 直接跑：node test/pulse.test.mjs
//
// 为什么单独一个文件：脉冲是**两套视觉共用的计时**（景深 base / 暗角 strength），
// 它的错误不会报错、只会"看起来有点怪"（糊的时间太长、或者根本没变化）。
// 这里把三件事钉死：
//   ① breathe 必须和旧暗角公式逐位一致（换实现不许改观感）
//   ② blink 的"清晰时长"必须真的等于配方给的秒数（导演要的是**时长**，不是占比）
//   ③ 电量 0 → 终点 线性、超过终点夹住；清晰时长随电量变长、模糊时长变短

import { pulse01, pulseTiming, pulseEnv, PULSE_SHAPES } from '../src/core/pulse.js';

let fails = 0;
const ok = (cond, msg) => {
  if (!cond) { fails++; console.log('  ✗', msg); } else console.log('  ✓', msg);
};
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

// --- 1. breathe = 旧暗角公式（0.5 - 0.5cos） ---
console.log('\n[1] breathe 与旧公式逐位一致');
{
  const T = 2.6;
  let same = true;
  for (let i = 0; i < 40; i++) {
    const t = (T / 40) * i;
    const old = 0.5 - 0.5 * Math.cos((t / T) * Math.PI * 2);
    const now = pulse01(t, { periodSec: T, shape: 'breathe' });
    if (!near(old, now, 1e-9)) { same = false; break; }
  }
  ok(same, 'breathe 与 0.5−0.5cos 完全一致（暗角观感不变）');
  ok(near(pulse01(0, { periodSec: T, shape: 'breathe' }), 0), 't=0 从"最清楚"出发');
  ok(near(pulse01(T / 2, { periodSec: T, shape: 'breathe' }), 1), '半周期最糊');
  ok(near(pulse01(T, { periodSec: T, shape: 'breathe' }), 0), '整周期回到最清楚');
  ok(near(pulse01(T / 2, { periodSec: T, shape: 'breathe', phaseSec: T / 2 }), 0),
    '相位偏移 = 把波形推走半个周期');
}

// --- 2. blink：清晰时长真的等于 clearSec ---
console.log('\n[2] blink 的清晰时长 = clearSec');
{
  const N = 4000;
  for (const [clearSec, blurSec] of [[1.4, 2.6], [0.6, 3.4], [2.4, 1.6], [2, 2]]) {
    const T = clearSec + blurSec;
    const duty = clearSec / T;
    let clearFrames = 0;
    for (let i = 0; i < N; i++) {
      const k = pulse01((T * i) / N, { periodSec: T, shape: 'blink', duty, edge: 0.005 });
      if (k < 0.5) clearFrames++;
    }
    const got = (clearFrames / N) * T;
    ok(Math.abs(got - clearSec) < 0.05, `清晰 ${clearSec}s / 模糊 ${blurSec}s → 实测清晰 ${got.toFixed(2)}s`);
  }
  // 交界必须有过渡（不是硬切）
  let soft = 0;
  for (let i = 0; i < N; i++) {
    const k = pulse01(4 * i / N, { periodSec: 4, shape: 'blink', duty: 0.35, edge: 0.2 });
    if (k > 0.1 && k < 0.9) soft++;
  }
  ok(soft > 0, `交界是平滑的（soft 帧 ${soft}）`);
  // 值域、NaN 防护
  let range = true;
  for (let i = 0; i < 500; i++) {
    const k = pulse01(i * 0.037, { periodSec: 1.3, shape: 'blink', duty: 0.33, edge: 0.45 });
    if (!(k >= 0 && k <= 1)) { range = false; break; }
  }
  ok(range, 'blink 输出恒在 0..1（edge 拉到极大也不越界）');
  ok(Number.isFinite(pulse01(1.234, { periodSec: 0, shape: 'blink', duty: 0.5 })),
    'periodSec=0 不产生 NaN/Infinity');
  // 相位习惯：t=0 落在清晰窗口中间（刚摔倒先给一下清楚，再糊）
  ok(pulse01(0, { periodSec: 4, shape: 'blink', duty: 0.2, edge: 0.04 }) === 0,
    't=0 从最清楚出发（清晰窗口中间）');
  ok(pulse01(2, { periodSec: 4, shape: 'blink', duty: 0.2, edge: 0.04 }) > 0.99,
    '半周期时最糊');
}

// --- 2b. edge：越大越柔（单调），低谷被抬起，但"清晰时长"不变 ---
console.log('\n[2b] 交接柔和度 edge 单调');
{
  const T = 3;
  const duty = 0.8 / T;
  const N = 3000;
  const scan = (edge) => {
    const ks = [];
    for (let i = 0; i < N; i++) ks.push(pulse01((T * i) / N, { periodSec: T, shape: 'blink', duty, edge }));
    let slope = 0;
    let clearN = 0;
    for (let i = 0; i < N; i++) {
      if (i) slope = Math.max(slope, Math.abs(ks[i] - ks[i - 1]));
      if (ks[i] < 0.5) clearN++;
    }
    return { slope, hi: Math.max(...ks), lo: Math.min(...ks), clearSec: (clearN / N) * T };
  };
  const sharp = scan(0.02);
  const mid = scan(0.4);
  const soft = scan(0.7);
  const flat = scan(1.0);
  ok(sharp.slope > mid.slope && mid.slope > soft.slope && soft.slope > flat.slope,
    `最大斜率递减：${sharp.slope.toFixed(4)} > ${mid.slope.toFixed(4)} > ${soft.slope.toFixed(4)} > ${flat.slope.toFixed(4)}`);
  ok(sharp.hi > 0.99 && sharp.lo < 0.01, `edge 0.02 是准方波（${sharp.lo.toFixed(2)}..${sharp.hi.toFixed(2)}）`);
  ok(Math.abs(mid.clearSec - 0.8) < 0.06, `edge 0.4 仍保持"清晰 0.8 s"（实测 ${mid.clearSec.toFixed(2)} s）`);
  ok(soft.lo > mid.lo - 1e-9, `越柔谷底越高：${mid.lo.toFixed(2)} → ${soft.lo.toFixed(2)}`);
  ok(flat.hi - flat.lo < 0.55, `edge 1.0 摆幅只剩一半（${(flat.hi - flat.lo).toFixed(2)}）`);
}

// --- 3. pulseTiming：电量 0→终点 线性，超过就夹住 ---
console.log('\n[3] 电量 → 清晰/模糊时长');
{
  const cfg = { spanBattery: 5, clearSec: { from: 1.4, to: 2.4 }, blurSec: { from: 2.6, to: 1.6 } };
  const t0 = pulseTiming(cfg, 0);
  const t5 = pulseTiming(cfg, 5);
  const t2 = pulseTiming(cfg, 2.5);
  ok(near(t0.clearSec, 1.4) && near(t0.blurSec, 2.6), '电量 0% → 初始值 1.4 / 2.6 s');
  ok(near(t5.clearSec, 2.4) && near(t5.blurSec, 1.6), '电量 5% → 结束值 2.4 / 1.6 s');
  ok(near(t2.clearSec, 1.9) && near(t2.blurSec, 2.1), '电量 2.5% → 正好是中点');
  ok(near(t0.periodSec, 4) && near(t5.periodSec, 4), '两端周期都是 4 s（只改占比）');
  ok(near(pulseTiming(cfg, 40).clearSec, 2.4), '超过终点（40%）→ 夹在结束值，不再变化');
  ok(near(pulseTiming(cfg, -3).clearSec, 1.4), '负电量 → 夹在初始值');
  let mono = true;
  let prevClear = -1;
  let prevBlur = Infinity;
  for (let b = 0; b <= 5; b += 0.5) {
    const t = pulseTiming(cfg, b);
    if (t.clearSec < prevClear - 1e-9 || t.blurSec > prevBlur + 1e-9) mono = false;
    prevClear = t.clearSec; prevBlur = t.blurSec;
  }
  ok(mono, '电量越高：清晰越长、模糊越短（单调）');
  ok(t5.duty > t0.duty, `清晰占比 ${(t0.duty * 100).toFixed(0)}% → ${(t5.duty * 100).toFixed(0)}%`);
  const empty = pulseTiming({}, 3);
  ok(Number.isFinite(empty.periodSec) && empty.periodSec > 0, '空配方也能跑（有默认值，不 NaN）');
}

// --- 4. pulseEnv：一步到位 ---
console.log('\n[4] pulseEnv');
{
  const cfg = { spanBattery: 5, edge: 0.1, shape: 'blink', clearSec: { from: 1.4, to: 2.4 }, blurSec: { from: 2.6, to: 1.6 } };
  const a = pulseEnv(0, cfg, 0);
  const b = pulseEnv(0.5, cfg, 0);
  ok(a.k < 0.01 && a.k >= 0, '相位 0 = 最清楚（k≈0）');
  ok(b.k > 0.99, '相位 0.5 = 最糊（k≈1）');
  ok(near(a.duty, 1.4 / 4) && near(a.clearSec, 1.4), 'duty / 时长 一起返回');
  ok(a.u === 0 && near(pulseEnv(0, cfg, 2.5).u, 0.5), 'u = 电量被推到多远');
  ok(PULSE_SHAPES.includes('blink') && PULSE_SHAPES.includes('breathe'), '形状白名单齐全');
}

console.log(fails === 0 ? '\n全部通过 ✅\n' : `\n${fails} 项失败 ❌\n`);
process.exit(fails === 0 ? 0 : 1);
