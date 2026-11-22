// 单元测试：终局希区柯克变焦 + 冲击帧硬切黑（src/actors/trip.js）
//
// 第二轮（用户优化 8）覆盖：
//   1) 新时间轴口径：总 3.2–4.0s / 下降更久（fall>2s）/ 落差≥12m / 冲击帧时刻切黑
//   2) 失衡顿挫（U16）→ 加速直坠 → dolly zoom（FOV 与下落/前冲反向，单调加速）
//   3) 冲击帧：post.setFinale({p:1,black:1}) 当帧全黑 + 手机同一帧 hardCut（幂等）
//   4) **不淡出手机**：坠落全程 setScreenFade 恒 0 / setSelfEmission 恒 1，硬切前无任何 fade
//   5) 黑场保持到外壳 transition：payload 1800ms/1200ms/act2 冻结、只发一次
//   6) 兜底：时间轴超时/异常 → 冻结姿态 + 硬切黑 + 强制交接（不软锁）
//   7) reset：相机 fov / post finale / 手机可见性全部复原，可重跑
//   8) 确定性：同时间序列两次运行姿态（含 fov）逐帧一致
//   9) 路径：stair / shaft / flat 三模式；world 扫描；?trip= 调试变体兼容
//  10) 结构断言：无 screenLead/emitLead 淡出；trip 不写 post.fade（outro 唯一写者）
//
//   node test/unit/trip-timeline.mjs
import fs from 'node:fs';
import { test, check, eq, near, between, ok, noThrow, report } from './_lib.mjs';
import { Trip, TripDirector, TRIP_PRESETS, FALLBACK_SEC, BLACK_HOLD_SEC } from '../../src/actors/trip.js';
import {
  Outro, TRANSITION, buildTransitionMessage, isEmbedded, applyPhoneFinale,
} from '../../src/phone/outro.js';

// ---------------- 全局替身（embedded 默认；standalone 测试里再改）
const calls = [];
const embeddedWindow = {
  parent: { postMessage: (msg, origin) => calls.push({ msg, origin }) },
  dispatchEvent: () => {},
};
globalThis.window = embeddedWindow;

// ---------------- fakes
function makeCamera(x, y, z) {
  return {
    position: { x, y, z, set(a, b, c) { this.x = a; this.y = b; this.z = c; } },
    rotation: {
      x: 0, y: Math.PI, z: 0, order: 'XYZ',
      set(a, b, c) { this.x = a; this.y = b; this.z = c; },
    },
    fov: 58,
    projCalls: 0,
    updateProjectionMatrix() { this.projCalls++; },
  };
}

function makePlayer(cam) {
  const feet = cam.position.y - 1.62;
  return {
    pos: { x: cam.position.x, y: feet, z: cam.position.z },
    feet,
    viewFeet: feet,
    yaw: Math.PI,
    pitch: -0.2,
    targetYaw: Math.PI,
    targetPitch: -0.2,
    vy: 0,
    vel: { x: 0, y: 0, z: 0, set(a, b, c) { this.x = a; this.y = b; this.z = c; } },
    lookOverride: null,
  };
}

// 后期替身：实现 render-visual 冻结的 setFinale/resetFinale 契约 + 记录调用序列
function makePost() {
  const rec = { finale: [] };
  return {
    rec,
    fade: 1,
    fadeLock: false,
    exposureScale: 0.365,
    satScale: 1.02,
    dof: { focusDistance: 5.0, strength: 0.011, maxCoc: 0.007, motionBlur: 0.3 },
    finale: { p: 0, black: 0 },
    setFinale(o = {}) {
      const e = { p: +Number(o.p || 0).toFixed(4), black: +Number(o.black || 0).toFixed(4) };
      rec.finale.push(e);
      this.finale = { p: e.p, black: e.black };
    },
    resetFinale() { rec.finale.push({ reset: true }); this.finale = { p: 0, black: 0 }; },
    finaleSnapshot() { return { active: true, p: this.finale.p, black: this.finale.black, fovK: 0 }; },
  };
}

// 手机设备替身：native 的 setScreenFade/setSelfEmission/setTripHold/setHardHidden（hardCut 由 phone-visual 提供）
function makePhone() {
  const rec = { screen: [], emission: [], hold: [], hidden: [] };
  return {
    rec,
    ready: true,
    setScreenFade(v) { rec.screen.push(+v.toFixed(4)); },
    setSelfEmission(v) { rec.emission.push(+v.toFixed(4)); },
    setTripHold(on) { rec.hold.push(!!on); },
    setHardHidden(on) { rec.hidden.push(!!on); },
  };
}

function makeOutro(phone, post, clock) {
  const rec = { starts: [] };
  return {
    rec,
    started: false,
    done: false,
    start(url, opts) {
      if (this.started) return false;
      this.started = true;
      rec.starts.push({ url, opts });
      return true;
    },
    update() {},
    reset() { this.started = false; this.done = false; },
  };
}

