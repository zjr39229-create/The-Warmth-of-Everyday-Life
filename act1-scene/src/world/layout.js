import { CFG } from '../config.js';
import { hash2 } from './kit.js';

export const FLOORS = CFG.floors;        // indoor floors 0..4
export const ROOF = CFG.roofF;           // open roof level 5

/**
 * The world is one endless building slab along X (row cz = 0 only). To the
 * south is open sky/fog (the corridor's glass facade looks into it), to the
 * north are rooms and another glass facade onto open sky. Everything outside
 * row 0 is air.
 */
export function isBuildingRow(cz) { return cz === 0; }

/** column character (only depends on cx so it is constant across floors) */
export function columnKind(cx) {
  const m = ((cx % 9) + 9) % 9;
  if (m === 4) return 'atrium';
  const s = ((cx % 6) + 6) % 6;
  if (s === 1 || s === 4) return 'stair';
  const a = ((cx % 5) + 5) % 5;
  if (a === 2) return 'avenue';
  return 'normal';
}

export function chunkType(cx, cz, f) {
  if (!isBuildingRow(cz)) return 'air';
  const kind = columnKind(cx);
  if (f === ROOF) {
    if (kind === 'atrium') return 'roof_atrium';
    if (kind === 'stair') return 'roof_stair';
    if (kind === 'avenue') return 'roof_avenue';
    return 'roof';
  }
  if (kind === 'atrium') return 'atrium';
  if (kind === 'stair') return 'stair';
  if (kind === 'avenue') return 'avenue';

  // guaranteed set-pieces so every walker meets them
  const m8 = ((cx % 8) + 8) % 8;
  const m11 = ((cx % 11) + 11) % 11;
  const m13 = ((cx % 13) + 13) % 13;
  if (m13 === 7) return 'glitch';
  if (m8 === 3) return 'grand';
  if (m11 === 6 && f === 1) return 'pool';

  // normal column: pick a side-room theme, stable per (cx) and floor-ish
  const h = hash2(cx * 7 + 13, f * 13 + 3);
  const h2 = hash2(cx * 31 + 7, f * 17 + 11);
  if (h < 0.09 && (f === 1 || f === 2)) return 'pool';
  if (h < 0.16 && h2 < 0.7) return 'grand';
  if (h < 0.38) return 'classroom';
  if (h < 0.46) return 'sealed';
  if (h < 0.52) return 'glitch';
  if (h < 0.86) return 'window';
  return 'classroom';
}

export function isAtriumColumn(cx) { return columnKind(cx) === 'atrium'; }
export function isAvenueColumn(cx) { return columnKind(cx) === 'avenue'; }
export function isStairColumn(cx) { return columnKind(cx) === 'stair'; }
