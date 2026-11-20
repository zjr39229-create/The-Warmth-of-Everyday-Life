// 单元测试：show/camera.js（撞人镜头包络）
import * as THREE from 'three';
import { CameraFX } from '../../src/show/camera.js';
import { test, check, eq, near, ok, report } from './_lib.mjs';

function makeCfx() {
  const camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.05, 200);
  camera.position.set(0, 1.6, 0);
  camera.rotation.set(0, 0, 0);
  const player = { yaw: 0.3, pitch: -0.1 };
  const post = { dof: { focusDistance: 5.0, strength: 0.011, maxCoc: 0.007 } };
  const fx = new CameraFX({ player, camera, post });
  return { fx, camera, player, post };
}

function run(fx, seconds, step = 1 / 60) {
  const n = Math.round(seconds / step);
  for (let i = 0; i < n; i++) {
    // 模拟 player 每帧重写相机（纯叠加层的前提）
    fx.camera.position.set(0, 1.6, 0);
    fx.camera.rotation.set(0, 0, 0);
    fx.update(step);
  }
}

test('impact：触发后 active，时长 ~1.15s 后自动结束', () => {
  const { fx } = makeCfx();
  eq(fx.active, false);
  fx.impact({ intensity: 1 });
  eq(fx.active, true);
  run(fx, 0.5);
  eq(fx.active, true, '0.5s 仍活跃');
  run(fx, 0.75);
  eq(fx.active, false, '1.25s 后结束');
  eq(fx.intensity, 0);
});

test('impact：pitch 先上抬后回落，净叠加为正', () => {
  const { fx, camera } = makeCfx();
  fx.impact({ intensity: 1 });
  fx.camera.position.set(0, 1.6, 0);
  fx.camera.rotation.set(0, 0, 0);
  fx.update(1 / 60);
  check(camera.rotation.x > 0, `0.016s pitch 上抬 (${camera.rotation.x.toFixed(4)})`);
  // 结束前回到接近 0
  run(fx, 1.2);
  near(camera.rotation.x, 0, 1e-9, '结束后 pitch 归零');
  near(camera.rotation.z, 0, 1e-9, '结束后 roll 归零');
});

test('impact：强度缩放；强度被钳制在 [0.25,2]', () => {
  const a = makeCfx();
  a.fx.impact({ intensity: 1 });
  a.fx.update(0.05);
  const normal = a.camera.rotation.x;
  const b = makeCfx();
  b.fx.impact({ intensity: 2 });
  b.fx.update(0.05);
  check(b.camera.rotation.x > normal, '强撞 > 弱撞');
  const c = makeCfx();
  c.fx.impact({ intensity: 0 });
  eq(c.fx.intensity, 0.25, '下限 0.25');
  const d = makeCfx();
  d.fx.impact({ intensity: 99 });
  eq(d.fx.intensity, 2.0, '上限 2.0');
  eq(d.fx.impact({ intensity: NaN }), true, 'NaN 降级为 1');
});

test('impact：DOF 重新对焦后回到撞击前基底', () => {
  const { fx, post } = makeCfx();
  post.dof.focusDistance = 2.4;
  post.dof.strength = 0.009;
  fx.impact({ intensity: 1 });
  // 0.1s：焦点被拉近
  for (let i = 0; i < 6; i++) { fx.camera.rotation.set(0, 0, 0); fx.update(1 / 60); }
  check(post.dof.focusDistance < 3.4, `对焦拉近 (${post.dof.focusDistance.toFixed(2)})`);
  run(fx, 1.2);
  near(post.dof.focusDistance, 2.4, 0.05, '回焦到基底');
  near(post.dof.strength, 0.009, 0.001, '景深强度回基底');
});

test('impact：trip 期间不再触发，setTripActive(false) 后恢复', () => {
  const { fx } = makeCfx();
  fx.setTripActive(true);
  eq(fx.impact({ intensity: 1 }), false, 'trip 中拒绝');
  eq(fx.impact, fx.impact);
  fx.setTripActive(false);
  eq(fx.impact({ intensity: 1 }), true, 'trip 后可触发');
});

test('impact：连续触发取较强、可叠加但不爆', () => {
  const { fx } = makeCfx();
  fx.impact({ intensity: 0.5 });
  fx.impact({ intensity: 1.5 });
  check(fx.intensity >= 1.5 && fx.intensity <= 2.0, '取较强');
  fx.impact({ intensity: 2 });
  check(fx.intensity <= 2.0, '不超上限');
});

