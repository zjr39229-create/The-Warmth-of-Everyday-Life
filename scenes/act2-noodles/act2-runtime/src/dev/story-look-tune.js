// 视角限制 · 分阶段调参台（schema 纯数据）
//
// 用途：第二幕四状态（s0 / s1 / s2 / s3）各有一套视角参数，导演要逐段细调。
// 面板顶部一个下拉框选段，下面所有滑条直接改**数据表** `CONFIG.story.data.states[i].look`，
// 拖一下下一帧就生效（StoryLayer.apply 每帧把 state.look 写进 CONFIG.look）。
//
// 单位约定（和 look-tune.js 不同，这里**一律用度**）：
//   数据表里存的就是 `*Deg` / `1/°`，所以面板不需要 scale 换算，拖多少写多少。
//
// 三类旋钮（导演口径：**不要硬边界**，所以这里没有任何"墙"）：
//   软边界  comfortDeg / comfortDownDeg / comfortYawDeg  → 阻力从哪开始
//   a       aUp / aDown / aYaw                          → e^(−a·x) 里的 a，阻力多陡
//   落点    wSens（→灵敏度） dSmooth（→平滑时间常数）     → 指数作用在谁身上
//
// 怎么用：
//   http://…/act2-noodles/act2-runtime/index.html?tune=stage
//   （tune=stage 会**自动打开情节层** —— 不然改了也没有生效的地方）
//   调完 [复制 JSON]，把 `look: {...}` 贴回 story-data.js 对应那一态的 look 块；
//   S2S3 是同一组，面板会把 S2 的值同步到 S3。
//
// 面板底部的实时读数（makeStageStatus）就是为了回答"现在阻尼作用在谁身上"：
// 它每帧把三轴的越界量、t、灵敏度倍数、实际平滑时间常数全打出来。

const STAGE_LABELS = {
  s0: 'S0 · 0 口（刚跌落）',
  s1: 'S1 · 1 口（缓过来）',
  s2: 'S2 / S3 · 2–3 口（恢复）',
};

