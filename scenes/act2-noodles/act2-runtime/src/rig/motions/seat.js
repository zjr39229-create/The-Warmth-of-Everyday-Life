// 「坐在矮凳上等人」的三种状态（厚袄小伙 / npc_winter_jacket）。
//
// 为什么不直接复用 sit.js：
//   sit.js 是给"坐在桌边吃饭 / 看手机"那一排人写的，变体是 idle/phone/eat/finger/gaze，
//   手机永远在**右手**、朝向是死的角度。这位需要的是另一套东西：
//     ① 双手搭在腿上（不是端碗、不是放膝盖）；
//     ② **左手**举手机（右手全程留在腿上）；
//     ③ 张望之后要「端详用户」—— 而且**不能把角度写死**：他必须真的转过头来看镜头。
//   硬塞进 sit.js 会让那具已经在用的三个 NPC 有回归风险（第 ①③ 条都要改公共代码路径）。
//   所以单独一个 motion，只共用 ik.js 的 solveLeg / solveArm 和同一套"凳上几何"约定。
//
// 几何约定（模型空间，x=右 y=后 z=上，与 sit.js 完全一致）：
//   骨盆放到 (0, hipBack, seatH)；两条腿 IK 钉在脚底（脚掌压平）→ 坐下后脚还在原点。
//   props 的 at 给的是**模型原点（脚底）**，凳心在它前面 hipBack 处：
//     at = 凳心 + 朝前 × 0.28 m（这 0.28 是 sit.js 那排人实测沿用的，见 props 的 note）
//
// 三个变体（按 sequence 轮播，秒数在调参台里可拖）：
//   idle    身体前倾、双手搭腿、发呆（默认）
//   phone   身体前倾、**左手**举手机玩、右手还在腿上
//   gaze    身体回正一点 → 四处张望 → 转头**看向镜头**并停住 hold 秒 → 转回来
//
// 「看向镜头」为什么不是写死角度：
//   用户的原话是"最终停止在用户镜头的位置，不要用绝对坐标"。
//   所以每一帧都拿 currentEye()（rig/eye.js）算一次"头 → 眼睛"的方向，
//   换算到模型空间后拆成 yaw/pitch，按比例分给躯干（Spine/Chest）和脖子/头。
//   镜头一动（?tune=place 里能挪眼位）、凳子一挪、人一转身，它都自动跟得上。
import * as THREE from 'three';
import { solveLeg, solveArm } from '../ik.js';
import { UP as WORLD_UP } from '../../core/config.js';
import { currentEye, lookTarget, instanceById } from '../eye.js';

