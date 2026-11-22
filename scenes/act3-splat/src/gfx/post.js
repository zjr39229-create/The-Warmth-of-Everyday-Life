// 后期管线：场景 RT（HDR + 深度纹理）→ DOF（1/2 分辨率 12 tap）→ bloom（1/2 + 1/4）
//           → 合成（分级 C1 淡暖梦幻 / 颗粒 / 暗角 / 曝光）。
// 深度约定：点 shader 直接写 NDC z = (z_world-0.1)/239.9*2-1，所以深度纹理值 d ∈ [0,1]
// 与视距线性：z_world = d * 239.9 + 0.1。DOF 反推 CoC 不需要逆矩阵。
import { FBO, program, uniforms, drawFullscreen, unbind } from './gl.js';
import { FrostLayer } from './frost-layer.js';
// 旧的雾/晶体折射粒子层已弃用；同类目现在负责「字形向后复制的立体折射玻璃场」。

const VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
layout(location=1) in vec2 aUv;
out vec2 vUv;
void main(){ vUv = aUv; gl_Position = vec4(aPos, 0.0, 1.0); }`;

// ═══════════════════════════════════════════════════════════════════════════════
// 景深（2026-11 重做，替换下面 LEGACY_* 两段）
//
// 模型：薄透镜的差焦光锥在像面上的直径只跟"离焦量 / 物距"有关 ——
//     直径(占画面高) = A(F) * |z - F| / z          (z→∞ 收敛到 A(F))
//     半径(占画面高) = 0.5 * min(直径, dofMaxCoc)
// 旧式多除了一个 F：S*|z-F|/(z*max(F,0.1))。于是对焦 0.30m 时远场被放大 1/0.3≈3.3 倍
// （背景 21px→ 直接糊死），对焦 8.5m 时又被压到 1/8.5（背景几乎不动）——这是①的根因。
// A(F) 在 log 距离 [0.30, 8.5] 上 smoothstep：对焦手机 = 浅景深（远场 9px），抬头看街 = 深景深。
//
// 2026-11 第二轮（用户反馈"抬头后太猛"）：只收远端光圈，让中远景回到干净、近景仍有虚化。
//   远端光圈 0.0020 → 0.00075，近场上限 0.030 → 0.0222（720p：21.6px → 16px）。
//   抬头后 F=8.5m：3m 0.99px（上一轮 2.64）、5m 0.38、240m 0.52 → 3m 以外 ≤1px；
//   0.3m 手机 14.8px（上一轮 21.6）、1m 4.1px、1.5m 2.5px → 近景 2–8px 的虚化仍在。
//   手持 F=0.30m 侧不变：背景 8.7–9.0px（柔和可辨认，结构保留率 57%）。
//
// 管线（全在 1/2 分辨率上，5 个 pass）：
//   ① PACK  全分辨率 → 半分辨率：4-tap 盒式下采样 + 由深度算出**带符号 CoC 半径**写进 a
//   ② NEAR  1/4 分辨率：近场 CoC 的 5-tap 膨胀（±8 全分辨率像素），供 gather 做前景外扩
//   ③④ BLUR 两遍可分离 5-tap 高斯（σ≈1.45 半像素 ≈ 2.9 全像素），大半径时当底座填缝
//   ⑤ GATHER 半分辨率：CoC 决定盘半径 → 按 CoC 权重把样本分"前/后"（比我们更清晰的样本
//      直接拒掉，所以亮边不会糊进背景、普通内容也不会被摊成灰雾）→ 平顶盘核 = 圆形散景
// 旧实现是"半径算小了 10 倍 + 18 tap 撒在 1/2 分辨率色上"，采样点间距几十像素，所以只有
// 稀疏重影、没有真正的模糊扩散。现在半径 ≤5.4 半像素，盘核 16 tap 的间距 ~2px，被 ③ 的
// 底座填满，轮廓随 CoC 连续晕开。
// ═══════════════════════════════════════════════════════════════════════════════

// ① 打包：rgb = 颜色，a = 带符号 CoC 半径（负 = 近场 / 正 = 远场），单位是"占画面高的比例"。
const DOF_PACK_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tColor, tDepth;
uniform vec2 uTexel;          // 1/全分辨率
uniform float uFocus, uFar, uStrength, uMaxCoc;
float zOf(float d){ return d >= 0.99999 ? 900.0 : d * uFar + 0.1; }
void main(){
  vec2 t = uTexel;
  vec2 uv0 = vUv + vec2(-t.x, -t.y), uv1 = vUv + vec2(t.x, -t.y);
  vec2 uv2 = vUv + vec2(-t.x,  t.y), uv3 = vUv + vec2(t.x,  t.y);
  vec3 c = 0.25 * (texture(tColor, uv0).rgb + texture(tColor, uv1).rgb
                 + texture(tColor, uv2).rgb + texture(tColor, uv3).rgb);
  // 四个深度取最近的一层：轮廓上让前景赢，CoC 不会被背后的远处稀释
  float d = min(min(texture(tDepth, uv0).r, texture(tDepth, uv1).r),
                min(texture(tDepth, uv2).r, texture(tDepth, uv3).r));
  float z = zOf(d);
  float cocD = uStrength * abs(z - uFocus) / max(z, 0.05);   // 直径（占画面高）
  float r = 0.5 * min(cocD, uMaxCoc);                        // 半径（占画面高）
  o = vec4(c, z < uFocus ? -r : r);
}`;

