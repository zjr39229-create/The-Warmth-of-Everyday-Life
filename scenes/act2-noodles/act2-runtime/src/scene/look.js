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
// ── 越界限制（2026-11-20 第三版 "V3"，导演拍板）────────────────────────────
// 一句话：**输入永远 1:1，边界只体现为一股把目标角往回拽的力。**
//
//   look()     只累积 `mouse · sens`，不乘任何随越界变化的系数。
//   _advance() 越过软边界后，目标角按 `r0·(e^(k·e) − 1)` 度/秒被拽回，
//             而且和本帧输入**在同一个解析解里**推进（不是先加后减）。
//   平滑        相机用恒定的 smoothTime 追目标 —— 不随越界变"黏"。
//
// 为什么放弃前两版：
//   · 指数衰减输入 = 推 100 px 只走 0.4 px，体感是"鼠标坏了"，本质仍是墙；
//   · 越界加惯性   = 在角度上加延迟，那是"手眼不同步"，最容易晕；
//   · 两个机制叠在同一个量上，任何一个的毛病都会被另一个掩盖。
//   现在分工干净：**力负责"推不动"，弹簧负责"跟手"，夹子只负责数学安全。**
//
// 三条不可动摇的约定（改代码时别破坏，测试会拦）：
//   1. look() 里不许出现任何与越界量有关的系数（1:1 是这套模型的立身之本）。
//   2. 力和输入必须放进同一个解析解（relaxAxis）；"先加输入再减力"会在 60 fps
//      下变成粘边界或 20° 锯齿（两种都实测过）。
//   3. 硬夹只出现在 ±90° 的数学安全线，且只夹目标、永不夹输出（夹输出 = 死区）。
import {
  DEG, RAD, wrapDeg, pullRate, relaxAxis, equilibriumDeg,
  excessSigned, excessWindow,
} from './look-limit.js';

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
   * @param {object} cfg  CONFIG.look（情节层每帧改，本类每帧重新读）
   * @param {number} yaw0   初始朝向（弧度）—— 也是左右软边界的圆心
   * @param {number} pitch0 初始俯仰（弧度）
   */
  constructor(view, cfg, yaw0, pitch0) {
    this.view = view;
    this.cfg = cfg;
    this._yaw0 = yaw0;
    this.yawTarget = yaw0;
    this.pitchTarget = this._clampMath(pitch0);
    this.yaw = this.yawTarget;
    this.pitch = this.pitchTarget;
    this.velYaw = 0;
    this.velPitch = 0;
    this.smoothTime = cfg.smoothTime ?? 0;   // 0 = 无平滑（S1 等价模式）
    this._inAng = 0;                         // 本帧累积输入角（弧度，两轴合计）
    this._inYaw = 0;                         // 本帧累积输入（弧度，分轴、带符号）
    this._inPitch = 0;
    this._sagHold = false;                   // 脚本镜头期间抑制回拽（同第一幕的 lookOverride 门禁）
    this._pullPitch = 0;                     // 本帧俯仰实际承受的回拽（度/秒，调试读数）
    this._pullYaw = 0;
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

  /** 回拽参数（度/秒、1/°）。三个轴各一套，缺省 0 = 该轴不设阻力。 */
  _pullCfg(axis) {
    const c = this.cfg;
    if (axis === 'up') return { r0: c.pullUpRate ?? 0, k: c.pullUpK ?? 0 };
    if (axis === 'down') return { r0: c.pullDownRate ?? 0, k: c.pullDownK ?? 0 };
    return { r0: c.pullYawRate ?? 0, k: c.pullYawK ?? 0 };
  }
  _dead() { return this.cfg.pullRestDeg ?? 0; }

  /**
   * ±90° 的数学安全线：`fwd` 与 `UP` 平行会让 `right = cross(fwd, UP)` 退化成
   * 零向量、整个投影 NaN。这是**唯一**剩下的硬夹，而且只夹目标（永不夹输出）。
   *
   * 注意：开了回拽之后它根本到不了 —— 回拽在 20° 越界时已经上万度/秒，
   * 手速再快也顶不过（实测 S0 抬头封顶 ≈21°）。它只是数学兜底。
   */
  _clampMath(p) {
    const g = (this.cfg.pitchGuardDeg ?? 89.5) * RAD;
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
   * 鼠标增量（像素）→ 本帧的输入**速率**。fovScale = view.fov / CONFIG.fov。
   *
   * 注意这里**只累积、不改目标角**：位移在 update() 里由「输入速率 + 回拽力」的
   * 解析流场一次算出来。这样 dx 永远是 sens·dx 弧度（1:1，越界与否都一样），
   * 而力和输入在同一个积分里竞争，不会出现"先跳过去再被拽回来"的锯齿。
   */
  look(dx, dy, fovScale = 1) {
    const k = (this.cfg.sens ?? 0.0022) * fovScale;
    const dyaw = dx * k;
    const dpitch = -dy * k;
    this._inYaw += dyaw;
    this._inPitch += dpitch;
    this._inAng += Math.abs(dyaw) + Math.abs(dpitch);
    this._sagHold = false;          // 玩家一动鼠标，回拽立刻恢复
  }

  /** 调试探针用（__act2.lookProbe）：把攒着的输入 1:1 直接落位，不走回拽。 */
  applyInputNow() {
    this.yawTarget += this._inYaw;
    this.pitchTarget = this._clampMath(this.pitchTarget + this._inPitch);
    this._inYaw = 0;
    this._inPitch = 0;
  }

  /** 直接设定（导演运镜 / 调试参数 / 相机页）。绕过平滑与晃动。 */
  set(yaw, pitch) {
    if (yaw !== undefined) this.yawTarget = yaw;
    if (pitch !== undefined) this.pitchTarget = this._clampMath(pitch);
    this._sagHold = true;          // 运镜/调试给定的机位不许被回拽拽走
    this._inAng = 0;
    this._inYaw = 0;
    this._inPitch = 0;
    this._pullPitch = 0;
    this._pullYaw = 0;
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

  // ---------------------------------------------------------------- 推进
  /**
   * 单轴：把「本帧输入速率」和「回拽力」放进同一个解析解（`relaxAxis`）。
   *
   * @param {number} cur      本帧输入之前的目标角（弧度）
   * @param {number} deltaRad 本帧该轴的输入（弧度，带符号）
   * @param {number} softRad  这一侧的软边界（弧度）
   * @param {number} sign     +1 = 越界方向为正，−1 = 为负
   * @returns {number} 本帧结束时的目标角（弧度）
   */
  _limitAxis(cur, deltaRad, softRad, sign, r0, k, dt) {
    const xDeg = (cur - softRad) * sign * DEG;             // 输入前的越界量（可为负）
    const omega = (deltaRad * sign / Math.max(dt, 1e-6)) * DEG;
    const x1 = relaxAxis(xDeg, omega, r0, k, this._dead(), dt);
    return softRad + x1 * sign * RAD;
  }

  /** 两个轴各推一步。没有越界的一侧走纯 1:1。 */
  _advance(dt, dYaw, dPitch) {
    // —— 俯仰：先判定在哪一侧（上 / 下 / 都在内侧） ——
    let p = this.pitchTarget;
    const up = this._softUp();
    const dn = this._softDown();
    if (p > up) {
      const { r0, k } = this._pullCfg('up');
      p = this._limitAxis(p, dPitch, up, +1, r0, k, dt);
    } else if (p < dn) {
      const { r0, k } = this._pullCfg('down');
      p = this._limitAxis(p, dPitch, dn, -1, r0, k, dt);
    } else {
      p += dPitch;                                         // 软边界之内：纯 1:1
    }
    this.pitchTarget = this._clampMath(p);

    // —— 左右：围绕基准朝向的对称窗口（两侧同一个 soft，方向靠 dir 带） ——
    let y = this.yawTarget;
    const soft = this._softYaw();
    if (Number.isFinite(soft)) {
      const base = this._yawBase();
      const relDeg = wrapDeg((y - base) * DEG);
      if (Math.abs(relDeg) > soft * DEG) {
        const dir = Math.sign(relDeg) || 1;
        const { r0, k } = this._pullCfg('yaw');
        y = this._limitAxis(y, dYaw, base + dir * soft, dir, r0, k, dt);
      } else {
        y += dYaw;
      }
    } else {
      y += dYaw;
    }
    this.yawTarget = y;

    // 读数：两个轴此刻实际在承受多大的回拽（度/秒）
    const exP = this._pitchExcess(this.pitchTarget);
    const exY = this._yawExcess(this.yawTarget);
    const pc = this._pullCfg(exP.dir > 0 ? 'up' : 'down');
    const yc = this._pullCfg('yaw');
    this._pullPitch = exP.deg > 0 ? pullRate(exP.deg, pc.r0, pc.k, this._dead()) : 0;
    this._pullYaw = exY.deg > 0 ? pullRate(exY.deg, yc.r0, yc.k, this._dead()) : 0;
  }

  /**
   * 每帧推进（主循环在「非 ending」时调用）。
   * @param {number} dt
   * @param {{sway?:boolean}} [opts]  sway=false 时晃动权重衰减到 0（吃面/凝视/相机页/入场/出图）
   */
  update(dt, opts = {}) {
    const d = Math.min(this.cfg.maxStep ?? 0.05, Math.max(0, dt));
    if (d <= 0) return;

    // 1) 本帧输入（弧度）：既用于推进目标角，也用于平滑自适应 / 静止判定
    const dYaw = this._inYaw;
    const dPitch = this._inPitch;
    this._inYaw = 0;
    this._inPitch = 0;
    const speedDeg = (this._inAng / d) * DEG;
    this._inAng = 0;

    // 1.5) 目标角推进：输入速率 + 回拽力一起解（脚本镜头期间跳过回拽）
    if (this._sagHold) {
      this.yawTarget += dYaw;
      this.pitchTarget = this._clampMath(this.pitchTarget + dPitch);
      this._pullPitch = 0;
      this._pullYaw = 0;
    } else {
      this._advance(d, dYaw, dPitch);
    }

    // 2) 平滑（时间常数与本帧越界量**无关** —— 手感不会在边界处"变黏"）
    if (this.smoothTime <= 0) {
      this.yaw = this.yawTarget;
      this.pitch = this.pitchTarget;
      this.velYaw = 0;
      this.velPitch = 0;
    } else {
      const remainDeg = (Math.abs(this.yawTarget - this.yaw) + Math.abs(this.pitchTarget - this.pitch)) * DEG;
      const kSpeed = Math.min(1, speedDeg / (this.cfg.fastSpeed ?? 900));
      const kRemain = Math.min(1, remainDeg / (this.cfg.fastRange ?? 15));
      const k = Math.max(kSpeed, kRemain);
      const st = this.smoothTime + ((this.cfg.smoothTimeFast ?? this.smoothTime) - this.smoothTime) * k;
      const [ny, vy] = smoothDamp(this.yaw, this.yawTarget, this.velYaw, st, d);
      const [np, vp] = smoothDamp(this.pitch, this.pitchTarget, this.velPitch, st, d);
      this.yaw = ny; this.velYaw = vy;
      this.pitch = np; this.velPitch = vp;
    }

    // 3) 晃动
    this._updateSway(d, speedDeg, opts.sway !== false);

    // 4) 输出
    this.view.yaw = this.yaw + this.swayYaw;
    this.view.pitch = this.pitch + this.swayPitch;
  }

  /**
   * 调参台 / 探针用：把"这股力现在多大、推到底会停在哪"摊开（度、度/秒）。
   *
   * 关键是 `eq*` 两项：以那个速度推、最后会停在哪的**解析解**。
   * 导演要的"防止快甩突破"，看的就是 `eqFlick` 那一列 —— 想压小就加 k。
   */
  limitInfo() {
    const REF_SLOW = 120;    // 度/秒：日常慢慢看
    const REF_FLICK = 1500;  // 度/秒：用力甩一下
    const dead = this._dead();
    const mk = (ex, axis, soft) => {
      const { r0, k } = this._pullCfg(axis);
      return {
        dir: ex.dir, excess: ex.deg, soft, r0, k,
        pull: pullRate(ex.deg, r0, k, dead),
        eqSlow: equilibriumDeg(REF_SLOW, r0, k, dead),
        eqFlick: equilibriumDeg(REF_FLICK, r0, k, dead),
      };
    };
    const exUp = excessSigned(this.pitchTarget, this._softUp(), +1);
    const exDn = excessSigned(this.pitchTarget, this._softDown(), -1);
    const exY = this._yawExcess(this.yawTarget);
    return {
      up: mk({ dir: exUp > 0 ? 1 : 0, deg: exUp }, 'up', this._softUp() * DEG),
      down: mk({ dir: exDn > 0 ? -1 : 0, deg: exDn }, 'down', this._softDown() * DEG),
      yaw: mk(exY, 'yaw', this._softYaw() * DEG),
      soft: { up: this._softUp() * DEG, down: this._softDown() * DEG, yaw: this._softYaw() * DEG },
      base: this._yawBase() * DEG,
      yawRel: wrapDeg((this.yaw - this._yawBase()) * DEG),
      pitchRel: this.pitch * DEG,
      pullPitch: this._pullPitch,
      pullYaw: this._pullYaw,
      dead,
      smoothTime: this.smoothTime,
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
