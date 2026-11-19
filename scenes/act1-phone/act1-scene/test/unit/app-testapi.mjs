// 单元测试：app/testapi.js（window.__TEST 兼容别名映射 —— 只转发，不产生第二真相源）
import { test, check, eq, near, report, ok } from './_lib.mjs';
import {
  NARRATIVE_STATE, batteryToT, isCutsceneActive, narrativeStateOf,
  createStoryAlias, createNarrativeAlias, createBeaconAlias, createSeek, createTestApi,
} from '../../src/app/testapi.js';
import { CFG } from '../../src/config.js';

class FakeClock {
  constructor() { this.t = 0; this.started = false; this.paused = false; this.seekCalls = []; }
  seek(t) { this.t = Math.max(0, Math.min(120, Number(t) || 0)); this.started = true; this.paused = false; this.seekCalls.push(this.t); return this.t; }
  get battery() { return 21 - 20 * Math.min(1, this.t / 120); }
  get drained() { return this.t >= 120; }
  get progress() { return Math.min(1, this.t / 120); }
  get clockText() { return '18:30'; }
  get sunT() { return 0.3; }
  get finished() { return this.t >= 120; }
  pause() { this.paused = true; }
  resume() { this.paused = false; }
}

class FakeTrip {
  constructor() { this.active = false; this.begins = []; }
  begin(opts) { this.begins.push(opts || {}); this.active = true; return true; }
  snapshot() { return { active: this.active }; }
}

class FakeDirector {
  constructor(clock) {
    this.clock = clock; this.phase = 'run'; this.drained = false; this.beatIndex = -1;
    this.started = false; this.seekCalls = []; this.beginCalls = 0;
  }
  begin() { this.beginCalls++; this.started = true; }
  seek(t) { this.seekCalls.push(t); this.clock.seek(t); this.drained = this.clock.drained; return t; }
  update() {}
  setPaused() {}
  snapshot() { return { phase: this.phase, t: this.clock.t, drained: this.drained, beatIndex: this.beatIndex }; }
}

class FakeOrb {
  constructor() {
    this.pos = { x: 1, y: 2, z: 3 };
    this.path = [{ x: 1, y: 2, z: 3 }, { x: 4, y: 2, z: 6 }];
    this.state = 'IDLE_WAIT';
    this.reseated = null;
    this.hidden = 0;
  }
  reseatTo(p) { this.reseated = p; return true; }
  hide() { this.hidden++; }
}

function makeParts() {
  const clock = new FakeClock();
  const director = new FakeDirector(clock);
  const trip = new FakeTrip();
  const orb = new FakeOrb();
  const control = { seekCalls: [], seek(t) { this.seekCalls.push(t); } };
  return { clock, director, trip, orb, control };
}

test('CFG 契约常量（fullflow 写死）：chunk=24 / floorH=4.2', () => {
  eq(CFG.chunk, 24);
  eq(CFG.floorH, 4.2);
});

test('batteryToT：21%→0s，1%→120s，越界钳住', () => {
  near(batteryToT(21), 0, 1e-9);
  near(batteryToT(11), 60, 1e-9);
  near(batteryToT(1), 120, 1e-9, 'story.battery=1 → seek(120)');
  near(batteryToT(0), 120, 1e-9, '低于 1% 钳到 120');
  near(batteryToT(99), 0, 1e-9, '高于 21% 钳到 0');
  near(batteryToT(NaN), 0, 1e-9, 'NaN 安全');
});

test('isCutsceneActive：三段过场 ±2.5s 窗口', () => {
  eq(isCutsceneActive(9.9), false);
  eq(isCutsceneActive(10), true);
  eq(isCutsceneActive(12.4), true);
  eq(isCutsceneActive(12.6), false);
  eq(isCutsceneActive(45), true);
  eq(isCutsceneActive(85), true);
  eq(isCutsceneActive(120), false);
  eq(isCutsceneActive(NaN), false);
});

