// 屏幕 DOM 贴合层（第一幕）—— 单应矩阵 + 玻璃反光 + 灰尘/油污/划痕 + 屏内 1px 圆环。
//
// 职责
//   1. 把 412×892 逻辑像素的 DOM 屏用 **3×3 单应矩阵 → matrix3d** 精确贴到 K100 屏幕上
//      （GLB 的 screen_area 定位点四角 → 相机投影 → 解 8 元线性方程组；任何姿态都对得上）；
//   2. 玻璃反射层（.so-glass z=8，GlassGlare 异步回读）与灰尘层（.so-dust z=10）：
//      物理顺序必须是"用户界面 → 玻璃反光 → 灰尘"（灰尘压在 UI 上才像真玻璃）；
//   3. 屏幕内的 1px 白环（#act1-ring z=7，与外壳 #cursor 同规格，clamp 在屏幕矩形内）；
//   4. 低电量屏幕变暗：DOM filter 作用在 .so-ui 上（只压显示屏，不压玻璃反光/灰尘）；
//   5. 屏幕遮盖（trip/outro 黑场）：setOverlayOpacity 由 device.setScreenFade **唯一**联动，
//      本模块不产生第二个"屏幕黑"写者。
//
// 接口（契约 ACT1-REWRITE-CONTRACTS.md §15.4）
//   new ScreenView({ phone, mount })
//     phone = PhoneDevice；mount = (container)=>void（例如 mountPhoneUI）或一个现成容器元素
//   view.update(dt)               // 每帧：贴合 + 反光 + 灰尘 + 圆环 + 亮度/遮盖
//   view.setScreenBrightness(v)   // 0..1（device 每帧按低电量曲线调用）
//   view.setOverlayOpacity(v)     // 0..1（只由 device.setScreenFade 联动）
//   view.snapshot()
//   view.el / view.uiEl / view.glass / view.cursor / view.rect
//
// 不变量
//   · 热路径零分配：单应求解用模块级预设的 Float64Array 暂存（8×8 增广矩阵 + 右端），
//     四角投影复用同一 Vector3；rect 对象原地写；CSS transform 字符串只在数值变化时重建；
//   · 屏幕锚点缺失 / 相机背后 / 退化单应 → 隐藏本层（不抛错、不写 NaN 到 style）；
//   · 层序硬契约：#view(0) < #act-subs(3) < #phone(5) < .screen-overlay(6) < #act1-ring(7)
//     < .so-glass(8) < .so-dust(10)；.so-ui 自带 z-index:1 堆叠上下文（横幅再高也压在玻璃下）；
//   · 逻辑分辨率 412×892、SCREEN_W/H=72.73/157.49mm 是跨幕基准，不得改。
//
// 调试开关（?screen=test 标定图由 page.html/旧实现保留；这里只保留灰尘调试）
//   ?dust=2   灰尘层拉满（只用于截图检查）
//   ?glass=0  GlassGlare 关闭（由 GlassGlare 自己解析）
//   ?homography=1 把当前 matrix3d 写进 window.__HOMOG（含四角，调试贴合用；不常驻）

import * as THREE from 'three';
import { GlassGlare } from './GlassGlare.js';
import { ScreenCursor } from './ScreenCursor.js';
import { Rng } from '../core/rng.js';

// 屏幕有效区（毫米）—— 与 GLB / docs/手机跨幕一致性.md 一致（跨幕基准，不得改）
export const SCREEN_W = 72.73;
export const SCREEN_H = 157.49;
// 屏幕逻辑分辨率（所有 DOM 排版按这个）
export const LOGIC_W = 412;
export const LOGIC_H = 892;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const finite = (v, d = 0) => (Number.isFinite(v) ? v : d);

