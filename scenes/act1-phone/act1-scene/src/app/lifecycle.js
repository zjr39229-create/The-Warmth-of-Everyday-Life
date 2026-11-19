// 第一幕 · 生命周期状态机（外壳契约 §11.2 / recon 05 §2.5）
//
// 唯一职责：把「预载 / 开播 / 暂停 / 恢复 / 销毁」翻译成一组**幂等**的钩子调用；
// 不碰 DOM、不碰 THREE、不碰时钟本身（时钟由 director/clock 拥有，钩子里操作）。
//
// 状态图（单向可回退到 PAUSED，不回到 BOOT）：
//
//   BOOT ──ready()──► STANDBY ──activate()──► PLAYING ⇄ PAUSED
//     │                  │                      │
//     └────preload()─────┘                      └──dispose()──► DISPOSED
//
// 硬规则（recon 05 §2.5，违反=预载即开播 / 全场停住）：
//   1. 启动只由显式事件驱动：`activate` 消息、`#enterBtn` 点击、`?autoplay=1`；
//      **绝不从 DOM 样式推断**是否开始；
//   2. `preload` = 回到第 0 帧待机（重置），但**不能**覆盖已经开播的演出（外壳可能在就绪后
//      无条件补发一次 preload，顺序是 preload → activate，但重入/晚到必须安全）；
//   3. `activate` 幂等：首次 = 开播（t=0 起）；重入 = 不重置；暂停中 = 恢复；
//   4. `pause` = 停时间推进，**不销毁** WebGL/场景（外壳从不发 resume，但实现要幂等）；
//   5. 任何等待态都必须有超时兜底 —— 由 App 的 boot 看门狗负责（本文件只管状态）。
//
// 钩子（全部可选、全部 try/catch 隔离）：
//   onReset(reason)  preload 时：clock.seek(0) + 姿态复位 + 消息日志清空
//   onBegin(reason)  activate 首次：director.begin()（t=0）
//   onPause(reason)  pause 时：时钟暂停
//   onResume(reason) 恢复时：时钟继续
//   onDispose(reason) dispose 时：释放资源

export const PHASE = Object.freeze({
  BOOT: 'boot',
  STANDBY: 'standby',
  PLAYING: 'playing',
  PAUSED: 'paused',
  DISPOSED: 'disposed',
});

export class Lifecycle {
  /**
   * @param {object} opts
   * @param {object} [opts.hooks]  见文件头
   * @param {boolean} [opts.autoplay]  ?autoplay=1：ready 后直接开播（跳过启动层）
   */
  constructor({ hooks = {}, autoplay = false } = {}) {
    this.hooks = hooks || {};
    this.autoplay = !!autoplay;
    this.phase = PHASE.BOOT;
    this.started = false;
    this.beginCount = 0;
    this.events = [];      // 调试用：最近 16 条转移
  }

  get paused() { return this.phase === PHASE.PAUSED; }
  get disposed() { return this.phase === PHASE.DISPOSED; }
  /** 是否应继续渲染（dispose 后不再渲染；其余都渲染 —— 暂停也要保持 WebGL 画面） */
  get rendering() { return this.phase !== PHASE.DISPOSED; }

  _fire(name, reason) {
    this.events.push({ name, reason: reason || '', phase: this.phase, at: this.beginCount });
    if (this.events.length > 16) this.events.shift();
    const fn = this.hooks[name];
    if (typeof fn !== 'function') return false;
    try { fn(reason || ''); return true; } catch (e) { /* App 的 errorCount 由钩子内部处理 */ return false; }
  }

  /** 资源/模块装配完成、首帧已可渲染（boot 探针成功时调一次） */
  ready() {
    if (this.phase !== PHASE.BOOT) return false;
    this.phase = PHASE.STANDBY;
    if (this.autoplay) this.activate('autoplay');
    return true;
  }

  /**
   * 预载：回到第 0 帧待机。已开播时幂等 no-op（保护正在演的场）。
   * @returns {boolean} 是否真的执行了重置
   */
  preload(reason = '') {
    if (this.disposed || this.started) return false;
    this.phase = PHASE.STANDBY;
    this._fire('onReset', reason);
    return true;
  }

  /**
   * 开播 / 恢复。首次开播从 t=0 起；重入不重置；暂停中恢复。
   * @returns {boolean} 是否发生了状态变化
   */
  activate(reason = '') {
    if (this.disposed) return false;
    if (!this.started) {
      this.started = true;
      this.phase = PHASE.PLAYING;
      this.beginCount++;
      this._fire('onBegin', reason);
      return true;
    }
    if (this.phase === PHASE.PAUSED) {
      this.phase = PHASE.PLAYING;
      this._fire('onResume', reason);
      return true;
    }
    return false; // 已开播：重入不重置（契约 §11.2）
  }

  /** 暂停：停时间推进，不销毁任何东西。未开播时 no-op。 */
  pause(reason = '') {
    if (this.disposed || !this.started || this.phase !== PHASE.PLAYING) return false;
    this.phase = PHASE.PAUSED;
    this._fire('onPause', reason);
    return true;
  }

  /** 恢复（外壳从不发；幂等实现，供页面可见性等内部路径复用） */
  resume(reason = '') {
    if (this.disposed || this.phase !== PHASE.PAUSED) return false;
    this.phase = PHASE.PLAYING;
    this._fire('onResume', reason);
    return true;
  }

  dispose(reason = '') {
    if (this.disposed) return false;
    this.phase = PHASE.DISPOSED;
    this._fire('onDispose', reason);
    return true;
  }

  snapshot() {
    return { phase: this.phase, started: this.started, beginCount: this.beginCount, autoplay: this.autoplay };
  }
}
