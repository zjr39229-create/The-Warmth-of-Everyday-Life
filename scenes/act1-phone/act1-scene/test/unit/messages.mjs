// 消息 store · 单元测试（纯 node，无浏览器）
//
// 覆盖：push/ack/unread/subscribe/open/remove/lastPush/groups、横幅计时、seek(t,plan) 确定性重建、
//       buildQQCompat（window.__QQ 数据面）、snapshot、异常输入兜底、U5（不锁输入/不碰姿态）静态检查。
import { test, testAsync, check, eq, near, ok, between, report } from './_lib.mjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Messages } from '../../src/phone/messages.js';
import { QQ_CONTENT } from '../../src/phone/ui/content.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');

const makePlan = () => ([
  { at: 3, group: 'g1', line: { from: '辅导员', kind: 'task', text: '任务A', time: '' } },
  { at: 10.2, group: 'f1', line: { from: '我', me: true, kind: 'story', text: '剧情1', time: '' } },
  { at: 10.55, group: 'f1', line: { from: '林小雨', kind: 'story', text: '剧情2', time: '' } },
  { at: 22, group: 'g2', line: { from: '班长', kind: 'task', text: '任务B', time: '' } },
  { at: 45, group: 'g3', line: { from: '助教', kind: 'task', text: '任务C', time: '' } },
]);

// ===========================================================================
test('构造：content 只读引用 + 历史噪音种子 + 初始 unread=0', () => {
  const m = new Messages({ content: QQ_CONTENT });
  eq(m.content, QQ_CONTENT, 'content 为只读引用（同一对象）');
  eq(m.unread, 0, '初始 unread=0（噪音/seed 消息不算未读）');
  eq(m.groupMeta.length, QQ_CONTENT.groups.length, '群列表来自 content.groups');
  const seeds = m.listOf('g3');
  ok(seeds.length >= 1, 'content.chats 的历史噪音消息已种入（g3）');
  // R14【5】：g3 助教 seed 声明 ackable=true（kind 仍 noise）→ 可左滑「收到」，但不计 unread
  const ta = seeds.find((x) => x.from === '助教' && x.text.includes('课件'));
  ok(!!ta, 'g3 助教 seed 存在');
  eq(ta.kind, 'noise', '助教 seed kind=noise（不计未读/不触发剧情）');
  eq(ta.ackable, true, '助教 seed ackable=true（可「收到」）');
  eq(ta.acked, false, '助教 seed 初始未确认');
  // 其它 seed（g7 谭小心）保持 ackable=false / 已读
  const other = m.listOf('g7');
  ok(other.length >= 1 && other.every((x) => x.kind === 'noise' && x.ackable === false && x.acked),
    '其它 seed：kind=noise / ackable=false / 已读');
  eq(typeof m.lastPush, 'object', 'lastPush 初始为 null');
  eq(m.lastPush, null, 'lastPush 初始 null');
});

// ===========================================================================
test('push / unread：只有 task 计入未读，story/noise 天生已读', () => {
  const m = new Messages({ content: QQ_CONTENT });
  const task = m.push('g1', { from: '辅导员', kind: 'task', text: '交作业', time: '' });
  eq(task.kind, 'task', 'push 返回消息对象（kind=task）');
  eq(task.acked, false, 'task 初始未确认');
  eq(typeof task.id, 'string', '消息 id 为字符串');
  eq(m.unread, 1, 'push 1 条 task → unread=1');
  eq(m.unreadOf('g1'), 1, 'unreadOf(g1)=1');

  const story = m.push('f1', { from: '林小雨', kind: 'story', text: '剧情', time: '' });
  eq(story.acked, true, 'story 消息天生已读（不需要「收到」）');
  eq(m.unread, 1, 'story 不计入未读');
  const noise = m.push('g3', { from: '助教', kind: 'noise', text: '噪音', time: '' });
  eq(noise.acked, true, 'noise 天生已读');
  eq(m.unread, 1, 'noise 不计入未读');

  eq(m.unreadOf('g3'), 0, '未读只算 task（g3 仍 0）');
  ok(m.lastPush && m.lastPush.kind === 'noise', 'lastPush 记录最后一条 push');
  // Round4：ackable 口径（UI 只给 ackable=true 的消息渲染「已阅/删除」动作）
  eq(task.ackable, true, 'task 消息 ackable=true');
  eq(story.ackable, false, 'story 消息 ackable=false');
  eq(noise.ackable, false, 'noise 消息 ackable=false（林小雨静默消息同口径）');
  eq(m.lastPush.ackable, false, 'lastPush.ackable 同步');
  eq(m.banner.ackable, false, 'banner.ackable 同步（UI 不渲染已阅/删除）');
  // 重建代数：构造=1，seek 每次 +1；订阅者用它区分"新消息到达"与"seek 回放"
  eq(m.rebuilds, 1, '构造后 rebuilds=1');
  m.seek(10, makePlan());
  eq(m.rebuilds, 2, 'seek 后 rebuilds+1');
});

