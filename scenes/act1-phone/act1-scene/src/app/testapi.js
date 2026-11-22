// 第一幕 · window.__TEST 兼容层（契约 §10 + recon 05 附录 C2）
//
// 职责：把新架构的 parts（clock/director/control/orb/...）投影成**旧测试脚本认识的 API**，
// 只做转发/映射，不持有第二份状态、不写任何真相源。
//
// 硬要求（只读门禁 shell/tools/verify-*.mjs 直接调，名字/形状错了就红）：
//   · story     ← clock     { started, elapsed, paused, battery(get+set), dead, storyTime, clock }
//   · narrative ← director  { state(0/1/2/3), beat, currentBeat, targetPos, triggerTrip, maybeStart }
//   · beacon    ← orb       { pos, walkPath, _route.points, st.state, reseatTo, hide }
//   · world/input/player/post/engine/phone/env/messages/ui 直接用新模块实例
//   · setPose/teleport/gotoType/hideUI/showUI/skipFade/waitFrames/waitChunks/getPerf/seek/forceImpact
//
// state 映射（Lead 2026-11-17 裁决）：
//   0 SEARCH   ：未到 120s、无过场在播
//   1 CUTSCENE ：t 落在任一过场的时间窗内（±2.5s，与 scenario 的 CUTSCENE_CLEAR_WINDOW 一致）
//   2 FINAL    ：drained（t≥120）且未摔
//   3 TRIP     ：trip.active（或 director.phase 已进入 trip/end）
//
// 纯逻辑：本文件可 node 直接 import（不依赖 DOM/THREE）。

import { SHOW } from '../core/clock.js';
import { CUTSCENES } from '../show/scenario.js';

export const NARRATIVE_STATE = Object.freeze({
  SEARCH: 0,
  CUTSCENE: 1,
  FINAL: 2,
  TRIP: 3,
});

/** 过场"剧情状态"时间窗（秒）：与 scenario.buildMessagePlan 的避让窗一致，WALK 变体靠它数过场 */
export const CUTSCENE_STATE_WINDOW = 2.5;

/** 电量百分比 → 演出时间（t=120 ↔ 1%，t=0 ↔ 21%；越界钳住） */
export function batteryToT(battery) {
  const v = Number(battery);
  if (!Number.isFinite(v)) return 0;
  const b = Math.min(SHOW.batteryStart, Math.max(SHOW.batteryEnd, v));
  return ((SHOW.batteryStart - b) / (SHOW.batteryStart - SHOW.batteryEnd)) * SHOW.duration;
}

/** 当前 t 是否落在某个过场的剧情状态窗口内 */
export function isCutsceneActive(t, cutscenes = CUTSCENES) {
  const tt = Number(t);
  if (!Number.isFinite(tt)) return false;
  for (let i = 0; i < cutscenes.length; i++) {
    const at = cutscenes[i].at;
    if (tt >= at && tt < at + CUTSCENE_STATE_WINDOW) return true;
  }
  return false;
}

/** narrative.state 的唯一映射函数（纯函数，便于单测） */
export function narrativeStateOf({ director = null, trip = null } = {}) {
  if (trip && trip.active) return NARRATIVE_STATE.TRIP;
  if (director) {
    const phase = director.phase;
    if (phase === 'trip' || phase === 'end') return NARRATIVE_STATE.TRIP;
    if (director.drained) return NARRATIVE_STATE.FINAL;
  }
  const t = director && director.clock && Number.isFinite(director.clock.t) ? director.clock.t : 0;
  if (isCutsceneActive(t)) return NARRATIVE_STATE.CUTSCENE;
  return NARRATIVE_STATE.SEARCH;
}

/** story 兼容壳（旧 story.js 的只读面 + battery setter = seek） */
export function createStoryAlias({ clock = null, director = null } = {}) {
  return {
    get started() { return !!(clock && clock.started); },
    get elapsed() { return clock && Number.isFinite(clock.t) ? clock.t : 0; },
    get paused() { return !!(clock && clock.paused); },
    get battery() { return clock ? clock.battery : SHOW.batteryStart; },
    set battery(v) {
      const t = batteryToT(v);
      if (director && typeof director.seek === 'function') director.seek(t);
      else if (clock && typeof clock.seek === 'function') clock.seek(t);
    },
    get dead() { return !!(clock && clock.drained); },
    /** 旧模块兼容：0..1 进度（ClockLayer/旧 post 曲线） */
    get storyTime() { return clock && Number.isFinite(clock.progress) ? clock.progress : 0; },
    /** 旧 ClockLayer/UI 兼容：'18:30' → '20:30' */
    get clock() { return clock ? clock.clockText : '18:30'; },
    get clockText() { return clock ? clock.clockText : '18:30'; },
    get sunT() { return clock ? clock.sunT : SHOW.sunStart; },
    get progress() { return clock && Number.isFinite(clock.progress) ? clock.progress : 0; },
    get finished() { return !!(clock && clock.finished); },
  };
}

