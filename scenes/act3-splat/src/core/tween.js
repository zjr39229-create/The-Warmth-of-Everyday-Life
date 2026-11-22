// 数值补间：通道（object[key]）线性 + 缓动，支持链式/取消。
// 用法：tweens.add(obj, 'pitch', -15, 2.0, EASE.outCubic)
//      tweens.update(dt)
export class Tweens {
  constructor() {
    this.list = [];
  }

  add(obj, key, to, dur, ease = (t) => t, onDone = null) {
    const from = obj[key];
    if (dur <= 0) {
      obj[key] = to;
      if (onDone) onDone();
      return null;
    }
    const t = { obj, key, from, to, dur, t: 0, ease, onDone };
    this.list.push(t);
    return t;
  }

  remove(t) {
    const i = this.list.indexOf(t);
    if (i >= 0) this.list.splice(i, 1);
  }

  /** 取消某个对象某个通道上正在跑的补间（后加覆盖先加） */
  cancel(obj, key) {
    this.list = this.list.filter((t) => !(t.obj === obj && t.key === key));
  }

  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const t = this.list[i];
      t.t += dt;
      const p = Math.min(1, t.t / t.dur);
      t.obj[t.key] = t.from + (t.to - t.from) * t.ease(p);
      if (p >= 1) {
        this.list.splice(i, 1);
        if (t.onDone) t.onDone();
      }
    }
  }

  clear() {
    this.list.length = 0;
  }
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const clamp01 = (v) => clamp(v, 0, 1);
export const lerp = (a, b, t) => a + (b - a) * t;
/** 平滑追踪（指数阻尼） */
export const damp = (cur, target, lambda, dt) => lerp(cur, target, 1 - Math.exp(-lambda * dt));

/**
 * CSS `cubic-bezier(x1,y1,x2,y2)` 的 JS 求值器（牛顿迭代 + 二分兜底）。
 * 用途：让"按 state.t 逐帧求值"的动画（手机上浮、外部提示胶囊）与 CSS transition
 * 用**同一条曲线**（`--kb-ease`）—— 两边不能各写一套，否则同一时刻对不上。
 * 解析失败返回 outCubic 兜底（不抛错、不静默变成线性）。
 */
export function cssBezierEase(css, fallback = (t) => 1 - Math.pow(1 - t, 3)) {
  const m = /cubic-bezier\(([^)]+)\)/.exec(String(css || ''));
  if (!m) return fallback;
  const p = m[1].split(',').map(Number);
  if (p.length !== 4 || p.some((v) => !Number.isFinite(v))) return fallback;
  const [x1, y1, x2, y2] = p;
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (t) => ((ax * t + bx) * t + cx) * t;
  const sy = (t) => ((ay * t + by) * t + cy) * t;
  const dx = (t) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const e = sx(t) - x;
      if (Math.abs(e) < 1e-5) return sy(t);
      const d = dx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= e / d;
    }
    let lo = 0, hi = 1;
    t = x;
    for (let i = 0; i < 24; i++) {
      const v = sx(t);
      if (Math.abs(v - x) < 1e-5) break;
      if (v < x) lo = t; else hi = t;
      t = (lo + hi) / 2;
    }
    return sy(t);
  };
}
