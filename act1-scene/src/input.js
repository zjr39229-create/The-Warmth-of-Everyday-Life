export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.locked = false;
    this.enabled = false;
    // 键盘交互开关：和"鼠标可用"同步，开场动画结束、手机弹出后才打开。
    // 之前键盘监听是全局的，页面一加载 WASD/QE 就能用，这是个 bug。
    this.keysEnabled = false;
    this.onLockChange = null;
    this.onFirstInteract = null;
    this._interacted = false;

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') return;
      if (!this.keysEnabled) return;
      this.keys.add(e.code);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX || 0;
      this.mouseDY += e.movementY || 0;
    });

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      document.body.classList.toggle('showcursor', !this.locked);
      if (this.locked && !this._interacted) {
        this._interacted = true;
        this.onFirstInteract && this.onFirstInteract();
      }
      if (this.onLockChange) this.onLockChange(this.locked);
    });
  }

  lock() {
    if (!this.enabled) return;
    // requestPointerLock 在没有用户手势时会异步拒绝，这里把 promise 吞掉，
    // 避免控制台报 "A user gesture is required"。玩家点一下画布即可恢复。
    try {
      const p = this.canvas.requestPointerLock?.({ unadjustedMovement: true });
      if (p && p.catch) {
        p.catch(() => {
          try {
            const q = this.canvas.requestPointerLock?.();
            if (q && q.catch) q.catch(() => {});
          } catch (e) { /* ignore */ }
        });
      }
    } catch (e) { /* ignore */ }
  }

  consumeMouse() {
    const d = { x: this.mouseDX, y: this.mouseDY };
    this.mouseDX = 0;
    this.mouseDY = 0;
    return d;
  }

  down(code) { return this.keysEnabled && this.keys.has(code); }
}
