// 视角控制器：把「输入目标」和「相机实际朝向」分开。
//
// S1（本次）：只做结构，smoothTime = 0 时与旧的 `lookBy` 完全等价 ——
//   鼠标增量写 target，立刻 sync 到 view，行为逐像素不变。
// S2 在这里加临界阻尼平滑，S3 加静止晃动，软边界也在 look() 里做；
// 主循环与各个调试入口只跟这个对象打交道，不再直接改 view.yaw/pitch。
//
// 为什么必须分开：`view.pitch` 每帧被主循环覆盖、`view.yaw` 又被 director 的
// aim/dolly 与四个调试参数直接写。不先立一个中间层，平滑没法只作用于鼠标。
export class LookController {
  /**
   * @param {{yaw:number, pitch:number}} view  相机模型（View 实例）
   * @param {{sens:number, pitchMin:number, pitchMax:number}} cfg  来自 CONFIG.look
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
    this.velYaw = 0;      // S2 用
    this.velPitch = 0;
    this.smoothTime = 0;  // 0 = 无平滑（S1 的等价模式）
    this.sync();
  }

  _clampPitch(p) {
    const { pitchMin, pitchMax } = this.cfg;
    return Math.max(pitchMin, Math.min(pitchMax, p));
  }

  /** 鼠标增量（像素）→ 目标角。fovScale = view.fov / CONFIG.fov（FOV 收窄时同步放慢）。 */
  look(dx, dy, fovScale = 1) {
    const k = (this.cfg.sens ?? 0.0022) * fovScale;
    this.yawTarget += dx * k;
    this.pitchTarget = this._clampPitch(this.pitchTarget - dy * k);
    if (this.smoothTime <= 0) this.sync();
  }

  /** 直接设定（导演运镜 / 调试参数 / 相机页）。绕过平滑，防止推镜被拖慢。 */
  set(yaw, pitch) {
    if (yaw !== undefined) this.yawTarget = yaw;
    if (pitch !== undefined) this.pitchTarget = this._clampPitch(pitch);
    this.sync();
  }

  /** 目标直接落到相机。S1 的 look()/set() 都走这里。 */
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
    this.sync();   // S2 会替换成临界阻尼
  }
}
