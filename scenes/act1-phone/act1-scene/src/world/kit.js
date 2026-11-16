import * as THREE from 'three';
import { CFG } from '../config.js';

// ===========================================================================
//  White-model material library. No color textures, no normal maps.
//  All "color" comes from lighting; emissive surfaces are the only bright ones.
// ===========================================================================
const std = (color, roughness, metalness = 0, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

export const MAT = {
  wall: std(0xf1efe9, 0.93),
  wall2: std(0xe8e5de, 0.96),
  floor: std(0xdcd9d3, 0.4, 0.0),
  floor2: std(0xe1ded8, 0.66, 0.0),
  ceiling: std(0xf3f1ec, 0.94),
  wood: std(0xe7e0d3, 0.82),
  metal: std(0xd9d8d5, 0.34, 0.0),
  paint: std(0xf7f5f0, 0.88),
  dark: std(0xb4b1ab, 0.72),
  dark2: std(0x9d9a94, 0.8),
  plant: std(0xd7d4c9, 0.9),
  water: new THREE.MeshStandardMaterial({
    color: 0xdfe6e6,
    roughness: 0.07,
    metalness: 0.0,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
  }),
};

// Emissive window panes: one shared HDR material, per-pane brightness via
// vertex colors (values may exceed 1.0 for bloom).
const emissiveBase = () =>
  new THREE.MeshBasicMaterial({
    color: 0xffffff,
    vertexColors: true,
    toneMapped: false,
    fog: false,
  });
export const MAT_WINDOW = emissiveBase();
export const MAT_WINDOW_SOFT = emissiveBase(); // used for skylights / floating panes

export const MAT_GLASS = new THREE.MeshStandardMaterial({
  color: 0xf4f2ec,
  roughness: 0.12,
  metalness: 0.0,
  transparent: true,
  opacity: 0.16,
  depthWrite: false,
});

// material key -> render attributes
export const MATERIAL_DEFS = {
  wall: { mat: MAT.wall, cast: true, receive: true },
  wall2: { mat: MAT.wall2, cast: true, receive: true },
  floor: { mat: MAT.floor, cast: true, receive: true },
  floor2: { mat: MAT.floor2, cast: true, receive: true },
  ceiling: { mat: MAT.ceiling, cast: true, receive: true },
  wood: { mat: MAT.wood, cast: true, receive: true },
  metal: { mat: MAT.metal, cast: true, receive: true },
  paint: { mat: MAT.paint, cast: true, receive: true },
  dark: { mat: MAT.dark, cast: true, receive: true },
  dark2: { mat: MAT.dark2, cast: true, receive: true },
  plant: { mat: MAT.plant, cast: true, receive: true },
  window: { mat: MAT_WINDOW, cast: false, receive: false },
  windowSoft: { mat: MAT_WINDOW_SOFT, cast: false, receive: false },
  glass: { mat: MAT_GLASS, cast: false, receive: false, order: 10 },
  water: { mat: MAT.water, cast: false, receive: false, order: 9 },
  lamp: { perChunk: true, cast: false, receive: false }, // MeshBasicMaterial w/ vertex colors
};

// ---------------------------------------------------------------------------
// Draw-call consolidation: many white-ish materials are merged into a few
// batches; the per-key albedo difference is baked into vertex colours instead.
// ---------------------------------------------------------------------------
export const MERGE = {
  wall: ['matte', 0.995],
  wall2: ['matte', 0.965],
  ceiling: ['matte', 1.0],
  wood: ['matte', 0.97],
  paint: ['matte', 1.01],
  dark: ['matte', 0.78],
  dark2: ['matte', 0.66],
  plant: ['matte', 0.86],
  floor: ['floor', 1.0],
  floor2: ['floor', 0.975],
  metal: ['metal', 1.0],
  window: ['window', null],
  windowSoft: ['windowSoft', null],
  glass: ['glass', null],
  water: ['water', null],
  lamp: ['lamp', null],
};

export const MAT_MERGED = {
  matte: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.0, vertexColors: true }),
  floor: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.26, metalness: 0.0, vertexColors: true }),
  metal: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.0, vertexColors: true }),
};

MATERIAL_DEFS.matte = { mat: MAT_MERGED.matte, cast: true, receive: true };
MATERIAL_DEFS.floor = { mat: MAT_MERGED.floor, cast: true, receive: true };
MATERIAL_DEFS.metal = { mat: MAT_MERGED.metal, cast: true, receive: true };

// ---------------------------------------------------------------------------
// cached unit geometries
// ---------------------------------------------------------------------------
const unitBox = new THREE.BoxGeometry(1, 1, 1);
const cylCache = new Map();
function unitCyl(seg) {
  if (!cylCache.has(seg)) cylCache.set(seg, new THREE.CylinderGeometry(1, 1, 1, seg, 1, false));
  return cylCache.get(seg);
}
const sphereCache = new Map();
function unitSphere(seg) {
  if (!sphereCache.has(seg)) sphereCache.set(seg, new THREE.SphereGeometry(1, seg, Math.max(4, seg >> 1)));
  return sphereCache.get(seg);
}

const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v3 = new THREE.Vector3();
const _sc = new THREE.Vector3();
const _n3 = new THREE.Matrix3();
const _up = new THREE.Vector3(0, 1, 0);

