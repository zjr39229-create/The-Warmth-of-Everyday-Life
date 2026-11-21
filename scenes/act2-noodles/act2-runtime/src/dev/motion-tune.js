// 每帧动作的**可调参数表**（`?tune=npcplace` 的"动作"那一组）。
//
// 为什么做成注册表而不是像以前那样把阿姨那七个参数写死在面板里：
//   以前面板直接读写 `CONFIG.stand`，再由 mount-tuners 推给 StandMotion —— 只服务一个人。
//   现在场上有 7 具 NPC、5 种动作（sit / walk / stir / stand / loiter），
//   再按"某人专属"来做，加到第三个人就没人看得懂了。
//   这里每个动作自己声明"我有哪些旋钮"，面板按**选中那具正在跑的动作**来渲染，
//   加新动作只要在下面加一段，面板和导出都不用改。
//
// 约定：
//   * item.path 是**相对 motion.p** 的字段名（不是 CONFIG 路径）—— 面板直接写正在跑的那个对象，
//     没有镜像、没有"改完还要推一次"的中间层；
//   * item.root 由下面的 mkGroup() 统一填成 motion.p；
//   * 序列时长用 `sequence` 声明，面板会渲染成"N 段时长"并把它们拼回 setSequence()。

/** 每个动作的旋钮表。没有登记的动作 = 面板上只显示"这个动作没有开放参数"。 */
export const MOTION_TUNE = {
  // 阿姨：擦柜台 / 发呆 / 转头看客人
  stand: {
    title: '动作：擦柜台 / 发呆 / 看客人',
    note: '擦柜台 → 站着发呆 → 转头看客人，循环。三行时长是每段秒数（0 = 跳过该段）。\n' +
          '转头方向固定朝「她的右手边」（客人那一侧），这里是角度大小。',
    sequence: ['wipe', 'idle', 'look'],
    items: [
      { path: 'lookTurn', label: '转头角度', min: 0, max: 85, step: 1, fmt: 0, unit: '°',
        hint: '太大脖子会扭断，40–55 最自然' },
      { path: 'wipeZ', label: '抹布高度', min: 0.7, max: 1.3, step: 0.005, fmt: 3, unit: 'm',
        hint: '手「离地」多高（不是相对胸口）。对齐柜台面小臂才是平的' },
      { path: 'wipeHalf', label: '抹布行程', min: 0, max: 0.35, step: 0.005, fmt: 3, unit: 'm' },
      { path: 'wipeHz', label: '抹动速度', min: 0.05, max: 0.6, step: 0.01, fmt: 2, unit: 'Hz' },
      { path: 'idleOnCounter', label: '发呆时手搭柜台', type: 'check',
        hint: '关掉 = 两只手垂在身侧；抹布会吊在膝盖高度，容易读成"凭空一撮点"' },
      { path: 'lean', label: '上身前倾', min: -5, max: 20, step: 0.5, fmt: 1, unit: '°' },
    ],
  },
  // 煮面阿姨：煮面 → 放下勺子 → 等面发呆 → 环视客人（中心 = 玩家镜头）
  cook: {
    title: '动作：煮面 / 放下勺子 / 等面 / 环视',
    note: '锅心是**模型空间绝对高度**（离地米数）。手要抬到台面（1.18）之上才看得见 ——\n' +
          '「手高」= 手比锅心高多少；锅心 + 手高 = 手腕离地（状态行会实时报，要 > 1.18）。\n' +
          '环视中心不是写死的方向：它每帧取"玩家镜头在她哪一侧"，绕这个中心左右偏 ±环视幅度。',
    sequence: ['stir', 'putDown', 'wait', 'look'],
    items: [
      { path: 'potZ', label: '锅心高度', min: 0.5, max: 1.15, step: 0.005, fmt: 3, unit: 'm',
        hint: '离地米数。压到 0.83 以下，手腕会落到台面以下 → 画面上只剩一个断在柜台沿的手腕' },
      { path: 'handRise', label: '手比锅心高', min: 0.10, max: 0.60, step: 0.005, fmt: 3, unit: 'm',
        hint: '0.33 是"勺子刚好垂直插进锅里"的值；再大勺子就够不着锅心（反正看不见，只看手）' },
      { path: 'handBack', label: '手在锅心后面', min: 0, max: 0.45, step: 0.005, fmt: 3, unit: 'm',
        hint: '越大手越靠身体、勺子越斜' },
      { path: 'radius', label: '手画的圈', min: 0, max: 0.25, step: 0.001, fmt: 3, unit: 'm',
        hint: '半径。0.09 = 18 cm 直径，4 m 外才看得出在掽。太大会够不着（状态行会报「够不着」），那时把前倾或手抬高一点' },
      { path: 'hz', label: '搅动速度', min: 0.10, max: 1.20, step: 0.01, fmt: 2, unit: 'Hz' },
      { path: 'lean', label: '煮面·前倾', min: -5, max: 30, step: 0.5, fmt: 1, unit: '°',
        hint: '不只是姿态：前倾会把肩膀往前送，直接决定手能不能画大圈' },
      { path: 'headDown', label: '煮面·低头', min: 0, max: 35, step: 0.5, fmt: 1, unit: '°' },
      { path: 'restFwd', label: '放手·往前', min: 0, max: 0.60, step: 0.005, fmt: 3, unit: 'm',
        hint: '放下勺子后右手停在柜台面的哪里（相对胸腔前方）' },
      { path: 'restSide', label: '放手·往她右手边', min: -0.20, max: 0.45, step: 0.005, fmt: 3, unit: 'm' },
      { path: 'restZ', label: '放手·离地高度', min: 0.80, max: 1.40, step: 0.005, fmt: 3, unit: 'm',
        hint: '台面 1.18 往上一点 = 手掌搭在台沿上' },
      { path: 'lookSweep', label: '环视幅度', min: 0, max: 45, step: 1, fmt: 0, unit: '°',
        hint: '以镜头方位为中心，左右各偏多少度' },
      { path: 'lookSweepSec', label: '环视一个来回', min: 0.8, max: 8, step: 0.1, fmt: 1, unit: 's' },
      { path: 'lookYawMax', label: '转头上限', min: 20, max: 90, step: 1, fmt: 0, unit: '°',
        hint: '连偏转在内，头最多拧多少；超过这个就扭脖子了' },
      { path: 'lookPitchMax', label: '抬眼/低头上限', min: 0, max: 30, step: 1, fmt: 0, unit: '°' },
      { path: 'lookEase', label: '从看锅到看人', min: 0.2, max: 2.0, step: 0.05, fmt: 2, unit: 's',
        hint: '太小会"啪"地一下抬头，0.5–0.8 最像人' },
    ],
  },
  // 卫衣小伙：双手插兜 / 左手掏手机低头
  loiter: {    title: '动作：插兜 / 掏手机',
    note: '目标点都是「相对胸腔」的偏移：前 / 下 / 外侧。\n' +
          '手"看不见"通常是：前得不够（还在衣服里面）、或者下得太低（埋进胯部）。\n' +
          '两个状态分开调 —— 右手可能得留在兜里，左手要举到胸前。',
    sequence: ['pocket', 'phone'],
    items: [
      { path: 'pocketFwd', label: '插兜·往前', min: 0, max: 0.40, step: 0.005, fmt: 3, unit: 'm',
        hint: '手离开身体多远的"前方"。卫衣袋鼠兜的前表面在 y≈−0.20 m，手腕落在 −0.16 附近最像' },
      { path: 'pocketUp', label: '插兜·往下', min: -0.60, max: 0.05, step: 0.005, fmt: 3, unit: 'm',
        hint: '相对胸腔的高度（负 = 往下）。兜口大约在 −0.28 ~ −0.31' },
      { path: 'pocketSide', label: '插兜·左右', min: -0.10, max: 0.25, step: 0.005, fmt: 3, unit: 'm',
        hint: '两只手各自离中线的距离。袋鼠兜是「一个」连通的大兜，两只手会靠得比较近' },
      { path: 'phoneFwd', label: '手机·往前', min: 0, max: 0.45, step: 0.005, fmt: 3, unit: 'm' },
      { path: 'phoneUp', label: '手机·上下', min: -0.40, max: 0.20, step: 0.005, fmt: 3, unit: 'm' },
      { path: 'phoneSide', label: '手机·左右', min: -0.10, max: 0.25, step: 0.005, fmt: 3, unit: 'm' },
      { path: 'headDown', label: '发呆·低头', min: -10, max: 30, step: 0.5, fmt: 1, unit: '°' },
      { path: 'phoneDown', label: '看手机·低头', min: 0, max: 60, step: 0.5, fmt: 1, unit: '°',
        hint: '要能看见屏幕：手机在胸口高度时 28–35° 差不多' },
      { path: 'phoneTurn', label: '看手机·偏头', min: -25, max: 25, step: 0.5, fmt: 1, unit: '°' },
      { path: 'lean', label: '上身前倾', min: -5, max: 20, step: 0.5, fmt: 1, unit: '°' },
    ],
  },
  // 厚袄小伙：坐在矮凳上（前倾发呆 / 左手玩手机 / 张望+转头看你）
  seat: {
    title: '动作：坐·发呆 / 玩手机 / 张望',
    note: '前三个是坐姿几何：凳面 0.30 m，seatH 是**髋关节**高度（≈ 凳面 + 髋半径 0.08）。\n' +
          '凳子挪了就靠「骨盆后退」把屁股对回凳心，别去动 at。\n' +
          '这一组是**三具在共用**（厚袄小伙 / 黄袄姑娘 / 蓝袄小伙）：\n' +
          '「双手」整段是 0 时就是厚袄小伙的旧行为，逐帧不变；\n' +
          'talkMode=0 时最后一段转头看镜头（每帧拿当前眼位算），=1 时朝 talkNpc 那个人（每帧现算）。\n' +
          '下面所有旋钮都只写当前这具的 motion.p —— 换人时面板整套换掉。',
    sequence: ['idle', 'phone', 'gaze'],
    segLabels: { idle: '前倾发呆', phone: '玩手机', gaze: '张望/看你', voice: '语音输入' },
    items: [
      { type: 'note', text: '── 腿 ──' },
      { path: 'seatH', label: '腿·坐高（髋）', min: 0.24, max: 0.55, step: 0.005, fmt: 3, unit: 'm',
        hint: '矮凳 0.30 + 髋 0.08 ≈ 0.38。调高会变成"悬空蹲"，调低屁股会陷进凳面' },
      { path: 'hipBack', label: '腿·屁股后退', min: 0.15, max: 0.50, step: 0.005, fmt: 3, unit: 'm',
        hint: '凳子一动就调这个（不用改 props 的 at）：正 = 屁股往后坐、脚留在原地。' +
              '调小 = 往前挪到凳子边沿上（街头吃面就爱这么坐）' },
      { path: 'footY', label: '腿·脚往前伸', min: -0.10, max: 0.30, step: 0.005, fmt: 3, unit: 'm',
        hint: '脚离凳子越远，膝盖越低、大腿越平。矮凳想坐得稳就往前伸' },
      { path: 'footOut', label: '腿·双脚外张', min: -0.05, max: 0.30, step: 0.005, fmt: 3, unit: 'm',
        hint: '**只动脚**：每只脚再往外多少（米）。脚一挪，膝角会被 IK 带着变一点点，但那是副产物' },
      { path: 'kneeOut', label: '腿·膝盖外张', min: 0, max: 1, step: 0.01, fmt: 2,
        hint: '**只动膝**：0 = 膝朝正前方，1 = 膝朝她自己那一侧的外侧；脚的位置一点不变。' +
              '和上一行拆开是为了"脚并拢、膝盖分开坐"这种真实坐姿 —— 以前只能靠脚外张间接带膝' },
      { path: 'ankleZ', label: '腿·脚踝离地', min: 0.04, max: 0.20, step: 0.005, fmt: 3, unit: 'm',
        hint: '0.10 = 绑定姿势（脚掌刚好踩平）。调大 = 踮脚，调小 = 脚会陷进地里' },
      { type: 'note', text: '── 上身 / 头 ──' },
      { path: 'lean', label: '上身·前倾', min: 0, max: 35, step: 0.5, fmt: 1, unit: '°',
        hint: '发呆和玩手机时都是这个前倾；张望时切到「回正」' },
      { path: 'leanUp', label: '上身·回正（张望时）', min: -5, max: 20, step: 0.5, fmt: 1, unit: '°' },
      { path: 'headDown', label: '头·发呆低头', min: 0, max: 40, step: 0.5, fmt: 1, unit: '°' },
      { path: 'headTurn', label: '头·发呆偏头', min: -30, max: 30, step: 0.5, fmt: 1, unit: '°',
        hint: '发呆时头往一侧偏一点（正 = 朝他的左手边），不会那么"摆拍"' },
      { path: 'phoneDown', label: '头·看手机低头', min: 0, max: 60, step: 0.5, fmt: 1, unit: '°',
        hint: '要能看见屏幕：手机在胸口高度时 30–38° 差不多' },
      { type: 'note', text: '── 躯干张合的时间轴（回正 / 下倾各有延迟和时长）──\n' +
        '前倾角以前是搭在「换段插值」上的（0.6 s），所以段边界一到就"啪"一下 —— 两具同时更明显。\n' +
        '现在它自己走一条曲线：「回正」= 进张望段、从 lean 收到 leanUp；「下倾」= 出张望段、再放回去。\n' +
        '延迟从**段边界**算：两具 syncTo 的时候边界是同一个瞬间，所以"她比他晚 0.8 s"就在她那边填 0.8。\n' +
        '两个「过渡」都填 0 = 这一具退回旧行为（厚袄小伙就是全 0，逐帧不变）。' },
      { path: 'leanUpSmooth', label: '躯干·回正过渡', min: 0, max: 4, step: 0.1, fmt: 1, unit: 's',
        hint: '0 = 退回 0.6 s 的换段插值。1 = 一秒钟慢慢直起来' },
      { path: 'leanUpDelay', label: '躯干·回正延后', min: 0, max: 6, step: 0.1, fmt: 1, unit: 's',
        hint: '比段边界晚多久才开始直。两具配对时它就是"比她/他晚多少秒"' },
      { path: 'leanDownSmooth', label: '躯干·下倾过渡', min: 0, max: 6, step: 0.1, fmt: 1, unit: 's',
        hint: '0 = 退回 0.6 s。3.5 = 慢慢趴下去看手机' },
      { path: 'leanDownDelay', label: '躯干·下倾延后', min: 0, max: 8, step: 0.1, fmt: 1, unit: 's',
        hint: '比段边界晚多久才开始趴下去' },
      { type: 'note', text: '── 低头（说话结束、掏出手机）那一下 ──\n' +
        '低头以前也是跟着换段插值（0.6 s），所以两个人一起低下去。这两个只改**低头**这个方向，\n' +
        '抬头有它自己的一对（见下面「抬头」）。填的是**绝对总时长**，不是"在 0.6 s 上加多少"。\n' +
        '0 = 不启用，退回 0.6 s。' },
      { path: 'headLowSmooth', label: '低头·过渡', min: 0, max: 5, step: 0.1, fmt: 1, unit: 's',
        hint: '从这一段的目标低头角到下一段那个，用多少秒。1.6 = 比原来慢 1 s' },
      { path: 'headLowDelay', label: '低头·延后', min: 0, max: 4, step: 0.1, fmt: 1, unit: 's',
        hint: '比段边界晚多久才开始低头。两具配对时它就是"比他/她晚多少秒"' },
      { type: 'note', text: '── 抬头（玩手机段结束、抬起眼睛看人）──\n' +
        '和低头同一套路，但只管**抬头**这个方向。0 = 退回 0.6 s 的换段插值。\n' +
        '填绝对总时长：想看"比原来慢 0.8 s"就填 1.4。' },
      { path: 'headUpSmooth', label: '抬头·过渡', min: 0, max: 5, step: 0.1, fmt: 1, unit: 's' },
      { path: 'headUpDelay', label: '抬头·延后', min: 0, max: 4, step: 0.1, fmt: 1, unit: 's' },
      { type: 'note', text: '── 摆头（说话结束、把头摆回正前方）──\n' +
        '只接管**归位**这个方向（|转头角| 变小）；张望 / 转过去说话那一下仍按 0.6 s。\n' +
        '0 = 不启用。' },
      { path: 'turnSmooth', label: '摆头·过渡', min: 0, max: 5, step: 0.1, fmt: 1, unit: 's',
        hint: '把头摆回正前方用多少秒。1.2 = 比原来慢 0.6 s' },
      { path: 'turnDelay', label: '摆头·延后', min: 0, max: 4, step: 0.1, fmt: 1, unit: 's',
        hint: '比段边界晚多久才开始摆。两具配对时它就是"比他/她晚多少秒"' },
      { type: 'note',
        text: '── 手臂放下 / 举起（各一对时间轴）──\n' +
              '「放下」= 进手机目标更低的那一段，「举起」= 进更高的那一段（按 phoneUp / voicePhoneUp 判）。\n' +
              '0 = 不启用，退回换段插值（0.6 s）。灰外套小伙要「手机放下来的同时头也低下去」：\n' +
              '把「手放下·过渡」和上面的「低头·过渡」填成同一个数、两个 Delay 都填 0，\n' +
              '两条曲线就从同一个段边界起算、用同样长的时间走完，读起来是一个连贯动作。' },
      { path: 'handDownSmooth', label: '手臂·放下过渡', min: 0, max: 5, step: 0.1, fmt: 1, unit: 's',
        hint: '从"举着"到"放下"用多少秒。填 0 = 0.6 s（会显得"手一下就掉了"）' },
      { path: 'handDownDelay', label: '手臂·放下延后', min: 0, max: 4, step: 0.1, fmt: 1, unit: 's' },
      { path: 'handUpSmooth', label: '手臂·举起过渡', min: 0, max: 5, step: 0.1, fmt: 1, unit: 's',
        hint: '从"放下"到"举起来"用多少秒' },
      { path: 'handUpDelay', label: '手臂·举起延后', min: 0, max: 4, step: 0.1, fmt: 1, unit: 's' },
      { type: 'note', text: '── 手（都搭在腿上，右手全程不动）──' },
      { path: 'restThighUp', label: '手·离腿高', min: -0.02, max: 0.15, step: 0.005, fmt: 3, unit: 'm',
        hint: '手搭腿的位置：髋↔膝中点再抬高多少。0 上下就是"手心贴着大腿"' },
      { path: 'restThighFwd', label: '手·朝膝盖', min: -0.10, max: 0.20, step: 0.005, fmt: 3, unit: 'm',
        hint: '正 = 往膝盖那边放（手在腿中段偏前），负 = 收到胯边' },
      { path: 'restThighSide', label: '手·往两侧', min: -0.05, max: 0.15, step: 0.005, fmt: 3, unit: 'm',
        hint: '每只手再往自己那一侧外扩多少。0 = 两只手都贴在大腿内侧（会挤在一起）' },
      { path: 'handRoll', label: '手·翻转', min: -80, max: 80, step: 1, fmt: 0, unit: '°',
        hint: '绕小臂轴翻手掌（不改手的位置）：IK 常把手背解成朝前，看着像在拍腿。±25° 就够' },
      { path: 'elbowBend', label: '手·肘弯', min: 0, max: 45, step: 1, fmt: 0, unit: '°',
        hint: '手放腿上时两骨 IK 会把手臂解成一条直线，靠它在肘部再折一下' },
      { type: 'note',
        text: '「手·肘角」和上面那根「手·肘弯」不是一回事：\n' +
              '肘弯 = 解完 IK 之后再掰小臂一个角（手会被带离目标点，手放腿上时用）；\n' +
              '肘角 = **直接指定肘关节的角度**（大臂与小臂的夹角，180° = 伸直）——' +
              '两骨 IK 里这个角由「手到肩的距离」唯一决定，所以它实际是把**手机目标**沿\n' +
              '「肩 → 手机」方向推远/拉近到该角度对应的距离上，**方向仍由「手机·往前/往外/上下」决定**。\n' +
              '0 = 关（用自然解）。嫌举手机那只手肘太夹（角太小）就把它拖大。' },
      { path: 'phoneElbow', label: '手·肘角（大臂/小臂）', min: 0, max: 180, step: 1, fmt: 0, unit: '°',
        hint: '0 = 关。举手机那只手的肘关节角度：越大越"张开"、手离肩越远（手机也跟着被推远）。' +
              '⚠ 它填的是**解 IK 时**的角度；「手·肘弯」在那之后还会再折一次 —— ' +
              '所以**实测 ≈ 这个值 − 手·肘弯**（例：92 − 14 = 78°）。' +
              'console 里 debugState().elbowDeg 是实测值，两行一对就知道差多少' },
      { type: 'note', text: '── 手机（左手举起来时）──' },
      { path: 'phoneFwd', label: '手机·往前', min: 0, max: 0.45, step: 0.005, fmt: 3, unit: 'm' },
      { path: 'phoneSide', label: '手机·往外', min: -0.10, max: 0.25, step: 0.005, fmt: 3, unit: 'm',
        hint: '正 = 朝他的左手边（手机举在左前方，右手才留在腿上）' },
      { path: 'phoneUp', label: '手机·上下', min: -0.20, max: 0.20, step: 0.005, fmt: 3, unit: 'm',
        hint: '负 = 往下（他前倾+低头时脸会降到胸口高度，手放太高会顶到嘴）' },
      { type: 'note',
        text: '── 语音输入段（voice）：手机举到脸边、不低头、目视前方 ──\n' +
              '只有 sequence 里排了 voice 的那具才用得到（灰外套小伙的第 1 段）。\n' +
              '它和上面「手机」那三行是**两套目标点**：voice 段用下面这三行、看手机段用上面那三行，\n' +
              '换段时手会端着手机在两套之间移动 —— 所以"举到脸边 / 放回胸前"只在这六根里调。' },
      { path: 'voicePhoneFwd', label: '语音·手机往前', min: 0, max: 0.45, step: 0.005, fmt: 3, unit: 'm' },
      { path: 'voicePhoneSide', label: '语音·手机往外', min: -0.10, max: 0.25, step: 0.005, fmt: 3, unit: 'm',
        hint: '正 = 朝他的左手边' },
      { path: 'voicePhoneUp', label: '语音·手机高低', min: -0.10, max: 0.45, step: 0.005, fmt: 3, unit: 'm',
        hint: '正 = 相对胸腔往上。0.20 大约到下巴；想贴到脸/眼睛就 0.26–0.30' },
      { path: 'voiceHeadDown', label: '语音·低头', min: -15, max: 25, step: 0.5, fmt: 1, unit: '°',
        hint: '目视前方 = 0～3；负 = 微微抬。手机顶到嘴就把它调大一点' },
      { path: 'voiceHeadTurn', label: '语音·偏头', min: -30, max: 30, step: 0.5, fmt: 1, unit: '°' },
      { path: 'voiceLean', label: '语音·前倾', min: 0, max: 35, step: 0.5, fmt: 1, unit: '°',
        hint: '和「上身·前倾」分开：语音段通常比低头看手机时直一点' },
      { path: 'voiceSpeakAmp', label: '语音·手部起伏', min: 0, max: 0.03, step: 0.001, fmt: 3, unit: 'm',
        hint: '默认 0 = **手不上下晃**（2026-11-20 用户定：最多留呼吸感，静止也完全可以）。' +
              '呼吸感本来就有：手机目标是挂在胸腔上的，胸腔一起伏它就跟着轻轻动' },
      { path: 'voiceSpeakHz', label: '语音·起伏频率', min: 0.2, max: 5, step: 0.1, fmt: 1, unit: 'Hz' },
      { path: 'voiceNod', label: '语音·点头幅度', min: 0, max: 8, step: 0.1, fmt: 1, unit: '°',
        hint: '默认 0 = 不点头' },
      { type: 'note',
        text: '── 转向谁（张望那一段的最后）──\n' +
              '这几根管的是"转过去、停住、再转回来"，**目标是谁由 talkMode 决定**：\n' +
              '  talkMode=0 → 看向镜头（厚袄小伙；坐标每帧现算，镜头一挪他就跟着看过来）\n' +
              '  talkMode=1 → 朝下面「交谈·朝哪边」那个固定角（黄袄姑娘：跟左边的客人说话）\n' +
              '所以标签写「看向」而不是「看你」—— 同一个滑条在两个人身上指的是不同的人。' },
      { path: 'lookHold', label: '看向·停多久', min: 0, max: 8, step: 0.1, fmt: 1, unit: 's' },
      { path: 'lookIn', label: '看向·转过去用多久', min: 0.1, max: 3, step: 0.05, fmt: 2, unit: 's',
        hint: '张望 → 目标的过渡时长。太小会"啪"地扭头' },
      { path: 'lookOut', label: '看向·转回来用多久', min: 0.1, max: 3, step: 0.05, fmt: 2, unit: 's' },
      { path: 'lookW', label: '看向·强度', min: 0, max: 1, step: 0.01, fmt: 2,
        hint: '0 = 不转向（只张望）；1 = 完全转过去对准那个目标' },
      { path: 'lookYawMax', label: '看向·最多转', min: 0, max: 110, step: 1, fmt: 0, unit: '°',
        hint: '单帧最大转角，超过就像脖子断了。他坐在你侧面，一般 60–90 够用' },
      { path: 'gazeTwist', label: '看向·身体跟着转的比例', min: 0, max: 1, step: 0.05, fmt: 2,
        hint: '转头的角度有多少分给躯干。0 = 只有脖子在动（看不到侧面就会像拧脖子）' },
      { path: 'gazeTwistMax', label: '看向·身体最多转', min: 0, max: 60, step: 1, fmt: 0, unit: '°',
        hint: '躯干跟随的上限。旁边的人离得越"侧"（越接近 90°），这个值越要大 —— ' +
              '蓝袄小伙转头跟黄袄姑娘说话时，她在他侧面 80° 上下，靠它把一部分转给上半身' },
      { path: 'gazePace', label: '张望·节奏（0=铺满整段）', min: 0, max: 4, step: 0.05, fmt: 2,
        hint: '张望那一段怎么切：0 = 关键帧铺满整段（旧行为，段一拉长摆头就变慢动作）；' +
              '1 = 关键帧按自己的秒数跑，**多出来的时间全给"转头看着他停住"**。' +
              '想把交谈段拉长又要保持摆头速度，就填 1 再把「轮播节奏」的张望秒数加上去' },
      { type: 'note', text: '── 双手拿手机（黄袄姑娘；厚袄小伙这组全是 0）──' },
      { path: 'phoneBothW', label: '双手·右手跟上', min: 0, max: 1, step: 0.01, fmt: 2,
        hint: '0 = 右手留在腿上（旧的单手看）；1 = 两只手一起捧着手机打字' },
      { path: 'phoneBothDelay', label: '双手·右手晚多久', min: 0, max: 1.5, step: 0.05, fmt: 2, unit: 's',
        hint: '左手举起后隔多久右手才动。同时抬会像机械臂' },
      { path: 'phoneR2Side', label: '双手·右手的左右', min: -0.10, max: 0.20, step: 0.005, fmt: 3, unit: 'm',
        hint: '右手落点相对手机中心，朝**她的右手边**偏多少。手机在左手，右手要夹到同一块屏幕的另一侧' },
      { path: 'phoneR2Up', label: '双手·右手的高低', min: -0.15, max: 0.10, step: 0.005, fmt: 3, unit: 'm' },
      { path: 'phoneTypeAmp', label: '双手·打字幅度', min: 0, max: 0.03, step: 0.001, fmt: 3, unit: 'm',
        hint: '两只手反相的上下小抖（指尖动一下就够）。0 = 只是举着' },
      { path: 'phoneTypeHz', label: '双手·打字频率', min: 0, max: 8, step: 0.1, fmt: 1, unit: 'Hz' },
      { type: 'note', text: '── 交谈（talkMode=1：最后一段朝旁边的人说，不看镜头）──' },
      { path: 'talkMode', label: '交谈·模式(0看镜头/1说话)', min: 0, max: 1, step: 1, fmt: 0,
        hint: '0 = 旧行为（转头看镜头）；1 = 朝交谈对象 / talkYaw 那个方向说话' },
      { path: 'talkYaw', label: '交谈·朝哪边', min: -90, max: 90, step: 1, fmt: 0, unit: '°',
        hint: '正 = 她的左手边。只在「交谈·对象」为空时生效；写了对象就每帧现算，不用填角度' },
      { path: 'talkPitch', label: '交谈·抬头', min: -30, max: 30, step: 0.5, fmt: 1, unit: '°' },
      { path: 'talkNpcInset', label: '交谈·少转多少', min: 0, max: 60, step: 0.5, fmt: 1, unit: '°',
        hint: '0 = 正视那个人；20–30 = 头转过去但**不盯死**，让他落在视野中线偏这么多度的地方' +
              '（也就是"他在视野中心左右 30° 内"，读起来是在听、不是瞪）。' +
              '人越靠侧后方，这个值要越小，否则总转角会被「看向·最多转」削掉' },
      { path: 'talkNpcUp', label: '交谈·瞄多高', min: -0.20, max: 0.50, step: 0.01, fmt: 3, unit: 'm',
        hint: '相对交谈对象的头骨根部再往上多少（0.08 ≈ 眉心）。看着像在盯她脑门就调大' },
      { type: 'note',
        text: '── 两个只有 props 里才有的字段（不是滑条）──\n' +
              'talkNpc  = 交谈对象那具 NPC 的 id（如 npc_yellow_jacket）：说话段朝**那个人**，角度每帧现算；\n' +
              '           留空则退回上面的「交谈·朝哪边」固定角。\n' +
              'syncTo   = 时间轴配对的对象 id：段相位直接跟着那一具的 time 走。\n' +
              '           要"我的第二段和她第二段同时发生"，就把两边的 sequence 秒数写成一样的，' +
              '再让对方当 syncTo。周期不一致会在控制台警告。\n' +
              'segLabels = 这一具自己的段名（面板和状态行照它印）。' },
      { type: 'note',
        text: '── 发呆时望着谁（lookNpc，写的是 props 里那个 NPC 的 id）──\n' +
              '这一项的**角度每帧现算**：取那个人的头骨位置，再换算成「她的头 → 那个人」的 yaw/pitch。\n' +
              '所以那个人挪位、换动作、换人，她下一帧自己就跟上，不需要在这里填角度。\n' +
              '要换个人就把 props 的 lookNpc 改成别的 id（比如 npc_noodle_cook / npc_yellow_jacket）。\n' +
              '下面两个是微调：强度 0 = 完全不看（退回「头·发呆低头」那个固定角），抬高 = 瞄头骨往上多少。' },
      { path: 'lookNpcW', label: '望着·强度', min: 0, max: 1, step: 0.01, fmt: 2 },
      { path: 'lookNpcUp', label: '望着·抬高', min: -0.20, max: 0.50, step: 0.01, fmt: 3, unit: 'm',
        hint: '相对那具 NPC 的头骨根部再往上多少（0.10 ≈ 眉心）。看着像在盯她脑门就调大' },
    ],
  },
  // 坐姿（npc_sit_01 / npc_sit_02 / child_01 那几具用的 sit.js）。
  // 只开放**腿**这一组：那三具的上半身（吃面 / 看手机 / 吃手指）是各自的既有行为，
  // 还没整理成一张能安全暴露的旋钮表；腿是这次用户点名要「和膝盖拆开调」的地方，
  // 而以前 sit 在这块面板里连一行都没有（显示「这个动作没有开放参数」）。
  sit: {
    title: '动作：坐（腿）',
    note: '这一组只调**腿**：坐高、屁股前后、脚往前伸、双脚外张、膝盖外张、脚踝离地。\n' +
          '上半身（吃面 / 看手机 / 吃手指 / 张望）仍按各自的 props 参数跑，暂不从面板开放。\n' +
          '「双脚外张」动的是脚的位置；「膝盖外张」只掰膝的朝向 —— 脚并拢、膝分开就靠后者。',
    items: [
      { path: 'seatH', label: '腿·坐高（髋）', min: 0.24, max: 0.55, step: 0.005, fmt: 3, unit: 'm',
        hint: '髋关节离地高度 ≈ 凳面 + 髋半径 0.07。调高会「悬空蹲」，调低屁股陷进凳面' },
      { path: 'hipBack', label: '腿·屁股后退', min: 0.15, max: 0.50, step: 0.005, fmt: 3, unit: 'm' },
      { path: 'footY', label: '腿·脚往前伸', min: -0.15, max: 0.35, step: 0.005, fmt: 3, unit: 'm',
        hint: '正 = 往前伸（膝盖降下来），负 = 收到凳子底下' },
      { path: 'footOut', label: '腿·双脚外张', min: -0.05, max: 0.30, step: 0.005, fmt: 3, unit: 'm',
        hint: '**只动脚**：每只脚再往外多少（米）' },
      { path: 'kneeOut', label: '腿·膝盖外张', min: 0, max: 1, step: 0.01, fmt: 2,
        hint: '**只动膝**：0 = 膝朝正前方，1 = 膝朝她自己那一侧的外侧；脚的位置一点不变' },
      { path: 'ankleZ', label: '腿·脚踝离地', min: 0.04, max: 0.20, step: 0.005, fmt: 3, unit: 'm',
        hint: '绑定值 = 脚掌刚好踩平。调大 = 踮脚，调小 = 脚会陷进地里' },
    ],
  },
  // 奶奶：坐在凳子上发呆 / 环顾（轮播）→ 听完孩子那段伸手摸两下 → 继续发呆（motions/grandma.js）
  grandma: {
    title: '动作：坐着发呆 / 环顾 / 摸两下',
    note: '**她整场都坐着不动**（走路已取消）。两个变体轮播：① 双手搭腿发呆 dazeSec 秒；' +
          '② 扭头环顾（关键帧 gazeKeys，串行转过去 + 停，自动算时长）。\n' +
          '听完 child-1 之后演一次：扭头 → 左手**从身后偏下绕过去**、贴到后背上摸 strokeCount 次 → ' +
          '**沿原路**收手、头回正。\n' +
          '⚠ `strokeTarget` 是**手腕**的目标：手掌还往前伸出 0.21 m，所以"想摸哪"要往下让一个手掌，' +
          '否则手掌会顶到他的脸（2026-11-21 用户看到的就是这个）。\n' +
          '★ 下面分成**三段**，别混：\n' +
          '　①「抚摸·手贴在他背上的那一段」= 真正在摸的时候的手位（压进/横移/抬高）、手掌三维朝向、肘的姿态；\n' +
          '　②「绕行」= 手还没贴上去（patReach）和收手（patBack）路上的中间点与肘的姿态；\n' +
          '　③「扭头 / 前倾 / 各段时长」。两组肘的旋钮是**分开的**（路上一个姿势、贴上背另一个），' +
          '中间按权重自动渐变，所以不会跳。\n' +
          '`strokeTarget` / `strokeDown` 是数组（世界坐标）不进滑条，用 `tgtUp` / `strokeLen` 两个活旋钮代替；' +
          '状态行会报「够不够得着」（overshoot）「手腕离地 / 肘离地」「实测环绕角 / 肘相对高度」。\n' +
          '下面这些滑条都是逐帧读的，改完立刻生效（不用重建对象）。\n' +
          '最上面那个「▶ 演一遍抚摸」按钮 = 立刻从头演一次，不用等剧情（调抚摸/绕行就靠它）。',
    items: [
      // 点一下立刻演一遍 —— 以前"触发一次"没有值的形状、只能去控制台敲 triggerPat()，
      // 调参时想看一眼绕后/收手就得等剧情，等于没法调。
      { type: 'button', label: '▶ 演一遍抚摸',
        hint: '立刻从头演那一套：扭头看他 → 左手从身后偏下绕过去、摸 strokeCount 次 → 原路收手、头回正。' +
          '演出中再点无效（状态行会印「正在演 抚摸后背」），演完自动回发呆；不碰剧情触发。' +
          '**暂停中点不了**（先松开下面的暂停）。',
        run: (m) => m.triggerPat() },
      // 暂停：时间停住、姿势照常重算 —— 想停在抚摸的某一帧上慢慢调手/肘就靠它。
      // noExport：它只是调参时的开关，不能跟着导出的 JSON 回到 props（否则一启动她就僵住）。
      { path: 'paused', type: 'check', label: '⏸ 暂停（时间停住，姿势照常）', noExport: true,
        hint: '勾上：相位 / 抚摸进度 / 呼吸全部停住，但每一帧仍按**当前参数**重摆姿势 —— ' +
          '所以可以停在抚摸的某一帧上，再拖手位、肘角、手掌朝向，看得见变化。松开继续。' +
          '（只用于调参，不会写进导出的 JSON。）' },
      { path: 'lean', label: '上身·前倾', min: 0, max: 40, step: 0.5, fmt: 1, unit: '°',
        hint: '两个变体共用的"略微前倾"' },
      { path: 'headDown', label: '上身·低头', min: 0, max: 40, step: 0.5, fmt: 1, unit: '°' },
      { path: 'breath', label: '上身·呼吸幅度', min: 0, max: 3, step: 0.05, fmt: 2, unit: '°' },
      { path: 'sway', label: '上身·重心摇摆', min: 0, max: 3, step: 0.05, fmt: 2, unit: '°' },
      { path: 'dazeSec', label: '轮播·发呆时长', min: 2, max: 30, step: 0.5, fmt: 1, unit: 's' },
      { path: 'gazeIn', label: '环顾·每帧转过去', min: 0.2, max: 2, step: 0.05, fmt: 2, unit: 's' },
      { path: 'handSide', label: '手·两手间距', min: 0.02, max: 0.25, step: 0.005, fmt: 3, unit: 'm' },
      { path: 'restThighUp', label: '手·搭腿高度', min: -0.05, max: 0.20, step: 0.005, fmt: 3, unit: 'm' },
      { path: 'restThighFwd', label: '手·搭腿前后', min: -0.10, max: 0.30, step: 0.005, fmt: 3, unit: 'm',
        hint: '正 = 往膝盖方向（模型 −y 是前）' },
      { path: 'elbowBend', label: '手·肘折角', min: 0, max: 60, step: 1, fmt: 0, unit: '°' },
      { path: 'handRoll', label: '手·掌心翻转', min: -90, max: 60, step: 1, fmt: 0, unit: '°' },
      // ================== 抚摸：手**贴在他背上**的那一段（真正在摸的时候）==================
      // 用户 2026-11-21：「你只给了绕行过程中的极值，没给真正抚摸过程中手、肘的位置角度」——
      // 这一组就是那时的值；下面「绕行」那一组只管去/回的路上。
      { type: 'note', text: '—— 抚摸·手贴在他背上的那一段（真正在摸的时候）——\n'
        + '这一组是手已经在背上滑的时候的值；去/回的路上用的是下面「绕行」那一组。\n'
        + '手腕的**绝对位置** = strokeTarget（世界坐标，数组不进滑条）+ 目标抬高 + 压进/横移；\n'
        + '状态行会印「手腕离地 / 肘离地 / 大臂环绕 / 肘相对」四个实测数，看着那四个数拖最省事。' },
      { path: 'tgtUp', label: '抚摸·目标抬高', min: -0.35, max: 0.30, step: 0.005, fmt: 3, unit: 'm',
        hint: '手腕目标再往上抬多少（负 = 压低）。**手掌还往前伸出 0.21 m**，' +
          '所以目标压到「想摸的位置 − 一个手掌」才不会顶到他的下巴/脸' },
      { path: 'strokeIn', label: '抚摸·压进他后背', min: -0.20, max: 0.20, step: 0.005, fmt: 3, unit: 'm',
        hint: '手腕沿「她 → 他」的水平方向再往里推多少：正 = 压进他的背，负 = 离开/悬空。' +
          '手"隔着几厘米摸空气"就是这条拖太负了' },
      { path: 'strokeSide', label: '抚摸·横向偏移', min: -0.25, max: 0.25, step: 0.005, fmt: 3, unit: 'm',
        hint: '往**她的左手边**横移多少（负 = 往她右手边 = 往他的头顶那侧）。' +
          '手掌在他背上"偏左/偏右"就是这个' },
      { path: 'strokeLen', label: '抚摸·一下的长度', min: 0, max: 0.30, step: 0.005, fmt: 3, unit: 'm',
        hint: '0 = 用 props 的 strokeDown 原长度；>0 = 按这个长度沿同一方向滑' },
      { path: 'strokeArmWrap', label: '抚摸·大臂水平摆角', min: -130, max: 130, step: 1, fmt: 0, unit: '°',
        hint: '**抚摸时**肘绕「肩→腕」轴摆在哪儿：0 = 肘朝下外，**正 = 往身后**，负 = 甩到身前（贴着他那侧）' +
          '（±90 就已经转满一圈，再大是绕回来）。' +
          '和绕行那一组的 armWrap 分开：路上一个姿势、贴上背之后另一个姿势，中间自动渐变' },
      { path: 'strokeElbowDrop', label: '抚摸·肘相对高度', min: -0.20, max: 0.20, step: 0.005, fmt: 3, unit: 'm',
        hint: '**抚摸时**肘比「肩→腕 连线」高/低多少：负 = 压低（手从下面贴上他的背）' },
      // ★ 两个**关节角**（用户 2026-11-21：「肘能不能动起来，能不能调大臂小臂夹角；
      //   肩膀能不能动起来，能不能调大臂与胸腔的夹角」）。0 = 保持 IK 的自然姿势。
      { path: 'patShoulder', label: '抚摸·肩再抬', min: -90, max: 90, step: 1, fmt: 0, unit: '°',
        hint: '**大臂 ↔ 胸腔**：在 IK 解出来的姿势上把大臂相对躯干再抬/压 —— 正 = 抬起来（离躯干更远），' +
          '负 = 收进去。拖它手会离开 strokeTarget（状态行报「手腕离目标 x cm」）。' +
          '想要绝对角度就拖到状态行「大臂 51°」变成你要的数（0 = 垂下 / 90 = 平举）' },
      { path: 'patElbow', label: '抚摸·肘再折', min: -140, max: 140, step: 1, fmt: 0, unit: '°',
        hint: '**大臂 ↔ 小臂**：在 IK 解出来的姿势上把肘折起来 / 打开 —— 正 = 折（夹角变小），' +
          '负 = 往伸直方向打开（最多到 178°，再往前就成"肘朝后反折"，人做不到，已夹住）。' +
          '状态行报实测「大臂小臂 xxx°」（180 = 完全伸直）；拖到读到你要的角度就行' },
      { path: 'handRollPat', label: '抚摸·掌心翻转', min: 0, max: 120, step: 1, fmt: 0, unit: '°',
        hint: '手掌**绕小臂轴自转**（这一维是滚转），让掌心朝他的背而不是立着切进去' },
      { path: 'strokePalmBend', label: '抚摸·手腕上下折', min: -90, max: 90, step: 1, fmt: 0, unit: '°',
        hint: '绕「小臂 × 上」折腕（这一维是俯仰）：让掌心**贴平**他的背 / 立起来。' +
          '和上面那条滚转、下面那条偏航合起来就是完整的三维手掌朝向' },
      { path: 'strokePalmTurn', label: '抚摸·手掌绕竖轴', min: -90, max: 90, step: 1, fmt: 0, unit: '°',
        hint: '手掌绕竖直轴转（这一维是偏航）：掌心朝他的头侧 / 脚侧' },
      { path: 'strokeCount', label: '抚摸·次数', min: 1, max: 5, step: 1, fmt: 0 },
      { path: 'strokeDownT', label: '抚摸·往下时长', min: 0.15, max: 2, step: 0.05, fmt: 2, unit: 's' },
      { path: 'strokeUpT', label: '抚摸·回位时长', min: 0.15, max: 2, step: 0.05, fmt: 2, unit: 's' },
      // ================== 绕行：手从腿上绕到背后 / 再原路回来 ==================
      { type: 'note', text: '—— 绕行：手从腿上绕到背后、再原路回来的那一段 ——\n'
        + '这一组只管**路上**：手还没贴到他背上（patReach）和收手（patBack）的时候。\n'
        + '★ 路线的中间点 = 目标点再「往她左手边 arcOut / 往身后 arcBack / 往下 arcDown」——'
        + '所以手是从他背后偏下方绕进去的，不是从前面穿过去。' },
      { path: 'arcOut', label: '绕行·往她左侧', min: 0, max: 0.45, step: 0.01, fmt: 2, unit: 'm' },
      { path: 'arcBack', label: '绕行·往身后', min: 0, max: 0.45, step: 0.01, fmt: 2, unit: 'm',
        hint: '手腕路径经过的中间点往身后退多少（手从背后过去，不从前面穿）' },
      { path: 'arcDown', label: '绕行·往下', min: 0, max: 0.45, step: 0.01, fmt: 2, unit: 'm',
        hint: '中间点比目标低多少 —— "从下面绕"就是这条' },
      { path: 'armWrap', label: '绕行·大臂水平摆角', min: -130, max: 130, step: 1, fmt: 0, unit: '°',
        hint: '**去/回的路上**肘绕「肩→腕」轴摆在哪儿：0 = 原来的"肘朝下外"' +
          '（肘横在胸前，手从上面下来 ⇒ 像摸脸）；**正 = 往身后**，负 = 甩到身前；60–90 才像从背后绕过去' },
      { path: 'elbowDrop', label: '绕行·肘相对高度', min: -0.20, max: 0.20, step: 0.005, fmt: 3, unit: 'm',
        hint: '**路上**肘比"肩→腕 连线"高/低多少：负 = 压低（从下面钻过去），正 = 抬肘（手会从上面压下来）' },
      // ================== 扭头 / 前倾 / 各段时长 ==================
      { path: 'headTurn', label: '抚摸·扭头看他', min: 0, max: 70, step: 1, fmt: 0, unit: '°' },
      { path: 'leanPat', label: '抚摸·前倾到', min: 0, max: 70, step: 1, fmt: 0, unit: '°',
        hint: '够不着就加这个（肩会往前压）；overshoot 还是 > 0 就要挪凳子' },
      { path: 'twistPat', label: '抚摸·腰扭转', min: 0, max: 30, step: 1, fmt: 0, unit: '°' },
      { path: 'turnT', label: '抚摸·扭头时长', min: 0.15, max: 2, step: 0.05, fmt: 2, unit: 's' },
      { path: 'reachT', label: '抚摸·伸手时长', min: 0.15, max: 2, step: 0.05, fmt: 2, unit: 's' },
      { path: 'backT', label: '抚摸·收手回正', min: 0.15, max: 2, step: 0.05, fmt: 2, unit: 's' },
      { type: 'note', text: '—— 坐姿 / 腿 ——' },
      { path: 'seatH', label: '坐·髋高', min: 0.24, max: 0.55, step: 0.005, fmt: 3, unit: 'm' },
      { path: 'hipBack', label: '坐·屁股后退', min: 0.15, max: 0.50, step: 0.005, fmt: 3, unit: 'm' },
      { path: 'ankleY', label: '腿·脚往前伸', min: -0.05, max: 0.35, step: 0.005, fmt: 3, unit: 'm' },
      { path: 'ankleZ', label: '腿·脚踝离地', min: 0.04, max: 0.20, step: 0.005, fmt: 3, unit: 'm' },
      { path: 'kneeOut', label: '腿·膝盖外张', min: 0, max: 1, step: 0.01, fmt: 2 },
      { path: 'footOut', label: '腿·脚外张', min: 0, max: 20, step: 0.5, fmt: 1, unit: '°' },
    ],
  },
};

