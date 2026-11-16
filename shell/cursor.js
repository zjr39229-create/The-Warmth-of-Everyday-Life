// shell/cursor.js — 全片唯一鼠标指示器：白色 1px 圆环
//
// 契约 v0.1 §7：外壳唯一实现，白色 1px，pointer-events:none；
//   指针锁定时钉在屏幕中心，未锁定时跟随鼠标。
//
// 关键点：iframe 全屏后，外壳自己的 document 收不到 mousemove。
// 所以 shell.js 在每次 iframe load 后把本模块的监听注入到该 iframe 的 document
// （同源，不改三幕任何文件）。x/y 用的是 iframe 视口坐标 = 覆盖层坐标（都是全屏）。
//
// 对外：
//   cursor.observeDocument(doc)  // 注入 mousemove / pointerlockchange / mouseleave
//   cursor.setLocked(bool)
//   cursor.move(x, y)
//   cursor.setEnabled(bool)      // 开发控制台开关
//   cursor.tick()                // 由 shell 唯一 rAF 调用，批量写 transform

export class Cursor {
  constructor(el) {
    this.el = el;
    this.enabled = true;
    this.locked = false;
    this.x = window.innerWidth / 2;
    this.y = window.innerHeight / 2;
    this._dirty = true;
    this._observers = [];
    this._smooth = false;
    this._apply();
  }

  /**
   * 给一个同源 iframe document 注入监听。
   * 幂等：同一个 doc 只注入一次。
   */
  observeDocument(doc) {
    if (!doc || this._observers.some((o) => o.doc === doc)) return;
    const onMove = (e) => {
      if (this.locked) return;
      this.move(e.clientX, e.clientY);
    };
    const onLock = () => {
      this.setLocked(doc.pointerLockElement != null);
    };
    const onLeave = () => {
      /* 离开窗口时保持最后位置，不做特殊处理 */
    };
    doc.addEventListener('mousemove', onMove, { passive: true });
    doc.addEventListener('pointerlockchange', onLock);
    doc.addEventListener('mouseleave', onLeave);
    this._observers.push({ doc, onMove, onLock, onLeave });
  }

  unobserveAll() {
    for (const o of this._observers) {
      try {
        o.doc.removeEventListener('mousemove', o.onMove);
        o.doc.removeEventListener('pointerlockchange', o.onLock);
        o.doc.removeEventListener('mouseleave', o.onLeave);
      } catch (e) {
        /* doc 可能已经被销毁 */
      }
    }
    this._observers = [];
  }

  setLocked(locked) {
    if (this.locked === !!locked) return;
    this.locked = !!locked;
    this._smooth = true;
    this._dirty = true;
    this.el.classList.toggle('locked', this.locked);
    // 锁定瞬间：钉到中心
    if (this.locked) {
      this.x = window.innerWidth / 2;
      this.y = window.innerHeight / 2;
    }
  }

  move(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    this.x = x;
    this.y = y;
    this._smooth = false;
    this._dirty = true;
  }

  setEnabled(v) {
    this.enabled = !!v;
    this.el.classList.toggle('off', !this.enabled);
    document.documentElement.classList.toggle('no-ring-cursor', !this.enabled);
    if (this.enabled) this._dirty = true;
  }

  /** 由 shell 唯一 rAF 调用 */
  tick() {
    if (!this.enabled) return;
    if (this.locked) {
      // 锁定时窗口尺寸可能变了，保持居中
      this.x = window.innerWidth / 2;
      this.y = window.innerHeight / 2;
      this._dirty = true;
    }
    if (!this._dirty) return;
    this._dirty = false;
    this.el.classList.toggle('snap', this._smooth && this.locked);
    this.el.style.transform = `translate3d(${this.x}px, ${this.y}px, 0)`;
  }

  _apply() {
    this.el.classList.toggle('off', !this.enabled);
    this.el.style.transform = `translate3d(${this.x}px, ${this.y}px, 0)`;
  }
}
