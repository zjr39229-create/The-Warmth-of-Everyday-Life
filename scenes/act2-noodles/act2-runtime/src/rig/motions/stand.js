// 站姿：**擦柜台 / 站着发呆 / 转头看客人** 三种行为按 sequence 轮播。
//
// 为什么单独一个 motion 而不是给 stir 改参数：
//   stir 是"手在锅里画圈"，手腕朝向要保证**锅铲**跟着手走（ladleVec / aimLadle），
//   而这里是"手在柜台面上抹"，没有工具；而且它还要在"手停下来发呆"和"转头看客人"
//   两种完全不同的姿态之间切换 —— 那是 sequence 的活，不是几个滑条能表达的。
//
// 三条设计约束（都是踩过才知道的）：
//   1. **时间只读 `inst.time`**。instance.update 每帧累加一次，这里再 += dt 会变成 2 倍速
//      （sit.js 2026-11-17 栽过一次）。dt 只用来推进"换段插值"。
//   2. **头朝右是负角**。模型空间里正面是 −Y、她的右手边是 −X（Hand.R 就在 −x 那一侧），
//      绕 +Z 转正角会把正面从 −Y 转向 +X = 她的**左**边。所以参数写"向右多少度"，
//      内部统一取负 —— 面板上就只有一个正的刻度，不会有人填反。
//   3. **脚不动**。站着的人踝关节钉在绑定姿势的位置，只让腿去追上身的重心；
//      不钉的话，躯干一前倾、脚就被 IK 拖走，人会在原地滑步。
import * as THREE from 'three';
import { solveArm, solveLeg } from '../ik.js';

const X = new THREE.Vector3(1, 0, 0);
const Z = new THREE.Vector3(0, 0, 1);
const FWD = new THREE.Vector3(0, -1, 0);     // 模型空间正面
const RIGHT = new THREE.Vector3(-1, 0, 0);   // 她的右手边（= −x）
const UP = new THREE.Vector3(0, 0, 1);

const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const lerp = (a, b, t) => a + (b - a) * t;

export const STAND_DEFAULTS = {
  // ── 站姿
  stanceOut: 0.0,     // 两脚再往外分开多少（米，0 = 就用绑定姿势）
  reach: 0.985,       // 腿长使用比例（和 sit 同一个含义）
  lean: 4,            // 上身整体前倾（度）
  sway: 1.2,          // 重心左右摆（度，低频）
  swayHz: 0.07,
  breath: 0.9,        // 呼吸起伏（度）
  breathHz: 0.22,

  // ── 头（未特别说明的角度都是"低头为正"）
  headDown: 7,        // 平时低头看柜台
  lookTurn: 46,       // 看客人时**向右**转多少度（正数 = 向右）
  lookDown: -3,       // 看客人时略微抬眼（负数 = 抬头）
  lookTwist: 6,       // 看客人时上身顺带拧一点，不然只有头在动
  wipeHeadTurn: 8,    // 擦柜台时头跟着手小幅摆

  // ── 右手（抹布）：在柜台面上来回抹
  // 高度用**离地米数**而不是"相对胸口偏移"：柜台面是个固定高度，写 1.05 就是 1.05 m，
  // 前倾/呼吸都不会把它带跑；相对胸口的话每次调姿势都得重算一遍。
  // 注意 side 的符号：RIGHT 本身已经是 (−1,0,0)（她的右边在 −x），所以
  // side 用**正数**才是往她的右边偏；填负数会让右手横到身体另一侧去。
  wipeFwd: 0.26,      // 手在胸前多远（米，沿正面）
  wipeSide: 0.15,     // 抹布弧心在她右边多远（米，正 = 她的右手边）
  wipeZ: 1.05,        // **手离地多高**（米）—— 柜台面高度，抹的时候小臂才是平的
  wipeHalf: 0.14,     // 左右抹的半个行程（米）
  wipeHz: 0.16,       // 每秒几个来回
  handBend: 0,        // 透传给 solveArm 的额外肘弯

  // ── 左手：撑在柜台上（和 stir 的 leftOnCounter 同一个意思）
  leftOnCounter: 1,
  leftFwd: 0.30,
  leftSide: -0.16,    // 负 = 往她的左边（身体中线另一侧）
  leftZ: 1.02,        // 左手离地多高（米）

  // ── 两只手"闲着"时放哪（发呆 / 看客人都用这组）
  // 默认**搭在柜台沿**而不是垂下来：抹布 100% 绑在 Hand.R 上，手一垂它就吊在膝盖高度，
  // 10 mm 采样下只有 ~790 个点，远看就是"凭空多出一小撮蓝灰色的点"。
  // 手放在柜台上，布就搭在台面上 —— 位置、遮挡都有了，不会读成 bug。
  // 想要原来那种垂手站立，把 idleOnCounter 关掉即可（面板上有开关）。
  idleOnCounter: 1,
  restFwd: 0.08,
  restSide: 0.10,     // 各自再往外一点，垂在身侧
  restUp: -0.42,

  // ── 序列：[[行为, 秒], ...] 循环；行为 = 'wipe' | 'idle' | 'look'
  sequence: [['wipe', 9], ['idle', 5], ['look', 5]],
  sequenceBlend: 0.55,   // 换段时的插值时长（秒）
};