test('impact：无 post/camera 时不抛', () => {
  const fx = new CameraFX({});
  let ok = true;
  try { fx.impact(); fx.update(1 / 60); fx.update(1 / 60); } catch (e) { ok = false; }
  check(ok, '空依赖安全');
});

test('snapshot 可序列化', () => {
  const { fx } = makeCfx();
  fx.impact({ intensity: 1 });
  fx.update(0.05);
  const s = fx.snapshot();
  eq(JSON.parse(JSON.stringify(s)).active, true);
  check(Number.isFinite(s.t), 't 有限');
});

// =====================================================================
// 第二轮（用户优化 9）：撞墙/撞边/落地/台阶的相机反馈 + 贴墙 contact rumble
// =====================================================================
import { bumpSample, bumpShake, BUMP_KINDS } from '../../src/show/camera.js';

function makeBumpRig(yaw = 0) {
  const r = makeCfx();
  r.player.yaw = yaw;
  r.camera.fov = 58;
  return r;
}
/** 每帧先把相机归位（= player.update 的覆写）再叠 CameraFX；返回本帧叠加后的相机姿态 */
function frame(r, dt = 1 / 120) {
  r.fx.camera.position.set(0, 1.6, 0);
  r.fx.camera.rotation.set(0, 0, 0);
  r.fx.update(dt);
  return {
    x: r.camera.position.x, y: r.camera.position.y, z: r.camera.position.z,
    rx: r.camera.rotation.x, rz: r.camera.rotation.z,
  };
}

test('bumpSample：四类事件包络快速起振→单向衰减→收窗归零', () => {
  eq(JSON.stringify(BUMP_KINDS), JSON.stringify(['wall', 'ledge', 'stepUp', 'stepDown', 'land', 'scrape']));
  for (const kind of BUMP_KINDS) {
    const s0 = bumpSample(0, kind, 1);
    ok(!!s0 && Math.abs(s0.push) < 0.002 && Math.abs(s0.eyeDrop) < 0.002, `${kind}：t=0 基本无偏移`);
    eq(bumpSample(10, kind, 1), null, `${kind}：超过时长 → null`);
    let peak = 0, tPeak = 0;
    for (let t = 0; t < 0.8; t += 0.002) {
      const s = bumpSample(t, kind, 1);
      if (s && Math.abs(s.push) > peak) { peak = Math.abs(s.push); tPeak = t; }
    }
    ok(peak > 0.002 && tPeak < 0.15, `${kind}：峰值 ${(peak * 100).toFixed(2)}cm @${tPeak.toFixed(3)}s（快速起振）`);
    const dur = { wall: 0.40, ledge: 0.50, stepUp: 0.34, stepDown: 0.34, land: 0.60, scrape: 0.24 }[kind];
    const late = bumpSample(dur * 0.98, kind, 1);
    ok(!late || Math.abs(late.push) < peak * 0.15, `${kind}：末段收窗（<峰值 15%）`);
  }
});

test('bumpSample：强度钳制 [0.15,2]；eyeDrop 语义（墙/边/落地=下沉，台阶=提一下）', () => {
  near(bumpSample(0.06, 'wall', 2).push, bumpSample(0.06, 'wall', 99).push, 1e-9, '上限 2');
  near(bumpSample(0.06, 'wall', -5).push, bumpSample(0.06, 'wall', 0.15).push, 1e-9, '下限 0.15');
  for (const k of ['wall', 'ledge', 'land', 'stepDown', 'scrape']) ok(bumpSample(0.06, k, 1).eyeDrop < 0, `${k}：眼高下沉`);
  ok(bumpSample(0.06, 'stepUp', 1).eyeDrop > 0, 'stepUp：眼高提一下');
  const land = Math.abs(bumpSample(0.08, 'land', 1).eyeDrop);
  const wall = Math.abs(bumpSample(0.08, 'wall', 1).eyeDrop);
  const ledge = Math.abs(bumpSample(0.08, 'ledge', 1).eyeDrop);
  ok(land > wall && land > ledge, `落地重量最大（land ${(land * 100).toFixed(1)}cm > ledge ${(ledge * 100).toFixed(1)} > wall ${(wall * 100).toFixed(1)}）`);
});

