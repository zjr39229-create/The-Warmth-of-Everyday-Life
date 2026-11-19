// WS4 · guidance / lampRig 纯 node 门禁（合成 world + 合成路线）
//
// 覆盖（对应契约 §6 + DESIGN v2 §3 引导原则）：
//   ① 路线灯全亮：玩家块 1.0 / 前方 8–34m 渐亮到 2.2 / 更远也是 2.2 / 身后与非路线 0.06
//   ② 跨层与楼梯段 1.7×；楼梯 chunk 的装饰发光不被压暗
//   ③ 颜色按真实 dt 平滑：任一帧任一顶点色变化 ≤ COLOR_SLEW*dt（含路线突变 / 环境灯色突变）
//   ④ seek(t) 确定性重建（与同输入的新实例逐字节一致，无历史依赖）
//   ⑤ pause/resume 幂等：pause 立即清空气墙/雾封，灯回 sensor 基线；resume 恢复
//   ⑥ 空气墙只封身后：离玩家 ≥18m、不在玩家所在块、z 不进入楼梯口（≤13.55）、
//      玩家在楼梯上 / 无路线时清空；锚定列只随前进向后跳（后退时墙不跟着跑）
//   ⑦ 新 chunk 首帧不白闪（直接 snap 到目标亮度）
//   ⑧ setUrgency(0..1)：NaN/越界钳制；urgency 越高路线灯越早亮到 2.2
//
// 用法：node test/unit/world-guidance.mjs
import { test, check, eq, near, ok, between, report } from './_lib.mjs';
import { Guidance, GUIDE, routeBandTarget, fixtureTarget, sanitizeDt } from '../../src/world/guidance.js';
import { sensorBrightness, COLOR_SLEW } from '../../src/world/lampLogic.js';
import { guideState } from '../../src/world/guideState.js';
import { walkNodes } from '../../src/world/topo.js';
import { buildRoute } from '../../src/world/orbRoute.js';

const CH = 24;
const FH = 4.2;
const Z = 12;
const DT = 1 / 60;
const ENV = { state: { lampColor: { r: 3.9, g: 3.5, b: 3.2 } } };

// ---------------------------------------------------------------------------
// 合成 world（与 stream.World 的灯数据结构同构：fixtures + lampColorAttr/Base + owner）
// ---------------------------------------------------------------------------
function fakeColor(r = 1, g = 1, b = 1) {
  return {
    r, g, b,
    copy(src) { this.r = src.r; this.g = src.g; this.b = src.b; return this; },
  };
}

function corridorFixtures(cx, f) {
  const ox = (cx + 0.5) * CH;
  const lx = [-9.6, -4.8, 0, 4.8, 9.6];
  return lx.map((d) => ({ x: ox + d, y: f * FH + 3.0, z: Z, len: 1.3, kind: 'tube', ghost: false, hasGeometry: true, ownedVerts: 24 }));
}

function makeWorld() {
  const world = {
    chunks: new Map(),
    onStairs: false,
    isOnStairs() { return this.onStairs; },
  };
  return world;
}

function addChunk(world, cx, f, opts = {}) {
  const fixtures = opts.fixtures || corridorFixtures(cx, f);
  const nV = fixtures.length * 24;
  const attr = { array: new Float32Array(nV * 3).fill(1), count: nV, needsUpdate: false };
  const base = new Float32Array(attr.array);
  const owner = new Int16Array(nV).fill(-1);
  for (let i = 0; i < fixtures.length; i++) for (let v = i * 24; v < (i + 1) * 24; v++) owner[v] = i;
  const rec = {
    cx, cz: 0, f,
    wx: (cx + 0.5) * CH, wz: Z, wy: (f + 0.5) * FH,
    type: opts.type || 'window',
    sensor: opts.sensor ?? 0,
    sensorTarget: opts.sensor ?? 0,
    fixtures,
    hasLamp: true,
    lampMaterial: { color: fakeColor() },
    lampColorAttr: attr,
    lampColorBase: base,
    lampVertexCount: nV,
    lampVertexOwner: owner,
    lampState: null,
    colliders: [],
  };
  world.chunks.set(cx + ',0,' + f, rec);
  return rec;
}

function makePlayer(x, feet = 3 * FH, z = Z) {
  return { pos: { x, y: feet, z }, feet };
}

function corridorPath(cx0, cx1, f) {
  const out = [];
  for (let cx = cx0; cx <= cx1; cx++) out.push({ cx, f, x: (cx + 0.5) * CH, y: f * FH, z: Z, kind: 'corridor' });
  return out;
}

/** 前进路线（含楼梯下跨层）：f → 楼梯列 → f-1 走廊 */
function stairPath(cx0, stairCx, cx1, f) {
  const out = corridorPath(cx0, stairCx, f);
  const x = (stairCx + 0.5) * CH;
  out.push({ cx: stairCx, f, x, y: f * FH, z: 13.75, kind: 'landing' });
  out.push({ cx: stairCx, f, x: x + 1.13, y: f * FH - 0.9, z: 16.5, kind: 'flight' });
  out.push({ cx: stairCx, f, x: x - 1.13, y: f * FH - 2.1, z: 18.0, kind: 'mid' });
  out.push({ cx: stairCx, f: f - 1, x, y: (f - 1) * FH, z: 13.75, kind: 'lowerLanding' });
  for (let cx = stairCx; cx <= cx1; cx++) out.push({ cx, f: f - 1, x: (cx + 0.5) * CH, y: (f - 1) * FH, z: Z, kind: 'corridor' });
  return out;
}

/** 与 layout.isStairColumn 一致：cx mod 9 == 4 是 atrium（优先），否则 cx mod 6 ∈ {1,4} 为楼梯列 */
function isStairCol(cx) {
  const m = ((cx % 9) + 9) % 9;
  if (m === 4) return false;
  const s = ((cx % 6) + 6) % 6;
  return s === 1 || s === 4;
}

/** 稳定收敛：跑 n 帧 */
function settle(g, path, n = 200, dt = DT) {
  for (let i = 0; i < n; i++) g.update(dt, { path });
}

/** 稳定收敛（7-a 光球方向模式）：每帧传 orb + orb.path */
function settleOrb(g, orb, n = 200, dt = DT) {
  for (let i = 0; i < n; i++) g.update(dt, { orb, path: orb.path });
}

/** 最小 orb 桩（guidance 只读 .pos/.state/.path）：默认沿 +dir x 方向 40m 折线 */
function makeOrb({ x, y, z, dir = 1, state = 'FLY', path = null, len = 40, step = 4 }) {
  const pts = path || [];
  if (!path) for (let s = 0; s <= len; s += step) pts.push({ x: x + dir * s, y, z });
  return { state, pos: { x, y, z }, path: pts };
}
/** 以 orb.pos 为起点、反方向 40m 的 path（测掉头/转向） */
function reversedOrb(orb) {
  const pos = orb.pos;
  const pts = [];
  for (let s = 0; s <= 40; s += 4) pts.push({ x: pos.x - s, y: pos.y, z: pos.z });
  return { state: orb.state, pos, path: pts };
}
/** 取某个 chunk 全部 fixture 的目标值 */
function targetsAt(world, key) { return targetsOf(world.chunks.get(key)); }

