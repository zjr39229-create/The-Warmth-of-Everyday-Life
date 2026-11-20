// Unit tests: render/pipeline/bokeh.math.js — the pure maths behind the new
// pyramid bokeh/DOF pass.  Pure node, no browser, no WebGL, no three.js.
//
// Run either way:
//   node test/unit/bokeh.math.test.mjs
//   node --test test/unit/bokeh.math.test.mjs
//
// Coverage
//   · linearDepth map matches the old shader's viewZOf and stays finite
//   · CoC curve: zero at focus, monotonic on each side, clamped, identical to
//     the old postfx/dof.js formula
//   · radius / footprint / coverage gating
//   · level selection from the CoC footprint: monotonic, clamped, degenerate safe
//   · golden-angle tap set: deterministic, inside the unit disc, N taps
//   · weight normalisation sums to exactly 1 (and never divides by ~0)
//   · box-downsample kernel is a true non-negative average (energy never grows)
//   · REGRESSION (the bead bug): a synthetic 1-pixel bright spike in a dark
//     field, pushed through simulated pyramid averaging + gather, produces NO
//     output pixel more than ~2x the local blur mean — while the same tap set
//     sampling the raw full-resolution image (the old sparse gather) breaks that
//     bound by a wide margin.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_TAPS,
  boxDownsample2x2,
  buildPyramid,
  cocFromDepth,
  cocRadiusPx,
  coverageFromFootprint,
  discWeight,
  footprintPx,
  levelForFootprint,
  linearizeDepth,
  normaliseWeights,
  sampleBilinear,
  smoothstep,
  spiralTaps,
} from '../../src/render/pipeline/bokeh.math.js';

const NEAR = 0.07;
const FAR = 320;

// ---------------------------------------------------------------------------
// 1. Depth linearisation
// ---------------------------------------------------------------------------

test('linearizeDepth: endpoints, monotonicity and finite garbage handling', () => {
  // d=0 -> near, d=1 -> far (the old shader's viewZOf contract)
  assert.ok(Math.abs(linearizeDepth(0, NEAR, FAR) - NEAR) < 1e-6);
  assert.ok(Math.abs(linearizeDepth(1, NEAR, FAR) - FAR) < 1e-6);

  let prev = -Infinity;
  for (let i = 0; i <= 200; i++) {
    const dist = linearizeDepth(i / 200, NEAR, FAR);
    assert.ok(Number.isFinite(dist), `finite at d=${i / 200}`);
    assert.ok(dist > 0, `positive at d=${i / 200}`);
    assert.ok(dist > prev - 1e-9, `distance grows with raw depth at d=${i / 200}`);
    prev = dist;
  }

  for (const bad of [NaN, undefined, -5, 7, Infinity]) {
    const dist = linearizeDepth(bad, NEAR, FAR);
    assert.ok(Number.isFinite(dist) && dist >= 0, `garbage depth ${String(bad)} -> ${dist}`);
  }
  // Degenerate camera planes must not produce NaN.
  assert.ok(Number.isFinite(linearizeDepth(0.5, 0, FAR)));
  assert.ok(Number.isFinite(linearizeDepth(0.5, NEAR, NEAR)));
});

// ---------------------------------------------------------------------------
// 2. CoC curve — semantics preserved from postfx/dof.js
// ---------------------------------------------------------------------------

/** The old shader's cocOf, transcribed independently for cross-checking. */
function oldCoc(dist, focus, strength, maxCoc) {
  const d = Math.max(dist, 0.05);
  const c = (strength * Math.abs(d - focus)) / (d * Math.max(focus, 0.1));
  return Math.min(Math.max(c, 0), maxCoc);
}

