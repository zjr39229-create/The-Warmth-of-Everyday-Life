// 屏幕 DOM 贴合层。
//
// 思路：GLB 里有一个空的定位点 screen_area（在手机前表面 z=+4.325mm 处），
// 用它的世界矩阵取屏幕矩形的四个角，投影到屏幕像素，解一个 3×3 单应矩阵，
// 再转成 CSS matrix3d 贴到 DOM 上。
//
// 为什么用单应而不是 CSS perspective：
//   手机在视空间里会俯仰、会晃动，透视参数每帧都在变。
//   单应矩阵是"任意四边形 → 矩形"的精确解，任何姿态都对得上。

import * as THREE from 'three';
import { GlassGlare } from './GlassGlare.js';
import { ScreenCursor } from './ScreenCursor.js';

// 屏幕有效区（毫米），与 spec.ts 一致
const SCREEN_W = 72.73;
const SCREEN_H = 157.49;

/** 解 8 元线性方程组：把 (0,0)(w,0)(w,h)(0,h) 映射到四个目标点 */
function solveHomography(w, h, dst) {
  // 未知量 h0..h7，方程：
  //   u = (h0 x + h1 y + h2) / (h6 x + h7 y + 1)
  //   v = (h3 x + h4 y + h5) / (h6 x + h7 y + 1)
  const src = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ];
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i];
    const [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  // 高斯消元（带主元）
  const n = 8;
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
    }
    if (Math.abs(A[piv][col]) < 1e-12) return null;
    if (piv !== col) {
      [A[piv], A[col]] = [A[col], A[piv]];
      [b[piv], b[col]] = [b[col], b[piv]];
    }
    const d = A[col][col];
    for (let c = col; c < n; c++) A[col][c] /= d;
    b[col] /= d;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = A[r][col];
      if (!f) continue;
      for (let c = col; c < n; c++) A[r][c] -= f * A[col][c];
      b[r] -= f * b[col];
    }
  }
  return b; // h0..h7
}

export class ScreenOverlay {
  constructor(phoneLayer) {
    this.phone = phoneLayer;
    this.w = 412;
    this.h = 892;

    this.el = document.createElement('div');
    this.el.className = 'screen-overlay';
    this.el.style.width = this.w + 'px';
    this.el.style.height = this.h + 'px';

    const q = new URLSearchParams(location.search);
    this._dustDebug = q.get('dust') === '2'; // ?dust=2：灰尘层拉满，只用于截图检查
    if (q.get('screen') === 'test') {
      // 标定用的测试图，?screen=test 才出现
      this.el.innerHTML = `
        <div class="so-grid"></div>
        <div class="so-frame"></div>
        <div class="so-corner tl"></div>
        <div class="so-corner tr"></div>
        <div class="so-corner bl"></div>
        <div class="so-corner br"></div>
        <div class="so-cross"></div>
        <div class="so-label">SCREEN TEST · 412×892</div>
      `;
    } else {
      // 真正的界面容器，由 main.js 挂 React
      this.ui = document.createElement('div');
      this.ui.className = 'so-ui';
      this.el.appendChild(this.ui);
    }

    // 屏幕玻璃上的灰尘 / 油污 / 划痕。
    // 必须是 DOM 层而不是 3D 面片：玻璃在显示层之上，UI 在显示层，
    // 所以"灰尘压着 UI"才是物理正确的顺序。
    this.dust = document.createElement('div');
    this.dust.className = 'so-dust';
    this.dust.style.backgroundImage = `url(${this._makeDust()})`;
    this.el.appendChild(this.dust);

    // 玻璃反射（A2）：同样必须是 DOM 层（不透明的 .qq-screen 盖住了 3D 玻璃），
    // 但图是三层/PMREM 预渲染出来的。层序：.so-ui(1) → .so-glass(8) → .so-dust(10)。
    this.glass = new GlassGlare(phoneLayer);
    this.el.insertBefore(this.glass.el, this.dust);

    // 屏幕内鼠标圆环（规格 A2）：1px 白环，clamp 在屏幕矩形内；层序在 body 上 z-index 7
    this.cursor = new ScreenCursor();

    document.body.appendChild(this.el);

    this._v = new THREE.Vector3();
    this._cam = new THREE.Vector3();
  }

