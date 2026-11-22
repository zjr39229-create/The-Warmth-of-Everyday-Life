#!/usr/bin/env node
// 第二幕 · 一键验收
//
//   node test/accept-act2.mjs               全跑（默认）：剧情台 + 8 个既有自检
//   node test/accept-act2.mjs --quick       只跑剧情台（改完代码想知道坏没坏）
//   node test/accept-act2.mjs --browser     再加一段真浏览器（四态出图 / 聆听 / 转场解锁）
//   node test/accept-act2.mjs --only=browser  只跑某一段（浏览器那段出问题时不重跑前五段）
//   node test/accept-act2.mjs --json        机器可读输出（CI / 外壳集成用）
//   node test/accept-act2.mjs --events-md [--write-doc]
//                                           把事件契约渲染成 markdown（--write-doc 写回 docs/EVENTS.md）
//
// 它回答的是导演那两个问题：**四个状态各自对不对**、**聆听和凝视到底能不能走到**。
// 前五段用 test/_story-harness.mjs 把真 StoryLayer + 真 Interactables（含时间锁）接在
// 假场景上跑完整一幕，不启动浏览器；第六段（--browser）再开一次 Chrome 出图确认观感。
//
// 加一段检查 = 在 SECTIONS 里加一行（每段自己带标题和断言），不用动主流程。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { makeHarness } from './_story-harness.mjs';
import { STORY } from '../src/core/story-data.js';
import {
  EVENTS, EVENT_CONTRACT, contractTable, cueTable, missingKeys, resetEventStats, setEventStrict,
} from '../src/core/bus.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SRC = path.join(ROOT, 'src');
const ARGV = process.argv.slice(2);
const FLAGS = new Set(ARGV.filter((a) => a.startsWith('--')));
const ONLY = (ARGV.find((a) => a.startsWith('--only=')) || '').slice(7);
const JSON_OUT = FLAGS.has('--json');
const DEG = Math.PI / 180;

// ---------------------------------------------------------------- 断言收集
function bag(title, id) {
  const rows = [];
  const t = {
    id, title, rows,
    ok(cond, msg, detail = '') {
      rows.push({ ok: !!cond, msg, detail: cond ? '' : String(detail) });
      return !!cond;
    },
    near(a, b, eps, msg) {
      const good = Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= eps;
      return t.ok(good, msg, `实际 ${a} / 期望 ${b} ±${eps}`);
    },
    /** 区间断言（"在 3.4~4.0 之间"这类） */
    between(v, lo, hi, msg) {
      const good = Number.isFinite(v) && v >= lo && v <= hi;
      return t.ok(good, msg, `实际 ${v} / 期望 ${lo}~${hi}`);
    },
    get failed() { return rows.filter((r) => !r.ok); },
  };
  return t;
}

// ---------------------------------------------------------------- 1. 事件契约
/** 把契约表渲染成 markdown（docs/EVENTS.md 的那张表就是这么来的，别手抄） */
function eventsMarkdown() {
  const rows = contractTable();
  // markdown 表格里管道符要转义（说明文字里会写 'a | b'）
  const esc = (s) => String(s).replace(/\|/g, '\\|');
  const line = (r) => `| \`${r.event}\` | ${r.keys.length ? r.keys.map((k) => '`' + k + '`').join(', ') : '—'}`
    + ` | ${r.scope === 'out' ? '对外' : '内部'} | ${r.cue ? '`' + r.cue + '`' : '—'}${r.once ? ' ·一次' : ''} | ${esc(r.doc)} |`;
  const head = '| 事件 | 载荷字段 | 范围 | 音效 | 说明 |\n|---|---|---|---|---|';
  const out = rows.filter((r) => r.scope === 'out');
  const inner = rows.filter((r) => r.scope !== 'out');
  return ['### 对外契约（外壳 / 音频 / 第三幕可以订阅）', head, ...out.map(line), '',
    '### 场景内部节拍（scope: in —— 不是对外承诺，但音频也可以挂）', head, ...inner.map(line)].join('\n');
}

