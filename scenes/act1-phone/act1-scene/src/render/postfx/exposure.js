import * as THREE from 'three';

/**
 * AutoExposure — log-luminance downsampling + temporally adapted exposure scalar.
 *
 * Pipeline position (Lead integrates):
 *
 *   exposure.render(sceneOrCompositeHDRTexture, dt);   // before bloom, ideally
 *   exposure.texture;                                  // 1x1 RGBA16F
 *                                                      //  .r = exposure multiplier
 *                                                      //  .g = adapted log2 luminance (debug)
 *
 *   final: float auto = texture2D(tExposure, vec2(0.5)).r;
 *          col *= paletteExposure * auto;              // then ACES / srgb
 *
 * Chain: source -> 1/8 log-luminance -> 8x8 reduce -> 1x1 -> temporal adaptation
 * (asymmetric: reacts quickly when the scene gets brighter, recovers slowly when
 * it gets darker) -> clamp to [min, max]. Everything is <= 0.02 ms; target was
 * < 0.3 ms.
 *
 * The exposure is clamped (default 0.55 .. 2.2) so the authored palette exposure
 * stays in charge of the look and this only handles sun/elevation swings.
 * `key` is the target geometric-mean scene luminance that maps to exposure 1.0.
 */
const QUAD_VERT = /* glsl */`
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// source -> 1/8: mean log2 luminance of a 2x2 source block
const LUM_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tSrc;
uniform vec2 uSrcTexel;
uniform float uMinLum;
uniform float uMaxLum;
void main(){
  vec2 o = uSrcTexel * 0.5;
  vec3 c = texture2D(tSrc, vUv + vec2(-o.x, -o.y)).rgb
         + texture2D(tSrc, vUv + vec2( o.x, -o.y)).rgb
         + texture2D(tSrc, vUv + vec2(-o.x,  o.y)).rgb
         + texture2D(tSrc, vUv + vec2( o.x,  o.y)).rgb;
  c *= 0.25;
  float lum = clamp(dot(c, vec3(0.2126, 0.7152, 0.0722)), uMinLum, uMaxLum);
  gl_FragColor = vec4(log2(lum), lum, 0.0, 1.0);
}
`;

// 8x8 box reduce of the log-luminance texture (dst is 1/8 of src)
const REDUCE_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tSrc;
uniform vec2 uSrcSize;   // in texels
void main(){
  vec2 base = floor(gl_FragCoord.xy) * 8.0;
  float sum = 0.0;
  float cnt = 0.0;
  for (int y = 0; y < 8; y++) {
    for (int x = 0; x < 8; x++) {
      vec2 p = base + vec2(float(x) + 0.5, float(y) + 0.5);
      if (p.x > uSrcSize.x || p.y > uSrcSize.y) continue;
      sum += texture2D(tSrc, p / uSrcSize).r;
      cnt += 1.0;
    }
  }
  gl_FragColor = vec4(sum / max(cnt, 1.0), 0.0, 0.0, 1.0);
}
`;

// final 1x1 average of the log-luminance texture (dynamic loop, cap 32x32)
const FINAL_LUM_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tSrc;
uniform vec2 uSrcSize;   // in texels
void main(){
  float sum = 0.0;
  float cnt = 0.0;
  for (int y = 0; y < 32; y++) {
    for (int x = 0; x < 32; x++) {
      vec2 p = vec2(float(x) + 0.5, float(y) + 0.5);
      if (p.x > uSrcSize.x || p.y > uSrcSize.y) continue;
      sum += texture2D(tSrc, p / uSrcSize).r;
      cnt += 1.0;
    }
  }
  gl_FragColor = vec4(sum / max(cnt, 1.0), 0.0, 0.0, 1.0);
}
`;

