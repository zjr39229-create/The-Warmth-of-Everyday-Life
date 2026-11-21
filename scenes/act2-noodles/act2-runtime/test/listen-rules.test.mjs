// core/listen-rules.js 的自检 —— 纯函数，node 直接跑：node test/listen-rules.test.mjs
//
// 为什么值得单测：聆听"点不动"的形态全部长一样（白框不亮 / 点了没反应），
// 而原因有六种（状态没到 / 听过了 / 第一次还没听 / 冷却中 / 不在讨论段 / 正在听）。
// 这里把导演定稿的几条规则逐条钉死，并且**连"为什么不能点"的原因码一起验**，
// 免得以后改数据时把某一条悄悄放宽/收紧却没人发现。
//
// 规则（2026-11-21 定稿）：
//   ① S2：三种实体都只能触发**第一次**
//   ② S3 起：有第二轮的实体（阿姨 / 黄袄+蓝袄）才能触发第二次，且要求第一次听完 + 隔 gapSec
//   ③ 第一次**任何时候都能补**（S3 里补第一次 OK）
//   ④ 黄袄+蓝袄那一组只能在"讨论"（gaze）那一段**触发**
import { listenStatus, listenTable, listenItemId, pendingListenPairs, LISTEN_REASONS } from '../src/core/listen-rules.js';
import { STORY } from '../src/core/story-data.js';

let fails = 0;
const ok = (cond, msg, extra) => {
  if (!cond) { fails++; console.log('  ✗', msg, extra ?? ''); } else console.log('  ✓', msg, extra ?? '');
};
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

const STATE_IDS = ['s0', 's1', 's2', 's3'];
const slots = STORY.listen.slots;
const byId = (id) => slots.find((s) => s.id === id);
/** 造一份"现场"：默认在 s3、什么都没听过、两人都在讨论、没在听、主角不忙 */
const ctx = (o = {}) => ({
  clock: 100,
  stateIndex: 3,
  stateIds: STATE_IDS,
  done: {},
  prevDone: true,
  prevEndAt: null,
  seg: { npc_blue_hoodie: 'gaze', npc_yellow_jacket: 'gaze' },
  listening: false,
  busy: false,
  ...o,
});
const can = (id, o) => listenStatus(byId(id), ctx(o));

console.log('\n[1] 数据表本身：三种实体、只有两个有第二轮');
{
  const entities = [...new Set(slots.map((s) => s.entity))];
  ok(entities.length === 3, `三种实体（${entities.join(' / ')}）`);
  const withRound2 = [...new Set(slots.filter((s) => (s.round || 1) === 2).map((s) => s.entity))];
  ok(withRound2.length === 2, `只有两个实体有第二轮：${withRound2.join(' / ')}`);
  ok(!slots.some((s) => s.entity === 'child' && (s.round || 1) === 2), '小孩没有第二轮');
  for (const s of slots) {
    if ((s.round || 1) >= 2) {
      ok(s.minState === 's3', `${s.id} 的第二轮从 s3 起`);
      ok(s.gapSec > 0, `${s.id} 有冷却 ${s.gapSec}s`);
    }
  }
  const pairSlots = slots.filter((s) => s.entity === 'pair');
  ok(pairSlots.every((s) => s.requireSeg === 'gaze'), '这一组的两个槽都要求讨论段(gaze)');
  ok(!slots.some((s) => s.entity !== 'pair' && s.requireSeg), '别的实体没有动作段要求');
  ok(LISTEN_REASONS.gap && LISTEN_REASONS.seg, '原因码表齐（调试面板要读它）');
}

console.log('\n[2] S2：只能听第一次');
{
  for (const id of ['auntie-1', 'pair-1', 'child-1']) {
    const r = can(id, { stateIndex: 2 });
    ok(r.can, `S2 里 ${id} 可听`, r.reason);
  }
  for (const id of ['auntie-2', 'pair-2']) {
    const r = can(id, { stateIndex: 2 });
    ok(!r.can && r.reason === 'stage', `S2 里 ${id} 不可听（理由 stage）`, r.reason);
  }
  // S2 里就算第一次听完了，第二轮也不放行（这是"只能第一次"的硬含义）
  const r2 = can('auntie-2', {
    stateIndex: 2, done: { 'auntie-1': true }, prevDone: true, prevEndAt: 0, clock: 999,
  });
  ok(!r2.can && r2.reason === 'stage', 'S2 里第一次听完了，第二轮仍然不可听');
}