// ---------------------------------------------------------------------------
// Chunk builder: accumulates transformed geometry per material, colliders,
// light fixtures and window metadata. All coordinates are world space.
// ---------------------------------------------------------------------------
export class ChunkBuilder {
  constructor(key, cx, cz, f) {
    this.key = key;
    this.cx = cx;
    this.cz = cz;
    this.f = f;
    this.ox = (cx + 0.5) * CFG.chunk;
    this.oz = (cz + 0.5) * CFG.chunk;
    this.oy = f * CFG.floorH;
    this.batches = new Map();
    this.colliders = [];
    this.fixtures = [];
    this.windows = [];
    this.lampMaterial = null;
  }

  batch(key) {
    const merge = MERGE[key];
    const bkey = merge ? merge[0] : key;
    let b = this.batches.get(bkey);
    if (!b) {
      b = { pos: [], nrm: [], uv: [], col: [], idx: [], n: 0 };
      this.batches.set(bkey, b);
    }
    return b;
  }

  _tint(mat, color) {
    if (color) return color;
    const merge = MERGE[mat];
    if (!merge || merge[1] === null) return null;
    const v = merge[1];
    return [v, v, v];
  }

  _append(b, geo, matrix, color) {
    const pos = geo.attributes.position.array;
    const nor = geo.attributes.normal.array;
    const uv = geo.attributes.uv ? geo.attributes.uv.array : null;
    const index = geo.index ? geo.index.array : null;
    const vc = geo.attributes.position.count;
    _n3.getNormalMatrix(matrix);
    const start = b.n;
    const c = color || [1, 1, 1];
    for (let i = 0; i < vc; i++) {
      _v3.fromArray(pos, i * 3).applyMatrix4(matrix);
      b.pos.push(_v3.x, _v3.y, _v3.z);
      _v3.fromArray(nor, i * 3).applyMatrix3(_n3).normalize();
      b.nrm.push(_v3.x, _v3.y, _v3.z);
      if (uv) b.uv.push(uv[i * 2], uv[i * 2 + 1]);
      else b.uv.push(0, 0);
      b.col.push(c[0], c[1], c[2]);
    }
    if (index) {
      for (let i = 0; i < index.length; i++) b.idx.push(start + index[i]);
    } else {
      for (let i = 0; i < vc; i++) b.idx.push(start + i);
    }
    b.n += vc;
  }

  _matrix(x, y, z, sx, sy, sz, yaw = 0) {
    _q.setFromAxisAngle(_up, yaw);
    _sc.set(sx, sy, sz);
    return _m4.compose(_v3.set(x, y, z), _q, _sc);
  }

  /** Box (world coords). opts: {yaw, color, solid, walk, cast} */
  bx(mat, w, h, d, x, y, z, o = {}) {
    if (w <= 0 || h <= 0 || d <= 0) return this;
    const b = this.batch(mat);
    const m = this._matrix(x, y, z, w, h, d, o.yaw || 0);
    this._append(b, unitBox, m, this._tint(mat, o.color));
    if (o.solid) this.collider(x, y, z, w, h, d, o.yaw || 0, true, false);
    if (o.walk) this.collider(x, y, z, w, h, d, o.yaw || 0, false, true);
    return this;
  }

  /** Box positioned by bottom-center rather than center */
  bxBottom(mat, w, h, d, x, yBottom, z, o = {}) {
    return this.bx(mat, w, h, d, x, yBottom + h / 2, z, o);
  }

  cyl(mat, r, h, x, y, z, o = {}) {
    if (r <= 0 || h <= 0) return this;
    const seg = o.seg || 8;
    const geo = unitCyl(seg);
    let m;
    if (o.axis === 'x') {
      _q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
      _sc.set(r, h, r);
      m = _m4.compose(_v3.set(x, y, z), _q, _sc);
    } else if (o.axis === 'z') {
      _q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
      _sc.set(r, h, r);
      m = _m4.compose(_v3.set(x, y, z), _q, _sc);
    } else {
      m = this._matrix(x, y, z, r, h, r, o.yaw || 0);
    }
    const b = this.batch(mat);
    this._append(b, geo, m, this._tint(mat, o.color));
    if (o.solid) this.collider(x, y, z, r * 2, h, r * 2, 0, true, false);
    return this;
  }

  cylBetween(mat, r, p0, p1, o = {}) {
    const a = new THREE.Vector3().fromArray(p0);
    const bnp = new THREE.Vector3().fromArray(p1);
    const len = a.distanceTo(bnp);
    if (len < 1e-4) return this;
    const mid = a.clone().add(bnp).multiplyScalar(0.5);
    const dir = bnp.clone().sub(a).normalize();
    _q.setFromUnitVectors(_up, dir);
    _sc.set(r, len, r);
    const m = _m4.compose(mid, _q, _sc);
    const bb = this.batch(mat);
    this._append(bb, unitCyl(o.seg || 8), m, this._tint(mat, o.color));
    return this;
  }

  sphere(mat, r, x, y, z, o = {}) {
    const geo = unitSphere(o.seg || 10);
    const m = this._matrix(x, y, z, r, r, r, 0);
    this._append(this.batch(mat), geo, m, this._tint(mat, o.color));
    return this;
  }

  /** Append an arbitrary THREE.BufferGeometry with a Matrix4 */
  geo(mat, geometry, matrix, color) {
    this._append(this.batch(mat), geometry, matrix, this._tint(mat, color));
    return this;
  }

  collider(x, y, z, w, h, d, yaw = 0, solid = true, walk = false) {
    // yaw only supports 0/90 for collider simplicity, otherwise use enlarged AABB
    let hw = w / 2, hd = d / 2;
    if (Math.abs(Math.sin(yaw)) > 0.5) { const t = hw; hw = hd; hd = t; }
    const c = {
      minX: x - hw, maxX: x + hw,
      minY: y - h / 2, maxY: y + h / 2,
      minZ: z - hd, maxZ: z + hd,
      solid, walk,
    };
    this.colliders.push(c);
    return c;
  }

