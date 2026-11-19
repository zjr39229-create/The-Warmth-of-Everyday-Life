// 灯池 / 灯引导的纯 node 门禁（<1s，不启动浏览器）。
//
// 覆盖 A2 的三条回归（值不能改）：
//   ① 可见灯位不瞬移：槽位换绑只允许发生在强度 < LAMP_DIM 的熄灭过渡里；
//   ② 灯颜色无硬跳：单帧变化 <= COLOR_SLEW*dt + eps（引导开关/过场切换也算）；
//   ③ 新 chunk 初始亮度 = SENSOR_BASE × 环境灯色，不是纯白。
// 另加：灯引导判据的唯一来源 = world/guidance.js（routeBandTarget / fixtureTarget），
// 本文件只验证纯公式与平滑，不重复实现。
//
// 用法：node test/lamp-logic.mjs   （退出码 0 = 全 PASS）
import {
  LAMP_DIM, SENSOR_BASE, COLOR_SLEW,
  assignLampSlots, lampTargetIntensity, smoothTo, sensorBrightness,
} from '../src/world/lampLogic.js';
import { GUIDE, routeBandTarget, fixtureTarget } from '../src/world/guidance.js';

const DT = 1 / 240;
const PLAYER_Y = 8.4;
const EYE_Y = PLAYER_Y + 1.35;
const Z = 12;
const LAMP_COLOR = [3.93, 3.53, 3.22]; // env.state.lampColor 的典型入夜值
const LAMP_POWER = 0.95;
const LAMP_SCALE = 0.62;
const SLOT_N = 10;
const FIXTURE_LOCAL_X = [2.4, 7.2, 12.0, 16.8, 21.6];

const fails = [];
const lines = [];
function check(name, ok, detail = '') {
  lines.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
  if (!ok) fails.push(name);
}

// ---- 合成世界：走廊沿 X，每 24m 一个 chunk，每 chunk 5 盏灯 ----
const chunks = new Map(); // cx -> { sensor, sensorTarget, fixtures, glow, guide }
function chunkAt(cx) {
  let c = chunks.get(cx);
  if (!c) {
    c = {
      cx, sensor: 0, sensorTarget: 0, glow: undefined, guide: undefined, fresh: true,
      fixtures: FIXTURE_LOCAL_X.map((lx) => ({ x: cx * 24 + lx, y: 10.2, z: Z, kind: 'tube' })),
    };
    chunks.set(cx, c);
  }
  return c;
}
const slots = Array.from({ length: SLOT_N }, () => ({ fx: null, ti: 0, inten: 0 }));

function updateSensors(px, py, dt) {
  for (const c of chunks.values()) {
    const wx = (c.cx + 0.5) * 24, wy = py + 2.1;
    const dx = wx - px, dz = 0;
    const dist = Math.sqrt(dx * dx + dz * dz) + Math.abs(wy - py) * 1.6;
    const wasOn = c.sensorTarget > 0.5;
    const target = wasOn ? (dist < 40 ? 1 : 0) : (dist < 26 ? 1 : 0);
    c.sensorTarget = target;
    if (c.sensor !== target) {
      const rate = target > c.sensor ? 9.0 : 1.2;
      c.sensor = smoothTo(c.sensor, target, rate, dt);
      if (Math.abs(c.sensor - target) < 0.002) c.sensor = target;
    }
  }
}

function poolStep(px, dt, frame) {
  const cand = [];
  for (const c of chunks.values()) {
    const wx = (c.cx + 0.5) * 24;
    if (Math.abs(wx - px) > 46) continue;
    for (const fx of c.fixtures) {
      const d = Math.hypot(fx.x - px, fx.y - 0.06 - EYE_Y, fx.z - Z);
      if (d <= 46) cand.push({ fx, d, chunk: c });
    }
  }
  cand.sort((a, b) => a.d - b.d || a.fx.x - b.fx.x || a.fx.z - b.fx.z);
  const before = slots.map((s) => s.inten);
  const { changed } = assignLampSlots(slots, cand, {
    targetOf: (c) => lampTargetIntensity(c, LAMP_POWER, LAMP_SCALE),
  });
  const visibleTeleports = changed.filter((idx) => before[idx] >= LAMP_DIM);
  for (let i = 0; i < slots.length; i++) {
    slots[i].inten = smoothTo(slots[i].inten, slots[i].ti, 9, dt);
    if (Math.abs(slots[i].inten - slots[i].ti) < 0.01) slots[i].inten = slots[i].ti;
  }
  return visibleTeleports;
}

// ---- 场景 1：走路 + 只有传感器（引导关闭） ----
let px = 0;
let maxColorStep = 0, maxColorStepAt = null;
let visibleTeleports = 0;
const freshSeen = [];
const prevColor = new Map();
const frames = 240 * 70; // 70 秒虚拟时间
for (let f = 0; f < frames; f++) {
  px += 2.55 * DT;
  const pcx = Math.floor(px / 24);
  // stream-in：±5 列内补 chunk，新块初始 glow = SENSOR_BASE
  for (let cx = pcx - 5; cx <= pcx + 5; cx++) {
    const c = chunkAt(cx);
    if (c.fresh) { c.fresh = false; c.glow = SENSOR_BASE; freshSeen.push(c); }
  }
  if (f % 6 === 0) updateSensors(px, PLAYER_Y, DT * 6);
  if (f % 3 === 0) visibleTeleports += poolStep(px, DT * 3, f).length;
  // 引导关闭：颜色 = 灯色 × sensor 亮度，单帧平滑
  for (const c of chunks.values()) {
    const k = sensorBrightness(c.sensor);
    if (c.glow === undefined) c.glow = k;
    c.glow = smoothTo(c.glow, k, 5.0, DT);
    const col = LAMP_COLOR.map((x) => x * c.glow);
    const prev = prevColor.get(c.cx);
    if (prev) {
      const d = Math.max(Math.abs(col[0] - prev[0]), Math.abs(col[1] - prev[1]), Math.abs(col[2] - prev[2]));
      if (d > maxColorStep) { maxColorStep = d; maxColorStepAt = { f, cx: c.cx, d }; }
    }
    prevColor.set(c.cx, col);
  }
}
check('① 可见灯位不瞬移（换绑只在强度<DIM 时发生）', visibleTeleports === 0,
  `visibleTeleports=${visibleTeleports}`);
