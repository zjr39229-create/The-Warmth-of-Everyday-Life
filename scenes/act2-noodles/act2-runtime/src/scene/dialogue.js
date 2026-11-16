// U23：NPC 台词队列 —— 多条并存、各自生命周期、世界锚点、不随 focus 消失
import * as THREE from 'three';

const HOLD_MS = 3200;      // 出现后至少活 3.2s
const FADE_MS = 500;       // 淡出时长
const FADE_IN_MS = 400;    // 淡入 + 上飘
const MAX_LINES = 3;

export class DialogueLabel {
  constructor() {
    this.host = document.getElementById('dlgstack');
    this.lines = [];
    this.seq = 0;
    window.__dialogueLog = window.__dialogueLog || [];
  }

  /** 点击 NPC 时调用：入队一条独立台词（不打断旧台词） */
  add(text, world, now) {
    // 超过 3 条：最旧的立即加速淡出
    if (this.lines.length >= MAX_LINES) {
      const old = this.lines[0];
      if (old.fadeStart === null) {
        old.fadeStart = now;
        const rec = window.__dialogueLog.find((r) => r.id === old.id);
        if (rec) rec.fadeStart = now;
      }
    }
    const el = document.createElement('div');
    el.className = 'dlgline';
    el.textContent = text;
    this.host.appendChild(el);
    const line = {
      id: ++this.seq, el, text,
      world: world.clone(),
      born: now, fadeStart: null, removed: false, peakLogged: false,
    };
    this.lines.push(line);
    window.__dialogueLog.push({ id: line.id, text, born: now, peak: null, fadeStart: null, removed: null });
    return line;
  }

  hide() {
    for (const l of this.lines) l.el.remove();
    this.lines = [];
  }

  update(now, view) {
    if (!this.lines.length) return;
    const { fwd, right, up } = view.basis();
    const focal = (innerHeight * 0.5) / Math.tan(view.fov * Math.PI / 360);
    const keep = [];
    for (let i = 0; i < this.lines.length; i++) {
      const line = this.lines[i];
      const age = now - line.born;
      if (line.fadeStart === null && age > HOLD_MS) {
        line.fadeStart = now;
        const rec = window.__dialogueLog.find((r) => r.id === line.id);
        if (rec) rec.fadeStart = now;
      }
      let alpha, lift = 0;
      if (line.fadeStart === null) {
        const k = Math.min(1, age / FADE_IN_MS);
        alpha = k * k * (3 - 2 * k);
        lift = (1 - alpha) * 0.07;
      } else {
        const k = Math.min(1, (now - line.fadeStart) / FADE_MS);
        alpha = 1 - k;
        lift = k * 0.06;
      }
      if (alpha >= 0.99 && !line.peakLogged) {
        line.peakLogged = true;
        const rec = window.__dialogueLog.find((r) => r.id === line.id);
        if (rec) rec.peak = now;
      }
      const floatY = Math.sin((now / 1000) * Math.PI * 2 * 0.3) * 0.002;
      // 旧台词向上排开（新台词贴着锚点）
      const stackLift = (this.lines.length - 1 - i) * 0.055;
      const p = line.world.clone().addScaledVector(up, lift + floatY + stackLift);
      const q = p.clone().sub(view.eye);
      const z = q.dot(fwd);
      if (z > 0.05) {
        const sx = innerWidth / 2 + focal * q.dot(right) / z;
        const sy = innerHeight / 2 - focal * q.dot(up) / z;
        line.el.style.left = sx.toFixed(1) + 'px';
        line.el.style.top = sy.toFixed(1) + 'px';
        line.el.style.opacity = alpha.toFixed(3);
      } else {
        line.el.style.opacity = '0';
      }
      if (line.fadeStart !== null && now - line.fadeStart >= FADE_MS && !line.removed) {
        line.removed = true;
        line.el.remove();
        const rec = window.__dialogueLog.find((r) => r.id === line.id);
        if (rec) rec.removed = now;
      }
      if (!line.removed) keep.push(line);
    }
    this.lines = keep;
  }
}