function secContract() {
  const t = bag('事件契约（表 / 载荷 / 音频接线）', 'contract');
  const table = contractTable();

  t.ok(table.length >= 20, `契约里登记了 ${table.length} 条事件`);
  for (const row of table) {
    t.ok(Array.isArray(row.keys), `${row.event} 的 keys 是数组`);
    t.ok(row.scope === 'out' || row.scope === 'in', `${row.event} 的 scope 合法（${row.scope}）`);
    t.ok(!!row.doc && row.doc.length > 8, `${row.event} 有一句人话说明`);
  }
  // EVENTS 常量是子集，不能出现"常量里有、契约里没有"
  for (const [k, v] of Object.entries(EVENTS)) {
    t.ok(!!EVENT_CONTRACT[v], `EVENTS.${k} = ${v} 在契约里`);
  }
  // 契约里挂的 cue，audio.json 必须真有这个名字（否则永远哑着，还不报错）
  const audioJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'audio.json'), 'utf8'));
  const cues = audioJson.cues || {};
  const cueRows = cueTable();
  t.ok(cueRows.length >= 8, `契约里挂了 ${cueRows.length} 个音效`);
  for (const { event, cue } of cueRows) {
    t.ok(!!cues[cue], `«${event}» → 音效 ${cue} 已在 audio.json 登记`);
  }
  // 标了 pending 的条目：文件真不存在才算"待补"；文件到位了却还挂着 pending 就是忘了删
  for (const [name, list] of Object.entries(cues)) {
    for (const c of list) {
      if (!c.pending) continue;
      const abs = path.join(ROOT, c.src);
      t.ok(!fs.existsSync(abs), `待补音效 ${name}：文件还没到（${c.src}）`,
        '文件已存在 —— 把 audio.json 里的 pending 删掉就能响');
    }
  }
  // 每条 cue 的 src 不许重名（复制粘贴时最容易犯）
  const srcs = Object.values(cues).flat().map((c) => c.src);
  t.ok(new Set(srcs).size === srcs.length, `音效文件路径不重复（${srcs.length} 条）`);

  // —— 漂移守卫：源码里出现的事件名字面量 / EVENTS.X，必须都在契约里 ——
  const literal = /\b(?:emit|_emit|on)\s*\(\s*'([a-zA-Z][\w:.\-]*)'/g;
  const viaConst = /\b(?:emit|_emit|on)\s*\(\s*EVENTS\.([A-Z_]+)/g;
  const offenders = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!p.endsWith('.js')) continue;
      const s = fs.readFileSync(p, 'utf8');
      const rel = path.relative(ROOT, p).replace(/\\/g, '/');
      for (const m of s.matchAll(literal)) {
        // bus.js 自己的契约表 / 文档字符串不算"发事件"
        if (rel.endsWith('src/core/bus.js')) continue;
        if (!EVENT_CONTRACT[m[1]]) offenders.push(`${rel}: '${m[1]}'`);
      }
      for (const m of s.matchAll(viaConst)) {
        if (!(m[1] in EVENTS)) offenders.push(`${rel}: EVENTS.${m[1]} 不存在`);
        else if (!EVENT_CONTRACT[EVENTS[m[1]]]) offenders.push(`${rel}: EVENTS.${m[1]} 不在契约里`);
      }
    }
  };
  walk(SRC);
  t.ok(offenders.length === 0, '源码里发/收的事件名全部在契约里（没有漂移）', offenders.join('\n'));

  // 缺字段校验本身要能用（否则"严格模式"是摆设）
  t.ok(missingKeys('battery:change', { battery: 1 }).length === 4, 'missingKeys 能抓出缺失字段（5 个键只给了 1 个）');
  t.ok(missingKeys('nope', {}) === null, 'missingKeys 对未知事件返回 null（不炸）');
  return t;
}

// ---------------------------------------------------------------- 2. 四态
function secStates() {
  const t = bag('四态（s0→s1→s2→s3：状态机 / 参数下发 / 事件）', 'states');
  const H = makeHarness();
  try {
    const S = STORY.states;
    t.ok(S.length === 4, `数据表里有 4 个状态（${S.map((s) => s.id).join(' ')}）`);

    H.run(1);
    t.ok(H.info().state === 's0', '开局在 s0');
    t.ok(H.count('state:enter') === 1, '开局只喊一次 state:enter');
    const first = H.last('state:enter');
    t.ok(first.reason === 'start' && first.prev === null, '首条 state:enter 的 reason=start、prev=null');
    t.ok(missingKeys('state:enter', first).length === 0, 'state:enter 载荷字段齐全', JSON.stringify(first));

    // 每个状态停留后，CONFIG.look / dof 应该等于该状态表里的值
    H.chargeOn();
    const seen = ['s0'];
    for (let i = 1; i < S.length; i++) {
      // 闸门现在是"电量到线"（2026-11-22：1% / 10% / 40%），40% 那道要等一会儿 → 模拟时间给足
      H.until(() => H.info().gates.bowl, 200);
      H.aim('bowl');
      t.ok(H.activate('bowl'), `第 ${i} 口：碗可以点`);
      H.run(5.0 + 1.6);           // 一口 4.9 s（音效窗口推出来的）+ 参数渐变尾巴 0.5 s
      const info = H.info();
      seen.push(info.state);
      t.ok(info.state === S[i].id, `第 ${i} 口后进入 ${S[i].id}（实际 ${info.state}）`);
      t.ok(info.bites === i, `第 ${i} 口后 bites=${i}`);
      // 参数真的写进 CONFIG 了吗（不是"数据表改了但没生效"）
      t.near(H.config.look.pitchUp, S[i].look.upDeg * DEG, 1e-6, `${S[i].id} 的抬头半径已下发`);
      t.near(H.config.dof.maxCoc, S[i].dof.maxCoc, 1e-6, `${S[i].id} 的虚化上限已下发`);
      t.near(H.info().vig.from, S[i].vig.strength.from, 1e-6, `${S[i].id} 的暗角底数已下发`);
      // 后段不该还有脉冲（S0 才有"一会糊一会清楚"）
      if (i >= 1) t.ok(!(info.dof.pulse && info.dof.pulse.amp > 0), `${S[i].id} 没有景深脉冲`);
    }
    t.ok(seen.join(',') === 's0,s1,s2,s3', `状态顺序 ${seen.join(' → ')}`);

    // 事件序列：一条 start + 三条 advance，下标严格递增
    const enters = H.events.filter((e) => e.name === 'state:enter').map((e) => e.payload);
    t.ok(enters.length === 4, `state:enter 一共 4 条（实际 ${enters.length}）`);
    t.ok(enters.map((p) => p.state).join(',') === 's0,s1,s2,s3', '事件里的状态顺序正确');
    t.ok(enters.every((p, i) => p.index === i), '事件里的 index 与顺序一致');
    t.ok(enters.slice(1).every((p) => p.reason === 'advance'), '推进时 reason=advance');
    t.ok(enters.every((p) => missingKeys('state:enter', p).length === 0), '每条 state:enter 载荷齐全');

    // 景深 / 暗角确实被推到渲染层了（postCalls 是真 Stage 里的调用点）
    t.ok(H.postCalls.some((c) => c[0] === 'dof'), '景深参数已下发到 post');
    t.ok(H.postCalls.some((c) => c[0] === 'vig'), '暗角参数已下发到 post');
    t.ok(H.audioCalls.length >= 1, `音频清晰度换过档（${H.audioCalls.join(' → ')}）`);
  } finally { H.dispose(); }
  return t;
}

