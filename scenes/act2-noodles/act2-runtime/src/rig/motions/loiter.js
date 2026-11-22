// 闲站：**双手插兜发呆 / 掏手机低头玩** 两种行为按 sequence 轮播。
//
// 为什么单独一个 motion，而不是给 stand.js 加两个 variant：
//   stand 是"阿姨擦柜台"——它整套参数（手的高度 1.05 m、肘弯、抹布弧）都绑在**柜台面**上，
//   而且她的右手上真的绑着一块抹布，"手闲着"也要搭在台沿。这里是"手插在自己卫衣的兜里"，
//   目标点是**身体表面上的一个位置**，跟着胸腔走；两者的参数语义都不一样，混在一个类里会互相污染。
//
// 三条约束（和 stand.js 同源，都是踩过的坑）：
//   1. **时间只读 `inst.time`**。instance.update 每帧累加一次，这里再 += dt 会变成 2 倍速。
//   2. **一切用 rotateWorld / 模型空间目标点**，不用 `sk.rotate(bone, 局部轴, ...)`：
//      局部轴会随骨骼朝向走，换一套骨架（骨头的 roll 变了）同一个角度就摆到别处去了。
//      这套动作因此对"同骨名、不同 roll"的新角色也能直接用 —— 卫衣小伙就是这种情况。
//   3. **脚钉在绑定姿势**：站着的人踝关节不动，只让腿去追上身的重心；不钉的话人会在原地滑步。
import * as THREE from 'three';
import { solveArm, solveLeg } from '../ik.js';

const X = new THREE.Vector3(1, 0, 0);        // 模型空间：观众右手边（= 角色的左边）
const Z = new THREE.Vector3(0, 0, 1);        // 上
const FWD = new THREE.Vector3(0, -1, 0);     // 模型空间正面（角色面朝 −y）
const UP = new THREE.Vector3(0, 0, 1);

const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const lerp = (a, b, t) => a + (b - a) * t;

export const LOITER_DEFAULTS = {
  // ── 站姿
  stanceOut: 0.0,     // 两脚再往外分（米，0 = 绑定姿势）
  reach: 0.985,       // 腿长使用比例
  kneeOut: 0,         // 膝盖外张 0..1（0 = 纯膝朝前）；站/走姿一般留 0
  lean: 3,            // 上身整体前倾（度）
  sway: 1.0,          // 重心左右摆（度）
  swayHz: 0.07,
  breath: 0.8,        // 呼吸起伏（度）
  breathHz: 0.22,

  // ── 头（低头为正）
  headDown: 6,        // 发呆时微微低头
  phoneDown: 30,      // 看手机时低头
  phoneTurn: 5,       // 看手机时头略偏（正 = 朝角色右边）
  phoneSway: 1.6,     // 看手机时头部极缓慢的小幅晃动（度）

  // ── 插兜：目标点是"胸腔 + 偏移"，跟着呼吸/前倾一起走
  //   fwd 是"往身体前方多少米"，up 是相对 chest 的高度（负数 = 往下），side 是两只手各自离中线多远。
  //   卫衣的袋鼠兜在肚脐上方一点：chest.z ≈ 1.18 m，兜中心 ≈ 0.90 m → up ≈ −0.28。
  pocketFwd: 0.145,
  pocketUp: -0.29,
  pocketSide: 0.055,
  pocketBend: 6,      // 透传给 solveArm 的额外肘弯（度）

  // ── 手机：左手拿出来，举在胸腹之间
  phoneFwd: 0.26,
  phoneUp: -0.09,
  phoneSide: 0.06,    // 正 = 往角色的左手边（+x）
  phoneBend: 26,

  // ── 序列：[[行为, 秒], ...]；行为 = 'pocket' | 'phone'
  sequence: [['pocket', 12], ['phone', 14]],
  sequenceBlend: 0.8,
};