  /** A ceiling/wall light fixture. Geometry is added by caller via lamp material. */
  fixture(f) {
    f.chunk = this.key;
    // C（逐灯模式）：记录该 fixture 在 lamp batch 顶点里的区间，guide 逐帧写顶点色。
    // 灯管/面板 helper 会在加几何前把 vStart 传进来；其它 builder 用游标兜底。
    if (f.vStart === undefined) f.vStart = this._lampCursor || 0;
    f.vEnd = this.lampVertexCount();
    if (f.vEnd < f.vStart) { const t = f.vStart; f.vStart = f.vEnd; f.vEnd = t; }
    this._lampCursor = f.vEnd;
    this.fixtures.push(f);
    return f;
  }

  /** 当前 lamp batch 已有顶点数（用于记录 fixture 顶点区间） */
  lampVertexCount() {
    const merge = MERGE.lamp;
    const b = this.batches.get(merge ? merge[0] : 'lamp');
    return b ? b.pos.length / 3 : 0;
  }

  window(w) {
    w.chunk = this.key;
    this.windows.push(w);
    return w;
  }

  finalize() {
    const group = new THREE.Group();
    group.name = 'chunk_' + this.key;
    const meshes = [];
    let hasLamp = false;
    for (const [key, b] of this.batches) {
      if (b.n === 0) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
      geo.setIndex(b.n > 65535 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1));
      geo.computeBoundingSphere();
      const def = MATERIAL_DEFS[key];
      let material = def.mat;
      if (def.perChunk) {
        material = this.lampMaterial = new THREE.MeshBasicMaterial({
          color: 0xffffff,
          vertexColors: true,
          toneMapped: false,
          fog: false,
        });
        hasLamp = true;
      }
      const mesh = new THREE.Mesh(geo, material);
      mesh.castShadow = !!def.cast;
      mesh.receiveShadow = !!def.receive;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      if (def.order) mesh.renderOrder = def.order;
      mesh.userData.matKey = key;
      if (def.perChunk) {
        // C 逐灯模式：保留顶点色基准，guide 每帧写 color = base * glow
        this.lampColorAttr = geo.getAttribute('color');
        this.lampColorBase = new Float32Array(this.lampColorAttr.array);
        this.lampVertexCountN = this.lampColorAttr.count;
      }
      group.add(mesh);
      meshes.push(mesh);
    }
    group.updateMatrixWorld(true);
    return {
      group, meshes, colliders: this.colliders, fixtures: this.fixtures, windows: this.windows,
      hasLamp, lampMaterial: this.lampMaterial,
      lampColorAttr: this.lampColorAttr || null,
      lampColorBase: this.lampColorBase || null,
      lampVertexCount: this.lampVertexCountN || 0,
    };
  }
}

// ===========================================================================
//  Building helpers (all in world space)
// ===========================================================================

/**
 * 墙体的垂直搭接量（米）。>0 时 wallRun 生成的墙条上下各多伸 overlap 米，
 * 让墙顶/墙底埋进楼板，消除"墙底=地板顶 / 墙顶=楼板底"的共面 z-fighting。
 * 默认 0 = 旧行为；A1 复测时用 __TEST.world.setCoplanarFix(true) 现场切换。
 */
let WALL_OVERLAP = 0;
export function setWallOverlap(v) { WALL_OVERLAP = Math.max(0, Number(v) || 0); }
export function getWallOverlap() { return WALL_OVERLAP; }

/**
 * A wall run with rectangular openings cut out (doors / windows / portals).
 * axis 'x': wall plane at z = fixed, spans x from..to.
 * axis 'z': wall plane at x = fixed, spans z from..to.
 * openings: [{from,to, bottom, top}] in run coordinates (absolute).
 * Keeps everything sealed: fills the strips around openings.
 *
 * 洞口按 **并集** 处理（A3）：旧实现假设 openings 互不相交，遇到"窗带 + 门洞"
 * 重叠时（如 avenue 的北立面）会把窗台板横在门洞两翼，形成穿模/挡路。现在把
 * 洞口 x 区间切成基本段，每段按覆盖它的洞口 y 并集取补集填墙，任意重叠都正确。
 */
