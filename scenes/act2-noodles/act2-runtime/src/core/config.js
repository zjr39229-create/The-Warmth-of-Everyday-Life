// 全局参数：所有"魔法数字"集中在这里。
// 想改观感先改这里；URL 参数可覆盖（见 applyOverrides）。
import * as THREE from 'three';
// 情节交互数据表：纯数据、无 import，可被 node 直接 import 做自检
import { STORY } from './story-data.js';

export const RIG = {
  eye: [2.7435119061990223, 0.17552295376117266, -0.7005540315927244],
  up: [0.006258409919355812, -0.9921369857137043, -0.12500013553675077],
  forward: [0.7727184402528133, -0.07454480279988113, 0.6303564741230049],
  yaw: 50.6 * Math.PI / 180,
  // 光照唯一来源：src/gfx/lightrig.js ← light_rig_v2.json。
  // 这里不再保留第二份 light 常量（旧 key 已删除，rig_diff.py 会检查）。
};

export const CONFIG = {
  fov: 50,
  startPitch: -48,          // 初始俯角（度）
  // 加载：同时在飞的请求数。首屏 131 个 bin / 40.6 MB，串行时每个请求都要白等一个 RTT
  // （20 Mbps + 40 ms 下光排队就 5 s，实测串行 25.8 s vs 理论 18 s）。
  // ?par=N 可覆盖；?nocache=1 关掉本地缓存（见 core/assetcache.js）。
  net: { concurrency: 6 },
  // 姿态：吃面时从 A 插值到 B（眼位 + FOV）。
  // 俯仰不在这里——俯仰归玩家（鼠标），否则"弯腰"会把视线从碗上拽走。
  posture: {
    A: { fwd: 0.08, drop: 0.15, fov: 50 },   // 常态前倾
    B: { fwd: 0.14, drop: 0.27, fov: 42 },   // 吃面弯腰
  },
  // 鼠标视角：指针锁定 + 准星在正中（标准 FPS），灵敏度按 FOV 缩放
  //
  // ⚠ 2026-11-20 导演口径：**不要硬边界，一堵墙卡住视野不能接受。**
  //   所以 pitchMin / pitchMax / pitchOvershoot 那三个"硬夹"字段已经删掉。
  //   视野的边界现在只有两样东西：
  //     1. 软边界（comfort*）+ 越界阻尼（edge*）—— 纯阻力，推得慢但推得动；
  //     2. ±90° 的数学兜底（edgeBarrier*）—— fwd 与 UP 平行会让投影变 NaN，
  //        但它是**渐近压缩**：输入 → 0、位置永远在动，且正常交互碰不到。
  //   手感公式全在 scene/look-edge.js（纯函数、有单测）。
  look: {
    // 下面这套是 2026-11-18 用 ?tune=1 调参台定稿的手感（用户实机验收）：
    //   小动作更沉一点（0.09）、大小动作改用同一个时间常数、灵敏度略降、快档阈值下调；
    //   抬头阻尼按第一幕的逻辑，但舒适区 40°、回漂 1.0/s（比第一幕更缓）。
    sens: 0.002,            // 弧度/像素（基准 FOV = 50°）
    // 抬头阻尼：逻辑照搬第一幕（act1-phone/act1-scene/src/player.js 的 pitchLimit 那段）。
    //   越过 pitchComfort 之后每帧朝舒适区滑回 pitchReturn 的比例 —— 一松劲就自己滑回来。
    //   注意这里**没有**"最多只能超出多少"了：回漂本身就有平衡点，不需要硬帽。
    pitchComfort: 40 * Math.PI / 180, // 舒适抬头上限（越界阻尼 / 回漂的起点）
    pitchDownComfort: -60 * Math.PI / 180, // 低头软边界（默认模式；情节层按状态覆盖）
    pitchReturn: 1.0,                 // 向上回漂速率（1/s，定稿值；第一幕原版是 1.4）
    // 向下 / 左右的回漂速率（1/s）。0 = 不回漂（= 单纯阻力）。情节层按状态覆盖。
    edgeReturnDown: 0,
    edgeReturnYaw: 0,
    // ── 越界阻尼：导演在 ?tune=stage 里按 S0/S1/S2S3 逐段调 ──
    // 默认全 0 = 功能关闭，默认模式（非情节）手感与之前逐帧一致（除了下面的数学兜底）。
    edgeAUp: 0,             // e^(−a·x) 里的 a（1/°，抬头）
    edgeADown: 0,           // 同上（低头）
    edgeAYaw: 0,            // 同上（左右，围绕 yawBase 的对称窗口）
    edgeWSens: 1,           // 指数作用在"灵敏度"上的权重 0..1（1 = 增量整体衰减）
    edgeDSmooth: 0,         // 指数作用在"平滑时间常数"上的增量（秒，加在快档混音之后）
    edgeSmoothCap: 0.35,    // 惯性封顶（秒）：超过 ~0.4 s 主观上像掉帧/晕，全局共用
    edgeStSlew: 2.0,        // 惯性变化限速（s/s）：防方向反转 / 拖滑条时闪一下
    // ── ±90° 数学兜底（不是墙）──
    edgeBarrierStartDeg: 80, // 多少度之内完全恒等（不影响调好的手感）
    edgeGuardDeg: 89.5,      // 渐近上限；只有脚本给定的角度会真的被夹在这里
    // S2 平滑：临界阻尼（Unity SmoothDamp 同款），帧率无关。
    // smoothTime = 0 时退回 S1 的"立刻跟随"（?smooth=0 可随时 A/B）。
    smoothTime: 0.09,       // 基准（秒）：小动作的"重量"
    smoothTimeFast: 0.09,   // 大动作时间常数（定稿与基准相同：甩视角也不抢速度，靠 smoothDamp 自己收敛）
    fastSpeed: 800,         // 输入角速度阈值（度/秒）：超过就全用 fast
    fastRange: 15,          // 剩余角度阈值（度）：剩得越多越用 fast（单次大甩也受益）
    maxStep: 0.05,          // dt clamp（秒）：切后台/掉帧回来时不让一帧吃掉整段
    // S3 静止晃动（幅度都是"度"）。全部走 Perlin/噪声而不是纯正弦——
    // 单频正弦会看出"机器摇摆"，参考 Unreal CameraShake / Cinemachine 的做法。
    //
    // ⚠ 默认关闭，且已定稿为永久关闭（2026-11-18 用户："镜头的呼吸直接关了算了"）。
    //   原因不是"不好看"，是它和这种点云渲染器冲突：
    //   我们的点是 1–3 px 的**硬边方块**、无抗锯齿、写深度。相机只要挪 0.05 px，
    //   全屏就有 1–4% 的点跨过像素边界整块亮灭 —— 实测（1280×720，逐帧像素差）：
    //     静止 0.00 / 开着 sway 1.8–2.7（MAD，255 制）。
    //   而 sway 的实际幅度只有 ±0.25°~±0.5°（约 1–2 px / 16 s），**慢到看不出是相机在动**，
    //   于是主观上就成了"粒子没挪窝，整片画面在频繁震动"。
    //   参考实现（feature/reference 的 ParticleField）也是这个取舍：相机静止，
    //   全部"活气"由粒子的逐点漂移提供（见 CONFIG.drift）。
    //   代码与参数保留（?sway=1 仍可打开做实验），只是不再默认参与画面。
    sway: {
      enabled: false,       // 定稿：关；?sway=1 打开做 A/B
      breathHz: 0.22,       // 呼吸频率（≈4.5 s 一次）
      breathAmp: 0.08,      // 呼吸俯仰幅度
      driftHz: [0.06, 0.13],// 两层慢漂移，避免周期感
      driftAmp: [0.25, 0.15], // 漂移幅度：yaw / pitch
      tremorHz: 9,          // 手部微颤
      tremorAmp: 0.008,
      idleSpeed: 30,        // 输入角速度低于它（度/秒）才算"静止"
      idleDelay: 0.8,       // 静止多久才开始晃（秒）
      fadeIn: 0.6,          // 淡入时长（秒）
      fadeOut: 0.25,        // 一动就淡出（秒）
    },
  },
  // 静物运行时受光的**全局倍率**（`?tune=lit` 实时调）。
  // 每件物件自己的底数在 props.json 里（"litAmb" / "litDir" / "litGain"），
  // 这里只是在它上面再乘一层 —— 这样一次拖动就能同时影响桌子、凳子、以后所有小件，
  // 而且桌子的 3 张克隆表（material.clone()）也会跟着变（它们各自持有一份 uniform）。
  // 桌子那一排：T01 本体是**折叠桌的两片板**（自带一条铰链缝），
  // dup=true 时再拼一张同样的在右边（0.61 m）。2026-11-18 用户要求去掉右边那张，
  // 只留左边两片，给身后的 NPC 让位 —— 想摆回来把 dup 改 true 即可。
  table: { dup: false, dupOffset: 0.61 },
  // 桌上一组小物件 + 人眼位的**整体平移**（米），沿桌子自己的两条轴分解：
  //   along  = 桌宽方向（也就是拼桌那张的方向）
  //   across = 桌深方向
  // ⚠ 桌子的长宽跟世界 xy 轴不是平行的（yaw 44.5°），所以绝不能用世界 x/z 直接加。
  // 桌子本身不动 —— 只挪"碗/纸巾/手机/充电宝"和座位，四件东西彼此、以及跟眼位的相对关系不变。
  // 桌上一组小物件（碗/面/纸巾/手机/充电宝）的整体平移，沿桌子自己的两条轴分解：
  //   along  = 桌宽方向（拼桌那张的方向）　across = 桌深方向
  // ⚠ 桌子的长宽跟世界 xy 轴不平行（yaw 44.5°），绝不能用世界 x/z 直接加。
  propShift: { along: 0.02, across: -0.255 },
  // 人眼位的平移，**和物件解耦**（同一套两轴分解 + 一个竖直的 up）。
  // 想让镜头"更正对着面"，就单独拖这一组，不要动 propShift。
  // up（2026-11-20 加）：沿**世界 UP** 抬/降眼睛（米）。?tune=place 里选中「用户（镜头）」时
  // 三个滑条就写这三个字段 —— 前后 = across、左右 = along、上下 = up。
  eyeShift: { along: 0.01, across: -0.29, up: 0 },
  // 单个物件的微调（?tune=shift 的第三组）：在"整组平移"之上再叠一层，只有这里点名的物件会动。
  // 三个分量同 propShift 的约定，多一个 up：
  //   along  → 桌宽方向　across → 桌深方向　up → **沿世界 UP 向上**（米）
  // 用途：换了新的充电宝（厚 20 mm vs 原来 16 mm），手机要跟着抬高；这种"换件导致的落点变化"
  // 不该去动整组平移，否则碗/纸巾会一起跑。
  // ⚠ up 是真正的竖直方向，不是世界 y —— 世界是 Y 向下且地面还有 7° 倾斜，直接加 y 会斜着走。
  itemShift: {
    PWR: { along: 0, across: 0, up: 0 },
    PHN: { along: 0, across: 0, up: 0 },
  },
  // 孩子那张米色凳子的**摆放微调**（?tune=seat 实时生效）。
  // u/v 是相对 props.json 里 S02_D 的 at 的偏移（米），沿**桌子自己的两条轴**：
  //   u → 桌宽（= 原来拼桌那张的方向）　v → 桌深（远离玩家 / 朝柜台）
  // ⚠ 不是世界 x/z：世界 X 投到地面那条轴和桌宽差 45°，拖"左右"会斜着走（用户抓过）。
  // 走的是和 propShift 同一套"改 uOrigin + 同步 pr.at"，所以 OBB 影子跟着一起走。
  // 定稿：面板 [复制 JSON] 里的 stool.at 抄回 props.json 的 S02_D，再把这里归零。
  stool: { id: 'S02_D', u: 0, v: 0, yaw: 0 },
  // 蒙皮 NPC 的摆位台状态（?tune=npcplace / ?tune=auntie）。
  //   sel 选中的 id；u/v 是**相对基准**的增量（米，沿场景两条轴）；yaw 是绝对朝向角。
  //   调完把 [复制 JSON] 里的 at / yaw 抄回 props.json 那一具。
  npcPlace: { sel: null, u: 0, v: 0, z: 0, yaw: 0 },
  // ⚠ 这里原来有一段 `stand: {...}`（阿姨的 7 个动作参数），2026-11-19 删掉了：
  //   动作参数现在由面板**直接写进正在跑的那个 motion.p**（注册表在 dev/motion-tune.js），
  //   不再经过 CONFIG 里的一份镜像 —— 少一层"改完还要记得推一次"的同步。
  // 粉色凳子 + **任意物件的摆位编辑**（?tune=pink）。
  // 这块不再只服务粉色凳：sel 记录"现在选中的是哪件"，面板可以直接切到场景里任意一件静物。
  //   sel  选中的物件 id（props.json 里的 id）
  //   on   显示/收起**当前选中的那件**（收起时 OBB 影子一起消失）
  //   u/v  沿**桌子自己的两条轴**（桌宽 / 桌深），不是世界 x/z；换选中物件时归零
  //   yaw  绝对朝向（度）：选中时自动取那件物件当前的 pr.yaw，所以不拖它就不动
  pink: { id: 'pink_stool', on: true, sel: 'pink_stool', u: 0, v: 0, yaw: 62 },
  // 幼童 NPC 的**实时覆盖**（?tune=child）。默认值 = props.json 里的出厂值，
  // 所以不开调参台时 applyChild() 写回去的数与 props 一致，等于没动。
  // 定稿流程：面板 [复制 JSON] → 把 yawAbs / 坐姿 / 光值抄回 props.json 的 child_01，
  // 再把这里改回同一组数（保证下次加载时两者不打架）。
  child: {
    id: 'child_01',
    yaw: 27,             // 绝对朝向（度，0 = 面向世界 +Z）。**绕屁股转**，不是绕脚转
    hipBack: 0.19,       // 脚相对骨盆往前伸多少（米）—— 只动脚，屁股不动
    ankleZ: 0.115,       // 脚踝离地高度（米）—— 只动脚，屁股不动
    // 骨盆比座面高多少（= 屁股那层肉的厚度）。**不是用户旋钮**：座面高从凳子的几何量，
    // 这个偏移是骨架/网格的解剖常数（幼童约 0.06）。改它会让屁股离开座面。
    hipOffset: 0.06,
    litGain: 0.8,        // 总亮度倍率（乘在 litShade 的结果上）
    envAdd: 0.0,         // 额外补的环境光（标量，把暗处的他提起来）
    dirK: 0.9,           // 方向项倍率：越大，明暗对比越强
    sheen: 0.0,          // 环境镜面（额头/衣料高光）
    shadowScale: 0.5,    // 影子胶囊半径倍率（0.55 ≈ 按身高自动算出来的值）
    // 手"没事干"时放在哪（发呆 / 张望 / 另一只手不吃手时）。这四个直接写进 motion.params，
    // 必须和 props.json 的 child_01 一致（run 一次就同步，面板改了以面板为准）。
    restThigh: 0.95,     // 0 = 悬在胸前（旧姿势）；1 = 放在大腿上
    restThighUp: 0.05,   // 腕比大腿中轴高多少米
    restThighFwd: 0.08,  // 正 = 朝膝盖（往前），负 = 朝屁股
    restThighSide: 0.1,  // 朝自己那一侧外扩
    // 大臂↔小臂的夹角：在 IK 之后再折一个角（度，正 = 更弯）。
    // 0 = 完全照 IK 解出来的算（手放大腿时那是一条直线，因为距离正好卡在臂展边缘）。
    elbowBend: 20,
  },
  litProp: {
    // 2026-11-19：env 0.6→0.5、dir 0.58→0.85 —— 原来环境光是方向项的两倍多，
    // 暗面被抬得跟亮面差不多，所以"明暗区分不明显"。现在方向项成为主对比来源，
    // 环境交给下面的半球项去分"朝天/朝下"。
    gain: 1.0, env: 0.42, dir: 1.00, sheen: 0.36,
    // hemi：把"一整块常量环境光"拆成上/下两种环境色，按法线插值。
    //       mix=0 完全回到旧观感（逐像素可 A/B）；up/down 是相对物件自己 uLEnv 的倍率。
    hemi: { on: true, mix: 0.5, up: 1.10, down: 0.31, azK: 0.35 },
    // ao：逐点 AO 的强度（1 = 全吃）。AO 只乘环境项，不动直射光。
    ao: 0.60,
    // bounce：桌面反弹光（真光源）。位置取 T01 的世界包围盒中心，亮度每帧 × mood.bright，
    //         所以吃面提亮时它也跟着变强；falloff 是衰减半径（米）。
    bounce: { on: true, gain: 1.0, falloff: 1.6, colour: [1.0, 0.97, 0.90] },
    // 分解视图：0 正常 / 1 环境 / 2 直射 / 3 AO / 4 阴影可见度 / 5 半球因子 / 6 桌面反弹。
    // ?litdbg=N 直接进；?tune=lit 面板上也有。
    dbg: 0,
    // 软化 Lambert：0 = 旧行为（硬交界）；0.2 ≈ 明暗过渡自然一点。
    wrap: 0.22,
    // 高光强度 / 锐度（归一化 Blinn-Phong，粗糙度大的物件会自动变钝）
    specK: 0.30, specP: 30,
  },
  // 地面湿反射（运行时 envmap）：只作用于贴地的场景点，`?refl=0` 完全关掉。
  // 数值沿用 P3 定稿（Lead 的指标：强度上限 0.22、不产生新的纯白像素），
  // 区别是现在**每帧实时查表**，所以吃面段提亮时它会跟着变强。
  // 想调：`?tune=refl`。
  refl: {
    enabled: true,
    gain: 2.2,          // env 是夜景（均值 ~0.07），×2.2 才看得见（2026-11-18 用户调参定稿）
    maxI: 0.21,         // 强度上限
    band: 0.15,         // 只碰离地这么近的点（米）
    falloff: 8.0,       // 距离衰减到零的距离（米）
    wetBase: 0.55,      // 湿度底噪：湿处反射强、干处弱
  },
  // 代理阴影（路线 A 的"投影"）：给每个 NPC 一串**骨头胶囊**，场景点被胶囊挡住 sign 光时压暗。
  // 为什么用胶囊而不是网格：点云没有面、没有阴影贴图，而胶囊的求交是 O(1) 的解析式，
  // 且形状永远跟着骨骼走 —— 人走路、抬手、坐下，影子自动跟着变，不需要重新烘焙。
  //
  // 选择规则：**只要这个 NPC 存在（可见 + 淡入完成），就一定有影子**。
  // 早先按"在不在画面里 → 离眼睛远近"挑前几个，镜头一转选中的集合就变了，
  // 表现就是影子忽有忽无 —— 那条路已经删掉，现在只按 id 稳定排序取前 maxNpc 个（安全阀）。
  // 排除只有三种：不可见 / 还没淡入 / props.json 里写了 "shadow": 0。
  //
  // 预算：胶囊在 uniform 里按 NPC 分段（每具 10 个槽），着色器先拿每具自己的包围球早退 ——
  // 所以"每具都给"的代价是每点 4 次点积，而不是 40 次胶囊求交。
  shadow: {
    enabled: true,
    strength: 0.75,     // 相对压暗上限（0 = 关，1 = 亮处也能压到全黑）
    // 自适应对比度：影子"看不看得出来"取决于它和周围的**绝对亮度差**，不是压暗比例。
    // 亮的地方（吃面时提亮变暖的场面）按 strength 压就已经够了，不再额外加黑；
    // 暗的地方（黑地面）按比例压完只剩几个色阶，就补到这个绝对差为止。
    minDelta: 0.04,     // 最小亮度差（线性，0..1）：约等于 8 位色阶里的十来级
    soft: 0.11,         // 软边宽度（米）：大了会糊成一团，小了像剪纸（2026-11-18 用户调参定稿）
    rayLen: 2.0,        // 沿光线回溯多远还认为被挡住（米）
    // ⚠ 不是"挑几个投影"，是**数组上限**：只要 NPC 存在就一定有影子（见 proxy-shadow.js）。
    //   2026-11-19 从 4 抬到 7（留 3 具余量），同步抬了 MAX_SH_NPC / MAX_SHADOW；
    //   接入卫衣小伙（第 7 具投影）时再抬到 8；2026-11-20 场上已经是 11 具蒙皮 NPC
    //   （黄袄姑娘 / 厚袄小伙 / 蓝袄小伙 陆续进来），8 已经不够 —— 按 id 排序取前 8 个，
    //   排在后面的 npc_winter_jacket / npc_yellow_jacket 当时**一直在没影子的状态**，
    //   接入灰外套小伙（周）时一并抬到 12 并留 1 个余量。
    //   真超了会在控制台响一次 warn，并在 __act2.shadow.stats().dropped 里报出被丢的 id。
    maxNpc: 12,
    // 贴地接触暗区：近垂直的灯照出来，影子本来缩在脚底；平视时整块躲在腿后面，
    // 等于没有。这一层不看光线方向，只回答"人和地接触了没有"。
    // 半径/高度是用户实测调下来的：只罩住鞋底那一圈，不往地面糊一片。
    pool: { on: true, radius: 0.16, height: 0.19 },
    // 静物的投影：每个物件一个 OBB，影子 = 盒子的体积沿光线投到承接面上 ——
    // 形状跟着物件走（椅子是椅子、纸巾盒是纸巾盒），不再是"围着它画个圆"。
    // 尺寸全部来自各自的 bbox，加物件不用改代码；要关就在 props.json 写 "shadow": 0。
    props: { on: true },
    // 静物影子的两个调节量（和 NPC 影子共用 strength / minDelta，所以深浅天然一致）：
    //   soft    边缘渐变宽度 —— 贴边最深、往外越来越浅（人影的软边是这个观感的来源）
    //   inflate 盒子往外胀/往里收 → 直接改影子大小
    obb: { soft: 0.2, inflate: -0.095 },
    // 个别物件"永远不要影子"。老板：柜台把他整个人挡死了，影子只会出现在柜台里侧，
    // 永远看不见 —— 与其让他往地面投一块错位的暗斑，不如直接关掉。
    // （更推荐在 props.json 里给那个物件写 "shadow": 0，数据驱动、加 NPC 不用改代码。）
    skip: ['npc_boss', 'npc_boss_lit'],
    // 点溅射阴影图（P3，2026-11-19）：让静物用自己的**点集**沿光线投影，
    // 影子才是物件自己的形状（凳子的四条腿、圆柱的垃圾桶、椭圆盘子）。
    // 关了会回退到 OBB 盒子投影（那是一条圆角方块，正是用户说的"圆斑"）。
    //   size  分辨率（1024² ≈ 5 mm/纹素）
    //   bias  深度偏移（归一化深度，~13 mm）—— 小了会自己投自己（痤疮），大了影子会脱开
    //   soft  PCF 采样半径（单位：纹素）
    map: {
      enabled: true, size: 1024, bias: 0.0020, soft: 1.0,
      // PCSS：半影宽度 = 承接面到遮挡体的距离 × penumbra，钳在 [penMin, penMax] 纹素。
      // 0 = 固定软边（旧行为），0.18 大约等于「相距 10 cm 时半影 2 cm」。
      penumbra: 0.18, penMin: 0.6, penMax: 6.0,
    },
    // 每骨一个胶囊：从 bone 的位置到 child 的位置，r 是半径（米）。
    // 手臂的半径给得小，是为了别把整个人糊成一根柱子。
    bones: [
      { bone: 'Hips', child: 'Spine', r: 0.170 },
      { bone: 'Chest', child: 'Neck', r: 0.160 },
      { bone: 'Head', r: 0.110 },
      { bone: 'UpperArm.L', child: 'LowerArm.L', r: 0.055 },
      { bone: 'UpperArm.R', child: 'LowerArm.R', r: 0.055 },
      { bone: 'UpperLeg.L', child: 'LowerLeg.L', r: 0.085 },
      { bone: 'LowerLeg.L', child: 'Foot.L', r: 0.065 },
      { bone: 'UpperLeg.R', child: 'LowerLeg.R', r: 0.085 },
      { bone: 'LowerLeg.R', child: 'Foot.R', r: 0.065 },
      { bone: 'Hips', child: 'UpperLeg.L', r: 0.120 },
    ],
  },
  // 后街那辆车（校车）的路径。
  //   ★ 只有**起点**可调，终点 B(5,-7) 焊死；速度固定 —— 起点往后拉多少，路径就长多少，
  //     时长按 speed 自动算，所以"拉远"只改可见时长，不改观感速度。
  //   ★ 起点沿**路径自己的方向**退（不是世界 X/Z）：这条斜带和世界轴差着一个角度，
  //     按世界轴退会斜着走 —— 和凳子那两条轴是同一个坑。
  //   ★ 调参：?tune=veh（滑条实时生效，[复制 JSON] 贴回来即可落盘）。
  vehicle: {
    startBack: 9.5,    // 起点沿路径向后退多少米（0 = 原来的 A(-2,-4)；9.5 m ≈ 从街那头开过来）
    startLat: 4,       // 起点横向偏移（米，正 = 路径右手边；用户定稿 4 m）
    speed: 2.935,      // m/s。7.63 m / 2.6 s 的原速，改路径长度时保持不变
  },
  // 逐点漂浮（"墨迹微漂"）：移植自参考实现 site/src/core/ParticleField.js 的 uIdle。
  //   参考：pos += drift * uIdle，uIdle = 0.012 + 0.006*sin(t*0.4)，全体粒子都有；
  //         相位 = seed*31 + t*hz + pos.<轴>*spatial —— **带空间项**，相邻点相位接近，
  //         所以读起来是"整片轻轻流动"，而不是每点各走各的"沸腾"。
  //   第二幕原来的问题：场景 135 万点 drift=0（只有桌面 T01 开了），
  //         于是"粒子的微小位移"整个消失，只剩相机那点亚像素在搅画面。
  //   幅度单位是米；近景按 uDriftNear 衰减（近处 1 cm 会变成十几像素，太吵）。
  drift: {
    amp: 0.012,             // 基础幅度（米）
    breathAmp: 0.006,       // 慢呼吸附加幅度（米）——与参考同量级
    breathHz: 0.064,        // 呼吸频率：参考是 0.4 rad/s ≈ 0.064 Hz
    hz: [0.9, 0.7, 0.55],   // 三轴角频率（rad/s），参考值
    spatial: [0.25, 0.22, 0.18], // 空间相干系数：越大，相邻点越同相（越像"流动"）
    nearKeep: 0.18,         // 近景保留比例（0=近处完全不漂）
    nearRange: [1.3, 5.3],  // 近景 → 全幅 的过渡距离（米）
    // 每类物件的默认开关（props.json 里写 "drift": 0/1 可逐件覆盖）。
    // scene 必须为 1：这是"粒子在漂"的主体；prop 默认不动，免得碗筷自己抖。
    // npc 这里只是"允许漂"，真正的强度是 CONFIG.npc.drift（场景幅度的比例）——
    // 人的表面微动要比环境小一个量级，否则整张脸会像在水里。
    byRole: { scene: 1, prop: 0, npc: 1 },
  },
  // ---------------------------------------------------------------- NPC 点阵质感
  // 静态道具"刚"是对的（墙、桌、碗本来就是物质）；NPC 是活的，同一套硬方块 + 9 px 点径
  // 会读成"贴上去的像素"。这一组参数只作用于 kind === 'npc' 的点云：
  //   dotPx   点径上限（props 里原来给 9，人身上一颗颗像贴片）
  //   grain   颗粒亮度噪声：每个像素 ±5%，颗粒之间"松"开（参考实现 ParticleField 的 uGrainAmt）
  //   drift   漂浮强度 = CONFIG.drift.amp × 这个比例（人的微动比环境小一个量级）
  //   scatter 运动时的散射强度：按概率逐像素丢弃，走起来像"墨点被风带散"
  //   ghost   残影：把过去 K 帧的骨骼矩阵重画成加法混合的淡影（流星感，速度驱动）
  // ?tune=npc 有滑条，调完 [复制 JSON] 贴回来即可落盘。
  npc: {
    // 点径上限：9 是 props 里的原值。圆点会比方块少吃 21% 覆盖，所以圆点要配 10 左右；
    // 方块配 8 也实心。实测 6 以下开始漏背景（间距下界是按方块推的，见 materials.js）。
    dotPx: 5.0,           // 点径上限（px）—— 用户 2026-11-18 调定（原 9/10）
    round: 0,             // 1 = 圆点、0 = 方块 —— 用户调定为方块
    grain: 1.0,           // 颗粒亮度噪声强度（0 = 关，1 = ±5%）
    drift: 0.22,          // 漂浮比例（相对 CONFIG.drift.amp）
    scatter: 0.45,        // 运动散射上限（0..1）
    speedMin: 0.06,       // 开始散射 / 出残影的速度（m/s）
    speedFull: 0.62,      // 达到满强度的速度（m/s）—— 走路参数就是 0.62，正好满档    // 深层补点：NPC 只有一层"壳"（3.1k–9.4k 点，间距 3.8–9.3 px），点径一压小就漏背景。
    // 这里用"同一份点云沿视线往身体里推几厘米再画几遍"来补洞：
    // 前面的壳写进深度后，后面的层只从洞里露出来 —— 视觉上是实心的，颜色也还是外层衣服的颜色。
    // 不重烘、不改 bin、不加缓存版本；代价是每个 NPC 多几遍 draw（9k 点 × 3 遍，可忽略）。
    fill: {
      layers: 7,          // 补几层（0 = 关掉，回到"空心"）—— 用户调定
      dist: 0.015,        // 最深一层推到身体里多少米（各层均匀分布）
      jitter: 0.012,      // 横向抖动（米）：让副本落进点与点之间的缝里
    },
    // 暗面提亮（2026-11-19）：观众是坐在**暗处**看人的，而夜景里背光面只剩 rig 的环境光
    // （RIG.ambient ≈ [0.098, 0.076, 0.064]，只有正面的 1/8），烘出来的颜色几乎是黑的 ——
    // 隔着 6–8 m 看过去，"她还穿不穿那件衣服"是读不出来的。
    //
    // 做法：在**最终线性色**上做一次只在暗部生效的乘法（materials.js 的 POINT_FRAG）。
    //   · 为什么是乘法不是加常数：加一个暖灰会把衣服洗成同一个灰、色相全丢；
    //     乘法保色相，暗面只是"亮起来"，红还是红、蓝还是蓝。
    //   · 为什么按亮度门控：亮面（被招牌/路灯照到的那半边）本来已经到位，再乘就过曝。
    //   · 数据是烘死的（16 B/点只有最终色，没有反照率也没有法线），所以只能在着色器里补，
    //     不能靠重烘 —— 重烘会改颜色关系，而这个改动必须是"原地可回退"的。
    // 逐件覆盖：props.json 那条 NPC 写 "ambLift": {...} 即可（本组是全局默认）。
    // 调参台：?tune=npc 的「暗面提亮」那一组，滑条实时生效。
    ambLift: {
      lift: 2.2,          // 暗部最多乘多少（0 = 关，2.2 ≈ 暗面亮 3.2 倍）
      lo: 0.03,           // 亮度低于它 = 满提亮（线性 0..1）
      hi: 0.22,           // 亮度高于它 = 完全不提亮
      curve: 2,           // 过渡曲率：1 = 线性、2 = 只压最暗的那一小块（更保曝光）
    },
    ghost: {
      // 粒子拖尾：粒子"缓慢出现 → 冻在出生的绝对坐标（含当时姿势）→ 小幅位移 → 缓慢消失"。
      // 环形缓冲存 K 份"骨骼矩阵 + 原点"；只冻原点的话，手臂/腿会继续跟着摆。
      //
      // ⚠ 2026-11-19 用户要求**暂时关掉**（先把走路的形态做对，残影会盖掉形体判断）。
      //   代码、调参台、shader 全部保留：把这里改回 true 就回来；临时看效果用 `?trail=1`。
      enabled: false,
      slots: 7,           // 环形缓冲格数（0..8）。越多 → 出生时刻越密 —— 用户 2026-11-18 调定
      life: 0.40,         // 一粒子的寿命（秒）：从出现到消失
      drift: 0.12,        // 出生后在原地的小幅位移（米，随机方向）
      rise: 0.03,         // 其中向上飘的分量（米）
      size: 0.70,         // 点径倍率
      select: 0.40,       // 参与拖尾的点比例
      alpha: 0.55,        // 整体不透明度
      // 随机化：不加这些，同一格里的粒子会"整批一起出现、一起消失、大小完全一样"，
      // 看起来就是一层规整的壳。全部是 0..1 的相对抖动。
      ageJitter: 0.75,    // 出生/消失时刻错开
      alphaJitter: 0.50,  // 透明度抖动
      sizeJitter: 0.65,   // 点径抖动
      driftJitter: 0.85,  // 漂移距离抖动
      birthJitter: 0.036, // 出生位置抖动（米）
      debug: false,       // ?trail=debug：纯品红定位图
    },
  },
  eat: {
    in: 0.6,      // 前倾用时
    swap: 2.4,    // 面条状态切换
    end: 3.6,     // 咬完
    hold: 3.9,    // 开始回位
    out: 1.3,     // 回位用时
    bites: 3,
    promptAngle: 8,
  },
  // C 的"充电"交互：**当前停用** —— 用户还没让做这出交互。
  // 停用时手机 / 充电宝就是桌面上两件普通静物（都走运行时受光 + AO），位置用 ?tune=place 调。
  // 恢复只需把它改回 true：时间线（scene/charge.js）、粒子高光、充电交互原样都在 main.js 里。
  //   enabled = 充电时间线（点充电宝 → 手机接上 → 右移 → 充满）
  //   pickup  = 「拿起手机 → 相机页」那条。调位置时也要一起关：准星一靠近就弹
  //             「拿 起 手 机」还带白 outline，挡着对落点。
  // 2026-11-19 摆位定稿后：pickup 已经恢复（手机点得动了），充电仍然停用。
  charge: { enabled: false, pickup: true },
  // 吃完之后的"凝视"阶段
  gaze: {    steamAngle: 7,        // 准星离灶口 7° 内出「E 凝视」（4.5 m 处约 55 cm）
    steamIdle: 0.55,      // 吃完后蒸汽的常驻强度（不是满的，满的留给结尾）
    idleLerp: 0.8,        // 常驻强度逼近速度（每秒）
    breathe: 0.08,        // 常驻时的呼吸幅度
    dolly: 5.5,           // 推镜时长（秒）
    dollyDist: 2.0,       // 终点距灶口（米）
    dollyDy: 0.03,        // 终点比灶口高（米）
  },
  // A3 蒸汽：两层粒子（热核/冷雾）+ 软粒子遮挡 + in-scatter
  steam: {
    hot: 520,             // 热核粒子数（小、快、亮）
    cool: 900,            // 冷雾粒子数（大、慢、淡）
    soft: 0.22,           // 软粒子过渡距离（米）：与遮挡物交界面淡出
    scatter: 0.22,        // 背后场景色混入汽的比例（参与光照合成）
    warm: [1.0, 0.96, 0.90],  // 汽的暖色 tint（夜市灯光）
    intensity: 1.0,       // 整体浓度滑块（实机可能觉得偏淡 → 提到 1.4 对比；默认不加浓）
  },
  // 世界亮度恒定（设计 §5.4：取消"每吃一口世界变亮"）。
  // 用户拍板：曝光保持 1.05 / 现有 fog 不动（亮部该白的地方仍然白），
  // 画面"调暗"由后期合成里的胶片 S 曲线完成（见 gfx/post.js 的 uCurve），
  // 这样不会像降 exposure 那样把招牌/灯泡一起拉灰。
  // ?world=mid|p99|open|old 可切旧的三档做对照（old = 改前「每口变亮」的 clarity=0 档）。
  world: {
    exposure: 1.05,
    fog: 0.02,
    far: 60,
    vignette: 0.17,
  },
  worldPresets: {
    mid:  { exposure: 0.95, fog: 0.04, far: 60, vignette: 0.25 },
    p99:  { exposure: 0.99, fog: 0.03, far: 60, vignette: 0.21 },
    open: { exposure: 1.05, fog: 0.02, far: 60, vignette: 0.17 },
    old:  { exposure: 0.85, fog: 0.10, far: 6,  vignette: 0.62 },
  },
  // 景深：焦点跟着"在看哪儿"走 —— 低头看碗对到碗，抬头看街对到街上，
  // 中间的距离退成虚（实现见 gfx/dof.js）。
  // 参数是"900p 归一化像素"，换分辨率/DPR 不用重调（和 bloom 的 k = h/900 同一套）。
  //   ?dof=0 关　?dof=2 极限档（半径 ×1.8，用来确认深度真的通了）
  //   ?dofMax=N 直接给半径　?dofBloom=1 bloom 吃虚化图　?dofDbg=1 看 CoC（红近蓝远）
  dof: {
    enabled: true,
    mode: 'auto',      // 'auto' = 跟俯仰（默认）｜'bowl' = 锁目标｜'fixed' = 用 dist
    dist: 0.62,        // mode='fixed' 时的焦点距离（米）
    farDist: 10,       // mode='auto'：抬头平视时对到多远（街上招牌/行人）
    pitchNear: 7,      // 低于这个俯角开始往"碗"那边拉焦点
    pitchFar: 40,      // 超过这个俯角就完全对到碗
    maxCoc: 7,         // 最大虚化半径（900p 像素）；点云是硬方块，再大就糊成泥了
    nearK: 0.2,        // 近侧（手、桌沿、碗沿）倍率：糊得比远端慢一点更像眼睛
    farK: 1.4,         // 远侧（街、人、招牌）倍率
    bloom: false,      // true = bloom 从虚化图提（虚化的光斑自己发光）；实测几乎无差别
    smooth: 0.2,       // 焦点距离平滑（秒）；0 = 硬切
    // 对话 / 特写时的焦点锁定（NPC 交互用）。
    // 语义是"完全盖掉 auto/bowl/fixed"：焦点死跟目标点，虚化整体 ×gain。
    // 用法见 main.js 的 dofFocusOn() / dofFocusOff()，或 __act2.dofLock(id, 点)。
    lock: { gain: 1.6, inTime: 0.35, outTime: 0.6 },
  },
  // 暗角：等值线是**恰好内接于屏幕的椭圆**（不是圆）—— 形状随宽高比伸缩，
  // 任何分辨率下都是"贴边的一圈"。
  // 尺子：屏幕四边中点 = 1.0，四角 = √2 ≈ 1.414。
  //   inner 0.85 = 边内一点就开始压；outer 1.85 = 压满的位置（在四角之外，四角不完全压死）
  // 暖黑：纯黑在夜市里会把边角压"脏"，暖黑才留得住烟火气。
  //   ?vig=0 关　?vig=css 回退到 index.html 那层 DOM 渐变（A/B 基准）　?vigStr=0.3
  //   ?vigDbg=1 形状可视化（白 = 压满，黑 = 不动）
  vig: {
    on: true,
    strength: 0.6,     // 压满处最多压掉这么多
    inner: 0.85,       // 从半径多少开始压（1.0 = 屏幕边缘）
    outer: 1.85,       // 到这里压满（1.414 = 四角）
    centerX: 0.5,
    centerY: 0.5,      // 正中（拍板：不要偏心）
    tint: [0.02, 0.015, 0.01],   // 暗角处的暖黑
    css: false,        // true = 走 DOM 那层（运行时由 ?vig=css 置位，不手改）
  },
  refs: {
    // 灶口：门头「重」「庆」两字中间的正下方、柜台里面。
    // 做法：把招牌放大到 4 倍打刻度，量出「重」=px457–527、「庆」=562–627，
    // 中点 545；再从座位机位（眼位 P2 / yaw60.5 / FOV50 / 1600×900）反解，
    // 让柜台面（h=1.00 m）这一点正好投到 px=545。招牌面高 2.43 m。
    steam: [6.081, -0.157, 2.505],
    bowl: [3.064, 0.730, -0.362],    // 面碗底心
  },
  // 亮度 / 温暖程度的关键帧表（L1 调色 + L2 地面光池 + 吃面渐变）。
  // 三个通道一起走：
  //   bright：乘在 exposure 上（1 = 基准）
  //   warmth：L1 暖光 + L2 地面光池强度（0..1）
  //   lift  ：暗部抬升（0..1，必须和 warmth 配对 —— 只加暖不抬暗部会变成"发黄"）
  //
  // 时间轴只认 id、不认算术：想知道"第二口吃的时候有多暖"就看 b2mid，改它就生效，
  // 不用碰 main.js。原来那套 base/step/bite 的加减法已经删掉（它不是数据，是公式）。
  //
  // 过渡不在这里：director 的 mood 步负责，用的就是原来那套 smoothstep，
  // 和前倾（lean）同进同出 —— 0.6 s 进、1.3 s 出、口间回落 preSec 秒。
  mood: {
    keys: {
      b1pre:    { bright: 0.700, warmth: 0.000, lift: 0.000 },  // 第一口之前（= 开场状态）
      b1mid:    { bright: 0.900, warmth: 0.130, lift: 0.120 },  // 吃的时候（口内冲高）
      b1post:   { bright: 0.810, warmth: 0.090, lift: 0.080 },  // 吃完回落
      b2pre:    { bright: 0.810, warmth: 0.090, lift: 0.080 },  // 第二口之前（= b1post，口间连续）
      b2mid:    { bright: 0.950, warmth: 0.220, lift: 0.200 },
      b2post:   { bright: 0.900, warmth: 0.180, lift: 0.140 },
      b3pre:    { bright: 0.900, warmth: 0.180, lift: 0.140 },  // = b2post
      b3mid:    { bright: 1.050, warmth: 0.280, lift: 0.230 },
      b3post:   { bright: 1.010, warmth: 0.250, lift: 0.180 },
      steamIn:  { bright: 1.010, warmth: 0.250, lift: 0.180 },  // 吃完最后一口、等凝视（= b3post）
      steamEnd: { bright: 1.150, warmth: 0.500, lift: 0.500 },  // 蒸汽转场推满（泛白前的一刻）
    },
    preSec: 0.4,      // 口与口之间的回落时长（秒）；0 = 不做回落（下一口直接从前一口的 post 起）
    poolGain: 0.08,   // L2 地面光池强度（吃面前很弱，随 warmth 变强）
  },
  // 结尾转场的时间轴（可整段替换；以后加逻辑就往这里加 step）
  // 吃完最后一口不自动开演：停在"蒸汽常驻"，等玩家凝视灶口按 E。
  // 推镜与蒸汽升满同时进行，最后泛白并停住（不转黑）。
  ending: {
    steps: [
      { type: 'parallel', dur: 5.5, steps: [
        { type: 'dolly', at: 'steam', dur: 5.5, dist: 2.0, dy: 0.03 },
        { type: 'ramp', channel: 'steam', to: 1.0, dur: 5.5 },
        // 结尾推镜同时也是"最亮最暖"的一刻：三个通道一起过去（关键帧见 CONFIG.mood.keys.steamEnd）
        { type: 'mood', to: 'steamEnd', dur: 5.5 },
      ] },
      { type: 'wash', color: '#fff', dur: 2.6 },
      { type: 'emit', name: 'ending:done' },
    ],
  },
  // 阶段表（默认剧情）。改这里 = 改阶段流转，不用动 main.js。
  // 挂新钩子：on('phase:enter', ({phase, prev}) => …)；浏览器侧还有 'act2-phase' CustomEvent。
  // when 目前支持：'all-bites'（bites >= eat.bites）。加新条件在 main.js 的 advancePhase 里加一个分支。
  //
  // ⚠ 2026-11-20 起，第二幕的**情节交互**由另一张表描述（STORY，见 src/core/story-data.js）：
  //   四状态 / 电量（心力）/ 闸门 / 聆听 / 蒸汽。这里只保留旧的「阶段表」不动，
  //   两者目前并存：phase 驱动老的 eat→steam→ending；STORY 是新的表现层与解锁层。
  //   落地步骤与差异清单见 docs/STORY-CONFIG.md（本次只落数据，不接线）。
  story: {
    initial: 'eat',
    transitions: [
      { from: 'eat', on: 'eat:free', when: 'all-bites', to: 'steam' },
      { from: '*',   on: 'ending:begin',                 to: 'ending' },
    ],
    // 情节交互数据表（纯数据；字段含义见 docs/STORY-CONFIG.md）
    data: STORY,
  },
};

