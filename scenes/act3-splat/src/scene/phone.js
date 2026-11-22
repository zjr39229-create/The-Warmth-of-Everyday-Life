// 手机：程序化点云本体（16B 记录格式）+ 挂载姿态 + 放下/粒子溶解。
// 屏幕不画点（留给 DOM 单应层），本体只有中框/背板/前置边框/摄像头岛 → "稀疏带颗粒"。
//
// ⚠️ **已停用（2026-11）**：本文件不再被任何模块 import —— 机身只有一条路径
// `src/gfx/phone3d.js`（真模型 GLB，独立 #phone canvas）。这里的点云机身曾经是 GLB
// 加载失败时的静默兜底，用户看到的就是"模型后面还留着一层粒子"，且呼吸/键盘上浮/切应用
// 全部失效（见 main.js 头注与 92945d2）。保留文件只为留存点云生成算法与历史对照，
// **不要重新接线**；`?phone=0` 只表示"不显示机身"，不是回退点云。
import { PointCloud, sizeToCode } from '../gfx/points.js';

const BODY = { w: 0.0736, h: 0.1520, t: 0.0080, r: 0.0105 };
export const SCREEN = { w: 0.0687, h: 0.1488, cy: 0.0000 }; // act1 基准：机身/屏宽 = 1.0715，单侧边框 2.45mm

