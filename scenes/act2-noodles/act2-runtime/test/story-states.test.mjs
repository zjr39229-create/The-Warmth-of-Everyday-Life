// 情节交互数据表（STORY）的自检 —— 纯 node，不依赖浏览器 / three。
// 跑法：node test/story-states.test.mjs
//
// 为什么要有这个文件：
//   数据表最大的风险不是写错一个数，而是**自相矛盾**（闸门引用不存在的物件、
//   状态顺序反了、电量收支对不上、聆听指向一具不存在的 NPC、线性映射的斜率算错）。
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
  ok(S.stateBlend.startOn === 'bite:click', '过渡从点击【吃面】开始');
  ok(S.stateBlend.endAfter.event === 'eat:free' && near(S.stateBlend.endAfter.sec, 0.5),
    '过渡在 eat:free 之后 0.5 s 结束');
}

// --- 2. 状态参数是"逐级放开"的（不能出现后一态更受限） ---
console.log('\n[2] 逐级放开（单调性）');
{
  const st = S.states;
  for (let i = 1; i < st.length; i++) {
    const a = st[i - 1].look, b = st[i].look;
    ok(b.sensScale >= a.sensScale - 1e-9, `${st[i].id} 灵敏度不降（${a.sensScale}→${b.sensScale}）`);
    ok(b.smoothTime <= a.smoothTime + 1e-9, `${st[i].id} 阻尼不增（${a.smoothTime}→${b.smoothTime}）`);
    // 越界边界：回拽速率逐级放松，四条半径逐级放宽（S0 最沉、S3 最松）
    ok(b.pullR <= a.pullR + 1e-9, `${st[i].id} 回拽不加强（${a.pullR}→${b.pullR}）`);
    ok(b.upDeg >= a.upDeg - 1e-9, `${st[i].id} 抬头半径不缩（${a.upDeg}→${b.upDeg}）`);
    ok(b.downDeg >= a.downDeg - 1e-9, `${st[i].id} 低头半径不缩（${a.downDeg}→${b.downDeg}）`);
    ok(b.yawLeftDeg >= a.yawLeftDeg - 1e-9, `${st[i].id} 左偏半径不放窄（${a.yawLeftDeg}→${b.yawLeftDeg}）`);
    ok(b.yawRightDeg >= a.yawRightDeg - 1e-9, `${st[i].id} 右偏半径不放窄（${a.yawRightDeg}→${b.yawRightDeg}）`);
    ok(st[i].dof.maxCoc <= st[i - 1].dof.maxCoc, `${st[i].id} 虚化半径不增（${st[i - 1].dof.maxCoc}→${st[i].dof.maxCoc}）`);
    ok(st[i].audio.clarity >= st[i - 1].audio.clarity - 1e-9, `${st[i].id} 音频清晰度不降`);
    ok(st[i].vig.strength.from <= st[i - 1].vig.strength.from + 1e-9, `${st[i].id} 暗角强度不增`);
  }
  ok(S.states[0].vig.pulse.amp > 0, 's0 有暗角脉冲');
  ok(S.states.slice(1).every((x) => !(x.vig.pulse.amp > 0)), 's1 起暗角脉冲归零');

  // 视角参数：**每一态都必须把整套参数写全**（含以前是全局的那四项平滑/快档）。
  // 2026-11-20 的教训：漏写会静默退回某一侧默认值，画面上和"有阻力"长得一模一样。
  const VIEW_NUM = ['upDeg', 'downDeg', 'yawLeftDeg', 'yawRightDeg', 'pullR', 'shapeP', 'sensScale',
    'smoothTime', 'smoothTimeFast', 'fastSpeed', 'fastRange', 'maxStep'];
  for (const x of st) {
    const L = x.look;
    for (const k of VIEW_NUM) {
      ok(Number.isFinite(L[k]), `${x.id} 有 ${k}`);
    }
    // 圆心是"看向哪件东西"的引用，由 StoryLayer 从场景几何解析（第五版起）
    ok(typeof L.centerRef === 'string' && L.centerRef.length > 0,
      `${x.id} 圆心是场景引用（${L.centerRef}）`);
    ok(L.pullR > 0, `${x.id} 回拽已开启（r ${L.pullR} /s）`);
    ok(L.shapeP >= 2 && L.shapeP <= 16, `${x.id} 形状指数在 2..16（${L.shapeP}）`);
    ok(L.upDeg > 0 && L.downDeg > 0 && L.yawLeftDeg > 0 && L.yawRightDeg > 0,
      `${x.id} 四条半径都为正（上${L.upDeg} 下${L.downDeg} 左${L.yawLeftDeg} 右${L.yawRightDeg}）`);
    ok(L.smoothTime >= 0 && L.smoothTime <= 0.4, `${x.id} 平滑时间常数在 0..0.4 s（${L.smoothTime}）`);
    ok(L.smoothTimeFast >= 0 && L.smoothTimeFast <= 0.4, `${x.id} 快档平滑在 0..0.4 s（${L.smoothTimeFast}）`);
    ok(L.maxStep > 0 && L.maxStep <= 0.1, `${x.id} dt 上限在 0..0.1 s（${L.maxStep}）`);
    // 已废弃字段：留着就是死配置，会误导后面改数据的人
    for (const k of ['pitchMinDeg', 'pitchMaxDeg', 'overshootDeg', 'yawRangeDeg', 'edgeK',
      'comfortDeg', 'comfortDownDeg', 'comfortYawDeg', 'aUp', 'aDown', 'aYaw', 'wSens', 'dSmooth',
      'pullUpRate', 'pullUpK', 'pullDownRate', 'pullDownK', 'pullYawRate', 'pullYawK', 'pullRestDeg',
      // 第四版的分轴软边界 / 分轴回拽（第五版合并成四半径 + 一个 r）
      'softUpDeg', 'softDownDeg', 'softYawDeg', 'pullUpR', 'pullDownR', 'pullYawR']) {
      ok(!(k in L), `${x.id} 不再有已废弃字段 ${k}`);
    }
  }
  // 圆心：S0 围着充电宝、S1 起围着面碗（导演 2026-11-20 指定）
  ok(S.states[0].look.centerRef === 'charge', 'S0 圆心 = 充电宝');
  ok(S.states.slice(1).every((x) => x.look.centerRef === 'noodles'), 'S1 起圆心 = 面碗');
  // S0 要"抬不起头"：向上半径很短；低头必须够得着碗（碗在 −48°，圆心在充电宝 ≈ −52°）
  ok(S.states[0].look.upDeg <= 40,
    's0 抬头半径很短（"抬不起头"，' + S.states[0].look.upDeg + '°）');
  ok(S.states[0].look.downDeg >= 30,
    's0 低头半径够看碗（' + S.states[0].look.downDeg + '°，圆心在 −52° 附近）');
  ok(S.states[0].look.yawRightDeg < 90, 's0 左右有窗口（转不到街上去）');
  ok(S.states[3].look.yawLeftDeg >= 180 && S.states[3].look.yawRightDeg >= 180, 's3 左右完全放开');
  ok(S.states[3].look.pullR <= S.states[0].look.pullR, 's3 回拽最松');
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
  ok(bowlGates[0].when.some((c) => c.batteryAtLeast === 1), '第一口要电量 >= 1%');
  ok(bowlGates[0].when.some((c) => c.sinceEntrySec === 5), '第一口要入场 >= 5 s');
  // 2026-11-22：2、3 口的闸门从"等时间"改成"看电量"
  ok(bowlGates[1].when.some((c) => c.batteryAtLeast === 10), '第二口 = 电量 >= 10%');
  ok(bowlGates[2].when.some((c) => c.batteryAtLeast === 40), '第三口 = 电量 >= 40%');
  ok(!bowlGates.some((g) => g.when.some((c) => 'sinceBiteEndSec' in c)),
    '三口的闸门不再用"距上一口几秒"（改由电量决定推进）');
  ok(S.gates.some((g) => g.item === 'listen' && g.when.some((c) => c.stateAtLeast === 's2')),
    '聆听在 s2（吃完两口）解锁');

  // 转场交互：电量 60% + 蒸汽满，两个都要
  const tr = S.gates.find((g) => g.id === 'transition');
  ok(!!tr, '有转场交互的闸门');
  ok(tr && tr.item === S.actTransition.interactId, '闸门 item 与 actTransition.interactId 一致');
  ok(tr && tr.when.some((c) => c.batteryAtLeast === 60), '转场交互要电量 >= 60%');
  // 2026-11-22 导演定：解锁**只看电量**，蒸汽不再参与判定（它只是画面表现）
  ok(tr && !tr.when.some((c) => 'steamAtLeast' in c), '解锁条件里没有蒸汽（只看电量）');
  // 2026-11-21 导演定：出口从【凝视】换成【拿起手机】→ 相机页 → 白场（照片要真的跨到第三幕）
  ok(S.actTransition.impl === 'camera', '转场交互用相机页（照片跨幕靠它）');
  ok(S.actTransition.interactId === 'phone', '转场交互挂在手机上');
  ok(!S.gates.some((g) => g.item === 'steam'), '情节层里没有【凝视】那道闸门了（旧版才走它）');
  ok(typeof S.actTransition.owner === 'string' && S.actTransition.owner.length > 0, '转场交互标了接手人');

  // 状态表里写的 interactions 必须被某一态真的允许
  for (const g of S.gates) {
    if (g.item === 'powerbank') continue;
    const allowed = S.states.some((s) => s.interactions.includes(g.item));
    ok(allowed, `${g.item} 至少出现在一个状态的 interactions 里`);
  }
  ok(!S.states[0].interactions.includes('listen'), 's0 不能聆听');
  ok(S.states[2].interactions.includes('listen'), 's2 起可以聆听');
}