// ---------------------------------------------------------------- 3. 聆听
async function secListen() {
  const t = bag('聆听（轮次 / 动作段 / 冷却 / 电量）', 'listen');
  const H = makeHarness();
  try {
    H.run(1); H.chargeOn(); H.run(12);
    // 两口 → s2（闸门看电量：1% / 10%，不需要等很久）
    for (let i = 0; i < 2; i++) {
      H.until(() => H.info().gates.bowl, 60);
      H.bite();
    }
    H.run(1);
    t.ok(H.info().state === 's2', `两口后到 s2（实际 ${H.info().state}）`);

    const rows = () => Object.fromEntries(H.listenInfo().rows.map((r) => [r.id, r]));
    let R = rows();
    t.ok(R['auntie-1'].can && R['child-1'].can, 's2：阿姨第 1 段 / 小孩可以听');
    t.ok(!R['auntie-2'].can && R['auntie-2'].reason === 'stage', 's2：阿姨第 2 段要等 S3（先被"状态"挡住）');
    t.ok(!R['pair-1'].can && R['pair-1'].reason === 'seg', 's2：那一组不在讨论段时点不了');

    H.setSeg('npc_blue_hoodie', 'gaze');
    H.setSeg('npc_yellow_jacket', 'gaze');
    H.run(0.1);
    t.ok(rows()['pair-1'].can, '到了 gaze 段，"他们"就可以听了');

    // 听一次：电量份额 = 总盘子 / 槽数（扣掉同时进行的充电）
    const share = STORY.battery.gains.listen.total / STORY.listen.slots.length;
    const t0 = H.story.clock;
    const b0 = H.story.battery;
    const r1 = H.listen('listen:auntie-1');
    const elapsed = H.story.clock - t0;
    const gainNoCharge = (H.story.battery - b0) - (STORY.battery.charge.ratePerSec * elapsed);
    t.ok(r1.ok && r1.slot === 'auntie-1', `阿姨第 1 段听完了（${JSON.stringify(r1)}）`);
    t.between(gainNoCharge, share * 0.6, share + 0.4, `这一槽给了约 ${share.toFixed(1)}%（扣掉充电 ${gainNoCharge.toFixed(2)}%）`);
    t.ok(H.count('listen:start') === 1 && H.count('listen:end') === 1, 'listen:start / listen:end 各一条');
    t.ok(H.last('listen:start').slot === 'auntie-1', 'listen:start 带上了槽 id');
    t.ok(H.listenInfo().done.includes('auntie-1'), '听完的槽进了 done');
    t.ok(!rows()['auntie-1'].can && rows()['auntie-1'].reason === 'done', '同一个槽不会重复放');

    // 第 2 段：先被状态挡，再被冷却挡，等够了才放
    const r2 = H.listen('listen:auntie-2');
    t.ok(!r2.ok, '第 2 段不能在第 1 段之后马上听', r2.why);
    // 第三口的闸门现在看电量（40%），等它开再咬
    H.until(() => H.info().gates.bowl, 200);
    H.bite();
    H.run(1);
    t.ok(H.info().state === 's3', `三口后到 s3（实际 ${H.info().state}）`);
    R = rows();
    // 2026-11-22：三口改成"看电量"之后，等 40% 的时间远长于 10 s 冷却，
    // 所以到 s3 时冷却通常已经自然走完 —— 这里验的是"规则对"，不是"一定还在冷却"。
    const a2 = R['auntie-2'];
    const endAt1 = H.info().listen.endAt['auntie-1'] ?? 0;
    const sinceRound1 = H.story.clock - endAt1;
    t.ok(a2.can || a2.reason === 'gap', `s3：第 2 段放开（${a2.reason}）`);
    if (!a2.can) {
      t.between(a2.leftSec, 0.1, STORY.listen.slots[1].gapSec, '冷却剩余秒数可读');
    } else {
      t.ok(sinceRound1 >= STORY.listen.slots[1].gapSec,
        `冷却（${STORY.listen.slots[1].gapSec} s）已自然走完 ${sinceRound1.toFixed(1)} s —— 电量闸门比它慢`);
    }
    H.run(11);
    t.ok(rows()['auntie-2'].can, '隔够 10 s 后第 2 段放开');
    // 剩下的都听完（成组的那两槽 id 带 npc 后缀）
    const rest = ['listen:auntie-2', 'listen:child-1', 'listen:pair-1:npc_yellow_jacket', 'listen:pair-2:npc_blue_hoodie'];
    for (const id of rest) { H.run(11); t.ok(H.listen(id).ok, `听完 ${id}`); }
    const info = H.info();
    t.ok(info.listenDone.length === STORY.listen.slots.length, `5 个槽全听完（${info.listenDone.length}）`);
    t.ok(H.count('listen:all') === 1, 'listen:all 只发一次');
    t.ok(!H.listenInfo().rows.some((r) => r.can), '全听完后不再有任何【聆听】可点');
  } finally { H.dispose(); }

  const delayed = makeHarness({ startState: 2 });
  try {
    let finishLoading, endChild;
    delayed.audio.playWindow = ({ src, onEnded }) => {
      if (src.includes('auntie')) {
        return new Promise((resolve) => { finishLoading = () => resolve({ onEnded }); });
      }
      endChild = onEnded;
      return Promise.resolve({ onEnded });
    };
    delayed.audio.stopWindow = ({ onEnded }) => queueMicrotask(onEnded);
    delayed.run(0.1).activate('listen:auntie-1');
    t.ok(!!finishLoading && delayed.until(() => !delayed.story.listen, 15), '旧录音加载超时后能结束静默占位');

    const before = delayed.story.battery;
    delayed.run(0.1).activate('listen:child-1');
    finishLoading?.();
    await new Promise(setImmediate);
    delayed.run(0.2);
    t.ok(!!endChild && delayed.story.listen?.slot.id === 'child-1' && delayed.state.busy,
      '停止迟到的旧音频不会截断正在播放的新段');
    endChild?.();
    delayed.until(() => !delayed.story.listen, 5);
    const share = STORY.battery.gains.listen.total / STORY.listen.slots.length;
    t.near(delayed.story.battery - before, share, 1e-6, '录音提前结束只结算一次心力');
  } finally { delayed.dispose(); }

  const preview = makeHarness({ listenOnly: true });
  try {
    preview.run(0.1);
    t.ok(preview.listen('listen:auntie-1').ok, '仅聆听模式可以播放');
    t.ok(preview.listen('listen:auntie-1').ok, '仅聆听模式可以重听同一段');
    t.near(preview.story.battery, 0, 1e-6, '仅聆听模式不结算心力');
  } finally { preview.dispose(); }
  return t;
}