function targetsOf(rec) { return Array.from(rec.lampState.targets); }
function glowsOf(rec) { return Array.from(rec.lampState.glow); }
function allNear(arr, want, eps = 1e-3) { return arr.length > 0 && arr.every((v) => Math.abs(v - want) <= eps); }
function maxArrDelta(a, b) {
  let m = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) { const d = Math.abs(a[i] - b[i]); if (d > m) m = d; }
  return m;
}

// ---------------------------------------------------------------------------
// ① 路线灯全亮 / 身后与非路线熄灭
// ---------------------------------------------------------------------------
test('① 路线灯：玩家块 1.0、前方 8–34m 渐亮到 2.2、更远 2.2、身后/非路线 0.06', () => {
  const world = makeWorld();
  for (let cx = 0; cx <= 9; cx++) addChunk(world, cx, 3);
  const player = makePlayer(60); // cx=2 中心
  const g = new Guidance({ world, player, env: ENV });
  const path = corridorPath(2, 9, 3);
  settle(g, path);
  const cur = world.chunks.get('2,0,3');
  const ahead = world.chunks.get('3,0,3');
  const far = world.chunks.get('4,0,3');
  const behind = world.chunks.get('1,0,3');
  // 玩家所在块：全部 1.0（targets 是 Float32Array，用容差比较）
  check('① 玩家块正常 1.0', allNear(targetsOf(cur), GUIDE.NORMAL), JSON.stringify(targetsOf(cur)));
  // 前方 chunk（d = 24 + offset ∈ 14.4..33.6）：在 1.0→2.2 之间且随距离单调
  const aT = targetsOf(ahead);
  check('① 前方 8–34m 渐亮（1.0 < t < 2.2 且单调）',
    aT.every((t) => t > GUIDE.NORMAL && t < GUIDE.GAIN) && aT.every((t, i) => i === 0 || t >= aT[i - 1]),
    JSON.stringify(aT));
  // 更远 chunk（d ∈ 38.4..48）→ 直接 2.2
  check('① 前方 >34m 全亮 2.2', allNear(targetsOf(far), GUIDE.GAIN), JSON.stringify(targetsOf(far)));
  check('① 非路线（身后）熄灭 0.06', allNear(targetsOf(behind), GUIDE.OFF), JSON.stringify(targetsOf(behind)));
  // 收敛后的当前亮度 = 目标（1–2s 内基本到位）
  const gl = glowsOf(ahead);
  check('① 亮度在 2s 内收敛到目标（±0.02）', gl.every((v, i) => Math.abs(v - aT[i]) < 0.02), JSON.stringify(gl));
  // 灯材质色 = 环境灯色（唯一写入口写的是它）
  const c = ahead.lampMaterial.color;
  near(c.r, 3.9, 1e-6, '① 材质色 r = 环境灯色 r');
  near(c.g, 3.5, 1e-6, '① 材质色 g = 环境灯色 g');
  near(c.b, 3.2, 1e-6, '① 材质色 b = 环境灯色 b');
  // 顶点色 = base × glow（抽查第一盏灯第一个顶点）
  const attr = ahead.lampColorAttr.array;
  near(attr[0], aT[0], 0.03, '① 顶点色 = base×glow');
  ok(ahead.lampColorAttr.needsUpdate === true, '① 有变化时置 needsUpdate');
  // 收敛后不再写（热路径零写入）
  for (const rec of world.chunks.values()) rec.lampColorAttr.needsUpdate = false;
  settle(g, path, 3);
  const wrote = [...world.chunks.values()].filter((r) => r.lampColorAttr.needsUpdate).length;
  eq(wrote, 0, '① 收敛后不再重复写顶点色');
  // snapshot 结构
  const snap = g.snapshot();
  ok(snap && Array.isArray(snap.route) && Array.isArray(snap.airWalls) && Array.isArray(snap.path) && snap.lamps, '① snapshot 含 route/airWalls/path/lamps');
  JSON.stringify(snap);
});

// ---------------------------------------------------------------------------
// ② 跨层 / 楼梯段 1.7；楼梯装饰发光不压暗
// ---------------------------------------------------------------------------
test('② 跨层/楼梯 1.7×，非路线楼梯不误亮，楼梯 chunk 装饰不压暗', () => {
  const world = makeWorld();
  for (let cx = 0; cx <= 9; cx++) addChunk(world, cx, 3, { type: cx === 5 ? 'stair' : 'window' });
  addChunk(world, 5, 2, { type: 'stair' });   // 跨层路线 chunk
  addChunk(world, 6, 2, { type: 'window' });  // 跨层路线 chunk（路径继续向前）
  addChunk(world, 9, 2, { type: 'window' });  // 跨层非路线 chunk
  addChunk(world, 8, 3, { type: 'stair' });   // 非路线楼梯 chunk
  const player = makePlayer(60);
  const g = new Guidance({ world, player, env: ENV });
  const path = stairPath(2, 5, 7, 3);
  settle(g, path);
  const stairSameFloor = world.chunks.get('5,0,3');
  const belowRoute = world.chunks.get('5,0,2');
  const belowRoute2 = world.chunks.get('6,0,2');
  const belowOff = world.chunks.get('9,0,2');
  const offStair = world.chunks.get('8,0,3');
  check('② 同层楼梯段 1.7', allNear(targetsOf(stairSameFloor), GUIDE.STAIR_GAIN), JSON.stringify(targetsOf(stairSameFloor)));
  check('② 跨层路线段 1.7', allNear(targetsOf(belowRoute), GUIDE.STAIR_GAIN), JSON.stringify(targetsOf(belowRoute)));
  check('② 跨层路线段（继续向前）1.7', allNear(targetsOf(belowRoute2), GUIDE.STAIR_GAIN), JSON.stringify(targetsOf(belowRoute2)));
  check('② 跨层非路线 0.06', allNear(targetsOf(belowOff), GUIDE.OFF), JSON.stringify(targetsOf(belowOff)));
  check('② 非路线楼梯 chunk 不误亮（0.06）', allNear(targetsOf(offStair), GUIDE.OFF), JSON.stringify(targetsOf(offStair)));
  eq(stairSameFloor.lampState.decorTarget, GUIDE.STAIR_DECOR, '② 楼梯 chunk 装饰目标 = 1.0（不压暗踏面前缘）');
  eq(belowOff.lampState.decorTarget, GUIDE.DECOR, '② 普通 chunk 装饰目标 = 0.35');
  // 玩家站在楼梯 chunk 里（玩家块 + 楼梯）→ 1.7
  const p2 = makePlayer((5 + 0.5) * CH, 3 * FH, 14.0);
  const world2 = makeWorld();
  for (let cx = 3; cx <= 7; cx++) addChunk(world2, cx, 3, { type: cx === 5 ? 'stair' : 'window' });
  const g2 = new Guidance({ world: world2, player: p2, env: ENV });
  settle(g2, corridorPath(4, 7, 3));
  const stairPlayerChunk = world2.chunks.get('5,0,3');
  check('② 玩家站在楼梯块 → 1.7（台阶可读，U37）', allNear(targetsOf(stairPlayerChunk), GUIDE.STAIR_GAIN), JSON.stringify(targetsOf(stairPlayerChunk)));
});

