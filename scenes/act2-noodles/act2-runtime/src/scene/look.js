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
// ── 越界限制（2026-11-20 第四版，导演口径："复现第一幕的逻辑就够了"）─────────
// 一句话：**输入永远 1:1；边界只是第一幕那条线性弹簧。**
//
//   look()     只累积 `mouse · sens`，不乘任何随越界变化的系数。
//   _advance() 越过软边界后，目标角按 `r × 越界量` 度/秒被拽回
//              （= 第一幕的 `target -= (target−max)·min(1, r·dt)`），
//              并且和本帧输入**在同一个解析解里**推进（不是先加后减）。
//   平滑        相机用恒定 smoothTime 追目标 —— 不随越界变"黏"。
//
// 为什么是线性（第四版）：线性的平衡点是 `E* = ω/r`，手快 10 倍就远 10 倍，
//   **没有天花板**。前几版（指数衰减输入 / 指数力 / 加停靠余量）都会让
//   "再使劲也只多推一点点"，主观上就是一堵看不见的墙 —— 导演明确否掉了。
//
// 分工：**弹簧负责"推不动"，smoothTime 负责"跟手"，±89.5° 只负责数学安全。**
//
// 三条不可动摇的约定（改代码时别破坏，测试会拦）：
//   1. look() 里不许出现任何与越界量有关的系数（1:1 是这套模型的立身之本）。
//   2. 力和输入必须放进同一个解析解（relaxAxis）；"先加输入再减力"会在 60 fps
//      下变成粘边界或锯齿（两种都实测过）。
//   3. 硬夹只出现在 ±90° 的数学安全线，且只夹目标、永不夹输出（夹输出 = 死区）。
//
// 第四版之后补的两条（2026-11-20，都来自"贴边时偶尔卡一下"这个 bug）：
//   4. 平滑器的"防过冲兜底"只许作用在**静止的目标**上。目标在动时它会把相机位置
//      瞬移到目标、速度一帧清零 —— 就是那一下卡（细节见 smoothDamp 的注释）。
//   5. 绕圈的角度（左右）**不许混用"取模后的方向 + 没取模的距离"**：越界量和方向必须
//      出自同一个坐标，并且只把"越界量的变化量"写回目标角（圈数不能被重建掉）。
//      旧写法在相对角 ±180° 之外会让拉力静默失效、整圈处逐帧震荡（见 _relaxDelta）。
import {
  DEG, RAD, wrapDeg, pullRate, relaxAxis, equilibriumDeg,
  excessSigned, excessWindow,
} from './look-limit.js';

/**
 * 临界阻尼弹簧。返回 [新位置, 新速度]。smoothTime 越小越快。
 *
 * `targetStill`：本帧目标角**一动没动**（由调用方逐轴算好传进来）。
 *   它就是 Unity 原文那条"数值防过冲"兜底的开关（2026-11-20 修 bug）：
 *   · 目标静止 → 保留兜底。这时 `out = target; newVel = 0` 的含义是**到达**：
 *     位置和速度本来就该停在那儿，看不出跳变。
 *   · 目标在动 → 必须不夹。软边界外的弹簧每帧都在推目标，而相机比目标慢得多
 *     （S0：r=9.9 → 目标时间常数 0.10 s；smoothTime 0.35 s → 相机 ω≈5.7 rad/s），
 *     相机穿过目标一带而过是二阶系统的正常动量。硬钉回去等于"位置瞬移到目标 +
 *     速度一帧清零"，主观上就是贴边时偶尔卡一下。
 *   实测（S0 参数、60 Hz、贴边推）：旧行为每 100 s 命中 30 次，每次都把 20~45°/s
 *   的速度一帧清零、位置跳 0.1~0.8°；而且**全部 45/45 次都发生在目标在动的帧上**，
 *   目标静止时一次都没触发 —— 所以按"目标静止"这个条件收窄，恰好一刀切干净。
 */
