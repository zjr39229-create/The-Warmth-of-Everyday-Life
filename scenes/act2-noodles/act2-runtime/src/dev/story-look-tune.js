// 视角限制 · 分阶段调参台（schema 纯数据）
//
// 用途：第二幕四状态（s0 / s1 / s2 / s3）各有一套视角参数，导演要逐段细调。
// 面板顶部一个下拉框选段，下面所有滑条直接改**数据表** `CONFIG.story.data.states[i].look`，
// 拖一下下一帧就生效（StoryLayer.apply 每帧把 state.look 写进 CONFIG.look）。
//
// 单位约定（和 look-tune.js 不同，这里**一律用度**）：
//   数据表里存的就是 `*Deg`，所以面板不需要 scale 换算，拖多少写多少。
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
              + '「越界指数阻尼」：超过软边界之后，鼠标输入按 e^(−edgeK × 超出度数) 衰减，\n'
              + '所以越推越沉、但永远推不到停点（没有撞墙）。edgeK = 0 退回旧的"硬帽"行为。' },
        { type: 'select', path: 'sel', label: '阶段', export: false,
          options: [{ label: STAGE_LABELS.s0, value: 's0' },
                    { label: STAGE_LABELS.s1, value: 's1' },
                    { label: STAGE_LABELS.s2, value: 's2' }] },
      ],
    },
    {
      name: '边界与阻尼（本阶段）',
      items: [
        { path: 'look.comfortDeg', label: '软边界 · 抬头', min: -20, max: 85, step: 0.5, fmt: 1, unit: '°',
          hint: '超过这个仰角开始发沉（指数阻尼的起点）' },
        { path: 'look.comfortDownDeg', label: '软边界 · 低头', min: -89, max: 0, step: 0.5, fmt: 1, unit: '°',
          hint: '向下也设软边界；不设（= pitchMin）就只在最低点硬停' },
        { path: 'look.edgeK', label: '越界阻尼 edgeK', min: 0, max: 0.6, step: 0.005, fmt: 3, unit: '1/°',
          hint: '超 5° → ×e^(−0.2×5)=0.37（0.2 时）；0 = 关闭指数阻尼，退回旧硬帽' },
        { path: 'look.pitchMinDeg', label: '低头极限（硬）', min: -89, max: 0, step: 0.5, fmt: 1, unit: '°',
          hint: '数学安全边界，一般靠阻尼就到不了' },
        { path: 'look.pitchMaxDeg', label: '抬头极限（硬）', min: 0, max: 89, step: 0.5, fmt: 1, unit: '°',
          hint: '同上：这是"fwd 与 UP 平行"之前的安全线，不是手感线' },
        { path: 'look.overshootDeg', label: '旧硬帽（仅 edgeK=0）', min: 0, max: 80, step: 0.5, fmt: 1, unit: '°',
          hint: 'edgeK > 0 时不生效，留着给旧模式对照' },
        { path: 'look.yawRangeDeg', label: '左右转头范围', min: 0, max: 360, step: 5, fmt: 0, unit: '°',
          hint: '0 = 锁死不转；拖到最大 360 等于不限（>0 且 <360 才限制）' },
      ],
    },
    {
      name: '灵敏度 / 平滑（本阶段）',
      items: [
        { path: 'look.sensScale', label: '灵敏度倍率', min: 0.1, max: 2, step: 0.01, fmt: 2, unit: '×',
          hint: '× CONFIG.look.sens（基准 0.002 rad/px）' },
        { path: 'look.smoothTime', label: '平滑时间常数', min: 0, max: 0.4, step: 0.005, fmt: 3, unit: 's',
          hint: '越大越"重"；0 = 立刻跟随' },
      ],
    },
    {
      name: '全局（不随阶段变）',
      items: [
        { type: 'note', text: '下面这几项写在 CONFIG.look 上，四段共用 —— 情节层不会覆盖它们。' },
        { path: 'global.pitchReturn', label: '抬头回漂速率', min: 0, max: 6, step: 0.1, fmt: 1, unit: '/s',
          hint: '松手后自己滑回软边界的速度（第一幕 1.4）；0 = 不回漂' },
        { path: 'global.smoothTimeFast', label: '平滑·大动作', min: 0, max: 0.3, step: 0.005, fmt: 3, unit: 's' },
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