// ---------------------------------------------------------------- 4. 转场解锁（拿起手机）
function secTransition() {
  const t = bag('转场解锁（电量 ≥60% → 【拿起手机】）', 'transition');
  const H = makeHarness();
  try {
    const T = STORY.actTransition;
    const gate = STORY.gates.find((g) => g.id === 'transition');
    t.ok(!!gate, '数据表里有 transition 闸门');
    const threshold = gate.when.find((c) => 'batteryAtLeast' in c)?.batteryAtLeast;
    t.ok(Number.isFinite(threshold), '转场闸门有电量门槛');
    // 2026-11-22 导演定：解锁只看电量，蒸汽不再参与判定
    t.ok(!gate.when.some((c) => 'steamAtLeast' in c), '解锁条件里没有蒸汽（它只是画面表现）');

    H.run(1); H.chargeOn(); H.run(12);
    // 闸门现在是"电量到线"（10% / 40%），不是"等几秒" —— 给足模拟时间
    for (let i = 0; i < 3; i++) { H.until(() => H.info().gates.bowl, 200); H.bite(); }
    H.run(1);
    t.ok(H.info().state === 's3', '三口吃完到 s3');
    t.ok(!H.info().transitionUnlocked, '电量没到 60% 时不解锁');

    // 蒸汽照旧升满（现在只是画面，不再卡解锁）
    t.ok(H.until(() => H.count('steam:full') === 1, 30), 'steam:full 发了一次');
    t.ok(H.info().steam >= 0.98, `蒸汽到满（${H.info().steam.toFixed(2)}）`);
    t.ok(!H.info().transitionUnlocked, '蒸汽满了但电量还没到 60%：仍然不解锁');

    // 一直跑到解锁，并盯住"解锁那一刻"的电量
    const beforeUnlock = H.info();
    const ok = H.until(() => H.info().transitionUnlocked, 400);
    t.ok(ok, `等到了 transition:unlock（${(H.nowMs / 1000).toFixed(0)} s）`);
    const ev = H.last('transition:unlock');
    t.ok(H.count('transition:unlock') === 1, '只发一次');
    t.ok(missingKeys('transition:unlock', ev).length === 0, '载荷字段齐全', JSON.stringify(ev));
    t.ok(ev.battery >= threshold, `解锁时电量 ${ev.battery}% ≥ ${threshold}%`);
    t.ok(ev.steam >= 0, `解锁时蒸汽 ${ev.steam}（读数照带，但不再是门槛）`);
    t.ok(ev.impl === T.impl && ev.interactId === T.interactId, `载荷里的实现来自数据表（${ev.impl} / ${ev.interactId}）`);
    t.ok(ev.label === T.label, `载荷里的提示文案来自数据表（${ev.label}）`);
    t.ok(ev.onTrigger === T.onTrigger, `载荷里的触发去处来自数据表（${ev.onTrigger}）`);
    // 解锁后那件东西必须真的能点（解锁 ≠ 能点 是两件事，这里一起验）
    t.ok(H.interact.get('phone').enabled, '【拿起手机】这一项此刻是可点的');
    // 旧版的【凝视】在情节层里必须一直是灭的（否则玩家会看到两个出口）
    t.ok(!H.interact.get('steam').enabled, '【凝视】在情节层里始终不可点（它是旧版专属）');
    // 不会再发第二次
    const n = H.count('transition:unlock');
    H.run(5);
    t.ok(H.count('transition:unlock') === n, '再跑 5 s 不会重复发');
    t.ok(beforeUnlock.battery < ev.battery, '解锁前电量确实还没到线');
  } finally { H.dispose(); }
  return t;
}

