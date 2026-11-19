// 光球"无 FINAL / 无 sink / 无 trip"语义门禁（纯 node，不碰浏览器）。
//
// 旧版 orb-trip.mjs 验证的是已删除的旧需求："光球沉进楼梯口 + 玩家进楼梯井 → 光球触发 trip"
// （用户 2026-11-13 已取消 FINAL/sink；trip 的唯一触发点是 director：t≥120s + isOnStairs）。
// 新门禁保证光球侧**没有任何 trip/终点语义**，只有"过场停等 + 姿态下沉"：
//   ① snapshot/状态里不存在 sink/sunk/FINAL/trip 字段；
//   ② presence.reason 永不出现 final/sink/trip；
//   ③ hold('sink') 只暂停前进（不推进游标、不改终点），到时自动恢复；
//   ④ hide() 后不再起飞，也不产生任何 trip 事件；
//   ⑤ 持续 30s 跟随不会出现"停在固定终点/沉底"（游标 serial 单调增长）。
//
// 用法：node test/orb-trip.mjs
import { OrbCore, ST } from '../src/world/orbLogic.js';
import { nearestNode, nextNode } from '../src/world/topo.js';
import { advanceCursor, cursorPoint, ORB_H } from '../src/world/orbRoute.js';
import { CFG } from '../src/config.js';
import { test, check, report } from './unit/_lib.mjs';

const DT = 1 / 60;
const FLOOR_H = CFG.floorH;
const EYE = CFG.eyeHeight;

function makeWalker(x, z, feet) {
  return {
    pos: { x, z }, feet, yaw: 0, pitch: 0, vel: { x: 0, z: 0 }, eye: feet + EYE,
    cursor: { node: nearestNode({ x, z, feet }), next: null, skip: false, nextSkip: false, t: 0 },
  };
}
function stepWalker(p, dt) {
  advanceCursor(p.cursor, 1, 2.55 * dt, nextNode);
  const q = cursorPoint(p.cursor);
  const bx = p.pos.x, bz = p.pos.z;
  p.pos.x = q.x; p.pos.z = q.z; p.feet = q.y - ORB_H; p.eye = p.feet + EYE;
  const dx = p.pos.x - bx, dz = p.pos.z - bz, d = Math.hypot(dx, dz);
  if (d > 1e-9) { p.vel.x = dx / d * 2.55; p.vel.z = dz / d * 2.55; } else { p.vel.x = 0; p.vel.z = 0; }
}
function lookAt(p, core) {
  const dx = core.pos.x - p.pos.x, dz = core.pos.z - p.pos.z, dy = core.pos.y - p.eye;
  const flat = Math.hypot(dx, dz) || 1;
  p.yaw = Math.atan2(-dx, -dz);
  p.pitch = Math.atan2(dy, flat);
}
function newCore() { return new OrbCore({ seed: 20261117 }); }

test('① 状态/快照里没有 sink/sunk/FINAL/trip 语义', () => {
  const core = newCore();
  const p = makeWalker(12, 12, 4 * FLOOR_H);
  core.bindPlayer(p); core.spawnAhead(p);
  for (let i = 0; i < 60; i++) { stepWalker(p, DT); lookAt(p, core); core.step(DT, { player: p }); }
  const snap = JSON.stringify(core.snapshot());
  for (const bad of ['sink', 'sunk', 'FINAL', 'final', 'trip']) {
    check(`snapshot 不含 "${bad}"`, !snap.includes(bad), bad);
  }
  check('状态只含新枚举', Object.values(ST).includes(core.state), core.state);
  check('snapshot.state === core.state', core.snapshot().state === core.state);
});

test('② presence.reason 永不出现 final/sink/trip', () => {
  const core = newCore();
  const p = makeWalker(12, 12, 4 * FLOOR_H);
  core.bindPlayer(p); core.spawnAhead(p);
  const bad = [];
  for (let i = 0; i < 60 * 20; i++) {
    stepWalker(p, DT); lookAt(p, core); core.step(DT, { player: p });
    const r = core.presence.reason;
    if (r && /final|sink|trip/i.test(r)) bad.push(r);
  }
  check('20s 内 reason 无 final/sink/trip', bad.length === 0, bad.slice(0, 3).join(','));
});

test("③ hold('sink') 只暂停前进：不推进游标、到时恢复", () => {
  const core = newCore();
  const p = makeWalker(12, 12, 4 * FLOOR_H);
  core.bindPlayer(p); core.spawnAhead(p);
  // 先进入 FLY
  let flying = false;
  for (let i = 0; i < 180 && !flying; i++) { stepWalker(p, DT); lookAt(p, core); flying = core.step(DT, { player: p }).presence.state === ST.FLY; }
  check('前置：已进入 FLY', flying);
  const serial0 = core.serial, arc0 = core.totalArc;
  core.hold(0.8, 'sink');
  const states = [];
  for (let i = 0; i < 30; i++) { p.vel.x = 0; p.vel.z = 0; lookAt(p, core); const d = core.step(DT, { player: p }); states.push(d.presence.state); }
  check('hold 期间游标不推进', core.serial === serial0 && Math.abs(core.totalArc - arc0) < 0.02,
    `serial ${serial0}→${core.serial} arc ${arc0.toFixed(2)}→${core.totalArc.toFixed(2)}`);
  check('hold 期间状态仍合法（无 FINAL/sink 态）', states.every((s) => Object.values(ST).includes(s)), JSON.stringify([...new Set(states)]));
  // hold 结束后（玩家继续走+看）能恢复飞行
  let resumed = false;
  for (let i = 0; i < 120 && !resumed; i++) {
    stepWalker(p, DT); lookAt(p, core);
    resumed = core.step(DT, { player: p }).presence.state === ST.FLY;
  }
  check('hold 结束后可继续飞', resumed, core.presence.state);
});

test('④ hide() 后不起飞、无 trip 事件', () => {
  const core = newCore();
  const p = makeWalker(12, 12, 4 * FLOOR_H);
  core.bindPlayer(p); core.spawnAhead(p);
  core.hide();
  for (let i = 0; i < 120; i++) { stepWalker(p, DT); lookAt(p, core); core.step(DT, { player: p }); }
  check('hide 后 state=HIDDEN', core.state === ST.HIDDEN, core.state);
  check('hide 后从不起飞', core.presence.flightCount === 0, String(core.presence.flightCount));
  check('hide 后无 trip 副作用（总弧长不变）', core.totalArc === 0, String(core.totalArc));
});

test('⑤ 30s 跟随不会停在 fixed 终点：游标 serial 单调增长', () => {
  const core = newCore();
  const p = makeWalker(12, 12, 4 * FLOOR_H);
  core.bindPlayer(p); core.spawnAhead(p);
  let lastSerial = -1, back = 0;
  for (let i = 0; i < 60 * 30; i++) {
    stepWalker(p, DT); lookAt(p, core);
    core.step(DT, { player: p });
    if (core.serial < lastSerial) back++;
    lastSerial = core.serial;
  }
  check('serial 单调不减', back === 0, `back=${back}`);
  check('30s 内推进 ≥20 个节点（没有停在终点）', core.serial >= 20, `serial=${core.serial}`);
  check('没有"sunk"状态字段', !('sunk' in core) && core.state !== 'sunk', String(core.state));
});

report();