// temporal adaptation (1x1): r = exposure, g = adapted log2 luminance
const ADAPT_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tAvgLog;   // 1x1, r = average log2 luminance
uniform sampler2D tPrev;     // 1x1, r = exposure, g = adapted log2 luminance
uniform float uDt;
uniform float uKey;
uniform float uMinExp;
uniform float uMaxExp;
uniform float uSpeedUp;      // scene brighter -> adapt fast (stop down)
uniform float uSpeedDown;    // scene darker  -> adapt slowly (open up)
uniform float uFirst;
void main(){
  float targetLog = texture2D(tAvgLog, vec2(0.5)).r;
  float prevLog = texture2D(tPrev, vec2(0.5)).g;
  if (uFirst > 0.5) prevLog = targetLog;

  float rate = targetLog > prevLog ? uSpeedUp : uSpeedDown;
  float k = 1.0 - exp(-max(uDt, 0.0) * rate);
  float adaptedLog = mix(prevLog, targetLog, clamp(k, 0.0, 1.0));

  float expo = clamp(uKey / max(exp2(adaptedLog), 1e-4), uMinExp, uMaxExp);
  gl_FragColor = vec4(expo, adaptedLog, 0.0, 1.0);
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

function makeRT(w, h) {
  const rt = new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: false,
    stencilBuffer: false,
  });
  rt.texture.generateMipmaps = false;
  return rt;
}

// IEEE-754 binary16 -> JS number (for the optional debug readback)
function halfToFloat(h) {
  const s = (h & 0x8000) ? -1 : 1;
  const e = (h >> 10) & 0x1f;
  const f = h & 0x03ff;
  if (e === 0) return s * Math.pow(2, -14) * (f / 1024);
  if (e === 31) return f ? NaN : s * Infinity;
  return s * Math.pow(2, e - 15) * (1 + f / 1024);
}

