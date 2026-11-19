// 回复输入条：DOM input（IME 原生），锚在场景世界坐标里（不是屏幕底部）。
// 真的键盘输入 → 回车发送。中文输入法候选用 compositionstart/end 守卫。
import { emit, AUDIO } from '../core/bus.js';

export class ReplyBar {
  constructor({ el, input, hintEl, camera, onSend, onTyping }) {
    this.el = el;
    this.input = input;
    this.hintEl = hintEl;
    this.camera = camera;
    this.onSend = onSend;
    this.onTyping = onTyping;
    this.anchor = [0, 0, 0];
    this.active = false;
    this.sent = false;
    this.composing = false;
    this._lastTyping = 0;
    this._bind();
  }

  _bind() {
    const inp = this.input;
    inp.addEventListener('input', () => {
      inp.classList.toggle('has', inp.value.length > 0);
      const now = performance.now();
      if (now - this._lastTyping > 30) {
        this._lastTyping = now;
        emit(AUDIO.TYPING, { count: inp.value.length });
        if (this.onTyping) this.onTyping(inp.value);
      }
    });
    inp.addEventListener('compositionstart', () => { this.composing = true; });
    inp.addEventListener('compositionend', () => { this.composing = false; });
    inp.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      if (this.composing || e.isComposing) return; // 输入法确认键，不发送
      e.preventDefault();
      this.commit();
    });
    // 兜底：输入框没拿到焦点时，玩家直接敲键盘 → 先把焦点拿回来
    this._windowKey = (e) => {
      if (!this.active || this.sent) return;
      if (document.activeElement === inp) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      inp.focus();
      if (e.key.length === 1) {
        inp.value += e.key;
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        e.preventDefault();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        this.commit();
      }
    };
    window.addEventListener('keydown', this._windowKey);
  }

  setAnchor(world) {
    this.anchor = world.slice();
  }

  show() {
    this.active = true;
    this.el.setAttribute('aria-hidden', 'false');
    this.el.classList.add('on');
    this.el.classList.remove('done');
    this.input.disabled = false;
    setTimeout(() => this.focus(), 40);
  }

  focus() {
    if (!this.active || this.sent) return;
    try { this.input.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }

  hide() {
    this.active = false;
    this.el.setAttribute('aria-hidden', 'true');
    this.el.classList.remove('on');
    this.el.classList.add('done');
    try { this.input.blur(); } catch (e) { /* ignore */ }
  }

  commit() {
    if (!this.active || this.sent) return;
    const text = this.input.value.trim();
    if (!text) return;
    this.sent = true;
    this.input.disabled = true;
    emit(AUDIO.SEND, { text });
    if (this.onSend) this.onSend(text);
  }

  /** 每帧投影（角尺寸恒定，基准 720p / 0.32 m） */
  update(W, H) {
    const pr = this.camera.project(this.anchor, W, H);
    if (pr.behind) { this.el.style.display = 'none'; return; }
    this.el.style.display = '';
    const s = (H / 720) * (0.32 / Math.max(0.12, pr.z));
    this.el.style.left = pr.x.toFixed(1) + 'px';
    this.el.style.top = pr.y.toFixed(1) + 'px';
    this.el.style.transform = `translate(-50%, -50%) scale(${s.toFixed(4)})`;
  }
}