test('narrative.state 映射 0/1/2/3', () => {
  const { clock, director, trip } = makeParts();
  eq(narrativeStateOf({ director, trip }), 0, '开场 SEARCH=0');
  clock.t = 10.5;
  eq(narrativeStateOf({ director, trip }), 1, '过场窗口内 CUTSCENE=1');
  clock.t = 20;
  eq(narrativeStateOf({ director, trip }), 0, '过场后回 SEARCH');
  director.drained = true;
  eq(narrativeStateOf({ director, trip }), 2, 'drained 未摔 FINAL=2');
  trip.active = true;
  eq(narrativeStateOf({ director, trip }), 3, 'trip.active TRIP=3');
  trip.active = false;
  director.phase = 'trip';
  eq(narrativeStateOf({ director, trip }), 3, 'director.phase=trip 也是 3');
  eq(narrativeStateOf({ director: null, trip: null }), 0, '无模块时安全降级');
});

test('story 兼容壳：读取 clock 视图，battery setter = director.seek', () => {
  const { clock, director } = makeParts();
  const story = createStoryAlias({ clock, director });
  eq(story.started, false);
  clock.seek(30);
  eq(story.started, true);
  near(story.battery, 16, 1e-9);
  eq(story.elapsed, 30);
  eq(story.dead, false);
  eq(story.clock, '18:30');
  near(story.storyTime, 0.25, 1e-9, 'storyTime = 0..1 进度（旧模块兼容）');
  story.battery = 1;
  eq(director.seekCalls.length, 1, '通过 director.seek 跳转一次');
  near(director.seekCalls[0], 120, 1e-9, 'story.battery=1 → seek(120)');
  near(story.battery, 1, 1e-9);
  eq(story.dead, true, '120s 后 dead');
});

test('story 兼容壳：director 缺失时退化为 clock.seek', () => {
  const clock = new FakeClock();
  const story = createStoryAlias({ clock, director: null });
  story.battery = 11;
  near(clock.seekCalls[0], 60, 1e-9);
});

test('narrative 兼容壳：beat/currentBeat/targetPos/triggerTrip/maybeStart', () => {
  const { clock, director, trip, orb } = makeParts();
  const n = createNarrativeAlias({ director, trip, orb, clock });
  eq(n.beat, -1);
  director.beatIndex = 1;
  eq(n.beat, 1);
  eq(n.currentBeat, 1);
  eq(n.targetPos, orb.pos, 'targetPos = 光球位置');
  eq(n.state, 0);
  const ok = n.triggerTrip('fullflow-fallback');
  eq(ok, true, 'triggerTrip 后 trip.active');
  eq(trip.begins.length, 1);
  eq(n.state, 3);
  n.maybeStart();
  eq(director.beginCalls, 1);
  n.maybeStart();
  eq(director.beginCalls, 1, 'maybeStart 幂等');
});

test('narrative.state：WALK 变体数过场用的 state===1 窗口', () => {
  const { clock, director, trip } = makeParts();
  const n = createNarrativeAlias({ director, trip, orb: null, clock });
  clock.t = 45.1;
  eq(n.state, 1, '第二段过场窗口');
  clock.t = 46;
  eq(n.state, 1, '窗口内仍为 CUTSCENE');
  clock.t = 48;
  eq(n.state, 0, '过窗口后回 SEARCH');
});

test('beacon 兼容壳：pos/walkPath/_route.points/st/reseatTo/hide', () => {
  const orb = new FakeOrb();
  const b = createBeaconAlias(orb);
  eq(b.pos, orb.pos);
  eq(b.walkPath.length, 2, 'walkPath 从 orb.path 转发');
  eq(b._route.points.length, 2, '_route.points 转发');
  eq(b.st.state, 'IDLE_WAIT');
  const player = { pos: { x: 0, y: 0, z: 0 } };
  eq(b.reseatTo(player), true);
  eq(orb.reseated, player);
  b.hide();
  eq(orb.hidden, 1);
  const empty = createBeaconAlias(null);
  eq(empty.walkPath.length, 0, 'orb 缺失时安全降级');
  eq(JSON.stringify(empty.pos).includes('0'), true);
});

