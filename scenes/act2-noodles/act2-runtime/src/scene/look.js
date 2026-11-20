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
const RAD2DEG = 180 / Math.PI;
const D2R = Math.PI / 180;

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
   * @param {object} cfg  CONFIG.look
   * @param {number} yaw0   初始朝向（弧度）
   * @param {number} pitch0 初始俯仰（弧度）
   */
  constructor(view, cfg, yaw0, pitch0) {
    this.view = view;
    this.cfg = cfg;
    this.yawTarget = yaw0;
    this.pitchTarget = this._clampPitch(pitch0);
    this.yaw = this.yawTarget;
    this.pitch = this.pitchTarget;
    this.velYaw = 0;
    this.velPitch = 0;
    this.smoothTime = cfg.smoothTime ?? 0;   // 0 = 无平滑（S1 等价模式）
    this._inAng = 0;                         // 本帧累积输入角（弧度）
    this._sagHold = false;                   // 脚本镜头期间抑制抬头阻尼（同第一幕的 lookOverride 门禁）
    // sway 状态
    this.swayTime = 0;       // 独立时钟（按帧累加；pause 时 update 不调用 → 自然停）
    this.swayWeight = 0;     // 0..1 淡入淡出
    this.swayYaw = 0;        // 当前叠加量（弧度）
    this.swayPitch = 0;
    this.idleTime = 0;       // 静止累计（秒）
    this.sync();
  }

  /** 硬夹：只守绝对边界（±85°）。抬头"阻尼"不在这里 —— 见 _pitchSag / _edgeGain。
   *  两者分工明确：这里保证数学安全（fwd 与 UP 平行会退化），那里负责手感。 */
  _clampPitch(p) {
    const { pitchMin, pitchMax } = this.cfg;
    return Math.max(pitchMin, Math.min(pitchMax, p));
  }

  /**
   * 越界指数阻尼（2026-11-20 替代"撞墙"）：
   *
   * 旧手感：越过舒适区后最多只能超出 `pitchOvershoot`，到点就**硬停** —— 像撞墙。
   * 新手感：越过边界之后，**输入**按 `e^(-edgeK × 超出度数)` 衰减：
   *   超 5° → ×0.55（edgeK=0.12）；超 10° → ×0.30；超 20° → ×0.09；超 30° → ×0.027。
   * 于是"越推越沉"，但永远推不到那个停点 —— 没有墙，只有阻力。
   *
   * 边界：
   *   向上 = `pitchComfort`（舒适抬头上限）
   *   向下 = `pitchEdgeDown`（没配就退回 `pitchMin`，即向下不设软区、仍按原来硬夹）
   * `edgeK = 0`（默认）→ 完全退回旧行为，老场景/调参台不受影响。
   *
   * @param {number} dir  +1 = 本帧在抬头，−1 = 在低头
   * @returns {number}    这一帧输入要乘的系数（1 = 全速）
   */
  _edgeGain(dir) {
    const k = this.cfg.edgeK ?? 0;
    if (!(k > 0) || !dir) return 1;
    const upC = this.cfg.pitchComfort;
    const dnC = this.cfg.pitchEdgeDown ?? this.cfg.pitchMin;
    const p = this.pitchTarget;
    let excess = 0;
    if (dir > 0 && Number.isFinite(upC) && p > upC) excess = (p - upC) * RAD2DEG;
    else if (dir < 0 && Number.isFinite(dnC) && p < dnC) excess = (dnC - p) * RAD2DEG;
    if (excess <= 0) return 1;
    return Math.exp(-k * excess);
  }

  /**
   * 抬头阻尼：逻辑照搬第一幕（act1-phone/act1-scene/src/player.js 的 pitchLimit 那段）。
   *
   *   if (targetPitch > comfort) {
   *     targetPitch -= (targetPitch - comfort) * min(1, 1.4 * dt);   // 每帧朝舒适区回漂
   *     targetPitch  = min(targetPitch, comfort + overshoot);        // 最多只能超出这么多
   *   }
   *
   * 关键在于"阻力来自回漂，不是来自压不上去"：你能一下顶到很高的仰角，
   * 但只要不继续推，它就以 1.4/s 的速度自己滑回舒适区 —— 这就是第一幕那种
   * "抬头有重量、不鼓励一直仰着"的手感。
   *
   * ⚠ 2026-11-20：`pitchOvershoot` 那个**硬帽**只在 `edgeK = 0`（旧模式）下生效。
   *   开了指数阻尼之后不再硬停 —— 否则"越推越沉"的最后还是会撞在同一面墙上。
   *
   * 脚本镜头（set / 导演运镜 / ?pitch= 调试）期间不参与，否则会和运镜打架
   * —— 第一幕也是用 lookOverride 挡住的。
   */
  _pitchSag(d) {
    if (this._sagHold) return;
    const c = this.cfg.pitchComfort;
    const k = this.cfg.pitchReturn ?? 0;
    if (!(k > 0) || !Number.isFinite(c)) return;   // pitchReturn=0 → 退回硬夹
    if (this.pitchTarget <= c) return;
    this.pitchTarget -= (this.pitchTarget - c) * Math.min(1, k * d);
    if ((this.cfg.edgeK ?? 0) > 0) return;          // 指数阻尼模式：不做硬帽
    const cap = Math.min(this.cfg.pitchMax, c + (this.cfg.pitchOvershoot ?? 0));
    if (this.pitchTarget > cap) this.pitchTarget = cap;
  }

  /** 鼠标增量（像素）→ 目标角。fovScale = view.fov / CONFIG.fov（FOV 收窄时同步放慢）。 */
  look(dx, dy, fovScale = 1) {
    const k = (this.cfg.sens ?? 0.0022) * fovScale;
    const dyaw = dx * k;
    const raw = -dy * k;
    // 越界指数阻尼：只衰减"往边界外推"的那一半，往回拉永远全速
    const dpitch = raw * this._edgeGain(Math.sign(raw));
    this.yawTarget += dyaw;
    this.pitchTarget = this._clampPitch(this.pitchTarget + dpitch);
    this._inAng += Math.abs(dyaw) + Math.abs(dpitch);
    this._sagHold = false;          // 玩家一动鼠标，抬头阻尼立刻恢复
    if (this.smoothTime <= 0) this.sync();
  }

  /** 直接设定（导演运镜 / 调试参数 / 相机页）。绕过平滑与晃动。 */
  set(yaw, pitch) {
    if (yaw !== undefined) this.yawTarget = yaw;
    if (pitch !== undefined) this.pitchTarget = this._clampPitch(pitch);
    this._sagHold = true;          // 运镜/调试给定的机位不许被抬头阻尼拽走
    this._inAng = 0;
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

  /**
   * 每帧推进（主循环在「非 ending」时调用）。
   * @param {number} dt
   * @param {{sway?:boolean}} [opts]  sway=false 时晃动权重衰减到 0（吃面/凝视/相机页/入场/出图）
   */
  update(dt, opts = {}) {
    const d = Math.min(this.cfg.maxStep ?? 0.05, Math.max(0, dt));
    if (d <= 0) return;

    // 1) 本帧输入角速度（度/秒）：既用于平滑自适应，也用于静止判定
    const speedDeg = (this._inAng / d) * RAD2DEG;
    this._inAng = 0;

    // 1.5) 抬头阻尼：先让"目标"自己回漂，再让平滑去追它（第一幕也是这个顺序）
    this._pitchSag(d);

    // 2) 平滑
    if (this.smoothTime <= 0) {
      this.yaw = this.yawTarget;
      this.pitch = this.pitchTarget;
      this.velYaw = 0;
      this.velPitch = 0;
    } else {
      const remainDeg = (Math.abs(this.yawTarget - this.yaw) + Math.abs(this.pitchTarget - this.pitch)) * RAD2DEG;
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
    const breathPitch = breath * (s.breathAmp ?? 0.08) * D2R;

    // 双层 value noise 漂移（减掉 t=0 的值保证从 0 开始；×2 把 [0,1] 的差值拉到 [-1,1]）
    const [hzA, hzB] = s.driftHz ?? [0.06, 0.13];
    const [ampY, ampP] = s.driftAmp ?? [0.25, 0.15];
    const nA = (noise1(t * hzA) - noise1(0)) * 2;
    const nB = (noise1(t * hzB + 17.3) - noise1(17.3)) * 2;
    const driftYaw = (nA * 0.7 + nB * 0.3) * ampY;
    const driftPitch = (nB * 0.7 + nA * 0.3) * ampP;

    // 手部微颤
    const tremor = Math.sin(t * Math.PI * 2 * (s.tremorHz ?? 9)) * (s.tremorAmp ?? 0.008);

    this.swayYaw = (driftYaw + tremor * 0.5) * D2R * this.swayWeight;
    this.swayPitch = (breathPitch + driftPitch + tremor) * D2R * this.swayWeight;
  }
}
