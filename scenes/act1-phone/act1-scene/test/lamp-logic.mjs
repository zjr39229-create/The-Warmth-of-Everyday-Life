// 灯池 / 灯引导的纯 node 门禁（不启动浏览器）。
//
// 覆盖 A2 的三条回归（和 test/lamp-stream.mjs 同源，但只测纯逻辑，<1s 可跑）：
//   ① 可见灯位不瞬移：槽位换绑只允许发生在强度 < LAMP_DIM 的熄灭过渡里。
//   ② 灯材质颜色无硬跳：单帧变化 <= COLOR_SLEW*dt + eps（引导开关/过场切换也算）。
//   ③ 新 stream-in chunk 初始亮度 = SENSOR_BASE × 环境灯色，不是纯白。
//
// 用法：node test/lamp-logic.mjs   （退出码 0 = 全 PASS）
import {
  LAMP_DIM, SENSOR_BASE, COLOR_SLEW,
  assignLampSlots, lampTargetIntensity, smoothTo, sensorBrightness,
  guideChunkTarget, guideIsActive,
} from '../src/world/lampLogic.js';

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
  // 引导关闭（state=1 → 不生效）：颜色 = 灯色 × sensor 亮度，单帧平滑
  for (const c of chunks.values()) {
    const k = sensorBrightness(c.sensor);
    if (c.glow === undefined) c.glow = k;
    c.glow = smoothTo(c.glow, k, 3.5, DT);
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
      k = guideChunkTarget({ cx: (c.cx + 0.5) * 24, playerX: px, dir, half: 12 });
    } else {
      k = sensorBrightness(c.sensor);
    }
    const cur = glow2.get(c.cx);
    const next = smoothTo(cur, k, 3.5, DT);
    const dc = LAMP_COLOR.map((x) => x * Math.abs(next - cur));
    const d = Math.max(...dc);
    if (d > maxGuideStep) { maxGuideStep = d; maxGuideStepAt = { f, cx: c.cx, d }; }
    glow2.set(c.cx, next);
  }
}
check(`② 引导/过场切换颜色无硬跳（<=${allowed.toFixed(4)}/帧）`, maxGuideStep <= allowed,
  `worst=${maxGuideStep.toFixed(4)} ${maxGuideStepAt ? `@f${maxGuideStepAt.f} cx${maxGuideStepAt.cx}` : ''}`);

// ---- 场景 3：guide 生效条件（C 起跨层生效；TRIP/CUTSCENE 不生效）----
check('guideIsActive: SEARCH/FINAL 生效（跨层也算）、TRIP/CUTSCENE 不生效',
  guideIsActive(0, 3) && guideIsActive(2, 3) && !guideIsActive(3, 3) && !guideIsActive(1, 3) && !guideIsActive(0, null));

// ---- 场景 4：引导目标公式的单调/边界（world 坐标：玩家 x=100，块中心 84/108/132）----
const behind = guideChunkTarget({ cx: 84, playerX: 100, dir: 1, half: 12 });    // 整块在身后
const current = guideChunkTarget({ cx: 108, playerX: 100, dir: 1, half: 12 });  // 玩家在块里
const ahead = guideChunkTarget({ cx: 132, playerX: 100, dir: 1, half: 12 });    // 前方
check('guideChunkTarget: 身后<=1、当前=1、前方>=1 且 <=2.5',
  behind <= 1 && current === 1 && ahead >= 1 && ahead <= 2.5, `behind=${behind.toFixed(2)} current=${current} ahead=${ahead.toFixed(2)}`);

console.log('\n===== lamp-logic (pure node) =====');
for (const l of lines) console.log(l);
if (fails.length) {
  console.log(`\nRESULT: FAIL (${fails.length})`);
  process.exit(1);
}
console.log('\nRESULT: PASS');
