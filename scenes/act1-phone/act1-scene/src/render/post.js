import * as THREE from 'three';
import { env } from '../env.js';
import { FogPass } from './fog.js';
import { GIPass } from './postfx/gi.js';
import { BloomPass } from './postfx/bloom.js';
import { AutoExposure } from './postfx/exposure.js';
import { DofPass } from './postfx/dof.js';
import { GPUProfiler } from './profiler.js';

/**
 * 后期合成（Post）—— 画面调色 / 黑白化 / 位深量化 / 视野椭圆 / 画质档位 的唯一实现。
 *
 * 职责
 *   1) sceneRT（HDR + DepthTexture）→ GI → fog → composite → FXAA → autoExposure
 *      → DOF → [orbOverlay] → bloom → final（桶形畸变/色差/ACES/S 曲线/冷暖 grade/
 *      去饱和/4 档量化/视野椭圆/暗角/胶片颗粒/sRGB/黑场）。
 *   2) **剧情色彩曲线的唯一入口**：`applyStory(progress, unread, drained)`。
 *      全部曲线是 (progress, unread, drained) 的纯函数（见 `storyCurves()`，node 可测）；
 *      t≥120s（drained）后曲线**完全冻结**，未读变化也不再影响画面。
 *   3) **画质档位的执行端**：`setQualityTier(0|1|2)` 只改本模块内部常数
 *      （后处理内部分辨率 / GI / DOF / bloom / fog 步数）；裁决在 `quality.js`。
 *
 * 公开面（旧构建兼容，勿删）
 *   new Post(renderer); post.resize(w,h); post.render(scene, camera, dt, engine);
 *   post.fade / fadeLock / focus / binary / satScale / grain / vignette / exposureScale
 *   post.setStoryTime(t)（旧入口，仅 binary；applyStory 生效后变 no-op）
 *   post.bloom* / post.dof.* / post.gi* 等子 pass 的字段照旧。
 *
 * 新公开面
 *   post.applyStory(progress, unread, drained) -> 本帧曲线（复用对象，无分配）
 *   post.storyMode / post.frozen         // 是否由剧情曲线接管 / 是否已冻结
 *   post.setQualityTier(tier) / post.setResolutionScale(s) / post.qualityTier / post.resScale
 *   post.setOrbOverlay(overlay)          // orb 后置绘制（DOF 之后、final 之前）
 *   post.setFinale({p, black}) / resetFinale() / finaleSnapshot()
 *                                        // 终局黑幕冲击+空间拉长后期层（trip 驱动）
 *   post.orbOverlayCtx()                 // 调试：当前 overlay 上下文
 *
 * 不变量
 *   · 同一 (progress, unread, drained) 永远得到同一曲线；NaN/Infinity 归零；
 *     drained 后所有曲线停在 p=1，不再随 unread 变化；
 *   · 冻结时 post 不再推进任何"自动变化"的时间源（grain uTime / GI·DOF 抖动帧号 /
 *     自动曝光 dt），保证连续帧像素差 ≈ 0；
 *   · 热路径不分配对象：render 内的 stats/曲线/矩阵/纹理目标全部复用。
 *
 * 调试
 *   ?quality=0|1|2 强制档位（quality.js 解析）；post.finalMat.uniforms.uViewMode
 *   （0 final / 1 scene / 2 fog / 3 fog transmittance）、`setOrbOverlay(null)` 关 overlay。
 */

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
uniform float uAmbientCeiling;
void main(){
  vec3 col = texture2D(tScene, vUv).rgb;
  vec4 gi = texture2D(tGI, vUv);
  vec3 giCol = gi.rgb;
  giCol = mix(vec3(dot(giCol, vec3(0.299,0.587,0.114))), giCol, 0.55);
  // Contact occlusion only removes energy that can have come from ambient fill.
  // Multiplying the entire HDR result outlines sunlit edges and strong light sources.
  col = max(vec3(0.),col-min(col,vec3(uAmbientCeiling))*(1.-gi.a)*uAOAmount) + giCol*uGIAmount;
  if (uFogEnabled > 0.5) {
    vec4 fg = texture2D(tFog, vUv);
    col = col * fg.a + fg.rgb;
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

const COMPOSITE_SAMPLE = /* glsl */`
uniform sampler2D tComposite, tDof;
uniform bool uUseDof;
vec3 sampleComposite(vec2 uv) {
  vec3 sharp = texture2D(tComposite, uv).rgb;
  if (!uUseDof) return sharp;
  vec4 blur = texture2D(tDof, uv);
  return mix(sharp, vec3(0.0), blur.a) + blur.rgb;
}
`;

const FINAL_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
${COMPOSITE_SAMPLE}
uniform sampler2D tOpticalDepth;
uniform vec4 uOrbProjection;
uniform vec2 uOrbLens, uOrbEye;
uniform vec3 uOrbTint;
uniform float uOrbGain, uOrbRadius;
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
uniform float uDither;    // 量化前三角分布 dither 强度（0=关；drained 冻结时不抖，图案随 uTime 固定）
uniform float uPublicShade; // 公众展示尺度高光软肩（0=关；仅 trip/黑场段 =1）
uniform float uSat;
uniform vec3 uTint;
uniform vec3 uLift;        // 暗部提亮（旧版偏蓝；剧情黑白段改为中性灰，避免暗部残留色度）
uniform float uCoolAmt;   // 冷暗部 grade 强度（起点暖白 -> 夜冷）
uniform float uWarmAmt;   // 暖高光 grade 强度
uniform float uCA;        // 色散强度倍率（随进度轻微增强）
uniform float uSCurve;    // filmic S 曲线混合量（夜段对比略升）
uniform float uViewMode; // 0 final, 1 scene only, 2 fog only, 3 fog transmittance
// ---- 终局后期层（trip 驱动）：黑幕冲击相机 + 空间拉长 ----
uniform float uFinaleP;      // 0..1 终局强度（径向变焦拉丝/色差/暗角收拢/黑幕向心关闭）
uniform float uFinaleBlack;  // 0..1 硬黑（1 = 像素级全黑；与 p 独立）
uniform float uFinaleFovK;   // tan(refFov/2)/tan(curFov/2)：dolly zoom 期间投影一致的基准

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

  // R5-9：轻微鱼眼 + 更强桶形；终局（finale）继续加强，径向畸变按当前 fov 补偿（dolly zoom 不跳变）
  vec2 c0 = uv - 0.5;
  float r2 = dot(c0, c0);
  float fP = clamp(uFinaleP, 0.0, 1.0);
  float fovK = clamp(uFinaleFovK, 0.5, 2.2);
  float barrelK = 0.166 + 0.082 * fP * fovK;
  float fishK = 0.032 + 0.021 * fP;
  float tubeR2 = r2 * 4.0;
  vec2 duv = 0.5 + c0 * (1.0 + tubeR2 * barrelK + tubeR2 * tubeR2 * fishK) * (.982 / (1.0 + 2.0 * barrelK + 4.0 * fishK));
  // R4-11：更强、更电影化的边缘色散（radial + 轻微纵向分离；终局继续加强）
  float ca = (0.00055 + 0.0026 * r2 * (0.70 + 0.60 * r2)) * uCA * (1.0 + 2.8 * fP);
  vec2 caR = c0 * ca * (1.0 + 0.20 * r2);
  vec2 caB = c0 * ca * (1.0 - 0.10 * r2);
  vec3 col;
  col.r = sampleComposite(duv + caR).r;
  col.g = sampleComposite(duv).g;
  col.b = sampleComposite(duv - caB).b;

  col += texture2D(tBloom, duv).rgb;
  col += lensStreak(uv);

  // 终局：径向变焦拉丝（zoom blur / 速度感）——只在 finale 激活时有额外采样
  if (fP > 0.002) {
    float amp = fP * fP * 0.25 * fovK;
    vec3 acc = col;
    float wsum = 1.0;
    for (int i = 1; i <= 6; i++) {
      float f = float(i) / 6.0;
      vec2 suv = duv - c0 * (amp * f);
      float w = 1.0 - 0.72 * f;
      acc += sampleComposite(suv) * w;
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
  // 量化越强，grade 引入的色度越少（末段黑白更纯）
  float gradeFade = 1.0 - 0.55 * clamp(binary, 0.0, 1.0);
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(col, col * vec3(0.88, 0.96, 1.12), (1.0 - lum) * uCoolAmt * gradeFade);
  col = mix(col, col * vec3(1.018, 1.0, 0.982), lum * uWarmAmt * gradeFade);
  col = mix(vec3(lum), col, uSat * (1. - .90 * fallRead));
  // 公众展示尺度（trip/黑场段）：高光软肩，压掉坠落帧的大面积过曝/亮斑
  // 只由 post 的 frozen && fadeLock 条件触发（trip/outro 段），不影响常规 drained 画面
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
    // 纵向不压缩：focus 0.5 时椭圆的上下边缘也能盖住屏幕高度
    vec2 e = q * vec2(1.0, 0.8) / max(uFocus, 0.05);
    float r = length(e);
    // 渐变拉长：中心几乎不动，越往外越黑
    float m = smoothstep(0.35, 1.05, r);
    float l2 = dot(col, vec3(0.299, 0.587, 0.114));
    vec3 dark = mix(vec3(l2), col, 0.1) * 0.05;
    col = mix(col, dark, m * (1. - .8 * fallRead));
  }
  float defocus = uUseDof ? texture2D(tDof,duv).a : 0.;
  col += g * uGrain * mix(0.18, 1.0, smoothstep(0.02, 0.26, lum)) * (1. - .58 * defocus);
  float scan = .985 + .015 * cos(6.283185 * gl_FragCoord.y / 3.0);
  col *= scan;
  // 终局"黑幕冲击相机"：黑幕从画面边缘向中心收拢（p→1 时全画面收成黑）
  if (fP > 0.002) {
    float rq = length(c0) * 1.41421356;
    float closeK = smoothstep(0.55, 1.0, fP);      // 0.55 前不动，末段快速收拢
    float edge = mix(1.45, -0.35, closeK);
    float curtain = smoothstep(edge, edge + 0.16, rq);
    float curStrength = smoothstep(0.35, 1.0, fP) * 0.95;
    col *= 1.0 - curtain * curStrength;
  }
  col = toSRGB(clamp(col, 0.0, 1.0));
  col *= uFade;
  // 终局硬黑：放在最后一步，black=1 时整帧精确 (0,0,0)（QA 可采样验证）
  col = mix(col, vec3(0.0), clamp(uFinaleBlack, 0.0, 1.0));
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

// ---------------------------------------------------------------------------
// 剧情色彩曲线（纯函数 —— 单一真相源，node 可单测）
// ---------------------------------------------------------------------------

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothStepJs = (a, b, x) => {
  const t = clamp01((x - a) / Math.max(1e-6, b - a));
  return t * t * (3 - 2 * t);
};
const finiteOr = (v, d) => (Number.isFinite(v) ? v : d);

/**
 * 单调关键帧插值（smoothstep 段间缓动）。
 * keys: 升序 [[p, value], ...]；p 越界取端点。热路径无分配（常量表）。
 */
function keyedAt(p, keys) {
  if (p <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const b = keys[i];
    if (p <= b[0]) {
      const a = keys[i - 1];
      const span = b[0] - a[0];
      const t = span > 1e-9 ? (p - a[0]) / span : 1;
      const s = t * t * (3 - 2 * t);
      return a[1] + (b[1] - a[1]) * s;
    }
  }
  return keys[keys.length - 1][1];
}

const SAT_KEYS = [[0, 1.0], [0.3, 0.96], [0.5, 0.82], [0.66, 0.56], [0.82, 0.24], [0.94, 0.07], [1, 0]];
const FOCUS_KEYS = [[0, 1.0], [0.35, 0.95], [0.6, 0.86], [0.8, 0.76], [1, 0.68]];
const VIGNETTE_KEYS = [[0, 0.36], [0.5, 0.42], [1, 0.56]];
const GRAIN_KEYS = [[0, 0.012], [0.5, 0.017], [1, 0.023]];
const CA_KEYS = [[0, 0.65], [0.5, 0.85], [1, 1.35]];
const COOL_KEYS = [[0, 0.2], [0.5, 0.34], [1, 0.44]];
const WARM_KEYS = [[0, 0.34], [0.5, 0.26], [1, 0.14]];
const SCURVE_KEYS = [[0, 0.58], [0.6, 0.62], [1, 0.68]];
// 夜间轻微抬曝光：让"公众展示尺度"下楼梯/踏面前缘仍可读（配合 focus/暗角不压下部）
const EXPOSURE_KEYS = [[0, 1.0], [0.45, 1.0], [0.7, 1.035], [1, 1.08]];
const BLOOM_KEYS = [[0, 1.0], [0.5, 0.96], [0.8, 0.9], [1, 0.86]];

/** 4 档量化的时间映射：沿用旧观感（等价 battery<10% 起，t≈63s → t≈109s 满档） */
export const BINARY_RANGE = Object.freeze({ p0: 1 - 10 / 21, p1: 1 - 2 / 21 });

/**
 * 剧情曲线纯函数。所有输出有限；drained=true 恒等于 p=1、unread=0 的冻结端点。
 * @param {number} progress 0..1（t/120）
 * @param {number} unread 未确认消息数（0..；对 focus 的叠加 ≤ 20%）
 * @param {boolean} drained t>=120
 * @param {object} [out] 复用输出对象（避免热路径分配）
 */
export function storyCurves(progress, unread, drained, out) {
  const o = out || {};
  const isDrained = !!drained;
  let p = finiteOr(progress, 0);
  p = clamp01(p);
  if (isDrained) p = 1;
  let u = finiteOr(unread, 0);
  u = u < 0 ? 0 : u > 40 ? 40 : u;
  if (isDrained) u = 0; // 冻结：未读不再影响任何像素

  // 4 档量化（旧 0.524/0.905 观感）
  const bp = clamp01((p - BINARY_RANGE.p0) / (BINARY_RANGE.p1 - BINARY_RANGE.p0));
  const binary = bp * bp * (3 - 2 * bp);

  const focusTime = keyedAt(p, FOCUS_KEYS);
  // 未读叠加：最多再收窄"时间收窄量"的 20%（且 ≤0.06），时间始终是主因
  const timeNarrow = 1 - focusTime;
  const focusUnread = Math.min(0.06, u * 0.012, timeNarrow * 0.2);
  const focus = Math.max(0.55, focusTime - focusUnread);

  o.progress = p;
  o.unread = u;
  o.drained = isDrained;
  o.sat = keyedAt(p, SAT_KEYS);
  o.binary = binary;
  o.focus = focus;
  o.vignette = keyedAt(p, VIGNETTE_KEYS);
  o.grain = keyedAt(p, GRAIN_KEYS);
  o.ca = keyedAt(p, CA_KEYS);
  o.cool = keyedAt(p, COOL_KEYS);
  o.warm = keyedAt(p, WARM_KEYS);
  o.sCurve = keyedAt(p, SCURVE_KEYS);
  o.exposure = keyedAt(p, EXPOSURE_KEYS);
  o.bloom = keyedAt(p, BLOOM_KEYS);
  // 暖白起点 → 中性夜（tint 只做极轻的整体偏移，不做青蓝染色）
  o.tintR = 1.0;
  o.tintG = 1.0;
  o.tintB = 0.988 + 0.012 * p;
  return o;
}

// ---------------------------------------------------------------------------

export class Post {
  constructor(renderer, { profile = false } = {}) {
    this.renderer = renderer;
    this.width = 1280;
    this.height = 720;
    this.baseWidth = 1280;
    this.baseHeight = 720;
    this.resScale = 1.0;
    this.qualityTier = 2;
    this._qualityApplied = false;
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
    this.gi.radius = 4.5;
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
    this.dof.strength = 0.006;
    this.dof.maxCoc = 0.010;
    this.dof.motionBlurMax = 0.95;
    this.dof.motionRefSpeed = 2.0;
    this.dof.setBaseline(5.0, 0.006);
    /** R4-5：app 每帧写入的基线快照（QA/调试；由 setDofBaseline 更新） */
    this.dofBaseline = { focus: 5.0, strength: 0.006, phoneK: 0, at: -1 };
    this.frameIdx = 0;
    // R4-6：独立动画时钟（剧情冻结时仍推进；fadeLock/trip 硬黑段冻结）→ grain/dither 不静止
    this.animTime = 0;
    this._animFrozenFrames = 0;
    this.profiler = new GPUProfiler(renderer, profile);
    this.sceneRT = null;
    this.compositeRT = null;
    this.stats = { calls: 0, triangles: 0, geometries: 0, textures: 0 };

    // ---- orb 后置绘制（DOF 之后、final 之前；接口由 orb 侧提供） ----
    // overlay.render(ctx) 建议直接画进 ctx.targetRT（内部 HDR，已含 DOF 结果），
    // ctx 内提供 { renderer, targetRT, targetTexture, colorTexture, depthTexture,
    //             camera, scene, width, height, dt, frame, post }。
    this.orbOverlay = null;
    this.overlayEnabled = true;

    // ---- 剧情曲线状态（applyStory 是唯一写入口） ----
    this._curves = storyCurves(0, 0, false, {});
    this._storyActive = false;
    this._storyFrozen = false;
    this._freezeTime = 0;
    this._focusSmooth = 1.0;
    // 调试/取证：强制 dither 强度（null = 剧情模式自动 1、旧模式 0）
    this.ditherOverride = null;
    this.storyMode = false;
    this.frozen = false;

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
        uAmbientCeiling: { value: 0.2 },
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
        tDof: { value: null },
        uUseDof: { value: false },
        tBloom: { value: null },
        tScene: { value: null },
        tFog: { value: null },
        tExposure: { value: null },
        tOpticalDepth: { value: null },
        uOrbProjection: { value: new THREE.Vector4() },
        uOrbLens: { value: new THREE.Vector2() },
        uOrbEye: { value: new THREE.Vector2() },
        uOrbTint: { value: new THREE.Color() },
        uOrbGain: { value: 0 },
        uOrbRadius: { value: 0.125 },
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
      },
    });

    this.fade = 0;
    // fadeLock = true 时，fade 由外部驱动（第一幕结束的黑场转场），render 不再自增。
    this.fadeLock = false;
    // 视野椭圆半径（1 = 全开，0.5 = 最窄）。旧构建由 main 按未确认消息数写入；
    // 新构建由 applyStory 的曲线接管（storyMode=true 时以此为准）。
    this.focus = 1.0;
    // 画面量化强度（0 = 关，1 = 4 档）。旧入口 setStoryTime 仍会写它。
    this.binary = 0.0;
    this.storyTime = 0.0;
    this.time = 0;
    this.giAmount = 1.05;
    this.aoAmount = 1.0;
    this.exposureScale = 0.365;
    this.bloomStrength = 0.55;
    // 旧 __TEST.setLook 会写这些；storyMode 关闭时完全按旧语义生效
    this.satScale = 1.02;
    this.grain = 0.022;
    this.vignette = 0.38;

    // ---- 终局后期层（trip 驱动；setFinale 是唯一写入口）----
    // p: 0..1 黑幕冲击/空间拉长强度；black: 0..1 硬黑（1=像素级全黑）。
    // fov 基准在首帧按 camera.fov 捕获；之后每帧用当前 fov 求 uFinaleFovK（dolly zoom 安全）。
    this.finaleP = 0;
    this.finaleBlack = 0;
    this.finaleActive = false;
    this._fovRef = 0;
    this._finaleWarned = false;
    // 场景 pass 的硬件多重采样数（0 = 关；WebGL2 有效）。调试可用 __TEST.post 覆盖后重建。
    this.msaaSamples = 4;

    this._makeTargets(1280, 720);
  }

  // ------------------------------------------------------------------ 画质档

  /**
   * 画质档执行端（裁决在 render/quality.js）。三个档位使用同一套 GI、雾和景深。
   * GI 每像素每帧使用 8 / 6 / 4 条射线，追踪分辨率是内部宽高的一半。
   */
  setQualityTier(tier) {
    const t = tier >= 2 ? 2 : tier <= 0 ? 0 : 1;
    if (this._qualityApplied && this.qualityTier === t) return this;
    this.qualityTier = t;
    this._qualityApplied = true;
    this.resScale = t === 2 ? 1.0 : t === 1 ? 0.86 : 0.72;
    this.giEnabled = true;
    // R5-5：DOF **不得因 tier0 关闭**（用户设备长期 tier0，看手机必须仍有景深）；只降采样数
    this.dofEnabled = true;
    if (this.dof) this.dof.sampleCount = t >= 2 ? 24 : t >= 1 ? 18 : 12;
    this.bloomEnabled = true;
    this.aaEnabled = true;
    this.exposureEnabled = true;
    this.fogEnabled = true;
    this.gi.samples = t >= 2 ? 8 : t >= 1 ? 6 : 4;
    this.gi.intensity = t >= 2 ? 1.35 : 1.15;
    this.fog.steps = t >= 2 ? 104 : t >= 1 ? 80 : 56;
    this.bloomStrength = t === 2 ? 0.55 : t === 1 ? 0.48 : 0.42;
    this._rebuild();
    return this;
  }

  /** 直接改内部分辨率倍率（调试/测试；画质裁决仍归 quality.js）。 */
  setResolutionScale(s) {
    const v = Number.isFinite(s) ? Math.max(0.4, Math.min(1.0, s)) : 1.0;
    if (Math.abs(v - this.resScale) < 1e-4) return this;
    this.resScale = v;
    this._rebuild();
    return this;
  }

  _rebuild() {
    const w = Math.max(2, Math.round(this.baseWidth * this.resScale));
    const h = Math.max(2, Math.round(this.baseHeight * this.resScale));
    if (w === this.width && h === this.height) return;
    this._makeTargets(w, h);
  }

  _makeTargets(w, h) {
    if (this.sceneRT && this.sceneRT.width === w && this.sceneRT.height === h && this.compositeRT) {
      // 尺寸未变：只确保 final 的屏幕分辨率正确
      this.finalMat.uniforms.uResolution.value.set(this.baseWidth, this.baseHeight);
      return;
    }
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
      // Hardware MSAA on the HDR scene pass. Without it every shallow white-on-white edge
      // (door frames, wall trims, slats, prop silhouettes) is only one hard sample wide;
      // once the low internal resolution is upscaled those single samples read as a string
      // of bright dashes. FXAA runs later at the same low resolution and cannot recover
      // sub-pixel coverage, so sample it properly here.
      samples: this.msaaSamples ?? 4,
    });
    this.compositeRT = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearMipmapLinearFilter,
      generateMipmaps: true,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
    if (this.aaRT) this.aaRT.dispose();
    this.aaRT = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearMipmapLinearFilter,
      generateMipmaps: true,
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
    this.finalMat.uniforms.uResolution.value.set(this.baseWidth, this.baseHeight);
  }

  resize(w, h) {
    this.baseWidth = Math.max(2, Math.round(Number(w) || 1280));
    this.baseHeight = Math.max(2, Math.round(Number(h) || 720));
    this._rebuild();
    this.finalMat.uniforms.uResolution.value.set(this.baseWidth, this.baseHeight);
    // 画质档位重放（尺寸变了，各 pass 的 RT 都要按新尺寸重分配）
    if (this._qualityApplied) {
      const t = this.qualityTier;
      this.qualityTier = -1;
      this.setQualityTier(t);
    }
  }

  // ------------------------------------------------------------------ 剧情曲线

  /**
   * 剧情色彩曲线唯一入口（由 director 每帧调用；也可 seek 后一次性调用再冻结）。
   * @param {number} progress 0..1
   * @param {number} unread 未确认消息数
   * @param {boolean} drained t>=120（冻结）
   * @returns {object} 复用曲线对象
   */
  applyStory(progress, unread, drained) {
    const wasActive = this._storyActive;
    this._storyActive = true;
    this.storyMode = true;
    const isDrained = !!drained;
    if (isDrained) {
      if (this._storyFrozen) return this._curves; // 冻结后完全幂等：零写入、零像素变化
      this._storyFrozen = true;
      this.frozen = true;
      this._freezeTime = this.time;
      // 冻结瞬间把平滑量钉到目标，之后不再收敛（保证冻结点后无自动变化）
      storyCurves(progress, unread, true, this._curves);
      this._focusSmooth = this._curves.focus;
      return this._curves;
    }
    if (this._storyFrozen) {
      this._storyFrozen = false;
      this.frozen = false;
    }
    if (!wasActive) this._focusSmooth = Math.min(this._focusSmooth, 1);
    return storyCurves(progress, unread, false, this._curves);
  }

  /**
   * 旧入口（兼容旧构建/旧测试）：只驱动 binary；applyStory 生效后变 no-op。
   * 映射沿用旧观感的"电量 10% 开始、2% 满档"：storyTime = 1 - battery/21。
   */
  setStoryTime(t) {
    const tt = Math.min(1, Math.max(0, finiteOr(Number(t), 0)));
    this.storyTime = tt;
    if (this._storyActive) return this;
    const t0 = 1 - 10 / 21;
    const t1 = 1 - 2 / 21;
    this.binary = tt <= t0 ? 0 : Math.min(1, (tt - t0) / (t1 - t0));
    return this;
  }

  // ------------------------------------------------------------------ DOF 基线（R4-5）

  /**
   * R4-5：app 每帧在 control.postUpdate 之后调用，把手机/看路的对焦基线写进渲染层。
   * @param {number|null} focusMeters control pose.dofFocus（米制；null=按手机平面 0.20m）
   * @param {number} strength01     control pose.dofStrength（0.005 看路 .. 0.021 看手机）
   * DofPass 内部会做平滑与 maxCoc/strength 映射；trip/cameraFX 直接写 post.dof.* 的覆盖仍然生效。
   */
  setDofBaseline(focusMeters, strength01) {
    if (!this.dof) return null;
    const r = this.dof.setBaseline(focusMeters, strength01);
    this.dofBaseline = { focus: r.focus, strength: r.strength, maxCoc: r.maxCoc, phoneK: r.phoneK, at: this.time };
    return this.dofBaseline;
  }

  /**
   * R5-8：手机独立渲染 grade（供 phone-visual 消费，接口已冻结）。
   * 由当前 applyStory 曲线 + env 曝光推导；近黑阶段 darkK→0 让手机融入黑场（不亮边），
   * 暗场景下 exposureMul>1 保证看手机可读性；不改变场景轨的任何 uniform。
   * @returns {{exposureMul:number, satMul:number, darkK:number, nearBlack:number, drained:boolean, progress:number, sceneExposure:number}}
   *   exposureMul：乘到手机渲染亮度（1=不变）
   *   satMul：手机独立饱和度（0=灰、1=原样）
   *   darkK：手机整体压黑系数（1=正常，0=完全融入黑场）
   */
  phoneGrade() {
    const c = this._curves;
    const active = this._storyActive;
    const prog = active ? c.progress : 0;
    const sceneExposure = (env.state ? env.state.exposure : 1) * this.exposureScale *
      (active ? c.exposure : 1);
    const dark = clamp01(1 - sceneExposure / 0.42);
    const nearBlack = active ? smoothStepJs(0.90, 1.0, prog) : 0;
    const drained = !!(active && c.drained);
    const exposureMul = (1 + 0.85 * dark) * (1 + 0.20 * (drained ? 1 : 0)) * (1 - 0.40 * nearBlack);
    const satMul = active ? clamp01(c.sat) : 1;
    const darkK = clamp01(1 - 0.90 * nearBlack - 0.30 * (drained ? smoothStepJs(0.80, 1.0, prog) : 0));
    return {
      exposureMul: +exposureMul.toFixed(4),
      satMul: +satMul.toFixed(4),
      darkK: +darkK.toFixed(4),
      nearBlack: +nearBlack.toFixed(4),
      drained,
      progress: +prog.toFixed(4),
      sceneExposure: +sceneExposure.toFixed(4),
    };
  }

  // ------------------------------------------------------------------ orb overlay

  /** orb 后置绘制钩子（DOF 之后、final 之前）。传 null 关闭。 */
  setOrbOverlay(overlay) {
    this.orbOverlay = overlay || null;
    return this;
  }

  _applyOrbLens(camera) {
    const u = this.finalMat.uniforms, orb = this.orbOverlay;
    u.uOrbGain.value = 0;
    u.tOpticalDepth.value = this.sceneRT.depthTexture;
    if (!orb?.enabled || !this.overlayEnabled || !orb.visible || orb.intensity < 0.025) return;
    if (orb.occluded) orb.stats.occludedFrames++;
    const projection = orb.project(camera);
    if (projection.dist <= camera.near || projection.ndcZ > 1
      || Math.abs(projection.ndcX) > 1.18 || Math.abs(projection.ndcY) > 1.18) {
      orb.stats.skipped++;
      return;
    }
    const sourceX = 0.5 * projection.ndcX, sourceY = 0.5 * projection.ndcY;
    const barrel = 0.166 + 0.082 * this.finaleP * this._fovK;
    const fish = 0.032 + 0.021 * this.finaleP;
    const overscan = (1 + 2 * barrel + 4 * fish) / 0.982;
    let low = 0, high = overscan;
    for (let index = 0; index < 14; index++) {
      const scale = (low + high) / 2;
      const radius = 4 * scale * scale * (sourceX * sourceX + sourceY * sourceY);
      if (scale * (1 + radius * barrel + radius * radius * fish) < overscan) low = scale;
      else high = scale;
    }
    const scale = (low + high) / 2;
    u.uOrbLens.value.set(0.5 + sourceX * scale, 0.5 + sourceY * scale);
    u.uOrbProjection.value.set(0.5 + sourceX, 0.5 + sourceY,
      camera.projectionMatrix.elements[0] * orb.coreWorld / (2 * projection.dist), projection.dist);
    u.uOrbTint.value.copy(orb.coreColor);
    u.uOrbEye.value.set(camera.near, camera.far);
    u.uOrbRadius.value = orb.coreWorld;
    u.uOrbGain.value = orb.intensity;
    orb.stats.draws++;
  }

  // ------------------------------------------------------------------ 终局层

  /**
   * 终局"黑幕冲击相机 + 空间拉长"后期层（trip 每帧驱动；唯一写入口）。
   * @param {object} o
   * @param {number} [o.p=0]     0..1 终局强度：径向变焦拉丝 + 色差/桶形随 p 增强 +
   *                             黑幕从边缘向中心收拢（p=1 时几乎全黑；不需要等 black）
   * @param {number|boolean} [o.black=0] 硬黑：`true`/1 = 整帧像素级 (0,0,0)；
   *                             `false`/0 = 无硬黑（final pass 最后一步 mix，可与 p 独立）
   * 约定：每帧在 post.render 之前调用；trip.reset() 里调 resetFinale()；
   *       fov 用当前 camera.fov 每帧计算投影基准（dolly zoom 安全）。
   */
  setFinale(o) {
    const src = o || {};
    const p = Number.isFinite(src.p) ? src.p : 0;
    // black 兼容布尔（trip/app 转发 {black:true|false}）与 0..1 数值；
    // 硬切帧 black=true 必须映射到 1（像素级全黑），这是 QA 的采样判据。
    const rawBlack = src.black;
    const black = rawBlack === true ? 1 : rawBlack === false ? 0 : (Number.isFinite(rawBlack) ? rawBlack : 0);
    this.finaleP = p < 0 ? 0 : p > 1 ? 1 : p;
    this.finaleBlack = black < 0 ? 0 : black > 1 ? 1 : black;
    this.finaleActive = this.finaleP > 0.001 || this.finaleBlack > 0.001;
    return this;
  }

  /** 清除终局层（无残留：p/black 归零，下一帧 final 与原画面逐像素一致）。 */
  resetFinale() {
    this.finaleP = 0;
    this.finaleBlack = 0;
    this.finaleActive = false;
    return this;
  }

  finaleSnapshot() {
    return {
      active: this.finaleActive,
      p: Math.round(this.finaleP * 1000) / 1000,
      black: Math.round(this.finaleBlack * 1000) / 1000,
      fovK: this._fovK != null ? Math.round(this._fovK * 1000) / 1000 : 1,
      fovRef: this._fovRef || null,
    };
  }

  /**
   * 每帧把终局 uniform 写进 final pass（幂等、零分配）。
   * fovK = tan(refFov/2)/tan(curFov/2)：trip dolly zoom 时镜头真实 fov 变化，
   * 用同一投影基准缩放径向拉丝/畸变，避免"变焦时特效强度跳变/穿帮"。
   */
  _applyFinale(camera) {
    const u = this.finalMat.uniforms;
    if (!(this._fovRef > 0) && camera && Number.isFinite(camera.fov) && camera.fov > 1) {
      this._fovRef = camera.fov;
    }
    const ref = this._fovRef > 0 ? this._fovRef : 58;
    const cur = camera && Number.isFinite(camera.fov) && camera.fov > 1 ? camera.fov : ref;
    const half = Math.PI / 360;
    let fovK = Math.tan(ref * half) / Math.tan(cur * half);
    if (!Number.isFinite(fovK) || fovK <= 0) fovK = 1;
    fovK = Math.max(0.5, Math.min(2.2, fovK));
    this._fovK = fovK;
    u.uFinaleP.value = this.finaleP;
    u.uFinaleBlack.value = this.finaleBlack;
    u.uFinaleFovK.value = fovK;
    return fovK;
  }

  // ------------------------------------------------------------------ 渲染

  prewarmScene(scene, camera) {
    const renderer = this.renderer;
    if (!this.sceneRT || !renderer.compileAsync) return null;
    const target = renderer.getRenderTarget();
    renderer.setRenderTarget(this.sceneRT);
    try {
      return renderer.compileAsync(scene, camera);
    } finally {
      renderer.setRenderTarget(target);
    }
  }

  render(scene, camera, dt, engine) {
    const frozen = this._storyFrozen;
    if (!frozen) {
      this.time += dt;
      this.frameIdx++;
    }
    // R4-6：grain/dither 用独立动画时钟——剧情冻结（drained 4 档量化段）时仍持续推进，
    // 只有 fadeLock（outro 黑幕）或 trip 硬黑段（finaleBlack>=1）才冻结。低电量噪点会一直动到黑场。
    const animBlack = !!this.fadeLock || (Number.isFinite(this.finaleBlack) && this.finaleBlack >= 1);
    if (!animBlack) this.animTime += dt;
    else this._animFrozenFrames++;
    if (!this.fadeLock && !frozen) this.fade = Math.min(1, this.fade + dt * 0.45);
    const r = this.renderer;
    r.info.autoReset = false;
    r.info.reset();
    if (this.finaleBlack >= 1) {
      this._applyFinale(camera);
      const saved = this._clearColor || (this._clearColor = new THREE.Color());
      r.getClearColor(saved);
      const alpha = r.getClearAlpha();
      r.setRenderTarget(null);
      r.setClearColor(0x000000,1);
      r.clear();
      r.setClearColor(saved,alpha);
      this.profiler.poll();
      this.stats.calls = this.stats.triangles = 0;
      return this.fade;
    }
    this.profiler.begin('scene');
    r.setRenderTarget(this.sceneRT);
    r.clear();
    r.render(scene, camera);
    this.profiler.end('scene');
    const st = this.stats;
    st.calls = r.info.render.calls;
    st.triangles = r.info.render.triangles;
    st.geometries = r.info.memory.geometries;
    st.textures = r.info.memory.textures;

    this.profiler.begin('gi');
    if (this.giEnabled) this.gi.render(this.sceneRT, camera, env.state, this.fog.orbLight);
    this.profiler.end('gi');

    this.profiler.begin('fog');
    if (this.fogEnabled) this.fog.render(this.sceneRT, camera, engine || this._engine || null, env.state, dt);
    this.profiler.end('fog');

    // composite (scene + GI + fog) -> compositeRT
    const cu = this.compMat.uniforms;
    cu.tScene.value = this.sceneRT.texture;
    cu.tFog.value = this.fog.texture;
    cu.tGI.value = this.gi.texture;
    cu.uFogEnabled.value = this.fogEnabled ? 1 : 0;
    cu.uGIAmount.value = this.giEnabled ? this.giAmount : 0;
    cu.uAOAmount.value = this.giEnabled ? this.aoAmount : 0;
    cu.uAmbientCeiling.value = Math.max(.026,(engine?.hemi?.intensity ?? .35)*.42);
    this.profiler.begin('comp');
    r.setRenderTarget(this.compositeRT);
    this.quad.material = this.compMat;
    r.render(this.quadScene, this.quadCamera);
    const airborne = this.airborneScene;
    if (airborne?.children.some(mesh => mesh.visible)) {
      for (const mesh of airborne.children) {
        const uniforms = mesh.material.uniforms;
        uniforms.tSceneDepth.value = this.sceneRT.depthTexture;
        if (this.fogEnabled) uniforms.uMedium.value.copy(this.fog.material.uniforms.uMedium.value);
        else uniforms.uMedium.value.set(0,0,0);
      }
      const clear = r.autoClear;
      r.autoClear = false;
      try { r.render(airborne,camera); } finally { r.autoClear = clear; }
    }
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

    // auto exposure from the composite（冻结时 dt=0：曝光不再自动漂移）
    // trip/黑场段（post 由 trip/outro 接管 fade）：再压 0.5 曝光 + 高光软肩，避免坠落帧过曝
    const publicShade = (this._storyFrozen && this.fadeLock) ? 1 : 0;
    const exposureGuard = publicShade ? 0.5 : 1;
  // R5-3：低电/夜间段非窗户区域略微提亮（建筑轮廓可辨），但不回到白天——只抬曝光与暗部 lift
  const progNow = this._storyActive ? this._curves.progress : 0;
  const lowPowerK = this._storyActive ? smoothStepJs(0.70, 0.92, progNow) : 0;
  const drainedK = this._storyActive && this._curves.drained ? 1 : 0;
  const envLiftK = Math.min(1, Math.max(0, 0.55 * lowPowerK + 0.45 * drainedK));
  this._envLiftK = envLiftK;
  const paletteExposure = (env.state ? env.state.exposure : 1) * this.exposureScale *
    (this._storyActive ? this._curves.exposure : 1) * exposureGuard * (1 + 0.16 * envLiftK);
    let exposureTex = null;
    this.profiler.begin('expo');
    if (this.exposureEnabled) {
      this.exposure.render(baseTex, frozen ? 0 : dt);
      exposureTex = this.exposure.texture;
    }
    this.profiler.end('expo');

    // depth of field (+ camera motion smear)
    let colorTex = baseTex;
    let blurTex = null;
    this.profiler.begin('dof');
    if (this.dofEnabled || (this.dof && this.dof.baselinePhone > 0.4)) {
      const result = this.dof.render(baseTex, this.sceneRT.depthTexture, camera, dt, this.finaleP);
      if (result && result !== baseTex) blurTex = result;
    }
    this.profiler.end('dof');

    // bloom from the composite (keeps the glow crisp)
    this.profiler.begin('bloom');
    if (this.bloomEnabled) {
      const bloomScale = (this._storyActive ? this._curves.bloom : 1) * (env.state ? env.state.bloom : 1);
      // R4-11：镜头泛光更强（高光滚降靠 bloom 的 soft-knee）；看手机近焦时收敛，防高光糊成一片/过曝
      const phoneK = this.dof ? this.dof.baselinePhone : 0;
      this.bloom.setStrength(this.bloomStrength * bloomScale * (1 - 0.30 * phoneK));
      this.bloom.render(baseTex, paletteExposure + 1e-4);
    }
    this.profiler.end('bloom');

    r.setRenderTarget(null);
    const u = this.finalMat.uniforms;
    u.tComposite.value = colorTex;
    u.tDof.value = blurTex;
    u.uUseDof.value = colorTex === baseTex && !!blurTex;
    u.tBloom.value = this.bloomEnabled ? this.bloom.texture : null;
    u.tScene.value = this.sceneRT.texture;
    u.tFog.value = this.fog.texture;
    u.tExposure.value = exposureTex;
    // 量化 dither：剧情模式默认开（消除 4 档硬色带），旧构建默认关（保持旧观感逐像素不变）
    u.uDither.value = this.ditherOverride != null ? this.ditherOverride : (this._storyActive ? 1 : 0);
    u.uPublicShade.value = publicShade;
    if (this._storyActive) {
      const c = this._curves;
      if (!frozen) {
        // 旧 main 的 2.2/s 指数平滑（焦点椭圆不瞬跳）
        this._focusSmooth += (c.focus - this._focusSmooth) * (1 - Math.exp(-2.2 * dt));
      } else {
        this._focusSmooth = c.focus;
      }
      u.uTime.value = this.animTime;
      u.uSat.value = c.sat;
      u.uGrain.value = c.grain;
      u.uVignette.value = c.vignette;
      u.uFocus.value = this._focusSmooth;
      u.uBinary.value = c.binary;
      u.uCoolAmt.value = c.cool;
      u.uWarmAmt.value = c.warm;
      u.uCA.value = c.ca;
      u.uSCurve.value = c.sCurve;
      u.uTint.value.setRGB(c.tintR, c.tintG, c.tintB);
      const greyLift = 0.006 - 0.002 * c.progress + 0.015 * (this._envLiftK || 0);
      u.uLift.value.set(greyLift, greyLift, greyLift);
    } else {
      u.uTime.value = this.animTime;
      u.uSat.value = this.satScale ?? 1.02;
      u.uGrain.value = this.grain ?? 0.022;
      u.uVignette.value = this.vignette ?? 0.38;
      u.uFocus.value = this.focus ?? 1.0;
      u.uBinary.value = this.binary ?? 0.0;
      u.uCoolAmt.value = 0.42;
      u.uWarmAmt.value = 0.34;
      u.uCA.value = 1.0;
      u.uSCurve.value = 0.58;
      u.uTint.value.setRGB(1, 1, 0.988);
      u.uLift.value.set(0.006, 0.005, 0.008);
    }
    u.uExposure.value = paletteExposure;
    u.uFade.value = this.fade * this.fade * (3 - 2 * this.fade);
    // 终局层 uniform（trip 每帧驱动；p/black=0 时与原画面逐像素等价）
    this._applyFinale(camera);
    this._applyOrbLens(camera);
    this.quad.material = this.finalMat;
    this.profiler.begin('final');
    r.render(this.quadScene, this.quadCamera);
    this.profiler.end('final');
    this.profiler.poll();
    return this.fade;
  }

  dispose() {
    this.sceneRT?.dispose();
    this.compositeRT?.dispose();
    this.aaRT?.dispose();
    this.fog?.dispose?.();
    this.gi?.dispose?.();
    this.bloom?.dispose?.();
    this.exposure?.dispose?.();
    this.dof?.dispose?.();
    this.profiler?.dispose?.();
  }
}
