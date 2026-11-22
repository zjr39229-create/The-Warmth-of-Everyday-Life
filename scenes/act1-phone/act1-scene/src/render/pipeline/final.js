/**
 * final pass（v2）—— 唯一一次「上屏」：桶形畸变 / 色差 / 泛光 / ACES / S 曲线 / grade /
 * 4 档量化 / 视野椭圆 / 暗角 / 颗粒 / 扫描线 / 终局黑幕 / sRGB。
 *
 * 与 v1 的差别（结构性，非风格性）
 *   v1 在这一步同时采样 **两张不同分辨率的纹理**：`tComposite`（满分辨率锐利）和
 *   `tDof`（模糊结果），再按 coverage 混。色差/畸变会把同一像素的 R/G/B 分别按三个
 *   不同 UV 采样，于是「锐利层 / 模糊层」在边缘处的插值差异被放大成彩色串珠。
 *   v2 让 optical stage 先把 DOF **解算成一张满分辨率 HDR**（rgb + coverage.alpha），
 *   这里只从一个 `tColor` 取样：色差的三个 UV、终局的七条拉丝、颗粒调制，
 *   全部来自同一张已解算的图 —— 混层引起的伪影在结构上不可能出现。
 *
 * 观感：所有调色常数、曲线顺序、量化/dither/暗角/颗粒/扫描线公式与 v1 逐字一致，
 * 所以「视觉保住」不是承诺，而是同一段数学跑在更干净的输入上。
 */

const FINAL_V2_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor;       // 已解算 HDR：rgb=颜色，a=景深 coverage（0=全清晰）
uniform sampler2D tOpticalDepth;
uniform vec4 uOrbProjection;
uniform vec2 uOrbLens, uOrbEye;
uniform vec3 uOrbTint;
uniform float uOrbGain, uOrbRadius;
uniform sampler2D tBloom;
uniform sampler2D tScene;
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
uniform float uDither;
uniform float uPublicShade;
uniform float uSat;
uniform vec3 uTint;
uniform vec3 uLift;
uniform float uCoolAmt;
uniform float uWarmAmt;
uniform float uCA;
uniform float uSCurve;
uniform float uViewMode; // 0 final, 1 scene only, 2 fog only, 3 fog transmittance
uniform float uFinaleP;
uniform float uFinaleBlack;
uniform float uFinaleFovK;
uniform float uHasCoverage; // 1 = tColor.a 是景深 coverage；0 = 无景深层
uniform sampler2D tFog;
// ---- R14-V：消息到达径向扭曲 + 电池 HUD ----
uniform float uPulseT;        // <0 无脉动；0..1.5 秒（从外向内收缩一次）
uniform vec2 uPulseCenter;    // 手机屏幕中心（屏幕 UV 0..1）
uniform float uPulseStrength; // 0..2（默认 1）
uniform float uBatteryLevel;  // 0..1 手机电量
uniform float uBatteryAlpha;  // 0..1 图标透明度（全黑后 2s 固定 + 3s 渐隐由 JS 控制）
uniform float uLensK1;        // R15-V：恒定径向畸变系数（r²）
uniform float uLensK2;        // R15-V：恒定径向畸变系数（r⁴）
uniform float uLensScale;     // R15-V：统一内缩/overscan
uniform float uLensGlobal;    // R16：1=全局 DOM lens pass 负责（final 不再 warp）
uniform vec2 uBatteryAnchor;  // R16：电池锚点（鱼眼映射前的源 UV；post 由屏幕目标反算）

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

// 唯一颜色来源：已解算的满分辨率 HDR。alpha 是景深 coverage，这里不参与混色。
vec3 sampleColor(vec2 uv) {
  return texture2D(tColor, uv).rgb;
}

