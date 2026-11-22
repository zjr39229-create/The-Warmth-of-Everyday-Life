// 第二幕 · 手持物理相机（**纯数学**：不 import three、不碰 DOM，Node 里可直接单测）
//
// ── 为什么要有这一层 ─────────────────────────────────────────────────────────
// 第一幕的相机手感（`../act1-phone/act1-scene/src/player.js`）成熟在四件事上：
//   1) **竖直身体弹簧**：落脚/落地/上台阶都变成"身体被砸了一下"，相机只是挂在身体上的
//      手持相机，被动滞后（PHYS.bodyK=25、bodyC=13.5 → ωn=5.0、ζ=1.35，重摆、≈1.3 s 收敛）；
//   2) **两段阻尼臂**：肩→肘→手两段二阶弹簧 + 惯性力，起停有"甩"和"拖"；
//   3) **转身滚转**：roll ∝ 偏航角速度，带两级低通 + 变化率硬上限（正常游玩单帧 ≤0.3°，防"生硬"）；
//   4) **手持噪声 + 数字防抖**：smoothNoise 多层正弦当手持抖动，4.5 Hz 一阶低通只留高频残差。
//
// 第二幕是**坐着/前倾**的静态场景（没有步态、没有碰撞、没有 WASD），它的"重"不来自走路，
// 而来自：低头吃面（lean 0→1）、呼吸（story 呼吸曲线）、以及**事件冲量**
// （吃面到位 / 快门 / 白闪 / 标题出现 / 坐下）。所以本模块把第一幕那套机械照搬过来，
// 但去掉了步态与碰撞，把驱动源换成 `lean / leanRate / breathing / impulse`。
//
// ── 接口 ────────────────────────────────────────────────────────────────────
//   import { HandheldCamera, PARAMS, IMPULSES } from './scene/camera-physics.js';
//   const cam = new HandheldCamera();               // 可选：new HandheldCamera({ ...覆盖 })
//   cam.update(dt, {
//     eyeTarget: {x, y, z},   // **必须**：本帧"理想眼位"（= main.js 的 postureEye(A).lerp(B, lean)）
//     yaw, pitch,             // 可选：本帧 view.yaw / view.pitch（用来推 yawRate / 一致性判定）
//     yawRate,                // 可选：偏航角速度（rad/s，优先于 yaw 差分）；转身滚转用它
//     lean,                   // 0..1：前倾量（吃面/看碗）
//     leanRate,               // 可选：前倾速率（1/s）；不给就用 lean 差分
//     breathing,              // 0..1：呼吸强度（0 = 屏息/相机页，1 = 正常）；可省略
//     impulse: [...],         // 可选：本帧事件冲量（见 IMPULSES）；**读完会被清空**（调用方复用数组）
//     boot: true,             // 可选：false = 还没入位（原样透传，不做物理）
//     enabled: true,          // 可选：false = 整体旁路（相机页/出图时钉死机位）
//     frozen: false,          // 可选：true = 冻结手持噪声与冲量（画面定住但不跳）
//   });
//   const o = cam.update(...);   // 返回**复用对象**（零分配）：
//   o.eye          {x,y,z}  最终眼位（**绝对世界坐标**，直接写 view.eye）
//   o.roll         rad      滚转偏移（+ = 与 yaw 同向的逆时针；渲染层需消费，见集成说明）
//   o.pitchOffset  rad      俯仰附加量（+ = 抬头；调用方 view.pitch += o.pitchOffset）
//   o.yawOffset    rad      偏航附加量（+ = 与 view.yaw 同号）
//   o.bobOffset    {x,y,z}  呼吸/前倾造成的低频体动（诊断 + 已含在 eye 里）
//   o.shakeOffset  {x,y,z}  手持噪声（诊断 + 已含在 eye 里）
//   o.bodyOffset   m        竖直身体弹簧当前偏移（诊断）
//   o.armLag       m        两段臂滞后量（诊断）
//   o.valid        bool     本帧是否走了物理（false = 旁路透传）
//
// 另有 `cam.reset()`（重新入位，避免第一帧从 0 弹到目标）、`cam.follow(target)`（硬贴位）、
// `cam.snapshot()`（QA 只读读数，字段同输出，可 JSON 化）、`cam.applyTo(view)`（可选便利方法：
// 把 eye/pitch/yaw 写回一个 three View——有 .set 用 .set，否则直接写 x/y/z）。
//
// ── 与第一幕的对应关系（改参数前先看这张表）──────────────────────────────────
//   PHYS.bodyK/bodyC        → PARAMS.body.k/zeta（ωn、ζ 语义不变：k = ωn²，c = 2ζωn）
//   PHYS.arm1K/arm1C/...    → PARAMS.arm1 / arm2（肩→肘→手，阻尼比略降：坐着时手臂更松）
//   TURN.rollGain/rollMax   → PARAMS.roll.gain / roll.max
//   TURN.rollRateMax        → PARAMS.roll.rateMax（保留 17°/s：单帧 ≤0.28°）
//   PHYS.stabHz/residual    → PARAMS.stab.hz / rotResidual / posResidual
//   smoothNoise             → 同款多层正弦（本文件自带一份，避免第二幕 import 第一幕）
//
// ── 不变量（改代码时别破坏）─────────────────────────────────────────────────
//   · **零分配热路径**：输出对象、状态向量全部在构造时建好，update 里不 new（冲量事件由调用方建）。
//   · **无外部依赖**：不 import three，向量一律 {x,y,z} 鸭子类型，所以 Node 里能跑。
//   · **确定性**：同一段 dt 序列 + 同一输入序列 → 逐位相同的输出（没有 Math.random、没有墙钟）。
//   · **旁路即恒等**：enabled/boot 为 false 时 eye === eyeTarget（copy），偏移全 0，不残留。
//   · 积分一律限幅：`dt` 先 clamp 到 PARAMS.dt.max（默认 0.05）再进物理，掉帧不会炸弹簧。

