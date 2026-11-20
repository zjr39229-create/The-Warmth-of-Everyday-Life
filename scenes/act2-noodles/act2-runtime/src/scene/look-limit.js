// 视角限制的**纯数学**部分：不 import three、不碰 DOM，Node 里可直接单测。
//
// ── 模型（2026-11-20 第三版，导演拍板"V3"）────────────────────────────────
// 原则：**永远不削弱输入**。鼠标 1 px 永远是 1 px 的角度，边界只体现为
// "有一股力把目标角往回拽"。
//
//   pull(e) = r0 · (e^(k·(e − dead)) − 1)          单位 度/秒
//
//   e     = 越过软边界的度数
//   res0  = r0   小越界时的回拽速度（度/秒 / 度 的斜率 = r0·k）
//   k     = 越往上拽得越狠的陡度（1/°）—— 这一项就是"防快甩突破"
//   dead  = 软边界内侧的死区（度），防"稍微一过就永远在滑"
//
// 为什么用"力"而不是"增益衰减"（上一版的做法）：
//   增益衰减 = 你推 100 px，画面走 0.4 px —— 体感是"鼠标坏了"，
//   而且它本质上就是墙（位移对输入饱和），只是看不见。
//   力模型 = 你推 100 px，画面**一定**走 100 px 的角度，然后被拽回来一点。
//   手是 1:1 的，阻力是看得见的（画面往回滑）。
//
// 平衡点：推得动 vs 拽得回，解 ω = r0·(e^(k·(e−dead)) − 1)
//   → e* = dead + ln(1 + ω/r0) / k
//   ω 是手的输入速度（度/秒）。k 越大，e* 对 ω 越不敏感：
//     k=0.4、r0=3.5 → 慢推(120°/s) 8.9°、快甩(1500°/s) 15.2°、疯甩(3000°/s) 16.9°
//   所以"快甩突破"不是靠夹，是靠这条曲线**自己饱和**。

export const DEG = 180 / Math.PI;
export const RAD = Math.PI / 180;

/** 回拽速度上限（度/秒）。纯数值兜底：超过这个量级已经等于"墙"了，不必再算。 */
export const PULL_CAP = 4000;
/** 指数参数的上限，防止 k·e 在极端数据下溢出成 Infinity。 */
const ARG_CAP = 30;

/** 角度差归一到 (−180, 180] 度。yaw 会绕圈，算越界量之前必须先过这一步。 */
export function wrapDeg(d) {
  let x = (d + 180) % 360;
  if (x <= 0) x += 360;
  return x - 180;
}

/**
 * 回拽速度（度/秒）。这是整个限制机制**唯一**的函数。
 *
 * @param {number} excessDeg 越界量（度，≥0）
 * @param {number} r0        小越界时的回拽强度（度/秒）；≤0 = 关闭
 * @param {number} k         陡度（1/°），越大越"防快甩"；≤0 = 关闭
 * @param {number} deadDeg   软边界内侧的死区（度）
 * @returns {number} 度/秒，≥0
 */
export function pullRate(excessDeg, r0, k, deadDeg = 0) {
  if (!(r0 > 0) || !(k > 0) || !(excessDeg > 0)) return 0;
  const x = excessDeg - Math.max(0, deadDeg);
  if (!(x > 0)) return 0;
  const arg = Math.min(ARG_CAP, k * x);
  return Math.min(PULL_CAP, r0 * Math.expm1(arg));
}

/**
 * 平衡点（度）：给定手的输入速度 ω（度/秒），最终会停在哪。
 *
 * 这是给调参台/探针用的反函数，也是"快甩能突破多少"的唯一答案。
 * pullRate 的严格反函数；r0 或 k 无效时返回 0（= 不设边界）。
 */
export function equilibriumDeg(omegaDegPerSec, r0, k, deadDeg = 0) {
  if (!(r0 > 0) || !(k > 0) || !(omegaDegPerSec > 0)) return 0;
  const ratio = Math.min(PULL_CAP, omegaDegPerSec) / r0;
  return Math.max(0, deadDeg) + Math.log1p(ratio) / k;
}

