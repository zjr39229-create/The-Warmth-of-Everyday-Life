// B（无限向下）纯 node 门禁：不启浏览器，验证
//   ① 楼层窗口随玩家向下移动（f 可以为负），旧楼层/远处楼层被卸载
//   ② 任意楼层都能站住：楼梯列 landing 上存在 walk collider，且下一层已加载
//   ③ stair chunk 不再在 f=0 封底（井道连续）
//   ④ ensureStairAhead 在负楼层返回 f、f-1、f-2 的落点
// 用法：node test/infinite-down.mjs
import * as THREE from 'three';
import { World } from '../src/world/stream.js';
import { buildChunk } from '../src/world/generator.js';
import { chunkType, ROOF } from '../src/world/layout.js';
import { CFG } from '../src/config.js';

const FH = CFG.floorH;
const fails = [];
const lines = [];
function check(name, ok, detail = '') {
  lines.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
  if (!ok) fails.push(name);
}

// 找一个 stair 列，作为下楼的锚点
let stairCx = null;
for (let cx = 0; cx < 40; cx++) if (chunkType(cx, 0, 0) === 'stair') { stairCx = cx; break; }
const stairX = (stairCx + 0.5) * CFG.chunk;
const landingZ = CFG.chunk / 2 + 2.68;

const world = new World(new THREE.Scene());
function settleAt(x, y, z, maxFrames = 400) {
  let n = 0;
  // R4 fix（world-guidance 定位）：先跑一帧让新位姿的 desired/队列生效，再进排空循环；
  // 否则上一场景已排空时 pending()===0 && chunks.size>0 直接跳过，新位姿永远不建（机器快时必红）。
  world.update(x, y, z); n++;
  while ((world.pending() > 0 || !world.chunks.size) && n < maxFrames) { world.update(x, y, z); n++; }
  // 再跑两帧让传感器/队列稳定
  world.update(x, y, z); world.update(x, y, z);
  return n;
}

function floorsLoaded() {
  const fs = new Set();
  for (const key of world.chunks.keys()) fs.add(Number(key.split(',')[2]));
  return [...fs].sort((a, b) => a - b);
}

// ---- ① 楼层窗口 ----
settleAt(stairX, 4 * FH, landingZ);
let fl = floorsLoaded();
check('① 出生层窗口 (pf=4) 含 2..5、不含 0/1', fl.includes(2) && fl.includes(5) && !fl.includes(0) && !fl.includes(1), `floors=${fl.join(',')}`);

settleAt(stairX, 0, landingZ);
fl = floorsLoaded();
check('① pf=0 时加载负楼层（floor -2 存在，最低 <= -2）', fl.includes(-2) && fl.includes(-1) && fl.includes(0) && Math.min(...fl) <= -2, `floors=${fl.join(',')}`);

settleAt(stairX, -6 * FH, landingZ);
fl = floorsLoaded();
check('① pf=-6 时窗口为 -8 及以上，旧正层全被卸载（含 1 层滞后余量）',
  Math.min(...fl) === -8 && Math.max(...fl) <= -1, `floors=${fl.join(',')}`);

const badKeys = [...world.chunks.keys()].filter((k) => Number(k.split(',')[2]) > ROOF);
check('① 没有超过屋顶的楼层', badKeys.length === 0, badKeys.slice(0, 3).join('|'));

// ---- ② 连续下行：每一层都能站住 + 下一层已加载 ----
let standOk = 0, standBad = [];
for (let f = 4; f >= -12; f--) {
  settleAt(stairX, f * FH, landingZ);
  const near = world.collidersNear(stairX, f * FH + 0.05, landingZ);
  const walk = near.filter((c) => c.walk);
  const minDiff = walk.length ? Math.min(...walk.map((c) => Math.abs(c.maxY - f * FH))) : Infinity;
  const hasSupport = minDiff < 0.06;
  const below = world.chunks.has(`${stairCx},0,${f - 1}`);
  const above = world.chunks.has(`${stairCx},0,${f + 1}`);
  if (hasSupport && below && above) standOk++;
  else standBad.push({ f, hasSupport, minDiff: +minDiff.toFixed(3), below, above });
}
check('② 从 4 层连续下行到 -12 层：每层有落脚面、上下层都已加载', standBad.length === 0,
  standBad.length ? JSON.stringify(standBad.slice(0, 4)) : `ok=${standOk}`);

// ---- ③ stair chunk 在负楼层不封底 ----
for (const f of [-1, -3]) {
  const rec = buildChunk(stairCx, 0, f);
  const oy = f * FH;
  const walk = rec.colliders.filter((c) => c.walk);
  const tops = walk.map((c) => c.maxY);
  const landY = oy;                       // landing 面
  const treads = walk.filter((c) => c.maxY > oy - 0.01 && c.maxY < oy + 2.11).length;
  // "封底"会在 oy-0.3 处铺满 x∈±2.2 / z∈3.45..8.6 的整块地板；检查井道区域没有 y≈oy-0.15 的大 walk 面
  const pitCap = walk.filter((c) => Math.abs(c.maxY - (oy - 0.15)) < 0.06 &&
    c.maxX - c.minX > 2.0 && c.maxZ - c.minZ > 2.0);
  check(`③ stair(f=${f}) 有 landing/treads 且井道未封底`, landY !== undefined && treads >= 12 && pitCap.length === 0,
    `treads=${treads} pitCap=${pitCap.length}`);
}

