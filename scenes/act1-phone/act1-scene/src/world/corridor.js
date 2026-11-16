import * as THREE from 'three';
import { CFG } from '../config.js';
import {
  wallRun, windowBank, slatCeiling, tubeLight, ledPanel, doorFrame,
  plaque, clock, domeCamera, speaker, fireCabinet, bin, vent, pipeRun,
  cable, railing, chance, range, fract, plant,
} from './kit.js';
import { dressCorridorExtra } from './corridor_props.js';

// ---------------------------------------------------------------------------
// The endless building slab:  corridor along X + rooms to the north.
//   south glass facade  z = oz-1.69 (inner face oz-1.55)   -> open sky/fog
//   corridor             z = oz +-1.55                     -> open sky/fog
//   corridor north wall  z = oz+1.69
//   room band            z = oz+1.83 .. oz+11.62
//   north glass facade   z = oz+11.76 (inner face oz+11.62) -> open sky/fog
// ---------------------------------------------------------------------------
export const HALF = CFG.corrHalf;             // 1.55
export const H = CFG.corrH;                   // 3.35
export const T = CFG.wall;                    // 0.28
export const STOREY = CFG.storey;             // 4.2
export const WALL_T = T;
export const NORTH_WALL_Z = CFG.northRoomWallCenter; // +1.69
export const SOUTH_WALL_Z = CFG.southWallCenter;     // -1.69

export const Z_SOUTH_IN = -HALF;              // -1.55
export const Z_SOUTH_C = CFG.southWallCenter; // -1.69
export const Z_SOUTH_OUT = CFG.buildS;        // -1.83
export const Z_NORTH_C = CFG.northRoomWallCenter;  // 1.69
export const Z_BAND_IN = HALF + T;            // 1.83
export const Z_FACADE_IN = 11.62;
export const Z_FACADE_C = CFG.northFacadeCenter;   // 11.76
export const Z_FACADE_OUT = CFG.buildN;       // 11.9
export const HALF_CHUNK = CFG.chunk / 2;      // 12

/** floor + ceiling slabs (cut around optional holes) */
export function slabs(ctx, o = {}) {
  const { ox, oz, oy } = ctx;
  const CH = CFG.chunk;
  const zC = oz + (Z_SOUTH_OUT + Z_FACADE_OUT) / 2;
  const depth = Z_FACADE_OUT - Z_SOUTH_OUT;
  const x0 = ox - HALF_CHUNK, x1 = ox + HALF_CHUNK;
  const z0 = oz + Z_SOUTH_OUT, z1 = oz + Z_FACADE_OUT;
  const split = (y, hole, mat) => {
    if (!hole) {
      ctx.bx(mat, CH, CFG.slab, depth, ox, y, zC, { walk: true });
      return;
    }
    const hx0 = Math.max(x0, hole.x0), hx1 = Math.min(x1, hole.x1);
    const hz0 = Math.max(z0, hole.z0), hz1 = Math.min(z1, hole.z1);
    if (hx0 > x0) ctx.bx(mat, hx0 - x0, CFG.slab, depth, (x0 + hx0) / 2, y, zC, { walk: true });
    if (x1 > hx1) ctx.bx(mat, x1 - hx1, CFG.slab, depth, (hx1 + x1) / 2, y, zC, { walk: true });
    if (hz0 > z0) ctx.bx(mat, hx1 - hx0, CFG.slab, hz0 - z0, (hx0 + hx1) / 2, y, (z0 + hz0) / 2, { walk: true });
    if (z1 > hz1) ctx.bx(mat, hx1 - hx0, CFG.slab, z1 - hz1, (hx0 + hx1) / 2, y, (hz1 + z1) / 2, { walk: true });
  };
  if (o.floor !== false) split(oy - CFG.slab / 2, o.floorHole, 'floor');
  if (o.ceiling === false) return;
  split(oy + H + 0.15, o.ceilingHole, 'ceiling');
}

