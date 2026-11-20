// 视角限制的**纯数学**部分：不 import three、不碰 DOM，Node 里可直接单测。
//
// ── 模型（2026-11-20 第四版，导演口径："复现第一幕的逻辑就够了"）─────────────
//
// 第一幕那段（`player.js:377`，虽然当年从没被赋过值）是：
//
//     targetPitch -= (targetPitch - plim.max) * Math.min(1, 1.4 * dt);
//
// 写成微分方程就是**一阶线性弹簧**：
//
//     dE/dt = ω − r·E        E = 越界量（度），ω = 手的输入速度（度/秒），r = 回拽速率（1/秒）
//
// 它有闭式解，所以一帧不管多长都能精确推进（不用欧拉步进、不会过冲、不会粘住）：
//
//     E(t) = E* + (E0 − E*)·e^(−r·t)          E* = ω / r
//
// 三个直接后果，正好是导演要的：
//   · **没有天花板**：E* 对 ω 是线性的 —— 手快 10 倍就多推 10 倍，不会"推到底就不动"。
//     上一版用指数力，平衡点会饱和（120°/s→13.9°、1500°/s→20.2°），
//     主观上就是"有一堵看不见的墙"。
//   · **松手就弹回**：ω=0 时 E 以 r 的速率指数衰减，先快后慢（第一幕手感）。
//   · **只作用在软边界外**：E ≤ 0 时完全没有力，软边界内是纯 1:1。
//
// 输入本身永远 1:1（1 px = sens·1 px），这一点从第三版起就没变过，也不许变。
//
// 想"防止快甩突破"不要加回到力上（那就会重新出现天花板），改用**灵敏度**：
// sensScale 降一半，ω 就降一半，E* 跟着降一半 —— 线性、可预期、没有平台。

export const DEG = 180 / Math.PI;
export const RAD = Math.PI / 180;

/** 越界量的数值上限（度）。纯兜底：真的越界 1 万度时别把 exp 算成 NaN。 */
export const EXCESS_CAP = 1000;

/** 角度差归一到 (−180, 180] 度。yaw 会绕圈，算越界量之前必须先过这一步。 */
export function wrapDeg(d) {
  let x = (d + 180) % 360;
  if (x <= 0) x += 360;
  return x - 180;
}

/**
 * 回拽速度（度/秒）。第一幕那条线性弹簧：`v = r · E`。
 *
 * @param {number} excessDeg 越界量（度，≥0）
 * @param {number} r         回拽速率（1/秒）；≤0 = 关闭
 * @returns {number} 度/秒，≥0
 */
export function pullRate(excessDeg, r) {
  if (!(r > 0) || !(excessDeg > 0)) return 0;
  return r * Math.min(EXCESS_CAP, excessDeg);
}

/**
 * 平衡点（度）：以输入速度 ω 一直推，最后停在哪。`E* = ω / r`。
 *
 * 线性 —— 这就是"没有天花板"的数学表述：ω 翻倍，E* 就翻倍。
 * r ≤ 0（不设阻力）时返回 Infinity（可以一直推）。
 */
export function equilibriumDeg(omegaDegPerSec, r) {
  if (!(r > 0)) return Infinity;
  return Math.max(0, omegaDegPerSec) / r;
}

/**
 * 单轴一帧的精确推进（解析解，帧率无关）。
 *
 *     dE/dt = ω − r·E   →   E(t) = E* + (E0 − E*)·e^(−r·dt),  E* = ω/r
 *
 * @param {number} xDeg     本帧输入之前的越界量（度，可为负 = 在内侧）
 * @param {number} omegaDeg 本帧的输入速率（度/秒，正 = 往外）
 * @param {number} r        回拽速率（1/秒）；≤0 = 不设阻力（纯 1:1）
 * @param {number} dt       帧长（秒）
 * @returns {number} 一帧之后的越界量（度）
 */
export function relaxAxis(xDeg, omegaDeg, r, dt) {
  if (!(dt > 0)) return xDeg;
  // 软边界内侧没有力：纯 1:1（也避免了在 E<0 上算平衡点）
  if (!(r > 0) || !(xDeg > 0)) return xDeg + omegaDeg * dt;
  // 往外推的部分进弹簧；往回推的部分 1:1 直接减（阻力不该妨碍你退出来）
  const wOut = Math.max(0, omegaDeg);
  const wIn = Math.min(0, omegaDeg);
  const eStar = wOut / r;                                  // 平衡点（ω=0 → 0）
  // 数值上限只压**力**（和 pullRate 的封顶口径一致），不压**位置**：
  // 超过 EXCESS_CAP 的那一截原样带过去。否则它会在一帧里塌回上限附近 ——
  // 实测 1500° / r=0.01 会一步掉到 1000.8°，等于把玩家的输入吃掉 500°。
  const x = Math.min(EXCESS_CAP, xDeg);
  const decayed = eStar + (x - eStar) * Math.exp(-r * dt);  // 解析解
  return decayed + (xDeg - x) + wIn * dt;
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
 * `deltaRad` 是**没取模**的相对角（相对基准朝向偏了多少），`softDeg` 是窗口半宽。
 * softDeg ≥ 360 或 ≤ 0 → 不设窗口（返回 0）。
 *
 * ⚠ 这里**故意不 wrap**：窗口的账本必须和控制器施加力的那本账是同一个坐标。
 *   早期版本这里 wrap 到 (−180, 180]，控制器却用没取模的距离算力，两边一打架，
 *   相对角一过 ±180° 越界量就变负 → 拉力静默失效（实测 224.7° 时显示 201°/s、
 *   实际施力 0）。现在两处都走这个函数，±180° 和整圈都只是普通刻度。
 *   想要"绕圈意义下的最短距离"请自己先 wrapDeg，别把两套坐标混在一起用。
 */
export function excessWindow(deltaRad, softDeg) {
  if (!Number.isFinite(softDeg) || softDeg <= 0 || softDeg >= 360) return 0;
  return Math.max(0, Math.abs(deltaRad * DEG) - softDeg);
}