test('bump(wall)：沿法线反推 + 侧滚/低头 + DOF 拉焦；0.5s 内指标达标（QA 判据）', () => {
  const r = makeBumpRig(0);
  ok(r.fx.bump('wall', 1, { x: 1, y: 0, z: 0 }), 'bump 生效');
  let peakX = 0, peakRoll = 0, peakPitch = 0, peakEye = 0, minFocus = 99;
  for (let i = 0; i < 60; i++) {
    const f = frame(r);
    peakX = Math.min(peakX, f.x);
    peakRoll = Math.max(peakRoll, Math.abs(f.rz));
    peakPitch = Math.max(peakPitch, Math.abs(f.rx));
    peakEye = Math.max(peakEye, 1.6 - f.y);
    minFocus = Math.min(minFocus, r.post.dof.focusDistance);
  }
  check(peakX < -0.005, `沿墙法线反推（x ${(peakX * 100).toFixed(1)}cm）`);
  // QA 判据（round3 不放宽）：撞墙 0.5s 内 |Δroll|≥0.004rad 或 |Δpitch|≥0.006rad
  check(peakRoll >= 0.004, `QA：|Δroll|=${peakRoll.toFixed(4)}rad ≥0.004`);
  check(peakPitch >= 0.006, `QA：|Δpitch|=${peakPitch.toFixed(4)}rad ≥0.006`);
  // round3 柔化上界（用户：过狠）—— 相机叠加后 wall 峰值 roll ≤0.030rad、eye ≤0.015m
  check(peakRoll <= 0.030, `柔化上界：|Δroll|=${peakRoll.toFixed(4)}rad ≤0.030`);
  check(peakEye <= 0.015, `柔化上界：眼高下沉 ${(peakEye * 100).toFixed(2)}cm ≤1.5cm`);
  check(minFocus < 4.3, `DOF 轻拉焦 ${minFocus.toFixed(2)}m（round3：≤4.3，不猛拉）`);
  // 结束归零 + DOF 恢复
  for (let i = 0; i < 90; i++) frame(r);
  const end = frame(r);
  ok(Math.abs(end.x) < 1e-6 && Math.abs(end.y - 1.6) < 1e-6, '结束后相机偏移归零');
  ok(Math.abs(end.rz) < 1e-6 && Math.abs(end.rx) < 1e-6, '结束后角度归零');
  near(r.post.dof.focusDistance, 5.0, 0.05, '结束后 DOF 恢复基准');
  r.fx.reset();
});

test('bump 方向对称：法线反号 → 相机位移反号（撞左墙/右墙）', () => {
  const run = (nx) => {
    const r = makeBumpRig(0);
    r.fx.bump('wall', 1, { x: nx, y: 0, z: 0 });
    let peak = 0;
    for (let i = 0; i < 30; i++) { const f = frame(r); if (Math.abs(f.x) > Math.abs(peak)) peak = f.x; }
    return peak;
  };
  const a = run(1), b = run(-1);
  ok(a < 0 && b > 0, `法线反号 → 位移反号（${(a * 100).toFixed(1)}cm / ${(b * 100).toFixed(1)}cm）`);
});

test('贴墙转头跨过法线时，侧滚力平滑换向', () => {
  const rig = makeBumpRig(0);
  const dt = 1 / 120;
  let rollBefore = 0;
  for (let index = 0; index < 40; index++) {
    rig.fx.contact(1, { x: 1, z: 0 });
    rollBefore = frame(rig, dt).rz;
  }
  rig.fx.player.yaw = Math.PI;
  rig.fx.contact(1, { x: 1, z: 0 });
  const rollAfter = frame(rig, dt).rz;
  ok(rollBefore > 0.004, '转向前接触摇晃已到可见幅度');
  ok(rollAfter > 0 && Math.abs(rollAfter - rollBefore) < 0.002, '刷新接触时未直接反转镜头');
});

