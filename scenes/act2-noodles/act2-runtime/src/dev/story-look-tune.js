// 视角限制 · 分阶段调参台（schema 纯数据）
//
// 用途：第二幕四状态（s0 / s1 / s2 / s3）各有一套视角参数，导演要逐段细调。
// 面板顶部一个下拉框选段，下面所有滑条直接改**数据表** `CONFIG.story.data.states[i].look`，
// 拖一下下一帧就生效（StoryLayer.apply 每帧把 state.look 写进 CONFIG.look）。
//
// 单位约定：数据表里存的就是 `*Deg`（度）、`Rate`（度/秒）、`K`（1/°），面板不做换算。
//
// ── 模型（2026-11-20 第三版）──────────────────────────────────────────────
//   输入永远 1:1，边界只表现为一股把目标角往回拽的力：
//     pull(e) = r0 · (e^(k·(e − dead)) − 1)   度/秒
//   平衡点（推得动 vs 拽得回）：e* = dead + ln(1 + ω/r0) / k
//     ω = 手的输入速度。k 越大，e* 对 ω 越不敏感 = 越"防快甩"。
//   面板底部会直接把"慢推 / 快甩分别能过去多少度"算给你看。
//
// 怎么用：
//   http://…/act2-noodles/act2-runtime/index.html?tune=stage
//   （tune=stage 会**自动打开情节层** —— 不然改了也没有生效的地方）
//   调完 [复制 JSON]，把 `look: {...}` 贴回 story-data.js 对应那一态的 look 块；
//   S2S3 是同一组，面板会把 S2 的值同步到 S3。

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
              + '模型：输入 1:1 不变，越过软边界后目标角每秒被拽回 r0·(e^(k·越界) − 1) 度。\n'
              + '**没有硬边界**：越界了仍然推得动，只是推得越远、拽得越狠。' },
        { type: 'select', path: 'sel', label: '阶段', export: false,
          options: [{ label: STAGE_LABELS.s0, value: 's0' },
                    { label: STAGE_LABELS.s1, value: 's1' },
                    { label: STAGE_LABELS.s2, value: 's2' }] },
      ],
    },
    {
      name: '软边界 · 回拽从哪开始（本阶段）',
      items: [
        { type: 'note',
          text: '软边界之内完全没有阻力（1:1 纯跟随）。越过之后才开始被拽。\n'
              + '这些都不是"极限"：超过它们你还能继续转，只是要一直顶着那股力。' },
        { path: 'look.softUpDeg', label: '抬头 · 软边界', min: -20, max: 89, step: 0.5, fmt: 1, unit: '°',
          hint: '超过这个仰角开始被拽回' },
        { path: 'look.softDownDeg', label: '低头 · 软边界', min: -89, max: 0, step: 0.5, fmt: 1, unit: '°',
          hint: '碗在 −48°，S0 要给到 −50 以下才够得着；回拽速率设 0 = 低头不设阻力' },
        { path: 'look.softYawDeg', label: '左右 · 软边界（半宽）', min: 0, max: 360, step: 5, fmt: 0, unit: '°',
          hint: '围绕"进入第二幕时的朝向"对称；360 = 不设窗口（S2/S3 就是 360）' },
      ],
    },
    {
      name: '回拽 · 抬头 / 低头（本阶段）',
      items: [
        { type: 'note',
          text: 'r0 决定"慢慢看的时候多重"，k 决定"快甩能冲多远"。\n'
              + 'k 越大，快甩的平衡点越接近慢推的平衡点 —— 这就是"防止快甩突破"。' },
        { path: 'look.pullUpRate', label: '抬头 · 回拽强度 r0', min: 0, max: 20, step: 0.1, fmt: 1, unit: '°/s',
          hint: '小越界时的回拽速度；0 = 抬头不设阻力。第一幕那个 1.4/s 相当于 r0·k' },
        { path: 'look.pullUpK', label: '抬头 · 陡度 k', min: 0, max: 1.2, step: 0.005, fmt: 3, unit: '1/°',
          hint: 'k 0.40 / r0 3.5 → 慢推只到软边界外 9.9°、快甩 16.2°；k 0.15 → 慢推 31°、快甩 62°' },
        { path: 'look.pullDownRate', label: '低头 · 回拽强度 r0', min: 0, max: 20, step: 0.1, fmt: 1, unit: '°/s',
          hint: '默认 0：碗在下面，低头不该被拽回来' },
        { path: 'look.pullDownK', label: '低头 · 陡度 k', min: 0, max: 1.2, step: 0.005, fmt: 3, unit: '1/°' },
        { path: 'look.pullRestDeg', label: '停靠余量', min: 0, max: 8, step: 0.1, fmt: 1, unit: '°',
          hint: '拽到软边界外侧这么多度就停（不拽到 0，避免贴边发抖）；0 = 一直拽到边界上' },
      ],
    },
    {
      name: '回拽 · 左右（本阶段）',
      items: [
        { type: 'note',
          text: '左右没有"物理极限"（转头可以一直转），所以只靠这股力。\n'
              + '开着它就能做"看得见街上，但一停就被拽回来"。' },
        { path: 'look.pullYawRate', label: '左右 · 回拽强度 r0', min: 0, max: 20, step: 0.1, fmt: 1, unit: '°/s' },
        { path: 'look.pullYawK', label: '左右 · 陡度 k', min: 0, max: 1.2, step: 0.005, fmt: 3, unit: '1/°' },
      ],
    },
    {
      name: '灵敏度 / 平滑（本阶段）',
      items: [
        { type: 'note',
          text: '灵敏度会**同时**影响平衡点：手速降一半，能过去的度数也一起降。\n'
              + '这是"S0 抬不起头"的第二种做法（第一种是把 k 加大）。' },
        { path: 'look.sensScale', label: '灵敏度倍率', min: 0.1, max: 2, step: 0.01, fmt: 2, unit: '×',
          hint: '× CONFIG.look.sens（基准 0.002 rad/px）' },
        { path: 'look.smoothTime', label: '平滑时间常数', min: 0, max: 0.4, step: 0.005, fmt: 3, unit: 's',
          hint: '相机追目标的速度（恒定，不随越界变化）；0 = 立刻跟随' },
      ],
    },
    {
      name: '全局（不随阶段变）',
      items: [
        { type: 'note', text: '下面这几项写在 CONFIG.look 上，四段共用 —— 情节层不会覆盖它们。' },
        { path: 'global.smoothTimeFast', label: '平滑·大动作', min: 0, max: 0.3, step: 0.005, fmt: 3, unit: 's',
          hint: '甩视角时用的时间常数（手一快就切到它）。想"边缘不变黏"，就让它和基准一样' },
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

/** [抬头 → 左右 同步]：把抬头的回拽参数抄到左右（一次调两个轴，省得拖两遍） */
export function syncAxes(sel, states) {
  const s = states[stageIndex(sel, states.length)];
  if (!s) return;
  s.look.pullYawRate = s.look.pullUpRate;
  s.look.pullYawK = s.look.pullUpK;
  syncStage(sel, states);
}

const fmtDeg = (v) => (Number.isFinite(v) ? `${v.toFixed(1)}°` : '∞');
const fmtExcess = (v) => (v <= 0 ? '0°' : v >= 1 ? `${v.toFixed(1)}°` : `${v.toFixed(2)}°`);

/**
 * 每帧读数：把"这股力现在有多大、推到底会停在哪"直接摊开。
 *
 * 括号里是**绝对角度**（软边界 + 越界量）—— 导演真正关心的是"抬头最多到几度"，
 * 而不是"越界了几度"。这个换算放在面板里做，免得每次心算。
 */
export function makeStageStatus(look, getStageName) {
  return () => {
    if (!look || !look.limitInfo) return '（情节层未启用？用 ?tune=stage 打开）';
    const i = look.limitInfo();
    const lines = [];
    const axis = (label, a) => {
      const off = !(a.r0 > 0) || !(a.k > 0);
      if (off) {
        lines.push(`${label} 软边界 ${fmtDeg(a.soft)}　<span class="warn">不设阻力（可一直转）</span>`);
        return;
      }
      const absSlow = a.soft + a.eqSlow;
      const absFlick = a.soft + a.eqFlick;
      lines.push(
        `${label} 软边界 ${fmtDeg(a.soft)}　越界 ${fmtExcess(a.excess)}　`
        + `此刻回拽 <b>${a.pull.toFixed(1)}</b> °/s`,
      );
      lines.push(
        `　　推得住：慢推 → ${fmtDeg(absSlow)}　快甩 → <b>${fmtDeg(absFlick)}</b>`
        + `（越界 ${fmtDeg(a.eqSlow)} / ${fmtDeg(a.eqFlick)}）`,
      );
    };
    lines.push(`阶段 <b>${getStageName ? getStageName() : '?'}</b>　停靠余量 ${i.dead.toFixed(1)}°　`
      + `平滑 <b>${i.smoothTime.toFixed(3)}</b> s（恒定）`);
    axis('抬头', i.up);
    axis('低头', i.down);
    axis('左右', i.yaw);
    lines.push(`俯仰 <b>${i.pitchRel.toFixed(1)}°</b>　`
      + `朝向相对基准 <b>${i.yawRel.toFixed(1)}°</b>（基准 ${i.base.toFixed(1)}°）`);
    if (i.pullPitch > 0.5 || i.pullYaw > 0.5) {
      lines.push(`<span class="warn">回拽中：俯仰 ${i.pullPitch.toFixed(1)} / 左右 ${i.pullYaw.toFixed(1)} °/s</span>`);
    }
    return lines.join('\n');
  };
}
