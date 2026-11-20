/**
 * bokeh.math — pure, dependency-free maths shared by the CPU tests and the GPU
 * bokeh pass.  No three.js, no DOM, no WebGL: `node --test` runs it directly.
 *
 * Why this file exists
 * --------------------
 * The old DofPass gathered a *sparse* set of jittered taps straight out of the
 * full-resolution HDR colour buffer.  Next to a high-contrast silhouette a few
 * taps land on a very bright HDR pixel and, at low tap counts / small CoC, those
 * bright samples are re-emitted as isolated specks ("amber beaded dashes").
 * The new pass makes that impossible by construction: every tap is read from a
 * real, box-averaged pyramid level, so a single bright source pixel contributes
 * at most `1 / 4**level` to one tap and at most `1 / (N * 4**level)` to the
 * result.
 *
 * This module owns the pieces that must be identical on CPU and GPU:
 *   · the linear-depth map and the thin-lens CoC curve (semantics preserved
 *     bit-for-bit from the old postfx/dof.js shader),
 *   · CoC radius / footprint / coverage gating,
 *   · pyramid level selection from the CoC footprint,
 *   · the deterministic golden-angle tap set,
 *   · disc weights and their normalisation.
 *
 * The GPU mirrors live in `bokeh.js` (gather) and `pyramid.js` (box downsample);
 * `boxDownsample2x2` below is the exact CPU mirror of the pyramid kernel and is
 * what the regression test in `test/unit/bokeh.math.test.mjs` uses to simulate
 * the GPU chain.
 */

/** Old shader: `float d = max(dist, 0.05);` */
export const COC_MIN_DIST = 0.05;
/** Old shader: `max(uFocus, 0.1)` */
export const COC_MIN_FOCUS = 0.1;
/** Old shader: `smoothstep(.85, 2.3, footprint)` */
export const COVERAGE_LO = 0.85;
export const COVERAGE_HI = 2.3;
/** Old shader: `angle = index * 2.39996323` (golden angle). Deterministic, no per-frame jitter. */
export const GOLDEN_ANGLE = 2.399963229728653;
/** Old shader: `(1. - .32 * r * r)` disc weight falloff. */
export const DISC_WEIGHT_K = 0.32;
/** Gather loop hard bound (keeps `for` constant-bounded in GLSL ES 1.00). */
export const MAX_TAPS = 24;

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export function finiteOr(v, fallback) {
  return Number.isFinite(v) ? v : fallback;
}