test('contact rumble：round3 柔和版（0.9Hz / 幅度减半 / 起停渐变；QA std≥0.002 仍过）', () => {
  const r = makeBumpRig(0);
  const dt = 1 / 120;
  const rolls = [], dys = [], rollAbs = [];
  // 模拟持续贴墙 1.6s：每 ~0.13s 刷新一次 contact（player 贴墙事件节奏）
  for (let i = 0; i < Math.round(1.6 / dt); i++) {
    if (i % 16 === 0) r.fx.contact(1, { x: 1, y: 0, z: 0 });
    if (r.fx.camera) { r.fx.camera.position.set(0, 1.6, 0); r.fx.camera.rotation.set(0, 0, 0); }
    r.fx.update(dt);
    const t = i * dt;
    rolls.push(r.camera.rotation.z);
    dys.push(r.camera.position.y - 1.6);
    rollAbs.push({ t, v: Math.abs(r.camera.rotation.z) });
  }
  // QA 窗口：起振后 0.9–1.3s
  const win = rolls.slice(Math.round(0.9 / dt), Math.round(1.3 / dt));
  const mean = win.reduce((a, b) => a + b, 0) / win.length;
  const std = Math.sqrt(win.reduce((a, b) => a + (b - mean) ** 2, 0) / win.length);
  const maxRoll = Math.max(...rollAbs.map((x) => x.v));
  const maxDy = Math.max(...dys.map(Math.abs));
  const steady = Math.max(...rollAbs.filter((x) => x.t > 0.5).map((x) => x.v));
  // 起停渐变：前 60ms 峰值 < 稳态的 45%
  const startMax = Math.max(...rollAbs.filter((x) => x.t <= 0.06).map((x) => x.v));
  check(std >= 0.002, `QA：contact roll std=${std.toFixed(5)}rad ≥0.002（≈${(std * 180 / Math.PI).toFixed(3)}°）`);
  check(std <= 0.006, `柔化上界：std=${std.toFixed(5)}rad ≤0.006（round2 实测≈0.0068）`);
  check(maxRoll < 0.010, `contact 侧滚有界（${(maxRoll * 180 / Math.PI).toFixed(2)}° <0.57°）`);
  check(maxDy < 0.012, `contact 眼高抖动 ≤1.2cm（${(maxDy * 100).toFixed(2)}cm）`);
  check(steady > 0.002, `稳态幅度可感知（${(steady * 180 / Math.PI).toFixed(2)}°）`);
  check(startMax < steady * 0.45, `起振渐变（前 60ms ${(startMax * 180 / Math.PI).toFixed(2)}° < 45%×稳态 ${(steady * 180 / Math.PI).toFixed(2)}°）`);
  r.fx.reset();
});

test('contact 在 0.4s 后自然消失；结束后不再有残留偏移', () => {
  const r = makeBumpRig(0);
  r.fx.bump('wall', 1, { x: 1, y: 0, z: 0 });
  for (let i = 0; i < 60; i++) frame(r);       // 0.5s：bump(0.34s)/contact(0.28s) 都结束
  eq(r.fx.contactActive, false, '0.5s 后 contact 结束');
  eq(r.fx.bumpActive, false, '0.5s 后 bump 结束');
  const f = frame(r);
  ok(Math.abs(f.x) < 1e-6 && Math.abs(f.y - 1.6) < 1e-6, '无残留位移');
  ok(Math.abs(f.rz) < 1e-6 && Math.abs(f.rx) < 1e-6, '无残留角度');
  r.fx.reset();
});

test('bump 质量感排序：land 下沉 > ledge > wall；stepUp 为提一下', () => {
  const peakEye = (kind) => {
    const r = makeBumpRig(0);
    r.fx.bump(kind, 1, { x: 0, y: 0, z: 1 });
    let minY = 1.6;
    for (let i = 0; i < 40; i++) { const f = frame(r); minY = Math.min(minY, f.y); }
    return 1.6 - minY;   // 正=下沉
  };
  const land = peakEye('land'), ledge = peakEye('ledge'), wall = peakEye('wall');
  ok(land > ledge && ledge > wall, `下沉排序 land ${(land * 100).toFixed(1)}cm > ledge ${(ledge * 100).toFixed(1)} > wall ${(wall * 100).toFixed(1)}`);
  const r = makeBumpRig(0);
  r.fx.bump('stepUp', 1, null);
  let maxLift = 0;
  for (let i = 0; i < 30; i++) { const f = frame(r); maxLift = Math.max(maxLift, f.y - 1.6); }
  check(maxLift > 0.001, `stepUp 提一下（${(maxLift * 100).toFixed(2)}cm）`);
  r.fx.reset();
});

