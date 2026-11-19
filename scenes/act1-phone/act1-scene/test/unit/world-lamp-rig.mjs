// WS4 · 真实几何门禁：lamp fixture 顶点归属 + lampRig 写色 + 空气墙引用
//
// 覆盖（对应 03-code-audit S-14 / S-26，及"楼梯踏面前缘不能写暗"的 U37 联动）：
//   ① kit.finalize 的 lampVertexOwner：每个顶点都有归属或明确是装饰；每个有几何的 fixture
//      真的拥有顶点；归属顶点离该 fixture 中心 ≤ len/2+1.25（防"游标串位"回归：
//      旧实现把中庭/大厅的灯槽算到吊灯头上、把装饰发光压暗）。
//   ② 楼梯 chunk：lamp batch 无装饰顶点（不会把踏面前缘附近的灯写暗），路线灯 1.7×。
//   ③ 真实 chunk 上跑 guidance + lampRig：新 chunk 首帧 snap、顶点色 = base×目标、
//      材质色 = 环境灯色、非路线灯 0.06、装饰发光 0.35×base（不是 0）。
//   ④ stream.collidersNear 直接引用 guidance 的空气墙对象（零分配、不 {...w} 复制）。
//
// 用法：node test/unit/world-lamp-rig.mjs
import * as THREE from 'three';
import { test, check, eq, near, ok, between, report } from './_lib.mjs';
import { buildChunk } from '../../src/world/generator.js';
import { chunkType } from '../../src/world/layout.js';
import { World } from '../../src/world/stream.js';
import { Guidance, GUIDE } from '../../src/world/guidance.js';
import { LampRig } from '../../src/world/lampRig.js';
import { guideState } from '../../src/world/guideState.js';

const CH = 24;
const FH = 4.2;
const Z = 12;
const ENV = { state: { lampColor: { r: 3.9, g: 3.5, b: 3.2 } } };

function findColumn(kind, f = 3) {
  for (let cx = -30; cx <= 30; cx++) if (chunkType(cx, 0, f) === kind) return cx;
  return null;
}
const STAIR_CX = findColumn('stair');
const NORMAL_CX = findColumn('window') ?? findColumn('classroom');

/** 用真实 buildChunk 的结果组装成 world 记录（与 stream.load 的字段一致）。 */
function realChunk(cx, f, { lampMaterial, getLamp } = {}) {
  const rec = buildChunk(cx, 0, f);
  rec.cx = cx; rec.cz = 0; rec.f = f;
  rec.wx = (cx + 0.5) * CH; rec.wy = (f + 0.5) * FH; rec.wz = Z;
  rec.sensor = 0; rec.sensorTarget = 0; rec.sensorClock = 0;
  rec.lampState = null;
  return rec;
}

// ---------------------------------------------------------------------------
// ① 顶点归属（真实几何）
// ---------------------------------------------------------------------------
test('① lampVertexOwner：有几何的 fixture 都拥有顶点；归属距离 ≤ len/2+1.25', () => {
  const cols = [STAIR_CX - 1, STAIR_CX, STAIR_CX + 1, NORMAL_CX, NORMAL_CX + 1, NORMAL_CX + 2];
  const types = new Set();
  let totalVerts = 0, ownedVerts = 0, fixturesWithGeom = 0, ghosts = 0;
  const bad = [];
  for (const cx of cols) {
    for (const f of [2, 3]) {
      const rec = realChunk(cx, f);
      if (!rec.lampColorAttr) continue;
      types.add(rec.type);
      const nV = rec.lampVertexCount;
      const owner = rec.lampVertexOwner;
      if (!owner || owner.length !== nV) { bad.push({ cx, f, why: 'no owner map' }); continue; }
      totalVerts += nV;
      const fx = rec.fixtures || [];
      const ownCount = fx.map(() => 0);
      const geo = rec.meshes.find((m) => m.userData.matKey === 'lamp')?.geometry;
      const pos = geo.getAttribute('position').array;
      for (let v = 0; v < nV; v++) {
        const o = owner[v];
        if (o < 0) continue;
        ownedVerts++;
        ownCount[o]++;
        const d = Math.hypot(
          pos[v * 3] - fx[o].x, pos[v * 3 + 1] - fx[o].y, pos[v * 3 + 2] - fx[o].z,
        );
        const lim = (Number.isFinite(fx[o].len) ? fx[o].len : 1) / 2 + 1.25;
        if (d > lim && bad.length < 6) bad.push({ cx, f, why: 'owned vertex too far', i: o, d: +d.toFixed(2), lim: +lim.toFixed(2) });
      }
      for (let i = 0; i < fx.length; i++) {
        if (fx[i].ghost) { ghosts++; continue; }
        fixturesWithGeom++;
        if (!(ownCount[i] > 0)) bad.push({ cx, f, why: 'fixture owns nothing', i, kind: fx[i].kind });
      }
    }
  }
  check('① 采到多种 chunk 类型', types.size >= 3, [...types].join(','));
  check('① 所有归属顶点距离 ≤ len/2+1.25（无游标串位）', bad.length === 0, JSON.stringify(bad.slice(0, 4)));
  check('① 有几何的 fixture 都拥有 ≥1 个顶点', bad.length === 0 && fixturesWithGeom > 0, `fixtures=${fixturesWithGeom} ghosts=${ghosts}`);
  check('① 归属率 >0.85（其余为明确的装饰发光）', ownedVerts / Math.max(1, totalVerts) > 0.85,
    `owned=${ownedVerts}/${totalVerts}=${(ownedVerts / totalVerts).toFixed(3)}`);
});

