// 第二幕 · 情节交互数据表（纯数据 / 无 import）
//
// 这张表只描述「什么时候、什么条件下、发生什么」，不含任何执行逻辑。
// 落地时由 main.js 读它去驱动：视角限制 / 景深 / 暗角 / 音频清晰度 / 交互解锁 / 电量。
// 之所以单独一个文件、且不 import 任何东西：
//   ① node 可以直接 import 它做自检（test/story-states.test.mjs），不用跑浏览器；
//   ② 以后想把它换成 fetch 一份 JSON，只要导出同名对象即可，代码不用动。
//
// 设计口径（2026-11-20 与导演对齐，见 docs/STORY-CONFIG.md）：
//   · 三口面 = 三道闸门：状态 s0→s3 由「已经吃了几口」推进；
//   · 电量 = 心力：充电 + 吃面 + 加料 + 聆听 都在回血；亮/暖 = 电量曲线 × 吃面脉冲；
//   · 状态切换是**渐变**：从点击【吃面】那一刻开始，到镜头回正后 0.5 s 结束；
//   · 电量 60% 是 2→3 幕硬缝合转场的条件（由队内他人接手，本幕不发任何事件）。
//
// 约定：所有 *_Deg / *_Sec 的单位写在字段名里；null = 不限制。

export const STORY = {
  version: 1,

  // ---------------------------------------------------------------- 1. 状态机
  // 四状态是**表现层**：决定视角手感、景深、暗角、音频清晰度、哪些交互可用。
  // 状态由「吃了几口」推进（advance），不直接由电量推进 —— 电量只决定亮/暖。
  entry: {
    from: 'act2-entry-done',   // entry.js 播完入场时分发的浏览器事件
    batteryStart: 0,           // 卡片里手机在楼道上已经耗尽，第二幕从 0% 起
  },

  // 状态之间的过渡窗口（导演口径：不是突变的一帧）
  transition: {
    startOn: 'bite:click',                       // 点击【吃面】那一刻
    endAfter: { event: 'eat:free', sec: 0.5 },   // 镜头回正（eat:free）再 0.5 s
    ease: 'smoothstep',
    note: '一口面本身 5.2 s（CONFIG.eat 的 in/swap/end/hold/out 之和），所以整段过渡约 5.7 s。',
  },

  // 状态推进：吃满一口（镜头回正）才进下一态
  advance: {
    on: 'eat:free',
    by: 1,
    max: 3,
    note: '现在 main.js 是在 eat:done（3.6 s）里 bites++；落地时改成 eat:free（5.2 s），闸门计时与状态推进用同一个时刻。',
  },

  states: [
    {
      id: 's0',
      bite: 0,
      label: '刚跌落 · 0 口',
      look: {
        // 抬不起头：向上只能顶到 12°，松劲自己滑回 4°；向下留到 −60°（碗在 −48°，必须够得着）
        pitchMinDeg: -60, pitchMaxDeg: 10,
        comfortDeg: 4, overshootDeg: 8,
        sensScale: 0.45,        // × CONFIG.look.sens
        smoothTime: 0.22,       // 比默认 0.09 沉一倍多，转头"发涩"
        yawRangeDeg: 30,        // 相对初始朝向左后 30°，看不见街上的 NPC
      },
      dof: { maxCoc: 9, farDist: 5.0, smooth: 0.35 },   // 糊，且远处也糊（近 7 是硬上限，>9 会糊成泥）
      vig: { strength: 0.62, pulse: { amp: 0.20, periodSec: 2.6, shape: 'breathe' } },
      audio: { clarity: 0.05, filter: 'muffled' },      // 只出 street 一条 bed，且闷
      interactions: ['powerbank', 'bowl'],
    },
    {
      id: 's1',
      bite: 1,
      label: '第 1 口 · 缓过来',
      look: {
        pitchMinDeg: -70, pitchMaxDeg: 35,
        comfortDeg: 26, overshootDeg: 20,
        sensScale: 0.70,
        smoothTime: 0.14,
        yawRangeDeg: 80,
      },
      dof: { maxCoc: 8, farDist: 8.0, smooth: 0.25 },
      vig: { strength: 0.60, pulse: { amp: 0, periodSec: 2.6, shape: 'breathe' } },   // 脉冲在这一态归零
      audio: { clarity: 0.40, filter: 'soft' },          // street + kitchen
      interactions: ['bowl', 'saucer', 'tissue'],
    },
    {
      id: 's2',
      bite: 2,
      label: '第 2 口 · 松下来',
      look: {
        pitchMinDeg: -70, pitchMaxDeg: 85,               // = 现在的默认手感
        comfortDeg: 40, overshootDeg: 50,
        sensScale: 1, smoothTime: 0.09,
        yawRangeDeg: null,
      },
      dof: { maxCoc: 7, farDist: 10, smooth: 0.2 },
      vig: { strength: 0.60, pulse: { amp: 0, periodSec: 2.6, shape: 'breathe' } },
      audio: { clarity: 0.72, filter: 'clear' },         // + voices
      interactions: ['bowl', 'saucer', 'tissue', 'listen'],
    },
    {
      id: 's3',
      bite: 3,
      label: '第 3 口 · 暖起来',
      look: {
        pitchMinDeg: -70, pitchMaxDeg: 85,
        comfortDeg: 40, overshootDeg: 50,
        sensScale: 1, smoothTime: 0.09,
        yawRangeDeg: null,
      },
      dof: { maxCoc: 7, farDist: 10, smooth: 0.2 },
      vig: { strength: 0.60, pulse: { amp: 0, periodSec: 2.6, shape: 'breathe' } },
      audio: { clarity: 1.0, filter: 'clear' },          // + music
      // 面已经吃完：面条不再进列表；蒸汽满了才可凝视（见 gates）
      interactions: ['saucer', 'tissue', 'listen', 'steam'],
    },
  ],

  // ---------------------------------------------------------------- 2. 电量（心力）
  battery: {
    start: 0,
    max: 100,

    // 充电：从插上充电宝那一刻起，按时间累计；插上之后不允许拔
    charge: {
      from: 'powerbank:attach',
      ratePerSec: 0.25,          // 320 s × 0.25 = 80%
      milestone80Sec: 320,
      irreversible: true,
      note: '2 分钟正好 30%。只充电不交互，5 分钟（300 s）= 75%，也能满足 60% 的转场条件。',
    },

    // 其它来源（都要求"缓慢增加"，不许一步跳）
    gains: {
      bite:   { amount: 4,    spread: 'bite-window' },              // 一口 5.2 s 内匀速涨 4%，不吃在 0.6 s 里一口吞
      saucer: { amount: 0.1,  spread: 'sec', sec: 2.0 },             // 加一次料 0.1%（5 次 = 0.5%）
      tissue: { amount: 0 },                                        // 纸巾不加（只是抚慰，不回复心力）
      listen: { total: 18, distribute: 'even-over-slots', spread: 'listen-audio' },  // 5 槽 → 每槽 3.6%
    },

    // 2→3 幕硬缝合的阈值（转场由队内他人接手；本幕只把电量算到这个数）
    transitionAt: 60,

    // 电量 → 亮/暖/暗部（这是**唯一**的亮度真相；吃面的那一下另乘一个脉冲）
    // 锚点线性插值；at 是电量百分数。
    curve: [
      { at: 0,   bright: 0.70, warmth: 0.00, lift: 0.00 },   // 刚跌落
      { at: 12,  bright: 0.78, warmth: 0.06, lift: 0.05 },   // 一口面之后
      { at: 30,  bright: 0.90, warmth: 0.16, lift: 0.12 },   // 两口面之后
      { at: 45,  bright: 0.98, warmth: 0.24, lift: 0.18 },
      { at: 60,  bright: 1.05, warmth: 0.30, lift: 0.22 },   // = 旧 mood 表的 b3mid，转场那一刻
      { at: 100, bright: 1.15, warmth: 0.42, lift: 0.34 },   // 听完全部 + 充满电的极限
    ],

    // 吃面那一口的瞬时脉冲：最终亮 = 电量曲线 × 脉冲
    bitePulse: { gain: 1.06, inSec: 0.6, outSec: 1.3 },

    note: '收支核算：充电 30 + 三口面 12 + 加料 0.5 + 聆听 18 = 60.5%（比"2 分钟正好 60%"多 0.5%）。'
        + '若要严格 60.0%，把加料改成 0.08%/次，或把聆听总盘子改成 17.5%。',
  },

  // ---------------------------------------------------------------- 3. 闸门（谁能点 / 什么时候）
  // 未解锁时的表现（导演口径）：既不高亮白框，也不出现【吃面】交互键 —— 等于不存在。
  gates: [
    { id: 'bowl-1', item: 'bowl', bite: 1, when: [{ batteryAtLeast: 3 }, { sinceEntrySec: 10 }],
      note: '充 12 s（3%）且入场满 10 s' },
    { id: 'bowl-2', item: 'bowl', bite: 2, when: [{ sinceBiteEndSec: 15, of: 1 }],
      note: '第 1 口结束（镜头回正）后 15 s' },
    { id: 'bowl-3', item: 'bowl', bite: 3, when: [{ sinceBiteEndSec: 20, of: 2 }],
      note: '第 2 口结束后 20 s' },
    { id: 'saucer', item: 'saucer', when: [{ stateAtLeast: 's1' }] },
    { id: 'tissue', item: 'tissue', when: [{ stateAtLeast: 's1' }] },
    { id: 'listen', item: 'listen', when: [{ stateAtLeast: 's2' }] },
    { id: 'steam',  item: 'steam',  when: [{ steamAtLeast: 0.98 }], note: '蒸汽满了才给【凝视】' },
  ],
  gateSchema: {
    // 条件 DSL —— 落地时由 evaluateGate(when, ctx) 解释，加新条件只要加一个分支
    batteryAtLeast: '电量 >= v（%）',
    sinceEntrySec: '入场动画结束后经过的秒数',
    sinceBiteEndSec: '第 of 口结束（eat:free）后经过的秒数',
    stateAtLeast: '当前状态 >= 该 id（按 states 顺序）',
    steamAtLeast: '蒸汽通道 >= v（0..1）',
  },

  // ---------------------------------------------------------------- 4. 聆听（NPC 多轮）
  listen: {
    camera: {
      lockGain: 1.6,        // dofFocusOn 的虚化放大倍率
      dollyInM: 0.35,       // 轻微拉近多少米（朝 NPC）
      dollyInSec: 1.2,
      returnSec: 1.4,       // 听完缓慢拉回
      inputLocked: true,    // 聆听期间鼠标不控制视角（和吃面一样）
    },
    subtitle: false,        // 暂时不做字幕
    // 每槽电量 = gains.listen.total / slots.length
    slots: [
      { id: 'boss-1',  npc: 'npc_boss',     audio: './audio/listen_boss_1.ogg' },
      { id: 'boss-2',  npc: 'npc_boss',     audio: './audio/listen_boss_2.ogg' },
      { id: 'child-1', npc: 'child_01',     audio: './audio/listen_child_1.ogg' },
      { id: 'guest-1', npc: 'npc_sit_01',   audio: './audio/listen_guest_1.ogg' },
      { id: 'guest-2', npc: 'npc_phone_01', audio: './audio/listen_guest_2.ogg' },
    ],
    // 可选：某一轮想晚点才可听，给这一槽加 when（语法同 gates）
    roundGate: null,
    note: '一具 NPC 的所有槽都放完 → 不再显示【聆听】、不再亮白框。'
        + '音频由队内同学做；文件没到之前，聆听按 3 s 静默占位（不阻塞流程）。',
  },

  // ---------------------------------------------------------------- 5. 蒸汽 / 凝视
  steam: {
    // 每吃完一口抬一档（从该口 eat:free 起，sec 秒内涨上去）
    steps: [
      { afterBite: 1, to: 0.10, sec: 3.0 },
      { afterBite: 2, to: 0.30, sec: 3.0 },
    ],
    // 第三口之后：30% → 100% 缓慢淡入
    afterLastBite: { from: 0.30, to: 1.00, sec: 9.0, ease: 'smoothstep' },
    gazeAtLeast: 0.98,
    note: '旧的 gaze.steamIdle(0.55) 与 ending 里 steam→1.0 的 ramp 会被这张表接管；'
        + '「凝视」本身仍走现有效果（推镜 + 泛白 + ending:done 事件）。',
  },
};