// --- 4. 电量收支（2026-11-22 导演定的新盘子） ---
console.log('\n[4] 电量（心力）收支');
{
  const B = S.battery;
  const c = B.charge;
  ok(near(c.ratePerSec * c.milestone80Sec, 80, 1e-9),
    `充电 ${c.ratePerSec.toFixed(3)} %/s × ${c.milestone80Sec} s = 80%（实算 ${(c.ratePerSec * c.milestone80Sec).toFixed(2)}%）`);
  ok(near(c.ratePerSec * 3, 1, 1e-9), `3 s 充 1%（实算 ${(c.ratePerSec * 3).toFixed(3)}%）`);
  ok(near(c.ratePerSec * 90, 30, 1e-9), `90 s 充 30%（实算 ${(c.ratePerSec * 90).toFixed(2)}%）`);
  ok(c.irreversible === true, '插上不可拔');
  ok(near(c.ratePerSec * 180, 60, 1e-9), '只充电 3 分钟 = 60%（干坐着也能到转场线）');

  const bite = B.gains.bite.amount * S.advance.max;
  const saucer = B.gains.saucer.amount * B.gains.saucer.maxUses;
  const tissue = B.gains.tissue.amount * B.gains.tissue.maxUses;
  const listen = B.gains.listen.total;
  ok(near(bite, 15), `三口面 = ${bite}%（3 × ${B.gains.bite.amount}）`);
  ok(near(saucer, 1, 1e-9), `加料 ${B.gains.saucer.maxUses} 次 = ${saucer}%`);
  ok(near(tissue, 1, 1e-9), `抽纸 ${B.gains.tissue.maxUses} 次 = ${tissue}%`);
  ok(near(listen, 15, 1e-9), `聆听总盘子 = ${listen}%（5 槽 × 3）`);
  const total = bite + saucer + tissue + listen;
  ok(near(total, 32, 1e-9), `交互总计 = ${total}%（32%）`);
  ok(near(60 - total, 28, 1e-9), `因此到 60% 还差 ${(60 - total).toFixed(0)}% 只能靠充电`);
  ok(B.start === 0, '第二幕从 0% 起（第一幕手机已耗尽）');
  ok(B.transitionAt === 60, '转场阈值 60%');
  // 次数上限必须写在数据表里（交互那一侧读它，见 scene/interactions.js）
  ok(B.gains.saucer.maxUses === 2, `加料上限 ${B.gains.saucer.maxUses} 次`);
  ok(B.gains.tissue.maxUses === 5, `抽纸上限 ${B.gains.tissue.maxUses} 次`);
  ok(B.gains.saucer.amount > B.gains.tissue.amount, '加料一次比抽纸一次给得多');
}

