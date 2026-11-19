// 第一幕 · 确定性随机（同一个 seed 永远同一串数）
//
// 为什么要它：演出里所有"随机"（行人路线、灯管闪烁相位、消息噪声、灰尘分布）
// 都必须可复现 —— 否则截图对比、回归测试、性能基准都无法比较。
// 所有生成类随机一律走这里，不允许直接 Math.random()。

/** mulberry32：32-bit 种子的高质量快速 PRNG，返回 [0,1) */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 字符串 → 32-bit 种子（FNV-1a） */
export function hashSeed(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** 由多个整数/字符串组合出一个种子 */
export function seedOf(...parts) {
  return hashSeed(parts.map((p) => String(p)).join('|'));
}

/** 方便使用的 Rng 包装（带常用 helper） */
export class Rng {
  constructor(seed) {
    this.seed = typeof seed === 'number' ? seed >>> 0 : hashSeed(seed);
    this._next = mulberry32(this.seed);
    this.count = 0;
  }
  /** [0,1) */
  next() { this.count++; return this._next(); }
  /** [a,b) */
  range(a, b) { return a + (b - a) * this.next(); }
  /** [a,b] 整数 */
  int(a, b) { return a + Math.floor(this.next() * (b - a + 1)); }
  /** 概率 */
  chance(p) { return this.next() < p; }
  /** 数组随机取一个 */
  pick(arr) { return arr[Math.floor(this.next() * arr.length) % arr.length]; }
  /** 原地洗牌（Fisher-Yates） */
  shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  reset() { this._next = mulberry32(this.seed); this.count = 0; }
}

/** 二维哈希（程序化几何用）：返回 [0,1) */
export function hash2(x, y) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 三维哈希（程序化几何用）：返回 [0,1) */
export function hash3(x, y, z) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