export function wallRun(ctx, o) {
  const { axis, fixed, from, to, y0, y1, thickness = CFG.wall, mat = 'wall' } = o;
  const u0 = Math.min(from, to), u1 = Math.max(from, to);
  const zPlane = fixed;
  const place = (a, b0, bb, tt) => {
    // 搭接：墙底往下、墙顶往上各埋 WALL_OVERLAP，避免与地板/楼板共面
    const b = bb - WALL_OVERLAP, t = tt + WALL_OVERLAP;
    const uc = (a + b0) / 2, len = b0 - a, h = t - b;
    if (len <= 0.001 || h <= 0.001) return;
    if (axis === 'x') ctx.bx(mat, len, h, thickness, uc, (b + t) / 2, zPlane, { solid: true });
    else ctx.bx(mat, thickness, h, len, zPlane, (b + t) / 2, uc, { solid: true });
  };
  // 规范化洞口（裁剪到墙范围、过滤空集）
  const rects = [];
  for (const op of (o.openings || [])) {
    const a = Math.max(u0, Math.min(op.from, op.to));
    const b = Math.min(u1, Math.max(op.from, op.to));
    const ob = Math.max(y0, op.bottom ?? y0);
    const ot = Math.min(y1, op.top ?? y1);
    if (b - a > 0.001 && ot - ob > 0.001) rects.push({ a, b, ob, ot });
  }
  if (!rects.length) { place(u0, u1, y0, y1); return ctx; }
  // x 方向切成基本段
  const xs = [u0, u1];
  for (const r of rects) { xs.push(r.a, r.b); }
  xs.sort((p, q) => p - q);
  const uniq = [];
  for (const x of xs) if (!uniq.length || Math.abs(x - uniq[uniq.length - 1]) > 1e-4) uniq.push(x);
  for (let i = 0; i < uniq.length - 1; i++) {
    const xa = uniq[i], xb = uniq[i + 1];
    if (xb - xa <= 0.001) continue;
    const mid = (xa + xb) / 2;
    // 覆盖本段的洞口 y 区间取并集
    const iv = [];
    for (const r of rects) if (r.a < mid && r.b > mid) iv.push([r.ob, r.ot]);
    iv.sort((p, q) => p[0] - q[0]);
    const merged = [];
    for (const [s, e] of iv) {
      if (!merged.length || s > merged[merged.length - 1][1] + 1e-4) merged.push([s, e]);
      else merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], e);
    }
    // 填洞口并集的补集
    let cursor = y0;
    for (const [s, e] of merged) {
      if (s - cursor > 0.001) place(xa, xb, cursor, s);
      cursor = Math.max(cursor, e);
    }
    if (y1 - cursor > 0.001) place(xa, xb, cursor, y1);
  }
  return ctx;
}

/**
 * Window band on a wall opening (already built hole via wallRun).
 * Orientation: axis 'x' means the band runs along X, normal points along +/-Z.
 */
export function windowBank(ctx, o) {
  const {
    axis, fixed, from, to, bottom, top,
    normal = 1, cols = 0, rows = 2,
    frameMat = 'metal', bright = 1.0, tint = 1.0,
    depth = 0.22, sill = true, blind = 0, glass = true,
    frameW = 0.09,
  } = o;
  const runLen = Math.abs(to - from);
  const c0 = Math.min(from, to);
  const H = top - bottom;
  const n = cols || Math.max(1, Math.round(runLen / 1.45));
  const gapW = runLen / n;
  const pt = (u, v, w) => (axis === 'x'
    ? [u, v, fixed + w * normal]
    : [fixed + w * normal, v, u]);
  const bxr = (mat, su, sv, sw, u, v, w) => {
    const p = pt(u, v, w);
    if (axis === 'x') ctx.bx(mat, su, sv, sw, p[0], p[1], p[2], { solid: false });
    else ctx.bx(mat, sw, sv, su, p[0], p[1], p[2], { solid: false });
  };
  // outer frame
  const fd = depth;
  bxr(frameMat, runLen, frameW, fd, (c0 + c0 + runLen) / 2 - runLen / 2 + runLen / 2, bottom + frameW / 2, 0);
  bxr(frameMat, runLen, frameW, fd, c0 + runLen / 2, top - frameW / 2, 0);
  bxr(frameMat, frameW, H, fd, c0 + frameW / 2, bottom + H / 2, 0);
  bxr(frameMat, frameW, H, fd, c0 + runLen - frameW / 2, bottom + H / 2, 0);
  // vertical mullions
  for (let i = 1; i < n; i++) {
    bxr(frameMat, 0.07, H - frameW * 2, fd, c0 + gapW * i, bottom + H / 2, 0);
  }
  // horizontal mullions
  for (let r = 1; r < rows; r++) {
    bxr(frameMat, runLen - frameW * 2, 0.06, fd, c0 + runLen / 2, bottom + (H / rows) * r, 0);
  }
  // sill ledge（A3：旧版向走廊挑出 0.5m/0.33m，玩家贴墙时穿腿；改成贴墙薄挑檐）
  if (sill) {
    const p = pt(c0 + runLen / 2, bottom - 0.045, normal * 0.16);
    if (axis === 'x') ctx.bx('paint', runLen, 0.09, 0.2, p[0], p[1], p[2], { solid: false });
    else ctx.bx('paint', 0.2, 0.09, runLen, p[0], p[1], p[2], { solid: false });
  }
  // glowing panes per cell, each with its own brightness (vertex color)
  const paneW = gapW - frameW * 1.2;
  const paneH = H / rows - frameW * 1.2;
  for (let i = 0; i < n; i++) {
    for (let r = 0; r < rows; r++) {
      const u = c0 + gapW * (i + 0.5);
      const v = bottom + (H / rows) * (r + 0.5);
      const flick = 0.86 + 0.28 * fract(Math.sin(i * 12.9898 + r * 78.233 + ctx.cx * 3.1 + ctx.cz * 5.7) * 43758.5453);
      const b = bright * flick * tint;
      const p = pt(u, v, normal * (depth * 0.18));
      if (axis === 'x') {
        ctx.bx('window', paneW, paneH, 0.012, p[0], p[1], p[2], { color: [b, b, b] });
      } else {
        ctx.bx('window', 0.012, paneH, paneW, p[0], p[1], p[2], { color: [b, b, b] });
      }
      if (glass) {
        // very subtle interior reflection sheen
        if (blind <= 0) {
          // nothing: glowing pane replaces exterior
        }
      }
      // blinds partially covering
      if (blind > 0) {
        const cover = Math.min(1, blind);
        const bh = paneH * cover;
        const p2 = pt(u, v + paneH / 2 - bh / 2, normal * (depth * 0.07));
        const slats = Math.max(2, Math.round(bh / 0.14));
        for (let s = 0; s < slats; s++) {
          const sy = v + paneH / 2 - bh + (s + 0.5) * (bh / slats);
          const pp = pt(u, sy, normal * (depth * 0.12));
          if (axis === 'x') ctx.bx('paint', paneW, bh / slats * 0.78, 0.03, pp[0], pp[1], pp[2]);
          else ctx.bx('paint', 0.03, bh / slats * 0.78, paneW, pp[0], pp[1], pp[2]);
        }
      }
    }
  }
  // make the window band solid so the player cannot walk through it
  if (axis === 'x') ctx.collider(c0 + runLen / 2, (bottom + top) / 2, fixed, runLen, H, 0.16, 0, true, false);
  else ctx.collider(fixed, (bottom + top) / 2, c0 + runLen / 2, 0.16, H, runLen, 0, true, false);
  ctx.window({
    axis,
    pos: new THREE.Vector3(...pt(c0 + runLen / 2, (bottom + top) / 2, normal * 0.3)),
    normal: axis === 'x' ? new THREE.Vector3(0, 0, normal) : new THREE.Vector3(normal, 0, 0),
    width: runLen,
    height: H,
    brightness: bright,
  });
  return ctx;
}