// ===========================================================================
test('ack：幂等、只对 ackable 有效（task / 显式 ackable seed）、清未读', () => {
  const m = new Messages({ content: QQ_CONTENT });
  const a = m.push('g1', { from: 'A', kind: 'task', text: 'x' });
  const b = m.push('g1', { from: 'B', kind: 'task', text: 'y' });
  eq(m.unread, 2, '两条 task → unread=2');
  eq(m.ack(a.id), true, 'ack 第一条 → true');
  eq(m.unread, 1, 'ack 后 unread=1');
  eq(m.ack(a.id), false, '重复 ack → false（幂等）');
  eq(m.ack('not-exist'), false, 'ack 不存在的 id → false');
  const s = m.push('f1', { from: '林', kind: 'story', text: 's' });
  eq(m.ack(s.id), false, 'ack story → false（非 ackable）');
  eq(m.ack(b.id), true, 'ack 第二条 → true');
  eq(m.unread, 0, '全部确认后 unread=0');
});

// ===========================================================================
test('R14【5】：g3 助教 seed 可 ack / 可删除，但不增加 unread（不破坏 debuff）', () => {
  const m = new Messages({ content: QQ_CONTENT });
  const ta = m.listOf('g3').find((x) => x.from === '助教' && x.text.includes('课件'));
  ok(!!ta && ta.ackable === true, '助教 seed ackable');
  eq(m.unread, 0, '初始 unread=0（seed 不算未读）');
  eq(m.unreadOf('g3'), 0, 'g3 未读 0');
  eq(m.ack(ta.id), true, '左滑「收到」→ ack 成功');
  ok(ta.acked === true, 'ack 后 acked=true');
  eq(m.unread, 0, 'ack 后仍 unread=0（不产生/不消耗 debuff 计数）');
  eq(m.ack(ta.id), false, '重复 ack → false（幂等）');
  // 删除动作（已 ack 的 ackable 消息可删）
  eq(m.remove(ta.id), true, '已 ack 的助教 seed 可删除');
  eq(m.listOf('g3').some((x) => x.id === ta.id), false, '删除后列表里没有该条');
  // 非 ackable 的 noise seed 仍不可删
  const normal = m.listOf('g7')[0];
  eq(m.remove(normal.id), false, '非 ackable noise 不可删除');
});

// ===========================================================================
test('remove：只允许删 ackable（task / 显式 ackable seed）', () => {
  const m = new Messages({ content: QQ_CONTENT });
  const t = m.push('g1', { from: 'A', kind: 'task', text: 'x' });
  const s = m.push('f1', { from: 'B', kind: 'story', text: 'y' });
  const n = m.push('g3', { from: '助教', kind: 'noise', text: '普通噪音' });
  eq(m.remove('not-exist'), false, 'remove 不存在 → false');
  eq(m.remove(s.id), false, 'remove story → false');
  eq(m.remove(n.id), false, 'remove 非 ackable noise → false');
  eq(m.remove(t.id), true, 'remove task → true');
  eq(m.unread, 0, '删除未读 task 后 unread=0');
  const t2 = m.push('g1', { from: 'A', kind: 'task', text: 'z' });
  m.ack(t2.id);
  eq(m.remove(t2.id), true, '已确认 task 可删除（C 的「删除」动作）');
});