export class LoiterMotion {
  constructor(params = {}) {
    this.p = { ...LOITER_DEFAULTS, ...params };
    this.name = 'loiter';
    this._seq = null;
    this._seqTotal = 0;
    this._segIndex = -1;
    this._blend = 1;
    this._seg = { index: 0, variant: 'pocket', t: 0 };
    this._prev = { turn: 0, pitch: this.p.headDown, twist: 0 };
    this._last = { turn: 0, pitch: this.p.headDown, twist: 0 };
    this._prevHand = new THREE.Vector3();
    this._prevLeft = new THREE.Vector3();
    this._lastHand = new THREE.Vector3();
    this._lastLeft = new THREE.Vector3();
    this._hand = new THREE.Vector3();
    this._left = new THREE.Vector3();
    // "想去的"和"最终用的"必须分开两个 Vector3（stand.js 2026-11-19 踩过：
    // lerp 两端是同一个对象时结果恒等于起点，手臂会永远停在 (0,0,0)）
    this._wantR = new THREE.Vector3();
    this._wantL = new THREE.Vector3();
    this._chest = new THREE.Vector3();
    this._ankle = { L: new THREE.Vector3(), R: new THREE.Vector3() };
    this._tl = new THREE.Vector3();
    this._tr = new THREE.Vector3();
    /** 0..1：手机在手上的可见度。带手机挂件的 NPC 读这个值来决定挂件透不透。
     *  从兜里掏出来 / 塞回去的时候它跟着 blend 走，挂件不会凭空出现。 */
    this.phoneW = 0;
    this.setSequence(this.p.sequence);
  }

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
    this._seg.variant = this._seq ? this._seq[0].variant : 'pocket';
    this._seg.t = 0;
  }

  enter(sk, inst) {
    inst.phase = 0;
    inst.travel = 0;
    inst.laps = 0;
    sk.update();
    // ⚠ 踝目标要的是**模型空间**的绝对位置，不是 `sk.restP[i]`。
    //   restP 是 rig.json 里的**父级相对**偏移（Foot.L 实测 (0,0,0.374)），
    //   直接当目标用会把髋到踝的距离压到 0.49 m（腿全长 0.78 m），人立刻蹲下去 ——
    //   2026-11-19 卫衣小伙第一版就是这么蹲着的。stand.js 同一个坑，已一并修。
    for (const side of ['L', 'R']) {
      const i = sk.bone('Foot.' + side);
      if (i >= 0) this._ankle[side].copy(sk.pos(i));
      else this._ankle[side].set(side === 'L' ? 0.105 : -0.105, 0, 0.083);
    }
    this._segIndex = -1;
    this._blend = 1;
    this.phoneW = 0;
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
    const t = inst.time;
    const seg = this._stepSequence(t, dt);
    const variant = seg ? seg.variant : 'pocket';
    const k = seg ? smooth(this._blend) : 1;

    const br = (t * p.breathHz) % 1;
    const ph = (t * p.swayHz) % 1;

    // ① 这一帧的头（低头为正 / 向右转为正）
    let turn = 0;
    let pitch = p.headDown;
    if (variant === 'phone') {
      pitch = p.phoneDown + p.phoneSway * Math.sin(2 * Math.PI * (t * 0.061));
      turn = p.phoneTurn;
    }
    if (seg) {
      pitch = lerp(this._prev.pitch, pitch, k);
      turn = lerp(this._prev.turn, turn, k);
    }
    this._last.pitch = pitch;
    this._last.turn = turn;

    // ② 躯干 / 头。绕 +X 正角 = 低头（模型空间 z 朝上、面朝 −y）
    const breathe = p.breath * Math.sin(2 * Math.PI * br);
    sk.rotateWorld('Hips', Z, p.sway * Math.sin(2 * Math.PI * ph));
    sk.rotateWorld('Spine', X, p.lean + (variant === 'phone' ? 2 : 0));
    sk.rotateWorld('Chest', X, p.lean * 0.30 + breathe);
    sk.rotateWorld('Neck', X, pitch * 0.40 - p.lean * 0.35);
    sk.rotateWorld('Neck', Z, -turn * 0.40);
    sk.rotateWorld('Head', X, pitch * 0.60);
    sk.rotateWorld('Head', Z, -turn * 0.60);
    sk.update();

    // ③ 腿：踝钉在绑定姿势的位置
    for (const side of ['L', 'R']) {
      const tt = side === 'L' ? this._tl : this._tr;
      tt.copy(this._ankle[side]);
      if (p.stanceOut) tt.x += side === 'L' ? -p.stanceOut : p.stanceOut;
      solveLeg(sk, side, tt, 0, p.reach, p.kneeOut);
    }

    // ④ 手：先算"这一帧想把手放哪"，再从上一次的姿势淡过来
    const chest = sk.pos(sk.bone('Chest'), this._chest);
    const wantR = this._wantR;
    const wantL = this._wantL;

    // 右手：两种状态下都插兜（看手机时只掏左手）
    wantR.copy(chest)
      .addScaledVector(FWD, p.pocketFwd)
      .addScaledVector(X, -p.pocketSide)
      .addScaledVector(UP, p.pocketUp);

    if (variant === 'phone') {
      // 左手：举到胸腹前方——屏幕高度、离身体 26 cm，低头正好看见
      wantL.copy(chest)
        .addScaledVector(FWD, p.phoneFwd)
        .addScaledVector(X, p.phoneSide)
        .addScaledVector(UP, p.phoneUp);
    } else {
      wantL.copy(chest)
        .addScaledVector(FWD, p.pocketFwd)
        .addScaledVector(X, p.pocketSide)
        .addScaledVector(UP, p.pocketUp);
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
    this.phoneW = variant === 'phone' ? k : 1 - k;
    if (this.phoneW < 1e-3) this.phoneW = 0;

    solveArm(sk, 'R', this._hand, p.pocketBend);
    solveArm(sk, 'L', this._left, variant === 'phone' ? p.phoneBend : p.pocketBend);
    sk.update();
  }

  /** 给调试 HUD 读的"现在在演哪一段"（和 sit / stand 同一个形状） */
  debugState() {
    const seg = this._seq ? this._seg : null;
    return {
      variant: seg ? seg.variant : 'pocket',
      segIndex: seg ? seg.index : -1,
      segT: seg ? seg.t : 0,
      segDur: seg && this._seq[seg.index] ? this._seq[seg.index].sec : 0,
      blend: this._blend,
      phoneW: this.phoneW,
    };
  }
}
