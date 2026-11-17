// 视角控制器：把「输入目标」和「相机实际朝向」分开。
//
// S1：结构（smoothTime = 0 时与旧的 `lookBy` 完全等价）。
// S2：临界阻尼平滑 + 自适应 + dt clamp。
//   · 临界阻尼（Unity SmoothDamp 同款）→ 起步有加速、到位有刹车、不过冲；
//   · 自适应：本帧输入角速度超过 fastSpeed 时缩短 smoothTime，甩头不迟钝；
//   · dt clamp：切后台/掉帧回来时一帧最多推进 maxStep，不会"瞬移到位"。
//   `?smooth=0` 回到 S1 行为，`?smooth=0.2` 可以实时试更重的阻尼。
//
// 为什么必须分开：`view.pitch` 每帧被主循环覆盖、`view.yaw` 又被 director 的
// aim/dolly 与四个调试参数直接写。不先立一个中间层，平滑没法只作用于鼠标。
const RAD2DEG = 180 / Math.PI;

/** 临界阻尼弹簧。返回 [新位置, 新速度]。smoothTime 越小越快。 */
function smoothDamp(cur, target, vel, smoothTime, dt) {
  const omega = 2 / Math.max(smoothTime, 1e-4);
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = cur - target;
  const temp = (vel + omega * change) * dt;
  let newVel = (vel - omega * temp) * exp;
  let out = target + (change + temp) * exp;
  // 不越过目标（数值上防过冲）
  if ((target - cur) * (out - target) > 0) {
    out = target;
    newVel = 0;
  }
  return [out, newVel];
}

export class LookController {
  /**
   * @param {{yaw:number, pitch:number}} view  相机模型（View 实例）
   * @param {{sens:number, pitchMin:number, pitchMax:number, smoothTime?:number}} cfg  CONFIG.look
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
    this._inAng = 0;                         // 本帧累积的输入角（弧度），update 里换算速度
    this.sync();
  }

  _clampPitch(p) {
    const { pitchMin, pitchMax } = this.cfg;
    return Math.max(pitchMin, Math.min(pitchMax, p));
  }

  /** 鼠标增量（像素）→ 目标角。fovScale = view.fov / CONFIG.fov（FOV 收窄时同步放慢）。 */
  look(dx, dy, fovScale = 1) {
    const k = (this.cfg.sens ?? 0.0022) * fovScale;
    const dyaw = dx * k;
    const dpitch = -dy * k;
    this.yawTarget += dyaw;
    this.pitchTarget = this._clampPitch(this.pitchTarget + dpitch);
    this._inAng += Math.abs(dyaw) + Math.abs(dpitch);
    if (this.smoothTime <= 0) this.sync();
  }

  /** 直接设定（导演运镜 / 调试参数 / 相机页）。绕过平滑，防止推镜被拖慢。 */
  set(yaw, pitch) {
    if (yaw !== undefined) this.yawTarget = yaw;
    if (pitch !== undefined) this.pitchTarget = this._clampPitch(pitch);
    this._inAng = 0;
    this.sync();
  }

  /** 目标直接落到相机（无平滑时的路径，以及 set() 之后）。 */
  sync() {
    this.yaw = this.yawTarget;
    this.pitch = this.pitchTarget;
    this.velYaw = 0;
    this.velPitch = 0;
    this.view.yaw = this.yaw;
    this.view.pitch = this.pitch;
  }

  /** 每帧推进（主循环调用，且只在非 ending 时调用）。 */
  update(dt) {
    if (this.smoothTime <= 0) { this.sync(); return; }
    const d = Math.min(this.cfg.maxStep ?? 0.05, Math.max(0, dt));
    if (d <= 0) return;

    // 自适应：两种信号取较大者。
    //  ① 输入角速度（持续甩头时一直高）  ② 剩余角度（单次大甩、松手后仍然大）
    // 只用①会让"甩一下然后松手"在第二帧就变回慢速；只用②会让持续慢速拖拽一直重。
    const speedDeg = (this._inAng / d) * RAD2DEG;
    this._inAng = 0;
    const remainDeg = (Math.abs(this.yawTarget - this.yaw) + Math.abs(this.pitchTarget - this.pitch)) * RAD2DEG;
    const kSpeed = Math.min(1, speedDeg / (this.cfg.fastSpeed ?? 900));
    const kRemain = Math.min(1, remainDeg / (this.cfg.fastRange ?? 15));
    const k = Math.max(kSpeed, kRemain);
    const st = this.smoothTime + ((this.cfg.smoothTimeFast ?? this.smoothTime) - this.smoothTime) * k;

    const [ny, vy] = smoothDamp(this.yaw, this.yawTarget, this.velYaw, st, d);
    const [np, vp] = smoothDamp(this.pitch, this.pitchTarget, this.velPitch, st, d);
    this.yaw = ny; this.velYaw = vy;
    this.pitch = np; this.velPitch = vp;
    this.view.yaw = this.yaw;
    this.view.pitch = this.pitch;
  }
}