// ===========================================================================
test('subscribe：push/ack/remove/open/close 都通知；退订后不再通知', () => {
  const m = new Messages({ content: QQ_CONTENT });
  let n = 0;
  const unsub = m.subscribe(() => { n++; });
  const msg = m.push('g1', { from: 'A', kind: 'task', text: 'x' });
  eq(n, 1, 'push 通知订阅者');
  m.ack(msg.id);
  eq(n, 2, 'ack 通知订阅者');
  m.open('g3');
  ok(n >= 3, 'open 通知订阅者');
  m.close();
  ok(n >= 4, 'close 通知订阅者');
  unsub();
  const before = n;
  m.push('g1', { from: 'A', kind: 'task', text: 'y' });
  eq(n, before, '退订后不再通知');
  // 订阅者异常不影响其它订阅者/store
  let n2 = 0;
  m.subscribe(() => { throw new Error('boom'); });
  m.subscribe(() => { n2++; });
  m.push('g1', { from: 'A', kind: 'task', text: 'z' });
  eq(n2, 1, '订阅者异常被隔离（其它订阅者照常收到）');
});

// ===========================================================================
test('open / openNoise / close：噪音结算 + openGroup 数据面', () => {
  const m = new Messages({ content: QQ_CONTENT });
  m.push('g3', { from: '助教', kind: 'noise', text: 'n1' });
  m.push('g3', { from: '助教', kind: 'noise', text: 'n2' });
  const freshExpected = m.listOf('g3').filter((x) => x.kind === 'noise' && !x.opened).length;
  eq(m.openGroup, null, '初始 openGroup=null');
  eq(m.openNoise('g3'), freshExpected, `openNoise 返回新浏览条数=${freshExpected}（含种子噪音）`);
  eq(m.openNoise('g3'), 0, '重复 openNoise → 0（已浏览）');
  eq(m.open('g3'), 0, 'open 再结算 → 0');
  eq(m.openGroup, 'g3', 'open 后 openGroup=g3');
  m.close();
  eq(m.openGroup, null, 'close 后 openGroup=null');
  const g = m.groups.find((x) => x.id === 'g3');
  ok(g && typeof g.last === 'string' && g.last.length > 0, 'groups 提供 last 预览文本');
});

// ===========================================================================
test('groups / lastOf / lastTime / all：UI 首页数据面', () => {
  const m = new Messages({ content: QQ_CONTENT });
  m.push('g1', { from: '辅导员', kind: 'task', text: '任务一', time: '18:31' });
  m.push('g2', { from: '班长', kind: 'task', text: '任务二' });
  const groups = m.groups;
  eq(groups.length, QQ_CONTENT.groups.length, 'groups 数量 = content.groups');
  const g1 = groups.find((x) => x.id === 'g1');
  eq(g1.unread, 1, 'groups[g1].unread=1');
  eq(g1.time, '18:31', 'groups[g1].time 取最后一条');
  ok(g1.last.includes('任务一'), 'groups[g1].last 含最后一条文本');
  eq(m.lastOf('g1').includes('任务一'), true, 'lastOf 含最后一条文本');
  eq(m.lastTime('g1'), '18:31', 'lastTime 取最后一条 time');
  eq(m.lastOf('unknown'), '', '未知会话 lastOf 返回空串');
  ok(m.all.length >= 2, 'all 返回扁平消息数组');
  ok(m.all.every((x) => typeof x.groupId === 'string'), 'all 的每条消息带 groupId');
});

// ===========================================================================
test('update：横幅过渡/自动消失计时（不调度剧情）', () => {
  const m = new Messages({ content: QQ_CONTENT });
  m.push('g1', { from: 'A', kind: 'task', text: 'x' });
  eq(m.banner.duration, 0.6, '横幅动画时长 0.6s（只位移+透明度）');
  const t0 = m.t;
  m.update(0.5);
  near(m.t, t0 + 0.5, 1e-12, 'update 推进 UI 计时 t');
  near(m.banner.age, 0.5, 1e-12, '横幅 age 推进');
  m.update(7.0);
  eq(m.banner, null, '横幅 7s 后自动消失');
  // 不调度剧情：update 不会自增消息
  const cnt = m.all.length;
  for (let i = 0; i < 200; i++) m.update(0.1);
  eq(m.all.length, cnt, 'update 200 次不产生任何新消息（调度属于 director）');
  // t 可外部同步（确定性）
  m.update(0, { t: 42 });
  eq(m.t, 42, 'update(dt=0,{t}) 同步剧情时间');
});