// ---------------------------------------------------------------------------
// ③ 颜色按真实 dt 平滑：单帧 ≤ COLOR_SLEW*dt（含路线突变 / 环境灯色突变）
// ---------------------------------------------------------------------------
test('③ 无硬跳：任一帧任一顶点色变化 ≤ COLOR_SLEW*dt（路线突变 + 灯色突变 + 走路）', () => {
  const world = makeWorld();
  for (let cx = 0; cx <= 14; cx++) addChunk(world, cx, 3);
  const player = makePlayer(30);
  const env = { state: { lampColor: { r: 3.9, g: 3.5, b: 3.2 } } };
  const g = new Guidance({ world, player, env });
  const prev = new Map();
  let maxD = 0, maxMatD = 0, at = null;
  const recordPrev = () => {
    for (const [key, rec] of world.chunks) {
      const a = rec.lampColorAttr.array;
      if (!prev.has(key)) { prev.set(key, { a: new Float32Array(a), m: { r: rec.lampMaterial.color.r, g: rec.lampMaterial.color.g, b: rec.lampMaterial.color.b } }); continue; }
      const p = prev.get(key);
      const d = maxArrDelta(a, p.a);
      const md = Math.max(
        Math.abs(rec.lampMaterial.color.r - p.m.r),
        Math.abs(rec.lampMaterial.color.g - p.m.g),
        Math.abs(rec.lampMaterial.color.b - p.m.b),
      );
      if (d > maxD) { maxD = d; at = { frame: frameNo, key, dt: DT }; }
      if (md > maxMatD) maxMatD = md;
      p.a.set(a); p.m.r = rec.lampMaterial.color.r; p.m.g = rec.lampMaterial.color.g; p.m.b = rec.lampMaterial.color.b;
    }
  };
  let frameNo = 0;
  const allow = COLOR_SLEW * DT + 1e-3;
  for (; frameNo < 180; frameNo++) {
    // 走路：2.55 m/s
    player.pos.x += 2.55 * DT;
    player.feet = 3 * FH;
    // 前 60 帧路线前进；60 帧时路线突变（反向 + 跨层）；120 帧时灯色从黄昏切夜景
    let path;
    if (frameNo < 60) path = corridorPath(Math.floor(player.pos.x / CH), Math.floor(player.pos.x / CH) + 7, 3);
    else if (frameNo < 120) path = stairPath(Math.floor(player.pos.x / CH), Math.floor(player.pos.x / CH) + 2, Math.floor(player.pos.x / CH) + 8, 3);
    else path = corridorPath(Math.floor(player.pos.x / CH) - 3, Math.floor(player.pos.x / CH) + 6, 3);
    if (frameNo === 120) { env.state.lampColor = { r: 0.4, g: 0.5, b: 0.8 }; }
    g.update(DT, { path });
    recordPrev();
    if (maxD > allow) break;
  }
  check(`③ 顶点色单帧变化 ≤ ${allow.toFixed(4)}`, maxD <= allow, `worst=${maxD.toFixed(4)} @${JSON.stringify(at)}`);
  check(`③ 材质色单帧变化 ≤ ${allow.toFixed(4)}`, maxMatD <= allow, `worst=${maxMatD.toFixed(4)}`);
  // stride 安全：大 dt（0.1s）也不越界
  const g2 = new Guidance({ world, player, env });
  g2.update(0.1, { path: corridorPath(0, 6, 3) });
  const rec = world.chunks.get('0,0,3');
  const before = new Float32Array(rec.lampColorAttr.array);
  g2.update(0.1, { path: corridorPath(-4, 2, 3) }); // 路线整体反向 → 目标大幅跳变
  const d2 = maxArrDelta(rec.lampColorAttr.array, before);
  check('③ dt=0.1 时单帧变化 ≤ COLOR_SLEW*0.1', d2 <= COLOR_SLEW * 0.1 + 1e-3, `d=${d2.toFixed(4)}`);
});

// ---------------------------------------------------------------------------
// ④ seek(t) 确定性重建
// ---------------------------------------------------------------------------
test('④ seek(t) 确定性重建：同输入新实例逐字节一致（无历史依赖）', () => {
  const build = () => {
    const world = makeWorld();
    for (let cx = 0; cx <= 9; cx++) addChunk(world, cx, 3);
    return world;
  };
  const path = corridorPath(2, 8, 3);
  const w1 = build();
  const g1 = new Guidance({ world: w1, player: makePlayer(60), env: ENV });
  // 先把它搅乱：走一段、换路线、暂停再恢复
  for (let i = 0; i < 50; i++) g1.update(DT, { path: corridorPath(2, 5, 3) });
  g1.pause(); g1.update(DT, { path }); g1.resume();
  g1.seek(0);
  g1.update(DT, { path });
  const w2 = build();
  const g2 = new Guidance({ world: w2, player: makePlayer(60), env: ENV });
  g2.seek(0);
  g2.update(DT, { path });
  let equal = true, worst = 0;
  for (const [key, rec] of w1.chunks) {
    const rec2 = w2.chunks.get(key);
    if (!rec2) { equal = false; break; }
    const d = maxArrDelta(rec.lampColorAttr.array, rec2.lampColorAttr.array);
    if (d > 1e-4) { equal = false; worst = d; break; }
    if (Math.abs(rec.lampMaterial.color.r - rec2.lampMaterial.color.r) > 1e-4) { equal = false; break; }
  }
  check('④ seek 后两次重建逐字节一致', equal, `worst=${worst}`);
  // frames 是历史计数、lamps.wrote* 是上一帧统计，都不属于"可重建状态"；其余字段必须完全一致
  const strip = (s) => {
    const o = JSON.parse(JSON.stringify(s));
    delete o.frames;
    if (o.lamps) { delete o.lamps.wroteChunks; delete o.lamps.wroteVerts; }
    return JSON.stringify(o);
  };
  eq(strip(g1.snapshot()), strip(g2.snapshot()), '④ seek 后 snapshot 完全一致');
});

