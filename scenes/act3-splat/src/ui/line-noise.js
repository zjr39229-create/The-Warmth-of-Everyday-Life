// 线条上的噪声流动：噪声场写在线自己的弧长参数 s 上（不是屏幕叠加），
// 由它调制线带宽度与“发光段”；亮段是随机的、非周期的，靠随机触发的行波脉冲驱动。
// 设计要点（与需求对齐）：
//  · 连续明暗带，不做跑马灯循环：2D value-noise（s, t）+ 随机触发脉冲，整体非周期；
//  · 每条线独立相位/速度，另加一点按世界深度的偏移（波大致从远到近，但不整齐）；
//  · 所有线统一参与，没有“变细消失”的逐线显隐。

import { qf } from '../core/params.js';

// URL 调参：?lines=0 关闭；linesAmp 明暗幅度；linesSpeed 流动速度；linesRate 随机触发频率
export const LN = {
  on: qf('lines', 1) !== 0,
  amp: qf('linesAmp', 1),
  speed: qf('linesSpeed', 1),
  rate: qf('linesRate', 1),
};

const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
const mix = (a, b, t) => a + (b - a) * t;

function hash2(x, y, seed) {
  let h = x * 374761393 + y * 668265263 + seed * 2246822519;
  h = (h ^ (h >>> 13)) * 1274126177;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

// 平滑 value noise（格点哈希 + smoothstep 插值），天然非周期
function noise2(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return mix(mix(a, b, u), mix(c, d, u), v) * 2 - 1;
}

function fbm(x, y, seed) {
  return 0.62 * noise2(x, y, seed)
    + 0.26 * noise2(x * 2.13 + 11.7, y * 2.31 + 5.3, seed + 77)
    + 0.12 * noise2(x * 4.37 + 23.1, y * 4.19 + 17.9, seed + 191);
}

// 可复现的 PRNG（mulberry32）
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

export class LineNoise {
  constructor({ seed = 20261121, rate = 0.42, maxPulses = 3 } = {}) {
    this.rand = prng(seed);
    this.rate = rate;          // 每条线每秒触发脉冲的期望次数（随机，不是固定节拍）
    this.maxPulses = maxPulses;
    this.lines = [];
    this.spawnTimes = [];
    this.spawnCount = 0;
  }

  line(i) {
    let l = this.lines[i];
    if (!l) {
      // 每条线自己的相位、漂移速度（非循环：坐标是 s - v t，再用噪声打散）
      const r = prng(1000 + i * 977);
      l = this.lines[i] = {
        seed: (i * 8191 + 13) | 0,
        phase: r() * 100,
        drift: 0.035 + r() * 0.055,
        scale: 1.7 + r() * 0.9,
        amp: 0.85 + r() * 0.3,
        pulses: [],
        next: 0,
      };
    }
    return l;
  }

  /**
   * @param {number} i 线序号
   * @param {Array<{s:number}>} samples 采样点（只需 s）
   * @param {number} time 场景时间（秒）
   * @param {number} depth 0..1，世界深度归一（远端 1），用于给“波”一点整体倾斜
   * @returns {Float32Array} 每个采样点的亮度 0..1
   */
  sample(i, samples, time, depth = 0.5) {
    const l = this.line(i);
    const n = samples.length;
    const out = new Float32Array(n);
    if (!LN.on) { out.fill(1); return out; }
    const tt = time * LN.speed;
    // 线的 s 是世界米数，必须先归一化到 0..1，否则噪声频率/漂移完全不可控
    if (l.sMax !== (samples[n - 1] && samples[n - 1].s)) l.sMax = (samples[n - 1] && samples[n - 1].s) || 1;
    const inv = 1 / Math.max(1e-6, l.sMax);
    const dt = l.lastTime === undefined ? 0 : Math.max(0, time - l.lastTime);
    l.lastTime = time;

    // 随机触发：泊松式，时间间隔无固定节拍
    if (dt > 0 && dt < 1.2) {
      if (l.next > 0) l.next -= dt;
      while (l.next <= 0) {
        if (l.pulses.length < this.maxPulses) {
          const dir = this.rand() < 0.5 ? -1 : 1;
          l.pulses.push({
            born: tt,
            s0: dir > 0 ? -0.08 : 1.08,
            v: (0.10 + this.rand() * 0.18) * dir,
            w: 0.05 + this.rand() * 0.10,
            amp: 0.55 + this.rand() * 0.55,
            life: 3.5 + this.rand() * 4.0,
          });
          this.spawnCount++;
          this.spawnTimes.push(time);
        }
        // 下一次触发：指数分布（均值 1/rate）
        l.next = Math.min(6, -Math.log(1 - this.rand() + 1e-9) / (this.rate * LN.rate));
      }
    }

    // 清掉过期脉冲
    l.pulses = l.pulses.filter(p => tt - p.born < p.life);

    // 整体倾斜：深度越远，相位略偏移（波大致从远到近，但每条线仍随机）
    const tilt = 0.10 * (1 - clamp01(depth));
    const sx = l.scale;
    const drift = tt * l.drift;
    for (let k = 0; k < n; k++) {
      const s = samples[k].s * inv;
      // 连续噪声带（沿 s 漂移，非循环）
      let v = fbm(s * sx - drift * sx + l.phase, tt * 0.17 + tilt, l.seed) * l.amp;
      // 随机脉冲：沿线行进的亮带，叠加并在寿命内衰减
      let pulse = 0;
      for (const p of l.pulses) {
        const age = tt - p.born;
        const pos = p.s0 + p.v * age;
        const d = (s - pos) / p.w;
        const life = 1 - age / p.life;
        if (life > 0) pulse += p.amp * life * life * Math.exp(-d * d);
      }
      v += pulse * 1.15;
      out[k] = clamp01(0.5 + 0.72 * v * LN.amp);
    }
    return out;
  }
}

export function ensureLineNoise(instance) {
  return instance || new LineNoise();
}