const rnd = (seed) => {
  let a = seed | 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** 圆角矩形有向距离（<0 内部） */
function sdRoundRect(x, y, w, h, r) {
  const dx = Math.abs(x) - w / 2 + r;
  const dy = Math.abs(y) - h / 2 + r;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}
const inRoundRect = (x, y, w, h, r) => sdRoundRect(x, y, w, h, r) < 0;
const onEdge = (x, y, w, h, r, band) => {
  const d = sdRoundRect(x, y, w, h, r);
  return d < 0 && d > -band;
};

function mulberry(seed) {
  let a = seed | 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildPhoneRecords() {
  const r = mulberry(20261112);
  const pts = [];
  const push = (x, y, z, cr, cg, cb, size) => {
    pts.push([x, y, z, cr, cg, cb, size]);
  };
  const bezel = [0.045, 0.044, 0.048];
  const body = [0.600, 0.578, 0.548];
  const bodyDark = [0.415, 0.398, 0.376];
  const metal = [0.735, 0.712, 0.678];

  // ---- 正面边框（屏幕四周的窄边，屏幕本身留空给 DOM）----
  const N_FRONT = 16000;
  for (let i = 0; i < N_FRONT * 4; i++) {
    const x = (r() - 0.5) * BODY.w;
    const y = (r() - 0.5) * BODY.h;
    if (!inRoundRect(x, y, BODY.w, BODY.h, BODY.r)) continue;
    const sx = x, sy = y - SCREEN.cy;
    const inScreen = inRoundRect(sx, sy, SCREEN.w, SCREEN.h, 0.006);
    if (inScreen) continue;
    // 外圈 1.6mm 是金属中框的正面，里面是黑色玻璃边框
    const sd = sdRoundRect(x, y, BODY.w, BODY.h, BODY.r);
    const isFrame = sd > -0.0017;
    const v = 0.85 + r() * 0.3;
    if (isFrame) {
      push(x, y, BODY.t / 2 + 0.00004, metal[0] * v, metal[1] * v, metal[2] * v, 1);
    } else {
      const bez = [0.085, 0.084, 0.090];
      push(x, y, BODY.t / 2, bez[0] * v, bez[1] * v, bez[2] * v, 1);
    }
  }

  // ---- 背面（含细微的磨砂噪声）----
  const N_BACK = 9000;
  for (let i = 0; i < N_BACK * 2; i++) {
    const x = (r() - 0.5) * BODY.w;
    const y = (r() - 0.5) * BODY.h;
    if (!inRoundRect(x, y, BODY.w, BODY.h, BODY.r)) continue;
    const v = 0.82 + r() * 0.36;
    push(x, y, -BODY.t / 2, body[0] * v, body[1] * v, body[2] * v, 1);
  }

  // ---- 中框侧壁（圆角矩形外缘一圈）----
  const N_SIDE = 7000;
  for (let i = 0; i < N_SIDE; i++) {
    const x = (r() - 0.5) * (BODY.w + 0.002);
    const y = (r() - 0.5) * (BODY.h + 0.002);
    if (!onEdge(x, y, BODY.w, BODY.h, BODY.r, 0.0016)) continue;
    const z = (r() - 0.5) * BODY.t;
    const v = 0.9 + r() * 0.25;
    push(x, y, z, metal[0] * v, metal[1] * v, metal[2] * v, 1);
  }

  // ---- 摄像头岛（背面左上）+ 镜头环 ----
  const camW = 0.0285, camH = 0.0285, camX = -0.0165, camY = 0.052;
  for (let i = 0; i < 2600; i++) {
    const x = camX + (r() - 0.5) * camW;
    const y = camY + (r() - 0.5) * camH;
    if (!inRoundRect(x - camX, y - camY, camW, camH, 0.008)) continue;
    const z = -BODY.t / 2 - 0.0011 + (r() - 0.5) * 0.0004;
    const v = 0.85 + r() * 0.3;
    push(x, y, z, 0.115 * v, 0.112 * v, 0.118 * v, 1);
  }
  for (const [ox, oy] of [[-0.0042, 0.0], [0.0042, 0.0]]) {
    for (let i = 0; i < 900; i++) {
      const a = r() * Math.PI * 2;
      const rr = 0.0055 + (r() - 0.5) * 0.0012;
      const x = camX + ox + Math.cos(a) * rr;
      const y = camY + oy + Math.sin(a) * rr;
      const z = -BODY.t / 2 - 0.0019;
      const v = 0.45 + r() * 0.35;
      push(x, y, z, 0.075 * v, 0.078 * v, 0.09 * v, 1);
    }
  }

  // ---- 正面听筒缝（顶部小黑条）----
  for (let i = 0; i < 420; i++) {
    const x = (r() - 0.5) * 0.010;
    const y = BODY.h / 2 - 0.0105;
    push(x, y + (r() - 0.5) * 0.0012, BODY.t / 2 + 0.00005, 0.03, 0.03, 0.034, 1);
  }

  const n = pts.length;
  const data = new ArrayBuffer(n * 16);
  const f32 = new Float32Array(data);
  const u8 = new Uint8Array(data);
  const rand = new Float32Array(n);
  const code = sizeToCode(0.00062);
  let k = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    f32[k * 4 + 0] = p[0];
    f32[k * 4 + 1] = p[1];
    f32[k * 4 + 2] = p[2];
    u8[k * 16 + 12] = Math.round(p[3] * 255);
    u8[k * 16 + 13] = Math.round(p[4] * 255);
    u8[k * 16 + 14] = Math.round(p[5] * 255);
    u8[k * 16 + 15] = code;
    rand[k] = r();
    k++;
  }
  return { buffer: data, count: n, rand };
}

// ---------------------------------------------------------------- 结构化机身（v2）
// 目的：读得出"矩形 + 圆角 + 侧键"，而不是一圈高密度白噪。
// 做法：沿机身圆角矩形轮廓铺 2–3 层可辨认的点 + 稀疏背板/前置边框 + 左右侧键 + 摄像头岛。
// 参数：dim = 整体压暗系数（默认 0.6，比旧版暗 40%）；density = 数量倍率（默认 1.0）。
function perimeterPoints(w, h, r, ds) {
  const a = w / 2, b = h / 2;
  const ax = a - r, by = b - r;
  const out = [];
  const edge = (x0, y0, x1, y1) => {
    const L = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.max(1, Math.round(L / ds));
    for (let i = 0; i < n; i++) {
      const t = i / n;
      out.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]);
    }
  };
  const arc = (cx, cy, a0) => {
    const L = (Math.PI / 2) * r;
    const n = Math.max(2, Math.round(L / ds));
    for (let i = 0; i < n; i++) out.push([cx + Math.cos(a0 + i / n * Math.PI / 2) * r, cy + Math.sin(a0 + i / n * Math.PI / 2) * r]);
  };
  edge(-ax, b, ax, b);            // 上边
  arc(ax, by, 0);                 // 右上角
  edge(a, by, a, -by);            // 右边
  arc(ax, -by, -Math.PI / 2);     // 右下角
  edge(ax, -b, -ax, -b);          // 下边
  arc(-ax, -by, Math.PI);         // 左下角
  edge(-a, -by, -a, by);          // 左边
  arc(-ax, by, Math.PI / 2);      // 左上角
  return out;
}

