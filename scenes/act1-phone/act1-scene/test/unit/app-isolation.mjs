// 单元测试：app/app.js（唯一组合根 / 帧序 / 异常隔离 / 生命周期事件 / DOM 契约）
//
// 用 fake window/document/parts 驱动真实 App：不需要浏览器、不 new 渲染器。
import { test, testAsync, check, eq, report, ok } from './_lib.mjs';
import { App } from '../../src/app/app.js';
import { PHASE } from '../../src/app/lifecycle.js';

// ---------------------------------------------------------------- fakes
function makeClassList(el) {
  const set = new Set();
  return {
    add(...c) { for (const x of c) set.add(x); },
    remove(...c) { for (const x of c) set.delete(x); },
    toggle(c, force) {
      const want = force === undefined ? !set.has(c) : !!force;
      if (want) set.add(c); else set.delete(c);
      return want;
    },
    contains(c) { return set.has(c); },
    get value() { return Array.from(set); },
  };
}

function makeEl(id) {
  return {
    id,
    style: {},
    classList: null,
    _listeners: {},
    addEventListener(t, fn) { (this._listeners[t] || (this._listeners[t] = [])).push(fn); },
    removeEventListener() {},
    dispatch(t, ev) { for (const fn of this._listeners[t] || []) fn(ev); },
    removeAttribute() {},
    getAttribute() { return null; },
  };
}

function makeDoc() {
  const els = {};
  for (const id of ['view', 'phone', 'boot', 'start', 'enterBtn', 'debug']) {
    els[id] = makeEl(id);
    els[id].classList = makeClassList(els[id]);
  }
  const listeners = {};
  const doc = {
    hidden: false,
    pointerLockElement: null,
    body: makeEl('body'),
    getElementById: (id) => els[id] || null,
    addEventListener: (t, fn) => { (listeners[t] || (listeners[t] = [])).push(fn); },
    removeEventListener: () => {},
    dispatch: (t, ev) => { for (const fn of listeners[t] || []) fn(ev); },
  };
  doc.body.classList = makeClassList(doc.body);
  doc.els = els;
  return doc;
}

function makeWin() {
  const rafCbs = [];
  const listeners = {};
  const win = {
    rafCbs,
    listeners,
    parent: null,
    innerWidth: 1280,
    innerHeight: 720,
    requestAnimationFrame(cb) { rafCbs.push(cb); return rafCbs.length; },
    cancelAnimationFrame() {},
    addEventListener(t, fn) { (listeners[t] || (listeners[t] = [])).push(fn); },
    removeEventListener() {},
    dispatch(t, ev) { for (const fn of listeners[t] || []) fn(ev); },
  };
  return win;
}

function makeCanvas() {
  return { addEventListener() {}, removeEventListener() {}, requestPointerLock() { return { catch() {} }; } };
}