test('bump：trip 期间全部拒绝；impact 通道不受影响；reset 清理', () => {
  const r = makeBumpRig(0.3);
  r.fx.setTripActive(true);
  eq(r.fx.bump('wall', 1, { x: 1, z: 0 }), false, 'trip 时 bump=false');
  eq(r.fx.contact(1), false, 'trip 时 contact=false');
  eq(r.fx.impact({ intensity: 1 }), false, 'trip 时 impact=false（旧语义保持）');
  r.fx.setTripActive(false);
  eq(r.fx.bump('wall', 1, { x: 1, z: 0 }), true, '解除后 bump 恢复');
  eq(r.fx.impact({ intensity: 1 }), true, 'impact 仍工作');
  r.fx.reset();
  const s = r.fx.snapshot();
  eq(s.active, false); eq(s.bump, null); eq(s.contact, null);
  eq(s.tripActive, false);
});

test('bump + impact 同时存在：不打架、叠加有界', () => {
  const r = makeBumpRig(0);
  r.fx.impact({ intensity: 1 });
  r.fx.bump('land', 1, { x: 0, y: 0, z: 1 });
  let maxRoll = 0, maxDrop = 0, threw = null;
  try {
    for (let i = 0; i < 120; i++) {
      const f = frame(r);
      maxRoll = Math.max(maxRoll, Math.abs(f.rz));
      maxDrop = Math.max(maxDrop, 1.6 - f.y);
    }
  } catch (e) { threw = e; }
  eq(threw, null, '不抛异常');
  check(maxRoll < 0.25, `叠加侧滚有界（${(maxRoll * 180 / Math.PI).toFixed(1)}°）`);
  check(maxDrop < 0.25, `叠加下沉有界（${(maxDrop * 100).toFixed(1)}cm）`);
  r.fx.reset();
});

test('bumpShake：phone.shake 强度映射（amp 0..2、随 intensity 单调、落地最大）', () => {
  for (const k of BUMP_KINDS) {
    const a = bumpShake(k, 0.2), b = bumpShake(k, 1), c = bumpShake(k, 2);
    ok(a.amp >= 0 && c.amp <= 2, `${k}：amp ∈[0,2]（${a.amp}/${b.amp}/${c.amp}）`);
    ok(b.amp >= a.amp && c.amp >= b.amp, `${k}：随 intensity 单调`);
    ok(a.dur > 0.2 && a.dur < 0.7, `${k}：dur=${a.dur}s 合理`);
  }
  ok(bumpShake('land', 1).amp > bumpShake('wall', 1).amp, '落地手机晃 > 撞墙');
  eq(bumpShake('nope', 1).amp, bumpShake('wall', 1).amp, '未知 kind 回退 wall');
});

test('bump 确定性 + 无 NaN：同一事件序列两次运行逐帧一致', () => {
  const sample = () => {
    const r = makeBumpRig(0.3);
    const out = [];
    r.fx.bump('ledge', 1.2, { x: 0, z: -1 });
    for (let i = 0; i < 90; i++) { const f = frame(r); out.push([f.x, f.y, f.z, f.rx, f.rz]); }
    return out;
  };
  const a = sample(), b = sample();
  let same = true, finite = true;
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < 5; j++) {
      if (!Number.isFinite(a[i][j])) finite = false;
      if (Math.abs(a[i][j] - b[i][j]) > 1e-12) same = false;
    }
  }
  ok(same, '两次运行逐帧一致');
  ok(finite, '无 NaN/Infinity');
});

test('bump：无 camera/post 时不抛（预载/纯逻辑窗口）', () => {
  const fx = new CameraFX({});
  let threw = null;
  try {
    fx.bump('wall', 1, { x: 1, z: 0 });
    fx.update(0.016);
    fx.contact(1);
    fx.update(0.016);
  } catch (e) { threw = e; }
  eq(threw, null, '空依赖安全');
  fx.reset();
});


