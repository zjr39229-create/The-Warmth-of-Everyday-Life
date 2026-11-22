// 单元测试：show/scenario.js + show/director.js（时间轴是整幕的地基，判据必须钉死）
import { SCENARIO, CUTSCENES, buildMessagePlan, NO_PEDESTRIAN_T, BATTERY_CUES } from '../../src/show/scenario.js';
import { Director } from '../../src/show/director.js';
import { ShowClock, SHOW } from '../../src/core/clock.js';
import fs from 'node:fs';
import { test, check, eq, near, between, ok, report } from './_lib.mjs';

// ------------------------------------------------------------------ fakes
function fakeMessages() {
  const list = [];
  return {
    list,
    unread: 0,
    push(group, line) { const m = { id: 'm' + list.length, group, ...line }; list.push(m); return m; },
    seek(t, plan) {
      list.length = 0;
      for (const p of plan) if (p.at <= t) list.push({ id: 'm' + list.length, group: p.group, ...p.line });
    },
  };
}
function makeParts(overrides = {}) {
  const env = { sunT: 0.3, setT(t) { this.sunT = t; } };
  const post = { focus: 1, storyTime: 0, setStoryTime(t) { this.storyTime = t; }, applyStory(p, u, d) { this.storyTime = p; this.lastUnread = u; this.drained = d; } };
  const phone = { control: { pullAttention() { phone.pulled = (phone.pulled || 0) + 1; } } };
  const orbLog = [];
  const orb = {
    spawnAhead() { orbLog.push('spawn'); this.visible = true; },
    isVisible() { return !!this.visible; },
    hold(sec, mode) { orbLog.push('hold:' + mode); },
  };
  const pedLog = [];
  const pedestrians = { setSpawnEnabled(v) { pedLog.push(v); } };
  const tripLog = [];
  const trip = { active: false, begin(o) { tripLog.push(o); this.active = true; } };
  const audioLog = [];
  const audio = { cue(n) { audioLog.push(n); } };
  const player = { pos: { x: 0, y: 0, z: 0 }, feet: 0, vy: 0, vel: { x: 0, z: 0 } };
  const world = { onStairs: false, isOnStairs() { return this.onStairs; } };
  const parts = { messages: fakeMessages(), env, post, phone, orb, pedestrians, trip, audio, player, world, outro: { done: false }, ...overrides };
  return { parts, env, post, phone, orb, orbLog, pedLog, tripLog, audioLog, player, world };
}
function newDirector(opts = {}) {
  const clock = new ShowClock();
  const ctx = makeParts(opts.parts);
  const d = new Director({ clock, scenario: SCENARIO, parts: ctx.parts });
  return { d, clock, ...ctx };
}

// ------------------------------------------------------------------ scenario 数据
test('scenario：三段过场 6/28/53（75s），台词同队列（林小雨=普通 noise）', () => {
  eq(CUTSCENES.length, 3);
  eq(CUTSCENES[0].at, 6);
  eq(CUTSCENES[1].at, 28);
  eq(CUTSCENES[2].at, 53);
  eq(CUTSCENES[0].group, 'f1');
  check(CUTSCENES.every((c) => c.lines.length >= 1), '每段至少一句');
  // Round4 用户反馈 4：林小雨的消息是普通静默消息（noise），不再有 story 特殊处理
  const lin = CUTSCENES.flatMap((c) => c.lines).filter((l) => l.from === '林小雨');
  check(lin.length >= 4, '林小雨台词数量不变');
  check(lin.every((l) => l.kind === 'noise'), '林小雨台词 kind=noise（普通静默消息）');
  check(lin.every((l) => !('story' in l)), '林小雨台词无 story 标记');
  check(CUTSCENES.flatMap((c) => c.lines).filter((l) => l.from === '我').every((l) => l.kind === 'story'),
    '"我"的台词保持 story（非林小雨消息，未在本次改动范围）');
});