/** 包里给 · 只要给出这三个就够（其余字段沿用动作自己的默认值） */
export function hasMotionTune(name) {
  return !!(MOTION_TUNE[name] && MOTION_TUNE[name].items);
}

/** 把注册表里的一段拼成 tuner 的 groups（root 指向 motion.p，改动立即生效）。
 *  返回**数组**：动作参数一组，轮播时长一组；没有登记的动作返回一个说明用的 note 组。 */
export function makeMotionGroups(motion) {
  if (!motion || !motion.p) return [];
  const spec = MOTION_TUNE[motion.name];
  if (!spec) {
    return [{
      name: `动作（${motion.name || '未知'}）`,
      items: [{ type: 'note', text: `这个动作（${motion.name}）没有开放调参项。\n` +
        '要加就在 dev/motion-tune.js 的 MOTION_TUNE 里登记一段。' }],
    }];
  }
  const groups = [{
    name: spec.title,
    items: [
      ...(spec.note ? [{ type: 'note', text: spec.note }] : []),
      // 按钮类条目的 `run(motion)` 在这里绑上这一具实例 —— 注册表是静态的，拿不到实例。
      // 写法：{ type: 'button', label: '演一遍抚摸', run: (m) => m.triggerPat() }
      ...spec.items.map((it) => (it.type === 'button'
        ? { ...it, root: null, onClick: () => { if (typeof it.run === 'function') it.run(motion); } }
        : { ...it, root: motion.p })),
    ],
  }];
  // 序列时长：**按这一具自己的 p.sequence** 出滑块 —— 不同人可以有不同段数、不同段名，
  // 甚至同一个名字出现两次（蓝袄小伙是 phone / gaze / phone：玩手机 → 跟她说话 → 又玩手机）。
  // 注册表里的 spec.sequence 只在实例没写 sequence 时兜底。
  const instSeq = Array.isArray(motion.p.sequence)
    ? motion.p.sequence.filter((s) => Array.isArray(s) && typeof s[0] === 'string').map((s) => s[0])
    : null;
  const seqNames = (instSeq && instSeq.length) ? instSeq : (spec.sequence || null);
  if (seqNames && seqNames.length) {
    const items = seqNames.map((seg, i) => ({
      path: `seqSec${i}`,
      label: `${segLabel(seg, motion.name, motion.p && motion.p.talkMode, motion.p && motion.p.segLabels)} 时长`,
      min: 0, max: 40, step: 0.5, fmt: 1, unit: 's',
      root: seqProxy(motion, seqNames),
    }));
    groups.push({ name: '轮播节奏', items: [
      { type: 'note', text: '每段几秒（0 = 跳过该段）。改完立刻重建轮播表，不用重启。' },
      ...items,
    ] });
  }
  return groups;
}

