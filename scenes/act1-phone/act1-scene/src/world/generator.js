import { CFG } from '../config.js';
import { ChunkBuilder, rngFor } from './kit.js';
import { chunkType } from './layout.js';
import { chunkTopo } from './topo.js';
import { builders as corridorBuilders } from './corridor.js';
import { builders as roomBuilders } from './rooms.js';
import { builders as specialBuilders } from './special.js';
import { builders as stairBuilders } from './stair.js';

const BUILDERS = { ...corridorBuilders, ...roomBuilders, ...specialBuilders, ...stairBuilders };

export function chunkKey(cx, cz, f) { return cx + ',' + cz + ',' + f; }

export function buildChunk(cx, cz, f) {
  const type = chunkType(cx, cz, f);
  if (type === 'air') {
    return {
      group: null, meshes: [], colliders: [], fixtures: [], windows: [],
      hasLamp: false, lampMaterial: null, type, genMs: 0, cx, cz, f, empty: true,
    };
  }
  const ctx = new ChunkBuilder(chunkKey(cx, cz, f), cx, cz, f);
  const rng = rngFor(cx, cz, f);
  let builder = BUILDERS[type];
  let usedType = type;
  if (!builder) { builder = BUILDERS.window; usedType = 'window(fallback)'; }
  const t0 = performance.now();
  try {
    builder(ctx, rng, type);
  } catch (err) {
    console.error('[world] chunk build failed', cx, cz, f, type, err);
    // last-resort simple room so the player never falls into the void
    ctx.bx('floor', CFG.chunk, CFG.slab, CFG.chunk, (cx + 0.5) * CFG.chunk, f * CFG.floorH - CFG.slab / 2, (cz + 0.5) * CFG.chunk, { walk: true });
  }
  const out = ctx.finalize();
  out.type = usedType;
  try { out.topo = chunkTopo(cx, cz, f, usedType); } catch (e) { out.topo = null; }
  out.genMs = performance.now() - t0;
  out.cx = cx; out.cz = cz; out.f = f;
  if (usedType === 'stair' || usedType === 'roof_stair') out.stairBox = stairBoxOf(out, cx, f);
  return out;
}

/** 从真实踏步 collider 推导"楼梯井空间 bbox"（不是整格 24m）：
 *  最小 z 扩到 landing 入口 13.6，最大 z 覆盖中平台；y 覆盖本层到上层。
 *  isOnStairs 用它做空间判据，修复"整格都算在楼梯上"导致手机在走廊沉底。 */
function stairBoxOf(rec, cx, f) {
  const ox = (cx + 0.5) * CFG.chunk;
  const fy = f * CFG.floorH;
  const treads = (rec.colliders || []).filter((c) => c.walk
    && c.maxY > fy + 0.05 && c.maxY <= fy + CFG.floorH + 0.1
    && c.maxZ > 14.5 && c.minZ < 20.5
    && Math.abs((c.minX + c.maxX) / 2 - ox) < 3
    && (c.maxX - c.minX) < 2.8 && (c.maxZ - c.minZ) < 0.7);
  if (treads.length < 10) return null;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const c of treads) {
    minX = Math.min(minX, c.minX); maxX = Math.max(maxX, c.maxX);
    minZ = Math.min(minZ, c.minZ); maxZ = Math.max(maxZ, c.maxZ);
  }
  return {
    minX: minX - 0.2, maxX: maxX + 0.2,
    minZ: Math.min(minZ - 1.9, 13.6), maxZ: Math.max(maxZ + 0.4, 20.0),
    minY: fy - 0.35, maxY: fy + CFG.floorH + 0.35,
  };
}

export function typeOf(cx, cz, f) { return chunkType(cx, cz, f); }