test('cocFromDepth: zero at focus, monotonic away from it, clamped to maxCoc', () => {
  const focus = 5.0;
  const strength = 0.006;
  const maxCoc = 0.01;

  assert.ok(Math.abs(cocFromDepth(focus, focus, strength, maxCoc)) < 1e-12, '0 at the focus plane');

  // Near side: as distance falls towards 0 the CoC grows monotonically (walking
  // up from 0.05 towards the focus plane the CoC must therefore shrink).
  let prevNear = Infinity;
  for (let dist = 0.05; dist < focus; dist += 0.05) {
    const c = cocFromDepth(dist, focus, strength, maxCoc);
    assert.ok(c <= prevNear + 1e-12, `near-side monotone @${dist}`);
    prevNear = c;
  }

  // Far side: grows monotonically, then saturates at maxCoc.
  let prevFar = -1;
  for (let dist = focus + 0.05; dist < 2000; dist += 0.5) {
    const c = cocFromDepth(dist, focus, strength, maxCoc);
    assert.ok(c >= prevFar - 1e-12, `far-side monotone @${dist}`);
    assert.ok(c <= maxCoc + 1e-12, `clamped @${dist}`);
    prevFar = c;
  }
  // The curve tends to strength/focus for far background (0.006/5 = 0.0012 here,
  // well under maxCoc), so saturation must be probed with the phone-focus profile
  // where strength/focus (0.297) exceeds maxCoc (0.026).
  assert.ok(Math.abs(cocFromDepth(2000, 0.2, 0.0594, 0.026) - 0.026) < 1e-12, 'far background saturates');
  assert.ok(Math.abs(cocFromDepth(2000, focus, strength, maxCoc) - strength / focus) < 1e-5, 'far asymptote = strength/focus');

  // Identical to the old formula on a grid (this is the compatibility guarantee).
  for (const [dist, f, s, cap] of [
    [0.2, 5.0, 0.006, 0.01], [1.0, 5.0, 0.006, 0.01], [12.0, 5.0, 0.006, 0.01],
    [0.2, 0.2, 0.0594, 0.026], [5.0, 0.2, 0.0594, 0.026], [40.0, 0.2, 0.0594, 0.026],
    [3.3, 0.75, 0.03, 0.4], [0.05, 9.0, 0.02, 0.1],
  ]) {
    const want = oldCoc(dist, f, s, cap);
    const got = cocFromDepth(dist, f, s, cap);
    assert.ok(Math.abs(got - want) < 1e-12, `coc(${dist}, focus=${f}) ${got} != old ${want}`);
  }

  // NaN / nonsense inputs stay finite and inside the clamp.
  for (const bad of [NaN, undefined, -3, Infinity]) {
    const c = cocFromDepth(bad, focus, strength, maxCoc);
    assert.ok(Number.isFinite(c) && c >= 0 && c <= maxCoc, `garbage dist ${String(bad)} -> ${c}`);
  }
  assert.ok(cocFromDepth(5, NaN, NaN, NaN) <= 0.01 + 1e-12);
});

test('cocRadiusPx / footprintPx / coverageFromFootprint gating', () => {
  assert.equal(cocRadiusPx(0.01, 540), 0.01 * 540);
  assert.equal(cocRadiusPx(0.01, 0), 0.01); // never divide/multiply by 0
  assert.equal(cocRadiusPx(NaN, 540), 0);

  assert.equal(footprintPx(3, 8), 8, 'motion dominates');
  assert.equal(footprintPx(12, 8), 12, 'CoC dominates');
  assert.equal(footprintPx(0, 0), 0);

  assert.equal(coverageFromFootprint(0), 0, 'in focus -> sharp path untouched');
  assert.equal(coverageFromFootprint(0.5), 0, 'below onset');
  assert.equal(coverageFromFootprint(10), 1, 'fully blurred');
  let prev = -1;
  for (let f = 0; f <= 6; f += 0.05) {
    const c = coverageFromFootprint(f);
    assert.ok(c >= prev - 1e-12, `coverage monotone @${f}`);
    assert.ok(c >= 0 && c <= 1, `coverage in [0,1] @${f}`);
    prev = c;
  }
  assert.equal(smoothstep(0.85, 2.3, 100), 1);
});

// ---------------------------------------------------------------------------
// 3. Pyramid level selection
// ---------------------------------------------------------------------------

