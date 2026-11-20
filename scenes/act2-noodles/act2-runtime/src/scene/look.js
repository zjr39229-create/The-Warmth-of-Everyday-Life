// 视角控制器：把「输入目标」和「相机实际朝向」分开。
//
// S1 结构 → S2 平滑 → S3 静止晃动。
//   · 平滑：临界阻尼（Unity SmoothDamp 同款），双信号自适应（输入速度 / 剩余角度），dt clamp。
//   · 晃动：呼吸 + 双层 value-noise 漂移 + 手部微颤，全部乘一个淡入淡出权重。
//     用噪声而不是纯正弦：单频正弦会看出"机器摇摆"。
//   · 门控：由 main.js 每帧传 { sway } —— 吃面 / 凝视 / 相机页 / 入场 / 出图时关。
//
// 为什么必须分开：`view.pitch` 每帧被主循环覆盖、`view.yaw` 又被 director 的
// aim/dolly 与四个调试参数直接写。不先立中间层，平滑没法只作用于鼠标。
//
// ── 越界阻尼（2026-11-20 第二版）─────────────────────────────────────────
// 立体关系：软边界（comfort*）是"阻力从哪开始"，`a`（edgeA*）是多陡，
// 指数同时作用在**灵敏度**（推不动）与**平滑时间常数**（跟得慢、有质量）上，
// 数学在 scene/look-edge.js（纯函数、可单测）。
//
// 两条不可动摇的约定（导演口径：不要硬边界）：
//   1. **只夹目标、永不夹输出。** 夹输出（`view.yaw = base ± range`）会留下
//      "反向拖半个屏幕画面才动"的橡皮筋死区 —— 第一版的 yaw 就是这么坏掉的。
//   2. **没有"到点就停"。** ±90° 那里只有渐近压缩（barrierFactor），
//      输入→0、位置永远在动，且它在正常交互里根本碰不到。
import {
  DEG, RAD, wrapDeg, edgeT, sensMul, inertiaAdd, barrierAdvance, barrierGap,
  excessSigned, excessWindow, sagStep, slewToward,
} from './look-edge.js';

/** 临界阻尼弹簧。返回 [新位置, 新速度]。smoothTime 越小越快。 */
function smoothDamp(cur, target, vel, smoothTime, dt) {
  const omega = 2 / Math.max(smoothTime, 1e-4);
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = cur - target;
  const temp = (vel + omega * change) * dt;
  let newVel = (vel - omega * temp) * exp;
  let out = target + (change + temp) * exp;
  if ((target - cur) * (out - target) > 0) {   // 数值防过冲
    out = target;
    newVel = 0;
  }
  return [out, newVel];
}

function hash1(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}
/** 1D value noise（smoothstep 插值），输出 [0,1]。 */
function noise1(x) {
  const i = Math.floor(x), f = x - i;
  const u = f * f * (3 - 2 * f);
  return hash1(i) * (1 - u) + hash1(i + 1) * u;
}

export class LookController {
  /**
   * @param {{yaw:number, pitch:number}} view  相机模型（View 实例）
   * @param {object} cfg  CONFIG.look（每帧被情节层改，本类每帧重新读）
   * @param {number} yaw0   初始朝向（弧度）—— 也是左右软边界的圆心
   * @param {number} pitch0 初始俯仰（弧度）
   */
  constructor(view, cfg, yaw0, pitch0) {
    this.view = view;
    this.cfg = cfg;
    this._yaw0 = yaw0;
    this.yawTarget = yaw0;
    this.pitchTarget = this._guardPitch(pitch0);
    this.yaw = this.yawTarget;
    this.pitch = this.pitchTarget;
    this.velYaw = 0;
    this.velPitch = 0;
    this.smoothTime = cfg.smoothTime ?? 0;   // 0 = 无平滑（S1 等价模式）
    this._stEff = this.smoothTime;           // 带限速的有效时间常数（惯性旋钮的输出）
    this._inAng = 0;                         // 本帧累积输入角（弧度）
    this._sagHold = false;                   // 脚本镜头期间抑制回漂（同第一幕的 lookOverride 门禁）
    this._outPitch = 0;                      // 本帧是否在"往外推"：+1 抬头 / −1 低头 / 0 否
    this._outYaw = 0;                        // 同上（左右）
    // sway 状态
    this.swayTime = 0;       // 独立时钟（按帧累加；pause 时 update 不调用 → 自然停）
    this.swayWeight = 0;     // 0..1 淡入淡出
    this.swayYaw = 0;        // 当前叠加量（弧度）
    this.swayPitch = 0;
    this.idleTime = 0;       // 静止累计（秒）
    this.sync();
  }

