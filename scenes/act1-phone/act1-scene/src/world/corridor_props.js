// corridor_props.js — extra "lived-in" dressing for the corridor (world-core).
//
// Called by the Lead from corridor.js after corridorDetails, e.g.:
//   import { dressCorridorExtra } from './corridor_props.js';
//   dressCorridorExtra(ctx, rng, { doors: [{from:-1.0,to:1.6}, ...] });
//
// Rules: world coords from ctx.ox/oz/oy; corridor inner faces at oz ± 1.55;
// everything hugs the walls so the central 1.4 m walking lane stays clear;
// no text/sign glyphs anywhere (blank plates/frames only); cheap merged props.
import {
  clock, speaker, fireCabinet, domeCamera, plant, bin,
  chance, range,
} from './kit.js';
import * as P from './props.js';
import { placeProfile, softPanel } from './profiles.js';

const HALF = 1.55;
const H = 3.35;

// ---------------------------------------------------------------------------
// small primitive dressings (world coords, no colliders — all against walls)
// ---------------------------------------------------------------------------

const shoeSole = softPanel(.106,.024,.25,.044,.006);
const shoeUpper = softPanel(.096,.065,.188,.044,.027);
const heelCollar = softPanel(.063,.008,.065,.028,.003);
function shoe(ctx, x, y, z, yaw, sole = 'dark2', upper = 'paint') {
  const s = Math.sin(yaw), c = Math.cos(yaw);
  placeProfile(ctx,sole,shoeSole,x,y+.012,z,{yaw});
  placeProfile(ctx,upper,shoeUpper,x-s*.012,y+.048,z-c*.012,{yaw,pitch:-.11});
  placeProfile(ctx,'wall2',heelCollar,x+s*.038,y+.083,z+c*.038,{yaw,pitch:-.11});
}

/** 2–3 pairs of shoes / slippers left outside a door (non-blocking, hugging the wall) */
export function shoesAt(ctx, x, z, rng, n = null) {
  const count = n ?? (2 + Math.floor(rng() * 2));
  const r0 = rng();
  for (let i = 0; i < count; i++) {
    const px = x + (i - (count - 1) / 2) * 0.36 + (rng() - 0.5) * 0.08;
    const pz = z + (rng() - 0.5) * 0.14;
    const yaw = (r0 - 0.5) * 0.5 + (rng() - 0.5) * 0.35;
    const spread = 0.075 + rng() * 0.02;
    shoe(ctx, px - spread, ctx.oy, pz, yaw);
    shoe(ctx, px + spread, ctx.oy, pz + (rng() - 0.5) * 0.03, yaw + 0.05);
  }
}

/** blank framed notice board on a wall (axis 'x' = wall plane z = const) */
function noticeBoard(ctx, x, y, z, w, h, frame = 'paint', panel = 'wall2') {
  ctx.bx(frame, w, h, 0.045, x, y, z);
  ctx.bx(panel, w * 0.84, h * 0.82, 0.012, x, y, z - 0.03);
}

/** closed double door with transom + kick plates + blank number plate
 *  (a fake door face applied to the corridor's north wall: no collider needed) */
function closedDoubleDoor(ctx, x, zFace, rng) {
  const oy = ctx.oy;
  const W = 1.9, Hd = 2.15;
  const zc = zFace - 0.02;                 // surround centre (half buried in wall)
  // painted surround
  ctx.bx('paint', 0.13, Hd + 0.06, 0.34, x - W / 2 - 0.065, oy + Hd / 2, zc);
  ctx.bx('paint', 0.13, Hd + 0.06, 0.34, x + W / 2 + 0.065, oy + Hd / 2, zc);
  ctx.bx('paint', W + 0.26, 0.13, 0.34, x, oy + Hd + 0.065, zc);
  // transom window above
  ctx.bx('glass', W, 0.42, 0.05, x, oy + Hd + 0.32, zFace - 0.05);
  ctx.bx('metal', W, 0.05, 0.08, x, oy + Hd + 0.11, zFace - 0.05);
  ctx.bx('metal', W, 0.05, 0.08, x, oy + Hd + 0.53, zFace - 0.05);
  // two leaves
  const leaf = W / 2 - 0.02;
  for (const s of [-1, 1]) {
    const lx = x + s * (leaf / 2 + 0.008);
    ctx.bx('paint', leaf - 0.03, Hd - 0.08, 0.055, lx, oy + (Hd - 0.08) / 2, zFace - 0.045);
    ctx.bx('metal', leaf - 0.10, 0.20, 0.025, lx, oy + 0.16, zFace - 0.078);      // kick plate
    ctx.bx('metal', 0.10, 0.022, 0.03, lx, oy + 1.02, zFace - 0.08);              // handle
    ctx.bx('dark2', leaf * 0.34, 0.30, 0.022, lx, oy + Hd * 0.66, zFace - 0.077); // small vision panel
  }
  ctx.bx('dark2', W + 0.04, 0.022, 0.30, x, oy + 0.012, zFace - 0.14);            // threshold
  // blank room-number plate (no text by design)
  ctx.bx('paint', 0.62, 0.26, 0.05, x, oy + Hd + 0.78, zFace - 0.03);
  ctx.bx('wall2', 0.50, 0.16, 0.012, x, oy + Hd + 0.78, zFace - 0.058);
  if (chance(rng, 0.6)) {
    // faint light line under the closed leaves
    ctx.bx('lamp', W - 0.2, 0.014, 0.012, x, oy + 0.022, zFace - 0.078, { color: [0.35, 0.35, 0.33] });
  }
}