const PI2 = Math.PI * 2;

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function clamp01(v) { return clamp(v, 0, 1); }
function finite(v, fallback = 0) { return Number.isFinite(v) ? v : fallback; }
function num(v, fallback = 0) { return Number.isFinite(v) ? v : fallback; }

/** 多层正弦"手持噪声"（与第一幕 `player.js` 的 smoothNoise 同式；输出 ≈[-1,1]）。 */
export function smoothNoise(t, seed = 0) {
  return (
    Math.sin(t * 0.73 + seed) * 0.5 +
    Math.sin(t * 1.31 + seed * 2.1 + 1.7) * 0.3 +
    Math.sin(t * 2.07 + seed * 0.7 + 4.2) * 0.14 +
    Math.sin(t * 4.31 + seed * 1.3 + 0.6) * 0.06
  );
}

/**
 * **全部可调参数的唯一入口**。外部可以直接改这个对象（`PARAMS.body.omega = 4.2`），
 * 也可以 `new HandheldCamera({ body: { omega: 4.2 } })` 传一次性的深覆盖（推荐：不污染全局）。
 *
 * 默认值为什么这么定（第二幕 = 坐在小桌前、低头吃面、手机在右手边）：
 *   · body：ωn=5.0 / ζ=1.35 **照抄第一幕**。重摆、过阻尼、1.3 s 收敛；吃一口 4.9 s，
 *     身体起伏必须在 1.3 s 内安静下来，否则第二口和第一口的"重量"会叠在一起。
 *   · arm：第一幕 arm1 ωn≈9.5 / arm2 ωn=6.0。坐着时肩膀几乎不动、手臂更松 → 段 1 降到 ωn≈8.0、
 *     段 2 降到 ωn≈5.2，滞后上限 0.10 m 保留（超过就"手断了"）。
 *   · roll：gain 0.0038 / max 1.0° **照抄**第一幕（R3 实测值）。第二幕转身只在聆听拉近/拉回时发生，
 *     角速度比第一幕低一个量级，所以这个 gain 基本只会在冲量时被看到——但它必须存在，
 *     否则"转头"读起来像摄像机云台而不是人。
 *   · stab：4.5 Hz、旋转残差 8% **照抄**。位置残差 0.80 —— 坐着时位置**不要**过度平滑，
 *     平移本来就小且慢（前倾 0.3 m / 0.6 s），平滑过头会变成"画面漂"。
 *   · breath：5.5 s 一个呼吸、吸气快呼气慢（不对称），竖直 4 mm、俯仰 0.09°。
 *     第一幕是 6 mm；坐着时胸腔起伏更小，4 mm 在 1280×720 下约 3 px，刚好"感觉到但不注意"。
 *   · noise：比第一幕（0.0034/0.0028 m）再小 ~45%。坐着没有走路传导上来的抖动，
 *     幅度大了会读成"手在抖"；随 lean 放大（前倾时手臂更不稳）——这就是"重"的来源之一。
 *   · impulse：见下方 IMPULSES 注释（数值单位 = 速度冲量，不是位移）。
 */
