// Special zones — world-special.
//   atrium / roof / roof_atrium / roof_avenue / roof_stair
//   avenue / grand / pool / glitch
//
// Layout (endless building slab, cz = 0 only):
//   south glass facade   z = oz-1.69  (inner face oz-1.55)  -> open sky south
//   corridor             z = oz +-1.55
//   corridor north wall  z = oz+1.69
//   room band            z = oz+1.83 .. oz+11.62
//   north glass facade   z = oz+11.76 (outer face oz+11.9)  -> open sky north
//   roof (f=5)           y = 21, boardwalk over the footprint only
import * as THREE from 'three';
import { CFG } from '../config.js';
import { turned, softPanel, placeProfile } from './profiles.js';
import { chair as schoolChair } from './props.js';
import { envelope, corridorCeiling, dressCorridor } from './corridor.js';
import {
  wallRun, windowBank, slatCeiling, tubeLight, ledPanel, doorFrame, railing,
  skylight, vent, pipeRun, cable, plaque, clock, fireCabinet, bin, plant, foliage,
  chance, range,
} from './kit.js';

const CH = CFG.chunk;            // 24
const HALF_CHUNK = CH / 2;       // 12
const SLAB = CFG.slab;           // 0.3
const STOREY = CFG.storey;       // 4.2
const FLOOR_H = CFG.floorH;      // 4.2
const CHH = CFG.corrH;           // 3.35
const HALF = CFG.corrHalf;       // 1.55
const T = CFG.wall;              // 0.28
const ROOF_Y = CFG.roofF * FLOOR_H;  // 21

const BS = CFG.buildS;           // -1.83
const BN = CFG.buildN;           // 11.9
const DEPTH = BN - BS;           // 13.73
const BAND_MID = (BS + BN) / 2;  // 5.035
const ZS_C = CFG.southWallCenter;    // -1.69
const ZN_C = CFG.northRoomWallCenter; // +1.69
const ZF_C = CFG.northFacadeCenter;   // 11.76
const ZF_IN = 11.62;

// ===========================================================================
//  helpers
// ===========================================================================
const b = (ctx, mat, w, h, d, x, y, z, o) => ctx.bx(mat, w, h, d, x, y, z, o);
const bB = (ctx, mat, w, h, d, x, yb, z, o) => ctx.bxBottom(mat, w, h, d, x, yb, z, o);

/** emissive box (per-chunk lamp material, brightness via vertex colour) */
function glow(ctx, w, h, d, x, y, z, k = 1, o = {}) {
  return ctx.bx('lamp', w, h, d, x, y, z, { ...o, color: [k, k, k] });
}
/** soft emissive (skylights / light lattice) */
function softGlow(ctx, w, h, d, x, y, z, k = 1.2, o = {}) {
  return ctx.bx('windowSoft', w, h, d, x, y, z, { ...o, color: [k, k, k] });
}

/** chunky railing (square posts + top/mid rail) with one solid collider */
function chunkyRail(ctx, o) {
  const { x0, z0, x1, z1, y, h = 1.06, mat = 'metal', solid = true, postEvery = 2.4 } = o;
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 0.15) return ctx;
  const alongX = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
  const n = Math.max(1, Math.round(len / postEvery));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = x0+(x1-x0)*t, z = z0+(z1-z0)*t;
    ctx.bx(mat,.064,h,.064,x,y+h/2,z);
    ctx.bx('paint',.123,.025,.123,x,y+.0125,z);
  }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  ctx.cylBetween(mat,.043,[x0,y+h+.03,z0],[x1,y+h+.03,z1],{seg:16});
  ctx.bx(mat, alongX ? len : 0.055, 0.055, alongX ? 0.055 : len, cx, y + h * 0.52, cz);
  if (solid) ctx.collider(cx, y + h / 2, cz, alongX ? len : 0.14, h, alongX ? 0.14 : len, 0, true, false);
  return ctx;
}

/** solid white parapet / balustrade along a straight run (+ coping) */
function balustrade(ctx, o) {
  const { x0, z0, x1, z1, y, h = 1.05, thick = 0.17, mat = 'paint', solid = true } = o;
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 0.15) return ctx;
  const alongX = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  ctx.bx(mat, alongX ? len : thick, h, alongX ? thick : len, cx, y + h / 2, cz);
  ctx.bx('wall2', alongX ? len + 0.06 : thick + 0.13, 0.07, alongX ? thick + 0.13 : len + 0.06,
    cx, y + h + 0.035, cz);
  if (solid) ctx.collider(cx, y + h / 2, cz, alongX ? len : thick + 0.1, h, alongX ? thick + 0.1 : len, 0, true, false);
  return ctx;
}

function bench(ctx, o) {
  const { x, y, z, len = 2.6, alongX = true, solid = true, mat = 'paint' } = o;
  const w = alongX ? len : 0.52;
  const d = alongX ? 0.52 : len;
  const slat = softPanel(len,.074,.25,.024,.008);
  for (const s of [-1,1]) {
    placeProfile(ctx,mat,slat,x+(alongX?0:s*.133),y+.48,z+(alongX?s*.133:0),
      { yaw: alongX ? 0 : Math.PI/2 });
  }
  for (const s of [-1, 1]) {
    const lx = alongX ? x + s * (len / 2 - 0.28) : x;
    const lz = alongX ? z : z + s * (len / 2 - 0.28);
    ctx.bx('dark2', 0.1, 0.44, 0.1, lx, y + 0.22, lz);
  }
  if (solid) ctx.collider(x, y + 0.5, z, w, 1.0, d, 0, true, false);
  return ctx;
}

function chair(ctx, o) {
  const { x, y, z, yaw = 0, solid = false } = o;
  schoolChair(ctx,{ x,y,z,yaw,solid:false });
  if (solid) ctx.collider(x, y + 0.5, z, 0.6, 1.0, 0.6, 0, true, false);
  return ctx;
}

function table(ctx, o) {
  const { x, y, z, w = 1.5, d = 0.85, h = 0.74 } = o;
  placeProfile(ctx,'paint',softPanel(w,.07,d,.032,.007),x,y+h,z);
  for (const ax of [-1, 1]) for (const az of [-1, 1]) {
    ctx.bx('dark2', 0.07, h - 0.07, 0.07, x + ax * (w / 2 - 0.12), y + (h - 0.07) / 2, z + az * (d / 2 - 0.11));
  }
  ctx.collider(x, y + 0.45, z, w, 0.95, d, 0, true, false);
  return ctx;
}

function planter(ctx, o) {
  const { x, y, z, w = 1.5, d = 1.5, h = 0.62 } = o;
  ctx.bx('wall2', w, h, d, x, y + h / 2, z, { solid: true });
  ctx.bx('dark2', w - 0.14, 0.05, d - 0.14, x, y + h + 0.01, z);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    foliage(ctx,x+Math.cos(a)*w*.22,y+h+.035,z+Math.sin(a)*d*.22,.73,i*.22);
  }
  return ctx;
}

/** pendant tube hanging from a bracket attached to a slab edge */
function pendant(ctx, o) {
  const { x, z, yTop, drop = 2.0, len = 1.2, side = 1, k = 1.0, arm = 0.86 } = o;
  ctx.bx('metal', 0.16, 0.16, arm, x, yTop, z + side * (arm / 2));
  const bz = z + side * (arm - 0.1);
  ctx.cyl('dark2', 0.013, drop, x, yTop - drop / 2, bz, { seg: 5 });
  const ly = yTop - drop - 0.05;
  ctx.bx('metal', len + 0.16, 0.1, 0.24, x, ly + 0.1, bz);
  glow(ctx, len, 0.05, 0.11, x, ly + 0.02, bz, k);
  ctx.bx('metal', 0.07, 0.09, 0.13, x - len / 2 - 0.06, ly + 0.02, bz);
  ctx.bx('metal', 0.07, 0.09, 0.13, x + len / 2 + 0.06, ly + 0.02, bz);
  ctx.fixture({ x, y: ly, z: bz, len, kind: 'tube', yaw: 0 });
  return ctx;
}

/** a giant facade window wall (grand hall / atrium neighbours) */
function grandFacade(ctx, o) {
  const { ox, oz, oy } = ctx;
  const { fixed, normal, bands = 5, sill = 0.36, top = 3.2, bright = 1.1 } = o;
  const X0 = ox - HALF_CHUNK, X1 = ox + HALF_CHUNK;
  const margin = 0.5, pier = 0.72;
  const bandW = (X1 - X0 - margin * 2 - pier * (bands - 1)) / bands;
  const openings = [];
  for (let i = 0; i < bands; i++) {
    const a = X0 + margin + i * (bandW + pier);
    openings.push({ from: a, to: a + bandW, bottom: oy + sill, top: oy + top });
  }
  wallRun(ctx, {
    axis: 'x', fixed, from: X0, to: X1, y0: oy, y1: oy + STOREY,
    thickness: T, mat: 'wall', openings,
  });
  for (const op of openings) {
    windowBank(ctx, {
      axis: 'x', fixed: fixed + 0.015 * normal, from: op.from + 0.03, to: op.to - 0.03,
      bottom: op.bottom, top: op.top, normal,
      cols: Math.max(2, Math.round((op.to - op.from) / 2.05)), rows: 3,
      bright, depth: T, frameW: 0.085, sill: false,
    });
  }
  return ctx;
}

