// P3 · 地面湿反射（加载时 CPU 一次性，与 P2 阴影同一范式）
//
// 为什么烘而不是逐像素后处理：
//   * 玩家**眼位固定**（座椅不动，只转头）→ 地面的反射落在世界里的位置是常量；
//   * 场景点云颜色是抓取时烘死的，没有法线/材质通道，逐像素反射要重建世界坐标 + 深度比较，
//     成本高且容易在点云孔洞上出条纹；
//   * 烘一次 = **运行时 0 ms**（Lead 的硬指标：fps 掉 ≤3ms）。
//
// 做法（对应 Lead 的四条要求）：
//   1) envmap 查表：assets/env_ground.png（在玩家眼位从 scene.bin 投的 equirect）；
//   2) 竖直拉伸：对反射方向加 UP 方向的**倾斜阶梯**（6 个 tap，中心权重最大）→ 亮带沿屏幕竖着拉长；
//   3) 只在地面点：|h − 地面高| < 6 cm，其余点一个都不碰；
//   4) 强度上限 0.22：intensity = 0.22 · Fresnel(0.08+0.92·(1−cos)^4) · 湿度 · 距离衰减；
//      并把最终颜色钳到 ≤0.97，保证**不产生新的纯白像素**。
// 开关：`?refl=0` = 不加任何反射（干净 A/B）。

import { RIG } from './lightrig.js';

const UP = RIG.up;
const GROUND_H = RIG.ground.d;              // 沿 UP 的地面高度 = −1.1194
const EYE = RIG.seatEye;
const MAX_I = 0.22;
const FALLOFF_M = 8.0;                      // 8 m 外归零
const CLAMP_MAX = 0.97;

const QS = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
const ENABLED = !(QS && QS.get('refl') === '0');

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clamp01 = (x) => x < 0 ? 0 : x > 1 ? 1 : x;

// 与 tools/make_env_ground.py（bake_props_lit.env_frame）完全一致的 equirect 基
const E1 = norm([1 - UP[0] * (1 * UP[0]), 0 - UP[1] * (1 * UP[0]), 0 - UP[2] * (1 * UP[0])]); // x̂ - UP(x̂·UP)
const E2 = norm(cross(UP, E1));