export const PARAMS = {
  // 积分
  dt: { max: 0.05, sub: 1 / 120 },        // 单帧上限 / 身体弹簧子步（第一幕同款 120 Hz 子步）

  // 竖直身体弹簧：k = ωn²，c = 2ζωn
  body: { omega: 5.0, zeta: 1.35, maxOffset: 0.12 },

  // 两段阻尼臂（肩→肘→手）：k = ωn²，c = 2ζωn
  arm1: { omega: 8.0, zeta: 1.10 },
  arm2: { omega: 5.2, zeta: 1.15 },
  arm: {
    inertia: 0.18,        // 惯性力系数（身体加速度 → 手臂反向偏摆；第一幕同值）
    accelRate: 18,        // 身体加速度一阶跟随（1/s）；越小越"软"
    maxLag: 0.10,         // 手相对肩最大滞后（m）
    shoulderCarry: 0.40,  // 肩部直接带走多少滞后（剩下才是手的量）
    maxStep: 1 / 240,     // 手臂子步（高频弹簧必须小子步，否则 60 Hz 下会自激）
  },

  // 旋转
  rot: { omega: 5.3, zeta: 1.70, max: 0.035 },   // 冲量转角的二阶弹簧（过阻尼，不晃）
  roll: {
    gain: 0.0038,         // roll = -yawRate × gain（第一幕 R3 实测值）
    max: 0.018,           // ≈1.0°
    turnSmooth: 5.0,      // 转身滚转低通（1/s）
    smooth: 7.0,          // 总滚转收敛（1/s）
    rateMax: 17 * Math.PI / 180,   // 滚转变化率硬上限（rad/s）：单帧 ≤0.28°，防"生硬"
    leanRateRoll: 0.004,  // 前倾速率 → 侧倾（rad per (1/s)）；身体往前压时肩膀带一点歪
  },

  // 前倾/呼吸的低频体动
  lean: { pitch: 0.010, roll: 0.004 },   // lean=1 时：略低头 0.57°、略侧倾 0.23°
  breath: { hz: 1 / 5.5, y: 0.004, x: 0.0026, pitch: 0.0016, inhale: 1.35, exhale: 0.85 },

  // 手持噪声（米 / 弧度），随 lean 与 breathing 调制
  noise: {
    x: 0.0019, y: 0.0016, pitch: 0.00075, yaw: 0.00055, roll: 0.00040,
    leanGain: 0.60,       // amp × (1 + lean × leanGain)：前倾时手更不稳
    breathGain: 0.25,     // amp × (1 + breathing × breathGain)：呼吸重时更明显
    seed: { x: 7.1, y: 8.3, pitch: 3.7, yaw: 5.2, roll: 9.4 },
  },

  // 数字防抖（一阶低通）：只削高频，慢摆 1:1 保留
  stab: { hz: 4.5, rotResidual: 0.08, posResidual: 0.80 },
};

/**
 * 事件冲量表：**单位是"速度冲量"**（m/s 或 rad/s），不是位移。
 * 实际峰值 ≈ 冲量 / ωn（过阻尼再小一点），所以 0.30 rad/s 的 pitch 冲量 ≈ 0.05 rad → 被 rot.max 夹住。
 *   body    ：竖直身体弹簧速度冲量（负 = 下沉；吃面时是"低头压下去"）
 *   pitch   ：俯仰角速度冲量（+ = 抬头；负数 = 低头）
 *   yaw     ：偏航角速度冲量
 *   roll    ：滚转角速度冲量
 *   lateral ：手臂横向速度冲量（m/s，方向取 ev.dir，缺省 +x）
 *
 * 挂点来自事件契约（详见 CAMERA-SKIP-INTEGRATION.md 的"冲量挂点"表）：
 *   eat      吃面到位 `eat:arrive`（低头压到碗边）
 *   eatDone  一口吃完回正 `eat:free`（回弹那一下）
 *   shot     快门 `act2-shot`
 *   whiteout 白闪 `act2-whiteout`
 *   title    标题/转场出现（`act2-camera-exit` 或标题 overlay）
 *   sit      入场结束/坐下（`act2-entry-done`）
 */
export const IMPULSES = {
  eat: { body: -0.16, pitch: -0.30, roll: 0.05, lateral: 0.02 },
  eatDone: { body: 0.10, pitch: 0.16, roll: -0.03 },
  shot: { body: -0.07, pitch: 0.22, roll: 0.04 },
  whiteout: { body: 0.09, pitch: -0.12, roll: 0.06 },
  title: { body: -0.12, pitch: 0.26, roll: 0.0 },
  sit: { body: -0.20, pitch: -0.10, roll: 0.03 },
  generic: { body: -0.10, pitch: 0.12, roll: 0.03, lateral: 0.01 },
};

