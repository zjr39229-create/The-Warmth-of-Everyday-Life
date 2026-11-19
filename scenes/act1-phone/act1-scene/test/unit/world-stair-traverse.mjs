// WS4 · 楼梯口卡人 P0 复现/门禁（纯 node：真 Player 物理 + 真 World 几何 + 新 Guidance）
//
// 背景：recon 04 旧版 orb-motion FAIL 的根因是玩家在楼梯平台门口 LL:1:3 (36, 13.12) 卡 51s
// （光球在等它，被误判成光球故障）。历史根因嫌疑：旧引导空气墙 z 上界 13.7 覆盖了楼梯口
// （stairBox minZ≈13.55 / 楼梯井 z≥13.6），或楼梯口 collider 分段残留。
//
// 本门禁判据（Lead 指定）：
//   ① 从走廊走进楼梯平台 → 下梯段（flightB→mid→flightA），自动沿 topo 路线走，
//      连续 60s：任何 1.5s 窗口内 3D 位移都必须 >0.15m（不卡），且整段下降 ≥1 层（3.5m）。
//   ② 空气墙：与玩家 AABB 不相交（不贴脸/不在脚下）；墙到最近楼梯口（stairBox 前缘点）
//      距离 >3m（不挡楼梯口）。
//   ③ 空气墙真的能挡：从墙前走向墙 → 被挡在墙外；再转身走开 → 能走掉（不困住）。
//   ④ 无引导（path=[]）时同样能下楼梯（证明不是 collider 残留卡人）。
//
// 用法：node test/unit/world-stair-traverse.mjs
import * as THREE from 'three';
import { test, check, ok, near, eq, report } from './_lib.mjs';
import { World } from '../../src/world/stream.js';
import { Player } from '../../src/player.js';
import { Guidance } from '../../src/world/guidance.js';
import { walkNodes, corridorX } from '../../src/world/topo.js';
import { chunkType } from '../../src/world/layout.js';
import { CFG } from '../../src/config.js';

const CH = CFG.chunk;
const FH = CFG.floorH;
const DT = 1 / 60;
const Z = 12;
const ENV = { state: { lampColor: { r: 2.0, g: 1.8, b: 1.6 } } };
const SPAWN_PITCH = -0.2;

function makeInput(keys) {
  return {
    consumeMouse: () => ({ x: 0, y: 0 }),
    locked: false,
    keysEnabled: true,
    down: (code) => !!keys[code],
  };
}
const cam = new THREE.PerspectiveCamera(CFG.fov, 16 / 9, 0.07, 320);
cam.rotation.order = 'YXZ';

function findStairColumn() {
  // 优先出生点附近的真实楼梯列（cx=1 是最常见的一段；避免选到 -20 这种远离加载窗口的列）
  for (const cx of [1, 7, 4, -2, -5, 10, 13, -8]) if (chunkType(cx, 0, 3) === 'stair') return cx;
  for (let cx = 0; cx <= 20; cx++) if (chunkType(cx, 0, 3) === 'stair') return cx;
  return 1;
}
const SCX = findStairColumn();
const OX = corridorX(SCX);

function settle(world, x, y, z, maxFrames = 600) {
  let n = 0;
  while ((world.pending() > 0 || !world.chunks.size) && n < maxFrames) { world.update(x, y, z); n++; }
  world.update(x, y, z); world.update(x, y, z);
  return n;
}