function makeRig({
  camX = 288, camY = 10.02, camZ = 14.68, params = '', extra = {}, post = null, withOutro = true,
} = {}) {
  const clock = { ms: 0, now() { return this.ms; } };
  const cam = makeCamera(camX, camY, camZ);
  const player = makePlayer(cam);
  const p = post || makePost();
  const phone = makePhone();
  const outro = withOutro ? makeOutro(phone, p, clock) : null;
  const trip = new Trip({
    camera: cam, player, post: p, phone, outro,
    now: () => clock.ms, params: new URLSearchParams(params), ...extra,
  });
  return { clock, cam, player, post: p, phone, outro, trip };
}

function tick(rig, dt = 1 / 120) {
  rig.clock.ms += dt * 1000;
  rig.trip.update(dt);
  if (rig.outro && typeof rig.outro.update === 'function') rig.outro.update(dt);
}
function runFor(rig, seconds, dt = 1 / 120) {
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) tick(rig, dt);
}
function runUntil(rig, tSec, dt = 1 / 120) {
  let guard = 0;
  while (rig.clock.ms / 1000 < tSec - 1e-9 && guard++ < 400000) tick(rig, dt);
}
function dispose(rig) {
  rig.trip.reset();
  if (rig.outro && typeof rig.outro.reset === 'function') rig.outro.reset();
}

const STAIR = { targets: [{ x: 288, z: 14.68, f: 2 }], ok: true };
const P = TRIP_PRESETS.v1;

// ============================================================ 1) 新时间轴口径
test('时间轴：fall 3.2–4.0s、穿过 20+ 层（84–100m）、末速极快、冲击帧/兜底口径', () => {
  // Round4 用户 8：超长坠落 —— fall 段 3.2–4.0s 量级 + 落差 20–24 层；total = cut + fadeDur
  const fallSec = P.cut - P.pre - P.stumble;
  between(fallSec, 3.2, 4.0, `fall=${fallSec.toFixed(2)}s 在 3.2–4.0s`);
  check(P.cut - P.pre > 3.2, `下降段（含 stumble）${(P.cut - P.pre).toFixed(2)}s > 3.2s`);
  check(P.dropAtCut >= 84 && P.dropAtCut <= 100, `落差 ${P.dropAtCut}m ∈[84,100]（20–24 层 ×4.2）`);
  const floors = P.dropAtCut / 4.2;
  between(floors, 20, 24, `楼层 ${floors.toFixed(1)} 层 ∈[20,24]`);
  check(P.fallbackDrop > 0 && P.fallbackDrop < P.dropAtCut, `安全兜底落差 ${P.fallbackDrop}m < 全落差`);
  // g 反解 / 末速：fall 3.2s、drop 96m → g≈18.75 m/s²，末速≈60 m/s（速度是表现力）
  const g = 2 * P.dropAtCut / (fallSec * fallSec);
  near(g, 18.75, 0.6, `g=${g.toFixed(2)} m/s²（由 96m/3.2s 反解）`);
  near(g * fallSec, 60, 2, `末速 ${(g * fallSec).toFixed(1)} m/s（≥58，速度不能丢）`);
  check(P.fovAdd >= 30, `FOV 增量 ${P.fovAdd}° ≥ 30°（dolly zoom）`);
  check(P.fadeDur > 0 && P.fadeDur <= 0.25, `fadeDur=${P.fadeDur}（只用于后期恢复调度，不再淡出画面）`);
  near(P.total, P.cut + P.fadeDur, 1e-9, 'total = cut + fadeDur');
  check(P.fallbackSec > P.total, `兜底 ${P.fallbackSec}s > total ${P.total}s`);
  eq(P.pre, 0.42, '失衡顿挫 0.42s');
  eq(FALLBACK_SEC, 4.8, 'FALLBACK_SEC=4.8（兼容旧常量）');
});

// ============================================================ 2) 失衡顿挫
test('失衡顿挫：0.42s 内只摇晃/下沉，不硬切、手机不淡出', () => {
  const rig = makeRig();
  rig.trip.begin({ stairInfo: STAIR });
  eq(rig.trip.phase, 'stagger');
  eq(rig.trip.active, true);
  const y0 = rig.cam.position.y;
  let maxRoll = 0;
  let minY = y0;
  for (let i = 0; i < 5; i++) {
    runFor(rig, 0.07);
    maxRoll = Math.max(maxRoll, Math.abs(rig.cam.rotation.z));
    minY = Math.min(minY, rig.cam.position.y);
    eq(rig.trip.state, 'fall', `t=${rig.trip.t.toFixed(2)} 仍在坠落段（未切黑）`);
    eq(rig.trip.phoneCut, false, '顿挫期不 hardCut');
  }
  check(maxRoll > 0.02, `摇晃 roll=${(maxRoll * 180 / Math.PI).toFixed(1)}°`);
  check(y0 - minY > 0.02 && y0 - minY < 0.6, `眼高下沉 ${((y0 - minY) * 100).toFixed(1)}cm`);
  eq(rig.trip.screenFade, 0, '手机屏幕保持亮（不淡出）');
  eq(rig.trip.selfEmission, 1, '手机机身保持自发光');
  eq(rig.phone.rec.hidden.filter(Boolean).length, 0, '顿挫期不硬隐藏手机');
  dispose(rig);
});