/** glowing window band set into a full-storey exterior facade */
function facadeWindows(ctx, o) {
  const {
    fixed, from, to, y0, rows = 2, bands = 5, normal = 1,
    bright = 1, blindChance = 0.2, mat = 'wall', tintBase = 1,
  } = o;
  const X0 = from, X1 = to;
  const runLen = X1 - X0;
  const margin = 0.45;
  const pier = 0.8;
  const n = bands;
  const bandW = (runLen - margin * 2 - pier * (n - 1)) / n;
  const sill = 0.92, top = 3.08;
  const openings = [];
  for (let i = 0; i < n; i++) {
    const a = X0 + margin + i * (bandW + pier);
    openings.push({ from: a, to: a + bandW, bottom: y0 + sill, top: y0 + top });
  }
  wallRun(ctx, { axis: 'x', fixed, from: X0, to: X1, y0, y1: y0 + STOREY, thickness: T, mat, openings });
  for (let i = 0; i < n; i++) {
    const b = openings[i];
    const open = b.to - b.from;
    windowBank(ctx, {
      axis: 'x',
      fixed: fixed + 0.015 * normal,
      from: b.from + 0.02,
      to: b.to - 0.02,
      bottom: b.bottom,
      top: b.top,
      normal,
      cols: Math.max(1, Math.round(open / 1.35)),
      rows,
      bright: bright * range(ctx._rng || (() => 0.5), 0.9, 1.12),
      blind: chance(ctx._rng || (() => 0), blindChance) ? range(ctx._rng || (() => 0), 0.2, 0.7) : 0,
      depth: T,
      frameW: 0.075,
      tint: tintBase,
    });
    // thin reveal strip on the interior face of each pier
    const inZ = fixed + normal * (T / 2);
    ctx.bx('paint', 0.06, top - sill, 0.03, b.from - 0.035, y0 + (sill + top) / 2, inZ);
    ctx.bx('paint', 0.06, top - sill, 0.03, b.to + 0.035, y0 + (sill + top) / 2, inZ);
  }
  return openings;
}

/**
 * Full structural shell of one building chunk.
 * options:
 *   northOpenings: [{from,to,bottom,top,door,open}]  (relative to ctx.ox)
 *   northFacadeOpenings: [{from,to,bottom,top}]      (relative to ctx.ox, cut in N facade)
 *   southBands / northBands     number of window bands
 *   ceiling:false               don't build ceiling slab
 *   ceilingHole:{x0,x1,z0,z1}   cut a hole in the ceiling slab (world coords)
 *   sideSeal:false              don't build the side seal walls
 */
