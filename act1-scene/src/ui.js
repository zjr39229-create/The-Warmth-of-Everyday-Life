// 开场 UI：加载提示 + 进入按钮。
// 太阳滑杆已移除 —— 世界时间现在由电量驱动（story.js），不再手动调。

export class UI {
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.el = {
      boot: document.getElementById('boot'),
      start: document.getElementById('start'),
      enter: document.getElementById('enterBtn'),
    };
    this.started = false;

    if (this.el.enter) this.el.enter.addEventListener('click', () => this.start());
    if (this.el.start) {
      this.el.start.addEventListener('click', (e) => {
        if (e.target === this.el.enter) return;
        this.start();
      });
    }
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.el.start.classList.add('gone');
    setTimeout(() => this.el.start.classList.remove('show'), 1600);
    if (this.cb.onStart) this.cb.onStart();
  }

  showStartOverlay() {
    this.el.start.classList.add('show');
  }

  hideBoot() {
    this.el.boot.classList.add('gone');
    setTimeout(() => { this.el.boot.style.display = 'none'; }, 1400);
  }

  setLocked(locked) {
    this.el.start.classList.toggle('gone', locked || this.started);
  }
}