export class StandMotion {
  constructor(params = {}) {
    this.p = { ...STAND_DEFAULTS, ...params };
    this.name = 'stand';
    this._seq = null;
    this._seqTotal = 0;
    this._segIndex = -1;
    this._blend = 1;
    this._seg = { index: 0, variant: 'idle', t: 0 };
    this._prev = { turn: 0, pitch: this.p.headDown, twist: 0 };
    this._last = { turn: 0, pitch: this.p.headDown, twist: 0 };
    this._prevHand = new THREE.Vector3();
    this._prevLeft = new THREE.Vector3();
    this._lastHand = new THREE.Vector3();
    this._lastLeft = new THREE.Vector3();
    this._hand = new THREE.Vector3();
    this._left = new THREE.Vector3();
    // 本帧"想去的位置"和"最终用的位置"必须分开两个向量：
    // 混用一个的话 `hand.copy(prev).lerp(hand, k)` 里 lerp 的两端是同一个对象，
    // 结果恒等于 prev —— 手臂会永远停在 (0,0,0)，人看上去像一直垂着手。
    this._wantR = new THREE.Vector3();
    this._wantL = new THREE.Vector3();
    this._chest = new THREE.Vector3();
    this._ankle = { L: new THREE.Vector3(), R: new THREE.Vector3() };
    this._tl = new THREE.Vector3();
    this._tr = new THREE.Vector3();
    this.setSequence(this.p.sequence);
  }

  /** 重建轮播表（调参台拖动"每段几秒"时实时调用；不重建的话要重启页面才生效）。
   *  重建会把换段状态归零（_segIndex=-1），下一帧直接从新表的第 0 段起演。 */
  setSequence(seq) {
    const list = (Array.isArray(seq) ? seq : [])
      .filter((s) => Array.isArray(s) && s[0] && Number(s[1]) > 0)
      .map(([variant, sec]) => ({ variant, sec: +sec }));
    let acc = 0;
    this._seq = list.length
      ? list.map((o) => {
        const e = { variant: o.variant, sec: o.sec, start: acc, end: acc + o.sec };
        acc += o.sec;
        return e;
      })
      : null;
    this._seqTotal = acc;
    this._segIndex = -1;
    this._blend = 1;
    this._seg.index = 0;
    this._seg.variant = this._seq ? this._seq[0].variant : 'idle';
    this._seg.t = 0;
  }

