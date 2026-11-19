// 第一幕 · 启动层 / 加载层 / 指针锁提示的 DOM 状态机（外壳探针兼容）
//
// 职责（唯一落点）：
//   · #boot：加载中 → .gone（opacity 0）→ 1400ms 后 display:none（外壳探针要求"最终不可见"）；
//   · #start：就绪后加 .show（外壳就绪探针硬判据）；开播后加 .gone 并延时移除 .show；
//   · #enterBtn：可被程序化 .click() 一次即开播；**永不 disabled**（外壳只点一次、不重试）；
//   · 指针锁丢失提示：body.lock-lost（"点击画面 继续"，page.html 里的 ::after）；
//   · 本文件不碰 canvas 的 display（recon 05 §2.3：display:none 会丢 WebGL 上下文）。
//
// 不变量：
//   1. "是否开播"只由显式点击/activate 消息驱动，绝不从 DOM 样式反推（recon 05 §2.5）；
//   2. 本文件是 #start/#boot 的**唯一** classList 写者；App 只调方法、不直接改类名；
//   3. 任何 DOM 缺失都静默降级（无头/测试环境不崩）。

const BOOT_FADE_MS = 340;
const START_FADE_MS = 420;

export class UI {
  constructor({ onStart = null, win = null, doc = null } = {}) {
    this.win = win || (typeof window !== 'undefined' ? window : null);
    this.doc = doc || (typeof document !== 'undefined' ? document : null);
    this.onStart = onStart;
    this.started = false;
    this.locked = false;
    this.bootHidden = false;
    this.el = {
      boot: this._el('boot'),
      start: this._el('start'),
      enter: this._el('enterBtn'),
    };

    // 契约：进入按钮/启动层都可以单击进入（整层可点；命中 #start 任意位置都行）
    if (this.el.enter) {
      try { this.el.enter.removeAttribute('disabled'); } catch (e) { /* noop */ }
      this.el.enter.addEventListener('click', (ev) => {
        try { ev.stopPropagation(); } catch (e) { /* noop */ }
        this.start('enterBtn');
      });
    }
    if (this.el.start) {
      this.el.start.addEventListener('click', (ev) => {
        if (ev && ev.target === this.el.enter) return; // 按钮自己的监听已处理
        this.start('startLayer');
      });
    }
  }

  _el(id) {
    try { return this.doc ? this.doc.getElementById(id) : null; } catch (e) { return null; }
  }

  /** 唯一开播入口（幂等）：#enterBtn / #start 点击、App 程序化调用 */
  start(source = 'enter') {
    if (this.started) return false;
    this.started = true;
    this.hideStart();
    if (typeof this.onStart === 'function') {
      try { this.onStart(source); } catch (e) { /* App 内部已隔离，这里再兜一层 */ }
    }
    return true;
  }

  /** 就绪：显示「点击进入」（外壳探针要求 #start 带 .show） */
  showStartOverlay() {
    const s = this.el.start;
    if (!s) return false;
    s.classList.remove('gone');
    s.classList.add('show');
    try { s.style.display = ''; } catch (e) { /* noop */ }
    return true;
  }

  /** 开播：淡出启动层，期间由 .gone 释放输入。 */
  hideStart() {
    const s = this.el.start;
    if (!s) return false;
    s.classList.add('gone');
    if (typeof setTimeout === 'function') {
      setTimeout(() => {
        try { if (s.classList.contains('gone')) s.classList.remove('show'); } catch (e) { /* noop */ }
      }, START_FADE_MS);
    }
    return true;
  }

  /** 加载完成：隐藏 #boot（先淡出，再 display:none —— 外壳探针两种判据都满足） */
  hideBoot() {
    const b = this.el.boot;
    if (!b) { this.bootHidden = true; return false; }
    b.classList.add('gone');
    this.bootHidden = true;
    if (typeof setTimeout === 'function') {
      setTimeout(() => {
        try { b.style.display = 'none'; b.classList.add('hidden'); } catch (e) { /* noop */ }
      }, BOOT_FADE_MS);
    }
    return true;
  }

  /** 指针锁状态：拿到锁 → 启动层彻底收起 */
  setLocked(locked) {
    this.locked = !!locked;
    const s = this.el.start;
    if (!s) return false;
    s.classList.toggle('gone', !!locked || this.started);
    return true;
  }

  /** 锁丢失/恢复提示（body.lock-lost；App 在 input.onLockChange 里调用） */
  setLockLost(lost) {
    try {
      if (this.doc && this.doc.body) this.doc.body.classList.toggle('lock-lost', !!lost);
      return true;
    } catch (e) { return false; }
  }

  snapshot() {
    const s = this.el.start, b = this.el.boot;
    return {
      started: this.started,
      locked: this.locked,
      bootHidden: this.bootHidden,
      startClasses: s ? s.className : null,
      bootClasses: b ? b.className : null,
    };
  }
}
