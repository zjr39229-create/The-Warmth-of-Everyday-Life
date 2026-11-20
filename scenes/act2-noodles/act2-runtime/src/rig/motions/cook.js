// 煮面阿姨：**煮面 → 放下勺子 → 等面熟发呆 → 环视看客人**，按 sequence 循环。
//
// 和 stir（老板）的关系：
//   stir 是"一直在锅里画圈"，一具动作演到底；
//   她这里要"煮一会儿 → 停手 → 发呆 → 抬头看人 → 再煮"，那是轮播（sequence）的活。
//   手臂/勺子的数学完全一样（aimLadle 在 motions/ladle.js，两边共用），
//   差别只在**右手的目标点**：煮的时候在锅上方画圈，等的时候收回到柜台沿。
//
// 三条设计约束（都是踩过才知道的）：
//   1. **时间只读 `inst.time`**。instance.update 每帧累加一次，这里再 += dt 会变成 2 倍速。
//      dt 只用来推进换段插值。
//   2. **"往右看"是负角**。模型空间正面是 −y、她的右手边是 −x（Hand.R 在负 x 那一侧），
//      绕 +Z 转正角会把正面从 −y 转向 +x = 她的**左**边。面板上只有一个正的"往右多少度"，
//      取负这件事在 rig/look.js 里统一做掉了。
//   3. **看的方向不许写死**。环视中心 = 玩家镜头相对她的方位，每帧现算（见 rig/look.js），
//      代码里没有任何世界绝对角度 —— 玩家绕到哪一侧，她就往哪一侧看。
//
// 勺子看不见是可以接受的（用户 2026-11-20 明确过）：她从手到勺碗只有 0.37 m，
// 手要抬到柜台台面（1.18 m）之上，勺碗就只能待在 0.98 附近、被柜台吃掉。
// 所以这里的重点是**手和身体的动要清楚**，不是勺子的形状。
import * as THREE from 'three';
import { solveArm } from '../ik.js';
import { ladleLocalOf, aimLadle } from './ladle.js';
import { SequenceRun, smoothstep } from './sequence.js';
import { cameraAngleTo, applyLookTorso, applyLookHead } from '../look.js';

const X = new THREE.Vector3(1, 0, 0);
const Z = new THREE.Vector3(0, 0, 1);
const FWD = new THREE.Vector3(0, -1, 0);     // 模型空间正面
const RIGHT = new THREE.Vector3(-1, 0, 0);   // 她的右手边（= −x）

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

export const COOK_DEFAULTS = {
  // ── 锅（模型空间：x 右 / y 后 / z 上；和 stir 同一套字段名，换动作不用重新记）
  // 锅心 0.98 = 台面（1.18）下 20 cm 的沉锅。**比老板的 0.78 高**：
  // 她的勺子只有 0.40 m，锅心压在 0.78 的话手就只能抬到 1.11 —— 整只手会滑到台面以下，
  // 画面上是一个"断在柜台沿上的手腕"。抬到 0.98，手腕 1.31，小臂和拳头都在台面之上。
  potX: -0.245,
  potY: -0.55,
  potZ: 0.98,
  radius: 0.090,       // 手画的圈半径（米）。老板那套 0.033 在 4 m 外只有 10 px，看不出在掽；0.09 = 18 cm 直径
  hz: 0.55,            // 每秒几圈
  handBack: 0.162,     // 手在锅心后面多远（越大勺越浅）
  handRise: 0.33,      // 手比锅心高多少 —— 0.98+0.33 = 1.31，刚好在台面之上
  handSide: 0.0,
  wristRoll: 0,
  wristTilt: 0,
  armReach: 0.985,
  // 勺子方向修正：勺碗 − 手骨（中立姿势的模型空间，交付方实测）
  ladleVec: [-0.054541, -0.310501, -0.18835],
  aimLadle: 1,
  tipR: 0.090,         // 勺尖在锅里画的圈半径
  tipPhase: Math.PI / 2,
  // ── 左手撑台（和 stir 一样）
  leftOnCounter: 1,
  leftX: 0.242,
  leftY: -0.32,
  leftZ: 1.075,
  // ── 身体
  lean: 13,            // 煮面时前倾。不只是“像不像”：前倾 13° 把肩膀往前送 7 cm，
                       // 手才有地方画大圈（胳膀总长只有 0.50 m，不前倾就只能画 3 cm）
  sway: 2.0,           // 随搅动左右摆（度）：肩膀/胸口跟着走，剪影上才看得出在用力
  bob: 1.2,            // 随搅动上下（度）
  headDown: 6,         // 看锅（前倾本身就会低头，这里只补一点）
  breathHz: 0.2,
  // ── 等面时右手歇在哪（相对胸腔的前/外侧 + **离地绝对高度**）
  // 用绝对高度是为了"手搭在柜台面上"这件事不被前倾/呼吸带跑（同 stand.js 的 wipeZ）。
  restFwd: 0.32,
  restSide: 0.16,      // 正 = 往她的右手边
  restZ: 1.22,         // 柜台台面 1.18 往上一点点
  // ── 环视（中心 = 镜头，见 rig/look.js）
  lookSweep: 18,       // 绕镜头方位左右各偏多少度（0 = 死盯着玩家）
  lookSweepSec: 3.4,   // 一个来回几秒
  lookYawMax: 82,      // 连偏转在内，头最多拧多少（防扭脖子）
  lookPitchMax: 12,
  lookEase: 0.6,       // 从"看锅"过渡到"看人"要几秒
  lookFallback: 46,    // 拿不到镜头时退回到"往右 46°"（不是主路径，只在没镜头的离线测试里用到）
  eyeHeight: 1.62,     // 她的眼睛离地多高（算俯仰用）
  // ── 序列：[[行为, 秒], ...] 循环；行为 = 'stir' | 'putDown' | 'wait' | 'look'
  sequence: [['stir', 9], ['putDown', 1.2], ['wait', 2], ['look', 4.4]],
  sequenceBlend: 0.7,
};