test('scenario：消息计划确定性、排序、不越界、避开过场窗口（无 story 标记）', () => {
  const a = buildMessagePlan();
  const b = buildMessagePlan();
  eq(JSON.stringify(a), JSON.stringify(b), '两次生成完全一致');
  check(a.length > 5, '计划有内容');
  check(a.every((m) => m.at >= 0 && m.at <= SHOW.duration + 1e-9), '时间在 0..75');
  let sorted = true;
  for (let i = 1; i < a.length; i++) if (a[i].at < a[i - 1].at) sorted = false;
  check(sorted, '按时间升序');
  check(a.every((m) => !('story' in m)), 'plan 项不再带 story 特殊标记（Round4）');
  const tasks = a.filter((m) => m.line.kind === 'task');
  check(tasks.length <= 10, '任务消息 ≤10');
  const cuts = CUTSCENES.map((c) => c.at);
  for (const m of tasks) {
    check(cuts.every((ct) => Math.abs(m.at - ct) >= 1.6), `任务消息避开过场窗口 t=${m.at}`);
  }
  const cutMsgs = a.filter((m) => m.line.kind !== 'task');
  eq(cutMsgs.length, CUTSCENES.reduce((n, c) => n + c.lines.length, 0), '过场台词条数（全部按时间入队）');
  check(cutMsgs.filter((m) => m.line.from === '林小雨').every((m) => m.line.kind === 'noise'),
    '计划里林小雨台词全部 noise');
});

test('scenario：行人停生成点 = 电量 10% 对应时间', () => {
  near(NO_PEDESTRIAN_T, 41.25, 1e-9);
  eq(BATTERY_CUES.length, 4);
  eq(BATTERY_CUES[0].pct, 20);
  eq(BATTERY_CUES[3].pct, 1);
});

// ------------------------------------------------------------------ director
test('director：begin 幂等、phase/beat 初始', () => {
  const { d, clock } = newDirector();
  eq(d.phase, 'idle');
  d.begin();
  d.begin();
  eq(d.phase, 'run');
  check(clock.started, 'clock 已启动');
  eq(d.beatIndex, -1);
  eq(d.drained, false);
});

test('director：update 按真实 t 推消息/折过场（10/45/85）', () => {
  const { d, clock, parts, orbLog, audioLog } = newDirector();
  d.begin();
  // 模拟 0→12s
  for (let t = 0; t <= 12; t += 0.5) {
    clock.seek(t);
    d.update(0.5);
  }
  eq(d.beatIndex, 0, '过场 1 已触发');
  check(parts.messages.list.some((m) => m.text.includes('四楼自习室')), '过场 1 台词入队');
  check(orbLog.includes('spawn'), '光球在过场 1 出现');
  check(audioLog.includes('notify'), '提示音');
  eq(parts.phone.pulled, 1, '视线拉扯触发一次');
  // 45s
  for (let t = 12; t <= 47; t += 0.5) { clock.seek(t); d.update(0.5); }
  eq(d.beatIndex, 1);
  check(parts.messages.list.some((m) => m.text.includes('三楼')), '过场 2 台词');
  // 85s
  for (let t = 47; t <= 87; t += 0.5) { clock.seek(t); d.update(0.5); }
  eq(d.beatIndex, 2);
  check(parts.messages.list.some((m) => m.text.includes('一楼')), '过场 3 台词');
});

test('director：消息只推一次（重复 update 不重复）', () => {
  const { d, clock, parts } = newDirector();
  d.begin();
  clock.seek(20);
  d.update(0.016);
  const n1 = parts.messages.list.length;
  clock.seek(20);
  d.update(0.016);
  d.update(0.016);
  eq(parts.messages.list.length, n1, '同一 t 不重复推送');
});

test('director：env/post 曲线由 director 唯一写', () => {
  const { d, clock, env, post } = newDirector();
  d.begin();
  clock.seek(60);
  // 用 clock 自己的真实基准注入 now → 确定性（不依赖墙钟）
  d.update(0.016, clock._t0 + 60000);
  near(env.sunT, 0.30 - 0.13 * 0.8, 1e-6, 'sunT 跟时间（t=60/75）');
  near(post.storyTime, 0.8, 1e-9, 'story progress（t=60/75）');
  eq(post.drained, false);
});