const SEG_LABEL = {
  wipe: '擦柜台', idle: '发呆', look: '看客人',
  pocket: '双手插兜', phone: '掏手机',
  // 奶奶（2026-11-21 起只剩坐姿）：daze / gaze 是两个发呆变体，pat* 是那一套一次性动作
  daze: '坐着发呆', gaze: '扭头环顾',
  patTurn: '扭头看他', patReach: '伸手过去', patStroke: '抚摸后背', patBack: '收手回正',
  hidden: '隐身等待', in: '淡入', walk: '缓行', stop: '收步',
  reach: '抬手', stroke: '抚摸后背', unreach: '收手', sit: '坐下', seated: '坐着发呆',
  stir: '煮面', putDown: '放下勺子', wait: '等面发呆',
};

/** 一个只活在面板里的"序列适配器"：读/写当前 motion 的 sequence 时长。
 *  动作本身不认 seqSecN 这种字段 —— 它只认 setSequence([[name, 秒], ...])。 */
function seqProxy(motion, names) {
  if (motion.__seqProxy && motion.__seqProxy.__names === names.join(',')) return motion.__seqProxy;
  const cur = () => {
    const list = (motion.p && Array.isArray(motion.p.sequence)) ? motion.p.sequence : [];
    return names.map((n, i) => {
      // **位置优先**：同一个人可能把同一段用两次（phone / gaze / phone），按名字找会两次都读到第一段。
      // 名字对不上（round 1 的旧 props 顺序不同）才退回按名字找。
      const here = list[i];
      if (Array.isArray(here) && here[0] === n) return +here[1] || 0;
      const hit = list.find((s) => Array.isArray(s) && s[0] === n);
      return hit ? (+hit[1] || 0) : 0;
    });
  };
  const proxy = {};
  names.forEach((n, i) => {
    Object.defineProperty(proxy, `seqSec${i}`, {
      get: () => cur()[i],
      set: (v) => {
        const arr = cur();
        arr[i] = Math.max(0, +v || 0);
        const seq = names.map((nm, j) => [nm, arr[j]]).filter(([, s]) => s > 0);
        motion.p.sequence = seq;
        if (motion.setSequence) motion.setSequence(seq);
      },
      enumerable: true,
    });
  });
  Object.defineProperty(proxy, '__names', { value: names.join(','), enumerable: false });
  motion.__seqProxy = proxy;
  return proxy;
}

