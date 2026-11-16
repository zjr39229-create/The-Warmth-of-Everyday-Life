// 纯 node 几何审计：找出"共面且投影重叠"的表面（z-fighting / 接缝闪烁的几何根因）。
// 覆盖 A1 候选：墙底=地板顶、墙顶=楼板底/顶、整层墙顶=上层楼板顶等。
// 用法：node test/a1-coplanar-audit.mjs
import * as THREE from 'three';
import { buildChunk } from '../src/world/generator.js';
import { chunkType } from '../src/world/layout.js';
import { setWallOverlap } from '../src/world/kit.js';

// 用法：node test/a1-coplanar-audit.mjs [wallOverlap=0]
const WALL_OVERLAP = Number(process.argv[2] || 0);
setWallOverlap(WALL_OVERLAP);

const F = 2;
const OY = F * 4.2;
const EPS = 1e-3;

function findCx(type) {
  for (let cx = -60; cx <= 60; cx++) {
    if (chunkType(cx, 0, F) === type) return cx;
  }
  return null;
}

const seen = new Map(); // 全局：planeKey -> 三角形列表（跨 chunk 也检查）
function planeKey(n, c) {
  const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
  const axis = ax > ay && ax > az ? 'x' : ay > az ? 'y' : 'z';
  const coord = axis === 'x' ? c.x : axis === 'y' ? c.y : c.z;
  // 同向共面才会 z-fight；反向共面因 FrontSide 背面剔除不可能同时可见
  const sign = (axis === 'x' ? n.x : axis === 'y' ? n.y : n.z) >= 0 ? '+' : '-';
  return `${axis}${sign}:${coord.toFixed(3)}`;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _n = new THREE.Vector3(), _ab = new THREE.Vector3(), _ac = new THREE.Vector3();

function addMeshTriangles(mesh) {
  const g = mesh.geometry;
  const pos = g.attributes.position.array;
  const idx = g.index ? g.index.array : null;
  const count = idx ? idx.length : pos.length / 3;
  for (let i = 0; i < count; i += 3) {
    const ia = idx ? idx[i] : i, ib = idx ? idx[i + 1] : i + 1, ic = idx ? idx[i + 2] : i + 2;
    _a.fromArray(pos, ia * 3); _b.fromArray(pos, ib * 3); _c.fromArray(pos, ic * 3);
    _ab.subVectors(_b, _a); _ac.subVectors(_c, _a);
    _n.crossVectors(_ab, _ac);
    const area = _n.length() / 2;
    if (area < 1e-5) continue;
    _n.normalize();
    const ax = Math.abs(_n.x), ay = Math.abs(_n.y), az = Math.abs(_n.z);
    if (Math.max(ax, ay, az) < 0.999) continue; // 只审轴对齐面（盒子）
    const cx = (_a.x + _b.x + _c.x) / 3, cy = (_a.y + _b.y + _c.y) / 3, cz = (_a.z + _b.z + _c.z) / 3;
    const axis = ax > ay && ax > az ? 'x' : ay > az ? 'y' : 'z';
    // 2D bbox
    const u0 = axis === 'x' ? _a.z : _a.x, u1 = axis === 'x' ? _c.z : _c.x;
    const v0 = axis === 'x' ? _a.y : _a.y, v1 = axis === 'y' ? _c.z : _c.z;
    let uMin, uMax, vMin, vMax;
    if (axis === 'y') { uMin = Math.min(_a.x, _b.x, _c.x); uMax = Math.max(_a.x, _b.x, _c.x); vMin = Math.min(_a.z, _b.z, _c.z); vMax = Math.max(_a.z, _b.z, _c.z); }
    else if (axis === 'x') { uMin = Math.min(_a.z, _b.z, _c.z); uMax = Math.max(_a.z, _b.z, _c.z); vMin = Math.min(_a.y, _b.y, _c.y); vMax = Math.max(_a.y, _b.y, _c.y); }
    else { uMin = Math.min(_a.x, _b.x, _c.x); uMax = Math.max(_a.x, _b.x, _c.x); vMin = Math.min(_a.y, _b.y, _c.y); vMax = Math.max(_a.y, _b.y, _c.y); }
    void u0; void u1; void v0; void v1;
    const key = planeKey(_n, { x: cx, y: cy, z: cz });
    if (!seen.has(key)) seen.set(key, []);
    const vkey = (v) => `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    seen.get(key).push({
      key, axis, area, uMin, uMax, vMin, vMax, x: cx, y: cy, z: cz, mesh: mesh.userData.matKey,
      v: [vkey(_a), vkey(_b), vkey(_c)],
    });
  }
}

const types = ['window', 'sealed', 'classroom', 'stair', 'avenue', 'grand', 'pool', 'glitch', 'atrium'];
for (const type of types) {
  const cx = findCx(type);
  if (cx === null) { console.log(type, 'not found'); continue; }
  const d = buildChunk(cx, 0, F);
  for (const m of d.meshes) addMeshTriangles(m);
}

// 同一平面组内找"投影重叠"的三角形对（排除同一 quad 的两个三角形：共享 ≥2 个顶点位置）
const dup = [];
let checked = 0;
for (const [, list] of seen) {
  if (list.length < 2) continue;
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const A = list[i], B = list[j];
      // 排除同一 quad 的两个三角形（共享两个顶点位置）以及同一盒子的相邻面
      let shared = 0;
      for (const va of A.v) if (B.v.includes(va)) shared++;
      if (shared >= 2) continue;
      const ou = Math.min(A.uMax, B.uMax) - Math.max(A.uMin, B.uMin);
      const ov = Math.min(A.vMax, B.vMax) - Math.max(A.vMin, B.vMin);
      if (ou <= EPS || ov <= EPS) continue;
      const overlapArea = ou * ov;
      if (overlapArea < 0.004) continue; // > 4cm² 才算可见
      checked++;
      dup.push({
        plane: A.key, area: +overlapArea.toFixed(4),
        a: { x: +A.x.toFixed(2), y: +A.y.toFixed(2), z: +A.z.toFixed(2), mat: A.mesh },
        b: { x: +B.x.toFixed(2), y: +B.y.toFixed(2), z: +B.z.toFixed(2), mat: B.mesh },
      });
    }
  }
}

const byPlane = {};
for (const d of dup) byPlane[d.plane] = (byPlane[d.plane] || 0) + 1;
const sorted = Object.entries(byPlane).sort((a, b) => b[1] - a[1]);
console.log(`\n=== coplanar overlap audit (f=${F}, ${types.length} chunk types) ===`);
console.log('plane groups:', seen.size, ' overlapping pairs:', dup.length);
const axisCount = {};
for (const d of dup) { const ax = d.plane.split(':')[0]; axisCount[ax] = (axisCount[ax] || 0) + 1; }
console.log('by axis:', JSON.stringify(axisCount));
console.log('top planes:', JSON.stringify(sorted.slice(0, 18)));
console.log('samples:', JSON.stringify(dup.slice(0, 12), null, 1));