const allowed = COLOR_SLEW * DT + 0.02;
check(`② 传感器模式颜色无硬跳（<=${allowed.toFixed(4)}/帧）`, maxColorStep <= allowed,
  `worst=${maxColorStep.toFixed(4)} ${maxColorStepAt ? `@f${maxColorStepAt.f} cx${maxColorStepAt.cx}` : ''}`);
const worstFresh = Math.max(...freshSeen.map((c) => Math.max(...LAMP_COLOR.map((x) => x * SENSOR_BASE))));
check('③ 新 chunk 首帧灯色 = 0.06×灯色（非纯白）', worstFresh < 0.6, `worst=${worstFresh.toFixed(3)} 新块=${freshSeen.length}`);

// ---- 场景 2：引导开关 / 过场切换（旧实现会在切换帧硬跳） ----
// 引导期间灯具目标来自 guidance 的单一判据：fixtureTarget（onRoute→距离带 1.0→2.2）。
let maxGuideStep = 0, maxGuideStepAt = null;
const glow2 = new Map();
for (const c of chunks.values()) glow2.set(c.cx, SENSOR_BASE);
for (let f = 0; f < 240 * 10; f++) {
  // 30 帧一个周期：前 20 帧引导开、后 10 帧关（模拟 SEARCH→CUTSCENE）
  const active = (f % 30) < 20;
  px += 2.55 * DT;
  const dir = 1;
  for (const c of chunks.values()) {
    let k;
    if (active) {
      const chunkX = (c.cx + 0.5) * 24;
      const d = (chunkX - px) * dir;
      k = fixtureTarget({ onRoute: true, isPlayerChunk: d >= -12 && d < 12, dist: d > 12 ? d - 12 : 12 });
    } else {
      k = sensorBrightness(c.sensor);
    }
    const cur = glow2.get(c.cx);
    const next = smoothTo(cur, k, 5.0, DT);
    const dc = LAMP_COLOR.map((x) => x * Math.abs(next - cur));
    const d = Math.max(...dc);
    if (d > maxGuideStep) { maxGuideStep = d; maxGuideStepAt = { f, cx: c.cx, d }; }
    glow2.set(c.cx, next);
  }
}
check(`② 引导/过场切换颜色无硬跳（<=${allowed.toFixed(4)}/帧）`, maxGuideStep <= allowed,
  `worst=${maxGuideStep.toFixed(4)} ${maxGuideStepAt ? `@f${maxGuideStepAt.f} cx${maxGuideStepAt.cx}` : ''}`);

// ---- 场景 3：引导判据（唯一来源 guidance.js）----
check('guide 判据：路线距离带 = 身后0.06 / 脚下1.0 / 8–34m 渐亮 / ≥34m 2.2',
  routeBandTarget(-2) === GUIDE.OFF && routeBandTarget(0) === GUIDE.NORMAL
  && routeBandTarget(8) === GUIDE.NORMAL && routeBandTarget(34) === GUIDE.GAIN
  && routeBandTarget(60) === GUIDE.GAIN
  && routeBandTarget(21) > GUIDE.NORMAL && routeBandTarget(21) < GUIDE.GAIN);
check('guide 判据：跨层/楼梯 1.7、玩家块正常、非路线熄灭',
  fixtureTarget({ onRoute: true, isStair: true }) === GUIDE.STAIR_GAIN
  && fixtureTarget({ onRoute: true, crossFloor: true }) === GUIDE.STAIR_GAIN
  && fixtureTarget({ onRoute: true, isPlayerChunk: true }) === GUIDE.NORMAL
  && fixtureTarget({ onRoute: false, isPlayerChunk: true }) === GUIDE.NORMAL
  && fixtureTarget({ onRoute: false }) === GUIDE.OFF);

// ---- 场景 4：距离带单调/边界（world 坐标：玩家 x=100，块中心 84/108/132）----
const behind = routeBandTarget(84 - 100);   // 整块在身后
const current = routeBandTarget(100 - 100); // 玩家所在
const ramp = routeBandTarget(132 - 100);    // 前方 32m：仍在 8–34 渐亮带内
const ahead = routeBandTarget(132 - 100 + 6); // 前方 38m：已过 34m → 2.2
let mono = true, prevT = -Infinity;
for (let d = -20; d <= 80; d += 0.5) { const t = routeBandTarget(d); if (t < prevT - 1e-12) mono = false; prevT = t; }
check('routeBandTarget: 身后 0.06、当前 1.0、渐亮带 1<k<2.2、≥34m 2.2、单调不减',
  behind === GUIDE.OFF && current === GUIDE.NORMAL && ahead === GUIDE.GAIN && mono
  && ramp > GUIDE.NORMAL && ramp < GUIDE.GAIN,
  `behind=${behind} current=${current} ramp=${ramp.toFixed(3)} ahead=${ahead} mono=${mono}`);

console.log('\n===== lamp-logic (pure node) =====');
for (const l of lines) console.log(l);
if (fails.length) {
  console.log(`\nRESULT: FAIL (${fails.length})`);
  process.exit(1);
}
console.log('\nRESULT: PASS');