export const STAGE_LOOK_SCHEMA = {
  groups: [
    {
      name: '调哪一段',
      items: [
        { type: 'note',
          text: 'S2S3 = 第 2 口和第 3 口共用同一套参数（面板会把值同步成两份）。\n'
              + '模型：越界后 t = e^(−a × 越界度数)，灵敏度 ×(1−wSens·(1−t))，'
              + '平滑时间常数 +dSmooth·(1−t)。\n'
              + '**没有硬边界**：越推越沉，但位置永远在动，不存在"到点就不走"。' },
        { type: 'select', path: 'sel', label: '阶段', export: false,
          options: [{ label: STAGE_LABELS.s0, value: 's0' },
                    { label: STAGE_LABELS.s1, value: 's1' },
                    { label: STAGE_LABELS.s2, value: 's2' }] },
      ],
    },
    {
      name: '软边界 · 阻力从哪开始（本阶段）',
      items: [
        { type: 'note',
          text: '软边界之内完全恒等（一丝阻尼都没有）。越过之后才开始发沉。\n'
              + '这些都不是"极限"：超过它们以后你还能继续转，只是越来越费劲。' },
        { path: 'look.comfortDeg', label: '抬头 · 软边界', min: -20, max: 89, step: 0.5, fmt: 1, unit: '°',
          hint: '超过这个仰角开始发沉（= 旧 comfortDeg）' },
        { path: 'look.comfortDownDeg', label: '低头 · 软边界', min: -89, max: 0, step: 0.5, fmt: 1, unit: '°',
          hint: '碗在 −48°，S0 要给到 −50 以下才够得着' },
        { path: 'look.comfortYawDeg', label: '左右 · 软边界（半宽）', min: 0, max: 360, step: 5, fmt: 0, unit: '°',
          hint: '围绕"进入第二幕时的朝向"对称；360 = 不设窗口（S2/S3 就是 360）' },
      ],
    },
    {
      name: 'a · 阻力多陡（本阶段）',
      items: [
        { type: 'note',
          text: 't = e^(−a × 越界度数)，a 单位 1/°。\n'
              + 'a 0.28 → 超 5° 剩 25%、超 10° 剩 6%；a 0.10 → 超 5° 剩 61%、超 20° 剩 13%。\n'
              + '三个 a 互相独立；想一次改三个，用底部 [三轴 a 同步]。' },
        { path: 'look.aUp', label: 'a · 抬头', min: 0, max: 0.6, step: 0.005, fmt: 3, unit: '1/°' },
        { path: 'look.aDown', label: 'a · 低头', min: 0, max: 0.6, step: 0.005, fmt: 3, unit: '1/°' },
        { path: 'look.aYaw', label: 'a · 左右', min: 0, max: 0.6, step: 0.005, fmt: 3, unit: '1/°' },
      ],
    },
    {
      name: '指数作用在谁身上（本阶段）',
      items: [
        { type: 'note',
          text: '两个旋钮，都要靠同一个 t 驱动：\n'
              + '· 灵敏度 = 距离上的阻力（推不动，容易读成"鼠标变钝"）\n'
              + '· 惯性   = 时间上的阻力（跟得慢、有质量，这才是"脖子沉"）\n'
              + '两个一起用才是越界感；任何一个单独拉满都会显得像 bug。' },
        { path: 'look.wSens', label: '灵敏度衰减权重', min: 0, max: 1, step: 0.01, fmt: 2, unit: '×',
          hint: '1 = 增量整体按 t 衰减（旧 edgeK 的手感）；0 = 只留惯性' },
        { path: 'look.dSmooth', label: '惯性增量', min: 0, max: 0.40, step: 0.005, fmt: 3, unit: 's',
          hint: '越界到很深时平滑时间常数最多加这么多秒；封顶见下面全局的"惯性上限"' },
      ],
    },
    {
      name: '灵敏度 / 平滑（本阶段）',
      items: [
        { path: 'look.sensScale', label: '灵敏度倍率', min: 0.1, max: 2, step: 0.01, fmt: 2, unit: '×',
          hint: '× CONFIG.look.sens（基准 0.002 rad/px）。这是"基准"，越界时再乘 t' },
        { path: 'look.smoothTime', label: '平滑时间常数', min: 0, max: 0.4, step: 0.005, fmt: 3, unit: 's',
          hint: '越大越"重"；0 = 立刻跟随（此时惯性增量不生效）' },
      ],
    },
    {
      name: '回漂 / 封顶（全局，不随阶段变）',
      items: [
        { type: 'note',
          text: '回漂 = 越界之后目标自己往软边界滑。没有它的话越界量按 ln(t) 慢慢涨，'
              + '推久了还是推得动；有了它才有真正的平衡点（推多久都停在同一个角度）。\n'
              + '下面这几项写在 CONFIG.look 上，四段共用 —— 情节层不会覆盖它们。' },
        { path: 'global.pitchReturn', label: '回漂 · 抬头', min: 0, max: 6, step: 0.1, fmt: 1, unit: '/s',
          hint: '第一幕 1.4；定稿 1.0；0 = 只给阻力不回拽' },
        { path: 'global.edgeReturnDown', label: '回漂 · 低头', min: 0, max: 6, step: 0.1, fmt: 1, unit: '/s',
          hint: '默认 0：碗在下面，低头不该被拽回来' },
        { path: 'global.edgeReturnYaw', label: '回漂 · 左右', min: 0, max: 6, step: 0.1, fmt: 1, unit: '/s',
          hint: '默认 0。开了会像"脖子自己转回来"，S0 可能更有戏，S2 大概不要' },
        { path: 'global.edgeSmoothCap', label: '惯性上限', min: 0.09, max: 0.8, step: 0.005, fmt: 3, unit: 's',
          hint: '平滑时间常数的天花板。超过 ~0.4 s 主观上像掉帧' },
        { path: 'global.edgeStSlew', label: '惯性变化限速', min: 0.2, max: 8, step: 0.1, fmt: 1, unit: 's/s',
          hint: '防止方向反转时平滑时间常数一帧跳变（会"顿"一下）' },
        { path: 'global.smoothTimeFast', label: '平滑·大动作', min: 0, max: 0.3, step: 0.005, fmt: 3, unit: 's',
          hint: '甩视角时用的时间常数（惯性增量加在它之后，不会被它抹掉）' },
        { path: 'global.fastSpeed', label: '快档阈值·角速度', min: 60, max: 2000, step: 10, fmt: 0, unit: '°/s' },
        { path: 'global.fastRange', label: '快档阈值·剩余角', min: 1, max: 60, step: 1, fmt: 0, unit: '°' },
        { path: 'global.maxStep', label: 'dt 上限', min: 0.01, max: 0.1, step: 0.005, fmt: 3, unit: 's',
          hint: '切后台/掉帧回来时，一帧最多吃掉多少时间' },
      ],
    },
  ],
};

