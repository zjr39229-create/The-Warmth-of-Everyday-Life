// 线条/斗拱上的“光斑场”：透明度驱动、多光斑、慢游走、随机出现与消失。
// 与旧版区别：
//  · 不是整条线一起变亮，而是每条线上有多个小的纺锤形亮斑（位置 u、尺寸 σ、亮度、寿命各自随机）；
//  · 光斑只是“场”，怎么画由渲染层决定（当前用 Canvas 2D 叠加，带光晕）；
//  · 所有元素（7 根引导线 + 30 个斗拱/拱/柱/环/脊/檐）共用同一套逻辑，只是每类元素的
//    同时存在数量和尺寸不同；
//  · 时间上非周期：每个光斑有自己的生灭（fade in/out）与缓慢摆动。

import { qf } from '../core/params.js';

export const SPOT = {
  on: qf('lines', 1) !== 0,
  speed: qf('linesSpeed', 1),     // 游走速度倍率（越小越慢）
  rate: qf('linesRate', 1),       // 出现频率倍率
  size: qf('linesSize', 1),       // 光斑尺寸倍率
  gain: qf('linesGain', 1),       // 亮度/对比
};

const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, t) => a + (b - a) * t;

function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class SpotField {
  constructor(seed = 0x5eed) {
    this.rand = prng(seed);
    this.groups = new Map();
    this.spawnCount = 0;
  }

  group(id, cfg) {
    let g = this.groups.get(id);
    if (!g) {
      g = { id, spots: [], cfg, next: 0, init: false };
      this.groups.set(id, g);
    } else {
      g.cfg = cfg;
    }
    return g;
  }

  /**
   * @param {string} id 元素标识（'line0' / 'mark12'）
   * @param {object} cfg {count, speed, size, life, wander}
   * @param {number} time 场景时间
   * @param {number} dt 帧间隔
   */
  update(id, cfg, time, dt) {
    const g = this.group(id, cfg);
    if (!SPOT.on) { g.spots.length = 0; return g.spots; }
    const count = Math.max(0, Math.round(cfg.count));
    if (!g.init) {
      g.init = true;
      while (g.spots.length < count) this.spawn(g, time, true);
    }
    if (dt > 0 && dt < 0.8) {
      g.next -= dt;
      while (g.next <= 0) {
        if (g.spots.length < count) this.spawn(g, time, false);
        g.next = Math.min(4, -Math.log(1 - this.rand() + 1e-9) / (0.22 * SPOT.rate * (cfg.spawn || 1)));
        if (g.spots.length >= count) g.next = Math.max(g.next, 0.6);
      }
    }
    const speed = SPOT.speed * (cfg.speed || 1);
    for (const s of g.spots) {
      const age = time - s.born;
      // 缓慢来回游走（不是匀速跑马灯），速度只影响摆动频率
      s.u = clamp01(s.u0 + s.wander * Math.sin(age * s.freq * speed + s.phase));
      const tIn = clamp01(age / s.attack);
      const tOut = clamp01((s.life - age) / Math.max(0.4, s.life - s.attack));
      s.alpha = Math.min(tIn, tOut) * (0.55 + 0.45 * Math.sin(age * s.breathe + s.phase * 2));
      s.alpha = Math.max(0, s.alpha);
      // 长期不可见的光斑回收重投，避免屏幕上“卡”一个小点不动
      s.dim = (s.dim || 0) + (s.alpha < 0.02 ? dt : -dt * 2);
      if (s.dim > 1.4) s.life = Math.min(s.life, age + 0.01);
    }
    for (let i = g.spots.length - 1; i >= 0; i--) if (time - g.spots[i].born > g.spots[i].life) g.spots.splice(i, 1);
    if (g.spots.length < count && dt > 0 && this.rand() < 0.02 * SPOT.rate) this.spawn(g, time, false);
    return g.spots;
  }

  spawn(g, time, initial) {
    const r = this.rand;
    const cfg = g.cfg;
    const life = (cfg.life || 9) * (0.7 + r() * 0.7);
    const s = {
      u0: r(),
      u: r(),
      wander: (cfg.wander || 0.16) * (0.4 + r() * 1.2),
      freq: (cfg.wanderFreq || 0.10) * (0.6 + r() * 0.9),
      phase: r() * Math.PI * 2,
      breathe: 0.35 + r() * 0.5,
      size: (cfg.size || 0.055) * SPOT.size * (0.65 + r() * 0.85),
      amp: SPOT.gain * (0.7 + r() * 0.5),
      born: initial ? time - r() * (cfg.life || 9) * 0.6 : time,
      attack: 0.6 + r() * 1.4,
      life: Math.max(2.2, life),
      alpha: 0,
      heavy: r() < 0.18,
    };
    g.spots.push(s);
    this.spawnCount++;
    return s;
  }
}

// 沿折线求第 u 处的位置与切线（u∈[0,1]）
export function pointOnPolyline(points, cum, u) {
  if (!points || points.length < 2) return null;
  const total = cum[cum.length - 1] || 1;
  const target = clamp01(u) * total;
  let lo = 0, hi = cum.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= target) lo = mid; else hi = mid;
  }
  const a = points[lo], b = points[Math.min(points.length - 1, lo + 1)];
  const segLen = Math.max(1e-6, cum[lo + 1] - cum[lo]);
  const t = clamp01((target - cum[lo]) / segLen);
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    tx: b.x - a.x,
    ty: b.y - a.y,
    seg: lo,
  };
}

export function cumulative(points) {
  const cum = [0];
  for (let i = 1; i < points.length; i++) {
    const dx = points[i].x - points[i - 1].x, dy = points[i].y - points[i - 1].y;
    cum.push(cum[i - 1] + Math.hypot(dx, dy));
  }
  return cum;
}