// ---------------------------------------------------------------------------
// 低电量屏幕亮度曲线（DOM filter；纯函数 → device 每帧算、screen 应用、node 可单测）
//   b >= 10%  → 1.00
//   b = 5%    → ≈0.70
//   b = 1%    → 0.35（可读下限；**不再全黑**——黑场只由 trip 的 setScreenFade 负责）
//   形状 k^0.75：10% 附近缓（先变暗而不是闪灭），接近 1% 才压到底。
//   低电量"偶尔闪"：t 的纯函数（确定性、seek 可重建）——b<10% 且 t<120 时每 7.3s
//   一次 55ms 的掉亮脉冲；round4 起脉冲幅度 0.45→0.82，且硬下限 0.30（每次闪烁仍可辨，不闪黑）。
//   filter 只作用在 `.qq-surface`（内容层）——通知横幅/状态栏保持清晰可读（用户要求）。
// ---------------------------------------------------------------------------
const DIM_FULL_B = 10;
const DIM_MIN_B = 1;
const DIM_FLOOR = 0.35;
const DIM_SHAPE = 0.75;
const DIM_HARD_MIN = 0.30;
export const DIM_FILTER_SCOPE = 'ui'; // round5：低电 dim 作用于整个 .so-ui（含状态栏/横幅）   // round4：任何时刻（含闪烁）不得低于可辨下限
const FLICKER_PERIOD = 7.3;
const FLICKER_LEN = 0.055;
const FLICKER_DIP = 0.82;    // round4：0.45 → 0.82（闪一下但不黑）

export function screenBrightnessAt(battery, showTime = 0) {
  const b = finite(battery, 21);
  let v = 1;
  if (b < DIM_FULL_B) {
    const k = clamp((b - DIM_MIN_B) / (DIM_FULL_B - DIM_MIN_B), 0, 1);
    v = DIM_FLOOR + (1 - DIM_FLOOR) * Math.pow(k, DIM_SHAPE);
  }
  const t = finite(showTime, 0);
  if (b < DIM_FULL_B && t < 120) {
    const cyc = t % FLICKER_PERIOD;
    if (cyc < FLICKER_LEN) v *= FLICKER_DIP;
  }
  return clamp(v, DIM_HARD_MIN, 1);
}

// ---------------------------------------------------------------------------
// 单应矩阵（热路径零分配版）
// ---------------------------------------------------------------------------
// 解 (0,0)(w,0)(w,h)(0,h) → dst[8]（8 个 CSS px：u0,v0,u1,v1,u2,v2,u3,v3）
// 未知量 h0..h7（h8 固定 1）；A 是 8×8 行主序（64），b 是 8。
// 返回 outB（复用），调用方必须在下一次 solve 前用完；退化返回 null。
const A_SCRATCH = new Float64Array(64);
const B_SCRATCH = new Float64Array(8);
const SRC_X = new Float64Array(4);
const SRC_Y = new Float64Array(4);