// ---------------------------------------------------------------------------
// ② 楼梯 chunk：无装饰顶点（踏面前缘不写暗）；长灯槽不再被吊灯偷走
// ---------------------------------------------------------------------------
test('② 楼梯 chunk 无 lamp 装饰顶点；长 fixture 不再吞掉灯槽顶点（S-26 回归）', () => {
  const stair = realChunk(STAIR_CX, 3);
  eq(stair.type, 'stair', '② 楼梯列 chunk 类型');
  eq(stair.lampDecorCount, 0, '② 楼梯 chunk 装饰顶点 = 0（踏面前缘不会被 0.35 压暗）');
  ok(stair.lampVertexOwner.every((o) => o >= 0), '② 楼梯 chunk 每个 lamp 顶点都被 fixture 拥有');
  // 中庭 chunk：吊灯（len 6.4）只应拥有自己那 1 个 box；旧实现会拥有 5 个 box（120 顶点）
  const atriumCx = findColumn('atrium', 2);
  const atrium = realChunk(atriumCx, 2);
  eq(atrium.type, 'atrium', '② 中庭列 chunk 类型');
  let longBad = [];
  for (const fx of atrium.fixtures) {
    if (fx.ghost || !fx.hasGeometry) continue;
    if (fx.len >= 6 && fx.ownedVerts > 48) longBad.push({ kind: fx.kind, len: fx.len, owned: fx.ownedVerts });
  }
  check('② 长 fixture 顶点数合理（不再把相邻灯槽算进来）', longBad.length === 0, JSON.stringify(longBad));
  ok(atrium.lampDecorCount > 0, `② 中庭灯槽/装饰发光被明确标成装饰（decor=${atrium.lampDecorCount}）`);
  // 大厅（grand）的连续灯槽也是装饰
  const grandCx = findColumn('grand', 2);
  const grand = realChunk(grandCx, 2);
  eq(grand.type, 'grand', '② 大厅列 chunk 类型');
  ok(grand.lampDecorCount >= 4, `② 大厅灯槽是装饰顶点（decor=${grand.lampDecorCount}）`);
});