// ============================================================ 3) 直坠 + dolly zoom
test('直坠+dolly zoom：FOV 单调拉大、前冲、旋转/滚转叠加、finale p 单调', () => {
  const rig = makeRig();
  rig.trip.begin({ stairInfo: STAIR });
  const y0 = rig.cam.position.y;
  const z0 = rig.cam.position.z;
  const fov0 = rig.cam.fov;
  const dt = 1 / 120;
  const fall = { fov: [], p: [], y: [], z: [], roll: [], yaw: [], dollyU: [] };
  let preScreen = [], preEmission = [], preCutPhone = null;
  let holdFrame = null;
  for (let i = 0; i < 2400; i++) {
    tick(rig, dt);
    if (rig.trip.state === 'hold') { holdFrame = i; break; }
    if (rig.trip.phase === 'fall' && rig.trip.t > P.pre + P.stumble) {
      fall.fov.push(rig.cam.fov);
      fall.p.push(rig.trip.finaleP);
      fall.y.push(rig.cam.position.y);
      fall.z.push(rig.cam.position.z);
      fall.roll.push(rig.cam.rotation.z);
      fall.yaw.push(rig.cam.rotation.y);
      fall.dollyU.push(rig.trip.dollyU);
      preScreen = rig.phone.rec.screen.slice();
      preEmission = rig.phone.rec.emission.slice();
      preCutPhone = rig.trip.phoneCut;
    }
  }
  ok(holdFrame !== null && fall.fov.length > 100, `坠落采集 ${fall.fov.length} 帧（hold@${holdFrame}）`);
  // 起始 0.1s 内撞击 eyeDrop 的衰减会让 y 有 ≤2cm 的回弹（肉眼不可见）；之后必须严格单调下落
  const mono = (arr, dir, tol = 0) => arr.every((v, i) => i === 0 || (dir > 0 ? v >= arr[i - 1] - 1e-9 : v <= arr[i - 1] + tol));
  ok(mono(fall.fov, +1), 'FOV 单调拉大（dolly zoom 不回落）');
  ok(mono(fall.p, +1), 'finale p 单调 0→1');
  ok(mono(fall.y, -1, 0.02), '相机 y 单调下落（允许起振 ≤2cm）');
  ok(mono(fall.dollyU, +1), '前冲进度单调');
  const fovLast = fall.fov.at(-1);
  check(fovLast > fov0 + P.fovAdd * 0.85, `切黑前 FOV≈${fovLast.toFixed(1)}°（+${(fovLast - fov0).toFixed(1)}°）`);
  check(fall.y.at(-1) < y0 - 8, `下落量 ${(y0 - fall.y.at(-1)).toFixed(2)}m（>8m）`);
  check(fall.z.at(-1) > z0 + 2.0, `前冲 z ${z0.toFixed(2)} → ${fall.z.at(-1).toFixed(2)}（井道方向）`);
  check(Math.abs(fall.roll.at(-1)) > 1.2, `滚转 ${fall.roll.at(-1).toFixed(2)}rad（>1.2）`);
  check(Math.abs(fall.yaw.at(-1) - Math.PI) > 0.3, `旋转 yaw +${(fall.yaw.at(-1) - Math.PI).toFixed(2)}rad`);
  check(fall.dollyU.at(-1) > 0.9, `前冲进度 ${fall.dollyU.at(-1).toFixed(2)} > 0.9`);
  check(rig.trip.t > 2.5, `坠落持续到 ${rig.trip.t.toFixed(2)}s（更久）`);
  ok(preScreen.every((v) => v === 0), '坠落全程 setScreenFade 恒 0（不淡出）');
  ok(preEmission.every((v) => v === 1), '坠落全程 setSelfEmission 恒 1（不剪影）');
  eq(preCutPhone, false, '切黑前不 hardCut');
  dispose(rig);
});

// ============================================================ 3b) FOV 全程单调（QA 红项回归）
test('FOV 全程单调：begin→cut 非降、stagger→fall 交界无回弹、58→≥99', () => {
  const rig = makeRig();
  const fov0 = rig.cam.fov;
  rig.trip.begin({ stairInfo: STAIR });
  const cut = P.cut, pre = P.pre, st = P.stumble;
  let prev = null, start = null, end = null, minDrop = 0, n = 0;
  for (let t = 0; t < cut; t += 1 / 240) {
    const pose = rig.trip._poseAt(t);
    if (!Number.isFinite(pose.fov)) continue;
    if (start == null) start = pose.fov;
    if (prev != null) minDrop = Math.max(minDrop, prev - pose.fov);
    prev = pose.fov;
    end = pose.fov;
    n++;
  }
  ok(n > 500, `采样 ${n} 个时间点`);
  check(minDrop < 1e-9, `全程单调非降（最大回弹 ${minDrop.toFixed(6)}° = 0）`);
  near(start, fov0, 1e-6, `起点 fov=${start.toFixed(2)}（=基准 58）`);
  check(end > 99, `终点 fov=${end.toFixed(1)}°（≥99，dolly zoom 拉满）`);
  // stagger→fall 交界：无回弹（旧实现 60.4→58.3 的断点回归）
  const b0 = rig.trip._poseAt(pre + st - 1e-6).fov;
  const b1 = rig.trip._poseAt(pre + st + 1e-6).fov;
  check(Math.abs(b1 - b0) < 0.05, `交界连续（${b0.toFixed(2)}° → ${b1.toFixed(2)}°）`);
  near(b1, fov0 + P.fovAdd * 0.06, 0.02, '交界值 = 前导抬升 base+add*0.06');
  // 落体后段加速（不是线性）：末段 0.5s 的 fov 增量 > 中段 0.5s
  const f = (t) => rig.trip._poseAt(t).fov;
  const dMid = f(pre + st + 0.5) - f(pre + st);
  const dLate = f(cut) - f(cut - 0.5);
  check(dLate > dMid * 1.5, `后段加速（末 0.5s +${dLate.toFixed(1)}° vs 中段 +${dMid.toFixed(1)}°）`);
  dispose(rig);
});

