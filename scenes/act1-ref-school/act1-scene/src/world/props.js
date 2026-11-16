// props.js — reusable low-poly white-model prop library (world-core).
//
// Builders take a ChunkBuilder `ctx` plus options in WORLD coordinates and
// return ctx (chainable). Convention: `y` is the floor top (or the mounting
// surface for ceiling props); props face local -Z before yaw.
//
// PERFORMANCE: props are built as *merged* geometry — one append per material
// group instead of one per box — and the merged geometry is cached per prop
// variant, so a classroom full of desks costs a handful of chunk-builder calls.
//
// world-special may import this file read-only (see docs/TEAM.md).
import * as THREE from 'three';

// ---------------------------------------------------------------------------
// single-box template (24 verts / 36 idx, flat normals)
// ---------------------------------------------------------------------------
const TPL = (() => {
  const faces = [
    { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
    { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
    { n: [0, 1, 0], u: [0, 0, 1], v: [1, 0, 0] },
    { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
    { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
    { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
  ];
  const pos = [], nrm = [], idx = [];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let fi = 0; fi < faces.length; fi++) {
    const { n, u, v } = faces[fi];
    const base = fi * 4;
    for (const [su, sv] of corners) {
      for (let a = 0; a < 3; a++) pos.push(n[a] * 0.5 + u[a] * su * 0.5 + v[a] * sv * 0.5);
      nrm.push(n[0], n[1], n[2]);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), idx };
})();

const _pos = new THREE.Vector3();
const _nrm = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _m = new THREE.Matrix4();
const _nm = new THREE.Matrix3();

/** transform frame: position + yaw/pitch/roll (radians, YXZ euler order) */
export function frame(x, y, z, o = {}) {
  _e.set(o.pitch || 0, o.yaw || 0, o.roll || 0, 'YXZ');
  _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(_v.set(x, y, z), _q, _s.set(1, 1, 1));
}

/** world point from a local point of a prop frame */
export function pnt(f, lx, ly, lz, out = new THREE.Vector3()) {
  return out.set(lx, ly, lz).applyMatrix4(f);
}

// ---------------------------------------------------------------------------
// merged geometry cache: parts -> { matte: BufferGeometry, metal: ... }
// part = { m:'matte'|'metal'|..., w,h,d, x,y,z, rx,ry,rz }
// ---------------------------------------------------------------------------
const geoCache = new Map();
export const geoStats = { built: 0, hits: 0 };

export function pbox(w, h, d, x, y, z, o = {}) {
  return { m: o.m || 'paint', w, h, d, x, y, z, rx: o.rx || 0, ry: o.ry || 0, rz: o.rz || 0 };
}

function buildMerged(parts) {
  const groups = new Map();
  for (const p of parts) {
    if (p.w <= 0 || p.h <= 0 || p.d <= 0) continue;
    let g = groups.get(p.m);
    if (!g) { g = []; groups.set(p.m, g); }
    g.push(p);
  }
  const out = new Map();
  for (const [mat, list] of groups) {
    const nv = list.length * 24;
    const pos = new Float32Array(nv * 3);
    const nrm = new Float32Array(nv * 3);
    const idx = nv > 65535 ? new Uint32Array(list.length * 36) : new Uint16Array(list.length * 36);
    let vo = 0, io = 0;
    for (const p of list) {
      _e.set(p.rx, p.ry, p.rz, 'YXZ');
      _q.setFromEuler(_e);
      _m.compose(_pos.set(p.x, p.y, p.z), _q, _s.set(p.w, p.h, p.d));
      _nm.getNormalMatrix(_m);
      for (let i = 0; i < 24; i++) {
        _pos.fromArray(TPL.pos, i * 3).applyMatrix4(_m);
        pos[(vo + i) * 3] = _pos.x; pos[(vo + i) * 3 + 1] = _pos.y; pos[(vo + i) * 3 + 2] = _pos.z;
        _nrm.fromArray(TPL.nrm, i * 3).applyMatrix3(_nm).normalize();
        nrm[(vo + i) * 3] = _nrm.x; nrm[(vo + i) * 3 + 1] = _nrm.y; nrm[(vo + i) * 3 + 2] = _nrm.z;
      }
      for (let i = 0; i < 36; i++) idx[io + i] = vo + TPL.idx[i];
      vo += 24; io += 36;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
    out.set(mat, geo);
  }
  return out;
}

const _localFrame = new THREE.Matrix4();
const _worldFrame = new THREE.Matrix4();

/** append a cached merged prop (local space) at a world frame */
function emit(ctx, fWorld, key, buildParts) {
  let geos = geoCache.get(key);
  if (!geos) {
    geos = buildMerged(buildParts());
    geoCache.set(key, geos);
    geoStats.built++;
  } else {
    geoStats.hits++;
  }
  for (const [mat, geo] of geos) ctx.geo(mat, geo, fWorld);
}

/** append merged geometry WITHOUT caching (unique/rng-driven props) */
function emitUnique(ctx, fWorld, parts) {
  const geos = buildMerged(parts);
  for (const [mat, geo] of geos) {
    ctx.geo(mat, geo, fWorld);
    geo.dispose && geo.dispose(); // attributes are copied by ctx.geo
  }
}

/** raw rotated box in world space (stairs / soffits etc.) */
export function rotBox(ctx, mat, w, h, d, x, y, z, o = {}) {
  _e.set(o.pitch || 0, o.yaw || 0, o.roll || 0, 'YXZ');
  _q.setFromEuler(_e);
  _m.compose(_v.set(x, y, z), _q, _s.set(w, h, d));
  ctx.geo(mat, TPL_BOX(), _m, o.color);
}
let _tplBox = null;
function TPL_BOX() {
  if (_tplBox) return _tplBox;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(TPL.pos.slice(), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(TPL.nrm.slice(), 3));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(TPL.idx), 1));
  _tplBox = g;
  return g;
}

/** box in prop-local coordinates (used by unique props) */
export function part(ctx, mat, f, w, h, d, lx, ly, lz, o = {}) {
  if (w <= 0 || h <= 0 || d <= 0) return;
  _e.set(o.pitch || 0, o.yaw || 0, o.roll || 0, 'YXZ');
  _q.setFromEuler(_e);
  _localFrame.compose(_v.set(lx, ly, lz), _q, _s.set(w, h, d));
  _worldFrame.copy(f).multiply(_localFrame);
  ctx.geo(mat, TPL_BOX(), _worldFrame, o.color);
}

/** cylinder in prop-local coordinates */
const UNIT_CYL = new THREE.CylinderGeometry(1, 1, 1, 10, 1, false);
export function partCyl(ctx, mat, f, r, h, lx, ly, lz, o = {}) {
  if (r <= 0 || h <= 0) return;
  _e.set((o.pitch || 0) + Math.PI, o.yaw || 0, o.roll || 0, 'YXZ');
  _q.setFromEuler(_e);
  _localFrame.compose(_v.set(lx, ly, lz), _q, _s.set(r, h, r));
  _worldFrame.copy(f).multiply(_localFrame);
  ctx.geo(mat, UNIT_CYL, _worldFrame);
}

/** cylinder between two local points of a prop frame */
export function partCylBetween(ctx, mat, f, r, a, b, o = {}) {
  const p0 = pnt(f, a[0], a[1], a[2]);
  const p1 = pnt(f, b[0], b[1], b[2]);
  ctx.cylBetween(mat, r, [p0.x, p0.y, p0.z], [p1.x, p1.y, p1.z], { seg: o.seg || 8 });
}

export function solidAt(ctx, x, y, z, w, h, d) {
  ctx.collider(x, y + h / 2, z, w, h, d, 0, true, false);
}

/** deterministic 0..1 hash */
export function rnd(a, b = 0, c = 0) {
  const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453;
  return s - Math.floor(s);
}

// ---------------------------------------------------------------------------
// seating
// ---------------------------------------------------------------------------

/** shared chair parts (local frame, sitter faces -Z) */
function chairParts() {
  return [
    pbox(0.035, 0.43, 0.40, -0.20, 0.215, 0.01, { m: 'metal' }),
    pbox(0.035, 0.43, 0.40, 0.20, 0.215, 0.01, { m: 'metal' }),
    pbox(0.42, 0.03, 0.03, 0, 0.055, 0.19, { m: 'metal' }),
    pbox(0.45, 0.045, 0.42, 0, 0.455, 0.0, { m: 'wood' }),
    pbox(0.43, 0.34, 0.04, 0, 0.64, 0.185, { m: 'wood', rx: -0.06 }),
  ];
}

/** School chair. opts: { x,y,z, yaw, pitch, roll, solid=true } */
export function chair(ctx, o = {}) {
  const x = o.x || 0, y = o.y || 0, z = o.z || 0;
  const f = frame(x, y, z, o);
  emit(ctx, f, 'chair', chairParts);
  if (o.solid !== false) solidAt(ctx, x, y, z, 0.47, 0.86, 0.47);
  return ctx;
}

/** parts for one tucked chair inside a long desk (local desk frame, +Z behind) */
function tuckedChairParts(parts, lx) {
  const zc = 0.63;
  parts.push(
    pbox(0.035, 0.43, 0.40, lx - 0.20, 0.215, zc, { m: 'metal' }),
    pbox(0.035, 0.43, 0.40, lx + 0.20, 0.215, zc, { m: 'metal' }),
    pbox(0.45, 0.045, 0.42, lx, 0.455, zc, { m: 'wood' }),
    pbox(0.43, 0.34, 0.04, lx, 0.64, zc + 0.175, { m: 'wood', rx: -0.06 }),
  );
}

/**
 * Long continuous student table with n chairs tucked behind it.
 * Local frame: table length along local X, students sit at local +Z.
 * opts: { x,y,z, yaw, len=3.5, depth=0.6, chairs=6, knocked=[i], irregular }
 */
export function longDesk(ctx, o = {}) {
  const x = o.x || 0, y = o.y || 0, z = o.z || 0;
  const len = o.len ?? 3.5, depth = o.depth ?? 0.6, nChairs = o.chairs ?? 6;
  const topH = o.topH ?? 0.75;
  const yaw = o.yaw || 0;
  const f = frame(x, y, z, { yaw });
  const knocked = o.knocked || [];
  const key = 'ld:' + [len, depth, nChairs, topH, knocked.join('.')].join(':');
  emit(ctx, f, key, () => {
    const parts = [];
    // table top
    parts.push(pbox(len, 0.055, depth, 0, topH - 0.028, 0, { m: 'wood' }));
    // tall metal front panel (modesty panel + apron in one heavy plate)
    parts.push(pbox(len - 0.16, 0.54, 0.025, 0, 0.44, -depth / 2 + 0.035, { m: 'metal' }));
    // two end frames
    for (const sx of [-1, 1]) {
      const lx = sx * (len / 2 - 0.18);
      parts.push(pbox(0.05, 0.70, 0.05, lx, 0.36, -depth / 2 + 0.09, { m: 'metal' }));
      parts.push(pbox(0.05, 0.70, 0.05, lx, 0.36, depth / 2 - 0.09, { m: 'metal' }));
      parts.push(pbox(0.05, 0.04, depth - 0.14, lx, 0.045, 0, { m: 'metal' }));
    }
    // chairs
    const cw = len / nChairs;
    for (let i = 0; i < nChairs; i++) {
      if (knocked.includes(i)) continue;
      tuckedChairParts(parts, -len / 2 + (i + 0.5) * cw);
    }
    return parts;
  });
  // knocked chairs are unique posed props
  const cw = len / nChairs;
  for (const i of knocked) {
    const cv = pnt(f, -len / 2 + (i + 0.5) * cw, 0, depth / 2 + 0.36, new THREE.Vector3());
    chair(ctx, { x: cv.x, y: y + 0.02, z: cv.z, yaw: yaw + 0.55, pitch: -1.62, roll: 0.1, solid: false });
  }
  // colliders: table + chair row
  const cs = Math.abs(Math.sin(yaw)), cc = Math.abs(Math.cos(yaw));
  ctx.collider(x, y + topH / 2, z, len * cc + depth * cs, topH, len * cs + depth * cc, 0, true, false);
  if (nChairs > 0) {
    const off = depth / 2 + 0.34;
    ctx.collider(x + Math.sin(yaw) * off, y + 0.44, z + Math.cos(yaw) * off,
      len * cc + 0.5 * cs, 0.88, len * cs + 0.5 * cc, 0, true, false);
  }
  return ctx;
}

/** single student desk (seat not included) */
export function desk(ctx, o = {}) {
  const x = o.x || 0, y = o.y || 0, z = o.z || 0;
  const w = o.w ?? 0.62, depth = o.depth ?? 0.5;
  const yaw = o.yaw || 0;
  const f = frame(x, y, z, { yaw });
  emit(ctx, f, 'desk:' + w + ':' + depth, () => {
    const parts = [pbox(w, 0.055, depth, 0, 0.72, 0)];
    parts.push(pbox(w - 0.04, 0.22, 0.03, 0, 0.57, -depth / 2 + 0.03, { m: 'metal' }));
    const lx = w / 2 - 0.05, lz = depth / 2 - 0.06;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      parts.push(pbox(0.04, 0.70, 0.04, sx * lx, 0.36, sz * lz, { m: 'metal' }));
    }
    parts.push(pbox(0.04, 0.04, depth - 0.1, 0, 0.05, 0, { m: 'metal' }));
    return parts;
  });
  if (o.solid !== false) solidAt(ctx, x, y, z, w + 0.04, 0.76, depth + 0.04);
  return ctx;
}

/** paired student desk (two plates) + two chairs */
export function deskPair(ctx, o = {}) {
  const x = o.x || 0, y = o.y || 0, z = o.z || 0;
  const yaw = o.yaw || 0;
  const f = frame(x, y, z, { yaw });
  emit(ctx, f, 'deskPair', () => {
    const parts = [
      pbox(0.60, 0.055, 0.52, -0.31, 0.72, 0),
      pbox(0.60, 0.055, 0.52, 0.31, 0.72, 0),
      pbox(1.18, 0.22, 0.03, 0, 0.57, -0.23, { m: 'metal' }),
    ];
    for (const sx of [-0.56, 0, 0.56]) {
      parts.push(pbox(0.045, 0.70, 0.045, sx, 0.36, -0.20, { m: 'metal' }));
      parts.push(pbox(0.045, 0.70, 0.045, sx, 0.36, 0.20, { m: 'metal' }));
      parts.push(pbox(0.045, 0.035, 0.46, sx, 0.05, 0, { m: 'metal' }));
    }
    for (const sx of [-0.31, 0.31]) tuckedChairParts(parts, sx);
    // tuckedChairParts puts chairs at local +0.63; shift pair chairs closer
    return parts;
  });
  solidAt(ctx, x, y, z, 1.26, 0.76, 0.56);
  const sw = Math.abs(Math.sin(yaw)) > 0.5;
  const cv = pnt(f, 0, 0, 0.52, new THREE.Vector3());
  if (o.chairCollider !== false) {
    ctx.collider(cv.x, y + 0.44, cv.z, sw ? 0.55 : 1.26, 0.88, sw ? 1.26 : 0.55, 0, true, false);
  }
  return ctx;
}

/** teacher desk — heavier, front modesty panel + drawer stack */
export function teacherDesk(ctx, o = {}) {
  const x = o.x || 0, y = o.y || 0, z = o.z || 0;
  const w = o.w ?? 1.7, depth = o.depth ?? 0.76, topH = o.topH ?? 0.76;
  const f = frame(x, y, z, { yaw: o.yaw || 0 });
  emit(ctx, f, 'tdesk:' + w + ':' + depth + ':' + topH, () => {
    const parts = [
      pbox(w, 0.06, depth, 0, topH - 0.03, 0),
      pbox(w - 0.04, 0.62, 0.035, 0, topH - 0.39, -depth / 2 + 0.03, { m: 'metal' }),
      pbox(w - 0.1, 0.20, 0.04, 0, topH - 0.33, -depth / 2 + 0.02),
      pbox(0.42, 0.55, depth - 0.16, w / 2 - 0.28, topH - 0.34, 0.04),
      pbox(0.30, 0.04, 0.02, w / 2 - 0.28, topH - 0.42, -depth / 2 + 0.12, { m: 'metal' }),
    ];
    for (const sx of [-1, 1]) parts.push(pbox(0.04, 0.66, depth - 0.06, sx * (w / 2 - 0.05), topH - 0.39, 0));
    return parts;
  });
  solidAt(ctx, x, y, z, w + 0.04, topH + 0.05, depth + 0.04);
  return ctx;
}

/** lectern / podium */
export function podium(ctx, o = {}) {
  const x = o.x || 0, y = o.y || 0, z = o.z || 0;
  const f = frame(x, y, z, { yaw: o.yaw || 0 });
  emit(ctx, f, 'podium', () => ([
    pbox(0.58, 0.10, 0.48, 0, 0.05, 0),
    pbox(0.52, 0.82, 0.42, 0, 0.51, 0),
    pbox(0.06, 0.74, 0.44, 0.24, 0.50, 0),
    pbox(0.66, 0.055, 0.55, 0, 0.945, 0.02, { rx: -0.10 }),
    pbox(0.66, 0.05, 0.04, 0, 0.965, -0.245, { m: 'metal' }),
  ]));
  solidAt(ctx, x, y, z, 0.68, 1.0, 0.56);
  return ctx;
}

// ---------------------------------------------------------------------------
// teaching wall
// ---------------------------------------------------------------------------

/**
 * Blackboard: grey panels + metal frame + chalk tray. No writing.
 * axis 'z' -> wall plane x = const (board runs along Z); 'x' -> plane z = const.
 * normal +-1 points into the room. y = board centre.
 */
export function blackboard(ctx, o = {}) {
  const { y, w = 4.2, h = 1.35, axis = 'z', normal = 1, panels = 3 } = o;
  const axZ = axis === 'z';
  const runC = axZ ? (o.z || 0) : (o.x || 0);
  const fixed = axZ ? (o.x || 0) : (o.z || 0);
  const bx = (mat, al, sv, dp, u, v, wn) => {
    if (axZ) ctx.bx(mat, dp, sv, al, fixed + wn * normal, v, u);
    else ctx.bx(mat, al, sv, dp, u, v, fixed + wn * normal);
  };
  // outer alloy frame
  bx('metal', w + 0.12, h + 0.12, 0.075, runC, y, 0.03);
  const pw = (w - 0.10) / panels;
  for (let i = 0; i < panels; i++) {
    const u = runC - w / 2 + 0.05 + pw * (i + 0.5);
    bx('dark', pw - 0.035, h - 0.03, 0.025, u, y, 0.085);
  }
  if (o.tray !== false) {
    bx('metal', w + 0.16, 0.045, 0.13, runC, y - h / 2 - 0.045, 0.10);
    bx('paint', w + 0.16, 0.05, 0.02, runC, y - h / 2 - 0.015, 0.17);
    for (let i = 0; i < 2; i++) {
      const u = runC + (i === 0 ? -w * 0.28 : w * 0.17);
      if (axZ) ctx.cyl('paint', 0.017, 0.11, fixed + 0.11 * normal, y - h / 2 - 0.005, u, { axis: 'z', seg: 6 });
      else ctx.cyl('paint', 0.017, 0.11, u, y - h / 2 - 0.005, fixed + 0.11 * normal, { axis: 'x', seg: 6 });
    }
  }
  return ctx;
}

/** pull-down projector screen with casing */
export function projectorScreen(ctx, o = {}) {
  const { w = 2.4, drop = 0.7, axis = 'x', normal = 1 } = o;
  const axZ = axis === 'z';
  const runC = axZ ? (o.z || 0) : (o.x || 0);
  const fixed = axZ ? (o.x || 0) : (o.z || 0);
  const y = o.y || 0;
  const bx = (mat, al, sv, dp, u, v, wn) => {
    if (axZ) ctx.bx(mat, dp, sv, al, fixed + wn * normal, v, u);
    else ctx.bx(mat, al, sv, dp, u, v, fixed + wn * normal);
  };
  bx('paint', w + 0.18, 0.17, 0.15, runC, y, 0.04);
  bx('metal', w + 0.26, 0.03, 0.02, runC, y - 0.09, 0.12);
  if (drop > 0.02) {
    bx('paint', w, drop, 0.028, runC, y - 0.085 - drop / 2, 0.10);
    bx('metal', w, 0.045, 0.05, runC, y - 0.085 - drop, 0.115);
  }
  return ctx;
}

/** wall-mounted PA speaker column */
export function paColumn(ctx, o = {}) {
  const { y, axis = 'z', normal = 1 } = o;
  const axZ = axis === 'z';
  const fixed = axZ ? (o.x || 0) : (o.z || 0);
  const runC = axZ ? (o.z || 0) : (o.x || 0);
  if (axZ) {
    ctx.bx('paint', 0.26, 0.62, 0.22, fixed + normal * 0.13, y, runC);
    ctx.bx('dark', 0.02, 0.46, 0.18, fixed + normal * 0.27, y, runC);
  } else {
    ctx.bx('paint', 0.22, 0.62, 0.26, runC, y, fixed + normal * 0.13);
    ctx.bx('dark', 0.18, 0.46, 0.02, runC, y, fixed + normal * 0.27);
  }
  return ctx;
}

// ---------------------------------------------------------------------------
// ceiling stuff
// ---------------------------------------------------------------------------

/** 4-blade ceiling fan (y = ceiling height) */
export function ceilingFan(ctx, o = {}) {
  const { x, y, z, r = 0.74, blades = 4, yaw = 0 } = o;
  const f = frame(x, y, z, { yaw });
  emit(ctx, f, 'fan:' + r + ':' + blades, () => {
    const parts = [
      pbox(0.17, 0.05, 0.17, 0, -0.025, 0, { m: 'metal' }),
      pbox(0.052, 0.30, 0.052, 0, -0.20, 0, { m: 'metal' }),
      pbox(0.27, 0.17, 0.27, 0, -0.42, 0, { m: 'metal' }),
      pbox(0.22, 0.05, 0.22, 0, -0.52, 0),
    ];
    const bladeLen = r - 0.15;
    for (let i = 0; i < blades; i++) {
      const a = (i / blades) * Math.PI * 2;
      parts.push(pbox(bladeLen, 0.022, 0.175,
        Math.cos(a) * (0.16 + bladeLen / 2), -0.47, Math.sin(a) * (0.16 + bladeLen / 2),
        { ry: -a, rz: 0.14 }));
    }
    return parts;
  });
  return ctx;
}

/** ceiling projector on a bracket (y = ceiling) */
export function projector(ctx, o = {}) {
  const { x, y, z, yaw = 0, drop = 0.42 } = o;
  const f = frame(x, y, z, { yaw });
  const by = -drop - 0.12;
  emit(ctx, f, 'proj:' + drop, () => ([
    pbox(0.28, 0.035, 0.28, 0, -0.02, 0),
    pbox(0.044, drop, 0.044, 0, -drop / 2 - 0.02, 0, { m: 'metal' }),
    pbox(0.40, 0.165, 0.32, 0, by, 0),
    pbox(0.30, 0.02, 0.24, 0, by + 0.085, 0),
    pbox(0.12, 0.06, 0.03, 0, by, -0.172, { m: 'metal' }),
    pbox(0.30, 0.02, 0.02, 0, by + 0.075, 0.10, { m: 'metal' }),
    pbox(0.02, 0.05, 0.02, -0.16, by - 0.10, -0.13, { m: 'metal' }),
    pbox(0.02, 0.05, 0.02, 0.16, by - 0.10, -0.13, { m: 'metal' }),
  ]));
  return ctx;
}

// ---------------------------------------------------------------------------
// curtains / window dressing
// ---------------------------------------------------------------------------

/**
 * Gathered curtain: chunky vertical prisms with real depth relief, hanging from
 * a round rod. opts: { x,y,z, h=2.55, w=1.0, axis:'x', normal:1, folds, seed }
 * y = floor top; the rod sits at y + h + 0.06.
 */
export function curtainFold(ctx, o = {}) {
  const { x, y, z, h = 2.55, w = 1.0, axis = 'x', normal = 1, folds = 4, seed = 0 } = o;
  const axZ = axis === 'z';
  const ax = axZ ? z : x;
  const f = frame(x, y, z, { yaw: axZ ? Math.PI / 2 : 0 });
  emit(ctx, f, 'cur:' + [h, w, axis, normal, folds, seed].join(':'), () => {
    const parts = [];
    // rod + finials
    parts.push(pbox(w + 0.26, 0.045, 0.045, 0, h + 0.06, normal * 0.10, { m: 'metal' }));
    parts.push(pbox(0.06, 0.07, 0.07, -(w + 0.26) / 2, h + 0.06, normal * 0.10, { m: 'metal' }));
    parts.push(pbox(0.06, 0.07, 0.07, (w + 0.26) / 2, h + 0.06, normal * 0.10, { m: 'metal' }));
    const step = w / folds;
    for (let i = 0; i < folds; i++) {
      const rr = rnd(i + 1, seed, 5);
      const dep = 0.15 + rr * 0.10;
      const off = 0.10 + (i % 2) * 0.075 + rr * 0.025;
      const fh = h - 0.02 - rnd(i + 7, seed, 2) * 0.06;
      const u = -w / 2 + (i + 0.5) * step;
      const fw = step * 0.64;
      parts.push(pbox(fw, fh, dep, u, fh / 2 + 0.03, normal * off, { m: 'dark', ry: (rr - 0.5) * 0.16 }));
    }
    return parts;
  });
  return ctx;
}

// ---------------------------------------------------------------------------
// storage / utility
// ---------------------------------------------------------------------------

/** radiator under a window */
export function radiator(ctx, o = {}) {
  const { w = 1.3, axis = 'x', normal = 1, h = 0.56, y = 0 } = o;
  const axZ = axis === 'z';
  const runC = axZ ? (o.z || 0) : (o.x || 0);
  const fixed = axZ ? (o.x || 0) : (o.z || 0);
  const f = frame(runC, y, fixed, { yaw: axZ ? Math.PI / 2 : 0 });
  // after yaw, local X = run, local Z = depth (positive = normal direction)
  emit(ctx, f, 'rad:' + w + ':' + h, () => {
    const parts = [];
    parts.push(pbox(w, h, 0.09, 0, 0.14 + h / 2, normal * 0.06));
    const n = Math.max(5, Math.round(w / 0.22));
    for (let i = 0; i < n; i++) {
      const u = -w / 2 + (i + 0.5) * (w / n);
      parts.push(pbox((w / n) * 0.5, h - 0.04, 0.06, u, 0.14 + h / 2, normal * 0.115, { m: 'metal' }));
    }
    parts.push(pbox(w + 0.02, 0.045, 0.11, 0, 0.14 + h - 0.02, normal * 0.08, { m: 'metal' }));
    parts.push(pbox(w + 0.02, 0.045, 0.11, 0, 0.15, normal * 0.08, { m: 'metal' }));
    for (const su of [-1, 1]) parts.push(pbox(0.05, 0.14, 0.05, su * (w / 2 - 0.08), 0.07, normal * 0.08, { m: 'metal' }));
    return parts;
  });
  return ctx;
}

/** open shelving unit (metal sides + wooden shelves + grey boxes) */
export function shelf(ctx, o = {}) {
  const x = o.x || 0, y = o.y || 0, z = o.z || 0;
  const w = o.w ?? 1.3, h = o.h ?? 1.9, depth = o.d ?? 0.4;
  const levels = o.levels ?? 4;
  const f = frame(x, y, z, { yaw: o.yaw || 0 });
  emit(ctx, f, 'shelf:' + [w, h, depth, levels].join(':'), () => {
    const parts = [
      pbox(0.04, h, depth, -w / 2 + 0.02, h / 2, 0, { m: 'metal' }),
      pbox(0.04, h, depth, w / 2 - 0.02, h / 2, 0, { m: 'metal' }),
      pbox(w, h, 0.03, 0, h / 2, depth / 2 - 0.015),
    ];
    for (let i = 0; i <= levels; i++) {
      parts.push(pbox(w - 0.06, 0.038, depth - 0.04, 0, 0.06 + (h - 0.16) * (i / levels), 0));
    }
    for (let i = 0; i < Math.min(3, levels); i++) {
      const ly = 0.06 + (h - 0.16) * ((i + 1) / levels) + 0.02;
      const rr = rnd(i + 3, w, h);
      parts.push(pbox(w * (0.28 + rr * 0.2), 0.20 + rr * 0.1, depth * 0.62,
        -w * 0.2 + rr * 0.3, ly + 0.12, -0.02));
    }
    return parts;
  });
  solidAt(ctx, x, y, z, w + 0.02, h, depth + 0.02);
  return ctx;
}

/** stack of light cardboard boxes */
export function cardboardStack(ctx, o = {}) {
  const x = o.x || 0, y = o.y || 0, z = o.z || 0;
  const n = o.n ?? 3;
  const f = frame(x, y, z, { yaw: o.yaw || 0 });
  const parts = [];
  let top = 0;
  for (let i = 0; i < n; i++) {
    const rr = rnd(i + 1, x, z);
    const w = 0.42 + rr * 0.22, d = 0.36 + rnd(i + 5, z, x) * 0.2, h = 0.26 + rnd(i + 9, x, z) * 0.12;
    parts.push(pbox(w, h, d, (rr - 0.5) * 0.10, top + h / 2, (rnd(i + 2, z, x) - 0.5) * 0.10, { ry: (rr - 0.5) * 0.34 }));
    top += h;
  }
  emitUnique(ctx, f, parts);
  if (top > 0.4) solidAt(ctx, x, y, z, 0.62, top, 0.56);
  return ctx;
}

/** dented galvanised bucket */
export function bucket(ctx, o = {}) {
  const x = o.x || 0, y = o.y || 0, z = o.z || 0;
  const r = o.r ?? 0.19, h = o.h ?? 0.33;
  const f = frame(x, y, z, { yaw: o.yaw || 0 });
  emit(ctx, f, 'bucket:' + r + ':' + h, () => ([
    pbox(r * 1.9, h, r * 1.9, 0, h / 2, 0, { m: 'metal' }),
    pbox(r * 2.0, 0.035, r * 2.0, 0, h - 0.01, 0),
    pbox(r * 1.7, 0.02, r * 1.7, 0, h - 0.03, 0),
    pbox(0.028, 0.02, 0.028, -r * 0.9, h + 0.06, 0, { m: 'metal' }),
    pbox(0.028, 0.02, 0.028, r * 0.9, h + 0.06, 0, { m: 'metal' }),
    pbox(r * 2.0, 0.024, 0.028, 0, h + 0.16, 0, { m: 'metal' }),
  ]));
  return ctx;
}

/** mop bucket + wringer + mop */
export function mopCart(ctx, o = {}) {
  const x = o.x || 0, y = o.y || 0, z = o.z || 0;
  const f = frame(x, y, z, { yaw: o.yaw || 0 });
  emit(ctx, f, 'mop', () => ([
    pbox(0.44, 0.34, 0.36, 0, 0.20, 0, { m: 'metal' }),
    pbox(0.42, 0.035, 0.34, 0, 0.375, 0),
    pbox(0.20, 0.16, 0.20, 0.10, 0.46, -0.06),
    pbox(0.16, 0.10, 0.16, -0.11, 0.28, 0.06, { ry: 0.4 }),
    pbox(0.06, 1.15, 0.06, -0.22, 0.80, 0.16, { m: 'metal', rx: -0.16, rz: 0.1 }),
    pbox(0.16, 0.10, 0.16, -0.30, 1.36, 0.28),
  ]));
  solidAt(ctx, x, y, z, 0.48, 0.42, 0.4);
  return ctx;
}

/** water cooler (cabinet + upside-down bottle + taps) */
export function waterCooler(ctx, o = {}) {
  const x = o.x || 0, y = o.y || 0, z = o.z || 0;
  const f = frame(x, y, z, { yaw: o.yaw || 0 });
  emit(ctx, f, 'cooler', () => ([
    pbox(0.34, 0.92, 0.34, 0, 0.46, 0),
    pbox(0.30, 0.03, 0.30, 0, 0.935, 0),
    pbox(0.25, 0.34, 0.25, 0, 1.10, 0, { m: 'metal' }),
    pbox(0.10, 0.10, 0.10, 0, 0.955, 0, { m: 'metal' }),
    pbox(0.11, 0.02, 0.11, 0, 1.00, 0),
    pbox(0.032, 0.032, 0.09, -0.07, 0.76, -0.185, { m: 'metal' }),
    pbox(0.032, 0.032, 0.09, 0.07, 0.76, -0.185, { m: 'metal' }),
    pbox(0.24, 0.03, 0.10, 0, 0.69, -0.16),
  ]));
  solidAt(ctx, x, y, z, 0.38, 1.30, 0.38);
  return ctx;
}

/** stacked/nested chairs leaning against a wall */
export function chairStack(ctx, o = {}) {
  const x = o.x || 0, y = o.y || 0, z = o.z || 0;
  const n = o.n ?? 3;
  const yaw = o.yaw || 0;
  for (let i = 0; i < n; i++) {
    chair(ctx, {
      x: x - Math.sin(yaw) * i * 0.04, y: y + i * 0.30, z: z + Math.cos(yaw) * i * 0.04,
      yaw, pitch: -0.62, solid: false,
    });
  }
  solidAt(ctx, x, y, z, 0.5, 0.35 + n * 0.30, 0.62);
  return ctx;
}

// ---------------------------------------------------------------------------
// misc
// ---------------------------------------------------------------------------

/** waste bin with chunky lid */
export function wasteBin(ctx, o = {}) {
  const x = o.x || 0, y = o.y || 0, z = o.z || 0;
  const r = o.r ?? 0.18, h = o.h ?? 0.5;
  ctx.cyl('paint', r, h, x, y + h / 2, z, { seg: 12 });
  ctx.cyl('dark2', r * 1.03, 0.045, x, y + h + 0.005, z, { seg: 12 });
  ctx.cyl('dark', r * 0.92, 0.02, x, y + h + 0.035, z, { seg: 12 });
  return ctx;
}

/** simple bench */
export function bench(ctx, o = {}) {
  const x = o.x || 0, y = o.y || 0, z = o.z || 0;
  const len = o.len ?? 1.8, depth = o.depth ?? 0.42, h = o.h ?? 0.44;
  const f = frame(x, y, z, { yaw: o.yaw || 0 });
  emit(ctx, f, 'bench:' + len + ':' + depth + ':' + h, () => {
    const parts = [pbox(len, 0.055, depth, 0, h - 0.03, 0)];
    for (const sx of [-1, 1]) parts.push(pbox(0.05, h - 0.05, depth - 0.06, sx * (len / 2 - 0.12), (h - 0.05) / 2, 0, { m: 'metal' }));
    parts.push(pbox(len - 0.3, 0.04, 0.04, 0, 0.12, 0, { m: 'metal' }));
    return parts;
  });
  solidAt(ctx, x, y, z, len, h, depth);
  return ctx;
}

/** wall-mounted coat rail */
export function coatRail(ctx, o = {}) {
  const { w = 1.4, axis = 'x', normal = 1, y = 0 } = o;
  const axZ = axis === 'z';
  const runC = axZ ? (o.z || 0) : (o.x || 0);
  const fixed = axZ ? (o.x || 0) : (o.z || 0);
  if (axZ) ctx.bx('metal', 0.05, 0.05, w, fixed + normal * 0.06, y, runC);
  else ctx.bx('metal', w, 0.05, 0.05, runC, y, fixed + normal * 0.06);
  const n = Math.max(3, Math.round(w / 0.28));
  for (let i = 0; i < n; i++) {
    const u = runC - w / 2 + (i + 0.5) * (w / n);
    if (axZ) {
      ctx.bx('metal', 0.10, 0.035, 0.035, fixed + normal * 0.11, y, u);
      ctx.bx('metal', 0.035, 0.09, 0.035, fixed + normal * 0.16, y - 0.03, u);
    } else {
      ctx.bx('metal', 0.035, 0.035, 0.10, u, y, fixed + normal * 0.11);
      ctx.bx('metal', 0.035, 0.09, 0.035, u, y - 0.03, fixed + normal * 0.16);
    }
  }
  return ctx;
}

export const PROPS = {
  chair, chairStack, longDesk, desk, deskPair, teacherDesk, podium, blackboard,
  projectorScreen, paColumn, ceilingFan, projector, curtainFold, radiator,
  shelf, cardboardStack, bucket, mopCart, waterCooler, wasteBin, bench, coatRail,
};

// ---------------------------------------------------------------------------
// pre-warm the merged-geometry cache at module load. Without this the first
// heavy room chunk of a session pays the cold geometry build (~4-8 ms); moving
// it into page boot keeps every room chunk at steady-state generation cost.
// ---------------------------------------------------------------------------
const FAKE_CTX = {
  geo() { }, bx() { }, bxBottom() { }, cyl() { }, cylBetween() { }, sphere() { },
  collider() { }, fixture() { }, window() { },
};

export function warmPropCache() {
  const warm = (fn, opts) => { try { fn(FAKE_CTX, opts); } catch (e) { /* ignore */ } };
  // classroom desks (7 rows x 2 blocks; three knocked-chair variants) + storage
  for (const k of [[], [1], [4], [3]]) {
    warm(longDesk, { x: 0, y: 0, z: 0, yaw: Math.PI / 2, len: 3.5, depth: 0.6, chairs: 5, knocked: k, irregular: 0.35 });
  }
  warm(longDesk, { x: 0, y: 0, z: 0, len: 3.2, depth: 0.6, chairs: 4 });
  warm(chair, { x: 0, y: 0, z: 0 });
  warm(teacherDesk, { x: 0, y: 0, z: 0, yaw: Math.PI / 2, w: 1.55, depth: 0.72 });
  warm(podium, { x: 0, y: 0, z: 0, yaw: -Math.PI / 2 });
  warm(ceilingFan, { x: 0, y: 3.35, z: 0, r: 0.78 });
  warm(projector, { x: 0, y: 3.35, z: 0, drop: 0.42 });
  warm(radiator, { x: 0, y: 0, z: 0, w: 1.5, axis: 'x', normal: -1 });
  warm(shelf, { x: 0, y: 0, z: 0, yaw: Math.PI / 2, w: 2.5, h: 2.05, d: 0.42, levels: 4 });
  warm(shelf, { x: 0, y: 0, z: 0, yaw: 0, w: 3.2, h: 1.8, d: 0.45, levels: 3 });
  warm(bench, { x: 0, y: 0, z: 0, len: 1.7 });
  warm(waterCooler, { x: 0, y: 0, z: 0, yaw: Math.PI });
  warm(bucket, { x: 0, y: 0, z: 0, r: 0.19, h: 0.33 });
  warm(bucket, { x: 0, y: 0, z: 0, r: 0.17, h: 0.29 });
  warm(mopCart, { x: 0, y: 0, z: 0 });
  for (const xe of [-11.35, -3.98, 3.98, 11.35]) {
    warm(curtainFold, { x: 0, y: 0, z: 0, h: 2.55, w: 1.35, axis: 'x', normal: -1, folds: 4, seed: xe * 0.37 });
  }
}

warmPropCache();