test('levelForFootprint: monotone in footprint, clamped, never level 0 for taps', () => {
  let prev = -1;
  for (let f = 0.1; f <= 512; f *= 1.05) {
    const lvl = levelForFootprint(f, 16, 1, 5);
    assert.ok(Number.isInteger(lvl), `integer level @${f}`);
    assert.ok(lvl >= 1 && lvl <= 5, `clamped @${f} -> ${lvl}`);
    assert.ok(lvl >= prev, `monotone @${f}: ${lvl} < ${prev}`);
    prev = lvl;
  }
  // Degenerate inputs.
  assert.equal(levelForFootprint(0, 16, 1, 5), 1, 'zero radius -> min level');
  assert.equal(levelForFootprint(0.01, 16, 1, 5), 1);
  assert.equal(levelForFootprint(1e9, 16, 1, 5), 5, 'huge radius -> max level');
  assert.equal(levelForFootprint(NaN, NaN, 1, 5), 1);
  assert.equal(levelForFootprint(16, 16, 3, 4), 3, 'respects a min level');
  assert.equal(levelForFootprint(16, 16, 0, 0), 0, 'respects 0 when explicitly allowed');

  // The level must grow with the footprint but only by ~1 per doubling.
  assert.equal(levelForFootprint(64, 16, 0, 8) - levelForFootprint(32, 16, 0, 8), 1);
  // More taps need a finer level (smaller texels) to fill the same disc.
  assert.ok(levelForFootprint(64, 24, 0, 8) <= levelForFootprint(64, 4, 0, 8));
  // Coarse check for the scene's default heavy-blur case (CoC 0.026 @ 540p).
  const radiusFull = 0.026 * 540; // 14.04 px
  assert.ok(levelForFootprint(radiusFull, 24, 1, 5) >= 2, 'heavy blur uses an averaged level');
});

// ---------------------------------------------------------------------------
// 4. Tap set + weights
// ---------------------------------------------------------------------------

test('spiralTaps: deterministic, N taps, all inside the unit disc', () => {
  const a = spiralTaps(16);
  const b = spiralTaps(16);
  assert.equal(a.count, 16);
  assert.equal(a.xy.length, 32);
  assert.deepEqual(Array.from(a.xy), Array.from(b.xy), 'deterministic (no per-frame jitter)');

  for (let i = 0; i < a.count; i++) {
    const x = a.xy[i * 2];
    const y = a.xy[i * 2 + 1];
    const r = Math.hypot(x, y);
    assert.ok(r > 0 && r <= 1 + 1e-6, `tap ${i} inside the unit disc (r=${r})`);
    assert.ok(Math.abs(r - a.radius[i]) < 1e-6, `radius buffer agrees @${i}`);
  }
  // Golden-angle spiral: successive radii increase, and the first/last taps are
  // near the rim/centre respectively.
  for (let i = 1; i < a.count; i++) assert.ok(a.radius[i] > a.radius[i - 1]);
  assert.ok(a.radius[a.count - 1] < 1);

  // Clamped to the shader's hard loop bound in both directions.
  assert.equal(spiralTaps(999).count, MAX_TAPS);
  assert.equal(spiralTaps(0).count, 1);
  assert.equal(spiralTaps(NaN).count, 16);

  // Reusable buffers: same object, no reallocation.
  const buf = { xy: new Float32Array(MAX_TAPS * 2), radius: new Float32Array(MAX_TAPS) };
  const first = spiralTaps(12, buf);
  const second = spiralTaps(20, buf);
  assert.equal(first.xy, second.xy, 'buffer reused');
});

