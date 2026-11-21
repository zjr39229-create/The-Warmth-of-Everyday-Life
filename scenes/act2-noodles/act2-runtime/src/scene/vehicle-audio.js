// 车辆音效的对齐计算 —— 纯函数，**不 import three**（这样 node 能直接测）。
//
// 导演口径（2026-11-21）：音频**最响的那一刻**要和"校车正好在用户正后方"那一刻重合。
// 为什么不能写死一个偏移：`?tune=veh` 会改起点/横向偏移、吃面时眼位也在动 ——
// 路径一改，"正后方"那一刻就变了。所以每次经过都按当前几何现算。
//
// 坐标：世界 Y 向下，UP 是"上"；"水平面"= 去掉 UP 分量后的平面。
const UP = [0.006258409919355812, -0.9921369857137043, -0.12500013553675077];

const xyz = (v) => (Array.isArray(v) ? v : [v.x, v.y, v.z]);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);

/** 投到地面（去掉 UP 分量）后归一；零长返回 null */
function flat(v) {
  const w = xyz(v);
  const d = dot(w, UP);
  const out = [w[0] - UP[0] * d, w[1] - UP[1] * d, w[2] - UP[2] * d];
  const L = len(out);
  return L > 1e-6 ? [out[0] / L, out[1] / L, out[2] / L] : null;
}

/** 路径进度 k → 车心位置（与 Vehicle.update 里同一套缓动：e = k^pow） */
function posAt(from, to, k, pow) {
  const e = Math.pow(Math.min(1, Math.max(0, k)), pow);
  return [from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e, from[2] + (to[2] - from[2]) * e];
}

/**
 * 车在这条路径上行驶时，**什么时刻正好在眼的"正后方"**。
 *
 * 判定：把车心投到地面，算它相对眼睛的方向与"正面"的夹角；越接近 180° 越正后方。
 * 角度对 k 是单峰的，所以等距采样取最大就够（默认 400 点 ≈ dur/400 秒分辨率）。
 * 路径改了、眼位变了都能重算 —— 不要把结果写死成常数。
 *
 * @param {{from:number[], to:number[], dur:number, eye:any, forward:any, pow?:number, samples?:number}} o
 * @returns {{tSec:number, gapDeg:number, dist:number, k:number}|null}
 *          tSec   = 车开动后多少秒（占 dur 的比例 × dur）
 *          gapDeg = 那一刻离"正后方"还差几度（0 = 正好 180°）
 *          dist   = 那一刻车心到眼的距离（米）
 */
export function behindMoment({ from, to, dur, eye, forward, pow = 1.8, samples = 400 }) {
  const F = flat(forward);
  const E = xyz(eye);
  const A = xyz(from), B = xyz(to);
  if (!F) return null;
  let best = { k: 0, ang: 0, dist: 0 };
  for (let i = 0; i <= samples; i++) {
    const k = i / samples;
    const u = posAt(A, B, k, pow);
    const v = flat(sub(u, E));
    if (!v) continue;
    const ang = (Math.acos(Math.max(-1, Math.min(1, dot(v, F)))) * 180) / Math.PI;
    if (ang > best.ang) best = { k, ang, dist: len(sub(u, E)) };
  }
  return { tSec: best.k * dur, gapDeg: 180 - best.ang, dist: best.dist, k: best.k };
}

/**
 * 音频窗口该在"车开动后第几秒"起播 —— 让音频里**最响的那一刻**正好压在"正后方"。
 *
 * 算法：`startSec = t(正后方) − (peakSec − windowFrom)`
 *   peakSec    = 原文件里最响那一刻（秒，文件时间）
 *   windowFrom = 窗口起点（秒，文件时间），即 STORY 里写的 `from`
 * 于是"窗口起点 + peakOffset"这一刻 = 正后方那一刻。结果夹到 ≥ 0（窗口不能早于车开动）。
 *
 * @returns {{startSec:number, behindSec:number, gapDeg:number, distAtBehind:number, peakOffset:number}|null}
 */
export function clipStartSec({ from, to, dur, eye, forward, peakSec = 0, windowFrom = 0, pow = 1.8, samples = 400 }) {
  const b = behindMoment({ from, to, dur, eye, forward, pow, samples });
  if (!b) return null;
  const peakOffset = Math.max(0, peakSec - windowFrom);
  return {
    startSec: Math.max(0, b.tSec - peakOffset),
    behindSec: b.tSec,
    gapDeg: b.gapDeg,
    distAtBehind: b.dist,
    peakOffset,
  };
}

/**
 * 第 N 趟的增益（导演口径：每 3 趟一个循环 —— 第 1 趟 20%、第 2 趟 95%、第 3 趟 60%，然后重来）。
 * passIndex 从 0 开始；负数也能安全取模。
 */
export function gainForPass(passIndex, gains) {
  if (!gains || !gains.length) return 1;
  const n = gains.length;
  const i = ((Math.trunc(passIndex) % n) + n) % n;
  return gains[i];
}
