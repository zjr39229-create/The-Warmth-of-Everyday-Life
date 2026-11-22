// 第三幕 · 手机机身（真模型）= 第一幕同一份 GLB，独立 canvas `#phone` + 独立 three renderer。
//
// 分工（与点云版 `scene/phone.js` 完全一致，只是换了画法）：
//   · 机身 → 本文件（`#phone`，z=5，透明叠加在主画布之上）
//   · 屏幕内容 → 仍是 DOM 单应（`gfx/screen.js`），四角来自 GLB **真正显示面** `GEO-screen-preview`
//
// 三个必须照抄第一幕的地方（抄错就会翻面/错位/糊）：
//   1. 相机基向量：three 相机看 −Z，第三幕 `fwd` 是 +Z → makeBasis(right, up, −fwd)；
//   2. 单位：GLB 是 mm，根节点基向量乘 0.001 → 米；
//   3. 屏幕四角：`GEO-screen-preview` 的 node.matrixWorld 作用到 (±36.365, ±78.745, +0.01) mm。
//
// 2a（屏幕贴合）：以前喂的是空节点 `screen_area`（z=+4.325），它只是显示面上方 15µm 的
// 定位占位；真正可视的显示面是 `GEO-screen-preview`：72.73×157.49 mm、前表面 z=+4.31、
// **圆角半径 7.50 mm**（对 472 个边界点做圆拟合，RMSE 1.6µm）。DOM 屏幕原来用 CSS 的
// 20px 圆角，比模型小一半，四个角的屏幕内容会压到前盖玻璃的圆角/倒角上（"角部突起/凹陷"）。
// 现在：四角来自被测显示面，圆角半径也按同一个测量值下发（screen.js 写进 #screen 的
// border-radius），所以屏幕可见轮廓与模型显示面同一条圆角弧。
// 前盖玻璃（glass_front）实测最高 z=+4.275 < 显示面 +4.31，不遮挡显示面；但仍按倒角
// 留 0.08 mm 安全内缩，避免 DOM 抗锯齿边越过显示面边缘。
//
// 3（手持呼吸）：弹簧/阻尼 + 低频正弦的**毫米级**位移（峰值 ≈3.0 mm 竖直 / 1.6 mm 横向 / 0.20° 滚转，
// 周期 4.8–27.3s，全部是低频）；键盘弹起时整机沿视线 up 上浮 kbLiftM（24 mm），曲线与屏内键盘同一支
// （screen.js 的 UI_ANIM.kb=260ms / cubic-bezier(.22,.61,.36,1)，由 main.js 求值后传入）。
//
// 资产：`assets/k100.glb`（3.1 MB，运行时 fetch；不 base64 内联，bundle 体积交给构建期）。
// three 已 **vendor 进本幕**：`vendor/three/`（见 tools/vendor-three.mjs 与 vendor/three/VENDOR.md；
// 目录结构与第二幕的 `act2-runtime/vendor/three` 一致）。以前用相对路径跨到
// `../act1-phone/act1-scene/node_modules/three/…`，只有在"仓库根"作静态服务器根时才解析得到；
// server 根是 `scenes/act3-splat` 时那个请求是 404 → 本文件动态 import 失败 → 整页 fail-loud
// （真机、呼吸/上浮/圆角/切应用全部消失）。现在两条服务器根都只请求本幕目录内的文件，
// `viewer.html` 的 importmap 也随之删除（addons 的裸 'three' 已改写成相对路径）。

import * as THREE from '../../vendor/three/three.module.js';
import { GLTFLoader } from '../../vendor/three/loaders/GLTFLoader.js';
import { qf } from '../core/params.js';

// ---- 冻结的屏幕常量（真身：GLB 的 GEO-screen-preview = 72.73 × 157.49 mm）----
// 旧的 68.7 × 148.8 那套已废弃（比真机显示面小 5.5%，贴上去会露边框/错位）。
// z 取显示面前表面：GEO-screen-preview 节点 z=+4.30，几何 z=±0.01 → 前表面 +4.31。
// （旧值 4.325 来自空节点 screen_area，只在显示面上方 15µm，投影差 <0.01px；统一成真面。）
export const SCREEN_MM = { w: 72.73, h: 157.49, z: 4.31 };
export const SCREEN_M = { w: SCREEN_MM.w / 1000, h: SCREEN_MM.h / 1000, z: SCREEN_MM.z / 1000 };
export const LOGIC = { w: 412, h: 892 }; // 屏幕 DOM 的逻辑分辨率（412×892，比例与物理一致）

