// 后期管线：场景 RT（HDR + 深度纹理）→ DOF（1/2 分辨率 12 tap）→ bloom（1/2 + 1/4）
//           → 合成（分级 C1 淡暖梦幻 / 颗粒 / 暗角 / 曝光）。
// 深度约定：点 shader 直接写 NDC z = (z_world-0.1)/239.9*2-1，所以深度纹理值 d ∈ [0,1]
// 与视距线性：z_world = d * 239.9 + 0.1。DOF 反推 CoC 不需要逆矩阵。
import { FBO, program, uniforms, drawFullscreen, unbind } from './gl.js';
// 旧的雾/晶体折射粒子层已弃用；同类目现在负责「字形向后复制的立体折射玻璃场」。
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

uniform sampler2D tGlassField, tGlassBlur, tGlyph, tSdf;
uniform float uGlassOn;
uniform mat3 uToPaper, uToPaperCopy;
uniform vec2 uPaper, uGlassCss;
uniform float uGlassPad;
uniform float uGlassBody, uGlassCopy, uGlassRim, uGlassDisp, uGlassMilk, uGlassLift, uGlassFrost;
uniform float uGlassBevel, uGlassSpec, uGlassSpecPow, uGlassDispersion, uGlassDesat;
uniform float uGlassRimCopy, uGlassSpecCopy, uGlassDispCopy, uGlassFrostCopy, uGlassMilkCopy, uGlassLiftCopy, uGlassBevelCopy;

float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

// 屏幕 uv → 字形画布 uv（与 avenue.js 的投影逆矩阵同源）
vec2 gUv(vec2 uv){
  vec2 p=vec2(uv.x,1.0-uv.y)*uGlassCss;
  vec3 t=uToPaper*vec3(p,1.0);
  return (t.xy/max(abs(t.z),1e-6)+uGlassPad)/uPaper;
}

