// A3 纯 node 审计：走廊"可走体积"里有哪些几何没有被 solid collider 覆盖（会穿模），
// 以及哪些 solid collider 附近没有几何（隐形墙）。
// 用法：node test/a3-walkline-audit.mjs
import * as THREE from 'three';
import { buildChunk } from '../src/world/generator.js';
import { chunkType } from '../src/world/layout.js';
import { CFG } from '../src/config.js';

const F = 2;
const OY = F * CFG.floorH;
const CH = CFG.chunk;
const ZC = CH / 2;               // corridor centre world z
const VOL = {                 // 走廊可走体积（世界坐标，相对 chunk 中心）
  y0: OY + 0.28, y1: OY + 1.78,
  z0: ZC - 1.36, z1: ZC + 1.36,
  xHalf: 10.5,
};

function findCx(type) {
  for (let cx = -60; cx <= 60; cx++) if (chunkType(cx, 0, F) === type) return cx;
  return null;
}

function aabbOverlap(a, b) {
  return a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY && a.minZ < b.maxZ && a.maxZ > b.minZ;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const report = {};
for (const type of ['window', 'sealed', 'classroom', 'stair', 'avenue', 'grand', 'pool', 'glitch', 'atrium']) {
  const cx = findCx(type);
  if (cx === null) continue;
  const rec = buildChunk(cx, 0, F);
  const ox = (cx + 0.5) * CH;
  const vol = { minX: ox - VOL.xHalf, maxX: ox + VOL.xHalf, minY: VOL.y0, maxY: VOL.y1, minZ: VOL.z0, maxZ: VOL.z1 };
  const solids = rec.colliders.filter((c) => c.solid);
  const uncovered = [];
  const geoBoxes = [];
  const seenTri = new Set();
  for (const mesh of rec.meshes) {
    const g = mesh.geometry;
    const pos = g.attributes.position.array;
    const idx = g.index ? g.index.array : null;
    const count = idx ? idx.length : pos.length / 3;
    for (let i = 0; i < count; i += 3) {
      const ia = idx ? idx[i] : i, ib = idx ? idx[i + 1] : i + 1, ic = idx ? idx[i + 2] : i + 2;
      _a.fromArray(pos, ia * 3); _b.fromArray(pos, ib * 3); _c.fromArray(pos, ic * 3);
      const tb = {
        minX: Math.min(_a.x, _b.x, _c.x), maxX: Math.max(_a.x, _b.x, _c.x),
        minY: Math.min(_a.y, _b.y, _c.y), maxY: Math.max(_a.y, _b.y, _c.y),
        minZ: Math.min(_a.z, _b.z, _c.z), maxZ: Math.max(_a.z, _b.z, _c.z),
      };
      if (!aabbOverlap(tb, vol)) continue;
      geoBoxes.push(tb);
      const key = `${tb.minX.toFixed(2)},${tb.minY.toFixed(2)},${tb.minZ.toFixed(2)},${tb.maxX.toFixed(2)},${tb.maxY.toFixed(2)},${tb.maxZ.toFixed(2)}`;
      if (seenTri.has(key)) continue;   // 同一盒子的两个三角形去重
      seenTri.add(key);
      // 覆盖率判定放宽 3cm：面与 collider 边界严格相等时 AABB 严格不等式会误报
      const tbE = { minX: tb.minX - 0.03, maxX: tb.maxX + 0.03, minY: tb.minY - 0.03, maxY: tb.maxY + 0.03, minZ: tb.minZ - 0.03, maxZ: tb.maxZ + 0.03 };
      const covered = solids.some((c) => aabbOverlap(tbE, c));
      if (!covered) uncovered.push({
        mat: mesh.userData.matKey,
        size: `${(tb.maxX - tb.minX).toFixed(2)}x${(tb.maxY - tb.minY).toFixed(2)}x${(tb.maxZ - tb.minZ).toFixed(2)}`,
        x: +((tb.minX + tb.maxX) / 2).toFixed(2), y: +((tb.minY + tb.maxY) / 2).toFixed(2), z: +((tb.minZ + tb.maxZ) / 2).toFixed(2),
      });
    }
  }
  // 反向：solid collider 在可走体积里、但附近 5cm 内没有几何（隐形墙）
  const invisible = [];
  for (const c of solids) {
    if (!aabbOverlap(c, vol)) continue;
    const near = geoBoxes.some((tb) => aabbOverlap({
      minX: tb.minX - 0.05, maxX: tb.maxX + 0.05, minY: tb.minY - 0.05, maxY: tb.maxY + 0.05, minZ: tb.minZ - 0.05, maxZ: tb.maxZ + 0.05,
    }, c));
    if (!near) invisible.push({ x: +((c.minX + c.maxX) / 2).toFixed(2), y: +((c.minY + c.maxY) / 2).toFixed(2), z: +((c.minZ + c.maxZ) / 2).toFixed(2) });
  }
  report[type] = {
    cx, trisInVolume: geoBoxes.length, uncovered: uncovered.length, invisibleWalls: invisible.length,
    uncoveredSample: uncovered.slice(0, 6),
    invisibleSample: invisible.slice(0, 3),
  };
}

console.log('\n===== a3 walkline audit (f=2, corridor volume y .28~1.78, z ±1.36) =====');
for (const [t, r] of Object.entries(report)) {
  console.log(`${t.padEnd(10)} tris=${String(r.trisInVolume).padStart(4)}  noCollider=${String(r.uncovered).padStart(3)}  invisibleColliders=${r.invisibleWalls}`);
  if (r.uncovered) console.log('    uncovered:', JSON.stringify(r.uncoveredSample));
}
const total = Object.values(report).reduce((n, r) => n + r.uncovered, 0);
console.log('TOTAL uncovered triangles in corridor walk volume:', total);
