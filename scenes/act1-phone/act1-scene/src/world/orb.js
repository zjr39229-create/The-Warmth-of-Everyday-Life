// 光球（引路者）—— 场景里**唯一**会移动的实时投影光源 + 会等人的"半个意识"。
//
// 架构（重写后）：
//   · 位置唯一拥有者 = `orbLogic.OrbCore`（拓扑游标 + 程序化滚动窗口，纯逻辑、可 node 重放）；
//     本文件只做 THREE 侧：视觉（core/glow/rim）、唯一 SpotLight、后置绘制 overlay、兼容面。
//   · 外部（director/narrative/测试）**不能写 pos**：`orb.pos` 是只读 Vector3 视图（写入会被忽略并告警），
//     位置每帧从游标算出来。旧 narrative.js 里 `beacon.pos.x = minX` 的 FINAL 钳制写因此失效（双写残留清除）。
//   · 没有 FINAL / 没有 sink 终点：路径持续向前、遇楼梯下行；85s 的"下沉"只是 hold('sink') 姿态。
//
// 对外接口（契约 §6 + recon 05 §5.4 兼容面）：
//   new Orb({ scene, world, player, camera })   或旧式 new Orb(scene) + bind({player,world,...})
//   orb.update(dt, { player, camera, clock, seen, bright })   或旧式 orb.update(dt, camera, bright)
//   orb.spawnAhead(player) / orb.hide() / orb.reseatTo(player) / orb.show(x,y,z) / orb.hold(sec,'sink'|'hold')
//   orb.pos {x,y,z}                              // 只读派生（THREE.Vector3 视图）
//   orb.walkPath [{x,y,z}]                       // ≤1.2m 采样，fullflow WALK 导航用
//   orb.path / orb._route.points                 // 程序化滚动窗口路线（guidance 点灯用）
//   orb.state / orb.isVisible() / orb.st / orb.snapshot()
//   orb.overlay                                  // render/orbOverlay.js 实例；App 侧 post.setOrbOverlay(orb.overlay)
//   orb.setOverlayEnabled(bool)                  // 调试/对比
//
// 不变量：
//   ① 全场只有这一盏 SpotLight castShadow（"唯一实时投影光源"；不要在别处再造第二个）；
//   ② 单帧位移 ≤ ORB_TUNE.maxStepPerUpdate（0.45m）；无 A→B→A（游标 serial 单调）；
//   ③ 亮度/颜色：白天冷白、入夜金黄（跟着场景明暗 k 连续插值，无突变）；
//   ④ 热路径零 new（Vector3/Color/调试对象全部预分配）。
//
// 调试开关：?orbOverlay=0（关后置绘制，看 DOF 糊的旧观感）；?orbDebug=1（dbg.target 每帧计算）。
import * as THREE from 'three';
import { CFG } from '../config.js';
import { OrbCore, ORB_TUNE, ST } from './orbLogic.js';
import { ORB_H } from './orbRoute.js';
import { OrbOverlay } from '../render/orbOverlay.js';

const HOVER_HEIGHT = ORB_H;      // 1.4m
const LIGHT_BASE = { color: 0xffefd0, intensity: 4.3, distance: 14, angle: 0.72, penumbra: 0.66, decay: 1.35 };