// ===========================================================================
//  ATRIUM — vertical slot through the slab, corridor flies across as a bridge
// ===========================================================================
const GRID_Y = ROOF_Y - 0.55;

/** bridge deck + ceiling + railings + portal frames */
function atriumBridge(ctx) {
  const { ox, oz, oy } = ctx;
  const xs = ox - HALF_CHUNK, xe = ox + HALF_CHUNK;
  // deck (top at oy) spans the corridor cross-section incl. wall thickness
  b(ctx, 'floor', CH, SLAB, 3.66, ox, oy - SLAB / 2, oz, { walk: true });
  for (const sz of [-1, 1]) {
    b(ctx, 'wall2', CH, 0.46, 0.18, ox, oy - 0.53, oz + sz * 1.74);
    b(ctx, 'dark2', CH, 0.02, 0.05, ox, oy + 0.011, oz + sz * 1.62);
  }
  // ceiling slab 3.35 .. 3.9 (meets the next floor's slab underside)
  b(ctx, 'ceiling', CH, 0.55, 3.66, ox, oy + CHH + 0.275, oz);
  for (let i = 0; i < 5; i++) {
    b(ctx, 'wall2', 0.28, 0.2, 3.42, xs + (i + 0.5) * (CH / 5), oy + CHH - 0.1, oz);
  }
  for (const dx of [-7.2, 0, 7.2]) {
    ledPanel(ctx, { x: ox + dx, y: oy + CHH, z: oz, w: 1.9, d: 0.7, b: 1.05 });
  }
  // railings on both sides: south guards the open air, north the slot
  for (const sz of [-1, 1]) {
    b(ctx, 'wall2', CH, 0.13, 0.24, ox, oy + 0.065, oz + sz * 1.68);
    chunkyRail(ctx, {
      x0: xs + 0.05, z0: oz + sz * 1.68, x1: xe - 0.05, z1: oz + sz * 1.68,
      y: oy + 0.13, h: 1.02, postEvery: 2.5,
    });
  }
  // portal frames at both chunk ends
  for (const sx of [-1, 1]) {
    const px = ox + sx * (HALF_CHUNK - 0.28);
    for (const sz of [-1, 1]) {
      b(ctx, 'paint', 0.3, 3.55, 0.44, px, oy + 1.775, oz + sz * 2.03, { solid: true });
    }
    b(ctx, 'paint', 0.3, 0.42, 4.5, px, oy + CHH + 0.21, oz, { solid: true });
    b(ctx, 'paint', 0.4, 0.16, 4.7, px - sx * 0.02, oy + CHH + 0.5, oz);
    b(ctx, 'metal', 0.5, 0.02, 3.62, px, oy + 0.012, oz);
  }
  // pendant lamps hanging into the slot (north side)
  pendant(ctx, { x: ox - 5.6, z: oz + 1.8, yTop: oy + CHH + 0.1, drop: 2.05, len: 1.2, side: 1, k: 1.0, arm: 0.9 });
  pendant(ctx, { x: ox + 5.4, z: oz + 1.8, yTop: oy + CHH + 0.1, drop: 2.05, len: 1.2, side: 1, k: 1.0, arm: 0.9 });
  // small service duct under the bridge
  b(ctx, 'dark2', 6.0, 0.18, 0.16, ox - 2.0, oy - 0.86, oz + 1.66);
}

/** the slot's tall side walls (chunk x edges) + their monumental detailing */
function atriumSlotWalls(ctx) {
  const { ox, oz, oy } = ctx;
  for (const sx of [-1, 1]) {
    const xc = ox + sx * (HALF_CHUNK - 0.14);  // 11.86 -> spans 11.72..12.00
    // seal wall: proud of the facade line at the south end so it reads as a
    // monumental buttress, corridor hole in the middle
    wallRun(ctx, {
      axis: 'z', fixed: xc, from: oz + BS - 0.3, to: oz + BN,
      y0: oy - 0.32, y1: oy + STOREY, thickness: T, mat: 'wall',
      openings: [{ from: oz - 1.83, to: oz + 1.83, bottom: oy, top: oy + CHH }],
    });
    const xIn = xc - sx * (T / 2);  // inner face 11.72
    const z0 = oz + 2.05, z1 = oz + ZF_IN - 0.1;
    const zc = (z0 + z1) / 2, zl = z1 - z0;
    // deep balcony ledge at the floor line (no access, but it reads as one)
    b(ctx, 'wall2', 1.05, 0.4, zl, xIn - sx * 0.525, oy + 0.36, zc);
    b(ctx, 'paint', 1.14, 0.07, zl + 0.24, xIn - sx * 0.57, oy + 0.575, zc);
    b(ctx, 'dark2', 0.06, 0.1, zl + 0.1, xIn - sx * 0.04, oy + 0.11, zc);
    // slim balustrade on the ledge
    for (let i = 0; i <= 8; i++) {
      const z = z0 + 0.2 + (i / 8) * (zl - 0.4);
      b(ctx, 'metal', 0.045, 0.9, 0.045, xIn - sx * 0.92, oy + 1.02, z);
    }
    b(ctx, 'metal', 0.06, 0.06, zl - 0.3, xIn - sx * 0.92, oy + 1.49, zc);
    b(ctx, 'metal', 0.05, 0.05, zl - 0.3, xIn - sx * 0.92, oy + 1.18, zc);
    // darker recessed panels between the fins
    for (let i = 0; i < 4; i++) {
      const z = z0 + (i + 0.5) * (zl / 4);
      b(ctx, 'dark2', 0.06, 1.85, 1.66, xIn - sx * 0.03, oy + 2.0, z);
      b(ctx, 'wall2', 0.05, 2.0, 1.84, xIn - sx * 0.065, oy + 2.0, z);
      b(ctx, 'dark2', 0.07, 1.72, 1.5, xIn - sx * 0.06, oy + 2.0, z);
    }
    // long vertical fins / pilasters
    for (let i = 0; i <= 4; i++) {
      const z = z0 + i * (zl / 4);
      b(ctx, 'wall2', 0.62, STOREY, 0.34, xIn - sx * 0.31, oy + STOREY / 2, z);
      b(ctx, 'paint', 0.74, 0.16, 0.42, xIn - sx * 0.37, oy + STOREY - 0.08, z);
    }
    // cornice under the ceiling line
    b(ctx, 'wall2', 0.36, 0.2, zl + 0.2, xIn - sx * 0.18, oy + CHH - 0.1, zc);
    // glowing light coves: a ring of light at every floor line up the shaft
    glow(ctx, 0.09, 0.06, zl - 0.4, xIn - sx * 0.6, oy + 0.18, zc, 0.9);
    glow(ctx, 0.08, 0.05, zl, xIn - sx * 0.16, oy + CHH - 0.205, zc, 0.55);
  }
}

/** giant soft light lattice high in the slot (drawn once per column) */
function atriumLightGrid(ctx) {
  const { ox, oz } = ctx;
  const y = GRID_Y;
  const x0 = ox - 11.1, x1 = ox + 11.1;
  const z0 = oz + 2.0, z1 = oz + ZF_IN - 0.15;
  const zc = (z0 + z1) / 2, zd = z1 - z0;
  // frame
  b(ctx, 'paint', 22.2, 0.34, 0.24, ox, y, z0);
  b(ctx, 'paint', 22.2, 0.34, 0.24, ox, y, z1);
  b(ctx, 'paint', 0.24, 0.34, zd, x0, y, zc);
  b(ctx, 'paint', 0.24, 0.34, zd, x1, y, zc);
  // glowing lattice
  for (let i = 1; i < 5; i++) softGlow(ctx, 22.2, 0.13, 0.13, ox, y - 0.03, z0 + (zd * i) / 5, 1.3);
  for (let i = 1; i < 9; i++) softGlow(ctx, 0.13, 0.13, zd, x0 + (22.2 * i) / 9, y - 0.03, zc, 1.3);
  // faint canopy fill under the lattice
  softGlow(ctx, 21.6, 0.03, zd - 0.3, ox, y - 0.18, zc, 0.34);
  // giant suspended light cluster hanging in the middle of the slot
  const chx = ox, chz = oz + 6.9;
  ctx.cyl('dark2', 0.022, 6.9, chx, y - 3.6, chz, { seg: 5 });
  for (let i = 0; i < 3; i++) {
    const yy = y - 2.2 - i * 2.2;
    const len = 6.4 - i * 1.5;
    ctx.bx('metal', len + 0.2, 0.1, 0.32, chx, yy + 0.1, chz);
    glow(ctx, len, 0.06, 0.14, chx, yy + 0.02, chz, 1.0);
    ctx.bx('metal', 0.14, 0.12, len * 0.55, chx, yy + 0.04, chz);
    ctx.fixture({ x: chx, y: yy, z: chz, len, kind: 'tube', yaw: 0 });
  }
  // area-light metadata: the lattice doubles as the slot's skylight
  for (const zz of [oz + 4.0, oz + 9.0]) {
    ctx.window({
      axis: 'x', pos: new THREE.Vector3(ox, 13.0, zz),
      normal: new THREE.Vector3(0, -1, 0), width: 20, height: 8.0, brightness: 1.0,
    });
  }
  ctx.fixture({ x: ox, y: y - 0.6, z: zc, len: 8, kind: 'panel' });
}

