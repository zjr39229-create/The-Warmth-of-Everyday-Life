// 第三幕 · 手机机身（真模型）= 第一幕同一份 GLB，独立 canvas `#phone` + 独立 three renderer。
//
// 分工（与点云版 `scene/phone.js` 完全一致，只是换了画法）：
//   · 机身 → 本文件（`#phone`，z=5，透明叠加在主画布之上）
//   · 屏幕内容 → 仍是 DOM 单应（`gfx/screen.js`），四角来自 GLB 的 `screen_area` 节点
//
// 三个必须照抄第一幕的地方（抄错就会翻面/错位/糊）：
//   1. 相机基向量：three 相机看 −Z，第三幕 `fwd` 是 +Z → makeBasis(right, up, −fwd)；
//   2. 单位：GLB 是 mm（screen_area z=+4.325），根节点基向量乘 0.001 → 米；
//   3. 屏幕四角：`screen_area.matrixWorld` 作用到 (±36.365, ±78.745, 0) mm（TL/TR/BR/BL）。
//
// 资产：`assets/k100.glb`（3.1 MB，运行时 fetch；不 base64 内联，bundle 体积交给构建期）。
// three 从第一幕的 node_modules 解析（相对路径 → esbuild 与 http 两种模式都成立；
// http 模式下 GLTFLoader 内部的裸 'three' 由 viewer.html 的 importmap 指到同一 URL）。

import * as THREE from '../../../act1-phone/act1-scene/node_modules/three/build/three.module.js';
import { GLTFLoader } from '../../../act1-phone/act1-scene/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import { qf } from '../core/params.js';

// ---- 冻结的屏幕常量（真身：GLB 的 GEO-screen-preview = 72.73 × 157.49 mm）----
// 旧的 68.7 × 148.8 那套已废弃（比真机显示面小 5.5%，贴上去会露边框/错位）。
export const SCREEN_MM = { w: 72.73, h: 157.49, z: 4.325 };
export const SCREEN_M = { w: SCREEN_MM.w / 1000, h: SCREEN_MM.h / 1000, z: SCREEN_MM.z / 1000 };
export const LOGIC = { w: 412, h: 892 }; // 屏幕 DOM 的逻辑分辨率（412×892，比例与物理一致）

const MM = 0.001;
const V3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);