// ---------------------------------------------------------------- 5. 时间锁 + 电量事件
function secLockAndBattery() {
  const t = bag('时间锁 + 电量事件（battery:change / 严格模式零警告）', 'lock');
  const H = makeHarness();
  const warns = [];
  const realWarn = console.warn;
  console.warn = (...a) => { warns.push(a.join(' ')); };
  setEventStrict(true);
  try {
    H.run(1); H.chargeOn(); H.run(12);
    H.until(() => H.info().gates.bowl, 40);
    H.bite();
    H.run(1);

    // —— 时间锁：连着点两下 ——
    t.ok(H.info().gates.saucer, '加料这一项已解锁');
    H.aim('saucer');
    const first = H.activate('saucer');
    const second = H.activate('saucer');
    t.ok(first, '第一下点得动');
    t.ok(!second, '紧接着第二下被时间锁挡住');
    const lock = H.interact.lockInfo();
    t.ok(lock.blocked === 1, `挡掉次数记到了（${lock.blocked}）`);
    t.near(lock.leftMs, 900, 30, '剩余冷却约 900 ms');
    t.ok(lock.cooling.includes('saucer'), '冷却名单里有这一件');
    H.run(0.1);
    t.ok(H.focus === null, '锁住的期间连焦点都不给（白框/提示一起消失）');
    t.ok(H.last('interact:lock') && H.last('interact:lock').leftMs > 0, 'interact:lock 带上了剩余毫秒');
    H.run(1.7);
    t.ok(!H.interact.lockInfo().locked, '1.7 s 后解锁');
    t.ok(H.activate('saucer'), '解锁后又能点了');
    t.ok(!H.activate('saucer'), '但同一件仍在单体冷却里（perItem 1.6 s）');

    // —— 电量事件 ——
    H.run(3);
    const batt = H.events.filter((e) => e.name === 'battery:change').map((e) => e.payload);
    t.ok(batt.length >= 5, `battery:change 发了 ${batt.length} 条`);
    t.ok(batt.every((p) => missingKeys('battery:change', p).length === 0), '载荷字段齐全');
    let mono = true, stepOk = true;
    for (let i = 1; i < batt.length; i++) {
      if (!(batt[i].battery > batt[i - 1].battery)) mono = false;
      if (Math.floor(batt[i].battery) - Math.floor(batt[i - 1].battery) > 4) stepOk = false;
    }
    t.ok(mono, '电量序列单调上升');
    t.ok(stepOk, '相邻两条最多跨 4%（吃一口的量），没有跳变');
    t.ok(batt.every((p) => p.delta > 0), '每条 delta 都是正的');
    t.ok(batt.every((p) => ['charge', 'bite', 'saucer', 'listen'].includes(p.reason)), 'reason 都在允许集合里');
    t.ok(batt.some((p) => p.reason === 'bite'), '吃面那一口被标成了 reason=bite');
    t.ok(batt.every((p) => Array.isArray(p.causes) && p.causes.length > 0), 'causes 记录了同批的多个来源');
    const ones = batt.filter((p) => Math.floor(p.battery) - Math.floor(p.prev) === 1).length;
    t.ok(ones >= batt.length - 2, `绝大多数是"跨 1%"的（${ones}/${batt.length}）`);

    // —— 严格模式：整段跑下来一条契约警告都不该有 ——
    const contractWarns = warns.filter((w) => w.includes('[event:strict]'));
    t.ok(contractWarns.length === 0, `严格模式下没有契约警告（${warns.length} 条其它警告）`, contractWarns.join('\n'));
  } finally {
    console.warn = realWarn;
    setEventStrict(false);
    resetEventStats();
    H.dispose();
  }
  return t;
}