export class CookMotion {
  constructor(params = {}) {
    this.p = { ...COOK_DEFAULTS, ...params };
    this.name = 'cook';
    this._run = new SequenceRun('stir');
    this._stirT = 0;                  // 搅动的相位时钟（只在 stir 段推进）
    this._w = 0;                      // "正在煮"的权重 0..1（连续缓动，不跟着段跳）
    this._lookW = 0;                  // "正在看人"的权重 0..1
    this._hand = new THREE.Vector3();
    this._stirTarget = new THREE.Vector3();
    this._restTarget = new THREE.Vector3();
    this._leftTarget = new THREE.Vector3();
    this._chest = new THREE.Vector3();
    this._ladle = new THREE.Vector3();
    this._ladleLocal = null;
    this._handIdx = -1;
    // 调试/调参台读数
    this.camYaw = null;
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.setSequence(this.p.sequence);
  }

  /** 重建轮播表（调参台拖"每段几秒"时实时调用）。 */
  setSequence(seq) {
    this._run.setSequence(seq);
    return this;
  }

  enter(sk, inst) {
    inst.phase = 0;
    inst.travel = 0;
    inst.laps = 0;
    this._stirT = 0;
    this._w = 0;
    this._lookW = 0;
    this._ladleLocal = ladleLocalOf(sk, this.p.ladleVec);
    this._handIdx = sk.bone('Hand.R');
    if (!this._ladleLocal) console.warn('[cook] 没有 Hand.R，勺子朝向不做修正');
    // 第一帧就按"正在煮"摆好，避免开场从 A-pose 滑进来
    this._w = this.p.sequence && this.p.sequence[0] && this.p.sequence[0][0] === 'stir' ? 1 : 0;
    sk.update();
  }