  // ---------------------------------------------------------------- 参数读取
  // 全部带兜底：任何一个字段没配都不该炸，也不该悄悄换成另一套手感。
  // 数据表（story-data.js）写 CONFIG.look，本类每帧重新读 —— 拖滑条下一帧生效。

  /** 抬头软边界（弧度）。没配 = 不设（Infinity）。 */
  _softUp() { return Number.isFinite(this.cfg.pitchComfort) ? this.cfg.pitchComfort : Infinity; }
  /** 低头软边界（弧度）。没配 → 兼容旧字段 pitchEdgeDown → 否则不设。 */
  _softDown() {
    const v = this.cfg.pitchDownComfort ?? this.cfg.pitchEdgeDown;
    return Number.isFinite(v) ? v : -Infinity;
  }
  /** 左右软边界（弧度，窗口半宽）。没配 = 不设。 */
  _softYaw() { return Number.isFinite(this.cfg.yawComfort) ? Math.abs(this.cfg.yawComfort) : Infinity; }
  /** 左右软边界的圆心。情节层会写 CONFIG.look.yawBase（进入第二幕时的朝向）。 */
  _yawBase() { return Number.isFinite(this.cfg.yawBase) ? this.cfg.yawBase : this._yaw0; }

  /** a（1/°）：分轴优先，其次兼容旧的单一 edgeK，再次 0 = 关。 */
  _aUp() { return this.cfg.edgeAUp ?? this.cfg.edgeK ?? 0; }
  _aDown() { return this.cfg.edgeADown ?? this.cfg.edgeK ?? 0; }
  _aYaw() { return this.cfg.edgeAYaw ?? this.cfg.edgeK ?? 0; }
  _wSens() { return this.cfg.edgeWSens ?? 1; }
  _dSmooth() { return this.cfg.edgeDSmooth ?? 0; }
  _smoothCap() { return this.cfg.edgeSmoothCap ?? 0.35; }
  _stSlew() { return this.cfg.edgeStSlew ?? 2.0; }

  /**
   * ±90° 的数学兜底：**只夹脚本给定的角度**（bearingTo 正上方会返回恰好 ±90°）。
   * 鼠标路径不依赖它 —— 那里是 barrierFactor 渐近压缩，永远到不了这条线。
   */
  _guardPitch(p) {
    const g = (this.cfg.edgeGuardDeg ?? 89.5) * RAD;
    return Math.max(-g, Math.min(g, p));
  }

  /** 当前俯仰的越界量：{ dir, deg }，dir 是被越界的那一侧（+1 上 / −1 下）。 */
  _pitchExcess(p) {
    const up = excessSigned(p, this._softUp(), +1);
    if (up > 0) return { dir: +1, deg: up };
    const dn = excessSigned(p, this._softDown(), -1);
    if (dn > 0) return { dir: -1, deg: dn };
    return { dir: 0, deg: 0 };
  }

  /** 当前朝向的越界量：{ dir, deg }，dir 是偏离基准的方向（±1）。 */
  _yawExcess(y) {
    const soft = this._softYaw();
    if (!Number.isFinite(soft)) return { dir: 0, deg: 0 };
    const d = wrapDeg((y - this._yawBase()) * DEG);
    const deg = excessWindow(d * RAD, soft * DEG);
    return deg > 0 ? { dir: Math.sign(d) || 1, deg } : { dir: 0, deg: 0 };
  }