// ---------------------------------------------------------------- 6. 既有自检
function secSuites() {
  const t = bag('既有自检（test/*.test.mjs）', 'suites');
  const files = fs.readdirSync(HERE).filter((f) => f.endsWith('.test.mjs')).sort();
  t.ok(files.length >= 8, `找到 ${files.length} 个自检脚本`);
  for (const f of files) {
    const r = spawnSync(process.execPath, [path.join(HERE, f)], { encoding: 'utf8', timeout: 120000 });
    const tail = `${r.stdout || ''}${r.stderr || ''}`.trim().split('\n').slice(-4).join(' / ');
    t.ok(r.status === 0, f, tail);
  }
  return t;
}

// ---------------------------------------------------------------- 7. 真浏览器
async function secBrowser() {
  const t = bag('真浏览器（四态出图 / 聆听 / 转场解锁）', 'browser');
  const shots = path.join(ROOT, '.tmp', 'accept');
  fs.mkdirSync(shots, { recursive: true });
  let serve = null, browser = null;
  try {
    const { chromium } = await import('./_playwright.mjs');
    const { serveStatic } = await import('./_serve.mjs');
    // 根目录取到 scenes/ 的上一级，和 python tools/dev_serve.py 一致
    serve = await serveStatic(path.resolve(ROOT, '../../..'));
    const url = `${serve.url}scenes/act2-noodles/act2-runtime/index.html`;
    const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
    browser = await chromium.launch({
      executablePath: CHROME,
      args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
    });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    // ⚠ playwright 的签名是 waitForFunction(fn, arg, options)：options 在**第三**个参数。
    //   写成第二个会被当成 arg，超时悄悄退回默认 30 s（这台机器载入 40 MB 点云偶尔要 40 s+）。
    page.setDefaultTimeout(180000);
    const errors = [];
    const strictWarns = [];      // ?events=strict 的契约警告（main.js 那侧的 emit 只有浏览器能验）
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      const s = m.text();
      if (s.includes('[event:strict]')) { strictWarns.push(s); return; }
      if (m.type() !== 'error') return;
      if (/audio|404|Failed to load resource|ogg/i.test(s)) return;   // 音频没到位不算失败
      errors.push(s);
    });
    // 外壳那条缝：页面脚本跑起来之前就挂上监听，验证 'act2-event' 真被转发出来
    await page.addInitScript(() => {
      window.__act2Forwarded = [];
      addEventListener('act2-event', (e) => {
        if (e && e.detail && e.detail.type) window.__act2Forwarded.push(e.detail.type);
      });
    });
    const boot = async (q) => {
      await page.goto(`${url}?${q}`, { waitUntil: 'load', timeout: 180000 });
      try {
        await page.waitForFunction(
          () => !!window.__stats && document.getElementById('load')?.style.display === 'none',
          null, { timeout: 180000 });
      } catch (e) {
        // 载入失败时 #load 那层会写着原因（main.js 的 boot 兜底），把它带进报告
        const why = await page.evaluate(() => {
          const el = document.getElementById('load');
          return el ? `${el.textContent}`.slice(0, 300) : '(没有 #load 元素)';
        }).catch(() => '(读不到页面)');
        throw new Error(`页面没起来（${q}）：${why}`);
      }
      // 跑几帧，让 story.apply 落定
      await page.evaluate(() => new Promise((r) => {
        let n = 0; const f = () => (++n >= 8 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f);
      }));
    };

    // —— 四态：每态一张图 + 读回参数（顺带打开 ?events=strict 验 main.js 那侧的 emit）——
    for (let i = 0; i < STORY.states.length; i++) {
      if (!JSON_OUT) console.log(`      载入 state ${i}…`);
      await boot(`story=1&storyState=${i}&battery=30&noIntro=1&hud=0&events=strict`);
      const got = await page.evaluate(() => {
        const A = window.__act2;
        const i2 = A.story.info();
        return {
          state: i2.state, battery: i2.battery, bright: A.channels.bright,
          rows: A.story.listenInfo().rows.length,
          enters: (A.events.counts()['state:enter'] || 0),
          table: A.events.table().length,
          fwd: window.__act2Forwarded.slice(),
        };
      });
      t.ok(got.state === STORY.states[i].id, `浏览器里 ?storyState=${i} → ${got.state}`);
      t.near(got.battery, 30, 1.5, `电量读回 ~30%（${got.battery}）`);
      t.near(got.bright, 0.700 + (0.310 / 70) * 30, 0.03, `${got.state} 的亮度按电量映射（${got.bright.toFixed(3)}）`);
      t.ok(got.rows === STORY.listen.slots.length, `聆听 ${got.rows} 个槽都在`);
      t.ok(got.enters >= 1, 'state:enter 真的发了');
      t.ok(got.table >= 20, `__act2.events.table() 有 ${got.table} 条`);
      // 外壳那条缝：window 上要有 'act2-event' 转发（外壳按 'act2-focus' 同一套路订阅）
      t.ok(got.fwd.includes('state:enter'), `window 收到 act2-event/state:enter（${got.fwd.join(',') || '空'}）`);
      if (i === 0) t.ok(got.fwd.includes('ready'), 'window 收到 act2-event/ready');
      await page.screenshot({ path: path.join(shots, `state-${i}-${STORY.states[i].id}.png`) });
    }

    // —— 聆听 + 转场解锁（s3，够电）——
    if (!JSON_OUT) console.log('      载入聆听 / 转场…');
    await boot('story=1&storyState=3&battery=61&noIntro=1&hud=0');
    const lis = await page.evaluate(() => {
      const A = window.__act2;
      const before = A.story.info().battery;
      const ok = A.interact.activateById('listen:child-1');
      const started = A.story.info().listening;
      return { ok, started, before };
    });
    t.ok(lis.ok && lis.started === 'child-1', `真浏览器里点【聆听】能起来（${JSON.stringify(lis)}）`);
    // 等真的听完（不是固定等几秒）：现在 child-1 有真人声（整段 7.0 s），
    // 一次聆听 = 拉近 1.2 + 窗口 7.0 + 拉回 1.4 ≈ 9.6 s，固定 5.2 s 会误判成"没听完"。
    const after = await page.evaluate(() => new Promise((r) => {
      const t0 = performance.now();
      const iv = setInterval(() => {
        const i2 = window.__act2.story.info();
        if (!i2.listening || performance.now() - t0 > 25000) {
          clearInterval(iv);
          r({ done: i2.listenDone, listening: i2.listening, battery: i2.battery, waited: performance.now() - t0 });
        }
      }, 200);
    }));
    t.ok(after.done.includes('child-1'), `听完这一槽算听过（真播 ${(after.waited / 1000).toFixed(1)} s，原声 7.0 s）`);
    t.ok(after.battery > lis.before + 2, `听完涨了电（${lis.before.toFixed(1)} → ${after.battery.toFixed(1)}）`);
    await page.screenshot({ path: path.join(shots, 'listen.png') });

    // 转场：2026-11-22 起解锁**只看电量**（这一页进来就是 61%），所以应该已经解锁
    const unlocked = await page.waitForFunction(
      () => window.__act2.story.info().transitionUnlocked, null, { timeout: 30000 })
      .then(() => true).catch(() => false);
    t.ok(unlocked, '电量够（61%）→ transition:unlock');
    const evUn = await page.evaluate(() => ({
      n: window.__act2.events.counts()['transition:unlock'] || 0,
      p: window.__act2.story.info(),
    }));
    t.ok(evUn.n === 1, `浏览器里也只发一次（${evUn.n}）`);
    t.ok(evUn.p.battery >= 60, `解锁时电量 ${evUn.p.battery}%（蒸汽 ${evUn.p.steam} 只是读数，不再卡解锁）`);
    await page.screenshot({ path: path.join(shots, 'transition.png') });

    // —— 相机页取景方向（2026-11-22 导演报"拿起手机后世界左右颠倒"）——
    // 不新开一页：直接在刚验完的这一页进相机页（省一次 40 s 载入）。
    if (!JSON_OUT) console.log('      进相机页看取景方向…');
    const cam = await page.evaluate(async () => {
      const A = window.__act2;
      A.camera.enter(performance.now());
      await new Promise((r) => setTimeout(r, 1600));
      const info = A.camera.viewfinderInfo(A.view);
      return { state: A.camera.state, info, uFlip: A.camera.mat.uniforms.uFlipX.value };
    });
    t.ok(cam.state === 'camera', `相机页进得去（state=${cam.state}）`);
    t.ok(!!cam.info, '取景诊断接口在（__act2.camera.viewfinderInfo）');
    // handedness = dot(fwd × up, right)：+1 才是正常照片；-1 = 取景 RT 左右镜像（本次的 bug）
    t.ok(cam.info && cam.info.handedness === 1,
      `取景基是右手系（handedness=${cam.info && cam.info.handedness}；-1 = 画面镜像）`);
    t.ok(cam.info && cam.info.sameAsPhoneX < -0.9,
      `取景 right 与手机局部 +x 反向（点积 ${(cam.info ? cam.info.sameAsPhoneX : 0).toFixed(3)}）`
      + ' —— 手机局部 +x 指向观众左侧，直接拿它当 right 就会镜像');
    t.ok(cam.info && cam.uFlip === cam.info.flipX,
      `屏幕 quad 的 uv 翻向 = 姿态现算值（uniform ${cam.uFlip} / 现算 ${cam.info && cam.info.flipX}）`);
    await page.screenshot({ path: path.join(shots, 'camera-page.png') });

    t.ok(errors.length === 0, '整段没有页面错误 / 控制台报错', errors.slice(0, 4).join(' | '));
    t.ok(strictWarns.length === 0, `?events=strict 下没有契约警告（${strictWarns.length} 条）`,
      strictWarns.slice(0, 4).join('\n'));
    if (!JSON_OUT) console.log(`      截图：${path.relative(ROOT, shots)}`);
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (serve) await serve.close();
  }
  return t;
}