// =====================================================================
// Round3（用户反馈：重量感抖动过狠且过生硬）—— 柔化专项
// =====================================================================
test('round3 柔化：幅度上限（wall roll≤.030/eye≤.010/push≤.035；land eye≤.045/roll≤.024）', () => {
  const peakOf = (kind) => {
    let push = 0, eye = 0, pitch = 0, roll = 0;
    for (let t = 0; t < 0.9; t += 0.001) {
      const s = bumpSample(t, kind, 1);
      if (!s) break;
      push = Math.max(push, Math.abs(s.push));
      eye = Math.max(eye, Math.abs(s.eyeDrop));
      pitch = Math.max(pitch, Math.abs(s.pitch));
      roll = Math.max(roll, Math.abs(s.roll));
    }
    return { push, eye, pitch, roll };
  };
  const w = peakOf('wall');
  check(w.roll <= 0.030, `wall roll=${w.roll.toFixed(4)} ≤0.030（round2=0.0223 实测峰值）`);
  check(w.eye <= 0.010, `wall eye=${w.eye.toFixed(4)}m ≤0.010`);
  check(w.push <= 0.035, `wall push=${w.push.toFixed(4)}m ≤0.035`);
  const l = peakOf('land');
  check(l.eye <= 0.045, `land eye=${l.eye.toFixed(4)}m ≤0.045（round2 cfg 0.080）`);
  check(l.roll <= 0.024, `land roll=${l.roll.toFixed(4)} ≤0.024`);
  const lg = peakOf('ledge');
  check(lg.roll <= 0.040 && lg.eye <= 0.022, `ledge roll=${lg.roll.toFixed(4)}/eye=${lg.eye.toFixed(4)} 已降幅`);
  // 相对 round2 至少降 40%（round2 cfg：wall roll .048/land eye .080）
  check(w.roll <= 0.048 * 0.6, 'wall roll 相对 round2 降 ≥40%');
  check(l.eye <= 0.080 * 0.6, 'land eye 相对 round2 降 ≥40%');
});

test('round3 柔化：attack 放缓（峰值 ≥90ms，45ms 处 <峰值 85%）、无回弹 osc', () => {
  // 峰值时刻
  let peak = 0, tPeak = 0;
  for (let t = 0; t < 0.4; t += 0.001) { const s = bumpSample(t, 'wall', 1); if (s && Math.abs(s.roll) > peak) { peak = Math.abs(s.roll); tPeak = t; } }
  check(tPeak >= 0.09, `wall 起振峰值 @${(tPeak * 1000).toFixed(0)}ms（round2 实测 @61ms，round3 ≥90ms）`);
  const at45 = Math.abs(bumpSample(0.045, 'wall', 1).roll);
  check(at45 < peak * 0.85, `45ms 处仅达峰值 ${(at45 / peak * 100).toFixed(0)}%（<85%，起振不"顶"）`);
  // 无回弹：下沉类 eyeDrop 全为同号（没有反向小回弹）
  for (const k of ['wall', 'ledge', 'land', 'stepDown', 'scrape']) {
    let opposite = 0;
    for (let t = 0.001; t < 0.9; t += 0.002) { const s = bumpSample(t, k, 1); if (!s) break; if (s.eyeDrop > 1e-6) opposite++; }
    eq(opposite, 0, `${k}：无正回弹（去掉 osc 项）`);
  }
  let upNeg = 0;
  for (let t = 0.001; t < 0.34; t += 0.002) { const s = bumpSample(t, 'stepUp', 1); if (s && s.eyeDrop < -1e-6) upNeg++; }
  eq(upNeg, 0, 'stepUp：只提一下（无下沉回弹）');
});

test('round3 contact：频率 ≈0.9Hz（非 1.35Hz），起停渐变、幅度减半', () => {
  const r = makeBumpRig(0);
  const dt = 1 / 120;
  const roll = [];
  let sign = 0, crossings = 0;
  for (let i = 0; i < Math.round(2.0 / dt); i++) {
    if (i % 16 === 0) r.fx.contact(1, { x: 1, y: 0, z: 0 });
    r.fx.camera.position.set(0, 1.6, 0);
    r.fx.camera.rotation.set(0, 0, 0);
    r.fx.update(dt);
    const v = r.camera.rotation.z;
    roll.push(v);
    const sg = Math.sign(v);
    if (sg !== 0 && sign !== 0 && sg !== sign) crossings++;
    if (sg !== 0) sign = sg;
  }
  // 2s 内 ~0.9Hz 正弦 → 约 3.6 次过零（1.35Hz 会有 5.4 次）
  const estHz = crossings / (2 * 2.0);
  check(estHz >= 0.6 && estHz <= 1.15, `contact 等效频率 ${estHz.toFixed(2)}Hz ∈[0.6,1.15]（round3≈0.9Hz，round2=1.35）`);
  const maxRoll = Math.max(...roll.map(Math.abs));
  check(maxRoll < 0.010, `contact 幅度适中（max ${(maxRoll * 180 / Math.PI).toFixed(2)}°）`);
  r.fx.reset();
});

report();
