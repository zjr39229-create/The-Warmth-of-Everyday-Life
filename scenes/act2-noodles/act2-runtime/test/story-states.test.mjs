// 情节交互数据表（STORY）的自检 —— 纯 node，不依赖浏览器 / three / props 之外的任何东西。
// 跑法：node test/story-states.test.mjs
//
// 为什么要有这个文件：
//   数据表最大的风险不是写错一个数，而是**自相矛盾**（闸门引用不存在的物件、
//   状态顺序反了、电量收支对不上、聆听指向一具不存在的 NPC）。
//   这些在浏览器里都不会报错，只会"看起来没生效"。这里一次性钉死。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { STORY } from '../src/core/story-data.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');

let fails = 0;
const ok = (cond, msg) => {
  if (!cond) { fails++; console.log('  ✗', msg); } else console.log('  ✓', msg);
};
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

const S = STORY;

// --- 1. 状态机结构 ---
console.log('\n[1] 状态机');
{
  const st = S.states || [];
  ok(st.length === 4, `4 个状态（实际 ${st.length}）`);
  ok(st.map((x) => x.id).join(',') === 's0,s1,s2,s3', 'id 顺序 = s0,s1,s2,s3');
  ok(st.map((x) => x.bite).join(',') === '0,1,2,3', 'bite 顺序 = 0,1,2,3');
  for (const x of st) {
    ok(!!x.label, `${x.id} 有 label`);
    ok(!!x.look && !!x.dof && !!x.vig && !!x.audio, `${x.id} 四组参数齐全`);
    ok(Array.isArray(x.interactions), `${x.id} interactions 是数组`);
  }
  ok(S.advance.on === 'eat:free', '状态推进挂在 eat:free（镜头回正）');
  ok(S.advance.max === 3, '最大 3 口');
  ok(S.transition.startOn === 'bite:click', '过渡从点击【吃面】开始');
  ok(S.transition.endAfter.event === 'eat:free' && near(S.transition.endAfter.sec, 0.5),
    '过渡在 eat:free 之后 0.5 s 结束');
}

// --- 2. 状态参数是"逐级放开"的（不能出现后一态更受限） ---
console.log('\n[2] 逐级放开（单调性）');
{
  const st = S.states;
  for (let i = 1; i < st.length; i++) {
    const a = st[i - 1].look, b = st[i].look;
    ok(b.pitchMaxDeg >= a.pitchMaxDeg, `${st[i].id} 仰角上限不降（${a.pitchMaxDeg}→${b.pitchMaxDeg}）`);
    ok(b.sensScale >= a.sensScale - 1e-9, `${st[i].id} 灵敏度不降（${a.sensScale}→${b.sensScale}）`);
    ok(b.smoothTime <= a.smoothTime + 1e-9, `${st[i].id} 阻尼不增（${a.smoothTime}→${b.smoothTime}）`);
    ok(st[i].dof.maxCoc <= st[i - 1].dof.maxCoc, `${st[i].id} 虚化半径不增（${st[i - 1].dof.maxCoc}→${st[i].dof.maxCoc}）`);
    ok(st[i].audio.clarity >= st[i - 1].audio.clarity - 1e-9, `${st[i].id} 音频清晰度不降`);
    ok(st[i].vig.strength <= st[i - 1].vig.strength + 1e-9, `${st[i].id} 暗角强度不增`);
  }
  ok(S.states[0].vig.pulse.amp > 0, 's0 有暗角脉冲');
  ok(S.states.slice(1).every((x) => !(x.vig.pulse.amp > 0)), 's1 起暗角脉冲归零');
  ok(S.states[0].look.pitchMinDeg <= -48,
    's0 俯角够得着碗（碗在 −48°，s0 下限 ' + S.states[0].look.pitchMinDeg + '°）');
  ok(S.states[3].look.pitchMaxDeg >= 85, 's3 仰角恢复到默认上限');
}