// ---------------------------------------------------------------------------
// ⑤ pause/resume 幂等 + 清空气墙/雾封 + 灯回 sensor 基线
// ---------------------------------------------------------------------------
test('⑤ pause/resume：幂等、清空空气墙/雾封、灯回 sensor 基线', () => {
  const world = makeWorld();
  for (let cx = 0; cx <= 9; cx++) addChunk(world, cx, 3, { sensor: 1 });
  const player = makePlayer(60);
  const g = new Guidance({ world, player, env: ENV });
  const path = corridorPath(2, 8, 3);
  settle(g, path, 60);
  ok(guideState.active && !g.snapshot().airWalls.length && !g.snapshot().seals.length,'引导灯开放时可以折返');
  g.pause();
  eq(g.pause(), g, '⑤ pause 幂等（返回自身，不重复执行）');
  eq(g.snapshot().paused, true, '⑤ paused=true');
  eq(guideState.airWalls.length, 0, '⑤ pause 立即清空空气墙');
  eq(guideState.seals.length, 0, '⑤ pause 立即清空雾封');
  g.update(DT, { path });
  eq(g.active, false, '⑤ pause 时 update 不激活');
  settle(g, path, 200);
  // 灯回 sensor 基线（sensor=1 → 1.0）
  const rec = world.chunks.get('8,0,3');
  const st = targetsOf(rec);
  check('⑤ pause 时灯回 sensor 基线（sensor=1 → 1.0）', st.every((t) => Math.abs(t - sensorBrightness(1)) < 1e-6), JSON.stringify(st));
  // sensor=0 → 0.06
  for (const r of world.chunks.values()) r.sensor = 0;
  settle(g, path, 200);
  check('⑤ pause 时 sensor=0 → 0.06', targetsOf(world.chunks.get('8,0,3')).every((t) => Math.abs(t - GUIDE.OFF) < 1e-6));
  g.resume();
  eq(g.resume(), g, '⑤ resume 幂等');
  settle(g, path, 30);
  eq(g.active, true, '⑤ resume 后恢复激活');
  eq(guideState.airWalls.length,0,'恢复引导后仍可折返');
});

// ---------------------------------------------------------------------------
// ⑦ 新 chunk 首帧不白闪（snap 到目标）
// ---------------------------------------------------------------------------
test('⑦ 新 chunk 首帧直接落到目标亮度（不会整块白灯闪一帧）', () => {
  const world = makeWorld();
  for (let cx = 0; cx <= 6; cx++) addChunk(world, cx, 3);
  const player = makePlayer(60);
  const g = new Guidance({ world, player, env: ENV });
  const path = corridorPath(2, 6, 3);
  settle(g, path, 30);
  // 新 chunk 流式加载（顶点色初始 = base 全亮 1.0）
  const fresh = addChunk(world, 7, 3);
  ok(fresh.lampColorAttr.array[0] === 1, '⑦ 新 chunk 初始顶点色 = base（1.0，潜在白闪）');
  g.update(DT, { path: corridorPath(2, 7, 3) });
  const want = targetsOf(fresh)[0];
  near(fresh.lampColorAttr.array[0], want, 1e-4, '⑦ 首帧即 snap 到目标（无白闪）');
  ok(fresh.lampMaterial.color.r <= 3.9 + 1e-6 && fresh.lampMaterial.color.r > 1.0, '⑦ 首帧材质色 = 环境灯色（非纯白）');
});

// ---------------------------------------------------------------------------
// ⑧ 纯函数边界：routeBandTarget / fixtureTarget / setUrgency / sanitizeDt / NaN
// ---------------------------------------------------------------------------
test('⑧ 纯函数边界与 NaN 容错', () => {
  eq(routeBandTarget(-2), GUIDE.OFF, '⑧ d=-2 身后熄灭');
  eq(routeBandTarget(-1), GUIDE.NORMAL, '⑧ d=-1 脚下正常');
  eq(routeBandTarget(0), GUIDE.NORMAL, '⑧ d=0 → 1.0');
  eq(routeBandTarget(8), GUIDE.NORMAL, '⑧ d=8 → 1.0');
  eq(routeBandTarget(34), GUIDE.GAIN, '⑧ d=34 → 2.2');
  eq(routeBandTarget(60), GUIDE.GAIN, '⑧ d=60 → 2.2');
  near(routeBandTarget(21), 1.0 + 1.2 * (13 / 26), 1e-9, '⑧ d=21 在渐亮带中点');
  eq(routeBandTarget(NaN), GUIDE.NORMAL, '⑧ NaN 距离归 0');
  // 单调（d 从 -5 扫到 60 不减）
  let mono = true, prevT = -Infinity;
  for (let d = -5; d <= 60; d += 0.5) { const t = routeBandTarget(d); if (t < prevT - 1e-12) mono = false; prevT = t; }
  ok(mono, '⑧ routeBandTarget 单调不减');
  eq(fixtureTarget({ onRoute: true, isStair: true }), GUIDE.STAIR_GAIN);
  eq(fixtureTarget({ onRoute: true, crossFloor: true }), GUIDE.STAIR_GAIN);
  eq(fixtureTarget({ onRoute: true, isPlayerChunk: true }), GUIDE.NORMAL);
  eq(fixtureTarget({ onRoute: true, dist: 40 }), GUIDE.GAIN);
  eq(fixtureTarget({ onRoute: false, isPlayerChunk: true }), GUIDE.NORMAL);
  eq(fixtureTarget({ onRoute: false }), GUIDE.OFF);
  eq(sanitizeDt(NaN), 0, '⑧ sanitizeDt(NaN)=0');
  eq(sanitizeDt(-1), 0, '⑧ sanitizeDt(-1)=0');
  eq(sanitizeDt(5), 0.1, '⑧ sanitizeDt 上限 0.1');
  // setUrgency
  const g = new Guidance({ world: makeWorld(), player: makePlayer(0), env: ENV });
  eq(g.setUrgency(NaN), 0, '⑧ setUrgency(NaN)=0');
  eq(g.setUrgency(-3), 0, '⑧ setUrgency 下限钳制');
  eq(g.setUrgency(9), 1, '⑧ setUrgency 上限钳制');
  near(g.urgency, 1, 1e-9, '⑧ urgency=1');
  // urgency 越高，远处灯越早到 2.2（渐亮终点提前）
  const w0 = makeWorld(); for (let cx = 0; cx <= 6; cx++) addChunk(w0, cx, 3);
  const g0 = new Guidance({ world: w0, player: makePlayer(60), env: ENV });
  settle(g0, corridorPath(2, 6, 3));
  const t0 = targetsOf(w0.chunks.get('4,0,3'))[0]; // d≈38 → 2.2 已是上限，用更近的 chunk
  const t0b = targetsOf(w0.chunks.get('3,0,3'))[4]; // d≈33.6
  const w1 = makeWorld(); for (let cx = 0; cx <= 6; cx++) addChunk(w1, cx, 3);
  const g1 = new Guidance({ world: w1, player: makePlayer(60), env: ENV });
  g1.setUrgency(1);
  settle(g1, corridorPath(2, 6, 3));
  const t1 = targetsOf(w1.chunks.get('3,0,3'))[4];
  ok(t1 > t0b + 1e-3 && t1 <= GUIDE.GAIN + 1e-3, `⑧ urgency=1 前方灯更亮（${t0b.toFixed(3)} → ${t1.toFixed(3)}）`);
  void t0;
  // 坏输入不污染
  const w2 = makeWorld(); addChunk(w2, 0, 0); addChunk(w2, 1, 0);
  const g2 = new Guidance({ world: w2, player: makePlayer(12, 0), env: ENV });
  g2.update(DT, { path: [{ cx: NaN, x: NaN, y: NaN }, { cx: 1, f: 0 }, null, undefined] });
  let nan = false;
  for (const rec of w2.chunks.values()) {
    const a = rec.lampColorAttr.array;
    for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) { nan = true; break; }
    if (nan) break;
  }
  check('⑧ 坏 path/player 输入不产生 NaN 灯色', !nan);
  // player 缺失：不抛异常，灯回 sensor
  const g3 = new Guidance({ world: w2, player: null, env: ENV });
  g3.update(DT, { path: corridorPath(0, 1, 0) });
  eq(g3.active, false, '⑧ 无玩家 → 不激活');
});

