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
// ── 越界限制（2026-11-20 第五版，导演口径："一个圆心 + 四条极限，只有一股阻力"）──
// 一句话：**输入永远 1:1；边界是一个以"该阶段该看的东西"为圆心的超椭圆，
//         出了边界只有一股径向弹簧。**
//
//   look()     只累积 `mouse · sens`，不乘任何随越界变化的系数。
//   _advance() 把目标角（左右, 俯仰）当成平面上的一个点：
//                · 在超椭圆里 → 纯 1:1，一点力都没有；
//                · 出了超椭圆 → 沿"圆心 → 你"的径向，按 `r × 越界深度` 度/秒拽回，
//                  并且和本帧输入**在同一个解析解里**推进（不是先加后减）。
//              切向分量永远 1:1 —— 弹簧只吃径向那一份。
//   平滑        相机用恒定 smoothTime 追目标 —— 不随越界变"黏"。
//
// 为什么从"两颗一维弹簧"换成"一个二维边界"（第五版）：
//   旧版每个轴各一条边界、各一个 r。斜着推的时候两股力同时出现，合成阻力比正轴
//   大 1.29~1.59 倍，而平衡点反而比正轴远 12.6% —— 同一堵墙，"多远"和"多硬"都
//   取决于你从哪个方向撞上去。而且力的方向是轴对齐的：45° 斜推会停在偏离推的方向
//   6° 的位置上。换成超椭圆后越界深度只有一个标量、力的方向只有一条（径向）。
//
// 为什么还是线性（第四版起）：平衡点 `E* = ω/r`，手快 10 倍就远 10 倍，**没有天花板**。
//
// 分工：**弹簧负责"推不动"，smoothTime 负责"跟手"，±89.5° 只负责数学安全。**
//
// 五条不可动摇的约定（改代码时别破坏，测试会拦）：
//   1. look() 里不许出现任何与越界量有关的系数（1:1 是这套模型的立身之本）。
//   2. 力和输入必须放进同一个解析解（relaxAxis）；"先加输入再减力"会在 60 fps
//      下变成粘边界或锯齿（两种都实测过）。
//   3. 硬夹只出现在 ±90° 的数学安全线，且只夹目标、永不夹输出（夹输出 = 死区）。
//   4. 平滑器的"防过冲兜底"只许作用在**静止的目标**上。目标在动时它会把相机位置
//      瞬移到目标、速度一帧清零 —— 就是那一下卡（细节见 smoothDamp 的注释）。
//   5. 边界只有一个：**不许再按轴各加一套阻力**。加轴 = 加半径，不是加弹簧；
//      一旦同一方向出现两股力，"多远/多硬"就又开始依赖方向（第五版之前的老毛病）。
import {
  DEG, RAD, pullRate, relaxAxis, equilibriumDeg, superellipse,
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
    this.pitch0 = pitch0;                    // 圆心的俯仰兜底（情节层没给 centerPitch 时用）
    this.yaw = this.yawTarget;
    this.pitch = this.pitchTarget;
    this.velYaw = 0;
    this.velPitch = 0;
    this.smoothTime = cfg.smoothTime ?? 0;   // 0 = 无平滑（S1 等价模式）
    this._inAng = 0;                         // 本帧累积输入角（弧度，两轴合计）
    this._inYaw = 0;                         // 本帧累积输入（弧度，分轴、带符号）
    this._inPitch = 0;
    this._sagHold = false;                   // 脚本镜头期间抑制回拽（同第一幕的 lookOverride 门禁）
    this._pull = 0;                          // 本帧边界施加的回拽（度/秒，标量 —— 只有一股力）
    this._pullPitch = 0;                     // 上面那股力在俯仰 / 左右上的分量（调试读数）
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

  /** 圆心（弧度）。情节层按"该阶段该看的东西"写 CONFIG.look.centerYaw / centerPitch。 */
  _center() {
    const c = this.cfg;
    return {
      yaw: Number.isFinite(c.centerYaw) ? c.centerYaw : this._yaw0,
      pitch: Number.isFinite(c.centerPitch) ? c.centerPitch : this.pitch0,
    };
  }

  /** 四条半径（弧度，均 ≥0；缺省 0 = 那个方向不设边界）。 */
  _radii() {
    const c = this.cfg;
    return {
      up: Math.max(0, c.pitchUp ?? 0),
      down: Math.max(0, c.pitchDown ?? 0),
      left: Math.max(0, c.yawLeft ?? 0),
      right: Math.max(0, c.yawRight ?? 0),
    };
  }

  /** 回拽速率（1/秒）。第五版起**只有一个**：边界只有一个，力也就只有一股。 */
  _pullR() { return this.cfg.pullR ?? 0; }

  /** 形状指数：2 = 椭圆，4 = 圆角矩形，≥64 ≈ 矩形。 */
  _shapeP() { return Math.max(2, this.cfg.shapeP ?? 4); }

  /**
   * ±90° 的数学安全线：`fwd` 与 `UP` 平行会让 `right = cross(fwd, UP)` 退化成
   * 零向量、整个投影 NaN。这是**唯一**剩下的硬夹，而且只夹目标（永不夹输出）。
   *
   * 注意：开了回拽之后它基本到不了；它只是数学兜底。
   */
  _clampMath(p) {
    const g = (this.cfg.pitchGuardDeg ?? 89.5) * RAD;
    return Math.max(-g, Math.min(g, p));
  }

  /**
   * 当前目标角相对圆心的偏移 + 越界深度（唯一的一把尺子）。
   *
   * 读数与施加力必须出自同一个函数（superellipse），否则调参台会出现
   * "报一个数、实际施另一个数" —— 第四版就踩过一次。
   *
   * @returns {{dx:number, dy:number, pen:number, ux:number, uy:number, q:number}} 全是度
   */
  _excess() {
    const c = this._center();
    const dx = (this.yawTarget - c.yaw) * DEG;
    const dy = (this.pitchTarget - c.pitch) * DEG;
    const r = this._radii();
    const radiiDeg = { left: r.left * DEG, right: r.right * DEG, up: r.up * DEG, down: r.down * DEG };
    const e = superellipse(dx, dy, radiiDeg, this._shapeP());
    return { dx, dy, pen: e.pen, ux: e.ux, uy: e.uy, q: e.q };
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
    this._pull = 0;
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
   * 一帧推进：把 (左右, 俯仰) 当成平面上的一个点，超椭圆外面只有**一股**径向弹簧。
   *
   *   pen  = 越界深度（度，标量）；u = 由圆心指向当前位置的单位向量（也就是外法向）
   *   ω    = 本帧手速沿 u 的分量（度/秒）—— 只有这一份进弹簧
   *   pen1 = relaxAxis(pen, ω, r, dt)   ← 第四版那个闭式解，一行没改
   *
   *   Δ位置 = 本帧输入(1:1) + u · (pen1 − pen)
   *
   * 为什么只写增量（不重建"圆心 + 半径·方向"）：左右是绕圈的角度，重建会把累计圈数
   * 丢掉（目标角一次性跳 360°，平滑器会把画面甩一整圈）。只写增量则圈数归圈数、
   * 越界量归越界量，±180° 和整圈都只是普通刻度。
   *
   * 三个不变量都保住了：
   *   · 切向 1:1（弹簧只吃径向那一份）；
   *   · 力的方向永远沿径向（斜推再也不会"两股力合成"、也不会偏轴）；
   *   · r ≤ 0 时严格退化成纯 1:1（relaxAxis 走纯输入分支）。
   */
  _advance(dt, dYaw, dPitch) {
    const ex = this._excess();
    let y = this.yawTarget + dYaw;
    let p = this.pitchTarget + dPitch;

    if (ex.pen > 0) {
      const r = this._pullR();
      // 本帧输入在**径向**上的分量（度）。relaxAxis 的 ω 就是它 ——
      // 解析解已经把这份输入算进去了，所以下面只补"弹簧额外造成的那一段"。
      const dRad = (dYaw * DEG) * ex.ux + (dPitch * DEG) * ex.uy;
      const omega = dRad / Math.max(dt, 1e-6);
      const pen1 = relaxAxis(ex.pen, omega, r, dt);
      const corr = (pen1 - ex.pen) - dRad;          // 扣掉输入本身，剩下的才是力做的事
      y += ex.ux * corr * RAD;
      p += ex.uy * corr * RAD;
    }

    this.yawTarget = y;
    this.pitchTarget = this._clampMath(p);

    // 读数：此刻边界在施加多大的回拽（度/秒，标量 —— 只有一股力）
    const after = this._excess();
    this._pull = after.pen > 0 ? pullRate(after.pen, this._pullR()) : 0;
    this._pullPitch = this._pull * Math.abs(after.uy);
    this._pullYaw = this._pull * Math.abs(after.ux);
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
      this._pull = 0;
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
   * 调参台 / 探针用：把"边界在哪、这股力现在多大、往某个方向推会停在哪"摊开。
   *
   * 第五版只有一个 r，所以四个方向共用同一个速率，只是半径不同：
   *   某个方向上"顶着推会停在哪" = 圆心 + 半径 + ω/r（线性，没有平台）。
   * 俯仰那条还要和 ±89.5° 的数学安全线取小 —— 面板会把这件事说清楚。
   */
  limitInfo() {
    const REF_SLOW = 60;     // 度/秒：慢慢看（面板上的"慢推"）
    const REF_FLICK = 400;   // 度/秒：用力甩一下（面板上的"快甩"）
    const c = this._center();
    const r = this._radii();
    const pullR = this._pullR();
    const ex = this._excess();
    const capDeg = this.cfg.pitchGuardDeg ?? 89.5;
    const eqSlow = equilibriumDeg(REF_SLOW, pullR);
    const eqFlick = equilibriumDeg(REF_FLICK, pullR);
    /** 俯仰方向：圆心 + 半径 + ω/r，再和 ±89.5° 的数学安全线取小 */
    const pitchReach = (radiusDeg, sign) => {
      const basePitch = c.pitch * DEG;
      const slow = basePitch + sign * (radiusDeg + eqSlow);
      const flick = basePitch + sign * (radiusDeg + eqFlick);
      return {
        slow: Math.max(-capDeg, Math.min(capDeg, slow)),
        flick: Math.max(-capDeg, Math.min(capDeg, flick)),
        clipped: Math.abs(flick) > capDeg,
      };
    };
    const up = r.up * DEG, down = r.down * DEG, left = r.left * DEG, right = r.right * DEG;
    return {
      center: { yaw: c.yaw * DEG, pitch: c.pitch * DEG },
      rel: { dx: ex.dx, dy: ex.dy },
      pen: ex.pen,
      dir: { ux: ex.ux, uy: ex.uy },
      q: ex.q,
      r: pullR,
      p: this._shapeP(),
      radii: { up, down, left, right },
      pull: this._pull,
      pullPitch: this._pullPitch,
      pullYaw: this._pullYaw,
      eq: { slow: eqSlow, flick: eqFlick },
      reach: {
        up: pitchReach(up, +1),
        down: pitchReach(down, -1),
        left: { slow: left + (Number.isFinite(eqSlow) ? eqSlow : 0), flick: left + (Number.isFinite(eqFlick) ? eqFlick : 0) },
        right: { slow: right + (Number.isFinite(eqSlow) ? eqSlow : 0), flick: right + (Number.isFinite(eqFlick) ? eqFlick : 0) },
      },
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
