// 坐姿：凳子上一坐，腿踩地、上身微动，右手看手机 / 吃面 / 吃手指，头还能四处张望。
//
// 几何约定（模型空间，x=右 y=后 z=上）：
//   props 的 at 放在「凳心 + 前方 0.28 m」处，也就是模型原点 = 脚底；
//   所以骨盆要退到 y=+hipBack（凳心），再降到 seatH（凳面 0.30 + 髋关节偏移）。
//   两条腿用 IK 钉在脚底，脚掌压平 —— 坐下之后脚仍然在原点，不会离地也不会穿过凳子。
//
// 手臂用 IK 而不是拍角度：目标写成"相对胸腔的前/侧/上偏移"，
// 这样骨盆高度、躯干前倾怎么改，手都会跟着走，不用重新调一圈角度。
//
// 变体（variant；给了 sequence 就按段轮播）：
//   idle    发呆（默认），右手垂在腿上
//   phone   右手举在胸前看手机
//   eat     右手在碗和嘴之间循环
//   finger  右手抬到嘴边含手指，含住时头微微前倾、侧一下
//   gaze    头「停 → 快转 → 停 → 转另一边 → 停 → 回中」地张望，身体带几度跟随
import * as THREE from 'three';
import { solveLeg, solveArm } from '../ik.js';

export const SIT_DEFAULTS = {
  // ── 坐姿几何（按旧烘焙姿势实测反解：骨盆 y≈+0.35、z≈0.37，
  //     膝盖落在 (y≈-0.03, z≈0.48)，脚踝在原点附近 —— 与旧 sit 帧的侧视剖面一致）
  seatH: 0.37,        // 骨盆高度（米，凳面 0.30 + 髋关节 0.07）
  hipBack: 0.35,      // 骨盆后退量（凳心在 y=+0.28，臀面再往后一点）
  footY: 0.01,        // 踝在模型空间的前后（0 = 脚底就是模型原点）
  footOut: 0.02,      // 两脚额外外张（米）
  ankleZ: 0.10,       // 踝离地高（= 烘焙绑定值）
  kneeOut: 0,         // 膝盖外张 0..1（0 = 纯膝朝前）；和 footOut（脚的位置）分开
  reach: 0.985,
  // ── 上身
  lean: 7,            // 前倾（度）
  twist: 0,           // 躯干扭转（度，正 = 朝右转）
  breath: 1.1,        // 呼吸起伏（度）
  breathHz: 0.22,
  sway: 1.2,          // 重心缓慢左右晃（度）
  swayHz: 0.07,
  headDown: 14,       // 低头（度）
  headTurn: 0,        // 转头（度）
  // ── 右手（IK）：目标 = 胸腔 + 前/侧/上
  handFwd: 0.22,      // 前伸（米，正 = 远离胸口）
  handSide: 0.05,     // 朝身体右侧偏
  handUp: 0.10,       // 抬高
  handBend: 0.0,      // 额外肘部弯（透传给 solveArm 的 bend，暂未用）
  armReach: 0.985,
  // ── 左手：搭在腿上（IK 目标 = 膝盖上方）
  leftOnKnee: 1,      // 1 = 手搭在自己左膝上；0 = 自然下垂
  leftFwd: 0.10,
  leftUp: 0.06,
  // ── 哪只手吃手指 / 手"没事干"时放哪（2026-11-19 加）
  //   默认值全部等于旧行为，所以两份成人资产逐帧不变；
  //   幼童在 props.json 里改成 fingerHand:'L' + leftRest:1 + restThigh:1。
  fingerHand: 'R',     // 'R' | 'L'：抬到嘴边的是哪只手。另一只手整个序列都放在 rest
  leftRest: 0,         // 1 = 左手也用"自然放置"（和右手同一个目标，镜像）；0 = 旧的搭膝/垂下
  restThigh: 0,        // 0 = 手悬在胸前（旧公式）；1 = 放在大腿上（坐着时人手本来就放这儿）
  restThighUp: 0.045,  // 放大腿上时，腕比大腿中轴高多少米
  restThighFwd: 0.02,  // 再朝膝盖方向往前一点
  restThighSide: 0.02, // 再朝自己那一侧外扩一点（不放在大腿内侧挤着）
  // 大臂↔小臂的夹角：在 IK 之后再折一个角（度，正 = 更弯）。
  // 为什么需要它：两骨 IK 的肘角**完全由「肩到手」的距离决定**（余弦定理），
  // 手放在大腿上时那个距离正好卡在臂展上限，于是手臂被解成一条直线，看着像根棍子。
  // 想吃手那只手抬手时按 (1-lift) 淡出，否则一折就把指尖从嘴上拽走了。
  elbowBend: 0,
  // ── 吃面节奏（variant='eat' 时生效）
  eatPeriod: 3.6,     // 一个循环多少秒（挑面 → 送到嘴边 → 嚼）
  eatLift: 0.26,      // 手从碗抬到嘴边的高度差
  eatGulp: 6,         // 送到嘴边时低头补偿（度）
  bowlFwd: 0.20,      // 左手端的碗：在胸前多远
  bowlSide: -0.04,    // 碗偏向身体左侧
  bowlUp: 0.02,       // 碗的高度（相对胸腔）
  // ── 看手机节奏（variant='phone' 时生效）
  phoneBobHz: 0.17,   // 手机微动（像在滑动屏幕）
  phoneBob: 1.4,      // 微动幅度（度）
  // ── 序列轮播（可选）。不写就是单一 variant，行为和旧版逐帧一致。
  //   每一项 = [变体名, 秒]，秒是这一段的**纯时长**（不含换段淡入，两段之间是硬边界）。
  //   总时长 = 各段相加；当前进度 = inst.time 对总时长取模。
  sequence: null,
  sequenceBlend: 0.35, // 换段时手的目标点 / 头角的插值时长（秒）—— 硬切看着像跳帧
  // ── 吃手指节奏（variant='finger'）
  fingerPeriod: 8.0,  // 一个循环：抬手 → 含住（占 40%）→ 放下 → 空档
  fingerSuckPitch: 3, // 含住时头往前倾（度）
  fingerSuckRoll: 3.5,// 含住时头往一侧歪（度）
  fingerSuckBob: 1.2, // 含住时"吮"的微动幅度（度），只在含住那段才动
  // ── 四处张望（variant='gaze'）：每段 = [转到哪个角(度), 这段多久(秒)]
  //   第一段从 0° 起；"停住"就是相邻两段写同一个角度。合计 8.3 s，幅度都在 ±25° 内。
  gazeKeys: [[0, 2.5], [22, 0.6], [22, 1.8], [-15, 0.5], [-15, 2.2], [0, 0.7]],
  gazeTwist: 0.16,    // 身体跟随转角的比例（0.16 × 22° ≈ 3.5°）
  gazeTwistMax: 4,    // 跟随上限（度）—— 只有脖子在动会像头插在肩上，跟太多又像整个人在转
};

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
// 模型空间的方向：前 = −y，上 = +z。写成常量只为了每帧少 new 几个向量。
const FWD = new THREE.Vector3(0, -1, 0);
const UP = new THREE.Vector3(0, 0, 1);
const RIGHT = new THREE.Vector3(1, 0, 0);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (u) => u * u * (3 - 2 * u);