// 一层 liquid glass（SDF 倒角：边缘折射 + IOR 色散 + 方向性高光 + rim）。
// 返回 rgb = 该层玻璃体，a = 覆盖。
//  · 前层(kind=0)：DOM 白字不透明，玻璃**只在字形轮廓外侧**露出 bevel 宽的一圈厚边，
//    所以 alpha 从 dScreen = -bevel 开始，rim 放在轮廓外侧 1.5–2px（可见），内部被白字盖住。
//  · 副本(kind=1)：整层可见的"透明玻璃字"，无乳白核心（milkCopy≈0），体内是重磨砂街景，
//    轮廓内侧借折射采到较暗背景形成折射环，rim/spec 加强，靠纹理不连续读轮廓。
vec4 glassLayer(vec2 uv, vec2 cssPx, mat3 M, float bevel, float rimCenter, float rimK,
                float specK, float dispK, float frostK, float milkAmt, float liftK, float alphaStart){
  vec3 t=M*vec3(cssPx,1.0);
  float invW=1.0/max(abs(t.z),1e-6);
  vec2 paper=t.xy*invW;
  vec2 guv=(paper+uGlassPad)/uPaper;
  if(guv.x<0.||guv.x>1.||guv.y<0.||guv.y>1.)return vec4(0.0);
  vec4 s=texture(tSdf,guv);
  float dPaper=(s.r-0.5)*32.0;                 // paper px，正=字形内部
  vec2 gp=vec2(s.g-0.5,s.b-0.5)*2.0;           // paper 空间梯度
  // 单应雅可比（闭式 2x2）：J 的列 = ∂paper/∂css_x 、∂paper/∂css_y
  float a=M[0][0], d=M[0][1], g=M[0][2];
  float b=M[1][0], e=M[1][1], h=M[1][2];
  float c0=M[2][0], f=M[2][1];
  vec2 dpx=vec2(a-paper.x*g, d-paper.y*g)*invW;
  vec2 dpy=vec2(b-paper.x*h, e-paper.y*h)*invW;
  float detJ=dpx.x*dpy.y-dpy.x*dpx.y;
  float scale=sqrt(max(abs(detJ),1e-12));       // paper px / css px
  float dScreen=dPaper/max(scale,1e-6);         // 屏幕 CSS px，正=内部
  float t01=clamp(dScreen/max(bevel,0.5),0.,1.);
  float hh=sqrt(max(0.,1.-(1.-t01)*(1.-t01)));  // 圆角倒角高度
  vec2 gs=vec2(dot(dpx,gp),dot(dpy,gp));        // 屏幕空间梯度 J^T·∇paper d
  vec2 nout=-normalize(gs+vec2(1e-6));          // 朝外法线
  float slope=(1.-t01)/max(hh,.10);
  vec3 N=normalize(vec3(nout*min(slope,4.5)*.62,1.0));
  vec3 L=normalize(vec3(-.45,.75,.55));
  float fres=pow(1.-hh,2.0);                    // 只在倒角带
  float spec=pow(max(dot(N,L),0.),uGlassSpecPow)*uGlassSpec*specK*(.18+.82*fres);
  // 折射：越靠边越强、中心趋 0；RGB IOR 分离（色散只在倒角带）
  float edge=pow(1.-hh,2.0);
  vec2 dUv=nout*uGlassDisp*dispK*edge/uGlassCss;
  vec3 refr=vec3(texture(tScene,uv+dUv).r,
                 texture(tScene,uv+dUv*(1.0+uGlassDispersion*.45)).g,
                 texture(tScene,uv+dUv*(1.0+uGlassDispersion)).b);
  // 去色化：折射会把背后树叶的绿/黄带进来，先向 luma 混合，白字才不会被弄脏
  refr=mix(refr,vec3(dot(refr,vec3(.2126,.7152,.0722))),uGlassDesat);
  // 磨砂：frostK 越大，采样半径越大（副本用重磨砂与锐利背景形成强对比）
  vec2 fr=vec2(frostK*2.2)/uGlassCss;            // css px → uv
  vec3 fro=0.2*(texture(tGlassBlur,uv+dUv*.5).rgb
    +texture(tGlassBlur,uv+dUv*.5+vec2(fr.x,0.)).rgb
    +texture(tGlassBlur,uv+dUv*.5-vec2(fr.x,0.)).rgb
    +texture(tGlassBlur,uv+dUv*.5+vec2(0.,fr.y)).rgb
    +texture(tGlassBlur,uv+dUv*.5-vec2(0.,fr.y)).rgb);
  fro=mix(fro,vec3(dot(fro,vec3(.2126,.7152,.0722))),uGlassDesat*0.85);
  // 边缘用更锐的折射样本（采到更暗背景 → 折射环），内部是重磨砂
  vec3 glass=mix(fro,refr,mix(.35,1.0,clamp(edge,0.,1.)))*liftK;
  // 乳白玻璃体（仅前层核心用；副本 milkAmt≈0 → 全玻璃）
  vec3 milk=vec3(.905,.898,.882)*uGlassMilk*milkAmt;
  float band=smoothstep(0.,1.,edge);
  vec3 body=mix(glass,milk,(1.-band)*milkAmt);
  // rim（只加亮）：rimCenter 决定它在轮廓内侧还是外侧
  float rim=exp(-pow((dScreen-rimCenter)/1.05,2.));
  body+=rim*rimK*vec3(1.,.99,.96);
  body+=spec*vec3(1.,.985,.95);
  // alpha：前层从轮廓外 -bevel 起（可见一圈厚边）；副本从轮廓本身起
  float alpha=smoothstep(alphaStart-1.0,alphaStart+1.0,dScreen);
  return vec4(body,alpha);
}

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
  // ---- 新拟物 liquid glass 标题（SDF 倒角：边缘折射 + IOR 色散 + 方向性高光）----
  // 字形覆盖由 avenue.js 硬边烘出并附 8SSEDT 有符号距离场；这里按 SDF 做真实倒角：
  //   d_screen = d_paper / s（s 由 screen→paper 单应雅可比解析），t=d_screen/bevel，
  //   h=sqrt(1-(1-t)^2) 圆角倒角；法线 = J^T·∇paper d（朝外）；
  //   折射按 RGB IOR 分离（1.0/1.05/1.11）只在倒角带出现；specular 用固定光向只加亮；
  //   轮廓 1px rim；内部磨砂 + 乳白提亮；**禁止任何乘性压暗/暗背板/暗内阴影**。
  if(uGlassOn>0.5){
    vec4 gate=texture(tGlassField,vUv);
    if(gate.a>.004){
      vec2 cssPx=vec2(vUv.x,1.0-vUv.y)*uGlassCss;
      float bevel=uGlassBevel*(uGlassCss.y/810.);
      float bevelCopy=uGlassBevelCopy*(uGlassCss.y/810.);
      // 先副本（背后），再前层：两层各自的倒角/rim/色散都由各自单应的 SDF 算。
      // 副本 = 乳白半透明玻璃面板（milkCopy 0.45–0.60）：内部乳白、倒角带用 refr 采背景
      // 形成折射暗环/彩边，rim/spec 加强；靠“面 + 边”读成玻璃板，而不是靠背景被糊掉。
      vec4 lc=glassLayer(vUv,cssPx,uToPaperCopy,bevelCopy,0.5,uGlassRimCopy,uGlassSpecCopy,
        uGlassDispCopy,uGlassFrostCopy,uGlassMilkCopy,uGlassLiftCopy,-0.5);
      c=mix(c,lc.rgb,clamp(lc.a*uGlassCopy*gate.a,0.,0.96));
      // 前层：玻璃只在白字轮廓**外侧**露出 bevel 宽的一圈厚边（白字内部不透明锐利）：
      // alpha 从 dScreen=-bevel 起，rim 放在轮廓外侧 -0.5px 处 → 可见一圈 liquid glass 厚边。
      vec4 lf=glassLayer(vUv,cssPx,uToPaper,bevel,-0.5,uGlassRim,uGlassSpec,1.0,1.0,
        0.0,uGlassLift,-bevel);
      c=mix(c,lf.rgb,clamp(lf.a*uGlassBody*gate.a,0.,0.96));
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
    this.uComp = uniforms(gl, this.pComp, ['tScene','tBloom','tWide','tRays','tDof','tDepth',
      'uBloom','uWide','uRays','uExposure','uLift','uContrast','uSaturation','uCurve','uGrain',
      'uVignette','uWarmWhite','uWarmTint','uRes','uTime','uFocus','uDofStrength','uMaxCoc','uFar',
      'uDofOn','uShoulder','uWbOn','uWbGain','uGreen','tGlyph','tGlassField','tGlassBlur',
      'uGlassOn','uToPaper','uPaper','uGlassCss','uGlassPad','uGlassBody','uGlassCopy',
      'uGlassRim','uGlassDisp','uGlassMilk','uGlassLift','uGlassFrost','tSdf','uToPaperCopy',
      'uGlassBevel','uGlassSpec','uGlassSpecPow','uGlassDispersion','uGlassDesat',
      'uGlassRimCopy','uGlassSpecCopy','uGlassDispCopy','uGlassFrostCopy','uGlassMilkCopy','uGlassLiftCopy',
      'uGlassBevelCopy']);
    this.frost = new FrostField(gl);
    // 磨砂街景：半分辨率预过滤 + 两遍可分离模糊；只在标题期渲染
    this.streets = new FBO(gl, 2, 2, { hdr: this.hdr });
    // 玻璃参数（URL 可调，便于定参；缺省值按 1440×810 视觉标定）
    const q = new URLSearchParams(location.search);
    const num = (k, d) => (q.has(k) && Number.isFinite(+q.get(k)) ? +q.get(k) : d);
    this.glass = {
      disp: num('glassDisp', 12.0),        // 边缘折射位移 px @1440×810（尖端）
      bevel: num('glassBevel', 8.0),      // 倒角/折射带宽度 px @1440×810（按 css.y/810 缩放）
      body: num('glassBody', 0.94),       // 前层玻璃体不透明度
      copy: num('glassCopy', 0.72),       // 左侧三维副本的不透明度
      rim: num('glassRim', 0.28),         // 轮廓内侧 1px 细 rim（只加亮）
      milk: num('glassMilk', 1.15),
      rimCopy: num('glassRimCopy', 0.36),
      specCopy: num('glassSpecCopy', 0.26),
      dispCopy: num('glassDispCopy', 1.60),   // 色散 ≈2.3px（R−B 差）
      frostCopy: num('glassFrostCopy', 4.5),
      milkCopy: num('glassMilkCopy', 0.55),   // 副本=乳白半透明玻璃面板
      liftCopy: num('glassLiftCopy', 1.04),
      bevelCopy: num('glassBevelCopy', 8.0),  // 副本倒角带宽（可独立于前层）      // 乳白核心亮度（>1 让核心顶到 shoulder 峰值，保证干净白）
      lift: num('glassLift', 1.02),       // 玻璃体亮度系数（≥1）
      frost: num('glassFrost', 0.92),     // 内部磨砂比例（1=全模糊）
      blur: num('glassBlur', 6.0),        // 磨砂模糊半径（半分辨率模糊遍数）
      spec: num('glassSpec', 0.24),       // 倒角高光峰值加亮（0.08–0.14）
      specPow: num('glassSpecPow', 72.0), // 高光指数（60–90）
      dispersion: num('glassDispersion', 0.12), // B 通道相对位移：R 1.0 / G 1.054 / B 1.12
      desat: num('glassDesat', 0.60),     // 折射/磨砂向 luma 去色（防树叶色把白字弄脏）
      copyX: num('glassCopyX', 0.20),     // 副本目标屏幕左移量（× 标题屏幕宽）
    };
    this.frame = 0;
    this.enabled = true;
    // 调试/验收钩子（只读）：让测试能直接读回玻璃场与磨砂街景纹理
    if (typeof window !== 'undefined') window.__postDebug = this;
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
    this.streets.resize(Math.max(1, w >> 1), Math.max(1, h >> 1));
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

    // ---- 标题玻璃场：字形覆盖 → 半分辨率场；街景磨砂预过滤 ----
    // GFX.glassOn=false 时连场带模糊一起跳过（A/B 与 GPU 计时都用这一处开关）
    const glassOn = gfx.glassOn !== false && !this.glassUrlOff;
    const glassTex = glassOn && extra.frost && extra.frost.mask ? this.frost.render(this.rt, extra.frost) : null;
    if (glassTex) {
      // 街景下采样到半分辨率再两遍可分离模糊 → 玻璃体里的“磨砂”样本
      const sw = this.streets.w, sh = this.streets.h;
      this.streets.bind();
      gl.useProgram(this.pCopy);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.rt.tex);
      gl.uniform1i(this.uCopy.tSrc, 0); gl.uniform2f(this.uCopy.uTexel, 2 / w, 2 / h);
      drawFullscreen(gl, this.vao);
      this._blur(this.streets.tex, this.halfB, 1 / sw, 0, gfx.glassBlur ?? this.glass.blur);
      this._blur(this.halfB.tex, this.streets, 0, 1 / sh, gfx.glassBlur ?? this.glass.blur);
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
    gl.bindTexture(gl.TEXTURE_2D, this.frost.maskTex);
    gl.uniform1i(this.uComp.tGlyph, 6);
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, glassTex || this.rt.tex);
    gl.uniform1i(this.uComp.tGlassField, 7);
    gl.activeTexture(gl.TEXTURE8);
    gl.bindTexture(gl.TEXTURE_2D, glassTex ? this.streets.tex : this.rt.tex);
    gl.uniform1i(this.uComp.tGlassBlur, 8);
    gl.activeTexture(gl.TEXTURE9);
    gl.bindTexture(gl.TEXTURE_2D, this.frost.sdfTex);
    gl.uniform1i(this.uComp.tSdf, 9);
    const glassPass = !!glassTex;
    gl.uniform1f(this.uComp.uGlassOn, glassPass ? 1 : 0);
    const f = extra.frost || {};
    const ident = new Float32Array([1,0,0, 0,1,0, 0,0,1]);
    gl.uniformMatrix3fv(this.uComp.uToPaper, false, f.toPaper || ident);
    gl.uniformMatrix3fv(this.uComp.uToPaperCopy, false, f.toPaperCopy || f.toPaper || ident);
    gl.uniform2f(this.uComp.uPaper, f.paper?.[0] ?? 1, f.paper?.[1] ?? 1);
    gl.uniform2f(this.uComp.uGlassCss, f.css?.[0] ?? w, f.css?.[1] ?? h);
    gl.uniform1f(this.uComp.uGlassPad, f.pad ?? 0);
    gl.uniform1f(this.uComp.uGlassDisp, gfx.glassDisp ?? this.glass.disp);
    gl.uniform1f(this.uComp.uGlassBevel, gfx.glassBevel ?? this.glass.bevel);
    gl.uniform1f(this.uComp.uGlassBody, gfx.glassBody ?? this.glass.body);
    gl.uniform1f(this.uComp.uGlassCopy, gfx.glassCopy ?? this.glass.copy);
    gl.uniform1f(this.uComp.uGlassRim, gfx.glassRim ?? this.glass.rim);
    gl.uniform1f(this.uComp.uGlassMilk, gfx.glassMilk ?? this.glass.milk);
    gl.uniform1f(this.uComp.uGlassLift, gfx.glassLift ?? this.glass.lift);
    gl.uniform1f(this.uComp.uGlassFrost, gfx.glassFrost ?? this.glass.frost);
    gl.uniform1f(this.uComp.uGlassSpec, gfx.glassSpec ?? this.glass.spec);
    gl.uniform1f(this.uComp.uGlassSpecPow, gfx.glassSpecPow ?? this.glass.specPow);
    gl.uniform1f(this.uComp.uGlassDispersion, gfx.glassDispersion ?? this.glass.dispersion);
    gl.uniform1f(this.uComp.uGlassDesat, gfx.glassDesat ?? this.glass.desat);
    gl.uniform1f(this.uComp.uGlassRimCopy, gfx.glassRimCopy ?? this.glass.rimCopy);
    gl.uniform1f(this.uComp.uGlassSpecCopy, gfx.glassSpecCopy ?? this.glass.specCopy);
    gl.uniform1f(this.uComp.uGlassDispCopy, gfx.glassDispCopy ?? this.glass.dispCopy);
    gl.uniform1f(this.uComp.uGlassFrostCopy, gfx.glassFrostCopy ?? this.glass.frostCopy);
    gl.uniform1f(this.uComp.uGlassMilkCopy, gfx.glassMilkCopy ?? this.glass.milkCopy);
    gl.uniform1f(this.uComp.uGlassLiftCopy, gfx.glassLiftCopy ?? this.glass.liftCopy);
    gl.uniform1f(this.uComp.uGlassBevelCopy, gfx.glassBevelCopy ?? this.glass.bevelCopy);
    // 验收钩子：本帧实际生效的材质参数（Lead 独立量化用）
    if (typeof window !== 'undefined') window.__glassParams = {
      disp: gfx.glassDisp ?? this.glass.disp, bevel: gfx.glassBevel ?? this.glass.bevel,
      body: gfx.glassBody ?? this.glass.body, copy: gfx.glassCopy ?? this.glass.copy,
      rim: gfx.glassRim ?? this.glass.rim, milk: gfx.glassMilk ?? this.glass.milk,
      lift: gfx.glassLift ?? this.glass.lift, frost: gfx.glassFrost ?? this.glass.frost,
      blur: gfx.glassBlur ?? this.glass.blur, spec: gfx.glassSpec ?? this.glass.spec,
      specPow: gfx.glassSpecPow ?? this.glass.specPow,
      dispersion: gfx.glassDispersion ?? this.glass.dispersion,
      desat: gfx.glassDesat ?? this.glass.desat,
      copyX: f.debug?.copyX ?? this.glass.copyX,
      copyMode: f.debug?.copyMode, copyDeltaPx: f.debug?.copyDeltaPx,
      // 副本（乳白玻璃面板）参数
      milkCopy: gfx.glassMilkCopy ?? this.glass.milkCopy,
      bevelCopy: gfx.glassBevelCopy ?? this.glass.bevelCopy,
      rimCopy: gfx.glassRimCopy ?? this.glass.rimCopy,
      specCopy: gfx.glassSpecCopy ?? this.glass.specCopy,
      dispCopy: gfx.glassDispCopy ?? this.glass.dispCopy,
      liftCopy: gfx.glassLiftCopy ?? this.glass.liftCopy,
      frostCopy: gfx.glassFrostCopy ?? this.glass.frostCopy,
      glassOn: glassPass,
    };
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