function atrium(ctx, rng) {
  atriumBridge(ctx);
  atriumSlotWalls(ctx);
  if (ctx.f === 2) atriumLightGrid(ctx);
  return ctx;
}

// ===========================================================================
//  ROOF — endless boardwalk over the footprint, open sky on both sides
// ===========================================================================
const ROOF_Z_C = 5.035;

/** boardwalk slab (optionally with a hole) + parapets */
function roofBoardwalk(ctx, o = {}) {
  const { ox, oz } = ctx;
  const hole = o.hole;
  const x0 = ox - HALF_CHUNK, x1 = ox + HALF_CHUNK;
  const z0 = oz + BS, z1 = oz + BN;
  const y = ROOF_Y - SLAB / 2;
  if (!hole) {
    b(ctx, 'floor', CH, SLAB, DEPTH, ox, y, oz + BAND_MID, { walk: true });
  } else {
    const hx0 = Math.max(x0, hole.x0), hx1 = Math.min(x1, hole.x1);
    const hz0 = Math.max(z0, hole.z0), hz1 = Math.min(z1, hole.z1);
    if (hx0 > x0) b(ctx, 'floor', hx0 - x0, SLAB, DEPTH, (x0 + hx0) / 2, y, oz + BAND_MID, { walk: true });
    if (x1 > hx1) b(ctx, 'floor', x1 - hx1, SLAB, DEPTH, (hx1 + x1) / 2, y, oz + BAND_MID, { walk: true });
    if (hz0 > z0) b(ctx, 'floor', hx1 - hx0, SLAB, hz0 - z0, (hx0 + hx1) / 2, y, (z0 + hz0) / 2, { walk: true });
    if (z1 > hz1) b(ctx, 'floor', hx1 - hx0, SLAB, z1 - hz1, (hx0 + hx1) / 2, y, (hz1 + z1) / 2, { walk: true });
  }
  // paving joints (raised 5 mm so they never z-fight)
  for (let i = -2; i <= 2; i++) {
    b(ctx, 'dark2', 0.035, 0.008, DEPTH - 0.5, ox + i * 4.7, ROOF_Y + 0.004, oz + BAND_MID);
  }
  b(ctx, 'dark2', CH, 0.008, 0.035, ox, ROOF_Y + 0.004, oz + 5.0);
  // drains
  for (const p of [[-7.5, 1.2], [7.5, 9.0]]) {
    b(ctx, 'dark', 0.42, 0.02, 0.42, ox + p[0], ROOF_Y + 0.02, oz + p[1]);
  }
  // parapets on the two long edges
  for (const sz of [-1, 1]) {
    const z = sz < 0 ? oz + BS + 0.17 : oz + BN - 0.17;
    b(ctx, 'wall', CH, 1.08, 0.32, ox, ROOF_Y + 0.54, z, { solid: true });
    b(ctx, 'paint', CH + 0.02, 0.1, 0.46, ox, ROOF_Y + 1.13, z);
    for (const px of [-8.2, -2.7, 2.7, 8.2]) {
      b(ctx, 'wall2', 0.56, 1.34, 0.46, ox + px, ROOF_Y + 0.67, z, { solid: true });
      b(ctx, 'paint', 0.68, 0.1, 0.58, ox + px, ROOF_Y + 1.39, z);
    }
  }
}

function roofPuddle(ctx, x, z, w, d) {
  b(ctx, 'water', w, 0.02, d, x, ROOF_Y + 0.013, z);
}

// Spun hemispherical shoulders, shallow strengthening beads and inspection hatch.
const tankShell = turned([[0,.16],[1.22,.16],[1.39,.22],[1.49,.34],[1.5,.46],
  [1.5,.80],[1.518,.82],[1.518,.85],[1.5,.87],[1.5,1.59],[1.518,1.61],[1.518,1.64],
  [1.5,1.66],[1.5,2.02],[1.48,2.14],[1.38,2.23],[1.10,2.32],[.6,2.39],[.4,2.40],[0,2.40]],48);
function roofWaterTank(ctx, x, z) {
  const y = ROOF_Y, legH = 2.5, W = 3.2;
  for (const ax of [-1, 1]) for (const az of [-1, 1]) {
    b(ctx, 'metal', 0.2, legH, 0.2, x + ax * (W / 2 - 0.2), y + legH / 2, z + az * (W / 2 - 0.2), { solid: true });
  }
  for (const i of [-1, 1]) {
    b(ctx, 'metal', W, 0.16, 0.16, x, y + legH, z + i * (W / 2 - 0.2));
    b(ctx, 'metal', 0.16, 0.16, W, x + i * (W / 2 - 0.2), y + legH, z);
  }
  b(ctx, 'metal', W + 0.5, 0.14, W + 0.5, x, y + legH + 0.1, z);
  placeProfile(ctx,'paint',tankShell,x,y+legH,z);
  ctx.cyl('metal',.45,.065,x,y+legH+2.427,z,{seg:32});
  ctx.cyl('paint',.40,.060,x,y+legH+2.48,z,{seg:32});
  ctx.collider(x, y + legH + 1.2, z, 3.0, 2.3, 3.0, 0, true, false);
  for (const s of [-1, 1]) ctx.cyl('metal', 0.035, legH + 1.5, x + 1.58, y + (legH + 1.5) / 2, z + s * 0.28, { seg: 6 });
  for (let i = 0; i < 8; i++) ctx.cyl('metal', 0.026, 0.56, x + 1.58, y + 0.3 + i * 0.42, z, { axis: 'z', seg: 5 });
}

function roofAntenna(ctx, x, z) {
  const y = ROOF_Y;
  b(ctx, 'wall2', 1.0, 0.42, 1.0, x, y + 0.21, z, { solid: true });
  ctx.cyl('metal', 0.085, 7.0, x, y + 3.5, z, { seg: 8 });
  for (let i = 0; i < 3; i++) {
    const yy = y + 2.6 + i * 1.7, w = 1.5 - i * 0.3;
    b(ctx, 'metal', w, 0.07, 0.07, x, yy, z);
    b(ctx, 'metal', 0.07, 0.07, w, x, yy, z);
    b(ctx, 'dark2', 0.12, 0.3, 0.12, x, yy + 0.18, z);
  }
  for (const a of [0.4, 2.5, 4.6]) {
    ctx.cylBetween('dark2', 0.012, [x, y + 6.6, z], [x + Math.cos(a) * 2.6, y + 0.1, z + Math.sin(a) * 2.6], { seg: 4 });
  }
}

const ventCowl = turned([[0,.93],[.78,.93],[.9,.95],[1.22,.98],
  [1.25,1.01],[1.23,1.055],[1.06,1.094],[.4,1.143],[0,1.15]],28);
function roofVentStack(ctx, x, z, h = 1.1, r = 0.3) {
  ctx.cyl('wall2',r*.86,h*.88,x,ROOF_Y+h*.44,z,{seg:24});
  ctx.cyl('metal',r*1.08,.06,x,ROOF_Y+.035,z,{seg:24});
  for (const a of [0,2.094,4.189]) {
    ctx.cyl('metal',r*.06,h*.12,x+r*.77*Math.cos(a),ROOF_Y+h*.90,z+r*.77*Math.sin(a),{seg:8});
  }
  placeProfile(ctx,'paint',ventCowl,x,ROOF_Y,z,{sx:r,sy:h,sz:r});
  ctx.collider(x,ROOF_Y+h/2,z,r*2,h,r*2,0,true,false);
}

function roofSkylightBox(ctx, x, z) {
  const y = ROOF_Y;
  b(ctx, 'wall2', 3.2, 0.52, 2.2, x, y + 0.26, z, { solid: true });
  b(ctx, 'metal', 3.4, 0.1, 2.4, x, y + 0.55, z);
  for (const i of [-1, 1]) b(ctx, 'metal', 3.0, 0.08, 0.1, x, y + 0.62, z + i * 1.0);
  for (const i of [-1, 0, 1]) b(ctx, 'metal', 0.08, 0.08, 2.0, x + i * 1.4, y + 0.62, z);
  softGlow(ctx, 2.9, 0.04, 1.9, x, y + 0.58, z, 0.8);
  ctx.fixture({ x, y: y + 0.6, z, len: 3, kind: 'panel', yaw: 0 });
}