export class SitMotion {
  constructor(params = {}) {
    this.p = { ...SIT_DEFAULTS, ...params };
    this.name = 'sit';
    this.variant = this.p.variant || 'idle';
    this._tl = new THREE.Vector3();
    this._tr = new THREE.Vector3();
    this._tgt = new THREE.Vector3();
    this._footX = null;

    // 每帧复用的临时量（apply 里不再现 new）
    this._rest = new THREE.Vector3();    // 右手"没事干"时的位置（= idle 的目标）
    this._restL = new THREE.Vector3();   // 左手同一位置（镜像）；leftRest=1 时才用
    this._vTmp = new THREE.Vector3();
    this._vTmp2 = new THREE.Vector3();
    this._hipsV = new THREE.Vector3();
    this._raw = new THREE.Vector3();     // 这一帧该变体想要的右手目标（未插值）
    this._ltRaw = new THREE.Vector3();
    this._lt = new THREE.Vector3();      // 左手最终目标（可能被换段插值过）
    this._hold = new THREE.Vector3();    // finger 含住时手腕该在的位置
    this._mouth = new THREE.Vector3();   // 这一帧的嘴（头一动它就动）
    this._b = { lift: 0, turn: 0, pitch: 0, roll: 0, twist: 0, bob: 0 };
    this._seg = { index: 0, variant: 'idle', t: 0 };
    this._qIK = new THREE.Quaternion();
    this._qFix = new THREE.Quaternion();
    this._qUse = new THREE.Quaternion();
    this._qTmp = new THREE.Quaternion();
    this._m = new THREE.Matrix4();
    this._vA = new THREE.Vector3();
    this._vB = new THREE.Vector3();
    this._vC = new THREE.Vector3();
    this._vD = new THREE.Vector3();
    this._vH = new THREE.Vector3();
    this._vN = new THREE.Vector3();

    // 换段插值状态（只有给了 sequence 才用得上；enter 里再归零一次）
    this._prevHead = { turn: 0, pitch: 0, roll: 0, twist: 0 };
    this._lastHead = { turn: 0, pitch: 0, roll: 0, twist: 0 };
    this._prevHand = new THREE.Vector3();
    this._prevLeft = new THREE.Vector3();
    this._lastHand = new THREE.Vector3();
    this._lastLeft = new THREE.Vector3();
    this._prevHandQ = new THREE.Quaternion();
    this._lastHandQ = new THREE.Quaternion();
    this._segIndex = -1;
    this._blend = 1;

    // 骨架实测出来的量（enter 里填；−1 / null = 这具骨架没有这根骨）
    this._headIdx = -1;
    this._neckIdx = -1;
    this._handIdx = -1;     // = 吃手指那只手（enter 里按 fingerHand 定）
    this._handR = null;     // 两只手的用法参数（骨索引 / 掌心轴 / 朝中线方向），见 _makeHand
    this._handL = null;
    this._fingerHand = null;
    this._headScale = 0;    // Neck→Head 的距离：嘴、手长的换算基准（随体型走）
    this._handSpan = 0;     // 腕→指尖的估计长度

    this._seq = null;
    this._seqTotal = 0;
    this._gaze = null;
    this._gazeTotal = 0;
    this._prepareSequence();
    this._prepareGaze();
  }