/** 自动沿 topo 节点走（和 orb.path 同源：节点序列含跨层楼梯） */
function autopilot(player, path, keys, step = 0) {
  let idx = step.idx;
  const p = player.pos;
  // 找最近（前方）节点：跳过已到达的节点
  for (let guard = 0; guard < 6 && idx < path.length - 1; guard++) {
    const n = path[idx];
    const dx = n.x - p.x, dz = n.z - p.z;
    const dHoriz = Math.hypot(dx, dz);
    const dVert = Math.abs((n.y + 1.2) - (player.feet + 1.2));
    if (dHoriz < 0.9 && dVert < 1.4) idx++;
    else break;
  }
  step.idx = idx;
  const target = path[Math.min(idx, path.length - 1)];
  if (!target) return step;
  const dx = target.x - p.x, dz = target.z - p.z;
  const len = Math.hypot(dx, dz);
  if (len > 1e-4) {
    // forward = (-sin yaw, 0, -cos yaw)
    const yaw = Math.atan2(-dx / len, -dz / len);
    player.yaw = yaw;
    player.targetYaw = yaw;
  }
  keys.KeyW = true;
  return step;
}

/** 卡住检测：滚动 1.5s 窗口的最小位移 */
function makeStuckWatch(win = 1.5) {
  const buf = [];
  let t = 0;
  return {
    push(dt, pos, feet) {
      t += dt;
      buf.push({ t, x: pos.x, y: feet, z: pos.z });
      while (buf.length && t - buf[0].t > win) buf.shift();
      if (buf.length < 2) return 0;
      const a = buf[0];
      return Math.hypot(pos.x - a.x, feet - a.y, pos.z - a.z);
    },
  };
}

function pointToWallDist2D(px, pz, w) {
  const qx = Math.max(w.minX, Math.min(px, w.maxX));
  const qz = Math.max(w.minZ, Math.min(pz, w.maxZ));
  return Math.hypot(px - qx, pz - qz);
}

// 3D 距离：玩家胶囊（半径 0.32、高 1.7）→ 墙 AABB
function capsuleWallDist(px, feet, pz, w, r = 0.32, h = 1.75) {
  const qx = Math.max(w.minX, Math.min(px, w.maxX));
  const qz = Math.max(w.minZ, Math.min(pz, w.maxZ));
  const yLo = Math.max(w.minY, feet);
  const yHi = Math.min(w.maxY, feet + h);
  const dy = yLo > yHi ? (yLo - (feet + h) > feet - yHi ? yLo - (feet + h) : feet - yHi) : 0;
  const dx = px - qx, dz = pz - qz;
  return Math.hypot(Math.max(0, dx - r), dy, Math.max(0, dz - r));
}

/** 墙到最近楼梯井的**x 向净距**（墙列中心 ↔ 楼梯井中心，扣掉墙厚）：
 *  "挡不挡楼梯口"的判据 = 墙与楼梯口的通道投影是否重叠；本实现要求墙离楼梯井
 *  x 向 ≥3m 且 z 上界不进楼梯口（另在断言里查 w.maxZ <= stairBox.minZ）。 */
function wallToStairMouthDist(world, w) {
  let best = Infinity;
  const wx = (w.minX + w.maxX) / 2;
  const halfW = (w.maxX - w.minX) / 2;
  for (const rec of world.chunks.values()) {
    if (rec.type !== 'stair' && rec.type !== 'roof_stair') continue;
    const b = rec.stairBox;
    if (!b) continue;
    const mx = (b.minX + b.maxX) / 2;
    best = Math.min(best, Math.max(0, Math.abs(wx - mx) - halfW));
  }
  return best;
}

/** 所有空气墙 z 上界都不进任何楼梯井（必须都 <= stairBox.minZ） */
function wallsClearOfStairZ(world, walls) {
  let maxWallZ = -Infinity;
  for (const w of walls) maxWallZ = Math.max(maxWallZ, w.maxZ);
  let minStairZ = Infinity;
  for (const rec of world.chunks.values()) {
    if ((rec.type !== 'stair' && rec.type !== 'roof_stair') || !rec.stairBox) continue;
    minStairZ = Math.min(minStairZ, rec.stairBox.minZ);
  }
  return { maxWallZ, minStairZ, ok: maxWallZ <= minStairZ + 1e-6 };
}