// ---- ④ ensureStairAhead 返回负楼层落点 ----
settleAt(stairX, -4 * FH, landingZ);
const r = world.ensureStairAhead({ x: stairX, z: landingZ, feet: -4 * FH, dirX: 1, dirZ: 0, maxCols: 2 });
check('④ ensureStairAhead(negative floor) 返回 ok + f/f-1/f-2 落点',
  r.ok && r.targets.length === 3 && r.targets.map((t) => t.f).join(',') === '-4,-5,-6',
  JSON.stringify(r.targets.map((t) => t.f)));

// ---- ⑤ 真玩家物理（纯 node 跑 Player）：直坠会落到下一层、楼梯能往上走 ----
const { Player } = await import('../src/player.js');
const cam = new THREE.PerspectiveCamera(58, 16 / 9, 0.07, 320);
cam.rotation.order = 'YXZ';
const player = new Player(cam, world);
const keyInput = (pressed) => ({
  consumeMouse: () => ({ x: 0, y: 0 }),
  locked: false,
  keysEnabled: true,
  down: (code) => (pressed ? code === 'KeyW' : false),
});

// 5a：从 stair 井道上方 3m 直坠 → 应落到井道内的楼梯结构上（不穿世界、不无限下落）
const shaftZ = CFG.chunk / 2 + 5.0;   // 井道中段（local z=5，floor/ceiling 都被 cut）
const shaftX = stairX + 1.2;
settleAt(shaftX, 2 * FH + 3, shaftZ);
player.setPose(shaftX, 2 * FH + 3.0, shaftZ, 0, 0);
for (let i = 0; i < 300; i++) player.update(1 / 60, keyInput(false));
const fellTo = player.feet;
settleAt(shaftX, fellTo + 0.1, shaftZ);
const nearFall = world.collidersNear(shaftX, fellTo + 0.1, shaftZ).filter((c) => c.walk);
const minFallDiff = nearFall.length ? Math.min(...nearFall.map((c) => Math.abs(c.maxY - fellTo))) : Infinity;
check('⑤ 直坠会落到井道结构上（有落脚面、没有无限下落）',
  Math.abs(player.vy) < 0.2 && fellTo > 2 * FH - 4 && fellTo < 2 * FH + 4 && minFallDiff < 0.12,
  `feet=${fellTo.toFixed(2)} vy=${player.vy.toFixed(2)} supportDiff=${minFallDiff.toFixed(3)}`);

// 5b：negative floor 的楼梯能往上走（证明 flight 台阶 collider 在 f<0 也工作）
settleAt(stairX, -3 * FH, landingZ);
player.setPose(stairX - 1.2, -3 * FH, landingZ, Math.PI, 0); // 面朝 +Z（flight A 上行）
for (let i = 0; i < 300; i++) player.update(1 / 60, keyInput(true));
const climbed = player.feet - (-3 * FH);
check('⑤ 负楼层楼梯可上行（走 5s 至少升高 1.5m）', climbed > 1.5,
  `climbed=${climbed.toFixed(2)} feet=${player.feet.toFixed(2)}`);

// ---- ⑦ 楼梯几何跨层连续（负楼层也要能真的走下去）----
// 每层 landing(top=f*4.2) 必须与下一层 chunk 的 flight B 顶踏面齐平且 z 相邻，
// 且下一层 chunk 的 mid landing (top=(f-1)*4.2+2.1) 与 flight A 底踏面存在。
function walkOf(cx, f) {
  return buildChunk(cx, 0, f).colliders.filter((c) => c.walk);
}
const badStairs = [];
for (const f of [2, 0, -3, -7]) {
  const top = f * FH;
  const landTop = walkOf(stairCx, f).filter((c) => Math.abs(c.maxY - top) < 0.02);
  const below = walkOf(stairCx, f - 1);
  const flightBTop = below.filter((c) => Math.abs(c.maxY - top) < 0.02 && c.minZ > 15.2 && c.maxZ < 16.1);
  const midTop = below.filter((c) => Math.abs(c.maxY - ((f - 1) * FH + 2.1)) < 0.02);
  const flightABottom = below.filter((c) => Math.abs(c.maxY - ((f - 1) * FH + 0.175)) < 0.02 && c.minZ > 15.2);
  const ok = landTop.length > 0 && flightBTop.length > 0 && midTop.length > 0 && flightABottom.length > 0;
  if (!ok) badStairs.push({ f, landTop: landTop.length, flightBTop: flightBTop.length, midTop: midTop.length, flightABottom: flightABottom.length });
}
check('⑦ 楼梯跨层连续：landing↔下层 flightB 顶踏面↔mid landing↔flightA 底踏面', badStairs.length === 0,
  badStairs.length ? JSON.stringify(badStairs) : 'f=2,0,-3,-7 全部衔接');

// ---- ⑧ 负楼层生成的不是空气块 ----
settleAt(stairX, -6 * FH, landingZ);
const airs = [...world.chunks.entries()].filter(([, rec]) => rec.type === 'air').map(([k]) => k);
check('⑧ 负楼层窗口内没有 air chunk（都真的生成了建筑）', airs.length === 0, airs.slice(0, 4).join('|'));

console.log('\n===== infinite-down (pure node) =====');
for (const l of lines) console.log(l);
if (fails.length) { console.log(`\nRESULT: FAIL (${fails.length})`); process.exit(1); }
console.log('\nRESULT: PASS');