function roofBillboard(ctx, x, z) {
  const y = ROOF_Y, W = 7.0, H = 5.0;
  for (const s of [-1, 1]) {
    b(ctx, 'metal', 0.34, H + 0.6, 0.34, x + s * (W / 2 - 0.4), y + (H + 0.6) / 2, z, { solid: true });
    b(ctx, 'wall2', 0.72, 0.3, 0.72, x + s * (W / 2 - 0.4), y + 0.15, z);
  }
  b(ctx, 'metal', W, 0.22, 0.34, x, y + H, z);
  b(ctx, 'metal', W, 0.22, 0.34, x, y + 0.7, z);
  b(ctx, 'paint', W - 0.5, H - 1.1, 0.12, x, y + H / 2 + 0.2, z);
  b(ctx, 'wall2', W - 1.3, H - 1.9, 0.06, x, y + H / 2 + 0.2, z + 0.1);
  for (const s of [-1, 1]) b(ctx, 'metal', 0.12, 1.2, 2.4, x + s * 2.0, y + H - 0.85, z - 1.2);
}

function roofPipes(ctx) {
  const { ox, oz } = ctx;
  const z = oz + BN - 0.95, y = ROOF_Y + 1.4;
  pipeRun(ctx, { from: [ox - 11.3, y, z], to: [ox + 11.3, y, z], r: 0.075, seg: 8, flangeEvery: 3.6 });
  for (let i = -2; i <= 2; i++) {
    const x = ox + i * 4.6;
    ctx.cyl('metal', 0.05, 1.4, x, ROOF_Y + 0.7, z, { seg: 6 });
    ctx.cyl('metal', 0.08, 0.12, x, y, z, { seg: 8 });
  }
}

function roofPlain(ctx, rng) {
  const { ox, oz } = ctx;
  roofBoardwalk(ctx);
  // structures stay off the walking lane along the corridor line and the
  // centre of the boardwalk
  const north = (dz) => oz + 4.0 + dz;     // room-band side
  // water tank
  if (chance(rng, 0.8)) roofWaterTank(ctx, ox + (chance(rng, 0.5) ? -6.8 : 6.8), north(range(rng, 1.5, 4.2)));
  // antenna
  if (chance(rng, 0.62)) roofAntenna(ctx, ox + (chance(rng, 0.5) ? -8.4 : 8.4), north(range(rng, -0.6, 1.4)));
  // vent stacks
  const nv = 2 + Math.floor(rng() * 3);
  for (let i = 0; i < nv; i++) {
    roofVentStack(ctx, ox + range(rng, -9.5, 9.5), north(range(rng, -2.0, 5.0)), range(rng, 0.8, 1.4), range(rng, 0.24, 0.4));
  }
  // skylight box
  if (chance(rng, 0.6)) roofSkylightBox(ctx, ox + range(rng, -6.5, 6.5), north(range(rng, 0.8, 3.4)));
  // blank billboard
  if (chance(rng, 0.55)) roofBillboard(ctx, ox + (chance(rng, 0.5) ? -4.6 : 4.6), oz + BN - 3.2);
  // parapet pipes
  if (chance(rng, 0.6)) roofPipes(ctx);
  // puddles
  for (let i = 0, n = 2 + Math.floor(rng() * 3); i < n; i++) {
    roofPuddle(ctx, ox + range(rng, -8.5, 8.5), oz + range(rng, -0.6, 10.2), range(rng, 1.4, 3.6), range(rng, 1.0, 2.6));
  }
  // loose furniture on the sky side
  if (chance(rng, 0.55)) {
    const fx = ox + (chance(rng, 0.5) ? -5.4 : 5.4);
    table(ctx, { x: fx, y: ROOF_Y, z: oz + 1.9, w: 1.6, d: 0.9 });
    chair(ctx, { x: fx - 1.25, y: ROOF_Y, z: oz + 1.9, yaw: Math.PI / 2 });
    chair(ctx, { x: fx + 1.25, y: ROOF_Y, z: oz + 1.9, yaw: -Math.PI / 2 });
  } else if (chance(rng, 0.6)) {
    bench(ctx, { x: ox + range(rng, -5, 5), y: ROOF_Y, z: oz + 0.9, len: 2.6, alongX: true });
  }
  // a couple of low planters against the north parapet
  if (chance(rng, 0.5)) planter(ctx, { x: ox + range(rng, -7, 7), y: ROOF_Y, z: oz + BN - 1.5, w: 1.4, d: 1.2, h: 0.55 });
  return ctx;
}

/** roof at atrium columns: only the bridge crosses the open slot */
function roofAtrium(ctx, rng) {
  const { ox, oz } = ctx;
  // bridge deck
  b(ctx, 'floor', CH, SLAB, 3.66, ox, ROOF_Y - SLAB / 2, oz, { walk: true });
  b(ctx, 'dark2', CH, 0.008, 0.05, ox, ROOF_Y + 0.005, oz + 1.6);
  // parapets on both sides of the bridge (south = open air, north = slot)
  for (const sz of [-1, 1]) {
    const z = oz + sz * 1.68;
    b(ctx, 'wall', CH, 1.18, 0.3, ox, ROOF_Y + 0.59, z, { solid: true });
    b(ctx, 'paint', CH + 0.04, 0.1, 0.46, ox, ROOF_Y + 1.23, z);
    b(ctx, 'wall2', CH, 0.18, 0.12, ox, ROOF_Y + 0.09, z - sz * 0.21);
    for (const sx of [-1, 1]) {
      b(ctx, 'wall2', 0.62, 1.55, 0.52, ox + sx * (HALF_CHUNK - 0.42), ROOF_Y + 0.78, z, { solid: true });
      b(ctx, 'paint', 0.74, 0.12, 0.64, ox + sx * (HALF_CHUNK - 0.42), ROOF_Y + 1.61, z);
    }
  }
  // guards over the boardwalk void on both x edges (above the slot walls)
  for (const sx of [-1, 1]) {
    const x = ox + sx * (HALF_CHUNK - 0.14);
    const z0 = oz + 1.86, z1 = oz + BN;
    const len = z1 - z0, zc = (z0 + z1) / 2;
    b(ctx, 'wall', 0.3, 1.18, len, x, ROOF_Y + 0.59, zc, { solid: true });
    b(ctx, 'paint', 0.44, 0.1, len + 0.04, x, ROOF_Y + 1.23, zc);
    b(ctx, 'wall2', 0.12, 0.18, len, x - sx * 0.2, ROOF_Y + 0.09, zc);
  }
  // coping capping the slot walls
  for (const sx of [-1, 1]) {
    b(ctx, 'paint', 0.44, 0.08, 10.1, ox + sx * (HALF_CHUNK - 0.14), ROOF_Y + 0.04, oz + 6.98);
  }
  // service boxes / vents on the bridge
  b(ctx, 'wall2', 1.1, 0.85, 0.55, ox - 4.2, ROOF_Y + 0.425, oz + 1.33, { solid: true });
  b(ctx, 'metal', 1.2, 0.1, 0.65, ox - 4.2, ROOF_Y + 0.87, oz + 1.33);
  b(ctx, 'wall2', 0.75, 1.2, 0.5, ox + 4.6, ROOF_Y + 0.6, oz - 1.36, { solid: true });
  b(ctx, 'dark2', 0.3, 0.3, 0.03, ox + 4.6, ROOF_Y + 0.72, oz - 1.6);
  roofPuddle(ctx, ox - 1.4, oz + 0.4, 2.2, 1.4);
  return ctx;
}