export const SEAT_DEFAULTS = {
  // ── 坐姿几何（凳面 0.30 m；seatH 是**髋关节**高度 = 凳面 + 髋半径）
  seatH: 0.38,
  hipBack: 0.35,      // 骨盆后退量（凳心 ≈ at 前方 0.28 m）
  footY: 0.20,        // 脚在模型空间的前后（正 = 往前伸）。矮凳要伸远一点，膝盖才降下来
  footOut: 0.14,      // 两只脚再外张（也决定两膝张开多少 —— 膝角是 IK 解出来的）
  ankleZ: 0.10,       // 踝离地高（= 绑定姿势的值）
  kneeOut: 0,         // 膝盖外张 0..1（0 = 纯膝朝前）。和 footOut（双脚外张）**分开**：
                      //   footOut 动的是脚的位置，kneeOut 只掰膝的朝向、脚一点不动
  reach: 0.985,
  // ── 上身
  lean: 16,           // 前倾（发呆 / 玩手机）
  leanUp: 5,          // 张望 / 看你时"回正"到的角度
  twist: 0,
  breath: 1.0,
  breathHz: 0.22,
  sway: 1.0,
  swayHz: 0.06,
  headDown: 18,       // 前倾发呆时低头
  headTurn: 0,        // 发呆 / 玩手机时头往一侧偏（度，正 = 他的左手边）—— 完全不偏会像摆拍
  phoneDown: 32,      // 看手机时低头
  // ── 手搭在腿上（两只手共用一套偏移，左右各自镜像）
  restThighUp: 0.07,  // 腕比"髋↔膝中点"高多少
  restThighFwd: 0.08, // 朝膝盖方向再往前
  restThighSide: 0.12,// 朝自己那一侧外扩。0.02 时两只手会在两腿中间碰到一起（实测），0.12 才各放各的大腿
  // 两骨 IK 的肘角由"肩到手"的距离决定，手放腿上时会被解成一条直线 —— 再折一个角才像人
  elbowBend: 18,
  // 手骨**绕小臂轴**自转（度）。IK 只把腕钉在目标点，掌心朝哪是它顺手解出来的：
  // 手放大腿时经常被解成"手背朝前"，看着像在拍腿。±30° 就能把手背翻过来。
  handRoll: -15,
  // ── 左手举手机：目标 = 胸腔 + 前 / 侧 / 上
  //     phoneUp 是负的：手要落在**上腹**，不能停在下巴那 —— 他前倾 16°、低头 32°，
  //     脸正好降到胸口高度，手按"胸口 + 0"会把手机顶到嘴上是实测过的。
  phoneFwd: 0.30,
  phoneSide: 0.07,    // 正 = 朝他的左手边（手机举在左前方）
  phoneUp: -0.12,
  // ── 语音输入段（voice）：手机举到**脸边**、头不低、眼睛看前方（灰外套小伙的第一个状态）
  //    和 phone 段共用同一条"左手举手机"链路（phoneW / 换段插值 / 肘弯 / 手翻全都共用），
  //    只是这三个偏移和低头角换成上面那一套"看手机"的值以外的东西。
  //    为什么不用另一套手部代码：状态 1 和状态 2 之间只有**目标点**不同，
  //    用户要的就是"手抬上去 / 放下来"这两下，共用链路才能让换段插值把手机端着移动。
  voicePhoneFwd: 0.26,
  voicePhoneSide: 0.09,
  voicePhoneUp: 0.20,   // 相对胸腔往上：脸大概在胸口上方 0.3 m，0.20 + 手骨自身高度正好到下巴
  voiceHeadDown: 2,     // 目视前方：几乎不低头（负 = 微微抬）
  voiceHeadTurn: 0,
  voiceLean: 12,        // 比看手机时略直一点（"略微前倾"）
  // 说话时手和头的微小起伏（0 = 完全静止）。用户 2026-11-20 定：**不要上下晃**，
  // "最多保持呼吸感的浮动就够了，相对静止也完全没问题" —— 所以默认 0，真要一点点动再开。
  // 手的呼吸感本来就有：手机目标是挂在 Chest 上的，胸腔一起伏它就跟着轻轻动，不用另加。
  voiceSpeakAmp: 0,     // 手上下起伏（米）
  voiceSpeakHz: 1.6,    // 起伏频率（Hz）
  voiceNod: 0,          // 说话时点头幅度（度）
  // ── 手肘角度（大臂与小臂的夹角，度）
  //   两骨 IK 里**肘角由"手到肩的距离"唯一决定**：手钉在哪儿，肘就是那个角。
  //   所以这一根实际控制的是"手沿『肩 → 手机目标』方向离肩多远"，方向仍由 phoneFwd/Side/Up 决定。
  //   0 = 关（用手臂自己的自然解，逐帧不变）。
  phoneElbow: 0,
  // ── 手臂放下 / 举起各自一对时间轴（和低头/抬头同一套路）
  //   用户 2026-11-20：「语音结束手放下来太快」+「手机放下来的同时头也同步低下去，两者过渡时长一致」。
  //   → 把 handDownSmooth 和 headLowSmooth 填同一个数、两个 Delay 都填 0，两个动作就是同一条曲线。
  //   0 = 不启用，退回 sequenceBlend（0.6 s）。
  handDownSmooth: 0,    // 手放下用多少秒（进"手机更低"的那一段）
  handDownDelay: 0,     // 手放下延后多少秒（从段边界算）
  handUpSmooth: 0,      // 手举起用多少秒（进"手机更高"的那一段）
  handUpDelay: 0,
  // ── 右手**跟上来**一起拿手机（黄袄姑娘的"双手打字"；厚袄小伙是 0 = 右手留在腿上）
  phoneBothW: 0,      // 0..1：右手往手机上凑多少
  phoneBothDelay: 0.35, // 左手举起后多久右手才动（秒）—— 同时抬会像机械臂
  phoneR2Side: 0.07,  // 右手落点相对手机中心，朝**她的右手边**偏多少（米）
  phoneR2Up: -0.02,   // 相对手机中心的高度偏移
  phoneTypeAmp: 0,    // 打字抖动幅度（米，0 = 只举着不动）
  phoneTypeHz: 3.4,   // 打字频率（Hz，两只手反相）
  // ── 四处张望：每段 = [转到哪个角(度), 这段多久(秒)]；正 = 朝他的左手边
  gazeKeys: [[0, 1.8], [26, 0.7], [26, 1.4], [-18, 0.7], [-18, 1.6]],
  gazeTwist: 0.25,    // 身体跟随转角的比例
  gazeTwistMax: 10,   // 跟随上限（度）
  // 张望那一段的**节奏**：0 = 关键帧铺满整段（旧行为；段一拉长就变慢动作）；
  //   1 = 关键帧按自己的秒数跑（原速），多出来的时间全给"转头看着他并停住"。
  //   想让"交谈段"更长时用这个 —— 只改 sequence 的秒数会把摆头也一起拉慢。
  gazePace: 0,
  // ── 端详用户（这一段是"算出来的"，不是写死的角度）
  lookIn: 0.8,        // 转过去用多久（秒）
  lookHold: 2.0,      // 停住看多久（秒）
  lookOut: 0.7,       // 转回来用多久
  lookW: 1,           // 0..1：整段的强度（调参用；0 = 不看他）
  lookYawMax: 75,     // 单帧最多转多少度（超了会像脖子断了）
  lookPitchMax: 20,
  // ── 交谈（黄袄姑娘）：talkMode=1 时最后那一段不再"看向镜头"，
  //    改成朝模型空间的一个固定角（+ = 她的左手边），用来对着旁边的 NPC 说话。
  //    为什么不写成"看向某个世界点"：旁边的 NPC 自己也会动，而且交互后面才做；
  //    先给一个稳定的角度关系，等真做交互时再换成对准那个人的头。
  talkMode: 0,        // 0 = 看镜头（厚袄小伙的旧行为，逐字不变），1 = 朝 talkYaw 说话
  talkYaw: 28,        // 度，+ = 她的左手边（talkNpc 为空时用这个固定角）
  talkPitch: -4,      // 度，+ = 抬头
  // 交谈对象**按 id 现算**（比 talkYaw 好：那个人挪位/换动作/换人都不用手填角度）。
  // 和 lookNpc 是同一套机制，只是用的段不同：lookNpc 管"发呆"段，talkNpc 管"说话"段。
  talkNpc: '',        // 另一个 NPC 的 props id；空 = 退回 talkYaw 那个固定角
  talkNpcUp: 0.08,    // 瞄那个人的头骨根部再往上多少米（≈ 脸）
  // 说话时**少转多少度**（度，0 = 正视他）。用朋友/熟人聊天的方式：头转过去但不必盯死对方，
  // 让那个人落在视野中线偏 20–30° 的位置，读起来是"在听"，不是"瞪着看"。
  // 实现上就是把算出来的 yaw 朝 0 收掉这么多（正负各自向里收），不是另一套角度。
  talkNpcInset: 0,
  // ── 和另一个人**严格配对**的时间轴
  //   「蓝袄小伙的第二段必须和黄袄姑娘的第二段同时发生」这种要求，不能靠"两个实例都从 0 开始数秒"
  //   这种巧合：任何一边先创建、被 pause、被冻结，两段就会慢慢错开，而且越跑越明显。
  //   给了 syncTo 之后，本具的**段相位**直接读那一具实例的 time（呼吸/摇摆仍用自己的时间，
  //   免得两个人连呼吸都同步）。周期不一致会在控制台警告一次。
  syncTo: '',         // 另一个 NPC 的 props id；空 = 用自己的 inst.time（原有行为）
  // ── 发呆时望着谁（黄袄姑娘：煮面阿姨）
  //    不写死抬头角：每帧按 id 取那具 NPC 的**头**在世界里的位置（rig/eye.js 的 lookTarget），
  //    再换算成"头 → 那个人"的 yaw/pitch。阿姨挪位、换人、动作都不影响它自己找得着。
  lookNpc: '',        // NPC 的 props id；空 = 老行为（只用 headDown 这个固定角）
  lookNpcUp: 0.10,    // 瞄头骨根部再往上多少米（≈ 脸的位置；0.10 大约在眉心）
  lookNpcW: 1,        // 0..1 强度（拖到 0 = 完全不看，退回 headDown）
  // ── 躯干前倾张合**自己的时间轴**（回正 / 下倾分开调）
  //   用户 2026-11-20 的原话：「两个人同时快速地身体回正，然后又同时快速地下去」——
  //   原因是前倾角以前搭在换段插值（sequenceBlend，0.6 s）上：段边界一到，两边一起"啪"一下。
  //   这里把它从换段插值里拆出来，单独给"回正"和"下倾"各一对「延迟 + 渐变时长」：
  //     回正 = 进 gaze 段时 lean → leanUp（直起来）
  //     下倾 = 出 gaze 段时 leanUp → lean（再趴回去看手机）
  //   延迟从**段边界**算起。两具 syncTo 的时候边界是同一个瞬间，
  //   所以"她要在他之后 0.8 s 才开始"就写 leanUpDelay: 0.8（只对写这一行的那一具生效）。
  //   两个 Smooth 都是 0 时整条时间轴**不启用** → 退回旧的换段插值（厚袄小伙逐帧不变）。
  leanUpSmooth: 0,    // 回正用多少秒渐变（0 = 退回 sequenceBlend）
  leanUpDelay: 0,     // 回正延后多少秒开始
  leanDownSmooth: 0,  // 下倾用多少秒渐变（0 = 退回 sequenceBlend）
  leanDownDelay: 0,   // 下倾延后多少秒开始
  // ── 低头（说话结束、掏出手机）那一下的时间轴
  //   和上面同一套路，但**只管低头一个方向**（抬头有自己的一对，见下）。
  //   0 = 不启用，退回 sequenceBlend（0.6 s）。数值是**绝对总时长**，不是"在 0.6 s 上加"。
  headLowSmooth: 0,   // 低头用多少秒
  headLowDelay: 0,    // 低头延后多少秒开始（从段边界算）
  // ── 抬头（玩手机结束、抬起眼睛看阿姨）那一下：同样的两件套
  headUpSmooth: 0,
  headUpDelay: 0,
  // ── 摆头（说话结束、把头摆回正前方）那一下：同样的两件套
  //   只接管**归位**这个方向（|转头角| 变小）；"摆出去"（张望 / 转过去说话）仍走换段插值。
  turnSmooth: 0,
  turnDelay: 0,
  // ── 序列轮播：每一项 = [变体名, 秒]
  sequence: [['idle', 14], ['phone', 12], ['gaze', 18]],
  sequenceBlend: 0.6, // 换段插值时长（秒）
};

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
// 模型空间的方向：前 = −y，上 = +z。写成常量只为了每帧少 new 几个向量。
const FWD = new THREE.Vector3(0, -1, 0);
const UPL = new THREE.Vector3(0, 0, 1);
const RIGHT = new THREE.Vector3(1, 0, 0);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (u) => u * u * (3 - 2 * u);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class SeatMotion {
  constructor(params = {}) {
    this.p = { ...SEAT_DEFAULTS, ...params };
    this.name = 'seat';
    this.variant = this.p.variant || 'idle';
    /** 手机点云挂件（scene/handprop.js）读这个：0 = 收着，1 = 举在手里 */
    this.phoneW = 0;
    /** 右手"跟上来"的权重（双手拿手机时用；单手那具恒 0） */
    this.phoneW2 = 0;
    this._phoneW2 = 0;

    this._tl = new THREE.Vector3();
    this._tr = new THREE.Vector3();
    this._footX = null;
    this._hipsV = new THREE.Vector3();
    this._restR = new THREE.Vector3();
    this._restL = new THREE.Vector3();
    this._phoneT = new THREE.Vector3();
    this._phoneT2 = new THREE.Vector3();
    this._tgt = new THREE.Vector3();
    this._lt = new THREE.Vector3();
    this._vA = new THREE.Vector3();
    this._vB = new THREE.Vector3();
    this._vC = new THREE.Vector3();
    this._vD = new THREE.Vector3();
    this._vE = new THREE.Vector3();
    this._vS = new THREE.Vector3();     // 左肩（phoneElbow 那一段用）
    this._aim = { yaw: 0, pitch: 0 };
    this._aimNow = { yaw: 0, pitch: 0 };   // 上一帧实测的"看镜头"角度（intent 用它，差一帧看不出来）
    this._aimNpc = { yaw: 0, pitch: 0 };   // 上一帧实测的"看某个 NPC 的头"角度（发呆段用）
    this._aimNpcT = new THREE.Vector3();   // 那个头的世界坐标（+ 抬高）
    this._aimTalk = { yaw: 0, pitch: 0 };  // 上一帧实测的"朝交谈对象"角度（说话段用）
    this._aimTalkT = new THREE.Vector3();
    this._syncWarned = false;
    this._it = { lean: 0, twist: 0, headTurn: 0, headDown: 0, pitch: 0, lookW: 0, phone: 0 };
    this._seg = { index: 0, variant: 'idle', t: 0 };

    // 换段插值状态
    this._prevHead = { turn: 0, pitch: 0, down: 0, twist: 0 };
    this._lastHead = { turn: 0, pitch: 0, down: 0, twist: 0 };
    this._prevHand = new THREE.Vector3();
    this._prevLeft = new THREE.Vector3();
    this._lastHand = new THREE.Vector3();
    this._lastLeft = new THREE.Vector3();
    this._lastUp = 0;        // 上一帧手机目标的高低（换段时冻结成 _prevUp）
    this._prevUp = 0;
    this._segIndex = -1;
    this._blend = 1;

    this._headIdx = -1;
    this._neckIdx = -1;
    this._hipsIdx = -1;
    this._chestIdx = -1;
    this._legLen = 0.74;

    this._seq = null;
    this._seqTotal = 0;
    this._prepareSequence();
  }

  _prepareSequence() {
    const src = this.p.sequence;
    if (!Array.isArray(src)) return;
    let acc = 0;
    for (const item of src) {
      if (!Array.isArray(item)) continue;
      const name = typeof item[0] === 'string' ? item[0] : '';
      const sec = Number(item[1]);
      if (!name || !(sec > 0)) continue;
      if (!this._seq) this._seq = [];
      this._seq.push({ variant: name, sec, start: acc, end: acc + sec });
      acc += sec;
    }
    if (this._seq && acc > 0) this._seqTotal = acc;
    else { this._seq = null; this._seqTotal = 0; }
  }

  enter(sk, inst) {
    inst.phase = 0;
    inst.travel = 0;
    inst.laps = 0;
    const l = sk.bone('Foot.L'), r = sk.bone('Foot.R');
    this._footX = {
      L: l >= 0 ? sk.restP[l].x : 0.105,
      R: r >= 0 ? sk.restP[r].x : -0.105,
    };
    sk.update();
    const hi = sk.bone('UpperLeg.L'), ki = sk.bone('LowerLeg.L'), fi = sk.bone('Foot.L');
    this._legLen = (hi >= 0 && ki >= 0 && fi >= 0)
      ? (sk.pos(hi, this._vA).distanceTo(sk.pos(ki, this._vB)) +
         sk.pos(ki, this._vA).distanceTo(sk.pos(fi, this._vB)))
      : 0.74;

    this._segIndex = -1;
    this._blend = 1;
    this._phoneW = 0;
    this.phoneW = 0;
    this._phoneW2 = 0;
    this.phoneW2 = 0;
    this._prevHead.turn = 0; this._prevHead.pitch = 0; this._prevHead.down = 0; this._prevHead.twist = 0;
    this._prevHead.lean = this.p.lean;      // ⚠ 必须给初值：否则第一次换段 lerp(undefined) → NaN 姿势
    this._lastHead.turn = 0; this._lastHead.pitch = 0; this._lastHead.down = 0; this._lastHead.twist = 0;
    this._lastHead.lean = this.p.lean;
    this._lastHand.set(0, 0, 0);
    this._lastLeft.set(0, 0, 0);
    this._lastUp = 0;      // 第一段没有"上一段"可比，所以从 0 起步（两个 Ramp 都按 dur>0 才生效）
    this._prevUp = 0;
    this._aimNow.yaw = 0;
    this._aimNow.pitch = 0;
    this._aimNpc.yaw = 0;
    this._aimNpc.pitch = 0;

    this._headIdx = sk.bone('Head');
    this._neckIdx = sk.bone('Neck');
    this._hipsIdx = sk.bone('Hips');
    this._chestIdx = sk.bone('Chest');
  }

  /** 序列：这一帧落在哪一段、段内时间；段一变就把上一帧的姿势冻成插值起点。 */
  _stepSequence(t, dt) {
    if (!this._seq) return null;
    const total = this._seqTotal;
    const tc = t - Math.floor(t / total) * total;
    let i = 0;
    while (i < this._seq.length - 1 && tc >= this._seq[i].end) i++;
    const s = this._seq[i];
    const out = this._seg;
    out.index = i;
    out.variant = s.variant;
    out.t = tc - s.start;
    out.dur = s.sec;
    out.tc = tc;          // 周期内时刻：躯干那条独立时间轴（_leanEnvelope）按它算
    out.start = s.start;  // 本段在周期里的起点（同上）
    if (i !== this._segIndex) {
      if (this._segIndex >= 0) {
        this._prevHand.copy(this._lastHand);
        this._prevLeft.copy(this._lastLeft);
        this._prevHead.turn = this._lastHead.turn;
        this._prevHead.pitch = this._lastHead.pitch;
        this._prevHead.down = this._lastHead.down;
        this._prevHead.twist = this._lastHead.twist;
        this._prevUp = this._lastUp;     // 手机目标的高低：判"这段是把手放下还是举起"
        this._blend = 0;
      } else {
        this._blend = 1;
      }
      this._segIndex = i;
    }
    if (dt > 0 && this._blend < 1) {
      this._blend = Math.min(1, this._blend + dt / Math.max(1e-3, this.p.sequenceBlend));
    }
    return out;
  }

  /** 某一段该有的前倾角：gaze 段回正、voice 段略直，其余（idle / phone）都前倾。 */
  _leanOf(variant) {
    if (variant === 'gaze') return this.p.leanUp;
    if (variant === 'voice') return this.p.voiceLean;
    return this.p.lean;
  }

  /** 从"圈起点时的前倾角 v"沿着各段的过渡走到 tEnd，返回那一刻的角度。
   *  段可以短到过渡还没走完就结束 —— 那时候剩下的角带到下一段去，所以这里按**实际值**递推，
   *  而不是每段都从目标角重新起步（那样短段会在接缝上跳一下）。 */
  _leanWalk(v, tEnd) {
    const p = this.p;
    const seq = this._seq;
    const upS = Math.max(0, Number(p.leanUpSmooth) || 0);
    const downS = Math.max(0, Number(p.leanDownSmooth) || 0);
    const blend = Math.max(0, Number(p.sequenceBlend) || 0);
    let from = v;
    for (let j = 0; j < seq.length; j++) {
      const s = seq[j];
      const to = this._leanOf(s.variant);
      if (Math.abs(to - from) < 1e-6) { from = to; continue; }
      const up = to < from;                                    // 回正 = 角度变小
      const delay = Math.max(0, Number(up ? p.leanUpDelay : p.leanDownDelay) || 0);
      const dur = Math.max(1e-3, up ? (upS > 0 ? upS : blend) : (downS > 0 ? downS : blend));
      const t0 = s.start + delay;
      const at = (tt) => (tt <= t0 ? from : lerp(from, to, smooth(clamp((tt - t0) / dur, 0, 1))));
      if (tEnd < s.end) return at(tEnd);
      from = at(s.end);                                        // 这一段过完了：带着实际值进下一段
    }
    return from;
  }

  /** 躯干前倾在这一刻（周期时刻 tc）该是多少度；返回 null = 这一具没开独立时间轴。
   *
   *  为什么是纯函数而不是"上一帧值 + dt 逼近"：
   *    ① 暂停 / 冻结 / 换 syncTo 对象都不用重置状态；
   *    ② 帧率抖动不会把 1 s 的过渡拖成 1.3 s；
   *    ③ 两具各自算各自的曲线，但边界是同一个瞬间（syncTo），所以"她比他晚 0.8 s"是**绝对**的。
   *  周期解：圈起点的值先当成"最后一段的目标"（上一圈结束时已经落定），走一圈得到圈末值，
   *  再走一圈取 tc。段很短、过渡跨过环接缝时第二圈就收敛了，接缝上不会跳。 */
  _leanEnvelope(tc) {
    const p = this.p;
    const seq = this._seq;
    if (!seq || !(seq.length)) return null;
    const upS = Math.max(0, Number(p.leanUpSmooth) || 0);
    const downS = Math.max(0, Number(p.leanDownSmooth) || 0);
    if (!(upS > 0 || downS > 0)) return null;    // 两个时长都是 0 → 完全退回旧行为
    const last = this._leanOf(seq[seq.length - 1].variant);
    let v = this._leanWalk(last, this._seqTotal);
    v = this._leanWalk(v, this._seqTotal);
    return this._leanWalk(v, clamp(tc, 0, this._seqTotal));
  }

  /** 某个角度通道在这一帧的过渡进度（0..1）：从**段边界**起 delay 秒后开始、用 dur 秒走完。
   *  返回 null = 这条通道没开独立时间轴（用老的 sequenceBlend 那个 k）。
   *
   *  为什么是"进度"而不是"绝对值"：通道的起点值只有上一帧知道（比如她张望段最后的转头角
   *  是由 gazeKeys 现算的，不是 props 里的某个数）。所以这里只接管**进度**，
   *  值仍用 `lerp(换段前那一帧的实际值, 这一段的目标, k)` —— 起点天然接得上，不会跳。
   *  纯函数（只吃周期时刻 + 段起点），暂停/冻结不留状态，帧率也不影响时长。 */
  _rampK(tc, start, dur, delay) {
    const d = Math.max(0, Number(dur) || 0);
    if (!(d > 0)) return null;
    const dl = Math.max(0, Number(delay) || 0);
    return smooth(clamp((tc - start - dl) / d, 0, 1));
  }

  /** gazeKeys 的关键帧总时长（秒）—— gazePace 用它决定"张望跑多久"。 */
  _gazeKeysTotal() {
    const keys = this.p.gazeKeys;
    if (!Array.isArray(keys) || !keys.length) return 0;
    let total = 0;
    for (const k of keys) total += Math.max(0, Number(k[1]) || 0);
    return total;
  }

  /** 张望：把 gazeKeys 铺满 [0, span) 秒，返回这一帧该转到哪个角（度）。 */
  _sampleGaze(t, span) {
    const keys = this.p.gazeKeys;
    if (!Array.isArray(keys) || !keys.length) return 0;
    const total = this._gazeKeysTotal();
    if (!(total > 0)) return 0;
    const tt = (t * total / Math.max(0.1, span)) % total;
    let acc = 0, prev = 0;
    for (const k of keys) {
      const dur = Math.max(0, Number(k[1]) || 0);
      const to = Number(k[0]) || 0;
      if (tt < acc + dur) return lerp(prev, to, smooth(dur > 0 ? (tt - acc) / dur : 1));
      acc += dur; prev = to;
    }
    return prev;
  }

  /** 把"目标点 → 头"拆成模型空间的 yaw/pitch（度），写进 out。
   *  yaw > 0 = 朝她的左手边转（模型 +x），pitch > 0 = 抬头。
   *  模型→世界的基和 layout / npc-place 的 uBasis 完全一致：x→right, y→−fwd, z→worldUp。 */
  _solveAim(target, out, sk, inst) {
    const p = this.p;
    const d = this._vA.set(target.x, target.y, target.z).sub(inst.origin);
    const f = inst.fwd;
    const right = this._vB.crossVectors(WORLD_UP, f);      // = layout 的 basisFromYaw().r
    const lx = d.dot(right), ly = -d.dot(f), lz = d.dot(WORLD_UP);
    const head = sk.pos(this._headIdx, this._vC);
    const vx = lx - head.x, vy = ly - head.y, vz = lz - head.z;
    const yaw = Math.atan2(vx, -vy) * 180 / Math.PI;
    const pitch = Math.atan2(vz, Math.max(1e-4, Math.hypot(vx, vy))) * 180 / Math.PI;
    out.yaw = clamp(yaw, -p.lookYawMax, p.lookYawMax);
    out.pitch = clamp(pitch, -p.lookPitchMax, p.lookPitchMax);
    return out;
  }

  /** 每帧把**两套目标**都算一遍（这一帧的姿势定了以后）：
   *    _aimNow  = 张望/交谈那一段用的（看镜头 或 固定角 talkYaw）
   *    _aimNpc  = 发呆那一段用的（看某个 NPC 的头 —— 黄袄姑娘 → 煮面阿姨）
   *  分开算是因为两段的"看哪儿"完全不是一件事：只留一套的话，
   *  talkMode 一开就把"望阿姨"顶掉了（2026-11-20 第一版就是这么错的）。 */
  _aimAtEye(sk, inst) {
    const p = this.p;
    if (this._headIdx < 0) return null;
    // ① 发呆段：看某个人的头（角度每帧现算，不写死抬头角）
    if (p.lookNpc) {
      const t = lookTarget(p.lookNpc);
      if (t) {
        this._aimNpcT.set(
          t.x + WORLD_UP.x * p.lookNpcUp,
          t.y + WORLD_UP.y * p.lookNpcUp,
          t.z + WORLD_UP.z * p.lookNpcUp);
        this._solveAim(this._aimNpcT, this._aimNpc, sk, inst);
      }
    }
    // ② 张望/交谈段：说话模式朝**人**（现算）或朝固定角，否则看镜头（厚袄小伙的旧行为，逐字不变）
    if (p.talkMode) {
      // talkNpc 优先：每帧拿那个人的头现算 yaw/pitch —— 他挪位、换动作、换人都不用手填角度。
      // 拿不到（id 不在场 / 还没建出来）才退回 talkYaw 那个固定角，不会因为查不到就发呆。
      let ok = false;
      if (p.talkNpc) {
        const t = lookTarget(p.talkNpc);
        if (t) {
          this._aimTalkT.set(
            t.x + WORLD_UP.x * p.talkNpcUp,
            t.y + WORLD_UP.y * p.talkNpcUp,
            t.z + WORLD_UP.z * p.talkNpcUp);
          this._solveAim(this._aimTalkT, this._aimTalk, sk, inst);
          // 「看人但别盯死」：把算出来的偏航朝中线收掉 talkNpcInset 度。
          // 注意是收 yaw 的绝对值，不是换一个方向 —— 收完他的头正好落在中线偏 inset 度处。
          const ins = Math.max(0, Number(p.talkNpcInset) || 0);
          let yaw = this._aimTalk.yaw;
          if (ins > 0) {
            const sgn = yaw < 0 ? -1 : 1;
            yaw = sgn * Math.max(0, Math.abs(yaw) - ins);
          }
          this._aimNow.yaw = clamp(yaw, -p.lookYawMax, p.lookYawMax);
          this._aimNow.pitch = this._aimTalk.pitch;
          ok = true;
        }
      }
      if (!ok) {
        this._aimNow.yaw = clamp(p.talkYaw, -p.lookYawMax, p.lookYawMax);
        this._aimNow.pitch = clamp(p.talkPitch, -p.lookPitchMax, p.lookPitchMax);
      }
    } else {
      const eye = currentEye();
      if (eye) this._solveAim(eye, this._aimNow, sk, inst);
    }
    return this._aimNow;
  }

  /** 这一帧"想干什么"（角度 / 手的目标 / 看镜头的权重）。纯读，不改骨架。 */
  _intent(variant, vt, dur) {
    const p = this.p;
    const it = this._it;
    it.lean = p.lean;
    it.twist = p.twist;
    it.headTurn = p.headTurn;      // 发呆/玩手机时的"偏头"底数（张望那一段会整段覆盖它）
    it.headDown = p.headDown;
    it.pitch = 0;
    it.lookW = 0;
    it.phone = 0;
    // 手机目标点默认用「看手机」那一套；voice 段会换成"脸边"那一套。
    //   放进 it 而不是直接读 p，是因为两段的手机高度不同 —— 而它们共用同一段手部代码。
    it.pFwd = p.phoneFwd;
    it.pSide = p.phoneSide;
    it.pUp = p.phoneUp;
    it.speak = 0;

    if (variant === 'phone') {
      it.headDown = p.phoneDown;
      it.phone = 1;
      return it;
    }
    if (variant === 'voice') {
      // 语音输入：手机举到脸边，头不低、目视前方；手和目标点共用 phone 那条链路。
      it.lean = p.voiceLean;
      it.headDown = p.voiceHeadDown + p.voiceNod * Math.sin(2 * Math.PI * vt * Math.max(0.01, p.voiceSpeakHz));
      it.headTurn = p.voiceHeadTurn;
      it.phone = 1;
      it.pFwd = p.voicePhoneFwd;
      it.pSide = p.voicePhoneSide;
      it.pUp = p.voicePhoneUp;
      it.speak = 1;
      return it;
    }
    if (variant === 'idle') {
      // 发呆时望着某个人（黄袄姑娘 → 煮面阿姨）。
      // 角度用上一帧实测的 _aimNpc（"头 → 那个人的头"），**不是**写死的抬头角；
      // 那个人挪位/换动作，这里下一帧自己就跟上了。lookNpc 为空 = 老行为（只用 headDown）。
      const w = p.lookNpc ? clamp(p.lookNpcW, 0, 1) : 0;
      if (w > 0) {
        const yaw = this._aimNpc.yaw * w;
        it.twist = clamp(yaw * 0.4, -p.gazeTwistMax, p.gazeTwistMax);
        it.headTurn = yaw - it.twist;
        it.pitch = this._aimNpc.pitch * w;
        it.headDown = lerp(p.headDown, 0, w);     // 看人不低头
      }
      return it;
    }
    if (variant !== 'gaze') return it;      // idle：就是前倾发呆

    it.lean = p.leanUp;
    const lookIn = Math.max(0, Number(p.lookIn) || 0);
    const lookOut = Math.max(0, Number(p.lookOut) || 0);
    const keyTotal = this._gazeKeysTotal();
    const pace = Math.max(0, Number(p.gazePace) || 0);
    // 张望 → 转头看着他并停住 → 转回来，三段的切分：
    //   gazePace = 0（旧行为）：张望把"去掉转头/转回之后"的整段铺满 —— 段一拉长，摆头就成了慢动作。
    //   gazePace > 0：关键帧按**自己的秒数**跑（1 = 原速），多出来的时间**全给"看着他"那一段**。
    //     这样把 gaze 段从 12 s 拉到 24 s，多出来的 12 s 是真正的"在跟他说话"，不是慢动作。
    const sweepSec = pace > 0
      ? clamp(keyTotal / pace, 0.2, Math.max(0.2, dur - lookIn - lookOut))
      : Math.max(0.2, dur - (lookIn + Math.max(0, p.lookHold) + lookOut));
    const holdSec = Math.max(0, dur - sweepSec - lookIn - lookOut);
    this._gazeSplit = { sweep: +sweepSec.toFixed(2), hold: +holdSec.toFixed(2) };
    const tg = sweepSec;
    if (vt < tg) {
      // ① 四处张望
      const turn = this._sampleGaze(vt, tg);
      it.twist = clamp(turn * p.gazeTwist, -p.gazeTwistMax, p.gazeTwistMax);
      it.headTurn = turn - it.twist;
      return it;
    }
    // ② 端详对方：从"张望的最后角度"过渡到"真的看着那个人"
    const u = vt - tg;
    const w = u < lookIn ? smooth(u / Math.max(1e-3, lookIn))
      : u < lookIn + holdSec ? 1
      : 1 - smooth(clamp((u - lookIn - holdSec) / Math.max(1e-3, lookOut), 0, 1));
    it.lookW = w * clamp(p.lookW, 0, 1);
    const keyTurn = this._sampleGaze(tg - 1e-3, tg);
    // 用**上一帧实测**的角度做过渡起点（这一帧的头还没动，先算再用会差一帧）
    const yaw = lerp(keyTurn, this._aimNow.yaw, it.lookW);
    it.twist = clamp(yaw * 0.4, -p.gazeTwistMax, p.gazeTwistMax);
    it.headTurn = yaw - it.twist;
    it.pitch = this._aimNow.pitch * it.lookW;
    it.headDown = lerp(p.headDown, 0, it.lookW);   // 看人时把低头收掉
    return it;
  }

  /** 手"搭在腿上"的目标：髋↔膝中点 + 上/前/外三向偏移。左右各算一次。 */
  _restOf(sk, side, out) {
    const p = this.p;
    const knee = sk.pos(sk.bone(side === 'L' ? 'LowerLeg.L' : 'LowerLeg.R'), this._vA);
    out.copy(this._hipsV).lerp(knee, 0.5)
      .addScaledVector(UPL, p.restThighUp)
      .addScaledVector(FWD, p.restThighFwd)
      .addScaledVector(RIGHT, (side === 'L' ? 1 : -1) * p.restThighSide);
    return out;
  }

  /** 段相位用哪个时间：默认自己的 inst.time；写了 syncTo 就跟那一具走（严格配对）。 */
  _seqTime(inst) {
    const id = this.p.syncTo;
    if (!id) return inst.time;
    const o = instanceById(id);
    if (!o || typeof o.time !== 'number') return inst.time;
    if (!this._syncWarned && this._seqTotal > 0) {
      const other = o.motion && o.motion._seqTotal;
      if (other > 0 && Math.abs(other - this._seqTotal) > 0.01) {
        this._syncWarned = true;
        console.warn(`[seat] syncTo=${id} 的周期 ${other}s 和本具 ${this._seqTotal}s 不一致，` +
                     '只会同起点、不会同段位 —— 要么把两边的 sequence 秒数改成一样');
      }
    }
    return o.time;
  }

  apply(sk, inst, dt) {
    const p = this.p;
    const t = inst.time;                    // 自己的时间：呼吸 / 摇摆 / 打字相位
    const tSeq = this._seqTime(inst);       // 段相位：配对的那一具给了就用它的
    const ph = (t * p.swayHz) % 1;
    const br = (t * p.breathHz) % 1;

    const seg = this._stepSequence(tSeq, dt);
    const variant = seg ? seg.variant : this.variant;
    const vt = seg ? seg.t : t;
    const dur = seg ? seg.dur : 0;
    const k = seg ? smooth(this._blend) : 1;

    // ① 意图 → 换段插值（头不能比手先瞬移）
    const it = this._intent(variant, vt, dur);
    let lean = it.lean, twist = it.twist, turn = it.headTurn, down = it.headDown, pitch = it.pitch;
    let kHand = null;
    if (seg) {
      // 前倾角优先走它自己那条时间轴（回正 / 下倾各有延迟+渐变，见 _leanEnvelope）；
      // 没开（两个 Smooth 都是 0）时才用旧的换段插值 —— 厚袄小伙逐帧不变。
      const env = this._leanEnvelope(seg.tc);
      lean = env !== null ? env : lerp(this._prevHead.lean || lean, lean, k);
      twist = lerp(this._prevHead.twist, twist, k);
      // 摆头：只接管**归位**（|转头角| 变小）那一下；张望/转过去说话仍走 blend。
      const pTurn = this._prevHead.turn;
      const kTurn = Math.abs(turn) < Math.abs(pTurn) - 1e-6
        ? this._rampK(seg.tc, seg.start, p.turnSmooth, p.turnDelay)
        : null;
      turn = lerp(pTurn, turn, kTurn !== null ? kTurn : k);
      // 低头 / 抬头各一对时间轴：按"目标比换段那一刻更深还是更浅"选方向，没开就跟着 blend。
      //   ⚠ 起点用 _prevHead.down（换段那一帧冻结的实际值），不是 props 里的目标角 ——
      //     比如她张望段末尾的低头角是由 lookW 现算的 3.4°，不是 headDown 的 4°。
      const pDown = this._prevHead.down;
      const deep = down > pDown + 1e-6;
      const kDown = deep
        ? this._rampK(seg.tc, seg.start, p.headLowSmooth, p.headLowDelay)
        : this._rampK(seg.tc, seg.start, p.headUpSmooth, p.headUpDelay);
      down = lerp(pDown, down, kDown !== null ? kDown : k);
      pitch = lerp(this._prevHead.pitch, pitch, k);
      // 手臂放下 / 举起也各有一对时间轴：按"这一段的手机目标比换段那一刻**更低还是更高**"选方向。
      //   灰外套小伙要的效果是「手机放下来的同时头也低下去，两条过渡一样长」——
      //   把 handDownSmooth 和 headLowSmooth 填同一个数、两个 Delay 都填 0，
      //   两条曲线就从同一个段边界起算、用同样长的时间走完，读起来是一个连贯动作。
      //   0 = 不启用（退回 sequenceBlend）。
      const lower = it.pUp < this._prevUp - 1e-6;
      kHand = lower
        ? this._rampK(seg.tc, seg.start, p.handDownSmooth, p.handDownDelay)
        : this._rampK(seg.tc, seg.start, p.handUpSmooth, p.handUpDelay);
    }

    // ② 骨盆：退到凳心 + 抬到凳面高度
    const hips = this._hipsIdx;
    if (hips >= 0) {
      sk.p[hips].set(0.004 * Math.sin(2 * Math.PI * ph), p.hipBack, p.seatH);
    }
    sk.rotateWorld('Hips', Y, p.sway * Math.sin(2 * Math.PI * ph));
    sk.update();

    // ③ 躯干 / 脖子 / 头
    const breathe = p.breath * Math.sin(2 * Math.PI * br);
    sk.rotateWorld('Spine', X, lean);
    sk.rotateWorld('Spine', Z, twist * 0.4);
    sk.rotateWorld('Chest', X, lean * 0.35 + breathe);
    sk.rotateWorld('Chest', Z, twist * 0.6);
    sk.rotateWorld('Neck', X, down * 0.45 - lean * 0.5 - pitch * 0.45);
    sk.rotateWorld('Neck', Z, turn * 0.45);
    sk.rotateWorld('Head', X, down * 0.55 - pitch * 0.55);
    sk.rotateWorld('Head', Z, turn * 0.55);
    sk.update();

    // ④ 腿：IK 钉在脚底（脚掌压平）
    let over = 0;
    for (const side of ['L', 'R']) {
      const tt = side === 'L' ? this._tl : this._tr;
      const o = side === 'L' ? p.footOut : -p.footOut;
      tt.set(this._footX[side] + o, p.footY, p.ankleZ);
      over = Math.max(over, solveLeg(sk, side, tt, 0, p.reach, p.kneeOut));
    }

    // ⑤ 两只手：右手永远搭右腿；左手搭左腿 or 举手机（按 phoneW 平滑过渡）
    sk.pos(hips, this._hipsV);
    const chest = sk.pos(sk.bone('Chest'), this._vC);
    const restR = this._restOf(sk, 'R', this._restR);
    const restL = this._restOf(sk, 'L', this._restL);

    // phoneW：指数逼近，时间常数 = sequenceBlend（换段时手和手机一起抬/放）
    const wTarget = it.phone;
    if (dt > 0) {
      const a = Math.min(1, dt / Math.max(0.05, p.sequenceBlend));
      this._phoneW += (wTarget - this._phoneW) * a;
    }
    this.phoneW = this._phoneW;

    // 右手跟上来：**晚 phoneBothDelay 秒**才开始，抬的坡度用 sequenceBlend。
    // 段内时间用 vt（换段后归零），所以每进一次 phone 段都会重新演一遍"左手先起、右手再上"。
    // phoneBothW=0 时 w2 恒为 0，右边整条链路等于不存在（厚袄小伙逐帧不变）。
    let w2Target = 0;
    if (p.phoneBothW > 0 && it.phone > 0) {
      const u = (vt - Math.max(0, p.phoneBothDelay)) / Math.max(0.15, p.sequenceBlend);
      w2Target = clamp(p.phoneBothW, 0, 1) * smooth(clamp(u, 0, 1));
    }
    if (dt > 0) {
      const a = Math.min(1, dt / Math.max(0.05, p.sequenceBlend));
      this._phoneW2 += (w2Target - this._phoneW2) * a;
    }
    this.phoneW2 = this._phoneW2;

    this._phoneT.copy(chest)
      .addScaledVector(FWD, it.pFwd)
      .addScaledVector(RIGHT, it.pSide)
      .addScaledVector(UPL, it.pUp);
    // 手肘角度（可选）：两骨 IK 里肘角由"手到肩的距离"唯一决定 —— 想改肘角就得改距离。
    //   所以这一根把手机目标**沿『肩 → 目标』方向**推到"该肘角对应的距离"上，方向不变
    //   （方向仍由 phoneFwd/Side/Up 决定）。0 = 关，用自然解。
    if (p.phoneElbow > 0) {
      const ua = sk.bone('UpperArm.L'), la = sk.bone('LowerArm.L'), hd = sk.bone('Hand.L');
      if (ua >= 0 && la >= 0 && hd >= 0) {
        const S = sk.pos(ua, this._vS);
        const L1 = S.distanceTo(sk.pos(la, this._vA));
        const L2 = sk.pos(la, this._vB).distanceTo(sk.pos(hd, this._vA));
        const c = Math.cos(Math.PI * clamp(p.phoneElbow, 5, 180) / 180);
        const want = Math.sqrt(Math.max(1e-6, L1 * L1 + L2 * L2 - 2 * L1 * L2 * c));
        const d = clamp(want, Math.abs(L1 - L2) + 1e-3, (L1 + L2) * 0.995);
        const dir = this._vA.copy(this._phoneT).sub(S);
        if (dir.lengthSq() > 1e-9) {
          this._phoneT.copy(S).addScaledVector(dir.normalize(), d);
        }
      }
    }
    // 右手的目标 = 手机中心再朝**她的右手边**挪一点（两只手夹着同一块屏幕）
    this._phoneT2.copy(this._phoneT)
      .addScaledVector(RIGHT, -p.phoneR2Side)
      .addScaledVector(UPL, p.phoneR2Up);

    // 打字：两只手反相的小幅抖动（0 = 只是举着）。指尖动一下就够，别做成握手。
    const tp = (t * p.phoneTypeHz) % 1;
    const tapL = p.phoneTypeAmp * (0.5 - 0.5 * Math.cos(2 * Math.PI * tp)) * this._phoneW;
    const tapR = p.phoneTypeAmp * (0.5 - 0.5 * Math.cos(2 * Math.PI * (tp + 0.5))) * this._phoneW2;

    const rawR = this._vE.copy(restR).lerp(this._phoneT2, this._phoneW2);
    if (tapR) rawR.addScaledVector(UPL, -tapR);
    const rawL = this._vD.copy(restL).lerp(this._phoneT, this._phoneW);
    if (tapL) rawL.addScaledVector(UPL, -tapL);
    // 语音输入：说话时手有一点点上下起伏（voiceSpeakAmp = 0 就完全静止）
    if (it.speak && p.voiceSpeakAmp) {
      rawL.addScaledVector(UPL, p.voiceSpeakAmp
        * Math.sin(2 * Math.PI * vt * Math.max(0.01, p.voiceSpeakHz)));
    }

    const tgtR = this._tgt;
    const kH = kHand !== null ? kHand : k;
    if (seg) tgtR.copy(this._prevHand).lerp(rawR, kH); else tgtR.copy(rawR);
    const armOver = solveArm(sk, 'R', tgtR, 0);
    const tgtL = this._lt;
    if (seg) tgtL.copy(this._prevLeft).lerp(rawL, kH); else tgtL.copy(rawL);
    const armOver2 = solveArm(sk, 'L', tgtL, 0);

    // ⑥ 肘部再折一个角：两骨 IK 的肘角由"肩到手"的距离决定，手放大腿时那个距离正好
    //    卡在臂展边缘 ⇒ 手臂被解成一条直线，看着像两根棍子。两只手都要折。
    const eb = p.elbowBend;
    if (eb) { this._elbow(sk, 'R', eb); this._elbow(sk, 'L', eb); }

    // ⑦ 手掌朝向：绕小臂轴自转（不改腕的位置，只改掌心朝哪）
    if (p.handRoll) { this._handRoll(sk, 'R', p.handRoll); this._handRoll(sk, 'L', p.handRoll); }

    // 量一下这一帧左臂解出来的肘角（大臂 ↔ 小臂 的夹角，180° = 伸直）：
    //   给调试/状态行看，也是"手肘角度"那根滑条的对表口径（它填的是这个角）。
    {
      const ua = sk.bone('UpperArm.L'), la = sk.bone('LowerArm.L'), hd = sk.bone('Hand.L');
      if (ua >= 0 && la >= 0 && hd >= 0) {
        const S = sk.pos(ua, this._vS), E = sk.pos(la, this._vB), H = sk.pos(hd, this._vA);
        const ax = S.x - E.x, ay = S.y - E.y, az = S.z - E.z;
        const bx = H.x - E.x, by = H.y - E.y, bz = H.z - E.z;
        const na = Math.sqrt(ax * ax + ay * ay + az * az);
        const nb = Math.sqrt(bx * bx + by * by + bz * bz);
        const c = (na > 1e-6 && nb > 1e-6) ? (ax * bx + ay * by + az * bz) / (na * nb) : 1;
        this.elbowDeg = Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI;
      }
    }

    // ⑦ 记下这一帧实际应用的值：下一段换进来时当插值起点
    this._lastHand.copy(tgtR);
    this._lastLeft.copy(tgtL);
    this._lastUp = it.pUp;           // 手机目标的高低：下一段换进来时判"放下还是举起"
    this._lastHead.turn = turn;
    this._lastHead.pitch = pitch;
    this._lastHead.down = down;
    this._lastHead.twist = twist;
    this._lastHead.lean = lean;      // ⚠ 这个只给 debugState / 事后对表用；
    this._prevHead.lean = lean;      //   换段插值的起点仍是 _prevHead（那一个只在换段时冻结）

    // ⑧ 这一帧姿势定了，量一次"头 → 眼睛"——下一帧 intent 用它做过渡起点
    const aim = this._aimAtEye(sk, inst);
    if (aim) { this._aimNow.yaw = aim.yaw; this._aimNow.pitch = aim.pitch; }

    inst.reachOver = Math.max(over, armOver, armOver2);
    inst.hipZ = p.seatH;
  }

  /** 在肘部再折一个角（度）：绕「肩→肘→手」三点平面的法线转小臂。
   *  和 sit.js 的同名函数一样，只是这里两只手都要折（手都放腿上，都是直的）。 */
  _elbow(sk, side, deg) {
    if (!deg) return;
    const ua = sk.bone(`UpperArm.${side}`);
    const la = sk.bone(`LowerArm.${side}`);
    const hd = sk.bone(`Hand.${side}`);
    if (ua < 0 || la < 0 || hd < 0) return;
    const S = sk.pos(ua, this._vA);
    const K = sk.pos(la, this._vB);
    const H = sk.pos(hd, this._vC);
    this._vD.copy(K).sub(S).cross(this._vA.copy(H).sub(K));
    if (this._vD.lengthSq() < 1e-12) return;
    this._vD.normalize();
    sk.rotateWorld(`LowerArm.${side}`, this._vD, deg);
  }

  /** 手骨绕**小臂轴**自转（度）：腕的位置不变，只翻手掌的朝向。
   *  为什么需要它：solveArm 只负责把手腕钉到目标点上，绕小臂的滚转是 aimAt 顺手解出来的 ——
   *  手放大腿时常常解成"手背朝外/朝前"，看着像在用手背蹭腿。转一下就好看了。
   *  轴取"肘 → 腕"当前的方向（不是世界轴），所以换朝向、换凳子都不歪。 */
  _handRoll(sk, side, deg) {
    const la = sk.bone(`LowerArm.${side}`);
    const hd = sk.bone(`Hand.${side}`);
    if (la < 0 || hd < 0) return;
    sk.pos(la, this._vA);
    sk.pos(hd, this._vB);
    this._vC.copy(this._vB).sub(this._vA);
    if (this._vC.lengthSq() < 1e-10) return;      // 小臂长度为 0（不该发生），别拿零向量当轴
    this._vC.normalize();
    sk.rotateWorld(`Hand.${side}`, this._vC, deg);
  }

  /** 调试快照（HUD / 调参台读，纯读） */
  debugState() {
    const seg = this._seq ? this._seg : null;
    return {
      variant: seg ? seg.variant : this.variant,
      segIndex: seg ? seg.index : -1,
      segT: seg ? seg.t : 0,
      segDur: seg ? this._seq[seg.index].sec : 0,
      cycleDur: this._seqTotal,
      segCount: this._seq ? this._seq.length : 0,
      segments: this._seq ? this._seq.map((s) => ({ variant: s.variant, sec: s.sec })) : null,
      blend: this._blend,
      seqOn: !!this._seq,
      // 这一帧实际施加的前倾角 / 低头角（回正·下倾·低头那几条过渡曲线可以逐帧对表）
      //   ⚠ 读 _lastHead（每帧写），不要读 _prevHead —— 那一个只在换段时冻结，是插值起点。
      lean: +(+this._lastHead.lean || 0).toFixed(2),
      down: +(+this._lastHead.down || 0).toFixed(2),
      turn: +(+this._lastHead.turn || 0).toFixed(2),
      leanOn: (Number(this.p.leanUpSmooth) > 0 || Number(this.p.leanDownSmooth) > 0),
      headLowOn: Number(this.p.headLowSmooth) > 0,
      headUpOn: Number(this.p.headUpSmooth) > 0,
      turnOn: Number(this.p.turnSmooth) > 0,
      // 张望段怎么切：sweep = 四处看的时长，hold = 转头看着他停住的时长（gazePace 决定）
      gazeSplit: this._gazeSplit || null,
      lookW: this._it.lookW,
      aim: { yaw: +this._aimNow.yaw.toFixed(1), pitch: +this._aimNow.pitch.toFixed(1) },
      phoneW: +this.phoneW.toFixed(3),
      phoneW2: +this.phoneW2.toFixed(3),
      // 这一帧左臂实际解出来的肘角（大臂与小臂的夹角；180 = 伸直）。「手·肘角」滑条填的就是它
      elbowDeg: +(+this.elbowDeg || 0).toFixed(1),
      elbowOn: Number(this.p.phoneElbow) > 0,
      handDownOn: Number(this.p.handDownSmooth) > 0,
      handUpOn: Number(this.p.handUpSmooth) > 0,
      talk: !!this.p.talkMode,
      lookNpc: this.p.lookNpc || '',
      talkNpc: this.p.talkNpc || '',
      syncTo: this.p.syncTo || '',
      aimNpc: { yaw: +this._aimNpc.yaw.toFixed(1), pitch: +this._aimNpc.pitch.toFixed(1) },
      aimTalk: { yaw: +this._aimTalk.yaw.toFixed(1), pitch: +this._aimTalk.pitch.toFixed(1) },
      // 这一具自己的段名（props 的 motion.params.segLabels）：面板/状态行照它印
      segLabels: this.p.segLabels || null,
      headIdx: this._headIdx,
    };
  }

  /** 调参台「轮播节奏」那一组改的就是这个：写进 p.sequence 后**重建段表**，
   *  否则面板上的秒数改了、动作还按旧表跑（三段时长是最常调的旋钮之一）。 */
  setSequence(seq) {
    this.p.sequence = Array.isArray(seq) ? seq : null;
    this._seq = null;
    this._seqTotal = 0;
    this._segIndex = -1;
    this._blend = 1;
    this._prepareSequence();
    return this._seq ? this._seq.length : 0;
  }

  /** 调试：强制演某一种（HUD 上"直接看这一种"的按钮）。name=null 恢复序列。 */
  forceVariant(name) {
    this._seq = null;
    this._seqTotal = 0;
    this._segIndex = -1;
    this._blend = 1;
    if (name) this.variant = name;
    else this._prepareSequence();
    return name || '(sequence)';
  }

  /**
   * 当前这一帧落在序列的哪一段（'idle' / 'phone' / 'gaze' / 'voice'）。
   *
   * 给情节层用：黄袄姑娘 + 蓝袄小伙那组的【聆听】只在"讨论"那一段（gaze）可触发，
   * 所以需要一个**公开**的读数 —— 以前段名只活在 `_seg` 里，外面只能靠 info() 里的
   * segLabels 猜（那是"这一具会用到的段名"，不是"现在在第几段"）。
   * 没有序列（forceVariant / 单段）时返回 `variant` 本身。
   */
  get seg() {
    if (this._seg && this._seq) return this._seg.variant;
    return this.variant || null;
  }

  /** 段序号（0 起）；没有序列时 -1。 */
  get segIndex() {
    return this._seq ? (this._seg ? this._seg.index : -1) : -1;
  }
}