export function envelope(ctx, o = {}) {
  const { ox, oz, oy } = ctx;
  const X0 = ox - HALF_CHUNK, X1 = ox + HALF_CHUNK;
  slabs(ctx, o);

  // ---- south facade (glass to the open air) ----
  if (o.south !== false) {
    facadeWindows(ctx, {
      fixed: oz + Z_SOUTH_C, from: X0, to: X1, y0: oy, normal: 1,
      bands: o.southBands || 5, rows: 2, bright: o.southBright ?? 1,
    });
  }
  // ---- north facade (rooms / glass) ----
  if (o.northFacade === 'solid') {
    wallRun(ctx, {
      axis: 'x', fixed: oz + Z_FACADE_C, from: X0, to: X1, y0: oy, y1: oy + STOREY,
      thickness: T, mat: 'wall',
    });
  } else if (o.northFacade !== false) {
    const cut = (o.northFacadeOpenings || []).map((e) => ({
      from: ox + e.from, to: ox + e.to, bottom: oy + (e.bottom ?? 0), top: oy + (e.top ?? CFG.doorH),
    }));
    const fixed = oz + Z_FACADE_C;
    const bands = o.northBands ?? 4;
    const margin = 0.45, pier = 0.8;
    const bandW = (X1 - X0 - margin * 2 - pier * (bands - 1)) / bands;
    const openings = [];
    for (let i = 0; i < bands; i++) {
      const a = X0 + margin + i * (bandW + pier);
      openings.push({ from: a, to: a + bandW, bottom: oy + 0.92, top: oy + 3.08 });
    }
    wallRun(ctx, {
      axis: 'x', fixed, from: X0, to: X1, y0: oy, y1: oy + STOREY, thickness: T, mat: 'wall',
      openings: [...openings, ...cut],
    });
    // window panes must not cover a cut opening (balcony door / passage): subtract
    // every cut from each band and only glaze the remaining spans.
    const splitX = (a, z, cuts) => {
      let segs = [[a, z]];
      for (const cu of cuts) {
        const out = [];
        for (const [s0, s1] of segs) {
          if (cu.to <= s0 || cu.from >= s1) { out.push([s0, s1]); continue; }
          if (cu.from > s0) out.push([s0, cu.from]);
          if (cu.to < s1) out.push([cu.to, s1]);
        }
        segs = out;
      }
      return segs;
    };
    for (const b of openings) {
      const segs = splitX(b.from + 0.02, b.to - 0.02, cut);
      for (const [s0, s1] of segs) {
        if (s1 - s0 < 0.22) continue;
        windowBank(ctx, {
          axis: 'x', fixed: fixed - 0.015, from: s0, to: s1,
          bottom: b.bottom, top: b.top, normal: -1,
          cols: Math.max(1, Math.round((s1 - s0) / 1.4)), rows: 2,
          bright: range(ctx._rng || (() => 0.5), 0.9, 1.1),
          blind: chance(ctx._rng || (() => 0), 0.25) ? range(ctx._rng || (() => 0), 0.3, 0.85) : 0,
          depth: T, frameW: 0.075,
        });
      }
    }
    // reveal strips on the room side
    for (const b of openings) {
      ctx.bx('paint', 0.06, 3.08 - 0.92, 0.03, b.from - 0.035, oy + 2.0, fixed - T / 2 - 0.015);
      ctx.bx('paint', 0.06, 3.08 - 0.92, 0.03, b.to + 0.035, oy + 2.0, fixed - T / 2 - 0.015);
    }
  }

  // ---- corridor north wall (with door holes) ----
  const wallFixed = oz + Z_NORTH_C;
  const openings = (o.northOpenings || []).map((e) => ({
    from: ox + e.from, to: ox + e.to,
    bottom: oy + (e.bottom ?? 0), top: oy + (e.top ?? CFG.doorH),
    door: e.door, open: e.open,
  }));
  wallRun(ctx, {
    axis: 'x', fixed: wallFixed, from: X0, to: X1, y0: oy, y1: oy + H,
    thickness: T, mat: o.northWallMat || 'wall',
    openings: openings.map((e) => ({ from: e.from, to: e.to, bottom: e.bottom, top: e.top })),
  });
  for (const e of openings) {
    if (e.door) {
      doorFrame(ctx, {
        axis: 'x', fixed: wallFixed, u: (e.from + e.to) / 2,
        width: e.to - e.from, height: e.top - oy, y0: oy, open: e.open ?? 0,
      });
    }
  }

  // ---- side seal walls at chunk x edges (room band only) ----
  if (o.sideSeal !== false) {
    for (const sx of [-1, 1]) {
      const x = ox + sx * (HALF_CHUNK - 0.14);
      ctx.bx('wall', 0.28, STOREY, Z_FACADE_OUT - Z_BAND_IN, x, oy + STOREY / 2,
        oz + (Z_BAND_IN + Z_FACADE_OUT) / 2, { solid: true });
    }
  }

  // ---- interior trims: skirting + wooden wainscot in the corridor ----
  const zS = oz + Z_SOUTH_IN;   // corridor south inner face
  const zN = oz + HALF;         // corridor north inner face
  if (o.corridorTrim !== false) {
    ctx.bx('wood', CFG.chunk, 0.9, 0.035, ox, oy + 0.45, zS + 0.02);
    ctx.bx('dark2', CFG.chunk, 0.1, 0.04, ox, oy + 0.05, zS + 0.025);
    ctx.bx('wood', CFG.chunk, 0.9, 0.035, ox, oy + 0.45, zN - 0.02);
    ctx.bx('dark2', CFG.chunk, 0.1, 0.04, ox, oy + 0.05, zN - 0.025);
  }
  // room band trims along the north facade + side walls
  ctx.bx('wood', CFG.chunk, 0.85, 0.035, ox, oy + 0.425, oz + Z_FACADE_IN - 0.02);
  // small skirting on side seal walls
  for (const sx of [-1, 1]) {
    ctx.bx('dark2', 0.045, 0.1, Z_FACADE_OUT - Z_BAND_IN, ox + sx * (HALF_CHUNK - 0.29), oy + 0.05,
      oz + (Z_BAND_IN + Z_FACADE_OUT) / 2);
  }
  return ctx;
}