/** roof at stair columns: stair hut over the shaft */
function roofStair(ctx, rng) {
  const { ox, oz } = ctx;
  const HOLE_HALF = 2.32;   // world-core's f=4 top treads widen to +/-2.26
  roofBoardwalk(ctx, {
    hole: { x0: ox - HOLE_HALF, x1: ox + HOLE_HALF, z0: oz + 3.45, z1: oz + 8.6 },
  });
  // --- stair hut (sits ON the roof slab, inner faces flush with the hole) ---
  const topY = ROOF_Y + 2.85;
  const hutH = topY - ROOF_Y;
  const wt = 0.22;
  const halfIn = HOLE_HALF;              // inner face of the hut walls
  for (const s of [-1, 1]) {
    b(ctx, 'wall', wt, hutH, 7.0, ox + s * (halfIn + wt / 2), ROOF_Y + hutH / 2, oz + 1.85 + 3.5, { solid: true });
  }
  b(ctx, 'wall', halfIn * 2 + wt * 2, hutH, wt, ox, ROOF_Y + hutH / 2, oz + 8.6 + wt / 2, { solid: true });
  // south wall with a wide door opening
  const doorW = 1.5, doorX = ox + 0.35;
  for (const s of [-1, 1]) {
    const inner = doorX + s * doorW / 2;
    const outer = ox + s * (halfIn + wt);
    if (Math.abs(outer - inner) > 0.01) {
      b(ctx, 'wall', Math.abs(outer - inner), hutH, wt, (inner + outer) / 2, ROOF_Y + hutH / 2, oz + 1.76, { solid: true });
    }
  }
  b(ctx, 'wall', doorW, 0.55, wt, doorX, topY - 0.275, oz + 1.76, { solid: true });
  // door frame + handle
  b(ctx, 'metal', 0.08, 2.3, 0.34, doorX - doorW / 2, ROOF_Y + 1.15, oz + 1.76, { solid: true });
  b(ctx, 'metal', 0.08, 2.3, 0.34, doorX + doorW / 2, ROOF_Y + 1.15, oz + 1.76, { solid: true });
  b(ctx, 'metal', doorW + 0.16, 0.08, 0.34, doorX, ROOF_Y + 2.3, oz + 1.76);
  // flat hut roof
  const roofW = halfIn * 2 + wt * 2 + 0.5;
  const roofD = 7.0 + wt * 2 + 0.4;
  b(ctx, 'wall2', roofW, 0.28, roofD, ox, topY + 0.14, oz + 1.76 + roofD / 2);
  b(ctx, 'paint', roofW + 0.12, 0.09, roofD + 0.16, ox, topY + 0.32, oz + 1.76 + roofD / 2);
  // small vent on the hut roof
  b(ctx, 'metal', 0.7, 0.28, 0.7, ox - 0.9, topY + 0.48, oz + 4.4);
  b(ctx, 'dark2', 0.5, 0.06, 0.5, ox - 0.9, topY + 0.64, oz + 4.4);
  // guard rail along the shaft edge: only the west half is guarded, the
  // arriving flight B (x in [ox+0.06, ox+2.26]) walks through the opening
  chunkyRail(ctx, { x0: ox - HOLE_HALF - 0.02, z0: oz + 3.38, x1: ox - 0.55, z1: oz + 3.38, y: ROOF_Y, h: 1.06, postEvery: 1.2 });
  // hut ceiling light + landing finish
  ledPanel(ctx, { x: ox, y: topY - 0.02, z: oz + 2.9, w: 1.3, d: 0.5, b: 0.9 });
  // some roof furniture around the hut
  roofVentStack(ctx, ox - 5.6, oz + 9.6, 1.0, 0.28);
  roofVentStack(ctx, ox + 5.4, oz - 0.4, 1.2, 0.32);
  roofPuddle(ctx, ox + 5.6, oz + 1.6, 2.6, 1.6);
  roofPuddle(ctx, ox - 6.2, oz + 7.4, 1.8, 1.2);
  if (chance(rng, 0.5)) bench(ctx, { x: ox + 8.6, y: ROOF_Y, z: oz + 0.9, len: 2.4, alongX: true });
  return ctx;
}

/** roof at avenue columns: lookout terrace notch in the north parapet */
function roofAvenue(ctx, rng) {
  const { ox, oz } = ctx;
  // boardwalk with the north parapet split (lookout notch)
  const notch = 4.2;
  {
    const x0 = ox - HALF_CHUNK, x1 = ox + HALF_CHUNK;
    const z0 = oz + BS, z1 = oz + BN, y = ROOF_Y - SLAB / 2;
    b(ctx, 'floor', CH, SLAB, DEPTH, ox, y, oz + BAND_MID, { walk: true });
    for (let i = -2; i <= 2; i++) b(ctx, 'dark2', 0.035, 0.008, DEPTH - 0.5, ox + i * 4.7, ROOF_Y + 0.004, oz + BAND_MID);
    // south parapet: full run
    const zs = oz + BS + 0.17;
    b(ctx, 'wall', CH, 1.08, 0.32, ox, ROOF_Y + 0.54, zs, { solid: true });
    b(ctx, 'paint', CH + 0.02, 0.1, 0.46, ox, ROOF_Y + 1.13, zs);
    for (const px of [-8.2, -2.7, 2.7, 8.2]) {
      b(ctx, 'wall2', 0.56, 1.34, 0.46, ox + px, ROOF_Y + 0.67, zs, { solid: true });
      b(ctx, 'paint', 0.68, 0.1, 0.58, ox + px, ROOF_Y + 1.39, zs);
    }
    // north parapet: two segments leaving the lookout notch
    const zn = oz + BN - 0.17;
    for (const s of [-1, 1]) {
      const len = HALF_CHUNK - notch;
      b(ctx, 'wall', len, 1.08, 0.32, ox + s * (notch + len / 2), ROOF_Y + 0.54, zn, { solid: true });
      b(ctx, 'paint', len + 0.02, 0.1, 0.46, ox + s * (notch + len / 2), ROOF_Y + 1.13, zn);
    }
  }
  // lookout terrace cantilevered north over the void
  const depth = 2.7, W = notch * 2;
  const zT = oz + BN;
  b(ctx, 'floor2', W, 0.28, depth, ox, ROOF_Y - 0.14, zT + depth / 2, { walk: true });
  b(ctx, 'wall2', W, 0.16, 0.12, ox, ROOF_Y + 0.02, zT + depth - 0.06);
  // cantilever brackets visible from below
  for (const s of [-1, 1]) {
    b(ctx, 'metal', 0.22, 0.22, 3.0, ox + s * (W / 2 - 0.5), ROOF_Y - 0.6, zT + 0.9);
  }
  for (const bx of [-2.6, 0, 2.6]) {
    ctx.cylBetween('metal', 0.07, [ox + bx, ROOF_Y - 1.6, zT - 0.6], [ox + bx, ROOF_Y - 0.4, zT + depth - 0.4], { seg: 6 });
  }
  // solid railings around the three open sides
  balustrade(ctx, { x0: ox - W / 2 + 0.08, z0: zT + depth - 0.09, x1: ox + W / 2 - 0.08, z1: zT + depth - 0.09, y: ROOF_Y, h: 1.08 });
  for (const s of [-1, 1]) {
    balustrade(ctx, {
      x0: ox + s * (W / 2 - 0.09), z0: zT + 0.5,
      x1: ox + s * (W / 2 - 0.09), z1: zT + depth - 0.09, y: ROOF_Y, h: 1.08,
    });
  }
  // pergola over the lookout (posts near the balustrade so the deck stays clear)
  const pz0 = zT + 0.55, pz1 = zT + depth - 0.55;
  for (const s of [-1, 1]) {
    for (const zz of [pz0, pz1]) {
      b(ctx, 'wall2', 0.16, 2.4, 0.16, ox + s * 3.55, ROOF_Y + 1.2, zz, { solid: true });
      b(ctx, 'paint', 0.26, 0.08, 0.26, ox + s * 3.55, ROOF_Y + 2.44, zz);
    }
    b(ctx, 'wall2', 0.18, 0.24, depth - 0.6, ox + s * 3.55, ROOF_Y + 2.52, zT + depth / 2);
  }
  for (let i = 0; i < 6; i++) {
    b(ctx, 'wall2', 7.2, 0.13, 0.1, ox, ROOF_Y + 2.68, pz0 + (i / 5) * (pz1 - pz0));
  }
  // furniture + planters on the lookout
  bench(ctx, { x: ox - 1.4, y: ROOF_Y, z: zT + depth - 0.75, len: 2.3, alongX: true });
  planter(ctx, { x: ox + 2.7, y: ROOF_Y, z: zT + 1.1, w: 1.2, d: 1.1, h: 0.55 });
  roofPuddle(ctx, ox - 2.0, zT + 1.5, 1.6, 1.0);
  // a couple of vents elsewhere
  roofVentStack(ctx, ox - 8.4, oz + 8.2, 1.0, 0.28);
  roofVentStack(ctx, ox + 8.4, oz + 6.4, 1.2, 0.32);
  if (chance(rng, 0.6)) roofSkylightBox(ctx, ox + range(rng, -3, 3), oz + 6.0);
  return ctx;
}