// ② 近场 CoC 膨胀（1/4 分辨率）：只膨胀"近场"，远场不膨胀 ——
// 否则远处背景的模糊会往清晰前景上糊，那正是"亮边/光晕"的来源。
const DOF_NEAR_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tSrc;
uniform vec2 uTexel;          // 1/1/4 分辨率
void main(){
  vec2 t = uTexel * 2.0;      // ±2 个 1/4 像素 = ±4 半像素 = ±8 全分辨率像素
  float m = 0.0;
  vec4 s;
  s = texture(tSrc, vUv);                     m = max(m, -min(s.a, 0.0));
  s = texture(tSrc, vUv + vec2(t.x, 0.0));    m = max(m, -min(s.a, 0.0));
  s = texture(tSrc, vUv - vec2(t.x, 0.0));    m = max(m, -min(s.a, 0.0));
  s = texture(tSrc, vUv + vec2(0.0, t.y));    m = max(m, -min(s.a, 0.0));
  s = texture(tSrc, vUv - vec2(0.0, t.y));    m = max(m, -min(s.a, 0.0));
  o = vec4(m, 0.0, 0.0, 1.0);
}`;

// ③ 可分离 5-tap 高斯（线性采样权重），连 CoC 的 alpha 一起模糊。
const DOF_BLUR_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tSrc;
uniform vec2 uDir;            // texel * 方向 * step
void main(){
  vec4 c  = texture(tSrc, vUv) * 0.227027;
  c += (texture(tSrc, vUv + uDir * 1.384615) + texture(tSrc, vUv - uDir * 1.384615)) * 0.316216;
  c += (texture(tSrc, vUv + uDir * 3.230769) + texture(tSrc, vUv - uDir * 3.230769)) * 0.070270;
  o = c;
}`;

// ⑤ 收集：CoC → 盘半径；16 tap 平顶盘核（亮处自然成圆形光斑）；
//    每个样本按"自己的 CoC 是否 ≥ 中心"决定权重 —— 更清晰的样本在我们前面/后面挡住我们，
//    直接删掉。这样：对焦近处时背景不会把清晰手机的颜色吸出来（无亮边），
//    对焦远处时近景物体靠 ② 的膨胀往外晕（无硬边）。
const DOF_GATHER_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tSrc, tBlur, tNear;
uniform vec2 uTexel;          // 1/半分辨率
uniform float uH;             // 全分辨率高（px）
uniform float uMaxCoc;        // 半径上限（占画面高）
uniform float uScale;         // 半径倍率（调试）
uniform float uHex;           // 六边形光圈强度 0..1
#define TAPS 16
void main(){
  vec4 c0 = texture(tSrc, vUv);
  float rOwn = abs(c0.a);
  float nearD = texture(tNear, vUv).r;
  float rEff = min(max(rOwn, nearD * 0.8), uMaxCoc) * uScale;
  float rPx = rEff * uH * 0.5;                   // 半分辨率像素半径
  if (rPx < 0.75) { o = vec4(c0.rgb, 1.0); return; }   // 足够清晰：不采、不糊
  float wb = smoothstep(0.6, 1.8, rPx);          // 大半径时用 ③ 的底座填缝
  vec3 cB = mix(c0.rgb, texture(tBlur, vUv).rgb, wb);
  vec3 sum = cB * 0.30;
  float wsum = 0.30;
  const float sector = 1.04719755;
  for (int i = 0; i < TAPS; i++){
    float fi = float(i) + 0.5;
    float a = fi * 2.39996323 + 0.35;            // 固定黄金角螺旋：不随帧旋转 → 无逐帧闪烁
    float r = sqrt(fi / float(TAPS));
    r *= mix(1.0, 1.0 / cos(mod(a, sector) - sector * 0.5), uHex);
    vec2 off = vec2(cos(a), sin(a)) * r * rPx * uTexel;
    vec2 uv = clamp(vUv + off, vec2(0.0), vec2(1.0));
    vec4 s = texture(tSrc, uv);
    float diff = abs(s.a) - rOwn;                // >0：样本比中心更虚（更靠前或更靠后）
    float w = diff >= 0.0 ? 1.0 : clamp(1.0 + diff / (rOwn * 0.55 + 0.6), 0.0, 1.0);
    if (w > 0.0) {
      vec3 c = wb > 0.02 ? mix(s.rgb, texture(tBlur, uv).rgb, wb) : s.rgb;
      sum += c * w;
      wsum += w;
    }
  }
  o = vec4(sum / max(wsum, 1e-3), 1.0);
}`;

// ── LEGACY：旧实现，仅用于 A/B 对照（?dofModel=legacy），不是交付路径 ─────────────
const LEGACY_DOF_PREF_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uRadius;
uniform float uBoost;
void main(){
  vec3 c = vec3(0.0);
  float wsum = 0.0;
  for (int i = 0; i < 9; i++){
    float fi = float(i) + 0.5;
    float a = fi * 2.39996323;
    float r = sqrt(fi / 9.0) * uRadius;
    vec3 s = texture(tSrc, vUv + vec2(cos(a), sin(a)) * r * uTexel).rgb;
    float l = dot(s, vec3(0.2126, 0.7152, 0.0722));
    c += s * (1.0 + uBoost * smoothstep(0.58, 1.0, l));
    wsum += 1.0;
  }
  o = vec4(c / max(wsum, 1.0), 1.0);
}`;