// --- 3. 闸门 ---
console.log('\n[3] 闸门');
{
  const KNOWN_ITEMS = new Set(['bowl', 'saucer', 'tissue', 'listen', 'steam', 'powerbank', 'phone']);
  const KEYS = new Set(Object.keys(S.gateSchema || {}));
  const ids = new Set();
  for (const g of S.gates) {
    ok(!ids.has(g.id), `闸门 id 唯一：${g.id}`);
    ids.add(g.id);
    ok(KNOWN_ITEMS.has(g.item), `${g.id} 的 item 合法（${g.item}）`);
    ok(Array.isArray(g.when) && g.when.length > 0, `${g.id} 有 when 条件`);
    for (const c of g.when) {
      const k = Object.keys(c)[0];
      ok(KEYS.has(k), `${g.id} 的条件 ${k} 在 gateSchema 里`);
    }
  }
  const bowlGates = S.gates.filter((g) => g.item === 'bowl');
  ok(bowlGates.map((g) => g.bite).join(',') === '1,2,3', '三口面各有一道闸门');
  ok(bowlGates[0].when.some((c) => c.batteryAtLeast === 3), '第一口要电量 >= 3%');
  ok(bowlGates[0].when.some((c) => c.sinceEntrySec === 10), '第一口要入场 >= 10 s');
  ok(bowlGates[1].when.some((c) => c.sinceBiteEndSec === 15 && c.of === 1), '第二口 = 第一口结束后 15 s');
  ok(bowlGates[2].when.some((c) => c.sinceBiteEndSec === 20 && c.of === 2), '第三口 = 第二口结束后 20 s');
  ok(S.gates.some((g) => g.item === 'listen' && g.when.some((c) => c.stateAtLeast === 's2')),
    '聆听在 s2（吃完两口）解锁');
  ok(S.gates.some((g) => g.item === 'steam' && g.when.some((c) => near(c.steamAtLeast, S.steam.gazeAtLeast))),
    '凝视门槛与 steam.gazeAtLeast 一致');
  // 状态表里写的 interactions 必须被某一态真的允许（避免"解锁了但表里没有"）
  for (const g of S.gates) {
    if (g.item === 'powerbank') continue;
    const allowed = S.states.some((s) => s.interactions.includes(g.item));
    ok(allowed, `${g.item} 至少出现在一个状态的 interactions 里`);
  }
  ok(!S.states[0].interactions.includes('listen'), 's0 不能聆听');
  ok(S.states[2].interactions.includes('listen'), 's2 起可以聆听');
}

// --- 4. 电量收支 ---
console.log('\n[4] 电量（心力）');
{
  const B = S.battery;
  const c = B.charge;
  ok(near(c.ratePerSec * c.milestone80Sec, 80, 1e-9),
    `充电 ${c.ratePerSec} %/s × ${c.milestone80Sec} s = 80%（实算 ${(c.ratePerSec * c.milestone80Sec).toFixed(2)}%）`);
  ok(near(c.ratePerSec * 120, 30, 1e-9), `2 分钟充电 = ${(c.ratePerSec * 120).toFixed(2)}%`);
  ok(c.irreversible === true, '插上不可拔');
  ok(near(c.ratePerSec * 300, 75, 1e-9), '只充电 5 分钟 = 75%（能过 60% 转场线）');

  const bite = B.gains.bite.amount * S.advance.max;
  const saucer = B.gains.saucer.amount * 5;
  const listen = B.gains.listen.total;
  ok(near(bite, 12), `三口面 = ${bite}%`);
  ok(near(saucer, 0.5), `加料 5 次 = ${saucer}%`);
  ok(near(listen, 18), `聆听总盘子 = ${listen}%`);
  ok(B.gains.tissue.amount === 0, '纸巾不加电量');
  const total = bite + saucer + listen;
  ok(near(total, 30.5, 0.51), `交互总计 ≈ 30%（实算 ${total}%）`);

  // 曲线：at 递增、三通道不减
  const curve = B.curve;
  for (let i = 1; i < curve.length; i++) {
    ok(curve[i].at > curve[i - 1].at, `curve at 递增（${curve[i - 1].at}→${curve[i].at}）`);
    ok(curve[i].bright >= curve[i - 1].bright, `curve bright 不降（@${curve[i].at}）`);
    ok(curve[i].warmth >= curve[i - 1].warmth, `curve warmth 不降（@${curve[i].at}）`);
    ok(curve[i].lift >= curve[i - 1].lift, `curve lift 不降（@${curve[i].at}）`);
  }
  ok(curve[0].bright >= 0.6 && curve[0].bright <= 0.8, `起点亮度 ${curve[0].bright} 落在"暗但看得见"区间`);
  ok(curve.some((p) => p.at === B.transitionAt), `curve 里有转场阈值 ${B.transitionAt}% 的锚点`);
  ok(B.bitePulse.gain > 1 && B.bitePulse.gain < 1.3, `吃面脉冲 ×${B.bitePulse.gain}（该是"轻轻一亮"）`);
  ok(B.transitionAt === 60, '转场阈值 60%');
  ok(B.start === 0, '第二幕从 0% 起（第一幕手机已耗尽）');
}