export function solveHomography(w, h, dst, outA = A_SCRATCH, outB = B_SCRATCH) {
  if (!(w > 0) || !(h > 0) || !dst) return null;
  SRC_X[0] = 0; SRC_Y[0] = 0;
  SRC_X[1] = w; SRC_Y[1] = 0;
  SRC_X[2] = w; SRC_Y[2] = h;
  SRC_X[3] = 0; SRC_Y[3] = h;
  for (let i = 0; i < 4; i++) {
    const x = SRC_X[i];
    const y = SRC_Y[i];
    const u = dst[i * 2];
    const v = dst[i * 2 + 1];
    if (!Number.isFinite(u) || !Number.isFinite(v)) return null;
    const r0 = i * 16; // 每点两行，每行 8 列
    outA[r0 + 0] = x; outA[r0 + 1] = y; outA[r0 + 2] = 1;
    outA[r0 + 3] = 0; outA[r0 + 4] = 0; outA[r0 + 5] = 0;
    outA[r0 + 6] = -u * x; outA[r0 + 7] = -u * y;
    outB[i * 2] = u;
    const r1 = r0 + 8;
    outA[r1 + 0] = 0; outA[r1 + 1] = 0; outA[r1 + 2] = 0;
    outA[r1 + 3] = x; outA[r1 + 4] = y; outA[r1 + 5] = 1;
    outA[r1 + 6] = -v * x; outA[r1 + 7] = -v * y;
    outB[i * 2 + 1] = v;
  }
  // 高斯消元（列主元），原地；n=8
  const n = 8;
  for (let col = 0; col < n; col++) {
    let piv = col;
    let best = Math.abs(outA[col * 8 + col]);
    for (let r = col + 1; r < n; r++) {
      const a = Math.abs(outA[r * 8 + col]);
      if (a > best) { best = a; piv = r; }
    }
    if (best < 1e-12) return null;
    if (piv !== col) {
      for (let c = col; c < n; c++) {
        const t = outA[piv * 8 + c];
        outA[piv * 8 + c] = outA[col * 8 + c];
        outA[col * 8 + c] = t;
      }
      const tb = outB[piv];
      outB[piv] = outB[col];
      outB[col] = tb;
    }
    const d = outA[col * 8 + col];
    const inv = 1 / d;
    for (let c = col; c < n; c++) outA[col * 8 + c] *= inv;
    outB[col] *= inv;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = outA[r * 8 + col];
      if (!f) continue;
      const base = r * 8;
      const row = col * 8;
      for (let c = col; c < n; c++) outA[base + c] -= f * outA[row + c];
      outB[r] -= f * outB[col];
    }
  }
  return outB;
}

/** 把 8 元解写成 CSS matrix3d（列主序：3×3 单应补成 4×4） */
export function homographyToMatrix3d(H) {
  return `matrix3d(${H[0]},${H[3]},0,${H[6]},` +
    `${H[1]},${H[4]},0,${H[7]},` +
    `0,0,1,0,` +
    `${H[2]},${H[5]},0,1)`;
}

const _v = new THREE.Vector3();
const _cam = new THREE.Vector3();
const DST = new Float64Array(8);
const CORNER_X = new Float64Array(4);
const CORNER_Y = new Float64Array(4);