// ---------------------------------------------------------------------------
// ⑨ orb.path 真实形状 / 反向路线 / 路线起点在玩家前方
// ---------------------------------------------------------------------------
test('⑨ orb.path 形状兼容：y=地面+ORB_H、f 为小数、{node:{}} 包装；起点在前方也不误灭', () => {
  const ORB_H = 1.4;
  // (a) 反向路线（dir=-1）：玩家 cx=5，路线往西到 cx=1；前方（西侧）灯亮，身后（东侧）灭
  {
    const world = makeWorld();
    for (let cx = 0; cx <= 8; cx++) addChunk(world, cx, 3);
    const player = makePlayer((5 + 0.5) * CH);
    const g = new Guidance({ world, player, env: ENV });
    const path = [];
    for (let cx = 5; cx >= 1; cx--) path.push({ cx, f: 3, x: (cx + 0.5) * CH, y: 3 * FH + ORB_H, z: Z, kind: 'corridor' });
    settle(g, path);
    const west = world.chunks.get('4,0,3');   // 路线前方（西）
    const east = world.chunks.get('6,0,3');   // 身后（东）
    const cur = world.chunks.get('5,0,3');
    check('⑨ 反向路线：玩家块 1.0、路线前方渐亮、身后 0.06',
      allNear(targetsOf(cur), GUIDE.NORMAL) && allNear(targetsOf(east), GUIDE.OFF)
      && targetsOf(west).every((t) => t > GUIDE.NORMAL - 1e-4 && t <= GUIDE.GAIN + 1e-4),
      `cur=${JSON.stringify(targetsOf(cur))} west=${JSON.stringify(targetsOf(west))} east=${JSON.stringify(targetsOf(east))}`);
    eq(g.snapshot().dirSign, -1, '⑨ 反向路线 dirSign=-1');
  }
  // (b) 路线起点在玩家前方（orb.path 常见：从前 8m 开始铺）：起点块不能误判"身后"而熄灭
  {
    const world = makeWorld();
    for (let cx = 0; cx <= 8; cx++) addChunk(world, cx, 3);
    const px = 2.5 * CH + 10; // 70：chunk 2 偏东；路线从 x=78（chunk 3）开始
    const player = makePlayer(px);
    const g = new Guidance({ world, player, env: ENV });
    const path = [];
    for (let k = 0; k <= 6; k++) {
      const x = 78 + k * 8;
      path.push({ cx: Math.floor(x / CH), f: 3, x, y: 3 * FH + ORB_H, z: Z, kind: 'corridor' });
    }
    settle(g, path);
    const startChunk = world.chunks.get('3,0,3');
    const ramp2 = world.chunks.get('4,0,3');
    const far2 = world.chunks.get('5,0,3');
    const startT = targetsOf(startChunk);
    check('⑨ 路线起点在前方：起点块灯亮（没有一盏被误判成 0.06）',
      startT.every((t) => t >= GUIDE.NORMAL - 1e-4) && Math.max(...startT) > GUIDE.NORMAL + 0.1,
      `start=${JSON.stringify(startT)}`);
    check('⑨ 更前方块进入渐亮带（1.0–2.2 之间、不熄灭）',
      targetsOf(ramp2).every((t) => t >= GUIDE.NORMAL - 1e-4 && t <= GUIDE.GAIN + 1e-4),
      `ramp=${JSON.stringify(targetsOf(ramp2))}`);
    check('⑨ 再远处（>34m）全亮 2.2',
      allNear(targetsOf(far2), GUIDE.GAIN), `far=${JSON.stringify(targetsOf(far2))}`);
  }
  // (c) orb.path 真实形状：y=f*FH+ORB_H、楼梯段 f 为小数（如 2.5）、有的点用 {node:{}} 包装
  {
    const world = makeWorld();
    for (let cx = 0; cx <= 8; cx++) addChunk(world, cx, 3, { type: cx === 5 ? 'stair' : 'window' });
    addChunk(world, 5, 2, { type: 'stair' });
    addChunk(world, 6, 2, { type: 'window' });
    const player = makePlayer(2.5 * CH);
    const g = new Guidance({ world, player, env: ENV });
    const path = [
      { cx: 2, f: 3, x: 2.5 * CH, y: 3 * FH + ORB_H, z: Z, kind: 'corridor' },
      { cx: 3, f: 3, x: 3.5 * CH, y: 3 * FH + ORB_H, z: Z, kind: 'corridor' },
      { cx: 4, f: 3, x: 4.5 * CH, y: 3 * FH + ORB_H, z: Z, kind: 'corridor' },
      // 楼梯口：y 逐渐下降，f 是 orbRoute 算出来的小数（2.9 / 2.5 / 2.1）
      { node: { cx: 5, f: 2.9, x: 5.5 * CH, y: 3 * FH + ORB_H - 0.4, z: 13.75, kind: 'stairEntry' } },
      { node: { cx: 5, f: 2.5, x: 5.5 * CH + 1.13, y: 3 * FH + ORB_H - 2.1, z: 19.6, kind: 'midLanding' } },
      { cx: 5, f: 2.1, x: 5.5 * CH - 1.13, y: (2) * FH + ORB_H + 1.4, z: 15.5, kind: 'flight' },
      { cx: 5, f: 2, x: 5.5 * CH, y: 2 * FH + ORB_H, z: Z, kind: 'corridor' },
      { cx: 6, f: 2, x: 6.5 * CH, y: 2 * FH + ORB_H, z: Z, kind: 'corridor' },
    ];
    settle(g, path);
    const stair3 = world.chunks.get('5,0,3');
    const stair2 = world.chunks.get('5,0,2');
    const below = world.chunks.get('6,0,2');
    ok(allNear(targetsOf(stair2), GUIDE.STAIR_GAIN), `⑨ 小数 f 的楼梯段映射到真实 stair chunk（f=2）→1.7：${JSON.stringify(targetsOf(stair2))}`);
    ok(allNear(targetsOf(stair3), GUIDE.STAIR_GAIN), '⑨ 楼梯口所在层的 stair chunk（f=3）也 1.7');
    check('⑨ 跨层后走廊仍按跨层 1.7', allNear(targetsOf(below), GUIDE.STAIR_GAIN), JSON.stringify(targetsOf(below)));
    const snapRoute = new Set(g.snapshot().route);
    check('⑨ 路线集合含物理 chunk 楼层（5,2 / 6,2）', snapRoute.has('5,2') && snapRoute.has('6,2'), [...snapRoute].join(' '));
  }
});

