// shell/wash.js — 满屏黑/白遮罩（所有转场的掩体）
//
// 契约 v0.1 §1：三处转场都经过"满屏纯色"，所以可以在纯色掩护下切场景。
// 契约 §2：wash 由外壳唯一的 rAF 驱动（不自己开 rAF、不用 CSS transition）。
//
// 对外：
//   wash.transition({ to:'black'|'white'|CSS色, duration, hold, next, outDuration, stay })
//   wash.set(color, opacity)   // 直接摆位
//   wash.update(now)           // 由 shell.js 的 rAF 每帧调用
//   wash.busy / wash.opacity / wash.color
//
// transition 语义：
//   ① duration 内 0 → 1（盖住）；② 盖住后停 hold 毫秒；
//   ③ 调用 next()（可以是 async：加载下一幕，wash 保持全实，hold 自动延长）；
//   ④ outDuration（默认 = duration）内 1 → 0（揭开）；返回 Promise。
//   next 抛错也会继续揭开，避免外壳卡死在黑屏。
//   stay:true 时不揭开（用于"黑场结束"），wash 停在纯色上，busy 归零。

const EASE = {
  linear: (t) => t,
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
};

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export class Wash {
  constructor(el) {
    this.el = el;
    this.opacity = 0;
    this.color = 'black';
    this.busy = false;
    this.phase = 'idle'; // idle | in | hold | out
    this._resolve = null;
    this._next = null;
    this._nextPending = false;
    this._duration = 0;
    this._outDuration = 0;
    this._hold = 0;
    this._holdUntil = 0;
    this._t0 = 0;
    this._ease = EASE.inOutCubic;
    this._stay = false;
    this._apply();
  }

  set(color, opacity = 1) {
    this.color = color;
    this.el.style.background = this._css(color);
    this.opacity = clamp01(opacity);
    this._apply();
    return this;
  }

  _css(color) {
    if (color === 'black') return '#000';
    if (color === 'white') return '#fff';
    return color;
  }

  _apply() {
    this.el.style.opacity = String(this.opacity);
    // 全实时才吃事件，避免不可见遮罩挡住 iframe（其实 wash 永久 pointer-events:none，这里只是兜底）
    this.el.style.pointerEvents = 'none';
  }

  get isCovering() {
    return this.opacity > 0.999;
  }

  /**
   * @param {object} opts
   * @param {'black'|'white'|string} opts.to
   * @param {number} opts.duration   盖住 + 揭开各自时长（ms）
   * @param {number} opts.hold       全实额外停留（ms）
   * @param {Function} opts.next     全实时调用，可返回 Promise（加载下一幕）
   * @param {number} opts.outDuration 揭开时长，默认 = duration
   * @param {boolean} opts.stay      不揭开，停在纯色上（黑场结束）
   */
  transition({ to = 'black', duration = 800, hold = 0, next = null, outDuration = null, stay = false } = {}) {
    if (this.busy) {
      return Promise.reject(new Error('[wash] 上一个转场还没结束'));
    }
    this.busy = true;
    this.color = to;
    this.el.style.background = this._css(to);
    this._duration = Math.max(0, Number(duration) || 0);
    this._outDuration = outDuration == null ? this._duration : Math.max(0, Number(outDuration) || 0);
    this._hold = Math.max(0, Number(hold) || 0);
    // 从「已经全实」（例如黑场结束后再转场）开始时不需要再淡入，否则会先闪一下透明
    if (this.opacity > 0.999) this._duration = 0;
    this._holdUntil = 0;
    this._next = next;
    this._nextPending = false;
    this._stay = !!stay;
    this._t0 = performance.now();
    this.phase = 'in';
    this._apply();

    return new Promise((resolve) => {
      this._resolve = resolve;
    });
  }

  /** 由 shell.js 的唯一 rAF 每帧调用 */
  update(now) {
    if (!this.busy) return;
    const ease = this._ease;

    if (this.phase === 'in') {
      const k = this._duration > 0 ? clamp01((now - this._t0) / this._duration) : 1;
      this.opacity = ease(k);
      if (k >= 1) {
        this.opacity = 1;
        this.phase = 'hold';
        this._holdUntil = now + this._hold;
        this._apply();
        this._beginNext();
      }
      this._apply();
      return;
    }

    if (this.phase === 'hold') {
      if (!this._nextPending && now >= this._holdUntil) {
        this.phase = 'out';
        this._t0 = now;
      }
      return;
    }

    if (this.phase === 'out') {
      if (this._stay) {
        this.opacity = 1;
        this._finish();
        return;
      }
      const k = this._outDuration > 0 ? clamp01((now - this._t0) / this._outDuration) : 1;
      this.opacity = 1 - ease(k);
      if (k >= 1) {
        this.opacity = 0;
        this._finish();
      }
      this._apply();
    }
  }

  _beginNext() {
    const next = this._next;
    this._next = null;
    if (!next) {
      this.phase = 'out';
      this._t0 = performance.now();
      return;
    }
    let ret;
    try {
      ret = next();
    } catch (e) {
      console.error('[wash] next() 抛错，继续揭开', e);
      this.phase = 'out';
      this._t0 = performance.now();
      return;
    }
    if (ret && typeof ret.then === 'function') {
      this._nextPending = true;
      ret
        .catch((e) => console.error('[wash] next() 异步失败，继续揭开', e))
        .then(() => {
          this._nextPending = false;
          // next 期间保持全实；加载完成后直接进入揭开
          this.phase = 'out';
          this._t0 = performance.now();
        });
    }
  }

  _finish() {
    this.busy = false;
    this.phase = 'idle';
    this._nextPending = false;
    this._apply();
    const r = this._resolve;
    this._resolve = null;
    if (r) r({ color: this.color, stay: this._stay });
  }

  /** 调试/兜底：立刻全实（不转场） */
  force(color = 'black') {
    if (this.busy) return;
    this.color = color;
    this.el.style.background = this._css(color);
    this.opacity = 1;
    this.phase = 'idle';
    this._apply();
  }

  /** 立刻揭开 */
  clear() {
    if (this.busy) return;
    this.opacity = 0;
    this._apply();
  }
}
