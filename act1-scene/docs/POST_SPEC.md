# Post-FX module spec (for the `post-fx` teammate)

Lead owns `src/render/post.js` (final composite) and `src/render/fog.js`. You own
modules under `src/render/postfx/` and must not edit Lead-owned files. The Lead
integrates your passes and tunes the look; your job is to land three high-quality,
performant GPU passes behind small APIs, with a standalone visual test you can
run yourself.

The whole app renders at a deliberately low internal resolution (≈900×540 to
1440×900) into a HalfFloat HDR target `sceneRT` (with a DepthTexture), then the
Lead composites fog / GI / bloom / tonemap into a final pass. One camera. All
geometry is static white PBR.

## Deliverables (each its own file in `src/render/postfx/`)

### 1. `gi.js` — SSGI + SSAO (global illumination)
```js
export class GIPass {
  constructor(renderer) {}
  resize(width, height)          // internal scene resolution; you render at 1/2
  render(sceneRT, camera, envState, frameIndex)  // sceneRT from Lead
  get texture()                  // THREE.Texture (RGBA16F half res): rgb = indirect, a = ao
}
```
- Screen-space diffuse GI: for each half-res pixel reconstruct view/world position
  and normal from depth (normals can be reconstructed from depth derivatives),
  take 6–10 world-space hemisphere samples (blue-noise / hash rotated), project
  into screen space, depth-test, gather `sceneRT` color of the hit, weight by
  distance/angle, add a cheap visibility estimate. This gives warm bounced light
  from sunlit walls/floors and glowing windows.
- Also output a contact AO term in alpha (horizon-based 5–8 samples using depth)
  — keep it gentle, it must not make the dreamy scene dirty.
- Denoise with a half-res bilateral/depth-aware blur; avoid temporal ghosting
  (the camera walks and strafes; a static spatial filter is fine, the final look
  is grainy on purpose). You may use a temporal accumulation with reprojection
  ONLY if it is robust; otherwise don't.
- Provide a `strength` / `intensity` multiplier the Lead can tune.
- Performance target: ≤3 ms on an AMD Radeon 890M (integrated) at 900×540 scene
  res (half-res = 450×270). Use 8–12 steps max, early-out on sky, avoid
  derivative-heavy loops. Expose your measured cost in a note.

### 2. `bloom.js` — cinematic bloom
```js
export class BloomPass {
  constructor(renderer) {}
  resize(width, height)          // internal res; you render chain at ≤1/2
  render(sceneColorTexture, exposure) // source = post-fog HDR color
  get texture()                  // THREE.Texture bloom result
  set threshold(s), strength(s)
}
```
- Dual-filter / mip-chain bloom (e.g. 5 downsample levels with tent upsample)
  with a soft threshold. The scene's glowing windows and lamps are HDR (>1).
  Keep it dreamy and wide, not a hard bloom: the lead will tune threshold.
- Target ≤1.5 ms at internal 900×540.

### 3. `exposure.js` — automatic exposure
```js
export class AutoExposure {
  constructor(renderer) {}
  resize(width, height)
  render(sceneColorTexture, dt)  // scene HDR (before bloom)
  get texture()                  // 1x1 texture with scalar in .r; Lead samples it
  get value()                    // optional CPU readback-free estimate (not required)
}
```
- Log-luminance downsample chain (e.g. 1/8 → 1x1 or 8×8 → 1×1), adapt over time
  (asymmetric fast-in/slow-out), clamp range (e.g. exposure between 0.55 and 2.2).
  The Lead multiplies manual palette exposure by this.
- Target <0.3 ms.

### 4. `dof.js` — depth-of-field + camera motion blur (stretch)
```js
export class DofPass {
  constructor(renderer) {}
  resize(width, height)
  render(sceneOrCompositeColorTexture, depthTexture, camera, dt) // half res gather
  get texture()
}
```
- Thin-lens-ish DOF: CoC from depth vs focus distance (focus plane can be passed
  in; default 4 m), 8–12 tap golden-angle gather, mild max radius. A dreamy,
  soft falloff — the whole video should feel like a heavy handheld camera.
- Optional: camera-velocity smear in the same pass (reproject with previous
  view-projection). Keep it subtle.
- Target ≤2 ms.

## Rules

- Three.js only, no new dependencies. Use `THREE.WebGLRenderTarget` /
  `THREE.ShaderMaterial`, fullscreen-triangle passes.
- Do not modify `src/render/post.js`, `fog.js`, `engine.js`, world files, or
  `src/main.js`. Create your files under `src/render/postfx/` and a standalone
  test under `test/postfx/` (including its own small HTML + esbuild entry; you
  may add a `test/postfx/lab.mjs` that builds & runs Playwright similar to
  `test/shot.mjs`). You may NOT edit `test/lib.mjs` but can import from it.
- Show evidence: capture screenshots of your pass on/off using your lab (or ask
  the Lead to integrate and then capture). Store screenshots in
  `screenshots/postfx/`.
- Report to the Lead: API is ready / files / how to integrate / screenshots /
  measured cost. Then the Lead will integrate and ask for tweaks.
- Aesthetic contract: no digital-sharp post artifacts, no heavy vignette/grain
  (Lead handles that), no color grading in your passes (neutral values in, neutral
  values out). Bloom must not desaturate.
- Start with `gi.js` (highest impact), then `bloom.js`, then `exposure.js`, then
  `dof.js` if time allows. Message the Lead as soon as `gi.js` is ready for
  integration instead of waiting for all of them.