// --- 5. 聆听 ---
console.log('\n[5] 聆听');
{
  const L = S.listen;
  ok(L.slots.length === 5, `5 个聆听槽（实际 ${L.slots.length}）`);
  const per = S.battery.gains.listen.total / L.slots.length;
  ok(near(per, 3.6, 1e-9), `每槽电量 = 18 / ${L.slots.length} = ${per.toFixed(2)}%`);
  ok(new Set(L.slots.map((s) => s.id)).size === L.slots.length, '槽 id 唯一');
  ok(L.camera.inputLocked === true, '聆听时锁输入');
  ok(L.camera.lockGain > 1, '聆听时虚化加重');
  ok(L.subtitle === false, '暂时不做字幕');

  // 槽指向的 NPC 必须在 props.json 里、且是蒙皮 NPC
  const props = JSON.parse(readFileSync(resolve(ROOT, 'props.json'), 'utf8'));
  const rigIds = new Set([
    ...(props.props || []).filter((p) => p.rig).map((p) => p.id),
    ...(props.pending || []).filter((p) => p.rig).map((p) => p.id),
  ]);
  for (const s of L.slots) {
    ok(rigIds.has(s.npc), `槽 ${s.id} 的 npc「${s.npc}」存在且是蒙皮 NPC`);
    ok(/\.ogg$/.test(s.audio || ''), `槽 ${s.id} 指到 .ogg`);
  }
  // 老板有两轮
  const boss = L.slots.filter((s) => s.npc === 'npc_boss').length;
  ok(boss === 2, `老板有 2 轮（实际 ${boss}）`);
}

// --- 6. 蒸汽 / 凝视 ---
console.log('\n[6] 蒸汽');
{
  const V = S.steam;
  ok(V.steps.length === 2, '两条抬档（第 1、2 口）');
  ok(V.steps[0].afterBite === 1 && near(V.steps[0].to, 0.10), '第一口后 10%');
  ok(V.steps[1].afterBite === 2 && near(V.steps[1].to, 0.30), '第二口后 30%');
  ok(near(V.afterLastBite.from, V.steps[1].to), '第三口从 30% 起');
  ok(near(V.afterLastBite.to, 1.0), '第三口后到 100%');
  ok(V.afterLastBite.sec >= 5, `过渡够慢（${V.afterLastBite.sec} s）`);
  ok(V.gazeAtLeast < 1 && V.gazeAtLeast >= 0.9, '凝视门槛接近满（不至于 99% 卡住）');
}

// --- 7. 音频清晰度与既有 4 条 bed 对齐 ---
console.log('\n[7] 音频清晰度对齐');
{
  // audio.json 的 4 条 bed 的 from 阈值：0 / 0.33 / 0.67 / 1.0
  const audio = JSON.parse(readFileSync(resolve(ROOT, 'audio.json'), 'utf8'));
  const froms = (audio.beds || []).map((b) => b.from ?? 0).sort((a, b) => a - b);
  const clar = S.states.map((s) => s.audio.clarity);
  ok(froms.length === clar.length, `bed 数(${froms.length}) = 状态数(${clar.length})`);
  for (let i = 0; i < clar.length; i++) {
    ok(clar[i] >= froms[i] - 1e-9,
      `s${i} clarity ${clar[i]} 能点亮第 ${i + 1} 条 bed（from ${froms[i]}）`);
  }
}

console.log(fails === 0 ? '\n全部通过 ✅\n' : `\n${fails} 项失败 ❌\n`);
process.exit(fails === 0 ? 0 : 1);
