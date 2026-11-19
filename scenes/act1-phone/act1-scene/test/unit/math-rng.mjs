// 单元测试：core/math.js + core/rng.js（演出曲线的公共语言）
import {
  clamp, clamp01, lerp, invLerp, smoothstep, smootherstep, smooth01, damp, dampStep,
  easeInOutCubic, easeOutBack, bell, quantize, finite, deltaAngle, dampAngle,
  smoothNoise, sampleKeys, DEG,
} from '../../src/core/math.js';
import { mulberry32, hashSeed, seedOf, Rng, hash2, hash3 } from '../../src/core/rng.js';
import { test, check, eq, near, between, report } from './_lib.mjs';

test('clamp / clamp01', () => {
  eq(clamp(5, 0, 1), 1);
  eq(clamp(-5, 0, 1), 0);
  eq(clamp(0.5, 0, 1), 0.5);
  eq(clamp01(2), 1);
  eq(clamp01(-2), 0);
  eq(clamp01(NaN), 0);
});

test('lerp / invLerp', () => {
  eq(lerp(0, 10, 0.5), 5);
  eq(lerp(4, 8, 0), 4);
  near(invLerp(0, 10, 5), 0.5, 1e-12);
  near(invLerp(10, 0, 5), 0.5, 1e-12, '反区间');
  near(invLerp(3, 3, 100), 1, 1e-12, '零宽区间');
});

test('smoothstep / smootherstep / smooth01', () => {
  eq(smoothstep(0, 1, 0), 0);
  eq(smoothstep(0, 1, 1), 1);
  near(smoothstep(0, 1, 0.5), 0.5, 1e-12);
  near(smoothstep(1, 0, 0.5), 0.5, 1e-12, '反区间');
  check(smootherstep(0, 1, 0.25) < smoothstep(0, 1, 0.25), 'smootherstep 两端更缓');
  eq(smooth01(0), 0);
  eq(smooth01(1), 1);
  near(smooth01(0.5), 0.5, 1e-12);
});

test('damp 帧率无关（不同 dt 剖分结果接近）', () => {
  let a = 0, b = 0;
  const lambda = 7;
  for (let i = 0; i < 60; i++) a = damp(a, 1, lambda, 1 / 60);
  for (let i = 0; i < 240; i++) b = damp(b, 1, lambda, 1 / 240);
  near(a, b, 1e-6, '60fps 与 240fps 同 1s 后一致');
  check(a > 0.99 && a < 1.001, '1s 后基本到位');
});

test('dampStep 有步长上限', () => {
  let v = 0;
  for (let i = 0; i < 10; i++) v = dampStep(v, 1, 100, 1, 0.05);
  near(v, 0.5, 1e-9, '每帧最多 0.05');
});

test('easing 端点与单调', () => {
  eq(easeInOutCubic(0), 0);
  eq(easeInOutCubic(1), 1);
  near(easeInOutCubic(0.5), 0.5, 1e-12);
  near(easeOutBack(0), 0, 1e-12);
  near(easeOutBack(1), 1, 1e-12);
  check(easeOutBack(0.7) > 1, 'outBack 过冲');
  near(bell(0), 0, 1e-12);
  near(bell(0.5), 1, 1e-12);
  near(bell(1), 0, 1e-12);
});

test('quantize / finite / deltaAngle', () => {
  near(quantize(0.37, 4), 0.25, 1e-12);
  near(quantize(0.38, 4), 0.5, 1e-12);
  eq(finite(NaN, 9), 9);
  eq(finite(Infinity, 9), 9);
  eq(finite(3.5, 9), 3.5);
  near(deltaAngle(10 * DEG, 350 * DEG), 20 * DEG, 1e-12, '跨 ±180 归一化');
  near(dampAngle(0.9, -0.9, 10, 0.1), 0.9 + deltaAngle(-0.9, 0.9) * (1 - Math.exp(-1)), 1e-12);
});

test('smoothNoise 有界且可复现', () => {
  for (let t = 0; t < 20; t += 0.37) {
    const v = smoothNoise(t, 3.1);
    check(Math.abs(v) < 1.2, `|noise| < 1.2 @${t.toFixed(2)}`);
  }
  eq(smoothNoise(5.5, 2), smoothNoise(5.5, 2));
});

test('sampleKeys 关键帧', () => {
  const keys = [[0, 0], [1, 10], [2, 10], [3, 0]];
  near(sampleKeys(keys, -1), 0, 1e-12);
  near(sampleKeys(keys, 0.5), 5, 1e-9);
  near(sampleKeys(keys, 1.5), 10, 1e-12, '平台段');
  near(sampleKeys(keys, 3.5), 0, 1e-12);
  eq(sampleKeys(null, 1), 0);
  eq(sampleKeys([], 1), 0);
});

test('mulberry32 确定性 + 范围', () => {
  const a = mulberry32(123);
  const b = mulberry32(123);
  for (let i = 0; i < 1000; i++) {
    const x = a(), y = b();
    eq(x, y, `第 ${i} 个相同`);
    if (i === 0) check(x >= 0 && x < 1, '范围 [0,1)');
  }
  const c = mulberry32(124);
  check(mulberry32(123)() !== c(), '不同 seed 不同序列');
});

test('hashSeed / seedOf 稳定且区分', () => {
  eq(hashSeed('abc'), hashSeed('abc'));
  check(hashSeed('abc') !== hashSeed('abd'), '不同字符串不同种子');
  eq(seedOf('act1', 12, 3), seedOf('act1', 12, 3));
  check(seedOf('a', 'b') !== seedOf('ab'), '分隔符防碰撞');
});

test('Rng helper', () => {
  const r = new Rng('act1-test');
  const vals = Array.from({ length: 100 }, () => r.next());
  check(vals.every((v) => v >= 0 && v < 1), 'next 范围');
  check(r.range(2, 3) >= 2 && r.range(2, 3) < 3, 'range');
  check(Number.isInteger(r.int(1, 3)) && r.int(1, 3) >= 1 && r.int(1, 3) <= 3, 'int');
  const arr = [1, 2, 3, 4, 5];
  r.shuffle(arr);
  eq(arr.length, 5);
  eq([...arr].sort((x, y) => x - y).join(), '1,2,3,4,5', 'shuffle 保持元素');
  const r2 = new Rng('act1-test');
  eq(r2.next(), new Rng('act1-test').next(), '同 seed 同序列');
});

test('hash2 / hash3 有界、确定、可区分', () => {
  for (let x = 0; x < 20; x++) {
    const v = hash2(x, 7);
    check(v >= 0 && v < 1, 'hash2 范围');
  }
  eq(hash2(3, 4), hash2(3, 4));
  check(hash2(3, 4) !== hash2(4, 3), 'hash2 顺序敏感');
  eq(hash3(1, 2, 3), hash3(1, 2, 3));
  check(hash3(1, 2, 3) !== hash3(1, 2, 4), 'hash3 区分');
});

report();
