// 单元测试：app/lifecycle.js（外壳生命周期状态机 —— 预载冻结 / 开播幂等 / 暂停不销毁）
import { test, check, eq, report, ok } from './_lib.mjs';
import { PHASE, Lifecycle } from '../../src/app/lifecycle.js';

function makeHooks() {
  const calls = { reset: 0, begin: 0, pause: 0, resume: 0, dispose: 0 };
  return {
    calls,
    hooks: {
      onReset: () => calls.reset++,
      onBegin: () => calls.begin++,
      onPause: () => calls.pause++,
      onResume: () => calls.resume++,
      onDispose: () => calls.dispose++,
    },
  };
}

test('初始 BOOT → ready → STANDBY（不自动开播）', () => {
  const { calls, hooks } = makeHooks();
  const lc = new Lifecycle({ hooks });
  eq(lc.phase, PHASE.BOOT);
  eq(lc.started, false);
  eq(lc.rendering, true, 'BOOT 期间也要渲染（加载层下面就是场景）');
  eq(lc.ready(), true, 'ready 首调用生效');
  eq(lc.phase, PHASE.STANDBY);
  eq(lc.ready(), false, 'ready 幂等');
  eq(calls.begin, 0, 'ready 不开播');
});

test('preload：reset 到第 0 帧待机（可重复），但绝不覆盖已开播', () => {
  const { calls, hooks } = makeHooks();
  const lc = new Lifecycle({ hooks });
  eq(lc.preload('shell'), true);
  eq(lc.phase, PHASE.STANDBY);
  eq(calls.reset, 1);
  eq(lc.preload('shell-again'), true, '重复 preload 仍安全（幂等重置）');
  eq(calls.reset, 2);
  eq(lc.activate('shell'), true);
  eq(calls.begin, 1);
  eq(lc.preload('late'), false, '已开播后 preload 是 no-op（保护正在演的场）');
  eq(calls.reset, 2, '不再 reset');
  eq(lc.phase, PHASE.PLAYING, '仍在播');
});

test('activate 幂等：首次 begin 只一次，重入不重置', () => {
  const { calls, hooks } = makeHooks();
  const lc = new Lifecycle({ hooks });
  eq(lc.activate('enterBtn'), true);
  eq(lc.activate('shell'), false, '重入返回 false');
  eq(lc.activate('activate-again'), false);
  eq(calls.begin, 1, 'begin 只调一次');
  eq(lc.beginCount, 1);
  eq(lc.phase, PHASE.PLAYING);
});

test('pause 不销毁、activate 恢复（不重置）', () => {
  const { calls, hooks } = makeHooks();
  const lc = new Lifecycle({ hooks });
  eq(lc.pause('shell'), false, '未开播时 pause no-op');
  lc.activate('enterBtn');
  eq(lc.pause('shell'), true);
  eq(lc.phase, PHASE.PAUSED);
  eq(calls.pause, 1);
  eq(lc.rendering, true, '暂停仍渲染（不销毁 WebGL）');
  eq(lc.pause('dup'), false, '重复 pause 幂等');
  eq(lc.activate('shell'), true, '暂停中 activate = 恢复');
  eq(lc.phase, PHASE.PLAYING);
  eq(calls.resume, 1);
  eq(calls.begin, 1, '恢复不重置 begin');
  eq(lc.resume('shell'), false, '非暂停时 resume no-op');
});

test('resume（外壳从不发）幂等实现', () => {
  const { calls, hooks } = makeHooks();
  const lc = new Lifecycle({ hooks });
  lc.activate('x');
  lc.pause('y');
  eq(lc.resume('z'), true);
  eq(lc.resume('z2'), false);
  eq(calls.resume, 1);
});

test('autoplay：ready 后直接开播（跳启动层）', () => {
  const { calls, hooks } = makeHooks();
  const lc = new Lifecycle({ autoplay: true, hooks });
  lc.ready();
  eq(lc.phase, PHASE.PLAYING);
  eq(calls.begin, 1);
  eq(lc.started, true);
});

test('dispose：单向、幂等、之后所有事件 no-op', () => {
  const { calls, hooks } = makeHooks();
  const lc = new Lifecycle({ hooks });
  lc.activate('x');
  eq(lc.dispose('test'), true);
  eq(calls.dispose, 1);
  eq(lc.phase, PHASE.DISPOSED);
  eq(lc.rendering, false, 'dispose 后不再渲染');
  eq(lc.dispose(), false, 'dispose 幂等');
  eq(lc.activate('after'), false, 'dispose 后 activate 无效');
  eq(lc.pause('after'), false);
  eq(lc.preload('after'), false);
  eq(lc.beginCount, 1);
});

test('钩子抛错不改变状态机（异常隔离）', () => {
  const lc = new Lifecycle({
    hooks: {
      onBegin: () => { throw new Error('boom'); },
      onPause: () => { throw new Error('boom'); },
    },
  });
  eq(lc.activate('x'), true);
  eq(lc.phase, PHASE.PLAYING, 'begin 抛错但状态已切');
  eq(lc.pause('y'), true);
  eq(lc.phase, PHASE.PAUSED, 'pause 抛错但状态已切');
});

test('snapshot 可序列化', () => {
  const lc = new Lifecycle({});
  lc.activate('x');
  const s = lc.snapshot();
  eq(typeof JSON.stringify(s), 'string');
  eq(s.phase, PHASE.PLAYING);
  eq(s.started, true);
  ok('beginCount' in s && 'autoplay' in s, '快照字段完整');
});

report();