// --- 5. 电量 → 亮/暖：一次函数 ---
console.log('\n[5] 电量 → 亮/暖（一次函数）');
{
  const M = S.battery.map;
  ok(M.mode === 'linear', `映射模式 = linear（${M.mode}）`);
  ok(Array.isArray(M.anchors) && M.anchors.length === 2, '两个锚点');
  const [A, Bp] = M.anchors;
  ok(A.at === 0, '锚点 1 在 0%');
  ok(Bp.at === 70, '锚点 2 在 70%（导演口径：70 不设 60）');
  ok(near(A.bright, 0.700) && near(A.warmth, 0) && near(A.lift, 0), '0% = 现在的入场观感');
  ok(near(Bp.bright, 1.010) && near(Bp.warmth, 0.250) && near(Bp.lift, 0.180),
    '70% = 现在第三口面结束的观感（b3post）');

  // 斜率（代码里现算，这里验算一遍）
  const k = (ch) => (Bp[ch] - A[ch]) / (Bp.at - A.at);
  ok(near(k('bright'), 0.004428571, 1e-9), `bright 斜率 = ${k('bright').toFixed(9)} /%`);
  ok(near(k('warmth'), 0.003571429, 1e-9), `warmth 斜率 = ${k('warmth').toFixed(9)} /%`);
  ok(near(k('lift'), 0.002571429, 1e-9), `lift 斜率 = ${k('lift').toFixed(9)} /%`);

  // 取几个点验算，写进文档里的数值必须一致
  const at = (ch, b) => A[ch] + k(ch) * (b - A.at);
  const cases = [
    [0, 0.700, 0.000, 0.000],
    [12, 0.753, 0.043, 0.031],
    [30, 0.833, 0.107, 0.077],
    [60, 0.966, 0.214, 0.154],
    [70, 1.010, 0.250, 0.180],
    [100, 1.143, 0.357, 0.257],
  ];
  for (const [b, br, wa, li] of cases) {
    ok(Math.abs(at('bright', b) - br) <= 0.001
      && Math.abs(at('warmth', b) - wa) <= 0.001
      && Math.abs(at('lift', b) - li) <= 0.001,
      `B=${b}% → ${at('bright', b).toFixed(3)} / ${at('warmth', b).toFixed(3)} / ${at('lift', b).toFixed(3)}`);
  }
  // 单调
  ok(at('bright', 100) > at('bright', 70) && at('bright', 70) > at('bright', 0), 'bright 随电量单调增');
  ok(at('warmth', 100) > at('warmth', 60), 'warmth 超过 70% 后继续长');
  ok(M.clamp && M.clamp.min === 0, '电量下限夹到 0');

  // 吃面明暗过渡（2026-11-21：乘法系数换成加性包络，见 core/story.js 的 biteLightAt）
  const BL = S.battery.biteLight;
  ok(!!BL, '有 biteLight（吃面明暗包络）');
  ok(BL.pre.bright < 0, `前倾段压暗 ${BL.pre.bright}（负值）`);
  ok(BL.peak.bright > 0.1, `吃进去那段提亮 +${BL.peak.bright}（够看得见）`);
  ok(BL.peak.bright - BL.pre.bright > 0.2,
    `明暗落差 ${(BL.peak.bright - BL.pre.bright).toFixed(3)} > 0.2（乘法 6% 那版就是"看不见"）`);
  ok(BL.pre.sec > 0.2 && BL.pre.sec <= 1.2, `压暗 ${BL.pre.sec}s，落在前倾那一段里`);
  ok(BL.settle.sec > 0.2, `落回有 ${BL.settle.sec}s 过渡`);
  ok(BL.appliesTo.includes('bright') && BL.appliesTo.includes('warmth'), '叠在亮度和暖度上');
  ok(BL.settle.bright === 0, 'settle 回零 = "这一口的亮只在这一口里"（不累积）');
}