/** 深合并覆盖（只认普通对象；数组/函数直接替换）。不改全局 PARAMS。 */
export function createParams(overrides) {
  const base = JSON.parse(JSON.stringify(PARAMS));
  if (!overrides || typeof overrides !== 'object') return base;
  for (const k of Object.keys(overrides)) {
    const v = overrides[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object') {
      Object.assign(base[k], v);
    } else {
      base[k] = v;
    }
  }
  return base;
}

/** {x,y,z} 清零（内部状态向量复用；避免每次 update 分配） */
function v3(x = 0, y = 0, z = 0) { return { x, y, z }; }
function copyV(out, src) {
  out.x = num(src && src.x);
  out.y = num(src && src.y);
  out.z = num(src && src.z);
  return out;
}

/** 两段臂单步：弹簧朝 target 拉，target 自身速度参与阻尼，身体加速度给反向惯性力。 */
function stepArm(arm, target, accel, inertia, k, c, dt) {
  const inv = 1 / (1 + c * dt);
  arm.vx = (arm.vx + (k * (target.x - arm.x) + c * target.vx - inertia * accel.x) * dt) * inv;
  arm.vy = (arm.vy + (k * (target.y - arm.y) + c * target.vy - inertia * accel.y) * dt) * inv;
  arm.vz = (arm.vz + (k * (target.z - arm.z) + c * target.vz - inertia * accel.z) * dt) * inv;
  arm.x += arm.vx * dt;
  arm.y += arm.vy * dt;
  arm.z += arm.vz * dt;
}

export class HandheldCamera {
  /** @param {object} [overrides] 参数深覆盖（见 createParams；不传 = 用 PARAMS 默认值快照） */
  constructor(overrides) {
    this.params = createParams(overrides);
    this.time = 0;
    this.breathPhase = 0;
    this._booted = false;

    // 竖直身体弹簧（m / m·s⁻¹）
    this.bodyOffset = 0;
    this.bodyVel = 0;

    // 冲量转角二阶弹簧（rad / rad·s⁻¹）
    this.impRot = { pitch: 0, yaw: 0, roll: 0, vpitch: 0, vyaw: 0, vroll: 0 };

    // 两段臂（肩→肘→手）与本帧肩部目标
    this.shoulder = v3();
    this.arm1 = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
    this.arm2 = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
    this._armImp = v3();

    // 目标速度 / 加速度（一阶跟随，给手臂惯性力用）
    this._prevTarget = v3();
    this._targetVel = v3();
    this._prevTargetVel = v3();
    this._bodyAcc = v3();
    this._prevLean = 0;
    this._leanVel = 0;
    this._prevYaw = null;
    this._yawRate = 0;

    // 旋转输出状态
    this.turnRoll = 0;
    this.roll = 0;
    this._prevOutRoll = 0;

    // 数字防抖状态
    this.stab = { pitch: 0, yaw: 0, roll: 0, px: 0, py: 0, pz: 0 };

    // 输出（复用，零分配）
    this.out = {
      eye: v3(),
      roll: 0,
      pitchOffset: 0,
      yawOffset: 0,
      bobOffset: v3(),
      shakeOffset: v3(),
      bodyOffset: 0,
      armLag: 0,
      valid: false,
    };
  }

  /** 重新入位：清空所有状态，下一次 update 直接贴到目标（入场/重进第二幕时调）。 */
  reset() {
    this.time = 0;
    this.breathPhase = 0;
    this._booted = false;
    this.bodyOffset = 0;
    this.bodyVel = 0;
    this.impRot = { pitch: 0, yaw: 0, roll: 0, vpitch: 0, vyaw: 0, vroll: 0 };
    this.shoulder.x = this.shoulder.y = this.shoulder.z = 0;
    this.arm1 = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
    this.arm2 = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
    this._armImp = v3();
    this._prevTarget = v3();
    this._targetVel = v3();
    this._prevTargetVel = v3();
    this._bodyAcc = v3();
    this._prevLean = 0;
    this._leanVel = 0;
    this._prevYaw = null;
    this._yawRate = 0;
    this.turnRoll = 0;
    this.roll = 0;
    this._prevOutRoll = 0;
    this.stab = { pitch: 0, yaw: 0, roll: 0, px: 0, py: 0, pz: 0 };
    this.out.valid = false;
    return this;
  }