export const V3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
export const UP = V3(RIG.up).normalize();
export const EYE0 = V3(RIG.eye);
export const F0 = V3(RIG.forward).normalize();

// 人眼位置的**整体平移**：桌上一组小物件要跟着人一起挪时用（见 CONFIG.tableShift）。
// 单独放一个可变向量而不是改 EYE0：EYE0 是烘焙 rim 的对齐基准，改了会连带影响别处。
const EYE_SHIFT = new THREE.Vector3();
export function setEyeShift(v) { EYE_SHIFT.copy(v); }
export function getEyeShift() { return EYE_SHIFT; }

// 观察用镜头偏移（2026-11-20）：?tune=place / ?tune=npcplace 里 W/A/S/D + Q/E 挪的**只是眼睛**。
// 为什么单独一个向量、而不是复用上面那个 EYE_SHIFT：
//   用户的原话是「这套对用户镜头视角的调节机制只服务于我们观察 NPC 和静物，
//   不服务于真正的调节参数返回 JSON 那套逻辑」。
//   EYE_SHIFT 是 CONFIG.eyeShift，**会被 [复制 JSON] 导出**（那是"用户（镜头）"那组滑条要抄回 config 的值）；
//   而这一份故意**不进 CONFIG**：它只是个向量，不在任何 schema 路径上，
//   openTuner 的 collect() 只按 schema 路径取值 —— 所以调参台导出的 JSON 里永远看不到它，
//   用 WASD 逛一圈也不会污染 eyeShift 那三个数。
//   副作用：脏了就脏在"看"上，R 键 / [镜头归零] 一键回到真实眼位。
const OBS_SHIFT = new THREE.Vector3();
export function setObsShift(v) { OBS_SHIFT.copy(v); }
export function getObsShift() { return OBS_SHIFT; }

// 姿态点：沿地面系抬升/前移，避免"Y 向下"的坑
export function postureEye(p) {
  return EYE0.clone().add(EYE_SHIFT).add(OBS_SHIFT)
    .addScaledVector(F0, p.fwd).addScaledVector(UP, -p.drop);
}

// URL 覆盖：?fov=55 —— 只覆盖顶层简单值，够调试用
// 点径的调试开关在 main.js（?dot=N 要等物件加载完才能设）
export function applyOverrides(q = location.search) {
  const p = new URLSearchParams(q);
  if (p.has('fov')) CONFIG.fov = +p.get('fov');
  if (p.has('par')) CONFIG.net.concurrency = Math.max(1, Math.round(+p.get('par') || 6));
}