function buildPhoneStyled(dim = 0.85, density = 1.0) {
  const r = mulberry(88112233);
  const pts = [];
  const push = (x, y, z, cr, cg, cb, size) => pts.push([x, y, z, cr, cg, cb, size]);
  const P = (c, k = 1) => [c[0] * dim * k, c[1] * dim * k, c[2] * dim * k];
  // act1 跨幕一致性审计：背板 [0.766,0.750,0.716]、中框 [0.735,0.712,0.678]（线性）
  const METAL = P([0.86, 0.83, 0.78]);
  const METAL_HI = P([1.02, 0.99, 0.93]);
  const BEZEL = P([0.09, 0.09, 0.10]); // 屏幕四周的黑色玻璃盖板
  const BACK = P([0.90, 0.88, 0.84]);
  const CAM = P([0.13, 0.13, 0.14]);
  const LENS = P([0.05, 0.05, 0.06]);
  const SIZE = 0.00105;
  const ds = 0.0016 / Math.max(0.4, density);

  // 1) 机身轮廓：前层金属虚线 + 内一层暗边（暗示厚度/侧壁），**不再铺背板**——
  //    背板点会被透视甩到机身轮廓外形成"白噪带"（act1 审计后修正）。
  const outline = perimeterPoints(BODY.w, BODY.h, BODY.r, ds);
  for (const [x, y] of outline) {
    // 外轮廓虚线压暗：亮白虚线在侧视时会被读成"白色点状毛边"
    push(x, y, BODY.t / 2 + 0.00002, METAL[0] * 0.22, METAL[1] * 0.22, METAL[2] * 0.22, SIZE * 0.62);
  }
  const edgeRing = perimeterPoints(BODY.w - 0.0012, BODY.h - 0.0012, Math.max(0.003, BODY.r - 0.0012), ds);
  for (const [x, y] of edgeRing) {
    push(x, y, BODY.t / 2 - 0.0004, ...P([0.52, 0.50, 0.47]), SIZE * 0.7);
  }
  // 2) 屏幕外缘：深色一圈（界定屏幕边界；屏幕内容由 DOM 覆盖）
  const screenEdge = perimeterPoints(SCREEN.w, SCREEN.h, 0.0075, ds * 0.8);
  for (const [x, y] of screenEdge) push(x, y + SCREEN.cy, BODY.t / 2 + 0.00002, ...BEZEL, SIZE * 0.7);
  // 2b) 屏幕外一圈"金属倒角"：紧贴屏幕外缘的亮环，读起来像手机（关键线索）
  const chamfer = perimeterPoints(SCREEN.w + 0.0009, SCREEN.h + 0.0009, 0.0080, ds * 0.8);
  for (const [x, y] of chamfer) push(x, y + SCREEN.cy, BODY.t / 2 + 0.00004, ...P([0.34, 0.33, 0.31]), SIZE * 0.5);
  // 3) 前置边框：2 圈同心圆角矩形点列（新屏幕几乎占满，只剩下窄边框）
  const bezelRings = [
    { inset: 0.0007, col: [0.36, 0.35, 0.34], k: 0.8 },
    { inset: 0.0016, col: [0.24, 0.23, 0.24], k: 0.75 },
  ];
  for (const ring of bezelRings) {
    const w = BODY.w - ring.inset * 2;
    const h = BODY.h - ring.inset * 2;
    const rr = Math.max(0.003, BODY.r - ring.inset);
    const pts2 = perimeterPoints(w, h, rr, 0.0014 / Math.max(0.4, density));
    for (const [x, y] of pts2) {
      const v = 0.85 + r() * 0.3;
      push(x, y, BODY.t / 2, ...P([ring.col[0] * v, ring.col[1] * v, ring.col[2] * v]), SIZE * ring.k);
    }
  }
  // 少量随机颗粒，避免点列太"机械"
  const nBezel = Math.round(110 * density);
  for (let i = 0; i < nBezel * 3; i++) {
    const x = (r() - 0.5) * BODY.w;
    const y = (r() - 0.5) * BODY.h;
    if (!inRoundRect(x, y, BODY.w, BODY.h, BODY.r)) continue;
    if (inRoundRect(x, y - SCREEN.cy, SCREEN.w, SCREEN.h, 0.0075)) continue;
    const v = 0.7 + r() * 0.6;
    push(x, y, BODY.t / 2, ...P([0.30 * v, 0.29 * v, 0.28 * v]), SIZE * 0.7);
  }
  // 4) 背板：不铺（正面看不到，透视下只会变成机身外一圈白噪）
  // 5) 侧键：右侧两颗（音量+/电源），左侧一颗（静音）——紧凑两列，读得出是"键"
  const a = BODY.w / 2;
  const button = (side, y0, len) => {
    const n = Math.max(3, Math.round(len / 0.0016));
    for (let i = 0; i < n; i++) {
      const y = y0 - len / 2 + ((i + 0.5) / n) * len;
      push(side * (a + 0.00025), y, BODY.t / 2 - 0.0006, ...METAL_HI, SIZE * 0.85);
      push(side * (a + 0.00025), y, -BODY.t / 2 + 0.0006, ...METAL, SIZE * 0.8);
    }
  };
  button(1, 0.020, 0.011);   // 音量 +
  button(1, 0.004, 0.011);   // 音量 −
  button(1, -0.030, 0.009);  // 电源
  button(-1, 0.026, 0.006);  // 静音
  // 6) 摄像头岛：不铺（在背面，正面不可见）
  // 7) 正面听筒缝（顶部小黑线，只铺单层）
  for (let i = 0; i < 26; i++) {
    const x = -0.005 + (i / 25) * 0.010;
    push(x, BODY.h / 2 - 0.0085, BODY.t / 2 + 0.00005, ...BEZEL, SIZE * 0.7);
  }

  const n = pts.length;
  const data = new ArrayBuffer(n * 16);
  const f32 = new Float32Array(data);
  const u8 = new Uint8Array(data);
  const rand = new Float32Array(n);
  const code = sizeToCode(SIZE);
  let k = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    f32[k * 4 + 0] = p[0];
    f32[k * 4 + 1] = p[1];
    f32[k * 4 + 2] = p[2];
    u8[k * 16 + 12] = Math.max(0, Math.min(255, Math.round(p[3] * 255)));
    u8[k * 16 + 13] = Math.max(0, Math.min(255, Math.round(p[4] * 255)));
    u8[k * 16 + 14] = Math.max(0, Math.min(255, Math.round(p[5] * 255)));
    u8[k * 16 + 15] = code;
    rand[k] = r();
    k++;
  }
  return { buffer: data, count: n, rand };
}

