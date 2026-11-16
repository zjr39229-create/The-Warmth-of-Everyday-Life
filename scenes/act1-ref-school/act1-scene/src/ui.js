import { sunTToElev } from './config.js';

export class UI {
  constructor(callbacks) {
    this.cb = callbacks;
    this.el = {
      boot: document.getElementById('boot'),
      start: document.getElementById('start'),
      enter: document.getElementById('enterBtn'),
      sun: document.getElementById('sun'),
      rail: document.getElementById('sunRail'),
      knob: document.getElementById('sunKnob'),
      fill: document.getElementById('sunFill'),
      deg: document.getElementById('sunDeg'),
    };
    this.started = false;
    this.sunT = 0.3;
    this._hideTimer = 0;
    this._dragging = false;

    this.el.enter.addEventListener('click', () => this.start());
    this.el.start.addEventListener('click', (e) => {
      if (e.target === this.el.enter) return;
      this.start();
    });
    this.el.rail.addEventListener('pointerdown', (e) => {
      this._dragging = true;
      this.el.rail.setPointerCapture(e.pointerId);
      this._setFromPointer(e);
    });
    this.el.rail.addEventListener('pointermove', (e) => {
      if (this._dragging) this._setFromPointer(e);
      this.show(true);
    });
    const up = () => { this._dragging = false; };
    this.el.rail.addEventListener('pointerup', up);
    this.el.rail.addEventListener('pointercancel', up);
    window.addEventListener('mousemove', () => {
      if (!this.started) return;
      this.show(true);
    });
  }

  setSunT(t) {
    this.sunT = Math.min(1, Math.max(0, t));
    const pct = this.sunT * 100;
    this.el.knob.style.left = pct + '%';
    this.el.fill.style.width = pct + '%';
    const elev = sunTToElev(this.sunT);
    this.el.deg.textContent = (elev >= 0 ? '+' : '') + elev.toFixed(0) + '°';
    if (this.cb.onSun) this.cb.onSun(this.sunT);
  }

  _setFromPointer(e) {
    const r = this.el.rail.getBoundingClientRect();
    const t = (e.clientX - r.left) / r.width;
    this.setSunT(t);
    this.show(true);
  }

  show(on) {
    if (!this.started) return;
    if (on) {
      this.el.sun.classList.add('show');
      clearTimeout(this._hideTimer);
      this._hideTimer = setTimeout(() => {
        // stay visible while the pointer is unlocked (user is using the slider)
        if (!this._dragging && !this.persist) this.el.sun.classList.remove('show');
      }, 2600);
    } else {
      this.el.sun.classList.remove('show');
    }
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.el.start.classList.add('gone');
    setTimeout(() => this.el.start.classList.remove('show'), 1600);
    this.show(true);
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
    this.persist = !locked;
    this.el.start.classList.toggle('gone', locked || this.started);
    if (locked && this.started) this.el.sun.classList.remove('show');
    else if (this.started) this.show(true);
  }
}
