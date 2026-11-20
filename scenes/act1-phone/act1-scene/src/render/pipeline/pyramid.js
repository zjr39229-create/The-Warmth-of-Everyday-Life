import * as THREE from 'three';
import { GLSL_SANITIZE_FN } from './graph.js';

/**
 * ColorPyramid — explicit HDR mip chain rebuilt every frame with real
 * `renderer.render()` downsample passes.
 *
 * WHY (the bug this exists to kill)
 * ---------------------------------
 * The old DOF pass gathered sparse jittered taps straight from the
 * full-resolution HDR colour buffer.  Near a high-contrast silhouette a few taps
 * land on a very bright HDR pixel and, at low tap counts / small CoC, those
 * bright samples are re-emitted as isolated specks ("amber beaded dashes").
 * Calling `textureLod` on a render target that has no mip chain silently returns
 * level 0, which is why earlier "prefilter" attempts did nothing.
 *
 * Here every level is a *real* average, produced by a fullscreen pass:
 *
 *   level 0 : w x h                    — straight copy of the source
 *   level i : ceil(w / 2**i)           — exact 2x2 box of level i-1
 *
 * so a single bright source pixel contributes at most `1 / 4**i` to any texel of
 * level i.  A sparse gather from any level therefore cannot produce a speck.
 *
 * Why level 0 is a straight copy (not a half-res start)
 * ----------------------------------------------------
 * Level selection is `level = f(CoC radius in full-resolution pixels)`; with
 * level 0 == full res the index is simply `log2(texel footprint in full-res px)`,
 * which keeps the CPU/GPU mapping uniform (see bokeh.math.js
 * `levelForFootprint`).  It also gives the gather a true full-res fallback colour
 * (used only where the depth gate rejects every tap).  The copy costs one
 * full-resolution pass; the gather still comes out cheaper than the old pass
 * because its taps land in small, cache-resident levels instead of the full-res
 * buffer.
 *
 * Downsample kernel (documented, no sparse sampling, no negative lobes)
 * --------------------------------------------------------------------
 * For destination texel (x, y) of level i, fetch four source texels of level
 * i-1 at their centres:
 *
 *   (2x, 2y) (2x+1, 2y) (2x, 2y+1) (2x+1, 2y+1)        weight 0.25 each
 *
 * `2x` is clamped to `max(0, srcSize-2)` so a level with an odd source size
 * still writes every destination texel (the final row/column is skipped instead
 * of read out of bounds).  All weights are exactly 0.25 and sum to 1: the
 * result is a non-negative average, which is what makes single-pixel energy
 * decay by 4x per level.
 *
 * Every write goes through graph.js's `sanitizeColor` (invariant I1): one NaN or
 * Inf source pixel would otherwise spread through the whole chain and the gather.
 *
 * Cost accounting @ 900x540 internal (the scene's tier-2/1 sizes)
 * --------------------------------------------------------------
 *   level 0 copy ................ 0.486 MP  (1 read + 1 write per pixel)
 *   levels 1..10 ................ 0.162 MP  (geometric 1/4 + 1/16 + ...)
 *   total pyramid ............... ~0.65 MP of tiny 2-triangle passes
 * These are all cheap fullscreen passes with no branching and one texture fetch
 * per tap; at 900x540 the whole chain is well under a tenth of the gather cost.
 */
const QUAD_VERT = /* glsl */`
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// level 0: straight copy of the source HDR buffer (rgb kept, alpha filled).
// Sanitised on the way in (graph.js invariant I1): a single NaN/Inf source pixel
// would otherwise spread through every box level and the gather.
const COPY_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tSrc;
${GLSL_SANITIZE_FN}
void main(){
  gl_FragColor = vec4(sanitizeColor(texture2D(tSrc, vUv).rgb), 1.0);
}
`;

