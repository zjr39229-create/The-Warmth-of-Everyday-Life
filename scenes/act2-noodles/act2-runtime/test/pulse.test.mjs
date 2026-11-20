// core/pulse.js 的自检 —— 纯函数，node 直接跑：node test/pulse.test.mjs
//
// 为什么单独一个文件：脉冲是**两套视觉共用的计时**（景深 base / 暗角 strength），
// 它的错误不会报错、只会"看起来有点怪"（糊的时间太长、或者根本没变化）。
// 这里把三件事钉死：
//   ① breathe 必须和旧暗角公式逐位一致（换实现不许改观感）
//   ② blink 的"清晰占比"必须真的等于 duty（导演要"清晰占比随电量涨"）
//   ③ 电量 → 占比的映射必须单调、两端夹住

import { pulse01, dutyAtBattery, pulseEnv, PULSE_SHAPES } from '../src/core/pulse.js';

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

// --- 2. blink：清晰占比真的等于 duty ---
console.log('\n[2] blink 的清晰占比 = duty');
{
  const T = 2.4;
  const N = 2400;
  for (const duty of [0.15, 0.35, 0.5, 0.7]) {
    let clearFrames = 0;
    let blurFrames = 0;
    for (let i = 0; i < N; i++) {
      const k = pulse01((T * i) / N, { periodSec: T, shape: 'blink', duty, edge: 0.02 });
      if (k < 0.5) clearFrames++; else blurFrames++;
    }
    const got = clearFrames / N;
    ok(Math.abs(got - duty) < 0.03, `duty ${duty} → 实测清晰 ${got.toFixed(3)}`);
  }
  // 交界必须有过渡（不是硬切）：采样里应存在 0.1 < k < 0.9
  let soft = 0;
  for (let i = 0; i < N; i++) {
    const k = pulse01((T * i) / N, { periodSec: T, shape: 'blink', duty: 0.4, edge: 0.2 });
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
  ok(pulse01(0, { periodSec: T, shape: 'blink', duty: 0.2, edge: 0.04 }) === 0,
    't=0 从最清楚出发（清晰窗口中间）');
  ok(pulse01(T / 2, { periodSec: T, shape: 'blink', duty: 0.2, edge: 0.04 }) > 0.99,
    '半周期时最糊');
}

// --- 3. dutyAtBattery：单调、两端夹住 ---
console.log('\n[3] 电量 → 清晰占比');
{
  const anchors = [{ atBattery: 0, clear: 0.15 }, { atBattery: 12, clear: 0.5 }];
  ok(near(dutyAtBattery(anchors, 0), 0.15), '电量 0% → 15% 清楚');
  ok(near(dutyAtBattery(anchors, 12), 0.5), '电量 12% → 50% 清楚');
  ok(near(dutyAtBattery(anchors, -5), 0.15), '低于第一个锚点 → 夹住');
  ok(near(dutyAtBattery(anchors, 80), 0.5), '高于最后一个锚点 → 夹住');
  let mono = true;
  let prev = -1;
  for (let b = 0; b <= 20; b += 1) {
    const v = dutyAtBattery(anchors, b);
    if (v < prev - 1e-9) mono = false;
    prev = v;
  }
  ok(mono, '电量越高，清晰占比越大（单调不减）');
  ok(near(dutyAtBattery(anchors.slice().reverse(), 6), 0.325), '锚点乱序也能算（内部会排序）');
  ok(near(dutyAtBattery([], 10), 0.5), '没有锚点 → 退回 0.5（不会 NaN）');
  // 多档：加一行就该自动生效
  const three = [...anchors, { atBattery: 60, clear: 0.8 }];
  ok(near(dutyAtBattery(three, 60), 0.8), '加第三档后 60% → 80% 清楚');
}

// --- 4. pulseEnv：一步到位 + 形状白名单 ---
console.log('\n[4] pulseEnv');
{
  const cfg = { shape: 'blink', periodSec: 2.4, edge: 0.12, clearAnchors: [{ atBattery: 0, clear: 0.2 }] };
  const a = pulseEnv(0, cfg, 0);
  const b = pulseEnv(1.2, cfg, 0);
  ok(near(a.duty, 0.2) && a.k >= 0 && a.k <= 1, '返回 { k, duty }');
  ok(a.k !== b.k, '不同时刻 k 不同（真的在变）');
  ok(PULSE_SHAPES.includes('blink') && PULSE_SHAPES.includes('breathe'), '形状白名单齐全');
  ok(near(pulseEnv(0.5, { ...cfg, duty: 0.9 }, 0).duty, 0.9), '显式 duty 优先于锚点');
}

console.log(fails === 0 ? '\n全部通过 ✅\n' : `\n${fails} 项失败 ❌\n`);
process.exit(fails === 0 ? 0 : 1);
