import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { CFG } from '../config.js';
import { env } from '../env.js';
import { MAT_WINDOW, MAT_WINDOW_SOFT } from '../world/kit.js';
import { assignLampSlots, lampTargetIntensity, smoothTo } from '../world/lampLogic.js';
import { guideState } from '../world/guideState.js';
import { installDirectionalPCF } from './directionalShadows.js';

export class Engine {
  constructor(canvas) {
    this.canvas = canvas;
    installDirectionalPCF();
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      stencil: false,
      depth: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    // Compare samplers are shared with the volumetric and indirect-light passes.
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.autoClear = true;

    RectAreaLightUniformsLib.init();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0a0d12);

    this.camera = new THREE.PerspectiveCamera(CFG.fov, 16 / 9, 0.07, 320);
    this.camera.rotation.order = 'YXZ';

    // ---- celestial light -------------------------------------------------
    this.sun = new THREE.DirectionalLight(0xffffff, 4);
    this.sun.castShadow = true;
    this.sun.shadow.autoUpdate = false;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.bias = -0.000025;
    this.sun.shadow.normalBias = 0.006;
    this.sun.shadow.radius = 2.15;
    const sc = this.sun.shadow.camera;
    sc.left = -28; sc.right = 28; sc.top = 28; sc.bottom = -28;
    sc.near = 1; sc.far = 190;
    this.scene.add(this.sun);
    this.sunTarget = new THREE.Object3D();
    this.scene.add(this.sunTarget);
    this.sun.target = this.sunTarget;

    this.moon = new THREE.DirectionalLight(0x9db8ff, 1);
    this.moon.castShadow = false;
    this.moon.shadow.autoUpdate = false;
    this.moon.shadow.mapSize.set(2048, 2048);
    this.moon.shadow.bias = -0.000025;
    this.moon.shadow.normalBias = 0.006;
    this.moon.shadow.radius = 2.15;
    const mc = this.moon.shadow.camera;
    mc.left = -28; mc.right = 28; mc.top = 28; mc.bottom = -28;
    mc.near = 1; mc.far = 190;
    this.scene.add(this.moon);
    this.moonTarget = new THREE.Object3D();
    this.scene.add(this.moonTarget);
    this.moon.target = this.moonTarget;

    this.hemi = new THREE.HemisphereLight(0xdfe9ff, 0xcfc4b0, 1.0);
    this.scene.add(this.hemi);

    // ---- soft window glow lights ----------------------------------------
    this.RECT_LIGHTS = 6;
    this.rectEnabled = true;
    this.lampEnabled = true;
    this.rectLights = [];
    for (let i = 0; i < this.RECT_LIGHTS; i++) {
      const l = new THREE.RectAreaLight(0xffffff, 0, 3, 2);
      l.lookAt(0, 0, 1);
      this.scene.add(l);
      this.rectLights.push(l);
    }
    this._nearWindows = [];

    // ---- real-light pool for ceiling fixtures ----------------------------
    this.LAMP_LIGHTS = 10;
    this.lampLights = [];
    for (let i = 0; i < this.LAMP_LIGHTS; i++) {
      const l = new THREE.PointLight(0xfff2dd, 0, 17, 2.0);
      l.castShadow = false;
      this.scene.add(l);
      this.lampLights.push(l);
    }

    this._lampTarget = new Float32Array(this.LAMP_LIGHTS || 10);
    this._rectTarget = new Float32Array(this.RECT_LIGHTS || 6);
    // 灯池"粘性归属"：槽位绑定到具体 fixture/window，只有在该槽已经暗到看不见时
    // 才允许换绑（换绑瞬间位置会瞬移，暗着才看不出来）。这是 A2 闪烁的修复核心。
    this._lampSlots = [];
    for (let i = 0; i < this.LAMP_LIGHTS; i++) this._lampSlots.push({ fx: null, ti: 0, inten: 0 });
    this._rectSlots = [];
    for (let i = 0; i < this.RECT_LIGHTS; i++) this._rectSlots.push({ win: null, ti: 0, inten: 0 });
    this._lampClock = 0;
    this._rectClock = 0;