export class ScreenView {
  constructor({ phone, mount = null } = {}) {
    if (!phone) throw new Error('[screen] ScreenView requires a PhoneDevice');
    this.phone = phone;
    this.w = LOGIC_W;
    this.h = LOGIC_H;
    this.visible = false;
    this.solved = false;
    this.rect = { x: 0, y: 0, w: 0, h: 0 };
    this._overlayOpacity = 1;
    this._brightness = 1;
    this._appliedBrightness = -1;
    this._dimEl = null;          // 低电量 filter 的目标（.qq-surface；缓存，resize/重挂载时失效）
    this._shown = false;
    this._lastMatrix = '';
    this._h = new Float64Array(8);
    this._hasH = false;
    this._css = '';
    // style 写入缓存（静止时零 DOM 写入）
    this._lastFilter = null;
    this._lastCanvasOpacity = null;
    this._lastCanvasVis = null;
    this._lastOverlayCss = null;
    this._lastVis = null;
    this._dustDebug = false;
    // 终局硬切（trip 冲击帧）：true 后 update() 整体短路 —— 不再写 matrix3d/opacity/filter，
    // 屏幕层/玻璃/灰尘/圆环全部立即隐藏（无淡出、无残留帧）。
    this._hardHidden = false;

    const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
    this._dustDebug = q.get('dust') === '2';

    // ---- 屏幕容器（z=6；transform-origin:0 0 由 page.html 提供，这里再兜一层）----
    this.el = document.createElement('div');
    this.el.className = 'screen-overlay';
    this.el.style.width = this.w + 'px';
    this.el.style.height = this.h + 'px';
    this.el.style.transformOrigin = '0 0';

    // ---- 用户界面容器（.so-ui：自带 z-index:1 堆叠上下文）----
    this.uiEl = document.createElement('div');
    this.uiEl.className = 'so-ui';
    this.el.appendChild(this.uiEl);
    const testMode = q.get('screen') === 'test';
    if (testMode) {
      // 标定图（?screen=test）：与旧实现同尺寸的四角/网格/十字，用于验证单应贴合精度
      this.uiEl.innerHTML = `
        <div class="so-grid"></div>
        <div class="so-frame"></div>
        <div class="so-corner tl"></div>
        <div class="so-corner tr"></div>
        <div class="so-corner bl"></div>
        <div class="so-corner br"></div>
        <div class="so-cross"></div>
        <div class="so-label">SCREEN TEST · 412×892</div>
      `;
    } else if (typeof mount === 'function') {
      try { mount(this.uiEl); } catch (e) { console.error('[screen] mount failed', e); }
    } else if (mount && mount.appendChild) {
      mount.appendChild(this.uiEl);
    }

    // ---- 灰尘/油污/划痕（必须压在 UI 之上：玻璃在显示层外面）----
    this.dust = document.createElement('div');
    this.dust.className = 'so-dust';
    this.dust.style.backgroundImage = `url(${this._makeDust()})`;
    this.el.appendChild(this.dust);

    // ---- 玻璃反射（.so-glass z=8；真实 PBR 预渲染 + 异步回读）----
    this.glass = new GlassGlare(phone);
    this.el.insertBefore(this.glass.el, this.dust);

    // ---- 屏内 1px 圆环（#act1-ring z=7）----
    this.cursor = new ScreenCursor();

    // 防御：同一页面只允许一个贴合层。App 被重复 boot / HMR 重建时若残留旧层，
    // 会出现"两层 matrix3d + 两份 UI"的重影（recon S-19 单例类问题的同类）。
    if (typeof document !== 'undefined') {
      const stale = document.querySelector('.screen-overlay');
      if (stale) {
        console.warn('[screen] duplicate .screen-overlay detected -> removing old instance');
        try { stale.remove(); } catch (e) { /* 忽略 */ }
      }
    }
    document.body.appendChild(this.el);

    // 屏幕几何回写给 control 的光标 clamp（与 device.screenRect 同一对象）
    phone.screenRect = this.rect;
    phone.attachScreen(this);
    this.setScreenBrightness(phone.brightness != null ? phone.brightness : 1);
  }