// ---------------------------------------------------------------- 法线着色机身（v3，清晰度版）
// 目标（lead 2026-11-13）：点径 ≈ 1.2–1.5× 点距、兰伯特明暗 + 剪影 rim、密度均匀、轮廓外无散点。
// 做法：正面边框/侧壁按固定步长网格采样（近似等密度），每个点带解析法线，明暗烘进顶点色。
// 视线方向（手机本地坐标；会在 Phone 构造时按相机重算）：剪影 rim 用真实 n·V，而不是只看 n_z
let VIEW_LOCAL = [0, -0.305, 0.952];
const KEY_L = (() => {
  const v = [-0.55, 0.72, 0.42]; // 主光：左上前（与入场画面的阳光方向一致）
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
})();

function rrNormal(x, y, w, h, r) {
  const hx = w / 2 - r, hy = h / 2 - r;
  const dx = Math.abs(x) - hx, dy = Math.abs(y) - hy;
  if (dx > 0 && dy > 0) {
    const l = Math.hypot(dx, dy) || 1;
    return [Math.sign(x) * dx / l, Math.sign(y) * dy / l, 0];
  }
  if (dx > 0) return [Math.sign(x), 0, 0];
  if (dy > 0) return [0, Math.sign(y), 0];
  return [0, 0, 0];
}

// 兰伯特增强 + 剪影 rim（与 act2 统一：0.58 + 0.50·lambert + 0.18·top；剪影点尺寸 ×rim、略提亮）
let RIM_SIZE = 1.45; // 剪影点尺寸倍数（U18 自查：1.45 会产生"毛边"，默认已降到 1.15）
let RIM_GAIN = 1.0; // 剪影点亮度倍数
function shadePoint(n, base, gain = 1) {
  const lam = Math.max(0, n[0] * KEY_L[0] + n[1] * KEY_L[1] + n[2] * KEY_L[2]);
  const top = Math.max(0, n[1]);
  const k = (0.58 + 0.50 * lam + 0.18 * top) * gain;
  return [Math.min(1, base[0] * k), Math.min(1, base[1] * k), Math.min(1, base[2] * k)];
}
function rimOf(n) {
  const ndv = Math.abs(n[0] * VIEW_LOCAL[0] + n[1] * VIEW_LOCAL[1] + n[2] * VIEW_LOCAL[2]);
  return Math.pow(1 - Math.min(1, ndv), 2.4);
}