  /** sequence → 段表（累计起止时间）。写坏了（不是数组 / 时长 ≤ 0 / 变体名为空）就整条当没给，
   *  因为"半条序列"比"不轮播"更难看出问题。 */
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

  /** gazeKeys → 段表：从 from smoothstep 到 to，段与段首尾相接。 */
  _prepareGaze() {
    const keys = this.p.gazeKeys;
    if (!Array.isArray(keys)) return;
    let acc = 0;
    let prev = 0;
    for (const k of keys) {
      if (!Array.isArray(k)) continue;
      const to = Number(k[0]);
      const dur = Number(k[1]);
      if (!Number.isFinite(to) || !(dur > 0)) continue;
      if (!this._gaze) this._gaze = [];
      this._gaze.push({ from: prev, to, dur, start: acc, end: acc + dur });
      acc += dur;
      prev = to;
    }
    this._gazeTotal = acc;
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
    // 腿长 / 各骨静态高度的基准
    sk.update();
    const hi = sk.bone('UpperLeg.L'), ki = sk.bone('LowerLeg.L'), fi = sk.bone('Foot.L');
    this._legLen = (hi >= 0 && ki >= 0 && fi >= 0)
      ? (sk.pos(hi, new THREE.Vector3()).distanceTo(sk.pos(ki, new THREE.Vector3())) +
         sk.pos(ki, new THREE.Vector3()).distanceTo(sk.pos(fi, new THREE.Vector3())))
      : 0.78;

    // 换段状态归零：第一帧不插值（_blend=1），否则会从上一个变体残留的位置飞过来。
    this._segIndex = -1;
    this._blend = 1;
    this._prevHead.turn = 0; this._prevHead.pitch = 0;
    this._prevHead.roll = 0; this._prevHead.twist = 0;
    this._lastHead.turn = 0; this._lastHead.pitch = 0;
    this._lastHead.roll = 0; this._lastHead.twist = 0;
    this._lastHand.set(0, 0, 0);
    this._lastLeft.set(0, 0, 0);
    this._lastHandQ.identity();
    this._prevHandQ.identity();

    // ── 手指 / 张望要用的尺度全部从绑定姿势的骨位置反推：
    //    这样 0.98 m 的幼童和 1.75 m 的成人共用一套代码，代码里不用再写死"成人米数"。
    this._headIdx = sk.bone('Head');
    this._neckIdx = sk.bone('Neck');
    this._headScale = 0;
    this._handSpan = 0;
    if (this._headIdx >= 0 && this._neckIdx >= 0) {
      this._headScale = sk.pos(this._headIdx, new THREE.Vector3())
        .distanceTo(sk.pos(this._neckIdx, new THREE.Vector3()));
      // 腕→指尖：Hand 是叶子骨，没有指骨能量出这段长度，只能按头骨尺度折
      //（两份资产的手掌点云实测都 ≈ 头骨间距 ×1.1）
      this._handSpan = 1.1 * this._headScale;
    }
    // ── 两只手各量一份用法参数（左右分开量：镜像绑定时"掌心朝内"的方向正好相反）
    this._handR = this._makeHand(sk, 'R');
    this._handL = this._makeHand(sk, 'L');
    this._fingerHand = this.p.fingerHand === 'L' ? this._handL : this._handR;
    this._handIdx = this._fingerHand.idx;   // HUD / 调试统一盯"吃手的那只"
  }

  /** 量一只手的用法参数：骨索引、掌心轴、朝身体中线的方向。
   *  这些只跟**绑定姿势**有关，enter 里量一次就够，之后姿势怎么变都不重算。 */
  _makeHand(sk, side) {
    const idx = sk.bone('Hand.' + side);
    const hd = {
      side: side === 'L' ? 1 : -1,   // 模型空间 x 的符号（.L 在 +x 那一侧）
      name: side, idx,
      palmAxis: null,   // 掌心法线落在手骨局部坐标的哪一根轴上：'x' | 'y'
      palmSign: 1,      // 那根轴的正负。两者合起来才是"掌心朝内"的真正方向
      medialSign: -1,   // 从手朝身体中线是 +x 还是 −x（按绑定姿势定死，之后不再变）
    };
    if (idx < 0) return hd;
    const hq = sk.restWorldQ[idx];
    const hp = sk.pos(idx, new THREE.Vector3());
    // "中线在哪一侧"只在这里定一次。不能每帧按手当前的 x 判 —— 含住时手就在 x≈0 上，
    // 呼吸/晃动会让它来回跨零，一跨零掌心就翻 180°（实测每 43 s 抖 4 次）。
    hd.medialSign = hp.x > 0 ? -1 : 1;
    // 掌心法线：拿手骨局部轴去对"朝身体中线"那一侧。
    // 必须实测：成人绑定的掌心朝 +Y，幼童朝 −X，写死一根会在另一具身上翻 90°。
    let best = 0.35;   // 两根轴都不怎么朝内（绑定姿势掌心朝后）就认 +Y，别乱猜
    for (const ax of ['x', 'y']) {
      const dot = this._vA.set(ax === 'x' ? 1 : 0, ax === 'y' ? 1 : 0, 0)
        .applyQuaternion(hq).dot(this._vB.set(hd.medialSign, 0, 0));
      if (Math.abs(dot) > best) {
        best = Math.abs(dot);
        hd.palmAxis = ax;
        hd.palmSign = dot >= 0 ? 1 : -1;
      }
    }
    return hd;
  }