  // -------------------------------------------------------------------------
  // 灰尘 / 油污 / 划痕贴图（一次性生成；确定性 RNG 保证截图可复现）
  // -------------------------------------------------------------------------
  /**
   * ★ 尺寸换算（第一版"灰尘隐形"的根因）：逻辑画布 412×892，USE 姿态下屏幕实际显示
   *   宽度只有 ~278px → 显示缩放 0.675。所以一律按**逻辑像素**定义尺寸（S=2 超采样），
   *   最小特征 1.2 逻辑 px（显示后 >0.8px），油污/划痕用几十~两百逻辑 px 的大结构。
   */
  _makeDust() {
    const S = 2;
    const LW = LOGIC_W;
    const LH = LOGIC_H;
    const w = LW * S;
    const h = LH * S;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    // 确定性 RNG：同一版本每次启动灰尘分布完全一致（截图/回归可比较）
    const rng = new Rng('phone-dust-v2');
    const rnd = (a, b) => a + rng.next() * (b - a);
    const L = (v) => v * S;

    // 1) 油污 / 指纹团：手掌区域（偏中下、横向铺开）最脏
    for (let i = 0; i < 5; i++) {
      const x = rnd(LW * 0.08, LW * 0.92);
      const y = rnd(LH * 0.3, LH * 0.92);
      const r = rnd(50, 150);
      const grd = g.createRadialGradient(x * S, y * S, 0, x * S, y * S, r * S);
      grd.addColorStop(0.0, 'rgba(255,253,248,0.028)');
      grd.addColorStop(0.55, 'rgba(255,252,246,0.013)');
      grd.addColorStop(0.88, 'rgba(255,250,244,0.024)'); // 油膜边缘在掠射角更亮
      grd.addColorStop(1.0, 'rgba(255,250,244,0)');
      g.fillStyle = grd;
      g.beginPath();
      g.arc(x * S, y * S, r * S, 0, Math.PI * 2);
      g.fill();
    }

    // 2) 指纹纹路：油污团里的一小段同心弧
    for (let i = 0; i < 3; i++) {
      const cx = rnd(LW * 0.2, LW * 0.8);
      const cy = rnd(LH * 0.4, LH * 0.85);
      const base = rnd(10, 24);
      for (let k = 0; k < 6; k++) {
        g.strokeStyle = `rgba(255,255,255,${rnd(0.012, 0.026)})`;
        g.lineWidth = L(0.8);
        g.beginPath();
        g.arc(
          (cx + rnd(-3, 3)) * S, (cy + rnd(-3, 3)) * S,
          (base + k * 3.2) * S, rnd(-0.9, -0.2), rnd(0.2, 0.9)
        );
        g.stroke();
      }
    }

    // 3) 灰尘簇：少量大簇，不是满屏散点
    for (let i = 0; i < 190; i++) {
      const cx = rnd(0, LW);
      const cy = rnd(0, LH);
      const n = 2 + ((rng.next() * 4) | 0);
      for (let k = 0; k < n; k++) {
        const r = rnd(0.9, 2.0);
        g.fillStyle = `rgba(255,251,242,${rnd(0.06, 0.15)})`;
        g.beginPath();
        g.arc((cx + rnd(-6, 6)) * S, (cy + rnd(-6, 6)) * S, r * S, 0, Math.PI * 2);
        g.fill();
      }
    }

    // 4) 划痕：长短不一 + 两条同向平行短痕（口袋磨痕）
    const scratch = (x, y, len, ang, alpha, width) => {
      g.strokeStyle = `rgba(255,255,255,${alpha})`;
      g.lineWidth = L(width);
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(L(x), L(y));
      g.quadraticCurveTo(
        L(x + Math.cos(ang) * len * 0.5 + rnd(-4, 4)),
        L(y + Math.sin(ang) * len * 0.5 + rnd(-4, 4)),
        L(x + Math.cos(ang) * len),
        L(y + Math.sin(ang) * len)
      );
      g.stroke();
    };
    for (let i = 0; i < 8; i++) {
      const x = rnd(0, LW);
      const y = rnd(0, LH);
      const ang = rnd(-0.8, 0.8) + (rng.next() < 0.35 ? Math.PI / 2 : 0);
      scratch(x, y, rnd(24, 110), ang, rnd(0.03, 0.08), rnd(0.7, 1.2));
    }
    const bx = rnd(LW * 0.3, LW * 0.7);
    const by = rnd(LH * 0.45, LH * 0.8);
    const bang = rnd(-0.5, 0.5);
    for (let k = 0; k < 2; k++) {
      scratch(bx + Math.cos(bang + Math.PI / 2) * k * 4, by + Math.sin(bang + Math.PI / 2) * k * 4,
        rnd(22, 42), bang, rnd(0.04, 0.07), 0.8);
    }

    // 5) 边缘积灰：四边向内渐晕（屏幕边缘永远擦不到）
    const edge = (x0, y0, x1, y1) => {
      const lg = g.createLinearGradient(x0, y0, x1, y1);
      lg.addColorStop(0, 'rgba(28,25,22,0.2)');
      lg.addColorStop(1, 'rgba(28,25,22,0)');
      return lg;
    };
    const E = L(34);
    g.fillStyle = edge(0, 0, 0, E); g.fillRect(0, 0, w, E);
    g.fillStyle = edge(0, h, 0, h - E); g.fillRect(0, h - E, w, E);
    g.fillStyle = edge(0, 0, E, 0); g.fillRect(0, 0, E, h);
    g.fillStyle = edge(w, 0, w - E, 0); g.fillRect(w - E, 0, E, h);

    return c.toDataURL('image/png');
  }

