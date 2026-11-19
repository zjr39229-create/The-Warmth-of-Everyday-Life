// rooms.js — side-room content: the teaching classroom (emotional centre) and a
// chance-based cluttered storage room. Owned by world-core.
//
// New "endless slab" layout (see lead brief): the shell (floor/ceiling slabs,
// south glass facade, north glass facade, corridor north wall, side seals) is
// built by envelope(); a room owns the band z ∈ [oz+1.83, oz+11.62] behind it.
// Interior x spans ox ± 11.72 (inner faces of the envelope side seals).
import { CFG } from '../config.js';
import {
  wallRun, windowBank, ledPanel, tubeLight, plaque, clock, speaker, fireCabinet,
  domeCamera, vent, pipeRun, chance, range, fract,
} from './kit.js';
import {
  envelope, corridorCeiling, HALF, H, T, Z_BAND_IN, Z_FACADE_IN, HALF_CHUNK,
} from './corridor.js';
import * as P from './props.js';

const CH = CFG.chunk;
export const ROOM_X = HALF_CHUNK - T;   // 11.72: interior face of the side seals

// ---------------------------------------------------------------------------
// local helpers
// ---------------------------------------------------------------------------

/** thin trim band running along a wall's interior face */
function trimRun(ctx, mat, axis, facePos, normal, from, to, yBottom, h, t = 0.03) {
  if (to - from <= 0.02 || h <= 0.01) return;
  const c = (from + to) / 2, len = to - from;
  const off = normal * (t / 2 + 0.002);
  if (axis === 'x') ctx.bx(mat, len, h, t, c, yBottom + h / 2, facePos + off);
  else ctx.bx(mat, t, h, len, facePos + off, yBottom + h / 2, c);
}

/** framed blank notice board / plaque, panel facing `normal` */
function notice(ctx, o) {
  const { axis, facePos, normal, u, y, w, h, frame = 'paint', panel = 'wall2' } = o;
  const t = 0.045;
  const fpos = facePos + normal * (t / 2 + 0.002);
  const ppos = facePos + normal * (t + 0.006);
  if (axis === 'x') {
    ctx.bx(frame, w, h, t, u, y, fpos);
    ctx.bx(panel, w * 0.84, h * 0.82, 0.012, u, y, ppos);
  } else {
    ctx.bx(frame, t, h, w, fpos, y, u);
    ctx.bx(panel, 0.012, h * 0.82, w * 0.84, ppos, y, u);
  }
}

/** heavy painted doorway surround around a hole in a wall (axis 'x') */
function doorSurround(ctx, o) {
  const { axis, fixed, u, width, height, y, depth = 0.44, mat = 'paint' } = o;
  const jw = 0.17;
  if (axis === 'x') {
    ctx.bx(mat, jw, height + 0.02, depth, u - width / 2 - jw / 2 + 0.02, y + height / 2, fixed);
    ctx.bx(mat, jw, height + 0.02, depth, u + width / 2 + jw / 2 - 0.02, y + height / 2, fixed);
    ctx.bx(mat, width + jw * 2, jw, depth, u, y + height + jw / 2, fixed);
    ctx.bx('dark2', width, 0.022, 0.34, u, y + 0.011, fixed);
  } else {
    ctx.bx(mat, depth, height + 0.02, jw, fixed, y + height / 2, u - width / 2 - jw / 2 + 0.02);
    ctx.bx(mat, depth, height + 0.02, jw, fixed, y + height / 2, u + width / 2 + jw / 2 - 0.02);
    ctx.bx(mat, depth, jw, width + jw * 2, fixed, y + height + jw / 2, u);
    ctx.bx('dark2', 0.34, 0.022, width, fixed, y + 0.011, u);
  }
}

