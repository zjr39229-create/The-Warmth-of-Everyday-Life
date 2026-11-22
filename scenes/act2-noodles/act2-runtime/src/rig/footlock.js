// 脚锁（foot lock）：把支撑脚钉在地上。
//
// ⚠⚠ 2026-11-21 **默认关着**（`gait.js` 的 DEFAULTS.footLock = 0），因为这一版会让身体在
//    每次触地时"顿一下"。留在这里是因为结论值得记住，别让下一个人再走一遍。
//    实测（乐骞，逐帧根速度，标称 0.98 m/s）：
//
//      脚锁 开：中位 1.148 / p95 2.181 / 最大 **2.904** / 最小 **−0.497**（倒着走！）
//                253 帧里 100 帧偏离中位 0.35 m/s 以上，且都落在换脚前后
//      脚锁 关：中位 0.993 / p95 1.099 / 没有负速度
//
//    为什么必然如此：**一维的根位移没法同时满足两只脚**。双支撑期两只脚的"理想行程"本来就
//    差半步，取平均只是折中；一只脚一抬起（contact 变 0），平均立刻跳向另一只脚，
//    根位置就是**阶跃**。maxStep 限幅不但救不了，还把它变成"连续几帧 3 倍速"的爆发
//    （日志里 applied 在 −0.02 / +0.02 之间每帧翻面，就是在跟限幅打架）。
//    而且横向那 ~190 mm/s 它根本管不着 —— 根位移只能沿行进方向改。
//
//    正确做法（下一轮）：**速度级**而不是位置级 —— 取当前接触脚的世界速度当目标速度，
//    用时间常数 0.15 s、限幅 ±15% 把根速度平滑地拉过去，永远不让根位置跳变。
//    或者逐脚 IK，代价是姿势被拽（见下）。
//
// ★ 为什么当初不用"解腿 IK"
//   zzh-lab 的脚锁走的是两骨 IK（`lab/src/ik.js`）：把 ankle 拉到目标点、膝盖用余弦定理解。
//   我照抄过一版，实测有两个问题：
//     ① 支撑脚的**平均**速度已经和根速度对上了（实测 dpy 1.056 vs dtrav 1.032 m/s），
//        也就是说"脚在漂"这件事本来就不存在，IK 没有东西可修；
//     ② 真正脏的是**逐帧抖动**（脚踝世界速度在 ±250 mm/s 之间摆），
//        IK 去钉它 = 每帧拽腿 3~5 mm，姿势被抻变形，实测脚踝还被抬高了 7 cm。
//
//   所以当时换成"根锁"：**用行程（travel）吸收残差** ——
//     支撑脚在世界里的位置 = −(模型空间 y) + travel
//     想让它在世界里不动 → travel 跟着"模型空间后退量"走
//   数学上脚是精确钉住的（姿势一点不用动），但换脚那一下会跳，就是上面那条。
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