  // -------------------------------------------------------------------------
  // 对外写接口（单写者）
  // -------------------------------------------------------------------------

  /** 低电量屏幕亮度（DOM filter，作用在 **整个 .so-ui**：状态栏/横幅一起变暗，round5） */
  setScreenBrightness(v) {
    const b = clamp(finite(v, 1), 0, 1);
    this._brightness = b;
    if (Math.abs(b - this._appliedBrightness) < 0.002) return;
    this._appliedBrightness = b;
    // 整屏统一 filter：状态栏/横幅/内容全部一起暗（用户：没有"任务栏保亮"这回事）
    const contrast = 1 + 0.12 * (1 - b);
    this.uiEl.style.filter = b >= 0.999
      ? ''
      : `brightness(${b.toFixed(3)}) contrast(${contrast.toFixed(3)})`;
  }

  /** 屏幕遮盖（0 正常 → 1 全黑）：只由 device.setScreenFade 调用，不要第二写者 */
  setOverlayOpacity(v) {
    this._overlayOpacity = clamp(finite(v, 1), 0, 1);
    return this;
  }

  /** 窗口尺寸变化（App resize 会调）：投影本身每帧按窗口尺寸算，这里只需让 style 缓存失效 */
  resize() {
    this._dimEl = null;
    this._lastMatrix = '';
    this._lastFilter = null;
    this._lastCanvasOpacity = null;
    this._lastCanvasVis = null;
    this._lastOverlayCss = null;
    this._lastVis = null;
    return this;
  }

  /**
   * 终局硬切隐形（优化 8；只由 device.setHardHidden 联动调用，不要第二写者）：
   * on=true → 屏幕层/玻璃/灰尘/圆环**立即**隐藏，且 update() 之后整体短路（不再写 matrix/opacity）；
   * 硬切后不会冒出一帧手机。on=false → 下一帧恢复，强制重写 transform/opacity（无淡入动画）。
   */
  setHardHidden(on) {
    const v = !!on;
    this._hardHidden = v;
    if (v) {
      this.el.style.visibility = 'hidden';
      try { this.el.style.display = 'none'; } catch (e) { /* 忽略 */ }
      if (this.glass && this.glass.el) this.glass.el.style.display = 'none';
      if (this.dust) this.dust.style.display = 'none';
      if (this.cursor) this.cursor.update('hidden', null, false, 0, 0, null);
      this.visible = false;
      this.solved = false;
    } else {
      try { this.el.style.display = ''; } catch (e) { /* 忽略 */ }
      this.el.style.visibility = '';
      if (this.glass && this.glass.el) this.glass.el.style.display = '';
      if (this.dust) this.dust.style.display = '';
      this._shown = false;
      this._lastMatrix = '';
      this._lastOverlayCss = null;
      this._lastVis = null;
      this._lastCanvasOpacity = null;
      this._lastCanvasVis = null;
      this._lastFilter = null;
    }
    return this;
  }

  // -------------------------------------------------------------------------
  // 每帧
  // -------------------------------------------------------------------------