  enter(sk, inst) {
    inst.phase = 0;
    inst.travel = 0;
    inst.laps = 0;
    sk.update();
    // ⚠ 同 loiter.js：要**模型空间**的踝位置，不能拿 restP（父级相对偏移）当目标，
    //   否则髋到踝只剩 0.49 m，人会一直半蹲着（阿姨站在柜台后，腿被挡住才一直没被发现）。
    for (const side of ['L', 'R']) {
      const i = sk.bone('Foot.' + side);
      if (i >= 0) this._ankle[side].copy(sk.pos(i));
      else this._ankle[side].set(side === 'L' ? 0.105 : -0.105, 0, 0.10);
    }
    this._segIndex = -1;
    this._blend = 1;
    this._prev.turn = 0; this._prev.pitch = this.p.headDown; this._prev.twist = 0;
    this._last.turn = 0; this._last.pitch = this.p.headDown; this._last.twist = 0;
  }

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
      if (this._segIndex >= 0) {
        // 换段：以上一帧**已经应用**的姿势为起点，头和手都淡过去，不瞬移
        this._prevHand.copy(this._lastHand);
        this._prevLeft.copy(this._lastLeft);
        this._prev.turn = this._last.turn;
        this._prev.pitch = this._last.pitch;
        this._prev.twist = this._last.twist;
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

  apply(sk, inst, dt) {
    const p = this.p;
    const t = inst.time;                 // 只读（见头注释 ①）
    const seg = this._stepSequence(t, dt);
    const variant = seg ? seg.variant : 'idle';
    const k = seg ? smooth(this._blend) : 1;

    const br = (t * p.breathHz) % 1;
    const ph = (t * p.swayHz) % 1;

    // ① 这一帧的三头角（低头为正 / 向右转为正 / 拧腰为正）
    let turn = 0;
    let pitch = p.headDown;
    let twist = 0;
    if (variant === 'look') {
      turn = p.lookTurn;
      pitch = p.lookDown;
      twist = p.lookTwist;
    } else if (variant === 'wipe') {
      turn = p.wipeHeadTurn * Math.sin((t * p.wipeHz) * 2 * Math.PI);
      pitch = p.headDown;
    }
    if (seg) {
      turn = lerp(this._prev.turn, turn, k);
      pitch = lerp(this._prev.pitch, pitch, k);
      twist = lerp(this._prev.twist, twist, k);
    }
    this._last.turn = turn;
    this._last.pitch = pitch;
    this._last.twist = twist;

    // ② 躯干 / 头。负号 = 朝她的右手边（见头注释 ②）
    const breathe = p.breath * Math.sin(2 * Math.PI * br);
    sk.rotateWorld('Hips', Z, p.sway * Math.sin(2 * Math.PI * ph));
    sk.rotateWorld('Spine', X, p.lean);
    sk.rotateWorld('Spine', Z, -twist * 0.35);
    sk.rotateWorld('Chest', X, p.lean * 0.30 + breathe);
    sk.rotateWorld('Chest', Z, -twist * 0.65);
    sk.rotateWorld('Neck', X, pitch * 0.45 - p.lean * 0.40);
    sk.rotateWorld('Neck', Z, -turn * 0.45);
    sk.rotateWorld('Head', X, pitch * 0.55);
    sk.rotateWorld('Head', Z, -turn * 0.55);
    sk.update();

    // ③ 腿：踝钉在绑定姿势的位置（站立平移由 instance.travel 负责，和这里无关）
    for (const side of ['L', 'R']) {
      const tt = side === 'L' ? this._tl : this._tr;
      tt.copy(this._ankle[side]);
      if (p.stanceOut) tt.addScaledVector(RIGHT, side === 'L' ? -p.stanceOut : p.stanceOut);
      solveLeg(sk, side, tt, 0, p.reach);
    }

    // ④ 手：先算"这一帧想把手放哪"（_wantR / _wantL），再从这里淡到最终目标
    const chest = sk.pos(sk.bone('Chest'), this._chest);
    const wantR = this._wantR;
    const wantL = this._wantL;

    if (variant === 'wipe') {
      const a = (t * p.wipeHz) * 2 * Math.PI;
      const s = Math.sin(a);
      wantR.copy(chest)
        .addScaledVector(FWD, p.wipeFwd)
        .addScaledVector(RIGHT, p.wipeSide + p.wipeHalf * s);
      wantR.z = p.wipeZ + 0.008 * Math.cos(a);            // 抹的时候有一点点起伏
      if (p.leftOnCounter) {
        wantL.copy(chest).addScaledVector(FWD, p.leftFwd).addScaledVector(RIGHT, p.leftSide);
        wantL.z = p.leftZ;
      } else {
        wantL.copy(chest).addScaledVector(FWD, p.restFwd)
          .addScaledVector(RIGHT, -p.restSide).addScaledVector(UP, p.restUp);
      }
    } else if (p.idleOnCounter) {
      // idle / look：手搭在柜台沿（比抹的时候低 1 cm，像随手按着）
      wantR.copy(chest).addScaledVector(FWD, p.wipeFwd).addScaledVector(RIGHT, p.wipeSide);
      wantR.z = p.wipeZ - 0.01;
      wantL.copy(chest).addScaledVector(FWD, p.leftFwd).addScaledVector(RIGHT, p.leftSide);
      wantL.z = p.leftZ;
    } else {
      // 原来那种：两只手都垂在身侧
      wantR.copy(chest).addScaledVector(FWD, p.restFwd)
        .addScaledVector(RIGHT, p.restSide).addScaledVector(UP, p.restUp);
      wantL.copy(chest).addScaledVector(FWD, p.restFwd)
        .addScaledVector(RIGHT, -p.restSide).addScaledVector(UP, p.restUp);
    }
    if (seg) {
      this._hand.lerpVectors(this._prevHand, wantR, k);
      this._left.lerpVectors(this._prevLeft, wantL, k);
    } else {
      this._hand.copy(wantR);
      this._left.copy(wantL);
    }
    this._lastHand.copy(this._hand);
    this._lastLeft.copy(this._left);
    solveArm(sk, 'R', this._hand, p.handBend);
    solveArm(sk, 'L', this._left, 0);
    sk.update();
  }

  /** 给调试 HUD 读的"现在在演哪一段"（和 sit 的 debugState 同一个形状） */
  debugState() {
    const seg = this._seq ? this._seg : null;
    return {
      variant: seg ? seg.variant : 'idle',
      segIndex: seg ? seg.index : -1,
      segT: seg ? seg.t : 0,
      segDur: seg ? this._seq[seg.index].sec : 0,
      blend: this._blend,
    };
  }
}