// ============================================================ 4) 冲击帧硬切
test('冲击帧：setFinale black=1 当帧全黑 + 手机硬切 + 相机/fov 冻结', () => {
  const rig = makeRig();
  rig.trip.begin({ stairInfo: STAIR });
  runUntil(rig, P.cut - 0.02);
  eq(rig.trip.snapshot().finaleBlack, 0, '切黑前一帧 black=0');
  // 跨过冲击帧
  runUntil(rig, P.cut + 0.02);
  const s = rig.trip.snapshot();
  eq(s.state, 'hold', 'cut 后进入 hold');
  eq(s.phase, 'black', 'phase=black');
  eq(s.phoneCut, true, '手机已硬切');
  near(s.finaleBlack, 1, 1e-6, '冲击帧 black=1');
  // finale 调用序列：最后一次必须是 {p:1,black:1}
  const last = rig.post.rec.finale.at(-1);
  ok(last && last.black === 1 && last.p === 1, `最后一次 setFinale=${JSON.stringify(last)}`);
  // 手机：硬切帧一次（fallback 路径 = 黑屏+自发光 0+setHardHidden(true)）
  near(rig.phone.rec.screen.at(-1), 1, 1e-6, '硬切帧屏幕全黑');
  near(rig.phone.rec.emission.at(-1), 0, 1e-6, '硬切帧自发光 0');
  eq(rig.phone.rec.hidden.at(-1), true, '硬切帧 setHardHidden(true)');
  eq(rig.trip.screenFade, 1, 'snapshot screenFade=1');
  // 冻结
  const frozen = { x: rig.cam.position.x, y: rig.cam.position.y, z: rig.cam.position.z, r: rig.cam.rotation.z, f: rig.cam.fov };
  runFor(rig, 0.5);
  near(rig.cam.position.y, frozen.y, 1e-9, '切黑后相机高度冻结');
  near(rig.cam.fov, frozen.f, 1e-9, '切黑后 FOV 冻结');
  // 黑场保持：hold 期间每帧 black=1
  const holds = rig.post.rec.finale.filter((e) => !e.reset);
  ok(holds.slice(-5).every((e) => e.black === 1 && e.p === 1), 'hold 段每帧 setFinale({p:1,black:1})');
  dispose(rig);
});

test('冲击帧：finale.hardCut() 存在时只调一次（phone-visual 接口）', () => {
  const rig = makeRig();
  let cuts = 0;
  rig.trip.begin({ stairInfo: STAIR });
  // begin 后再替换（begin 内部会 applyPhoneFinale 重新赋值 finale）
  rig.trip.finale = {
    hardCut() { cuts++; },
    setScreenFade() {}, setSelfEmission() {}, reset() {},
    snapshot() { return { native: true }; },
  };
  runUntil(rig, P.cut + 0.02);
  eq(cuts, 1, 'hardCut 只调一次');
  runFor(rig, 0.5);
  eq(cuts, 1, 'hold 期间不重复 hardCut（幂等）');
  dispose(rig);
});

// ============================================================ 5) 黑场交接
test('outro：硬切后 fast 启动 + transition payload 冻结（1800/1200/act2）', () => {
  calls.length = 0;
  const clock = { ms: 0, now() { return this.ms; } };
  const cam = makeCamera(288, 10.02, 14.68);
  const player = makePlayer(cam);
  const post = makePost();
  const phone = makePhone();
  const portSent = [];
  const port = { embedded: true, transition(p) { portSent.push({ ...p }); return true; } };
  const outro = new Outro({ phone, post, port, params: new URLSearchParams(''), now: () => clock.ms });
  const trip = new Trip({ camera: cam, player, post, phone, outro, now: () => clock.ms, params: new URLSearchParams('') });
  trip.begin({ stairInfo: STAIR });
  while (clock.ms / 1000 < P.cut + 0.02) { clock.ms += 1000 / 120; trip.update(1 / 120); }
  eq(trip.snapshot().state, 'hold', '已硬切黑');
  eq(outro.started, false, '全黑 5s 内不交接（电池图标 2s 固定 + 3s 渐隐）');
  while (!outro.started && clock.ms / 1000 < P.cut + 5.2) { clock.ms += 1000 / 120; trip.update(1 / 120); }
  eq(outro.started, true, '全黑 5s 后启动 outro');
  while (!outro.done && clock.ms / 1000 < P.cut + 9) { clock.ms += 1000 / 120; trip.update(1 / 120); }
  eq(outro.done, true, 'outro 由 trip 的 update 带到 done');
  eq(portSent.length, 1, 'PostPort 只发一条 transition');
  eq(JSON.stringify(portSent[0]), JSON.stringify({ to: 'black', duration: 1.8, hold: 1200, next: 'act2' }),
    'payload 冻结（1.8/1200/act2）');
  trip.reset();
});