function buildPhoneShaded(dim = 1.0, density = 1.0) {
  const r = mulberry(20261113);
  const pts = [];
  // 每条记录多存一个"世界尺寸"（第 8 列），最后编码成 size code：
  //   普通点 = 点距；剪影点 = 点距 × 1.45（act2 统一规则）
  const push = (x, y, z, cr, cg, cb, size) => pts.push([x, y, z, cr * dim, cg * dim, cb * dim, size]);
  const METAL = [0.62, 0.60, 0.56];
  const METAL_DIM = [0.28, 0.27, 0.25];
  const GLASS = [0.055, 0.055, 0.062];
  const SPACING = 0.0008; // 网格点距（m）：比 1.35 点径略密，边框读成连续颗粒面而不是散点
  const step = 0.0008 / Math.max(0.4, density);

  const addLit = (x, y, z, n, base, gain = 1, jitter = 0.05) => {
    const rim = rimOf(n);
    const c = shadePoint(n, base, gain * (1 + (RIM_GAIN - 1) * rim));
    const v = 1 + (r() - 0.5) * 2 * jitter;
    const size = SPACING * (1 + (RIM_SIZE - 1) * rim);
    push(x, y, z, c[0] * v, c[1] * v, c[2] * v, size);
  };

  // 1) 正面：机身内、屏幕外的边框区域按网格采样（法线 +Z）
  const hx = BODY.w / 2, hy = BODY.h / 2;
  const jx = () => (r() - 0.5) * step * 0.6;
  const jy = () => (r() - 0.5) * step * 0.6;
  for (let y = -hy + step / 2; y < hy; y += step) {
    for (let x = -hx + step / 2; x < hx; x += step) {
      const px0 = x + jx(), py0 = y + jy();
      if (!inRoundRect(px0, py0, BODY.w, BODY.h, BODY.r)) continue;
      if (inRoundRect(px0, py0 - SCREEN.cy, SCREEN.w, SCREEN.h, 0.0075)) continue;
      // 机身外缘 0.8mm 是金属中框的正面倒角，其余是黑色玻璃盖板
      const sd = sdRoundRect(px0, py0, BODY.w, BODY.h, BODY.r);
      const isFrame = sd > -0.0008;
      addLit(px0, py0, BODY.t / 2 + 0.00002, [0, 0, 1], isFrame ? METAL : GLASS, isFrame ? 0.55 : 0.95, 0.04);
    }
  }
  // 2) 侧壁：沿外轮廓按 1mm 采样 × 厚度 9 层（等密度，讲清楚"厚度 + 圆角 + 金属"）
  const outline = perimeterPoints(BODY.w, BODY.h, BODY.r, step);
  const zLayers = 5;
  for (const [x, y] of outline) {
    const n = rrNormal(x, y, BODY.w, BODY.h, BODY.r);
    if (!n[0] && !n[1]) continue;
    for (let k = 0; k < zLayers; k++) {
      const z = -BODY.t / 2 + (k / (zLayers - 1)) * BODY.t + (r() - 0.5) * BODY.t * 0.03;
      addLit(x, y, z, n, METAL_DIM, 1.0, 0.06);
    }
  }
  // 3) 屏幕外缘：深色玻璃一圈（法线 +Z，紧贴屏幕边界，界定屏幕）
  const screenEdge = perimeterPoints(SCREEN.w + 0.0004, SCREEN.h + 0.0004, 0.0077, step * 0.9);
  for (const [x, y] of screenEdge) addLit(x, y + SCREEN.cy, BODY.t / 2 + 0.00003, [0, 0, 1], GLASS, 0.8, 0.03);
  // 4) 侧键：右侧两颗（音量+/电源）+ 左侧一颗（静音），小矩形面（法线 ±X）
  const a = BODY.w / 2;
  const button = (side, y0, len) => {
    for (let y = y0 - len / 2; y <= y0 + len / 2; y += step * 0.9) {
      for (let k = 0; k < 5; k++) {
        const z = -BODY.t / 2 + (k / 4) * BODY.t;
        addLit(side * (a + 0.00035), y, z, [side, 0, 0], METAL, 1.05, 0.03);
      }
    }
  };
  button(1, 0.019, 0.010);   // 音量 +
  button(1, 0.003, 0.010);   // 音量 −
  button(1, -0.030, 0.008);  // 电源
  button(-1, 0.026, 0.005);  // 静音
  // 5) 正面听筒缝（黑，顶部一条）
  for (let x = -0.005; x <= 0.005; x += 0.0007) {
    addLit(x, BODY.h / 2 - 0.0085, BODY.t / 2 + 0.00005, [0, 0, 1], [0.03, 0.03, 0.035], 1, 0.02);
  }

  const n = pts.length;
  const data = new ArrayBuffer(n * 16);
  const f32 = new Float32Array(data);
  const u8 = new Uint8Array(data);
  const rand = new Float32Array(n);
  let k = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    f32[k * 4 + 0] = p[0];
    f32[k * 4 + 1] = p[1];
    f32[k * 4 + 2] = p[2];
    u8[k * 16 + 12] = Math.max(0, Math.min(255, Math.round(p[3] * 255)));
    u8[k * 16 + 13] = Math.max(0, Math.min(255, Math.round(p[4] * 255)));
    u8[k * 16 + 14] = Math.max(0, Math.min(255, Math.round(p[5] * 255)));
    u8[k * 16 + 15] = sizeToCode(p[6]); // 每点世界尺寸（剪影点 ×1.45）
    rand[k] = r();
    k++;
  }
  return { buffer: data, count: n, rand };
}

