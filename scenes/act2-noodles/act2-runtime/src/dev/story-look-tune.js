// 视角限制 · 分阶段调参台（schema 纯数据）
//
// 用途：第二幕四状态（s0 / s1 / s2 / s3）各有一套视角参数，导演要逐段细调。
// 面板顶部一个下拉框选段，下面所有滑条直接改**数据表** `CONFIG.story.data.states[i].look`，
// 拖一下下一帧就生效（StoryLayer.apply 每帧把 state.look 写进 CONFIG.look）。
//
// ── 模型（2026-11-20 第五版：一个圆心 + 四条半径 + 一个超椭圆 + 一股阻力）──────
//   圆心 = "这一阶段该看的东西"，由 `centerRef` 从场景几何算出来
//          （S0 = 充电宝、S1 起 = 面碗）。
//   边界 = |Δyaw/左右半径|^p + |Δpitch/上下半径|^p = 1
//          p=2 椭圆 / p=4 圆角矩形（默认）/ p≥64 ≈ 矩形（= 第四版分轴行为，留作 A/B）。
//   边界之内完全没有力（1:1 纯跟随）；出了边界只有**一股**沿径向的弹簧，
//   速率 r × 越界深度。平衡点 E* = 手速/r —— **线性，没有天花板**。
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

const CENTER_OPTIONS = [
  { label: '充电宝（S0 默认）', value: 'charge' },
  { label: '面碗（S1 起默认）', value: 'noodles' },
  { label: '自定义（用下面的角度）', value: '' },
];

