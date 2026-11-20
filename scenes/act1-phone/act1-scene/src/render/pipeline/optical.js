/**
 * optical stage（v2）—— 把「抗锯齿 + 景深」解算成**一张满分辨率 HDR**。
 *
 * 输出契约：`rgb` = 颜色，`alpha` = 景深 coverage（0 = 全清晰，1 = 全虚化）。
 * 之后 final pass 只从这一张图取色，不再自己混「锐利层 / 模糊层」。
 *
 * 为什么单列一层
 *   v1：composite → aaRT → DofPass 输出 blurTex → final 同时采样
 *       `tComposite`(aaRT/lod 模糊) 与 `tDof`，按 coverage 混。
 *       这等于把「两个不同分辨率、不同采样密度、不同历史」的缓冲在最终像素上再插值一次；
 *       色差（R/G/B 三个不同 UV）与桶形畸变会把这个混合差放大到边缘上，形成彩色串珠。
 *   v2：混合只发生在这里，写进一张图；final 只做「单源采样 + 调色」。
 *
 * AA 的第二个修复：v1 的 FXAA 直接拿 HDR 亮度做阈值（`max(0.028, lMax*0.115)`）。
 *   HDR 亮度的动态范围是 0..几十，这个「相对阈值」在暗场里几乎恒为小量，
 *   于是 FXAA 在暗场把所有像素都判成边缘，反而把噪点抹成一条条横纹。
 *   v2 用感知代理 `l/(1+l)` 做边缘判定（与最终观感一致），仍然在 HDR 上混合颜色。
 */

const FXAA_V2_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tDiffuse;
uniform vec2 uTexel;
uniform float uContrast;   // 感知域边缘阈值（越小越激进）

// 感知亮度代理：0..1 有界，暗场也能分辨「真的边缘」与「数值噪声」
float pluma(vec3 c) {
  float l = dot(max(c, vec3(0.0)), vec3(0.299, 0.587, 0.114));
  return l / (1.0 + l);
}

void main(){
  vec3 nw = texture2D(tDiffuse, vUv + vec2(-1.0, -1.0) * uTexel).rgb;
  vec3 ne = texture2D(tDiffuse, vUv + vec2( 1.0, -1.0) * uTexel).rgb;
  vec3 sw = texture2D(tDiffuse, vUv + vec2(-1.0,  1.0) * uTexel).rgb;
  vec3 se = texture2D(tDiffuse, vUv + vec2( 1.0,  1.0) * uTexel).rgb;
  vec3 m  = texture2D(tDiffuse, vUv).rgb;
  // v2：输出 alpha=0（"全清晰"），供 final 做颗粒/虚化的调制
  float lNW = pluma(nw), lNE = pluma(ne), lSW = pluma(sw), lSE = pluma(se), lM = pluma(m);
  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
  float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  if (lMax - lMin < uContrast) { gl_FragColor = vec4(m, 0.0); return; }
  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), ((lNW + lSW) - (lNE + lSE)));
  float dirReduce = max((lNW + lNE + lSW + lSE) * 0.25 * 0.125, 0.00390625);
  float rcpMin = 1.0 / max(min(abs(dir.x), abs(dir.y)) + dirReduce, 1e-5);
  dir = clamp(dir * rcpMin, vec2(-8.0), vec2(8.0)) * uTexel;
  vec3 rgbA = 0.5 * (
    texture2D(tDiffuse, vUv + dir * (1.0 / 3.0 - 0.5)).rgb +
    texture2D(tDiffuse, vUv + dir * (2.0 / 3.0 - 0.5)).rgb);
  vec3 rgbB = rgbA * 0.5 + 0.25 * (
    texture2D(tDiffuse, vUv + dir * -0.5).rgb +
    texture2D(tDiffuse, vUv + dir * 0.5).rgb);
  float lB = pluma(rgbB);
  gl_FragColor = vec4(((lB < lMin || lB > lMax) ? rgbA : rgbB), 0.0);
}
`;

const RESOLVE_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tSharp;
uniform sampler2D tBlur;
uniform float uHasBlur;
void main() {
  vec3 sharp = texture2D(tSharp, vUv).rgb;
  if (uHasBlur < 0.5) { gl_FragColor = vec4(sharp, 0.0); return; }
  vec4 blur = texture2D(tBlur, vUv);
  float a = clamp(blur.a, 0.0, 1.0);
  // blur.rgb 是「模糊部分的前乘颜色」：清晰部分按 (1-a) 保留
  vec3 col = mix(sharp, vec3(0.0), a) + blur.rgb;
  gl_FragColor = vec4(max(col, vec3(0.0)), a);
}
`;