test('normaliseWeights: sums to exactly 1 and never divides by ~0', () => {
  const w = [1, 1, 1, 1];
  assert.equal(normaliseWeights(w), 1);
  assert.ok(Math.abs(w.reduce((s, v) => s + v, 0) - 1) < 1e-12);

  const uneven = [0.9, 0.1, 0.4];
  normaliseWeights(uneven);
  assert.ok(Math.abs(uneven.reduce((s, v) => s + v, 0) - 1) < 1e-12);

  // Disc weights from the shader loop normalise cleanly.
  const taps = spiralTaps(MAX_TAPS);
  const disc = new Float32Array(MAX_TAPS);
  for (let i = 0; i < MAX_TAPS; i++) disc[i] = discWeight(taps.radius[i]);
  for (let i = 0; i < MAX_TAPS; i++) assert.ok(disc[i] > 0 && disc[i] <= 1);
  normaliseWeights(disc);
  // Typed array: values are rounded to f32 each, so allow float32 accumulation error.
  assert.ok(Math.abs(disc.reduce((s, v) => s + v, 0) - 1) < 1e-6);

  // All-zero / garbage input becomes uniform instead of NaN.
  const zeros = [0, 0, 0, 0];
  assert.equal(normaliseWeights(zeros), 1);
  assert.ok(Math.abs(zeros.reduce((s, v) => s + v, 0) - 1) < 1e-12);
  const junk = [NaN, -2, Infinity];
  normaliseWeights(junk);
  for (const v of junk) assert.ok(Number.isFinite(v) && v >= 0);
  assert.ok(Math.abs(junk.reduce((s, v) => s + v, 0) - 1) < 1e-12);

  assert.ok(discWeight(0) === 1 && Math.abs(discWeight(1) - 0.68) < 1e-12);
  assert.equal(discWeight(5), discWeight(1), 'clamped at the rim');
});

// ---------------------------------------------------------------------------
// 5. Downsample kernel = true non-negative average
// ---------------------------------------------------------------------------

test('boxDownsample2x2: exact 2x2 mean, energy never grows, every texel written', () => {
  // Even size: each destination texel is exactly the 2x2 source mean.
  const src = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) src.push(x + y * 8);
  const at = (x, y) => x + y * 8;
  const one = boxDownsample2x2(src, 8, 8);
  assert.equal(one.width, 4);
  assert.equal(one.height, 4);
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const want = (at(x * 2, y * 2) + at(x * 2 + 1, y * 2) + at(x * 2, y * 2 + 1) + at(x * 2 + 1, y * 2 + 1)) / 4;
      assert.ok(Math.abs(one.data[y * 4 + x] - want) < 1e-6, `texel ${x},${y}`);
    }
  }

  // A single bright pixel never survives: 4x decay per level, and the per-texel
  // maximum is <= 1/4 of the source spike.
  const spike = new Float32Array(64 * 64);
  spike[32 * 64 + 32] = 4096;
  const levels = buildPyramid(spike, 64, 64, 6);
  for (let i = 1; i < levels.length; i++) {
    let max = 0;
    for (const v of levels[i].data) if (v > max) max = v;
    assert.ok(max <= 4096 / 4 ** i + 1e-6, `level ${i} max ${max} <= 4096/4^${i}`);
    const sum = levels[i].data.reduce((s, v) => s + v, 0);
    assert.ok(sum <= 4096 + 1e-3, `level ${i} never invents energy`);
  }

  // Odd sizes: every destination texel is written and finite (no uninitialised
  // border, which is what would let garbage into a bilinear read).
  for (const [w, h] of [[9, 7], [13, 5], [3, 3], [1, 1]]) {
    const data = new Float32Array(w * h).fill(1);
    const out = boxDownsample2x2(data, w, h);
    assert.equal(out.width, Math.ceil(w / 2));
    assert.equal(out.height, Math.ceil(h / 2));
    for (const v of out.data) assert.ok(Number.isFinite(v) && v >= 0, `${w}x${h} texel finite`);
    assert.ok(out.data.reduce((s, v) => s + v, 0) <= w * h + 1e-6);
  }
});