  /** 硬贴位：把相机状态直接放到 eyeTarget（不产生过渡）。 */
  follow(eyeTarget) {
    copyV(this._prevTarget, eyeTarget);
    this.shoulder.x = num(eyeTarget && eyeTarget.x);
    this.shoulder.y = num(eyeTarget && eyeTarget.y);
    this.shoulder.z = num(eyeTarget && eyeTarget.z);
    this.arm1.x = this.arm2.x = this.shoulder.x;
    this.arm1.y = this.arm2.y = this.shoulder.y;
    this.arm1.z = this.arm2.z = this.shoulder.z;
    this.arm1.vx = this.arm1.vy = this.arm1.vz = 0;
    this.arm2.vx = this.arm2.vy = this.arm2.vz = 0;
    this._targetVel = v3();
    this._prevTargetVel = v3();
    this._bodyAcc = v3();
    this.bodyOffset = 0;
    this.bodyVel = 0;
    this.stab.px = this.shoulder.x;
    this.stab.py = this.shoulder.y;
    this.stab.pz = this.shoulder.z;
    this._booted = true;
    return this;
  }

  /**
   * 推进一帧（详见文件头接口说明）。
   * @param {number} dt 帧间隔（秒）
   * @param {object} input 见文件头
   * @returns 复用对象 `this.out`
   */
  update(dt, input = {}) {
    const p = this.params;
    const o = this.out;
    const dRaw = Math.max(0, finite(dt));
    const d = Math.min(p.dt.max, dRaw);
    const target = input.eyeTarget;

    // ---- 旁路：未入位 / 明确关掉 → 原样透传，偏移归零 ----
    const enabled = input.enabled !== false && input.boot !== false;
    if (!enabled || !target) {
      // 旁路时也把冲量队列清掉：否则相机页/出图期间攒下的事件会在恢复第一帧一起炸出来
      if (Array.isArray(input.impulse)) input.impulse.length = 0;
      copyV(o.eye, target);
      o.roll = 0; o.pitchOffset = 0; o.yawOffset = 0;
      o.bobOffset.x = o.bobOffset.y = o.bobOffset.z = 0;
      o.shakeOffset.x = o.shakeOffset.y = o.shakeOffset.z = 0;
      o.bodyOffset = 0; o.armLag = 0; o.valid = false;
      this._booted = false;      // 再开时重新入位，不从旧状态弹过去
      return o;
    }

    // ---- 首次入位：所有状态贴到输入，不进过渡 ----
    if (!this._booted || this._prevYaw === null) {
      this.follow(target);
      this._prevYaw = num(input.yaw, this._prevYaw ?? 0);
      this._prevLean = clamp01(finite(input.lean));
      this.stab.pitch = 0; this.stab.yaw = 0; this.stab.roll = 0;
      this.turnRoll = 0; this.roll = 0; this._prevOutRoll = 0;
    }

    this.time += d;
    const lean = clamp01(finite(input.lean));
    const breathing = clamp01(finite(input.breathing, 1));
    const frozen = input.frozen === true;

    // 本帧冲量（读完清空；调用方可以复用同一个数组）
    const list = input.impulse;
    if (Array.isArray(list)) {
      for (let i = 0; i < list.length; i++) this._applyImpulse(list[i]);
      list.length = 0;
    }
    if (frozen) {
      // 冻结：冲量不生效（画面定住），但保留已积累的弹簧状态继续收敛
      this._armImp.x = this._armImp.y = this._armImp.z = 0;
      this.impRot.vpitch = this.impRot.vyaw = this.impRot.vroll = 0;
      this.bodyVel = 0;
    }

    // ---- ① 目标速度 / 加速度（一阶跟随 + 二阶差分），给手臂惯性力 ----
    if (d > 1e-6) {
      this._targetVel.x = (num(target.x) - this._prevTarget.x) / d;
      this._targetVel.y = (num(target.y) - this._prevTarget.y) / d;
      this._targetVel.z = (num(target.z) - this._prevTarget.z) / d;
      const blend = 1 - Math.exp(-p.arm.accelRate * d);
      this._bodyAcc.x += ((this._targetVel.x - this._prevTargetVel.x) / d - this._bodyAcc.x) * blend;
      this._bodyAcc.y += ((this._targetVel.y - this._prevTargetVel.y) / d - this._bodyAcc.y) * blend;
      this._bodyAcc.z += ((this._targetVel.z - this._prevTargetVel.z) / d - this._bodyAcc.z) * blend;
    }
    this._prevTargetVel.x = this._targetVel.x;
    this._prevTargetVel.y = this._targetVel.y;
    this._prevTargetVel.z = this._targetVel.z;

    // ---- ② 前倾速率（供侧倾用）：给了就用，没给就差分 ----
    const leanRateIn = input.leanRate;
    if (Number.isFinite(leanRateIn)) {
      this._leanVel = leanRateIn;
    } else if (d > 1e-6) {
      this._leanVel = (lean - this._prevLean) / d;
    } else {
      this._leanVel = 0;
    }
    this._prevLean = lean;

    // ---- ③ 竖直身体弹簧（120 Hz 子步，稳定且与帧率无关）----
    const bodyK = p.body.omega * p.body.omega;
    const bodyC = 2 * p.body.zeta * p.body.omega;
    let rem = d;
    const sub = p.dt.sub;
    if (d > 0) {
      while (rem > 1e-9) {
        const h = Math.min(sub, rem);
        this.bodyVel += (-bodyK * this.bodyOffset - bodyC * this.bodyVel) * h;
        this.bodyOffset += this.bodyVel * h;
        rem -= h;
      }
      this.bodyOffset = clamp(this.bodyOffset, -p.body.maxOffset, 0.02);
      // 过冲兜底：贴到边界时把速度也清掉，避免"卡在墙上"
      if (Math.abs(this.bodyOffset) >= p.body.maxOffset - 1e-6 && this.bodyOffset * this.bodyVel > 0) {
        this.bodyVel = 0;
      }
    }

    // ---- ④ 冲量转角二阶弹簧（过阻尼：给一下、回正、不晃）----
    const rotK = p.rot.omega * p.rot.omega;
    const rotC = 2 * p.rot.zeta * p.rot.omega;
    if (d > 0) {
      const n = Math.max(1, Math.ceil(d / sub));
      const h = d / n;
      for (let i = 0; i < n; i++) {
        this.impRot.vpitch += (-rotK * this.impRot.pitch - rotC * this.impRot.vpitch) * h;
        this.impRot.vyaw += (-rotK * this.impRot.yaw - rotC * this.impRot.vyaw) * h;
        this.impRot.vroll += (-rotK * this.impRot.roll - rotC * this.impRot.vroll) * h;
        this.impRot.pitch += this.impRot.vpitch * h;
        this.impRot.yaw += this.impRot.vyaw * h;
        this.impRot.roll += this.impRot.vroll * h;
      }
      this.impRot.pitch = clamp(this.impRot.pitch, -p.rot.max, p.rot.max);
      this.impRot.yaw = clamp(this.impRot.yaw, -p.rot.max, p.rot.max);
      this.impRot.roll = clamp(this.impRot.roll, -p.rot.max, p.rot.max);
    }

    // ---- ⑤ 呼吸（非对称：吸气快、呼气慢；breathing=0 时不推进相位）----
    const br = p.breath;
    let breathY = 0, breathX = 0, breathPitch = 0;
    if (breathing > 1e-3) {
      const inhaling = Math.sin(this.breathPhase) > 0;
      this.breathPhase += d * PI2 * br.hz * (inhaling ? br.inhale : br.exhale) * breathing;
      breathY = (0.5 - 0.5 * Math.cos(this.breathPhase)) * br.y * breathing;
      breathX = Math.sin(this.breathPhase * 0.63 + 1.1) * br.x * breathing;
      breathPitch = Math.sin(this.breathPhase) * br.pitch * breathing;
    }

    // ---- ⑥ 手持噪声（smoothNoise；随 lean/breathing 调制；frozen 时关闭）----
    let nX = 0, nY = 0, nPitch = 0, nYaw = 0, nRoll = 0;
    if (!frozen) {
      const nz = p.noise;
      const amp = (1 + lean * nz.leanGain) * (1 + breathing * nz.breathGain);
      const t = this.time;
      nX = smoothNoise(t * 0.37, nz.seed.x) * nz.x * amp;
      nY = smoothNoise(t * 0.29, nz.seed.y) * nz.y * amp;
      nPitch = smoothNoise(t * 0.41, nz.seed.pitch) * nz.pitch * amp;
      nYaw = smoothNoise(t * 0.34, nz.seed.yaw) * nz.yaw * amp;
      nRoll = smoothNoise(t * 0.31, nz.seed.roll) * nz.roll * amp;
    }

    // ---- ⑦ 两段阻尼臂：肩（= 目标 + 低频体动）→ 肘 → 手 ----
    const tx = num(target.x), ty = num(target.y), tz = num(target.z);
    const shoulderX = tx + breathX + nX;
    const shoulderY = ty + this.bodyOffset + breathY + nY;
    const shoulderZ = tz;
    const shoulder = this.shoulder;
    shoulder.vx = (shoulderX - shoulder.x) / Math.max(d, 1e-6);
    shoulder.vy = (shoulderY - shoulder.y) / Math.max(d, 1e-6);
    shoulder.vz = (shoulderZ - shoulder.z) / Math.max(d, 1e-6);
    if (d > 0) {
      const k1 = p.arm1.omega * p.arm1.omega;
      const c1 = 2 * p.arm1.zeta * p.arm1.omega;
      const k2 = p.arm2.omega * p.arm2.omega;
      const c2 = 2 * p.arm2.zeta * p.arm2.omega;
      // 冲量先加在肘/手上（第一幕同款：段 1 吃一半、段 2 吃全部）
      this.arm1.vx += this._armImp.x * 0.5; this.arm1.vz += this._armImp.z * 0.5;
      this.arm2.vx += this._armImp.x; this.arm2.vz += this._armImp.z;
      this._armImp.x = 0; this._armImp.z = 0;
      const steps = Math.max(1, Math.ceil(d / p.arm.maxStep));
      const h = d / steps;
      for (let i = 0; i < steps; i++) {
        shoulder.x += shoulder.vx * h;
        shoulder.y += shoulder.vy * h;
        shoulder.z += shoulder.vz * h;
        stepArm(this.arm1, shoulder, this._bodyAcc, p.arm.inertia, k1, c1, h);
        stepArm(this.arm2, this.arm1, this._bodyAcc, p.arm.inertia, k2, c2, h);
      }
      // 肩最后落回解析目标（避免浮点累积漂移）
      shoulder.x = shoulderX; shoulder.y = shoulderY; shoulder.z = shoulderZ;
    }
    const lagX = this.arm2.x - shoulderX;
    const lagY = this.arm2.y - shoulderY;
    const lagZ = this.arm2.z - shoulderZ;
    // 滞后限幅：超过 maxLag 就按比例缩（第一幕 shoulderCarry 同款）
    const lagLen = Math.hypot(lagX, lagY, lagZ);
    const lagScale = (1 - p.arm.shoulderCarry) / Math.hypot(1, lagLen / p.arm.maxLag);
    const lx = lagX * lagScale, ly = lagY * lagScale, lz = lagZ * lagScale;

    // ---- ⑧ 位置合成（raw = 目标 + 低频体动 + 手滞后 + 噪声）----
    // 噪声已经加在 shoulder 上了（和第一幕一致：噪声是"手抖"，跟着肩走），所以这里只补手滞后。
    const rawX = shoulderX + lx;
    const rawY = shoulderY + ly;
    const rawZ = shoulderZ + lz;

    // ---- ⑨ 朝向合成 ----
    // 转身滚转：优先用显式 yawRate；否则从 yaw 差分（无 yaw 时 0）
    let yawRate = 0;
    if (Number.isFinite(input.yawRate)) {
      yawRate = input.yawRate;
    } else if (Number.isFinite(input.yaw) && d > 1e-6) {
      let dy = input.yaw - this._prevYaw;
      while (dy > Math.PI) dy -= PI2;
      while (dy < -Math.PI) dy += PI2;
      yawRate = dy / d;
    }
    this._prevYaw = Number.isFinite(input.yaw) ? input.yaw : this._prevYaw;
    this._yawRate = yawRate;
    const rollTarget = clamp(-yawRate * p.roll.gain, -p.roll.max, p.roll.max);
    this.turnRoll += (rollTarget - this.turnRoll) * (1 - Math.exp(-p.roll.turnSmooth * d));
    const leanRateRoll = clamp(-this._leanVel * p.roll.leanRateRoll, -0.006, 0.006);
    const leanPitch = -lean * p.lean.pitch;
    const leanRoll = -lean * p.lean.roll;

    const rawPitch = this.impRot.pitch + leanPitch + breathPitch + nPitch;
    const rawYaw = this.impRot.yaw + nYaw;
    let rawRoll = this.turnRoll + this.impRot.roll + leanRoll + leanRateRoll + nRoll;
    // 滚转变化率硬上限（第一幕 rollRateMax 同款：防任何冲量/事件在单帧把 roll 台阶式甩出）
    const rollStepMax = p.roll.rateMax * d;
    rawRoll = clamp(rawRoll, this._prevOutRoll - rollStepMax, this._prevOutRoll + rollStepMax);

    // ---- ⑩ 数字防抖：一阶低通 + 高频残差（慢摆 1:1，快抖只留 residual）----
    const kR = 1 - Math.exp(-PI2 * p.stab.hz * d);
    const kP = 1 - Math.exp(-PI2 * p.stab.hz * 0.6 * d);
    this.stab.pitch += (rawPitch - this.stab.pitch) * kR;
    this.stab.yaw += (rawYaw - this.stab.yaw) * kR;
    this.stab.roll += (rawRoll - this.stab.roll) * kR;
    this.stab.px += (rawX - this.stab.px) * kP;
    this.stab.py += (rawY - this.stab.py) * kP;
    this.stab.pz += (rawZ - this.stab.pz) * kP;

    const outPitch = this.stab.pitch + p.stab.rotResidual * (rawPitch - this.stab.pitch);
    const outYaw = this.stab.yaw + p.stab.rotResidual * (rawYaw - this.stab.yaw);
    const outRoll = this.stab.roll + p.stab.rotResidual * (rawRoll - this.stab.roll);
    const outX = this.stab.px + p.stab.posResidual * (rawX - this.stab.px);
    const outY = this.stab.py + p.stab.posResidual * (rawY - this.stab.py);
    const outZ = this.stab.pz + p.stab.posResidual * (rawZ - this.stab.pz);

    // ---- ⑪ 写输出（复用对象；冲量转角本身不进最终 roll 的"永久"状态）----
    o.eye.x = outX; o.eye.y = outY; o.eye.z = outZ;
    o.roll = outRoll;
    o.pitchOffset = outPitch;
    o.yawOffset = outYaw;
    o.bobOffset.x = breathX;
    o.bobOffset.y = breathY + this.bodyOffset;
    o.bobOffset.z = 0;
    o.shakeOffset.x = nX;
    o.shakeOffset.y = nY;
    o.shakeOffset.z = 0;
    o.bodyOffset = this.bodyOffset;
    o.armLag = Math.hypot(lx, ly, lz);
    o.valid = true;

    this._prevOutRoll = outRoll;
    this._prevTarget.x = tx; this._prevTarget.y = ty; this._prevTarget.z = tz;
    return o;
  }