  // ---------------------------------------------------------------- 输入
  /**
   * 鼠标增量（像素）→ 目标角。fovScale = view.fov / CONFIG.fov（FOV 收窄时同步放慢）。
   *
   * 越界阻尼在这里的形态：**只衰减"往边界外推"的那一半**。
   *   往外推 → 增量 × `(1 − wSens·(1−t))`，越界越深推得越慢；
   *   往回拉 → 永远 ×1（全速），否则"回来也费劲"，那就不叫阻尼叫卡死。
   */
  look(dx, dy, fovScale = 1) {
    const k = (this.cfg.sens ?? 0.0022) * fovScale;
    const yawIn = dx * k;
    const pitchIn = -dy * k;

    // —— 俯仰（上 / 下各自的软边界与 a） ——
    let dp = pitchIn;
    const exP = this._pitchExcess(this.pitchTarget);
    if (exP.deg > 0 && Math.sign(pitchIn) === exP.dir) {
      const t = edgeT(exP.deg, exP.dir > 0 ? this._aUp() : this._aDown());
      dp *= sensMul(t, this._wSens());
      this._outPitch = exP.dir;
    }

    // —— 左右（同一套模型，只是用 |相对基准朝向| 的窗口） ——
    let dyaw = yawIn;
    const exY = this._yawExcess(this.yawTarget);
    if (exY.deg > 0 && Math.sign(yawIn) === exY.dir) {
      const t = edgeT(exY.deg, this._aYaw());
      dyaw *= sensMul(t, this._wSens());
      this._outYaw = exY.dir;
    }

    this.yawTarget += dyaw;
    // ±90° 兜底：位置渐近映射（不是乘法系数 —— 大甩一帧就能跳过窗口的那点余量）
    this.pitchTarget = barrierAdvance(
      this.pitchTarget, dp, this.cfg.edgeBarrierStartDeg, this.cfg.edgeGuardDeg,
    );
    this._inAng += Math.abs(dyaw) + Math.abs(dp);
    this._sagHold = false;          // 玩家一动鼠标，回漂立刻恢复
    if (this.smoothTime <= 0) this.sync();
  }

  /** 直接设定（导演运镜 / 调试参数 / 相机页）。绕过平滑与晃动。 */
  set(yaw, pitch) {
    if (yaw !== undefined) this.yawTarget = yaw;
    if (pitch !== undefined) this.pitchTarget = this._guardPitch(pitch);
    this._sagHold = true;          // 运镜/调试给定的机位不许被回漂拽走
    this._inAng = 0;
    this._outPitch = 0;
    this._outYaw = 0;
    this._stEff = this.smoothTime; // 复位惯性：运镜之后不该继承上一段的"重"
    this.swayYaw = 0;
    this.swayPitch = 0;
    this.swayWeight = 0;
    this.idleTime = 0;
    // 连噪声时钟一起归零：否则下次淡入时 noised 已经漂到任意相位，
    // 从"复位"这一刻开始的晃动不是从 0 起的（视觉上会像被轻轻推了一下）。
    this.swayTime = 0;
    this.sync();
  }

  /** 目标直接落到相机。输出 = 平滑值 + 晃动值。 */
  sync() {
    this.yaw = this.yawTarget;
    this.pitch = this.pitchTarget;
    this.velYaw = 0;
    this.velPitch = 0;
    this.view.yaw = this.yaw + this.swayYaw;
    this.view.pitch = this.pitch + this.swayPitch;
  }