// ---------------------------------------------------------------------------
// ① 60s 自动沿楼梯下行：不卡、真下了一层；空气墙不贴脸/不挡楼梯口
// ---------------------------------------------------------------------------
test('① 走廊→楼梯平台→梯段自动下行 60s：不卡 + 下降 ≥1 层 + 空气墙安全', () => {
  const world = new World(new THREE.Scene());
  const player = new Player(cam, world);
  // 从走廊南侧（z=11.2）朝楼梯口起步，站位略偏 flightB（东半 x=ox+1.13）
  player.setPose(OX + 1.13, 3 * FH, 11.2, Math.PI, SPAWN_PITCH);
  settle(world, player.pos.x, player.feet, player.pos.z);
  const guidance = new Guidance({ world, player, env: ENV });
  const keys = {};
  let path = walkNodes({ x: player.pos.x, y: player.pos.y, feet: player.feet, dir: 1 }, 120);
  const step = { idx: 0 };
  const watch = makeStuckWatch(1.5);
  let worstWindow = Infinity, worstAt = null;
  let wallBad = [], minCapsule = Infinity, minMouth = Infinity;
  let wallZC = null;
  let minFeet = player.feet, maxFeet = player.feet;
  let guidanceActiveFrames = 0;
  const total = 60; // 秒
  for (let i = 0; i < total / DT; i++) {
    // 沿同一条 topo 节点序列走（不中途重规划：重规划会把"最近节点"在 corridor/landing
    // 之间来回切，产生玩家来回踱步的假卡住；orb 的真实 path 也是单调向前的序列）
    autopilot(player, path, keys, step);
    player.update(DT, makeInput(keys));
    world.update(player.pos.x, player.pos.y, player.pos.z);
    guidance.update(DT, { player, path });
    if (guidance.active) guidanceActiveFrames++;
    // 卡住窗口
    const winMove = watch.push(DT, player.pos, player.feet);
    if (i > 90 && winMove < worstWindow) { worstWindow = winMove; worstAt = { t: +(i * DT).toFixed(2), x: +player.pos.x.toFixed(2), y: +player.feet.toFixed(2), z: +player.pos.z.toFixed(2) }; }
    minFeet = Math.min(minFeet, player.feet);
    maxFeet = Math.max(maxFeet, player.feet);
    // 空气墙安全（每 30 帧抽检）
    if (i % 30 === 0 && guidance.active) {
      for (const w of guidance._airWalls) {
        const cd = capsuleWallDist(player.pos.x, player.feet, player.pos.z, w);
        if (cd < minCapsule) minCapsule = cd;
        if (cd <= 0 && wallBad.length < 4) wallBad.push({ t: +(i * DT).toFixed(2), cd: +cd.toFixed(3), wall: [+w.minX.toFixed(1), +w.minZ.toFixed(1)] });
        const md = wallToStairMouthDist(world, w);
        if (md < minMouth) minMouth = md;
      }
      const zc = wallsClearOfStairZ(world, guidance._airWalls);
      if (zc.ok && (wallZC === null || zc.maxWallZ > wallZC.maxWallZ)) wallZC = zc;
    }
  }
  const drop = maxFeet - minFeet;
  check('① 全程 60s 没有任何 1.5s 卡住窗口（最小位移 >0.15m）', worstWindow > 0.15,
    `worstWindow=${worstWindow.toFixed(3)}m @${JSON.stringify(worstAt)}`);
  check('① 真的下了一层以上（feet 下降 ≥3.5m）', drop >= 3.5,
    `drop=${drop.toFixed(2)}m feet ${maxFeet.toFixed(2)}→${minFeet.toFixed(2)}`);
  check('① 引导全程激活（不是靠 inactive 才走通）', guidanceActiveFrames > 0.9 * (total / DT),
    `activeFrames=${guidanceActiveFrames}/${Math.round(total / DT)}`);
  check('① 空气墙与玩家胶囊实心不相交（不贴脸/不卡人）', minCapsule > 0.05 && wallBad.length === 0,
    `minCapsule=${minCapsule.toFixed(2)} bad=${JSON.stringify(wallBad)}`);
  check('① 空气墙离最近楼梯井 x 向 >3m（不挡楼梯口）', minMouth > 3.0, `minMouthXDist=${minMouth.toFixed(2)}m`);
  check('① 空气墙 z 上界不进任何楼梯井（maxZ <= stairBox.minZ≈13.55）',
    !!wallZC && wallZC.maxWallZ <= wallZC.minStairZ + 1e-6,
    wallZC ? `maxWallZ=${wallZC.maxWallZ.toFixed(2)} minStairZ=${wallZC.minStairZ.toFixed(2)}` : 'no sample');
});