// ---------------------------------------------------------------------------
// ⑩ 非路线的前方 chunk 熄灭 / pause 首次调用 / snapshot 序列化
// ---------------------------------------------------------------------------
test('⑩ 同层但不在路线上的前方 chunk 熄灭；pause 先于首帧也安全；snapshot 可序列化', () => {
  const world = makeWorld();
  for (let cx = 0; cx <= 8; cx++) addChunk(world, cx, 3);
  const player = makePlayer(2.5 * CH);
  const g = new Guidance({ world, player, env: ENV });
  // 路线：2→3→4 后从 4 列下楼（不在本层继续向前），本层 cx=5..8 不在路线上
  const path = [
    { cx: 2, f: 3, x: 2.5 * CH, y: 3 * FH, z: Z, kind: 'corridor' },
    { cx: 3, f: 3, x: 3.5 * CH, y: 3 * FH, z: Z, kind: 'corridor' },
    { cx: 4, f: 3, x: 4.5 * CH, y: 3 * FH, z: Z, kind: 'corridor' },
    { cx: 4, f: 2, x: 4.5 * CH, y: 2 * FH, z: Z, kind: 'corridor' },
  ];
  settle(g, path);
  const aheadOff = world.chunks.get('6,0,3');
  eq(targetsOf(aheadOff).every((t) => Math.abs(t - GUIDE.OFF) < 1e-4), true, '⑩ 同层非路线前方 chunk = 0.06');
  // pause 先于任何 update：不抛异常、guideState 干净、幂等
  const world2 = makeWorld();
  for (let cx = 0; cx <= 4; cx++) addChunk(world2, cx, 3);
  const g2 = new Guidance({ world: world2, player: makePlayer(2.5 * CH), env: ENV });
  g2.pause();
  eq(g2.paused, true, '⑩ pause 先于首帧生效');
  eq(guideState.airWalls.length, 0, '⑩ pause 时 guideState.airWalls 空');
  eq(guideState.seals.length, 0, '⑩ pause 时 guideState.seals 空');
  eq(guideState.active, false, '⑩ pause 时 guideState.active=false');
  g2.update(DT, { path: corridorPath(2, 4, 3) });
  eq(g2.active, false, '⑩ pause 时 update 不激活');
  g2.resume(); g2.update(DT, { path: corridorPath(2, 4, 3) });
  eq(g2.active, true, '⑩ resume 后恢复');
  // snapshot 可序列化 + route/path 一致
  const snap = g.snapshot();
  const round = JSON.parse(JSON.stringify(snap));
  eq(round.route.length, round.path.length, '⑩ snapshot.route 与 snapshot.path 等长');
  check('⑩ snapshot 含契约字段 {route,airWalls,path,lamps}', Array.isArray(round.route) && Array.isArray(round.airWalls)
    && Array.isArray(round.path) && !!round.lamps, Object.keys(round).join(','));
  ok(round.lamps.chunksWithLamp > 0 && round.lamps.fixtures > 0, '⑩ snapshot.lamps 统计有效');
});

// ---------------------------------------------------------------------------
// ⑪ 与 orb 的真实桥接（topo.walkNodes → orbRoute.buildRoute → guidance）：
//    orb.path 的 y 带 ORB_H、楼梯段 f 是小数（2.5）——guidance 必须按物理 chunk 楼层
//    匹配到真实 stair chunk，否则楼梯段灯灭（U37 楼梯可见度回归）。
// ---------------------------------------------------------------------------
test('⑪ orb.path 桥接：walkNodes→buildRoute 点序列 → 楼梯段/跨层灯正确、路线 chunk 全是整数楼层', () => {
  // 生产路径来源：topo 游标（walkNodes 等价）+ orbRoute 折线（与 orb.path 同源）
  const nodes = walkNodes({ x: 2.5 * CH, y: 3 * FH, feet: 3 * FH, dir: 1 }, 120);
  const route = buildRoute(nodes);
  const stairCx = 7; // 该方向第一段真实楼梯列（layout: 7%6==1）
  const world = makeWorld();
  const seen = new Set();
  for (const p of route.points) {
    const chunkF = Math.floor(p.y / FH);           // 物理 chunk 楼层（与 guidance 归一化同口径）
    const key = p.cx + ',' + chunkF;
    if (seen.has(key)) continue;
    seen.add(key);
    addChunk(world, p.cx, chunkF, { type: p.cx === stairCx ? 'stair' : 'window' });
  }
  for (const cx of [0, 2, 3]) if (!world.chunks.has(cx + ',0,3')) addChunk(world, cx, 3, { type: 'window' });
  const player = makePlayer(2.5 * CH, 3 * FH);
  const g = new Guidance({ world, player, env: ENV });
  settle(g, route.points);
  const snap = g.snapshot();
  check('⑪ guidance 被真实 orb.path 激活', snap.active === true && snap.path.length > 5,
    `active=${snap.active} path=${snap.path.length} points=${route.points.length} nodes=${nodes.length}`);
  check('⑪ 路线 chunk 楼层全部是整数（无 2.5 这类小数 key）',
    snap.route.every((k) => k.split(',').every((v) => Number.isInteger(Number(v)))), snap.route.join(' '));
  const stairBelow = world.chunks.get('7,0,2');   // 真实下楼经过的 stair chunk（物理 f=2）
  const stairAbove = world.chunks.get('7,0,3');
  const playerChunk = world.chunks.get('2,0,3');
  const crossFloor = world.chunks.get('8,0,2');
  const off = world.chunks.get('0,0,3');
  ok(allNear(targetsOf(stairBelow), GUIDE.STAIR_GAIN), `⑪ 下楼经过的 stair chunk(7,2) = 1.7：${JSON.stringify(targetsOf(stairBelow))}`);
  ok(allNear(targetsOf(stairAbove), GUIDE.STAIR_GAIN), '⑪ 楼梯口所在层 stair chunk(7,3) = 1.7');
  ok(allNear(targetsOf(playerChunk), GUIDE.NORMAL), '⑪ 玩家所在块 = 1.0');
  check('⑪ 跨层路线走廊(8,2) = 1.7', allNear(targetsOf(crossFloor), GUIDE.STAIR_GAIN), JSON.stringify(targetsOf(crossFloor)));
  check('⑪ 非路线块 = 0.06', allNear(targetsOf(off), GUIDE.OFF), JSON.stringify(targetsOf(off)));
  check('⑪ 路线集合覆盖物理楼梯 chunk（7,2）', snap.route.includes('7,2'), snap.route.join(' '));
});

