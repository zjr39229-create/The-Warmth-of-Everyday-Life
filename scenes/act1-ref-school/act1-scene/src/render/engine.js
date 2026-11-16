import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { CFG } from '../config.js';
import { env } from '../env.js';
import { MAT_WINDOW, MAT_WINDOW_SOFT } from '../world/kit.js';

export class Engine {
  constructor(canvas) {
    this.canvas = canvas;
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
    // BasicShadowMap keeps the shadow depth texture as a plain depth texture,
    // which the custom volumetric fog shader samples as sampler2D.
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
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.045;
    const sc = this.sun.shadow.camera;
    sc.left = -52; sc.right = 52; sc.top = 52; sc.bottom = -52;
    sc.near = 1; sc.far = 190;
    this.scene.add(this.sun);
    this.sunTarget = new THREE.Object3D();
    this.scene.add(this.sunTarget);
    this.sun.target = this.sunTarget;

    this.moon = new THREE.DirectionalLight(0x9db8ff, 1);
    this.moon.castShadow = false;
    this.moon.shadow.mapSize.set(2048, 2048);
    this.moon.shadow.bias = -0.0005;
    this.moon.shadow.normalBias = 0.045;
    const mc = this.moon.shadow.camera;
    mc.left = -52; mc.right = 52; mc.top = 52; mc.bottom = -52;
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

    // ---- interior "bounce" fill (invisible, room-side only) --------------
    // Two soft point lights that follow the player only while they are inside
    // the north room band, faking the bright diffuse bounce of a real room.
    this.fillLights = [];
    for (let i = 0; i < 2; i++) {
      const l = new THREE.PointLight(0xfff6ec, 0, 20, 1.45);
      l.castShadow = false;
      this.scene.add(l);
      this.fillLights.push(l);
    }
    this.fillLevel = 0;
    this._lampTarget = new Float32Array(this.LAMP_LIGHTS || 10);
    this._rectTarget = new Float32Array(this.RECT_LIGHTS || 6);

    // ---- shadow refresh bookkeeping --------------------------------------
    this._shadowKey = '';
    this._shadowCenter = new THREE.Vector3(1e9, 0, 0);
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
    iw = Math.max(minW, Math.min(iw, w));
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
    target.position.copy(this._shadowCenter);
    target.updateMatrixWorld();
    active.position.set(
      this._shadowCenter.x + d.x * 95,
      this._shadowCenter.y + d.y * 95,
      this._shadowCenter.z + d.z * 95
    );
    if (s.sunAbove) { this.moon.castShadow = false; this.sun.castShadow = true; }
    else { this.sun.castShadow = false; this.moon.castShadow = true; }
  }

  /** Pick the nearest window banks for the soft area light pool. */
  updateWindowLights(world, playerPos) {
    const s = this._env;
    if (!s) return;
    if (!this.rectEnabled) { for (let i = 0; i < this.rectLights.length; i++) { this._rectTarget[i] = (this._rectTarget[i] || 0) * 0.7; this.rectLights[i].intensity = this._rectTarget[i]; } return; }
    const hx = playerPos.x, hy = playerPos.y + 1.35, hz = playerPos.z;
    const winCand = world.nearbyWindows(playerPos.x, playerPos.y + 1.0, playerPos.z, this.RECT_LIGHTS * 5, 46);
    const visible = [];
    for (const w of winCand) {
      // sample just inside the room so the window plane itself is not "blocking"
      const sx = w.pos.x + w.normal.x * 0.55;
      const sy = w.pos.y + w.normal.y * 0.55;
      const sz = w.pos.z + w.normal.z * 0.55;
      if (world.segmentBlocked(sx, sy, sz, hx, hy, hz)) continue;
      visible.push(w);
      if (visible.length >= this.RECT_LIGHTS) break;
    }
    this._nearWindows = visible;
    const lum = Math.max(1e-4, (s.windowColor.r + s.windowColor.g + s.windowColor.b) / 3);
    for (let i = 0; i < this.rectLights.length; i++) {
      const l = this.rectLights[i];
      const w = this._nearWindows[i];
      if (!w) {
        const cur = this._rectTarget[i] || 0;
        const next = cur * 0.7;
        this._rectTarget[i] = next;
        l.intensity = next;
        continue;
      }
      l.position.copy(w.pos);
      l.lookAt(w.pos.x + w.normal.x, w.pos.y + w.normal.y, w.pos.z + w.normal.z);
      l.width = Math.max(1, w.width * 0.94);
      l.height = Math.max(1, w.height * 0.94);
      l.color.copy(s.windowColor).multiplyScalar(1 / lum);
      const target = Math.min(10, lum * 1.2) * 0.55 * (this.rectScale ?? 0.5);
      const cur = this._rectTarget[i] || 0;
      const next = cur + (target - cur) * 0.35;
      this._rectTarget[i] = next;
      l.intensity = next;
    }
  }