// --- 6. 聆听 ---
console.log('\n[6] 聆听');
{
  const L = S.listen;
  ok(L.slots.length === 5, `5 个聆听槽（实际 ${L.slots.length}）`);
  const per = S.battery.gains.listen.total / L.slots.length;
  ok(near(per, 3, 1e-9), `每槽电量 = ${S.battery.gains.listen.total} / ${L.slots.length} = ${per.toFixed(2)}%`);
  ok(new Set(L.slots.map((s) => s.id)).size === L.slots.length, '槽 id 唯一');
  ok(L.camera.inputLocked === true, '聆听时锁输入');
  ok(L.camera.lockGain > 1, '聆听时虚化加重');
  ok(L.subtitle === false, '暂时不做字幕');
  ok(typeof L.label === 'string' && L.label.length > 0, '聆听有提示文案');
  ok(L.fallbackSec > 0, `音频缺失时有 ${L.fallbackSec}s 静默占位`);

  // 槽指向的 NPC 必须在 props.json 里、且是蒙皮 NPC（pending 的槽跳过这条）
  const props = JSON.parse(readFileSync(resolve(ROOT, 'props.json'), 'utf8'));
  const rigIds = new Set([
    ...(props.props || []).filter((p) => p.rig).map((p) => p.id),
    ...(props.pending || []).filter((p) => p.rig).map((p) => p.id),
  ]);
  for (const s of L.slots) {
    const npcs = Array.isArray(s.npc) ? s.npc : [s.npc];
    ok(npcs.length > 0, `槽 ${s.id} 至少指向一具 NPC`);
    // audio 两种写法：字符串 = 整段播；{ src, from, dur } = 只播原文件的一段（播放侧窗口）
    const src = typeof s.audio === 'string' ? s.audio : (s.audio && s.audio.src) || '';
    ok(/\.(ogg|wav)$/.test(src), `槽 ${s.id} 指到音频文件（${src || '缺'}）`);
    if (s.audio && typeof s.audio === 'object') {
      ok(Number.isFinite(s.audio.from) && s.audio.from >= 0, `槽 ${s.id} 窗口起点合法（from ${s.audio.from}s）`);
      ok(s.audio.dur > 0, `槽 ${s.id} 窗口长度合法（dur ${s.audio.dur}s）`);
    }
    if (s.pending) { ok(true, `槽 ${s.id} 标了 pending（资产未到，跳过存在性检查）`); continue; }
    for (const id of npcs) ok(rigIds.has(id), `槽 ${s.id} 的 npc「${id}」存在且是蒙皮 NPC`);
  }
  // 「只接原音频、不处理文件」这条口径的抓手：至少有一个槽是靠窗口参数截取的
  const windowed = L.slots.filter((s) => s.audio && typeof s.audio === 'object' && s.audio.dur > 0);
  ok(windowed.length >= 1, `至少一个槽用播放窗口（${windowed.map((s) => `${s.id} ${s.audio.from}–${s.audio.from + s.audio.dur}s`).join('、')}）`);
  // 段数分配：煮面阿姨 2、蓝袄+黄袄（一个整体）2、小孩 1
  const byNpc = (id) => L.slots.filter((s) => (Array.isArray(s.npc) ? s.npc : [s.npc]).includes(id)).length;
  ok(byNpc('npc_noodle_cook') === 2, `煮面阿姨 2 段（实际 ${byNpc('npc_noodle_cook')}）`);
  ok(byNpc('npc_blue_hoodie') === 2 && byNpc('npc_yellow_jacket') === 2,
    '蓝袄小伙 + 黄袄姑娘 各 2 段（同一个整体）');
  ok(byNpc('child_01') === 1, `小孩子 1 段（实际 ${byNpc('child_01')}）`);
  // 触发规则（2026-11-21）：S2 只给第一次；第二轮 s3 起 + 要求第一次听完 + gapSec；
  // 黄袄+蓝袄那一组只在讨论段可触发。规则本体在 core/listen-rules.js，那边有 60+ 条单测，
  // 这里只检查**数据表把该写的字段都写上了**（数据和规则脱节才是最容易出的错）。
  const ents = [...new Set(L.slots.map((s) => s.entity))];
  ok(ents.length === 3 && !ents.includes(undefined), `三种实体都有 entity 名：${ents.join(' / ')}`);
  for (const s of L.slots) {
    ok(s.minState === ((s.round || 1) >= 2 ? 's3' : 's2'), `${s.id} 的 minState = ${s.minState}`);
    if ((s.round || 1) >= 2) ok(s.gapSec > 0, `${s.id} 有冷却 ${s.gapSec}s`);
  }
  const r2ents = [...new Set(L.slots.filter((s) => (s.round || 1) === 2).map((s) => s.entity))];
  ok(r2ents.length === 2, `只有两个实体有第二轮：${r2ents.join(' / ')}`);
  ok(L.slots.filter((s) => s.entity === 'pair').every((s) => s.requireSeg === 'gaze'),
    '这一组的两段都要求"讨论"(gaze) 段');
  // 成组的两槽必须指向同一组，且带 group 标记
  const pairSlots = L.slots.filter((s) => s.group === 'pair');
  ok(pairSlots.length === 2, '成组的槽有 2 个且带 group 标记');
  ok(pairSlots.every((s) => Array.isArray(s.npc) && s.npc.length === 2),
    '成组槽的 npc 是两具（数组）');
}