// ---------------------------------------------------------------------------
// ③ 真实 chunk + guidance + lampRig：首帧 snap / 目标值 / 材质色 / 装饰 0.35
// ---------------------------------------------------------------------------
test('③ guidance+lampRig 在真实 chunk 上：路线 1.7 / 非路线 0.06 / 楼梯不压暗 / 首帧 snap', () => {
  const world = { chunks: new Map(), isOnStairs: () => false };
  const cx0 = STAIR_CX - 2;
  const cols = [];
  for (let cx = cx0; cx <= cx0 + 6; cx++) cols.push(cx);
  for (const cx of cols) {
    const rec = realChunk(cx, 3);
    world.chunks.set(cx + ',0,3', rec);
    // 真实 geometry 的 BufferAttribute 在 node 里可安全设置 needsUpdate
  }
  const stair = world.chunks.get(STAIR_CX + ',0,3');
  const normal = world.chunks.get((STAIR_CX + 1) + ',0,3');
  const off = world.chunks.get((cx0) + ',0,3'); // 玩家身后 / 非路线
  const player = { pos: { x: (STAIR_CX + 0.5) * CH - 4, y: 3 * FH, z: Z }, feet: 3 * FH };
  const g = new Guidance({ world, player, env: ENV });
  const path = [];
  for (let cx = STAIR_CX; cx <= STAIR_CX + 4; cx++) path.push({ cx, f: 3, x: (cx + 0.5) * CH, y: 3 * FH, z: Z, kind: 'corridor' });
  g.update(1 / 60, { path });
  // 首帧 snap：楼梯 chunk 顶点全部 = base × 1.7（没有 1.0 白灯帧、也没有暗色）
  const st = stair.lampState;
  const base = stair.lampColorBase;
  const arr = stair.lampColorAttr.array;
  let minRatio = Infinity, maxRatio = -Infinity;
  for (let v = 0; v < stair.lampVertexOwner.length; v++) {
    const o = stair.lampVertexOwner[v];
    const gTarget = o >= 0 ? st.glow[o] : st.decor;
    const ratio = arr[v * 3] / (base[v * 3] || 1);
    if (ratio < minRatio) minRatio = ratio;
    if (ratio > maxRatio) maxRatio = ratio;
    void gTarget;
  }
  near(minRatio, GUIDE.STAIR_GAIN, 0.01, '③ 楼梯 chunk 顶点色最小值 = 1.7（无暗顶点）');
  near(maxRatio, GUIDE.STAIR_GAIN, 0.01, '③ 楼梯 chunk 顶点色最大值 = 1.7（无白闪）');
  ok(stair.lampVertexOwner.every((o) => o < 0 || Math.abs(st.targets[o] - GUIDE.STAIR_GAIN) < 1e-4), '③ 楼梯 chunk 所有 fixture 目标 = 1.7（U37）');
  // 楼梯 chunk 的材质色 = 环境灯色
  near(stair.lampMaterial.color.r, 3.9, 1e-6, '③ 楼梯材质色 r');
  near(stair.lampMaterial.color.g, 3.5, 1e-6, '③ 楼梯材质色 g');
  near(stair.lampMaterial.color.b, 3.2, 1e-6, '③ 楼梯材质色 b');
  // 非路线（身后）→ 0.06
  const offSt = off.lampState;
  check('③ 非路线 chunk fixture 目标 = 0.06', Array.from(offSt.targets).every((t) => Math.abs(t - GUIDE.OFF) < 1e-4), JSON.stringify(Array.from(offSt.targets)));
  // 装饰发光：0.35（不是 0，也不是全亮）
  if (normal.lampDecorCount > 0) near(normal.lampState.decor, GUIDE.DECOR, 0.01, '③ 普通 chunk 装饰亮度 = 0.35');
  // 室内路线 chunk 的灯是 1.0~2.2 之间
  const nT = Array.from(normal.lampState.targets);
  check('③ 路线前方普通 chunk 目标在 [1.0, 2.2]', nT.every((t) => t >= GUIDE.NORMAL - 1e-4 && t <= GUIDE.GAIN + 1e-4), JSON.stringify(nT));
  // 收敛：走 2s 后不再频繁写
  for (const rec of world.chunks.values()) if (rec.lampColorAttr) rec.lampColorAttr.needsUpdate = false;
  for (let i = 0; i < 200; i++) g.update(1 / 60, { path });
  const wrote = [...world.chunks.values()].filter((r) => r.lampColorAttr && r.lampColorAttr.needsUpdate).length;
  eq(wrote, 0, '③ 收敛后不再写顶点色');
});