  /** 每个变体「这一帧的节奏曲线」：头要用、手也要用，所以一帧只算一次。
   *  返回的是复用对象 —— 别存着它，下一帧就被改了。 */
  _beat(variant, t) {
    const p = this.p;
    const b = this._b;
    b.lift = 0; b.turn = 0; b.pitch = 0; b.roll = 0; b.twist = 0; b.bob = 0;

    if (variant === 'eat') {
      const ep = (t % p.eatPeriod) / p.eatPeriod;      // 0..1
      // 0~0.35 挑面（手在碗里）→ 0.35~0.6 抬到嘴边 → 0.6~0.75 停一下 → 其余放下
      b.lift = ep < 0.35 ? 0
        : ep < 0.62 ? smooth((ep - 0.35) / 0.27)
        : ep < 0.78 ? 1
        : 1 - smooth((ep - 0.78) / 0.22);
      b.pitch = p.eatGulp * b.lift;
    } else if (variant === 'phone') {
      b.bob = p.phoneBob * Math.sin(2 * Math.PI * t * p.phoneBobHz);
    } else if (variant === 'finger') {
      // 抬手 → 含住（0.32~0.72，占 40%）→ 放下 → 空档。
      // 用 smoothstep 拼直线段而不是正弦：正弦的顶点只停一瞬，"含住"会变成反复蹭嘴。
      const fp = (t % p.fingerPeriod) / p.fingerPeriod;
      b.lift = fp < 0.18 ? 0
        : fp < 0.32 ? smooth((fp - 0.18) / 0.14)
        : fp < 0.72 ? 1
        : fp < 0.86 ? 1 - smooth((fp - 0.72) / 0.14)
        : 0;
      if (fp >= 0.32 && fp < 0.72) {
        const u = (fp - 0.32) / 0.40;                  // 含住段内的 0..1
        const win = Math.sin(Math.PI * u);             // 两端为 0：刚进嘴 / 快出嘴时别突然点头
        const suck = Math.sin(2 * Math.PI * 2 * u) * win;
        b.pitch = p.fingerSuckPitch * win + p.fingerSuckBob * suck;
        b.roll = p.fingerSuckRoll * win + p.fingerSuckBob * 0.6 * suck;
      }
    } else if (variant === 'gaze') {
      // 段表见 SIT_DEFAULTS.gazeKeys：停 → 快转 → 停 → 转另一边 → 停 → 回中。
      // 不用正弦：正弦每时每刻都在动，看久了像机器人在扫射；张望的关键是"停得下来"。
      if (this._gaze) {
        const g = this._gaze;
        const tg = t - Math.floor(t / this._gazeTotal) * this._gazeTotal;
        let i = 0;
        while (i < g.length - 1 && tg >= g[i].end) i++;
        const s = g[i];
        const u = Math.min(1, Math.max(0, (tg - s.start) / s.dur));
        b.turn = lerp(s.from, s.to, smooth(u));
      }
      // 身体带几度跟随（有上限）：只有脖子在动会显得头是插在肩膀上的
      b.twist = Math.max(-p.gazeTwistMax, Math.min(p.gazeTwistMax, b.turn * p.gazeTwist));
    }
    return b;
  }