// 旧收集：18 个黄金角采样（半径被 *2.0 又放大一倍 → 实际 ~40 全分辨率像素），采样源是
// 上面那遍半径只有 ~3px 的预滤图 → 采样点之间几十像素的缝，结果只有稀疏重影、没有扩散。
const LEGACY_DOF_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tColor, tDepth;
uniform vec2 uSceneSize;
uniform vec2 uTexel;
uniform float uFocus, uStrength, uMaxCoc, uFrame, uFar;
#define TAPS 18
float zOf(float d){ return d >= 0.99999 ? 900.0 : d * uFar + 0.1; }
// thin-lens CoC: S*|z-f|/(z*max(f,0.1)); the old max(z,.25) saturated in the far field,
// so at f=8.5 a 2m object and a 240m object blurred equally and the background could not read as sharp.
float cocOf(float z){ return clamp(uStrength * abs(z - uFocus) / max(z * max(uFocus, 0.1), 1e-3), 0.0, uMaxCoc); }
void main(){
  float d = texture(tDepth, vUv).r;
  float z = zOf(d);
  float radiusPx = cocOf(z) * uSceneSize.y * 0.5;   // 半分辨率像素半径
  vec3 center = texture(tColor, vUv).rgb;
  if (radiusPx < 0.5){ o = vec4(center, 1.0); return; }
  vec3 sum = center;
  float wsum = 1.0;
  const float sector = 1.04719755;                  // 六边形光圈（60° 一段）
  for (int i = 0; i < TAPS; i++){
    float fi = float(i) + 0.5;
    float a = fi * 2.39996323 + uFrame * 0.618;     // 逐帧缓慢旋转，抹掉规则条纹
    float r = sqrt(fi / float(TAPS)) * radiusPx;
    r *= 1.0 / cos(mod(a, sector) - sector * 0.5);
    vec2 off = vec2(cos(a), sin(a)) * r * 2.0 * uTexel;
    sum += texture(tColor, clamp(vUv + off, vec2(0.0), vec2(1.0))).rgb;
    wsum += 1.0;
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
uniform sampler2D tScene, tBloom, tWide, tRays, tDof, tCoc, tDepth;
uniform sampler2D tFrostBlur, tFrostMask;
uniform int uFrostN;
uniform vec4 uFrostM[24];
uniform vec4 uFrostAtlas[8];
uniform vec4 uFrostParams[8];
uniform float uFrostScale;
uniform float uFrostDebug;
uniform float uBloom, uWide, uRays;
uniform float uExposure, uLift, uContrast, uSaturation, uCurve, uGrain, uVignette, uShoulder;
uniform vec3 uWarmWhite, uWarmTint;
uniform float uWbOn;
uniform float uGreen;
uniform vec3 uWbGain;
uniform vec2 uRes;
uniform float uTime;
uniform float uFocus, uDofStrength, uMaxCoc, uFar, uDofOn, uDofGain, uDofLegacy, uDofDebug;

float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

void main(){
  // 全分辨率细节 + 只在失焦处混入 DOF 的 1/2 分辨率结果（避免整屏变软）
  vec3 sharp = texture(tScene, vUv).rgb;
  vec3 c = sharp;
  // ?dofDebug=1：R = sqrt(z/300)（还原 z = 300R²）、G = 1 表示近场、B = |CoC|半径 / maxCoc
  if (uDofDebug > 0.5) {
    float dd = texture(tDepth, vUv).r;
    float zz = dd >= 0.99999 ? 900.0 : dd * uFar + 0.1;
    float aa = texture(tCoc, vUv).a;
    o = vec4(sqrt(clamp(zz / 300.0, 0.0, 1.0)), aa < 0.0 ? 1.0 : 0.0, clamp(abs(aa) / max(uMaxCoc, 1e-4), 0.0, 1.0), 1.0);
    return;
  }
  if (uDofGain > 0.001) {
    float w;
    if (uDofLegacy > 0.5) {
      // 旧式：按全分辨率深度逐像素算 CoC（整像素跳变，轮廓因此出现硬边）
      float d = texture(tDepth, vUv).r;
      float z = d >= 0.99999 ? 900.0 : d * uFar + 0.1;
      float cocPx = clamp(uDofStrength * abs(z - uFocus) / max(z * max(uFocus, 0.1), 1e-3), 0.0, uMaxCoc) * uRes.y;
      w = smoothstep(1.2, 3.2, cocPx);
    } else {
      // 新式：CoC 取自打包纹理（1/2 分辨率 + 双线性）→ 边缘 2px 内连续过渡，不再硬切
      float cocR = abs(texture(tCoc, vUv).a) * uRes.y;   // 全分辨率像素半径
      w = smoothstep(0.30, 1.70, cocR);
    }
    c = mix(sharp, texture(tDof, vUv).rgb, w * uDofGain);
  }
  c += (texture(tBloom, vUv).rgb + texture(tWide, vUv).rgb * uWide) * uBloom;

  // ---- 毛玻璃：模糊图 × 在元素平面坐标里光栅的遮罩（逐像素反投影）----
  if (uFrostN > 0) {
    if (uFrostDebug > 0.5 && uFrostDebug < 1.5) c = vec3(0.0); // debug1 clear
    // 9-tap 高斯（在已 1/2 下采样的场景上）：不依赖 _blur pass，避免其静默失效
    vec2 bt = 1.0 / uRes;
    vec3 blur = vec3(0.0);
    blur += texture(tFrostBlur, vUv + vec2(-1.0, -1.0) * bt * 24.0).rgb * 0.0625;
    blur += texture(tFrostBlur, vUv + vec2( 0.0, -1.0) * bt * 24.0).rgb * 0.125;
    blur += texture(tFrostBlur, vUv + vec2( 1.0, -1.0) * bt * 24.0).rgb * 0.0625;
    blur += texture(tFrostBlur, vUv + vec2(-1.0,  0.0) * bt * 24.0).rgb * 0.125;
    blur += texture(tFrostBlur, vUv                        ).rgb * 0.25;
    blur += texture(tFrostBlur, vUv + vec2( 1.0,  0.0) * bt * 24.0).rgb * 0.125;
    blur += texture(tFrostBlur, vUv + vec2(-1.0,  1.0) * bt * 24.0).rgb * 0.0625;
    blur += texture(tFrostBlur, vUv + vec2( 0.0,  1.0) * bt * 24.0).rgb * 0.125;
    blur += texture(tFrostBlur, vUv + vec2( 1.0,  1.0) * bt * 24.0).rgb * 0.0625;
    vec2 fcss = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uFrostScale;
    for (int i = 0; i < 8; i++) {
      if (i >= uFrostN) break;
      int base = i * 3;
      vec3 sp = vec3(fcss, 1.0);
      float px = dot(sp, uFrostM[base].xyz);
      float py = dot(sp, uFrostM[base + 1].xyz);
      float pw = dot(sp, uFrostM[base + 2].xyz);
      if (abs(pw) < 1e-6) continue;
      vec2 uv = vec2(px, py) / pw;
      vec2 ps = vec2(uFrostM[base].w, uFrostM[base + 1].w);
      uv /= ps;
      if (uFrostDebug > 3.5) { o = vec4(fcss / vec2(1440.0, 810.0), 0.0, 1.0); return; }
      if (uFrostDebug > 2.5) { o = vec4(clamp(uv.x, 0.0, 1.0), clamp(uv.y, 0.0, 1.0), 0.0, 1.0); return; }
      if (uFrostDebug > 1.5) { c = mix(c, vec3(1.0, 0.0, 0.0), 0.9); continue; }
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) continue;
      vec4 a = uFrostAtlas[i];
      float m = texture(tFrostMask, a.xy + uv * a.zw).a;
      vec4 p = uFrostParams[i];
      // p.z = gain：亚克力板“被光打亮”的程度（0 = 纯模糊，0.3 ≈ 一层清亮的板）
      vec3 glass = mix(blur, vec3(1.0, 0.985, 0.955), p.y) * (1.0 + p.z);
      if (uFrostDebug > 0.5 && uFrostDebug < 1.5) { o = vec4(m, 0.0, 0.0, 1.0); return; }
      else c = mix(c, glass, m * p.x);
    }
  }

  // 丁达尔光柱：加色；亮处少加（叶隙/暗部更明显）
  if (uRays > 0.001) {
    vec3 rc = texture(tRays, vUv).rgb;
    float l0 = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c += rc * uRays * (1.0 - clamp(l0 * 0.85, 0.0, 0.55));
  }

  // 1px @1440×810 的屏幕尺度：分辨率与像素比变化时偏移/柔化一起缩放
  vec2 px=clamp(uRes.y/810.,.55,2.)/uRes;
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

// 单应：4 组对应点 → 3×3（row-major，映射 src→dst）
function homography(src, dst) {
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const [u, v] = src[i], [x, y] = dst[i];
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y);
  }
  const n = 8;
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
    [A[col], A[piv]] = [A[piv], A[col]];
    [b[col], b[piv]] = [b[piv], b[col]];
    const d = A[col][col];
    if (Math.abs(d) < 1e-12) return null;
    for (let c = col; c < n; c++) A[col][c] /= d;
    b[col] /= d;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = A[r][col];
      if (!f) continue;
      for (let c = col; c < n; c++) A[r][c] -= f * A[col][c];
      b[r] -= f * b[col];
    }
  }
  return [b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], 1];
}

