// 视角限制 · 分阶段调参台（schema 纯数据）
//
// 用途：第二幕四状态（s0 / s1 / s2 / s3）各有一套视角参数，导演要逐段细调。
// 面板顶部一个下拉框选段，下面所有滑条直接改**数据表** `CONFIG.story.data.states[i].look`，
// 拖一下下一帧就生效（StoryLayer.apply 每帧把 state.look 写进 CONFIG.look）。
//
// 单位约定：数据表里存的就是 `*Deg`（度）、`R`（1/秒），面板不做换算。
//
// ── 模型（2026-11-20 第四版：复现第一幕那条线性弹簧）────────────────────────
//   输入永远 1:1，越过软边界后被拽回 `r × 越界量` 度/秒。
//   平衡点 E* = 手速 ω / r —— **线性**：手快一倍就远一倍，没有天花板。
//   想"防止快甩突破"用**灵敏度**（sensScale），不要加回到力上（那会重新出现平台）。
//
//   平滑 / 快档这四项也按状态走（导演要求"三个情节层各自调"）：
//   smoothTime（基准）、smoothTimeFast（手快时切到的）、fastSpeed / fastRange（切换阈值）、maxStep。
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
              + '模型：输入 1:1 不变，越过软边界后目标角每秒被拽回 r × 越界量 度（第一幕那条线性弹簧）。\n'
              + '平衡点 = 手速 ÷ r：手快一倍就远一倍，**没有天花板**。' },
        { type: 'select', path: 'sel', label: '阶段', export: false,
          options: [{ label: STAGE_LABELS.s0, value: 's0' },
                    { label: STAGE_LABELS.s1, value: 's1' },
                    { label: STAGE_LABELS.s2, value: 's2' }] },
      ],
    },
    {
      name: '软边界 · 弹簧从哪开始（本阶段）',
      items: [
        { type: 'note',
          text: '软边界之内完全没有阻力（1:1 纯跟随）。越过之后才开始被拽。\n'
              + '这不是"极限"：超过它你还能继续转，只是要一直顶着那股力。' },
        { path: 'look.softUpDeg', label: '抬头 · 软边界', min: -20, max: 89, step: 0.5, fmt: 1, unit: '°',
          hint: '超过这个仰角开始被拽回' },
        { path: 'look.softDownDeg', label: '低头 · 软边界', min: -89, max: 0, step: 0.5, fmt: 1, unit: '°',
          hint: '碗在 −48°，S0 定在 −50；回拽 r 设 0 = 低头彻底不设阻力' },
        { path: 'look.softYawDeg', label: '左右 · 软边界（半宽）', min: 0, max: 360, step: 5, fmt: 0, unit: '°',
          hint: '围绕"进入第二幕时的朝向"对称；360 = 不设窗口（S2/S3 就是 360）' },
      ],
    },
    {
      name: '回拽 · 弹簧多硬（本阶段）',
      items: [
        { type: 'note',
          text: 'r 就是第一幕那个 1.4/s 的位置：越界 10° → 每秒被拽回 10·r 度。\n'
              + 'r 越大越"抬不起头"，但也越"一松手就弹回去"。0 = 该轴不设阻力。\n'
              + '注意：线性弹簧下"快甩能到多远"是慢推的固定倍数（约 6~7 倍），\n'
              + '想让快甩更收敛，请降**灵敏度**，不要加陡度（那会重新变成墙）。' },
        { path: 'look.pullUpR', label: '抬头 · 回拽 r', min: 0, max: 60, step: 0.1, fmt: 1, unit: '1/s',
          hint: '导演定稿：S0 9.9 / S1 3 / S2 1.4（1.4 = 第一幕原值）' },
        { path: 'look.pullDownR', label: '低头 · 回拽 r', min: 0, max: 40, step: 0.1, fmt: 1, unit: '1/s',
          hint: '默认 0：碗在下面，低头不该被拽回来' },
        { path: 'look.pullYawR', label: '左右 · 回拽 r', min: 0, max: 40, step: 0.1, fmt: 1, unit: '1/s',
          hint: '开着它就能做"看得见街上，但一停就被拽回来"' },
      ],
    },
    {
      name: '灵敏度 / 平滑（本阶段）',
      items: [
        { type: 'note',
          text: '灵敏度会**同时**影响平衡点：手速降一半，能过去的度数也一起降（线性、可预期）。\n'
              + '这是"S0 抬不起头"最省事的做法：软边界压低 + 灵敏度压低。' },
        { path: 'look.sensScale', label: '灵敏度倍率', min: 0.1, max: 2, step: 0.01, fmt: 2, unit: '×',
          hint: '× CONFIG.look.sens（基准 0.002 rad/px）' },
        { path: 'look.smoothTime', label: '平滑时间常数', min: 0, max: 0.4, step: 0.005, fmt: 3, unit: 's',
          hint: '相机追目标的速度（恒定，不随越界变化）；0 = 立刻跟随' },
      ],
    },
    {
      name: '平滑 · 快档（本阶段）',
      items: [
        { type: 'note',
          text: '手一快就切到 short 的时间常数（这两个数以前是全局的，现在每段各自一套）。\n'
              + '想"边缘不变黏"，就把"平滑·大动作"调到和上面的基准一样。' },
        { path: 'look.smoothTimeFast', label: '平滑 · 大动作', min: 0, max: 0.4, step: 0.005, fmt: 3, unit: 's',
          hint: '甩视角时用的时间常数' },
        { path: 'look.fastSpeed', label: '快档阈值 · 角速度', min: 60, max: 2000, step: 10, fmt: 0, unit: '°/s' },
        { path: 'look.fastRange', label: '快档阈值 · 剩余角', min: 1, max: 60, step: 1, fmt: 0, unit: '°' },
        { path: 'look.maxStep', label: 'dt 上限', min: 0.01, max: 0.1, step: 0.005, fmt: 3, unit: 's',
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

/** [抬头 → 左右 同步]：把抬头的回拽速率抄到左右（一次调两个轴，省得拖两遍） */
export function syncAxes(sel, states) {
  const s = states[stageIndex(sel, states.length)];
  if (!s) return;
  s.look.pullYawR = s.look.pullUpR;
  syncStage(sel, states);
}

const fmtDeg = (v) => (Number.isFinite(v) ? `${v.toFixed(1)}°` : '∞');
const fmtExcess = (v) => (v <= 0 ? '0°' : v >= 1 ? `${v.toFixed(1)}°` : `${v.toFixed(2)}°`);

/**
 * 每帧读数：把"弹簧现在多硬、推到哪儿就停"直接摊开。
 *
 * 两个参考手速：60°/s（慢慢看）、400°/s（用力甩）。
 * 线性弹簧下这两个数的比值恒等于 400/60 ≈ 6.7 —— 这就是"没有天花板"的直观证据：
 * r 只改变整体远近，不改变快慢的比例。
 */
export function makeStageStatus(look, getStageName) {
  return () => {
    if (!look || !look.limitInfo) return '（情节层未启用？用 ?tune=stage 打开）';
    const i = look.limitInfo();
    const CAP = 89.5;
    const lines = [];
    const axis = (label, a) => {
      if (!(a.r > 0)) {
        lines.push(`${label} 软边界 ${fmtDeg(a.soft)}　<span class="warn">不设阻力（可一直转）</span>`);
        return;
      }
      const rawSlow = a.soft + a.eqSlow;
      const rawFlick = a.soft + a.eqFlick;
      const slow = Math.min(rawSlow, CAP);
      const flick = Math.min(rawFlick, CAP);
      lines.push(
        `${label} 软边界 ${fmtDeg(a.soft)}　越界 ${fmtExcess(a.excess)}　`
        + `此刻回拽 <b>${a.pull.toFixed(1)}</b> °/s　r <b>${a.r.toFixed(1)}</b> /s`,
      );
      lines.push(
        `　　慢推 60°/s → <b>${fmtDeg(slow)}</b>　快甩 400°/s → <b>${fmtDeg(flick)}</b>`
        + (rawFlick > CAP ? '　<span class="warn">（已够到 ±89.5° 数学兜底）</span>' : ''),
      );
    };
    lines.push(`阶段 <b>${getStageName ? getStageName() : '?'}</b>　`
      + `平滑 ${i.smoothTime.toFixed(3)} → 快档 ${i.smoothTimeFast.toFixed(3)} s`
      + `（${i.fastSpeed}°/s 或 剩 ${i.fastRange}° 触发，dt≤${i.maxStep.toFixed(3)}）`);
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