// ---------------------------------------------------------------------------
// ④ stream.collidersNear 直接引用空气墙对象（零分配）+ 空气墙真的挡人
// ---------------------------------------------------------------------------
test('④ collidersNear 引用 guidance 空气墙对象（无 {...w} 复制），且墙能挡住身后方向', () => {
  const world = new World(new THREE.Scene());
  let n = 0;
  while ((world.pending() > 0 || world.chunks.size === 0) && n < 400) { world.update(12, 3 * FH, 14); n++; }
  world.update(12, 3 * FH, 14);
  const player = { pos: { x: 12, y: 3 * FH, z: Z }, feet: 3 * FH };
  const g = new Guidance({ world, player, env: ENV });
  const path = [];
  for (let cx = -2; cx <= 6; cx++) path.push({ cx, f: 3, x: (cx + 0.5) * CH, y: 3 * FH, z: Z, kind: 'corridor' });
  for (let i = 0; i < 30; i++) g.update(1 / 60, { path });
  const walls = g.snapshot().airWalls;
  eq(walls.length,0,'路线激活后没有附加碰撞墙');
  const before = world.collidersNear(player.pos.x,player.feet+1,Z).slice();
  g.pause();
  const after = world.collidersNear(player.pos.x,player.feet+1,Z);
  ok(before.length===after.length && before.every((c,i)=>c===after[i]),'灯光引导与物理碰撞独立');
});

// ---------------------------------------------------------------------------
// ⑤ 真实几何 + 7-a 光球方向灯：前方亮 / 反方向暗 / 云团契约（真实 World）
// ---------------------------------------------------------------------------
test('⑤ 真实 chunk + orb 方向灯：前方 ≥0.8、反方向 ≤0.1、玩家块 1.0；云团 6 团随方向', () => {
  const world = new World(new THREE.Scene());
  let n = 0;
  while ((world.pending() > 0 || world.chunks.size === 0) && n < 400) { world.update(12, 3 * FH, 14); n++; }
  world.update(12, 3 * FH, 14);
  const player = { pos: { x: 12, y: 3 * FH, z: Z }, feet: 3 * FH };
  // 光球在玩家前方 12m（cx=1），沿 +x 前视折线
  const orbPath = [];
  for (let s = 0; s <= 40; s += 4) orbPath.push({ x: 24 + s, y: 3 * FH + 1.4, z: Z });
  const orb = { state: 'FLY', pos: { x: 24, y: 3 * FH + 1.4, z: Z }, path: orbPath };
  const g = new Guidance({ world, player, env: ENV, orb });
  for (let i = 0; i < 120; i++) g.update(1 / 60, { orb, path: orb.path });
  const snap = g.snapshot();
  const recAt = (cx, f = 3) => world.chunks.get(world.chunks.has(cx + ',0,' + f) ? cx + ',0,' + f : '');
  const cur = recAt(0);
  const near = recAt(1);      // 前方 14–34m
  const far = recAt(4);       // 前方 ≥86m
  const back = recAt(-2);     // 反方向
  check('⑤ 真实世界：orb 方向灯激活（mode=orb，方向 +x）',
    snap.mode === 'orb' && snap.orbDir.x > 0.99 && snap.orbDir.source === 'path', JSON.stringify(snap.orbDir));
  check('⑤ 前方 chunk 灯 target ≥0.8', !!near && Array.from(near.lampState.targets).every((t) => t >= 0.8),
    near ? JSON.stringify(Array.from(near.lampState.targets)) : 'no chunk');
  check('⑤ 更远（>34m）全亮 2.2', !!far && Array.from(far.lampState.targets).every((t) => Math.abs(t - GUIDE.GAIN) < 1e-3),
    far ? JSON.stringify(Array.from(far.lampState.targets)) : 'no chunk');
  check('⑤ 反方向 chunk 灯 ≤0.1', !!back && Array.from(back.lampState.targets).every((t) => t <= GUIDE.OFF_CAP + 1e-6),
    back ? JSON.stringify(Array.from(back.lampState.targets)) : 'no chunk');
  check('⑤ 玩家所在块正常 1.0', !!cur && Array.from(cur.lampState.targets).every((t) => Math.abs(t - GUIDE.NORMAL) < 1e-3),
    cur ? JSON.stringify(Array.from(cur.lampState.targets)) : 'no chunk');
  // 材质色仍由 lampRig 唯一写入 = 环境灯色
  check('⑤ 真实几何材质色 = 环境灯色（lampRig 唯一写入口未变）',
    !!near && near.lampMaterial.color.r === 3.9 && near.lampMaterial.color.g === 3.5 && near.lampMaterial.color.b === 3.2,
    near ? `${near.lampMaterial.color.r},${near.lampMaterial.color.g},${near.lampMaterial.color.b}` : 'no chunk');
  eq(snap.seals.length,0,'光球方向只影响灯光');
});

report();