export class OpticalStage {
  /**
   * @param {THREE} THREE
   * @param {object} deps
   * @param {object} deps.quad  FullscreenQuad（与 Post 共用）
   * @param {object} deps.makeTarget (w,h)=>WebGLRenderTarget
   */
  constructor(THREE, { quad, makeTarget, dof = null }) {
    this.THREE = THREE;
    this.quad = quad;
    this.makeTarget = makeTarget;
    this.dof = dof;
    this.aaMat = new THREE.ShaderMaterial({
      name: 'pipeline.aa',
      vertexShader: /* glsl */`
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: FXAA_V2_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: null },
        uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
        uContrast: { value: 0.016 },
      },
    });
    this.aaEnabled = true;
    this.aaRT = null;
    // DOF 解算：把「清晰层 + 模糊层 + coverage」合成一张满分辨率 HDR（见 RESOLVE_FRAG）
    this.resolveRT = null;
    this.resolveMat = new THREE.ShaderMaterial({
      name: 'pipeline.resolve',
      vertexShader: /* glsl */`
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: RESOLVE_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tSharp: { value: null },
        tBlur: { value: null },
        uHasBlur: { value: 0 },
      },
    });
    this.w = 0;
    this.h = 0;
    this.stats = { aaRuns: 0, dofRuns: 0, resolveRuns: 0 };
  }

  resize(w, h) {
    const W = Math.max(2, Math.round(w));
    const H = Math.max(2, Math.round(h));
    if (this.aaRT && this.w === W && this.h === H) return;
    if (this.aaRT) this.aaRT.dispose();
    this.aaRT = this.makeTarget(W, H);
    this.aaRT.texture.name = `optical.aa:${W}x${H}`;
    if (this.resolveRT) this.resolveRT.dispose();
    this.resolveRT = this.makeTarget(W, H);
    this.resolveRT.texture.name = `optical.resolve:${W}x${H}`;
    this.w = W;
    this.h = H;
    this.aaMat.uniforms.uTexel.value.set(1 / W, 1 / H);
  }

  /**
   * @param {object} o
   * @param {THREE.Texture} o.colorTex  满分辨率 HDR（composite 结果）
   * @param {THREE.Texture} o.depthTex  场景深度
   * @param {THREE.Camera} o.camera
   * @param {number} o.dt
   * @param {number} o.finaleP
   * @param {boolean} o.dofEnabled
   * @returns {{texture: THREE.Texture, hasCoverage: boolean}}
   */
  render({ colorTex, depthTex, camera, dt, finaleP = 0, dofEnabled = true }) {
    const renderer = this._renderer || this.THREE.renderer;
    if (!renderer) throw new Error('OpticalStage.render: renderer not bound (call bind(renderer))');
    let tex = colorTex;
    let sharpTex = colorTex;
    let hasCoverage = false;

    if (this.aaEnabled) {
      const u = this.aaMat.uniforms;
      u.tDiffuse.value = tex;
      this.quad.render(renderer, this.aaMat, this.aaRT);
      tex = this.aaRT.texture;
      sharpTex = tex;
      hasCoverage = false; // AA 输出 alpha=0
      this.stats.aaRuns++;
    }

    if (dofEnabled && this.dof) {
      const out = this.dof.render(tex, depthTex, camera, dt, finaleP);
      if (out && out !== tex) {
        // v2：在同一张满分辨率图上把「清晰 + 模糊」解算掉（v1 是在 final 里按 coverage 混两张图）
        sharpTex = tex;
        const ru = this.resolveMat.uniforms;
        ru.tSharp.value = tex;
        ru.tBlur.value = out;
        ru.uHasBlur.value = 1;
        this.quad.render(renderer, this.resolveMat, this.resolveRT);
        tex = this.resolveRT.texture;
        hasCoverage = true;
        this.stats.dofRuns++;
        this.stats.resolveRuns++;
      }
    }
    return { texture: tex, sharpTexture: sharpTex, hasCoverage };
  }

  bind(renderer) {
    this._renderer = renderer;
    return this;
  }

  dispose() {
    this.aaRT?.dispose();
    this.aaMat.dispose();
  }
}