/** 导出用：把当前动作名 + 它的可调参数打成一个对象（挂到导出的 JSON 上）。 */
export function motionSnapshot(motion) {
  if (!motion || !motion.p) return null;
  const spec = MOTION_TUNE[motion.name];
  const out = { name: motion.name };
  if (!spec) return out;
  for (const it of spec.items) {
    if (it.root || !it.path) continue;
    // noExport：纯调参用的开关（比如「暂停」）不能跟着导出回到 props，
    // 否则"暂停着导出 → 贴回 props → 一启动她就僵住"，而且很难看出来是为什么。
    if (it.noExport) continue;
    const v = motion.p[it.path];
    if (typeof v === 'number') out[it.path] = +v.toFixed(4);
    else if (typeof v === 'boolean') out[it.path] = v;
  }
  // 不是旋钮、但**是这一具的身份**的字段：字符串 / 小对象。
  // 以前这些被静默丢掉，于是"把导出的 JSON 贴回 props"会悄悄抹掉两个机制：
  //   蓝袄小伙的 syncTo（和黄袄姑娘严格同相）与 talkNpc（说话段朝她）——
  //   贴回去之后人还是坐在那儿，只是各演各的、说话也不看人，面板上完全看不出来。
  // 现在照原样带出去，导出的 JSON 才是**可以整块替换**的。
  for (const k of PASSTHROUGH_KEYS) {
    const v = motion.p[k];
    if (v === undefined) continue;
    if (typeof v === 'string' && !v) continue;   // 空串 = 没设，别往 props 里写噪音
    out[k] = v;
  }
  if (spec.sequence) {
    // 导出这一具**自己**的 sequence（不是注册表那份）：段名、段数、顺序逐字带回去。
    const list = motion.p.sequence;
    out.sequence = Array.isArray(list)
      ? list.filter((s) => Array.isArray(s)).map((s) => [s[0], +s[1] || 0])
      : spec.sequence.map((n) => [n, 0]);
  }
  return out;
}

