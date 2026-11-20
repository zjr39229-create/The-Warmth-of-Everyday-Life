// 视角限制的**纯数学**部分：不 import three、不碰 DOM，Node 里可直接单测。
//
// ── 模型（2026-11-20 第五版，导演口径："一个圆心 + 四个极限 + 一个椭圆，只有一股阻力"）─
//
// 弹簧本身没变，还是第一幕那条（`player.js:377`）：
//
//     targetPitch -= (targetPitch - plim.max) * Math.min(1, 1.4 * dt);
//
// 写成微分方程就是**一阶线性弹簧**：
//
//     dE/dt = ω − r·E        E = 越界深度（度），ω = 手速沿外法向的分量（度/秒），r = 回拽速率（1/秒）
//
// 它有闭式解，所以一帧不管多长都能精确推进（不用欧拉步进、不会过冲、不会粘住）：
//
//     E(t) = E* + (E0 − E*)·e^(−r·t)          E* = ω / r
//
// 三个直接后果，正好是导演要的：
//   · **没有天花板**：E* 对 ω 是线性的 —— 手快 10 倍就多推 10 倍，不会"推到底就不动"。
//   · **松手就弹回**：ω=0 时 E 以 r 的速率指数衰减，先快后慢（第一幕手感）。
//   · **只作用在边界外**：pen ≤ 0 时完全没有力，边界内是纯 1:1。
//
// 第五版和第四版的唯一区别：**边界从"每轴各一条"换成"一个超椭圆"**（superellipse）。
// 这样一来越界深度只有一个标量、力的方向只有一个（沿径向），斜着推不会再出现
// "两股力合成"和"平衡点偏轴"。细节见 superellipse 的注释。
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
 * 超椭圆边界（第五版）：一个圆心 + 四个半径 + 一个形状指数，**只有一股阻力**。
 *
 *      |Δyaw / rYaw|^p + |Δpitch / rPitch|^p = 1
 *
 *   p = 2   正椭圆（导演 2026-11-20 提的形状）
 *   p = 4   圆角矩形（默认：四角还能推到接近满幅，但已经没有"直角"）
 *   p ≥ 64  ≈ 矩形（= 第四版"每轴各一条边界"的行为，留给 A/B）
 *
 * 为什么要把两颗一维弹簧换成一个二维边界（导演原话："这样就只有一个阻力了，
 * 没有多个阻尼的冲突"）：
 *   · 旧版每个轴各一条弹簧，斜着推的时候两股力**同时**出现，合成阻力比正轴大
 *     1.29~1.59 倍，而平衡点却比正轴远 12.6%（S0 参数实测）—— 同一堵墙，
 *     从哪个方向撞上去，"多远"和"多硬"都不一样，这就是手感不干净的根源。
 *   · 旧版力的方向是**轴对齐**的：45° 斜推，平衡点会偏在你推的方向外 6°。
 *     新版力永远沿"圆心 → 你"的径向，推哪边就顶哪边。
 *   · 正轴方向上，新模型与旧版**逐位等价**（dx=0 时 q=|dy|/rPitch、pen=|dy|−rPitch），
 *     所以已经调好的正轴手感不会被推翻，只有斜向会变。
 *
 * 越界深度按**径向**量（不是到椭圆的垂距）：`pen = len·(1 − 1/q)`。
 * 径向量的好处是它和"手速沿外法向的分量"是同一个坐标，于是 relaxAxis 的解析解
 * 可以原样复用，1:1 / 无天花板 / 帧率无关三条不变量全部保住。
 * 垂距没有闭式解、而且在正轴上的导数不连续，不值得。
 *
 * @param {number} dxDeg 相对圆心的左右偏移（度，右为正；**不 wrap**，和施加力同一本账）
 * @param {number} dyDeg 相对圆心的俯仰偏移（度，上为正）
 * @param {{left:number,right:number,up:number,down:number}} radii 四个半径（度，均 ≥0）
 * @param {number} p 形状指数（2=椭圆，4=圆角矩形，≥64≈矩形）
 * @returns {{pen:number, ux:number, uy:number, q:number}}
 *   pen = 越界深度（度，≥0，在边界内为 0）；(ux,uy) = 由圆心指向当前位置的单位向量
 */
export function superellipse(dxDeg, dyDeg, radii, p = 4) {
  const none = { pen: 0, ux: 0, uy: 0, q: 0 };
  const len = Math.hypot(dxDeg, dyDeg);
  if (!(len > 1e-9)) return none;                       // 正好在圆心上：没有方向，也没有力
  const rx = dxDeg >= 0 ? radii.right : radii.left;
  const ry = dyDeg >= 0 ? radii.up : radii.down;
  const qx = rx > 1e-9 ? Math.abs(dxDeg) / rx : (Math.abs(dxDeg) > 1e-9 ? 1e9 : 0);
  const qy = ry > 1e-9 ? Math.abs(dyDeg) / ry : (Math.abs(dyDeg) > 1e-9 ? 1e9 : 0);
  let q;
  if (!(p < 64)) q = Math.max(qx, qy);                  // 矩形（也兜住 p=Infinity）
  else q = Math.pow(Math.pow(qx, p) + Math.pow(qy, p), 1 / p);
  if (!(q > 1)) return { pen: 0, ux: dxDeg / len, uy: dyDeg / len, q };
  return { pen: len * (1 - 1 / q), ux: dxDeg / len, uy: dyDeg / len, q };
}