// ---------------------------------------------------------------------------
// ⑫ 7-a 光球方向灯：方向窗口 ≥0.8、反方向 ≤0.1、玩家块 1.0（含与路线模式前后对比）
// ---------------------------------------------------------------------------
test('⑫ 7-a 光球方向灯：方向窗口内 ≥0.8、反方向 ≤0.1、>34m 全亮；对比路线模式远方不亮', () => {
  const world = makeWorld();
  for (let cx = -2; cx <= 10; cx++) addChunk(world, cx, 3);
  const player = makePlayer(60);
  const orb = makeOrb({ x: 72, y: 3 * FH + 1.4, z: Z });
  const g = new Guidance({ world, player, env: ENV, orb });
  settleOrb(g, orb, 120);
  const snap = g.snapshot();
  const ahead = targetsAt(world, '3,0,3');   // 玩家前方 14.4–33.6m
  const far = targetsAt(world, '6,0,3');     // 玩家前方 86–105m（远超路线窗口）
  const behind = targetsAt(world, '1,0,3');  // 玩家身后 14.4–33.6m（-x）
  const cur = targetsAt(world, '2,0,3');
  check('⑫ 方向窗口内灯具 target ≥0.8（前方 14–34m）', ahead.length > 0 && ahead.every((t) => t >= 0.8),
    JSON.stringify(ahead));
  check('⑫ 方向带内单调渐亮（1.0→2.2）',
    ahead.every((t, i) => i === 0 || t >= ahead[i - 1] - 1e-6), JSON.stringify(ahead));
  check('⑫ 更远（>34m）仍全亮 2.2（不再受路线终点限制）', allNear(far, GUIDE.GAIN), JSON.stringify(far));
  check('⑫ 反方向 chunk 灯 ≤ OFF_CAP(0.1)', behind.every((t) => t <= GUIDE.OFF_CAP + 1e-6), JSON.stringify(behind));
  check('⑫ 玩家所在块正常 1.0', allNear(cur, GUIDE.NORMAL), JSON.stringify(cur));
  check('⑫ snapshot: mode=orb / 方向来自 path 切线 (+x)',
    snap.mode === 'orb' && snap.orbMode === true && snap.orbDir.source === 'path'
    && snap.orbDir.x > 0.99 && Math.abs(snap.orbDir.z) < 0.02,
    JSON.stringify(snap.orbDir));
  // ---- 前后对比：同一世界用"路线模式"（无 orb，只给短 path）→ 远方非路线 chunk 不亮 ----
  const gRoute = new Guidance({ world, player, env: ENV });
  settle(gRoute, corridorPath(2, 4, 3), 120);
  const farRoute = targetsAt(world, '6,0,3');
  const aheadRoute = targetsAt(world, '3,0,3');
  check('⑫ 对比：路线模式远方 chunk 熄灭（0.06，因为不在 path 上）',
    farRoute.every((t) => Math.abs(t - GUIDE.OFF) < 0.02), JSON.stringify(farRoute));
  check('⑫ 前后对比数值：远方 chunk 0.06 → 2.20（光球方向灯新增覆盖）',
    Math.max(...farRoute) < 0.1 && Math.min(...far) > 2.1,
    `routeMax=${Math.max(...farRoute).toFixed(3)} orbMin=${Math.min(...far).toFixed(3)}`);
  void aheadRoute;
});