/** corridor ceiling detail: white wood slats + tube lights + vents */
export function corridorCeiling(ctx, rng, o = {}) {
  const { ox, oz, oy } = ctx;
  const CH = CFG.chunk;
  const z0 = oz - HALF + 0.05, z1 = oz + HALF - 0.05;
  slatCeiling(ctx, {
    x0: ox - HALF_CHUNK + 0.02, x1: ox + HALF_CHUNK - 0.02,
    z0, z1, y: oy + H, along: 'z', pitch: 0.3, slatW: 0.105, slatD: 0.26,
  });
  const count = o.lights ?? 5;
  for (let i = 0; i < count; i++) {
    const x = ox - HALF_CHUNK + (i + 0.5) * (CFG.chunk / count);
    tubeLight(ctx, { x, y: oy + H, z: oz + (chance(rng, 0.16) ? 0.5 : 0), len: 1.3, yaw: 0 });
  }
  for (let i = 0; i < 2; i++) {
    const x = ox - HALF_CHUNK + range(rng, 3, CFG.chunk - 3);
    vent(ctx, { x, y: oy + H, z: oz + (chance(rng, 0.5) ? 1.05 : -1.05), w: 0.5, d: 0.5 });
  }
  // chunky transverse ribs that hold the slats, every 4.8 m
  for (let i = 0; i < 5; i++) {
    const x = ox - HALF_CHUNK + 2.4 + i * 4.8;
    ctx.bx('paint', 0.18, 0.16, 2 * HALF + 0.04, x, oy + H - 0.06, oz);
  }
}

/** recurring objects on the corridor north wall */
export function dressCorridor(ctx, rng, o = {}) {
  const { ox, oz, oy } = ctx;
  const zN = oz + HALF - 0.02;
  const x0 = ox - HALF_CHUNK + 1.4, x1 = ox + HALF_CHUNK - 1.4;
  const pick = (a) => a[Math.floor(rng() * a.length) % a.length];
  const blocked = o.blocked || [];
  const freeX = (w) => {
    for (let i = 0; i < 8; i++) {
      const x = range(rng, x0, x1);
      if (blocked.every((b) => x + w / 2 < b.from || x - w / 2 > b.to)) return x;
    }
    return ox + range(rng, -6, 6);
  };
  const nPlaques = 1 + Math.floor(rng() * 3);
  for (let i = 0; i < nPlaques; i++) {
    plaque(ctx, {
      x: freeX(1.2), y: oy + range(rng, 1.45, 2.0), z: zN + 0.03,
      w: range(rng, 0.6, 1.15), h: range(rng, 0.45, 0.8), axis: 'x',
    });
  }
  for (let i = 0; i < (chance(rng, 0.75) ? 1 : 0); i++) {
    const x = freeX(1.6);
    ctx.bx('paint', 1.42, 2.16, 0.06, x, oy + 1.08, zN + 0.01, { solid: true });
    ctx.bx('metal', 1.5, 2.24, 0.03, x, oy + 1.12, zN - 0.005);
    ctx.cyl('metal', 0.022, 0.13, x + 0.52, oy + 1.02, zN + 0.07, { axis: 'z', seg: 6 });
    ctx.bx('lamp', 0.5, 0.16, 0.06, x, oy + 2.62, zN + 0.05, { color: [0.35, 0.55, 0.4] });
  }
  if (chance(rng, 0.45)) fireCabinet(ctx, { x: freeX(0.6), y: oy + 1.35, z: zN, axis: 'x', normal: -1 });
  if (chance(rng, 0.55)) bin(ctx, { x: freeX(0.6), y: oy, z: oz + HALF - 0.42 });
  if (chance(rng, 0.4)) clock(ctx, { x: freeX(0.8), y: oy + 2.32, z: zN + 0.02, axis: 'x', normal: -1 });
  if (chance(rng, 0.55)) domeCamera(ctx, { x: freeX(0.4), y: oy + H - 0.06, z: oz - HALF + 0.3 });
  if (chance(rng, 0.5)) speaker(ctx, { x: freeX(0.6), y: oy + 2.5, z: zN, axis: 'x', normal: -1 });
  if (chance(rng, 0.4)) {
    const y = oy + H - 0.22;
    const xa = ox - HALF_CHUNK + 1, xb = ox + HALF_CHUNK - 1;
    ctx.cylBetween('metal', 0.045, [xa, y, zN - 0.15], [xb, y - 0.12, zN - 0.15], { seg: 6 });
    cable(ctx, {
      from: [xa, oy + H - 0.38, zN - 0.28], to: [xb, oy + H - 0.32, zN - 0.28],
      sag: range(rng, 0.1, 0.4),
    });
  }
  return ctx;
}

export function WALL_T_FACE() { return 0.14; }