// ===========================================================================
//  AVENUE — north-south passage to a cantilevered lookout balcony
// ===========================================================================
function avenue(ctx, rng) {
  const { ox, oz, oy } = ctx;
  const PW = 1.9;                 // passage half width
  ctx._rng = rng;
  envelope(ctx, {
    southBands: 5, northBands: 4,
    northOpenings: [{ from: -PW, to: PW, bottom: 0, top: CHH }],
    northFacadeOpenings: [{ from: -PW - 0.1, to: PW + 0.1, bottom: 0, top: 2.9 }],
  });
  corridorCeiling(ctx, rng, { lights: 5 });
  dressCorridor(ctx, rng, { blocked: [{ from: ox - 3.4, to: ox + 3.4 }] });
  // passage side walls (wood-panelled gallery through the band)
  for (const sx of [-1, 1]) {
    const xw = ox + sx * (PW + T / 2 + 0.05);
    b(ctx, 'wall', T, CHH, ZF_IN - 1.83, xw, oy + CHH / 2, oz + (1.83 + ZF_IN) / 2, { solid: true });
    b(ctx, 'wood', 0.035, 0.85, ZF_IN - 1.83, xw - sx * (T / 2 + 0.02), oy + 0.42, oz + (1.83 + ZF_IN) / 2);
    // a couple of blank framed panels
    for (const dz of [-2.4, 0.4, 3.2]) {
      b(ctx, 'paint', 0.05, 1.0, 1.2, xw - sx * (T / 2 + 0.03), oy + 1.85, oz + 6.7 + dz);
    }
  }
  // threshold + runner strip
  b(ctx, 'floor2', 2 * PW, 0.02, ZF_IN - 1.83, ox, oy + 0.012, oz + (1.83 + ZF_IN) / 2);
  b(ctx, 'metal', 2 * PW + 0.4, 0.03, 0.12, ox, oy + 0.02, oz + 1.9);
  // flush painted reveal around the balcony opening (no free-standing thin frame)
  const zFc = oz + ZF_C;
  for (const s of [-1, 1]) {
    b(ctx, 'paint', 0.22, 2.94, 0.42, ox + s * (PW + 0.06), oy + 1.47, zFc, { solid: true });
    b(ctx, 'metal', 0.028, 2.86, 0.05, ox + s * (PW - 0.01), oy + 1.43, zFc + 0.19);
  }
  b(ctx, 'paint', 2 * PW + 0.34, 0.24, 0.42, ox, oy + 2.94, zFc, { solid: true });
  b(ctx, 'metal', 0.028, 0.05, 0.05, ox - PW + 0.2, oy + 2.82, zFc + 0.19);
  b(ctx, 'metal', 0.028, 0.05, 0.05, ox + PW - 0.2, oy + 2.82, zFc + 0.19);
  b(ctx, 'paint', 2 * PW + 0.9, 0.3, 0.34, ox, oy + 3.06, oz + ZF_IN - 0.02);
  // ---- lookout balcony cantilevered over the void ----
  const BD = 2.9;                 // balcony depth
  const BW = 6.6;                 // balcony width
  const zB = oz + BN;             // facade outer face
  b(ctx, 'floor', BW, 0.26, BD, ox, oy - 0.13, zB + BD / 2, { walk: true });
  b(ctx, 'paint', BW + 0.3, 0.12, 0.3, ox, oy - 0.32, zB + BD);
  // threshold strip at the door
  b(ctx, 'metal', 2 * PW + 0.2, 0.04, 0.3, ox, oy + 0.02, zB - 0.1);
  // brackets under the balcony
  for (const s of [-1, 1]) {
    b(ctx, 'metal', 0.2, 0.24, BD + 0.4, ox + s * (BW / 2 - 0.5), oy - 0.42, zB + BD / 2);
    ctx.cylBetween('metal', 0.07, [ox + s * (BW / 2 - 0.55), oy - 1.9, zB + 0.15],
      [ox + s * (BW / 2 - 0.55), oy - 0.3, zB + BD - 0.3], { seg: 6 });
  }
  // solid balustrade on the three open sides
  balustrade(ctx, { x0: ox - BW / 2 + 0.09, z0: zB + BD - 0.09, x1: ox + BW / 2 - 0.09, z1: zB + BD - 0.09, y: oy, h: 1.06 });
  for (const s of [-1, 1]) {
    balustrade(ctx, {
      x0: ox + s * (BW / 2 - 0.09), z0: zB + 0.35,
      x1: ox + s * (BW / 2 - 0.09), z1: zB + BD - 0.09, y: oy, h: 1.06,
    });
  }
  // canopy + pendant over the door
  b(ctx, 'wall2', 4.2, 0.16, 1.7, ox, oy + CHH + 0.2, zB + 0.6);
  for (const s of [-1, 1]) {
    ctx.cylBetween('metal', 0.03, [ox + s * 1.75, oy + CHH + 0.18, zB + 0.1], [ox + s * 1.75, oy + CHH - 0.55, zB + 1.3], { seg: 5 });
  }
  pendant(ctx, { x: ox + 2.1, z: zB + 1.55, yTop: oy + CHH + 0.3, drop: 1.35, len: 1.0, side: -1, k: 0.9, arm: 0.7 });
  // furniture on the balcony
  bench(ctx, { x: ox - 1.9, y: oy, z: zB + BD - 0.75, len: 2.2, alongX: true });
  planter(ctx, { x: ox + 2.55, y: oy, z: zB + 1.15, w: 1.15, d: 1.05, h: 0.55 });
  // a small bench inside the passage by the south window（必须沿 X 贴墙放：
  // alongX:false 会让 2.0m 长边垂直走廊、伸进中线走行带，真人会被挡）
  bench(ctx, { x: ox - 2.7, y: oy, z: oz + 1.15, len: 2.0, alongX: true });
  return ctx;
}

// ===========================================================================
//  GRAND — monumental white hall through the whole band
// ===========================================================================
function grandStair(ctx) {
  const { ox, oz, oy } = ctx;
  // wide stair climbing west into a blind monumental portal on the side wall
  const xTop = ox - 9.1;
  const steps = 6, rise = 0.18, run = 0.34, W = 5.4;
  const zc = oz + 5.7;
  for (let i = 0; i < steps; i++) {
    const top = oy + (i + 1) * rise;
    const x = ox - 6.8 - i * run;
    b(ctx, 'floor2', run, 0.08, W, x, top - 0.04, zc, { walk: true });
    b(ctx, 'wall', 0.06, rise, W, x - run / 2, oy + i * rise + rise / 2, zc);
  }
  // landing
  b(ctx, 'floor2', 1.7, 0.16, W, xTop - 0.55, oy + steps * rise - 0.08, zc, { walk: true });
  // blind portal frame on the side seal wall
  const px = ox - HALF_CHUNK + 0.28;
  const yL = oy + steps * rise;
  b(ctx, 'paint', 0.42, 3.4, 0.55, px + 0.2, yL + 1.7, zc - W / 2 + 0.28, { solid: true });
  b(ctx, 'paint', 0.42, 3.4, 0.55, px + 0.2, yL + 1.7, zc + W / 2 - 0.28, { solid: true });
  b(ctx, 'paint', 0.42, 0.55, W, px + 0.2, yL + 3.12, zc, { solid: true });
  b(ctx, 'wall2', 0.14, 2.8, W - 0.7, px + 0.06, yL + 1.4, zc);
  b(ctx, 'wall2', 0.5, 0.2, W, px + 0.2, yL + 0.06, zc);
  // side parapets on the stair (solid)
  for (const s of [-1, 1]) {
    const z = zc + s * (W / 2 - 0.1);
    b(ctx, 'wall2', 2.4, 0.95, 0.16, ox - 7.9, oy + 1.72, z, { solid: true });
    b(ctx, 'paint', 2.5, 0.08, 0.3, ox - 7.9, oy + 2.22, z);
    ctx.collider(ox - 7.9, oy + 0.55, z, 2.4, 1.1, 0.2, 0, true, false);
  }
}