/** white modeled wood-slat ceiling (ref: corridor) + dark backing */
export function slatCeiling(ctx, o) {
  const { x0, x1, z0, z1, y, along = 'x', pitch = 0.3, slatW = 0.11, slatD = 0.16, mat = 'wood', gapMat = 'dark2' } = o;
  const w = x1 - x0, d = z1 - z0;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  // thin dark backing just above the slats so the gaps read as shadow
  ctx.bx(gapMat, w, 0.02, d, cx, y + 0.015, cz, { solid: false });
  if (along === 'x') {
    const n = Math.floor(d / pitch);
    for (let i = 0; i < n; i++) {
      const z = z0 + (i + 0.5) * (d / n);
      ctx.bx(mat, w, 0.13, slatD, cx, y - 0.055, z, { solid: false });
    }
  } else {
    const n = Math.floor(w / pitch);
    for (let i = 0; i < n; i++) {
      const x = x0 + (i + 0.5) * (w / n);
      ctx.bx(mat, slatW + 0.05, 0.13, d, x, y - 0.055, cz, { solid: false });
    }
  }
  return ctx;
}

/** fluorescent tube fixture recessed in ceiling (or w/ drop stems) */
export function tubeLight(ctx, o) {
  const { x, y, z, yaw = 0, len = 1.25, drop = 0, cool = 1 } = o;
  const cy = y - 0.02 - drop;
  // housing
  ctx.bx('metal', len + 0.14, 0.075, 0.2, x, cy - 0.02, z, { yaw, solid: false });
  // tube (emissive)
  const b = 1.0 * cool;
  const vStart = ctx.lampVertexCount();
  ctx.bx('lamp', len, 0.045, 0.075, x, cy - 0.065, z, { yaw, color: [b, b, b] });
  // end caps
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (const t of [-1, 1]) {
    ctx.bx('metal', 0.06, 0.08, 0.09, x + s * (len / 2) * t * 0 + c * (len / 2 + 0.04) * t, cy - 0.02, z - s * (len / 2 + 0.04) * t, { yaw, solid: false });
  }
  if (drop > 0) {
    for (const t of [-1, 1]) {
      const hx = x + c * (len * 0.32) * t;
      const hz = z - s * (len * 0.32) * t;
      ctx.cyl('metal', 0.014, drop, hx, y - drop / 2, hz, { seg: 6 });
    }
  }
  ctx.fixture({ x, y: cy - 0.1, z, len, kind: 'tube', yaw, vStart });
  return ctx;
}

/** recessed flat LED panel */
export function ledPanel(ctx, o) {
  const { x, y, z, w = 1.15, d = 0.6, yaw = 0, b = 1.0 } = o;
  ctx.bx('metal', w + 0.08, 0.055, d + 0.08, x, y - 0.03, z, { yaw, solid: false });
  const vStart = ctx.lampVertexCount();
  ctx.bx('lamp', w, 0.03, d, x, y - 0.062, z, { yaw, color: [b, b, b] });
  ctx.fixture({ x, y: y - 0.12, z, len: w, kind: 'panel', yaw, vStart });
  return ctx;
}

