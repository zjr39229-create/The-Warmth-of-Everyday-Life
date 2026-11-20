// 第二幕 · 情节交互数据表（纯数据 / 无 import）
//
// 这张表只描述「什么时候、什么条件下、发生什么」，不含任何执行逻辑。
// 落地时由 main.js 读它去驱动：视角限制 / 景深 / 暗角 / 音频清晰度 / 交互解锁 / 电量。
// 之所以单独一个文件、且不 import 任何东西：
//   ① node 可以直接 import 它做自检（test/story-states.test.mjs），不用跑浏览器；
//   ② 以后想把它换成 fetch 一份 JSON，只要导出同名对象即可，代码不用动。
//
// 设计口径（2026-11-20 与导演对齐，见 docs/STORY-CONFIG.md 与 肥鱼记忆库/第二幕交互规划.md）：
//   · 三口面 = 三道闸门：状态 s0→s3 由「已经吃了几口」推进；
//   · 电量 = 心力：充电 + 吃面 + 加料 + 聆听 都在回血；
//   · 亮/暖/暗部 = **电量的一次函数**（两个锚点定斜率），吃面另乘一个「吃满系数」；
//   · 状态切换是**渐变**：从点击【吃面】开始，到镜头回正后 0.5 s 结束；
//   · 电量 60% **只解锁「转场交互」**（现在用【凝视】占位），玩家点了才真正转场。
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
  stateBlend: {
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
        // ⚠ 2026-11-20 导演口径：**没有硬边界**。软边界只是"弹簧从哪开始"。
        //   输入永远 1:1；越过软边界后目标角每秒被拽回 `r × 越界量` 度（第一幕那条线性弹簧）。
        //   平衡点 E* = 手速/r：手快一倍就远一倍，**不会推到底就不动**。
        //   见 scene/look-limit.js。
        // 默认值下：慢推 60°/s → 越界 6°，快甩 400°/s → 越界 40°（抬头 4° 起算）
        softUpDeg: 4, softDownDeg: -50, softYawDeg: 30,
        pullUpR: 10,          // 抬头回拽速率（1/s）。r 越大越"抬不起头"
        pullDownR: 0,         // 低头不设阻力（碗在 −48°，必须给得出去）
        pullYawR: 8,          // 左右：慢推 → 37.5°，快甩 → 80°（看得见街，但停不住）
        sensScale: 0.45,      // × CONFIG.look.sens。压低手速 = 把两个平衡点一起压下来
        // ── 平滑 / 快档（每一态各自一套）──
        smoothTime: 0.22,     // 比默认 0.09 沉一倍多，转头"发涩"
        smoothTimeFast: 0.14, // 手快时切到它（比 0.22 利索，但不至于轻快）
        fastSpeed: 800,       // 输入角速度超过它（度/秒）就全用 fast
        fastRange: 15,        // 剩余角度超过它（度）也用 fast
        maxStep: 0.05,        // dt 上限（秒）
      },
      dof: { maxCoc: 9, farDist: 5.0, smooth: 0.35 },   // 糊，且远处也糊（>9 会糊成泥）
      vig: { strength: 0.62, pulse: { amp: 0.20, periodSec: 2.6, shape: 'breathe' } },
      audio: { clarity: 0.05, filter: 'muffled' },      // 只出 street 一条 bed，且闷
      interactions: ['powerbank', 'bowl'],
    },
    {
      id: 's1',
      bite: 1,
      label: '第 1 口 · 缓过来',
      look: {
        // 第 1 口：窗口放宽（低头 −60、左右 ±80），回拽变松，仍然是"推得动但不轻快"
        // 慢推 60°/s → 抬头越界 15°（绝对 41°）、左右 20°（绝对 100°）
        softUpDeg: 26, softDownDeg: -60, softYawDeg: 80,
        pullUpR: 4, pullDownR: 0, pullYawR: 3,
        sensScale: 0.70,
        smoothTime: 0.14,
        smoothTimeFast: 0.11,
        fastSpeed: 800,
        fastRange: 15,
        maxStep: 0.05,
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
        // 第 2 口：恢复默认手感（只有到边缘才明显发沉）。左右不设窗口（360 = 不限）
        // r = 1.4 就是第一幕那个数：慢推 60°/s 只越界 43°，基本不挡人
        softUpDeg: 40, softDownDeg: -70, softYawDeg: 360,
        pullUpR: 1.4, pullDownR: 0, pullYawR: 0,
        sensScale: 1,
        smoothTime: 0.09,
        smoothTimeFast: 0.09,
        fastSpeed: 800,
        fastRange: 15,
        maxStep: 0.05,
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
        // 第 3 口：与 S2 同（调参台拖 S2 会自动同步到 S3）
        softUpDeg: 40, softDownDeg: -70, softYawDeg: 360,
        pullUpR: 1.4, pullDownR: 0, pullYawR: 0,
        sensScale: 1,
        smoothTime: 0.09,
        smoothTimeFast: 0.09,
        fastSpeed: 800,
        fastRange: 15,
        maxStep: 0.05,
      },
      dof: { maxCoc: 7, farDist: 10, smooth: 0.2 },
      vig: { strength: 0.60, pulse: { amp: 0, periodSec: 2.6, shape: 'breathe' } },
      audio: { clarity: 1.0, filter: 'clear' },          // + music
      // 面已经吃完：面条不再进列表；转场交互（凝视）由 gates + actTransition 控制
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
      note: '2 分钟正好 30%。只充电不交互，5 分钟（300 s）= 75%，也能过 60% 的转场线。',
    },

    // 其它来源（都要求"缓慢增加"，不许一步跳）
    gains: {
      bite:   { amount: 4,    spread: 'bite-window' },              // 一口 5.2 s 内匀速涨 4%
      saucer: { amount: 0.1,  spread: 'sec', sec: 2.0 },             // 加一次料 0.1%（5 次 = 0.5%）
      tissue: { amount: 0 },                                        // 纸巾不加（只是抚慰，不回复心力）
      listen: { total: 18, distribute: 'even-over-slots', spread: 'listen-audio' },  // 5 槽 → 每槽 3.6%
    },

    // 电量 60%：**只解锁「转场交互」**，解锁不等于转场（见 actTransition）
    transitionAt: 60,

    // —— 电量 → 亮/暖/暗部：一次函数（导演口径：算斜率，不要曲线表） ——
    // 两个锚点：
    //   电量 0%  → 现在的入场观感            bright 0.700 / warmth 0.000 / lift 0.000
    //   电量 70% → 现在「第三口面结束」的观感  bright 1.010 / warmth 0.250 / lift 0.180
    // 70 是**映射标签**，不是"第三口吃完那一刻的实际电量"（那时只有 ~30%）；
    // 想要"第三口结束就达到现在的暖度"，把下面的 at: 70 改成 at: 30 即可，代码不用动。
    map: {
      mode: 'linear',            // 'linear' = 用 anchors 算斜率；'curve' = 用 keys 关键帧（扩展位，暂不用）
      anchors: [
        { at: 0,  bright: 0.700, warmth: 0.000, lift: 0.000 },
        { at: 70, bright: 1.010, warmth: 0.250, lift: 0.180 },
      ],
      // 由 anchors 现算，不落盘（这里写出来是给不跑代码的人看）：
      //   bright = 0.700 + 0.004428571 × B
      //   warmth = 0.000 + 0.003571429 × B
      //   lift   = 0.000 + 0.002571429 × B
      //   B=60 → 0.966 / 0.214 / 0.154；B=100 → 1.143 / 0.357 / 0.257
      clamp: { min: 0, max: null },   // 上限不夹：>70 继续线性长（电量本身在 100 处封顶）
      keys: null,                     // mode:'curve' 时才用，格式同 anchors
    },

    // 吃面时的「吃满系数」：乘在上面三个值上（导演口径：叠加在亮度暖度上）
    biteFactor: {
      amp: 0.06,                  // 吃满时 ×1.06
      rampTo: 'eat:done',         // 点击【吃面】→ eat:done（3.6 s）平滑涨到满
      holdTo: 'eat:free',         // 保持到镜头回正（5.2 s）
      releaseSec: 1.3,            // 之后 1.3 s 落回 1.0（和回位同步）
      appliesTo: ['bright', 'warmth', 'lift'],
      note: '它是**乘法系数**，不是加电量：电量决定底色，它是"吃这一口那一下"的瞬时增强。',
    },

    note: '收支核算：充电 30 + 三口面 12 + 加料 0.5 + 聆听 18 = 60.5%（比"2 分钟正好 60%"多 0.5%）。'
        + '若要严格 60.0%，把加料改成 0.08%/次，或把聆听总盘子改成 17.5%。',
  },

  // ---------------------------------------------------------------- 3. 闸门（谁能点 / 什么时候）
  // 未解锁时的表现（导演口径）：既不高亮白框，也不出现交互键 —— 等于不存在。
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
    // 转场交互（占位：凝视）：电量 60% 且蒸汽满。60% 只解锁，不等于转场。
    { id: 'transition', item: 'steam', when: [{ batteryAtLeast: 60 }, { steamAtLeast: 0.98 }],
      note: '两项都要：电量到 60%（心力够）且蒸汽满（画面准备好了）' },
  ],
  gateSchema: {
    // 条件 DSL —— 落地时由 evaluateGate(when, ctx) 解释，加新条件只要加一个分支
    batteryAtLeast: '电量 >= v（%）',
    sinceEntrySec: '入场动画结束后经过的秒数',
    sinceBiteEndSec: '第 of 口结束（eat:free）后经过的秒数',
    stateAtLeast: '当前状态 >= 该 id（按 states 顺序）',
    steamAtLeast: '蒸汽通道 >= v（0..1）',
  },

  // ---------------------------------------------------------------- 4. 转场交互（占位）
  // 60% 解锁的那个交互。现在用【凝视】实现，队内转场负责人接手后只换 impl。
  actTransition: {
    interactId: 'steam',        // 复用现有的 steam 交互项（outline/提示已通）
    label: '凝 视',
    impl: 'gaze',               // 'gaze' = 现有的推镜+泛白+ending:done；将来可换成别的
    owner: '队内转场负责人（本幕不实现 2→3 幕的转场本身）',
    onTrigger: 'ending',        // 触发后交给谁：ending（现有效果）
    note: '电量 60% 只解锁这个交互；玩家点了才走。替换实现 = 改 impl + onTrigger 两个字段。',
  },

  // ---------------------------------------------------------------- 5. 聆听（NPC 多轮）
  listen: {
    label: '聆 听',            // 交互提示文案（占位，导演可改）
    fallbackSec: 3,            // 音频没到位时的静默占位时长（不阻塞流程）
    camera: {
      lockGain: 1.6,        // dofFocusOn 的虚化放大倍率
      dollyInM: 0.35,       // 轻微拉近多少米（朝 NPC）
      dollyInSec: 1.2,
      returnSec: 1.4,       // 听完缓慢拉回
      inputLocked: true,    // 聆听期间鼠标不控制视角（和吃面一样）
    },
    subtitle: false,        // 暂时不做字幕
    // 每槽电量 = gains.listen.total / slots.length（槽数变了自动均分这 18%）
    //
    // 成组：`npc` 写成数组 = 这几具是**一个整体**（点谁都接着放这个组的下一段）。
    // 「蓝袄小伙 + 黄袄姑娘」共享 2 段聆听 → pair-1 / pair-2 的 npc 数组都写这两具。
    //
    // pending: true = 这具 NPC 还没接进 props.json（NPC 系统正在改）；运行时自动跳过，
    //   自检也不会因此报错。资产到位后删掉 pending 即可。
    slots: [
      { id: 'auntie-1', npc: 'npc_noodle_cook', audio: './audio/listen_auntie_1.ogg',
        note: '煮面阿姨 第 1 段' },
      { id: 'auntie-2', npc: 'npc_noodle_cook', audio: './audio/listen_auntie_2.ogg',
        note: '煮面阿姨 第 2 段' },
      { id: 'pair-1', npc: ['npc_blue_hoodie', 'npc_yellow_jacket'], group: 'pair',
        audio: './audio/listen_pair_1.ogg',
        note: '蓝袄小伙 + 黄袄姑娘 = 一个整体，第 1 段（点哪一具都算）' },
      { id: 'pair-2', npc: ['npc_blue_hoodie', 'npc_yellow_jacket'], group: 'pair',
        audio: './audio/listen_pair_2.ogg',
        note: '蓝袄小伙 + 黄袄姑娘 第 2 段' },
      { id: 'child-1', npc: 'child_01', audio: './audio/listen_child_1.ogg',
        note: '小孩子 第 1 段' },
    ],
    // 可选：某一轮想晚点才可听，给这一槽加 when（语法同 gates）
    roundGate: null,
    note: '一具 NPC（或一个组）的所有槽都放完 → 不再显示【聆听】、不再亮白框。'
        + '加更多聆听只需要在 slots 里加行（电量自动均分，不用改代码）。',
  },

  // ---------------------------------------------------------------- 6. 蒸汽
  steam: {
    // 每吃完一口抬一档（从该口 eat:free 起，sec 秒内涨上去）
    steps: [
      { afterBite: 1, to: 0.10, sec: 3.0 },
      { afterBite: 2, to: 0.30, sec: 3.0 },
    ],
    // 第三口之后：30% → 100% 缓慢淡入
    afterLastBite: { from: 0.30, to: 1.00, sec: 9.0, ease: 'smoothstep' },
    note: '旧的 gaze.steamIdle(0.55) 与 ending 里 steam→1.0 的 ramp 会被这张表接管。',
  },

  // ---------------------------------------------------------------- 7. UI（占位）
  ui: {
    battery: {
      show: true,
      where: 'hud',             // 'hud' = 先塞进左上角文本；'bar' = 将来做细电量条
      format: '{value}%',       // 占位；UI 由导演后续接手
      note: '电量 = 心力，需要被看见，否则"回血"只有画面变亮一条反馈。',
    },
  },
};
