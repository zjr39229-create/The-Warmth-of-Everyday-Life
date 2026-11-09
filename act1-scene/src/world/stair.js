// stair.js — switchback stairwell chunk (world-core).
//
// One stair column per chunk: corridor stays straight along X, stairwell bay on
// the north side. Contract numbers (agreed with lead + world-special):
//   landing  y = oy,            z ∈ [oz+1.9, oz+3.45], x ∈ [ox+1.75] band
//   shaft    void floor+ceiling z ∈ [oz+3.45, oz+8.6], x ∈ [ox+2.2] on every floor
//   flight A west half, +Z, 12 steps rise 0.175 / run 0.26 from z=3.45
//   mid landing y = oy+2.1,     z ∈ [oz+6.57, oz+7.9]
//   flight B east half, -Z, 12 steps, top tread top surface y = oy+4.2 at z≈3.45
// The treads are widened to the bay walls so there is no fall-gap beside them.
import { CFG } from '../config.js';
import {
  wallRun, windowBank, tubeLight, ledPanel, railing, clock, fireCabinet, bin,
  vent, chance,
} from './kit.js';
import {
  envelope, corridorCeiling, HALF, H, T, Z_BAND_IN, HALF_CHUNK,
} from './corridor.js';
import * as P from './props.js';

const RISE = 0.175, RUN = 0.26, STEPS = 12;
const BAY = 2.2;              // stairwell bay inner face (x = ox ± 2.2)
const Z_START = 3.45;         // landing north edge / flight A start (local z)
const Z_MID0 = 6.57;          // mid landing south edge
const Z_MID1 = 7.90;          // mid landing north edge
const Z_N = 8.60;             // stairwell north wall inner face
const STEP_W = BAY + 0.06;    // tread half-width: reaches into the bay walls
const NOSE = 0.10;            // width of the centre slot between the flights

/** corridor trims segmented around the stairwell opening */
function corridorTrims(ctx, segs) {
  const { ox, oz, oy } = ctx;
  const zCorrS = oz - HALF, zCorrN = oz + HALF;
  for (const [z, n] of [[zCorrS, 1], [zCorrN, -1]]) {
    const runs = z === zCorrS ? [[-HALF_CHUNK + 0.3, HALF_CHUNK - 0.3]] : segs;
    for (const [a, b] of runs) {
      if (b - a < 0.1) continue;
      ctx.bx('wood', b - a, 0.9, 0.035, ox + (a + b) / 2, oy + 0.5, z + n * 0.019);
      ctx.bx('dark2', b - a, 0.085, 0.045, ox + (a + b) / 2, oy + 0.045, z + n * 0.024);
    }
  }
}

/** flush painted reveal around the stairwell entry (no protruding frame/plates) */
function entrySurround(ctx) {
  const { ox, oz, oy } = ctx;
  const z = oz + CFG.northRoomWallCenter;
  const W = 2 * 1.75, Hh = 2.7;
  ctx.bx('paint', 0.06, Hh, 0.2, ox - W / 2 - 0.03, oy + Hh / 2, z);
  ctx.bx('paint', 0.06, Hh, 0.2, ox + W / 2 + 0.03, oy + Hh / 2, z);
  ctx.bx('paint', W + 0.12, 0.06, 0.2, ox, oy + Hh + 0.03, z);
  ctx.bx('dark2', W, 0.022, 0.36, ox, oy + 0.011, z);
}

