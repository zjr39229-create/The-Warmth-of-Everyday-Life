// 越界阻尼的**纯数学**部分：不 import three、不碰 DOM，Node 里可直接单测。
//
// 为什么单独拆一个文件：这几个公式是"手感"的全部来源（导演要逐段调 a / 软边界 /
// 惯性增量），把它们留在 LookController 里就只能靠截图看效果。拆出来之后：
//   1. test/look-edge.test.mjs 可以直接跑表驱动用例（单调性、连续性、渐近值）；
//   2. 以后要加"跑/跳/蹲"之类的新动作，只换参数不换公式；
//   3. 边界语义集中在一处，不会出现 look.js 里一套、面板里一套。
//
// ── 三个层次（和 look.js 的分工）────────────────────────────────────────
//   软边界 + a     → 阻力从哪开始、多陡（**可调**，导演的旋钮）
//   wSens / dSmooth→ 指数作用在"灵敏度"和"惯性"上各占多重（**可调**）
//   barrierFactor  → ±90° 数学奇异点的兜底（**不是墙**：渐近、到不了、感觉不到）
//
// ⚠ 2026-11-20 导演口径：**不要硬边界**。所以这里没有任何"到点就停"的分支——
//   连 barrierFactor 也只是把输入压到 0，位置本身永远在连续变化，
//   并且压到 0 之前位置已经远在 89° 之外，正常交互一辈子碰不到。

export const DEG = 180 / Math.PI;
export const RAD = Math.PI / 180;

/** 角度差归一到 (−180, 180] 度。yaw 会绕圈，算越界量之前必须先过这一步。 */
export function wrapDeg(d) {
  let x = (d + 180) % 360;
  if (x <= 0) x += 360;
  return x - 180;
}

/**
 * 指数核：`t = e^(−a · excess)`。
 *
 * 这就是导演要的那个"e 的 ax 次方的 a"——`a` 的单位是 **1/度**（面板上直接标 `1/°`）。
 *   a = 0.30：超 5° → 0.223｜超 10° → 0.050｜超 20° → 0.0025
 *   a = 0.10：超 5° → 0.607｜超 10° → 0.368｜超 20° → 0.135
 * a ≤ 0 或没越界 → 1（完全放行，等于没开这个功能）。
 *
 * @param {number} excessDeg 越过软边界的度数（≥0）
 * @param {number} a         1/°
 * @returns {number} 0 < t ≤ 1
 */
export function edgeT(excessDeg, a) {
  if (!(a > 0) || !(excessDeg > 0)) return 1;
  const x = -a * excessDeg;
  // 极深的越界（a=0.6、超 800°）会 underflow 到 0；夹一个极小值，
  // 免得下游算出 -0 或者把 1−t 变成浮点误差。
  return Math.max(1e-12, Math.exp(x));
}

/**
 * 旋钮一 · 灵敏度：`sens × (1 − wSens·(1 − t))`。
 *
 * wSens = 1 → 和"直接把增量乘 t"完全等价（= 现在 pitch 的行为）；
 * wSens = 0 → 只关掉灵敏度这一半，惯性照旧（用来分辨"是钝还是重"）。
 */
export function sensMul(t, wSens) {
  const w = clamp01(wSens);
  return 1 - w * (1 - t);
}

/**
 * 旋钮二 · 惯性：`smoothTime + dSmooth·(1 − t)`（秒）。
 *
 * 为什么用 (1−t) 而不是 `e^(+a·x)`：后者没有上限，会把 smoothTime 顶到 1.8 s，
 * 主观上就是"掉帧 / 晕"。用 1−t 的话曲线形状仍由指数决定，但增量天然封顶在
 * dSmooth 秒，再叠一个 smoothCap 就是双保险。
 */
export function inertiaAdd(t, dSmooth) {
  const d = Number.isFinite(dSmooth) && dSmooth > 0 ? dSmooth : 0;
  return d * (1 - t);
}

/**
 * ±90° 数学兜底：`fwd` 与 `UP` 平行时 `right = cross(fwd, UP)` 退化成零向量，
 * 整个投影变 NaN（黑屏）。奇异点在 ±90°，所以**必须**有东西挡在 90° 之前。
 *
 * 但挡的方式不是夹，是**渐近映射**：
 *   把"越过 start 的裸角度 E"映射成 `p = start + L·(1 − e^(−E/L))`，`L = guard − start`。
 *   E → ∞ 时 p → guard，**永不等于** guard；反函数 `E = −L·ln(1 − (|p|−start)/L)`
 *   让位置可以直接在"裸角度"坐标里累加，所以任意大的单帧增量也不会跳过窗口。
 *
 * 三条性质（test 里有断言）：
 *   · |p| ≤ start 时返回 p + dp 本身 —— **完全不影响调好的手感**；
 *   · 位置关于裸角度单调、一阶连续（E→0 处导数为 1），没有可感知的拐点；
 *   · 对任意大的 dp 都留在 (start, guard) 内 → **永远到不了、所以不是墙**。
 *
 * 往回（朝 0）走照原速，甚至更快：位置映射在 80° 以内是恒等，所以"退出来"没有任何代价。
 */
