// 手机图层：一块独立的 canvas，用独立的 WebGLRenderer 渲染 K100 机身。
//
// 为什么必须独立：
//   act1 的场景 canvas 背板只有 1280×720，最终画面还要过颗粒 / 桶形畸变 / 色差。
//   手机如果画进去，边框和倒角会被降采样糊掉，观感直接崩。
//   独立渲染器可以单独设 ACES、DPR、抗锯齿，互不干扰。
//
// 三种姿态（都固定在视空间里，由 rig 每帧复制相机世界变换实现）：
//   LOWER  收起：沉到画面下方
//   HOLD   手持：右下、倾斜、有晃动（MC 地图那种）
//   USE    玩手机：居中、放大、完全不晃（低头到一定角度自动进入）

import * as THREE from 'three';
import { setLookOverride } from './overrideLog.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import glbBase64 from '../../assets/k100.glb';
import { messages } from './messages.js';
import { PhoneInteraction } from './PhoneInteraction.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const smooth = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

const LOWER = { pos: V3(0.105, -0.31, -0.42), rot: new THREE.Euler(-1.05, -0.2, 0.06, 'YXZ') };
// 手持：占画面高度 57%（fov 58° 下约 0.26m）
// 右手持机 —— 屏幕朝内（朝左），所以 yaw 是负的；顶部略微后仰。
const HOLD = { pos: V3(0.049, -0.051, -0.22), rot: new THREE.Euler(-0.1, -0.3, 0.05, 'YXZ') };
// 玩手机：占画面高度 74%（约 0.20m），居中，仍然轻微内倾
// pos.y：实测 1280×720 时机身底部溢出视口 67.4px、屏幕底溢出 55.2px（960×540 是 50.6/41.4）。
// 上移 20mm（-0.024 → -0.0038）后屏底留 ~10px 余量，机身顶到视口顶部还有 8% 余量，
// 视觉中心从屏高 64% 抬到 ~52%（更"居中"）。这是唯一改动的数，HOLD/LOWER 不动。
// pos.x = -0.0012：屏幕在轻微内倾(rot.y=-0.09)下投影包围盒会偏右 ~4.4px，左移 1.2mm 让几何中心回到画面中心
const USE = { pos: V3(-0.0012, -0.0038, -0.17), rot: new THREE.Euler(-0.04, -0.09, 0.02, 'YXZ') };
// FLAT 放平：phoneIn=0（抬头看路）时的姿态 —— 手机放平在手里、离眼睛更远更小、位置下移。
// 目标：占画面高度 25–35%、不触底边；屏幕法线从"朝向眼睛"连续转到"朝上/前侧"。
const FLAT = { pos: V3(0.05, -0.145, -0.42), rot: new THREE.Euler(-1.22, -0.14, 0.05, 'YXZ') };

// 抬头阻力在平视之前就开始（-0.05 rad ≈ -2.9°）。再往上越推越沉。
const PITCH_MAX = -0.05;
// 低头低于这个角度后，才允许按 E 进入"玩手机模式"（-15°）
const USE_ENTER = -0.2618;
// 玩手机模式锁定的俯角：-35°。
// 必须比 USE_ENTER 明显更低，进入时才有"低头看手机"的动作
const USE_PITCH = -0.6109;