export class Phone {
  constructor(gl, camera, opts = {}) {
    const style = opts.style || 'shaded';
    this.camera = camera;
    this.dist = opts.dist ?? 0.265;
    this.low = opts.low ?? -0.020;
    this.tilt = opts.tilt ?? 0.32;
    // U18：剪影点尺寸倍数是可调的（1.45 会让轮廓出现"毛边"，默认降到 1.15，只保留亮度强调）
    RIM_SIZE = opts.rimSize ?? 1.45;
    RIM_GAIN = opts.rimGain ?? 1.06;
    // 先算一次"视线在手机本地坐标里的方向"，供烘法线 rim 用（真实剪影判定）
    {
      const { fwd, up } = camera.basis();
      let n = [-fwd[0] + up[0] * this.tilt, -fwd[1] + up[1] * this.tilt, -fwd[2] + up[2] * this.tilt];
      const nl = Math.hypot(n[0], n[1], n[2]) || 1;
      n = n.map((v) => v / nl);
      let ax = [up[1] * n[2] - up[2] * n[1], up[2] * n[0] - up[0] * n[2], up[0] * n[1] - up[1] * n[0]];
      const xl = Math.hypot(ax[0], ax[1], ax[2]) || 1;
      ax = ax.map((v) => v / xl);
      const ay = [n[1] * ax[2] - n[2] * ax[1], n[2] * ax[0] - n[0] * ax[2], n[0] * ax[1] - n[1] * ax[0]];
      const v = [-fwd[0], -fwd[1], -fwd[2]]; // 手机 → 相机
      VIEW_LOCAL = [
        v[0] * ax[0] + v[1] * ax[1] + v[2] * ax[2],
        v[0] * ay[0] + v[1] * ay[1] + v[2] * ay[2],
        v[0] * n[0] + v[1] * n[1] + v[2] * n[2],
      ];
    }
    const rec = style === 'noise'
      ? buildPhoneRecords()
      : style === 'structured'
        ? buildPhoneStyled(opts.dim ?? 0.85, opts.density ?? 1.0)
        : buildPhoneShaded(opts.dim ?? 1.0, opts.density ?? 1.0);
    this.style = style;
    this.spacing = 0.0008; // shaded 网格点距（m），stats 用（与 buildPhoneShaded 的 SPACING 一致）
    this.dotRatio = style === 'shaded' ? 1.35 : 0;
    this.raw = rec.buffer;
    this.rawCount = rec.count;
    this.cloud = new PointCloud(gl, { buffer: rec.buffer, count: rec.count, rand: rec.rand, isPhone: true });
    this.camera = camera;
    this.drop = 0;     // 0..1 放下（下坠 + 前倾）
    this.dissolve = 0; // 0..1 粒子散开
    this.shake = 0;    // 轻震（m）
    this.offset = [0, 0, 0];
    this.model = new Float32Array(16);
    this.dist = opts.dist ?? 0.265;
    this.low = opts.low ?? -0.020;
    this.tilt = opts.tilt ?? 0.32;
    this._updateModel();
  }