// 2a 实测（GLB 静态资产，这里是从网格测出来的结果，运行时还会再测一次并覆盖）：
export const DISPLAY_MM = {
  w: 72.73, h: 157.49, z: 4.31, // 显示面尺寸 / 前表面
  r: 7.50,                      // 圆角半径（对边界做圆拟合：RMSE 1.6µm，最大外溢 6.5µm）
  bevel: 0.08,                  // 前盖玻璃倒角的安全内缩（mm）
};

// 3 手持呼吸 / 键盘上浮的数值（**唯一参数源**：main.js 只写 kbLift/breathOn，摆动全在这里）
//
// 2026-11-22 第二轮（用户反馈"钉死在窗口上"）：
//   · 振幅整体 ×3.1–3.5，机身读起来是"手在端着"，不再是贴片；
//   · 频率**一支没动**（周期最短仍是 4.8s，见下表），所以只是变大、不是变抖；
//   · 弹簧仍是 2.1 rad/s 临界阻尼 → C1 连续，任何时刻相邻帧位移 ≤0.05mm（实测绘总表见下）。
//
// 分量 → 角频率（rad/s） → 周期（s） → 振幅（m）：
//   竖直 y1  0.31  20.3s  0.00193
//   竖直 y2  0.73   8.6s  0.00092
//   竖直 y3  1.31   4.8s  0.00041      （合计 p-p ≈5.9mm / ±2.95mm）
//   横向 x1  0.23  27.3s  0.00115
//   横向 x2  0.61  10.3s  0.00055      （合计 p-p ≈3.2mm / ±1.60mm）
//   滚转 r1  0.27  23.3s  0.0035 rad   （±0.197°）
// 注：横向/滚转的第一支周期 27.3s / 23.3s 比 20s 更长（**原样保留**，比 4.8–20s 更慢＝更不像抖）。
export const MOTION = {
  breathY: [0.00193, 0.00092, 0.00041], // 三支低频正弦的竖直振幅（m），角频率 0.31/0.73/1.31 rad/s
  breathX: [0.00115, 0.00055],          // 横向振幅（m），角频率 0.23/0.61 rad/s
  breathRoll: 0.0035,                   // 绕屏幕法线的滚转（rad ≈0.20°）
  breathW: 2.1,                          // 弹簧角频率（rad/s，临界阻尼）
  breathZeta: 1.0,
  // 键盘弹起时整机上浮。**24mm 而不是 9mm**：外部回复胶囊的纵向公式是
  // cy = (机身投影下边缘 + 视口底)/2，1280×720 下机身下边缘原本只到 y≈706
  // （离窗口底 13.85px），58px 高的胶囊会横跨 684…742 —— 压屏幕且溢出窗口 22px。
  // 反解"胶囊整块可见 + 在手机外面"需要机身下边缘 ≤ H − h − 2·margin = 650，
  // 即再抬 ~56px ≈ 14.5mm。曲线仍是 UI_ANIM，不产生跳位（见 capsule3/report.json）。
  kbLiftM: 0.026,
  // ---- 切应用反冲（kick）--------------------------------------------------------
  // **已删除**（用户反馈"换 APP 到 QQ 时手机会往上额外跳一下"）。旧版这里是：
  //   kickM: 0.0022（沿视线 up 顶起 2.2mm）+ kickTilt: 0.010（低头 0.010rad≈0.57°），
  //   由 main.js 的 applyWindowState 写 `motion.kick = sin(π·progress)` 驱动。
  // 它和窗口转场没有因果关系（窗口是屏幕内的 DOM，机身凭什么被顶），读起来就是"跳一下"：
  // 转场 460ms 内机身多走 2.2mm ≈ 7.9px。现在转场只动窗口层，机身只剩持机摆动；
  // `Phone3D.kick` 字段保留（main.js 仍写 0、stats() 仍报）但姿态里不再乘它。
  // ---- 轻震（buzz）------------------------------------------------------------
  // 旧实现是 `phone.shake = 1.0` 直接跳变，位移按 sin(shake*90) 求值 → 注入那一帧
  // 位移从 0 一步跨到 2.6–5.4 mm（60fps 下等于 10–20 px 的瞬移），这就是用户看到的
  // "消息到达时手机跳一下"。现在拆成「振幅包络 ramp + 低频双正弦」：
  //   · 45 ms 内 smoothstep 起振 → 位置 C0 连续（注入帧位移 ≈0）；
  //   · 7.9 / 11.3 Hz 两个分量（60fps 下每周期 5–7 帧，不再混叠成瞬移）；
  //   · 峰值位移 1.6 mm、滚转 0.02°、俯仰 0.014° —— 读起来是"嗡一下"，不是"跳一下"。
  buzzM: 0.0016,
  buzzAttack: 0.045,
  buzzDecay: 2.0,
  buzzHz: [7.9, 11.3],
  buzzTilt: 0.00035,
};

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
    this.shake = 0;     // 轻震请求振幅 0..1（buzz() 写入；实际位移见 shakeAmp）
    this.shakeT0 = -1e9; // 本次振动的起点（内部时钟秒）
    this.shakeAmp = 0;   // 本帧合成振幅（= 请求 × 起振包络），探针读它
    this._buzzT0 = -1e9;
    this._buzz = { amp: 0, w1: 0, w2: 0 };
    this.visible = true;

    // 3 手持运动（全部由主循环时间参数驱动；不写 CSS 动画，advanceTo 可确定性复现）
    this.time = 0;              // 内部时钟（main 传 state.t 时以它为准）
    this.breathOn = true;       // 低头持机段才呼吸；抬头/放下时关掉
    this.breath = { x: 0, y: 0, roll: 0, vx: 0, vy: 0, vr: 0 };
    this.kbLift = 0;            // 0..1 键盘上浮量（main 用 UI_ANIM.kb 曲线求值后写入）
    this.kick = 0;              // 0..1 切应用反冲的**遗留字段**：姿态不再乘它（main 仍写 0、stats() 仍报）
    this.motion = { dx: 0, dy: 0, roll: 0, dropPitch: 0 }; // 最近一帧的合成量（探针/统计用）
    this.display = null;        // 2a：从 GLB 网格测出的显示面（尺寸/前表面/圆角半径）

    this.model = new Float32Array(16); // 机身局部（米）→ 世界 4×4（列主序），与点云版同构
    this.loaded = false;
    this.triangles = 0;
    this.nodes = 0;
    this.screenArea = null;
    this.bbox = null;    // GLB 局部 mm 包围盒
    this._css = [0, 0];
    this._filter = '';
    this._shown = true;
    this._shrunk = false;
    this._lastDraw = null;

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
  /**
   * @param {string} url GLB 地址。两种形态：
   *   · `./assets/k100.glb`（http/外壳）：普通 fetch；
   *   · `data:model/gltf-binary;base64,…`（离线包 tools/build-local.mjs 内联）：**不走 fetch**，
   *     直接 atob 出字节 —— file:// 下 fetch 任何本地文件都会被 CORS 拦掉，这就是
   *     "双击打开只剩一层粒子"的根因。内联后离线入口也能拿到真模型。
   */
  async load(url) {
    const t0 = performance.now();
    let buf;
    if (/^data:/i.test(url)) {
      const comma = url.indexOf(',');
      const head = url.slice(0, comma);
      const body = url.slice(comma + 1);
      if (!/;base64/i.test(head)) throw new Error('内联 GLB 不是 base64 data URL');
      const bin = atob(body);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      buf = bytes.buffer;
    } else {
      let res;
      try {
        res = await fetch(url, { cache: 'force-cache' });
      } catch (e) {
        throw new Error(`GLB fetch 失败（${url}）：${e && (e.message || e)}` +
          (location.protocol === 'file:' ? ' —— file:// 不允许 fetch 本地文件，请用 HTTP/外壳入口，或用离线包（内联 GLB）' : ''));
      }
      if (!res.ok) throw new Error(`GLB fetch ${res.status} ${url}`);
      buf = await res.arrayBuffer();
    }
    if (!buf || !buf.byteLength) throw new Error('GLB 为空：' + url);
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
    // 2a：直接测真正可视的显示面网格（GEO-screen-preview），而不是 screen_area 空节点。
    this.display = this._measureDisplay(glb);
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
    const d = this.display;
    console.log(`[phone3d] loaded ${Math.round(performance.now() - t0)}ms · nodes=${nodes} tris=${this.triangles} screen_area=${!!this.screenArea}`);
    console.log(`[phone3d] display ${d.w.toFixed(2)}×${d.h.toFixed(2)}mm z=+${d.z.toFixed(3)} r=${d.r.toFixed(3)}mm` +
      ` → cornerInset=${d.cornerInset.toFixed(3)}mm rCss=${d.rCss.toFixed(1)}px (${d.source})`);
    return this;
  }

  /**
   * 2a · 从 GLB 网格量出**真正可视的显示面**：
   *   · 面尺寸/前表面 z：`GEO-screen-preview` 前层顶点（z=+0.01）→ 世界 +4.31mm；
   *   · 四角圆角半径：对圆角边界采样做圆拟合（正圆，r=7.50mm，RMSE 1.6µm）；
   *   · 前盖玻璃（glass_front）只拿来核对遮挡：它最高 z=+4.275 < 显示面 +4.31，
   *     不挡显示面；仍按倒角留 `bevel` 安全内缩。
   * 缺网格时退回到冻结常量（不影响兼容）。
   */
  _measureDisplay(glb) {
    let mesh = null;
    glb.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      if (!mesh && /screen[-_]?preview/i.test(o.name || '')) mesh = o;
    });
    let glass = null;
    glb.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      if (!glass && /glass[-_]?front/i.test(o.name || '')) glass = o;
    });
    const fallback = {
      source: 'fallback-constant',
      w: DISPLAY_MM.w, h: DISPLAY_MM.h, z: DISPLAY_MM.z, r: DISPLAY_MM.r,
      node: this.screenArea || this.glb,
      localZ: 0,
    };
    if (!mesh) return { ...fallback, ...this._displayDerived(fallback, null) };
    mesh.updateMatrixWorld(true);
    const pos = mesh.geometry.attributes.position;
    const n = pos.count;
    const v = new THREE.Vector3();
    let hw = 0, hh = 0, zmin = Infinity, zmax = -Infinity;
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, i);
      hw = Math.max(hw, Math.abs(v.x));
      hh = Math.max(hh, Math.abs(v.y));
      zmin = Math.min(zmin, v.z);
      zmax = Math.max(zmax, v.z);
    }
    // 圆角拟合：取前层（z≈zmax）的第一象限边界，按 y 采样 band 内最大 x，再做圆拟合。
    const zEps = Math.max(0.002, (zmax - zmin) * 0.25);
    const q = [];
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, i);
      if (v.z < zmax - zEps) continue;
      if (v.x <= 0 || v.y <= 0) continue;
      q.push([v.x, v.y]);
    }
    let r = DISPLAY_MM.r;
    let rmse = 0;
    if (q.length >= 8) {
      const ys = Array.from(new Set(q.map((p) => +p[1].toFixed(4)))).sort((a, b) => a - b);
      const samples = [];
      for (const y of ys) {
        let xm = -Infinity;
        for (const p of q) if (Math.abs(p[1] - y) < 1e-4 && p[0] > xm) xm = p[0];
        if (xm > -Infinity) samples.push([y, xm]);
      }
      let topX = 0;
      for (const [y, x] of samples) if (y > hh - 0.05 && x > topX) topX = x;
      const rEdge = hw - topX;
      let best = null;
      for (let cand = rEdge; cand <= rEdge + 2.5; cand += 0.005) {
        const cx = hw - cand, cy = hh - cand;
        let se = 0, cnt = 0, maxErr = -Infinity;
        for (const [y, x] of samples) {
          if (y < cy) continue;
          const dy = y - cy;
          if (dy > cand) continue;
          const pred = cx + Math.sqrt(Math.max(0, cand * cand - dy * dy));
          const e = pred - x;
          se += e * e; cnt++;
          if (e > maxErr) maxErr = e;
        }
        if (cnt >= 6 && maxErr < 0.05) {
          const err = Math.sqrt(se / cnt);
          if (!best || err < best.err) best = { r: cand, err, maxErr };
        }
      }
      if (best) { r = best.r; rmse = best.err; }
    }
    // 前盖玻璃核对（只做记录；若真的高出显示面才需要额外内缩）
    let glassZ = null, glassOccludes = false;
    if (glass) {
      glass.updateMatrixWorld(true);
      const gp = glass.geometry.attributes.position;
      let gz = -Infinity;
      for (let i = 0; i < gp.count; i++) {
        v.fromBufferAttribute(gp, i);
        gz = Math.max(gz, v.z);
      }
      glassZ = (gz + (glass.position ? glass.position.z : 0)) / 1000; // m
      const plateZ = (zmax + mesh.position.z) / 1000;
      glassOccludes = glassZ > plateZ + 1e-5;
    }
    const raw = {
      source: 'GEO-screen-preview',
      w: hw * 2, h: hh * 2,
      z: (zmax + mesh.position.z), // mm（节点平移 + 前表面）
      r, rmse, node: mesh, localZ: zmax,
    };
    raw.glassZ = glassZ; raw.glassOccludes = glassOccludes;
    return { ...raw, ...this._displayDerived(raw, rmse) };
  }

  /** 由测量值派生 CSS 圆角（逻辑 px）、四角/可见角局部坐标（mm） */
  _displayDerived(raw, rmse) {
    const bevel = raw.glassOccludes ? Math.max(DISPLAY_MM.bevel, 0.25) : DISPLAY_MM.bevel;
    const rPlate = raw.r;
    const rSafe = rPlate + bevel;                       // 圆角略放大 = 角部再往里收一点
    const rCss = (rSafe / (raw.w / 2)) * (LOGIC.w / 2); // 元素局部逻辑 px
    const hw = raw.w / 2, hh = raw.h / 2;
    const inset = rSafe * (1 - 1 / Math.SQRT2);          // 45° 可见角相对包围盒角的内缩
    const insetTrue = rPlate * (1 - 1 / Math.SQRT2);     // 模型显示面真实可见角（不含安全内缩）
    const quadLocal = [[-hw, hh, raw.localZ], [hw, hh, raw.localZ], [hw, -hh, raw.localZ], [-hw, -hh, raw.localZ]];
    const visibleLocal = [
      [-hw + inset, hh - inset, raw.localZ], [hw - inset, hh - inset, raw.localZ],
      [hw - inset, -hh + inset, raw.localZ], [-hw + inset, -hh + inset, raw.localZ],
    ];
    const plateLocal = [
      [-hw + insetTrue, hh - insetTrue, raw.localZ], [hw - insetTrue, hh - insetTrue, raw.localZ],
      [hw - insetTrue, -hh + insetTrue, raw.localZ], [-hw + insetTrue, -hh + insetTrue, raw.localZ],
    ];
    return {
      ...raw, bevel, rPlate, rSafe, rCss, cornerInset: inset, rmse: rmse || 0,
      quadLocal, visibleLocal, plateLocal,
    };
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
   * @param {number} [t] 主循环时间（state.t）。给了就以它为准，保证 advanceTo 确定性复现。
   */
  update(dt, a0, b0, c0) {
    // 兼容两种调用：update(dt, cam, css) 与 update(dt, t, cam, css)；第 4 参是时间
    const hasCam = a0 && typeof a0.basis === 'function';
    const cam = hasCam ? a0 : b0;
    const css = hasCam ? b0 : c0;
    const tArg = hasCam ? c0 : arguments[3];
    if (!cam || typeof cam.basis !== 'function') return;
    // C5：visible=false（标题段）时彻底不干活：不算 pose、不同步相机、不写 DOM
    if (this.visible === false) return;
    this.camera = cam;
    // 3：呼吸/上浮时间积分 —— 小于 1/120 的 dt 不积分（暂停/单帧渲染时保持不动）
    const time = Number.isFinite(tArg) ? tArg : (this.time + Math.max(0, dt));
    this.time = time;
    this._updateHandheld(dt);
    this._updateBuzz(dt);
    // 独立上下文的尺寸跟视口（CSS 层负责拉伸，drawingBuffer 跟 dpr）
    const cw = Math.max(2, Math.round(css[0]));
    const chh = Math.max(2, Math.round(css[1]));
    if (cw !== this._css[0] || chh !== this._css[1]) {
      this._css = [cw, chh];
      this._shrunk = false;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(cw, chh, false);
      this._lastDraw = [this.canvas.width, this.canvas.height];
    }
    const { x, y, n } = this.axes(cam);
    const c = this.center(cam);
    const { up, fwd } = cam.basis();
    const dropM = this.drop * 0.20;   // 放下的下沉量（m）
    const backM = this.drop * 0.055;  // 同时往后收，读起来像"放到桌上"
    // 3：手持合成（呼吸 + 键盘上浮 + 轻震），全部沿相机基向量 / 屏幕基向量。
    //    kick 项已删除（见 MOTION 里的注释）：转场期间机身只剩下面这两项，不再被"顶"起来。
    const br = this.breath;
    const bz = this._buzz;           // { amp, w1, w2 } 本帧的振动分量（已含起振包络）
    const upOff = br.y + MOTION.kbLiftM * this.kbLift
      - MOTION.buzzM * 0.45 * bz.amp * bz.w2;
    const sideOff = br.x + MOTION.buzzM * 0.72 * bz.amp * bz.w1;
    const cx = c[0] - up[0] * dropM + fwd[0] * backM + x[0] * sideOff + up[0] * upOff;
    const cy = c[1] - up[1] * dropM + fwd[1] * backM + x[1] * sideOff + up[1] * upOff;
    const cz = c[2] - up[2] * dropM + fwd[2] * backM + x[2] * sideOff + up[2] * upOff;
    // 3：滚转（绕屏幕法线）—— 呼吸的横向分量带一点手抖的 roll，轻震再叠一点点
    const roll = br.roll + MOTION.buzzTilt * bz.amp * bz.w1;
    const cr = Math.cos(roll), sr = Math.sin(roll);
    const xr = [x[0] * cr - y[0] * sr, x[1] * cr - y[1] * sr, x[2] * cr - y[2] * sr];
    const yr = [y[0] * cr + x[0] * sr, y[1] * cr + x[1] * sr, y[2] * cr + x[2] * sr];
    // 前倾：绕 x 轴把顶部向观察者翻；键盘上浮时轻微仰起（−），轻震时抖一下
    // （旧版这里还有 `+ MOTION.kickTilt * this.kick` 的切应用点头，已删除）
    const t = this.drop * 0.42 - 0.008 * this.kbLift
      + MOTION.buzzTilt * 0.7 * bz.amp * bz.w2;
    const ct = Math.cos(t), st = Math.sin(t);
    const y2 = [yr[0] * ct + n[0] * st, yr[1] * ct + n[1] * st, yr[2] * ct + n[2] * st];
    const n2 = [n[0] * ct - yr[0] * st, n[1] * ct - yr[1] * st, n[2] * ct - yr[2] * st];
    this.motion.dx = sideOff;
    this.motion.dy = upOff;
    this.motion.roll = roll;
    this.motion.dropPitch = t;

    // 与点云版同构的 model（列主序，米）
    const m = this.model;
    m[0] = xr[0]; m[1] = xr[1]; m[2] = xr[2]; m[3] = 0;
    m[4] = y2[0]; m[5] = y2[1]; m[6] = y2[2]; m[7] = 0;
    m[8] = n2[0]; m[9] = n2[1]; m[10] = n2[2]; m[11] = 0;
    m[12] = cx; m[13] = cy; m[14] = cz; m[15] = 1;

    // GLB 根节点：同一组基向量 × 0.001（mm → 米）
    if (this.glb) {
      const e = this.root.matrix.elements;
      e[0] = xr[0] * MM; e[1] = xr[1] * MM; e[2] = xr[2] * MM; e[3] = 0;
      e[4] = y2[0] * MM; e[5] = y2[1] * MM; e[6] = y2[2] * MM; e[7] = 0;
      e[8] = n2[0] * MM; e[9] = n2[1] * MM; e[10] = n2[2] * MM; e[11] = 0;
      e[12] = cx; e[13] = cy; e[14] = cz; e[15] = 1;
      this.root.updateMatrixWorld(true);
    }
    // 灯跟随手机姿态（基向量正交 → 用同一组基做 rig 的朝向；只关心方向）
    this.rig.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V3(xr), V3(y2), V3(n2)));

    this._syncCamera(cam, css);
  }

  /**
   * 3 · 手持呼吸的物理积分：临界阻尼弹簧跟随低频正弦目标。
   * 目标幅度（振幅/频率见 MOTION，单一来源）：竖直 ±3.0mm、横向 ±1.6mm、滚转 ±0.20°；
   * 周期 4.8–27.3s（最短一支 1.31 rad/s = 4.8s，最长 0.23 rad/s = 27.3s），全程 C1 连续。
   * 只在 breathOn（低头持机段）时激励；抬头/放下时目标回 0，弹簧自然收住。
   */
  _updateHandheld(dt) {
    const d = Math.min(0.05, Math.max(0, dt || 0));
    const t = this.time;
    let ty = 0, tx = 0, tr = 0;
    if (this.breathOn) {
      const a = MOTION.breathY, b = MOTION.breathX;
      ty = a[0] * Math.sin(t * 0.31) + a[1] * Math.sin(t * 0.73 + 1.7) + a[2] * Math.sin(t * 1.31 + 4.1);
      tx = b[0] * Math.sin(t * 0.23 + 2.2) + b[1] * Math.sin(t * 0.61 + 0.7);
      tr = MOTION.breathRoll * Math.sin(t * 0.27 + 0.4);
    }
    if (d <= 0) return;
    const w = MOTION.breathW, w2 = w * w, c2 = 2 * MOTION.breathZeta * w;
    const br = this.breath;
    br.vy += (w2 * (ty - br.y) - c2 * br.vy) * d;
    br.y += br.vy * d;
    br.vx += (w2 * (tx - br.x) - c2 * br.vx) * d;
    br.x += br.vx * d;
    br.vr += (w2 * (tr - br.roll) - c2 * br.vr) * d;
    br.roll += br.vr * d;
  }

  /**
   * 轻震请求（消息到达 / 通知）。**只写振幅与起点，不直接写姿态** ——
   * 位移由 _updateBuzz 用 45 ms 起振包络求值，所以注入那一帧的位移 ≈ 0（C0 连续）。
   * 旧实现（`phone.shake = 1.0` + sin(shake*90)）会让单帧位移跳到 2.6–5.4 mm。
   */
  buzz(v = 1) {
    const a = clamp(v, 0, 1);
    if (a <= 0) return;
    this.shake = a;
    this.shakeT0 = this.time;
    this._buzzT0 = this.time;
  }

  /** 起振包络 + 低频双正弦（7.9 / 11.3 Hz）→ 本帧的振动分量 */
  _updateBuzz(dt) {
    this.shake = Math.max(0, this.shake - Math.max(0, dt) * MOTION.buzzDecay);
    const age = Math.max(0, this.time - (this._buzzT0 ?? -1e9));
    const q = clamp(age / MOTION.buzzAttack, 0, 1);
    const env = q * q * (3 - 2 * q);          // smoothstep 起振：age=0 时 0，45 ms 到 1
    const amp = this.shake * env;
    this.shakeAmp = amp;
    const tau = Math.PI * 2;
    this._buzz.amp = amp;
    this._buzz.w1 = Math.sin(age * tau * MOTION.buzzHz[0]);
    this._buzz.w2 = Math.sin(age * tau * MOTION.buzzHz[1] + 1.1);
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

  /**
   * 屏幕四角（世界坐标，米）：TL / TR / BR / BL —— 喂给 `gfx/screen.js` 的单应。
   * 2a：来自**真正显示面** `GEO-screen-preview` 的 node.matrixWorld × 前表面四角（±hw, ±hh, +z），
   * 不再用空节点 `screen_area`（它只是显示面上方 15µm 的定位占位）。
   * 缺网格时退回旧口径（screen_area 或 root + SCREEN_MM），保持兼容。
   */
  screenCorners() {
    const d = this.display;
    const node = (d && d.node) || this.screenArea || null;
    const local = d ? d.quadLocal : [
      [-SCREEN_MM.w / 2, SCREEN_MM.h / 2, 0], [SCREEN_MM.w / 2, SCREEN_MM.h / 2, 0],
      [SCREEN_MM.w / 2, -SCREEN_MM.h / 2, 0], [-SCREEN_MM.w / 2, -SCREEN_MM.h / 2, 0],
    ];
    const m = node ? node.matrixWorld.elements : this.root.matrix.elements;
    const z = node ? 0 : SCREEN_MM.z; // 无节点时自己补 +4.31mm
    const out = [];
    for (const [lx0, ly0, lz0] of local) {
      const lx = lx0, ly = ly0, lz = lz0 + z;
      out.push([
        m[0] * lx + m[4] * ly + m[8] * lz + m[12],
        m[1] * lx + m[5] * ly + m[9] * lz + m[13],
        m[2] * lx + m[6] * ly + m[10] * lz + m[14],
      ]);
    }
    return out;
  }

  /**
   * 机身在屏幕上的**下边缘**（CSS px）：bbox 八角投影后取最大 y。
   * 外部回复胶囊用它算"手机下边缘与窗口下边缘的中点" —— 世界锚定，不写死屏幕坐标。
   * @returns {number|null}
   */
  bodyBottomPx(cam, W, H) {
    if (!this.bbox) return null;
    const { min, max } = this.bbox;
    const m = this.root.matrix.elements;
    let best = null;
    for (const [sx, sy, sz] of [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [1, 0, 1], [0, 1, 1], [1, 1, 1]]) {
      const lx = sx ? max[0] : min[0], ly = sy ? max[1] : min[1], lz = sz ? max[2] : min[2];
      const p = [
        m[0] * lx + m[4] * ly + m[8] * lz + m[12],
        m[1] * lx + m[5] * ly + m[9] * lz + m[13],
        m[2] * lx + m[6] * ly + m[10] * lz + m[14],
      ];
      const pr = cam.project(p, W, H);
      if (pr.behind) continue;
      if (best == null || pr.y > best) best = pr.y;
    }
    return best;
  }

  /** 2a 验收面：显示面尺寸/前表面/圆角半径/四角（局部 mm + 世界 m），供探针与统计读 */
  displayInfo() {
    const d = this.display;
    if (!d) return null;
    const node = d.node || this.screenArea || this.root;
    const m = node.matrixWorld.elements;
    const world = (p) => [
      m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
      m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
      m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
    ];
    return {
      source: d.source,
      w: +d.w.toFixed(4), h: +d.h.toFixed(4), z: +d.z.toFixed(4),
      rPlate: +d.rPlate.toFixed(4), rSafe: +d.rSafe.toFixed(4), rCss: +d.rCss.toFixed(3),
      bevel: d.bevel, cornerInset: +d.cornerInset.toFixed(4), rmse: +(d.rmse || 0).toFixed(5),
      glassZ: d.glassZ == null ? null : +(d.glassZ * 1000).toFixed(4),
      glassOccludes: !!d.glassOccludes,
      quadLocal: d.quadLocal.map((p) => p.map((v) => +v.toFixed(4))),
      visibleLocal: d.visibleLocal.map((p) => p.map((v) => +v.toFixed(4))),
      plateLocal: d.plateLocal.map((p) => p.map((v) => +v.toFixed(4))),
      // 3D 模型里真正可见的四角（世界，米）：圆角 45° 点。visibleCorners 是 DOM 目标（含 0.08mm 安全内缩），
      // plateCorners 是模型显示面本身的可见角（用于 deltaPx 的“真值”）。
      visibleCorners: d.visibleLocal.map(world),
      plateCorners: d.plateLocal.map(world),
      logic: LOGIC,
    };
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
    const d = this.display;
    return {
      kind: 'glb',
      nodes: this.nodes,
      triangles: this.triangles,
      drawCalls: this.renderer.info.render.calls,
      bboxMM: this.bbox ? { min: this.bbox.min.map((v) => +v.toFixed(2)), max: this.bbox.max.map((v) => +v.toFixed(2)) } : null,
      screenArea: !!this.screenArea,
      screenMM: SCREEN_MM,
      display: d ? {
        source: d.source, w: +d.w.toFixed(3), h: +d.h.toFixed(3), z: +d.z.toFixed(3),
        r: +d.rPlate.toFixed(3), rCss: +d.rCss.toFixed(2), cornerInset: +d.cornerInset.toFixed(3),
        bevel: d.bevel, rmse: +(d.rmse || 0).toFixed(5), glassOccludes: !!d.glassOccludes,
      } : null,
      logic: LOGIC,
      pose: { dist: this.dist, low: this.low, tilt: this.tilt, drop: +this.drop.toFixed(3), visible: this.visible },
      breath: {
        on: this.breathOn,
        x: +(this.breath.x * 1000).toFixed(3), y: +(this.breath.y * 1000).toFixed(3), // mm
        rollDeg: +(this.breath.roll * 180 / Math.PI).toFixed(4),
        dxMm: +(this.motion.dx * 1000).toFixed(3), dyMm: +(this.motion.dy * 1000).toFixed(3),
      },
      kb: { lift: +this.kbLift.toFixed(4), liftM: +(MOTION.kbLiftM * this.kbLift).toFixed(5) },
      kick: +this.kick.toFixed(4),
      // 轻震：请求振幅 / 本帧合成振幅（含 45 ms 起振包络）/ 峰值位移（mm）
      buzz: {
        req: +this.shake.toFixed(4),
        amp: +this.shakeAmp.toFixed(4),
        peakMm: +(MOTION.buzzM * 1000).toFixed(3),
        attackMs: +(MOTION.buzzAttack * 1000).toFixed(1),
        hz: MOTION.buzzHz.slice(),
      },
      time: +this.time.toFixed(3),
      canvas: this._shrunk ? (this._lastDraw || [2, 2]) : [this.canvas.width, this.canvas.height],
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
    // C5：标题段 visible=false → 一次都不画（连 canvas 显示都不碰）
    if (!this.loaded || this.visible === false) return false;
    this.renderer.toneMappingExposure = exposure;
    this.canvas.style.display = '';
    this._shown = true;
    this.renderer.render(this.scene, this.camera3);
    return true;
  }

  hideCanvas() {
    // C5：标题段连 drawingBuffer 一起收掉（1280×720 的第二个 WebGL 表面在隐藏后仍占显存/
    // 合成层；缩到 2×2 后实测标题段 worstFrame 从 33.6 降到 24.1ms 量级）。
    if (this._shown) {
      this._shown = false;
      this.canvas.style.display = 'none';
      this._shrunk = true;
      this._css = [0, 0];
      this.canvas.width = 2;
      this.canvas.height = 2;
      return;
    }
    if (!this._shrunk) {
      this._shrunk = true;
      this.canvas.style.display = 'none';
      this._css = [0, 0];
      this.canvas.width = 2;
      this.canvas.height = 2;
    }
  }
}

export default Phone3D;