function grand(ctx, rng) {
  const { ox, oz, oy } = ctx;
  ctx._rng = rng;
  // shell: floor + ceiling over the footprint, side seals, no facades yet
  envelope(ctx, {
    south: false, northFacade: false, sideSeal: false, corridorTrim: false,
    northOpenings: [{ from: -HALF_CHUNK, to: HALF_CHUNK, bottom: 0, top: CHH }],
  });
  // side seal walls with corridor ports at both x ends
  for (const sx of [-1, 1]) {
    wallRun(ctx, {
      axis: 'z', fixed: ox + sx * (HALF_CHUNK - 0.14), from: oz + BS, to: oz + BN,
      y0: oy, y1: oy + STOREY, thickness: T, mat: 'wall',
      openings: [{ from: oz - 1.83, to: oz + 1.83, bottom: oy, top: oy + CHH }],
    });
  }
  // gigantic glowing window walls on both long sides
  grandFacade(ctx, { fixed: oz + ZS_C, normal: 1, bands: 5, sill: 0.32, top: 3.22, bright: 1.15 });
  grandFacade(ctx, { fixed: oz + ZF_C, normal: -1, bands: 5, sill: 0.32, top: 3.22, bright: 1.05 });
  // proud pilasters on the interior face of every pier
  for (const [fixed, normal] of [[oz + ZS_C, 1], [oz + ZF_C, -1]]) {
    for (let i = 0; i <= 5; i++) {
      const x = ox - HALF_CHUNK + 0.5 + i * 4.72;
      b(ctx, 'paint', 0.62, 3.35, 0.62, x, oy + 1.675, fixed + normal * (T / 2 + 0.21), { solid: true });
      b(ctx, 'wall2', 0.8, 0.16, 0.8, x, oy + 3.27, fixed + normal * (T / 2 + 0.21));
    }
  }
  // coffered ceiling: beam grid under the slab
  for (let i = 0; i <= 4; i++) {
    const z = oz + BS + 0.8 + i * ((BN - BS - 1.6) / 4);
    b(ctx, 'wall2', CH, 0.36, 0.34, ox, oy + CHH - 0.18, z);
  }
  for (let i = 0; i <= 6; i++) {
    const x = ox - HALF_CHUNK + 1.6 + i * ((CH - 3.2) / 6);
    b(ctx, 'wall2', 0.34, 0.36, DEPTH - 0.8, x, oy + CHH - 0.18, oz + BAND_MID);
  }
  // two rows of oversized square columns
  for (const z of [oz + 3.6, oz + 8.2]) {
    for (const dx of [-8.6, -2.9, 2.9, 8.6]) {
      const x = ox + dx;
      b(ctx, 'wall', 0.9, CHH, 0.9, x, oy + CHH / 2, z, { solid: true });
      b(ctx, 'wall2', 1.08, 0.2, 1.08, x, oy + 0.1, z);
      b(ctx, 'paint', 1.1, 0.22, 1.1, x, oy + CHH - 0.11, z);
    }
  }
  // polished floor strip + inlay seams
  b(ctx, 'floor2', CH - 1.2, 0.014, 4.8, ox, oy + 0.008, oz);
  for (const s of [-1, 1]) {
    b(ctx, 'dark2', CH, 0.006, 0.05, ox, oy + 0.018, oz + s * 2.4);
    b(ctx, 'dark2', 0.05, 0.006, CH - 1.2, ox + s * 5.6, oy + 0.018, oz + BAND_MID);
  }
  // long pendant light row down the middle of the hall
  for (let i = 0; i < 6; i++) {
    const x = ox - 9 + i * 3.6;
    const ly = oy + 2.42;
    ctx.cyl('dark2', 0.012, 0.9, x, ly + 0.5, oz + 5.6, { seg: 5 });
    ctx.bx('metal', 2.9, 0.12, 0.26, x, ly + 0.1, oz + 5.6);
    glow(ctx, 2.7, 0.05, 0.12, x, ly + 0.02, oz + 5.6, 1.0);
    ctx.fixture({ x, y: ly, z: oz + 5.6, len: 2.7, kind: 'tube', yaw: 0 });
  }
  // continuous light coves washing both gigantic window walls
  for (const [coveFixed, coveNormal] of [[oz + ZS_C, 1], [oz + ZF_C, -1]]) {
    const zc = coveFixed + coveNormal * (T / 2 + 0.055);
    glow(ctx, CH - 1.4, 0.055, 0.1, ox, oy + 0.15, zc, 0.6);
    glow(ctx, CH - 1.4, 0.04, 0.08, ox, oy + 3.26, zc, 0.4);
  }
  // monumental stair to nowhere
  grandStair(ctx);
  // atmospheric clutter: scaffolding pipes + hanging cloth sheets
  const sx0 = ox + 7.2;
  for (let i = 0; i < 3; i++) {
    const x = sx0 + i * 1.7;
    b(ctx, 'metal', 0.06, 3.0, 0.06, x, oy + 1.5, oz + 10.6);
    b(ctx, 'metal', 0.06, 3.0, 0.06, x, oy + 1.5, oz + 8.4);
    b(ctx, 'metal', 0.06, 0.06, 2.2, x, oy + 2.9, oz + 9.5);
    b(ctx, 'wall2', 1.2, 0.05, 0.5, x, oy + 1.4, oz + 9.5);
  }
  for (let i = 0; i < 3; i++) {
    const x = ox - 7.5 + i * 2.2;
    for (let k = 0; k < 3; k++) {
      b(ctx, 'paint', 0.28, 2.6, 0.07, x + (k - 1) * 0.3, oy + 2.0, oz + 10.9 + (k % 2) * 0.08);
    }
  }
  // a couple of benches along the south window wall
  for (const dx of [-6.4, 6.4]) bench(ctx, { x: ox + dx, y: oy, z: oz + 1.05, len: 2.6, alongX: true });
  return ctx;
}

// ===========================================================================
//  POOL — dreamy tiled pool hall on the north side of the corridor
// ===========================================================================
const valveWheel = new THREE.TorusGeometry(.29,.026,8,36);
function pool(ctx, rng) {
  const { ox, oz, oy } = ctx;
  const PW = 9.0;   // hall half width
  ctx._rng = rng;
  envelope(ctx, {
    southBands: 4, northBands: 5,
    northOpenings: [{ from: -PW, to: PW, bottom: 0, top: CHH }],
  });
  corridorCeiling(ctx, rng, { lights: 4 });
  dressCorridor(ctx, rng, { blocked: [{ from: -PW, to: PW }] });
  // hall side walls sealing the band cavities
  for (const sx of [-1, 1]) {
    const xw = ox + sx * (PW + T / 2);
    b(ctx, 'wall', T, CHH, ZF_IN - 1.83, xw, oy + CHH / 2, oz + (1.83 + ZF_IN) / 2, { solid: true });
    b(ctx, 'wood', 0.035, 0.9, ZF_IN - 1.83, xw - sx * (T / 2 + 0.02), oy + 0.45, oz + (1.83 + ZF_IN) / 2);
    b(ctx, 'paint', T + 0.1, 0.3, ZF_IN - 1.83, xw, oy + CHH - 0.15, oz + (1.83 + ZF_IN) / 2);
  }
  // tiled floor field (slightly darker plate, 2 cm proud)
  b(ctx, 'floor2', PW * 2 - 0.2, 0.02, ZF_IN - 1.85, ox, oy + 0.01, oz + (1.83 + ZF_IN) / 2);
  // ---- raised reflecting pool 12 x 5 ----
  const px = ox, pz = oz + 7.0;
  const PWid = 12.0, PDep = 5.0, wall = 0.3;
  // basin walls (floor is the existing slab: water is only 0.35 deep)
  b(ctx, 'floor2', PWid, 0.38, wall, px, oy + 0.19, pz - PDep / 2 + wall / 2);
  b(ctx, 'floor2', PWid, 0.38, wall, px, oy + 0.19, pz + PDep / 2 - wall / 2);
  for (const s of [-1, 1]) {
    b(ctx, 'floor2', wall, 0.38, PDep - wall * 2, px + s * (PWid / 2 - wall / 2), oy + 0.19, pz);
    // waterline shadow line
    b(ctx, 'dark2', 0.02, 0.02, PDep - wall * 2, px + s * (PWid / 2 - wall - 0.01), oy + 0.33, pz);
  }
  // coping
  for (const s of [-1, 1]) {
    b(ctx, 'paint', PWid + 0.16, 0.05, 0.42, px, oy + 0.4, pz + s * (PDep / 2 - wall / 2));
    b(ctx, 'paint', 0.42, 0.05, PDep - wall * 2, px + s * (PWid / 2 - wall / 2), oy + 0.4, pz);
  }
  // pale tiled basin floor (reads through the transparent water) + grout lines
  b(ctx, 'paint', PWid - wall * 2 - 0.02, 0.03, PDep - wall * 2 - 0.02, px, oy + 0.015, pz);
  for (const s of [-3, -1.5, 0, 1.5, 3]) {
    b(ctx, 'dark2', PWid - wall * 2 - 0.3, 0.012, 0.025, px, oy + 0.032, pz + s);
    b(ctx, 'dark2', 0.025, 0.012, PDep - wall * 2 - 0.3, px + s * 1.6, oy + 0.032, pz);
  }
  // still water
  b(ctx, 'water', PWid - wall * 2, 0.02, PDep - wall * 2, px, oy + 0.345, pz);
  // tiled entry steps at the west end (visible through the water)
  b(ctx, 'floor2', 1.3, 0.2, 3.6, px - PWid / 2 + 1.2, oy + 0.1, pz);
  b(ctx, 'floor2', 1.3, 0.4, 3.6, px - PWid / 2 + 2.5, oy + 0.2, pz);
  // solid white balustrade around the pool (kerb + waist-high panel)
  const BW = 0.18, BH = 0.98;
  for (const s of [-1, 1]) {
    const z = pz + s * (PDep / 2 + 0.02);
    b(ctx, 'paint', PWid + 0.5, BH, BW, px, oy + BH / 2, z);
    b(ctx, 'wall2', PWid + 0.66, 0.08, BW + 0.16, px, oy + BH + 0.04, z);
    ctx.collider(px, oy + BH / 2, z, PWid + 0.5, BH, BW + 0.12, 0, true, false);
  }
  for (const s of [-1, 1]) {
    const x = px + s * (PWid / 2 + 0.2);
    b(ctx, 'paint', BW, BH, PDep + 0.5, x, oy + BH / 2, pz);
    b(ctx, 'wall2', BW + 0.16, 0.08, PDep + 0.66, x, oy + BH + 0.04, pz);
    ctx.collider(x, oy + BH / 2, pz, BW + 0.12, BH, PDep + 0.5, 0, true, false);
  }
  // chunky ladder rails inside the basin (north side)
  for (const dx of [-2.6, 2.2]) {
    for (const s of [-1, 1]) {
      ctx.cyl('metal', 0.035, 1.1, px + dx + s * 0.34, oy + 0.55, pz - PDep / 2 + 0.22, { seg: 6 });
    }
    for (let i = 0; i < 3; i++) {
      ctx.cyl('metal', 0.026, 0.68, px + dx, oy + 0.72 + i * 0.26, pz - PDep / 2 + 0.22, { axis: 'x', seg: 5 });
    }
  }
  // columns flanking the pool
  for (const z of [pz - PDep / 2 - 1.1, pz + PDep / 2 + 1.1]) {
    for (const dx of [-7.6, 7.6]) {
      const x = ox + dx;
      b(ctx, 'wall', 0.62, CHH, 0.62, x, oy + CHH / 2, z, { solid: true });
      b(ctx, 'wall2', 0.78, 0.16, 0.78, x, oy + 0.08, z);
      b(ctx, 'paint', 0.8, 0.18, 0.8, x, oy + CHH - 0.09, z);
    }
  }
  // skylight strips in the hall ceiling above the water + light fixtures
  for (let i = 0; i < 3; i++) {
    skylight(ctx, { x: ox, y: oy + CHH, z: pz - 1.9 + i * 1.9, w: 8.4, d: 0.85, b: 1.25, cols: 5 });
  }
  for (const dz of [-2.4, 0, 2.4]) {
    ctx.fixture({ x: ox, y: oy + CHH - 0.15, z: pz + dz, len: 8, kind: 'panel', yaw: 0 });
  }
  // wall benches along the north side + towel stacks + valve wheel
  for (const dx of [-4.6, 0.4, 5.4]) {
    bench(ctx, { x: ox + dx, y: oy, z: oz + ZF_IN - 0.55, len: 2.6, alongX: true });
  }
  for (const p of [[-8.2, 10.4, 3], [7.9, 10.5, 2]]) {
    for (let i = 0; i < p[2]; i++) {
      b(ctx, 'paint', 0.52, 0.16, 0.42, ox + p[0] + (i % 2) * 0.04, oy + 0.08 + i * 0.17, oz + p[1]);
    }
  }
  // valve wheel on the side wall
  const vx = ox - PW + T / 2 + 0.12, vy = oy + 1.5, vz = oz + 5.2;
  placeProfile(ctx,'metal',valveWheel,vx,vy,vz,{yaw:Math.PI/2});
  for (let i = 0; i < 3; i++) {
    const a = i*2*Math.PI/3;
    ctx.cylBetween('metal',.016,[vx,vy,vz],[vx,vy+.29*Math.cos(a),vz+.29*Math.sin(a)],{seg:8});
  }
  ctx.cyl('metal', 0.045, 0.5, vx - 0.15, vy, vz, { axis: 'x', seg: 8 });
  // a plant in the corner for scale
  planter(ctx, { x: ox + PW - 1.2, y: oy, z: oz + 2.6, w: 1.3, d: 1.3, h: 0.58 });
  return ctx;
}