// 视空间里的三个基向量（与 scene/phone.js 的 center()/axes() 同一套数学：距离 0.30m、低 0.020、tilt 0.32）
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class Phone3D {
  /**
   * @param {HTMLCanvasElement} canvas `#phone`（全屏、pointer-events:none、z=5）
   * @param {{dist?:number, low?:number, tilt?:number}} [opts]
   */
  constructor(canvas, opts = {}) {
    if (!canvas) throw new Error('Phone3D: 缺少 #phone canvas');
    if (canvas.__dshPhone3D) throw new Error('Phone3D: #phone 上已有实例');
    canvas.__dshPhone3D = this;
    this.canvas = canvas;

    // 手握姿态（第三幕只有"在手里"一个维度，A/B 用 ?phoneDist/phoneLow/tilt3d）
    this.camera = opts.camera || null;   // 姿态基准（play/act3.js 的 makeAnchors 会无参调用 center()/axes()）
    this.dist = opts.dist ?? 0.30;
    this.low = opts.low ?? -0.020;
    this.tilt = opts.tilt ?? qf('tilt3d', 0.32);

    // 与点云版同名同义的状态（main.js / 外壳协议 / __act3.phone 都读这几个）
    this.drop = 0;      // 0..1 放下（下沉 + 前倾）
    this.dissolve = 0;  // 本版不散粒子（保留字段，main 的溶解淡出逻辑照旧生效）
    this.shake = 0;     // 轻震（buzz）
    this.visible = true;

    this.model = new Float32Array(16); // 机身局部（米）→ 世界 4×4（列主序），与点云版同构
    this.loaded = false;
    this.triangles = 0;
    this.nodes = 0;
    this.screenArea = null;
    this.bbox = null;    // GLB 局部 mm 包围盒
    this._css = [0, 0];
    this._filter = '';
    this._shown = true;

    // 独立渲染器：alpha 透明（底下是主画面）、ACES、sRGB —— 与第一幕 device.js 同参数
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.setClearColor(0x000000, 0);

    this.scene = new THREE.Scene();
    this.camera3 = new THREE.PerspectiveCamera(37, 16 / 9, 0.01, 60);

    // 灯（跟手机姿态走：主光永远在屏幕左上，rim 在背后）——抄第一幕 pivot 下挂灯的做法
    this.rig = new THREE.Group();
    this.scene.add(this.rig);
    this.rig.add(new THREE.HemisphereLight(0xf4f6fa, 0x9a958c, 1.15));
    const key = new THREE.DirectionalLight(0xfff2e2, 2.1);
    key.position.set(0.45, 0.85, 0.75);
    this.rig.add(key);
    const rim = new THREE.DirectionalLight(0xc8d8ff, 0.9);
    rim.position.set(-0.7, -0.2, -0.6);
    this.rig.add(rim);

    // 机身根节点：matrixAutoUpdate=false（每帧写 pose，含 mm→m 的 0.001 缩放）
    this.root = new THREE.Group();
    this.root.matrixAutoUpdate = false;
    this.scene.add(this.root);

    this._buildEnv();
  }

  // ---------------------------------------------------------------- 环境图（PMREM）
  /**
   * 程序化等距柱状环境图：顶灯 / 窗墙 / 地面。GLB 没有贴图，金属中框与玻璃全靠 envMap 出反射。
   * 分辨率 1024×512 是折中（第一幕用 2048×1024 是为了 50° 视场下的玻璃清晰度；
   * 第三幕手机只占画面下半，1024 足够，且烘 PMREM 快一倍）。
   */
  _buildEnv() {
    const W = 1024, H = 512;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0.0, '#f2ece1');
    grd.addColorStop(0.22, '#dad7d1');
    grd.addColorStop(0.34, '#c3beb5');
    grd.addColorStop(0.46, '#b6b0a7');
    grd.addColorStop(0.5, '#f3f7fd'); // 地平线：最亮的一条（玻璃反射靠它）
    grd.addColorStop(0.56, '#c4bdb1');
    grd.addColorStop(0.76, '#a79f94');
    grd.addColorStop(1.0, '#7c766e');
    g.fillStyle = grd;
    g.fillRect(0, 0, W, H);

    // 窗墙（360° 铺满：玻璃的反射方向 ≈ −视线，会随相机朝向转）
    const N = 16;
    const winTop = H * 0.20, winH = H * 0.30;
    for (let i = 0; i < N; i++) {
      const u = (i / N) * W, w = W / N;
      const wg = g.createLinearGradient(0, winTop, 0, winTop + winH);
      wg.addColorStop(0, 'rgba(255,255,255,0.98)');
      wg.addColorStop(0.52, 'rgba(230,240,255,0.95)');
      wg.addColorStop(1, 'rgba(166,182,202,0.9)');
      g.fillStyle = wg;
      g.fillRect(u + w * 0.11, winTop, w * 0.78, winH);
      g.fillStyle = 'rgba(54,51,47,0.92)';
      g.fillRect(u + w * 0.11 + w * 0.78 - 1.2, winTop, 2.4, winH);
      g.fillRect(u + w * 0.11, winTop, w * 0.78, 2.4);
      g.fillRect(u + w * 0.11, winTop + winH - 2.4, w * 0.78, 2.4);
    }
    // 天顶灯带
    for (let i = 0; i < N; i++) {
      const u = (i / N) * W + (W / N) * 0.5;
      g.fillStyle = 'rgba(255,250,238,0.95)';
      g.fillRect(u - 12, H * 0.09, 24, H * 0.03);
    }
    // 太阳斑（黄昏：偏低 + 暖）
    const sx = (168 / 360) * W, sy = (90 - 9) / 180 * H;
    const sun = g.createRadialGradient(sx, sy, 1, sx, sy, W * 0.05);
    sun.addColorStop(0, 'rgba(255,242,225,1)');
    sun.addColorStop(0.35, 'rgba(255,236,205,0.35)');
    sun.addColorStop(1, 'rgba(255,236,205,0)');
    g.fillStyle = sun;
    g.fillRect(0, 0, W, H);

    const tex = new THREE.CanvasTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    try {
      this.envRT = pmrem.fromEquirectangular(tex);
      this.scene.environment = this.envRT.texture;
      this.scene.environmentIntensity = 0.85;
    } finally {
      pmrem.dispose();
      tex.dispose();
    }
  }

  // ---------------------------------------------------------------- 载入
  /** @param {string} url GLB 地址（http 下相对 viewer.html；file:// 不支持 fetch，会走点云兜底） */
  async load(url) {
    const t0 = performance.now();
    const res = await fetch(url, { cache: 'force-cache' });
    if (!res.ok) throw new Error(`GLB fetch ${res.status} ${url}`);
    const buf = await res.arrayBuffer();
    const loader = new GLTFLoader();
    const gltf = await new Promise((resolve, reject) => {
      try {
        loader.parse(buf, '', resolve, reject);
      } catch (e) {
        reject(e);
      }
    });
    const glb = gltf.scene;
    // 单位先不改：glb 内部一律 mm，靠 root 的 0.001 基向量缩到米（子节点 translation 保持可读）
    glb.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(glb);
    this.bbox = { min: box.min.toArray(), max: box.max.toArray() };
    this.root.add(glb);
    this.glb = glb;
    this.screenArea = glb.getObjectByName('screen_area') || null;
    if (!this.screenArea) console.warn('[phone3d] screen_area 缺失 → 屏幕四角退回本地点');
    let tris = 0, nodes = 0;
    glb.traverse((o) => {
      nodes++;
      if (!o.isMesh || !o.geometry) return;
      const g = o.geometry;
      tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    });
    this.triangles = Math.round(tris);
    this.nodes = nodes;
    this._applyMaterials(glb);
    this.loaded = true;
    console.log(`[phone3d] loaded ${Math.round(performance.now() - t0)}ms · nodes=${nodes} tris=${this.triangles} screen_area=${!!this.screenArea}`);
    return this;
  }

  /**
   * 分层 PBR：GLB 无 UV、多数材质未写 metallicFactor（glTF 缺省 = 1.0 全金属），
   * 所以每个材质都必须显式给 metalness。数值与第一幕 device.js `_applyMaterials` **完全一致**
   * （TUNE_WHITE 是跨幕基准，改了第三幕就和第一/二幕不是同一台机器）。
   */
  _applyMaterials(root) {
    const TUNE_BASE = {
      'MAT-Black cover glass': { metalness: 0.0, roughness: 0.035, env: 1.35, clearcoat: 1.0, clearcoatRoughness: 0.03 },
      'MAT-Optical blue': { metalness: 0.9, roughness: 0.08, env: 1.8 },
      'MAT-USB brushed steel': { metalness: 1.0, roughness: 0.34, env: 1.2 },
      'MAT-USB contacts': { metalness: 1.0, roughness: 0.22, env: 1.3 },
      'MAT-Black seals': { metalness: 0.0, roughness: 0.85, env: 0.5 },
      'MAT-Flash diffuser': { metalness: 0.0, roughness: 0.45, env: 1.0 },
    };
    const TUNE_WHITE = {
      'MAT-Green satin back': {
        color: '#e6e4de', metalness: 0.0, roughness: 0.40, env: 1.0,
        clearcoat: 0.5, clearcoatRoughness: 0.36, ior: 1.5,
      },
      'MAT-Green anodized frame': {
        color: '#c8c6c1', metalness: 1.0, roughness: 0.32, env: 1.25, clearcoat: 0.0,
      },
      'MAT-Polished green rim': {
        color: '#e2e0db', metalness: 1.0, roughness: 0.14, env: 1.45,
      },
      'MAT-Camera green': {
        color: '#e0ddd7', metalness: 0.0, roughness: 0.38, env: 1.0,
        clearcoat: 0.35, clearcoatRoughness: 0.4,
      },
      'MAT-Printed silver': { color: '#8e8c88', metalness: 0.35, roughness: 0.45, env: 1.0 },
      'MAT-Antenna dark green polymer': { color: '#2c2b29', metalness: 0.0, roughness: 0.75, env: 0.6 },
    };
    root.traverse((o) => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        const t = TUNE_WHITE[m.name] || TUNE_BASE[m.name];
        if (t) {
          if (t.color) m.color.set(t.color);
          if (t.metalness !== undefined) m.metalness = t.metalness;
          if (t.roughness !== undefined) m.roughness = t.roughness;
          if (t.clearcoat !== undefined && 'clearcoat' in m) m.clearcoat = t.clearcoat;
          if (t.clearcoatRoughness !== undefined && 'clearcoatRoughness' in m) m.clearcoatRoughness = t.clearcoatRoughness;
          if (t.ior !== undefined && 'ior' in m) m.ior = t.ior;
          if (t.env !== undefined) m.envMapIntensity = t.env;
        } else {
          // 未登记的材质：至少给个金属度，避免 glTF 缺省 1.0 全镜面
          if (m.isMeshStandardMaterial) m.metalness = Math.min(m.metalness, 0.85);
        }
        if (m.isMeshStandardMaterial) m.side = THREE.FrontSide;
        m.needsUpdate = true;
      }
    });
  }

  // ---------------------------------------------------------------- 姿态（与点云版同一套）
  center(cam = this.camera) {
    const { fwd, up } = cam.basis();
    const p = cam.pos;
    return [
      p[0] + fwd[0] * this.dist + up[0] * this.low,
      p[1] + fwd[1] * this.dist + up[1] * this.low,
      p[2] + fwd[2] * this.dist + up[2] * this.low,
    ];
  }

  axes(cam = this.camera) {
    const { fwd, up } = cam.basis();
    let n = [-fwd[0] + up[0] * this.tilt, -fwd[1] + up[1] * this.tilt, -fwd[2] + up[2] * this.tilt];
    n = norm(n);
    let x = norm(cross(up, n)); // 水平右向
    const y = cross(n, x);
    return { x, y, n };
  }

  /**
   * 每帧：算 pose（模型矩阵）→ 同步 three 相机 → 读出屏幕四角。
   * @param {number} dt
   * @param {import('../core/camera.js').Camera} cam
   * @param {[number,number]} css 视口 CSS 尺寸
   */
  update(dt, a0, b0, c0) {
    // 兼容两种调用：update(dt, cam, css) 与 update(dt, t, cam, css)
    const cam = (a0 && typeof a0.basis === 'function') ? a0 : b0;
    const css = (a0 && typeof a0.basis === 'function') ? b0 : c0;
    if (!cam || typeof cam.basis !== 'function') return;
    this.camera = cam;
    this.shake = Math.max(0, this.shake - dt * 2.2);
    // 独立上下文的尺寸跟视口（CSS 层负责拉伸，drawingBuffer 跟 dpr）
    const cw = Math.max(2, Math.round(css[0]));
    const chh = Math.max(2, Math.round(css[1]));
    if (cw !== this._css[0] || chh !== this._css[1]) {
      this._css = [cw, chh];
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(cw, chh, false);
    }
    const { x, y, n } = this.axes(cam);
    const c = this.center(cam);
    const { up, fwd } = cam.basis();
    const dropM = this.drop * 0.20;   // 放下的下沉量（m）
    const backM = this.drop * 0.055;  // 同时往后收，读起来像"放到桌上"
    const shake = Math.sin(this.shake * 90) * 0.35 + Math.sin(this.shake * 37) * 0.65;
    const cx = c[0] - up[0] * dropM + fwd[0] * backM + x[0] * this.shake * shake * 0.004;
    const cy = c[1] - up[1] * dropM + fwd[1] * backM + x[1] * this.shake * shake * 0.004;
    const cz = c[2] - up[2] * dropM + fwd[2] * backM + x[2] * this.shake * shake * 0.004;
    // 前倾：绕 x 轴把顶部向观察者翻
    const t = this.drop * 0.42;
    const ct = Math.cos(t), st = Math.sin(t);
    const y2 = [y[0] * ct + n[0] * st, y[1] * ct + n[1] * st, y[2] * ct + n[2] * st];
    const n2 = [n[0] * ct - y[0] * st, n[1] * ct - y[1] * st, n[2] * ct - y[2] * st];

    // 与点云版同构的 model（列主序，米）
    const m = this.model;
    m[0] = x[0]; m[1] = x[1]; m[2] = x[2]; m[3] = 0;
    m[4] = y2[0]; m[5] = y2[1]; m[6] = y2[2]; m[7] = 0;
    m[8] = n2[0]; m[9] = n2[1]; m[10] = n2[2]; m[11] = 0;
    m[12] = cx; m[13] = cy; m[14] = cz; m[15] = 1;

    // GLB 根节点：同一组基向量 × 0.001（mm → 米）
    if (this.glb) {
      const e = this.root.matrix.elements;
      e[0] = x[0] * MM; e[1] = x[1] * MM; e[2] = x[2] * MM; e[3] = 0;
      e[4] = y2[0] * MM; e[5] = y2[1] * MM; e[6] = y2[2] * MM; e[7] = 0;
      e[8] = n2[0] * MM; e[9] = n2[1] * MM; e[10] = n2[2] * MM; e[11] = 0;
      e[12] = cx; e[13] = cy; e[14] = cz; e[15] = 1;
      this.root.updateMatrixWorld(true);
    }
    // 灯跟随手机姿态（基向量正交 → 用同一组基做 rig 的朝向；只关心方向）
    this.rig.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V3(x), V3(y2), V3(n2)));

    this._syncCamera(cam, css);
  }

  _syncCamera(cam, css) {
    const { right, up, fwd } = cam.basis();
    const c3 = this.camera3;
    c3.position.set(cam.pos[0], cam.pos[1], cam.pos[2]);
    // three 相机看 −Z：第三个基向量取 −fwd。这一条写错屏幕就会镜像/翻面。
    const mb = new THREE.Matrix4().makeBasis(V3(right), V3(up), V3(fwd).negate());
    c3.quaternion.setFromRotationMatrix(mb);
    c3.fov = cam.fov;
    c3.aspect = Math.max(0.01, css[0] / css[1]);
    c3.updateProjectionMatrix();
    c3.updateMatrixWorld();
  }

  /** 屏幕四角（世界坐标，米）：TL / TR / BR / BL —— 直接喂给 gfx/screen.js 的单应 */
  screenCorners() {
    const hw = SCREEN_MM.w / 2, hh = SCREEN_MM.h / 2;
    const out = [];
    const mats = this.screenArea ? this.screenArea.matrixWorld.elements : null;
    const m = mats || this.root.matrix.elements;
    const z = mats ? 0 : SCREEN_MM.z; // screen_area 自带 +4.325mm；缺节点时补上
    for (const [sx, sy] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) {
      const lx = sx * hw, ly = sy * hh, lz = z;
      out.push([
        m[0] * lx + m[4] * ly + m[8] * lz + m[12],
        m[1] * lx + m[5] * ly + m[9] * lz + m[13],
        m[2] * lx + m[6] * ly + m[10] * lz + m[14],
      ]);
    }
    return out;
  }

  /** 投影包围盒（CSS px）—— `__act3.phoneExtent()` 的 GLB 版 */
  extent(cam, W, H) {
    if (!this.bbox) return null;
    const { min, max } = this.bbox;
    const m = this.root.matrix.elements;
    let minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
    let behind = 0;
    for (const [sx, sy, sz] of [
      [0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [1, 0, 1], [0, 1, 1], [1, 1, 1],
    ]) {
      const lx = sx ? max[0] : min[0], ly = sy ? max[1] : min[1], lz = sz ? max[2] : min[2];
      const p = [
        m[0] * lx + m[4] * ly + m[8] * lz + m[12],
        m[1] * lx + m[5] * ly + m[9] * lz + m[13],
        m[2] * lx + m[6] * ly + m[10] * lz + m[14],
      ];
      const pr = cam.project(p, W, H);
      if (pr.behind) { behind++; continue; }
      if (pr.x < minx) minx = pr.x;
      if (pr.x > maxx) maxx = pr.x;
      if (pr.y < miny) miny = pr.y;
      if (pr.y > maxy) maxy = pr.y;
    }
    const corners = this.screenCorners().map((p) => {
      const pr = cam.project(p, W, H);
      return pr.behind ? [Math.round(pr.x), Math.round(pr.y)] : [Math.round(pr.x), Math.round(pr.y)];
    });
    return {
      kind: 'glb',
      nodes: this.nodes,
      triangles: this.triangles,
      minx, maxx, miny, maxy,
      behind,
      bboxMM: { min: this.bbox.min.map((v) => +v.toFixed(2)), max: this.bbox.max.map((v) => +v.toFixed(2)) },
      screenCorners: corners,
      screenCornersWorld: this.screenCorners().map((p) => p.map((v) => +v.toFixed(5))),
      screenMM: SCREEN_MM,
      logic: LOGIC,
      model: Array.from(this.model).map((v) => +v.toFixed(5)),
    };
  }

  stats() {
    return {
      kind: 'glb',
      nodes: this.nodes,
      triangles: this.triangles,
      drawCalls: this.renderer.info.render.calls,
      bboxMM: this.bbox ? { min: this.bbox.min.map((v) => +v.toFixed(2)), max: this.bbox.max.map((v) => +v.toFixed(2)) } : null,
      screenArea: !!this.screenArea,
      screenMM: SCREEN_MM,
      logic: LOGIC,
      pose: { dist: this.dist, low: this.low, tilt: this.tilt, drop: +this.drop.toFixed(3), visible: this.visible },
      canvas: [this.canvas.width, this.canvas.height],
    };
  }

  // ---------------------------------------------------------------- 绘制
  /**
   * CSS 层滤镜：场景 DOF 拍不到这个独立 canvas，所以虚化/压暗/淡出只能走 `filter` + `opacity`。
   * @param {{bright?:number, saturate?:number, blur?:number, opacity?:number}} look
   */
  setLook(look) {
    const bright = clamp(look.bright ?? 1, 0, 3);
    const sat = clamp(look.saturate ?? 1, 0, 2);
    const blur = clamp(look.blur ?? 0, 0, 14);
    const op = clamp(look.opacity ?? 1, 0, 1);
    const f = `brightness(${bright.toFixed(3)}) saturate(${sat.toFixed(3)})` +
      (blur > 0.02 ? ` blur(${blur.toFixed(2)}px)` : '');
    if (f !== this._filter) {
      this._filter = f;
      this.canvas.style.filter = f;
    }
    if (op !== this._opacity) {
      this._opacity = op;
      this.canvas.style.opacity = op >= 0.999 ? '' : String(op);
    }
  }

  render(exposure = 1.05) {
    if (!this.loaded) return false;
    this.renderer.toneMappingExposure = exposure;
    this.canvas.style.display = '';
    this._shown = true;
    this.renderer.render(this.scene, this.camera3);
    return true;
  }

  hideCanvas() {
    if (!this._shown) return;
    this._shown = false;
    this.canvas.style.display = 'none';
  }
}

export default Phone3D;