/** narrative 兼容壳（旧 narrative.js 的只读面 + triggerTrip/maybeStart） */
export function createNarrativeAlias({ director = null, trip = null, orb = null, clock = null } = {}) {
  return {
    get state() { return narrativeStateOf({ director, trip }); },
    get beat() { return director && Number.isFinite(director.beatIndex) ? director.beatIndex : -1; },
    get currentBeat() { return director && Number.isFinite(director.beatIndex) ? director.beatIndex : -1; },
    get phase() { return director ? director.phase : 'idle'; },
    /** 旧 WALK 兜底用：目标点（新实现里 = 光球位置） */
    get targetPos() { return orb && orb.pos ? orb.pos : null; },
    /** 旧 WALK 兜底：BEATS 世界坐标（新架构不再有；返回 null 让测试走 walkPath/_route） */
    _worldPos() { return null; },
    get fastWalk() { return false; },
    /** 强制摔倒（只读门禁 verify-story/fullflow 的 fallback 路径；幂等） */
    triggerTrip(reason = 'test') {
      if (!trip || typeof trip.begin !== 'function') return false;
      try { trip.begin({ reason, t: clock && Number.isFinite(clock.t) ? clock.t : 0 }); } catch (e) { return false; }
      return !!trip.active;
    },
    /** 旧入口兼容：首次调用 = begin（幂等） */
    maybeStart() { if (director && typeof director.begin === 'function' && !director.started) director.begin(); },
    snapshot() { return director && typeof director.snapshot === 'function' ? director.snapshot() : null; },
  };
}

/** beacon 兼容壳（旧 orb.js 的只读面） */
export function createBeaconAlias(orb = null) {
  const EMPTY_POS = { x: 0, y: 0, z: 0 };
  return {
    get pos() { return (orb && orb.pos) || EMPTY_POS; },
    /** WALK 变体导航只用这个只读数组（wp[0] = 玩家当前位置） */
    get walkPath() {
      if (!orb) return [];
      if (Array.isArray(orb.walkPath)) return orb.walkPath;
      if (Array.isArray(orb.path)) return orb.path;
      return [];
    },
    get _route() {
      if (orb && orb._route && Array.isArray(orb._route.points)) return orb._route;
      const arr = this.walkPath;
      return { points: arr };
    },
    get st() {
      if (orb && orb.st && typeof orb.st === 'object') return orb.st;
      return { state: orb && orb.state ? orb.state : 'IDLE_WAIT', pos: (orb && orb.pos) || EMPTY_POS };
    },
    reseatTo(player) {
      if (orb && typeof orb.reseatTo === 'function') { try { orb.reseatTo(player); return true; } catch (e) { return false; } }
      return false;
    },
    hide() { if (orb && typeof orb.hide === 'function') { try { orb.hide(); return true; } catch (e) { return false; } } return false; },
    spawnAhead(player) {
      if (orb && typeof orb.spawnAhead === 'function') { try { orb.spawnAhead(player); return true; } catch (e) { return false; } }
      return false;
    },
  };
}

/**
 * __TEST.seek(t)：clock/director/control 三处确定性重建（存在才调）。
 * @returns {number} 实际 t
 */
export function createSeek(parts = {}) {
  return function seek(t) {
    const tt = Math.max(0, Number.isFinite(Number(t)) ? Number(t) : 0);
    const { clock, director, control, trip } = parts;
    if (clock && typeof clock.seek === 'function') { try { clock.seek(tt); } catch (e) { /* 单步失败不影响其余 */ } }
    if (director && typeof director.seek === 'function') { try { director.seek(tt); } catch (e) { /* noop */ } }
    if (control && typeof control.seek === 'function') { try { control.seek(tt); } catch (e) { /* noop */ } }
    if (trip && typeof trip.reset === 'function') { try { trip.reset(); } catch (e) { /* noop */ } }
    return tt;
  };
}