/** one straight flight: treads + risers + nosing + sloped soffit + handrails */
function flight(ctx, o) {
  const { ox, oy, xc, w, dir, yBase, zStart } = o;
  const runTot = STEPS * RUN, riseTot = STEPS * RISE;
  const zEnd = zStart + dir * runTot;
  for (let i = 0; i < STEPS; i++) {
    const top = yBase + (i + 1) * RISE;
    const zf = zStart + dir * i * RUN;
    const zc = zf + dir * RUN / 2;
    // tread (walkable + solid: solid keeps the player out of the under-stair void)
    ctx.bx('floor2', w, 0.07, RUN, xc, top - 0.035, zc, { walk: true, solid: true });
    // riser
    ctx.bx('wall', w, RISE, 0.05, xc, yBase + i * RISE + RISE / 2, zf + dir * 0.026);
    // darker nosing strip on the tread's front edge
    ctx.bx('dark2', w - 0.03, 0.03, 0.075, xc, top + 0.004, zf + dir * 0.048);
  }
  // sloped soffit closing the flight from below
  const th = Math.atan2(riseTot, runTot);
  const L = Math.hypot(runTot, riseTot);
  const zMid = zStart + dir * runTot / 2;
  const yMid = yBase + riseTot / 2;
  const t = 0.24;
  const ny = Math.cos(th), nz = -dir * Math.sin(th);
  const pitch = dir > 0 ? -th : Math.PI + th;

  // ---- handrails --------------------------------------------------------
  const innerSide = o.innerSide;                    // which side faces the slot
  const innerX = xc + innerSide * (w / 2 - 0.08);
  const outerX = xc - innerSide * (w / 2 - 0.08);
  const wallRailX = o.wallX + (o.wallX > ox ? -0.08 : 0.08);
  // inner free-standing rail: posts + sloped rails
  const nPost = 4;
  for (let i = 0; i <= nPost; i++) {
    const t2 = i / nPost;
    const z = zStart + dir * t2 * runTot;
    const yb = yBase + t2 * riseTot;
    ctx.cyl('metal', 0.032, 1.02, innerX, yb + 0.51, z, { seg: 8 });
  }
  ctx.cylBetween('metal', 0.038, [innerX, yBase + 1.0, zStart], [innerX, yBase + riseTot + 1.0, zEnd], { seg: 8 });
  ctx.cylBetween('metal', 0.022, [innerX, yBase + 0.56, zStart], [innerX, yBase + riseTot + 0.56, zEnd], { seg: 6 });
  ctx.collider(innerX, yBase + (riseTot + 1.05) / 2, (zStart + zEnd) / 2, 0.11, riseTot + 1.05, runTot + 0.45, 0, true, false);
  // wall-mounted rail on the outer wall + brackets
  ctx.cylBetween('metal', 0.034, [wallRailX, yBase + 1.0, zStart + dir * 0.1], [wallRailX, yBase + riseTot + 1.0, zEnd - dir * 0.1], { seg: 8 });
  for (const t2 of [0.16, 0.5, 0.84]) {
    const z = zStart + dir * (t2 * runTot);
    const yb = yBase + t2 * riseTot + 0.98;
    const x0 = o.wallX, x1 = wallRailX;
    ctx.cylBetween('metal', 0.02, [x0, yb, z], [x1, yb, z], { seg: 6 });
  }
  // sloped soffit closing the flight from below
  P.rotBox(ctx, 'wall2', w, t, L + 0.22, xc, yMid - ny * t / 2, zMid - nz * t / 2, { pitch });
  // NOTE: no flat stringer strip here — for the upper flight it would float at
  // the mid-landing height and read as an unexplained horizontal board.
}

