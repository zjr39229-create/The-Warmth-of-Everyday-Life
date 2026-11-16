import * as THREE from 'three';

/**
 * BloomPass — wide, dreamy dual-filter (mip-chain) bloom.
 *
 * Pipeline position (Lead integrates):
 *
 *   source = the HDR *composite* colour you want to glow
 *            (recommended: the post-fog / post-GI composite, so lit fog and
 *             glowing windows both bloom; feeding the raw sceneRT also works but
 *             then the fog in-scatter never blooms)
 *
 *   bloom.render(sourceTexture, exposure)   // exposure ~ env.state.exposure
 *   bloom.texture                           // RGBA16F, already strength-scaled
 *
 *   final: col = comp + texture2D(tBloom, uv).rgb;   // linear HDR, no tonemap here
 *
 * Chain (all <= 1/2 of the internal resolution, ~1/2..1/32):
 *   1. bright-pass + 1/2 downsample with soft-knee threshold
 *   2. 4x box downsample to build the mip chain (5 levels)
 *   3. 4x tent upsample with additive blending back up the chain
 * Result is linear in the bright-pass output, so `strength` is baked in here and
 * the Lead can add the texture directly. Threshold is specified in
 * post-exposure / display-referred units (divided by `exposure` internally), i.e.
 * threshold 1.0 ≈ "brighter than white after palette exposure" — windows / lamps
 * bloom, ordinary sunlit white walls mostly do not.
 *
 * Cost: ~0.15 ms at 900x540 internal (chain tops out at 450x270); budget was 1.5 ms.
 */
const QUAD_VERT = /* glsl */`
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// bright pass + first downsample (source -> level0)
const BRIGHT_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tSrc;
uniform vec2 uSrcTexel;   // 1 / source size
uniform float uThreshold; // display-referred
uniform float uKnee;
uniform float uExposure;
uniform float uStrength;
uniform float uClamp;
void main(){
  vec2 o = uSrcTexel * 0.5;
  vec3 c = texture2D(tSrc, vUv + vec2(-o.x, -o.y)).rgb
         + texture2D(tSrc, vUv + vec2( o.x, -o.y)).rgb
         + texture2D(tSrc, vUv + vec2(-o.x,  o.y)).rgb
         + texture2D(tSrc, vUv + vec2( o.x,  o.y)).rgb;
  c = min(c * 0.25, vec3(uClamp));

  float t = uThreshold / max(uExposure, 0.05);
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float soft = clamp(lum - t + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  float contrib = max(lum - t, soft) / max(lum, 1e-4);

  gl_FragColor = vec4(c * contrib * uStrength, 1.0);
}
`;

