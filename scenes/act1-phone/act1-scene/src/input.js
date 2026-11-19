// 第一幕 · 输入（键盘 + pointer lock + 鼠标增量）
//
// 职责（契约 §5 / §11）：
//   · 只做"原始输入采集"：keys(Set) / mouseDX/DY / locked / enabled / keysEnabled；
//   · pointer lock 的请求与自愈（丢锁后点击画面继续；requestPointerLock 失败静默降级）；
//   · **不做**任何视角/手机逻辑（鼠标拆分唯一发生在 phone/control.js 的 preUpdate）。
//
// 接口（只读门禁 + 旧脚本依赖，名字不能变）：
//   new Input(canvas, { win, doc })
//   input.keys(Set) / keysEnabled / enabled / locked / down(code)
//   input.consumeMouse() → {x,y}   （**热路径零分配**：返回复用的对象；读走即清零）
//   input.lock() / requestLock()   请求指针锁（无用户手势时被浏览器拒绝 → 下一帧点击自愈）
//   input.onLockChange(locked)     App/UI 写启动层/锁丢失提示
//   input.onFirstInteract()        首次拿到锁（吃掉一次光标跳变）
//
// 与旧实现的差异（有意）：
//   · 删除 Q/E 相关的一切（本幕无按键交互；键盘只用于 WASD/方向键）；
//   · 鼠标增量不再在 Input 里做任何缩放/分配；
//   · 点击自愈内置（不再要求 main.js 额外加 document click 监听，但重复调用是安全的）。

const PREVENT_CODES = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'];

export class Input {
  constructor(canvas, { win = null, doc = null } = {}) {
    this.win = win || (typeof window !== 'undefined' ? window : null);
    this.doc = doc || (typeof document !== 'undefined' ? document : null);
    this.canvas = canvas || (this.doc ? this.doc.getElementById('view') : null);

    this.keys = new Set();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.locked = false;
    this.enabled = false;      // 是否允许请求指针锁（点进入后 true）
    this.keysEnabled = false;  // 键盘是否生效（演出/过场/加载期间 false）

    this.onLockChange = null;
    this.onFirstInteract = null;
    this._interacted = false;
    this._lastLockAttempt = -1e9;
    this._mouseOut = { x: 0, y: 0 };  // consumeMouse 复用对象（热路径零分配）
    // 指针锁诊断（verify-pointerlock 门禁/排障用；不进游戏逻辑）
    this.lockAttempts = 0;
    this.lockErrors = 0;
    this._retryScheduled = false;

    this._handlers = [];
    this._listen(this.win, 'keydown', (e) => this._onKeyDown(e));
    this._listen(this.win, 'keyup', (e) => this._onKeyUp(e));
    this._listen(this.win, 'blur', () => this.keys.clear());
    this._listen(this.doc, 'mousemove', (e) => this._onMouseMove(e));
    this._listen(this.doc, 'pointerlockchange', () => this._onLockChange());
    this._listen(this.doc, 'pointerlockerror', () => this._onLockError());
    // 指针锁丢失自愈：任何点击都能重新拿到锁（不只 canvas；手机是独立 canvas/DOM 层）
    this._listen(this.doc, 'click', () => this._selfHeal());
  }

  _listen(target, type, fn) {
    if (!target || typeof target.addEventListener !== 'function') return false;
    try { target.addEventListener(type, fn); this._handlers.push([target, type, fn]); return true; }
    catch (e) { return false; }
  }

  _onKeyDown(e) {
    if (!e) return;
    if (e.code === 'Escape') return;
    if (!this.keysEnabled) return;
    this.keys.add(e.code);
    if (PREVENT_CODES.includes(e.code) && typeof e.preventDefault === 'function') e.preventDefault();
  }

  _onKeyUp(e) {
    if (!e) return;
    this.keys.delete(e.code);
  }

  _onMouseMove(e) {
    if (!this.locked || !e) return;
    this.mouseDX += e.movementX || 0;
    this.mouseDY += e.movementY || 0;
  }

  _onLockChange() {
    const doc = this.doc;
    if (!doc) return;
    this.locked = doc.pointerLockElement === this.canvas;
    if (!this.locked) {
      this.keys.clear();
      this.consumeMouse();
    }
    try {
      if (doc.body) doc.body.classList.toggle('showcursor', !this.locked);
    } catch (e) { /* noop */ }
    if (this.locked && !this._interacted) {
      this._interacted = true;
      if (typeof this.onFirstInteract === 'function') {
        try { this.onFirstInteract(); } catch (e) { /* 隔离 */ }
      }
    }
    if (typeof this.onLockChange === 'function') {
      try { this.onLockChange(this.locked); } catch (e) { /* 隔离 */ }
    }
  }

  /** 丢锁后点击画面继续（节流，避免与旧 main.js 的 document click 重复请求） */
  _selfHeal() {
    if (!this.enabled || this.locked) return;
    const now = nowMs();
    if (now - this._lastLockAttempt < 120) return;
    this.lock();
  }

  /**
   * pointerlockerror：浏览器拒绝（常见于 `unadjustedMovement` 在某些平台不支持，
   * 或首帧尚未完成合成）。此时**降级为普通 requestPointerLock() 重试一次**；
   * 用户激活（transient activation）在数秒内仍有效，所以这次重试通常能成功。
   */
  _onLockError() {
    this.lockErrors++;
    if (!this.enabled || this.locked || this._retryScheduled) return;
    this._retryScheduled = true;
    const retry = () => {
      this._retryScheduled = false;
      if (this.enabled && !this.locked) this.lock(true);
    };
    if (typeof setTimeout === 'function') setTimeout(retry, 150);
  }

  /**
   * 请求指针锁（异步拒绝被吞；点击自愈）。
   * @param {boolean} [plain] true = 不用 unadjustedMovement 选项（兼容降级路径）
   */
  lock(plain = false) {
    if (!this.enabled || this.locked) return false;
    this._lastLockAttempt = nowMs();
    this.lockAttempts++;
    const canvas = this.canvas;
    if (!canvas || typeof canvas.requestPointerLock !== 'function') return false;
    try {
      if (plain) {
        const q = canvas.requestPointerLock();
        if (q && typeof q.catch === 'function') q.catch(() => {});
        return true;
      }
      const p = canvas.requestPointerLock({ unadjustedMovement: true });
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          try {
            const q = canvas.requestPointerLock();
            if (q && typeof q.catch === 'function') q.catch(() => {});
          } catch (e) { /* 忽略：点击自愈 */ }
        });
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  /** 兼容别名（旧代码/测试用） */
  requestLock() { return this.lock(); }

  /** 取走本帧鼠标增量。返回**复用对象**（值已拷入，调用方立刻读走；不要长期持有）。 */
  consumeMouse() {
    const out = this._mouseOut;
    out.x = this.mouseDX;
    out.y = this.mouseDY;
    this.mouseDX = 0;
    this.mouseDY = 0;
    return out;
  }

  /** 键盘按键查询（只在 keysEnabled 时生效） */
  down(code) {
    return this.keysEnabled && this.keys.has(code);
  }

  snapshot() {
    return {
      locked: this.locked,
      enabled: this.enabled,
      keysEnabled: this.keysEnabled,
      keys: Array.from(this.keys),
      mouse: { x: this.mouseDX, y: this.mouseDY },
      lockAttempts: this.lockAttempts,
      lockErrors: this.lockErrors,
    };
  }
}

function nowMs() {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
}