/** 这一帧实际要回拽多少度（含"不许一步跨过软边界"的夹）。 */
export function pullStep(excessDeg, pullDegPerSec, dt) {
  if (!(excessDeg > 0) || !(pullDegPerSec > 0) || !(dt > 0)) return 0;
  // 一帧最多把越界量还清 —— 否则大 dt / 大 r0 会一口气冲过头，反向露馅
  return Math.min(excessDeg, pullDegPerSec * dt);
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
 * `deltaRad` 是相对基准朝向的差（自动 wrap），`softDeg` 是窗口半宽。
 * softDeg ≥ 360 或 ≤ 0 → 不设窗口（返回 0）。
 */
export function excessWindow(deltaRad, softDeg) {
  if (!Number.isFinite(softDeg) || softDeg <= 0 || softDeg >= 360) return 0;
  const d = Math.abs(wrapDeg(deltaRad * DEG));
  return Math.max(0, d - softDeg);
}

/**
 * 单轴一帧的精确推进（**解析解，不是欧拉步进**）。
 *
 * 越界量 x（度，负 = 在软边界内侧）× 输入速率 ω（度/秒，正 = 往外推）服从
 *
 *     dx/dt = ω − r0·(e^(k·max(0, x−rest)) − 1)
 *
 * 这是一个 logistic 型 ODE，有闭式解：令 v = x − rest、A = ω + r0、u = e^(kv)，
 *     du/dt = k·u·(A − r0·u)  →  u(t) = (A/r0) / (1 + C·e^(−k·A·t))
 * 所以一帧（不管多长）都能一步算到，**不会过冲、不会粘住、不会震**。
 *
 * 为什么必须解析：这只力是指数的。越界 20° 时它已经是 10400°/s，
 * 而 60 fps 一帧 16.7 ms —— 用欧拉整帧积分会把"这一帧该还多少"乘成几十度，
 * 被夹回之后表现就是「死死粘在软边界上推不动」或「每帧锯齿」。这两个坑都实测过。
 *
 * @param {number} xDeg     本帧输入之前的越界量（度，可为负 = 内侧）
 * @param {number} omegaDeg 本帧的输入速率（度/秒，正 = 往外）
 * @param {number} r0       回拽强度（度/秒）；≤0 = 不设阻力（纯 1:1）
 * @param {number} k        陡度（1/°）
 * @param {number} restDeg  停靠余量（度）：拽到软边界外侧这么多度就停
 * @param {number} dt       帧长（秒）
 * @returns {number} 一帧之后的越界量（度）
 */
export function relaxAxis(xDeg, omegaDeg, r0, k, restDeg, dt) {
  if (!(dt > 0)) return xDeg;
  const wOut = Math.max(0, omegaDeg);
  const wIn = Math.min(0, omegaDeg);
  if (!(r0 > 0) || !(k > 0)) return xDeg + omegaDeg * dt;   // 关闭 = 纯 1:1
  const rest = Math.max(0, restDeg);

  let x;
  if (xDeg > rest) {
    // 阻力区：连同输入速率一起解析积分
    const A = wOut + r0;                       // > 0
    const v0 = xDeg - rest;                    // > 0
    const u0 = Math.exp(Math.min(30, k * v0)); // e^(k·v0)
    const C = A / (r0 * u0) - 1;
    const denom = 1 + C * Math.exp(-k * A * dt);
    const u1 = (A / r0) / (denom > 1e-12 ? denom : 1e-12);
    x = rest + Math.log(u1) / k;
    if (!Number.isFinite(x)) x = rest + v0;    // 数值兜底（理论上到不了）
  } else {
    // 阻力区之外：纯 1:1（这里本来也没有力）
    x = xDeg + wOut * dt;
  }
  return x + wIn * dt;                          // 往回推不受阻力
}

/** 调试/自检用：把一条回拽曲线采样成表，方便断言单调性与饱和性。 */
export function samplePullCurve(r0, k, deadDeg, maxDeg = 40, steps = 40) {
  const out = [];
  for (let i = 1; i <= steps; i++) {
    const e = (maxDeg * i) / steps;
    out.push({ e, v: pullRate(e, r0, k, deadDeg) });
  }
  return out;
}