function smoothDamp(cur, target, vel, smoothTime, dt, targetStill = true) {
  const omega = 2 / Math.max(smoothTime, 1e-4);
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = cur - target;
  const temp = (vel + omega * change) * dt;
  let newVel = (vel - omega * temp) * exp;
  let out = target + (change + temp) * exp;
  if (targetStill && (target - cur) * (out - target) > 0) {   // 数值防过冲（只对静止的目标）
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

  /** 回拽速率（1/秒）。三个轴各一套，缺省 0 = 该轴不设阻力。 */
  _pullCfg(axis) {
    const c = this.cfg;
    if (axis === 'up') return { r: c.pullUpR ?? 0 };
    if (axis === 'down') return { r: c.pullDownR ?? 0 };
    return { r: c.pullYawR ?? 0 };
  }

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

  /** 当前朝向的越界量：{ dir, deg }，dir 是偏离基准的方向（±1）。
   *
   * 坐标必须和 `_advance()` 里施加力的那一本账完全一致（不 wrap 的相对角），
   * 否则调参台会"报一个数、实际施另一个数"—— 旧版就是这样：相对 224.7° 时
   * 面板显示 201°/s，实际是 0。
   */
  _yawExcess(y) {
    const soft = this._softYaw();
    if (!Number.isFinite(soft)) return { dir: 0, deg: 0 };
    const relRad = y - this._yawBase();
    const deg = excessWindow(relRad, soft * DEG);
    return deg > 0 ? { dir: Math.sign(relRad) || 1, deg } : { dir: 0, deg: 0 };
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
   * 单轴：把「本帧输入」和「回拽力」放进同一个解析解（`relaxAxis`），
   * 但只把**越界量的变化量**交回去，由调用方加到目标角上。
   *
   * 为什么返回增量、而不是"新位置 = 边界 + 新越界量"：
   *   左右是绕圈的角度。直接重建绝对位置有两个坑，都踩过：
   *     1. 重建会把**累计圈数**丢掉 —— 目标角一次性跳 360°，平滑器会把画面甩一整圈；
   *     2. 更隐蔽的是旧的写法混用了"取模后的方向 + 没取模的距离"
   *        （`(y − pivot) · sign`），相对角一过 ±180° 越界量就变负 → 拉力**静默失效**
   *        （实测相对 224.7° 时面板写着 201°/s，实际施力 0；累计满一圈后还会逐帧震荡）。
   *   只交增量则两头都不碰：圈数归圈数，越界量归越界量；±180° 和整圈都只是普通刻度，
   *   俯仰和左右也因此共用同一套代码（想加第三根轴/第三种边界不用再写一遍）。
   *   而且 r ≤ 0 时它严格退化成 1:1（`relaxAxis` 走纯输入分支），1:1 不变量不受影响。
   *
   * @param {number} deltaRad  本帧该轴的输入（弧度，世界方向、带符号）
   * @param {number} excessRad 本帧输入之前的越界量（弧度，**≥0**，沿 sign 方向量）
   * @param {number} sign      +1/−1：越界方向（也定义了 excessRad 的正方向）
   * @param {number} r         回拽速率（1/秒）；≤0 = 该轴不设阻力
   * @returns {number} 本帧目标角要走的增量（弧度，世界方向）
   */
  _relaxDelta(deltaRad, excessRad, sign, r, dt) {
    const xDeg = excessRad * DEG;
    const omega = (deltaRad * sign / Math.max(dt, 1e-6)) * DEG;
    return (relaxAxis(xDeg, omega, r, dt) - xDeg) * sign * RAD;
  }

  /** 两个轴各推一步。没有越界的一侧走纯 1:1。 */
  _advance(dt, dYaw, dPitch) {
    // —— 俯仰：先判定在哪一侧（上 / 下 / 都在内侧） ——
    let p = this.pitchTarget;
    const up = this._softUp();
    const dn = this._softDown();
    if (p > up) {
      p += this._relaxDelta(dPitch, p - up, +1, this._pullCfg('up').r, dt);
    } else if (p < dn) {
      p += this._relaxDelta(dPitch, dn - p, -1, this._pullCfg('down').r, dt);
    } else {
      p += dPitch;                                         // 软边界之内：纯 1:1
    }
    this.pitchTarget = this._clampMath(p);

    // —— 左右：围绕基准朝向的对称窗口 ——
    // `rel` 是**没取模**的相对角："往哪边走了多远"的账本，和俯仰那边量越界量的方式
    // 完全一样（越界量 = |rel| − soft，方向 = sign(rel)），两轴共用 _relaxDelta。
    //
    // 旧版在这里混用了"取模后的方向 + 没取模的距离"，相对角一过 ±180° 就打架：
    //   越界量算成负数 → 拉力**静默失效**（实测相对 224.7° 时面板写着 201°/s，
    //   实际施力 0，玩家可以一路无阻力地转下去），推到整圈之后还会逐帧来回震荡。
    // 现在越界量和方向出自同一个坐标，±180° 和整圈都只是普通刻度。
    let y = this.yawTarget;
    const soft = this._softYaw();
    if (Number.isFinite(soft)) {
      const relRad = y - this._yawBase();
      const exDeg = excessWindow(relRad, soft * DEG);
      if (exDeg > 0) {
        const sign = Math.sign(relRad) || 1;
        y += this._relaxDelta(dYaw, exDeg * RAD, sign, this._pullCfg('yaw').r, dt);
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
    this._pullPitch = exP.deg > 0 ? pullRate(exP.deg, this._pullCfg(exP.dir > 0 ? 'up' : 'down').r) : 0;
    this._pullYaw = exY.deg > 0 ? pullRate(exY.deg, this._pullCfg('yaw').r) : 0;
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
    const prevPitchTarget = this.pitchTarget;
    const prevYawTarget = this.yawTarget;
    if (this._sagHold) {
      this.yawTarget += dYaw;
      this.pitchTarget = this._clampMath(this.pitchTarget + dPitch);
      this._pullPitch = 0;
      this._pullYaw = 0;
    } else {
      this._advance(d, dYaw, dPitch);
    }
    // 本帧目标有没有动 —— 决定平滑器要不要做"防过冲"（见 smoothDamp 的注释）。
    // 逐轴分开算：俯仰被弹簧拽着走的时候，左右可能正好静止，不能一刀切。
    const pitchStill = this.pitchTarget === prevPitchTarget;
    const yawStill = this.yawTarget === prevYawTarget;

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
      const [ny, vy] = smoothDamp(this.yaw, this.yawTarget, this.velYaw, st, d, yawStill);
      const [np, vp] = smoothDamp(this.pitch, this.pitchTarget, this.velPitch, st, d, pitchStill);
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
   * 因为模型是线性的，`eq*` 就是 `ω / r` —— 手快 10 倍就远 10 倍，没有平台。
   * 这也是"没有天花板"在面板上的直接证据：两列数字按速度**等比例**拉开。
   */
  limitInfo() {
    const REF_SLOW = 60;     // 度/秒：慢慢看（面板上的"慢推"）
    const REF_FLICK = 400;   // 度/秒：用力甩一下（面板上的"快甩"）
    const mk = (ex, axis, soft) => {
      const { r } = this._pullCfg(axis);
      return {
        dir: ex.dir, excess: ex.deg, soft, r,
        pull: pullRate(ex.deg, r),
        eqSlow: equilibriumDeg(REF_SLOW, r),
        eqFlick: equilibriumDeg(REF_FLICK, r),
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
      smoothTime: this.smoothTime,
      smoothTimeFast: this.cfg.smoothTimeFast ?? this.smoothTime,
      fastSpeed: this.cfg.fastSpeed ?? 800,
      fastRange: this.cfg.fastRange ?? 15,
      maxStep: this.cfg.maxStep ?? 0.05,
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