test('sampleBilinear: matches linear filtering, clamps at the edges', () => {
  const img = new Float32Array([0, 1, 2, 3]); // 2x2: [0 1; 2 3]
  assert.ok(Math.abs(sampleBilinear(img, 2, 2, 0.25, 0.25) - 0) < 1e-6);
  assert.ok(Math.abs(sampleBilinear(img, 2, 2, 0.75, 0.75) - 3) < 1e-6);
  assert.ok(Math.abs(sampleBilinear(img, 2, 2, 0.5, 0.5) - 1.5) < 1e-6);
  assert.ok(Math.abs(sampleBilinear(img, 2, 2, -5, 0.25) - 0) < 1e-6, 'clamped left');
  assert.ok(Math.abs(sampleBilinear(img, 2, 2, 5, 0.75) - 3) < 1e-6, 'clamped right');
});

// ---------------------------------------------------------------------------
// 6. THE REGRESSION TEST: a 1-pixel bright spike must not become a bead
// ---------------------------------------------------------------------------
//
// Simulates exactly what the GPU does, using the same primitives the shader uses:
//   · the colour buffer is averaged down a real box pyramid,
//   · one level is chosen from the CoC footprint (levelForFootprint),
//   · a deterministic golden-angle ring is gathered from THAT level,
//   · the gather is a weighted average (sum / weight), centre weight 1,
//   · output resolution is half the internal resolution (as in the pass).
//
// Acceptance, in the task's words: "no output pixel more than ~2x the local blur
// mean".  The local blur mean for a point source of energy E spread over a disc
// of radius R_out is E / (pi * R_out^2) — the mean of an ideal smooth bokeh disc.
// A chain that averages before gathering stays well under it (the peak is diluted
// by the box footprint); a sparse gather of raw pixels exceeds it by >10x.

const DISK = Math.PI;

function spikeField(size, value) {
  const img = new Float32Array(size * size);
  img[(size >> 1) * size + (size >> 1)] = value;
  return img;
}

/**
 * Gather one channel.
 * @param {(u:number, v:number) => number} sampleLevel texture lookup of the chosen level
 * @param {number} outW
 * @param {number} outH
 * @param {number} radiusFull CoC radius in FULL-resolution pixels (old units)
 * @param {number} sampleCount
 * @param {number} sceneW full internal width
 * @param {number} sceneH full internal height
 * @returns {Float32Array} half-res output, `sum / weight` (coverage == 1 for these radii)
 */
function gatherChannel(sampleLevel, outW, outH, radiusFull, sampleCount, sceneW, sceneH) {
  const taps = spiralTaps(sampleCount);
  const out = new Float32Array(outW * outH);
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const u = (x + 0.5) / outW;
      const v = (y + 0.5) / outH;
      let sum = sampleLevel(u, v); // centre tap: pyramid colour, never raw HDR
      let weight = 1;
      for (let i = 0; i < taps.count; i++) {
        const r = taps.radius[i];
        const du = (taps.xy[i * 2] * radiusFull) / sceneW;
        const dv = (taps.xy[i * 2 + 1] * radiusFull) / sceneH;
        const w = discWeight(r);
        sum += sampleLevel(u + du, v + dv) * w;
        weight += w;
      }
      out[y * outW + x] = sum / weight;
    }
  }
  return out;
}