test('R14：BLACK_HOLD_SEC=5（2s 固定 + 3s 渐隐）', () => {
  eq(BLACK_HOLD_SEC, 5, '黑场保持 5s');
});

test('TRANSITION / buildTransitionMessage：每次都是新对象（不被宿主改写）', () => {
  const a = buildTransitionMessage();
  const b = buildTransitionMessage();
  a.payload.next = 'hacked';
  eq(b.payload.next, 'act2', '两次构建互不影响');
  eq(TRANSITION.payload.next, 'act2', '常量未被改写');
  eq(TRANSITION.payload.duration, 1.8, '常量 duration=1.8');
});

// ============================================================ 6) 兜底
test('兜底：时间轴超时（> fallbackSec）强制冻结 + 硬切黑 + 交接', () => {
  calls.length = 0;
  const rig = makeRig();
  rig.trip.begin({ stairInfo: STAIR });
  rig.clock.ms += (P.fallbackSec + 0.2) * 1000;   // 模拟 rAF 冻住/被节流
  rig.trip.update(0.016);
  const s = rig.trip.snapshot();
  eq(s.state, 'hold', '超时后进入 hold');
  eq(s.emergency, 'watchdog', '记录 watchdog');
  near(s.finaleBlack, 1, 1e-6, '兜底也硬切黑');
  eq(s.phoneCut, true, '兜底也硬切手机');
  eq(s.outroStarted, true, '已启动 outro');
  dispose(rig);
});

test('异常兜底：相机写入抛错不冒泡，立即冻结并交接', () => {
  calls.length = 0;
  const rig = makeRig({ withOutro: false, extra: {} });
  rig.trip.outro = makeOutro(rig.phone, rig.post, rig.clock);
  rig.trip.begin({ stairInfo: STAIR });
  rig.cam.rotation.set = () => { throw new Error('boom'); };
  noThrow(() => { rig.trip.update(0.016); }, 'trip.update 不向 rAF 抛异常');
  const s = rig.trip.snapshot();
  check(s.errors >= 1, `记录错误 ${s.errors} 次`);
  check(!!s.emergency, `记录兜底原因 ${s.emergency}`);
  eq(s.state, 'hold', '兜底后进入 hold');
  eq(s.outroStarted, true, '兜底后已交接');
  rig.cam.rotation.set = function (a, b, c) { this.x = a; this.y = b; this.z = c; };
  dispose(rig);
});

// ============================================================ 7) reset / 重跑
test('reset：fov/post finale/手机可见性恢复，可重跑且无泄漏', () => {
  const rig = makeRig();
  const post = rig.post;
  const fov0 = rig.cam.fov;
  const before = JSON.stringify({ exp: post.exposureScale, sat: post.satScale, dof: post.dof });
  rig.trip.begin({ stairInfo: STAIR });
  runFor(rig, P.cut + 0.4);
  eq(rig.trip.snapshot().state, 'hold', '第一轮已黑');
  rig.trip.reset();
  eq(rig.trip.state, 'idle', 'reset 回到 idle');
  near(rig.cam.fov, fov0, 1e-9, 'fov 恢复');
  ok(post.rec.finale.some((e) => e.reset), 'post.resetFinale 被调用');
  eq(rig.phone.rec.hidden.at(-1), false, '手机硬隐藏解除');
  eq(rig.trip.phoneCut, false, 'phoneCut 归零');
  const after = JSON.stringify({ exp: post.exposureScale, sat: post.satScale, dof: post.dof });
  // dof 在 begin 时记录基准，reset 恢复；曝光/饱和同理
  eq(JSON.parse(after).dof.focusDistance, JSON.parse(before).dof.focusDistance, 'DOF 焦点恢复');
  eq(JSON.parse(after).exp, JSON.parse(before).exp, '曝光恢复');
  // 二轮
  rig.trip.begin({ stairInfo: STAIR });
  runFor(rig, P.cut + 0.2);
  eq(rig.trip.snapshot().state, 'hold', '第二轮同样硬切');
  dispose(rig);
});