export function stair(ctx, rng) {
  const { ox, oz, oy } = ctx;
  const Z = (z) => oz + z;
  const hole = { x0: ox - BAY, x1: ox + BAY, z0: Z(Z_START), z1: Z(Z_N) };
  const midY = oy + 2.1;

  // ---- shell (floor + ceiling cut around the shaft, solid north band) ----
  ctx._rng = () => 0.37;
  envelope(ctx, {
    southBands: 4,
    northFacade: 'solid',
    northOpenings: [{ from: -1.75, to: 1.75, top: 2.7 }],
    corridorTrim: false,
    floorHole: hole,
    ceilingHole: hole,
  });
  ctx._rng = null;
  corridorCeiling(ctx, rng, { lights: 5 });
  corridorTrims(ctx, [[-HALF_CHUNK + 0.3, -1.97], [1.97, HALF_CHUNK - 0.3]]);
  entrySurround(ctx);

  // ---- corridor-side dressing ------------------------------------------
  const zFaceCorr = oz + HALF;
  const zWallC = oz + CFG.northRoomWallCenter;
  ctx.bx('wall2', 1.3, 0.72, 0.04, ox - 4.6, oy + 1.7, zFaceCorr - 0.02);
  ctx.bx('paint', 1.18, 0.6, 0.05, ox - 4.6, oy + 1.7, zFaceCorr - 0.03);
  // blank plaque above the stairwell entrance (no text by design)
  ctx.bx('paint', 1.15, 0.34, 0.045, ox, oy + 2.98, zFaceCorr - 0.025);
  ctx.bx('wall2', 0.99, 0.22, 0.012, ox, oy + 2.98, zFaceCorr - 0.055);
  if (chance(rng, 0.7)) fireCabinet(ctx, { x: ox + 4.9, y: oy + 1.32, z: zFaceCorr, axis: 'x', normal: -1 });
  clock(ctx, { x: ox - 6.6, y: oy + 2.3, z: zFaceCorr - 0.02, axis: 'x', normal: -1 });
  ctx.cyl('metal', 0.014, 0.9, ox + 3.4, oy + 2.72, zWallC - 0.05, { axis: 'y', seg: 5 });

  // ---- stairwell bay walls ----------------------------------------------
  const yW0 = oy - 0.3, yW1 = oy + 3.9;          // exact storey, no overlap with neighbour chunks
  for (const sx of [-1, 1]) {
    wallRun(ctx, {
      axis: 'z', fixed: ox + sx * (BAY + T / 2), from: Z(1.80), to: Z(Z_N + T / 2 + 0.14),
      y0: yW0, y1: yW1, thickness: T, mat: sx < 0 ? 'wall' : 'wall2',
    });
  }
  // north wall with the tall half-landing window above the mid landing
  const zN = Z(Z_N + T / 2);
  const winY0 = oy + 2.18, winY1 = oy + 3.82;
  wallRun(ctx, {
    axis: 'x', fixed: zN, from: ox - BAY - T / 2 - 0.06, to: ox + BAY + T / 2 + 0.06,
    y0: yW0, y1: yW1, thickness: T, mat: 'wall',
    openings: [{ from: ox - 1.72, to: ox + 1.72, bottom: winY0, top: winY1 }],
  });
  windowBank(ctx, {
    axis: 'x', fixed: zN, from: ox - 1.70, to: ox + 1.70,
    bottom: winY0, top: winY1, normal: -1, cols: 3, rows: 2,
    frameW: 0.1, depth: T, bright: 1.06,
  });

  // wainscot + skirting in the stairwell (side walls and around the landing)
  const wainH = 1.15;
  for (const sx of [-1, 1]) {
    const x = ox + sx * BAY;
    ctx.bx('wood', 0.03, wainH, Z_N - Z_BAND_IN - 0.06, x - sx * 0.015, oy + wainH / 2 + 0.02, (Z(Z_BAND_IN) + Z(Z_N)) / 2);
    ctx.bx('dark2', 0.04, 0.09, Z_N - Z_BAND_IN - 0.06, x - sx * 0.02, oy + 0.045, (Z(Z_BAND_IN) + Z(Z_N)) / 2);
  }
  // trim on the room side of the entry wall
  for (const [a, b] of [[-1.95, -0.15], [0.15, 1.95]]) {
    ctx.bx('wood', b - a, 1.0, 0.03, ox + (a + b) / 2, oy + 0.52, Z(Z_BAND_IN) + 0.017);
  }
  // landing ceiling light (under the envelope ceiling slab)
  tubeLight(ctx, { x: ox, y: oy + H, z: Z(2.55), len: 1.5, yaw: Math.PI / 2 });
  // wall sconces above the half landing: they register in the real-light pool and
  // keep the shaft readable at high sun / night
  for (const sx of [-1, 1]) {
    const wx = ox + sx * (BAY - 0.12);
    // recessed wall-wash: a shallow emissive strip, no protruding baffle
    ctx.bx('lamp', 0.03, 0.42, 0.30, wx - sx * 0.02, oy + 3.15, Z(7.15), { color: [1.25, 1.18, 1.05] });
    ctx.fixture({ x: wx - sx * 0.24, y: oy + 3.15, z: Z(7.15), len: 0.5, kind: 'panel' });
  }

  // ---- flights ----------------------------------------------------------
  const xA = ox - (BAY + 0.06 + NOSE) / 2;   // flight A centre (spans wall .. centre slot)
  const xB = ox + (BAY + 0.06 + NOSE) / 2;
  const wStep = BAY + 0.06 - NOSE;           // 2.16
  flight(ctx, {
    ox, oy, xc: xA, w: wStep, dir: 1, yBase: oy, zStart: Z(Z_START), innerSide: 1,
    wallX: ox - BAY,
  });
  flight(ctx, {
    ox, oy, xc: xB, w: wStep, dir: -1, yBase: midY, zStart: Z(Z_MID0), innerSide: -1,
    wallX: ox + BAY,
  });

  // ---- mid landing ------------------------------------------------------
  // EXPERIMENT: mid landing hidden
  ctx.bx('floor2', BAY * 2 + 0.1, 0.34, Z_MID1 - Z_MID0, ox, midY - 0.17, Z((Z_MID0 + Z_MID1) / 2), { walk: true });
  ctx.bx('dark2', BAY * 2 + 0.1, 0.025, 0.08, ox, midY + 0.012, Z(Z_MID1 - 0.04));
  // guard rail across the open north edge
  railing(ctx, {
    x0: ox - BAY + 0.06, z0: Z(Z_MID1 - 0.08), x1: ox + BAY - 0.06, z1: Z(Z_MID1 - 0.08),
    y: midY, h: 1.05,
  });

  // ---- ground floor: bottom the shaft so it is not an open pit ----------
  if (ctx.f === 0) {
    ctx.bx('floor', BAY * 2 + 0.02, 0.3, Z_N - Z_START, ox, oy - 0.15, Z((Z_START + Z_N) / 2), { walk: true });
    // clutter in the under-stair pocket
    P.cardboardStack(ctx, { x: ox + 1.25, y: oy, z: Z(7.0), n: 2 });
    P.bucket(ctx, { x: ox + 0.75, y: oy, z: Z(7.5), r: 0.18, h: 0.32 });
    ctx.bx('dark2', 0.02, 0.35, 0.34, ox + 1.9, oy + 0.23, Z(5.9));
  }

  // ---- landing details --------------------------------------------------
  fireCabinet(ctx, { x: ox - BAY, y: oy + 1.35, z: Z(2.35), axis: 'z', normal: 1 });
  bin(ctx, { x: ox + 1.5, y: oy, z: Z(2.0), r: 0.17, h: 0.5 });
  P.bucket(ctx, { x: ox - 1.45, y: oy, z: Z(2.02), r: 0.17, h: 0.3, yaw: 0.5 });
  P.chair(ctx, { x: ox + 0.95, y: oy, z: Z(2.5), yaw: 2.35, solid: false });
  vent(ctx, { x: ox - 1.2, y: oy + H, z: Z(2.1), w: 0.5, d: 0.5 });
  // small blank plaque over the entry on the stair side
  ctx.bx('paint', 0.95, 0.5, 0.045, ox, oy + 2.95, Z(Z_BAND_IN) + 0.06);
  ctx.bx('wall2', 0.79, 0.38, 0.012, ox, oy + 2.95, Z(Z_BAND_IN) + 0.085);

  return ctx;
}

export const builders = { stair };
