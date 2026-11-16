// 屏幕玻璃反射层（A2）—— 连续跟随版（2026-11-12 用户实机反馈"一卡一卡"之后重做）
//
// 为什么不做在 3D 手机的玻璃上：
//   层序是  #phone canvas(z5) → .screen-overlay(z6，内含不透明的 .qq-screen)
//   GLB 的前玻璃全在 DOM 之下，被 .qq-screen 盖住 → 反光只能做成 DOM 层，
//   盖在显示层外面（物理正确的顺序：玻璃在屏幕前面）—— 和 .so-dust 同理。
//
// 反射图仍然是"真实 PBR 预渲染"：用手机自己的 renderer + PMREM 环境图，
// 把一块和屏幕同尺寸/同姿态的镜面平板用主相机渲到 RT，回读像素画到 2D canvas。
//
// ★ 连续性方案（用户：不要 8° 分档 + 160ms 交叉淡入，要"滑动"）：
//   · 反射图用**低分辨率**烘（默认 640 宽，屏幕区域只有 ~150×320px）；
//   · **每帧**重烘 + 异步回读（WebGL2 PBO）：视角变化逐帧烘进反射图，
//     纹理迟到 1 帧，但没有任何分档/阈值/跳变；
//   · 不做视差补偿、不做双画布交叉淡化 —— 逐帧烘焙本身就连续；
//   · 低分辨率带来的柔化正好匹配玻璃反光（它本来就不该是锐利的 UI）。
//   · 回读用 readRenderTargetPixelsAsync，避免每帧同步等 GPU（同步回读实测 ~8ms）。
//
// 参数：
//   ?glass=0       关掉
//   ?glass=static  30Hz 节流（低端机兜底；仍无 8° 分档，只是频率低）
//   ?glass=<n>     强度倍率（0.25 / 0.5 / 1 / 2）
import * as THREE from 'three';

const SCREEN_W = 0.07273; // m（与 ScreenOverlay 的 SCREEN_W/H 一致）
const SCREEN_H = 0.15749;
const LOGIC_W = 412; // 屏幕逻辑像素（所有 DOM 排版都按这个）
const LOGIC_H = 892;

const BAKE_W = 640; // 反射烘焙宽度（低分辨率 = 可以每帧烘）
const STATIC_HZ = 30; // ?glass=static 的节流频率

const clamp = (v, a, b) => Math.min(Math.max(v, a), b);

export class GlassGlare {
  constructor(phoneLayer) {
    this.phone = phoneLayer;
    const q = new URLSearchParams(location.search);
    this.mode = q.get('glass') || 'continuous';
    this.enabled = this.mode !== '0';
    this.throttled = this.mode === 'static';
    const gv = Number(this.mode);
    this.strength = Number.isFinite(gv) && gv > 0 ? Math.min(2, gv) : 1;

    // 外层：定位 + 叠加强度（单张画布：逐帧重画，没有交叉淡化）
    this.el = document.createElement('div');
    this.el.className = 'so-glass';
    this.canvas = document.createElement('canvas');
    this.canvas.width = LOGIC_W;
    this.canvas.height = LOGIC_H;
    this.el.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');

    // 回读用的中间画布（屏幕在烘焙 RT 里的实际像素矩形）
    this.raw = document.createElement('canvas');
    this.rawCtx = this.raw.getContext('2d');

    // --- 离屏场景：只有一块镜面平板 ---
    this.scene = new THREE.Scene();
    // MeshStandardMaterial 而不是 Physical：D3D11/ANGLE 下 Physical(clearcoat+ior)
    // 会触发 X3595 编译警告；屏幕玻璃是锐利镜面，Standard + roughness 0.05 足够。
    this.mat = new THREE.MeshStandardMaterial({
      name: 'glass-glare',
      color: 0x000000, // 纯黑底色 → 输出只剩镜面项
      metalness: 0.0,
      roughness: 0.05,
      envMapIntensity: 4.0, // 艺术可控参数：物理 4~8% 反射率在暗屏上看不见
      toneMapped: true,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_W, SCREEN_H), this.mat);
    this.mesh.position.set(0, 0, 0.00432); // screen_area 的本地 z = 4.32mm
    this.group = new THREE.Group();
    this.group.matrixAutoUpdate = false;
    this.group.add(this.mesh);
    this.scene.add(this.group);

    this.rt = null;
    this._makeRT();

    this._ready = false;
    this._renders = 0;
    this._lastRenderAt = -1e9;
    this._lastEnvRev = -1;
    this._buf = null;
    this._fwd = new THREE.Vector3();
    this._opacity = 0.2;
    this._mean = 0;

    // 异步回读流水线：最多允许 2 次回读在飞（1 次时约 30Hz，2 次时接近每帧），
    // 只绘制"比已上色更新的那一张"，避免旧数据覆盖新数据。
    this._reads = 0;
    this._seq = 0;
    this._paintedSeq = -1;
    this._readyBuf = null;
    this._asyncOK = true;

    window.addEventListener('resize', () => this._makeRT());
    window.__GLASS = this; // 调试/自测出口（和 __TEST / __QQ 同一套约定）
    console.log('[glass] mode =', this.mode, 'strength =', this.strength, 'bakeW =', BAKE_W);
  }