/** doorway (frame + optional door leaf). axis like wallRun. */
export function doorFrame(ctx, o) {
  const { axis, fixed, u, width = CFG.doorW, height = CFG.doorH, y0, thickness = CFG.wall, open = 0, leaf = true } = o;
  const c = Math.cos(Math.PI / 2), s = Math.sin(Math.PI / 2);
  const bxr = (mat, su, sv, sw, uu, vv, ww, opts = {}) => {
    if (axis === 'x') ctx.bx(mat, su, sv, sw, uu, vv, fixed + ww, opts);
    else ctx.bx(mat, sw, sv, su, fixed + ww, vv, uu, opts);
  };
  bxr('metal', 0.07, height, thickness + 0.03, u - width / 2, y0 + height / 2, 0);
  bxr('metal', 0.07, height, thickness + 0.03, u + width / 2, y0 + height / 2, 0);
  bxr('metal', width, 0.07, thickness + 0.03, u, y0 + height - 0.035, 0);
  if (leaf) {
    // door leaf, rotated open by `open` radians around hinge
    const hinge = u - width / 2;
    const leafW = width - 0.06;
    const ang = open * Math.PI / 2;
    const dirU = Math.cos(ang), dirW = Math.sin(ang);
    const cxU = hinge + (dirU * leafW) / 2;
    const cw = (dirW * leafW) / 2;
    const lum = u + (leafW / 2) * (open > 0 ? 1 : 0); // for collider approximation
    const px = axis === 'x' ? cxU : fixed + cw;
    const pz = axis === 'x' ? fixed + cw : cxU;
    const sw = axis === 'x' ? leafW : 0.055;
    const sd = axis === 'x' ? 0.055 : leafW;
    ctx.bx('paint', sw, height - 0.1, sd, px, y0 + (height - 0.1) / 2, pz, {
      solid: open < 0.15,
      yaw: 0,
    });
    // brass-ish (white) handle
    const hx = axis === 'x' ? cxU + (open > 0.1 ? 0 : width * 0.3) : fixed + cw + 0.06;
    const hz = axis === 'x' ? fixed + cw + 0.06 : cxU + (open > 0.1 ? 0 : width * 0.3);
    ctx.cyl('metal', 0.022, 0.14, hx, y0 + 1.02, hz, { axis: axis === 'x' ? 'x' : 'z', seg: 6 });
    // small vision panel
    if (open < 0.5) {
      const gy = y0 + height * 0.62;
      const gW = width * 0.34;
      const gH = height * 0.3;
      const p = axis === 'x' ? [cxU, gy, fixed + cw] : [fixed + cw, gy, cxU];
      ctx.bx('glass', axis === 'x' ? gW : 0.012, gH, axis === 'x' ? 0.012 : gW, p[0], p[1], p[2]);
      const f = 0.05;
      const pm = axis === 'x'
        ? [cxU, gy, fixed + cw]
        : [fixed + cw, gy, cxU];
      ctx.bx('metal', axis === 'x' ? gW + 0.06 : 0.02, 0.03, axis === 'x' ? 0.02 : gW + 0.06, pm[0], pm[1] + gH / 2, pm[2]);
      ctx.bx('metal', axis === 'x' ? gW + 0.06 : 0.02, 0.03, axis === 'x' ? 0.02 : gW + 0.06, pm[0], pm[1] - gH / 2, pm[2]);
    }
  } else {
    // open portal: no collider needed, wallRun already has hole
  }
  return ctx;
}

/** simple metal railing along a straight run */
export function railing(ctx, o) {
  const { x0, z0, x1, z1, y, h = 1.06, mat = 'metal', solid = true } = o;
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 0.2) return ctx;
  const n = Math.max(1, Math.round(len / 1.4));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    ctx.cyl(mat, 0.025, h, THREE.MathUtils.lerp(x0, x1, t), y + h / 2, THREE.MathUtils.lerp(z0, z1, t), { seg: 6 });
  }
  ctx.cylBetween(mat, 0.03, [x0, y + h, z0], [x1, y + h, z1], { seg: 6 });
  ctx.cylBetween(mat, 0.018, [x0, y + h * 0.55, z0], [x1, y + h * 0.55, z1], { seg: 5 });
  if (solid) {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    ctx.collider(cx, y + h / 2, cz, alongX ? len : 0.12, h, alongX ? 0.12 : len, 0, true, false);
  }
  return ctx;
}

/** straight stair flight. Runs up along +X or -X (dir=1/-1) or Z via axis. */
export function stairFlight(ctx, o) {
  const { x0, z0, y0, rise, run, steps, width, dir = 1, axis = 'x', mat = 'floor2', riserMat = 'wall', railMat = 'metal', rails = true, railSide = 1 } = o;
  for (let i = 0; i < steps; i++) {
    const top = y0 + (i + 1) * rise;
    const cx = dir > 0 ? x0 + (i + 0.5) * run : x0 - (i + 0.5) * run;
    const cz = axis === 'x' ? z0 : z0 + dir * (i + 0.5) * run;
    const sx = axis === 'x' ? run : width;
    const sz = axis === 'x' ? width : run;
    const px = axis === 'x' ? cx : x0;
    const pz = axis === 'x' ? z0 : cz;
    // tread + riser
    ctx.bx(mat, sx, 0.07, sz, px, top - 0.035, pz, { walk: true });
    ctx.bx(riserMat, axis === 'x' ? 0.05 : width, rise, axis === 'x' ? width : 0.05,
      axis === 'x' ? x0 + dir * i * run : x0, y0 + i * rise + rise / 2, axis === 'x' ? z0 : z0 + dir * i * run);
  }
  // railing along one side, sloped
  if (rails) {
    const y1 = y0 + steps * rise;
    const sideOff = (width / 2 - 0.07) * railSide;
    if (axis === 'x') {
      const xa = x0, xb = x0 + dir * steps * run;
      const za = z0 + sideOff;
      const n = Math.max(2, Math.round(steps * run / 1.6));
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const px = THREE.MathUtils.lerp(xa, xb, t);
        const py = THREE.MathUtils.lerp(y0, y1, t);
        ctx.cyl(railMat, 0.022, 1.02, px, py + 0.51, za, { seg: 6 });
      }
      ctx.cylBetween(railMat, 0.028, [xa, y0 + 1.0, za], [xb, y1 + 1.0, za], { seg: 6 });
      ctx.cylBetween(railMat, 0.018, [xa, y0 + 0.55, za], [xb, y1 + 0.55, za], { seg: 5 });
    } else {
      const za = z0, zb = z0 + dir * steps * run;
      const xa = x0 + sideOff;
      const n = Math.max(2, Math.round(steps * run / 1.6));
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const pz = THREE.MathUtils.lerp(za, zb, t);
        const py = THREE.MathUtils.lerp(y0, y1, t);
        ctx.cyl(railMat, 0.022, 1.02, xa, py + 0.51, pz, { seg: 6 });
      }
      ctx.cylBetween(railMat, 0.028, [xa, y0 + 1.0, za], [xa, y1 + 1.0, zb], { seg: 6 });
      ctx.cylBetween(railMat, 0.018, [xa, y0 + 0.55, za], [xa, y1 + 0.55, zb], { seg: 5 });
    }
    // solid collider along the open side so the player cannot fall off the flight
    const cy = (y0 + y1) / 2 + 0.5;
    if (axis === 'x') ctx.collider((x0 + x0 + dir * steps * run) / 2, cy, z0 + sideOff, steps * run * Math.SQRT2, steps * rise + 1.2, 0.1, 0, true, false);
    else ctx.collider(x0 + sideOff, cy, (z0 + z0 + dir * steps * run) / 2, 0.1, steps * rise + 1.2, steps * run * Math.SQRT2, 0, true, false);
  }
  return ctx;
}

