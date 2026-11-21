// 整体泛光呼吸：不做“每条线各自动画”，只在整层上加一大一小两层柔光，
// 用低频噪声驱动透明度/缩放，让线条层整体有呼吸与细闪。
// 纯 CSS 渐变 + 合成层动画，成本≈0；不复制任何几何、不跑 SVG filter。
import { qf } from '../core/params.js';

// URL 调参：?glow=0 关闭；glowAmp 呼吸幅度倍率；glowSpeed 速度倍率；glowFlicker 细闪倍率
export const GLOW = {
  on: qf('glow', 1) !== 0,
  amp: qf('glowAmp', 1),
  speed: qf('glowSpeed', 1),
  flicker: qf('glowFlicker', 1),
};
export function breathe(t, seed) {
  return 0.52 * Math.sin(t * 0.41 + seed)
    + 0.31 * Math.sin(t * 1.07 + seed * 2.3)
    + 0.17 * Math.sin(t * 2.31 + seed * 4.1);
}

const SPECS = [
  {
    name: 'lg', // 大的：远景光雾，慢
    base: 0.17, amp: 0.18, speed: 0.16, seed: 1.7, pulse: 0.010,
    background: 'radial-gradient(120% 95% at 52% 46%, rgba(255,246,220,.62) 0%, rgba(255,236,196,.22) 36%, rgba(255,232,190,.06) 58%, transparent 74%)',
  },
  {
    name: 'sm', // 小的：近处高光，稍微快一点
    base: 0.14, amp: 0.26, speed: 0.31, seed: 3.4, pulse: 0.020,
    background: 'radial-gradient(46% 34% at 54% 42%, rgba(255,255,248,.55) 0%, rgba(255,248,226,.18) 46%, transparent 72%)',
  },
];

export class GlowLayer {
  constructor(host, anchor) {
    this.host = host;
    this.nodes = SPECS.map(spec => {
      const el = document.createElement('div');
      el.className = 'glow-veil glow-' + spec.name;
      el.setAttribute('aria-hidden', 'true');
      el.style.background = spec.background;
      if (anchor && anchor.parentNode === host) host.insertBefore(el, anchor);
      else host.append(el);
      return { el, spec };
    });
    this.level = 1; // 线条层共用的呼吸系数
  }

  resize() { /* 纯 CSS 渐变，自适应，无需重算 */ }

  update(time) {
    if (!GLOW.on) {
      for (const { el } of this.nodes) el.style.opacity = '0';
      this.level = 1;
      return;
    }
    for (const { el, spec } of this.nodes) {
      const n = breathe(time * spec.speed * GLOW.speed * 6.283, spec.seed);
      // 慢呼吸 + 一点快闪（低幅度，避免抽搐）
      const flicker = GLOW.flicker * (0.060 * Math.sin(time * (6.3 + spec.seed) + spec.seed * 3)
        + 0.035 * Math.sin(time * (11.7 + spec.seed * 2)));
      const o = Math.max(0.02, spec.base * (1 + spec.amp * GLOW.amp * n) + flicker);
      el.style.opacity = o.toFixed(3);
      const s = 1 + spec.pulse * n;
      el.style.transform = 'scale(' + s.toFixed(4) + ')';
    }
    // 线条整体也轻微呼吸（0.90~1.00），与柔光同源但更克制
    this.level = 0.93 + 0.07 * breathe(time * 0.23 * 6.283, 0.9);
  }
}