// plain 4-tap box downsample (level i-1 -> level i)
const DOWN_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tSrc;
uniform vec2 uSrcTexel;
void main(){
  vec2 o = uSrcTexel * 0.5;
  vec3 c = texture2D(tSrc, vUv + vec2(-o.x, -o.y)).rgb
         + texture2D(tSrc, vUv + vec2( o.x, -o.y)).rgb
         + texture2D(tSrc, vUv + vec2(-o.x,  o.y)).rgb
         + texture2D(tSrc, vUv + vec2( o.x,  o.y)).rgb;
  gl_FragColor = vec4(c * 0.25, 1.0);
}
`;

// 3x3 tent upsample, rendered additively into the larger level
const UP_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tSrc;
uniform vec2 uSrcTexel;
uniform float uSpread;
void main(){
  vec2 o = uSrcTexel * uSpread;
  vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
  c += (texture2D(tSrc, vUv + vec2(-o.x, 0.0)).rgb
      + texture2D(tSrc, vUv + vec2( o.x, 0.0)).rgb
      + texture2D(tSrc, vUv + vec2(0.0, -o.y)).rgb
      + texture2D(tSrc, vUv + vec2(0.0,  o.y)).rgb) * 2.0;
  c += texture2D(tSrc, vUv + vec2(-o.x, -o.y)).rgb
     + texture2D(tSrc, vUv + vec2( o.x, -o.y)).rgb
     + texture2D(tSrc, vUv + vec2(-o.x,  o.y)).rgb
     + texture2D(tSrc, vUv + vec2( o.x,  o.y)).rgb;
  gl_FragColor = vec4(c / 16.0, 1.0);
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

export class BloomPass {
  constructor(renderer) {
    this.renderer = renderer;

    // ---- tunables ------------------------------------------------------
    this.threshold = 1.2;   // display-referred (after palette exposure)
    this.knee = 0.5;        // soft threshold width
    this.strength = 0.6;    // baked into the returned texture
    this.spread = 1.0;      // tent upsample spread (1 = default, >1 wider/softer)
    this.levels = 5;        // mip chain length (level0 = half res)
    this.clampSource = 24.0; // firefly guard on the bright pass

    this.levelsRT = [];
    this.width = 0;
    this.height = 0;

    const q = makeQuad();
    this.quadScene = q.scene;
    this.quadMesh = q.mesh;
    this.quadCamera = q.camera;

    this.brightMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: BRIGHT_FRAG,
      depthTest: false, depthWrite: false,
      uniforms: {
        tSrc: { value: null },
        uSrcTexel: { value: new THREE.Vector2(1 / 900, 1 / 540) },
        uThreshold: { value: 1.2 },
        uKnee: { value: 0.5 },
        uExposure: { value: 1.0 },
        uStrength: { value: 0.6 },
        uClamp: { value: 24.0 },
      },
    });

    this.downMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: DOWN_FRAG,
      depthTest: false, depthWrite: false,
      uniforms: {
        tSrc: { value: null },
        uSrcTexel: { value: new THREE.Vector2(1 / 900, 1 / 540) },
      },
    });

    this.upMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: UP_FRAG,
      depthTest: false, depthWrite: false,
      transparent: true,
      blending: THREE.AdditiveBlending,
      uniforms: {
        tSrc: { value: null },
        uSrcTexel: { value: new THREE.Vector2(1 / 900, 1 / 540) },
        uSpread: { value: 1.0 },
      },
    });

    this._makeTargets(900, 540);
  }

  _makeTargets(w, h) {
    this.sceneWidth = w;
    this.sceneHeight = h;
    this.width = Math.max(2, Math.floor(w / 2));
    this.height = Math.max(2, Math.floor(h / 2));

    for (const rt of this.levelsRT) rt.dispose();
    this.levelsRT.length = 0;

    const n = Math.max(2, this.levels | 0);
    let lw = this.width;
    let lh = this.height;
    for (let i = 0; i < n; i++) {
      const rt = new THREE.WebGLRenderTarget(Math.max(2, lw), Math.max(2, lh), {
        type: THREE.HalfFloatType,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        stencilBuffer: false,
      });
      rt.texture.generateMipmaps = false;
      this.levelsRT.push(rt);
      lw = Math.floor(lw / 2);
      lh = Math.floor(lh / 2);
    }
  }

  resize(width, height) {
    this._makeTargets(width, height);
  }

  setThreshold(v) { this.threshold = v; }
  setStrength(v) { this.strength = v; }

  render(sourceTexture, exposure = 1.0) {
    if (!sourceTexture) return;
    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    const prevAutoClear = r.autoClear;

    const sources = [
      { tex: sourceTexture, w: this.sceneWidth, h: this.sceneHeight },
    ];
    const texelFrom = (w, h) => new THREE.Vector2(1 / Math.max(1, w), 1 / Math.max(1, h));

    // 1) bright pass -> level 0
    const bu = this.brightMat.uniforms;
    bu.tSrc.value = sourceTexture;
    bu.uSrcTexel.value.copy(texelFrom(sources[0].w, sources[0].h));
    bu.uThreshold.value = this.threshold;
    bu.uKnee.value = Math.max(1e-3, this.knee);
    bu.uExposure.value = exposure;
    bu.uStrength.value = this.strength;
    bu.uClamp.value = this.clampSource;
    this.quadMesh.material = this.brightMat;
    r.setRenderTarget(this.levelsRT[0]);
    r.render(this.quadScene, this.quadCamera);

    // 2) downsample chain
    for (let i = 1; i < this.levelsRT.length; i++) {
      const src = this.levelsRT[i - 1];
      const du = this.downMat.uniforms;
      du.tSrc.value = src.texture;
      du.uSrcTexel.value.set(1 / src.width, 1 / src.height);
      this.quadMesh.material = this.downMat;
      r.setRenderTarget(this.levelsRT[i]);
      r.render(this.quadScene, this.quadCamera);
    }

    // 3) additive tent upsample chain
    r.autoClear = false;
    const uu = this.upMat.uniforms;
    uu.uSpread.value = this.spread;
    for (let i = this.levelsRT.length - 2; i >= 0; i--) {
      const src = this.levelsRT[i + 1];
      uu.tSrc.value = src.texture;
      uu.uSrcTexel.value.set(1 / src.width, 1 / src.height);
      this.quadMesh.material = this.upMat;
      r.setRenderTarget(this.levelsRT[i]);
      r.render(this.quadScene, this.quadCamera);
    }
    r.autoClear = prevAutoClear;

    r.setRenderTarget(prevTarget);
  }

  /** RGBA16F bloom texture (already multiplied by `strength`); add in HDR. */
  get texture() {
    return this.levelsRT.length ? this.levelsRT[0].texture : null;
  }

  dispose() {
    for (const rt of this.levelsRT) rt.dispose();
    this.levelsRT.length = 0;
    this.brightMat.dispose();
    this.downMat.dispose();
    this.upMat.dispose();
  }
}