  /** 空 anim 时间：相位只在真正煮的时候走，停下来时不空转。 */
  apply(sk, inst, dt) {
    const p = this.p;
    const t = inst.time;                     // 只读（见头注释 ①）
    const seg = this._run.step(t, dt, p.sequenceBlend);
    const variant = seg ? seg.variant : 'stir';
    const stirring = variant === 'stir';

    // 两个"权重"都走连续缓动：段切了也不会在那一帧跳一下。
    // （比"记住上一帧的手在哪再 lerp"简单得多，而且序列顺序改了也不用改代码。）
    const kw = dt > 0 ? Math.min(1, dt / 0.45) : 0;
    this._w += ((stirring ? 1 : 0) - this._w) * kw;
    const looking = variant === 'look';
    const kl = dt > 0 ? Math.min(1, dt / Math.max(0.05, p.lookEase)) : 0;
    this._lookW += ((looking ? 1 : 0) - this._lookW) * kl;
    const w = this._w;
    const lw = this._lookW;

    if (stirring && dt > 0) this._stirT += dt;
    const wc = 2 * Math.PI * p.hz * this._stirT;

    // ① 上身：煮的时候前倾 + 随搅动起伏；停手就直起来一点
    const sway = p.sway * w;
    const bob = p.bob * w;
    const lean = p.lean * (0.45 + 0.55 * w);
    sk.rotateWorld('Spine', X, lean + bob * 0.4 * Math.sin(wc));
    sk.rotateWorld('Spine', Z, sway * 0.5 * Math.sin(wc));
    sk.rotateWorld('Chest', X, lean * 0.30 + bob * 0.3 * Math.cos(wc));
    sk.rotateWorld('Chest', Z, sway * 0.5 * Math.sin(wc));
    sk.update();

    // ② 环视的目标角先算出来：躯干那一段要**在手臂 IK 之前**拧，
    //    否则手会跟着胸腔一起甩出去，搭在柜台上的手会在台面上滑一段。
    let yawRight = 0;
    let pitchDown = p.headDown * (1 - lw) + p.headDown * 0.35 * lw;
    if (lw > 0.001) {
      const cam = cameraAngleTo(inst, inst.eye, p.eyeHeight);
      this.camYaw = cam ? cam.yawRight : null;
      // 环视中心 = 镜头相对她的方位（每帧现算，没有任何世界绝对方向）。
      // 中心先夹到 ±(上限−幅度)：这样"左右各偏 ±sweep"永远有地方摆，不会被上限削平。
      // （直接夹中心再夹总和的话，玩家一偏到 68° 以上，sweep 就一半都被吃掉，
      //   画面上她只是"扭到极限然后抖一下"，根本不像环视。）
      const room = Math.max(0, p.lookYawMax - p.lookSweep);
      const center = cam
        ? clamp(cam.yawRight, -room, room)
        : p.lookFallback;
      // 绕中心左右偏 ±lookSweep；用 sin 所以从 0 出发、"先往右"再回来
      const sweep = p.lookSweep * Math.sin(2 * Math.PI * (seg ? seg.t : 0) / Math.max(0.4, p.lookSweepSec));
      yawRight = clamp(center + sweep, -p.lookYawMax, p.lookYawMax) * lw;
      const pitch = cam ? clamp(-cam.pitchUp, -p.lookPitchMax, p.lookPitchMax) : 0;
      pitchDown = lerp(pitchDown, pitch, lw);
    }
    this.lookYaw = yawRight;
    this.lookPitch = pitchDown;
    applyLookTorso(sk, yawRight);
    sk.update();

    // ③ 右手目标：锅上方画圈 ↔ 柜台沿歇手，按 w 连续插值
    const stir = this._stirTarget.set(
      p.potX + p.handSide + p.radius * Math.cos(wc),
      p.potY + p.handBack + p.radius * Math.sin(wc),
      p.potZ + p.handRise);
    const chest = sk.pos(sk.bone('Chest'), this._chest);
    const rest = this._restTarget.copy(chest)
      .addScaledVector(FWD, p.restFwd)
      .addScaledVector(RIGHT, p.restSide);
    rest.z = p.restZ;
    this._hand.lerpVectors(rest, stir, w);
    const over = solveArm(sk, 'R', this._hand, 0);
    this._reachOver = over;            // >0 = 手臂够不着（IK 被夹短），调参台会标红
    // 报**真正落下去的手**的高度（目标点可能因为够不着而没达到）
    this._handZ = sk.pos(sk.bone('Hand.R')).z;
    sk.update();

    // ④ 勺子朝向：煮的时候钉在锅心，放下的时候渐渐松开（手才不会瞬间拧一下）
    if (p.aimLadle > 0.5 && this._ladleLocal && this._handIdx >= 0 && w > 0.001) {
      this._ladle.set(
        p.potX + p.tipR * Math.cos(wc + p.tipPhase),
        p.potY + p.tipR * Math.sin(wc + p.tipPhase),
        p.potZ);
      aimLadle(sk, this._handIdx, this._ladleLocal, this._ladle, w);
      sk.update();
    }

    // ⑤ 左手撑台面（整条动作里都按着，等面的时候也不收回来）
    //    leftX / leftY / leftZ 是**模型空间绝对坐标**（和 stir.js 同一套含义，不是相对胸腔）
    if (p.leftOnCounter > 0.5) {
      this._leftTarget.set(p.leftX, p.leftY, p.leftZ);
      solveArm(sk, 'L', this._leftTarget, 0);
      sk.update();
    }

    // ⑥ 脖子和头（在手臂 IK 之后：这时手已经钉在柜台上了，转头不会把手带走）
    applyLookHead(sk, yawRight, pitchDown);
    sk.update();

    // ⑦ 给上层/调试读的状态（stir 也写过这两个字段，别让它变成 undefined）
    inst.reachOver = Math.max(0, over);
    inst.lookUp = lw;
    inst.cookStirW = w;
  }

  /** 调参台状态行 / HUD 用 */
  debugState() {
    const s = this._run.state();
    return {
      ...s,
      stirW: +this._w.toFixed(3),
      lookW: +this._lookW.toFixed(3),
      camYaw: this.camYaw,
      handZ: +(this._handZ ?? this._hand.z).toFixed(3),
      handY: +this._hand.y.toFixed(3),
      reachOver: +(this._reachOver || 0).toFixed(3),
      lookYaw: +this.lookYaw.toFixed(1),
      lookPitch: +this.lookPitch.toFixed(1),
    };
  }
}