  /**
   * 程序化生成一张"屏幕脏污"贴图：油指纹 + 灰尘 + 划痕 + 边缘积灰。
   *
   * ★ 尺寸换算（这是第一版"灰尘隐形"的根因）：
   *   逻辑画布是 412×892，屏幕实际显示宽度只有 ~278px（USE 姿态 720p）→ 显示缩放 0.675。
   *   第一版画布 824 宽、颗粒半径 0.6~2.4px，缩到屏幕上就是 0.2~0.8px，全部亚像素 → 看不见。
   *   现在一律按**逻辑像素**定义尺寸（S=2 超采样），最小特征 1.2 逻辑 px，
   *   显示后仍有 0.8px 以上，油污/划痕则用几十~两百逻辑 px 的大结构。
   */
  _makeDust() {
    const S = 2; // 超采样倍率
    const LW = 412; // 逻辑宽
    const LH = 892;
    const w = LW * S;
    const h = LH * S;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    const rnd = (a, b) => a + Math.random() * (b - a);
    const L = (v) => v * S; // 逻辑 px → canvas px

    // ---------- 1) 油污 / 指纹团：屏幕中央最脏（手摸得多）----------
    // 用户实机反馈"用力过猛" → 整体比第一版减到 ~50%（数量/尺寸/alpha 全降）
    for (let i = 0; i < 5; i++) {
      // 按"手掌区域"分布：偏中下、横向铺开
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

    // ---------- 2) 指纹纹路：油污团里的一小段同心弧 ----------
    for (let i = 0; i < 3; i++) {
      const cx = rnd(LW * 0.2, LW * 0.8);
      const cy = rnd(LH * 0.4, LH * 0.85);
      const base = rnd(10, 24); // 逻辑 px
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

    // ---------- 3) 灰尘簇：少量大簇，不是满屏散点 ----------
    for (let i = 0; i < 190; i++) {
      const cx = rnd(0, LW);
      const cy = rnd(0, LH);
      const n = 2 + ((Math.random() * 4) | 0);
      for (let k = 0; k < n; k++) {
        const r = rnd(0.9, 2.0); // 逻辑 px
        g.fillStyle = `rgba(255,251,242,${rnd(0.06, 0.15)})`;
        g.beginPath();
        g.arc((cx + rnd(-6, 6)) * S, (cy + rnd(-6, 6)) * S, r * S, 0, Math.PI * 2);
        g.fill();
      }
    }

    // ---------- 4) 划痕：长短不一，2 条同向的平行短痕（口袋磨痕）----------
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
      const ang = rnd(-0.8, 0.8) + (Math.random() < 0.35 ? Math.PI / 2 : 0);
      scratch(x, y, rnd(24, 110), ang, rnd(0.03, 0.08), rnd(0.7, 1.2));
    }
    const bx = rnd(LW * 0.3, LW * 0.7);
    const by = rnd(LH * 0.45, LH * 0.8);
    const bang = rnd(-0.5, 0.5);
    for (let k = 0; k < 2; k++) {
      scratch(bx + Math.cos(bang + Math.PI / 2) * k * 4, by + Math.sin(bang + Math.PI / 2) * k * 4,
        rnd(22, 42), bang, rnd(0.04, 0.07), 0.8);
    }

    // ---------- 5) 边缘积灰：四边向内渐晕（屏幕边缘永远擦不到）----------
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

  update() {
    const phone = this.phone;
    const anchor = phone && phone.screenArea;
    if (!anchor || !phone.ready) {
      this.el.style.display = 'none';
      return;
    }
    const cam = phone.camera;
    cam.updateMatrixWorld();
    anchor.updateWorldMatrix(true, false);

    const hw = SCREEN_W / 2;
    const hh = SCREEN_H / 2;
    const local = [
      [-hw, hh, 0], // 左上
      [hw, hh, 0], // 右上
      [hw, -hh, 0], // 右下
      [-hw, -hh, 0], // 左下
    ];
    const dst = [];
    for (const [x, y, z] of local) {
      this._v.set(x, y, z).applyMatrix4(anchor.matrixWorld);
      // 相机空间 z 必须为负，否则在背后
      this._cam.copy(this._v).applyMatrix4(cam.matrixWorldInverse);
      if (this._cam.z > -0.01) {
        this.el.style.display = 'none';
        if (this.cursor) this.cursor.update('hidden', null, false, 0);
        return;
      }
      this._v.project(cam);
      dst.push([(this._v.x * 0.5 + 0.5) * window.innerWidth, (-this._v.y * 0.5 + 0.5) * window.innerHeight]);
    }

    const H = solveHomography(this.w, this.h, dst);
    if (!H) {
      this.el.style.display = 'none';
      return;
    }
    this.el.style.display = '';
    // matrix3d 是列主序：把 3×3 单应补成 4×4
    this.el.style.transform =
      `matrix3d(${H[0]},${H[3]},0,${H[6]},` +
      `${H[1]},${H[4]},0,${H[7]},` +
      `0,0,1,0,` +
      `${H[2]},${H[5]},0,1)`;

    // 玻璃反射（A2）：屏幕在页面里的包围盒，交给 GlassGlare 去烘/视差
    if (this.glass) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of dst) {
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
      const rect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      if (this.phone.ix) {
        this.phone.ix.setRect(rect);

      }
      this.glass.update(rect);

      // 手机"虚化 / 透明度"：手机是独立 #phone canvas + 这层 DOM，主画面 post DOF 管不到它，
      // 所以用 clarityPhone / phoneOpacity 连续驱动 CSS blur 与 opacity（U14：单一连续曲线）。
      const ix = this.phone.ix;
      const useIx = ix && !ix.legacy; // ?phoneUse=e 旧路径：不做连续透明度/虚化
      const cp = useIx ? ix.clarityPhone : 1;
      const blur = Math.max(0, 1 - cp) * 4;
      const f = blur > 0.15 ? `blur(${blur.toFixed(2)}px)` : '';
      const op = useIx && ix.phoneOpacity != null ? ix.phoneOpacity : 1;
      if (this.phone.canvas) {
        this.phone.canvas.style.filter = f;
        this.phone.canvas.style.opacity = String(op);
      }
      this.el.style.filter = f;
      this.el.style.opacity = String(op);
      // 完全看路（phoneIn≈0）时彻底隐藏，避免残留一圈"灰块"
      const vis = op > 0.02 ? '' : 'hidden';
      this.el.style.visibility = vis;
      if (this.phone.canvas) this.phone.canvas.style.visibility = vis;
      // 圆环透明度由 wInteract 连续给出（不再有 on/off 切换）
      if (this.cursor) this.cursor.update(ix ? ix.cursorMode : 'hidden', ix ? ix.cursor : null, ix ? ix.embedded : false, ix ? ix.cursorAlpha : 0, ix ? (ix.edgeHint || 0) : 0, rect);

      // 灰尘与反光联动：反光扫过的地方脏污才"显形"（真实玻璃上灰尘主要靠散射看到）
      if (!this._dustDebug && this.glass._mean != null) {
        const lit = Math.min(1, Math.max(0, this.glass._mean * 1.6));
        this.dust.style.opacity = String(0.5 + 0.3 * lit);
      }
    }
  }
}
