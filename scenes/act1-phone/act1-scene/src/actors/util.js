// 演出层通用小工具：纯函数，不依赖 DOM / three。
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const clamp01 = (v) => clamp(v, 0, 1);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => {
  const t = clamp01((v - a) / (b - a || 1e-6));
  return t * t * (3 - 2 * t);
};
/** 帧率无关的指数逼近：λ 越大越快 */
export const damp = (cur, target, lambda, dt) => cur + (target - cur) * (1 - Math.exp(-lambda * dt));
/** 0..1 的归一化进度 */
export const prog = (t, t0, t1) => clamp01((t - t0) / Math.max(1e-6, t1 - t0));

/** 关键帧数组 [[t, v], ...] 采样；ease=true 时用 smoothstep 段内插值 */
export function sampleKeys(keys, t, ease = true) {
  if (!keys || !keys.length) return 0;
  if (t <= keys[0][0]) return keys[0][1];
  const n = keys.length;
  if (t >= keys[n - 1][0]) return keys[n - 1][1];
  for (let i = 0; i < n - 1; i++) {
    const [t0, v0] = keys[i];
    const [t1, v1] = keys[i + 1];
    if (t >= t0 && t <= t1) {
      const u = (t - t0) / Math.max(1e-6, t1 - t0);
      return v0 + (v1 - v0) * (ease ? u * u * (3 - 2 * u) : u);
    }
  }
  return keys[n - 1][1];
}

/** 确定性随机（按 seed），行人参数不依赖 Math.random 的全局顺序 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