  // ---------------------------------------------------------------- 回漂
  /**
   * 回漂：越界之后，**目标自己**往软边界滑回去（不靠玩家松手）。
   *
   * 为什么必须有这一项：只有"阻力"的话越界量按 `ln(1+aωt)/a` 对数增长 ——
   * 推得慢，但推得动，推久了还是能顶到 ±90° 边缘。叠上回漂之后
   * `ω·e^(−aE) = r·E` 有唯一解，是真正的渐近线，与"推了多久"无关。
   *
   * 三个轴各自有速率（导演可关：0）。上沿用第一幕的 pitchReturn。
   * 脚本镜头（set / 导演运镜 / ?pitch=）期间整体跳过。
   */
  _sag(d) {
    if (this._sagHold) return;

    const upRate = this.cfg.pitchReturn ?? 0;
    if (upRate > 0) {
      const over = excessSigned(this.pitchTarget, this._softUp(), +1);
      if (over > 0) this.pitchTarget -= sagStep(over, upRate, d) * RAD;
    }
    const dnRate = this.cfg.edgeReturnDown ?? 0;
    if (dnRate > 0) {
      const over = excessSigned(this.pitchTarget, this._softDown(), -1);
      if (over > 0) this.pitchTarget += sagStep(over, dnRate, d) * RAD;
    }
    const yawRate = this.cfg.edgeReturnYaw ?? 0;
    if (yawRate > 0) {
      const ex = this._yawExcess(this.yawTarget);
      if (ex.deg > 0) this.yawTarget -= sagStep(ex.deg, yawRate, d) * ex.dir * RAD;
    }
  }

  /**
   * 每帧推进（主循环在「非 ending」时调用）。
   * @param {number} dt
   * @param {{sway?:boolean}} [opts]  sway=false 时晃动权重衰减到 0（吃面/凝视/相机页/入场/出图）
   */
  update(dt, opts = {}) {
    const d = Math.min(this.cfg.maxStep ?? 0.05, Math.max(0, dt));
    if (d <= 0) return;

    // 1) 本帧输入角速度（度/秒）：既用于平滑自适应，也用于静止判定
    const speedDeg = (this._inAng / d) * DEG;
    this._inAng = 0;

    // 1.5) 回漂：先让"目标"自己滑回去，再让平滑去追它（第一幕也是这个顺序）
    this._sag(d);

    // 2) 平滑
    if (this.smoothTime <= 0) {
      this.yaw = this.yawTarget;
      this.pitch = this.pitchTarget;
      this.velYaw = 0;
      this.velPitch = 0;
      this._stEff = 0;
    } else {
      const remainDeg = (Math.abs(this.yawTarget - this.yaw) + Math.abs(this.pitchTarget - this.pitch)) * DEG;
      const kSpeed = Math.min(1, speedDeg / (this.cfg.fastSpeed ?? 900));
      const kRemain = Math.min(1, remainDeg / (this.cfg.fastRange ?? 15));
      const k = Math.max(kSpeed, kRemain);
      const base = this.smoothTime;
      const stRaw = base + ((this.cfg.smoothTimeFast ?? base) - base) * k;

      // 惯性：**加在快档混音之后**。加在前面会被 smoothTimeFast 抹掉 ——
      // 恰好在"最需要阻力"的快速外推时失效（第一版设计的坑）。
      const exP = this._pitchExcess(this.pitchTarget);
      const exY = this._yawExcess(this.yawTarget);
      const tWorst = Math.min(
        exP.deg > 0 ? edgeT(exP.deg, exP.dir > 0 ? this._aUp() : this._aDown()) : 1,
        exY.deg > 0 ? edgeT(exY.deg, this._aYaw()) : 1,
      );
      const outward = (this._outPitch !== 0 || this._outYaw !== 0);
      const boost = outward ? inertiaAdd(tWorst, this._dSmooth()) : 0;
      const goal = Math.min(this._smoothCap(), stRaw + boost);
      this._stEff = slewToward(this._stEff, Math.max(0, goal), this._stSlew(), d);
      const st = Math.max(0, this._stEff);

      const [ny, vy] = smoothDamp(this.yaw, this.yawTarget, this.velYaw, st, d);
      const [np, vp] = smoothDamp(this.pitch, this.pitchTarget, this.velPitch, st, d);
      this.yaw = ny; this.velYaw = vy;
      this.pitch = np; this.velPitch = vp;
    }
    this._outPitch = 0;
    this._outYaw = 0;

    // 3) 晃动
    this._updateSway(d, speedDeg, opts.sway !== false);

    // 4) 输出
    this.view.yaw = this.yaw + this.swayYaw;
    this.view.pitch = this.pitch + this.swayPitch;
  }