  /** @param {number} dt 未使用，保留签名（贴合是纯几何，不需要时间） */
  update(dt) {
    // 终局硬切：整体短路 —— 不写 matrix3d/opacity/filter，不跑玻璃 bake/回读，无残留帧
    if (this._hardHidden) return;
    const phone = this.phone;
    const anchor = phone && phone.screenArea;
    const view = phone && phone.view;
    if (!phone || !phone.ready || !anchor || phone.rig?.visible === false) {
      this._hide();
      return;
    }
    const cam = phone.camera;
    if (!cam) { this._hide(); return; }
    cam.updateMatrixWorld();
    anchor.updateWorldMatrix(true, false);

    // ---- 屏幕四角 → 屏幕像素 ----
    const hw = SCREEN_W / 2;
    const hh = SCREEN_H / 2;
    // 顺序：左上 / 右上 / 右下 / 左下（与 CSS 逻辑坐标同向）
    CORNER_X[0] = -hw; CORNER_Y[0] = hh;
    CORNER_X[1] = hw; CORNER_Y[1] = hh;
    CORNER_X[2] = hw; CORNER_Y[2] = -hh;
    CORNER_X[3] = -hw; CORNER_Y[3] = -hh;
    const W = window.innerWidth || 1280;
    const H = window.innerHeight || 720;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < 4; i++) {
      _v.set(CORNER_X[i], CORNER_Y[i], 0).applyMatrix4(anchor.matrixWorld);
      _cam.copy(_v).applyMatrix4(cam.matrixWorldInverse);
      // 相机空间 z 必须为负，否则屏幕在相机背后
      if (_cam.z > -0.01) { this._hide(); return; }
      _v.project(cam);
      const sx = (_v.x * 0.5 + 0.5) * W;
      const sy = (-_v.y * 0.5 + 0.5) * H;
      if (!Number.isFinite(sx) || !Number.isFinite(sy)) { this._hide(); return; }
      DST[i * 2] = sx;
      DST[i * 2 + 1] = sy;
      if (sx < x0) x0 = sx;
      if (sy < y0) y0 = sy;
      if (sx > x1) x1 = sx;
      if (sy > y1) y1 = sy;
    }

    // 背面朝向眼睛时机壳应遮住屏幕。四角按屏幕坐标顺时针投影。
    if ((DST[2]-DST[0])*(DST[5]-DST[1]) <= (DST[3]-DST[1])*(DST[4]-DST[0])) {
      this._hide();
      return;
    }
    const Hsolved = solveHomography(this.w, this.h, DST, A_SCRATCH, this._h);
    if (!Hsolved) { this._hide(); return; }
    this._hasH = true;

    // 只写真的变了的 transform（静态镜头下省 style 重算）
    const css = homographyToMatrix3d(Hsolved);
    if (css !== this._lastMatrix) {
      this._lastMatrix = css;
      this.el.style.transform = css;
      this._css = css;
    }
    if (!this._shown) {
      this._shown = true;
      this.el.style.display = '';
    }
    this.solved = true;
    this.visible = true;

    // ---- rect 原地写（给玻璃/圆环/control 的 clamp 共用同一个对象）----
    const r = this.rect;
    r.x = x0; r.y = y0; r.w = x1 - x0; r.h = y1 - y0;
    if (r.w < 2 || r.h < 2) { this._hide(); return; }

    // 屏幕矩形回写给 control（光标 clamp 用）
    phone.screenRect = r;
    const control = phone.control;
    if (control && typeof control.setRect === 'function') control.setRect(r);

    // ---- 手机虚化 / 透明度（手机是独立 canvas + DOM 层，主画面 post DOF 管不到）----
    const op = view ? view.phoneOpacity : 1;
    const clarity = view ? view.clarity : 1;
    const overlay = op * this._overlayOpacity;
    const hidden = overlay <= 0.02;

    // ---- 玻璃反射（异步回读下一帧上色）：屏幕整体不可见（看路/黑场）时跳过整个 bake+回读 ----
    if (this.glass && !hidden) this.glass.update(r);