// ---------------------------------------------------------------------------
// chunk themes
// ---------------------------------------------------------------------------
export function windowHall(ctx, rng, o = {}) {
  ctx._rng = rng;
  envelope(ctx, { southBands: 5, northBands: 4, northOpenings: [] });
  corridorCeiling(ctx, rng, { lights: 5 });
  dressCorridor(ctx, rng);
  corridorDetails(ctx, rng, { bands: 5 });
  dressCorridorExtra(ctx, rng, { density: 1.0 });
  if (o.fins !== false) facadeFins(ctx);
  return ctx;
}

export function sealedHall(ctx, rng) {
  const { ox, oz, oy } = ctx;
  ctx._rng = rng;
  envelope(ctx, { southBands: 2, northBands: 2, northOpenings: [], southBright: 0.9 });
  corridorCeiling(ctx, rng, { lights: 4 });
  dressCorridor(ctx, rng);
  corridorDetails(ctx, rng, { bands: 2 });
  const zS = oz - HALF + 0.22;
  const xa = ox - HALF_CHUNK + 1, xb = ox + HALF_CHUNK - 1;
  for (let i = 0; i < 2; i++) {
    const y = oy + H - 0.4 - i * 0.22;
    pipeRun(ctx, { from: [xa, y, zS + i * 0.18], to: [xb, y, zS + i * 0.18], r: 0.055 + i * 0.02 });
  }
  return ctx;
}

/** north–south passage through the slab to an open lookout balcony */
export function avenue(ctx, rng) {
  const { ox, oz, oy } = ctx;
  ctx._rng = rng;
  envelope(ctx, {
    southBands: 4, northBands: 4,
    northOpenings: [{ from: -1.55, to: 1.55, top: 2.75, door: false }],
    northFacadeOpenings: [{ from: -1.55, to: 1.55, bottom: 0, top: 2.75 }],
  });
  corridorCeiling(ctx, rng, { lights: 5 });
  dressCorridor(ctx, rng, { blocked: [{ from: -2, to: 2 }] });

  const zN = oz + Z_FACADE_OUT;
  // passage side walls inside the band
  for (const sx of [-1, 1]) {
    ctx.bx('wall', 0.22, H, Z_FACADE_IN - Z_BAND_IN, ox + sx * 1.66, oy + H / 2,
      oz + (Z_BAND_IN + Z_FACADE_IN) / 2, { solid: true });
    ctx.bx('wood', 0.03, 0.9, Z_FACADE_IN - Z_BAND_IN, ox + sx * 1.54, oy + 0.45,
      oz + (Z_BAND_IN + Z_FACADE_IN) / 2);
  }
  // lookout balcony cantilevered into the northern sky
  const depth = 2.8;
  ctx.bx('floor', 3.6, 0.26, depth, ox, oy - 0.13, zN + depth / 2, { walk: true });
  ctx.bx('wall', 3.6, 0.35, 0.24, ox, oy + 0.175, zN - 0.1);
  railing(ctx, { x0: ox - 1.78, z0: zN + depth - 0.06, x1: ox + 1.78, z1: zN + depth - 0.06, y: oy, h: 1.05 });
  railing(ctx, { x0: ox - 1.78, z0: zN + 0.1, x1: ox - 1.78, z1: zN + depth - 0.06, y: oy, h: 1.05 });
  railing(ctx, { x0: ox + 1.78, z0: zN + 0.1, x1: ox + 1.78, z1: zN + depth - 0.06, y: oy, h: 1.05 });
  // a bench and a lamp on the lookout
  ctx.bx('wood', 1.6, 0.12, 0.5, ox - 0.7, oy + 0.66, zN + 1.7, { solid: true });
  ctx.bx('metal', 1.5, 0.5, 0.08, ox - 0.7, oy + 0.35, zN + 1.7);
  ctx.bx('metal', 0.08, 0.66, 0.4, ox - 1.45, oy + 0.33, zN + 1.7);
  ctx.bx('metal', 0.08, 0.66, 0.4, ox + 0.05, oy + 0.33, zN + 1.7);
  tubeLight(ctx, { x: ox + 0.9, y: oy + 2.6, z: zN + 2.0, len: 1.0, yaw: Math.PI / 2, drop: 0.9 });
  return ctx;
}