  /** 冲量事件 → 内部状态（速度冲量）。事件对象由调用方建，本方法不分配。 */
  _applyImpulse(ev) {
    if (!ev || typeof ev !== 'object') return;
    const kind = typeof ev.kind === 'string' ? ev.kind : 'generic';
    const table = IMPULSES[kind] || IMPULSES.generic;
    const a = clamp01(finite(ev.amount, 1));
    if (a <= 0) return;
    this.bodyVel += (table.body || 0) * a;
    this.impRot.vpitch += (table.pitch || 0) * a;
    this.impRot.vyaw += (table.yaw || 0) * a;
    this.impRot.vroll += (table.roll || 0) * a;
    const lat = (table.lateral || 0) * a;
    if (lat !== 0) {
      const dir = ev.dir && typeof ev.dir === 'object' ? ev.dir : null;
      const dx = dir ? finite(dir.x) : 1;
      const dz = dir ? finite(dir.z) : 0;
      const len = Math.hypot(dx, dz) || 1;
      this._armImp.x += (dx / len) * lat;
      this._armImp.z += (dz / len) * lat;
    }
  }

  /** QA 只读读数（可 JSON 化；不写任何状态）。 */
  snapshot() {
    const o = this.out;
    const r = (v, n = 4) => Number(Number(v).toFixed(n));
    return {
      valid: o.valid,
      time: r(this.time, 2),
      eye: { x: r(o.eye.x, 5), y: r(o.eye.y, 5), z: r(o.eye.z, 5) },
      roll: r(o.roll, 4),
      pitchOffset: r(o.pitchOffset, 4),
      yawOffset: r(o.yawOffset, 4),
      bodyOffset: r(o.bodyOffset, 5),
      armLag: r(o.armLag, 5),
      bobY: r(o.bobOffset.y, 5),
      shakeX: r(o.shakeOffset.x, 5),
      shakeY: r(o.shakeOffset.y, 5),
      yawRate: r(this._yawRate, 3),
    };
  }

  /** 便利方法：把本帧结果写回一个 View（three 的 Vector3 有 .set；裸对象直接写字段）。 */
  applyTo(view) {
    const o = this.out;
    if (!view || !o.valid) return false;
    const e = view.eye;
    if (e) {
      if (typeof e.set === 'function') e.set(o.eye.x, o.eye.y, o.eye.z);
      else { e.x = o.eye.x; e.y = o.eye.y; e.z = o.eye.z; }
    }
    if (Number.isFinite(view.pitch)) view.pitch += o.pitchOffset;
    if (Number.isFinite(view.yaw)) view.yaw += o.yawOffset;
    if ('roll' in view || view.roll === undefined || view.roll !== null) {
      // View 目前没有 roll 字段：这里只补一个数值字段（渲染层消费见集成说明），不覆盖已有值
      view.roll = o.roll;
    }
    return true;
  }
}

export default HandheldCamera;