console.log('\n[3] S3：第二轮要"第一次听完 + 隔 gapSec"');
{
  const gap = byId('auntie-2').gapSec;
  ok(!can('auntie-2', { prevDone: false }).can, '第一次没听 → 第二轮不可听（round1）');
  ok(can('auntie-2', { prevDone: false }).reason === 'round1', '理由码 = round1');

  const justDone = can('auntie-2', { prevDone: true, prevEndAt: 100 - 1, clock: 100 });
  ok(!justDone.can && justDone.reason === 'gap', '刚听完 1 s → 还在冷却（gap）', justDone.reason);
  ok(near(justDone.leftSec, gap - 1, 0.01), `剩余冷却 ${justDone.leftSec}s ≈ gap-1`);
  ok(!can('auntie-2', { prevDone: true, prevEndAt: 100 - gap + 0.01, clock: 100 }).can,
    '差 0.01 s 仍不可听');
  ok(can('auntie-2', { prevDone: true, prevEndAt: 100 - gap, clock: 100 }).can,
    `正好隔 ${gap}s → 可以听`);
  ok(can('auntie-2', { prevDone: true, prevEndAt: 100 - gap - 20, clock: 100 }).can,
    '隔了很久 → 可以听');
  // "第一次是在 S2 听的" ⇒ 早就过冷却，S3 一进来就能听第二轮
  ok(can('auntie-2', { prevDone: true, prevEndAt: 20, clock: 100 }).can,
    '第一次是在很早以前听的 → 第二轮不受限');
}

console.log('\n[4] S3 里还能补第一次');
{
  for (const id of ['auntie-1', 'pair-1', 'child-1']) {
    ok(can(id).can, `S3 里 ${id} 的第一次仍然可听`);
  }
  // 别人的第一次听完了，不影响自己的第一次
  ok(can('child-1', { done: { 'auntie-1': true, 'pair-1': true } }).can, '别人听过不影响自己');
}

console.log('\n[5] 黄袄+蓝袄：只在"讨论"那一段可触发');
{
  for (const segs of [
    { npc_blue_hoodie: 'phone', npc_yellow_jacket: 'gaze' },
    { npc_blue_hoodie: 'gaze', npc_yellow_jacket: 'idle' },
    { npc_blue_hoodie: 'phone', npc_yellow_jacket: 'phone' },
  ]) {
    const r = can('pair-1', { seg: segs });
    ok(!r.can && r.reason === 'seg', `段位 ${JSON.stringify(segs)} → 不可听（seg）`, r.reason);
    ok(Array.isArray(r.segMissing) && r.segMissing.length >= 1, '  └ 报出是谁不在讨论段');
  }
  ok(can('pair-1', { seg: { npc_blue_hoodie: 'gaze', npc_yellow_jacket: 'gaze' } }).can,
    '两个都在 gaze → 可听');
  ok(can('pair-1', { seg: {} }).can === false, '段位读不到（null）→ 保守当"不可听"');
  // 第二轮同样受段位约束
  const r2 = can('pair-2', { prevDone: true, prevEndAt: 0, seg: { npc_blue_hoodie: 'phone' } });
  ok(!r2.can && r2.reason === 'seg', '第二轮也要求讨论段');
  // 别的实体不受段位影响
  ok(can('auntie-1', { seg: {} }).can, '阿姨不看段位');
}