vec3 lensStreak(vec2 uv) {
  if (uOrbGain <= 0.) return vec3(0.);
  vec2 offset = (uv - uOrbLens) * uResolution;
  float size = clamp(uOrbProjection.z * uResolution.x, 2., 27.);
  float span = max(uResolution.x * .095, size * 8.5);
  if (abs(offset.x) > span * 1.1 || abs(offset.y) > 9.) return vec3(0.);
  float visible = 0.;
  vec2 extent = uOrbProjection.z * vec2(1., uResolution.x / uResolution.y);
  for (int tap = 0; tap < 9; tap++) {
    vec2 local = vec2(float(tap % 3) - 1., float(tap / 3) - 1.) * .47;
    vec2 probe = uOrbProjection.xy + extent * local;
    if (any(lessThan(probe,vec2(0.))) || any(greaterThan(probe,vec2(1.)))) continue;
    float rawDepth = textureLod(tOpticalDepth, probe, 0.).r;
    float eyeDepth = uOrbEye.x / (1. - rawDepth + rawDepth * uOrbEye.x / uOrbEye.y);
    float coreDepth = uOrbProjection.w - uOrbRadius * sqrt(1. - dot(local,local));
    float hdr = dot(textureLod(tScene, probe, 0.).rgb, vec3(.2126,.7152,.0722));
    visible += (1. - smoothstep(.035,.082,abs(coreDepth - eyeDepth))) * smoothstep(2.8,5.8,hdr);
  }
  float across = abs(offset.x) / span;
  float thin = exp(-abs(offset.y) * 1.38);
  float soft = exp(-abs(offset.y) * .40);
  float envelope = (1. - smoothstep(.48,1.08,across)) * exp(-2.9 * across);
  float shimmer = .91 + .09 * sin(uTime * 5.6) * sin(uTime * 2.4 + 1.7);
  return uOrbTint * ((thin * 3.2 + soft * .36) * envelope * shimmer * visible / 9. * uOrbGain);
}