/** door leaf hinged at (hx,hz), extending toward (dx,dz) in the XZ plane */
function doorLeaf(ctx, o) {
  const { hx, hz, len, h, y, dx, dz, thick = 0.055 } = o;
  const L = Math.hypot(dx, dz) || 1;
  const ux = dx / L, uz = dz / L;
  const yaw = Math.atan2(-uz, ux);
  const nx = -uz, nz = ux;
  const point = (u, v, offset) => [hx+ux*u+nx*offset, y+v, hz+uz*u+nz*offset];
  const slab = (mat, w, height, d, u, v, off = 0) =>
    ctx.bx(mat,w,height,d,...point(u,v,off),{ yaw });
  const top = h-.05, side = len*.29, pane = len-2*side;
  const sill = h*.53, head = h*.85, mid = (sill+head)/2;

  // The borrowed light is a real aperture in the leaf. The glazing bead is
  // slightly proud of both faces, with enough depth to catch grazing light.
  slab('paint',len,sill,thick,len/2,sill/2);
  slab('paint',len,top-head,thick,len/2,(top+head)/2);
  for (const u of [side/2,len-side/2]) slab('paint',side,head-sill,thick,u,mid);
  slab('glass',pane,head-sill,.007,len/2,mid);
  for (const u of [side,len-side]) slab('metal',.022,head-sill,.069,u,mid);
  for (const v of [sill,head]) slab('metal',pane+.022,.022,.069,len/2,v);
  for (const sign of [-1,1]) {
    const hand = len-.11;
    const socket = point(hand,1.02,sign*(thick/2+.009));
    const bend = point(hand,1.02,sign*.084);
    ctx.cylBetween('metal',.040,point(hand,1.02,sign*.027),socket,{seg:16});
    ctx.cylBetween('metal',.014,socket,bend,{seg:12});
    ctx.cylBetween('metal',.016,bend,point(hand-.124,1.02,sign*.084),{seg:12});
  }
  for (const v of [.24,top-.27]) {
    ctx.cyl('metal',.017,.11,...point(.013,v,thick/2),{seg:12});
  }
}

/** free-standing white AC cabinet with a dark grille */
function acCabinet(ctx, o) {
  const { x, y, z, yaw = 0 } = o;
  ctx.bx('paint', 0.52, 1.92, 0.36, x, y + 0.96, z, { yaw });
  ctx.bx('wall2', 0.46, 0.03, 0.30, x, y + 1.90, z, { yaw });
  ctx.bx('dark2', 0.34, 0.62, 0.02, x, y + 1.5, z + 0.19, { yaw });
  for (let i = 0; i < 4; i++) ctx.bx('metal', 0.3, 0.02, 0.03, x, y + 1.24 + i * 0.12, z + 0.195, { yaw });
  ctx.collider(x, y + 0.96, z, 0.56, 1.92, 0.4, 0, true, false);
}

/** corridor trims, segmented around the door openings */
function corridorTrims(ctx, o) {
  const { ox, oz, oy } = ctx;
  const segs = o.segs || [[-HALF_CHUNK + 0.3, HALF_CHUNK - 0.3]];
  const zCorrS = oz - HALF;             // south inner face
  const zCorrN = oz + HALF;             // north inner face
  trimRun(ctx, 'wood', 'x', zCorrS, 1, ox - HALF_CHUNK + 0.3, ox + HALF_CHUNK - 0.3, oy + 0.05, 0.9, 0.035);
  trimRun(ctx, 'dark2', 'x', zCorrS, 1, ox - HALF_CHUNK + 0.3, ox + HALF_CHUNK - 0.3, oy + 0, 0.085, 0.045);
  for (const [a, b] of segs) {
    trimRun(ctx, 'wood', 'x', zCorrN, -1, ox + a, ox + b, oy + 0.05, 0.9, 0.035);
    trimRun(ctx, 'dark2', 'x', zCorrN, -1, ox + a, ox + b, oy + 0, 0.085, 0.045);
  }
}

/** wainscot + skirting on the room's side walls (x = ox ± ROOM_X) */
function sideWainscot(ctx, o) {
  const { ox, oz, oy } = ctx;
  const z0 = oz + Z_BAND_IN + 0.1, z1 = oz + Z_FACADE_IN - 0.1;
  for (const sx of [-1, 1]) {
    const x = ox + sx * ROOM_X;
    const n = -sx;
    const skip = (sx === -1 && o.westSkip) || null;
    const runs = skip ? [[z0, skip[0]], [skip[1], z1]] : [[z0, z1]];
    for (const [a, b] of runs) {
      if (b - a < 0.1) continue;
      trimRun(ctx, 'wood', 'z', x, n, a, b, oy + 0.02, 1.0, 0.03);
    }
    trimRun(ctx, 'dark2', 'z', x, n, z0 - 0.05, z1 + 0.05, oy + 0.0, 0.09, 0.045);
  }
}