/** 导出时一起带出去的"身份字段"（没有滑条：字符串或小对象）。加新的一位就加一行。 */
const PASSTHROUGH_KEYS = ['variant', 'lookNpc', 'talkNpc', 'syncTo', 'segLabels'];

/** 状态行用：把 variant 翻成中文（没有登记的就原样显示）。
 *  优先级（后者覆盖前者）：
 *    ① 全局 SEG_LABEL（wipe / phone / gaze …）
 *    ② 动作自己登记的 segLabels（同一个 "phone"，卫衣小伙是「掏手机」、坐着的这位是「玩手机」）
 *    ③ talk=true 且是 gaze 段 → 「说话」（talkMode=1 的那具不是看镜头）
 *    ④ **这一具自己的** motion.params.segLabels —— 黄袄姑娘在 props 里写了
 *       { idle:看阿姨, gaze:看NPC, phone:玩手机 }，面板就照这个印，
 *       因为"看的是谁"只有那具 NPC 自己知道（共用 seat 的厚袄小伙不写，仍走 ②③）。
 */
export function segLabel(variant, motionName, talk = false, labels = null) {
  if (labels && labels[variant]) return labels[variant];
  if (talk && variant === 'gaze') return '张望/说话';
  const spec = motionName ? MOTION_TUNE[motionName] : null;
  if (spec && spec.segLabels && spec.segLabels[variant]) return spec.segLabels[variant];
  return SEG_LABEL[variant] || variant;
}
