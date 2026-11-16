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