test('director：?sun=manual 时不接管 env', () => {
  const clock = new ShowClock();
  const ctx = makeParts();
  const d = new Director({ clock, scenario: SCENARIO, parts: ctx.parts, params: new URLSearchParams('sun=manual') });
  d.begin();
  clock.seek(60);
  d.update(0.016);
  near(ctx.env.sunT, 0.30, 1e-9, '手动太阳不变');
});

test('director：行人停生成在 t≥41.25s（时间驱动，75s 公式）', () => {
  const { d, clock, pedLog } = newDirector();
  d.begin();
  for (let t = 35; t <= 45; t += 0.5) { clock.seek(t); d.update(0.5); }
  eq(pedLog[pedLog.length - 1], false, '停生成');
});

test('director：低电量提示按阈值只触发一次', () => {
  const { d, clock, audioLog } = newDirector();
  d.begin();
  for (let t = 0; t <= 75; t += 2) { clock.seek(t); d.update(2); }
  const lows = audioLog.filter((n) => String(n).startsWith('lowbatt'));
  eq(new Set(lows).size, lows.length, '每个低电量 cue 只一次');
  check(lows.length >= 3, '至少触发 20/10/5/1 中三档');
});

test('director：耗尽后 + 楼梯 → trip 一次；未耗尽/站着不摔', () => {
  const { d, clock, world, player } = newDirector();
  d.begin();
  // 75s 前（未耗尽）走上楼梯 → 不摔
  clock.seek(74.9);
  world.onStairs = true;
  player.vel.z = 1;
  player.vy = -1;
  d.update(0.016);
  eq(d.snapshot().tripActive, false, '未耗尽不摔');
  // 75s（耗尽）站着（不在楼梯）
  clock.seek(75);
  player.vel.z = 0;
  player.vy = 0;
  d.update(0.016);
  eq(d.snapshot().drained, true);
  eq(d.snapshot().tripActive, false, '1% 站着不摔');
  // 1% 后走进楼梯
  player.vel.z = 1;
  d.update(0.016);
  eq(d.snapshot().tripActive, false, '沿平台平走不摔');
  player.vy = -1;
  d.update(0.016);
  eq(d.snapshot().tripActive, true, '1% + 楼梯触发');
  eq(d.snapshot().phase, 'trip');
});

test('director：trip 只触发一次（trip.active 后不再 begin）', () => {
  const { d, clock, world, tripLog, player } = newDirector();
  d.begin();
  clock.seek(75);
  world.onStairs = true;
  player.vel.z = 1;
  player.vy = -1;
  for (let i = 0; i < 10; i++) d.update(0.016);
  eq(tripLog.length, 1, '只 begin 一次');
});

test('director：seek(75) 重建为"已耗尽 + 三段过场已完成"', () => {
  const { d, parts } = newDirector();
  d.seek(75);
  eq(d.snapshot().drained, true);
  eq(d.beatIndex, 2);
  check(parts.messages.list.length >= 6, '所有计划消息已重建');
  eq(parts.post.drained, true, 'post 收到 drained');
  check(parts.messages.list.some((m) => m.text.includes('四楼自习室')), '过场台词在重建里');
});

test('director：seek 后继续跑不再重复推消息/cue', () => {
  const { d, clock, parts, audioLog } = newDirector();
  d.seek(60);
  const n = parts.messages.list.length;
  const a = audioLog.length;
  clock.seek(61);
  d.update(0.016);
  clock.seek(62);
  d.update(0.016);
  eq(parts.messages.list.length, n, '没有重复消息');
  eq(audioLog.length, a, '没有重复 cue');
});

test('director：phase 随 trip/outro 正确切换', () => {
  const { d, clock, world, parts, player } = newDirector();
  d.begin();
  clock.seek(75);
  world.onStairs = true;
  player.vel.z = 1;
  player.vy = -1;
  d.update(0.016);
  eq(d.phase, 'trip');
  parts.outro.done = true;
  d.update(0.016);
  eq(d.phase, 'end');
});