/** endless roof boardwalk: open sky on both sides */
export function roof(ctx, rng) {
  const { ox, oz, oy } = ctx; // oy = 21
  const zS = oz + Z_SOUTH_OUT, zN = oz + Z_FACADE_OUT;
  const depth = zN - zS, zC = (zS + zN) / 2;
  ctx.bx('floor2', CFG.chunk, 0.35, depth, ox, oy - 0.175, zC, { walk: true });
  // parapets along the long edges
  for (const z of [zS + 0.16, zN - 0.16]) {
    ctx.bx('wall', CFG.chunk, 1.1, 0.3, ox, oy + 0.55, z, { solid: true });
    ctx.bx('paint', CFG.chunk, 0.1, 0.42, ox, oy + 1.18, z);
  }
  // roof threshold/paving joints every 6m
  for (let i = 0; i < 4; i++) {
    const x = ox - HALF_CHUNK + 3 + i * 6;
    ctx.bx('dark2', 0.05, 0.012, depth - 0.8, x, oy + 0.008, zC);
    ctx.bx('paint', 0.55, 0.09, depth - 0.7, x + 2.9, oy + 0.01, zC);
  }
  // some rooftop clutter
  const type = Math.floor(rng() * 3);
  if (type === 0) {
    // water tank on a steel frame
    const tx = ox + range(rng, -6, 6), tz = oz + range(rng, 4, 9);
    ctx.cyl('metal', 1.15, 2.1, tx, oy + 2.3, tz, { seg: 12 });
    ctx.cyl('metal', 1.2, 0.12, tx, oy + 1.3, tz, { seg: 12 });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      ctx.cyl('metal', 0.09, 1.3, tx + sx * 0.85, oy + 0.65, tz + sz * 0.85, { seg: 6 });
    }
    ctx.cylBetween('metal', 0.05, [tx - 0.9, oy + 1.2, tz - 0.9], [tx + 0.9, oy + 1.2, tz + 0.9], { seg: 6 });
    ctx.cylBetween('metal', 0.05, [tx + 0.9, oy + 1.2, tz - 0.9], [tx - 0.9, oy + 1.2, tz + 0.9], { seg: 6 });
    ctx.cyl('metal', 0.06, 2.2, tx + 1.2, oy + 1.1, tz, { seg: 6 });
  } else if (type === 1) {
    // skylight box
    const tx = ox + range(rng, -5, 5), tz = oz + range(rng, 4, 8);
    ctx.bx('wall', 3.4, 1.0, 2.2, tx, oy + 0.5, tz, { solid: true });
    ctx.bx('metal', 3.7, 0.12, 2.5, tx, oy + 1.05, tz);
    ctx.bx('windowSoft', 3.1, 0.04, 1.9, tx, oy + 1.12, tz, { color: [1.1, 1.1, 1.1] });
  } else {
    // antenna mast + vents
    const tx = ox + range(rng, -4, 4), tz = oz + range(rng, 5, 9);
    ctx.cyl('metal', 0.09, 7.0, tx, oy + 3.5, tz, { seg: 6 });
    for (let i = 0; i < 3; i++) {
      ctx.cylBetween('metal', 0.035, [tx - 0.8, oy + 3.2 + i * 1.3, tz], [tx + 0.8, oy + 3.2 + i * 1.3, tz], { seg: 4 });
    }
    ctx.bx('metal', 1.1, 0.55, 0.8, ox + range(rng, -7, 7), oy + 0.3, oz + range(rng, 3, 8));
    ctx.bx('dark2', 0.9, 0.1, 0.6, ox + range(rng, -7, 7), oy + 0.6, oz + range(rng, 3, 8));
  }
  // a couple of puddles mirroring the sky
  for (let i = 0; i < 2; i++) {
    const px = ox + range(rng, -8, 8), pz = oz + range(rng, 2.5, 10.5);
    const w = range(rng, 1.2, 3.2), d = range(rng, 0.8, 2.0);
    ctx.bx('water', w, 0.015, d, px, oy + 0.012, pz);
  }
  return ctx;
}