  _makeRT() {
    // 宽高比必须和主相机（= 窗口）一致，否则反射图的投影会被拉伸
    const aspect = (window.innerHeight || 720) / (window.innerWidth || 1280);
    const w = BAKE_W;
    const h = Math.max(2, Math.round(w * aspect));
    if (this.rt) this.rt.dispose();
    this.rt = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      colorSpace: THREE.SRGBColorSpace,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this._rtW = w;
    this._rtH = h;
    this._reads = 0;
    this._paintedSeq = -1;
    this._readyBuf = null;
  }

  /** 相机世界朝向（yaw/pitch），诊断用 */
  _angles(cam) {
    cam.updateMatrixWorld();
    this._fwd.set(0, 0, -1).applyQuaternion(cam.quaternion);
    const yaw = Math.atan2(-this._fwd.x, -this._fwd.z);
    const pitch = Math.asin(clamp(this._fwd.y, -1, 1));
    return { yaw, pitch };
  }

  /** linear → sRGB 查表（RT 是线性数据；不编码会整体偏暗） */
  static _srgbLut() {
    if (GlassGlare._lut) return GlassGlare._lut;
    const lut = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      const x = i / 255;
      const s = x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
      lut[i] = Math.round(clamp(s, 0, 1) * 255);
    }
    GlassGlare._lut = lut;
    return lut;
  }

  /** 把回读的 RGBA 缓冲翻行 + sRGB 编码 + 画到显示画布 */
  _paint(buf, w, h) {
    if (this.raw.width !== w || this.raw.height !== h) {
      this.raw.width = w;
      this.raw.height = h;
    }
    const lut = GlassGlare._srgbLut();
    const img = this.rawCtx.createImageData(w, h);
    const dst = img.data;
    for (let row = 0; row < h; row++) {
      const s = (h - 1 - row) * w * 4;
      const d = row * w * 4;
      for (let i = 0; i < w * 4; i += 4) {
        dst[d + i] = lut[buf[s + i]];
        dst[d + i + 1] = lut[buf[s + i + 1]];
        dst[d + i + 2] = lut[buf[s + i + 2]];
        dst[d + i + 3] = buf[s + i + 3];
      }
    }
    this.rawCtx.putImageData(img, 0, 0);

    // 直接画满整块屏幕画布（低分辨率 → 平滑放大）
    this.ctx.imageSmoothingEnabled = true;
    this.ctx.clearRect(0, 0, LOGIC_W, LOGIC_H);
    this.ctx.drawImage(this.raw, 0, 0, w, h, 0, 0, LOGIC_W, LOGIC_H);

    // 反射强度 → 层透明度（逐帧平滑，避免 mean 抖动导致闪）
    let sum = 0;
    for (let i = 0; i < dst.length; i += 4) sum += dst[i] + dst[i + 1] + dst[i + 2];
    const mean = sum / (dst.length / 4) / 3 / 255;
    this._mean = mean;
    const target = clamp((0.04 + mean * 0.55) * this.strength, 0.02, 0.45);
    this._opacity += (target - this._opacity) * 0.35;
    this.el.style.opacity = this._opacity.toFixed(3);
    this._ready = true;
  }

  /** 烘一次（每帧调用）；回读异步，绘制由 update() 在下一帧完成 */
  render(rect) {
    const ph = this.phone;
    if (!ph.ready || !this.rt) return false;
    if (this._reads >= 2) return false; // 最多 2 次回读在飞，不堆积
    const t0 = performance.now();
    const r = ph.renderer;
    const cam = ph.camera;

    // 平板摆到屏幕的世界位姿：pivot 世界矩阵 = 相机（rig 跟随相机）× 手机姿态
    ph.pivot.updateWorldMatrix(true, false);
    this.group.matrix.copy(ph.pivot.matrixWorld);
    this.group.matrixWorldNeedsUpdate = true;
    this.group.updateMatrixWorld(true);

    this.scene.environment = ph.scene.environment;
    this.scene.environmentIntensity = (ph.scene.environmentIntensity || 1) * 1.35;

    const prevRT = r.getRenderTarget();
    const prevColor = new THREE.Color();
    r.getClearColor(prevColor);
    const prevAlpha = r.getClearAlpha();

    r.setRenderTarget(this.rt);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(this.scene, cam);
    r.setRenderTarget(prevRT);
    r.setClearColor(prevColor, prevAlpha);

    // 屏幕矩形：CSS 像素 → RT 像素（宽高比一致，直接用两个比例）
    const sx = this._rtW / (window.innerWidth || 1280);
    const sy = this._rtH / (window.innerHeight || 720);
    const x = Math.max(0, Math.floor(rect.x * sx));
    const yCss = Math.max(0, Math.floor(rect.y * sy));
    const w = Math.min(this._rtW - x, Math.ceil(rect.w * sx));
    const h = Math.min(this._rtH - yCss, Math.ceil(rect.h * sy));
    if (w < 6 || h < 6) return false;
    const y = this._rtH - (yCss + h); // GL 原点在左下

    const buf = new Uint8Array(w * h * 4);
    let async = false;
    if (this._asyncOK && typeof r.readRenderTargetPixelsAsync === 'function') {
      try {
        const p = r.readRenderTargetPixelsAsync(this.rt, x, y, w, h, buf);
        if (p && typeof p.then === 'function') {
          const seq = ++this._seq;
          this._reads++;
          p.then(() => {
            this._reads--;
            // 只保留比已上色更新的那一张（GPU 慢时丢弃旧帧，避免倒退）
            if (seq > this._paintedSeq) this._readyBuf = { buf, w, h, seq };
          }).catch(() => {
            this._reads--;
            this._asyncOK = false; // 回退到同步回读
          });
          async = true;
        }
      } catch (e) {
        this._asyncOK = false;
      }
    }
    if (!async) {
      try {
        r.readRenderTargetPixels(this.rt, x, y, w, h, buf);
      } catch (e) {
        return false;
      }
      this._paint(buf, w, h);
    }

    this._lastRenderAt = performance.now();
    this._lastEnvRev = ph._envRev || 0;
    this._renders++;
    this._lastCostMs = Math.round((performance.now() - t0) * 10) / 10;
    return true;
  }

  /**
   * 每帧调用（ScreenOverlay 在算完单应矩阵后调）。
   * rect = 屏幕在页面里的 CSS 像素矩形。
   */
  update(rect) {
    if (!this.enabled || !this.phone.ready || !rect) return;

    // 先处理上一帧的异步回读结果（迟到 1 帧，肉眼不可察）
    if (this._readyBuf) {
      const rb = this._readyBuf;
      this._readyBuf = null;
      if (rb.seq === undefined || rb.seq > this._paintedSeq) {
        this._paintedSeq = rb.seq !== undefined ? rb.seq : this._paintedSeq;
        this._paint(rb.buf, rb.w, rb.h);
      }
    }

    // 第一次：等手机姿态稳定几帧再烘（否则会烘到 LOWER 姿态的反射）
    if (!this._ready) {
      this._delay = (this._delay || 0) + 1;
      if (this._delay < 4) return;
      this.render(rect);
      return;
    }

    // 连续模式：每帧重烘（视角变化直接烘进反射图，没有任何分档/跳变）。
    // static 模式只是限频兜底，语义仍是"连续跟随"。
    const now = performance.now();
    const minGap = this.throttled ? 1000 / STATIC_HZ : 0;
    if (now - this._lastRenderAt < minGap) return;
    this.render(rect);
  }

  get stats() {
    return {
      mode: this.mode,
      strength: this.strength,
      ready: this._ready,
      renders: this._renders,
      lastCostMs: this._lastCostMs ?? null,
      async: this._asyncOK,
      mean: this._mean != null ? +this._mean.toFixed(3) : null,
      opacity: this._ready ? +this.el.style.opacity : 0,
      bake: [this._rtW, this._rtH],
    };
  }
}