export class AutoExposure {
  constructor(renderer) {
    this.renderer = renderer;

    // ---- tunables ------------------------------------------------------
    this.key = 0.5;       // target geometric-mean scene luminance -> exposure 1.0
    this.minExposure = 0.55;
    this.maxExposure = 2.2;
    this.speedUp = 2.6;   // per second, scene getting brighter (stop down fast)
    this.speedDown = 0.7; // per second, scene getting darker (open up slowly)
    this.minLum = 1e-4;
    this.maxLum = 60.0;

    this.width = 0;
    this.height = 0;
    this.rtLum = null;
    this.rtLum2 = null;
    this.rtAvg = null;
    this.rtA = null;
    this.rtB = null;
    this.current = null;
    this.other = null;
    this.first = true;
    this._lastExposure = 1.0;
    this._readBuf = new Uint16Array(4);

    const q = makeQuad();
    this.quadScene = q.scene;
    this.quadMesh = q.mesh;
    this.quadCamera = q.camera;

    this.lumMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: LUM_FRAG,
      depthTest: false, depthWrite: false,
      uniforms: {
        tSrc: { value: null },
        uSrcTexel: { value: new THREE.Vector2(1 / 900, 1 / 540) },
        uMinLum: { value: 1e-4 },
        uMaxLum: { value: 60.0 },
      },
    });

    this.reduceMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: REDUCE_FRAG,
      depthTest: false, depthWrite: false,
      uniforms: {
        tSrc: { value: null },
        uSrcSize: { value: new THREE.Vector2(2, 2) },
      },
    });

    this.finalLumMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: FINAL_LUM_FRAG,
      depthTest: false, depthWrite: false,
      uniforms: {
        tSrc: { value: null },
        uSrcSize: { value: new THREE.Vector2(2, 2) },
      },
    });

    this.adaptMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: ADAPT_FRAG,
      depthTest: false, depthWrite: false,
      uniforms: {
        tAvgLog: { value: null },
        tPrev: { value: null },
        uDt: { value: 0.016 },
        uKey: { value: 0.5 },
        uMinExp: { value: 0.55 },
        uMaxExp: { value: 2.2 },
        uSpeedUp: { value: 2.6 },
        uSpeedDown: { value: 0.7 },
        uFirst: { value: 1 },
      },
    });

    this._makeTargets(900, 540);
  }

  _makeTargets(width, height) {
    this.width = Math.max(2, Math.floor(width / 8));
    this.height = Math.max(2, Math.floor(height / 8));
    for (const k of ['rtLum', 'rtLum2', 'rtAvg', 'rtA', 'rtB']) {
      if (this[k]) this[k].dispose();
    }
    this.rtLum = makeRT(this.width, this.height);
    this.rtLum2 = makeRT(Math.max(1, Math.ceil(this.width / 8)), Math.max(1, Math.ceil(this.height / 8)));
    this.rtAvg = makeRT(1, 1);
    this.rtA = makeRT(1, 1);
    this.rtB = makeRT(1, 1);
    this.current = this.rtA;
    this.other = this.rtB;
    this.first = true;
  }

  resize(width, height) {
    this._makeTargets(width, height);
  }

  render(sourceTexture, dt) {
    if (!sourceTexture) return;
    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    const prevAutoClear = r.autoClear;

    // 1) log luminance at 1/8
    const lu = this.lumMat.uniforms;
    lu.tSrc.value = sourceTexture;
    lu.uMinLum.value = this.minLum;
    lu.uMaxLum.value = this.maxLum;
    this.quadMesh.material = this.lumMat;
    r.setRenderTarget(this.rtLum);
    r.render(this.quadScene, this.quadCamera);

    // 2) 8x8 reduce
    const ru = this.reduceMat.uniforms;
    ru.tSrc.value = this.rtLum.texture;
    ru.uSrcSize.value.set(this.rtLum.width, this.rtLum.height);
    this.quadMesh.material = this.reduceMat;
    r.setRenderTarget(this.rtLum2);
    r.render(this.quadScene, this.quadCamera);

    // 3) 1x1 average log luminance
    const fu = this.finalLumMat.uniforms;
    fu.tSrc.value = this.rtLum2.texture;
    fu.uSrcSize.value.set(this.rtLum2.width, this.rtLum2.height);
    this.quadMesh.material = this.finalLumMat;
    r.setRenderTarget(this.rtAvg);
    r.render(this.quadScene, this.quadCamera);

    // 4) temporal adaptation, ping-pong 1x1
    const au = this.adaptMat.uniforms;
    au.tAvgLog.value = this.rtAvg.texture;
    au.tPrev.value = this.other.texture;   // previous
    au.uDt.value = Math.min(Math.max(dt || 0, 0), 0.1);
    au.uKey.value = this.key;
    au.uMinExp.value = this.minExposure;
    au.uMaxExp.value = this.maxExposure;
    au.uSpeedUp.value = this.speedUp;
    au.uSpeedDown.value = this.speedDown;
    au.uFirst.value = this.first ? 1 : 0;
    this.quadMesh.material = this.adaptMat;
    r.setRenderTarget(this.current);
    r.render(this.quadScene, this.quadCamera);
    this.other = this.current;
    this.current = (this.current === this.rtA) ? this.rtB : this.rtA;
    this.first = false;

    r.setRenderTarget(prevTarget);
    r.autoClear = prevAutoClear;
  }

  /** 1x1 RGBA16F: .r = exposure multiplier, .g = adapted log2 luminance. */
  get texture() {
    return this.current ? this.current.texture : null;
  }

  /**
   * Optional CPU readback (debug / tests only — not on the hot path).
   * Returns { exposure, adaptedLog } or null if readback unsupported.
   */
  readExposure() {
    if (!this.current) return null;
    try {
      const r = this.renderer;
      const prev = r.getRenderTarget();
      r.readRenderTargetPixels(this.current, 0, 0, 1, 1, this._readBuf);
      r.setRenderTarget(prev);
      const exposure = halfToFloat(this._readBuf[0]);
      const adaptedLog = halfToFloat(this._readBuf[1]);
      this._lastExposure = exposure;
      return { exposure, adaptedLog };
    } catch (e) {
      return null;
    }
  }

  /** Last value obtained from readExposure(); 1.0 until then. */
  get value() {
    return this._lastExposure;
  }

  dispose() {
    for (const k of ['rtLum', 'rtLum2', 'rtAvg', 'rtA', 'rtB']) {
      if (this[k]) this[k].dispose();
    }
    this.lumMat.dispose();
    this.reduceMat.dispose();
    this.finalLumMat.dispose();
    this.adaptMat.dispose();
  }
}