    const blur = Math.max(0, 1 - clarity) * 4;
    const blurCss = blur > 0.15 ? `blur(${blur.toFixed(2)}px)` : '';
    // round5：phoneGrade 的 CSS filter 与主画面一致（只作用 #phone canvas；屏幕 DOM 保持可读）
    const gradeCss = (view && view.gradeCss) || '';
    const f = [blurCss, gradeCss].filter(Boolean).join(' ');
    const canvas = phone.canvas;
    if (canvas) {
      if (this._lastFilter !== f) {
        this._lastFilter = f;
        canvas.style.filter = f;
        const saturation = finite(view?.screenSaturation, 1);
        this.el.style.filter = [blurCss, saturation < .999 ? `saturate(${saturation.toFixed(3)})` : ''].filter(Boolean).join(' ');
      }
      const opCss = op.toFixed(3);
      if (this._lastCanvasOpacity !== opCss) {
        this._lastCanvasOpacity = opCss;
        canvas.style.opacity = opCss;
      }
      const cvis = op > 0.02 ? '' : 'hidden';
      if (this._lastCanvasVis !== cvis) {
        this._lastCanvasVis = cvis;
        canvas.style.visibility = cvis;
      }
    }
    const ovCss = overlay.toFixed(3);
    if (this._lastOverlayCss !== ovCss) {
      this._lastOverlayCss = ovCss;
      this.el.style.opacity = ovCss;
    }
    const vis = hidden ? 'hidden' : '';
    if (this._lastVis !== vis) {
      this._lastVis = vis;
      this.el.style.visibility = vis;
    }

    // ---- 屏内 1px 圆环（clamp 在屏幕矩形内；屏幕被遮盖时一并隐藏）----
    if (this.cursor) {
      if (hidden) {
        this.cursor.update('hidden', null, false, 0, 0, null);
      } else {
        const mode = view ? view.cursorMode : 'hidden';
        const cur = view ? view.cursor : null;
        const alpha = view ? view.cursorAlpha : 0;
        const hint = view ? view.edgeHint : 0;
        const embedded = view ? view.embedded : false;
        this.cursor.update(mode, cur, embedded, alpha, hint, r);
      }
    }

    // ---- 灰尘与反光联动：反光扫过的地方脏污才"显形"（散射）----
    if (!hidden && !this._dustDebug && this.glass && this.glass._mean != null) {
      const lit = clamp(this.glass._mean * 1.6, 0, 1);
      const do_ = 0.5 + 0.3 * lit;
      const s = do_.toFixed(3);
      if (this.dust.style.opacity !== s) this.dust.style.opacity = s;
    }
  }

  _hide() {
    this.visible = false;
    this.solved = false;
    if (this._shown) {
      this._shown = false;
      this.el.style.display = 'none';
    }
    if (this.cursor) this.cursor.update('hidden', null, false, 0, 0, null);
  }

  /** App.dispose 用：卸玻璃 RT / 圆环元素 / DOM 层（可重复调用） */
  dispose() {
    try { if (this.glass && typeof this.glass.dispose === 'function') this.glass.dispose(); } catch (e) { /* 忽略 */ }
    this.glass = null;
    try { if (this.cursor && typeof this.cursor.dispose === 'function') this.cursor.dispose(); } catch (e) { /* 忽略 */ }
    this.cursor = null;
    try { if (this.el && this.el.parentNode) this.el.parentNode.removeChild(this.el); } catch (e) { /* 忽略 */ }
    this.visible = false;
    this.solved = false;
    return this;
  }

  snapshot() {
    return {
      visible: this.visible,
      solved: this.solved,
      hardHidden: !!this._hardHidden,
      display: this.el ? this.el.style.display : null,
      visibility: this.el ? this.el.style.visibility : null,
      rect: {
        x: +this.rect.x.toFixed(2), y: +this.rect.y.toFixed(2),
        w: +this.rect.w.toFixed(2), h: +this.rect.h.toFixed(2),
      },
      matrix: this._css,
      brightness: +this._brightness.toFixed(3),
      overlayOpacity: +this._overlayOpacity.toFixed(3),
      opacity: this.el.style.opacity,
      dustOpacity: this.dust.style.opacity,
      glass: this.glass ? this.glass.stats : null,
      cursor: {
        visible: this.cursor ? this.cursor.el.classList.contains('on') : false,
        x: this.cursor ? +this.cursor.x.toFixed(1) : 0,
        y: this.cursor ? +this.cursor.y.toFixed(1) : 0,
      },
    };
  }
}