// ===========================================================================
//  CLASSROOM
// ===========================================================================
export function classroom(ctx, rng) {
  const { ox, oz, oy } = ctx;
  const X0 = ox - ROOM_X, X1 = ox + ROOM_X;   // room interior west/east faces
  const Z0 = oz + Z_BAND_IN, Z1 = oz + Z_FACADE_IN;
  const ZM = oz + 6.72;                        // room centre line
  ctx._rng = rng;

  // ---- shell ------------------------------------------------------------
  const DOOR_A = -4.0, DOOR_B = 4.0, DOOR_W = 2.4, DOOR_H = 2.42;
  // constant rng for the facade: no random blind slats (cheap + uniform bays)
  ctx._rng = () => 0.31;
  envelope(ctx, {
    southBands: 3,
    northBands: 3,
    northOpenings: [
      { from: DOOR_A - DOOR_W / 2, to: DOOR_A + DOOR_W / 2, top: DOOR_H },
      { from: DOOR_B - DOOR_W / 2, to: DOOR_B + DOOR_W / 2, top: DOOR_H },
    ],
    corridorTrim: false,
  });
  ctx._rng = null;
  corridorCeiling(ctx, rng, { lights: 5 });

  const zWall = oz + CFG.northRoomWallCenter;
  const zFaceCorr = oz + HALF;
  const zFaceRoom = oz + Z_BAND_IN;

  // corridor trims, interrupted by the two wide doors
  corridorTrims(ctx, {
    segs: [
      [-HALF_CHUNK + 0.3, DOOR_A - DOOR_W / 2 - 0.22],
      [DOOR_A + DOOR_W / 2 + 0.22, DOOR_B - DOOR_W / 2 - 0.22],
      [DOOR_B + DOOR_W / 2 + 0.22, HALF_CHUNK - 0.3],
    ],
  });
  // door surrounds + leaves
  doorSurround(ctx, { axis: 'x', fixed: zWall, u: ox + DOOR_A, width: DOOR_W, height: DOOR_H, y: oy });
  doorSurround(ctx, { axis: 'x', fixed: zWall, u: ox + DOOR_B, width: DOOR_W, height: DOOR_H, y: oy });
  // door A: left leaf open into the room, right leaf ajar
  doorLeaf(ctx, { hx: ox + DOOR_A - DOOR_W / 2 + 0.03, hz: zFaceRoom, len: 1.17, h: DOOR_H, y: oy, dx: Math.cos(-1.62), dz: Math.sin(1.62) });
  doorLeaf(ctx, { hx: ox + DOOR_A + DOOR_W / 2 - 0.03, hz: zFaceRoom, len: 1.17, h: DOOR_H, y: oy, dx: -Math.cos(0.42), dz: Math.sin(0.42) });
  // door B: left leaf ajar, right leaf open against the wall
  doorLeaf(ctx, { hx: ox + DOOR_B - DOOR_W / 2 + 0.03, hz: zFaceRoom, len: 1.17, h: DOOR_H, y: oy, dx: Math.cos(0.62), dz: Math.sin(0.62) });
  doorLeaf(ctx, { hx: ox + DOOR_B + DOOR_W / 2 - 0.03, hz: zFaceRoom, len: 1.17, h: DOOR_H, y: oy, dx: -Math.cos(1.50), dz: Math.sin(1.50) });

  // corridor dressing (avoid the doors)
  notice(ctx, { axis: 'x', facePos: zFaceCorr, normal: -1, u: ox - 9.3, y: oy + 1.68, w: 1.5, h: 0.92 });
  notice(ctx, { axis: 'x', facePos: zFaceCorr, normal: -1, u: ox - 1.0, y: oy + 1.72, w: 1.05, h: 0.72 });
  notice(ctx, { axis: 'x', facePos: zFaceCorr, normal: -1, u: ox + 8.6, y: oy + 1.7, w: 1.3, h: 0.8 });
  if (chance(rng, 0.7)) fireCabinet(ctx, { x: ox + 7.4, y: oy + 1.32, z: zFaceCorr, axis: 'x', normal: -1 });
  domeCamera(ctx, { x: ox + 1.2, y: oy + H - 0.06, z: oz - HALF + 0.32 });
  P.wasteBin(ctx, { x: ox + 9.9, y: oy, z: oz + 1.05, r: 0.17, h: 0.46 });

  // ---- room trims -------------------------------------------------------
  sideWainscot(ctx, { westSkip: [ZM - 5.7, ZM + 5.7] });
  // room side of the south wall
  for (const seg of [[X0 + 0.15, ox + DOOR_A - DOOR_W / 2 - 0.22], [ox + DOOR_A + DOOR_W / 2 + 0.22, ox + DOOR_B - DOOR_W / 2 - 0.22], [ox + DOOR_B + DOOR_W / 2 + 0.22, X1 - 0.15]]) {
    trimRun(ctx, 'wood', 'x', Z0, 1, seg[0], seg[1], oy + 0.02, 0.95, 0.03);
    trimRun(ctx, 'dark2', 'x', Z0, 1, seg[0], seg[1], oy + 0.0, 0.09, 0.045);
  }
  // trim under the north glass wall (sill band)
  trimRun(ctx, 'wood', 'x', Z1, -1, X0 + 0.2, X1 - 0.2, oy + 0.02, 0.72, 0.035);
  trimRun(ctx, 'dark2', 'x', Z1, -1, X0 + 0.05, X1 - 0.05, oy + 0.0, 0.09, 0.045);

  // ---- teaching front (west wall) --------------------------------------
  const platD = 1.4, platW = 5.6;
  ctx.bx('wood', platD, 0.16, platW, X0 + platD / 2, oy + 0.08, ZM, { walk: true });
  ctx.bx('dark2', 0.05, 0.022, platW, X0 + platD - 0.02, oy + 0.17, ZM);
  P.blackboard(ctx, { x: X0, y: oy + 1.55, z: ZM, w: 4.2, h: 1.35, axis: 'z', normal: 1, panels: 3 });
  // flanking display boards so the wide teaching wall reads as a front
  notice(ctx, { axis: 'z', facePos: X0, normal: 1, u: ZM - 4.3, y: oy + 1.55, w: 2.2, h: 1.15 });
  notice(ctx, { axis: 'z', facePos: X0, normal: 1, u: ZM + 4.3, y: oy + 1.55, w: 2.2, h: 1.15 });
  P.projectorScreen(ctx, { x: X0, y: oy + 2.58, z: ZM, w: 3.2, drop: 0.52, axis: 'z', normal: 1 });
  clock(ctx, { x: X0 + 0.01, y: oy + 2.80, z: ZM + 2.95, axis: 'z', normal: 1 });
  speaker(ctx, { x: X0, y: oy + 2.62, z: ZM - 2.6, axis: 'z', normal: 1 });
  P.teacherDesk(ctx, { x: X0 + 0.82, y: oy + 0.16, z: ZM - 1.85, yaw: Math.PI / 2, w: 1.55, depth: 0.72 });
  P.chair(ctx, { x: X0 + 0.33, y: oy + 0.16, z: ZM - 1.8, yaw: -Math.PI / 2 });
  P.podium(ctx, { x: X0 + 0.78, y: oy + 0.16, z: ZM + 1.55, yaw: -Math.PI / 2 });

  // ---- student desks ----------------------------------------------------
  const rows = 7;
  const rowPitch = 2.7;
  const row0 = X0 + 2.6;                  // front edge of desk row 0
  const blockA = { z: oz + 4.30, len: 3.5 };
  const blockB = { z: oz + 8.75, len: 3.5 };
  const knockedRows = [[2, 0, 1], [5, 1, 4], [7, 0, 3]];
  for (let r = 0; r < rows; r++) {
    const front = row0 + r * rowPitch;
    const jz = (rng() - 0.5) * 0.10;
    const jy = (rng() - 0.5) * 0.02;
    for (let bi = 0; bi < 2; bi++) {
      // 门洞净空：教室门在 ox±4（宽 2.4）；正对门的学生桌会挡住'从房间出门'的路径
      // （真实 walk bot 就卡在 door B 前的长桌边，玩家也会被桌角拌住）。
      const deskX = front + 0.3;
      if (Math.abs(deskX - (ox + 4)) < 1.8 || Math.abs(deskX - (ox - 4)) < 1.8) continue;
      const blk = bi === 0 ? blockA : blockB;
      const knocked = [];
      for (const k of knockedRows) if (k[0] === r && k[1] === bi) knocked.push(k[2]);
      P.longDesk(ctx, {
        x: front + 0.3, y: oy, z: blk.z + jz, yaw: Math.PI / 2 + jy,
        len: blk.len, depth: 0.6, chairs: 5, knocked, irregular: 0.35,
      });
    }
  }
  // chair knocked into the middle aisle (story beat)
  P.chair(ctx, { x: ox - 3.3, y: oy, z: oz + 6.5, yaw: 1.15, pitch: -1.58, roll: 0.06, solid: false });

  // ---- rear of the room (east) -----------------------------------------
  P.shelf(ctx, { x: X1 - 0.23, y: oy, z: oz + 4.4, yaw: Math.PI / 2, w: 2.5, h: 2.05, d: 0.42, levels: 4 });
  notice(ctx, { axis: 'z', facePos: X1, normal: -1, u: oz + 10.3, y: oy + 1.72, w: 1.9, h: 0.9 });
  P.chairStack(ctx, { x: X1 - 0.95, y: oy, z: oz + 10.9, yaw: Math.PI / 2, n: 2 });
  P.cardboardStack(ctx, { x: X1 - 0.8, y: oy, z: Z0 + 1.15, n: 3 });
  P.bench(ctx, { x: ox + 8.6, y: oy, z: Z0 + 0.92, yaw: Math.PI / 2, len: 1.7 });
  P.waterCooler(ctx, { x: ox + 6.4, y: oy, z: Z0 + 0.55, yaw: Math.PI });
  acCabinet(ctx, { x: ox - 1.4, y: oy, z: Z1 - 0.32 });
  for (const x of [ox - 8.2, ox + 2.0]) {
    P.radiator(ctx, { x, y: oy, z: Z1 - 0.12, w: 1.5, axis: 'x', normal: -1 });
  }

  // ---- curtains along the north glass wall ------------------------------
  for (const xe of [-11.35, -3.98, 3.98, 11.35]) {
    P.curtainFold(ctx, { x: ox + xe, y: oy, z: Z1, h: 3.12, w: 1.35, axis: 'x', normal: -1, folds: 4, seed: xe * 0.37 });
  }

  // ---- ceiling kit ------------------------------------------------------
  const darker = chance(rng, 0.26);
  let li = 0;
  // 6 columns x 2 rows = 12 panels: the outer columns sit close to the teaching
  // wall and the rear wall so the lamp pool always has a near fixture at both ends
  for (const z of [oz + 4.30, oz + 8.75]) {
    for (const xe of [-9.52, -5.7, -1.9, 1.9, 5.7, 9.52]) {
      li++;
      if (darker && li % 3 === 0) continue;
      ledPanel(ctx, { x: ox + xe, y: oy + H, z, w: 1.18, d: 0.62, b: range(rng, 0.95, 1.25) });
    }
  }
  // illuminated tube over the teaching wall (wall-wash near the blackboard)
  tubeLight(ctx, { x: X0 + 0.30, y: oy + 3.02, z: ZM, len: 4.3, yaw: Math.PI / 2 });
  P.ceilingFan(ctx, { x: ox - 5.4, y: oy + H, z: ZM, r: 0.78, yaw: range(rng, 0, 3) });
  P.ceilingFan(ctx, { x: ox + 2.4, y: oy + H, z: ZM, r: 0.78, yaw: range(rng, 0, 3) });
  P.projector(ctx, { x: ox - 4.6, y: oy + H, z: ZM, yaw: Math.PI / 2, drop: 0.42 });
  vent(ctx, { x: ox - 10.2, y: oy + H, z: oz + 3.2, w: 0.6, d: 0.6 });

  return ctx;
}