function glowTexture() {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grd.addColorStop(0.0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.12, 'rgba(255,252,240,0.95)');
  grd.addColorStop(0.32, 'rgba(255,240,210,0.42)');
  grd.addColorStop(0.66, 'rgba(255,230,190,0.14)');
  grd.addColorStop(1.0, 'rgba(255,220,180,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 很淡的暗色轮廓（白墙前可读；recon 05 §5.2 的"暗晕"观感） */
function rimTexture() {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grd.addColorStop(0.0, 'rgba(20,18,16,0)');
  grd.addColorStop(0.55, 'rgba(20,18,16,0)');
  grd.addColorStop(0.72, 'rgba(20,18,16,0.42)');
  grd.addColorStop(0.85, 'rgba(20,18,16,0.16)');
  grd.addColorStop(1.0, 'rgba(20,18,16,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function paramBool(name, dflt) {
  try {
    const p = new URLSearchParams(location.search);
    const v = p.get(name);
    if (v == null) return dflt;
    return v !== '0' && v !== 'false';
  } catch (e) { return dflt; }
}

export class Orb {
  /** 同时支持新契约 new Orb({scene,world,player,camera}) 与旧式 new Orb(scene)。 */
  constructor(sceneOrOpts = null) {
    const legacy = !!(sceneOrOpts && sceneOrOpts.isScene);
    const opts = legacy ? { scene: sceneOrOpts } : (sceneOrOpts || {});
    this.scene = opts.scene || null;
    this.bound = {
      player: opts.player || null,
      world: opts.world || null,
      camera: opts.camera || null,
      guide: null,
      narrative: null,
    };
    this.onStairEnter = null;   // 兼容旧接线（trip 只由 director 判定，这里不再调用）
    this.forceHide = false;
    this.brightness = 0.5;
    this.lightScale = 1;        // 验收用：0 = 关掉实时光照（球体仍在）
    this._player = null;
    this._camera = opts.camera || null;
    this._debugDetail = paramBool('orbDebug', false);
    this._t = 0;
    // 视线遮挡 probe（round2 必修 5）：相机→光球多采样 segmentBlocked，连续被挡 → 整颗隐藏。
    // overlay 的逐像素深度遮挡仍然保留（occlude=0），两者互为兜底。
    this._occ = { t: 0, blocked: false, occluded: false, blockedCount: 0, frames: 0 };
    this.occlusionEnabled = paramBool('orbOcclude', true);
    this._occP = new THREE.Vector3();
    this._occRight = new THREE.Vector3();
    this._occUp = new THREE.Vector3();
    this._occChecks = 0;

    // ---- 位置唯一拥有者（纯逻辑） ----
    this.orbCore = new OrbCore({ fovDeg: CFG.fov, aspect: 16 / 9 });
    this.orbCore.debugDetail = this._debugDetail;

    // ---- 只读 pos 视图（每帧由 core.pos 派生；外部写入被忽略） ----
    this._posWrites = 0;
    const self = this;
    const view = new THREE.Vector3();
    for (const k of ['x', 'y', 'z']) {
      Object.defineProperty(view, k, {
        configurable: true,
        enumerable: true,
        get() { return self.orbCore.pos[k]; },
        set(v) {
          self._posWrites++;
          if (self._posWrites <= 2 && typeof console !== 'undefined') {
            console.warn('[orb] pos 是只读派生量（唯一写者 = OrbCore 游标）；忽略外部写入 ' + k + '=' + v);
          }
        },
      });
    }
    Object.defineProperty(view, 'isVector3', { value: true, configurable: true });
    view.clone = () => new THREE.Vector3(self.orbCore.pos.x, self.orbCore.pos.y, self.orbCore.pos.z);
    view.distanceTo = (q) => Math.hypot(self.orbCore.pos.x - q.x, self.orbCore.pos.y - q.y, self.orbCore.pos.z - q.z);
    this.pos = view;

    // ---- 视觉 ----
    this.group = new THREE.Group();
    this.group.name = 'guideOrb';
    if (this.scene) this.scene.add(this.group);

    // 核心（实体小球）；HDR 颜色让 bloom 把光团烤出来。depthWrite=false：
    // 让 sceneRT.depthTexture 只含场景（orbOverlay 做遮挡时不能采到光球自己）。
    this.coreMat = new THREE.MeshBasicMaterial({
      color: 0xfff2d8, toneMapped: false, transparent: true, depthWrite: false,
    });
    this.coreMat.color.setRGB(2.4, 2.2, 1.95);
    this.core = new THREE.Mesh(new THREE.SphereGeometry(0.12, 18, 14), this.coreMat);
    this.core.renderOrder = 3;
    this.group.add(this.core);

    // 暗色轮廓（衬在白墙前）
    this.rimMat = new THREE.SpriteMaterial({
      map: rimTexture(), blending: THREE.NormalBlending, depthWrite: false,
      transparent: true, opacity: 0.55, toneMapped: false,
    });
    this.rim = new THREE.Sprite(this.rimMat);
    this.rim.scale.set(0.52, 0.52, 1);
    this.rim.renderOrder = 2;
    this.group.add(this.rim);

    // 柔光（加法 sprite，不做脉动）
    this.glowMat = new THREE.SpriteMaterial({
      map: glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false,
      transparent: true, opacity: 0.9, toneMapped: false,
    });
    this.glowMat.color.setRGB(1.8, 1.65, 1.45);
    this.glow = new THREE.Sprite(this.glowMat);
    this.glow.scale.set(1.15, 1.15, 1);
    this.glow.renderOrder = 4;
    this.group.add(this.glow);

    // 真实光照：聚光灯向下打、带实时阴影 —— 全场唯一能实时投影的移动光源
    this.light = new THREE.SpotLight(
      LIGHT_BASE.color, LIGHT_BASE.intensity, LIGHT_BASE.distance,
      LIGHT_BASE.angle, LIGHT_BASE.penumbra, LIGHT_BASE.decay,
    );
    this.light.castShadow = true;
    this.light.intensity = 0;
    this.light.shadow.autoUpdate = false;
    this.light.shadow.mapSize.set(512, 512);
    this.light.shadow.camera.near = 0.25;
    this.light.shadow.camera.far = 15;
    this.light.shadow.bias = -0.0008;
    this.light.shadow.normalBias = 0.02;
    this.light.position.set(0, -0.12, 0);
    this.lightTarget = new THREE.Object3D();
    this.lightTarget.position.set(0, -1.6, 0);
    this.lightRig = new THREE.Group();
    this.lightRig.add(this.light, this.lightTarget);
    this.scene?.add(this.lightRig);
    this._shadowPos = new THREE.Vector3();
    this._shadowAt = -Infinity;
    this._shadowStairs = false;
    this.light.target = this.lightTarget;
    this._lightCold = new THREE.Color(0xeaf2ff);
    this._lightWarm = new THREE.Color(0xffd89a);
    this._lightColor = new THREE.Color(LIGHT_BASE.color);

    // 后置绘制（DOF 之后由 post 调用；App 装配：post.setOrbOverlay(orb.overlay)）
    this.overlay = new OrbOverlay({ enabled: paramBool('orbOverlay', true) });

    // ---- 状态/兼容面 ----
    this._st = { fade: 0, state: ST.IDLE_WAIT, fstate: ST.IDLE_WAIT, tripFired: false };
    this.st = this._st;
    this._inStairs = false;
    this._visualY = HOVER_HEIGHT;
    this._drawInitialized = false;
    this._stairsBlend = 0;
    this._dbg = this.orbCore.dbg;
    // 预分配颜色（热路径零分配）：白天冷白 / 入夜金黄（HDR 线性，交给 post 统一 tonemap）
    this._coreCold = new THREE.Color(0.82, 0.92, 1.0);
    this._coreWarm = new THREE.Color(1.0, 0.8, 0.42);
    this._glowCold = new THREE.Color(1.55, 1.7, 1.95);
    this._glowWarm = new THREE.Color(1.85, 1.5, 0.88);
    this._tmpColor = new THREE.Color();
    this._tmpColor2 = new THREE.Color();
    this._hdr = 2.4;
    // 起手位置（未出现时藏在地下，避免首帧闪）
    this.group.position.set(0, -100, 0);
    this.group.visible = false;
  }

  // ------------------------------------------------------------------ 兼容面

  /** main.js 一行：orb.bind({ player, guide, world, narrative, camera }) */
  bind(deps = {}) {
    if (deps.player) this.bound.player = deps.player;
    if (deps.world) this.bound.world = deps.world;
    if (deps.camera) { this.bound.camera = deps.camera; this._camera = deps.camera; }
    if (deps.guide) this.bound.guide = deps.guide;
    if (deps.narrative) this.bound.narrative = deps.narrative;
    if (deps.env) this.bound.env = deps.env;
    if (this.bound.player) this.orbCore.bindPlayer(this.bound.player);
    return this;
  }

  /** 兼容旧 API：剧情提示（已出现后只保证可见，不重锚位置） */
  show(x, y, z) { this.orbCore.show(x, y, z); }

  hide() { this.orbCore.hide(); }

  /** 点「进入」后 10s 过场 cue：在前方出现 */
  spawnAhead(player) {
    const p = player || this._player || this.bound.player;
    const ok = this.orbCore.spawnAhead(p);
    if (ok) this.orbCore.bindPlayer(p);
    return ok;
  }

  /** 玩家瞬移/__TEST.setPose 后同步游标（正规入口） */
  reseatTo(player) {
    const p = player || this._player || this.bound.player;
    this.orbCore.bindPlayer(p);
    this.orbCore.reseatTo(p);
  }

  /** 过场停等（director 的窄接口）：dur 秒不前进；kind='sink' 只做姿态下沉 */
  hold(dur, kind = 'hold') {
    this._holdDur = Math.max(0.001, this.orbCore.hold(dur, kind));
    this._holdKind = kind;
  }

  isVisible() { return this.orbCore.isVisible; }
  setOverlayEnabled(v) { this.overlay.enabled = !!v; return this; }

  get visible() { return this.orbCore.isVisible; }
  set visible(v) { if (!v) this.orbCore.hide(); else if (this.orbCore.spawned) this.orbCore.visible = true; }
  get fade() { return this.orbCore.fade; }
  get state() { return this.orbCore.state; }
  get tripped() { return false; }
  set tripped(v) { /* 兼容旧字段；光球不再有 trip 语义 */ }

  /** 兼容只读面：旧脚本读 beacon._presence / _cursor（现由 OrbCore 持有） */
  get _presence() { return this.orbCore.presence; }
  get _cursor() { return this.orbCore.cursor; }

  /** 程序化滚动窗口路线（guidance 点灯 / 测试只读） */
  get path() { return this.orbCore.route.points; }
  get _route() { return this.orbCore.route; }
  get cursorSerial() { return this.orbCore.serial; }

  /** 兼容面：fullflow WALK 导航 / room-exit 门禁（≤1.2m 采样，惰性缓存） */
  get walkPath() {
    const p = this._player || this.bound.player;
    if (!p) return [];
    this.orbCore.bindPlayer(p);
    return this.orbCore.walkPath;
  }

  // ------------------------------------------------------------------ 每帧

  /**
   * 每帧更新。
   * 新契约：update(dt, { player, camera, clock, seen, bright })
   * 旧式：  update(dt, camera, bright)
   */
  update(dt, a, b) {
    const d = Math.max(0, Math.min(0.1, Number(dt) || 0));
    let ctx;
    if (a && a.isCamera) ctx = { player: null, camera: a, bright: typeof b === 'number' ? b : undefined };
    else ctx = a || {};
    const player = ctx.player || this._player || this.bound.player || null;
    const camera = ctx.camera || this._camera || this.bound.camera || null;
    this._player = player;
    if (player) this.orbCore.bindPlayer(player);
    if (camera) {
      this._camera = camera;
      if (Number.isFinite(camera.fov)) this.orbCore.fovDeg = camera.fov;
      if (Number.isFinite(camera.aspect)) this.orbCore.aspect = camera.aspect;
    }

    // 场景明暗（0=夜/暗，1=白天/亮；冷白 ↔ 金黄）
    let bright;
    if (typeof ctx.bright === 'number' && Number.isFinite(ctx.bright)) bright = clamp01(ctx.bright);
    else if (this.bound.env && Number.isFinite(this.bound.env.elevation)) bright = clamp01((this.bound.env.elevation + 3) / 10);
    else if (ctx.clock && Number.isFinite(ctx.clock.sunT)) bright = clamp01(ctx.clock.sunT * 3.3);
    else bright = clamp01(this.brightness);
    bright = clamp01(bright);
    void b;

    // ---- 唯一位置入口（OrbCore 游标） ----
    this.orbCore.step(d, {
      player,
      camera,
      seen: typeof ctx.seen === 'boolean' ? ctx.seen : undefined,
      cutscene: !!ctx.cutscene,
    });
    if (player) {
      this._inStairs = this._detectStairs(player);
      this.brightness = bright;
    }
    this._t += d;

    // ---- 视觉偏移（不改 pos：pos 永远是游标派生；偏移只作用于 group） ----
    const core = this.orbCore;
    const pres = core.presence;
    const fade = core.fade;
    let vx = core.pos.x, vy = core.pos.y, vz = core.pos.z;
    // 悬停微浮（±3cm / 3s，慢）
    vy += Math.sin(this._t * Math.PI * 2 / 3.0) * (pres.state === ST.PATIENT ? 0.012 : 0.03);
    // PATIENT 升高 15cm
    vy += pres.patientLift || 0;
    // LOOK_BACK / PATIENT 轻微转向玩家（位置前倾）
    if (player) {
      const look = pres.lookT || 0;
      if (look > 0.001) {
        const dx = player.pos.x - core.pos.x, dz = player.pos.z - core.pos.z;
        const dl = Math.hypot(dx, dz) || 1;
        vx += (dx / dl) * 0.22 * look;
        vz += (dz / dl) * 0.22 * look;
      }
    }
    // 过场下沉姿态（≤0.6m 低浮；不是路径终点）
    if (this._holdDur > 0 && this._holdKind === 'sink' && pres.holdT > 0) {
      const prog = 1 - pres.holdT / this._holdDur;
      vy -= 0.45 * Math.sin(Math.PI * clamp01(prog));
    }
    if (this._drawInitialized) {
      const current = this.group.position;
      const dist = Math.hypot(vx - current.x, vy - current.y, vz - current.z);
      const fraction = dist > 1e-6 ? Math.min(1, d * 7.8 / dist) : 1;
      vx = current.x + (vx - current.x) * fraction;
      vy = current.y + (vy - current.y) * fraction;
      vz = current.z + (vz - current.z) * fraction;
    }
    if (core.isVisible) this._drawInitialized = true;
    this._visualY = vy;
    this.group.position.set(vx, vy, vz);
    // ---- 视线遮挡 probe（被墙挡住 → 连 sprite/light/overlay 一起不可见） ----
    const blocked = fade > 0.02 && this._probeOcclusion(camera, { x: vx, y: vy, z: vz });
    const occ = this._occ;
    occ.blocked = blocked;
    occ.t = blocked ? Math.min(0.25, occ.t + d) : Math.max(0, occ.t - d);
    // 被挡 ≥0.08s 才隐藏（滤单帧抖动）；解除后 0.08s 再显示（避免贴墙边缘闪烁）
    const visibility = 1 - clamp01(occ.t / .12);
    const occluded = visibility <= .001;
    occ.occluded = occluded;
    occ.frames++;
    this.group.visible = core.isVisible && !occluded;

    // ---- 材质 / 灯光（唯一实时投影光源） ----
    const k = bright;                                  // 1=白天冷白, 0=夜晚金黄
    const pdim = (pres.dim || 1) * visibility;
    const overlayOn = this.overlay.enabled;
    this.core.visible = !overlayOn;
    this.rim.visible = !overlayOn;
    const coreVis = fade * pdim;
    const glowVis = fade * pdim * (overlayOn ? 0.14 : 1.0);
    this.coreMat.opacity = coreVis;
    this.coreMat.transparent = coreVis < 0.999;
    this._tmpColor.copy(this._coreCold).lerp(this._coreWarm, 1 - k);
    this.coreMat.color.copy(this._tmpColor).multiplyScalar(this._hdr);
    this.glowMat.opacity = 0.85 * glowVis;
    this._tmpColor2.copy(this._glowCold).lerp(this._glowWarm, 1 - k);
    this.glowMat.color.copy(this._tmpColor2);
    this.rimMat.opacity = 0.55 * fade * pdim * (overlayOn ? 0.5 : 1.0);
    // 尺寸随距离收敛
    const camPos = camera ? camera.position : null;
    const dd = camPos ? Math.hypot(camPos.x - vx, camPos.y - vy, camPos.z - vz) : 8;
    const gs = Math.min(2.6, Math.max(1.05, dd * 0.055));
    this.glow.scale.set(gs, gs, 1);
    this.rim.scale.set(gs * 0.72, gs * 0.72, 1);

    // 楼梯间照明更强/更广/更低（照亮脚下台阶，不是手电筒）
    this._stairsBlend += ((this._inStairs ? 1 : 0) - this._stairsBlend) * (1 - Math.exp(-8 * d));
    const stairBoost = 1 + 1.6 * this._stairsBlend;
    this.light.angle = 0.72 + 0.23 * this._stairsBlend;
    this.light.distance = 14 + 6 * this._stairsBlend;
    this.light.penumbra = LIGHT_BASE.penumbra + (0.52 - LIGHT_BASE.penumbra) * this._stairsBlend;
    this.lightTarget.position.set(0, -1.6 - 1.2 * this._stairsBlend, 0);
    this.lightRig.position.copy(this.group.position);
    this.light.intensity = this.group.visible ? LIGHT_BASE.intensity * fade * pdim * stairBoost * (this.lightScale ?? 1) : 0;
    if (this.light.intensity > 0 && (this._t - this._shadowAt > 0.22 || this._shadowStairs !== this._inStairs
      || (this._t - this._shadowAt > 0.033 && this._shadowPos.distanceToSquared(this.group.position) > 0.12 ** 2))) {
      this._shadowAt = this._t;
      this._shadowStairs = this._inStairs;
      this._shadowPos.copy(this.group.position);
      this.light.shadow.needsUpdate = true;
    }
    this._lightColor.copy(this._lightWarm).lerp(this._lightCold, k);
    this.light.color.copy(this._lightColor);

    // ---- 后置绘制参数（post 在 DOF 之后调用 overlay.render） ----
    const ovIntensity = fade * pdim * (0.85 + 0.15 * k);
    this.overlay.setOccluded(occluded);
    this.overlay.setOrb(vx, vy, vz, ovIntensity, core.isVisible);
    this.overlay.coreColor.copy(this._tmpColor).multiplyScalar(this._hdr);
    this.overlay.haloColor.copy(this._tmpColor2);

    // ---- 调试/兼容状态 ----
    this._st.fade = fade;
    this._st.state = core.state;
    this._st.fstate = core.state;
    this._dbg = core.dbg;
    this._dbg.inStairs = this._inStairs;
    this._dbg.bright = +bright.toFixed(3);
    this._dbg.cursorSerial = core.serial;
    this._dbg.posWrites = this._posWrites;
    this._dbg.occlusion = { occluded, blocked, blockedCount: occ.blockedCount, timer: +occ.t.toFixed(3) };
    return this._dbg;
  }

  /**
   * 视线遮挡 probe：从相机向光球（中心 + 上下左右 4 个偏移点）做 segmentBlocked。
   * 判据：5 条采样里 ≥2 条被实心几何挡住 → 被遮挡（中心被挡时单条即可，防墙体薄缝漏光）。
   * 只影响"这一帧是否画"，不改 pos/状态机（位置唯一所有者仍是 OrbCore）。
   */
  _probeOcclusion(camera, p) {
    const w = this.bound.world;
    if (!this.occlusionEnabled || !w || typeof w.segmentBlocked !== 'function' || !camera) return false;
    const cam = camera.position;
    if (!cam) return false;
    // 相机 right/up（矩阵列向量），用于偏移采样
    const e = camera.matrixWorld ? camera.matrixWorld.elements : null;
    if (e) {
      this._occRight.set(e[0], e[1], e[2]).normalize();
      this._occUp.set(e[4], e[5], e[6]).normalize();
    } else {
      this._occRight.set(1, 0, 0);
      this._occUp.set(0, 1, 0);
    }
    const R = 0.14;
    let blocked = 0;
    const tests = [
      [0, 0], [R, 0], [-R, 0], [0, R], [0, -R],
    ];
    for (let i = 0; i < tests.length; i++) {
      const ox = this._occRight.x * tests[i][0] + this._occUp.x * tests[i][1];
      const oy = this._occRight.y * tests[i][0] + this._occUp.y * tests[i][1];
      const oz = this._occRight.z * tests[i][0] + this._occUp.z * tests[i][1];
      let hit = false;
      try {
        hit = !!w.segmentBlocked(cam.x, cam.y, cam.z, p.x + ox, p.y + oy, p.z + oz);
      } catch (err) { hit = false; }
      if (hit) blocked++;
    }
    this._occ.blockedCount = blocked;
    this._occChecks++;
    // 中心被挡 or 至少 2 条偏移被挡 → 判定完全遮挡
    const centreBlocked = (() => {
      try {
        const cam2 = camera.position;
        return !!w.segmentBlocked(cam2.x, cam2.y, cam2.z, p.x, p.y, p.z);
      } catch (err) { return false; }
    })();
    return centreBlocked || blocked >= 2;
  }

  /** 调试/QA：强制开关遮挡 probe（截图对比用） */
  setOcclusionEnabled(v) { this.occlusionEnabled = !!v; return this; }

  _detectStairs(player) {
    const w = this.bound.world;
    if (w && typeof w.isOnStairs === 'function') {
      try { return !!w.isOnStairs(player.pos.x, player.pos.z, player.feet); } catch (e) { /* 退化 */ }
    }
    const off = Math.abs(player.feet - Math.round(player.feet / CFG.floorH) * CFG.floorH);
    return off > 0.45 && off < CFG.floorH - 0.45;
  }

  /** 测试/调试：清空推导状态（保留可见性），从当前玩家位置确定性重建 */
  reset(player) {
    const p = player || this._player || this.bound.player;
    this.orbCore.reset(p);
    this._holdDur = 0;
    return this;
  }

  /** 可序列化快照（测试断言用） */
  snapshot() {
    return {
      ...this.orbCore.snapshot(),
      light: {
        type: this.light.type,
        intensity: +this.light.intensity.toFixed(3),
        castShadow: this.light.castShadow,
        shadowMap: this.light.shadow.mapSize.x + '²',
        color: this.light.color.getHexString(),
      },
      occlusion: {
        enabled: this.occlusionEnabled,
        occluded: this._occ.occluded,
        blocked: this._occ.blocked,
        blockedCount: this._occ.blockedCount,
        timer: +this._occ.t.toFixed(3),
        checks: this._occChecks,
      },
      overlay: this.overlay.snapshot(),
      posWrites: this._posWrites,
      bright: +this.brightness.toFixed(3),
    };
  }
}

function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