/** skylight: emissive ceiling panel with heavy frame */
export function skylight(ctx, o) {
  const { x, y, z, w = 3, d = 1.6, yaw = 0, b = 1.35, cols = 3 } = o;
  ctx.bx('metal', w + 0.12, 0.1, d + 0.12, x, y - 0.04, z, { yaw });
  for (let i = 1; i < cols; i++) {
    const t = i / cols - 0.5;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    ctx.bx('metal', 0.07, 0.08, d, x + c * w * t, y - 0.08, z - s * w * t, { yaw });
  }
  ctx.bx('windowSoft', w, 0.03, d, x, y - 0.1, z, { yaw, color: [b, b, b] });
  return ctx;
}

// ---------------------------------------------------------------------------
// misc helpers
// ---------------------------------------------------------------------------
export function fract(x) { return x - Math.floor(x); }

export function hash2(x, y) {
  let h = (x | 0) * 374761393 + (y | 0) * 668265263;
  h = (h ^ (h >>> 13)) * 1274126177;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rngFor(cx, cz, f, salt = 0) {
  return mulberry32((cx * 73856093) ^ (cz * 19349663) ^ (f * 83492791) ^ (salt * 2654435761));
}

/** simple blank wall plaque / picture frame (no text) */
export function plaque(ctx, o) {
  const { x, y, z, w = 0.9, h = 0.6, depth = 0.045, axis = 'x', mat = 'paint' } = o;
  const su = axis === 'x' ? w : depth;
  const sw = axis === 'x' ? depth : w;
  ctx.bx(mat, su, h, sw, x, y, z);
  // inner panel slightly recessed
  ctx.bx('wall2', axis === 'x' ? w * 0.82 : 0.01, h * 0.8, axis === 'x' ? 0.01 : w * 0.82,
    axis === 'x' ? x : x + 0.02, y, axis === 'x' ? z + 0.02 : z);
  return ctx;
}

/** wall clock (analog, wall-mounted, no text) */
export function clock(ctx, o) {
  const { x, y, z, r = 0.32, axis = 'x', normal = 1 } = o;
  const step = 0.028;
  if (axis === 'x') {
    ctx.cyl('paint', r, 0.07, x, y, z, { axis: 'z', seg: 24 });
    ctx.cyl('metal', r + 0.02, 0.03, x, y, z + normal * 0.05, { axis: 'z', seg: 24 });
    // hands (white model, dark material for contrast)
    ctx.bx('dark', 0.02, r * 0.52, 0.012, x, y + r * 0.23, z + normal * 0.075, { yaw: 0.4 });
    ctx.bx('dark', 0.018, r * 0.36, 0.012, x + 0.07, y + 0.012, z + normal * 0.075, { yaw: 1.9 });
    ctx.bx('dark', 0.014, r * 0.9, 0.012, x, y, z + normal * 0.075, { yaw: 2.8 });
    // ticks
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.bx('dark', 0.012, 0.035, 0.01, x + Math.sin(a) * r * 0.82, y + Math.cos(a) * r * 0.82, z + normal * 0.07, { yaw: -a });
    }
  } else {
    ctx.cyl('paint', r, 0.07, x, y, z, { axis: 'x', seg: 24 });
    ctx.cyl('metal', r + 0.02, 0.03, x + normal * 0.05, y, z, { axis: 'x', seg: 24 });
    ctx.bx('dark', 0.012, r * 0.52, 0.02, x + normal * 0.075, y + r * 0.23, z, { yaw: 0.4 });
    ctx.bx('dark', 0.012, r * 0.36, 0.018, x + normal * 0.075, y + 0.012, z + 0.07, { yaw: 1.9 });
    ctx.bx('dark', 0.012, r * 0.9, 0.014, x + normal * 0.075, y, z, { yaw: 2.8 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.bx('dark', 0.01, 0.035, 0.012, x + normal * 0.07, y + Math.cos(a) * r * 0.82, z + Math.sin(a) * r * 0.82, { yaw: -a });
    }
  }
  return ctx;
}

/** dome security camera on ceiling/wall */
export function domeCamera(ctx, o) {
  const { x, y, z, yaw = 0 } = o;
  ctx.cyl('paint', 0.09, 0.06, x, y - 0.02, z, { seg: 12 });
  ctx.sphere('dark', 0.075, x, y - 0.07, z, { seg: 12 });
  ctx.bx('paint', 0.2, 0.06, 0.2, x, y + 0.02, z, { yaw });
  return ctx;
}

/** wall mounted speaker */
export function speaker(ctx, o) {
  const { x, y, z, axis = 'x', normal = 1 } = o;
  if (axis === 'x') {
    ctx.bx('paint', 0.42, 0.3, 0.24, x, y, z + normal * 0.14);
    ctx.bx('dark', 0.3, 0.2, 0.02, x, y, z + normal * 0.27);
  } else {
    ctx.bx('paint', 0.24, 0.3, 0.42, x + normal * 0.14, y, z);
    ctx.bx('dark', 0.02, 0.2, 0.3, x + normal * 0.27, y, z);
  }
  return ctx;
}

/** fire extinguisher cabinet */
export function fireCabinet(ctx, o) {
  const { x, y, z, axis = 'x', normal = 1 } = o;
  const w = 0.34, h = 0.62;
  if (axis === 'x') {
    ctx.bx('paint', w, h, 0.16, x, y, z + normal * 0.08);
    ctx.bx('glass', w - 0.05, h - 0.08, 0.01, x, y, z + normal * 0.17);
    ctx.bx('dark', 0.1, 0.1, 0.02, x, y - 0.1, z + normal * 0.14);
  } else {
    ctx.bx('paint', 0.16, h, w, x + normal * 0.08, y, z);
    ctx.bx('glass', 0.01, h - 0.08, w - 0.05, x + normal * 0.17, y, z);
    ctx.bx('dark', 0.02, 0.1, 0.1, x + normal * 0.14, y - 0.1, z);
  }
  return ctx;
}

/** small floor bin */
export function bin(ctx, o) {
  const { x, y, z, r = 0.19, h = 0.55, mat = 'paint', lid = 'dark' } = o;
  ctx.cyl(mat, r, h, x, y + h / 2, z, { seg: 12 });
  ctx.cyl(lid, r * 0.92, 0.04, x, y + h + 0.01, z, { seg: 12 });
  return ctx;
}

/** ceiling axial vent */
export function vent(ctx, o) {
  const { x, y, z, w = 0.6, d = 0.6 } = o;
  ctx.bx('metal', w, 0.04, d, x, y - 0.02, z);
  for (let i = 0; i < 5; i++) {
    ctx.bx('dark', w * 0.8, 0.02, 0.045, x, y - 0.05, z - d * 0.3 + i * d * 0.15);
  }
  return ctx;
}

/** exposed pipe run along a straight line */
export function pipeRun(ctx, o) {
  const { from, to, r = 0.06, mat = 'metal', seg = 8, flangeEvery = 3 } = o;
  const a = new THREE.Vector3().fromArray(from);
  const b = new THREE.Vector3().fromArray(to);
  ctx.cylBetween(mat, r, from, to, { seg });
  const len = a.distanceTo(b);
  const n = Math.max(1, Math.floor(len / flangeEvery));
  for (let i = 1; i <= n; i++) {
    const p = a.clone().lerp(b, i / (n + 1));
    ctx.sphere(mat, r * 1.35, p.x, p.y, p.z, { seg: seg });
  }
  return ctx;
}

/** hanging cable (catenary approximated by 2 straight segments) */
export function cable(ctx, o) {
  const { from, to, sag = 0.3, r = 0.012 } = o;
  const a = new THREE.Vector3().fromArray(from);
  const b = new THREE.Vector3().fromArray(to);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  mid.y -= sag;
  ctx.cylBetween('dark2', r, from, [mid.x, mid.y, mid.z], { seg: 5 });
  ctx.cylBetween('dark2', r, [mid.x, mid.y, mid.z], to, { seg: 5 });
  return ctx;
}

/** simple low-poly potted plant (white model, no color) */
export function plant(ctx, o) {
  const { x, y, z, scale = 1, rng } = o;
  const R = (rng ? rng() : Math.random());
  ctx.cyl('paint', 0.26 * scale, 0.42 * scale, x, y + 0.21 * scale, z, { seg: 10 });
  ctx.cyl('dark', 0.24 * scale, 0.03 * scale, x, y + 0.4 * scale, z, { seg: 10 });
  // A3：盆栽没有碰撞盒 → 玩家会从花盆/叶子里穿过去。给盆体一个圆柱近似 AABB。
  ctx.collider(x, y + 0.5 * scale, z, 0.56 * scale, 1.0 * scale, 0.56 * scale, 0, true, false);
  const n = 5 + Math.floor(R * 4);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + R * 2;
    const h = (0.5 + 0.5 * ((i * 0.37 + R) % 1)) * scale;
    const tipX = x + Math.cos(a) * 0.25 * scale;
    const tipZ = z + Math.sin(a) * 0.25 * scale;
    ctx.cylBetween('plant', 0.012 * scale, [x, y + 0.42 * scale, z], [tipX, y + 0.42 * scale + h * 0.7, tipZ], { seg: 4 });
    ctx.sphere('plant', 0.13 * scale, tipX, y + 0.42 * scale + h * 0.75, tipZ, { seg: 7 });
  }
  return ctx;
}

export function randomPick(rng, arr) { return arr[Math.floor(rng() * arr.length) % arr.length]; }

export function chance(rng, p) { return rng() < p; }

export function range(rng, a, b) { return a + (b - a) * rng(); }