/** open light well through the slab, corridor flies across as a bridge */
export function atrium(ctx, rng) {
  const { ox, oz, oy } = ctx;
  ctx._rng = rng;
  // bridge floor (only the corridor strip)
  ctx.bx('floor', CFG.chunk, CFG.slab, 2 * HALF + 0.5, ox, oy - CFG.slab / 2, oz, { walk: true });
  ctx.bx('floor', 0.6, 0.02, 2 * HALF + 0.5, ox, oy + 0.01, oz);
  // railings
  railing(ctx, { x0: ox - HALF_CHUNK, z0: oz - HALF - 0.07, x1: ox + HALF_CHUNK, z1: oz - HALF - 0.07, y: oy, h: 1.06 });
  railing(ctx, { x0: ox - HALF_CHUNK, z0: oz + HALF + 0.07, x1: ox + HALF_CHUNK, z1: oz + HALF + 0.07, y: oy, h: 1.06 });
  // vertical fins along the neighbouring side walls
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const z = oz + 4 + i * 3.4;
      ctx.bx('wall', 0.18, H, 0.5, ox + sx * (HALF_CHUNK - 0.06), oy + H / 2, z);
    }
  }
  // hanging pendant lamps above the void
  for (let i = 0; i < 2; i++) {
    const x = ox + (i === 0 ? -5 : 5);
    ctx.cyl('metal', 0.035, 4.0, x, oy + 5.4, oz, { seg: 5 });
    ctx.bx('metal', 0.5, 0.18, 0.5, x, oy + 3.35, oz);
    ctx.bx('lamp', 0.4, 0.06, 0.4, x, oy + 3.25, oz, { color: [1.2, 1.15, 1.0] });
    ctx.fixture({ x, y: oy + 3.2, z: oz, len: 0.5, kind: 'panel' });
  }
  return ctx;
}

/**
 * Compatibility helpers for the older room-builder API.
 * (world-core may keep using these while the shell work settles.)
 */
export function southWindows(ctx, rng, o = {}) {
  ctx._rng = rng;
  const { ox, oz, oy } = ctx;
  const openings = facadeWindows(ctx, {
    fixed: oz + Z_SOUTH_C, from: ox - HALF_CHUNK, to: ox + HALF_CHUNK,
    y0: oy, normal: 1, bands: o.bands || 5, rows: 2, bright: o.bright ?? 1,
  });
  return { bands: openings, fixed: oz + Z_SOUTH_C, sill: 0.92, top: 3.08 };
}

export function northWall(ctx, rng, o = {}) {
  ctx._rng = rng;
  const { ox, oz, oy } = ctx;
  const fixed = oz + Z_NORTH_C;
  const openings = (o.openings || []).map((e) => ({
    from: ox + (e.from ?? 0), to: ox + (e.to ?? 0),
    bottom: oy + (e.bottom ?? 0), top: oy + (e.top ?? CFG.doorH),
    door: e.door, open: e.open,
  }));
  wallRun(ctx, {
    axis: 'x', fixed, from: ox - HALF_CHUNK, to: ox + HALF_CHUNK, y0: oy, y1: oy + H,
    thickness: T, mat: o.mat || 'wall',
    openings: openings.map((e) => ({ from: e.from, to: e.to, bottom: e.bottom, top: e.top })),
  });
  for (const e of openings) {
    if (e.door) {
      doorFrame(ctx, {
        axis: 'x', fixed, u: (e.from + e.to) / 2, width: e.to - e.from,
        height: e.top - oy, y0: oy, open: e.open ?? 0,
      });
    }
  }
  return { fixed, openings };
}

export function skirtingAndWainscot(ctx, o = {}) {
  const { ox, oz, oy } = ctx;
  const zS = oz + Z_SOUTH_IN;
  const zN = oz + HALF;
  if (o.south !== false) {
    ctx.bx('wood', CFG.chunk, 0.9, 0.035, ox, oy + 0.45, zS + 0.02);
    ctx.bx('dark2', CFG.chunk, 0.1, 0.04, ox, oy + 0.05, zS + 0.025);
  }
  if (o.north !== false) {
    ctx.bx('wood', CFG.chunk, 0.9, 0.035, ox, oy + 0.45, zN - 0.02);
    ctx.bx('dark2', CFG.chunk, 0.1, 0.04, ox, oy + 0.05, zN - 0.025);
  }
  return ctx;
}