  /** soft, invisible interior fill so north-side rooms stay luminous */
  updateInteriorFill(camera, playerPos, envState) {
    const CH = CFG.chunk;
    const localZ = playerPos.z - (Math.floor(playerPos.z / CH) + 0.5) * CH;
    const inRoom = THREE.MathUtils.smoothstep(localZ, 1.9, 3.6);
    const onRoof = playerPos.y > CFG.roofF * CFG.floorH - 1.0;
    const target = onRoof ? 0 : inRoom;
    this.fillLevel += (target - this.fillLevel) * 0.08;
    const day = envState ? (0.55 + 0.45 * envState.daylight) : 1;
    const dist = 2.4;
    const fx = -Math.sin(camera.rotation.y) * dist;
    const fz = -Math.cos(camera.rotation.y) * dist;
    const rightX = Math.cos(camera.rotation.y);
    const rightZ = -Math.sin(camera.rotation.y);
    for (let i = 0; i < this.fillLights.length; i++) {
      const l = this.fillLights[i];
      const s = i === 0 ? -1 : 1;
      l.position.set(
        playerPos.x + fx + rightX * s * 1.7,
        playerPos.y + 2.15,
        playerPos.z + fz + rightZ * s * 1.7
      );
      l.color.setRGB(1.0, 0.965, 0.92);
      l.intensity = this.fillLevel * day * 16;
    }
  }

  updateLampPool(world, playerPos) {
    const s = this._env;
    if (!s) return;
    if (!this.lampEnabled) { for (let i = 0; i < this.lampLights.length; i++) { this._lampTarget[i] = (this._lampTarget[i] || 0) * 0.7; this.lampLights[i].intensity = this._lampTarget[i]; } return; }
    const raw = world.nearbyFixtures(playerPos.x, playerPos.y + 1.2, playerPos.z, 38);
    const hx = playerPos.x, hy = playerPos.y + 1.35, hz = playerPos.z;
    const cand = [];
    for (const c of raw) {
      if (world.segmentBlocked(c.fx.x, c.fx.y - 0.06, c.fx.z, hx, hy, hz)) continue;
      cand.push(c);
      if (cand.length >= this.lampLights.length) break;
    }
    const lampColor = s.lampColor;
    const lum = Math.max(1e-4, Math.max(lampColor.r, lampColor.g, lampColor.b));
    for (let i = 0; i < this.lampLights.length; i++) {
      const light = this.lampLights[i];
      const c = cand[i];
      if (!c) { this._lampTarget[i] = (this._lampTarget[i] || 0) * 0.7; light.intensity = this._lampTarget[i]; continue; }
      const sensor = c.chunk.sensor;
      const dist = c.d;
      const fade = THREE.MathUtils.clamp(1 - (dist - 16) / 18, 0, 1);
      light.position.set(c.fx.x, c.fx.y - 0.06, c.fx.z);
      light.color.copy(lampColor).multiplyScalar(1 / lum);
      const base = (c.fx.kind === 'panel' ? 95.0 : 26.0);
      const target = base * Math.max(0.05, sensor) * fade * s.lampPower * (this.lampScale ?? 0.62);
      const cur = this._lampTarget[i] || 0;
      const next = cur + (target - cur) * 0.3;
      this._lampTarget[i] = next;
      light.intensity = next;
      light.distance = 18;
    }
  }

  render() {
    if (this.shadowDirty) {
      this.renderer.shadowMap.needsUpdate = true;
      this.shadowDirty = false;
    }
    this.renderer.render(this.scene, this.camera);
  }
}