/** GLSL smoothstep, same clamps/edge cases. */
export function smoothstep(edge0, edge1, x) {
  const span = edge1 - edge0;
  const t = span === 0 ? (x < edge0 ? 0 : 1) : clamp((x - edge0) / span, 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Raw depth-buffer value (0..1, non-linear) → positive view distance in metres.
 *
 * Identical to the old shader's
 *   `viewZ = (near*far) / ((far-near)*d - far);  dist = -viewZ`
 * so `d=0 → dist=near`, `d=1 → dist=far`. NaN/nonsense input clamps to `far`
 * (the same place an empty/sky pixel lands).
 *
 * @param {number} rawDepth 0..1 from the DepthTexture (.x)
 * @param {number} near camera.near
 * @param {number} far camera.far
 * @returns {number} metres, never negative
 */
export function linearizeDepth(rawDepth, near, far) {
  const n = finiteOr(near, 0.07);
  const f = finiteOr(far, 320);
  if (!(n > 0) || !(f > n)) return Math.max(0, f);
  const d = clamp(finiteOr(rawDepth, 1), 0, 1);
  const den = (f - n) * d - f;
  if (Math.abs(den) < 1e-9) return f;
  const viewZ = (n * f) / den; // negative
  return Math.max(0, -viewZ);
}

/**
 * Thin-lens CoC, preserved EXACTLY from postfx/dof.js:
 *
 *   float d = max(dist, 0.05);
 *   float c = uStrength * abs(d - uFocus) / (d * max(uFocus, 0.1));
 *   return clamp(c, 0.0, uMaxCoc);
 *
 * Unit: fraction of the *screen height* (the old pass multiplied it by
 * `uSceneSize.y` to get a radius in full-resolution pixels).
 *
 * @returns {number} 0..maxCoc
 */
export function cocFromDepth(dist, focusDistance, strength, maxCoc) {
  const f = Math.max(finiteOr(focusDistance, 5), COC_MIN_FOCUS);
  const s = Math.max(0, finiteOr(strength, 0.006));
  const cap = Math.max(0, finiteOr(maxCoc, 0.01));
  const d = Math.max(finiteOr(dist, f), COC_MIN_DIST);
  const c = (s * Math.abs(d - f)) / (d * f);
  return clamp(c, 0, cap);
}

/** CoC (fraction of screen height) → blur radius in full-resolution pixels. */
export function cocRadiusPx(coc, sceneHeight) {
  return Math.max(0, finiteOr(coc, 0)) * Math.max(1, finiteOr(sceneHeight, 1));
}

/** A pixel's gather footprint: the larger of the aperture radius and the camera-motion trail. */
export function footprintPx(radiusPx, motionPx) {
  return Math.max(Math.max(0, finiteOr(radiusPx, 0)), Math.max(0, finiteOr(motionPx, 0)));
}

/** 0 below the CoC onset, 1 once the footprint is comfortably wider than a pixel. */
export function coverageFromFootprint(footprint) {
  return smoothstep(COVERAGE_LO, COVERAGE_HI, Math.max(0, finiteOr(footprint, 0)));
}

/**
 * Pyramid level whose texel footprint best "fills" the tap set.
 *
 * N ring taps must cover a disc of radius R (both in full-resolution pixels).
 * Level L has texels of `2**L` full-res pixels; choosing
 * `2**L ≈ R * sqrt(pi / N)` makes the union of N tap footprints cover the disc
 * without holes (coverage ≈ N*t^2 / (4R^2) ≈ pi/4 * oversample). Coarser levels
 * over-blur, finer levels leave the sparse-tap holes that produced beads.
 *
 * The *blur amount* is set by the ring radius R; the level only controls how
 * densely that ring is sampled, so `floor(x+0.5)` quantisation does NOT band the
 * visible blur strength — it only trades smoothness for cost.
 *
 * @returns {number} integer level in [minLevel, maxLevel]
 */
export function levelForFootprint(footprint, sampleCount, minLevel = 1, maxLevel = 5) {
  const lo = Math.max(0, Math.min(minLevel | 0, maxLevel | 0));
  const hi = Math.max(lo, maxLevel | 0);
  const fp = Math.max(1, finiteOr(footprint, 1));
  const n = clamp(Math.floor(finiteOr(sampleCount, 16)), 4, MAX_TAPS);
  // `raw` may be -inf for degenerate input; clamp before rounding so it stays finite.
  const raw = clamp(Math.log2(fp) + 0.5 * Math.log2(Math.PI / n), -8, 8);
  return clamp(Math.floor(raw + 0.5), lo, hi) | 0;
}

/**
 * Deterministic golden-angle spiral taps on the unit disc.
 *
 * `r = sqrt((i+.5)/N)`, `angle = i * GOLDEN_ANGLE` — identical to the old
 * shader's loop, minus any per-frame rotation (stability beats noise here: a
 * temporally jittered tap set would re-introduce frame-to-frame sparkle).
 *
 * @param {number} sampleCount
 * @param {{xy?: Float32Array, radius?: Float32Array}} [out] reusable buffers
 * @returns {{count:number, xy:Float32Array, radius:Float32Array}}
 */
export function spiralTaps(sampleCount, out) {
  const n = clamp(Math.floor(finiteOr(sampleCount, 16)), 1, MAX_TAPS);
  const xy = out && out.xy && out.xy.length >= n * 2 ? out.xy : new Float32Array(n * 2);
  const radius = out && out.radius && out.radius.length >= n ? out.radius : new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt((i + 0.5) / n);
    const a = i * GOLDEN_ANGLE;
    xy[i * 2] = Math.cos(a) * r;
    xy[i * 2 + 1] = Math.sin(a) * r;
    radius[i] = r;
  }
  return { count: n, xy, radius };
}

/** Disc falloff at a normalised radius (0 = centre, 1 = rim). Matches the shader. */
export function discWeight(normalisedRadius) {
  const r = clamp(finiteOr(normalisedRadius, 0), 0, 1);
  return 1 - DISC_WEIGHT_K * r * r;
}

/**
 * Normalise a weight array to sum to exactly 1. Non-finite / negative weights
 * are treated as 0. All-zero input falls back to a uniform distribution (this is
 * the CPU mirror of the shader's `sum / weight` divisor, with the same
 * "never divide by ~0" guarantee).
 *
 * @returns {number} the resulting sum (1)
 */
export function normaliseWeights(weights, count) {
  const n = Math.max(1, Math.min(weights.length, count == null ? weights.length : count | 0));
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const w = weights[i];
    if (Number.isFinite(w) && w > 0) sum += w;
  }
  if (!(sum > 1e-9)) {
    const uniform = 1 / n;
    for (let i = 0; i < n; i++) weights[i] = uniform;
    return 1;
  }
  const inv = 1 / sum;
  for (let i = 0; i < n; i++) {
    const w = weights[i];
    weights[i] = Number.isFinite(w) && w > 0 ? w * inv : 0;
  }
  return 1;
}