// ---------------------------------------------------------------------------
// ⑬ 7-a 转向连续过渡：0.3s 时间常数、不跳变、灯色仍受 COLOR_SLEW 限制
// ---------------------------------------------------------------------------
test('⑬ 光球掉头：方向灯连续过渡（无单帧硬跳），~1.5s 后亮暗方向互换', () => {
  const world = makeWorld();
  for (let cx = -2; cx <= 10; cx++) addChunk(world, cx, 3);
  const player = makePlayer(60);
  const orb = makeOrb({ x: 72, y: 3 * FH + 1.4, z: Z });
  const g = new Guidance({ world, player, env: ENV, orb });
  settleOrb(g, orb, 120);
  const eastChunk = world.chunks.get('6,0,3');   // 掉头前：方向前方
  const westChunk = world.chunks.get('1,0,3');   // 掉头后：新方向前方
  check('⑬ 掉头前：东侧远方全亮 / 西侧暗',
    Math.min(...targetsOf(eastChunk)) > 2.1 && targetsOf(westChunk).every((t) => t <= GUIDE.OFF_CAP + 1e-6),
    `east=${Math.min(...targetsOf(eastChunk)).toFixed(2)} westMax=${Math.max(...targetsOf(westChunk)).toFixed(2)}`);
  const backOrb = reversedOrb(orb);   // 同一 orb.pos，path 掉头向西
  let prevT = targetsOf(eastChunk);
  let maxTargetStep = 0, maxColorStep = 0, firstStep = 0, maxAngleStep = 0;
  let prevGlow = glowsOf(eastChunk);
  let prevAng = Math.atan2(g._orbDirZ, g._orbDirX);
  for (let i = 0; i < 180; i++) {   // 3s
    g.update(DT, { orb: backOrb, path: backOrb.path });
    const tNow = targetsOf(eastChunk);
    const step = maxArrDelta(tNow, prevT);
    if (i === 0) firstStep = step;
    if (step > maxTargetStep) maxTargetStep = step;
    prevT = tNow;
    const glowNow = glowsOf(eastChunk);
    maxColorStep = Math.max(maxColorStep, maxArrDelta(glowNow, prevGlow));
    prevGlow = glowNow;
    const ang = Math.atan2(g._orbDirZ, g._orbDirX);
    let da = ang - prevAng;
    da = ((da + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    if (Math.abs(da) > maxAngleStep) maxAngleStep = Math.abs(da);
    prevAng = ang;
  }
  check('⑬ 掉头第一帧不跳变（east 目标单帧变化 <1.2）', firstStep < 1.2, `first=${firstStep.toFixed(3)}`);
  const snap = g.snapshot();
  check('⑬ 转向过程目标单帧最大变化 <1.2（方向平滑旋转，无 2.14 硬跳）', maxTargetStep < 1.2, `maxStep=${maxTargetStep.toFixed(3)}`);
  check('⑬ 转向过程亮度单帧变化 ≤ COLOR_SLEW*dt', maxColorStep <= COLOR_SLEW * DT + 1e-3, `maxColorStep=${maxColorStep.toFixed(4)}`);
  check('⑬ 方向角单帧变化 <0.2rad（tau≈0.3s，约 3τ 完成掉头）', maxAngleStep < 0.2, `maxAngleStep=${maxAngleStep.toFixed(4)}`);
  check('⑬ 3s 后方向已反转（-x）', snap.orbDir.x < -0.9, JSON.stringify(snap.orbDir));
  check('⑬ 掉头后：东侧熄灭、西侧全亮',
    targetsOf(eastChunk).every((t) => t <= GUIDE.OFF_CAP + 1e-6) && Math.max(...targetsOf(westChunk)) >= 0.8,
    `eastMax=${Math.max(...targetsOf(eastChunk)).toFixed(2)} westMax=${Math.max(...targetsOf(westChunk)).toFixed(2)}`);
});

// ---------------------------------------------------------------------------
// ⑮ 7-a 防御性接线：setOrb/bind、path 为空时用 pos 方向、HIDDEN 回退路线模式
// ---------------------------------------------------------------------------
test('⑮ setOrb/bind 接线：path 空也能用 orb.pos 方向；HIDDEN 无 path 回退；ctx.orb 优先', () => {
  const world = makeWorld();
  for (let cx = -2; cx <= 10; cx++) addChunk(world, cx, 3);
  const player = makePlayer(60);
  // (a) 构造后 setOrb，path=[]：用 player→orb.pos 方向（+x）灯亮
  const orbNoPath = { state: 'FLY', pos: { x: 72, y: 3 * FH + 1.4, z: Z }, path: [] };
  const g = new Guidance({ world, player, env: ENV });
  g.setOrb(orbNoPath);
  for (let i = 0; i < 120; i++) g.update(DT, { path: [] });
  const snapA = g.snapshot();
  check('⑮ path 为空时仍激活（方向来自 orb.pos）', snapA.active === true && snapA.mode === 'orb'
    && snapA.orbDir.source === 'pos', JSON.stringify({ active: snapA.active, mode: snapA.mode, src: snapA.orbDir.source }));
  check('⑮ pos 方向灯：前方 chunk ≥0.8', Math.min(...targetsAt(world, '3,0,3')) >= 0.8, JSON.stringify(targetsAt(world, '3,0,3')));
  check('⑮ pos 方向灯：反方向 chunk ≤0.1', targetsAt(world, '1,0,3').every((t) => t <= GUIDE.OFF_CAP + 1e-6),
    JSON.stringify(targetsAt(world, '1,0,3')));
  // (b) bind({orb:null}) → 无方向无 path → 不激活
  g.bind({ orb: null });
  g.update(DT, { path: [] });
  eq(g.active, false, '⑮ bind({orb:null}) 后无方向无 path → 不激活');
  // (c) HIDDEN 且无 path → 不猜方向（回退路线模式，无 path 则不活跃）
  g.setOrb({ state: 'HIDDEN', pos: { x: 72, y: 3 * FH + 1.4, z: Z }, path: [] });
  g.update(DT, { path: [] });
  eq(g.active, false, '⑮ HIDDEN + path=[] → 不激活（不猜方向）');
  // (d) 构造参数 orb + ctx.orb 优先级
  const orbE = makeOrb({ x: 72, y: 3 * FH + 1.4, z: Z, dir: 1 });
  const g2 = new Guidance({ world, player, env: ENV, orb: orbE });
  g2.update(DT, { path: orbE.path });
  check('⑮ 构造参数 orb 生效', g2.snapshot().mode === 'orb' && g2.snapshot().orbDir.x > 0.99);
  const orbW = reversedOrb(orbE);
  g2.update(DT, { orb: orbW, path: orbW.path });
  check('⑮ ctx.orb 优先于 setOrb/构造 orb', g2.snapshot().orbDir.target[0] < -0.99, JSON.stringify(g2.snapshot().orbDir));
  // (e) 楼梯段方向：光球沿楼梯下行（+z），stair chunk 灯 ≥1.7
  const world2 = makeWorld();
  addChunk(world2, 0, 3, { type: 'window' });
  addChunk(world2, 1, 3, { type: 'stair' });
  const player2 = makePlayer(12); // cx=0 走廊
  const col = (1 + 0.5) * CH;
  const stairOrb = {
    state: 'FLY', pos: { x: col, y: 3 * FH + 1.4, z: Z },
    path: [
      { x: col, y: 3 * FH + 1.4, z: Z },
      { x: col, y: 3 * FH + 1.4, z: 13.75 },
      { x: col + 1.13, y: 3 * FH + 0.2, z: 16.0 },
      { x: col - 1.13, y: 2 * FH + 1.5, z: 18.0 },
      { x: col, y: 2 * FH + 1.4, z: 19.6 },
      { x: col, y: 2 * FH + 1.4, z: Z },
    ],
  };
  const g3 = new Guidance({ world: world2, player: player2, env: ENV, orb: stairOrb });
  settleOrb(g3, stairOrb, 120);
  const snapS = g3.snapshot();
  check('⑮ 楼梯段方向来自 path（+z 分量）', snapS.orbDir.z > 0.8, JSON.stringify(snapS.orbDir));
  const stairT = targetsAt(world2, '1,0,3');
  check('⑮ 楼梯段方向灯：stair chunk 目标 ≥1.7（台阶可见）', stairT.every((t) => t >= GUIDE.STAIR_GAIN - 1e-4),
    JSON.stringify(stairT));
});

// ---------------------------------------------------------------------------
// ⑯ 与 render-visual engine 灯池方向偏置的只读发布契约：
//   engine.updateLampPool 只在 guideState.orbDirOk=true 时做方向偏置（反方 ×0.1 / 正前 ×1.2），
//   fallback 路线模式 / pause / 无路线必须发布 orbDirOk=false → bias=1（旧行为，不全局变暗）。
// ---------------------------------------------------------------------------
test('⑯ 发布契约：orb 模式 orbDirOk=true+单位方向；fallback/pause/inactive 发布 orbDirOk=false', () => {
  const world = makeWorld();
  for (let cx = -2; cx <= 10; cx++) addChunk(world, cx, 3);
  const player = makePlayer(60);
  // (a) fallback 路线模式（无 orb）→ orbDirOk=false，engine bias=1
  const gRoute = new Guidance({ world, player, env: ENV });
  settle(gRoute, corridorPath(2, 8, 3), 10);
  eq(guideState.active, true, '⑯ fallback 模式 active=true');
  eq(guideState.orbMode, false, '⑯ fallback 模式 orbMode=false');
  eq(guideState.orbDirOk, false, '⑯ fallback 模式 orbDirOk=false（engine 不做偏置）');
  eq(guideState.orbDirX, 0, '⑯ fallback 模式 orbDirX=0');
  eq(guideState.orbDirZ, 0, '⑯ fallback 模式 orbDirZ=0');
  // (b) orb 方向模式 → orbDirOk=true + 单位方向（有限值）
  const orb = makeOrb({ x: 72, y: 3 * FH + 1.4, z: Z });
  const gOrb = new Guidance({ world, player, env: ENV, orb });
  settleOrb(gOrb, orb, 10);
  eq(guideState.orbMode, true, '⑯ orb 模式 orbMode=true');
  eq(guideState.orbDirOk, true, '⑯ orb 模式 orbDirOk=true（engine 启用偏置）');
  const dirLen = Math.hypot(guideState.orbDirX, guideState.orbDirZ);
  check('⑯ 发布方向是单位向量且有限（engine 安全除算）',
    Number.isFinite(guideState.orbDirX) && Number.isFinite(guideState.orbDirZ) && Math.abs(dirLen - 1) < 1e-3,
    `len=${dirLen.toFixed(4)} (${guideState.orbDirX},${guideState.orbDirZ})`);
  // (c) pause → active=false 且 orbDirOk=false（engine 回到无偏置）
  gOrb.pause();
  gOrb.update(DT, { orb, path: orb.path });
  eq(guideState.active, false, '⑯ pause 后 active=false');
  eq(guideState.orbDirOk, false, '⑯ pause 后 orbDirOk=false（bias=1）');
  // (d) 无路线且无方向 → 同样 false
  const gNone = new Guidance({ world, player, env: ENV });
  gNone.update(DT, { path: [] });
  eq(guideState.orbDirOk, false, '⑯ 无路线无方向 orbDirOk=false');
  eq(guideState.orbMode, false, '⑯ 无路线无方向 orbMode=false');
  eq(guideState.active, false, '⑯ 无路线无方向 active=false');
});

// ---------------------------------------------------------------------------
report();