/** wall-mounted split-AC unit near the ceiling */
function wallAc(ctx, x, zWall, yaw = 0) {
  const oy = ctx.oy;
  const y = oy + H - 0.55;
  ctx.bx('paint', 0.92, 0.30, 0.22, x, y, zWall - 0.11, { yaw });
  ctx.bx('wall2', 0.86, 0.05, 0.18, x, y + 0.16, zWall - 0.11, { yaw });
  ctx.bx('dark2', 0.78, 0.10, 0.03, x, y - 0.09, zWall - 0.22, { yaw });
  for (let i = 0; i < 4; i++) ctx.bx('metal', 0.74, 0.014, 0.02, x, y - 0.055 + i * 0.028, zWall - 0.225);
  // condensate pipe down the wall
  ctx.cyl('wall2', 0.016, 1.2, x + 0.5, y - 0.75, zWall - 0.05, { seg: 5 });
}

/** exposed conduit along the wall with junction boxes */
function conduitRun(ctx, x, zWall, rng) {
  const oy = ctx.oy;
  const y = oy + H - 0.28;
  const len = range(rng, 4.5, 7.5);
  ctx.cylBetween('metal', 0.035, [x - len / 2, y, zWall - 0.16], [x + len / 2, y - 0.04, zWall - 0.16], { seg: 6 });
  const n = 2 + Math.floor(rng() * 2);
  for (let i = 0; i < n; i++) {
    const jx = x - len / 2 + (i + 0.5) * (len / n);
    ctx.bx('metal', 0.20, 0.26, 0.11, jx, y - 0.02, zWall - 0.13);
    ctx.bx('dark2', 0.13, 0.05, 0.02, jx, y - 0.02, zWall - 0.19);
  }
  // a few sagging cable ties between boxes
  ctx.cylBetween('dark2', 0.012, [x - len / 2, y - 0.10, zWall - 0.19], [x - len / 6, y - 0.16, zWall - 0.19], { seg: 4 });
  ctx.cylBetween('dark2', 0.012, [x - len / 6, y - 0.16, zWall - 0.19], [x + len / 6, y - 0.10, zWall - 0.19], { seg: 4 });
}

// ---------------------------------------------------------------------------
// main entry
// ---------------------------------------------------------------------------
/**
 * Add the lived-in corridor layer. opts:
 *   doors:   [{from,to}] relative-to-ox door/opening spans to avoid (and to
 *            place shoes beside) — pass envelope's northOpenings.
 *   blocked: [[from,to]] extra relative spans to keep clear (from the Lead's
 *            corridorDetails, if any).
 *   salt:    number, tweaks the deterministic variation.
 *   density: 0..1 (default 1) — scale how many groups are attempted.
 */