function makeParts(order, opts = {}) {
  const rec = (name) => (...a) => { order.push(name); };
  const clock = {
    t: 0, started: false, paused: false, seekCalls: [],
    update: rec('clock.update'),
    start() { this.started = true; this.paused = false; order.push('clock.start'); },
    seek(t) { this.seekCalls.push(t); this.t = t; this.started = true; this.paused = false; },
    pause() { this.paused = true; },
    resume() { this.paused = false; },
    get battery() { return 21; }, get drained() { return false; }, get progress() { return 0; },
    get clockText() { return '18:30'; }, get sunT() { return 0.3; }, get finished() { return false; },
  };
  const controls = {
    preUpdate: () => { order.push('control.preUpdate'); return { x: 0.5, y: 0.5 }; },
    postUpdate: rec('control.postUpdate'),
    seek: rec('control.seek'),
  };
  const player = {
    pos: { x: 0, y: 4.2, z: 0 }, feet: 4.2, yaw: 0, pitch: 0, targetPitch: 0, eyeHeight: 1.62,
    update: rec('player.update'), setPose: rec('player.setPose'),
  };
  if (opts.playerThrows) player.update = () => { order.push('player.update'); throw new Error('player boom'); };
  const world = {
    chunks: new Map(),
    pending: () => 0,
    numChunks: () => 0,
    update: rec('world.update'),
    collidersNear: () => [],
  };
  if (opts.worldThrows) world.update = () => { order.push('world.update'); throw new Error('world boom'); };
  const trip = { active: false, update: rec('trip.update'), begin() { this.active = true; }, reset: rec('trip.reset') };
  const director = {
    clock, phase: 'run', drained: false, beatIndex: -1, started: false,
    update: rec('director.update'),
    begin: rec('director.begin'),
    seek(t) { this.seekCalls = this.seekCalls || []; this.seekCalls.push(t); clock.seek(t); },
    setPaused: rec('director.setPaused'),
    snapshot: () => ({ phase: 'run' }),
  };
  const engine = {
    camera: { position: { set() {} }, rotation: { set() {}, x: 0, y: 0, z: 0 } },
    scene: { background: null },
    renderer: { render: rec('renderer.render') },
    internalWidth: 1280, internalHeight: 720,
    syncEnvLighting: rec('engine.syncEnvLighting'),
    updateWindowLights: rec('engine.updateWindowLights'),
    updateLampPool: rec('engine.updateLampPool'),
    resize: rec('engine.resize'),
  };
  const post = {
    fade: 0,
    stats: { calls: 3, triangles: 100 },
    render: rec('post.render'),
    resize: rec('post.resize'),
  };
  const pedestrians = { update: rec('pedestrians.update'), setSpawnEnabled: (v) => { pedestrians.on = v; } };
  if (opts.pedestriansThrow) pedestrians.update = () => { order.push('pedestrians.update'); throw new Error('ped boom'); };
  const parts = {
    clock, director, control: controls, player, world, trip, engine, post, pedestrians,
    env: { elevation: 5, state: {} },
    orb: { pos: { x: 0, y: 0, z: -5 }, path: [], update: rec('orb.update'), hide: rec('orb.hide'), reseatTo: rec('orb.reseatTo') },
    guidance: { update: rec('guidance.update') },
    camera: { update: rec('camera.update'), setTripActive: rec('camera.setTripActive'), reset: rec('camera.reset'), impact: rec('camera.impact') },
    subtitles: { update: rec('subtitles.update') },
    audio: { update: rec('audio.update'), unlock: rec('audio.unlock'), setMuted: rec('audio.setMuted') },
    quality: { update: rec('quality.update'), snapshot: () => ({ tier: 2 }) },
    ledClock: { update: rec('ledClock.update') },
    input: {
      keys: new Set(), enabled: false, keysEnabled: false, locked: false,
      consumeMouse: () => ({ x: 0, y: 0 }),
      lock: rec('input.lock'),
    },
    phone: { device: null, screen: null },
    ui: {
      started: false, onStart: null,
      hideBoot: rec('ui.hideBoot'), showStartOverlay: rec('ui.showStartOverlay'),
      setLocked: rec('ui.setLocked'),
    },
    sky: { update: rec('sky.update'), rt: { texture: 'sky' } },
    dust: { update: rec('dust.update'), setViewportHeight: rec('dust.setViewportHeight') },
    messages: { seek: rec('messages.seek') },
    missing: [],
    params: new URLSearchParams(''),
  };
  return parts;
}

function makeApp(parts, opts = {}) {
  const win = opts.win || makeWin();
  const doc = opts.doc || makeDoc();
  const canvas = opts.canvas || makeCanvas();
  const app = new App({
    canvas,
    params: new URLSearchParams(opts.search || ''),
    partsFactory: () => parts,
    win,
    doc,
  });
  return { app, win, doc, canvas };
}

/** 驱动一帧（消费 App 自己排的 rAF 回调） */
function step(win, t) {
  const cb = win.rafCbs.shift();
  if (!cb) return false;
  cb(t);
  return true;
}

test('构造：不 start 不装配、不挂 __TEST', () => {
  const parts = makeParts([]);
  const { app, win } = makeApp(parts);
  eq(app.parts, null);
  eq(win.__TEST, undefined);
  eq(app.started, false);
  eq(app.lifecycle.phase, PHASE.BOOT);
});

test('start：装配 + __TEST/__READY + 唯一 rAF + message 监听', () => {
  const order = [];
  const parts = makeParts(order);
  const { app, win } = makeApp(parts);
  app.start();
  eq(app.started, true);
  ok(!!win.__TEST, 'window.__TEST 已挂');
  eq(win.__READY, true, 'window.__READY 保留');
  eq(win.rafCbs.length, 1, '只有一条 rAF 链');
  ok(Array.isArray(win.listeners.message) && win.listeners.message.length === 1, '挂了 message 监听');
  ok(!!app.port, '上行端口存在');
  eq(app.port.embedded, false, 'standalone（无 parent）');
  app.start();
  eq(win.rafCbs.length, 1, 'start 幂等（不重复开链）');
});