test('createSeek：clock/director/control 三处确定性重建', () => {
  const parts = makeParts();
  const seek = createSeek(parts);
  const t = seek(75);
  eq(t, 75);
  eq(parts.clock.seekCalls.length, 2, 'clock.seek 直接一次 + director.seek 内部一次（幂等）');
  eq(parts.clock.t, 75);
  eq(parts.director.seekCalls.length, 1);
  eq(parts.control.seekCalls.length, 1);
  eq(parts.control.seekCalls[0], 75);
  const seekBad = createSeek({ clock: null, director: null, control: null });
  eq(seekBad(NaN), 0, '坏输入安全');
});

test('createTestApi：完整 API 面 + 别名只读转发', () => {
  const parts = makeParts();
  parts.env = { elevation: 3, state: {} };
  parts.player = { pos: { x: 0, y: 0, z: 0 }, feet: 0, yaw: 0, pitch: 0, eyeHeight: 1.62, setPose() { this.pos = { x: 0, y: 0, z: 0 }; } };
  parts.input = { keys: new Set(), keysEnabled: false, enabled: false, locked: false };
  parts.ui = { started: false };
  const api = createTestApi({ parts, hooks: { getFrames: () => 42, getPageErrors: () => [], getContextLost: () => 0 } });

  // 新架构面
  eq(api.clock, parts.clock);
  eq(api.director, parts.director);
  eq(api.phoneControl, parts.control);
  eq(api.trip, parts.trip);
  eq(api.orb, parts.orb);
  eq(api.env, parts.env);

  // 兼容面
  eq(typeof api.story.battery, 'number');
  eq(api.story.started, false);
  eq(api.narrative.beat, -1);
  eq(api.world, null, '未提供的模块降级为 null（防御读，不伪造实例）');
  eq(api.input, parts.input);
  eq(api.frames, 42);
  eq(typeof api.pageErrors.length, 'number');

  // 调试入口
  eq(typeof api.seek, 'function');
  eq(typeof api.waitFrames, 'function');
  eq(typeof api.waitFor, 'function');
  eq(typeof api.setPose, 'function');
  eq(typeof api.teleport, 'function');
  eq(typeof api.gotoType, 'function');
  eq(typeof api.forceImpact, 'function');
  eq(typeof api.setSpawn, 'function');
  eq(typeof api.hideUI, 'function');
  eq(typeof api.showUI, 'function');
  eq(typeof api.skipFade, 'function');
  eq(typeof api.getPerf, 'function');
  eq(typeof api.setQuality, 'function');
  eq(typeof api.snapshot, 'function');
  eq(api.ready, true);

  // snap 可序列化
  const snap = api.snapshot();
  eq(typeof JSON.stringify(snap), 'string');
  eq(snap.narrative.state, 0);
  eq(snap.clock.t, 0);
});

test('createTestApi：story.battery=1 走 director.seek(120)', () => {
  const parts = makeParts();
  const api = createTestApi({ parts });
  api.story.battery = 1;
  near(parts.director.seekCalls[parts.director.seekCalls.length - 1], 120, 1e-9);
  eq(api.narrative.state, 2, 'drained → FINAL=2（fullflow 断言）');
});

test('createTestApi：forceImpact 单一路径（impact > camera）', () => {
  let impactCalls = 0, cameraCalls = 0;
  const parts = makeParts();
  parts.impact = { trigger() { impactCalls++; } };
  parts.camera = { impact() { cameraCalls++; } };
  const api = createTestApi({ parts });
  api.forceImpact();
  eq(impactCalls, 1, 'impact 编排优先');
  eq(cameraCalls, 0, '不双触发');
  parts.impact = null;
  api.forceImpact();
  eq(cameraCalls, 1, 'impact 缺失时降级到镜头包络');
});

test('createTestApi：setSpawn 转发 pedestrians.setSpawnEnabled', () => {
  const parts = makeParts();
  let on = null;
  parts.pedestrians = { setSpawnEnabled(v) { on = v; } };
  const api = createTestApi({ parts });
  eq(api.setSpawn(false), true);
  eq(on, false);
  eq(api.setSpawn(true), true);
  eq(on, true);
});

report();