  /** 世界坐标下的手机中心（未加放下动画） */
  center() {
    const { fwd, up } = this.camera.basis();
    const p = this.camera.pos;
    return [
      p[0] + fwd[0] * this.dist + up[0] * this.low,
      p[1] + fwd[1] * this.dist + up[1] * this.low,
      p[2] + fwd[2] * this.dist + up[2] * this.low,
    ];
  }

  axes() {
    const { fwd, up } = this.camera.basis();
    let n = [-fwd[0] + up[0] * this.tilt, -fwd[1] + up[1] * this.tilt, -fwd[2] + up[2] * this.tilt];
    const nl = Math.hypot(...n) || 1;
    n = n.map((v) => v / nl);
    // x = up × n（水平），y = n × x
    let x = [up[1] * n[2] - up[2] * n[1], up[2] * n[0] - up[0] * n[2], up[0] * n[1] - up[1] * n[0]];
    const xl = Math.hypot(...x) || 1; x = x.map((v) => v / xl);
    const y = [n[1] * x[2] - n[2] * x[1], n[2] * x[0] - n[0] * x[2], n[0] * x[1] - n[1] * x[0]];
    return { x, y, n };
  }

  _updateModel() {
    const { x, y, n } = this.axes();
    const c = this.center();
    const { up } = this.camera.basis();
    const dropM = this.drop * 0.20;
    const fwdB = this.camera.basis().fwd;
    const backM = this.drop * 0.055;
    const shake = this.shake;
    const shakeU = Math.sin(shake * 90) * 0.35 + Math.sin(shake * 37) * 0.65;
    const cx = c[0] - up[0] * dropM + fwdB[0] * backM + x[0] * shake * shakeU * 0.004;
    const cy = c[1] - up[1] * dropM + fwdB[1] * backM + y[1] * shake * shakeU * 0.004;
    const cz = c[2] - up[2] * dropM + fwdB[2] * backM + x[2] * shake * shakeU * 0.004;
    // 前倾：绕 x 轴把顶部向观察者翻（用 n 与 y 的小旋转近似）
    const t = this.drop * 0.42;
    const ct = Math.cos(t), st = Math.sin(t);
    const y2 = [y[0] * ct + n[0] * st, y[1] * ct + n[1] * st, y[2] * ct + n[2] * st];
    const n2 = [n[0] * ct - y[0] * st, n[1] * ct - y[1] * st, n[2] * ct - y[2] * st];
    const m = this.model;
    m[0] = x[0]; m[1] = x[1]; m[2] = x[2]; m[3] = 0;
    m[4] = y2[0]; m[5] = y2[1]; m[6] = y2[2]; m[7] = 0;
    m[8] = n2[0]; m[9] = n2[1]; m[10] = n2[2]; m[11] = 0;
    m[12] = cx; m[13] = cy; m[14] = cz; m[15] = 1;
  }

  update(dt, time) {
    this.shake = Math.max(0, this.shake - dt * 2.2);
    this._updateModel();
  }