// ===========================================================================
//  STORAGE / UTILITY ROOM variant (chance based)
// ===========================================================================
export function storageRoom(ctx, rng) {
  const { ox, oz, oy } = ctx;
  const X0 = ox - ROOM_X, X1 = ox + ROOM_X;
  const Z0 = oz + Z_BAND_IN, Z1 = oz + Z_FACADE_IN;
  ctx._rng = rng;

  const D = 1.6, DW = 1.6, DH = 2.3;
  ctx._rng = () => 0.31;
  envelope(ctx, {
    southBands: 3,
    northBands: 2,
    northOpenings: [{ from: D - DW / 2, to: D + DW / 2, top: DH }],
    corridorTrim: false,
  });
  ctx._rng = null;
  corridorCeiling(ctx, rng, { lights: 4 });

  const zWall = oz + CFG.northRoomWallCenter;
  const zFaceCorr = oz + HALF;
  const zFaceRoom = oz + Z_BAND_IN;
  corridorTrims(ctx, {
    segs: [
      [-HALF_CHUNK + 0.3, D - DW / 2 - 0.22],
      [D + DW / 2 + 0.22, HALF_CHUNK - 0.3],
    ],
  });
  doorSurround(ctx, { axis: 'x', fixed: zWall, u: ox + D, width: DW, height: DH, y: oy });
  doorLeaf(ctx, { hx: ox + D + DW / 2 - 0.03, hz: zFaceRoom, len: DW - 0.06, h: DH, y: oy, dx: -Math.cos(0.9), dz: Math.sin(0.9) });
  notice(ctx, { axis: 'x', facePos: zFaceCorr, normal: -1, u: ox - 6.2, y: oy + 1.7, w: 1.4, h: 0.85 });
  clock(ctx, { x: ox - 10.6, y: oy + 2.3, z: zFaceCorr - 0.02, axis: 'x', normal: -1 });
  P.wasteBin(ctx, { x: ox - 8.6, y: oy, z: oz + 1.05, r: 0.17, h: 0.46 });
  domeCamera(ctx, { x: ox - 2.4, y: oy + H - 0.06, z: oz - HALF + 0.32 });

  // ---- a big, dim, over-filled utility hall ----------------------------
  sideWainscot(ctx, {});
  for (const seg of [[X0 + 0.15, ox + D - DW / 2 - 0.22], [ox + D + DW / 2 + 0.22, X1 - 0.15]]) {
    trimRun(ctx, 'wood', 'x', Z0, 1, seg[0], seg[1], oy + 0.02, 0.9, 0.03);
    trimRun(ctx, 'dark2', 'x', Z0, 1, seg[0], seg[1], oy + 0.0, 0.09, 0.04);
  }
  // shelving along the long walls
  // uniform shelf size (one cached merged geometry) along both long walls
  for (const z of [oz + 3.6, oz + 6.6, oz + 9.6]) {
    P.shelf(ctx, { x: X1 - 0.23, y: oy, z, yaw: Math.PI / 2, w: 2.4, h: 1.9, d: 0.42, levels: 4 });
  }
  for (const z of [oz + 4.4, oz + 8.2]) {
    P.shelf(ctx, { x: X0 + 0.23, y: oy, z, yaw: -Math.PI / 2, w: 2.4, h: 1.9, d: 0.42, levels: 4 });
  }
  // free-standing shelf block creating an aisle
  P.shelf(ctx, { x: ox - 3.2, y: oy, z: oz + 6.9, yaw: 0, w: 3.2, h: 1.8, d: 0.45, levels: 3 });
  P.shelf(ctx, { x: ox + 2.6, y: oy, z: oz + 9.9, yaw: 0, w: 2.8, h: 1.8, d: 0.45, levels: 3 });
  // clutter
  P.cardboardStack(ctx, { x: ox + 4.4, y: oy, z: oz + 2.6, n: 3 });
  P.cardboardStack(ctx, { x: ox + 5.6, y: oy, z: oz + 3.0, n: 2 });
  P.cardboardStack(ctx, { x: ox - 2.4, y: oy, z: oz + 5.6, n: 4 });
  P.cardboardStack(ctx, { x: ox - 6.2, y: oy, z: oz + 9.4, n: 3 });
  P.bucket(ctx, { x: ox + 2.6, y: oy, z: oz + 5.9, r: 0.19, h: 0.34 });
  P.bucket(ctx, { x: ox + 3.1, y: oy, z: oz + 6.2, r: 0.17, h: 0.29, yaw: 0.6 });
  P.mopCart(ctx, { x: ox + 6.4, y: oy, z: oz + 2.1, yaw: -0.5 });
  P.mopCart(ctx, { x: ox - 8.2, y: oy, z: oz + 5.3, yaw: 1.9 });
  P.chairStack(ctx, { x: ox - 5.4, y: oy, z: oz + 2.7, yaw: 0.4, n: 3 });
  P.chairStack(ctx, { x: ox + 8.4, y: oy, z: oz + 10.6, yaw: 2.4, n: 4 });
  P.waterCooler(ctx, { x: ox - 1.5, y: oy, z: oz + 2.3, yaw: Math.PI });
  // a heavy work table
  ctx.bx('wood', 1.9, 0.06, 0.8, ox + 0.2, oy + 0.74, oz + 4.6);
  for (const sx of [-0.8, 0.8]) {
    ctx.bx('metal', 0.06, 0.72, 0.06, ox + 0.2 + sx, oy + 0.36, oz + 4.35);
    ctx.bx('metal', 0.06, 0.72, 0.06, ox + 0.2 + sx, oy + 0.36, oz + 4.85);
  }
  ctx.bx('metal', 1.8, 0.04, 0.04, ox + 0.2, oy + 0.1, oz + 4.6);
  ctx.collider(ox + 0.2, oy + 0.4, oz + 4.6, 1.94, 0.8, 0.84, 0, true, false);

  // ceiling: 2 bare tube lights, pipes, no LED grid
  tubeLight(ctx, { x: ox + 3.6, y: oy + H, z: oz + 4.4, len: 1.4, yaw: Math.PI / 2 });
  tubeLight(ctx, { x: ox - 4.4, y: oy + H, z: oz + 8.0, len: 1.3, yaw: Math.PI / 2 });
  if (chance(rng, 0.6)) tubeLight(ctx, { x: ox - 8.0, y: oy + H, z: oz + 3.4, len: 1.1, yaw: 0 });
  pipeRun(ctx, { from: [X0 + 0.5, oy + H - 0.30, oz + 2.4], to: [X1 - 0.5, oy + H - 0.30, oz + 2.4], r: 0.055 });
  pipeRun(ctx, { from: [X0 + 0.5, oy + H - 0.44, oz + 2.62], to: [X1 - 0.5, oy + H - 0.44, oz + 2.62], r: 0.042 });
  vent(ctx, { x: ox + 5.2, y: oy + H, z: oz + 8.2, w: 0.55, d: 0.55 });
  return ctx;
}

/** deterministic variant chooser */
function classroomOrStorage(ctx, rng) {
  if (chance(rng, 0.22)) return storageRoom(ctx, rng);
  return classroom(ctx, rng);
}

// ---------------------------------------------------------------------------
// Warm the classroom builder once at module load: the first room chunk of a
// session would otherwise pay 8-14 ms of JIT / geometry-cache warm-up. A
// throwaway build here moves that cost into page boot (the merged prop cache is
// warmed in props.js already). Non-fatal if anything throws.
// ---------------------------------------------------------------------------
try {
  const warmCtx = new ChunkBuilder('warm-classroom', 0, 0, 3);
  classroom(warmCtx, rngFor(0, 0, 3));
} catch (e) { /* non-fatal */ }

export const builders = {
  classroom: classroomOrStorage,
};