// ============================================================ 8) 确定性
test('确定性：同时间序列两次运行的相机姿态（含 fov）逐帧一致', () => {
  const sample = (rig) => {
    const arr = [];
    for (let i = 0; i < 420; i++) {
      tick(rig, 1 / 120);
      arr.push([rig.cam.position.x, rig.cam.position.y, rig.cam.position.z,
        rig.cam.rotation.x, rig.cam.rotation.y, rig.cam.rotation.z, rig.cam.fov]);
    }
    return arr;
  };
  const a = makeRig();
  const b = makeRig();
  a.trip.begin({ stairInfo: STAIR });
  b.trip.begin({ stairInfo: STAIR });
  const ra = sample(a);
  const rb = sample(b);
  let same = true;
  for (let i = 0; i < ra.length && same; i++) {
    for (let j = 0; j < 7; j++) if (Math.abs(ra[i][j] - rb[i][j]) > 1e-12) { same = false; break; }
  }
  ok(same, '两次运行 420 帧姿态/FOV 完全相同');
  dispose(a); dispose(b);
});

// ============================================================ 9) 路径模式
test('路径：stair 终点落在井道内（x≈ox；z 在前冲后仍 ≤ landing+6.4）', () => {
  const rig = makeRig();
  rig.trip.begin({ stairInfo: STAIR });
  eq(rig.trip.mode, 'stair', '楼梯口触发 → stair');
  runUntil(rig, P.cut + 0.01);
  const c = rig.trip.snapshot().cam;
  const ox = 288;
  check(Math.abs(c.x - ox) < 0.9, `终点 x=${c.x} 贴近井道中心 x=${ox}`);
  check(c.z > 14.68 + 5.1 && c.z < 14.68 + 6.4, `终点 z=${c.z} 在井道内（含前冲，不穿北墙）`);
});

test('路径：已踩在梯段上 → shaft（原地落井）', () => {
  const rig = makeRig({ camX: 289.18, camY: 11.57, camZ: 16.8 });
  rig.trip.begin({ stairInfo: STAIR });
  eq(rig.trip.mode, 'shaft', '梯段内触发 → shaft');
  runUntil(rig, P.cut + 0.01);
  check(Math.abs(rig.trip.snapshot().cam.x - 288) < 0.8, 'shaft 终点 x 收进井道');
});

test('路径：无楼梯/离楼梯太远 → flat（原地垂直坠落）', () => {
  const rig = makeRig({ camX: 0, camY: 10.02, camZ: 14.68 });
  rig.trip.begin({ stairInfo: STAIR });
  eq(rig.trip.mode, 'flat', '离楼梯 288m → flat');
  runUntil(rig, P.cut + 0.01);
  const c = rig.trip.snapshot().cam;
  check(Math.abs(c.x - 0) < 0.6, `flat 不横移（x=${c.x}）`);
});

test('路径：没有 stairInfo 时从 world.chunks 找最近的 stair', () => {
  const rig = makeRig({
    extra: { world: { chunks: new Map([['7,0,2', { type: 'stair', wx: 288, wz: 12, f: 2 }]]) } },
  });
  rig.trip.begin({ reason: 'stairs', t: 120 });
  eq(rig.trip.mode, 'stair', 'world 扫描解析出 stair');
  eq(rig.trip.snapshot().reason, 'stairs', 'reason 记录');
});

// ============================================================ 10) 调试变体 / 兼容
test('?trip= 只是调试变体：默认 v1，非法值回落 v1；三套预设齐全', () => {
  const mk = (q) => new Trip({ camera: makeCamera(0, 0, 0), player: makePlayer(makeCamera(0, 0, 0)), params: new URLSearchParams(q) });
  eq(mk('').presetName, 'v1', '空参数 = v1');
  eq(mk('?trip=v2').presetName, 'v2', '?trip=v2 生效（调试）');
  eq(mk('?trip=nope').presetName, 'v1', '非法预设回落 v1');
  for (const k of ['v1', 'v2', 'v3']) {
    const p = TRIP_PRESETS[k];
    ok(!!p, `预设 ${k} 存在`);
    ok(p.cut > p.pre && p.total > p.cut, `${k} 时间轴递增`);
    ok(p.fallbackSec > p.total, `${k} 兜底 > total`);
  }
  ok(TRIP_PRESETS.v2.cut > TRIP_PRESETS.v1.cut, 'v2 比 v1 更晚（调试）');
});

test('旧导出兼容：TripDirector / TRIP_PRESETS / getStats 保留', () => {
  const rig = makeRig();
  const legacy = new TripDirector({
    camera: rig.cam, player: rig.player, post: rig.post, phone: rig.phone,
    now: () => rig.clock.ms,
  });
  ok(legacy instanceof Trip, 'TripDirector 是 Trip 的兼容子类');
  eq(typeof TRIP_PRESETS.v1.total, 'number', 'TRIP_PRESETS.v1.total 可用');
  eq(typeof legacy.getStats, 'function', 'getStats() 保留');
  eq(typeof legacy.getStats().camFov, 'number', 'getStats 暴露 camFov');
});