export class PhoneLayer {
  constructor(camera) {
    this.camera = camera;
    this.ready = false;
    this.error = null;
    this.triangles = 0;

    this.raise = 1;
    this.raiseTarget = 1;
    this._using = false;
    this._use = 0;
    this.input = null; // main.js 注入，用来释放/重新获取指针锁
    this._player = null;
    this._returnTimer = 0;
    this._pitchBefore = 0;
    this._pitchUse = 0;
    this._yawTarget = 0;
    this._phase = 0;
    this._sway = 0;
    this._lastYaw = 0;
    this._pos = HOLD.pos.clone();
    this._rot = HOLD.rot.clone();

    this.canvas = document.getElementById('phone');
    if (!this.canvas) throw new Error('[phone] #phone canvas missing');

    // ?dpr=1 可强制降分辨率（弱机兜底 + 无头自检用）
    const q = new URLSearchParams(location.search);
    this._dprCap = q.get('dpr') ? Math.max(0.5, Number(q.get('dpr'))) : 2;
    // 机身配色：默认白色（用户明确：荧光绿嵌不进白墙场景）；?phone=green 回退旧配色做对照
    this._white = q.get('phone') !== 'green';

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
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

    // 诊断钩子：ANGLE/D3D11 后端下 shader 链接失败时 WebGL 只给空 log，
    // three 的默认报错信息里看不出是哪个 program。这里把两侧源码头部 + 编译/链接日志打出来，
    // 真机复现时能直接定位（SwiftShader 下不触发）。
    this.renderer.debug.onShaderError = (gl, program, glVS, glFS) => {
      try {
        const head = (src) => (gl.getShaderSource(src) || '')
          .split('\n').filter((l) => l.trim() && !l.trim().startsWith('//')).slice(0, 8).join(' | ');
        const vSrc = gl.getShaderSource(glVS) || '';
        const fSrc = gl.getShaderSource(glFS) || '';
        // 用一个便宜的指纹：源码里"最长的一行 #define / uniform 组合"帮助辨认是哪套材质
        const sig = (src) => (src.match(/#define [A-Z0-9_]+/g) || []).slice(0, 14).join(',');
        console.error('[phone][shaderError]', {
          progLog: gl.getProgramInfoLog(program) || '(empty)',
          vsLog: gl.getShaderInfoLog(glVS) || '(empty)',
          fsLog: gl.getShaderInfoLog(glFS) || '(empty)',
          vsLen: vSrc.length,
          fsLen: fSrc.length,
          vsDefines: sig(vSrc),
          fsDefines: sig(fSrc),
          vsHead: head(glVS),
          fsHead: head(glFS),
        });
      } catch (e) { /* 诊断本身不能影响渲染 */ }
    };

    this.scene = new THREE.Scene();

    // 环境不再用通用的摄影棚图，改成按场景参数现造一张"走廊环境图"：
    // 顶部暖白（吸顶灯）、地平线冷白（窗外天光）、地面暖灰，
    // 再按太阳方位打一个高光斑。这样手机反射里会出现走廊的光带。
    this._envElev = -999;
    if (new URLSearchParams(location.search).get('env') !== '0') {
      this._rebuildEnv({ elevation: 9, sunColor: new THREE.Color(1.0, 0.92, 0.8) });
    }
    this.scene.environmentIntensity = 0.85;

    // 绝对不能 camera.add(pivot)：相机不在这个 scene 的图里，
    // three 不会遍历到它的子节点，模型根本不会被画出来。
    this.rig = new THREE.Group();
    this.scene.add(this.rig);

    this.pivot = new THREE.Group();
    this.pivot.position.copy(HOLD.pos);
    this.pivot.rotation.copy(HOLD.rot);
    this.rig.add(this.pivot);

    // 白色机身的半球光地面色不能用原来的暖棕（0x5d564b）——
    // 白机身在白墙前会被从下面染成脏黄。白色变体给一个中性偏冷的地面色。
    const hemi = new THREE.HemisphereLight(
      this._white ? 0xf4f6fa : 0xeef3ff,
      this._white ? 0x9a958c : 0x5d564b,
      1.15
    );
    this.pivot.add(hemi);
    const key = new THREE.DirectionalLight(0xfff2e2, 2.1);
    key.position.set(0.45, 0.85, 0.75);
    this.pivot.add(key);
    const rim = new THREE.DirectionalLight(0xc8d8ff, 0.9);
    rim.position.set(-0.7, -0.2, -0.6);
    this.pivot.add(rim);
    this._hemi = hemi;
    this._key = key;
    this._rim = rim;

    // 伪接触阴影：一块带径向渐变的透明面片，贴在手机背后。
    // 默认关闭 —— 它在手机周围形成一圈黑晕，观感不好。
    // 需要时用 ?shadow=1 打开。
    this._shadow = this._makeShadow();
    this._shadow.visible = q.get('shadow') === '1';
    this.pivot.add(this._shadow);

    this.resize();
    this._bindKeys();
    this._load();

    // ---- D：新消息的抬头力反馈 ----
    // 订阅消息系统；有新任务消息时给玩家视线一个向下的角速度冲量（拉回手机），
    // 同时手机本体被"拽"一下。默认（没有新消息时）完全不影响原有手感。
    this._gazeCool = 0;
    this._lastUnread = messages.unread;
    this._tug = 0;
    this._tugVel = 0;
    this._unsubMsgs = messages.subscribe(() => this._onMessages());

    // 交互状态机（规格 v1）：pitch / 鼠标 / 消息 / 楼梯驱动举起与清晰度。
    // ?phoneUse=e 时降级为旧的按 E 路径（legacy），本对象不接管 raise/use。
    this._useTarget = 0;
    this.ix = new PhoneInteraction(this);
  }

  /** 新任务消息 → 把视线拉回手机（力反馈）+ 手机被拽一下 */
  _onMessages() {
    const n = messages.unread;
    const prev = this._lastUnread;
    this._lastUnread = n;
    if (n <= prev) return;
    const lp = messages.lastPush;
    if (!lp || lp.kind !== 'task') return;
    if (!this._player || this._using || this.raiseTarget < 0.5) return;
    if (this._player.lookOverride) return; // 剧情/入场镜头期间不抢视角
    const now = performance.now();
    if (now < this._gazeCool) return; // 1.2s 冷却，避免连发消息把视线锁死
    this._gazeCool = now + 1200;
    // 冲量 -0.75 rad/s，衰减系数 6 → 总低头位移 ≈ 0.125rad（约 7°），
    // 刚好把"贴着抬头上限"的视线拽回手机方向，但玩家还能用鼠标拉回去
    this._player.gazeImpulse = -0.75;
    this._tugVel = (this._tugVel || 0) - 1.5;
  }

  _bindKeys() {
    window.addEventListener('keydown', (e) => {
      // 和鼠标同步：入场动画结束、手机弹出之前，Q/E 不响应
      if (!this.input || !this.input.keysEnabled) return;
      if (e.code === 'KeyQ' && !e.repeat) this.toggle();
      if (e.code === 'KeyE' && !e.repeat) this.toggleUse();
    });
    const p = new URLSearchParams(location.search);
    if (p.get('raise') === '0') {
      this.raise = 0;
      this.raiseTarget = 0;
    }
  }

  toggle() {
    // 规格 v1：主路径没有 Q/E；只有 ?phoneUse=e 调试时才允许按键升降
    if (this.ix && !this.ix.legacy) return;
    const next = this.raiseTarget > 0.5 ? 0 : 1;
    this.raiseTarget = next;
    // 收起时必须同时退出玩手机模式，否则手机会卡在居中放大的姿态里下不来
    if (!next && this._using) this._exitUse();
  }

  /**
   * 玩手机模式开关。
   * 低头到阈值以内只是"可进入"，必须按 E 才真的进入 ——
   * 这样用户低头走路时不会被强行拉进玩手机状态。
   * 退出不受限制，随时按 E 都能出来。
   */
  toggleUse() {
    // 规格 v1：没有 E；只有 ?phoneUse=e 调试时才允许按键进出
    if (this.ix && !this.ix.legacy) return;
    if (this._using) this._exitUse();
    else if (this._canUse) this._enterUse();
  }

  /**
   * 进入玩手机模式：
   *   · 默认：yaw 回正到最近的 90° 倍数，pitch 压到 -35°
   *   · keepLook：过场用，完全不动相机（手机固定在视空间里，姿态一样）
   *   · silent：不接管鼠标（过场期间由剧情自己锁输入）
   */
  _enterUse(opts = {}) {
    const p = this._player;
    this._using = true;
    this._returnTimer = 0;
    this._pitchBefore = p ? p.pitch : 0;
    if (opts.keepLook) {
      this._yawTarget = p ? p.yaw : 0;
      this._pitchUse = p ? p.pitch : 0;
    } else {
      const q = Math.PI / 2;
      this._yawTarget = p ? Math.round(p.yaw / q) * q : 0;
      // 已经比 USE_PITCH 低头的，别再往回抬 —— 取更低的那个
      const target = Math.min(this._pitchBefore, USE_PITCH);
      this._pitchUse = target;
      if (p) setLookOverride(p, 'legacy-enter-use', { yaw: this._yawTarget, pitch: target, rate: 3.0 });
    }

    if (!opts.silent) {
      document.body.classList.add('phone-using');
      if (this.input && this.input.locked) document.exitPointerLock();
    }
  }

  /**
   * 退出：
   *   · 默认：进入前比手机姿态高就抬回去，否则保持不动
   *   · keepLook：直接交还，不改视角
   */
  _exitUse(opts = {}) {
    const p = this._player;
    this._using = false;
    if (p) {
      if (opts.keepLook) {
        setLookOverride(p, 'legacy-exit-use', null);
        this._returnTimer = 0;
      } else if (this._pitchBefore > this._pitchUse + 0.01) {
        setLookOverride(p, 'legacy-exit-restore', { yaw: p.yaw, pitch: this._pitchBefore, rate: 4.0 });
        this._returnTimer = 0.8;
      } else {
        // 本来就比手机姿态低：直接交还，视角停在原地
        setLookOverride(p, 'legacy-exit-clear', null);
        this._returnTimer = 0;
      }
    }
    if (!opts.silent) {
      document.body.classList.remove('phone-using');
      if (this.input) this.input.lock();
    }
  }

  setRaise(v) {
    this.raiseTarget = v ? 1 : 0;
  }

  /** 一块径向渐变的透明面片，贴在手机背后压暗背景，充当伪接触阴影 */
  _makeShadow() {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(128, 128, 8, 128, 128, 126);
    grd.addColorStop(0.0, 'rgba(0,0,0,0.85)');
    grd.addColorStop(0.42, 'rgba(0,0,0,0.5)');
    grd.addColorStop(0.75, 'rgba(0,0,0,0.16)');
    grd.addColorStop(1.0, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      opacity: 0.9,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.215, 0.315), mat);
    mesh.position.set(0, 0, -0.024); // 手机背后
    mesh.renderOrder = -1;
    return mesh;
  }

  /** 手机到相机的距离（米），给 DOF 对焦用 */
  get focusDistance() {
    return Math.max(0.05, -this._pos.z);
  }

  /** 跟着场景的太阳走，避免手机像是贴上去的 */
  tintLight(state) {
    if (!state) return;
    const e = state.elevation ?? 30;
    const k = Math.min(1, Math.max(0.12, (e + 6) / 42));
    // 白色机身不能用绿色那套曝光：直射光一高就过曝成白斑。
    // 白靠"环境光占比更高"融合，所以 key 压低、hemi/env 抬高。
    const w = this._white;
    if (this._key && state.sunColor) this._key.color.copy(state.sunColor);
    if (this._key) this._key.intensity = w ? 0.55 + 0.6 * k : 0.85 + 0.95 * k;
    if (this._hemi) this._hemi.intensity = w ? 0.5 + 0.55 * k : 0.4 + 0.5 * k;
    if (this._rim) this._rim.intensity = w ? 0.22 + 0.4 * k : 0.25 + 0.45 * k;
    this.scene.environmentIntensity = w ? 0.5 + 0.4 * k : 0.26 + 0.34 * k;
    // 环境越暗，伪阴影越明显
    if (this._shadow) this._shadow.material.opacity = 1.15 - 0.5 * k;

    // 太阳角度变了就重烘环境图（限流：差 2° 以上才重做）
    if (Math.abs(e - this._envElev) > 2) {
      this._envElev = e;
      this._rebuildEnv(state);
    }
  }

  /**
   * 造一张等距柱状（equirect）环境图：走廊的顶灯 / 窗光 / 地面三段。
   * 这是"融合度"的主要来源 —— 手机的光泽面和屏幕玻璃上会出现和场景一致的光带。
   *
   * ★ 分辨率是硬约束：屏幕水平约占 50° 视场。
   *   512 宽  → 只分到 71 px，铺到 278 px 的屏宽上必然是一团糊（这是"反光不可读"的根因）
   *   2048 宽 → 284 px ≈ 1:1，窗棂 / 灯带才能被认出来
   * 结构也必须是硬边：原来的窗户是等宽条纹、灯是径向渐变，反射出来只有色块没有形状。
   * 现在按"走廊"写真：±90° 两道窗墙 + 天顶灯带 + 走廊尽头的亮竖条 + 暖灰地面。
   */
  _makeEquirect(state) {
    const W = 2048;
    const H = 1024;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');

    // 垂直渐变：天顶 → 地平线 → 地面
    // 中间（v 0.22~0.50）是屏幕反射主要采样的仰角带，压暗一点才能和窗洞拉开对比。
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0.0, '#f2ece1'); // 吸顶灯附近的暖白
    grd.addColorStop(0.22, '#dad7d1');
    grd.addColorStop(0.34, '#c3beb5');
    grd.addColorStop(0.46, '#b6b0a7');
    grd.addColorStop(0.5, '#f3f7fd'); // 地平线：窗外冷白，最亮的一条
    grd.addColorStop(0.56, '#c4bdb1');
    grd.addColorStop(0.76, '#a79f94');
    grd.addColorStop(1.0, '#7c766e'); // 地面（教室地面是浅色水磨石，太暗反射会脏）
    g.fillStyle = grd;
    g.fillRect(0, 0, W, H);

    // ---- 全向的"窗墙 + 顶灯"结构 ----
    // ★ 为什么必须铺满 360°：屏幕玻璃的反射方向 ≈ -视线方向，会随玩家朝向旋转，
    //   任何一个方位都可能被采到。第一版只在 ±90° 放了两组窗户，结果玩家朝西时
    //   反射落在没有结构的方位上 → 屏幕像蒙了一层均匀的灰（"反光不可读"）。
    //   现在一整圈都是硬边的窗洞/窗框/结构柱，任何朝向都有形状。
    const N = 24; // 一整圈 24 个开间
    const winTop = H * 0.20;
    const winH = H * 0.30; // v 0.20~0.50 = 仰角 54°~0°，正好覆盖"低头看手机"的反射带
    for (let i = 0; i < N; i++) {
      const u = (i / N) * W;
      const w = W / N;
      // 窗洞：上亮下暗的竖向亮矩形
      const wg = g.createLinearGradient(0, winTop, 0, winTop + winH);
      wg.addColorStop(0, 'rgba(255,255,255,0.98)');
      wg.addColorStop(0.52, 'rgba(230,240,255,0.95)');
      wg.addColorStop(1, 'rgba(166,182,202,0.9)');
      g.fillStyle = wg;
      g.fillRect(u + w * 0.11, winTop, w * 0.78, winH);
      // 窗框：竖梃 + 上下横档（深色硬边 —— "可读"的关键）
      g.fillStyle = 'rgba(54,51,47,0.92)';
      for (let p = 1; p < 2; p++) {
        g.fillRect(u + w * 0.11 + w * 0.78 * p - W * 0.0012, winTop, W * 0.0024, winH);
      }
      g.fillRect(u + w * 0.11, winTop, w * 0.78, H * 0.0045);
      g.fillRect(u + w * 0.11, winTop + winH - H * 0.0045, w * 0.78, H * 0.0045);
      // 开间之间的结构柱（深色竖条，提供明暗节奏）
      g.fillStyle = 'rgba(94,88,81,0.9)';
      g.fillRect(u - w * 0.045, H * 0.16, w * 0.09, H * 0.38);
    }
    // 窗台 / 墙裙线：一条水平暗带 —— 反射里的"地平线"，一眼能看出是室内
    g.fillStyle = 'rgba(118,110,100,0.8)';
    g.fillRect(0, H * 0.505, W, H * 0.012);

    // ---- 天顶灯带：全向一排矩形灯板 + 辉光 ----
    for (let i = 0; i < N; i++) {
      const u = (i / N) * W + (W / N) * 0.5;
      const lx = u - W * 0.012;
      const lw = W * 0.024;
      const ly = H * 0.09;
      const lh = H * 0.03;
      const lg = g.createLinearGradient(0, ly, 0, ly + lh);
      lg.addColorStop(0, 'rgba(255,250,238,1)');
      lg.addColorStop(0.7, 'rgba(255,246,228,0.95)');
      lg.addColorStop(1, 'rgba(255,240,215,0.5)');
      g.fillStyle = lg;
      g.fillRect(lx, ly, lw, lh);
      const halo = g.createRadialGradient(lx + lw / 2, ly + lh / 2, 1, lx + lw / 2, ly + lh / 2, W * 0.03);
      halo.addColorStop(0, 'rgba(255,246,228,0.45)');
      halo.addColorStop(1, 'rgba(255,246,228,0)');
      g.fillStyle = halo;
      g.fillRect(lx - W * 0.03, ly - H * 0.05, lw + W * 0.06, lh + H * 0.12);
    }

    // ---- 太阳 / 月亮：按方位角和高度角打一个高光斑 ----
    const elev = state?.elevation ?? 9;
    const az = ((168 % 360) / 360) * W; // CFG.sunAzimuthDeg
    const sy = ((90 - elev) / 180) * H;
    const sc = state?.sunColor || { r: 1, g: 0.95, b: 0.85 };
    const sr = Math.round(Math.min(1, sc.r) * 255);
    const sg = Math.round(Math.min(1, sc.g) * 255);
    const sb = Math.round(Math.min(1, sc.b) * 255);
    const sunRad = g.createRadialGradient(az, sy, 1, az, sy, W * 0.05);
    sunRad.addColorStop(0, `rgba(${sr},${sg},${sb},1)`);
    sunRad.addColorStop(0.35, `rgba(${sr},${sg},${sb},0.35)`);
    sunRad.addColorStop(1, `rgba(${sr},${sg},${sb},0)`);
    g.fillStyle = sunRad;
    g.fillRect(0, 0, W, H);

    const tex = new THREE.CanvasTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _rebuildEnv(state) {
    try {
      const tex = this._makeEquirect(state);
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const rt = pmrem.fromEquirectangular(tex);
      if (this._envRT) this._envRT.dispose();
      this._envRT = rt;
      this.scene.environment = rt.texture;
      // 给玻璃反射层（GlassGlare）的失效标记：env 换了，预渲染的反射图就得重烘一次
      this._envRev = (this._envRev || 0) + 1;
      tex.dispose();
      pmrem.dispose();
    } catch (e) {
      console.error('[phone] env build failed', e);
    }
  }

  /**
   * 按材质名做分层 PBR 调参（GLB 里带了 clearcoat，但要分开控制）。
   *
   * ★ 两条从 GLB 二进制里核实过的事实：
   *   1. 整个模型 **没有任何 UV**（每个 mesh 只有 POSITION,NORMAL），所以
   *      roughnessMap / normalMap / AO 这类贴图方案一律不可用 —— 质感只能靠
   *      颜色 + roughness + clearcoat + envMapIntensity 这几个标量。
   *   2. 7 个材质在 GLB 里**没写 metallicFactor**，按 glTF 规范缺省 = 1.0
   *      （即全金属）。所以这里必须每个材质都显式给 metalness，
   *      否则白色会变成"白色金属漆"而不是陶瓷/玻璃。
   *
   * 白色方案（默认，设计 §4.2「先试白色」/ 用户：绿色嵌不进场景）：
   *   白背 + 磨砂铝中框 + 抛光银高光条。白色不是纯白 —— 偏暖的纸白（#dedbd4），
   *   这样在暖白走廊里不会跳出来，入夜后由 tintLight 从环境光里吃灯色。
   */
  _applyMaterials(root) {
    // 旧的荧光绿（?phone=green 回退用）。数值与之前完全一致，保证回退是"复原"。
    const TUNE_GREEN = {
      'MAT-Green anodized frame': { metalness: 1.0, roughness: 0.3, env: 0.95, clearcoat: 0.0 },
      'MAT-Green satin back': { metalness: 0.0, roughness: 0.62, env: 0.9, clearcoat: 0.35, clearcoatRoughness: 0.55 },
      'MAT-Black cover glass': { metalness: 0.0, roughness: 0.035, env: 1.35, clearcoat: 1.0, clearcoatRoughness: 0.03 },
      'MAT-Polished green rim': { metalness: 1.0, roughness: 0.16, env: 1.2 },
      'MAT-Camera green': { metalness: 0.85, roughness: 0.35, env: 1.0 },
      'MAT-Optical blue': { metalness: 0.9, roughness: 0.08, env: 1.8 },
      'MAT-USB brushed steel': { metalness: 1.0, roughness: 0.34, env: 1.2 },
      'MAT-USB contacts': { metalness: 1.0, roughness: 0.22, env: 1.3 },
      'MAT-Printed silver': { metalness: 0.75, roughness: 0.4, env: 1.0 },
      'MAT-Antenna dark green polymer': { metalness: 0.0, roughness: 0.72, env: 0.7 },
      'MAT-Black seals': { metalness: 0.0, roughness: 0.85, env: 0.5 },
      'MAT-Flash diffuser': { metalness: 0.0, roughness: 0.45, env: 1.0 },
    };
    // 白色方案：只替换"绿"的那 6 个，其余（黑玻璃/镜头/接口）保持原样。
    // 白背是 dielectric（metalness 0）+ 一层清漆；中框和倒角是铝（metalness 1），
    // 靠金属的 envMapIntensity 把走廊的窗光/灯带反出来 —— 这是"嵌进场景"的主要来源。
    const TUNE_WHITE = {
      ...TUNE_GREEN,
      'MAT-Green satin back': {
        color: '#e6e4de', metalness: 0.0, roughness: 0.4, env: 1.0,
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
    const TUNE = this._white ? TUNE_WHITE : TUNE_GREEN;
    root.traverse((o) => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        const t = m && TUNE[m.name];
        if (!t) continue;
        // 颜色一律从 sRGB 十六进制写入（three 会转成线性工作空间）
        if (t.color) m.color.set(t.color);
        if (t.metalness !== undefined) m.metalness = t.metalness;
        if (t.roughness !== undefined) m.roughness = t.roughness;
        if (t.clearcoat !== undefined && 'clearcoat' in m) m.clearcoat = t.clearcoat;
        if (t.clearcoatRoughness !== undefined && 'clearcoatRoughness' in m) m.clearcoatRoughness = t.clearcoatRoughness;
        if (t.ior !== undefined && 'ior' in m) m.ior = t.ior;
        if (t.env !== undefined) m.envMapIntensity = t.env;
        m.needsUpdate = true;
      }
    });
  }

  _load() {
    const t0 = performance.now();
    let bytes;
    try {
      const bin = atob(glbBase64);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } catch (e) {
      this.error = 'base64 decode failed: ' + e.message;
      console.error('[phone]', this.error);
      return;
    }

    const loader = new GLTFLoader();
    loader.parse(
      bytes.buffer,
      '',
      (gltf) => {
        const phone = gltf.scene;
        phone.scale.setScalar(0.001); // mm -> m
        this.pivot.add(phone);
        this.phone = phone;

        this.screenArea = phone.getObjectByName('screen_area') || null;

        let tris = 0;
        phone.traverse((o) => {
          if (o.isMesh && o.geometry) {
            const g = o.geometry;
            tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
            if (o.material && o.material.envMapIntensity !== undefined) {
              o.material.envMapIntensity = 1.0;
            }
          }
        });
        this.triangles = Math.round(tris);
        // 分层 PBR：按材质名收紧粗糙度/金属度/clearcoat
        this._applyMaterials(phone);
        this.ready = true;
        this.loadMs = Math.round(performance.now() - t0);
        console.log(
          `[phone] loaded in ${this.loadMs}ms, ${this.triangles} tris, screen_area=${!!this.screenArea}`
        );
      },
      (err) => {
        this.error = String(err && err.message ? err.message : err);
        console.error('[phone] parse failed', err);
      }
    );
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this._dprCap));
    this.renderer.setSize(w, h, false);
  }

  /**
   * 手感更新。必须在 player.update() 之前调用 —— 它要设置 player.pitchLimit
   * 和 player.speedScale，晚了就只影响下一帧。
   */
  update(dt, player) {
    dt = Math.min(dt, 0.05);
    this._player = player;

    // 交互状态机先跑：它决定 raise/use 目标、pitch 软锁、光标模式、楼梯姿态
    if (this.ix) this.ix.update(dt, player);

    // 退出后的回正过渡结束，把视角交还给鼠标
    if (this._returnTimer > 0) {
      this._returnTimer -= dt;
      if (this._returnTimer <= 0 && player) setLookOverride(player, 'legacy-return-timer', null);
    }

    const pitch = player ? player.pitch : 0;

    // --- 举起 / 收起
    if (!Number.isFinite(this.raiseTarget)) this.raiseTarget = 0;
    if (!Number.isFinite(this.raise)) this.raise = this.raiseTarget;
    this.raise += (this.raiseTarget - this.raise) * (1 - Math.exp(-7 * dt));
    const t = smooth(clamp(this.raise, 0, 1));

    // --- 玩手机程度：新路径由状态机给 targetUse；?phoneUse=e 保留旧的 _using 布尔
    this._canUse = pitch < USE_ENTER && this.raiseTarget > 0.5;
    const rawUse = (this.ix && !this.ix.legacy) ? this.ix.targetUse : (this._using ? 1 : 0);
    const useT = Number.isFinite(rawUse) ? rawUse : 0;
    this._use += (useT - this._use) * (1 - Math.exp(-6 * dt));
    const u = smooth(clamp(this._use, 0, 1));

    // U13（用户 2026-11-13）：删除"抬头不能超过 ~-3°"的软锁 —— 抬低头完全交给 player。
    if (player) player.pitchLimit = null;

    // --- 玩手机时走慢一点（真实感：边走边看手机）
    if (player) player.speedScale = 1 - 0.45 * u;

    // --- 连续曲线的手机姿态（规格：抬头放平、低头抬起到眼前）----
    // phoneIn 直接驱动 FLAT（放平在手里）↔ USE（抬到眼前），全部连续，无分段。
    if (this.ix && !this.ix.legacy) {
      const uu = smooth(clamp(this.ix.phoneIn || 0, 0, 1));
      const px0 = lerp(FLAT.pos.x, USE.pos.x, uu);
      // 过渡中段（手机半抬/半放）加一点上抬补偿：避免旋转过程中机身底边短暂出画
      const py0 = lerp(FLAT.pos.y, USE.pos.y, uu) + 0.018 * Math.sin(Math.PI * uu)
        - 0.0008 * (this.ix.sink || 0); // 脱扣瞬间的轻微下沉（像"手让开了"）
      const pz0 = lerp(FLAT.pos.z, USE.pos.z, uu);
      const rx0 = lerp(FLAT.rot.x, USE.rot.x, uu);
      const ry0 = lerp(FLAT.rot.y, USE.rot.y, uu);
      const rz0 = lerp(FLAT.rot.z, USE.rot.z, uu);
      this._pos.x += (px0 - this._pos.x) * (1 - Math.exp(-9 * dt));
      this._pos.y += (py0 - this._pos.y) * (1 - Math.exp(-9 * dt));
      this._pos.z += (pz0 - this._pos.z) * (1 - Math.exp(-9 * dt));
      this._rot.x += (rx0 - this._rot.x) * (1 - Math.exp(-9 * dt));
      this._rot.y += (ry0 - this._rot.y) * (1 - Math.exp(-9 * dt));
      this._rot.z += (rz0 - this._rot.z) * (1 - Math.exp(-9 * dt));
      this.pivot.position.copy(this._pos);
      this.pivot.rotation.set(this._rot.x, this._rot.y, this._rot.z, 'YXZ');
      return;
    }

    // --- 姿态：LOWER ← HOLD ← USE 两级插值
    let px = lerp(LOWER.pos.x, HOLD.pos.x, t);
    let py = lerp(LOWER.pos.y, HOLD.pos.y, t);
    let pz = lerp(LOWER.pos.z, HOLD.pos.z, t);
    let rx = lerp(LOWER.rot.x, HOLD.rot.x, t);
    let ry = lerp(LOWER.rot.y, HOLD.rot.y, t);
    let rz = lerp(LOWER.rot.z, HOLD.rot.z, t);

    px = lerp(px, USE.pos.x, u);
    py = lerp(py, USE.pos.y, u);
    pz = lerp(pz, USE.pos.z, u);
    rx = lerp(rx, USE.rot.x, u);
    ry = lerp(ry, USE.rot.y, u);
    rz = lerp(rz, USE.rot.z, u);


    // --- 晃动：玩手机时几乎完全静止（稳定压倒一切）
    const calm = 1 - 0.92 * u;
    const speed = player ? Math.hypot(player.vel.x, player.vel.z) : 0;
    const sp = clamp(speed / 4.35, 0, 1);
    this._phase += dt * (4.5 + speed * 1.7);
    const bobY = Math.sin(this._phase * 2) * 0.0055 * sp * t * calm;
    const bobX = Math.cos(this._phase) * 0.0038 * sp * t * calm;

    // --- 转身侧倾
    let dYaw = 0;
    if (player) {
      let dy = player.yaw - this._lastYaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      dYaw = dt > 0 ? dy / dt : 0;
      this._lastYaw = player.yaw;
    }
    const swayTarget = clamp(-dYaw * 0.022, -0.05, 0.05) * t * calm;
    this._sway += (swayTarget - this._sway) * (1 - Math.exp(-9 * dt));

    // --- 视线带动（玩手机时收敛掉，否则低头会一直把手机往下推）
    const lookX = (player ? player.pitch * 0.16 : 0) * (1 - u);
    const lookY = (player ? player.pitch * 0.012 : 0) * (1 - u);

    // --- 位置弹簧
    const k = 1 - Math.exp(-11 * dt);
    // D：被"拽"一下的手机本体（阻尼弹簧，默认 0；只在举起且没在玩手机时可见）
    this._tugVel += (-this._tug * 160 - this._tugVel * 16) * dt;
    this._tug += this._tugVel * dt;
    const tug = this._tug * (1 - u) * t;
    this._pos.x += (px + bobX + this._sway * 0.35 - this._pos.x) * k;
    this._pos.y += (py + bobY - lookY + tug - this._pos.y) * k;
    this._pos.z += (pz - this._pos.z) * k;

    this._rot.x += (rx + lookX - this._rot.x) * k;
    this._rot.y += (ry - this._rot.y) * k;
    this._rot.z += (rz + this._sway - this._rot.z) * k;

    this.pivot.position.copy(this._pos);
    this.pivot.rotation.set(this._rot.x, this._rot.y, this._rot.z, 'YXZ');
  }

  /** 手机在画面里的 CSS 像素包围盒（测试/验收用） */
  screenBounds() {
    if (!this.phone) return null;
    this.camera.updateMatrixWorld();
    // 逐网格把**局部包围盒 8 角**变换到相机空间再投影（不能先做世界 AABB，否则旋转后严重放大）
    const W = window.innerWidth, H = window.innerHeight;
    const v = new THREE.Vector3();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    this.phone.updateWorldMatrix(true, true);
    this.phone.traverse((o) => {
      if (!o.isMesh || o === this._shadow || !o.visible) return;
      const g = o.geometry;
      if (!g) return;
      if (!g.boundingBox) g.computeBoundingBox();
      const b = g.boundingBox;
      for (let i = 0; i < 8; i++) {
        v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z);
        v.applyMatrix4(o.matrixWorld).project(this.camera);
        const sx = (v.x * 0.5 + 0.5) * W, sy = (-v.y * 0.5 + 0.5) * H;
        x0 = Math.min(x0, sx); x1 = Math.max(x1, sx);
        y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
      }
    });
    if (!Number.isFinite(x0)) return null;
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, bottom: y1, heightPct: (y1 - y0) / H * 100 };
  }

  /** 手机当前占画面高度的比例（0..1），用于自检尺寸 */
  screenCoverage() {
    if (!this.phone) return 0;
    this.camera.updateMatrixWorld();
    const box = new THREE.Box3().setFromObject(this.phone);
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < 8; i++) {
      const p = new THREE.Vector3(
        i & 1 ? box.max.x : box.min.x,
        i & 2 ? box.max.y : box.min.y,
        i & 4 ? box.max.z : box.min.z
      ).project(this.camera);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    return (maxY - minY) / 2; // NDC 高度 2 对应整屏
  }

  /** 每帧在场景渲染之后调用 */
  render() {
    if (!this.ready) return;
    // rig 必须每帧跟随相机（否则手机在视空间里会漂）
    this._syncRig();
    // 完全看路（phoneIn≈0）时手机不可见：跳过独立渲染省一次 draw
    if (this.ix && !this.ix.legacy && this.ix.phoneOpacity != null && this.ix.phoneOpacity < 0.01) return;
    this.renderer.render(this.scene, this.camera);
  }

  _syncRig() {
    const cam = this.camera;
    cam.updateMatrixWorld();
    this.rig.position.setFromMatrixPosition(cam.matrixWorld);
    this.rig.quaternion.setFromRotationMatrix(cam.matrixWorld);
  }
}