export function dressCorridorExtra(ctx, rng, opts = {}) {
  const { ox, oz, oy } = ctx;
  const zN = oz + HALF;             // north wall inner face (room side)
  const zS = oz - HALF;             // south glass side inner face
  const x0 = ox - 12 + 1.6, x1 = ox + 12 - 1.6;
  const density = opts.density ?? 1;
  const rel = (x) => x - ox;

  // free-span picker that avoids the doors + known occupied spans
  const blocked = [];
  for (const d of opts.doors || []) blocked.push([ox + d.from - 0.35, ox + d.to + 0.35]);
  for (const b of opts.blocked || []) blocked.push([ox + b[0], ox + b[1]]);
  const isFree = (a, b) => {
    if (a < x0 || b > x1) return false;
    for (const [u, v] of blocked) if (b > u && a < v) return false;
    return true;
  };
  const pick = (w, tries = 12) => {
    for (let i = 0; i < tries; i++) {
      const c = range(rng, x0 + w / 2, x1 - w / 2);
      if (isFree(c - w / 2 - 0.25, c + w / 2 + 0.25)) return c;
    }
    return null;
  };
  const roll = (p) => chance(rng, p * density);

  // ---- shoes / slippers outside the doors (ref: shoes line the corridor) ----
  for (const d of opts.doors || []) {
    if (!roll(0.85)) continue;
    const side = rng() < 0.5 ? -1 : 1;
    const sx = ox + (side < 0 ? d.from : d.to) + side * 0.55;
    if (sx < x0 + 0.4 || sx > x1 - 0.4) continue;
    shoesAt(ctx, sx, zN - 0.24, rng);
  }
  // a couple of stray pairs further down the wall
  if (roll(0.5)) {
    const x = pick(0.9);
    if (x !== null) shoesAt(ctx, x, zN - 0.24, rng, 2);
  }

  // ---- notice boards (blank frames) ---------------------------------------
  const nb = chance(rng, 0.75) ? 1 + Math.floor(rng() * 2) : 0;
  for (let i = 0; i < nb; i++) {
    const x = pick(1.7);
    if (x === null) continue;
    noticeBoard(ctx, x, oy + range(rng, 1.55, 1.9), zN - 0.055, range(rng, 0.85, 1.6), range(rng, 0.55, 0.85));
  }

  // ---- bench and/or chair against the wall -------------------------------
  if (roll(0.45)) {
    const x = pick(1.9);
    if (x !== null) P.bench(ctx, { x, y: oy, z: zN - 0.25, len: 1.7, yaw: 0 });
  } else if (roll(0.55)) {
    const x = pick(0.7);
    if (x !== null) P.chair(ctx, { x, y: oy, z: zN - 0.24, yaw: 0 }); // A3：靠墙椅子也要有碰撞盒
  }

  // ---- plant (window-side corner, off the lane) --------------------------
  if (roll(0.4)) {
    const x = pick(0.8);
    if (x !== null) plant(ctx, { x, y: oy, z: zN - 0.40, scale: range(rng, 0.85, 1.1), rng });
  }

  // ---- wall fixtures ------------------------------------------------------
  if (roll(0.35)) {
    const x = pick(0.6);
    if (x !== null) fireCabinet(ctx, { x, y: oy + 1.35, z: zN, axis: 'x', normal: -1 });
  }
  if (roll(0.3)) {
    const x = pick(0.9);
    if (x !== null) clock(ctx, { x, y: oy + 2.32, z: zN + 0.02, axis: 'x', normal: -1 });
  }
  if (roll(0.3)) {
    const x = pick(0.7);
    if (x !== null) speaker(ctx, { x, y: oy + 2.5, z: zN, axis: 'x', normal: -1 });
  }
  if (roll(0.35)) {
    const x = pick(0.5);
    if (x !== null) domeCamera(ctx, { x, y: oy + H - 0.06, z: oz - HALF + 0.34 });
  }
  if (roll(0.35)) {
    const x = pick(1.0);
    if (x !== null) wallAc(ctx, x, zN);
  }
  if (roll(0.4)) {
    const x = pick(1.0);
    if (x !== null) conduitRun(ctx, x, zN, rng);
  }

  // ---- mop / bucket cluster in a dark corner (one per few chunks) --------
  if (roll(0.28)) {
    const side = rng() < 0.5 ? -1 : 1;
    const cx2 = ox + side * (12 - 2.0 + rng() * 0.9);
    P.mopCart(ctx, { x: cx2, y: oy, z: zN - 0.42, yaw: side > 0 ? 2.6 : 0.5 });
    if (roll(0.7)) P.bucket(ctx, { x: cx2 - side * 0.55, y: oy, z: zN - 0.3, r: 0.17, h: 0.3, yaw: rng() * 3 });
    if (roll(0.5)) bin(ctx, { x: cx2 + side * 0.5, y: oy, z: zN - 0.34 });
  }

  // ---- occasional closed double door with transom + blank plate ----------
  if (roll(0.22)) {
    const x = pick(2.3);
    if (x !== null) closedDoubleDoor(ctx, x, zN, rng);
  }

  return ctx;
}

export default dressCorridorExtra;

// ---------------------------------------------------------------------------
// warm the module once at load (JIT + prop cache) so the first corridor chunk
// of a session does not pay a ~4-5 ms cold call.
// ---------------------------------------------------------------------------
const WARM_CTX = {
  ox: 12, oz: 12, oy: 0,
  bx() { }, bxBottom() { }, cyl() { }, cylBetween() { }, sphere() { },
  geo() { }, collider() { }, fixture() { }, window() { },
};
try { dressCorridorExtra(WARM_CTX, mulberry32(0x5eed1234), { doors: [{ from: -1.6, to: 1.6 }] }); } catch (e) { /* non-fatal */ }