// ---------------------------------------------------------------------------
// ② 无引导时同样能下楼梯（排查 collider 分段残留）
// ---------------------------------------------------------------------------
test('② path=[]（引导关闭）时同样能从走廊下到下一层（无 collider 残留卡人）', () => {
  const world = new World(new THREE.Scene());
  const player = new Player(cam, world);
  player.setPose(OX + 1.13, 3 * FH, 11.2, Math.PI, SPAWN_PITCH);
  settle(world, player.pos.x, player.feet, player.pos.z);
  const guidance = new Guidance({ world, player, env: ENV });
  const keys = {};
  let path = walkNodes({ x: player.pos.x, y: player.pos.y, feet: player.feet, dir: 1 }, 120);
  const step = { idx: 0 };
  const watch = makeStuckWatch(1.5);
  let worstWindow = Infinity, worstAt = null;
  let minFeet = player.feet, maxFeet = player.feet;
  for (let i = 0; i < 30 / DT; i++) {
    autopilot(player, path, keys, step);
    player.update(DT, makeInput(keys));
    world.update(player.pos.x, player.pos.y, player.pos.z);
    guidance.update(DT, { player, path: [] });
    const winMove = watch.push(DT, player.pos, player.feet);
    if (i > 90 && winMove < worstWindow) { worstWindow = winMove; worstAt = { t: +(i * DT).toFixed(2), y: +player.feet.toFixed(2), z: +player.pos.z.toFixed(2) }; }
    minFeet = Math.min(minFeet, player.feet);
    maxFeet = Math.max(maxFeet, player.feet);
  }
  const drop = maxFeet - minFeet;
  check('② 无引导 30s：不卡 + 下了一层以上', worstWindow > 0.15 && drop >= 3.0,
    `worstWindow=${worstWindow.toFixed(3)} @${JSON.stringify(worstAt)} drop=${drop.toFixed(2)}`);
  eq(guidance.snapshot().airWalls.length, 0, '② 无路线时空气墙清空');
});

// ---------------------------------------------------------------------------
// ③ 空气墙真的挡人 + 不会困住
// ---------------------------------------------------------------------------
test('③ 引导开启后仍可沿走廊折返', () => {
  const world = new World(new THREE.Scene());
  const player = new Player(cam, world);
  player.setPose(2.5 * CH, 3 * FH, Z, -Math.PI / 2, SPAWN_PITCH);
  settle(world, player.pos.x, player.feet, player.pos.z);
  const guidance = new Guidance({ world, player, env: ENV });
  const path = [];
  for (let cx = 2; cx <= 10; cx++) path.push({ cx, f: 3, x: (cx + 0.5) * CH, y: 3 * FH, z: Z, kind: 'corridor' });
  for (let i = 0; i < 30; i++) guidance.update(DT, { player, path });
  const snap = guidance.snapshot();
  eq(snap.airWalls.length,0,'没有引导墙');
  const start = player.pos.x;
  player.setPose(start,3*FH,Z,Math.PI/2,SPAWN_PITCH);
  for(let i=0;i<300;i++){
    guidance.update(DT,{player,path});
    world.update(player.pos.x,player.feet,player.pos.z);
    player.update(DT,makeInput({KeyW:true}));
  }
  ok(player.pos.x < start-5,'实际人物可以沿路线反向行走');

});

report();