// ---------------------------------------------------------------- 主流程
if (FLAGS.has('--events-md')) {
  const md = eventsMarkdown();
  if (FLAGS.has('--write-doc')) {
    // 把表写回 docs/EVENTS.md 的标记之间（文档与契约同源，不靠手抄）
    const doc = path.join(ROOT, 'docs', 'EVENTS.md');
    const s = fs.readFileSync(doc, 'utf8');
    const A = '<!-- 表开始（由 test/accept-act2.mjs --events-md --write-doc 生成，别手改） -->';
    const B = '<!-- 表结束 -->';
    const i = s.indexOf(A), j = s.indexOf(B);
    if (i < 0 || j < 0 || j < i) {
      console.error(`docs/EVENTS.md 里找不到表格标记（${A} … ${B}）`);
      process.exit(1);
    }
    fs.writeFileSync(doc, s.slice(0, i + A.length) + '\n' + md + '\n' + s.slice(j), 'utf8');
    console.log(`已写回 ${path.relative(ROOT, doc)}（${contractTable().length} 条事件）`);
  } else {
    console.log(md);
  }
  process.exit(0);
}

const SECTIONS = [
  { id: 'contract', run: secContract },
  { id: 'states', run: secStates },
  { id: 'listen', run: secListen },
  { id: 'transition', run: secTransition },
  { id: 'lock', run: secLockAndBattery },
];
if (!FLAGS.has('--quick')) SECTIONS.push({ id: 'suites', run: secSuites });
if (FLAGS.has('--browser')) SECTIONS.push({ id: 'browser', run: secBrowser });
// --only=browser：只跑一段（浏览器那段出问题时不值得把前面的再跑一遍）
const RUN = ONLY ? SECTIONS.filter((s) => s.id === ONLY) : SECTIONS;
if (ONLY && !RUN.length) {
  console.error(`没有这一段：${ONLY}（可选：${SECTIONS.map((s) => s.id).join(' / ')}）`);
  process.exit(2);
}

