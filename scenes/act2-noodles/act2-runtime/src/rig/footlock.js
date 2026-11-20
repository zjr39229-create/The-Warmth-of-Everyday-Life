// 脚锁（foot lock）：把支撑脚钉在地上。
//
// ★ 为什么是"改行程"而不是"解腿 IK"
//   zzh-lab 的脚锁走的是两骨 IK（`lab/src/ik.js`）：把 ankle 拉到目标点、膝盖用余弦定理解。
//   我们照抄过一版，实测有两个问题：
//     ① 支撑脚的**平均**速度已经和根速度对上了（实测 dpy 1.056 vs dtrav 1.032 m/s），
//        也就是说"脚在漂"这件事本来就不存在，IK 没有东西可修；
//     ② 真正脏的是**逐帧抖动**（30 fps 片段在 60 fps 上采样，脚踝世界速度在 ±250 mm/s 之间摆），
//        IK 去钉它 = 每帧拽腿 3~5 mm，姿势被抻变形，实测脚踝还被抬高了 7 cm。
//
//   所以这里换成"根锁"：**用行程（travel）吸收残差**。
//     支撑脚在世界里的位置 = −(模型空间 y) + travel
//     想让它在世界里不动 → travel 跟着"模型空间后退量"走
//   这样脚在世界里是**精确**钉住的（不是近似），而代价只是身体每帧挪几毫米 —— 看不出来，
//   而且它沿着行进方向，和"人走路时身体本来就在前后微动"是同一种运动。姿势一点不变。
//
// 语义（和 zzh-lab 的接触相处理一致）：
//   · 一只脚进入接触相：记下 (y0, travel0)，权重从 0 缓到 1（ease，默认 0.08 s）；
//   · 接触相里：ideal = travel0 + (y − y0)，多只脚同时接触就按权重取平均（双支撑的折中）；
//   · 离开接触相：权重缓回 0，不再参与（免得用摆动脚反推身体）。
//
// 单测口径（`?gait=check`）：支撑相内脚踝的**净位移 / 时长** 才是"滑步"；
// 逐帧 |Δ| 的 RMS 是"抖动"，两条分开报（合成一个数会把采样抖动当成滑步）。
const mkSide = () => ({ on: false, w: 0, y0: 0, t0: 0 });

export class FootLock {
  constructor() {
    this.L = mkSide();
    this.R = mkSide();
    this.applied = 0;    // 这一帧行程被修正了多少（米，带符号）
    this.active = 0;     // 这一帧有几只脚在锁（0..2）
  }

  reset() {
    Object.assign(this.L, mkSide());
    Object.assign(this.R, mkSide());
    this.applied = 0;
    this.active = 0;
    return this;
  }

  /**
   * @param {object} o { footY:{L,R}, contact:{L,R}, travel, dt, ease, maxStep }
   * @returns {number|null} 修正后的 travel（没有任何脚在接触相时返回 null，调用方保持原样）
   */
  update(o) {
    const dt = o.dt || 0;
    const maxStep = o.maxStep ?? 0.02;       // 每帧最多挪多少米（只在换脚时兜底，正常是亚毫米）
    let sw = 0, si = 0;
    this.active = 0;

    for (const side of ['L', 'R']) {
      const s = this[side];
      const contact = !!(o.contact && o.contact[side]);
      const y = o.footY ? o.footY[side] : undefined;
      if (!Number.isFinite(y)) { s.on = false; s.w = 0; continue; }
      if (!contact) {
        // ⚠ 一离开接触相就**立刻**退出，不做权重衰减：
        //   衰减期里这只脚已经抬起来往前摆了，它的"理想行程"会飞快往回走，
        //   还留在平均里就会把身体往回拽（实测：支撑脚反而滑得更厉害，327 mm/s）。
        s.on = false; s.w = 0;
        continue;
      }
      if (!s.on) { s.on = true; s.y0 = y; s.t0 = o.travel; s.w = 0; }
      s.w += (1 - s.w) * (dt > 0 ? Math.min(1, dt / Math.max(1e-3, o.ease ?? 0.08)) : 1);
      const ideal = s.t0 + (y - s.y0);       // 让这只脚在世界里不动的行程
      sw += s.w; si += s.w * ideal;
      this.active++;
    }
    if (sw < 1e-4) { this.applied = 0; return null; }
    const target = si / sw;
    // 换脚（单支撑↔双支撑）时 target 会跳几毫米；限速比它慢慢过去，别让身体抖
    const delta = Math.max(-maxStep, Math.min(maxStep, target - o.travel));
    this.applied = delta;
    return o.travel + delta;
  }
}