function invert3(m) {
  const a = m[0], b = m[1], c = m[2], d = m[3], e = m[4], f = m[5], g = m[6], h = m[7], i = m[8];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  const id = 1 / det;
  return [
    A * id, -(b * i - c * h) * id, (b * f - c * e) * id,
    B * id, (a * i - c * g) * id, -(a * f - c * d) * id,
    C * id, -(a * h - b * g) * id, (a * e - b * d) * id,
  ];
}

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
    this.frostA = new FBO(gl, 2, 2, { hdr: this.hdr });
    this.frostB = new FBO(gl, 2, 2, { hdr: this.hdr });
    // DOF 专用：dof = 打包源（色 + CoC），dofBlur = 可分离预滤级，dofOut = 收集结果（合成读它）
    this.dofBlur = new FBO(gl, 2, 2, { hdr: this.hdr });
    this.dofOut = new FBO(gl, 2, 2, { hdr: this.hdr });

    // 新管线
    this.pDofPack = program(gl, VS, DOF_PACK_FS);
    this.uDofPack = uniforms(gl, this.pDofPack, ['tColor', 'tDepth', 'uTexel', 'uFocus', 'uFar', 'uStrength', 'uMaxCoc']);
    this.pDofNear = program(gl, VS, DOF_NEAR_FS);
    this.uDofNear = uniforms(gl, this.pDofNear, ['tSrc', 'uTexel']);
    this.pDofBlur = program(gl, VS, DOF_BLUR_FS);
    this.uDofBlur = uniforms(gl, this.pDofBlur, ['tSrc', 'uDir']);
    this.pDofGather = program(gl, VS, DOF_GATHER_FS);
    this.uDofGather = uniforms(gl, this.pDofGather, ['tSrc', 'tBlur', 'tNear', 'uTexel', 'uH', 'uMaxCoc', 'uScale', 'uHex']);
    // 旧管线（仅对照）
    this.pDof = program(gl, VS, LEGACY_DOF_FS);
    this.uDof = uniforms(gl, this.pDof, ['tColor', 'tDepth', 'uSceneSize', 'uTexel', 'uFocus', 'uStrength', 'uMaxCoc', 'uFrame', 'uFar']);
    this.pDofPref = program(gl, VS, LEGACY_DOF_PREF_FS);
    this.uDofPref = uniforms(gl, this.pDofPref, ['tSrc', 'uTexel', 'uRadius', 'uBoost']);
    this.legacy = typeof location !== 'undefined' && /[?&]dofModel=legacy/.test(location.search);
    this.dofGain = 1;        // 开关/强度过渡用（0..1），新管线按它淡入淡出
    this._first = true;
    this.aperture = 0;
    this.focusSm = null;
    this.maxCocSm = null;
    this.timing = typeof location !== 'undefined' && /[?&]dofTime=1/.test(location.search);
    this.debugView = typeof location !== 'undefined' && /[?&]dofDebug=1/.test(location.search);
    this.dofMs = 0;
    this._px = new Uint8Array(4);
    this._now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    this._lastNow = 0;
    this.pBright = program(gl, VS, BRIGHT_FS);
    this.uBright = uniforms(gl, this.pBright, ['tSrc', 'uTexel', 'uThreshold', 'uKnee', 'uStrength']);
    this.pBlur = program(gl, VS, BLUR_FS);
    this.uBlur = uniforms(gl, this.pBlur, ['tSrc', 'uDir']);
    this.pCopy = program(gl, VS, COPY_FS);
    this.uCopy = uniforms(gl, this.pCopy, ['tSrc', 'uTexel']);
    this.frost = new FrostLayer(gl);
    this.pComp = program(gl, VS, COMP_FS);
    this.uComp = uniforms(gl, this.pComp, ['tScene','tBloom','tWide','tRays','tDof','tCoc','tDepth',
      'tFrostBlur','tFrostMask','uFrostN','uFrostM[0]','uFrostAtlas[0]','uFrostParams[0]','uFrostScale','uFrostDebug',
      'uBloom','uWide','uRays','uExposure','uLift','uContrast','uSaturation','uCurve','uGrain',
      'uVignette','uWarmWhite','uWarmTint','uRes','uTime','uFocus','uDofStrength','uMaxCoc','uFar',
      'uDofOn','uDofGain','uDofLegacy','uDofDebug','uShoulder','uWbOn','uWbGain','uGreen']);
    this.frame = 0;
    this.enabled = true;
    // 调试/验收钩子（只读）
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
    this.frostA.resize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    this.frostB.resize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    this.dofBlur.resize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    this.dofOut.resize(Math.max(1, w >> 1), Math.max(1, h >> 1));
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

  /** 强制 GPU 同步（只在 ?dofTime=1 计时时用）：读 1 像素 → 之前的绘制全部落地 */
  _sync() {
    const gl = this.gl;
    unbind(gl);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this._px);
  }

  /** 主入口：scene RT 已经画好，做 DOF → bloom → 合成到画布 */
  render(camera, look, gfx, time, extra = {}) {
    const gl = this.gl;
    const w = this.w, h = this.h;
    const hw = this.halfA.w, hh = this.halfA.h;
    const qw = this.quarterA.w, qh = this.quarterA.h;
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);

    // ---- DOF：1/2 分辨率打包（色 + CoC）→ 近场膨胀 → 可分离预滤 → CoC 盘核收集 ----
    // 合成时再按 CoC 与全分辨率细节混合（见 COMP_FS 顶部）。参数推导见文件头部注释。
    const nowMs = this._now();
    const dtMs = this._lastNow ? Math.min(120, Math.max(0, nowMs - this._lastNow)) : 16.7;
    this._lastNow = nowMs;
    const dt = dtMs / 1000;
    const wantDof = !!gfx.dofOn;
    // 开关/强度变化不跳变：gain 一阶跟随（~12/s），半径乘 gain → 淡到 0 时自动全清晰。
    // 首帧直接吸附（?dof=0 截图必须是"干净的无 DOF"，不能留 1% 残影）；<2% 时也直接归零。
    const gainT = wantDof ? 1 : 0;
    if (this._first) { this.dofGain = gainT; this._first = false; }
    this.dofGain += (gainT - this.dofGain) * (1 - Math.exp(-dt * 12));
    if (Math.abs(this.dofGain - gainT) < 0.02) this.dofGain = gainT;
    const focusTarget = Math.max(0.05, extra.focus ?? gfx.focusStreet ?? 8.5);
    // 对焦平滑：正常播放一阶跟随（既跟得住 2.2s 拉焦，也不会被任何单帧抖动带跳）；
    // 快进/截图（advanceTo 后在一次 render 里跨度很大）直接吸附到目标，保证静帧等于目标状态。
    if (this.focusSm === null || Math.abs(focusTarget - this.focusSm) > 1.5 || dtMs > 120) {
      this.focusSm = focusTarget;
    } else {
      this.focusSm += (focusTarget - this.focusSm) * (1 - Math.exp(-dt * 18));
    }
    const maxCocT = Math.max(0.004, extra.maxCoc ?? gfx.dofMaxCoc ?? 0.0222);
    if (this.maxCocSm === null || Math.abs(maxCocT - this.maxCocSm) > 0.004) this.maxCocSm = maxCocT;
    else this.maxCocSm += (maxCocT - this.maxCocSm) * (1 - Math.exp(-dt * 18));
    const dofStrength = Math.max(0, extra.dofStrength ?? gfx.dofStrength ?? 0.0125);
    // 光圈随对焦距离收放：拍手机（近）= 浅景深，抬头看街（远）= 深景深。
    // 在 log 距离上做 smoothstep 插值 —— 两端导数为 0，对焦落定后不会因为残余抖动继续变虚。
    const F0 = Math.max(0.1, gfx.focusEntry ?? 0.3);
    const F1 = Math.max(F0 + 0.2, gfx.focusStreet ?? 8.5);
    const aFar = Math.max(0, gfx.dofStrengthFar ?? dofStrength);
    const lr = Math.log(Math.max(this.focusSm, F0) / F0) / Math.log(F1 / F0);
    const lt = Math.min(1, Math.max(0, lr));
    const aperture = dofStrength > 1e-6
      ? dofStrength * Math.pow(Math.max(aFar, 1e-6) / dofStrength, lt * lt * (3 - 2 * lt))
      : 0;
    const dofMaxCoc = this.maxCocSm;
    this.aperture = aperture;                 // 调试/验收只读
    const dofScale = Math.max(0, (gfx.dofScale ?? 1) * this.dofGain);
    const dofActive = dofScale > 0.002 && aperture > 1e-5;
    let tMark = 0;
    if (this.timing) { this._sync(); tMark = this._now(); }

    if (dofActive && !this.legacy) {
      const hw2 = this.dof.w, hh2 = this.dof.h;
      // ① 打包：全分辨率 → 半分辨率（rgb = 4-tap 盒式下采样，a = 带符号 CoC 半径）
      this.dof.bind();
      gl.useProgram(this.pDofPack);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rt.tex);
      gl.uniform1i(this.uDofPack.tColor, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.rt.depthTex);
      gl.uniform1i(this.uDofPack.tDepth, 1);
      gl.uniform2f(this.uDofPack.uTexel, 1 / w, 1 / h);
      gl.uniform1f(this.uDofPack.uFocus, this.focusSm);
      gl.uniform1f(this.uDofPack.uFar, FAR);
      gl.uniform1f(this.uDofPack.uStrength, aperture);
      gl.uniform1f(this.uDofPack.uMaxCoc, dofMaxCoc);
      drawFullscreen(gl, this.vao);

      // ② 近场 CoC 膨胀（1/4 分辨率）：让失焦近景（手机/近处树干）往外晕，轮廓不出硬边
      this.quarterA.bind();
      gl.useProgram(this.pDofNear);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.dof.tex);
      gl.uniform1i(this.uDofNear.tSrc, 0);
      gl.uniform2f(this.uDofNear.uTexel, 1 / this.quarterA.w, 1 / this.quarterA.h);
      drawFullscreen(gl, this.vao);

      // ③ 两遍可分离预滤（σ≈1.45 半像素）：大半径时给盘核填缝，避免稀疏采样重影
      gl.useProgram(this.pDofBlur);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.dof.tex);
      gl.uniform1i(this.uDofBlur.tSrc, 0);
      gl.uniform2f(this.uDofBlur.uDir, 0.9 / hw2, 0);
      this.dofOut.bind();
      drawFullscreen(gl, this.vao);
      gl.bindTexture(gl.TEXTURE_2D, this.dofOut.tex);
      gl.uniform2f(this.uDofBlur.uDir, 0, 0.9 / hh2);
      this.dofBlur.bind();
      drawFullscreen(gl, this.vao);

      // ④ 收集：CoC 决定半径，按样本 CoC 分前后，平顶盘核（亮处成圆形光斑）
      this.dofOut.bind();
      gl.useProgram(this.pDofGather);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.dof.tex);
      gl.uniform1i(this.uDofGather.tSrc, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.dofBlur.tex);
      gl.uniform1i(this.uDofGather.tBlur, 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.quarterA.tex);
      gl.uniform1i(this.uDofGather.tNear, 2);
      gl.uniform2f(this.uDofGather.uTexel, 1 / hw2, 1 / hh2);
      gl.uniform1f(this.uDofGather.uH, h);
      gl.uniform1f(this.uDofGather.uMaxCoc, dofMaxCoc);
      gl.uniform1f(this.uDofGather.uScale, dofScale);
      gl.uniform1f(this.uDofGather.uHex, 1.0);
      drawFullscreen(gl, this.vao);
    } else if (dofActive) {
      // ── 旧实现（仅 ?dofModel=legacy 对照用）：原样保留，便于同机位 A/B ──
      const hw2 = Math.max(1, w >> 1);
      const maxCocPx = dofMaxCoc * h * 0.5;
      const preR = Math.min(14, Math.max(1.2, maxCocPx * 0.55)) * (w / hw2) * 0.5;
      this.halfB.bind();
      gl.useProgram(this.pDofPref);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rt.tex);
      gl.uniform1i(this.uDofPref.tSrc, 0);
      gl.uniform2f(this.uDofPref.uTexel, 1 / w, 1 / h);
      gl.uniform1f(this.uDofPref.uRadius, preR);
      gl.uniform1f(this.uDofPref.uBoost, 1.7);
      drawFullscreen(gl, this.vao);
      this.halfA.bind();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.halfB.tex);
      gl.uniform2f(this.uDofPref.uTexel, 1 / this.halfB.w, 1 / this.halfB.h);
      drawFullscreen(gl, this.vao);

      this.dof.bind();
      gl.useProgram(this.pDof);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.halfA.tex);
      gl.uniform1i(this.uDof.tColor, 0);
      gl.uniform2f(this.uDof.uTexel, 1 / this.halfA.w, 1 / this.halfA.h);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.rt.depthTex);
      gl.uniform1i(this.uDof.tDepth, 1);
      gl.uniform2f(this.uDof.uSceneSize, w, h);
      gl.uniform1f(this.uDof.uFocus, this.focusSm);
      gl.uniform1f(this.uDof.uStrength, dofStrength);
      gl.uniform1f(this.uDof.uMaxCoc, dofMaxCoc);
      gl.uniform1f(this.uDof.uFrame, this.frame % 512);
      gl.uniform1f(this.uDof.uFar, FAR);
      drawFullscreen(gl, this.vao);
      // 旧路径把结果写在 this.dof 里；为了合成读同一张纹理，拷到 dofOut
      this.dofOut.bind();
      gl.useProgram(this.pCopy);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.dof.tex);
      gl.uniform1i(this.uCopy.tSrc, 0);
      gl.uniform2f(this.uCopy.uTexel, 1 / this.dof.w, 1 / this.dof.h);
      drawFullscreen(gl, this.vao);
    }
    if (this.timing) {
      this._sync();
      const ms = this._now() - tMark;
      this.dofMs = this.dofMs ? this.dofMs * 0.8 + ms * 0.2 : ms;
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

    // ---- 毛玻璃：半分辨率场景拷贝（合成 pass 里再做 9-tap 高斯）+ mask atlas（最多 8 个元素）----
    // 注意：这里绝不能复用 halfA/halfB —— 它们是 bloom 纹理，写进去会让毛玻璃一开
    // 整屏泛光变样（"毛玻璃一开全屏 pop"）。模糊只在合成 pass 内做，专用 frostA。
    const frostItems = this.frost ? this.frost.prepare(time) : [];
    const frostN = Math.min(8, frostItems.length);
    if (frostN > 0) {
      this.frostA.bind();
      gl.useProgram(this.pCopy);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rt.tex);
      gl.uniform1i(this.uCopy.tSrc, 0);
      gl.uniform2f(this.uCopy.uTexel, 1 / w, 1 / h);
      drawFullscreen(gl, this.vao);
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
    gl.bindTexture(gl.TEXTURE_2D, this.dofOut.tex);
    gl.uniform1i(this.uComp.tDof, 4);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, this.rt.depthTex);
    gl.uniform1i(this.uComp.tDepth, 5);
    gl.activeTexture(gl.TEXTURE8);
    gl.bindTexture(gl.TEXTURE_2D, this.dof.tex);
    gl.uniform1i(this.uComp.tCoc, 8);
    gl.uniform1f(this.uComp.uDofOn, wantDof ? 1 : 0);
    gl.uniform1f(this.uComp.uDofGain, dofActive ? dofScale : 0);
    gl.uniform1f(this.uComp.uDofLegacy, this.legacy ? 1 : 0);
    gl.uniform1f(this.uComp.uDofDebug, this.debugView ? 1 : 0);
    gl.uniform1f(this.uComp.uFocus, this.focusSm ?? 8.5);
    gl.uniform1f(this.uComp.uDofStrength, this.legacy ? dofStrength : aperture);
    gl.uniform1f(this.uComp.uMaxCoc, dofMaxCoc);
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
    const dpr = w / Math.max(1, window.innerWidth || w);
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, this.frostA.tex);
    gl.uniform1i(this.uComp.tFrostBlur, 6);
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, this.frost.tex);
    gl.uniform1i(this.uComp.tFrostMask, 7);
    const mats = new Float32Array(96), atlas = new Float32Array(32), params = new Float32Array(32);
    for (let i = 0; i < frostN; i++) {
      const it = frostItems[i];
      const sl = it.slot;
      const [pw2, ph2] = it.size;
      const H = homography([[0, 0], [pw2, 0], [pw2, ph2], [0, ph2]], it.quad);
      const Hi = H && invert3(H);
      if (Hi) {
        mats[i * 12] = Hi[0]; mats[i * 12 + 1] = Hi[1]; mats[i * 12 + 2] = Hi[2]; mats[i * 12 + 3] = pw2;
        mats[i * 12 + 4] = Hi[3]; mats[i * 12 + 5] = Hi[4]; mats[i * 12 + 6] = Hi[5]; mats[i * 12 + 7] = ph2;
        mats[i * 12 + 8] = Hi[6]; mats[i * 12 + 9] = Hi[7]; mats[i * 12 + 10] = Hi[8]; mats[i * 12 + 11] = 0;
      }
      atlas[i * 4] = (sl.x + 1) / this.frost.atlasSize;
      atlas[i * 4 + 1] = (sl.y + 1) / this.frost.atlasSize;
      atlas[i * 4 + 2] = (sl.w - 2) / this.frost.atlasSize;
      atlas[i * 4 + 3] = (sl.h - 2) / this.frost.atlasSize;
      params[i * 4] = it.spec.opacity ?? 1;
      params[i * 4 + 1] = it.spec.milk ?? 0.22;
      params[i * 4 + 2] = it.spec.gain ?? 0;
    }
    gl.uniform1i(this.uComp.uFrostN, frostN);
    gl.uniform1f(this.uComp.uFrostScale, dpr);
    const modeOverride = (typeof window !== 'undefined' && Number(window.__frostdbgMode)) || 0;
    const urlMode = (typeof location !== 'undefined' && /[?&]frostdbg=3/.test(location.search)) ? 3
      : /[?&]frostdbg=2/.test(location.search) ? 2 : /[?&]frostdbg=1/.test(location.search) ? 1 : 0;
    gl.uniform1f(this.uComp.uFrostDebug, modeOverride || urlMode);
    gl.uniform4fv(this.uComp['uFrostM[0]'], mats);
    gl.uniform4fv(this.uComp['uFrostAtlas[0]'], atlas);
    gl.uniform4fv(this.uComp['uFrostParams[0]'], params);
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



