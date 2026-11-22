// 单元测试：core/clock.js（时间唯一控制器是整幕的地基，判据必须钉死）
// R13（用户拍板）：总时长 75s；过场 6/28/53s；电量 21%→1% over 75s。
import {
  SHOW, progressAt, batteryAt, sunTAt, clockTextAt, cutsceneIndexAt, isDrained, ShowClock,
} from '../../src/core/clock.js';
import { test, check, eq, near, report } from './_lib.mjs';

test('SHOW 常量与 75s 设计一致', () => {
  eq(SHOW.duration, 75, 'duration=75s');
  eq(SHOW.batteryStart, 21, '起 21%');
  eq(SHOW.batteryEnd, 1, '终 1%');
  eq(SHOW.cutscenes.join(','), '6,28,53', '过场 6/28/53');
  eq(SHOW.clockStartMin, 18 * 60 + 30);
  eq(SHOW.clockSpanMin, 75);
});

test('电量曲线 21 → 1（75s 线性，t≥75 钉住）', () => {
  near(batteryAt(0), 21, 1e-9, 't=0 → 21');
  near(batteryAt(30), 13, 1e-9, 't=30 → 13');
  near(batteryAt(41.25), 10, 1e-9, 't=41.25 → 10%（快走阈值）');
  near(batteryAt(60), 5, 1e-9, 't=60 → 5%（软保底阈值）');
  near(batteryAt(75), 1, 1e-9, 't=75 → 1');
  near(batteryAt(76), 1, 1e-9, 't=76 → 1（钉住）');
  near(batteryAt(999), 1, 1e-9, 't=999 → 1');
  near(batteryAt(-5), 21, 1e-9, '负数回弹到 21');
  eq(batteryAt(undefined), 21);
  check(batteryAt(60) < batteryAt(30) && batteryAt(30) < batteryAt(0), '单调下降');
});

test('太阳曲线 0.30 → 0.17（75s）', () => {
  near(sunTAt(0), 0.30, 1e-9);
  near(sunTAt(75), 0.17, 1e-9);
  near(sunTAt(200), 0.17, 1e-9);
  check(sunTAt(40) > sunTAt(60) && sunTAt(40) < sunTAt(0), '单调下降且居中');
});

test('手机时钟 18:30 → 19:45', () => {
  eq(clockTextAt(0), '18:30');
  eq(clockTextAt(60), '19:30');
  eq(clockTextAt(75), '19:45');
  eq(clockTextAt(500), '19:45');
  eq(clockTextAt(-3), '18:30');
});

test('progress / 过场索引 / drained（75s 口径）', () => {
  near(progressAt(0), 0, 1e-9);
  near(progressAt(60), 0.8, 1e-9);
  near(progressAt(75), 1, 1e-9);
  eq(cutsceneIndexAt(0), 0);
  eq(cutsceneIndexAt(5.99), 0);
  eq(cutsceneIndexAt(6), 1);
  eq(cutsceneIndexAt(27.9), 1);
  eq(cutsceneIndexAt(28), 2);
  eq(cutsceneIndexAt(53), 3);
  eq(cutsceneIndexAt(200), 3);
  check(!isDrained(74.9), '74.9 未耗尽');
  check(isDrained(75), '75 已耗尽');
});

test('ShowClock：seek 后按真实时间继续', () => {
  const c = new ShowClock();
  let now = 1000;
  c.start(now);
  now += 5000;
  near(c.update(now), 5, 1e-9, '5s 后 t=5');
  c.seek(60, now);
  near(c.t, 60, 1e-9);
  near(c.battery, 5, 1e-9, 'seek(60) → 5%');
  now += 2500;
  near(c.update(now), 62.5, 1e-9, 'seek 后继续走');
  c.seek(200, now);
  near(c.t, 75, 1e-9, 'seek 超界钉到 75');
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
  a.seek(66.7);
  b.seek(10);
  b.seek(66.7);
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