export function barrierAdvance(cur, dp, startDeg = 80, guardDeg = 89.5) {
  const s = startDeg * RAD;
  const g = guardDeg * RAD;
  const L = Math.max(1e-4, g - s);
  const next = cur + dp;
  const aNext = Math.abs(next);
  const aCur = Math.abs(cur);
  if (aNext <= s) return next;                    // 起点之下：纯线性，零代价
  // 单帧跨过零点再越过 80°（>160° 的瞬移，物理上不会发生）：只守住数学安全线
  if (Math.sign(next) !== Math.sign(cur) && cur !== 0) {
    const lim = g * 0.999;
    return Math.max(-lim, Math.min(lim, next));
  }
  if (aNext <= aCur) return next;                 // 往回：原速（绝不做成棘轮）

  // 往外：在"裸角度" E 里累加，再映射回位置。已经在压缩区里就反解 E。
  const Ecur = aCur > s
    ? -L * Math.log(1 - Math.min(1 - 1e-9, (aCur - s) / L))
    : aCur - s;
  const Enew = Ecur + (aNext - aCur);
  const p = s + L * (1 - Math.exp(-Enew / L));
  return (Math.sign(next) || 1) * p;
}

/**
 * 只给面板/探针看的"还有多少余量"：1 = 完全没介入，→0 = 贴着 guard。
 * 不要用它做运算（运算走 barrierAdvance）。
 */
export function barrierGap(pitchRad, startDeg = 80, guardDeg = 89.5) {
  const s = startDeg * RAD;
  const L = Math.max(1e-4, guardDeg * RAD - s);
  const a = Math.abs(pitchRad);
  if (a <= s) return 1;
  return Math.max(0, 1 - (a - s) / L);
}

/**
 * 越界量（度）· 有符号边界（俯仰用）：
 *   sign = +1 只管"高于 boundary"（抬头），−1 只管"低于"（低头）。
 * boundary 传 ±Infinity 表示这个方向不设软边界。
 */
export function excessSigned(angleRad, boundaryRad, sign) {
  const d = (angleRad - boundaryRad) * DEG;
  if (!Number.isFinite(d)) return 0;
  return sign > 0 ? Math.max(0, d) : Math.max(0, -d);
}

/**
 * 越界量（度）· 对称窗口（左右转头用）：
 * `delta` 是相对基准朝向的差（会自动 wrap），`softDeg` 是窗口半宽。
 * softDeg ≥ 360 或 ≤ 0 → 不设窗口（返回 0）。
 */
export function excessWindow(deltaRad, softDeg) {
  if (!Number.isFinite(softDeg) || softDeg <= 0 || softDeg >= 360) return 0;
  const d = Math.abs(wrapDeg(deltaRad * DEG));
  return Math.max(0, d - softDeg);
}

/**
 * 回漂：把越界量按比例拉回软边界。
 *
 * 这一项是"越界真的推不上去"的关键。只有阻力（sens 衰减）的话，越界量随时间
 * 按 `E(t) = ln(1+aωt)/a` **对数增长**——推得慢，但推得动；
 * 叠了回漂之后 equilibrium 由 `ω·e^(−aE) = r·E` 决定，是真正的渐近线，
 * 与推了多久无关。
 *
 * @param {number} excessDeg 当前越界量
 * @param {number} rate      1/s
 * @param {number} dt        秒
 * @returns {number} 这一帧要减掉的度数
 */
export function sagStep(excessDeg, rate, dt) {
  if (!(rate > 0) || !(excessDeg > 0) || !(dt > 0)) return 0;
  return excessDeg * Math.min(1, rate * dt);
}

/**
 * 一阶限速：把 `cur` 以 `rate`/s 的速度推向 `goal`。
 *
 * 用来防止"方向反转 / 拖滑条"时 smoothTime 一帧突变 —— 那会让临界阻尼弹簧
 * 的 omega 跳变，画面上一闪而过地"顿一下"。
 */
export function slewToward(cur, goal, rate, dt) {
  if (!(rate > 0) || !(dt > 0)) return goal;
  const max = rate * dt;
  const d = goal - cur;
  return Math.abs(d) <= max ? goal : cur + Math.sign(d) * max;
}

export function clamp01(x) {
  return Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
}