/** exterior sun-shading fins on the south facade: stripes the low sun */
export function facadeFins(ctx, o = {}) {
  const { ox, oz, oy } = ctx;
  const X0 = ox - HALF_CHUNK, X1 = ox + HALF_CHUNK;
  const z = oz + Z_SOUTH_OUT - 0.3;
  const spacing = o.spacing || 0.95;
  const n = Math.floor((X1 - X0 - 0.6) / spacing);
  const y0 = oy + (o.y0 ?? 0.0);
  const h = o.h ?? 3.5;
  for (let i = 0; i <= n; i++) {
    const x = X0 + 0.3 + i * spacing;
    ctx.bx('wall2', 0.11, h, 0.62, x, y0 + h / 2, z);
    ctx.bx('paint', 0.16, 0.09, 0.66, x, y0 + h - 0.02, z);
  }
  // horizontal cap rail / sunshade band above the glass
  ctx.bx('wall2', CFG.chunk, 0.16, 0.55, ox, oy + 3.45, oz + Z_SOUTH_OUT - 0.4);
  ctx.bx('paint', CFG.chunk, 0.08, 0.62, ox, oy + 3.62, oz + Z_SOUTH_OUT - 0.38);
  return ctx;
}
export function corridorDetails(ctx, rng, o = {}) {
  const { ox, oz, oy } = ctx;
  const zS = oz + Z_SOUTH_IN;
  const zN = oz + HALF;
  // pilasters on the window piers (strong shadow rhythm in low sun)
  const n = o.bands || 5;
  const margin = 0.45, pier = 0.8;
  const bandW = (CFG.chunk - margin * 2 - pier * (n - 1)) / n;
  for (let i = 0; i < n - 1; i++) {
    const x = ox - HALF_CHUNK + margin + (i + 1) * bandW + i * pier + pier / 2;
    ctx.bx('wall2', 0.42, H, 0.22, x, oy + H / 2, zS + 0.11, { solid: true }); // A3：壁柱挡人
    ctx.bx('paint', 0.34, 0.1, 0.26, x, oy + 0.05, zS + 0.13);
    ctx.bx('paint', 0.34, 0.08, 0.26, x, oy + H - 0.04, zS + 0.13);
  }
  // floor expansion joints (subtle scale reference)
  for (let i = 0; i < 3; i++) {
    const x = ox - HALF_CHUNK + 4 + i * 8;
    ctx.bx('dark2', 0.04, 0.008, 3.1 + 0.04, x, oy + 0.004, oz);
  }
  // wall-mounted rail / cable conduit along the north wall
  const zc = zN - 0.09;
  ctx.cylBetween('metal', 0.035, [ox - HALF_CHUNK + 0.8, oy + H - 0.26, zc], [ox + HALF_CHUNK - 0.8, oy + H - 0.26, zc], { seg: 6 });
  // a couple of doors with recessed frames on the north wall
  const doorX = [ox - 7.2, ox + 7.2];
  for (const dx of doorX) {
    if (chance(rng, 0.45)) continue;
    ctx.bx('paint', 1.46, 2.18, 0.05, dx, oy + 1.09, zN - 0.02, { solid: true });
    ctx.bx('metal', 1.56, 2.3, 0.04, dx, oy + 1.15, zN - 0.045);
    ctx.bx('metal', 1.36, 1.3, 0.02, dx, oy + 1.05, zN + 0.005);
    ctx.cyl('metal', 0.024, 0.14, dx + 0.54, oy + 1.02, zN - 0.08, { axis: 'z', seg: 6 });
    // small blank sign above the door (no text)
    ctx.bx('paint', 0.62, 0.2, 0.04, dx, oy + 2.62, zN - 0.03);
    ctx.bx('dark2', 0.5, 0.12, 0.02, dx, oy + 2.62, zN - 0.055);
  }
  // a long wooden bench near the window side
  if (chance(rng, 0.35)) {
    const bx = ox + range(rng, -8, 0);
    const bz = oz - HALF + 0.7;
    ctx.bx('wood', 1.5, 0.1, 0.42, bx, oy + 0.46, bz, { solid: true });
    for (const sx of [-0.62, 0.62]) {
      ctx.cyl('metal', 0.035, 0.44, bx + sx, oy + 0.22, bz, { seg: 6 });
      ctx.cyl('metal', 0.035, 0.44, bx + sx, oy + 0.22, bz + 0.3, { seg: 6 });
    }
  }
  // potted plant
  if (chance(rng, 0.4)) {
    const px = ox + range(rng, -9, 9);
    kitPlant(ctx, { x: px, y: oy, z: oz + HALF - 0.55, scale: range(rng, 0.8, 1.1), rng });
  }
  // low radiator under a window
  if (chance(rng, 0.45)) {
    const rx = ox + range(rng, -8, 8);
    ctx.bx('metal', 1.2, 0.42, 0.12, rx, oy + 0.55, zS + 0.1, { solid: true });
    for (let i = 0; i < 7; i++) ctx.bx('metal', 0.05, 0.36, 0.16, rx - 0.5 + i * 0.16, oy + 0.55, zS + 0.14);
  }
  return ctx;
}

// wall clock etc live in kit; alias to keep the detail code readable
const kitPlant = plant;

export const builders = {
  window: windowHall,
  sealed: sealedHall,
  avenue,
  roof,
  atrium,
};