function hash2(x, z) {
  let h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

/** 读 envmap：256×128 equirect，返回 Float32 RGB */
async function loadEnv(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  const env = new Float32Array(c.width * c.height * 3);
  for (let i = 0, p = 0; i < d.length; i += 4, p += 3) {
    env[p] = d[i] / 255; env[p + 1] = d[i + 1] / 255; env[p + 2] = d[i + 2] / 255;
  }
  return { env, w: c.width, h: c.height };
}

function dirToUV(dir) {
  const cosT = clamp01(dir[0] * UP[0] + dir[1] * UP[1] + dir[2] * UP[2]);
  const theta = Math.acos(cosT);
  const phi = Math.atan2(dot(dir, E2), dot(dir, E1));
  return [((0.5 + phi / (2 * Math.PI)) % 1 + 1) % 1, 0.5 - theta / Math.PI];
}

/** 只用 u,v（不做三角）取样，供竖直拉伸的多个 tap 复用 */
function sampleUV(env, w, h, u, v, out) {
  const xi = Math.min(w - 1, Math.max(0, Math.round(u * (w - 1))));
  let yi = Math.round(v * (h - 1));
  if (yi < 0) yi = 0; else if (yi > h - 1) yi = h - 1;
  const o = (yi * w + xi) * 3;
  out[0] = env[o]; out[1] = env[o + 1]; out[2] = env[o + 2];
}

// 竖直拉伸的倾斜阶梯：沿 UP 方向把反射方向抬起/压下一档（相当于光源有竖直尺寸 + 地面微粗糙）
// 竖直拉伸：对反射方向的仰角做偏移（等价于 env 查表的 v 方向偏移），
// 6 个 tap，中心权重最大 —— 这就是"湿地面把灯拉成竖条"的来源。
const DV = [0.090, 0.055, 0.025, 0.0, -0.025, -0.055];
const DV_W = [0.10, 0.16, 0.22, 0.28, 0.16, 0.08];
const ENV_GAIN = 3.0;     // env 是夜景（均值 ~0.07），×3 才可见；最终仍受 MAX_I 与 ≤0.97 钳制

export async function applyGroundReflection(layout) {
  const stats = { enabled: ENABLED, points: 0, added: 0, ms: 0, nearMean: 0, farMean: 0, maxAdd: 0, stage: 'start' };
  if (typeof window !== 'undefined') window.__groundrefl = stats;
  if (!ENABLED) { stats.stage = 'disabled'; return stats; }
  const t0 = performance.now();
  const sceneRec = layout.getRec ? layout.getRec('scene') : null;
  if (!sceneRec || !sceneRec.pts) return stats;

  let envPkg;
  try {
    envPkg = await loadEnv('./assets/env_ground.png');
  } catch (e) {
    stats.stage = 'env-fail';
    stats.error = String(e && (e.message || e));
    console.warn('[groundrefl] envmap 读取失败，跳过', stats.error);
    return stats;
  }
  stats.stage = 'env-loaded';
  const { env, w, h } = envPkg;
  const scratch = [0, 0, 0];

  const geo = sceneRec.pts.geometry;
  const pos = geo.getAttribute('position');
  const pack = geo.getAttribute('aPacked');
  const PA = pos.array;
  const ARR = pack.array;                    // Uint8Array：rgb + size 交错
  const ARR_STRIDE = pack.itemSize || 4;
  const ARR_OFF = pack.offset || 0;
  const n = pos.count;

  let accNear = 0, cNear = 0, accFar = 0, cFar = 0;
  for (let i = 0; i < n; i++) {
    const x = PA[i * 3], y = PA[i * 3 + 1], z = PA[i * 3 + 2];
    const hgt = x * UP[0] + y * UP[1] + z * UP[2];
    if (Math.abs(hgt - GROUND_H) > 0.06) continue;      // 只在地面
    stats.points++;
    // V：眼 → 点；N = UP；R = reflect(V, N)
    const vx = x - EYE[0], vy = y - EYE[1], vz = z - EYE[2];
    const dist = Math.hypot(vx, vy, vz);
    const vl = dist || 1;
    const V = [vx / vl, vy / vl, vz / vl];
    const vn = dot(V, UP);
    const R = norm([V[0] - 2 * vn * UP[0], V[1] - 2 * vn * UP[1], V[2] - 2 * vn * UP[2]]);
    // 竖直拉伸：中心方向 → uv 一次，再沿 v 做 6 tap（这就是屏幕竖直方向的拉长）
    const uv = dirToUV(R);
    let er = 0, eg = 0, eb = 0;
    for (let k = 0; k < DV.length; k++) {
      sampleUV(env, w, h, uv[0], uv[1] + DV[k], scratch);
      const wgt = DV_W[k];
      er += scratch[0] * wgt; eg += scratch[1] * wgt; eb += scratch[2] * wgt;
    }
    er *= ENV_GAIN; eg *= ENV_GAIN; eb *= ENV_GAIN;
    // Fresnel（Lead 指定）：0.08 + 0.92·(1 − cosθ)^4
    const ndv = Math.abs(vn);                              // 视线与地面法线夹角余弦
    const fres = 0.08 + 0.92 * Math.pow(1 - ndv, 4);
    // 湿度：两档低频噪声（湿的地方反射强）
    const wet = 0.55 + 0.45 * (0.6 * hash2(Math.floor(x * 1.7), Math.floor(z * 1.7))
                             + 0.4 * hash2(Math.floor(x * 0.55), Math.floor(z * 0.55)));
    // 距离衰减：近 1 → 8 m 归零（平方）
    const fall = Math.pow(clamp01(1 - dist / FALLOFF_M), 2);
    const inten = MAX_I * wet * (0.30 + 0.70 * fres) * fall;
    if (inten < 1e-4) continue;
    const add = [er * inten, eg * inten, eb * inten];
    const amax = Math.max(add[0], add[1], add[2]);
    if (amax > stats.maxAdd) stats.maxAdd = amax;
    if (amax > 1e-4) stats.added++;
    if (dist < 3) { accNear += inten; cNear++; } else if (dist > 6) { accFar += inten; cFar++; }
    // 叠加（保持 ≤ CLAMP_MAX，不产生新的纯白像素）
    // 直接按字节偏移读写 u8 属性（不走 setXYZ/getX 的归一化路径：那条路径会按 0..1 口径处理）
    const base = ARR_OFF + i * ARR_STRIDE;
    const r0 = ARR[base] / 255, g0 = ARR[base + 1] / 255, b0 = ARR[base + 2] / 255;
    ARR[base] = Math.min(255, Math.round(Math.min(CLAMP_MAX, r0 + add[0]) * 255));
    ARR[base + 1] = Math.min(255, Math.round(Math.min(CLAMP_MAX, g0 + add[1]) * 255));
    ARR[base + 2] = Math.min(255, Math.round(Math.min(CLAMP_MAX, b0 + add[2]) * 255));
    if (stats.added === 200) {   // 自检：写完立刻回读
      stats.selfcheck = {
        i, arrType: ARR.constructor.name, stride: ARR_STRIDE, normalized: !!pack.normalized,
        readBack: [pack.getX(i), pack.getY(i), pack.getZ(i)],
        written: [ARR[base], ARR[base + 1], ARR[base + 2]],
      };
    }
  }
  pack.needsUpdate = true;
  if (pack.data) pack.data.needsUpdate = true;
  stats.nearMean = +(accNear / Math.max(cNear, 1)).toFixed(4);
  stats.farMean = +(accFar / Math.max(cFar, 1)).toFixed(4);
  stats.maxAdd = +stats.maxAdd.toFixed(4);
  stats.stage = 'baked';
  stats.ms = +(performance.now() - t0).toFixed(1);
  if (typeof window !== 'undefined') window.__groundrefl = stats;
  console.log('[groundrefl]', JSON.stringify(stats));
  return stats;
}
