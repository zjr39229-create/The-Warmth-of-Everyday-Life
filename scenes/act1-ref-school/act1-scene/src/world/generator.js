import { CFG } from '../config.js';
import { ChunkBuilder, rngFor } from './kit.js';
import { chunkType } from './layout.js';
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
  out.genMs = performance.now() - t0;
  out.cx = cx; out.cz = cz; out.f = f;
  return out;
}

export function typeOf(cx, cz, f) { return chunkType(cx, cz, f); }