test('tick 顺序严格按契约 §2（且异常不中断后续步骤）', () => {
  const order = [];
  const parts = makeParts(order);
  const { app, win } = makeApp(parts);
  app.start();
  step(win, 1000);
  const expected = [
    'clock.update',
    'control.preUpdate',
    'player.update',
    'control.postUpdate',
    'world.update',
    'director.update',
    'orb.update',
    'guidance.update',
    'pedestrians.update',
    'camera.setTripActive',
    'camera.update',
    'trip.update',
    'subtitles.update',
    'audio.update',
    'ledClock.update',
    'engine.syncEnvLighting',
    'engine.updateWindowLights',
    'engine.updateLampPool',
    'sky.update',
    'dust.update',
    'post.render',
    'quality.update',
  ];
  eq(order.join(','), expected.join(','), '帧序与契约一致（导播在 world 之后、光球/引导/行人之后相机）');
  eq(app.frames, 1);
  eq(win.rafCbs.length, 1, '每帧都续排 rAF');
});

test('异常隔离：子系统抛错被计数且不中断 rAF / 其它步骤', () => {
  const order = [];
  const parts = makeParts(order, { playerThrows: true, worldThrows: true, pedestriansThrow: true });
  const { app, win } = makeApp(parts, { search: '?debug=1' });
  app.start();
  step(win, 1000);
  step(win, 1016);
  eq(app.errorCount, 6, '3 个坏模块 × 2 帧 = 6 次记录');
  eq(app.errors['player.update'], 2);
  eq(app.errors['world.update'], 2);
  eq(app.errors['pedestrians.update'], 2);
  ok(order.includes('post.render'), '渲染步骤仍执行');
  ok(order.includes('quality.update'), '质量步骤仍执行');
  eq(app.pageErrors.length, 0, '被隔离的异常不计入 pageErrors（门禁只认未捕获错误）');
  eq(win.rafCbs.length, 1, 'rAF 未中断');
  eq(app.frames, 2);
});

testAsync('boot 看门狗：加载完成 → #boot 淡出 + #start.show + lifecycle.ready', async () => {
  const order = [];
  const parts = makeParts(order);
  parts.ui = null; // 走 App 的 DOM 兜底路径，验证 #boot/#start 契约
  const { app, win, doc } = makeApp(parts);
  app.start();
  eq(app.booted, false);
  let pending = 8;
  parts.world.pending = () => pending;
  for (let frame = 0; frame < 6; frame++) step(win, 1000 + frame * 16);
  eq(app.booted, false, '首批场景尚在生成时不开放输入');
  pending = 0;
  step(win, 1100);
  eq(app.booted, true, '首批场景生成完才进入待机');
  eq(doc.els.boot.classList.contains('gone'), true, '#boot 加 .gone');
  eq(app.lifecycle.phase, PHASE.STANDBY, '就绪后停在待机（等进入）');
  await new Promise((r) => setTimeout(r, 400));
  eq(doc.els.start.classList.contains('show'), true, '#start.show（外壳探针硬判据）');
  // 1500ms 后 #boot display:none（探针第二判据）
  await new Promise((r) => setTimeout(r, 1200));
  eq(doc.els.boot.style.display, 'none', '#boot 最终 display:none');
});

test('preload：reset 到第 0 帧待机（clock.seek(0)+pause，不 begin）', () => {
  const order = [];
  const parts = makeParts(order);
  const { app, win } = makeApp(parts);
  app.start();
  step(win, 1000);
  const did = app.onPreload('shell');
  eq(did, true);
  eq(parts.clock.seekCalls[0], 0, 'clock.seek(0)');
  eq(parts.clock.paused, true, '时钟冻结');
  ok(order.includes('player.setPose'), '姿态复位到出生点');
  eq(parts.director.started, false, '不 begin 演出');
  eq(app.lifecycle.phase, PHASE.STANDBY);
});

test('activate：首次开播（begin 一次），重入不重置', () => {
  const order = [];
  const parts = makeParts(order);
  const { app, win } = makeApp(parts);
  app.start();
  step(win, 1000);
  eq(app.onActivate('shell'), true);
  eq(app.lifecycle.phase, PHASE.PLAYING);
  eq(parts.director.beginCalls === undefined, true);
  eq(order.filter((x) => x === 'director.begin').length, 1, 'director.begin 一次');
  eq(order.filter((x) => x === 'audio.unlock').length, 1, '音频 unlock 一次');
  eq(parts.input.enabled, true);
  eq(parts.input.keysEnabled, true);
  eq(parts.ui.started, true);
  app.onActivate('shell');
  eq(order.filter((x) => x === 'director.begin').length, 1, '重入不重置');
  app.onPause('shell');
  eq(app.lifecycle.phase, PHASE.PAUSED);
  app.onActivate('shell');
  eq(app.lifecycle.phase, PHASE.PLAYING, '暂停后 activate = 恢复');
  eq(order.filter((x) => x === 'director.begin').length, 1, '恢复不重开');
});