const t0 = Date.now();
const results = [];
if (!JSON_OUT) {
  console.log('\n第二幕 · 一键验收' + (FLAGS.has('--quick') ? '（--quick）' : '')
    + (FLAGS.has('--browser') ? '（含浏览器）' : ''));
  console.log('─'.repeat(64));
}
for (let i = 0; i < RUN.length; i++) {
  const { id, run } = RUN[i];
  let t;
  try {
    t = await run();
  } catch (e) {
    // 一段里抛异常不该毁掉整份报告：把它变成一条 ✗，其余段照跑
    t = bag(`（本段抛异常）${id}`, id);
    t.ok(false, '这一段没跑完', `${e && e.message}\n${(e && e.stack || '').split('\n').slice(0, 4).join('\n')}`);
  }
  results.push(t);
  const bad = t.failed.length;
  if (!JSON_OUT) {
    console.log(`${bad ? '✗' : '✓'} [${i + 1}/${RUN.length}] ${t.title}　${t.rows.length - bad}/${t.rows.length}`);
    for (const r of t.failed) {
      console.log(`      ✗ ${r.msg}${r.detail ? '　' + r.detail : ''}`);
    }
  }
}

const total = results.reduce((s, t) => s + t.rows.length, 0);
const bad = results.reduce((s, t) => s + t.failed.length, 0);
const ms = Date.now() - t0;
if (JSON_OUT) {
  console.log(JSON.stringify({
    ok: bad === 0, total, failed: bad, ms,
    sections: results.map((t) => ({
      id: t.id, title: t.title, total: t.rows.length,
      failed: t.failed.length, checks: t.rows,
    })),
  }, null, 2));
} else {
  console.log('─'.repeat(64));
  console.log(`${bad ? 'FAIL' : 'PASS'}　${results.length - results.filter((t) => t.failed.length).length}/${results.length} 段　`
    + `${total - bad}/${total} 项　用时 ${(ms / 1000).toFixed(1)} s`);
  if (bad) console.log('（✗ 的每一行都写了"实际 / 期望"，照着改就行）');
}
process.exit(bad ? 1 : 0);