export const STAGE_LOOK_SCHEMA = {
  groups: [
    {
      name: '调哪一段',
      items: [
        { type: 'note',
          text: 'S2S3 = 第 2 口和第 3 口共用同一套参数（面板会把值同步成两份）。\n'
              + '模型：边界是一个超椭圆，圆心是"这一阶段该看的东西"。边界内 1:1 纯跟随，\n'
              + '出界之后只有**一股**沿径向的力：每秒被拽回 r × 越界深度 度。\n'
              + '平衡点 = 手速 ÷ r：手快一倍就远一倍，**没有天花板**。' },
        { type: 'select', path: 'sel', label: '阶段', export: false,
          options: [{ label: STAGE_LABELS.s0, value: 's0' },
                    { label: STAGE_LABELS.s1, value: 's1' },
                    { label: STAGE_LABELS.s2, value: 's2' }] },
      ],
    },
    {
      name: '圆心 · 边界围着谁转（本阶段）',
      items: [
        { type: 'note',
          text: '圆心 = 玩家眼睛看向那件东西的方向。方位从场景几何算出来，不写死角度，\n'
              + '所以桌椅挪一点也不会悄悄错。切阶段时圆心是**滑过去**的（跟着状态渐变）。\n'
              + '想要"就以我现在看的方向为圆心"，点面板底部的按钮，它会切成自定义并写死角度。' },
        { type: 'select', path: 'look.centerRef', label: '圆心', options: CENTER_OPTIONS,
          hint: 'custom = 用 look.centerYawDeg / centerPitchDeg（底部按钮会写这两个数）' },
      ],
    },
    {
      name: '四条半径 · 边界从哪开始（本阶段）',
      items: [
        { type: 'note',
          text: '半径之内完全没有阻力（1:1 纯跟随）。越过之后才开始被拽。\n'
              + '这不是"极限"：超过它你还能继续转，只是要一直顶着那股力。\n'
              + '正轴方向上，这个模型和第四版的分轴模型**逐位一致**，所以正轴手感不会变。' },
        { path: 'look.upDeg', label: '向上半径', min: 0, max: 170, step: 0.5, fmt: 1, unit: '°',
          hint: '从圆心往上多少度开始被拽' },
        { path: 'look.downDeg', label: '向下半径', min: 0, max: 170, step: 0.5, fmt: 1, unit: '°',
          hint: '从圆心往下多少度开始被拽；给到 40° 以上基本等于"低头自由"' },
        { path: 'look.yawLeftDeg', label: '向左半径', min: 0, max: 360, step: 1, fmt: 0, unit: '°' },
        { path: 'look.yawRightDeg', label: '向右半径', min: 0, max: 360, step: 1, fmt: 0, unit: '°',
          hint: '左右可以不对称；360 基本等于"不限"' },
      ],
    },
    {
      name: '回拽 / 形状（本阶段）',
      items: [
        { type: 'note',
          text: '第五版起**只有一个 r**：边界只有一个，力也就只有一股。\n'
              + '斜着推不会再出现"两股力叠加"（旧版斜推的合成阻力是正轴的 1.3~1.6 倍）。\n'
              + '形状指数 p：2 = 正椭圆，4 = 圆角矩形（默认），≥64 ≈ 矩形。\n'
              + 'p 越小，角上收得越圆（"碗"的感觉越强）；p 越大，越接近第四版的方框。' },
        { path: 'look.pullR', label: '回拽速率 r', min: 0, max: 60, step: 0.1, fmt: 1, unit: '1/s',
          hint: 'r × 越界深度 = 度/秒。0 = 整条边界不设阻力。1.4 = 第一幕原值' },
        { path: 'look.shapeP', label: '形状指数 p', min: 2, max: 16, step: 0.5, fmt: 1,
          hint: '2 = 椭圆 / 4 = 圆角矩形 / 8 以上接近矩形' },
      ],
    },
    {
      name: '灵敏度 / 平滑（本阶段）',
      items: [
        { type: 'note',
          text: '灵敏度会**同时**影响平衡点：手速降一半，能过去的度数也一起降（线性、可预期）。\n'
              + '这是"S0 抬不起头"最省事的做法：半径压小 + 灵敏度压低。' },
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
          text: '手一快就切到另一个时间常数（这两个数以前是全局的，现在每段各自一套）。\n'
              + '想"边缘不变黏"，就把"平滑 · 大动作"调到和上面的基准一样。' },
        { path: 'look.smoothTimeFast', label: '平滑 · 大动作', min: 0, max: 0.4, step: 0.005, fmt: 3, unit: 's',
          hint: '甩视角时用的时间常数' },
        { path: 'look.fastSpeed', label: '快档阈值 · 角速度', min: 60, max: 2000, step: 10, fmt: 0, unit: '°/s' },
        { path: 'look.fastRange', label: '快档阈值 · 剩余角', min: 1, max: 60, step: 1, fmt: 0, unit: '°' },
        { path: 'look.maxStep', label: 'dt 上限', min: 0.01, max: 0.1, step: 0.005, fmt: 3, unit: 's',
          hint: '切后台/掉帧回来时，一帧最多吃掉多少时间' },
      ],
    },
    {
      name: '景深 · 本阶段（糊多少 / 对到哪）',
      items: [
        { type: 'note',
          text: '景深有两条独立的轴：**糊多少**（虚化上限）和**对到多远**（低头近点 / 抬头远点）。\n'
              + '「对焦点上的残留虚化」是个特别的东西：焦点处的模糊本来是恒 0（永远锐利），\n'
              + '加了它整幅都会蒙一层 —— S0 的"刚摔懵、看不清"就靠这个，S2 归零即回到第一幕。\n'
              + '脉冲只在 S0 开（吃完第一口取消）。配方不在这里：见 story-data 的 STORY.pulse.dof\n'
              + '（周期、明/糊交替的圆角、以及"清晰占比随电量涨"的锚点）。' },
        { path: 'dof.maxCoc', label: '虚化上限', min: 0, max: 12, step: 0.1, fmt: 1, unit: 'px',
          hint: '900p 基准像素；点云是硬方块，>9 会糊成泥' },
        { path: 'dof.base', label: '对焦点上的残留虚化', min: 0, max: 0.30, step: 0.005, fmt: 3,
          hint: '0 = 焦点绝对锐利（第一幕）；0.12 ≈ 1.1 px @ 上限 9' },
        { path: 'dof.pulseAmp', label: '吃多少脉冲', min: 0, max: 1, step: 0.05, fmt: 2,
          hint: 'S0 = 1；S1 起 = 0（吃完第一口取消）' },
        { path: 'dof.nearDist', label: '低头 · 最近对到', min: 0, max: 3, step: 0.05, fmt: 2, unit: 'm',
          hint: '0 = 跟着"眼→碗"的实时距离走（S2 起）。要用"钉死"请拖下面的 [钉死权重] —— 别再拿 nearDist=farDist 当暗号（松开时会穿过 0.2 m 的夹子，第 2 口会跳）' },
        { path: 'dof.farDist', label: '抬头 · 对到多远', min: 0.5, max: 20, step: 0.1, fmt: 1, unit: 'm',
          hint: '抬头平视时对到多远；近/远两侧对数插值' },
        { path: 'dof.pin', label: '钉死权重', min: 0, max: 1, step: 0.05, fmt: 2,
          hint: '0 = 跟俯仰走；1 = 完全钉在 [钉死距离]，抬头也不回焦（S1 吃完第一口 = 1）。中间值是对数空间交叉淡化，不会跳' },
        { path: 'dof.pinDist', label: '钉死距离', min: 0.2, max: 3, step: 0.05, fmt: 2, unit: 'm',
          hint: '钉死时对到多远（S1 = 1.15 m ≈ 桌面远端）。pin=0 时不起作用' },
        { path: 'dof.pitchNear', label: '开始往近处收 · 俯角', min: -30, max: 30, step: 1, fmt: 0, unit: '°' },
        { path: 'dof.pitchFar', label: '完全收到近处 · 俯角', min: 0, max: 80, step: 1, fmt: 0, unit: '°' },
        { path: 'dof.nearK', label: '近侧曲线', min: 0, max: 1.2, step: 0.01, fmt: 2,
          hint: '近处（手/桌沿）糊得多快' },
        { path: 'dof.farK', label: '远侧曲线', min: 0, max: 6, step: 0.01, fmt: 2,
          hint: '远处（街/人）糊得多慢；1.4 是"物理远侧"的默认，4 是"焦点钉死 + 桌沿外立刻糊满"' },
        { path: 'dof.smooth', label: '焦点跟随', min: 0, max: 0.8, step: 0.01, fmt: 2, unit: 's',
          hint: '越大越"对不上焦"（S0 = 0.40，转头要等一下才清楚）' },
      ],
    },
    {
      name: '脉冲 · 清晰/模糊（全局，不随段）',
      items: [
        { type: 'note',
          text: '这一组**四段共用**。脉冲 = 「清晰一段 + 模糊一段」循环，两段时长都随电量变：\n'
              + '电量 0% 用「初始值」，到「映射终点电量」（默认 5%）用「结束值」，中间线性；\n'
              + '超过终点直接按结束值，不再变化。\n'
              + '吃完第一口时，这一段的「吃多少脉冲」会在**一口面之内（5.2 s）**降到 0 —— 吃完就没有脉冲感了。' },
        { path: 'pulse.dof.clearSec.from', label: '清晰时长 · 电量0', min: 0.1, max: 5, step: 0.05, fmt: 2, unit: 's',
          hint: '一开始清晰能停多久（之前 0.6 s 太短，现在 1.4 s）' },
        { path: 'pulse.dof.clearSec.to', label: '清晰时长 · 电量5', min: 0.1, max: 5, step: 0.05, fmt: 2, unit: 's',
          hint: '比初始值大 = 电越多越清楚' },
        { path: 'pulse.dof.blurSec.from', label: '模糊时长 · 电量0', min: 0.1, max: 6, step: 0.05, fmt: 2, unit: 's' },
        { path: 'pulse.dof.blurSec.to', label: '模糊时长 · 电量5', min: 0.1, max: 6, step: 0.05, fmt: 2, unit: 's',
          hint: '比初始值小 = 电越多糊得越少' },
        { path: 'pulse.dof.clearBase', label: '清晰那一刻的残留', min: 0, max: 0.4, step: 0.005, fmt: 3,
          hint: '0 = 那一刻完全锐利' },
        { path: 'pulse.dof.blurBase', label: '模糊那一刻的残留', min: 0.05, max: 0.8, step: 0.01, fmt: 2,
          hint: '× 该段虚化上限（S0 = 9 px，0.6 ≈ 5.4 px）' },
        { path: 'pulse.dof.edge', label: '交界柔和度', min: 0.005, max: 1, step: 0.005, fmt: 3,
          hint: '占一个周期：小 = 眨眼，大 = 呼吸，1.0 = 抹平成"没有脉冲"（峰值也会一起降）' },
        { path: 'pulse.dof.spanBattery', label: '映射终点电量', min: 1, max: 20, step: 0.5, fmt: 1, unit: '%',
          hint: '0 → 这个值 线性；超过就夹在结束值' },
        { path: 'pulse.dof.phaseSec', label: '相位偏移', min: 0, max: 6, step: 0.1, fmt: 2, unit: 's',
          hint: '0 = t=0 落在"最清楚"那一刻' },
      ],
    },
    {
      name: '暗角 · 本阶段',
      items: [
        { type: 'note',
          text: '暗角 = 屏幕边缘那圈暖黑。两条轴：**压多黑**（strength）和**从哪儿开始压**（inner）。\n'
              + 'inner 越小，隧道越窄（S0 就是靠这个 + 更黑，做出"视野被挤住"）。\n'
              + '呼吸（pulseAmp）：和景深共用同一个时钟，默认**错开半拍** —— 景深最清楚的那一刻暗角最黑。' },
        { path: 'vig.strength.from', label: '压多黑 · 电量0', min: 0, max: 2, step: 0.01, fmt: 2,
          hint: '超过 1 = 边缘直接压到纯黑（梯度变硬，颜色会往暖黑再挤一点）' },
        { path: 'vig.strength.to', label: '压多黑 · 电量5', min: 0, max: 2, step: 0.01, fmt: 2,
          hint: '比初始值小 = 电越多视野越放得开' },
        { path: 'vig.inner', label: '从哪儿开始压', min: 0.2, max: 1.6, step: 0.01, fmt: 2,
          hint: '1.0 = 屏幕边缘；0.5 ≈ 从画面中间就开始压（隧道很窄）' },
        { path: 'vig.pulse.amp', label: '吃多少呼吸', min: 0, max: 1, step: 0.01, fmt: 2,
          hint: '呼吸**从最黑往下**松：0.4 ⇒ 松到 60%；1.0 = 松到全亮' },
        { path: 'vig.spanBattery', label: '电量映射终点', min: 1, max: 20, step: 0.5, fmt: 1, unit: '%',
          hint: '0 → 这个值 线性；超过就夹在"电量5"那一端的值' },
      ],
    },
    {
      name: '吃面明暗过渡（全局，不随段）',
      items: [
        { type: 'note',
          text: '点击【吃面】→ 先**压暗**（前倾、脸挡住光）→ 吃进去那一下**冲高** → 保持到镜头回正\n'
              + '→ 再落回。数值是**加到**电量映射上的增量（不是倍率），所以"暗多少"是可读的绝对量。\n'
              + '原来那个 ×1.06 的乘法系数在画面上等于没有，2026-11-21 换成这个包络。' },
        { path: 'bite.pre.sec', label: '压暗用时', min: 0.1, max: 2, step: 0.05, fmt: 2, unit: 's' },
        { path: 'bite.pre.bright', label: '压暗 · 亮度', min: -0.4, max: 0, step: 0.005, fmt: 3,
          hint: '负值 = 比电量底色更暗。−0.10 ≈ 暗一成' },
        { path: 'bite.pre.warmth', label: '压暗 · 暖度', min: -0.2, max: 0.2, step: 0.005, fmt: 3 },
        { path: 'bite.pre.lift', label: '压暗 · 暗部', min: -0.2, max: 0.2, step: 0.005, fmt: 3 },
        { path: 'bite.peak.sec', label: '冲到最亮用时', min: 0.2, max: 4, step: 0.05, fmt: 2, unit: 's' },
        { path: 'bite.peak.bright', label: '最亮 · 亮度', min: 0, max: 0.4, step: 0.005, fmt: 3,
          hint: '0.12 ≈ 比电量底色亮一成二。和上面"压暗"的差值就是这一口的明暗落差' },
        { path: 'bite.peak.warmth', label: '最亮 · 暖度', min: -0.2, max: 0.3, step: 0.005, fmt: 3 },
        { path: 'bite.peak.lift', label: '最亮 · 暗部', min: -0.2, max: 0.3, step: 0.005, fmt: 3 },
        { path: 'bite.settle.sec', label: '落回用时', min: 0.2, max: 3, step: 0.05, fmt: 2, unit: 's' },
        { path: 'bite.settle.bright', label: '落回到 · 亮度', min: -0.1, max: 0.2, step: 0.005, fmt: 3,
          hint: '0 = 回到电量底色（推荐，不累积）；正数 = "吃完永久亮一点"' },
        { path: 'bite.settle.warmth', label: '落回到 · 暖度', min: -0.1, max: 0.2, step: 0.005, fmt: 3 },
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
  if (states[2].dof) states[3].dof = { ...states[2].dof };
  if (states[2].vig) {
    states[3].vig = {
      ...states[2].vig,
      strength: { ...states[2].vig.strength },
      pulse: { ...(states[2].vig.pulse || {}) },
    };
  }
}

/**
 * [圆心 = 当前朝向]：把这一段的圆心钉死成玩家现在看的方向。
 *
 * 为什么要这个按钮：`centerRef` 只能引用"场景里的某件东西"。想围着别的地方转
 * （比如"就围着我刚看到的那扇窗户"）时，切到自定义 + 写死两个角度最省事。
 */
export function grabCenter(sel, states, view) {
  const s = states[stageIndex(sel, states.length)];
  if (!s || !view) return;
  const D = 180 / Math.PI;
  s.look.centerRef = '';
  s.look.centerYawDeg = +(view.yaw * D).toFixed(2);
  s.look.centerPitchDeg = +(view.pitch * D).toFixed(2);
  syncStage(sel, states);
}

const D2R = Math.PI / 180;
const fmtDeg = (v) => (Number.isFinite(v) ? `${v.toFixed(1)}°` : '∞');

/**
 * 每帧读数：把"圆心在哪、你在它的哪一侧、越界多少、往各方向推会停在哪"摊开。
 *
 * 两个参考手速：60°/s（慢慢看）、400°/s（用力甩）。
 * 线性弹簧下这两个数的比值恒等于 400/60 ≈ 6.7 —— 这就是"没有天花板"的直观证据：
 * r 只改变整体远近，不改变快慢的比例。
 */
export function makeStageStatus(look, getStageName, getCenterLabel, getInfo) {
  return () => {
    if (!look || !look.limitInfo) return '（情节层未启用？用 ?tune=stage 打开）';
    const i = look.limitInfo();
    const lines = [];
    const name = getCenterLabel ? getCenterLabel() : '';
    lines.push(`阶段 <b>${getStageName ? getStageName() : '?'}</b>　`
      + `圆心 <b>${name}</b> ${i.center.yaw.toFixed(1)}° / ${i.center.pitch.toFixed(1)}°`);
    const side = i.rel.dx >= 0 ? '右' : '左';
    const vert = i.rel.dy >= 0 ? '上' : '下';
    lines.push(`你相对圆心 ${side} <b>${Math.abs(i.rel.dx).toFixed(1)}°</b> · `
      + `${vert} <b>${Math.abs(i.rel.dy).toFixed(1)}°</b>`
      + `　越界 <b>${i.pen > 0 ? i.pen.toFixed(2) + '°' : '0（边界内，没有力）'}</b>`);
    lines.push(`半径 上 ${i.radii.up.toFixed(0)}° 下 ${i.radii.down.toFixed(0)}° `
      + `左 ${i.radii.left.toFixed(0)}° 右 ${i.radii.right.toFixed(0)}°　`
      + `p <b>${i.p.toFixed(1)}</b>　r <b>${i.r.toFixed(1)}</b> /s`);
    if (i.r > 0) {
      lines.push(`慢推 60°/s 停：上 +${(i.reach.up.slow - i.center.pitch).toFixed(1)}° `
        + `下 −${(i.center.pitch - i.reach.down.slow).toFixed(1)}° `
        + `左 ${i.reach.left.slow.toFixed(1)}° 右 ${i.reach.right.slow.toFixed(1)}°（从圆心量）`);
      lines.push(`快甩 400°/s 停：上 +${(i.reach.up.flick - i.center.pitch).toFixed(1)}° `
        + `下 −${(i.center.pitch - i.reach.down.flick).toFixed(1)}° `
        + `左 ${i.reach.left.flick.toFixed(1)}° 右 ${i.reach.right.flick.toFixed(1)}°`);
      lines.push(`绝对俯仰：抬头到 <b>${fmtDeg(i.reach.up.slow)}</b>（快甩 ${fmtDeg(i.reach.up.flick)}）`
        + `　低头到 <b>${fmtDeg(i.reach.down.slow)}</b>`
        + (i.reach.up.clipped || i.reach.down.clipped ? '　<span class="warn">（已够到 ±89.5° 数学兜底）</span>' : ''));
    } else {
      lines.push('<span class="warn">r = 0：整条边界不设阻力（只有 ±89.5° 数学兜底）</span>');
    }
    if (i.pull > 0.05) {
      lines.push(`<span class="warn">回拽中：${i.pull.toFixed(1)} °/s `
        + `（俯仰 ${i.pullPitch.toFixed(1)} / 左右 ${i.pullYaw.toFixed(1)}）</span>`);
    }
    lines.push(`平滑 ${i.smoothTime.toFixed(3)} → 快档 ${i.smoothTimeFast.toFixed(3)} s`
      + `（${i.fastSpeed}°/s 或 剩 ${i.fastRange}° 触发，dt≤${i.maxStep.toFixed(3)}）`);
    // —— 景深读数：这一段到底糊不糊，看这四个数 ——
    const inf = getInfo ? getInfo() : null;
    if (inf && inf.dof) {
      const d = inf.dof;
      lines.push(`景深 上限 <b>${d.maxCoc}</b> px　残留 <b>${d.base}</b>　`
        + `焦点 <b>${d.focus == null ? '—' : d.focus.toFixed(2) + ' m'}</b>　远 ${d.farDist} m`);
      if (d.pulse) {
        lines.push(`<span class="warn">脉冲 ${d.pulse.k.toFixed(2)}`
          + `（清晰 ${d.pulse.clearSec}s / 模糊 ${d.pulse.blurSec}s · 占比 ${Math.round(d.pulse.duty * 100)}%`
          + ` · 强度 ×${d.pulse.amp} · 电量推到 ${Math.round(d.pulse.u * 100)}%）</span>`);
      }
    }
    // —— 暗角读数：底数 / 隧道起点 / 此刻真正下发的值 ——
    if (inf && inf.vig) {
      const v = inf.vig;
      lines.push(`暗角 压多黑 <b>${v.from}</b>→<b>${v.to}</b>（电量推到 ${Math.round((v.u ?? 0) * 100)}%`
        + ` ⇒ 底 <b>${v.base}</b>）　起点 ${v.inner.toFixed(2)}　呼吸 ×${v.pulseAmp}`
        + (v.pulse ? `（k ${v.pulse.k.toFixed(2)} → 下发 <b>${v.pulse.total.toFixed(2)}</b>）` : ''));
    }
    // —— 吃面明暗：此刻的包络增量 + 真正进了 channels 的值 ——
    if (inf && inf.biteLight) {
      const b = inf.biteLight, c = inf.channels || {};
      lines.push(`吃面明暗 <b>${b.on ? b.phase : '已关（?biteLight=0）'}</b>`
        + (b.t != null ? `（点击后 ${b.t.toFixed(2)} s）` : '')
        + `　增量 亮 ${b.bright >= 0 ? '+' : ''}${b.bright}`
        + ` 暖 ${b.warmth >= 0 ? '+' : ''}${b.warmth}`
        + ` 暗部 ${b.lift >= 0 ? '+' : ''}${b.lift}`
        + `　⇒ 下发 亮 <b>${c.bright ?? '—'}</b> 暖 ${c.warmth ?? '—'} 暗部 ${c.lift ?? '—'}`);
    }
    // —— 聆听：每个槽此刻能不能点 + 为什么（规则在 core/listen-rules.js） ——
    if (inf && inf.listen && inf.listen.rows && inf.listen.rows.length) {
      const tag = (r) => {
        if (r.can) return `<b>${r.id}</b> 可听`;
        const why = r.reason === 'gap' ? `冷却 ${r.leftSec}s`
          : r.reason === 'seg' ? '不在讨论段'
          : r.reason === 'round1' ? '第一次未听'
          : r.reason === 'done' ? '已听完'
          : r.reason === 'stage' ? '状态未到'
          : r.reasonText || r.reason;
        return `${r.id} <span class="warn">${why}</span>`;
      };
      lines.push('聆听 ' + inf.listen.rows.map(tag).join('　'));
      const seg = inf.listen.seg || {};
      const segTxt = Object.entries(seg).map(([k, v]) => `${k.replace(/^npc_/, '')}:${v || '—'}`).join(' ');
      if (segTxt) lines.push(`动作段 ${segTxt}`);
    }
    return lines.join('\n');
  };
}