float sdBox2(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

/** 圆角矩形 SDF（内部 <0；b=半尺寸，r=圆角半径，像素单位） */
float sdRoundRect(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

/**
 * R14-V：右上角电池 HUD（在「鱼眼空间」的 duv 上绘制 → 随镜头轻微弯曲；
 * 全黑后固定 2s + 3s 渐隐由 JS 的 uBatteryAlpha 控制）。
 * 锚点：源 UV 中心 (0.905, 0.088)，主体 60×22 px @720p（详见 docs/ACT1-BATTERY-ANCHOR.md）。
 */
vec4 batteryHud(vec2 p) {
  if (uBatteryAlpha <= 0.001) return vec4(0.0);
  // 锚点由 post 给出（全局 lens 模式下 = lensMapUV(屏幕目标)，本地模式同式）
  vec2 anchor = uBatteryAnchor;
  vec2 px = (p - anchor) * uResolution;
  float s = clamp(uResolution.y / 720.0, 0.8, 1.5);
  vec2 bodyHalf = vec2(30.0, 11.0) * s;
  float sd = sdBox2(px, bodyHalf);
  float outline = 1.0 - smoothstep(1.4 * s, 2.4 * s, abs(sd + 1.4 * s));   // 外框线
  vec2 innerHalf = bodyHalf - vec2(4.0 * s, 4.0 * s);
  float inner = 1.0 - smoothstep(-0.8 * s, 0.8 * s, sdBox2(px, innerHalf));
  float fillEdge = mix(-innerHalf.x, innerHalf.x, clamp(uBatteryLevel, 0.0, 1.0));
  float fill = inner * step(px.x, fillEdge);                                // 从左按电量填充
  float nub = 1.0 - smoothstep(-0.6 * s, 0.9 * s, sdBox2(px - vec2(bodyHalf.x + 2.6 * s, 0.0), vec2(2.3 * s, 4.2 * s)));
  float a = max(max(outline, fill), nub);
  float low = 1.0 - smoothstep(0.12, 0.30, uBatteryLevel);
  vec3 c = mix(vec3(0.90, 0.92, 0.94), vec3(1.0, 0.46, 0.36), low * 0.85);
  return vec4(c, clamp(a, 0.0, 1.0) * uBatteryAlpha);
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

  // R16：鱼眼镜头映射（宽高比校正、恒定参数）。两种模式二选一，避免双 warp：
  //   uLensGlobal=1 → 全局 DOM lens pass（#lens-stage SVG displacement）负责，final 只输出未弯曲画面；
  //   uLensGlobal=0 → final 自己弯曲（本地回退模式）。
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 cScreen = uv - 0.5;
  vec2 c0 = cScreen * vec2(aspect, 1.0);      // 以"屏幕高度"为单位的各向同性坐标
  float r2 = dot(c0, c0);
  float r2max = 0.25 * (aspect * aspect + 1.0);
  vec2 duv = uv;
  if (uLensGlobal < 0.5) {
    vec2 cdist = c0 * (1.0 + uLensK1 * r2 + uLensK2 * r2 * r2);
    duv = 0.5 + cdist / vec2(aspect, 1.0) * uLensScale;
  }
  float fP = clamp(uFinaleP, 0.0, 1.0);
  float fovK = clamp(uFinaleFovK, 0.5, 2.2);
  // R14-V：消息到达 → 以手机屏幕中心为圆心、从外向内收缩一次的纯径向 UV 位移（不绘制新像素/颜色）
  if (uPulseT >= 0.0) {
    vec2 pd = uv - uPulseCenter;
    float pr = length(pd);
    float age = clamp(uPulseT / 1.30, 0.0, 1.0);
    float ringR = mix(0.62, 0.02, age);          // 环从外向内收
    float ringW = mix(0.10, 0.035, age);         // 越收越窄
    float band = exp(-pow((pr - ringR) / max(ringW, 1e-4), 2.0));
    float decay = 1.0 - smoothstep(0.55, 1.35, uPulseT);
    float amp = 0.0035 * band * decay * uPulseStrength;   // ≤ ~4px @720（很轻，波纹可见即可）
    vec2 dir = pr > 1e-4 ? pd / pr : vec2(0.0);
    vec2 tang = vec2(-dir.y, dir.x);
    duv += dir * amp + tang * (amp * 0.16);
  }
  // R15-V：边缘径向色散（中心无色边；半径越大越强；不随时间变化）
  float rn = clamp(sqrt(r2 / max(r2max, 1e-4)), 0.0, 1.0);
  float caPx = 1.15 * rn * rn;                                  // 边缘 ~1.2px @720p
  vec2 caDir = r2 > 1e-6 ? c0 / sqrt(r2) : vec2(0.0);
  vec2 caOff = (caDir / vec2(aspect, 1.0)) * (caPx / max(uResolution.y, 1.0)) * uCA;
  vec3 col;
  col.r = sampleColor(duv + caOff).r;
  col.g = sampleColor(duv).g;
  col.b = sampleColor(duv - caOff).b;

  col += texture2D(tBloom, duv).rgb;
  col += lensStreak(uv);

  // 终局：径向变焦拉丝（zoom blur / 速度感）——只在 finale 激活时有额外采样
  if (fP > 0.002) {
    float amp = fP * fP * 0.25 * fovK;
    vec3 acc = col;
    float wsum = 1.0;
    for (int i = 1; i <= 6; i++) {
      float f = float(i) / 6.0;
      vec2 suv = duv - cScreen * (amp * f);
      float w = 1.0 - 0.72 * f;
      acc += sampleColor(suv) * w;
      wsum += w;
    }
    col = acc / wsum;
  }

  float autoE = mix(1.0, texture2D(tExposure, vec2(0.5)).r, uAutoStrength);
  float fallRead = smoothstep(.015,.17,fP);
  float binary = uBinary * (1. - .84 * fallRead);
  col *= uTint;
  col *= uExposure * autoE * mix(1., 3.6, fallRead);
  col = aces(col);
  col = mix(col, sqrt(col) * .77, .66 * fallRead);
  // gentle filmic S-curve
  vec3 s = col * col * (3.0 - 2.0 * col);
  col = mix(col, s, uSCurve);
  // grade: cool shadows, warm highlights（起点暖白：uCoolAmt 低、uWarmAmt 高）
  float gradeFade = 1.0 - 0.55 * clamp(binary, 0.0, 1.0);
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(col, col * vec3(0.88, 0.96, 1.12), (1.0 - lum) * uCoolAmt * gradeFade);
  col = mix(col, col * vec3(1.018, 1.0, 0.982), lum * uWarmAmt * gradeFade);
  col = mix(vec3(lum), col, uSat * (1. - .90 * fallRead));
  // 公众展示尺度（trip/黑场段）：高光软肩，压掉坠落帧的大面积过曝/亮斑
  if (uPublicShade > 0.001) {
    float over = max(dot(col, vec3(0.299, 0.587, 0.114)) - 0.30, 0.0);
    col -= vec3(over * (1.0 - 1.0 / (1.0 + over * 2.2)) * uPublicShade);
  }
  // analog film grain（提前算：同一组噪声同时用于量化 dither，热路径不多采样）
  float g = hash12(floor(gl_FragCoord.xy) + floor(uTime * 18.0) * 17.31) - 0.5;
  if (binary > 0.001) {
    float lb = dot(col, vec3(0.299, 0.587, 0.114));
    float signal = sqrt(clamp(lb, 0.0, 1.0)) * 4.0 + g * 0.085 * uDither;
    float band = clamp((floor(signal) + smoothstep(0.32, 0.68, fract(signal))) * 0.25, 0.0, 1.0);
    vec3 pq = mix(vec3(band * band), vec3(lb), 0.46) * 0.72;
    col = mix(col, pq, binary);
  }
  col += uLift * (1.0 - col);
  vec2 q = uv - 0.5;
  // R4-11：更自然的电影暗角（中心平缓、边缘平滑收，不像圆形遮罩）
  float rqVig = length(q) * 1.30;
  float vig = 1.0 - uVignette * (0.88 * smoothstep(0.20, 1.04, rqVig) + 0.10 * pow(clamp(rqVig, 0.0, 1.0), 3.0));
  col *= vig;
  // 未确认消息越多，可视范围越窄：椭圆外压暗 + 降饱和（uFocus = 1 时不生效）
  if (uFocus < 0.999) {
    vec2 e = q * vec2(1.0, 0.8) / max(uFocus, 0.05);
    float r = length(e);
    float m = smoothstep(0.35, 1.05, r);
    float l2 = dot(col, vec3(0.299, 0.587, 0.114));
    vec3 dark = mix(vec3(l2), col, 0.1) * 0.05;
    col = mix(col, dark, m * (1. - .8 * fallRead));
  }
  float defocus = uHasCoverage * clamp(texture2D(tColor, duv).a, 0.0, 1.0);
  col += g * uGrain * mix(0.18, 1.0, smoothstep(0.02, 0.26, lum)) * (1. - .58 * defocus);
  float scan = .985 + .015 * cos(6.283185 * gl_FragCoord.y / 3.0);
  col *= scan;
  // 终局"黑幕冲击相机"：黑幕从画面边缘向中心收拢（p→1 时全画面收成黑）
  if (fP > 0.002) {
    float rq = length(cScreen) * 1.41421356;
    float closeK = smoothstep(0.55, 1.0, fP);
    float edge = mix(1.45, -0.35, closeK);
    float curtain = smoothstep(edge, edge + 0.16, rq);
    float curStrength = smoothstep(0.35, 1.0, fP) * 0.95;
    col *= 1.0 - curtain * curStrength;
  }
  col = toSRGB(clamp(col, 0.0, 1.0));
  col *= uFade;
  // 终局硬黑：放在最后一步，black=1 时整帧精确 (0,0,0)（QA 可采样验证）
  col = mix(col, vec3(0.0), clamp(uFinaleBlack, 0.0, 1.0));
  // R16：自然曝光边缘——鱼眼采样超出 [0,1] 的区域输出黑（矩形边被畸变自然拉弯，
  // 不是绘制的圆角矩形 mask）。全局 lens 模式下由 DOM filter 的透明外缘产生同样效果。
  if (uLensGlobal < 0.5) {
    vec2 e = abs(duv - 0.5);
    float edgeM = (1.0 - smoothstep(0.4985, 0.5, e.x)) * (1.0 - smoothstep(0.4985, 0.5, e.y));
    col *= edgeM;
  }
  // R14-V：电池 HUD 在硬黑之后叠加（全黑后固定 2s → 3s 渐隐）；duv=鱼眼空间 → 参与镜头弯曲
  vec4 hud = batteryHud(duv);
  col = mix(col, hud.rgb, hud.a);
  gl_FragColor = vec4(col, 1.0);
}
`;

export function createFinalMaterial(THREE) {
  return new THREE.ShaderMaterial({
    name: 'pipeline.final',
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
    `,
    fragmentShader: FINAL_V2_FRAG,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tColor: { value: null },
      tDof: { value: null }, // 兼容旧调试面（v2 不再使用）
      uUseDof: { value: false },
      tOpticalDepth: { value: null },
      uOrbProjection: { value: new THREE.Vector4() },
      uOrbLens: { value: new THREE.Vector2() },
      uOrbEye: { value: new THREE.Vector2() },
      uOrbTint: { value: new THREE.Color() },
      uOrbGain: { value: 0 },
      uOrbRadius: { value: 0.125 },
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
      uDither: { value: 0.0 },
      uPublicShade: { value: 0.0 },
      uSat: { value: 1.0 },
      uTint: { value: new THREE.Color(1, 0.995, 0.98) },
      uLift: { value: new THREE.Vector3(0.006, 0.005, 0.008) },
      uCoolAmt: { value: 0.42 },
      uWarmAmt: { value: 0.34 },
      uCA: { value: 1.0 },
      uSCurve: { value: 0.58 },
      uViewMode: { value: 0 },
      uFinaleP: { value: 0.0 },
      uFinaleBlack: { value: 0.0 },
      uFinaleFovK: { value: 1.0 },
      uHasCoverage: { value: 0 },
      uPulseT: { value: -1.0 },
      uPulseCenter: { value: new THREE.Vector2(0.5, 0.60) },
      uPulseStrength: { value: 1.0 },
      uBatteryLevel: { value: 1.0 },
      uBatteryAlpha: { value: 0.0 },
      uLensK1: { value: 0.115 },
      uLensK2: { value: 0.018 },
      uLensScale: { value: 1.0 },
      uLensGlobal: { value: 0.0 },
      uBatteryAnchor: { value: new THREE.Vector2(0.9725, 0.9725) },
    },
  });
}