console.log('\n[6] 互斥与杂项');
{
  ok(!can('auntie-1', { listening: true }).can, '正在听时全部不可点（listening）');
  ok(can('auntie-1', { listening: true }).reason === 'listening', '理由码 = listening');
  ok(can('auntie-1', { done: { 'auntie-1': true } }).reason === 'done', '听过之后理由码 = done');
  ok(can('auntie-1', { busy: true }).reason === 'busy', '主角忙（吃面/相机）时理由码 = busy');
  ok(can('auntie-1', { stateIndex: 1, stateIds: STATE_IDS }).reason === 'stage',
    'S1（闸门没开）→ stage');
  const st = listenStatus(null, ctx());
  ok(!st.can && st.reason === 'stage', '空槽不炸');
  // 状态 id 拼错时也不能"永远开着"
  ok(!listenStatus({ id: 'x', minState: 's9' }, ctx()).can, 'minState 写了个不存在的 id → 不可听');
}

console.log('\n[7] listenTable：一次跑完整张表');
{
  const t = listenTable(slots, ctx({ stateIndex: 2 }));
  ok(t.length === slots.length, `一行一个槽（${t.length}）`);
  ok(t.filter((r) => r.can).map((r) => r.id).join(',') === 'auntie-1,pair-1,child-1',
    'S2 下只有三个第一次可听', t.filter((r) => r.can).map((r) => r.id).join(','));
  const t3 = listenTable(slots, ctx());
  ok(t3.every((r) => r.can === false || r.can === true), '每行都有 can 布尔');
  ok(t3.find((r) => r.id === 'auntie-2').reason === 'round1', '表里也带着原因码');
  // 全部听完之后一个都不剩
  const all = listenTable(slots, ctx({ done: Object.fromEntries(slots.map((s) => [s.id, true])) }));
  ok(all.every((r) => !r.can), '全听完 → 一个都不亮');
}

console.log('\n[8] 交互项登记：少了要能查出来、能补上（2026-11-21 的事故）');
{
  // 事故现场：child_01 的 bin 一次 404 → layout 留了个 pts=null 的占位
  // → 开机那次登记把它 continue 掉了 → 小孩的【聆 听】永远没有，界面也不提示。
  // 现在规则层要能把"没有交互项的槽"直接指出来，注册层要能事后补。
  const allIds = pendingListenPairs(slots, () => true);
  ok(allIds.length === 0, '全都登记过 → 没有待补的');

  const have = new Set(slots.filter((s) => s.id !== 'child-1').map((s) => listenItemId(s, s.npc, 1)));
  // 成组的槽 id 带 npc 后缀，单独算一遍
  for (const s of slots.filter((s) => Array.isArray(s.npc))) {
    for (const n of s.npc) have.add(listenItemId(s, n, s.npc.length));
  }
  const miss = pendingListenPairs(slots, (id) => have.has(id));
  ok(miss.length === 1 && miss[0].npcId === 'child_01',
    '少一具 → 正好报出它', JSON.stringify(miss.map((m) => m.itemId)));
  ok(miss[0].itemId === 'listen:child-1', 'id 和注册时同一套（单具不带后缀）', miss[0].itemId);

  // "晚一点才到"：同一份槽表再扫一次，这次它有了 → 就该被补登记
  have.add(miss[0].itemId);
  ok(pendingListenPairs(slots, (id) => have.has(id)).length === 0, '补上之后不再重复登记');

  // 成组的 id 方案：两具各一条，都带 :npcId
  const pair = slots.find((s) => Array.isArray(s.npc));
  ok(listenItemId(pair, pair.npc[0], pair.npc.length) === `listen:${pair.id}:${pair.npc[0]}`,
    '成组 → listen:<槽>:<npc>', listenItemId(pair, pair.npc[0], pair.npc.length));

  // 规则层：没有交互项时必须报 noitem，而不是"可听"（旧读数就是这么骗人的）
  const st = listenStatus(byId('child-1'), ctx({ noItem: { 'child-1': true } }));
  ok(!st.can && st.reason === 'noitem', '没有交互项 → noitem（不是 ok）', st.reason);
  ok(LISTEN_REASONS.noitem, '原因码表里有 noitem 的人话');
}

console.log(fails ? `\n✗ ${fails} 项没过\n` : '\n✓ 全部通过\n');
process.exit(fails ? 1 : 0);
