// 后期管线：场景 RT（HDR + 深度纹理）→ DOF（1/2 分辨率 12 tap）→ bloom（1/2 + 1/4）
//           → 合成（分级 C1 淡暖梦幻 / 颗粒 / 暗角 / 曝光）。
// 深度约定：点 shader 直接写 NDC z = (z_world-0.1)/239.9*2-1，所以深度纹理值 d ∈ [0,1]
// 与视距线性：z_world = d * 239.9 + 0.1。DOF 反推 CoC 不需要逆矩阵。
import { FBO, program, uniforms, drawFullscreen, unbind } from './gl.js';
import { FrostField } from './frost-field.js';

const VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
layout(location=1) in vec2 aUv;
out vec2 vUv;
void main(){ vUv = aUv; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const DOF_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tColor, tDepth;
uniform vec2 uSceneSize;
uniform float uFocus, uStrength, uMaxCoc, uFrame, uFar;
#define TAPS 42
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float zOf(float d){ return d >= 0.99999 ? 900.0 : d * uFar + 0.1; }
float cocOf(float z){ return clamp(uStrength * abs(z - uFocus) / max(z, 0.25), 0.0, uMaxCoc); }
void main(){
  float d = texture(tDepth, vUv).r;
  float z = zOf(d);
  float coc = cocOf(z);
  float radiusPx = coc * uSceneSize.y * 0.5;   // 1/2 分辨率下的半径
  vec3 center = texture(tColor, vUv).rgb;
  if (radiusPx < 0.6) { o = vec4(center, 1.0); return; }
  vec3 sum = center;
  float wsum = 1.0;
  const float sector = 1.04719755;
  vec2 texel = 1.0 / uSceneSize;
  for (int i = 0; i < TAPS; i++){
    float fi = float(i);
    float r = radiusPx * sqrt((fi + 0.5) / float(TAPS));
    float a = fi * 2.39996323;
    r *= .8660254 / cos(mod(a,sector)-sector*.5);
    vec2 off = vec2(cos(a), sin(a)) * r * 2.0 * texel;
    vec2 suv = clamp(vUv + off, vec2(0.0), vec2(1.0));
    vec3 sc = texture(tColor, suv).rgb;
    float sz = zOf(texture(tDepth, suv).r);
    float scoc = cocOf(sz) * uSceneSize.y * 0.5;
    float w = smoothstep(r - 1.0, r + 1.0, scoc);
    w *= 1.0 + 2.4 * smoothstep(.62,.94,max(sc.r,max(sc.g,sc.b)));
    sum += sc * w;
    wsum += w;
  }
  o = vec4(sum / wsum, 1.0);
}`;

const BRIGHT_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uThreshold, uKnee, uStrength;
void main(){
  vec2 h = uTexel * 0.75;
  vec3 c = texture(tSrc, vUv + vec2(-h.x, -h.y)).rgb
         + texture(tSrc, vUv + vec2( h.x, -h.y)).rgb
         + texture(tSrc, vUv + vec2(-h.x,  h.y)).rgb
         + texture(tSrc, vUv + vec2( h.x,  h.y)).rgb;
  c *= 0.25;
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float w = smoothstep(uThreshold, uThreshold + max(uKnee, 1e-4), lum);
  o = vec4(c * w * uStrength, 1.0);
}`;

const BLUR_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tSrc;
uniform vec2 uDir;
void main(){
  vec3 c  = texture(tSrc, vUv).rgb * 0.227027;
  c += (texture(tSrc, vUv + uDir * 1.384615).rgb + texture(tSrc, vUv - uDir * 1.384615).rgb) * 0.316216;
  c += (texture(tSrc, vUv + uDir * 3.230769).rgb + texture(tSrc, vUv - uDir * 3.230769).rgb) * 0.070270;
  o = vec4(c, 1.0);
}`;

const COPY_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tSrc;
uniform vec2 uTexel;
void main(){
  vec2 h = uTexel * 0.5;
  o = vec4(0.25 * (texture(tSrc, vUv + vec2(-h.x,-h.y)).rgb + texture(tSrc, vUv + vec2(h.x,-h.y)).rgb
                 + texture(tSrc, vUv + vec2(-h.x, h.y)).rgb + texture(tSrc, vUv + vec2(h.x, h.y)).rgb), 1.0);
}`;

const COMP_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tScene, tBloom, tWide, tRays, tDof, tDepth;
uniform float uBloom, uWide, uRays;
uniform float uExposure, uLift, uContrast, uSaturation, uCurve, uGrain, uVignette, uShoulder;
uniform vec3 uWarmWhite, uWarmTint;
uniform float uWbOn;
uniform float uGreen;
uniform vec3 uWbGain;
uniform vec2 uRes;
uniform float uTime;
uniform float uFocus, uDofStrength, uMaxCoc, uFar, uDofOn;

uniform sampler2D tFrost, tFrostStreet, tCrystal;
uniform bool uFrostOn;
uniform float uCrystal, uRefr;

float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

void main(){
  // 全分辨率细节 + 只在失焦处混入 DOF 的 1/2 分辨率结果（避免整屏变软）
  vec3 sharp = texture(tScene, vUv).rgb;
  vec3 c = sharp;
  if (uDofOn > 0.5) {
    float d = texture(tDepth, vUv).r;
    float z = d >= 0.99999 ? 900.0 : d * uFar + 0.1;
    float cocPx = clamp(uDofStrength * abs(z - uFocus) / max(z, 0.25), 0.0, uMaxCoc) * uRes.y;
    float w = smoothstep(1.2, 3.2, cocPx);
    c = mix(sharp, texture(tDof, vUv).rgb, w);
  }
  c += (texture(tBloom, vUv).rgb + texture(tWide, vUv).rgb * uWide) * uBloom;

  // 丁达尔光柱：加色；亮处少加（叶隙/暗部更明显）
  if (uRays > 0.001) {
    vec3 rc = texture(tRays, vUv).rgb;
    float l0 = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c += rc * uRays * (1.0 - clamp(l0 * 0.85, 0.0, 0.55));
  }

  // 1px @1440×810 的屏幕尺度：分辨率与像素比变化时偏移/柔化一起缩放
  vec2 px=clamp(uRes.y/810.,.55,2.)/uRes;
  // 覆盖率梯度在统一控制流里求（分支内的 fwidth 未定义）；
  // 晶体层也按雾场 alpha 覆盖开关，共享门禁的「只允许场内像素变化」在
  // 鼠标扰动（晶体被推开）时依然成立。
  vec4 cry=texture(tCrystal,vUv);
  float cryFres=clamp(fwidth(cry.a)*2.4,0.,1.);
  if(uFrostOn){
    // ---- 雾层（低频）：柔边扩散 + 亮叶吸收，白字可读性的来源 ----
    vec4 field=texture(tFrost,vUv);
    if(field.a>.001){
      vec3 mean=clamp(field.rgb/max(field.a,1./255.),0.,1.);
      vec2 at=vUv+(mean.rg*2.-1.)*px*3.5;
      vec2 blur=px*7.;
      vec2 crossBlur=vec2(blur.x,-blur.y);
      vec3 soft=.25*(texture(tFrostStreet,at+blur).rgb+texture(tFrostStreet,at-blur).rgb+
                     texture(tFrostStreet,at+crossBlur).rgb+texture(tFrostStreet,at-crossBlur).rgb);
      const vec3 luma=vec3(.2126,.7152,.0722);
      float sun=smoothstep(.30,.91,max(dot(soft,luma),.85*dot(sharp,luma)));
      // Only the diffuse mass absorbs the bright street behind the letters.
      float mistMass=max(0.,field.a-field.b);
      float opacity=.92*(1.-exp(-(5.8+6.4*sun)*mistMass));
      vec3 shifted=texture(tScene,at).rgb;
      vec3 through=mix(soft,shifted,.34-.14*sun);
      vec3 scatter=mix(through,vec3(.32,.29,.24),.10)*(1.-.36*sun);
      c=mix(c,scatter,opacity);
      // ---- 晶体层（高频）：逐颗/逐切面折射偏移 + 硬切面明暗 + 短促刺点 ----
      if(cry.a>.004&&uCrystal>.001){
        float cov=cry.a;
        // B 通道带符号：>0.5 接光/亮棱，<0.5 切面暗分界
        float gs=clamp((cry.b*2.-1.)*1.5,-1.,1.);
        float bright=max(gs,0.),dark=max(-gs,0.);
        // 编码方向随视角/时间轻微转动，偏移量默认 10px（uRefr 可调）
        vec2 dir=cry.rg*2.-1.;
        float spin=.30*sin(uTime*.6+dot(dir,vec2(5.1,2.7)));
        vec2 disp=mat2(cos(spin),-sin(spin),sin(spin),cos(spin))*dir*px*uRefr;
        // 折射：RGB 分量色散加大；磨砂只留 13%，让“被移动的街景”可读
        vec3 refr=vec3(texture(tScene,vUv+disp*1.35).r,
                       texture(tScene,vUv+disp).g,
                       texture(tScene,vUv+disp*.72).b);
        vec3 frosted=.5*(texture(tFrostStreet,vUv+disp*.45).rgb+
                         texture(tFrostStreet,vUv+disp*.45+px*7.).rgb);
        vec3 glass=mix(refr,frosted,.13);
        // 晶面反射只留一点微光，不抢折射
        glass=mix(glass,texture(tFrostStreet,vUv+disp*.2).rgb,.05+.06*cryFres);
        // 厚度吸收 + 冷/暖分离，玻璃感更强
        glass*=vec3(1.02,1.0,.955)*.93;
        // 晶体背后还有雾：浓雾处透出雾色，保住标题后的过曝
        glass=mix(glass,c,clamp(opacity,0.,1.)*.20);
        float aRefr=cov*(.46+.26*cryFres)*uCrystal;
        c=mix(c,glass,aRefr);
        // 短促刺点（尖峰、小面积）+ 切面暗分界（硬边）
        c+=bright*cov*uCrystal*.95*vec3(1.,.965,.90);
        c*=1.-dark*cov*uCrystal*.42;
      }
    }
  }

  c *= uExposure;
  // 高光 shoulder：>膝点的亮部指数压到 [k, peak] 区间（渐近 peak=0.97，不是 1.0）
  if (uShoulder > 0.01) {
    float m = max(max(c.r, c.g), c.b);
    float k = uShoulder;
    float peak = 0.97;
    if (m > k) {
      float x = (m - k) / max(peak - k, 1e-3);
      float mapped = k + (peak - k) * (1.0 - exp(-x));
      c *= mapped / max(m, 1e-3);
    }
  }
  // 提亮暗部（暖白方向抬黑），保持亮部
  c = c * (1.0 - uLift) + uLift * uWarmWhite;
  // 树冠选择性调色：只把"画面上部 + 黄橙色相 + 非手机矩形"的像素往绿推
  if (uGreen > 0.5) {
    float hd = degrees(atan(1.7320508 * (c.g - c.b), 2.0 * c.r - c.g - c.b));
    hd = mod(hd + 360.0, 360.0);
    float mUp = smoothstep(0.40, 0.80, vUv.y);
    float mHue = smoothstep(20.0, 45.0, hd) * (1.0 - smoothstep(70.0, 90.0, hd));
    float inPhone = step(520.0/1280.0, vUv.x) * step(vUv.x, 840.0/1280.0)
                  * step(0.28, vUv.y) * step(vUv.y, 0.72);
    float m = mUp * mHue * (1.0 - inPhone);
    c = vec3(c.r * (1.0 - 0.10 * m), c.g * (1.0 + 0.18 * m), c.b * (1.0 - 0.02 * m));
  }
  // WB: luminance-preserving channel gain (re-normalise to original luma)
  if (uWbOn > 0.5) {
    const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
    float l0 = dot(c, LUMA);
    vec3 cc = max(c * uWbGain, 0.0);
    float l1 = dot(cc, LUMA);
    cc *= (l0 / max(l1, 1e-4));
    float m = max(max(c.r, c.g), c.b);
    cc = mix(cc, c, smoothstep(0.72, 0.95, m) * 0.6);
    c = cc;
  }
  // 低对比
  c = (c - 0.5) * uContrast + 0.5;
  // 低饱和
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSaturation);
  // 暖白偏移
  c += uWarmTint;
  // 胶片 S 曲线（只压中间调/暗部，亮部不动）
  c = c - uCurve * c * (1.0 - c) * (1.0 - c);
  // 颗粒
  vec2 g = vUv * uRes;
  float n = hash(g + fract(uTime) * 61.7) - 0.5;
  c += n * uGrain;
  // 暗角
  vec2 d = vUv - 0.5;
  float r = length(d * vec2(1.05, 0.95)) * 1.42;
  c *= 1.0 - uVignette * pow(clamp(r - 0.42, 0.0, 1.0), 1.7);
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

const FAR = 240.0;

export class Post {
  constructor(gl, triVAO, caps) {
    this.gl = gl;
    this.vao = triVAO;
    this.caps = caps;
    this.w = 0; this.h = 0;
    this.hdr = caps.hdr;
    this.rt = new FBO(gl, 2, 2, { hdr: this.hdr, depth: true });
    this.dof = new FBO(gl, 2, 2, { hdr: this.hdr });
    this.halfA = new FBO(gl, 2, 2, { hdr: this.hdr });
    this.halfB = new FBO(gl, 2, 2, { hdr: this.hdr });
    this.quarterA = new FBO(gl, 2, 2, { hdr: this.hdr });
    this.quarterB = new FBO(gl, 2, 2, { hdr: this.hdr });

    this.pDof = program(gl, VS, DOF_FS);
    this.uDof = uniforms(gl, this.pDof, ['tColor', 'tDepth', 'uSceneSize', 'uFocus', 'uStrength', 'uMaxCoc', 'uFrame', 'uFar']);
    this.pBright = program(gl, VS, BRIGHT_FS);
    this.uBright = uniforms(gl, this.pBright, ['tSrc', 'uTexel', 'uThreshold', 'uKnee', 'uStrength']);
    this.pBlur = program(gl, VS, BLUR_FS);
    this.uBlur = uniforms(gl, this.pBlur, ['tSrc', 'uDir']);
    this.pCopy = program(gl, VS, COPY_FS);
    this.uCopy = uniforms(gl, this.pCopy, ['tSrc', 'uTexel']);
    this.pComp = program(gl, VS, COMP_FS);
    this.uComp = uniforms(gl, this.pComp, [
      'tScene', 'tBloom', 'tWide', 'tRays', 'tDof', 'tDepth', 'uBloom', 'uWide', 'uRays',
      'uExposure', 'uLift', 'uContrast', 'uSaturation', 'uCurve', 'uGrain', 'uVignette',
      'uWarmWhite', 'uWarmTint', 'uRes', 'uTime', 'uFocus', 'uDofStrength', 'uMaxCoc', 'uFar', 'uDofOn', 'uShoulder',
      'uWbOn', 'uWbGain', 'uGreen', 'tFrost', 'tFrostStreet', 'tCrystal', 'uFrostOn', 'uCrystal', 'uRefr',
    ]);
    this.frost = new FrostField(gl);
    this.frame = 0;
    this.enabled = true;
  }

  resize(w, h) {
    w = Math.max(2, Math.floor(w));
    h = Math.max(2, Math.floor(h));
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    this.rt.resize(w, h);
    this.dof.resize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    this.halfA.resize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    this.halfB.resize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    this.quarterA.resize(Math.max(1, w >> 2), Math.max(1, h >> 2));
    this.quarterB.resize(Math.max(1, w >> 2), Math.max(1, h >> 2));
    this.frost.resize(w,h);
  }

  /** 场景渲染前调用：绑定 scene RT（带深度）；clear 可指定清屏色（抠图调试用洋红） */
  beginScene(clear = [0, 0, 0, 1]) {
    this.rt.bind();
    const gl = this.gl;
    gl.depthMask(true);
    gl.clearColor(clear[0], clear[1], clear[2], clear[3]);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
  }

  _pass(p, u, tex, dst) {
    const gl = this.gl;
    gl.useProgram(p);
    gl.bindVertexArray(this.vao);
    for (const [k, v] of Object.entries(u)) {
      if (v && v.tex) gl.uniform1i(u[k].loc, v.unit);
    }
    if (dst) dst.bind(); else { unbind(gl); gl.viewport(0, 0, this.w, this.h); }
    drawFullscreen(gl, this.vao);
  }

  /** 主入口：scene RT 已经画好，做 DOF → bloom → 合成到画布 */
  render(camera, look, gfx, time, extra = {}) {
    const gl = this.gl;
    const w = this.w, h = this.h;
    const hw = this.halfA.w, hh = this.halfA.h;
    const qw = this.quarterA.w, qh = this.quarterA.h;
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);

    // ---- DOF（半分辨率；合成时按 CoC 与全分辨率细节混合）----
    if (gfx.dofOn) {
      this.dof.bind();
      gl.useProgram(this.pDof);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rt.tex);
      gl.uniform1i(this.uDof.tColor, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.rt.depthTex);
      gl.uniform1i(this.uDof.tDepth, 1);
      gl.uniform2f(this.uDof.uSceneSize, w, h);
      gl.uniform1f(this.uDof.uFocus, extra.focus ?? 8.5);
      gl.uniform1f(this.uDof.uStrength, extra.dofStrength ?? 1.0);
      gl.uniform1f(this.uDof.uMaxCoc, extra.maxCoc ?? gfx.dofMaxCoc);
      gl.uniform1f(this.uDof.uFrame, this.frame % 512);
      gl.uniform1f(this.uDof.uFar, FAR);
      drawFullscreen(gl, this.vao);
    }

    // ---- bloom ----
    if (gfx.bloomOn && gfx.bloomStrength > 0) {
      // bright → halfA
      this.halfA.bind();
      gl.useProgram(this.pBright);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rt.tex);
      gl.uniform1i(this.uBright.tSrc, 0);
      gl.uniform2f(this.uBright.uTexel, 1 / w, 1 / h);
      gl.uniform1f(this.uBright.uThreshold, gfx.bloomThreshold);
      gl.uniform1f(this.uBright.uKnee, 0.10);
      gl.uniform1f(this.uBright.uStrength, 1.0);
      drawFullscreen(gl, this.vao);

      // blur H → halfB, V → halfA
      this._blur(this.halfA.tex, this.halfB, 1 / hw, 0);
      this._blur(this.halfB.tex, this.halfA, 0, 1 / hh);
      // 1/4 wide
      this.quarterA.bind();
      gl.useProgram(this.pCopy);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.halfA.tex);
      gl.uniform1i(this.uCopy.tSrc, 0);
      gl.uniform2f(this.uCopy.uTexel, 1 / hw, 1 / hh);
      drawFullscreen(gl, this.vao);
      this._blur(this.quarterA.tex, this.quarterB, 1 / qw, 0, 1.6);
      this._blur(this.quarterB.tex, this.quarterA, 0, 1 / qh, 1.6);
    }

    // ---- composite ----
    const frostTex=extra.frost ? this.frost.render(camera,this.rt,extra.frost) : null;
    if(frostTex){
      // The wide bloom is already in quarterA. Reuse its scratch buffer to
      // prefilter street colour for diffusion only during the title.
      this.quarterB.bind();
      gl.useProgram(this.pCopy);
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.rt.tex);
      gl.uniform1i(this.uCopy.tSrc,0);gl.uniform2f(this.uCopy.uTexel,2/w,2/h);
      drawFullscreen(gl,this.vao);
    }
    unbind(gl);
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.pComp);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.rt.tex);
    gl.uniform1i(this.uComp.tScene, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.halfA.tex);
    gl.uniform1i(this.uComp.tBloom, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.quarterA.tex);
    gl.uniform1i(this.uComp.tWide, 2);
    const raysTex = extra.raysTex || null;
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, raysTex || this.quarterA.tex);
    gl.uniform1i(this.uComp.tRays, 3);
    gl.uniform1f(this.uComp.uRays, raysTex ? (extra.raysAmount || 0) : 0);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.dof.tex);
    gl.uniform1i(this.uComp.tDof, 4);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, this.rt.depthTex);
    gl.uniform1i(this.uComp.tDepth, 5);
    gl.uniform1f(this.uComp.uDofOn, gfx.dofOn ? 1 : 0);
    gl.uniform1f(this.uComp.uFocus, extra.focus ?? 8.5);
    gl.uniform1f(this.uComp.uDofStrength, extra.dofStrength ?? 1.0);
    gl.uniform1f(this.uComp.uMaxCoc, extra.maxCoc ?? gfx.dofMaxCoc);
    gl.uniform1f(this.uComp.uFar, FAR);
    const bloom = gfx.bloomOn && gfx.bloomStrength > 0 ? gfx.bloomStrength : 0;
    gl.uniform1f(this.uComp.uBloom, bloom);
    gl.uniform1f(this.uComp.uWide, 0.35);
    gl.uniform1f(this.uComp.uExposure, look.exposure);
    gl.uniform1f(this.uComp.uWbOn, look.wb === false ? 0.0 : 1.0);
    gl.uniform3fv(this.uComp.uWbGain, look.wbGain || [0.90, 1.0, 1.22]);
    gl.uniform1f(this.uComp.uGreen, look.green === false ? 0.0 : 1.0);
    gl.uniform1f(this.uComp.uShoulder, look.shoulder ?? 0);
    gl.uniform1f(this.uComp.uLift, look.lift);
    gl.uniform1f(this.uComp.uContrast, look.contrast);
    gl.uniform1f(this.uComp.uSaturation, look.saturation);
    gl.uniform1f(this.uComp.uCurve, look.curve);
    gl.uniform1f(this.uComp.uGrain, look.grain);
    gl.uniform1f(this.uComp.uVignette, look.vignette);
    gl.uniform3fv(this.uComp.uWarmWhite, look.warmWhite);
    gl.uniform1f(this.uComp.uWbOn, look.wb === false ? 0.0 : 1.0);
    gl.uniform3fv(this.uComp.uWbGain, look.wbGain || [0.90, 1.0, 1.22]);
    gl.uniform1f(this.uComp.uGreen, look.green === false ? 0.0 : 1.0);
    gl.uniform3fv(this.uComp.uWarmTint, look.warmTint);
    gl.uniform2f(this.uComp.uRes, w, h);
    gl.uniform1f(this.uComp.uTime, time);
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D,frostTex || this.rt.tex);
    gl.uniform1i(this.uComp.tFrost,6);gl.uniform1i(this.uComp.uFrostOn,frostTex ? 1 : 0);
    gl.activeTexture(gl.TEXTURE7);gl.bindTexture(gl.TEXTURE_2D,frostTex ? this.quarterB.tex : this.rt.tex);
    gl.uniform1i(this.uComp.tFrostStreet,7);
    gl.activeTexture(gl.TEXTURE8);
    gl.bindTexture(gl.TEXTURE_2D,frostTex ? this.frost.crystal.tex : this.rt.tex);
    gl.uniform1i(this.uComp.tCrystal,8);
    gl.uniform1f(this.uComp.uCrystal,gfx.crystalOn===false?0.:(gfx.crystalMix??1.));
    gl.uniform1f(this.uComp.uRefr,gfx.refrPx??10.);
    drawFullscreen(gl, this.vao);
    this.frame++;
  }

  _blur(src, dst, dx, dy, radius = 1.0) {
    const gl = this.gl;
    dst.bind();
    gl.useProgram(this.pBlur);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src);
    gl.uniform1i(this.uBlur.tSrc, 0);
    gl.uniform2f(this.uBlur.uDir, dx * radius, dy * radius);
    drawFullscreen(gl, this.vao);
  }
}



