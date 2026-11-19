// 单元测试：core/clock.js（时间唯一控制器是整幕的地基，判据必须钉死）
import {
  SHOW, progressAt, batteryAt, sunTAt, clockTextAt, cutsceneIndexAt, isDrained, ShowClock,
} from '../../src/core/clock.js';
import { test, check, eq, near, between, report } from './_lib.mjs';

test('SHOW 常量与设计一致', () => {
  eq(SHOW.duration, 120, 'duration=120s');
  eq(SHOW.batteryStart, 21, '起 21%');
  eq(SHOW.batteryEnd, 1, '终 1%');
  eq(SHOW.cutscenes.join(','), '10,45,85', '过场 10/45/85');
  eq(SHOW.clockStartMin, 18 * 60 + 30);
  eq(SHOW.clockSpanMin, 120);
});

test('电量曲线 21 → 11 → 1 → 1（严格时间）', () => {
  near(batteryAt(0), 21, 1e-9, 't=0 → 21');
  near(batteryAt(30), 16, 1e-9, 't=30 → 16');
  near(batteryAt(60), 11, 1e-9, 't=60 → 11');
  near(batteryAt(120), 1, 1e-9, 't=120 → 1');
  near(batteryAt(121), 1, 1e-9, 't=121 → 1（钉住）');
  near(batteryAt(999), 1, 1e-9, 't=999 → 1');
  near(batteryAt(-5), 21, 1e-9, '负数回弹到 21');
  eq(batteryAt(undefined), 21);
  check(batteryAt(60) < batteryAt(30) && batteryAt(30) < batteryAt(0), '单调下降');
});

test('太阳曲线 0.30 → 0.17', () => {
  near(sunTAt(0), 0.30, 1e-9);
  near(sunTAt(120), 0.17, 1e-9);
  near(sunTAt(200), 0.17, 1e-9);
  check(sunTAt(60) > sunTAt(90) && sunTAt(60) < sunTAt(0), '单调下降且居中');
});

test('手机时钟 18:30 → 20:30', () => {
  eq(clockTextAt(0), '18:30');
  eq(clockTextAt(60), '19:30');
  eq(clockTextAt(120), '20:30');
  eq(clockTextAt(500), '20:30');
  eq(clockTextAt(-3), '18:30');
});

test('progress / 过场索引 / drained', () => {
  near(progressAt(0), 0, 1e-9);
  near(progressAt(60), 0.5, 1e-9);
  near(progressAt(120), 1, 1e-9);
  eq(cutsceneIndexAt(0), 0);
  eq(cutsceneIndexAt(9.99), 0);
  eq(cutsceneIndexAt(10), 1);
  eq(cutsceneIndexAt(44.9), 1);
  eq(cutsceneIndexAt(45), 2);
  eq(cutsceneIndexAt(85), 3);
  eq(cutsceneIndexAt(200), 3);
  check(!isDrained(119.9), '119.9 未耗尽');
  check(isDrained(120), '120 已耗尽');
});

test('ShowClock：seek 后按真实时间继续', () => {
  const c = new ShowClock();
  let now = 1000;
  c.start(now);
  now += 5000;
  near(c.update(now), 5, 1e-9, '5s 后 t=5');
  c.seek(60, now);
  near(c.t, 60, 1e-9);
  near(c.battery, 11, 1e-9, 'seek(60) → 11%');
  now += 2500;
  near(c.update(now), 62.5, 1e-9, 'seek 后继续走');
  c.seek(200, now);
  near(c.t, 120, 1e-9, 'seek 超界钉到 120');
  check(c.finished, 'finished');
  c.seek(-10, now);
  near(c.t, 0, 1e-9, 'seek 负数钳到 0');
});

test('ShowClock：暂停/恢复', () => {
  const c = new ShowClock();
  let now = 0;
  c.start(now);
  now = 10000;
  c.update(now);
  c.pause(now);
  now = 20000;
  near(c.update(now), 10, 1e-9, '暂停期间不走');
  c.resume(now);
  now = 23000;
  near(c.update(now), 13, 1e-9, '恢复后继续');
});

test('ShowClock：seek 可确定性重建（同样 t 同样状态）', () => {
  const a = new ShowClock();
  const b = new ShowClock();
  a.seek(77.7);
  b.seek(10);
  b.seek(77.7);
  eq(a.t, b.t);
  near(a.battery, b.battery, 1e-12);
  near(a.sunT, b.sunT, 1e-12);
  eq(a.clockText, b.clockText);
});

test('ShowClock：订阅/异常隔离', () => {
  const c = new ShowClock();
  let n = 0;
  c.subscribe(() => { throw new Error('boom'); });
  c.subscribe(() => { n++; });
  c.seek(12);
  eq(n, 1, '坏订阅不影响好订阅');
  eq(c.t, 12);
});

test('ShowClock：timeScale 生效且不破坏曲线', () => {
  const c = new ShowClock();
  let now = 0;
  c.start(now);
  c.timeScale = 2;
  now = 5000;
  near(c.update(now), 10, 1e-9, '2x 速度');
  c.timeScale = 1;
});

test('ShowClock：NaN/异常输入不污染 t', () => {
  const c = new ShowClock();
  c.start(0);
  c.seek(42);
  c.update(NaN);
  check(Number.isFinite(c.t), 't 保持有限');
  near(c.t, 42, 1e-9, 'NaN now 不推进');
  c.timeScale = NaN;
  const t0 = c.t;
  c.update(50000);
  check(Number.isFinite(c.t), '坏 timeScale 不产生 NaN');
  check(c.t >= t0, '仍单调');
  c.timeScale = 1;
});

report();
