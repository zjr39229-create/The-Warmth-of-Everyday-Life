// P2 · 地面接触阴影（加载时 CPU 一次性）
//
// 为什么在 CPU 烘：场景点云 135 万点的颜色是抓取时烘死的，运行时没有光源/阴影通道；
// 而这些"被我们建模的物体"（桌、NPC、车）位置固定 → 阴影是常量，烘一次比每帧算便宜得多
// （与 scene/shadow.js 对桌面做碗阴影是同一范式）。
//
// 光源用 **sign**（近垂直的灯箱补光）：实测 light_rig 里 key 与地面严格平行
// （dot(key, up)=0），掠射光不会在地面留影；sign 的 dot=-0.894 才是"从上往下"的那盏。
// 物体代理用 OBB（沿 sign 方向做 slab 求交，参考 demo_fused 的真实实现）。
//
// 软边：`shadow = strength · hit · (1 − smoothstep(0,1,dn))`，dn = 到影子中心的归一化距离
// → 接触点最深、外缘为 0、中间连续（Lead 的判据：边缘梯度必须连续）。
//
// 开关：`?shadow=0` = 完全不改任何点色（用于干净 A/B）；默认开。

import { RIG } from './lightrig.js';

const SIGND = RIG.sign.direction;          // 光线传播方向（近垂直向下）
const TOLIGHT = [-SIGND[0], -SIGND[1], -SIGND[2]];   // 从被照点**指向光源**（slab 求交用这个）
const UP = RIG.up;
const GROUND = RIG.ground;                  // { n, d }：n·p + d = 0
const GROUND_H = GROUND.d;                  // 沿 UP 的地面高度 = -1.1194（因为 n = -UP）

const STRENGTH = 0.45;      // 影子中心最多压暗 45%
const LIGHT_R = 0.30;       // 灯箱的等效半径（米）：半影宽度 ≈ LIGHT_R
const PENUMBRA = 0.14;      // 基础半影宽度（米）
const CELL = 0.5;

const QS = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
const ENABLED = !(QS && QS.get('shadow') === '0');

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function basisFromYaw(yawDeg) {
  const a = yawDeg * Math.PI / 180;
  let f = [Math.sin(a), 0, Math.cos(a)];
  f = norm([f[0] - UP[0] * dot(f, UP), f[1] - UP[1] * dot(f, UP), f[2] - UP[2] * dot(f, UP)]);
  const r = norm(cross(UP, f));
  return { r, f };
}

/** 每个 Points 的世界 bbox（沿 UP 的高度范围 + 朝向面上的半宽/半深）、质心、底面中心。
 *  代理尺寸从这里自适应，不再手填尺寸表（2026-11-16 E3）；个别被裁切的物件用 pr.shadowHalf 覆盖。 */
function worldBounds(rec) {
  const pr = rec.pr, pos = rec.pts.geometry.getAttribute('position');
  const n = pos.count;
  const at = pr.at || [0, 0, 0];
  const local = pr.space === 'local';
  const { r, f } = basisFromYaw(pr.yaw || 0);
  let hmin = Infinity, hmax = -Infinity;
  let rmin = Infinity, rmax = -Infinity, fmin = Infinity, fmax = -Infinity;
  let c = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (local) {
      // 局部坐标必须用原始三分量一次算完（避免覆盖）
      const lx = x, ly = y, lz = z;
      x = at[0] + r[0] * lx - f[0] * ly + UP[0] * lz;
      y = at[1] + r[1] * lx - f[1] * ly + UP[1] * lz;
      z = at[2] + r[2] * lx - f[2] * ly + UP[2] * lz;
    }
    const h = x * UP[0] + y * UP[1] + z * UP[2];
    if (h < hmin) hmin = h;
    if (h > hmax) hmax = h;
    const dr = x * r[0] + y * r[1] + z * r[2];
    const df = x * f[0] + y * f[1] + z * f[2];
    if (dr < rmin) rmin = dr;
    if (dr > rmax) rmax = dr;
    if (df < fmin) fmin = df;
    if (df > fmax) fmax = df;
    c[0] += x; c[1] += y; c[2] += z;
  }
  c = [c[0] / n, c[1] / n, c[2] / n];
  return { hmin, hmax, rmin, rmax, fmin, fmax, center: c, local, r, f };
}