/**
 * CPU mirror of `pyramid.js`'s downsample kernel — the regression test builds
 * its synthetic mip chain with exactly this.
 *
 * GPU kernel (documented in pyramid.js): for destination texel (x, y) the four
 * source texels `(2x, 2y) (2x+1, 2y) (2x, 2y+1) (2x+1, 2y+1)` are fetched at
 * their centres and averaged with weight 0.25 each. `2x` is clamped to
 * `max(0, srcSize-2)` so odd source sizes still write every destination texel
 * (the very last column/row is then skipped instead of read out of bounds).
 *
 * Properties the test relies on:
 *   · all weights are exactly 0.25 and sum to 1 (a non-negative average),
 *   · one bright source pixel contributes at most 1/4 to any destination texel,
 *   · sum(dst) <= sum(src) (energy is never invented).
 *
 * @param {Float32Array|number[]} src width*height single-channel values
 * @param {number} width
 * @param {number} height
 * @returns {{data:Float32Array, width:number, height:number}}
 */
export function boxDownsample2x2(src, width, height) {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  const dw = Math.max(1, Math.ceil(w / 2));
  const dh = Math.max(1, Math.ceil(h / 2));
  const data = new Float32Array(dw * dh);
  const maxX = Math.max(0, w - 2);
  const maxY = Math.max(0, h - 2);
  for (let y = 0; y < dh; y++) {
    const sy = Math.min(y * 2, maxY);
    const y0 = sy * w;
    const y1 = Math.min(sy + 1, h - 1) * w;
    for (let x = 0; x < dw; x++) {
      const sx = Math.min(x * 2, maxX);
      const x1 = Math.min(sx + 1, w - 1);
      data[y * dw + x] = 0.25 * (src[y0 + sx] + src[y0 + x1] + src[y1 + sx] + src[y1 + x1]);
    }
  }
  return { data, width: dw, height: dh };
}

/** Bilinear texture fetch with clamp-to-edge — the CPU mirror of LinearFilter. */
export function sampleBilinear(img, width, height, u, v) {
  const x = clamp(finiteOr(u, 0), 0, 1) * width - 0.5;
  const y = clamp(finiteOr(v, 0), 0, 1) * height - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const cx = (i) => clamp(i, 0, width - 1);
  const cy = (j) => clamp(j, 0, height - 1);
  const a = img[cy(y0) * width + cx(x0)];
  const b = img[cy(y0) * width + cx(x0 + 1)];
  const c = img[cy(y0 + 1) * width + cx(x0)];
  const d = img[cy(y0 + 1) * width + cx(x0 + 1)];
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

/**
 * Build the whole pyramid on the CPU (same kernel as the GPU chain) — used by
 * the regression test and handy for offline inspection of a captured frame.
 *
 * @param {Float32Array|number[]} src width*height
 * @param {number} width
 * @param {number} height
 * @param {number} [maxLevels] inclusive level cap
 * @returns {Array<{data:Float32Array, width:number, height:number}>}
 */
export function buildPyramid(src, width, height, maxLevels = 12) {
  const levels = [{ data: Float32Array.from(src), width: Math.max(1, width), height: Math.max(1, height) }];
  while (levels.length < Math.max(1, maxLevels | 0)) {
    const prev = levels[levels.length - 1];
    if (prev.width === 1 && prev.height === 1) break;
    levels.push(boxDownsample2x2(prev.data, prev.width, prev.height));
  }
  return levels;
}