/** 面板里的 sel → states 下标（s2 同时代表 s3：两段共用一套参数） */
export function stageIndex(sel, count) {
  if (sel === 's0') return 0;
  if (sel === 's1') return 1;
  return Math.min(2, count - 1);
}

/** 选中的是 S2 时，把 S2 的参数同步到 S3（保持"两段一样"） */
export function syncStage(sel, states) {
  if (sel !== 's2' || states.length < 4) return;
  states[3].look = { ...states[2].look };
}

/** [三轴 a 同步]：把 aUp 写到 aDown / aYaw（一次调三段，省得拖三次） */
export function syncAxes(sel, states) {
  const s = states[stageIndex(sel, states.length)];
  if (!s) return;
  s.look.aDown = s.look.aUp;
  s.look.aYaw = s.look.aUp;
  syncStage(sel, states);
}

const fmtDeg = (v) => (Number.isFinite(v) ? `${v.toFixed(1)}°` : '∞');
// 越界量常常只有零点几度，toFixed(1) 会显示成 "0.0°" 却又被标成"有阻力" —— 用两位小数
const fmtExcess = (v) => (v <= 0 ? '0°' : v >= 1 ? `${v.toFixed(1)}°` : `${v.toFixed(2)}°`);
const fmtT = (t) => (t >= 0.9995 ? '1.000' : t < 0.001 ? t.toExponential(1) : t.toFixed(3));

/**
 * 每帧读数：把"阻尼现在作用在谁身上"直接摊开。
 *
 * 这一行是给导演看的，不是装饰——第一版最难排查的问题就是
 * "参数改了、但看不出它到底乘在哪个量上"（s2 的 edgeK 漏写后，画面
 * 完全看不出区别，因为退回旧硬帽的行为在正常视角下长得一样）。
 */
export function makeStageStatus(look, getStageName) {
  return () => {
    if (!look || !look.edgeInfo) return '（情节层未启用？用 ?tune=stage 打开）';
    const i = look.edgeInfo();
    const lines = [];
    const axis = (label, a) => {
      lines.push(
        `${label} 越界 <b>${fmtExcess(a.excess)}</b>　a <b>${a.a.toFixed(3)}</b>　`
        + `t <b>${fmtT(a.t)}</b>　灵敏度 <b>×${a.sens.toFixed(3)}</b>`
        + (a.excess >= 0.05 ? '' : '（软边界内，无阻力）'),
      );
    };
    lines.push(`阶段 <b>${getStageName ? getStageName() : '?'}</b>　`
      + `软边界 上 ${fmtDeg(i.soft.up)} / 下 ${fmtDeg(i.soft.down)} / 左右 ±${fmtDeg(i.soft.yaw)}`);
    axis('抬头', i.up);
    axis('低头', i.down);
    axis('左右', i.yaw);
    lines.push(
      `俯仰 <b>${i.pitchRel.toFixed(1)}°</b>　朝向相对基准 <b>${i.yawRel.toFixed(1)}°</b>（基准 ${i.base.toFixed(1)}°）`,
    );
    lines.push(
      `惯性 <b>${i.smoothTime.toFixed(3)}</b> → <b>${i.stEff.toFixed(3)}</b> s（上限 ${i.stCap.toFixed(3)}）`
      + (i.stEff >= i.stCap - 1e-3 ? '　<span class="warn">已顶到上限</span>' : ''),
    );
    if (i.barrier < 0.999) {
      lines.push(`<span class="warn">±90° 数学兜底已介入：输入 ×${i.barrier.toFixed(3)}`
        + '（不是墙，只是渐近）</span>');
    }
    return lines.join('\n');
  };
}
