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

    document.body.appendChild(this.el);

    this._v = new THREE.Vector3();
    this._cam = new THREE.Vector3();
  }

  /**
   * 程序化生成一张"屏幕脏污"贴图：灰尘颗粒 + 油指纹 + 细划痕。
   * 全部是低透明度，目的是"看不太出来但摘不掉"。
   */
  _makeDust() {
    const w = 824;
    const h = 1784;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    const rnd = (a, b) => a + Math.random() * (b - a);

    // 油污 / 指纹：几团很淡的椭圆
    for (let i = 0; i < 6; i++) {
      const x = rnd(0, w);
      const y = rnd(0, h);
      const r = rnd(w * 0.16, w * 0.4);
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, 'rgba(255,255,255,0.045)');
      grd.addColorStop(0.65, 'rgba(255,255,255,0.018)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }

    // 灰尘颗粒：大小和透明度都随机，密集但不可见
    for (let i = 0; i < 1100; i++) {
      const x = rnd(0, w);
      const y = rnd(0, h);
      const r = rnd(0.6, 2.4);
      g.fillStyle = `rgba(255,255,255,${rnd(0.04, 0.2)})`;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }

    // 细划痕：短曲线，带一点弧度
    for (let i = 0; i < 16; i++) {
      const x = rnd(0, w);
      const y = rnd(0, h);
      const len = rnd(24, 160);
      const ang = rnd(-0.7, 0.7) + (Math.random() < 0.3 ? Math.PI / 2 : 0);
      g.strokeStyle = `rgba(255,255,255,${rnd(0.05, 0.13)})`;
      g.lineWidth = rnd(0.5, 1.3);
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(
        x + Math.cos(ang) * len * 0.5 + rnd(-8, 8),
        y + Math.sin(ang) * len * 0.5 + rnd(-8, 8),
        x + Math.cos(ang) * len,
        y + Math.sin(ang) * len
      );
      g.stroke();
    }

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
  }
}