    // ---- shadow refresh bookkeeping --------------------------------------
    this._shadowKey = '';
    this._shadowCenter = new THREE.Vector3(1e9, 0, 0);
    this._shadowRight = new THREE.Vector3();
    this._shadowUp = new THREE.Vector3();
    this.shadowDirty = true;
    this._env = null;

    this.internalWidth = 1280;
    this.internalHeight = 720;
    this.scale = 1;

    this.setupInputEvents();
  }

  setupInputEvents() {
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
    this.resize();
  }

  desiredInternalSize() {
    const w = window.innerWidth || 1600;
    const h = window.innerHeight || 900;
    const maxW = CFG.maxInternalWidth;
    const minW = CFG.minInternalWidth;
    let iw = Math.min(maxW, Math.round(w * 0.82));
    iw = Math.min(w, Math.max(minW, iw));
    const ih = Math.max(1, Math.round(iw * h / w));
    return { iw, ih };
  }

  resize() {
    this.scale = window.devicePixelRatio || 1;
    const { iw, ih } = this.desiredInternalSize();
    this.internalWidth = iw;
    this.internalHeight = ih;
    this.renderer.setSize(iw, ih, false);
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    if (this.post) this.post.resize(iw, ih);
  }

  cacheEnv(s) { this._env = s; }

  /**
   * 阴影贴图尺寸（画质档的唯一执行入口；裁决在 render/quality.js）。
   * 只改 mapSize + 丢弃旧 map + 标记 shadowDirty，下一帧由 renderer 重建；
   * 默认 4096 与旧行为完全一致（quality 调不到时不会改变默认值）。
   * @param {number} size 512..4096（会 clamp；太阳用 size，月亮用一半）
   */
  setShadowQuality(size) {
    const s = Math.max(512, Math.min(4096, Math.round((Number(size) || 4096) / 512) * 512));
    const sun = this.sun;
    if (!sun || !sun.shadow) return this;
    const cur = sun.shadow.mapSize.x;
    if (cur === s) return this;
    // 旧 map 必须显式释放，否则 three 在下次渲染时才换新 RT，旧 FBO 直到 GC
    const disposeMap = (light) => {
      if (light && light.shadow && light.shadow.map) {
        light.shadow.map.dispose();
        light.shadow.map = null;
      }
    };
    disposeMap(sun);
    sun.shadow.mapSize.set(s, s);
    const moonSize = Math.max(512, s >> 1);
    if (this.moon && this.moon.shadow) {
      disposeMap(this.moon);
      this.moon.shadow.mapSize.set(moonSize, moonSize);
    }
    this.shadowDirty = true;
    this._shadowKey = ''; // 强制下一帧 syncEnvLighting 重新判定脏状态
    return this;
  }

  syncEnvLighting(playerPos, envState) {
    const s = envState;
    this._env = s;
    this.sun.color.copy(s.sunColor);
    this.sun.intensity = (s.sunAbove ? s.dir.directionalIntensity : 0) * (this.sunScale ?? 3.1);
    this.moon.color.copy(s.dir.color);
    this.moon.intensity = s.sunAbove ? 0.0 : s.dir.directionalIntensity;
    this.hemi.color.copy(s.ambSky);
    this.hemi.groundColor.copy(s.ambGround);
    this.hemi.intensity = s.ambI * (this.hemiScale ?? 0.62);

    MAT_WINDOW.color.copy(s.windowColor);
    MAT_WINDOW_SOFT.color.copy(s.windowColor).multiplyScalar(0.62);

    this._activeDir = s.dir;
    this._sunAbove = s.sunAbove;

    const snap = 8;
    const cx = Math.round(playerPos.x / snap) * snap;
    const cz = Math.round(playerPos.z / snap) * snap;
    const cy = Math.round(playerPos.y / 8) * 8;
    this._shadowCenter.set(cx, cy, cz);
    const key = `${s.sunAbove ? 1 : 0}|${cx}|${cy}|${cz}|${Math.round(s.elevation * 10)}`;
    if (key !== this._shadowKey) {
      this._shadowKey = key;
      this.shadowDirty = true;
    }

    const active = s.sunAbove ? this.sun : this.moon;
    const target = s.sunAbove ? this.sunTarget : this.moonTarget;
    const d = s.dir.dir;
    // Align the orthographic grid in light space across camera-region changes.
    const texel = 56 / active.shadow.mapSize.x;
    const right = this._shadowRight.set(d.z, 0, -d.x).normalize();
    const up = this._shadowUp.crossVectors(d, right);
    const x = this._shadowCenter.dot(right), y = this._shadowCenter.dot(up);
    target.position.copy(this._shadowCenter)
      .addScaledVector(right, Math.round(x / texel) * texel - x)
      .addScaledVector(up, Math.round(y / texel) * texel - y);
    target.updateMatrixWorld();
    active.position.set(
      target.position.x + d.x * 95,
      target.position.y + d.y * 95,
      target.position.z + d.z * 95
    );
    if (s.sunAbove) { this.moon.castShadow = false; this.sun.castShadow = true; }
    else { this.sun.castShadow = false; this.moon.castShadow = true; }
  }

  // ---- 灯池归属：粘性 + 明暗过渡（A2 修复） --------------------------------
  // 旧实现每次刷新把"最近 N 个"直接塞进槽位：候选顺序一变，灯就从 fixture A
  // 瞬移到 fixture B（实测单帧 17~19m），强度却按固定 0.3/次插值 → 走动时墙面
  // 光斑持续跳。现在槽位绑定具体 fixture/window，只有强度低于 DIM（看不见）时
  // 才允许换绑；强度按真实 dt 指数过渡；位置只在换绑瞬间写一次。

  /** 某个窗口槽位的目标亮度 */
  _rectTargetOf(s, lum) {
    return Math.min(10, lum * 1.2) * 0.55 * (this.rectScale ?? 0.5);
  }

  /** Pick the nearest window banks for the soft area light pool. */
  updateWindowLights(world, playerPos) {
    const s = this._env;
    if (!s) return;
    const now = performance.now();
    const dt = Math.min(0.2, Math.max(0.001, (now - (this._rectClock || now)) / 1000));
    this._rectClock = now;
    const fadeK = 1 - Math.exp(-7 * dt);
    const DIM = 0.45;
    if (!this.rectEnabled) {
      for (let i = 0; i < this.rectLights.length; i++) {
        const slot = this._rectSlots[i];
        slot.ti = 0;
        slot.inten += (0 - slot.inten) * fadeK;
        this.rectLights[i].intensity = slot.inten;
      }
      return;
    }
    const hx = playerPos.x, hy = playerPos.y + 1.35, hz = playerPos.z;
    let cand;
    const cached = this._windowVisibility;
    if (cached && cached.world === world && cached.revision === world.geometryRevision
      && cached.x === hx && cached.y === hy && cached.z === hz) {
      cand = cached.visible;
    } else {
      const winCand = world.nearbyWindows(playerPos.x, playerPos.y + 1.0, playerPos.z, this.RECT_LIGHTS * 6, 46);
      cand = new Map();
      for (const w of winCand) {
        // sample just inside the room so the window plane itself is not "blocking"
        const sx = w.pos.x + w.normal.x * 0.55;
        const sy = w.pos.y + w.normal.y * 0.55;
        const sz = w.pos.z + w.normal.z * 0.55;
        if (world.segmentBlocked(sx, sy, sz, hx, hy, hz)) continue;
        cand.set(w, w);
        if (cand.size >= this.RECT_LIGHTS * 3) break;
      }
      this._windowVisibility = { world, revision:world.geometryRevision, x:hx, y:hy, z:hz, visible:cand };
    }
    const lum = Math.max(1e-4, (s.windowColor.r + s.windowColor.g + s.windowColor.b) / 3);
    // 1) 仍然可见的窗口保持归属；其余淡出（位置不动，暗掉即可）
    for (const slot of this._rectSlots) {
      if (!slot.win) continue;
      if (cand.has(slot.win)) slot.ti = this._rectTargetOf(s, lum);
      else { slot.win = null; slot.ti = 0; }
    }
    // 2) 只在空槽 / 已暗槽上补新窗口（换绑瞬间不可见）
    const assigned = new Set();
    for (const slot of this._rectSlots) if (slot.win) assigned.add(slot.win);
    const ordered = [...cand.keys()].sort((a, b) => {
      const da = (a.pos.x - hx) ** 2 + (a.pos.y - hy) ** 2 + (a.pos.z - hz) ** 2;
      const db = (b.pos.x - hx) ** 2 + (b.pos.y - hy) ** 2 + (b.pos.z - hz) ** 2;
      return da - db || a.pos.x - b.pos.x || a.pos.z - b.pos.z;
    });
    for (const w of ordered) {
      if (assigned.has(w)) continue;
      let idx = this._rectSlots.findIndex((sl) => !sl.win);
      if (idx < 0) idx = this._rectSlots.findIndex((sl) => sl.inten < DIM);
      if (idx < 0) break;
      const slot = this._rectSlots[idx];
      slot.win = w;
      slot.ti = this._rectTargetOf(s, lum);
      slot.inten = Math.min(slot.inten, DIM);
      const l = this.rectLights[idx];
      l.position.copy(w.pos);
      l.lookAt(w.pos.x + w.normal.x, w.pos.y + w.normal.y, w.pos.z + w.normal.z);
      l.width = Math.max(1, w.width * 0.94);
      l.height = Math.max(1, w.height * 0.94);
      l.color.copy(s.windowColor).multiplyScalar(1 / lum);
      assigned.add(w);
    }
    // 3) 亮度按真实 dt 过渡
    for (let i = 0; i < this.rectLights.length; i++) {
      const slot = this._rectSlots[i];
      slot.inten += (slot.ti - slot.inten) * fadeK;
      if (Math.abs(slot.inten - slot.ti) < 0.01) slot.inten = slot.ti;
      this.rectLights[i].intensity = slot.inten;
    }
  }

  /**
   * 某个灯管槽位的目标强度（公式在 world/lampLogic.js 里，纯函数可单测）。
   * 7-a 方向化：读 guideState 的只读光球方向（orbDirX/orbDirZ），按"灯相对玩家的水平方向
   * 与光球飞行方向的 dot"做平滑偏置 —— 正前 ×1.2、反方向 ×0.1、过渡带 smoothstep。
   * 只在 orbDirOk 有效时生效（fallback 路线模式/无光球方向时 bias=1，行为与旧版一致）。
   */
  _lampTargetOf(c, s, hx, hz) {
    const t = lampTargetIntensity(c, s.lampPower, this.lampScale ?? 0.62);
    const gs = guideState;
    if (!gs || !gs.active || !gs.orbDirOk) return t;
    const dirX = Number(gs.orbDirX), dirZ = Number(gs.orbDirZ);
    if (!Number.isFinite(dirX) || !Number.isFinite(dirZ)) return t;
    const dx = c.fx.x - hx, dz = c.fx.z - hz;
    const len = Math.hypot(dx, dz) || 1;
    const dot = (dx / len) * dirX + (dz / len) * dirZ;
    let u = (dot + 0.35) / 0.7;
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    const sm = u * u * (3 - 2 * u);
    const bias = 0.1 + 1.1 * sm; // 反方向 0.1×，正前方 1.2×，过渡平滑无硬切
    // 调试/证据：最近几帧的方向偏置统计（O(1)，不影响热路径）
    const st = this._lampBiasStats;
    if (st) {
      st.calls++;
      st.minBias = Math.min(st.minBias, bias);
      st.maxBias = Math.max(st.maxBias, bias);
      st.minDot = Math.min(st.minDot, dot);
      st.maxDot = Math.max(st.maxDot, dot);
    }
    return t * bias;
  }

  updateLampPool(world, playerPos) {
    const s = this._env;
    if (!s) return;
    const now = performance.now();
    const dt = Math.min(0.2, Math.max(0.001, (now - (this._lampClock || now)) / 1000));
    this._lampClock = now;
    const k = 1 - Math.exp(-9 * dt);
    if (!this.lampEnabled) {
      for (let i = 0; i < this.lampLights.length; i++) {
        const slot = this._lampSlots[i];
        slot.ti = 0;
        slot.inten = smoothTo(slot.inten, 0, 9, dt);
        this.lampLights[i].intensity = slot.inten;
      }
      return;
    }
    const hx = playerPos.x, hy = playerPos.y + 1.35, hz = playerPos.z;
    // 7-a 方向化调试统计（每帧重置；_lampTargetOf 内累加）
    this._lampBiasStats = {
      ok: !!(guideState && guideState.orbDirOk), active: !!(guideState && guideState.active),
      dirX: guideState ? guideState.orbDirX : 0, dirZ: guideState ? guideState.orbDirZ : 0,
      calls: 0, minBias: 9, maxBias: 0, minDot: 9, maxDot: -9,
    };
    // 46m 候选：旧版 38m 且先按 chunk 中心筛，边界附近整块 5 盏灯同时进出
    let cand;
    const cached = this._lampVisibility;
    if (cached && cached.world === world && cached.revision === world.geometryRevision
      && cached.x === hx && cached.y === hy && cached.z === hz) {
      cand = cached.visible;
    } else {
      const raw = world.nearbyFixtures(playerPos.x, playerPos.y + 1.2, playerPos.z, 46);
      cand = [];
      for (const c of raw) {
        if (world.segmentBlocked(c.fx.x, c.fx.y - 0.06, c.fx.z, hx, hy, hz)) continue;
        cand.push(c);
      }
      cand.sort((a, b) => a.d - b.d || a.fx.x - b.fx.x || a.fx.z - b.fx.z);
      this._lampVisibility = { world, revision:world.geometryRevision, x:hx, y:hy, z:hz, visible:cand };
    }
    // 粘性归属：只在"暗到看不见"的槽上换绑；换绑的槽位由这里负责瞬移灯的 position
    const { changed } = assignLampSlots(this._lampSlots, cand, {
      targetOf: (c) => this._lampTargetOf(c, s, hx, hz),
    });
    for (const idx of changed) {
      const fx = this._lampSlots[idx].fx;
      if (!fx) continue;
      const light = this.lampLights[idx];
      light.position.set(fx.x, fx.y - 0.06, fx.z);
      light.distance = 18;
    }
    // 强度按真实 dt 过渡
    const lampColor = s.lampColor;
    const lum = Math.max(1e-4, Math.max(lampColor.r, lampColor.g, lampColor.b));
    for (let i = 0; i < this.lampLights.length; i++) {
      const slot = this._lampSlots[i];
      slot.inten = smoothTo(slot.inten, slot.ti, 9, dt);
      if (Math.abs(slot.inten - slot.ti) < 0.01) slot.inten = slot.ti;
      const light = this.lampLights[i];
      light.intensity = slot.inten;
      if (slot.fx) light.color.copy(lampColor).multiplyScalar(1 / lum);
    }
  }

  prepareShadows(orbLight) {
    if (this.shadowDirty) {
      const active = this.sun.castShadow ? this.sun : this.moon;
      active.shadow.needsUpdate = true;
      this.renderer.shadowMap.needsUpdate = true;
      this.shadowDirty = false;
    }
    if (orbLight?.shadow?.needsUpdate) this.renderer.shadowMap.needsUpdate = true;
  }

  render() {
    this.prepareShadows();
    this.renderer.render(this.scene, this.camera);
  }
}