test('pause：暂停帧不推进逻辑，但仍渲染（不销毁 WebGL）', () => {
  const order = [];
  const parts = makeParts(order);
  const { app, win } = makeApp(parts);
  app.start();
  step(win, 1000);
  app.onActivate('shell');
  app.onPause('shell');
  order.length = 0;
  step(win, 1016);
  eq(order.includes('post.render'), true, '暂停时仍渲染');
  eq(order.includes('player.update'), false, '暂停时不推进玩家');
  eq(order.includes('director.update'), false, '暂停时不推进剧情');
  eq(order.includes('world.update'), false, '暂停时不流式加载');
  eq(app.frames, 2, '帧计数仍在走（rAF 看门狗）');
});

test('resize：engine/post/device 尺寸同步', () => {
  const order = [];
  const parts = makeParts(order);
  const { app, win } = makeApp(parts);
  app.start();
  step(win, 1000);
  app.resize();
  ok(order.includes('engine.resize'), 'engine.resize');
  ok(order.includes('post.resize'), 'post.resize');
  // window resize 事件也触发
  order.length = 0;
  win.dispatch('resize', {});
  ok(order.includes('engine.resize'), 'window resize → resize()');
});

test('页面隐藏：暂停时钟；恢复且未暂停时继续', () => {
  const order = [];
  const parts = makeParts(order);
  const { app, win, doc } = makeApp(parts);
  app.start();
  step(win, 1000);
  app.onActivate('shell');
  doc.hidden = true;
  doc.dispatch('visibilitychange', {});
  eq(app._hidden, true);
  eq(parts.clock.paused, true, '隐藏时时钟暂停（真实暂停，不是丢弃大 dt）');
  order.length = 0;
  step(win, 1016);
  eq(order.includes('director.update'), false, '隐藏帧不推进剧情');
  eq(order.includes('post.render'), false, '隐藏帧不提交 GPU 工作');
  doc.hidden = false;
  doc.dispatch('visibilitychange', {});
  eq(app._hidden, false);
  eq(parts.clock.paused, false, '恢复可见后时钟继续');
  step(win, 1032);
  eq(order.includes('post.render'), true, '恢复可见后继续绘制');
});

test('__TEST 兼容别名挂在 fake parts 上（narrative/story/beacon/seek）', () => {
  const order = [];
  const parts = makeParts(order);
  const { app } = makeApp(parts);
  app.start();
  const T = app.testApi();
  eq(T.clock, parts.clock);
  eq(T.director, parts.director);
  eq(T.narrative.state, 0);
  eq(T.story.started, false);
  eq(Array.isArray(T.beacon.walkPath), true);
  eq(typeof T.seek, 'function');
  T.seek(30);
  eq(parts.clock.t, 30);
  T.story.battery = 1;
  eq(parts.director.seekCalls[parts.director.seekCalls.length - 1], 120);
  eq(JSON.stringify(T.snapshot()).length > 0, true);
});

test('snapshot 可序列化且包含装配缺口/错误计数', () => {
  const order = [];
  const parts = makeParts(order, { playerThrows: true });
  const { app, win } = makeApp(parts);
  app.start();
  step(win, 1000);
  const s = app.snapshot();
  eq(typeof JSON.stringify(s), 'string');
  eq(s.errorCount, 1);
  eq(s.errors['player.update'], 1);
  eq(s.phase, PHASE.BOOT, '1 帧后仍在 BOOT（boot 看门狗未到）');
  ok(Array.isArray(s.pendingModules) && s.pendingModules.length === 0, '待落地模块清单为空（M1：全模块已落地）');
  eq(s.assembly.complete, true, 'assemblyStatus.complete===true');
  ok(s.assembly && s.assembly.missing.length === 0, 'fake parts 无 missing');
});

test('onMute / onSeek 幂等转发', () => {
  const order = [];
  const parts = makeParts(order);
  const { app } = makeApp(parts);
  app.start();
  eq(app.onMute({ muted: true }), true);
  ok(order.includes('audio.setMuted'), 'mute 转发音频');
  eq(app.onSeek({ t: 60 }), 60);
  eq(parts.clock.t, 60);
});

test('dispose：停 rAF、解绑监听、不再 tick', () => {
  const order = [];
  const parts = makeParts(order);
  const { app, win } = makeApp(parts);
  app.start();
  step(win, 1000);
  app.dispose();
  eq(app.disposed, true);
  const before = app.frames;
  app.tick(2000);
  eq(app.frames, before, 'dispose 后 tick 无效');
  const n = win.rafCbs.length;
  if (n) step(win, 2016);
  eq(win.rafCbs.length, 0, 'dispose 后不再续排 rAF');
  eq(app.frames, before, '已排的回调被 disposed 拦下');
});

report();