// --- 7. 蒸汽 ---
console.log('\n[7] 蒸汽');
{
  const V = S.steam;
  ok(V.steps.length === 2, '两条抬档（第 1、2 口）');
  ok(V.steps[0].afterBite === 1 && near(V.steps[0].to, 0.10), '第一口后 10%');
  ok(V.steps[1].afterBite === 2 && near(V.steps[1].to, 0.30), '第二口后 30%');
  ok(near(V.afterLastBite.from, V.steps[1].to), '第三口从 30% 起');
  ok(near(V.afterLastBite.to, 1.0), '第三口后到 100%');
  ok(V.afterLastBite.sec >= 5, `过渡够慢（${V.afterLastBite.sec} s）`);
  // 蒸汽只是画面表现：2026-11-22 起**不再**是转场交互的前置（解锁只看电量）
  const tr = S.gates.find((g) => g.id === 'transition');
  ok(tr && !tr.when.some((c) => 'steamAtLeast' in c), '蒸汽不参与转场判定（只是画面）');
  ok(!S.gates.some((g) => g.item === 'steam'), '蒸汽本身不再是一个可交互项');
}

// --- 8. 音频清晰度与既有 4 条 bed 对齐 ---
console.log('\n[8] 音频清晰度对齐');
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

// --- 9. UI 占位 ---
console.log('\n[9] UI 占位');
{
  ok(S.ui && S.ui.battery && S.ui.battery.show === true, '电量要显示（占位在 HUD）');
  ok(S.ui.battery.where === 'hud', '先塞 HUD，UI 后做');
}