  /** U18 自查：轮廓外散点 + 点径/点距一致性（像素值按当前相机与画布高 H 计算） */
  stats(camera, H, { dpr = 1, sizeMul = 1.12 } = {}) {
    const f32 = new Float32Array(this.raw);
    const u8 = new Uint8Array(this.raw);
    const m = this.model;
    const focal = camera.focal(H);
    const W = (H * 16) / 9;
    const codeScale = (c) => Math.exp(-7.824046 + (c & 127) / 126 * 5.703782);
    let maxOut = -Infinity, maxAx = 0, maxAy = 0, maxAz = 0, wide = 0;
    let outside1mm = 0;
    let minR = Infinity, maxR = -Infinity, sumR = 0, nR = 0;
    let minPx = Infinity, maxPx = -Infinity, sumPx = 0;
    const ratios = [];
    const bigSample = [];
    for (let i = 0, k = 0; i < f32.length; i += 4, k++) {
      const lx = f32[i], ly = f32[i + 1], lz = f32[i + 2];
      const sd = sdRoundRect(lx, ly, BODY.w, BODY.h, BODY.r); // <0 在机身内
      if (Math.abs(lx) > maxAx) maxAx = Math.abs(lx);
      if (Math.abs(ly) > maxAy) maxAy = Math.abs(ly);
      if (Math.abs(lz) > maxAz) maxAz = Math.abs(lz);
      if (Math.abs(lx) > BODY.w / 2 + 0.0006) wide++;
      if (sd > maxOut) maxOut = sd;
      if (sd > 0.001) outside1mm++;
      const wx = m[0] * lx + m[4] * ly + m[8] * lz + m[12];
      const wy = m[1] * lx + m[5] * ly + m[9] * lz + m[13];
      const wz = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
      const pr = camera.project([wx, wy, wz], W, H);
      if (pr.behind) continue;
      const span = focal * codeScale(u8[k * 16 + 15]) / pr.z;
      let px;
      if (this.dotRatio > 0) px = Math.min(Math.max(span * 3, span * 1.1), span * this.dotRatio);
      else px = Math.min(Math.max(focal * codeScale(u8[k * 16 + 15]) * 2.6 / pr.z, 1), 8);
      px *= sizeMul * dpr * (this.style === 'shaded' ? 1.0 : 0.46);
      const nominal = focal * this.spacing / pr.z; // 无 rim 时该点的屏幕投影间距
      const r = px / nominal;
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
      sumR += r; nR++;
      if (px < minPx) minPx = px;
      if (px > maxPx) maxPx = px;
      sumPx += px;
      ratios.push(r);
      if (r > 1.4 && bigSample.length < 6) bigSample.push({ local: [lx, ly, lz].map(v => +v.toFixed(4)), code: u8[k * 16 + 15], ratio: +r.toFixed(3) });
    }
    const hist = {};
    for (const v of ratios) { const key = v.toFixed(2); hist[key] = (hist[key] || 0) + 1; }
    ratios.sort((a, b) => a - b);
    const q = (p) => ratios[Math.min(ratios.length - 1, Math.floor(p * ratios.length))] || 0;
    return {
      count: this.rawCount,
      maxOutsideBody_mm: +(maxOut * 1000).toFixed(3), // >0 表示有点在本体轮廓外
      pointsOutside1mm: outside1mm,
      maxAbsX_mm: +(maxAx * 1000).toFixed(2),
      maxAbsY_mm: +(maxAy * 1000).toFixed(2),
      maxAbsZ_mm: +(maxAz * 1000).toFixed(2),
      pointsBeyondBodyX: wide,
      pointSizePx: { min: +minPx.toFixed(2), max: +maxPx.toFixed(2), mean: +(sumPx / nR).toFixed(2) },
      sizeOverSpacing: { min: +minR.toFixed(3), p50: +q(0.5).toFixed(3), p95: +q(0.95).toFixed(3), max: +maxR.toFixed(3) },
      spacing_mm: this.spacing * 1000,
      dotRatio: this.dotRatio,
      rimSize: RIM_SIZE,
      rimGain: RIM_GAIN,
      viewLocal: VIEW_LOCAL.map(v => +v.toFixed(3)),
      ratioHistogram: hist,
      bigSample,
    };
  }

  draw(pass) {
    if (this.dissolve >= 1) return;
    this.cloud.draw({
      ...pass,
      model: this.model,
      dissolve: this.dissolve,
      // U18 根因修复：场景点云有"整体呼吸漂移"（drift=1，振幅 1cm），手机若也吃这个漂移
      // 就会在 0.26m 处被抖成 ±33px 的一圈散点 —— 道具必须 drift=0（贴面、不散）。
      drift: 0, wind: 0,
      // 点径规则与 act2 统一：投影间距 × 1.35（uDotRatio），不再用固定像素上限
      // U18：手机的最终点径 = uDotRatio × 屏幕投影间距（不再额外乘 uSizeMul，保证比值稳定在 1.35）
      sizeMul: this.style === 'shaded' ? 1.0 : pass.sizeMul,
      sizeScale: this.style === 'shaded' ? 1.0 : this.style === 'noise' ? 0.34 : 0.46,
      dotRatio: this.style === 'shaded' ? 1.35 : 0,
    });
  }
}



