// ===========================================================================
//  GLITCH — a corridor that lost track of itself
// ===========================================================================
function glitch(ctx, rng) {
  const { ox, oz, oy } = ctx;
  ctx._rng = rng;
  envelope(ctx, { southBands: 5, northBands: 3, northOpenings: [] });
  corridorCeiling(ctx, rng, { lights: 5 });
  dressCorridor(ctx, rng, {
    blocked: [{ from: -6.5, to: 6.5 }],
  });

  // (1) folded corridor bite: a floor plate + wall fragment emerging from the
  //     north wall, duplicated at a wrong offset — reads as sliced architecture
  //     A3：胸高实体必须有 collider，否则玩家会直接穿过（飞面/悬浮墙的穿模感）
  // A3/走行带：这块 1.15m 高的胸腔板原本探到 z=12.27，贴着中线走会擦到；北移 0.15m 让出中线
  b(ctx, 'floor', 6.2, 0.24, 2.3, ox - 0.8, oy + 1.03, oz + 1.57, { solid: true });
  b(ctx, 'dark2', 6.2, 0.02, 0.06, ox - 0.8, oy + 1.16, oz + 0.3);
  b(ctx, 'wall2', 5.6, 1.7, 0.26, ox - 0.9, oy + 2.0, oz + 0.72, { solid: true });
  for (let i = 0; i < 3; i++) {
    softGlow(ctx, 1.25, 0.95, 0.05, ox - 3.0 + i * 1.5, oy + 2.0, oz + 0.58, 0.9);
    b(ctx, 'metal', 1.4, 1.1, 0.04, ox - 3.0 + i * 1.5, oy + 2.0, oz + 0.6);
  }
  b(ctx, 'metal', 0.1, 1.7, 0.1, ox - 3.6, oy + 2.0, oz + 0.6);
  b(ctx, 'metal', 0.1, 1.7, 0.1, ox + 1.7, oy + 2.0, oz + 0.6);

  // (2) lowered ceiling section immediately next to the normal one
  b(ctx, 'ceiling', 5.0, 0.16, 3.2, ox - 9.2, oy + 2.22, oz);
  b(ctx, 'wall2', 5.0, 0.14, 0.08, ox - 9.2, oy + 2.14, oz - 1.56);
  b(ctx, 'wall2', 5.0, 0.14, 0.08, ox - 9.2, oy + 2.14, oz + 1.56);
  for (const dx of [-10.9, -7.5]) {
    b(ctx, 'wall2', 0.12, 2.22, 0.12, ox + dx, oy + 1.11, oz - 1.5);
    b(ctx, 'wall2', 0.12, 2.22, 0.12, ox + dx, oy + 1.11, oz + 1.5);
  }
  glow(ctx, 1.5, 0.04, 0.12, ox - 9.2, oy + 2.12, oz, 0.75);
  ctx.fixture({ x: ox - 9.2, y: oy + 2.1, z: oz, len: 1.5, kind: 'tube' });

  // (3) a wall that ends in mid-air (west side, floor to 2.0 m only)
  b(ctx, 'wall', 4.4, 2.0, 0.22, ox - 7.2, oy + 1.0, oz + 0.9, { solid: true });
  b(ctx, 'paint', 4.6, 0.1, 0.34, ox - 7.2, oy + 2.05, oz + 0.9);

  // (4) half pillar: rises out of the floor but never reaches the ceiling
  b(ctx, 'wall2', 0.46, 1.9, 0.46, ox + 3.4, oy + 0.95, oz + 1.15, { solid: true });
  b(ctx, 'paint', 0.56, 0.1, 0.56, ox + 3.4, oy + 1.95, oz + 1.15);

  // (5) impossible stairs: steps rising out of the floor at a wrong angle
  for (let i = 0; i < 5; i++) {
    const top = oy + 0.26 + i * 0.26;
    ctx.bx('floor2', 0.9, 0.07, 0.34, ox + 5.4 + i * 0.3, top, oz + 0.95 + i * 0.3,
      { yaw: 0.45, solid: i > 1 });
  }

  // (6) floating door frame lying in the air ABOVE HEAD HEIGHT（A3：之前竖直框
  //     跨在 0.52~2.72m，是胸高障碍但没有 collider → 玩家直接穿过去；抬到头顶以上）
  const fy = oy + 2.72;
  b(ctx, 'metal', 1.7, 0.1, 0.12, ox + 7.6, fy, oz - 0.2, { yaw: 0.5 });
  b(ctx, 'metal', 1.7, 0.1, 0.12, ox + 7.6, fy, oz - 0.2 + 0.02, { yaw: 0.5 });
  for (const s of [-1, 1]) {
    b(ctx, 'metal', 0.1, 1.4, 0.12, ox + 7.6 + Math.cos(0.5) * s * 0.82,
      oy + 2.72, oz - 0.2 - Math.sin(0.5) * s * 0.82, { yaw: 0.5 });
  }

  // (7) window embedded in the floor + its frame
  b(ctx, 'metal', 2.3, 0.04, 1.5, ox + 6.2, oy + 0.02, oz - 1.0);
  softGlow(ctx, 2.1, 0.03, 1.3, ox + 6.2, oy + 0.045, oz - 1.0, 0.85);
  b(ctx, 'metal', 2.1, 0.02, 0.05, ox + 6.2, oy + 0.05, oz - 1.0);
  b(ctx, 'metal', 2.1, 0.02, 0.05, ox + 6.2, oy + 0.05, oz - 1.0 + 0.62);

  // (8) lockers off the window wall, one floating
  for (let i = 0; i < 4; i++) {
    const yb2 = oy + (i === 3 ? 0.28 : 0);
    b(ctx, 'wall2', 0.52, 1.72, 0.4, ox + 1.4 + i * 0.56, yb2 + 0.86, oz - 1.3, { solid: true });
    b(ctx, 'dark2', 0.44, 0.02, 0.02, ox + 1.4 + i * 0.56, yb2 + 1.55, oz - 1.49);
    b(ctx, 'metal', 0.03, 0.16, 0.03, ox + 1.4 + i * 0.56 + 0.18, yb2 + 1.05, oz - 1.49);
  }
  b(ctx, 'metal', 2.34, 0.06, 0.46, ox + 2.24, oy + 1.75, oz - 1.3);

  // (9) one light tube rotated 90° and floating high
  tubeLight(ctx, { x: ox - 2.4, y: oy + 3.2, z: oz + 0.1, len: 1.3, yaw: Math.PI / 2 });
  // sparse extra ceiling lights so the weird zone stays readable
  ledPanel(ctx, { x: ox + 8.2, y: oy + CHH, z: oz, w: 1.2, d: 0.6, b: 0.7 });
  return ctx;
}

// ===========================================================================
//  builders registry (special builders are merged last, so these win)
// ===========================================================================
export const builders = {
  atrium,
  roof: roofPlain,
  roof_atrium: roofAtrium,
  roof_avenue: roofAvenue,
  roof_stair: roofStair,
  avenue,
  grand,
  pool,
  glitch,
};