// ============================================================ 11) 结构断言（防回归）
test('结构：无手机淡出字段；trip 用 setFinale/hardCut；常规路径不写 post.fade', () => {
  const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
  const trip = read('../../src/actors/trip.js');
  ok(!/screenLead/.test(trip) && !/emitLead/.test(trip), '没有 screenLead/emitLead 淡出字段');
  ok(/setFinale/.test(trip) && /hardCut/.test(trip), '通过 post.setFinale / finale.hardCut 收束');
  ok(!/setScreenFade\(\s*0\.\d/.test(trip), '没有 0..1 的屏幕 fade 曲线（只在硬切写 1）');
  ok(/FALLBACK_SEC/.test(trip), 'trip 有兜底常量');

  // 行为断言（比文本更可靠）：post 提供 setFinale 时，坠落全程 post.fade/fadeLock 不被 trip 改写
  const rig = makeRig();
  const post = rig.post;
  rig.trip.begin({ stairInfo: STAIR });
  let touchedFade = false;
  for (let i = 0; i < 650 && rig.trip.state !== 'hold'; i++) {
    tick(rig, 1 / 120);
    if (post.fade !== 1 || post.fadeLock !== false) touchedFade = true;
  }
  eq(rig.trip.state, 'hold', '已硬切（进入 hold）');
  ok(!touchedFade, '坠落/切黑全程 trip 未改写 post.fade/fadeLock（outro 唯一写者）');
  // setFinale 是 trip 的收束通道
  ok(post.rec.finale.length > 10, `setFinale 被逐帧驱动（${post.rec.finale.length} 次）`);
  dispose(rig);
});

// ============================================================ 12) 新装配形状
test('新装配：phone={device,screen} 捆绑 + PostPort 交接（assemble.js 形状）', () => {
  calls.length = 0;
  const clock = { ms: 0, now() { return this.ms; } };
  const cam = makeCamera(288, 10.02, 14.68);
  const player = makePlayer(cam);
  const post = makePost();
  const dev = makePhone();
  const portSent = [];
  const port = { embedded: true, transition(p) { portSent.push({ ...p }); return true; } };
  const outro = new Outro({ phone: { device: dev, screen: null }, post, port, params: new URLSearchParams(''), now: () => clock.ms });
  const trip = new Trip({
    camera: cam, player, post, phone: { device: dev, screen: null }, outro,
    now: () => clock.ms, params: new URLSearchParams(''),
  });
  eq(trip.device, dev, 'Trip 从捆绑里解出 device');
  eq(outro.device, dev, 'Outro 从捆绑里解出 device');
  trip.begin({ stairInfo: STAIR });
  while (clock.ms / 1000 < P.cut + 0.02) { clock.ms += 1000 / 120; trip.update(1 / 120); }
  eq(trip.state, 'hold', '已硬切黑');
  near(dev.rec.screen.at(-1), 1, 1e-6, '硬切帧 device.setScreenFade(1)');
  eq(dev.rec.hidden.at(-1), true, '硬切帧 device.setHardHidden(true)');
  eq(outro.started, false, '全黑 5s 内不交接');
  while (!outro.done && clock.ms / 1000 < P.cut + 9) { clock.ms += 1000 / 120; trip.update(1 / 120); }
  eq(portSent.length, 1, 'PostPort 只发一条 transition');
  eq(JSON.stringify(portSent[0]), JSON.stringify({ to: 'black', duration: 1.8, hold: 1200, next: 'act2' }),
    'PostPort payload 冻结');
  eq(calls.length, 0, 'port 命中时不再直接 window.parent.postMessage');
  trip.reset();
});

// ============================================================ 13) embedded / standalone（outro 语义未变）
test('embedded 判定：window.parent !== window', () => {
  globalThis.window = embeddedWindow;
  eq(isEmbedded(), true, 'iframe 内 = embedded');
  globalThis.window = { parent: null, dispatchEvent: () => {} };
  globalThis.window.parent = globalThis.window;
  eq(isEmbedded(), false, '顶层窗口 = standalone');
  globalThis.window = embeddedWindow;
});

test('applyPhoneFinale：同一 device 只建一个适配器（trip/outro 同一写入口）', () => {
  const dev = makePhone();
  const a = applyPhoneFinale(dev);
  const b = applyPhoneFinale(dev);
  eq(a, b, 'WeakMap 复用同一 finale');
  ok(typeof a.setScreenFade === 'function' && typeof a.setSelfEmission === 'function', '原生设备接口转发');
});


// ============================================================ 14) Round4 world 超长坠落接口
function makeFallWorld({ readyFloors = 20, active = true, noEnsure = false, noInfo = false } = {}) {
  const rec = { ensure: null, preload: null, fallInfos: 0 };
  return {
    rec,
    ensureFallStair(o) {
      rec.ensure = { ...o };
      return { ok: true, column: 7, cx: 7, floor: 2, target: { x: 288, y: 8.4, z: 14.68 }, forced: false };
    },
    preloadShaft(o) {
      rec.preload = { ...o };
      return { ok: true, column: 7, topFloor: 22, floors: o.floors, ready: 0, pending: o.floors, done: false };
    },
    fallInfo() {
      rec.fallInfos++;
      if (noInfo) return null;
      return {
        active, column: 7, floor: 22, floors: 24, readyFloors,
        readyTo: 22 - readyFloors, target: { x: 288, y: 92.4, z: 14.68 }, done: false,
      };
    },
  };
}
function beginAtFall(rig) {
  rig.trip.begin({ stairInfo: STAIR, reason: 'r4-test' });
  return rig;
}

test('Round4 超长坠落：world 接口就绪 → 全落差 96m、g/末速/预载调用正确', () => {
  const world = makeFallWorld({ readyFloors: 22 });
  const rig = makeRig({ extra: { world } });
  beginAtFall(rig);
  const snap = rig.trip.snapshot();
  eq(snap.fallWorld.api, true, 'world.ensureFallStair 接口被识别');
  eq(snap.fallWorld.fallback, false, '接口就绪 → 不走安全兜底');
  near(snap.dropAtCut, 96, 1e-9, '全落差 dropAtCut=96m');
  between(snap.floors, 20, 24, `snap.floors=${snap.floors}`);
  near(snap.fallSpan, 3.2, 0.02, 'fall 段 3.2s');
  near(snap.g, 18.75, 0.6, 'g 反解 ≈18.75 m/s²');
  near(snap.endSpeed, 60, 2, '末速 ≈60 m/s');
  ok(world.rec.ensure && world.rec.ensure.x === rig.cam.position.x, 'ensureFallStair 用玩家/相机位置调用');
  ok(world.rec.preload && world.rec.preload.floors >= 20, `preloadShaft floors=${world.rec.preload && world.rec.preload.floors} ≥20`);
  // 坠落起点 latch：readyFloors=22（≥20）→ 保持全落差（world 实测 24 层 0.37s 就绪）
  runUntil(rig, P.pre + P.stumble + 0.05);
  const s2 = rig.trip.snapshot();
  eq(s2.fallWorld.latched, true, '坠落起点已 latch world 就绪状态');
  near(s2.dropAtCut, 96, 1e-9, 'readyFloors=22 ≥20 → 全落差 96m');
  runUntil(rig, P.cut - 0.02);
  ok(rig.cam.position.y < 10.02 - 80, `相机实际下落 ${(10.02 - rig.cam.position.y).toFixed(1)}m > 80m`);
  dispose(rig);
});

test('Round4 安全兜底：world 接口缺失 / readyFloors=0 → 15m 短落，不进虚空', () => {
  // (a) 无 world（老世界/单测环境）
  const rig0 = makeRig();
  beginAtFall(rig0);
  const s0 = rig0.trip.snapshot();
  near(s0.dropAtCut, 15, 1e-9, '无 world 接口 → fallbackDrop=15m');
  eq(s0.fallWorld.fallback, true, 'fallback 标记');
  runUntil(rig0, P.cut - 0.02);
  ok(rig0.cam.position.y > 10.02 - 20 && rig0.cam.position.y < 10.02 - 10, `相机只下落 ~15m（${(10.02 - rig0.cam.position.y).toFixed(1)}m）`);
  dispose(rig0);

  // (b) fallInfo.active=false（预载未登记）
  const worldOff = makeFallWorld({ active: false });
  const rig1 = makeRig({ extra: { world: worldOff } });
  beginAtFall(rig1);
  near(rig1.trip.snapshot().dropAtCut, 15, 1e-9, 'fallInfo 未激活 → 15m 兜底');

  // (c0) fallInfo 激活但坠落起点 readyFloors=6（<20）→ 按就绪层数收短（readyTo 语义）
  const world6 = makeFallWorld({ readyFloors: 6 });
  const rig6 = makeRig({ extra: { world: world6 } });
  beginAtFall(rig6);
  runUntil(rig6, P.pre + P.stumble + 0.05);
  const s6 = rig6.trip.snapshot();
  near(s6.dropAtCut, 6 * 4.2, 0.05, 'readyFloors=6 → 收短到 6 层≈25.2m');
  eq(s6.fallWorld.truncated, true, 'truncated 标记（非完全 fallback）');
  eq(s6.fallWorld.fallback, false, '有楼板就绪 → 不算完全 fallback');
  runUntil(rig6, P.cut - 0.02);
  ok(rig6.cam.position.y > 10.02 - 32 && rig6.cam.position.y < 10.02 - 18, `相机只下落 ~25m（${(10.02 - rig6.cam.position.y).toFixed(1)}m）`);
  dispose(rig6);

  // (c) fallInfo 激活但坠落起点 readyFloors=0（预载没产出）→ 起点处再兜底
  const world0 = makeFallWorld({ readyFloors: 0 });
  const rig2 = makeRig({ extra: { world: world0 } });
  beginAtFall(rig2);
  near(rig2.trip.snapshot().dropAtCut, 96, 1e-9, '开跑前按全落差配置');
  runUntil(rig2, P.pre + P.stumble + 0.05);
  const s2 = rig2.trip.snapshot();
  near(s2.dropAtCut, 15, 1e-9, 'readyFloors=0 → 起点收短到 15m');
  eq(s2.fallWorld.fallback, true, 'fallback 标记置位');
  runUntil(rig2, P.cut - 0.02);
  ok(rig2.cam.position.y > 10.02 - 20, '未进虚空（下落 ≤20m）');
  dispose(rig1); dispose(rig2);
});

report();