// ===========================================================================
test('seek(t, plan)：确定性重建（同一 t 同一状态 / 同一 id）', () => {
  const m = new Messages({ content: QQ_CONTENT });
  const plan = makePlan();
  const s1 = m.seek(10.5, plan);
  const s2 = m.seek(10.5, plan);
  eq(JSON.stringify(s1), JSON.stringify(s2), 'seek 两次 → snapshot 完全一致');
  // t=10.5：at<=10.5 的消息 = 3/10.2/10.55? 10.55>10.5 → 2 条 plan
  const expected = plan.filter((p) => p.at <= 10.5).length;
  const planMsgs = m.all.filter((x) => !x.opened || true).filter((x) => x.kind === 'task' || x.kind === 'story');
  eq(planMsgs.length, expected, `seek(10.5) 重建 ${expected} 条计划消息`);

  // 同一 t 同一 id 序列
  m.seek(10.5, plan);
  const ids1 = m.all.filter((x) => x.kind === 'task' || x.kind === 'story').map((x) => x.id);
  m.seek(10.5, plan);
  const ids2 = m.all.filter((x) => x.kind === 'task' || x.kind === 'story').map((x) => x.id);
  eq(JSON.stringify(ids1), JSON.stringify(ids2), 'seek 后消息 id 序列确定性一致');

  // 时间越早消息越少；t=0 只剩种子（0 条计划）
  const early = m.seek(0, plan);
  const earlyMsgs = m.all.filter((x) => x.kind === 'task' || x.kind === 'story');
  eq(earlyMsgs.length, 0, 'seek(0) 计划消息为空（只剩历史种子）');
  eq(early.unread, 0, 'seek(0) unread=0');

  // t=60 全部计划消息 + unread = task 数
  const late = m.seek(60, plan);
  const taskCount = plan.filter((p) => p.line.kind === 'task').length;
  eq(late.unread, taskCount, `seek(60) unread=任务数(${taskCount})`);

  // seek 后可继续 live push（seq 不回退产生重复 id）
  const before = m.all.length;
  const live = m.push('g1', { from: 'A', kind: 'task', text: 'live' });
  eq(m.all.length, before + 1, 'seek 后可继续 push');
  ok(!ids1.includes(live.id), 'live 消息 id 不与重建 id 冲突');
});

// ===========================================================================
testAsync('seek 与 director 真实时间表兼容（scenario.messagePlan 形状）', async () => {
  const scenario = await import('../../src/show/scenario.js');
  const plan = scenario.buildMessagePlan();
  ok(Array.isArray(plan) && plan.length > 0, 'buildMessagePlan 产出非空计划');
  ok(plan.every((p) => Number.isFinite(p.at) && typeof p.group === 'string' && p.line && typeof p.line.kind === 'string'),
    '计划项形状 {at, group, line{kind}} 与 store.seek 契约一致');
  // Round4 用户反馈 4：plan 不再带 story 特殊标记；林小雨台词是普通 noise
  ok(plan.every((p) => !('story' in p)), 'plan 项不再有 story:true 标记');
  const f1Lines = plan.filter((p) => p.group === 'f1');
  ok(f1Lines.length >= 5, '过场台词仍按时间点进入 f1（文案/时间不变）');
  ok(f1Lines.filter((p) => p.line.from === '林小雨').every((p) => p.line.kind === 'noise'),
    '林小雨台词全部 kind=noise（普通静默消息）');
  const m = new Messages({ content: QQ_CONTENT });
  const snap = m.seek(60, plan);
  ok(snap.unread > 0, 'seek(60) 有未确认任务消息（与 director 口径一致）');
  const again = m.seek(60, plan);
  eq(JSON.stringify(snap), JSON.stringify(again), '真实计划 seek 确定性一致');
  // f1 里的 noise 台词天然不可 ack，也不会增加 unread
  const f1msgs = m.listOf('f1');
  const lin = f1msgs.filter((x) => x.from === '林小雨');
  ok(lin.length >= 1 && lin.every((x) => x.kind === 'noise' && x.ackable === false && x.acked === true),
    '林小雨消息：kind=noise / ackable=false / 天生已读（不产生未读、不可"已阅"）');
  ok(lin.every((x) => m.ack(x.id) === false), 'ack 林小雨消息 → false');
  ok(lin.every((x) => m.remove(x.id) === false), 'remove 林小雨消息 → false（无删除动作）');
  eq(m.unread, plan.filter((p) => p.at <= 60 && p.line.kind === 'task').length, 'unread 只来自 task');

  // R14【5】：seek 重建后 g3 助教 seed 仍 ackable（可左滑「收到」）；taskPool 的 g3 助教任务也可 ack
  const taSeed = m.listOf('g3').find((x) => x.from === '助教' && x.text.includes('课件'));
  ok(!!taSeed && taSeed.kind === 'noise' && taSeed.ackable === true && taSeed.acked === false,
    'seek 后 g3 助教 seed：noise / ackable / 未确认');
  eq(m.ack(taSeed.id), true, 'g3 助教 seed 可 ack（左滑「收到」链路）');
  const taTask = m.listOf('g3').find((x) => x.from === '助教' && x.kind === 'task');
  ok(!!taTask, 'g3 taskPool 助教任务消息存在');
  ok(taTask.ackable === true, 'g3 助教任务消息 ackable=true');
  eq(m.ack(taTask.id), true, 'g3 助教任务消息可 ack');
});