  /** 序列轮播：这一帧落在哪一段、段内时间多少；段一变就把上一帧的姿势冻成插值起点。
   *  返回 null = 没有序列（调用方用 this.variant + 全局时间，与旧版逐帧一致）。 */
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
    if (i !== this._segIndex) {
      // 换段（含绕回第一段）：拿上一帧**已经应用**的姿势当起点。
      // 第一段没有"上一帧"，直接 _blend=1，不然会从原点飞过来。
      if (this._segIndex >= 0) {
        this._prevHand.copy(this._lastHand);
        this._prevLeft.copy(this._lastLeft);
        this._prevHandQ.copy(this._lastHandQ);
        this._prevHead.turn = this._lastHead.turn;
        this._prevHead.pitch = this._lastHead.pitch;
        this._prevHead.roll = this._lastHead.roll;
        this._prevHead.twist = this._lastHead.twist;
        this._blend = 0;
      } else {
        this._blend = 1;
      }
      this._segIndex = i;
    }
    // dt = 0（冻结 / 隐身等待）时别推进：否则淡入时姿势已经"淡"完了
    if (dt > 0 && this._blend < 1) {
      this._blend = Math.min(1, this._blend + dt / Math.max(1e-3, this.p.sequenceBlend));
    }
    return out;
  }

  /** 这一帧的动作状态 —— 给调试台 / HUD 读，**纯读，不改任何姿势**。
   *
   *  为什么放在 motion 里而不是让 HUD 直接摸 _seg/_seq/_b：
   *  那三个是私有字段，谁改了名 HUD 就会静默显示上一帧的旧值（比报错更难查）。
   *  这里给一份快照，边界清楚；以后别的 motion（idle / walk）只要也实现 debugState()，
   *  同一个 HUD 就能直接盯上，不用改面板。 */
  debugState() {
    const seg = this._seq ? this._seg : null;
    return {
      variant: seg ? seg.variant : this.variant,
      segIndex: seg ? seg.index : -1,      // 0 起；−1 = 没有段表（单变体）
      segT: seg ? seg.t : 0,               // 段内时间（秒）
      segDur: seg ? this._seq[seg.index].sec : 0,
      cycleDur: this._seqTotal,
      segCount: this._seq ? this._seq.length : 0,
      segments: this._seq ? this._seq.map((s) => ({ variant: s.variant, sec: s.sec })) : null,
      blend: this._blend,
      seqOn: !!this._seq,
      // 驱动值：这一帧的节奏曲线。lift=1 就是"该含住手指了"，与骨骼解算无关 ——
      // 它动了而实测位移不动，问题就在 IK / 骨骼名，而不是"没排到这一段"。
      beat: {
        lift: this._b.lift, turn: this._b.turn, pitch: this._b.pitch,
        roll: this._b.roll, twist: this._b.twist, bob: this._b.bob,
      },
      headIdx: this._headIdx,
      handIdx: this._handIdx,
    };
  }

  /** 调试：强制演某一种（HUD 上"直接看这一种"的按钮）。
   *  forceVariant('finger') 停在吃手指；forceVariant(null) 恢复序列轮播。
   *  只换"演哪个"，**不碰参数** —— params.sequence 原样留着，所以恢复时
   *  _prepareSequence() 能按原表重建，不会把序列改丢。 */
  forceVariant(name) {
    this._seq = null;
    this._seqTotal = 0;
    this._segIndex = -1;
    this._blend = 1;
    if (name) this.variant = name;
    else this._prepareSequence();
    return name || '(sequence)';
  }

  /** 嘴的位置：头骨 + 头局部坐标系里的「上前方一点」。
   *  Head 是叶子骨，没有子骨能指出嘴在哪，只能按 Neck→Head 的实测距离 d 折算。
   *  d 随体型走（成人 0.11 m、幼童 0.075 m），系数是拿两份点云量出来的：
   *  头骨落在颅底（点云最低点就在它下面 1 cm），所以嘴比它高、也比它靠前，
   *  不是"前下方"—— 照"前下方"放手会落到下巴底下去。 */
  _mouthOf(sk, head) {
    const q = sk.worldQuat(this._headIdx, this._qTmp);
    const d = this._headScale;
    return this._mouth.copy(head)
      .addScaledVector(this._vA.copy(FWD).applyQuaternion(q), 1.25 * d)
      .addScaledVector(this._vB.copy(UP).applyQuaternion(q), 0.70 * d);
  }

  /** 含住时手指该朝哪：头坐标系里的"上、略朝脸"。
   *  从下往上进嘴才像在吮；纯竖直会像在戳自己的鼻子。 */
  _fingerDir(sk) {
    const q = sk.worldQuat(this._headIdx, this._qTmp);
    return this._vD.copy(UP).applyQuaternion(q)
      .addScaledVector(this._vA.copy(Y).applyQuaternion(q), 0.35)
      .normalize();
  }

  /** 在肘部**再折一个角**（度，正 = 更弯）：绕「肩→肘→手」三点决定的平面法线转小臂，
   *  手沿圆弧跟着走（大臂不动）。
   *  为什么需要这个旋钮：两骨 IK 的肘角完全由"肩到手的距离"决定（余弦定理），
   *  手放腿上时那个距离正好卡在臂展边缘 ⇒ 手臂被解成一条直线。想在不动手的
   *  前提下让胳膊弯一点，只能在 IK 之后再折一下。
   *  轴取三点平面的法线（不是世界轴），换朝向、换手柄都不会歪。 */
  _elbow(sk, side, deg) {
    if (!deg) return;
    const ua = sk.bone(`UpperArm.${side}`);
    const la = sk.bone(`LowerArm.${side}`);
    const hd = sk.bone(`Hand.${side}`);
    if (ua < 0 || la < 0 || hd < 0) return;
    const S = sk.pos(ua, this._vTmp);
    const K = sk.pos(la, this._vTmp2);
    const H = sk.pos(hd, this._vH);
    // 法线 = (肘−肩) × (手−肘)。绕它正向转，小臂朝大臂靠 ⇒ 夹角变小 ⇒ 更弯。
    this._vN.copy(K).sub(S).cross(this._vA.copy(H).sub(K));
    if (this._vN.lengthSq() < 1e-12) return;   // 三点共线（完全伸直）时没有"平面"，跳过
    this._vN.normalize();
    sk.rotateWorld(`LowerArm.${side}`, this._vN, deg);
  }

  /** 一只手"没事干"时的目标点。
   *  默认（restThigh=0）就是旧公式：胸腔 + 前/侧/上偏移，成人逐帧不变；
   *  restThigh>0 时往"大腿上"混 —— 锚点取骨盆↔同侧膝盖的中点，
   *  所以坐着、腿怎么摆都不用另外调（换凳子高度、换腿长都跟得上）。 */
  _restOf(sk, hd, chest, out) {
    const p = this.p;
    out.copy(chest)
      .addScaledVector(FWD, p.handFwd * 0.5)
      // 侧向偏移按手分正负：右手沿用旧公式（+handSide，成人逐帧不变），
      // 左手取反 —— 否则两手会叠在同一个点上（面板把「放大腿上」拖到 0 就会看到）。
      .addScaledVector(RIGHT, hd.side > 0 ? -p.handSide : p.handSide)
      .addScaledVector(UP, p.handUp);
    if (!(p.restThigh > 0)) return out;
    const knee = sk.pos(sk.bone(hd.side > 0 ? 'LowerLeg.L' : 'LowerLeg.R'), this._vTmp);
    this._vTmp2.copy(this._hipsV).lerp(knee, 0.5)
      .addScaledVector(UP, p.restThighUp)
      .addScaledVector(FWD, p.restThighFwd)
      .addScaledVector(RIGHT, hd.side * p.restThighSide);
    return out.lerp(this._vTmp2, Math.min(1, p.restThigh));
  }

  /** 把右手朝向做成「指尖指向嘴、掌心朝身体中线」，并写进 this._qFix。
   *  lift 只插值"手指朝哪"（0 = 照 IK 的方向、1 = 指到嘴上），掌心始终朝中线。
   *
   *  为什么不直接拿 q0（IK 解出来的手骨朝向）转一下：
   *  ik.js 的 aimAt 用 setFromUnitVectors 求最近弧，这条弧的**滚转**在大角度折叠时不稳定 ——
   *  实测这只胳膊折到含住那个姿势时，手骨朝向会整根翻 180°（位置不动）。所以这里只借
   *  IK 的"手指方向"（那根轴是稳的），掌心朝哪由自己定，IK 的 roll 一点都不漏进来。 */
  _correctHand(sk, hd, lift) {
    const hi = hd.idx;
    const hp = sk.pos(hi, this._vA);
    const q0 = sk.worldQuat(hi, this._qTmp);
    const z0 = this._vB.copy(Z).applyQuaternion(q0).normalize();   // IK 的手指方向
    const want = this._vC.copy(this._mouth).sub(hp);               // 手 → 嘴
    if (want.lengthSq() < 1e-9) return false;
    want.normalize();
    // 手指方向：抬手途中从 IK 的方向平滑倒到"指向嘴"
    const zW = this._vD.copy(z0).lerp(want, lift);
    if (zW.lengthSq() < 1e-9) return false;
    zW.normalize();
    // 掌心法线：朝身体中线（x=0 那侧，正负号在 enter 里定死），
    // 再把沿手指的分量投掉（法线必须垂直于手指）。
    const medial = this._vA.set(hd.medialSign, 0, 0);
    const palmW = this._vB.copy(medial).addScaledVector(zW, -medial.dot(zW));
    if (palmW.lengthSq() < 1e-9) {
      palmW.copy(Y).addScaledVector(zW, -zW.y);   // 退化（手指正好沿 x）就退而求其次用"后"
      if (palmW.lengthSq() < 1e-9) return false;
    }
    palmW.normalize();
    // 手骨局部轴的约定：+Z = 腕→指尖；掌心法线是 ±X 或 ±Y（enter 里按绑定姿势量出来的）。
    // 直接由这三根世界轴造旋转矩阵，比 slerp 一个来路不明的四元数稳。
    if (hd.palmAxis === 'x') {
      const xW = this._vA.copy(palmW).multiplyScalar(hd.palmSign);
      const yW = this._vC.copy(zW).cross(xW);
      this._m.makeBasis(xW, yW, zW);
    } else {
      const yW = this._vA.copy(palmW).multiplyScalar(hd.palmSign);
      const xW = this._vC.copy(yW).cross(zW);
      this._m.makeBasis(xW, yW, zW);
    }
    this._qFix.setFromRotationMatrix(this._m);
    return true;
  }

  /** 右手掌 / 腕朝向：管所有变体（老变体不修正，但换段时也要插）。
   *
   *  为什么必须手动补：solveArm（ik.js）只把 Hand 钉在目标点上，掌 / 腕绕小臂的转角是
   *  aimAt 顺手解出来的；不管它，指尖可能朝外、手背贴嘴 —— "吃手指"会变成"手背糊脸"。
   *  为什么不用"手→嘴"当掌面法线：那个方向就是 +Z 本身，而掌面法线必须垂直于 +Z，
   *  真正能控的只有绕 +Z 的滚转角。指头进嘴、手掌侧对脸，靠的是掌心朝中线（x=0 那一侧）。 */
  _aimHand(sk, hd, fix, lift, k) {
    const hi = hd.idx;
    if (hi < 0) return;
    const qIK = sk.worldQuat(hi, this._qIK);
    const corrected = fix && hd.palmAxis !== null && this._headScale > 0
      ? this._correctHand(sk, hd, lift)
      : false;
    if (!corrected && k >= 1) {
      // 没动它：记一下 IK 给的角度 —— 下一段要是换到 finger，slerp 的起点得是真的
      this._lastHandQ.copy(qIK);
      return;
    }
    const src = corrected ? this._qFix : qIK;
    // 换段时从上一帧的手部朝向插过来，否则换段那一帧腕子会"啪"地翻一下
    if (k < 1) this._qUse.slerpQuaternions(this._prevHandQ, src, k);
    else this._qUse.copy(src);
    sk.setWorldQuat(hi, this._qUse);
    sk.update();
    this._lastHandQ.copy(this._qUse);
  }

  apply(sk, inst, dt) {
    const p = this.p;
    // `inst.time` 由 RigInstance.update 统一累加（每个实例一份时钟）。
    // 这里**只读**：2026-11-17 这里曾经自己再 += dt 一次，和 instance 的累加叠成 2 倍速，
    // 吃面周期 3.6 s 实际只跑 1.8 s、呼吸/晃动频率也翻倍。
    const t = inst.time;
    const ph = (t * p.swayHz) % 1;
    const br = (t * p.breathHz) % 1;

    // ① 演哪个变体：没 sequence 就是 this.variant + 全局时间（逐帧与旧版一致）；
    //    有 sequence 就按 inst.time 取模定位到段，段内时间才是本段的"地钟"（换段即相位归零）。
    const seg = this._stepSequence(t, dt);
    const variant = seg ? seg.variant : this.variant;
    const vt = seg ? seg.t : t;
    const beat = this._beat(variant, vt);
    const k = seg ? smooth(this._blend) : 1;   // 换段插值权重（没序列时恒为 1）

    // ② 变体给头的三个附加角先算好，再按 k 从上一段插过来 —— 头不能比手先瞬移。
    let hdTurn = variant === 'gaze' ? beat.turn : p.headTurn;
    let hdPitch = beat.pitch;
    let hdRoll = beat.roll;
    let hdTwist = p.twist + beat.twist;
    if (seg) {
      hdTurn = lerp(this._prevHead.turn, hdTurn, k);
      hdPitch = lerp(this._prevHead.pitch, hdPitch, k);
      hdRoll = lerp(this._prevHead.roll, hdRoll, k);
      hdTwist = lerp(this._prevHead.twist, hdTwist, k);
    }

    // ③ 骨盆：退到凳心 + 降到凳面
    const hips = sk.bone('Hips');
    if (hips >= 0) {
      sk.p[hips].set(0.004 * Math.sin(2 * Math.PI * ph), p.hipBack, p.seatH);
    }
    // 骨盆极轻的左右晃（坐久了会换重心）
    sk.rotateWorld('Hips', Y, p.sway * Math.sin(2 * Math.PI * ph));
    sk.update();

    // ④ 躯干 / 头
    const breathe = p.breath * Math.sin(2 * Math.PI * br);
    sk.rotateWorld('Spine', X, p.lean);
    sk.rotateWorld('Spine', Z, hdTwist * 0.4);
    sk.rotateWorld('Chest', X, p.lean * 0.35 + breathe);
    sk.rotateWorld('Chest', Z, hdTwist * 0.6);
    sk.rotateWorld('Neck', X, p.headDown * 0.45 - p.lean * 0.5);
    sk.rotateWorld('Neck', Z, hdTurn * 0.45);
    sk.rotateWorld('Head', X, p.headDown * 0.55);
    sk.rotateWorld('Head', Z, hdTurn * 0.55);
    // 变体自己的仰俯 / 侧歪：放在基础角度**之后**、和旧版 eat 的 gulp 同一位置，
    // eat 的姿势才逐帧不变；换段的插值也走这一条，序列里排到 eat 也不会跳。
    if (hdPitch) {
      sk.rotateWorld('Neck', X, hdPitch);
      sk.rotateWorld('Head', X, hdPitch * 0.8);
    }
    if (hdRoll) {
      sk.rotateWorld('Neck', Y, hdRoll * 0.45);
      sk.rotateWorld('Head', Y, hdRoll * 0.55);
    }
    sk.update();

    // ⑤ 腿：IK 钉在脚底（脚掌压平，pitch=0）
    let over = 0;
    for (const side of ['L', 'R']) {
      const tt = side === 'L' ? this._tl : this._tr;
      const o = side === 'L' ? p.footOut : -p.footOut;
      tt.set(this._footX[side] + o, p.footY, p.ankleZ);
      over = Math.max(over, solveLeg(sk, side, tt, 0, p.reach, p.kneeOut));
    }

    // ⑥ 手臂（IK）
    let armOver = 0;
    const chest = sk.pos(sk.bone('Chest'), new THREE.Vector3());
    const head = sk.pos(sk.bone('Head'), new THREE.Vector3());
    const kneeL = sk.pos(sk.bone('LowerLeg.L'), new THREE.Vector3());
    sk.pos(hips, this._hipsV);

    // 两只手"没事干"时的位置：同一套公式，左右各算一次。
    // restThigh=0 时就是旧那条（右手那一路数值一个字没改，成人逐帧不变）；
    // restThigh=1 时换成"放在大腿上" —— 坐着的人手本来就该在那儿，
    // 原来悬在胸前那一档看着像"在捧一个看不见的碗"。
    const fingerL = this._fingerHand === this._handL;
    const restR = this._restOf(sk, this._handR, chest, this._rest);
    const restL = this._restOf(sk, this._handL, chest, this._restL);

    // 含住点只由头决定，和用哪只手无关 —— 先算一次，谁吃都能用。
    let hasHold = false;
    if (variant === 'finger' && this._headIdx >= 0 && this._headScale > 0) {
      const mouth = this._mouthOf(sk, head);
      // 腕从嘴沿"手指朝嘴的方向"退一个手掌长：指尖正好落回嘴上。
      // 方向里带 0.35 的"朝脸"分量，于是手腕落在嘴下方、脸前面，不会顶进下巴。
      this._hold.copy(mouth).addScaledVector(this._fingerDir(sk), -this._handSpan);
      hasHold = true;
    }

    // 右手目标：每个变体算一个"这一帧想把手放哪"
    const raw = this._raw;
    if (variant === 'eat') {
      raw.copy(chest)
        .addScaledVector(FWD, p.handFwd * (1 - 0.35 * beat.lift))
        .addScaledVector(RIGHT, p.handSide)
        .addScaledVector(UP, p.handUp + p.eatLift * beat.lift);
    } else if (variant === 'phone') {
      raw.copy(chest)
        .addScaledVector(FWD, p.handFwd)
        .addScaledVector(RIGHT, p.handSide)
        .addScaledVector(UP, p.handUp + 0.008 * beat.bob);
    } else if (hasHold && !fingerL) {
      raw.copy(restR).lerp(this._hold, beat.lift);
    } else {
      raw.copy(restR);   // 发呆 / 张望 / 这只手不吃手指 → 自然放置
    }

    // 换段时目标点从上一帧的位置淡过来（0.35 s），手臂才不会被 IK 瞬移到另一个姿势
    const tgt = this._tgt;
    if (seg) tgt.copy(this._prevHand).lerp(raw, k);
    else tgt.copy(raw);
    armOver = solveArm(sk, 'R', tgt, p.handBend);

    // 左手：
    //   eat        → 端碗（胸口偏下），右手从碗里挑面送到嘴 —— 两手都有事干，才像在吃
    //   finger(L)  → 和右手吃手同一套动作，只是换了只手
    //   leftRest   → 自然放置（与右手同一个目标，镜像）
    //   其它        → 旧的「搭在左膝上 / 自然下垂」（成人资产走这条，逐帧不变）
    const ltRaw = this._ltRaw;
    if (variant === 'eat') {
      ltRaw.copy(chest)
        .addScaledVector(FWD, p.bowlFwd)
        .addScaledVector(RIGHT, p.bowlSide)
        .addScaledVector(UP, p.bowlUp);
    } else if (hasHold && fingerL) {
      ltRaw.copy(restL).lerp(this._hold, beat.lift);
    } else if (p.leftRest > 0.5) {
      ltRaw.copy(restL);
    } else if (p.leftOnKnee > 0.5) {
      ltRaw.copy(kneeL)
        .addScaledVector(FWD, p.leftFwd)
        .addScaledVector(UP, p.leftUp);
    } else {
      const sh = sk.pos(sk.bone('UpperArm.L'), new THREE.Vector3());
      ltRaw.copy(sh).addScaledVector(UP, -0.55);
    }
    const lt = this._lt;
    if (seg) lt.copy(this._prevLeft).lerp(ltRaw, k);
    else lt.copy(ltRaw);
    armOver = Math.max(armOver, solveArm(sk, 'L', lt, 0));

    // ⑦ 肘部再折一个角（默认 0 = 纯 IK）。吃手那只手抬手时按 (1-lift) 淡出 —— 不淡出的话
    //    一折就把指尖从嘴上拽走（那只手的姿势是"指尖正好落在嘴上"解出来的）。
    const eb = p.elbowBend;
    if (eb) {
      const wR = (hasHold && !fingerL) ? 1 - beat.lift : 1;
      const wL = (hasHold && fingerL) ? 1 - beat.lift : 1;
      this._elbow(sk, 'R', eb * wR);
      this._elbow(sk, 'L', eb * wL);
    }

    // ⑧ 手掌朝向（只有吃手指那只手要修正，但换段时都要插一帧）
    const isFinger = variant === 'finger';
    this._aimHand(sk, this._fingerHand, isFinger, isFinger ? beat.lift : 0, k);

    // 存下这一帧**实际应用**的值：下一段换进来时要拿它们当插值起点
    this._lastHand.copy(tgt);
    this._lastLeft.copy(lt);
    this._lastHead.turn = hdTurn;
    this._lastHead.pitch = hdPitch;
    this._lastHead.roll = hdRoll;
    this._lastHead.twist = hdTwist;

    inst.reachOver = Math.max(over, armOver);
    inst.hipZ = p.seatH;
  }
}
