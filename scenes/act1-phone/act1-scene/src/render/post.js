import * as THREE from 'three';
import { env } from '../env.js';
import { FogPass } from './fog.js';
import { GIPass } from './postfx/gi.js';
import { BloomPass } from './postfx/bloom.js';
import { AutoExposure } from './postfx/exposure.js';
import { DofPass } from './postfx/dof.js';
import { GPUProfiler } from './profiler.js';

const QUAD_VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// composite scene + GI + fog into one HDR image, before exposure / DOF / bloom
const COMP_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tScene;
uniform sampler2D tFog;
uniform sampler2D tGI;
uniform float uFogEnabled;
uniform float uGIAmount;
uniform float uAOAmount;
void main(){
  vec3 col = texture2D(tScene, vUv).rgb;
  vec4 gi = texture2D(tGI, vUv);
  vec3 giCol = gi.rgb;
  giCol = mix(vec3(dot(giCol, vec3(0.299,0.587,0.114))), giCol, 0.55);
  col = col * mix(1.0, gi.a, uAOAmount) + giCol * uGIAmount;
  if (uFogEnabled > 0.5) {
    vec4 fg = texture2D(tFog, vUv);
    col = col * fg.a + fg.rgb;
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

const FINAL_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tComposite;
uniform sampler2D tBloom;
uniform sampler2D tScene;
uniform sampler2D tFog;
uniform sampler2D tExposure;
uniform vec2 uResolution;
uniform float uTime;
uniform float uExposure;
uniform float uAutoStrength;
uniform float uFade;
uniform float uGrain;
uniform float uVignette;
uniform float uFocus;
uniform float uBinary;
uniform float uSat;
uniform vec3 uTint;
uniform float uViewMode; // 0 final, 1 scene only, 2 fog only, 3 fog transmittance

float hash12(vec2 p){
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec3 aces(vec3 x){
  const float a=2.51, b=0.03, c=2.43, d=0.59, e=0.14;
  return clamp((x*(a*x+b))/(x*(c*x+d)+e), 0.0, 1.0);
}
vec3 toSRGB(vec3 c){
  return mix(c*12.92, 1.055*pow(max(c,vec3(0.0)), vec3(1.0/2.4)) - 0.055, step(0.0031308, c));
}

void main(){
  vec2 uv = vUv;
  if (uViewMode > 0.5 && uViewMode < 1.5) {
    vec3 c = aces(texture2D(tScene, uv).rgb * uExposure);
    gl_FragColor = vec4(toSRGB(clamp(c,0.0,1.0)) * uFade, 1.0);
    return;
  }
  if (uViewMode > 1.5 && uViewMode < 2.5) {
    vec4 fg = texture2D(tFog, uv);
    vec3 c = aces(fg.rgb * uExposure * 2.0);
    gl_FragColor = vec4(toSRGB(clamp(c,0.0,1.0)), 1.0);
    return;
  }
  if (uViewMode > 2.5) {
    vec3 c = pow(vec3(texture2D(tFog, uv).a), vec3(2.2));
    gl_FragColor = vec4(vec3(1.0 - c), 1.0);
    return;
  }

  // lens / analog framing: barrel distortion + chromatic aberration
  vec2 c0 = uv - 0.5;
  float r2 = dot(c0, c0);
  vec2 duv = 0.5 + c0 * (1.0 + r2 * 0.022);
  float ca = 0.00035 + 0.0014 * r2;
  vec3 col;
  col.r = texture2D(tComposite, duv + c0 * ca).r;
  col.g = texture2D(tComposite, duv).g;
  col.b = texture2D(tComposite, duv - c0 * ca).b;

  vec3 bloom;
  bloom.r = texture2D(tBloom, duv + c0 * ca).r;
  bloom.g = texture2D(tBloom, duv).g;
  bloom.b = texture2D(tBloom, duv - c0 * ca).b;
  col += bloom;

  float autoE = mix(1.0, texture2D(tExposure, vec2(0.5)).r, uAutoStrength);
  col *= uTint;
  col *= uExposure * autoE;
  col = aces(col);
  // gentle filmic S-curve
  vec3 s = col * col * (3.0 - 2.0 * col);
  col = mix(col, s, 0.58);
  // grade: cool shadows, warm highlights
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(col, col * vec3(0.88, 0.96, 1.12), (1.0 - lum) * 0.42);
  col = mix(col, col * vec3(1.07, 1.0, 0.90), lum * 0.34);
  col = mix(vec3(lum), col, uSat);
  // 低电量：量化成 4 档，像信号很差的监控画面
  if (uBinary > 0.001) {
    float lb = dot(col, vec3(0.299, 0.587, 0.114));
    float qb = floor(lb * 4.0 + 0.5) / 4.0;
    vec3 pq = mix(vec3(qb), col, 0.25);
    col = mix(col, pq, uBinary);
  }
  col += vec3(0.006, 0.005, 0.008) * (1.0 - col);
  vec2 q = uv - 0.5;
  float vig = 1.0 - uVignette * smoothstep(0.15, 0.95, dot(q,q)*1.9);
  col *= vig;
  // 未确认消息越多，可视范围越窄：椭圆外压暗 + 降饱和（uFocus = 1 时不生效）
  if (uFocus < 0.999) {
    // 纵向不压缩：focus 0.5 时椭圆的上下边缘也能盖住屏幕高度
    vec2 e = q * vec2(1.0, 0.8) / max(uFocus, 0.05);
    float r = length(e);
    // 渐变拉长：中心几乎不动，越往外越黑
    float m = smoothstep(0.35, 1.05, r);
    float l2 = dot(col, vec3(0.299, 0.587, 0.114));
    vec3 dark = mix(vec3(l2), col, 0.1) * 0.05;
    col = mix(col, dark, m);
  }
  // analog film grain
  float g = hash12(uv * uResolution * 0.72 + fract(uTime*7.13) * 137.0) - 0.5;
  float g2 = hash12(uv * uResolution * 0.31 + fract(uTime*3.71) * 71.0) - 0.5;
  col += (g * 0.6 + g2 * 0.4) * uGrain;
  col *= 1.0 - 0.01 * sin(uv.y * uResolution.y * 3.14159);
  col = toSRGB(clamp(col, 0.0, 1.0));
  col *= uFade;
  gl_FragColor = vec4(col, 1.0);
}
`;

// lightweight FXAA: kills the "pixelated projection" look of shadow/shaft edges
// when the low internal resolution is upscaled to the display.
const FXAA_FRAG = `
varying vec2 vUv;
uniform sampler2D tDiffuse;
uniform vec2 uTexel;
float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
void main(){
  vec3 nw = texture2D(tDiffuse, vUv + vec2(-1.0, -1.0) * uTexel).rgb;
  vec3 ne = texture2D(tDiffuse, vUv + vec2( 1.0, -1.0) * uTexel).rgb;
  vec3 sw = texture2D(tDiffuse, vUv + vec2(-1.0,  1.0) * uTexel).rgb;
  vec3 se = texture2D(tDiffuse, vUv + vec2( 1.0,  1.0) * uTexel).rgb;
  vec3 m  = texture2D(tDiffuse, vUv).rgb;
  float lNW = luma(nw), lNE = luma(ne), lSW = luma(sw), lSE = luma(se), lM = luma(m);
  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
  float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  if (lMax - lMin < max(0.028, lMax * 0.115)) { gl_FragColor = vec4(m, 1.0); return; }
  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), ((lNW + lSW) - (lNE + lSE)));
  float dirReduce = max((lNW + lNE + lSW + lSE) * 0.25 * 0.125, 0.0078125);
  float rcpMin = 1.0 / max(min(abs(dir.x), abs(dir.y)) + dirReduce, 1e-5);
  dir = clamp(dir * rcpMin, vec2(-8.0), vec2(8.0)) * uTexel;
  vec3 rgbA = 0.5 * (
    texture2D(tDiffuse, vUv + dir * (1.0 / 3.0 - 0.5)).rgb +
    texture2D(tDiffuse, vUv + dir * (2.0 / 3.0 - 0.5)).rgb);
  vec3 rgbB = rgbA * 0.5 + 0.25 * (
    texture2D(tDiffuse, vUv + dir * -0.5).rgb +
    texture2D(tDiffuse, vUv + dir * 0.5).rgb);
  float lB = luma(rgbB);
  gl_FragColor = vec4((lB < lMin || lB > lMax) ? rgbA : rgbB, 1.0);
}
`;

export class Post {
  constructor(renderer) {
    this.renderer = renderer;
    this.width = 1280;
    this.height = 720;
    this.quadScene = new THREE.Scene();
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);

    this.fog = new FogPass(renderer);
    this.fogEnabled = true;
    this.gi = new GIPass(renderer);
    this.gi.intensity = 1.35;
    this.gi.radius = 2.9;
    this.gi.aoStrength = 0.55;
    this.giEnabled = true;
    this.bloom = new BloomPass(renderer);
    this.bloomEnabled = true;
    this.bloom.setThreshold(2.55);
    this.exposure = new AutoExposure(renderer);
    this.exposureEnabled = true;
    this.exposure.minExposure = 0.75;
    this.exposure.maxExposure = 1.1;
    this.dof = new DofPass(renderer);
    this.dofEnabled = true;
    this.dof.focusDistance = 5.0;
    this.dof.strength = 0.008;
    this.dof.maxCoc = 0.007;
    this.dof.motionBlur = 0.3;
    this.frameIdx = 0;
    this.profiler = new GPUProfiler(renderer);
    this.sceneRT = null;
    this.compositeRT = null;
    this._makeTargets(1280, 720);

    this.compMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: COMP_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tScene: { value: null },
        tFog: { value: null },
        tGI: { value: null },
        uFogEnabled: { value: 1 },
        uGIAmount: { value: 0.55 },
        uAOAmount: { value: 1.0 },
      },
    });

    this.aaMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: FXAA_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: null },
        uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
      },
    });
    this.aaEnabled = true;

    this.finalMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: FINAL_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tComposite: { value: null },
        tBloom: { value: null },
        tScene: { value: null },
        tFog: { value: null },
        tExposure: { value: null },
        uResolution: { value: new THREE.Vector2(1280, 720) },
        uTime: { value: 0 },
        uExposure: { value: 1 },
        uAutoStrength: { value: 0.1 },
        uFade: { value: 0 },
        uGrain: { value: 0.022 },
        uVignette: { value: 0.38 },
        uFocus: { value: 1.0 },
        uBinary: { value: 0.0 },
        uSat: { value: 1.0 },
        uTint: { value: new THREE.Color(1, 0.995, 0.98) },
        uViewMode: { value: 0 },
      },
    });

    this.fade = 0;
    // fadeLock = true 时，fade 由外部驱动（第一幕结束的黑场转场），render 不再自增。
    // 默认 false，行为与之前完全一致。
    this.fadeLock = false;
    // 视野椭圆半径（1 = 全开，0.5 = 最窄）。由 main 按未确认消息数写入。
    this.focus = 1.0;
    // 画面量化强度（0 = 关，1 = 4 档）。
    // 用户验收后定：变暗由**时间曲线**驱动，不跟电量读数（电量只是时间的显示值）。
    // main.js 一行：post.setStoryTime(story.storyTime);   // 0 满电 → 1 没电
    this.binary = 0.0;
    this.storyTime = 0.0;
    this.time = 0;
    this.giAmount = 1.05;
    this.aoAmount = 1.0;
    this.exposureScale = 0.365;
    this.bloomStrength = 0.38;
  }

  _makeTargets(w, h) {
    if (this.sceneRT) this.sceneRT.dispose();
    if (this.compositeRT) this.compositeRT.dispose();
    const depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    depthTexture.minFilter = THREE.NearestFilter;
    depthTexture.magFilter = THREE.NearestFilter;
    this.sceneRT = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      depthTexture,
    });
    this.compositeRT = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
    if (this.aaRT) this.aaRT.dispose();
    this.aaRT = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
    if (this.aaMat) this.aaMat.uniforms.uTexel.value.set(1 / w, 1 / h);
    this.width = w;
    this.height = h;
    this.fog.resize(w, h);
    this.gi.resize(w, h);
    this.bloom.resize(w, h);
    this.exposure.resize(w, h);
    this.dof.resize(w, h);
  }

  resize(w, h) {
    this._makeTargets(w, h);
    this.finalMat.uniforms.uResolution.value.set(w, h);
  }

  /**
   * C2（用户验收后）：画面变暗/量化由**时间曲线**驱动，不读电量读数。
   * 电量只是时间的显示值（story.js 现在是严格时间曲线：120s → 1%，之后恒 1%）。
   * 映射沿用旧观感的"电量 10% 开始、2% 满档"：storyTime = 1 - battery/21，
   * 所以 t0 = 1 - 10/21 ≈ 0.5238 起量化，t1 = 1 - 2/21 ≈ 0.9048 满档。
   */
  setStoryTime(t) {
    const tt = Math.min(1, Math.max(0, Number(t) || 0));
    this.storyTime = tt;
    const t0 = 1 - 10 / 21;
    const t1 = 1 - 2 / 21;
    this.binary = tt <= t0 ? 0 : Math.min(1, (tt - t0) / (t1 - t0));
  }

  render(scene, camera, dt, engine) {
    this.time += dt;
    if (!this.fadeLock) this.fade = Math.min(1, this.fade + dt * 0.45);
    const r = this.renderer;
    if (engine && engine.shadowDirty) {
      r.shadowMap.needsUpdate = true;
      engine.shadowDirty = false;
    }
    r.info.autoReset = false;
    r.info.reset();
    this.profiler.begin('scene');
    r.setRenderTarget(this.sceneRT);
    r.clear();
    r.render(scene, camera);
    this.profiler.end('scene');
    this.stats = {
      calls: r.info.render.calls,
      triangles: r.info.render.triangles,
      geometries: r.info.memory.geometries,
      textures: r.info.memory.textures,
    };

    this.profiler.begin('gi');
    if (this.giEnabled) this.gi.render(this.sceneRT, camera, env.state, this.frameIdx++);
    this.profiler.end('gi');

    this.profiler.begin('fog');
    if (this.fogEnabled) this.fog.render(this.sceneRT, camera, engine, env.state, this.time);
    this.profiler.end('fog');

    // composite (scene + GI + fog) -> compositeRT
    const cu = this.compMat.uniforms;
    cu.tScene.value = this.sceneRT.texture;
    cu.tFog.value = this.fog.texture;
    cu.tGI.value = this.gi.texture;
    cu.uFogEnabled.value = this.fogEnabled ? 1 : 0;
    cu.uGIAmount.value = this.giEnabled ? this.giAmount : 0;
    cu.uAOAmount.value = this.giEnabled ? this.aoAmount : 0;
    this.profiler.begin('comp');
    r.setRenderTarget(this.compositeRT);
    this.quad.material = this.compMat;
    r.render(this.quadScene, this.quadCamera);
    this.profiler.end('comp');

    // edge-aware anti-aliasing before the low-res image is upscaled
    let baseTex = this.compositeRT.texture;
    this.profiler.begin('aa');
    if (this.aaEnabled) {
      const au = this.aaMat.uniforms;
      au.tDiffuse.value = this.compositeRT.texture;
      r.setRenderTarget(this.aaRT);
      this.quad.material = this.aaMat;
      r.render(this.quadScene, this.quadCamera);
      baseTex = this.aaRT.texture;
    }
    this.profiler.end('aa');

    // auto exposure from the composite
    const paletteExposure = (env.state ? env.state.exposure : 1) * this.exposureScale;
    let exposureTex = null;
    this.profiler.begin('expo');
    if (this.exposureEnabled) {
      this.exposure.render(baseTex, dt);
      exposureTex = this.exposure.texture;
    }
    this.profiler.end('expo');

    // depth of field (+ camera motion smear)
    let colorTex = baseTex;
    this.profiler.begin('dof');
    if (this.dofEnabled) {
      this.dof.render(baseTex, this.sceneRT.depthTexture, camera, dt);
      if (this.dof.texture) colorTex = this.dof.texture;
    }
    this.profiler.end('dof');

    // bloom from the composite (keeps the glow crisp)
    this.profiler.begin('bloom');
    if (this.bloomEnabled) {
      this.bloom.setStrength(this.bloomStrength * (env.state ? env.state.bloom : 1));
      this.bloom.render(baseTex, paletteExposure + 1e-4);
    }
    this.profiler.end('bloom');

    r.setRenderTarget(null);
    const u = this.finalMat.uniforms;
    u.tComposite.value = colorTex;
    u.tBloom.value = this.bloomEnabled ? this.bloom.texture : null;
    u.tScene.value = this.sceneRT.texture;
    u.tFog.value = this.fog.texture;
    u.tExposure.value = exposureTex;
    u.uTime.value = this.time;
    u.uExposure.value = paletteExposure;
    u.uFade.value = this.fade * this.fade * (3 - 2 * this.fade);
    u.uSat.value = this.satScale ?? 1.02;
    u.uGrain.value = this.grain ?? 0.022;
    u.uVignette.value = this.vignette ?? 0.38;
    u.uFocus.value = this.focus ?? 1.0;
    u.uBinary.value = this.binary ?? 0.0;
    this.quad.material = this.finalMat;
    this.profiler.begin('final');
    r.render(this.quadScene, this.quadCamera);
    this.profiler.end('final');
    this.profiler.poll();
    return this.fade;
  }
}