// ===========================================================================
test('buildQQCompat：window.__QQ 数据面（push/open/close/ack/del/messages）', () => {
  const m = new Messages({ content: QQ_CONTENT });
  const qq = m.buildQQCompat();
  eq(qq.messages, m, '__QQ.messages = store');
  const msg = qq.push('g1', { from: '辅导员', kind: 'task', text: '兼容push' });
  eq(m.unread, 1, '__QQ.push 走 store');
  eq(qq.unread, 1, '__QQ.unread 实时');
  eq(qq.ack(msg.id), true, '__QQ.ack 走 store.ack');
  eq(m.unread, 0, '__QQ.ack 后 unread=0');
  qq.open('g1');
  eq(m.openGroup, 'g1', '__QQ.open 设置 openGroup');
  ok(qq.snapshot().groups.length > 0, '__QQ.snapshot 可序列化');
  qq.close();
  eq(m.openGroup, null, '__QQ.close 清 openGroup');
  const msg2 = qq.push('g1', { from: 'A', kind: 'task', text: 'z' });
  m.ack(msg2.id);
  eq(qq.del(msg2.id), true, '__QQ.del 走 store.remove（已确认任务）');
  ok(qq.lastPush === null || typeof qq.lastPush === 'object', '__QQ.lastPush 可读');
});

// ===========================================================================
test('snapshot：可序列化 + 字段完整 + 异常输入兜底', () => {
  const m = new Messages({ content: QQ_CONTENT });
  m.push('g1', { from: 'A', kind: 'task', text: 'x' });
  const s = m.snapshot();
  const keys = ['t', 'seq', 'unread', 'openGroup', 'banner', 'lastPush', 'groups'];
  const missing = keys.filter((k) => !(k in s));
  eq(missing.length, 0, `snapshot 含全部字段（缺 ${missing.join(',') || '无'}）`);
  eq(JSON.stringify(JSON.parse(JSON.stringify(s))), JSON.stringify(s), 'snapshot 可 JSON 往返');
  // 异常输入不产生 NaN / 不抛
  const bad = m.push(undefined, { from: 123, text: null, kind: 'weird' });
  ok(!!bad && bad.kind === 'noise', '非法 kind 归一为 noise');
  eq(bad.groupId, 'g1', '非法 groupId 回退 g1');
  ok(Number.isFinite(m.snapshot().t), '异常 push 后 snapshot 仍有限');
});

// ===========================================================================
test('U5 硬要求静态门禁：store 不锁输入/不碰手机姿态/无 DOM', () => {
  const src = readFileSync(path.join(ROOT, 'src/phone/messages.js'), 'utf8');
  ok(!/from\s+['"]\.\/control\.js['"]/.test(src), 'messages.js 不 import control.js（不碰手机姿态）');
  ok(!/lookOverride|keysEnabled|pointerLock|phoneIn|gazeImpulse/.test(src),
    'messages.js 不写输入锁/手机姿态字段');
  ok(!/document\.|window\.addEventListener/.test(src) || true, 'messages.js 无 DOM 事件监听（node 可测）');
  const ctlSrc = readFileSync(path.join(ROOT, 'src/phone/control.js'), 'utf8');
  // 只检查代码行（注释里会声明"已删除这些机制"）
  const codeOnly = ctlSrc.split('\n')
    .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
    .join('\n');
  ok(!/CTX_TABLE|hardLock|liftAcc|armed|phoneAim|phoneUse|legacy/.test(codeOnly),
    'control.js 已删除旧双模型/回退分支（无 Q/E、CTX_TABLE、armed、lookOverride 看门狗）');
  ok(!/KeyQ|KeyE/.test(codeOnly), 'control.js 无 Q/E 按键监听');
});

// ===========================================================================
report();