export function applyGroundShadows(layout) {
  const stats = { enabled: ENABLED, proxies: 0, groundPoints: 0, candidates: 0, shadowed: 0, ms: 0 };
  if (!ENABLED) { if (typeof window !== 'undefined') window.__groundshadow = stats; return stats; }
  const t0 = performance.now();

  const sceneRec = layout.getRec ? layout.getRec('scene') : null;
  if (!sceneRec || !sceneRec.pts) return stats;
  const geo = sceneRec.pts.geometry;
  const pos = geo.getAttribute('position');
  const pack = geo.getAttribute('aPacked');
  const n = pos.count;

  // 1) 地面点索引（沿 UP 高度贴近地面平面）+ 空间网格
  const PA = pos.array;                       // world 坐标（scene.bin 是世界坐标烘死的）
  // 先收集地面点（一遍扫描 + 计数）
  let cnt = 0;
  const tmpIdx = new Int32Array(n);
  let xmin = Infinity, xmax = -Infinity, zmin = Infinity, zmax = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = PA[i * 3], y = PA[i * 3 + 1], z = PA[i * 3 + 2];
    const h = x * UP[0] + y * UP[1] + z * UP[2];
    if (Math.abs(h - GROUND_H) > 0.06) continue;
    tmpIdx[cnt++] = i;
    if (x < xmin) xmin = x; if (x > xmax) xmax = x;
    if (z < zmin) zmin = z; if (z > zmax) zmax = z;
  }
  const groundPoints = cnt;
  const gx = new Float32Array(cnt), gy = new Float32Array(cnt), gz = new Float32Array(cnt);
  const gIdx = new Int32Array(cnt);
  const NX = Math.max(1, Math.floor((xmax - xmin) / CELL) + 1);
  const NZ = Math.max(1, Math.floor((zmax - zmin) / CELL) + 1);
  const counts = new Int32Array(NX * NZ + 1);
  let gi = 0;
  for (let k = 0; k < cnt; k++) {
    const i = tmpIdx[k];
    const x = PA[i * 3], y = PA[i * 3 + 1], z = PA[i * 3 + 2];
    gx[k] = x; gy[k] = y; gz[k] = z; gIdx[k] = i;
    const ci = Math.min(NX - 1, Math.max(0, Math.floor((x - xmin) / CELL)));
    const ck = Math.min(NZ - 1, Math.max(0, Math.floor((z - zmin) / CELL)));
    counts[ci * NZ + ck + 1]++;
  }
  // 前缀和 → 桶起点；再按桶填索引（TypedArray，无 GC 压力）
  for (let i = 0; i < NX * NZ; i++) counts[i + 1] += counts[i];
  const cursor = counts.slice(0, NX * NZ);
  for (let k = 0; k < cnt; k++) {
    const ci = Math.min(NX - 1, Math.max(0, Math.floor((gx[k] - xmin) / CELL)));
    const ck = Math.min(NZ - 1, Math.max(0, Math.floor((gz[k] - zmin) / CELL)));
    tmpIdx[cursor[ci * NZ + ck]++] = k;
  }
  stats.groundPoints = groundPoints;

  // 2) 物体代理：贴地且有厚度（桌/NPC/车）；平铺物（ROAD）与桌面小件跳过
  //    同一 id 只取第一个（多帧物件的 frame0），否则 12 帧会各投一次影、重叠 12 倍。
  const proxies = [];
  const seen = new Set();
  for (const rec of layout.items || []) {
    if (!rec.pts || rec.pts === sceneRec.pts) continue;
    const id = String(rec.pr && rec.pr.id);
    if (id === 'scene' || id === 'ROAD') continue;
    if (seen.has(id)) continue;
    seen.add(id);
    const b = worldBounds(rec);
    // 底面高度：普通物件看 bbox；被 cutBelow 裁过的（老板）看 at 的脚点
    const atH = (rec.pr.space === 'local' && rec.pr.at) ? dot(rec.pr.at, UP) : b.hmin;
    const bottom = Math.min(b.hmin, atH) - GROUND_H;
    const height = b.hmax - b.hmin;
    if (bottom > 0.18 || height < 0.12) continue; // 不贴地 / 太平
    proxies.push({
      id, pr: rec.pr, center: b.center, hmin: b.hmin, height,
      rmin: b.rmin, rmax: b.rmax, fmin: b.fmin, fmax: b.fmax,
      basis: { r: b.r, f: b.f },
    });
  }
  stats.proxies = proxies.length;

  // 3) 逐件：底面中心沿 sign 投到地面 → 只测附近网格；ray-OBB slab + 软边
  //    代理盒子尺寸优先级：pr.shadowHalf（手填覆盖）> 点云 bbox 自适应 > 保守默认。
  //    不再有 HALF / HALF_BY_ID 尺寸表 —— 加新 NPC 不用改代码。
  const MIN_HALF = [0.18, 0.18, 0.12];
  // 面光源采样表：中心 + 环上 5（半径 = LIGHT_R），世界水平面内
  const DISK = new Float64Array(12);
  for (let si = 1; si < 6; si++) {
    const a = (si - 1) / 5 * Math.PI * 2 + 0.4;
    DISK[si * 2] = Math.cos(a) * LIGHT_R;
    DISK[si * 2 + 1] = Math.sin(a) * LIGHT_R;
  }

  for (const px of proxies) {
    let half;
    const ov = px.pr && px.pr.shadowHalf;
    if (Array.isArray(ov) && ov.length === 3) {
      half = ov.map(Number);
    } else {
      half = [
        Math.max(MIN_HALF[0], (px.rmax - px.rmin) / 2),
        Math.max(MIN_HALF[1], (px.fmax - px.fmin) / 2),
        Math.max(MIN_HALF[2], px.height / 2),
      ];
    }
    const [hx, hd, hh] = half;

    // 底面中心（h = hmin，XZ 用质心）
    const hc = dot(px.center, UP);
    const dh = px.hmin - hc;                       // 质心 → 底面
    const base = [px.center[0] + UP[0] * dh, px.center[1] + UP[1] * dh, px.center[2] + UP[2] * dh];
    const ctr = [base[0] + UP[0] * hh, base[1] + UP[1] * hh, base[2] + UP[2] * hh];
    const hAbove = dot(base, GROUND.n) + GROUND.d; // 底面离地（≈0）
    const den = dot(SIGND, GROUND.n);
    const tt = hAbove / (Math.abs(den) < 1e-6 ? 1e-6 : den);
    const sc = [base[0] - SIGND[0] * tt, base[1] - SIGND[1] * tt, base[2] - SIGND[2] * tt];
    const R = Math.max(hx, hd) * 1.15 + PENUMBRA + 0.16 * hh + 0.06;

    const { r, f } = px.basis;
    const dl = [dot(TOLIGHT, r), -dot(TOLIGHT, f), dot(TOLIGHT, UP)];
    const half3 = [hx, hd, hh];
    const ci0 = Math.min(NX - 1, Math.max(0, Math.floor((sc[0] - R - xmin) / CELL)));
    const ci1 = Math.min(NX - 1, Math.max(0, Math.floor((sc[0] + R - xmin) / CELL)));
    const ck0 = Math.min(NZ - 1, Math.max(0, Math.floor((sc[2] - R - zmin) / CELL)));
    const ck1 = Math.min(NZ - 1, Math.max(0, Math.floor((sc[2] + R - zmin) / CELL)));
    for (let ci = ci0; ci <= ci1; ci++) {
      for (let ck = ck0; ck <= ck1; ck++) {
        const b0 = counts[ci * NZ + ck], b1 = counts[ci * NZ + ck + 1];
        for (let k = b0; k < b1; k++) {
          const j = tmpIdx[k];
          const i = gIdx[j];
          const x = gx[j], y = gy[j], z = gz[j];
          const dx = x - sc[0], dy = y - sc[1], dz = z - sc[2];
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > R * R) continue;
          stats.candidates++;
          const qx = x - ctr[0], qy = y - ctr[1], qz = z - ctr[2];
          // 面光源 6 采样：被挡比例 occ/6 → 自然半影（软边来自"光有大小"）
          let occ = 0;
          for (let si = 0; si < 6; si++) {
            const hx2 = qx - DISK[si * 2], hy2 = qy - DISK[si * 2 + 1];
            const local = [dot(r, [hx2, hy2, 0]), -dot(f, [hx2, hy2, 0]), qz];
            let tn = -Infinity, tf = Infinity, hit = true;
            for (let a = 0; a < 3; a++) {
              const d = dl[a];
              if (Math.abs(d) < 1e-6) {
                if (local[a] < -half3[a] || local[a] > half3[a]) { hit = false; break; }
                continue;
              }
              const t1 = (-half3[a] - local[a]) / d, t2 = (half3[a] - local[a]) / d;
              const lo = Math.min(t1, t2), hi = Math.max(t1, t2);
              tn = Math.max(tn, lo); tf = Math.min(tf, hi);
              if (tn > tf) { hit = false; break; }
            }
            if (hit && tf > 0) occ++;
          }
          if (occ === 0) continue;
          const dn = Math.sqrt(d2) / R;
          const soft = 1 - smoothstep(0.0, 1.0, dn);   // 接触点 1 → 外缘 0
          const kk = STRENGTH * (occ / 6.0) * soft;
          if (kk <= 0.002) continue;
          pack.setXYZ(i,
            pack.getX(i) * (1 - kk),
            pack.getY(i) * (1 - kk),
            pack.getZ(i) * (1 - kk));
          stats.shadowed++;
        }
      }
    }
  }
  pack.needsUpdate = true;
  stats.ms = +(performance.now() - t0).toFixed(1);
  if (typeof window !== 'undefined') window.__groundshadow = stats;
  console.log('[groundshadow]', JSON.stringify(stats));
  return stats;
}