  /** 调参台 / 探针用：把"现在阻力在谁身上"摊开（单位：度、倍、秒）。 */
  edgeInfo() {
    const upEx = excessSigned(this.pitchTarget, this._softUp(), +1);
    const dnEx = excessSigned(this.pitchTarget, this._softDown(), -1);
    const aU = this._aUp();
    const aD = this._aDown();
    const aY = this._aYaw();
    const exY = this._yawExcess(this.yawTarget);
    const w = this._wSens();
    return {
      // 四个方向各自一份（抬头 / 低头 / 左右），面板直接照着打
      up: { excess: upEx, a: aU, t: edgeT(upEx, aU), sens: sensMul(edgeT(upEx, aU), w) },
      down: { excess: dnEx, a: aD, t: edgeT(dnEx, aD), sens: sensMul(edgeT(dnEx, aD), w) },
      yaw: { dir: exY.dir, excess: exY.deg, a: aY, t: edgeT(exY.deg, aY), sens: sensMul(edgeT(exY.deg, aY), w) },
      soft: { up: this._softUp() * DEG, down: this._softDown() * DEG, yaw: this._softYaw() * DEG },
      base: this._yawBase() * DEG,
      yawRel: wrapDeg((this.yaw - this._yawBase()) * DEG),
      pitchRel: this.pitch * DEG,
      smoothTime: this.smoothTime,
      stEff: this._stEff,
      stCap: this._smoothCap(),
      barrier: barrierGap(this.pitchTarget, this.cfg.edgeBarrierStartDeg, this.cfg.edgeGuardDeg),
    };
  }

  _updateSway(d, speedDeg, enabled) {
    const s = this.cfg.sway;
    if (!s) { this.swayYaw = 0; this.swayPitch = 0; this.swayWeight = 0; return; }

    this.swayTime += d;

    // 静止判定：输入速度低于阈值并持续 idleDelay 才淡入；一动就淡出（淡出比淡入快）
    const idle = speedDeg < (s.idleSpeed ?? 30);
    this.idleTime = idle ? this.idleTime + d : 0;
    const target = (enabled && idle && this.idleTime >= (s.idleDelay ?? 0.8)) ? 1 : 0;
    const fade = target > this.swayWeight ? (s.fadeIn ?? 0.6) : (s.fadeOut ?? 0.25);
    const step = d / Math.max(fade, 1e-3);
    this.swayWeight = target > this.swayWeight
      ? Math.min(1, this.swayWeight + step)
      : Math.max(0, this.swayWeight - step);

    if (this.swayWeight <= 1e-4) { this.swayYaw = 0; this.swayPitch = 0; return; }

    const t = this.swayTime;

    // 呼吸：非对称曲线（吸气略快、呼气略慢），比纯正弦更像人
    const br = Math.sin(t * Math.PI * 2 * (s.breathHz ?? 0.22));
    const breath = Math.sign(br) * Math.pow(Math.abs(br), 0.85);
    const breathPitch = breath * (s.breathAmp ?? 0.08) * RAD;

    // 双层 value noise 漂移（减掉 t=0 的值保证从 0 开始；×2 把 [0,1] 的差值拉到 [-1,1]）
    const [hzA, hzB] = s.driftHz ?? [0.06, 0.13];
    const [ampY, ampP] = s.driftAmp ?? [0.25, 0.15];
    const nA = (noise1(t * hzA) - noise1(0)) * 2;
    const nB = (noise1(t * hzB + 17.3) - noise1(17.3)) * 2;
    const driftYaw = (nA * 0.7 + nB * 0.3) * ampY;
    const driftPitch = (nB * 0.7 + nA * 0.3) * ampP;

    // 手部微颤
    const tremor = Math.sin(t * Math.PI * 2 * (s.tremorHz ?? 9)) * (s.tremorAmp ?? 0.008);

    this.swayYaw = (driftYaw + tremor * 0.5) * RAD * this.swayWeight;
    this.swayPitch = (breathPitch + driftPitch + tremor) * RAD * this.swayWeight;
  }
}