// levels 1..n: exact 2x2 box at source texel centres (see header)
const BOX_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tSrc;
uniform vec2 uSrcSize;   // source level size in texels
uniform vec2 uDstSize;   // destination level size in texels
${GLSL_SANITIZE_FN}
void main(){
  vec2 dst = floor(vUv * uDstSize);                    // integer destination texel
  vec2 src = max(min(dst * 2.0, uSrcSize - 2.0), vec2(0.0));
  vec2 uv0 = (src + 0.5) / uSrcSize;                   // centre of (2x, 2y)
  vec2 uv1 = (src + 1.5) / uSrcSize;                   // centre of (2x+1, 2y+1)
  vec3 c = texture2D(tSrc, uv0).rgb
         + texture2D(tSrc, vec2(uv1.x, uv0.y)).rgb
         + texture2D(tSrc, vec2(uv0.x, uv1.y)).rgb
         + texture2D(tSrc, uv1).rgb;
  gl_FragColor = vec4(sanitizeColor(c * 0.25), 1.0);
}
`;

function makeQuad() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  return { scene, mesh, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
}

/** Maximum number of levels allocated (a 1440x900 chain needs 12). */
const MAX_LEVELS = 12;

export class ColorPyramid {
  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {{quadScene?:THREE.Scene, quadCamera?:THREE.Camera, quad?:THREE.Mesh}} [shared]
   *   Pass Post's own fullscreen quad to save a draw setup per level; otherwise
   *   the pyramid builds (and owns, and disposes) its own.
   */
  constructor(renderer, { quadScene = null, quadCamera = null, quad = null } = {}) {
    this.renderer = renderer;
    this.width = 0;
    this.height = 0;
    /** @type {THREE.WebGLRenderTarget[]} */
    this.levels = [];
    this.builtFrames = 0;

    if (quadScene && quadCamera && quad) {
      this.quadScene = quadScene;
      this.quadCamera = quadCamera;
      this.quadMesh = quad;
      this._ownsQuad = false;
    } else {
      const q = makeQuad();
      this.quadScene = q.scene;
      this.quadCamera = q.camera;
      this.quadMesh = q.mesh;
      this._ownsQuad = true;
    }

    this.copyMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: COPY_FRAG,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
      uniforms: { tSrc: { value: null } },
    });

    this.boxMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: BOX_FRAG,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
      uniforms: {
        tSrc: { value: null },
        uSrcSize: { value: new THREE.Vector2(1, 1) },
        uDstSize: { value: new THREE.Vector2(1, 1) },
      },
    });
  }

  /** Number of allocated levels (level 0 = full res). */
  get levelCount() {
    return this.levels.length;
  }

  /**
   * Allocate the chain for a w x h source, ceil-halving down to 1x1 (capped at
   * MAX_LEVELS).  No-op when the size is unchanged.
   */
  resize(width, height) {
    const w = Math.max(1, Math.round(Number(width) || 1));
    const h = Math.max(1, Math.round(Number(height) || 1));
    if (this.width === w && this.height === h && this.levels.length) return this;

    for (const rt of this.levels) rt.dispose();
    this.levels.length = 0;

    let lw = w;
    let lh = h;
    for (let i = 0; i < MAX_LEVELS; i++) {
      const rt = new THREE.WebGLRenderTarget(Math.max(1, lw), Math.max(1, lh), {
        type: THREE.HalfFloatType,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        stencilBuffer: false,
        generateMipmaps: false,
      });
      rt.texture.generateMipmaps = false;
      this.levels.push(rt);
      if (lw === 1 && lh === 1) break;
      lw = Math.max(1, Math.ceil(lw / 2));
      lh = Math.max(1, Math.ceil(lh / 2));
    }

    this.width = w;
    this.height = h;
    return this;
  }

  /**
   * Rebuild every level from `sourceTexture` this frame.
   * @param {THREE.Texture} sourceTexture full-resolution HDR colour (the composite)
   * @returns {THREE.Texture|null} level 0 texture (a straight copy of the source)
   */
  build(sourceTexture) {
    if (!sourceTexture || !this.levels.length) return null;
    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    const prevAutoClear = r.autoClear;

    // level 0 — straight copy
    this.copyMat.uniforms.tSrc.value = sourceTexture;
    this._draw(this.copyMat, this.levels[0]);

    // levels 1..n — exact 2x2 box chain
    const u = this.boxMat.uniforms;
    for (let i = 1; i < this.levels.length; i++) {
      const src = this.levels[i - 1];
      u.tSrc.value = src.texture;
      u.uSrcSize.value.set(src.width, src.height);
      u.uDstSize.value.set(this.levels[i].width, this.levels[i].height);
      this._draw(this.boxMat, this.levels[i]);
    }

    r.setRenderTarget(prevTarget);
    r.autoClear = prevAutoClear;
    this.builtFrames++;
    return this.levels[0].texture;
  }

  _draw(material, target) {
    const r = this.renderer;
    // NOTE: when the quad is shared with Post, Post re-assigns quad.material
    // before every one of its own draws, so leaving our material bound here is
    // safe; we never rely on the material surviving the call.
    this.quadMesh.material = material;
    r.setRenderTarget(target);
    r.render(this.quadScene, this.quadCamera);
  }

  /** @returns {THREE.WebGLRenderTarget|null} */
  level(i) {
    const idx = i | 0;
    return idx >= 0 && idx < this.levels.length ? this.levels[idx] : null;
  }

  /** @returns {THREE.Texture|null} */
  texture(i) {
    const rt = this.level(i);
    return rt ? rt.texture : null;
  }

  dispose() {
    for (const rt of this.levels) rt.dispose();
    this.levels.length = 0;
    this.width = 0;
    this.height = 0;
    this.copyMat.dispose();
    this.boxMat.dispose();
    if (this._ownsQuad) {
      this.quadMesh.geometry.dispose();
      this.quadMesh.material.dispose();
      this.quadMesh = null;
      this.quadScene = null;
      this.quadCamera = null;
    }
  }
}