// --- 10. 景深（2026-11-21 起按段）+ 脉冲配方 ---
console.log('\n[10] 景深 / 脉冲');
{
  // 渐变靠 lerpParams 逐键插值：四段键集不一致 → 切段时会跳一下，且只在那一秒出现
  const keys = (o) => Object.keys(o).sort().join(',');
  const sets = S.states.map((s) => keys(s.dof));
  ok(sets.every((k) => k === sets[0]), `四段的 dof 键完全一致（${sets[0]}）`);

  const coc = S.states.map((s) => s.dof.maxCoc);
  ok(coc[0] >= coc[1] && coc[1] >= coc[2], `虚化上限逐段放开：${coc.join(' → ')}`);
  ok(S.states[0].dof.base > 0, 'S0 有"对焦点上的残留虚化"（看不清）');
  ok(S.states[2].dof.base === 0 && S.states[3].dof.base === 0, 'S2/S3 的 base 归零 = 第一幕观感');

  const amps = S.states.map((s) => s.dof.pulseAmp ?? 0);
  ok(near(amps[0], 1) && amps.slice(1).every((a) => a === 0), `脉冲只在 S0：${amps.join(' / ')}`);
  ok(near(S.states[2].dof.maxCoc, 7) && near(S.states[2].dof.farDist, 10) && near(S.states[2].dof.smooth, 0.2),
    'S2 = boot 时的全局默认（上限 7 / 远 10 m / 平滑 0.2）');

  // ── S1 的"焦点钉在桌上"（2026-11-21 导演口径，2026-11-22 换了实现）：
  //    吃完第一口，交互区只剩这张桌子，所以焦点不再跟俯仰走。
  //    实现从 `nearDist === farDist`（暗号）改成**显式权重** `pin / pinDist`：
  //      fd = exp(ln(自动焦点)*(1-pin) + ln(pinDist)*pin)
  //    旧写法在"松开"时 nearDist 从 1.15 插到 0，会穿过 stage.js 的 0.2 m 夹子，
  //    第 2 口实测焦点跌到 0.20 m 再硬跳回 0.43（+112% 单帧）—— 所以必须钉住这条回归。
  {
    const d = S.states[1].dof;
    ok(d.pin === 1, `S1 用显式权重钉死（pin = ${d.pin}）`);
    ok(d.pinDist > 1.0 && d.pinDist < 1.4,
      `S1 钉在桌面远端附近（实测桌面点云到眼 p99 = 1.15 m，现在 ${d.pinDist}）`);
    ok(d.farK >= 3.5,
      `S1 远侧拉硬 ${d.farK}：桌沿外 15 cm 之内就糊满（1.45 做不到，只到 5.5 px）`);
    ok((S.states[0].dof.pin ?? 0) === 0, 'S0 不钉死（还要靠脉冲"看不清"）');
    ok((S.states[2].dof.pin ?? 0) === 0, 'S2 不钉死（第 2 口起重新跟着碗走）');
    ok(d.nearDist === 0 && S.states[2].dof.nearDist === 0,
      'S1/S2 的 nearDist 一致（都=0）：插值不会再"穿过 0"');
  }

  for (const s of S.states) {
    const d = s.dof;
    ok(d.on !== false && d.maxCoc > 0, `${s.id} 景深开着且有上限`);
    ok(d.pitchFar > d.pitchNear, `${s.id} pitchFar > pitchNear（焦点真的会往近处收）`);
    // 上限从 3 放到 6：S1 把焦点钉在桌面远端（nearDist = farDist = 1.15）之后，
    // 远侧曲线要负责"桌沿外 15 cm 之内就糊满"，4 是实测值；3 到不了顶。
    ok(d.nearK >= 0 && d.nearK <= 3 && d.farK >= 0 && d.farK <= 6, `${s.id} nearK/farK 在 0..6`);
    ok(d.base >= 0 && d.base <= 0.5, `${s.id} base 在 0..0.5`);
    ok(d.smooth >= 0 && d.smooth <= 1, `${s.id} smooth 在 0..1 s`);
  }

  const P = S.pulse && S.pulse.dof;
  ok(!!P, 'STORY.pulse.dof 存在（脉冲配方是全局一份）');
  ok(P.blurBase > P.clearBase, `模糊 ${P.blurBase} > 清晰 ${P.clearBase}（残留虚化）`);
  ok(P.clearSec && P.blurSec, '清晰段 / 模糊段时长都在数据里');
  ok(P.clearSec.to > P.clearSec.from, `清晰时长随电量变长：${P.clearSec.from} → ${P.clearSec.to} s`);
  ok(P.blurSec.to < P.blurSec.from, `模糊时长随电量变短：${P.blurSec.from} → ${P.blurSec.to} s`);
  ok(P.spanBattery > 0, `电量映射区间 0 → ${P.spanBattery}%（超过按终点算）`);
  ok(P.edge > 0 && P.edge < 0.45, `交界圆角 ${P.edge} 在 0..0.45`);
  ok(S.pulse.vig && (S.pulse.vig.mode === 'breathe' || S.pulse.vig.mode === 'blink'),
    '暗角呼吸也走同一套计时（mode = breathe / blink）');
  ok(S.pulse.vig.offset === 0.5, `暗角与景深**错开半拍**（offset ${S.pulse.vig.offset}）`);

  // —— 暗角：每段一套 底数 + 隧道起点 + 呼吸量 ——
  const vk = (o) => Object.keys(o).sort().join(',');
  const vsets = S.states.map((s) => vk({ ...s.vig, pulse: JSON.stringify(s.vig.pulse) }));
  ok(vsets.every((k) => k === vsets[0]), `四段的 vig 键完全一致（${vsets[0]}）`);
  const vs = S.states.map((s) => s.vig.strength.from);
  ok(vs[0] > vs[1] && vs[1] > vs[2], `暗角越吃越松：${vs.join(' → ')}（S3 ${vs[3]}）`);
  ok(vs.every((v) => v >= 0 && v <= 2), '四段底数都在 0..2（>1 = 边缘压到纯黑）');
  const vt = S.states.map((s) => s.vig.strength.to);
  ok(vt.every((v) => v >= 0 && v <= 2), '四段的"电量终点值"都在 0..2');
  ok(vt[0] <= vs[0], `S0 压多黑随电量**放开**（${vs[0]} → ${vt[0]}）`);
  ok(S.states.every((s) => s.vig.spanBattery > 0), '四段都有电量映射终点');
  const vi = S.states.map((s) => s.vig.inner);
  ok(vi[0] < vi[1], `S0 的隧道更窄：inner ${vi[0]} < ${vi[1]}`);
  const vamp = S.states.map((s) => s.vig.pulse?.amp ?? 0);
  ok(vamp[0] > 0 && vamp.slice(1).every((a) => a === 0), `呼吸只在 S0：${vamp.join(' / ')}`);
  ok(vamp[0] <= 1, `呼吸幅度 ${vamp[0]} 不超过 1（再多等于关掉暗角）`);
  // 呼吸是"从最黑往下松"：S0 的摆动深度 = 压多黑 × amp，要够明显
  const depth = S.states[0].vig.strength.from * vamp[0];
  ok(depth >= 0.3, `S0 呼吸深度 ${depth.toFixed(2)}（压多黑 ${S.states[0].vig.strength.from} × amp ${vamp[0]}）`);
}

console.log(fails === 0 ? '\n全部通过 ✅\n' : `\n${fails} 项失败 ❌\n`);
process.exit(fails === 0 ? 0 : 1);
