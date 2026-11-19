// 第一幕 · 纯数学工具（无副作用、无 DOM、可 node 直接测试）
//
// 约定：所有模块只从这里取 clamp/lerp/smoothstep，不再各自复制一份。
// 这些函数是整个演出曲线的"公共语言"：任何曲线参数改动都应在测试里可复现。

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

/** 钳到 0..1；NaN/非数值一律回 0（演出参数全部走它，防御坏输入污染状态） */
export function clamp01(v) {
  return v > 1 ? 1 : v > 0 ? v : 0;
}

/** 五次平滑函数（C2 连续，两端一阶二阶导为 0）；输入未钳时先钳 */
export function smoother01(v) {
  const t = clamp01(v);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** 反向插值：v 在 [a,b] 中的位置（未 clamp） */
export function invLerp(a, b, v) {
  if (Math.abs(b - a) < 1e-9) return v < a ? 0 : 1;
  return (v - a) / (b - a);
}

/** 经典 smoothstep；传入反区间（a>b）时自动翻转 */
export function smoothstep(a, b, v) {
  if (a === b) return v >= b ? 1 : 0;
  let t = (v - a) / (b - a);
  t = clamp01(t);
  return t * t * (3 - 2 * t);
}

/** 五次平滑（C2 连续；用于镜头/姿态，避免二阶不连续）
 *  两端一阶、二阶导都为 0，比 smoothstep 更"电影感"。 */
export function smootherstep(a, b, v) {
  if (a === b) return v >= b ? 1 : 0;
  return smoother01((v - a) / (b - a));
}

/** 五次平滑的 0..1 形式（smootherstep 的别名，方便单独使用） */
export const smooth01 = smoother01;

/** 指数趋近（帧率无关）：cur → target，lambda 越大越快 */
export function damp(cur, target, lambda, dt) {
  return cur + (target - cur) * (1 - Math.exp(-lambda * dt));
}

/** 有界指数趋近：每帧最多移动 maxStep */
export function dampStep(cur, target, lambda, dt, maxStep) {
  const next = damp(cur, target, lambda, dt);
  const d = next - cur;
  if (Math.abs(d) <= maxStep) return next;
  return cur + Math.sign(d) * maxStep;
}

export function easeInQuad(t) { const x = clamp01(t); return x * x; }
export function easeOutQuad(t) { const x = clamp01(t); return 1 - (1 - x) * (1 - x); }
export function easeInOutQuad(t) { const x = clamp01(t); return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; }
export function easeOutCubic(t) { const x = clamp01(t); return 1 - Math.pow(1 - x, 3); }
export function easeInCubic(t) { const x = clamp01(t); return x * x * x; }
export function easeInOutCubic(t) { const x = clamp01(t); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; }
export function easeOutExpo(t) { const x = clamp01(t); return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x); }
export function easeOutBack(t, s = 1.70158) {
  const x = clamp01(t);
  const c3 = s + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + s * Math.pow(x - 1, 2);
}

/** 0→1→0 的钟形曲线（用于"冲量"类叠加量） */
export function bell(t) {
  const x = clamp01(t);
  return Math.sin(Math.PI * x);
}

/** 把 v 量化到 steps 档 */
export function quantize(v, steps) {
  const n = Math.max(1, steps | 0);
  return Math.round(v * n) / n;
}

/** 安全的数值校验：NaN/Infinity 回退到 fallback */
export function finite(v, fallback = 0) {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/** 角度差归一化到 [-π, π] */
export function deltaAngle(a, b) {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

/** 帧率无关的"平滑朝向"（角度） */
export function dampAngle(cur, target, lambda, dt) {
  return cur + deltaAngle(target, cur) * (1 - Math.exp(-lambda * dt));
}

/** 平滑噪声：多正弦叠加（无随机、可复现） */
export function smoothNoise(t, seed = 0) {
  return (
    Math.sin(t * 0.73 + seed) * 0.5 +
    Math.sin(t * 1.31 + seed * 2.1 + 1.7) * 0.3 +
    Math.sin(t * 2.07 + seed * 0.7 + 4.2) * 0.14 +
    Math.sin(t * 4.31 + seed * 1.3 + 0.6) * 0.06
  );
}

/** 一维关键帧采样：keys = [[t0,v0],[t1,v1],...]（按 t 升序）
 *  ease 为 true 时在相邻帧间做 smootherstep，避免速度不连续。 */
export function sampleKeys(keys, t, ease = true) {
  if (!keys || keys.length === 0) return 0;
  if (t <= keys[0][0]) return keys[0][1];
  const last = keys[keys.length - 1];
  if (t >= last[0]) return last[1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1] = keys[i];
    if (t <= t1) {
      const [t0, v0] = keys[i - 1];
      const span = t1 - t0;
      const u = span <= 1e-9 ? 1 : (t - t0) / span;
      return lerp(v0, v1, ease ? smoother01(u) : u);
    }
  }
  return last[1];
}
