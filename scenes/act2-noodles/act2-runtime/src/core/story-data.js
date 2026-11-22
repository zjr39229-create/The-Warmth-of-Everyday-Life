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
    // 一口面本身多长（= eat:free 的时刻）。**这里只是兜底值**：2026-11-21 起 story.onBiteStart(dur)
    // 会收到 main 由 play/eat-timeline.js 算出的真实时长（低头 0.6 + 回正 1.3 = 4.9 s，三口一致）。
    biteSec: 4.9,
    note: '一口面 4.9 s（低头 0.6 + 嗦面/粒子 3.0 + 回正 1.3），所以整段过渡约 5.4 s。'
        + '脉冲强度按 biteSec 收尾：吃完那一刻正好消失，不等过渡的尾巴。',
  },

  // 状态推进：吃满一口（镜头回正）才进下一态
  advance: {
    on: 'eat:free',
    by: 1,
    max: 3,
    note: '状态推进与闸门计时都用 eat:free（镜头回正）这一个时刻。'
        + '一口的时长由 play/eat-timeline.js 按音效窗口现算（2026-11-22：4.9 s），不写死。',
  },

  states: [
    {
      id: 's0',
      bite: 0,
      label: '刚跌落 · 0 口',
      look: {
        // 圆心 = 充电宝（导演 2026-11-20 指定：S0 的注意力在桌面那块充电宝上）。
        // 方位由 StoryLayer 按 `centerRef` 从场景几何算出来，这里不写死角度。
        centerRef: 'charge',
        // 四条半径（度，从圆心量起）。边界是超椭圆 |Δyaw/左右|^p + |Δpitch/上下|^p = 1。
        // 半径之内完全没有力（1:1 纯跟随），出了边界只有**一股**沿径向的弹簧，
        // 速率 r 乘越界深度；平衡点 E* = 手速/r，线性、没有天花板。
        upDeg: 32,            // 相对充电宝：抬头 32°（≈ 绝对方位 −20°，和第四版一致）
        downDeg: 40,          // 低头 40° → 到 −92°，被 ±89.5° 数学兜底接住 ⇒ 低头全程自由
        yawLeftDeg: 38,       // 左偏 38°（≈ 30.6°，和第四版左边界一致）
        yawRightDeg: 22,      // 右偏 22°
        pullR: 8,             // 唯一的回拽速率（导演 2026-11-21 定稿：8）
        shapeP: 4,            // 4 = 圆角矩形；2 = 正椭圆；≥64 ≈ 矩形（第四版行为）
        sensScale: 0.2,       // 手速压到 20%：平衡点跟着一起压下来（线性）
        // ── 平滑 / 快档（每一态各自一套）──
        smoothTime: 0.35,     // 很沉：转头明显"发涩"
        smoothTimeFast: 0.35, // 和基准一样 → 边缘不变黏
        fastSpeed: 500,
        fastRange: 15,
        maxStep: 0.03,
      },
      // —— 景深（2026-11-21 起按段）——
      // 这里只给**参数**；焦点距离由 gfx/stage.js 每帧按俯仰算（mode='auto'）。
      dof: {
        on: true,
        maxCoc: 9,          // 虚化上限（900p 像素）。点云是硬方块，>9 会糊成泥
        pin: 0,             // 不钉死：焦点跟着俯仰走
        pinDist: 1.15,      // pin=0 时不参与计算（写全是为了"四段 dof 键一致"）
        nearDist: 0.45,     // auto：低头时最近对到多远（米）；0 = 用实时碗距
        farDist: 4.0,       // auto：抬头时对到多远（米）
        pitchNear: 4,       // 低于这个俯角(°)开始往近处收焦点
        pitchFar: 26,       // 超过这个俯角(°)完全对到近处
        nearK: 0.7,         // 近侧曲线（手/桌沿糊得快；导演 2026-11-21 微调到 0.7）
        farK: 2.4,          // 远侧曲线（街/人糊得慢 → 更像镜头；导演 2026-11-21 微调到 2.4）
        base: 0.12,         // 常态残留虚化（脉冲不吃的那一半时间由它兜底）
        smooth: 0.40,       // 焦点跟随的时间常数（秒）；给人"对不上焦"的迟滞
        pulseAmp: 1,        // 吃多少 DOF 脉冲（1=全吃，0=不吃）。配方在 STORY.pulse.dof
      },
      vig: {
        // 压多黑：电量 0% → 5% 线性（超过 5% 取 5% 的值），和脉冲时长同一套映射。
        // 1.5 > 1：边缘会被压过暖黑、直接截到纯黑（导演 2026-11-21 定稿 1.5 → 0.9）
        strength: { from: 1.50, to: 0.90 },
        spanBattery: 5,
        inner: 0.60,        // 从半径多少开始压；1.0 = 屏幕边缘，越小隧道越窄
        pulse: { amp: 0.90 },   // 呼吸深度：从最黑往下松（0.9 ⇒ 1.5 ↔ 0.15）
      },
      audio: { clarity: 0.05, filter: 'muffled' },      // 只出 street 一条 bed，且闷
      interactions: ['powerbank', 'bowl'],
    },
    {
      id: 's1',
      bite: 1,
      label: '第 1 口 · 缓过来',
      look: {
        // 圆心 = 面碗（导演 2026-11-20 指定：第 1 口之后注意力回到自己碗里）。
        centerRef: 'noodles',
        upDeg: 56,            // 相对面碗：抬头 56° ≈ 绝对方位 +10°
        downDeg: 40,          // 低头 40° ≈ −86°（被 ±89.5° 兜底接住）⇒ 低头全程自由
        yawLeftDeg: 50,       // 左偏 50°
        yawRightDeg: 90,      // 右偏 90°（玩家从开场朝向进来时落在圆心右侧约 43°）
        pullR: 3,
        shapeP: 4,
        sensScale: 0.42,
        smoothTime: 0.26,
        smoothTimeFast: 0.26,
        fastSpeed: 550,
        fastRange: 20,
        maxStep: 0.04,
      },
      // 第 1 口之后：脉冲取消（pulseAmp 0），只留一点点"没完全回神"的柔
      //
      // ★ 2026-11-21 导演口径：吃完第一口，交互区就只剩这张桌子，所以焦点从
      //   "跟着碗/俯仰走"改成**钉在桌面远端**。
      //   为什么钉远端而不是钉桌面中心：桌面是斜的，眼到桌面的距离跨 0.40–1.15 m，
      //   一个球面对焦只能让一个圆环清晰；钉在远端（1.15）时整块桌面的 CoC 落到
      //   0.66–1.03 px（实测 p50 0.79 / p90 0.97），远端反而最先归零。
      //   farK 从 1.45 拉到 4：桌外最近点 1.30 m 就已经顶到 maxCoc，桌沿外侧
      //   15 cm 内完成"清楚 → 糊满"的过渡（farK 8 会硬得像抠图，实测对比度一样）。
      //   1.15 m 这个数的来历：姿态 B（吃面弯腰，眼位下压 27 cm）下桌面点云到眼的
      //   p99 距离；桌椅挪了/眼位改了，用 ?dofDbg 重读一次即可。
      //
      // ⚠ 2026-11-22 修：以前用 `nearDist === farDist = 1.15` 当"钉死"的暗号。
      //   但 s2 的 nearDist 是 0（= 用"眼→碗"实时距离），插值时 1.15 → 0 会**穿过**
      //   stage.js 里 0.2 m 的夹子 —— 实测第 2 口焦点会跌到 0.20 m（碗糊掉约 2 s），
      //   然后在 `nearDist > 0` 那一判断翻面的瞬间 0.20 → 0.43 硬跳 +112%。
      //   现在改成**显式权重** pin / pinDist：焦点 = exp(lerp(ln(自动), ln(pinDist), pin))，
      //   pin 从 1 平滑降到 0，两条曲线都是合法焦点距离，插值不会穿过 0。
      dof: {
        on: true,
        maxCoc: 8,
        pin: 1,             // ★ 1 = 钉死在 pinDist（俯仰不再回焦）
        pinDist: 1.15,      // 钉在桌面远端（姿态 B 下桌面点云到眼 p99）
        nearDist: 0,        // 与 s2/s3 一致：松开 pin 之后就是"跟着碗"（0 = 实时碗距）
        farDist: 10,
        pitchNear: 6,       // pin=0 时才参与计算
        pitchFar: 34,
        nearK: 0.12,        // 近侧：桌面近端 0.40 m 处的残留虚化（越小越整片平）
                            //   0.26 → 0.12 的依据：钉住 1.15 之后，近侧的 CoC 变成
                            //   (1.15−z)/1.15·nearK。0.26 时桌面近端 1.35 px、碗 1.2 px
                            //   （截图实测锐度 −10%）；0.12 时整块桌面 p50 0.79 / p99 1.03 px，
                            //   碗回到 0.5 px 以下 —— 桌外照旧满格 8 px，对比 7.21 px。
        farK: 4.0,          // 远侧：1.30 m 就到顶，桌外一圈立刻满格
        base: 0.05,
        smooth: 0.26,
        pulseAmp: 0,
      },
      vig: { strength: { from: 0.58, to: 0.58 }, spanBattery: 5, inner: 0.85, pulse: { amp: 0 } },      // 呼吸在这一态归零
      audio: { clarity: 0.40, filter: 'soft' },          // street + kitchen
      interactions: ['bowl', 'saucer', 'tissue'],
    },
    {
      id: 's2',
      bite: 2,
      label: '第 2 口 · 松下来',
      look: {
        // 圆心跟随面碗（与 S1 同）：恢复默认手感，左右基本放开
        centerRef: 'noodles',
        upDeg: 80,            // 抬头 80° ≈ 绝对方位 +35°（够到 ±89.5° 兜底，本来就该能看天）
        downDeg: 40,          // 低头 40° ≈ −86°（低头基本自由）
        yawLeftDeg: 180,      // 左右各 180° = 实际不限（p=4 时只有贴到上下极值才收窄）
        yawRightDeg: 180,
        pullR: 1.4,           // 1.4 = 第一幕原值
        shapeP: 4,
        sensScale: 0.7,
        smoothTime: 0.16,
        smoothTimeFast: 0.16,
        fastSpeed: 700,
        fastRange: 15,
        maxStep: 0.05,
      },
      // 恢复默认（= 第一幕观感）：虚化上限 7、平视对到 10 m、对焦点完全清晰
      dof: {
        on: true,
        maxCoc: 7,
        pin: 0,             // 不钉死（回到"跟着碗"）
        pinDist: 1.15,      // pin=0 时不参与计算（写全是为了"四段 dof 键一致"）
        nearDist: 0,        // 0 = 跟着"眼→碗"的实时距离走（低头看碗就是这个距离）
        farDist: 10,
        pitchNear: 7,
        pitchFar: 40,
        nearK: 0.20,
        farK: 1.40,
        base: 0,
        smooth: 0.20,
        pulseAmp: 0,
      },
      vig: { strength: { from: 0.54, to: 0.54 }, spanBattery: 5, inner: 0.85, pulse: { amp: 0 } },
      audio: { clarity: 0.72, filter: 'clear' },         // + voices
      interactions: ['bowl', 'saucer', 'tissue', 'listen'],
    },
    {
      id: 's3',
      bite: 3,
      label: '第 3 口 · 暖起来',
      look: {
        // 第 3 口（与 S2 同；调参台拖 S2 会自动同步到 S3）
        centerRef: 'noodles',
        upDeg: 80, downDeg: 40, yawLeftDeg: 180, yawRightDeg: 180,
        pullR: 1.4, shapeP: 4,
        sensScale: 0.7,
        smoothTime: 0.16,
        smoothTimeFast: 0.16,
        fastSpeed: 700,
        fastRange: 15,
        maxStep: 0.05,
      },
      // 恢复默认（= 第一幕观感）：虚化上限 7、平视对到 10 m、对焦点完全清晰
      dof: {
        on: true,
        maxCoc: 7,
        pin: 0,             // 不钉死（回到"跟着碗"）
        pinDist: 1.15,      // pin=0 时不参与计算（写全是为了"四段 dof 键一致"）
        nearDist: 0,        // 0 = 跟着"眼→碗"的实时距离走（低头看碗就是这个距离）
        farDist: 10,
        pitchNear: 7,
        pitchFar: 40,
        nearK: 0.20,
        farK: 1.40,
        base: 0,
        smooth: 0.20,
        pulseAmp: 0,
      },
      vig: { strength: { from: 0.50, to: 0.50 }, spanBattery: 5, inner: 0.85, pulse: { amp: 0 } },   // 吃完最亮最暖，边缘几乎不压
      audio: { clarity: 1.0, filter: 'clear' },          // + music
      // 面已经吃完：面条不再进列表；转场交互（现在是【拿起手机】）由 gates + actTransition 控制
      // 注：story.js 不读这个字段，读它的是 test/story-states.test.mjs
      //     （"每道闸门的 item 至少出现在一个状态的 interactions 里"），别让它和 gates 打架。
      interactions: ['saucer', 'tissue', 'listen', 'phone'],
    },
  ],

  // ---------------------------------------------------------------- 2. 电量（心力）
  battery: {
    start: 0,
    max: 100,

    // 充电：从插上充电宝那一刻起，按时间累计；插上之后不允许拔
    charge: {
      from: 'powerbank:attach',
      ratePerSec: 1 / 3,         // 3 s 充 1%（90 s = 30%）
      milestone80Sec: 240,       // 1/3 × 240 = 80%
      irreversible: true,
      note: '导演 2026-11-22 定：3 s 1%，90 s 充 30%。只充电不交互，3 分钟（180 s）= 60%，'
          + '正好是转场门槛 —— 所以"干坐着不动"也能看完，但会慢一倍。',
    },

    // 其它来源（都要求"缓慢增加"，不许一步跳）
    gains: {
      bite:   { amount: 5,    spread: 'bite-window' },               // 一口 4.9 s 内匀速涨 5%
      saucer: { amount: 0.5,  spread: 'sec', sec: 2.0, maxUses: 2 },  // 加一次料 0.5%（2 次 = 1%）
      tissue: { amount: 0.2,  spread: 'sec', sec: 1.2, maxUses: 5 },  // 抽一张纸 0.2%（5 次 = 1%，抚慰也算一点心力）
      listen: { total: 15, distribute: 'even-over-slots', spread: 'listen-audio' },  // 5 槽 → 每槽 3%
    },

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

    // 吃面前后的「明暗过渡」（2026-11-21 重做，替代原来的 biteFactor 乘法系数）。
    //
    // 导演要的是"吃面前后的明暗过渡"，原来那个 ×1.06 的乘法系数在画面上等于没有：
    // bright 0.9 × 1.06 = 0.954，只涨 5%，还被 5.7 s 的状态渐变盖住。
    // 现在改成**加性包络**，三个锚点、三段时长，全部可调：
    //   ① pre     点击 → 前倾那 0.6 s：先**压暗**（脸凑到碗上，光被自己挡住）
    //   ② peak    吃进去那一下**冲高**（热气扑脸 + 碗里的油光）
    //   ③ 保持到 eat:free（镜头回正，5.2 s），再用 settleSec 落回 settle
    // 数值是**增量**（加到电量映射出来的 bright/warmth/lift 上），不是倍率 ——
    // 这样"暗多少/亮多少"在面板上是可直接读的绝对量，和电量那条线互不干扰。
    biteLight: {
      pre:     { sec: 0.6, bright: -0.100, warmth: -0.020, lift: -0.050 },
      peak:    { sec: 2.2, bright: +0.120, warmth: +0.060, lift: +0.050 },
      settle:  { sec: 1.3, bright: +0.000, warmth: +0.000, lift: +0.000 },
      appliesTo: ['bright', 'warmth', 'lift'],
      note: 'settle 默认回零 = "吃这一口的亮只在这一口里"；把它给正数就是"吃完永久亮一点"'
          + '（不会累积：每次咬都是从 0 重新走一遍包络）。',
    },

    // 旧的乘法系数（保留成"只读兼容"：story.js 只用 biteLight，不再读这个）
    biteFactor: {
      amp: 0.06,
      rampTo: 'eat:done',
      holdTo: 'eat:free',
      releaseSec: 1.3,
      appliesTo: ['bright', 'warmth', 'lift'],
      note: '⚠ 2026-11-21 起**不再生效**，被上面的 biteLight 取代（乘法 6% 在画面上看不见）。',
    },

    note: '收支核算（2026-11-22 导演定）：充电 28 + 三口面 15 + 加料 1 + 纸巾 1 + 聆听 15 = 60.0%。'
        + '充电按 3 s 1% 算 = 84 s；也就是说"全部交互都做到"的最短路径约 84 s 充电 + 演出时间。',
  },

  // ---------------------------------------------------------------- 3. 闸门（谁能点 / 什么时候）
  // 未解锁时的表现（导演口径）：既不高亮白框，也不出现交互键 —— 等于不存在。
  //
  // ★ 2026-11-22：三口的闸门从"等时间"改成"看电量"（导演定）——
  //   时间不再决定推进，**电量（心力）决定**。于是"玩得勤 → 走得快"，
  //   不再出现"等 15 s 无事可做"的空档。
  gates: [
    { id: 'bowl-1', item: 'bowl', bite: 1, when: [{ batteryAtLeast: 1 }, { sinceEntrySec: 5 }],
      note: '充 3 s（1%）且入场满 5 s' },
    { id: 'bowl-2', item: 'bowl', bite: 2, when: [{ batteryAtLeast: 10 }],
      note: '电量到 10%' },
    { id: 'bowl-3', item: 'bowl', bite: 3, when: [{ batteryAtLeast: 40 }],
      note: '电量到 40%（第一轮聆听 + 加料/纸巾都在这一段里赚）' },
    { id: 'saucer', item: 'saucer', when: [{ stateAtLeast: 's1' }] },
    { id: 'tissue', item: 'tissue', when: [{ stateAtLeast: 's1' }] },
    { id: 'listen', item: 'listen', when: [{ stateAtLeast: 's2' }] },
    // 转场交互（2→3 幕的出口）：电量 60%。60% 只解锁，不等于转场。
    // 2026-11-21 导演定：出口从【凝视】（推镜 + 泛白）换成【拿起手机】→ 相机页 → 快门 → 白场。
    // 2026-11-22：解锁条件**只留电量**（导演口径）。蒸汽满不再参与判定 ——
    //   蒸汽效果本身仍然保留（每口一档 + 第三口后 9 s 满），只是它不再是门槛。
    { id: 'transition', item: 'phone', when: [{ batteryAtLeast: 60 }],
      note: '电量到 60%（心力够）就解锁。蒸汽是画面表现，不参与判定' },
  ],
  gateSchema: {
    // 条件 DSL —— 落地时由 evaluateGate(when, ctx) 解释，加新条件只要加一个分支
    batteryAtLeast: '电量 >= v（%）',
    sinceEntrySec: '入场动画结束后经过的秒数',
    sinceBiteEndSec: '第 of 口结束（eat:free）后经过的秒数',
    stateAtLeast: '当前状态 >= 该 id（按 states 顺序）',
    steamAtLeast: '蒸汽通道 >= v（0..1）',
  },

  // ---------------------------------------------------------------- 4. 转场交互（2→3 幕出口）
  // 60% 解锁的那个交互。**已经在用相机页**（2026-11-21 导演定，替换掉占位的【凝视】）：
  //   点【拿起手机】→ 拿手机 / 翻转 → 取景页（真实取景 RT）→ 快门 → 鸟群 → 压黑 → 泛白
  //   → act2-whiteout（外壳强制预载第三幕）→ act2-camera-exit（外壳白场硬切）
  // 照片由外壳中转给第三幕，所以第三幕标题下那张冲印照是真的。
  // 想换回凝视（或换别的实现）只改下面四个字段 + gates 里 transition 那道闸门的 item，
  // 代码不用动 —— 但记得凝视那一下现在只在旧版（?tune=nointeraction）里有。
  actTransition: {
    interactId: 'phone',        // 复用手机交互项（label / anchor / 拿起点位都已通）
    label: '拿 起 手 机',
    impl: 'camera',             // 'camera' = 相机页（现行）；'gaze' = 旧的推镜+泛白（仅调试/旧版）
    owner: '本幕（相机页链路已全通，见 CAMERA_TRANSITION.md）',
    onTrigger: 'camera-page',   // 触发后交给谁：相机页 → 外壳白场 → 第三幕
    note: '电量 60% 只解锁这个交互；玩家点了才走。替换实现 = 改 interactId/impl/onTrigger + 闸门的 item。',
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

    // 声音锁（ducking，2026-11-21）：聆听时把"环境"压低，让台词浮出来。
    //   · 压的是**环境总线**：其它 bed / 事件音 / 车辆经过的音效 —— 聆听片段自己 exempt（不压）；
    //   · 进 0.25 s、出 0.6 s；"出"的时机在**镜头拉回之后**（与画面同步，不是人声一停环境就弹回来）；
    //   · 串联时另外请外壳把它的 ambient / bgm 总线也压一下（真实环境声是外壳在播，本幕压不到）。
    audio: {
      // 五段的 gain / fadeIn / fadeOut 在各槽的 `audio` 里；这里的 duckTo 等是"这一组"的。
      // 总控（整体音量/压低/软化）在 CONFIG.mix，MIX 台最上面那一层。
      // 2026-11-22 按 MIX 台定稿：五段 gain 0.75/1.0/0.62/1.27/0.46 → 1.7/2.2/1.4/2.1/1.35
      // （整体抬 ~7 dB，各段略有差；小孩那一段后来又单独降了 0.9 dB，1.5 → 1.35）。
      fadeMul: 1.5,            // 切口淡入淡出统一乘 1.5（MIX 台"软硬"；乘在五段各自的 fadeIn/fadeOut 上）
      duckTo: 0.30,            // 环境压到 30%（≈ −10.5 dB）
      duckInSec: 0.25,
      duckOutSec: 0.60,
      shell: { ambient: 0.30, bgm: 0.45 },   // 请外壳压的总线（gain 相对总线默认 unity）
      shellFadeSec: 250,
      note: '外壳那条只在 window.parent !== window 时发；单幕打开时只压本幕自己的引擎。',
    },
    // 每槽电量 = gains.listen.total / slots.length（槽数变了自动均分这 15%）
    // 2026-11-22 导演定：每段 +3%（5 槽 × 3% = 15%）。
    //
    // 成组：`npc` 写成数组 = 这几具是**一个整体**（点谁都接着放这个组的下一段）。
    // 「蓝袄小伙 + 黄袄姑娘」共享 2 段聆听 → pair-1 / pair-2 的 npc 数组都写这两具。
    //
    // ★ 触发规则（导演 2026-11-21 定稿，实现在 core/listen-rules.js）：
    //   entity    同一"实体"的几个槽共用一个名字（阿姨 / 这一组 / 小孩）—— 冷却按实体会籍算
    //   round     1 = 第一次，2 = 第二次
    //   minState  从哪个状态起可点；第一次 's2'，第二次 's3'（吃完第三口）
    //             第一次始终留着 —— 所以 S3 里补听第一次是允许的（导演："也可以触发第一次"）
    //   gapSec    听完同一实体**上一轮**之后至少隔多少秒才能点下一轮（从"听完"时刻算）
    //             为什么不用 scene/interact.js 那条全局时间锁：那条管手速（0.9/1.6 s，
    //             从"触发"起算），聆听本身要好几秒，锁在聆听结束前就过期了；
    //             而且每个槽是不同的 item id，单体冷却不会从第 1 段继承到第 2 段。
    //   requireSeg 只在这一段动作里才允许**触发**（进入聆听之后就与段无关了）
    //
    // pending: true = 这具 NPC 还没接进 props.json（NPC 系统正在改）；运行时自动跳过，
    //   自检也不会因此报错。资产到位后删掉 pending 即可。
    slots: [
      { id: 'auntie-1', entity: 'auntie', round: 1, minState: 's2', npc: 'npc_noodle_cook',
        // 只播原文件的 0.5–9.0 s（8.5 s）。源：素材/音频素材/2-YQ/原声_按图时间点/煮面_拼接_50秒.wav
        // （50.0 s / 48 kHz / 32f 立体声）。窗口是**播放参数**，音频字节一个都没处理。
        // 切口判断（实测）：0.5 s 落在整段最响的那一秒里（0–1 s RMS −29.9 dB）→ 进 0.2 s 淡入；
        //                   9.0 s 落在很安静处（8–9 s RMS −44.5 dB）→ 出 0.3 s 收尾即可。
        // 电平（复测 0.5–9.0 s 这一段，不是整段）：RMS −40.95 dB、K-RMS −43.71、ST95 −37.0 dB，
        //   和第 2 段（−41.27 / −44.58 / −36.4）几乎一模一样 —— 两段原始电平本来就配好了。
        //   所以 gain 只做"第 1 段要比第 2 段轻一点"的取向，不再补电平：
        //   等响点约 0.90，取 0.75（≈ −1.6 dB，听得出来但不抢戏）。
        //   旧值 2.2 是当初误按整段 RMS（−38.7）算的补电平，等于把第 1 段抬高了 +6.8 dB → 太响。
        audio: { src: './audio/listen_auntie_1_a.wav', from: 0.5, dur: 8.5, gain: 1.7, fadeIn: 0.2, fadeOut: 0.3 },
        note: '煮面阿姨 第 1 段（S2 起；原声 0.5–9.0 s）' },
      { id: 'auntie-2', entity: 'auntie', round: 2, npc: 'npc_noodle_cook',
        minState: 's3', gapSec: 10,
        // 只播原文件的 1.0–11.0 s（10 s）。源：素材/音频素材/2-YQ/原声_按图时间点/8_451507_完整点餐.wav
        // （16.0 s / 48 kHz / 32f 立体声）。窗口是**播放参数**（WebAudio start(offset, dur)），
        // 音频字节一个都没处理；仓库里的副本只是重命名成 ASCII（listen_auntie_2_a.wav）。
        // gain 是播放侧增益：这段现场收音峰值只有 −17.5 dBFS，被街景床压住就抬这个数（不动文件）。
        // 0.90 才是"和第 1 段一样响"的点；这里留 1.0 —— 第 2 段是主体对白，让它压第 1 段一头。
        // 切口判断（实测，50 ms 分辨率）：
        //   1.0 s 落在 0.9–1.8 s 的一整段安静空隙里（50 ms RMS −47 ~ −49 dB，台词 1.80 s 才起）
        //         → 硬起只有 0.00044 的阶跃（−67 dBFS），给 0.25 s 淡入纯粹是把句子"涨"进来；
        //   11.0 s 落在台词（10.00–10.58 s，峰值 −21.9 dB）收完之后的余音里
        //         （10.85–11.00 s 已降到 −46 ~ −48 dB）→ 出 0.35 s 刚好把最后一口余音收干净，
        //         再长就吃到 10.50–10.58 s 那句最响的话（0.5 s 斜坡会压到 −36 dB 的内容），所以不能过半秒。
        // ↓ 这一条也有同一种"嗡嗡"（11 Hz 带比台词高 1.8 dB，10–11 s 那一下最集中），同样挂 60 Hz 高通。
      audio: { src: './audio/listen_auntie_2_a.wav', from: 1.0, dur: 10.0, gain: 2.2, fadeIn: 0.25, fadeOut: 0.35,
        filter: { type: 'highpass', freq: 60, q: 0.7 } },
        note: '煮面阿姨 第 2 段（S3 起，且第 1 段已听完、隔 10 s；原声 1–11 s）' },
      { id: 'pair-1', entity: 'pair', round: 1, minState: 's2', npc: ['npc_blue_hoodie', 'npc_yellow_jacket'],
        group: 'pair', requireSeg: 'gaze',
        // 整段播（0–7.0 s，7.00 s 原文件正好这么长）。源：素材/音频素材/2-YQ/原声_按图时间点/聆听1_期刊会议.wav
        // （7.0000 s / 48 kHz / 32f 立体声，带 fact 块）。窗口是**播放参数**，音频字节一个都没处理；
        // 仓库里的副本只是重命名成 ASCII（listen_pair_1_a.wav，SHA256 与源一致）。
        // 电平（实测）：RMS −38.21 dB（L −37.38 / R −34.34，右声道高 3 dB），峰值 L −20.57 / R −15.32，
        //   无削波、无 DC。
        // 内容时间线（25 ms 一格，300–3k 带）：说话 **0–1.70 s**（密）→ 空档 1.70–3.70 s →
        //   再说话 **3.70–5.20 s** → 5.20 s 之后就没人声了：只剩三下 100–300 Hz 的"咚"
        //   （5.55 / 5.88 / 6.08 s；频谱形状是低频为主、600 Hz 以上快速滚降，不是说话）
        //   和房间底噪。所以尾巴从 7.0 收到 **5.70 s**：最后那 1.3 s 里唯一"响"的是 20–50 Hz
        //   的次声摆动（全文件峰值 0.082 就落在这段），留着只会让人在空场里听环境的嗡。
        // 淡入 0.2 / 淡出 0.2 s（乘面板的切口软硬 1.65 → 实际 0.33 s）：淡出从 5.37 s 起，
        //   最后一句（到 5.20 s）不吃掉，5.55 s 那一下"咚"被这段斜坡收掉。
        // 关于"嗡嗡"（2026-11-22 复测）：素材 70% 的能量在 50 Hz 以下、峰在 11 Hz —— 但 20–50 Hz
        //   在 A 加权下只有 −96 dB，那是"能量占比"不是"听感占比"。真链路渲染实测：60 Hz 高通把
        //   8–45 Hz 切掉 23 dB，而 **A 加权总电平只变 −0.00 dB**。所以这一条**不再挂滤波**
        //   （挂了只是摆设，还会让调参的人以为在修）；嗡嗡的源头不在这条素材里，见 README 的"床"。
        // 空档多（中间 2 s + 尾巴），环境床的嗡会全露出来 → 这一段单独压得更狠：
        //   duckTo 0.30 → 0.18（引擎那层），外壳的 ambient 0.30 → 0.16、bgm 0.45 → 0.28。
        audio: { src: './audio/listen_pair_1_a.wav', from: 0, dur: 5.7, gain: 1.4, fadeIn: 0.2, fadeOut: 0.2,
          duckTo: 0.18, shell: { ambient: 0.16, bgm: 0.28 } },
        note: '黄袄姑娘 + 蓝袄小伙 = 一个整体，第 1 段；**只能在"讨论"(gaze)那一段触发**（原声 0–5.7 s）' },
      { id: 'pair-2', entity: 'pair', round: 2, npc: ['npc_blue_hoodie', 'npc_yellow_jacket'],
        group: 'pair', requireSeg: 'gaze', minState: 's3', gapSec: 10,
        // 只播原文件的 3.0–23.0 s（20 s，源共 24.0 s）。源：素材/音频素材/2-YQ/原声_按图时间点/聆听2_0_16计算.wav
        // （24.0000 s / 48 kHz / 32f 立体声，带 fact 块）。窗口是**播放参数**，音频字节一个都没处理；
        // 仓库里的副本只是重命名成 ASCII（listen_pair_2_a.wav，SHA256 与源一致）。
        // 为什么从 0–16 s 改成 3–23 s（导演 2026-11-21 听完"有点怪怪的"）：新的 20 s 段落**绕开了 0.99 s
        //   那次左声道孤峰**（旧窗口峰值 −13.29 dBFS，新窗口 −20.08 dBFS），句子边界也更整。
        // 电平（实测 3.0–23.0 s 窗口）：mono RMS −43.95 dB、**等能量 −41.37 dB**，L·R 相关 0.108，无削波无 DC。
        //   ⚠ 这段左右声道不相关（mono 比等能量低 2.6 dB），而阿姨第 2 段只低 1.9 dB —— 混着用 mono 比会偏。
        //   统一按等能量对齐：阿姨第 2 段出声 −39.33 dB，本段窗口 −41.37 dB → **gain 1.27** 即等响。
        // 切口（实测，50 ms 分辨率）：3.0 s 切在一句正在说的话中间（2.74–4.30 s 是连续内容），阶跃只有
        //   −60 dBFS，但句子是硬起来的 → 0.2 s 淡入（到 3.20 s 已满，3.25 s 那个 −20 dBFS 的重音不受损）；
        //   23.0 s 落在 22.78–23.06 s 的一个**自然停顿**里（阶跃 −74 dBFS，前后 50 ms 都是 −45 ~ −48 dB）
        //   → 0.25 s 淡出，斜坡基本走在空处，纯粹防咔。
        audio: { src: './audio/listen_pair_2_a.wav', from: 3.0, dur: 20.0, gain: 2.1, fadeIn: 0.2, fadeOut: 0.25 },
        note: '同一组第 2 段（S3 起 + 第 1 段听完隔 10 s + 讨论段；原声 3.0–23.0 s）' },
      { id: 'child-1', entity: 'child', round: 1, minState: 's2', npc: 'child_01',
        // 整段播（0–7.0 s；源文件 7.0187 s，末尾 18 ms 是数字静音，用窗口参数截掉，没碰字节）。
        // 源：素材/音频素材/1-JBZ/小孩哥喊妈妈1.wav（**16-bit PCM** / 48 kHz 立体声，带 LIST 块）。
        // 仓库副本 listen_child_1_a.wav 与源 SHA256 一致（只重命名成 ASCII）。
        // 电平（实测）：等能量 −33.86 dB（mono −35.45；L −33.31 / R −34.48，相关 0.389），
        //   峰值 L −14.97 / R −15.29，无削波无 DC。**它比阿姨那两段响 5.5 dB**（喊出来的），
        //   所以 gain 要压：目标 = 阿姨第 1 段（−41.92）与第 2 段（−39.33）的**等能量中点 −40.62 dB**
        //   → gain 0.46（出声 −40.62 dB，峰值 −21.7 dBFS，余量充足）。
        // 切口（实测，20 ms 分辨率）：0–1.10 s 全是房间底噪（−42 ~ −51 dB），**人声 1.10 s 才起**
        //   （1.10–1.12 已 −33.7 dB）→ 0.3 s 淡入完全走在底噪里，一点不碰那声"妈——"；
        //   6.05 s 之后是底噪、7.0001 s 之后是**纯 0**（末样本 0.000000）→ 0.3 s 淡出纯粹是收尾听感。
        audio: { src: './audio/listen_child_1_a.wav', from: 0, dur: 7.0, gain: 1.35, fadeIn: 0.3, fadeOut: 0.3 },
        note: '小孩子 第 1 段（只有这一段；原声整段 0–7.0 s，人声 1.10 s 起）' },
    ],
    // 可选：某一轮想晚点才可听，给这一槽加 when（语法同 gates）
    roundGate: null,
    note: '一具 NPC（或一个组）的所有槽都放完 → 不再显示【聆听】、不再亮白框。'
        + '触发规则看上面那几个字段（entity / round / minState / gapSec / requireSeg）；'
        + '运行时读数 __act2.story.listenInfo() 会逐个槽报"能不能点 + 为什么"。',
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

  // ---------------------------------------------------------------- 8. 脉冲（景深 / 暗角共用一套计时）
  // 导演口径（2026-11-21）：S0 刚摔完，"一会糊一会清楚"比一直糊更真实；
  // **清晰的时长随电量变长**（电量 0%→5% 线性，超过 5% 直接取 5% 的值）；
  // 吃第一口的过程中脉冲缓慢消失，吃完就没有脉冲感了（靠那一段的 pulseAmp = 0）。
  //
  // 配方是**全局一份**（只有一套计时），每一段只决定"吃多少"：
  //   景深 → states[].dof.pulseAmp（0..1）
  //   暗角 → states[].vig.pulse.amp（0 就是不吃）
  // 想让两个通道错开呼吸：把这边或那边的 phaseSec 改一下即可，不用改代码。
  pulse: {
    dof: {
      shape: 'blink',      // 'blink' = 明/糊交替（方的，带圆角）；'breathe' = 余弦呼吸
      spanBattery: 5,      // 电量 0 → 5% 走完全程；超过 5% 取 5% 的值（夹住）
      // 清晰段 / 模糊段各多长（秒）。from = 电量 0% 的初始值，to = 电量 5% 的结束值。
      clearSec: { from: 0.8, to: 1.0 },
      blurSec: { from: 2.2, to: 2.0 },
      clearBase: 0.10,     // 最"清楚"那一刻的残留虚化（≈ 0.9 px @ 上限 9）
      blurBase: 0.40,      // 最"糊"那一刻的残留虚化（≈ 3.6 px @ 上限 9）
      edge: 0.40,          // 交界柔和度（占一个周期）：越大越柔、峰值越低；上限 1.0
      phaseSec: 0,         // 相位偏移（秒）；0 = t=0 落在"最清楚"那一刻
    },
    vig: {
      mode: 'breathe',     // 'breathe' = 呼吸（暗角的形状）；'blink' = 和景深同样的一明一暗
      offset: 0.5,         // ★ 相位偏移（占一圈的比例）：0.5 = **和景深错开半拍**
      //                          景深最清楚的那一刻 = 暗角吸到最暗，两者对着呼吸
      edge: 0.12,          // 只有 mode:'blink' 时才用（呼吸形状没有交界）
    },
  },
};