test('REGRESSION: pyramid gather keeps a 1-pixel HDR spike below 2x the local blur mean', () => {
  const SCENE = 128;            // internal resolution
  const SPIKE = 4000;           // bright HDR pixel (window / specular / lamp)
  const OUT = SCENE / 2;        // gather output = half res, like the pass
  const RADIUS_FULL = 16;       // CoC radius in full-res px (0.0296 * 540p screen height)
  const SAMPLES = 16;
  const DISC_MEAN = SPIKE / (DISK * (RADIUS_FULL / 2) ** 2); // ideal bokeh disc mean

  const raw = spikeField(SCENE, SPIKE);

  // --- (a) the new path: real box pyramid, then gather from the chosen level --
  const levels = buildPyramid(raw, SCENE, SCENE, 8);
  const level = levelForFootprint(RADIUS_FULL, SAMPLES, 1, levels.length - 1);
  assert.ok(level >= 1, 'spike witness must use an averaged level, not the raw copy');
  const chosen = levels[level];
  const pyrSample = (u, v) => sampleBilinear(chosen.data, chosen.width, chosen.height, u, v);
  const pyrOut = gatherChannel(pyrSample, OUT, OUT, RADIUS_FULL, SAMPLES, SCENE, SCENE);

  let pyrPeak = 0;
  for (const v of pyrOut) if (v > pyrPeak) pyrPeak = v;
  const pyrRatio = pyrPeak / DISC_MEAN;
  assert.ok(
    pyrRatio <= 2.0,
    `bead regression: pyramid peak ${pyrPeak.toFixed(3)} is ${pyrRatio.toFixed(2)}x the local blur mean ` +
    `(${DISC_MEAN.toFixed(3)}); must be <= 2x`,
  );
  // Stronger than the required bound, and worth pinning: a properly averaged
  // gather is *diluted*, so the peak is far below the ideal disc mean.
  assert.ok(pyrRatio < 0.5, `pyramid gather should dilute the spike, got ${pyrRatio.toFixed(3)}x`);

  // --- (b) the old path: same tap set, sampled straight from the HDR buffer ---
  // (this is what the old DofPass did when textureLod had no mip chain: level 0)
  const rawSample = (u, v) => sampleBilinear(raw, SCENE, SCENE, u, v);
  const rawOut = gatherChannel(rawSample, OUT, OUT, RADIUS_FULL, SAMPLES, SCENE, SCENE);
  let rawPeak = 0;
  for (const v of rawOut) if (v > rawPeak) rawPeak = v;
  const rawRatio = rawPeak / DISC_MEAN;

  // The regression test must be able to fail: the sparse raw gather violates the
  // same 2x bound by a wide margin...
  assert.ok(rawRatio > 2.0, `old sparse gather should break the bound (ratio ${rawRatio.toFixed(2)}x)`);
  // ...and averaging must improve the peak by at least 4x (in practice it is the
  // 4**level box dilution, i.e. 64x for the level this footprint selects).
  assert.ok(rawPeak > pyrPeak * 4, `pyramid peak ${pyrPeak.toFixed(3)} should be >=4x below raw ${rawPeak.toFixed(3)}`);

  // --- (c) a whole bright edge must stay smooth too (silhouette, not a point) --
  const edge = new Float32Array(SCENE * SCENE);
  for (let y = 0; y < SCENE; y++) for (let x = SCENE / 2 - 1; x <= SCENE / 2; x++) edge[y * SCENE + x] = SPIKE;
  const edgeLevels = buildPyramid(edge, SCENE, SCENE, 8);
  const edgeLevel = levelForFootprint(RADIUS_FULL, SAMPLES, 1, edgeLevels.length - 1);
  const edgeChosen = edgeLevels[edgeLevel];
  const edgeOut = gatherChannel(
    (u, v) => sampleBilinear(edgeChosen.data, edgeChosen.width, edgeChosen.height, u, v),
    OUT, OUT, RADIUS_FULL, SAMPLES, SCENE, SCENE,
  );
  // Across any row of the blurred edge the profile must be unimodal-ish and never
  // spike above the source edge brightness divided by the level's box area.
  let edgePeak = 0;
  for (const v of edgeOut) if (v > edgePeak) edgePeak = v;
  assert.ok(edgePeak <= SPIKE / 2, `blurred edge peak ${edgePeak.toFixed(2)} must be far below the edge value`);
});

test('REGRESSION: gather is deterministic frame to frame (no jittered-tap sparkle)', () => {
  const SCENE = 64;
  const raw = spikeField(SCENE, 100);
  const levels = buildPyramid(raw, SCENE, SCENE, 6);
  const L = levels[levelForFootprint(8, 16, 1, 5)];
  const sample = (u, v) => sampleBilinear(L.data, L.width, L.height, u, v);
  const a = gatherChannel(sample, SCENE / 2, SCENE / 2, 8, 16, SCENE, SCENE);
  const b = gatherChannel(sample, SCENE / 2, SCENE / 2, 8, 16, SCENE, SCENE);
  assert.deepEqual(Array.from(a), Array.from(b), 'identical tap set every frame');
});