/**
 * 构造 window.__TEST（契约 §10）。
 * @param {object} opts
 * @param {object} opts.parts   新架构模块实例（clock/director/control/orb/guidance/pedestrians/trip/post/engine/quality/phone/env/world/player/input/messages/ui/camera/subtitles/audio）
 * @param {object} opts.hooks   { getFrames, getPageErrors, getContextLost, getPerf, hideUI, showUI, setQuality, getApp, hideUI, showUI }
 * @param {object} [opts.dom]   { doc }（hideUI/showUI 默认实现在 DOM 可用时自动生效）
 */
export function createTestApi({ parts = {}, hooks = {} } = {}) {
  const clock = parts.clock || (parts.director && parts.director.clock) || null;
  const director = parts.director || null;
  const control = parts.control || null;
  const orb = parts.orb || null;
  const trip = parts.trip || null;
  const player = parts.player || null;
  const world = parts.world || null;
  const post = parts.post || null;
  const engine = parts.engine || null;
  const ui = parts.ui || null;
  const env = parts.env || null;
  const messages = parts.messages || null;
  const camera = parts.camera || null;

  const waitFor = (fn, timeoutMs = 10000) =>
    new Promise((resolve) => {
      const t0 = nowMs();
      const tick = () => {
        let v = false;
        try { v = !!fn(); } catch (e) { v = false; }
        if (v) return resolve(true);
        if (nowMs() - t0 >= timeoutMs) return resolve(false);
        raf(tick);
      };
      tick();
    });

  const waitFrames = (n = 1) => {
    const target = Math.max(1, Number(n) || 1);
    if (typeof hooks.getFrames !== 'function') { // 无帧计数时退化成 rAF 次数
      return new Promise((resolve) => { let i = 0; const step = () => (++i >= target ? resolve() : raf(step)); raf(step); });
    }
    const start = hooks.getFrames();
    return waitFor(() => hooks.getFrames() - start >= target, 60000);
  };

  const api = {
    // ---------- 状态 ----------
    get ready() { return true; },
    get frames() { return typeof hooks.getFrames === 'function' ? hooks.getFrames() : 0; },
    get pageErrors() { return typeof hooks.getPageErrors === 'function' ? hooks.getPageErrors() : []; },
    get contextLost() { return typeof hooks.getContextLost === 'function' ? hooks.getContextLost() : 0; },
    get booted() { return !!hooks.booted && hooks.booted(); },

    // ---------- 新架构对象（契约 §10 主面） ----------
    get clock() { return clock; },
    get director() { return director; },
    get phone() { return parts.phone || null; },
    get phoneControl() { return control; },
    get control() { return control; },
    get orb() { return orb; },
    get guidance() { return parts.guidance || null; },
    get pedestrians() { return parts.pedestrians || null; },
    get trip() { return trip; },
    get post() { return post; },
    get engine() { return engine; },
    get quality() { return parts.quality || null; },
    get camera() { return camera; },
    get subtitles() { return parts.subtitles || null; },
    get audio() { return parts.audio || null; },
    get messages() { return messages; },
    get env() { return env; },

    // ---------- 兼容别名（只转发，契约 §10/recon 05 附录 C2） ----------
    story: createStoryAlias({ clock, director }),
    narrative: createNarrativeAlias({ director, trip, orb, clock }),
    beacon: createBeaconAlias(orb),
    world,
    input: parts.input || null,
    player,
    ui,

    // ---------- 调试/测试入口 ----------
    seek: createSeek(parts),
    waitFrames,
    waitFor,
    setPose(x, y, z, yaw, pitch) {
      if (!player || typeof player.setPose !== 'function') return false;
      try {
        player.setPose(x, y, z, yaw === undefined ? player.yaw : yaw, pitch === undefined ? player.pitch : pitch);
        if (orb && typeof orb.reseatTo === 'function') orb.reseatTo(player);
        return true;
      } catch (e) { return false; }
    },
    teleport(cx = 0, cz = 0, f = 0, yaw = -Math.PI / 2, pitch = 0.01, dx = 0, dz = 0) {
      const CFG = parts.cfg || null;
      const chunk = CFG ? CFG.chunk : 24;
      const floorH = CFG ? CFG.floorH : 4.2;
      return api.setPose((cx + 0.5) * chunk + dx, f * floorH, (cz + 0.5) * chunk + dz, yaw, pitch);
    },
    gotoType(type, inset = 0.5) {
      if (!world || !world.chunks) return null;
      let best = null;
      for (const rec of world.chunks.values()) {
        if (rec.type !== type) continue;
        const dx = rec.wx - (player ? player.pos.x : 0);
        const dz = rec.wz - (player ? player.pos.z : 0);
        const d = dx * dx + dz * dz;
        if (!best || d < best.d) best = { rec, d };
      }
      if (!best) return null;
      const r = best.rec;
      if (player) api.setPose(r.wx + inset, r.f * (parts.cfg ? parts.cfg.floorH : 4.2), r.wz, -Math.PI / 2, 0.01);
      return { cx: r.cx, cz: r.cz, f: r.f, type: r.type };
    },
    typesAround() {
      const m = {};
      if (world && world.chunks) for (const rec of world.chunks.values()) m[rec.type] = (m[rec.type] || 0) + 1;
      return m;
    },
    chunkInfo(cx, cz, f) {
      if (!world || !world.chunks) return null;
      const rec = world.chunks.get(cx + ',' + cz + ',' + f);
      return rec ? { type: rec.type, cx, cz, f, genMs: rec.genMs, windows: (rec.windows || []).length, fixtures: (rec.fixtures || []).length } : null;
    },
    /** 撞击 3D 世界空间文字（只读快照；QA/取证：active/spawned/recycled/capacity） */
    get impactText() {
      const t = parts.impactText;
      try { return t && typeof t.snapshot === 'function' ? t.snapshot() : null; } catch (e) { return null; }
    },
    /** 撞击 3D 文字调试发射（forceSpawn：不经过撞人编排，验证 3D 字本身；返回真实发射结果） */
    spawnImpactText(phrase = '看路啊', intensity = 1) {
      const g = parts.impactText;
      if (g && typeof g.spawn === 'function') { try { return !!g.spawn({ anchor: null, phrase, intensity }); } catch (e) { return false; } }
      return false;
    },
    /** 撞人演出（唯一入口：impact 编排层优先，否则直接打镜头包络） */
    forceImpact(intensity = 1) {
      const impact = parts.impact;
      if (impact && typeof impact.trigger === 'function') { try { return impact.trigger({ intensity }); } catch (e) { /* 降级 */ } }
      if (impact && typeof impact.handle === 'function') { try { return impact.handle([{ intensity }]); } catch (e) { /* 降级 */ } }
      if (camera && typeof camera.impact === 'function') { try { return camera.impact({ intensity }); } catch (e) { /* 降级 */ } }
      return false;
    },
    /** 行人开关（契约 §8 pedestrians.setSpawnEnabled） */
    setSpawn(enabled) {
      const ped = parts.pedestrians;
      if (ped && typeof ped.setSpawnEnabled === 'function') { try { ped.setSpawnEnabled(!!enabled); return true; } catch (e) { return false; } }
      return false;
    },
    hideUI() { if (typeof hooks.hideUI === 'function') { try { hooks.hideUI(); return true; } catch (e) { return false; } } return false; },
    showUI() { if (typeof hooks.showUI === 'function') { try { hooks.showUI(); return true; } catch (e) { return false; } } return false; },
    skipFade() {
      if (post && typeof post === 'object') { try { post.fade = 1; return true; } catch (e) { return false; } }
      return false;
    },
    setQuality(v) {
      if (typeof hooks.setQuality === 'function') { try { hooks.setQuality(v); return true; } catch (e) { return false; } }
      const q = parts.quality;
      if (!q) return false;
      try {
        if (typeof q.setQuality === 'function') { q.setQuality(v); return true; }
        if (v === 'auto') q.auto = true;
        else { q.auto = false; if (Number.isFinite(Number(v))) { if (typeof q.setTier === 'function') q.setTier(Number(v)); else q.tier = Number(v); } }
        return true;
      } catch (e) { return false; }
    },
    getPerf() { return typeof hooks.getPerf === 'function' ? hooks.getPerf() : null; },
    resetPerf() { if (typeof hooks.resetPerf === 'function') hooks.resetPerf(); },

    // ---------- 第二轮新增：质量感/碰撞事件调试面（只读，不产生第二真相源） ----------
    /** 玩家手感快照（yawVel/dip/roll/stepStrikes/bumpCounts…；?camcurves=0 旧手感时同样可读） */
    get feel() {
      if (typeof hooks.getFeel === 'function') { try { return hooks.getFeel(); } catch (e) { /* 降级 */ } }
      return player && typeof player.snapshotFeel === 'function' ? player.snapshotFeel() : null;
    },
    /** App 侧最近碰撞事件环形日志（kind/intensity/normal/t；最多 32 条） */
    get bumpLog() { return typeof hooks.getBumps === 'function' ? hooks.getBumps() : []; },
    /** 最近 n 条碰撞事件（拷贝，避免调用方改内部环形） */
    recentBumps(n = 8) {
      const log = typeof hooks.getBumps === 'function' ? hooks.getBumps() : [];
      return log.slice(Math.max(0, log.length - Math.max(1, n | 0)));
    },
    /** 清空碰撞日志（测试隔离用） */
    clearBumps() {
      const log = typeof hooks.getBumps === 'function' ? hooks.getBumps() : null;
      if (log && typeof log.splice === 'function') { log.splice(0, log.length); return true; }
      return false;
    },
    /** 手动触发一条 bump（调试镜头/手机反馈；与真实碰撞同一分发路径） */
    forceBump(kind = 'wall', intensity = 0.6, nx = -1, nz = 0) {
      if (typeof hooks.forceBump === 'function') { try { hooks.forceBump(kind, intensity, nx, nz); return true; } catch (e) { return false; } }
      return false;
    },

    // ---------- 旧调试入口（保留兼容；新测试用 seek/teleport） ----------
    setSun(t) {
      if (!env || typeof env.setT !== 'function') return false;
      try { env.setT(t); if (parts.sky && typeof parts.sky.update === 'function') parts.sky.update(env.state, 0, true); return true; } catch (e) { return false; }
    },
    lookAt(x, y, z) {
      if (!player) return false;
      try {
        const dx = x - player.pos.x;
        const dy = y - (player.feet + (player.eyeHeight || 1.62));
        const dz = z - player.pos.z;
        const yaw = Math.atan2(-dx, -dz);
        const pitch = Math.atan2(dy, Math.hypot(dx, dz));
        player.setPose(player.pos.x, player.feet, player.pos.z, yaw, pitch);
        return true;
      } catch (e) { return false; }
    },
    freezeHandheld(b) { if (player) player.frozenHandheld = !!b; return true; },
    setViewMode(m) { if (post && post.finalMat && post.finalMat.uniforms && post.finalMat.uniforms.uViewMode) { post.finalMat.uniforms.uViewMode.value = m; return true; } return false; },
    setFogEnabled(b) { if (post) { post.fogEnabled = !!b; return true; } return false; },
    async waitChunks(maxFrames = 400) {
      let n = 0;
      while (world && (world.pending() > 0 || world.numChunks() < 100) && n < maxFrames) { await new Promise((r) => raf(r)); n++; }
      return { frames: n, chunks: world ? world.numChunks() : 0, pending: world ? world.pending() : 0 };
    },

    /** 可序列化快照（测试断言/证据用） */
    snapshot() {
      return {
        app: typeof hooks.getAppSnapshot === 'function' ? hooks.getAppSnapshot() : null,
        clock: clock ? { t: clock.t, battery: clock.battery, sunT: clock.sunT, clockText: clock.clockText, drained: clock.drained, paused: clock.paused, started: clock.started } : null,
        director: director && typeof director.snapshot === 'function' ? director.snapshot() : null,
        control: control && typeof control.snapshot === 'function' ? control.snapshot() : null,
        orb: orb && typeof orb.snapshot === 'function' ? orb.snapshot() : null,
        guidance: parts.guidance && typeof parts.guidance.snapshot === 'function' ? parts.guidance.snapshot() : null,
        pedestrians: parts.pedestrians && typeof parts.pedestrians.snapshot === 'function' ? parts.pedestrians.snapshot() : null,
        trip: trip && typeof trip.snapshot === 'function' ? trip.snapshot() : null,
        camera: camera && typeof camera.snapshot === 'function' ? camera.snapshot() : null,
        quality: parts.quality && typeof parts.quality.snapshot === 'function' ? parts.quality.snapshot() : null,
        phone: parts.phone && typeof parts.phone.snapshot === 'function' ? parts.phone.snapshot() : null,
        narrative: { state: narrativeStateOf({ director, trip }), beat: director ? director.beatIndex : -1 },
        feel: api.feel,
        bumps: api.recentBumps(8),
        frames: api.frames,
        pageErrors: api.pageErrors.length,
        contextLost: api.contextLost,
      };
    },
  };

  const narrativeAlias = api.narrative; // 便于混淆检查：getter 每次返回同一实例
  const storyAlias = api.story;
  const beaconAlias = api.beacon;
  void narrativeAlias; void storyAlias; void beaconAlias;
  return api;
}

function raf(cb) {
  if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(cb);
  return setTimeout(() => cb(nowMs()), 16);
}
function nowMs() {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
}