test('director：模块缺失不崩（可选链降级）', () => {
  const clock = new ShowClock();
  const d = new Director({ clock, scenario: SCENARIO, parts: {} });
  d.begin();
  clock.seek(50);
  let ok = true;
  try { d.update(0.016); d.seek(100); } catch (e) { ok = false; }
  check(ok, '空 parts 下 update/seek 不抛');
  eq(d.snapshot().beatIndex >= 0, true);
});

test('director：snapshot 可序列化', () => {
  const { d } = newDirector();
  d.seek(90);
  const s = d.snapshot();
  eq(JSON.parse(JSON.stringify(s)).phase, 'run');
  check(Number.isFinite(s.t) && Number.isFinite(s.battery), 't/battery 有限');
});

test('director：消息队列支持两种装配形态（顶层 / phone 下）——防回归', () => {
  // assemble 把 messages 放在 parts.phone.messages（契约 §15.1）；director 必须两种都能取到。
  const clock = new ShowClock();
  const ctx = makeParts();
  const phoneBundle = { messages: ctx.parts.messages, control: ctx.phone.control };
  const nestedParts = { ...ctx.parts, messages: undefined, phone: phoneBundle };
  const d = new Director({ clock, scenario: SCENARIO, parts: nestedParts });
  d.seek(12);
  check(ctx.parts.messages.list.some((m) => m.text.includes('四楼自习室')), 'phone.messages 下的过场台词已推送');
  const before = ctx.parts.messages.list.length;
  for (let t = 12; t <= 75; t += 2) { clock.seek(t); d.update(2); }
  check(ctx.parts.messages.list.length > before, '后续任务消息继续推送');
  check(ctx.parts.messages.list.length >= 10, `消息总数 ≥10（实际 ${ctx.parts.messages.list.length}）`);
});


test('director：低电量快走 walkSpeedMul 平滑升到 1.35（单写者）', () => {
  const { d, clock, player } = newDirector();
  d.begin();
  clock.seek(41);
  d.update(0.5);
  near(player.walkSpeedMul, 1, 1e-6, 't=41 仍 1');
  clock.seek(42);
  for (let i = 0; i < 180; i++) d.update(1 / 60);
  near(player.walkSpeedMul, 1.35, 0.02, 'ramp 2s 后 1.35');
});

test('director：trip 时 walkSpeedMul 归 1', () => {
  const { d, clock, world, player, tripLog } = newDirector();
  d.begin();
  clock.seek(75);
  world.onStairs = true;
  player.vel.z = 1;
  player.vy = -1;
  d.update(0.016);
  eq(tripLog.length, 1, 'trip 触发');
  near(player.walkSpeedMul, 1, 1e-6, 'walkSpeedMul=1');
});



test('R14：75s 后玩家不进楼梯 → 不自动 trip（无传送、不自动结束）', () => {
  const { d, clock, world, player, tripLog } = newDirector();
  d.begin();
  clock.seek(75);
  world.onStairs = false;
  player.vel.z = 0;
  player.vy = 0;
  for (let i = 0; i < 20; i++) d.update(0.5);
  eq(tripLog.length, 0, '不自动 trip（用户取舍：玩家必须自己走进楼梯）');
});

test('R14：无传送/无硬保底（源码静态断言）', () => {
  const src = fs.readFileSync(new URL('../../src/show/director.js', import.meta.url), 'utf8');
  ok(!/trip-timeout|_updateHardFallback|forceStairNearPlayer/.test(src), 'director 不再有硬保底传送/强制楼梯');
  ok(!/setPose\(/.test(src), 'director 不传送玩家');
  const appSrc = fs.readFileSync(new URL('../../src/app/app.js', import.meta.url), 'utf8');
  ok(/preferCurrent:\s*true/.test(appSrc), 'app 软保底用 preferCurrent:true（墙边替换生成）');
  ok(/forceStairNearPlayer/.test(appSrc), 'app 用 world.forceStairNearPlayer');
});

report();
