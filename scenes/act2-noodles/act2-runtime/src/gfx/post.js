// 后期管线（第二幕专用，但不依赖任何 addon）。
//
//   点云场景 → HalfFloat 离屏 RT（带深度纹理）
//            → 亮部提取（soft-knee，不是硬截断）
//            → 1/2 分辨率两级高斯 + 1/4 分辨率宽晕
//            → 合成回画布
//
// 为什么不用 EffectComposer：vendor 只有 three 内核，没有 addons；而且这里
// 只需要 4 个全屏 pass，自己写更可控、尺寸/降级都在自己手里。
//
// 视觉约束（设计 §5.6：像素粒子质感，bloom 克制）：
//   - 底图仍然是不透明的硬方块，bloom 只加在亮部外围；
//   - 亮部按 luma 做 soft-knee，阈值 0.72 起（实测街景最亮 0.80，地砖 ~0.45），
//     所以不会把浅灰地砖一起糊亮；
//   - 强度默认 0.35，可 URL 调；`?post=0` 是严格 A/B 用的直出路径。
//
// 给后面的 outline（B）和蒸汽 v2 留的接口：
//   - this.sceneRT 带 depthTexture，合成 pass 已预置 uOutline 插槽；
//   - 后续只需在 composite 前把 mask/outline 纹理填进 uniform 即可。
import * as THREE from 'three';

const QUAD_VERT = /* glsl */`
precision highp float;
in vec3 position;
in vec2 uv;
out vec2 vUv;
void main(){
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// 亮部提取：luma 过阈值后按 smoothstep 权重保留原色。
// 不减去阈值（会改变招牌色相），只做权重。
const BRIGHT_FRAG = /* glsl */`
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tSrc;
uniform float uThreshold;
uniform float uKnee;
void main(){
  vec3 c = texture(tSrc, vUv).rgb;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float w = smoothstep(uThreshold, uThreshold + max(uKnee, 1e-4), l);
  o = vec4(c * w, 1.0);
}`;

// 可分离高斯：5 tap，权重和 = 1，偏移 0 / ±1.3846 / ±3.2308 texel。
const BLUR_FRAG = /* glsl */`
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tSrc;
uniform vec2 uDir;
void main(){
  vec3 c  = texture(tSrc, vUv).rgb * 0.227027;
  c += (texture(tSrc, vUv + uDir * 1.384615).rgb
      + texture(tSrc, vUv - uDir * 1.384615).rgb) * 0.316216;
  c += (texture(tSrc, vUv + uDir * 3.230769).rgb
      + texture(tSrc, vUv - uDir * 3.230769).rgb) * 0.070270;
  o = vec4(c, 1.0);
}`;

// 合成：底图 + 近晕 + 宽晕 → 高光 shoulder → 胶片式 S 曲线。//
// 两条曲线是"亮度恒定"这条需求的最后一段（设计 §5.4 / 用户口述"调暗但别破坏亮部"）：
//   1) shoulder：只压 > uRolloffKnee 的超白（含 bloom 加出来的 >1），knee 以下一点不动；
//      x/(1+x) 型指数肩，把被 1.0 硬切白的灯箱拉开一点层次。
//   2) S 曲线：y = x - k·x·(1-x)²  —— 1.0 精确映射到 1.0、0.85 以上几乎不动，
//      压的是阴影与中间调（地面、暗墙），所以"调暗"不会把招牌/灯泡的亮吃掉。
//      逐通道应用，暗部饱和度略增，正好符合夜市暖光。
const COMPOSITE_FRAG = /* glsl */`
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform sampler2D tWide;
uniform sampler2D tMask;      // B：可交互物剪影（白 = 物件覆盖）
uniform vec2 uMaskTexel;      // 1/mask 尺寸（物理像素）
uniform float uOutline;       // 0 = 关；1 = 白 outline 开
uniform float uFlash;         // 相机快门白闪（0..1）
uniform vec4 uPhoneRect;      // 手机屏幕矩形（uv 空间 x,y,w,h）
uniform vec2 uDofTexel;       // 1/画面尺寸（物理像素）
uniform float uDof;           // 0..1：相机页背景失焦强度（屏幕矩形内保持清晰）
uniform float uDark;          // 0..1：压黑（白场前一段）
uniform float uEntryBlack;    // 入场：黑场 0..1
uniform float uEntryBlur;     // 入场：模糊 0..1（大半径）
uniform float uEntryChrom;    // 入场：色散 0..1
uniform float uEntryRot;      // 入场：残余眩晕的轻微旋转（弧度）
uniform float uEntryVig;      // 入场：暗角强度
uniform float uTime;
uniform float uBloom;
uniform float uWide;
uniform float uRolloff;
uniform float uRolloffKnee;
uniform float uCurve;
uniform float uDither;      // Bayer 4×4 抖动强度（1 ≈ 1/255，治暗部 banding）
uniform float uFiber;       // 纸纤维噪声强度（0 = 关）
uniform float uWarmShift;   // 暗部暖色抬升（0 = 关）
uniform float uWarmth;      // L1 暖光：色温推暖 + 暗部去蓝（0 = 原观感，1 = 最暖）
uniform float uLift;        // L1 暖光：暗部抬升（0 = 不抬，1 = 最强）
void main(){
  vec3 c = texture(tScene, vUv).rgb;
  vec3 b = texture(tBloom, vUv).rgb;
  vec3 w = texture(tWide, vUv).rgb;
  c += (b + w * uWide) * uBloom;

  // 相机页：手机屏幕矩形外做 5-tap 背景失焦（屏幕内保持清晰，取景/UI 都是锐的）
  if (uDof > 0.01) {
    vec2 px = uDofTexel * (1.0 + 3.9 * uDof);
    vec3 blur = c
      + texture(tScene, vUv + vec2(px.x, 0.0)).rgb
      + texture(tScene, vUv - vec2(px.x, 0.0)).rgb
      + texture(tScene, vUv + vec2(0.0, px.y)).rgb
      + texture(tScene, vUv - vec2(0.0, px.y)).rgb;
    blur /= 5.0;
    vec2 p = (vUv - uPhoneRect.xy) / max(uPhoneRect.zw, vec2(1e-5));
    float inside = step(0.0, p.x) * step(p.x, 1.0) * step(0.0, p.y) * step(p.y, 1.0);
    c = mix(blur, c, inside);
  }
  // 白场前的压黑
  c *= (1.0 - clamp(uDark, 0.0, 1.0));

  // 入场（§5.1 / U21）：从眩晕里恢复 —— 暗+最强模糊色散+轻微晃动 → 收拢 → 亮起
  if (uEntryBlur > 0.001 || uEntryChrom > 0.001 || abs(uEntryRot) > 0.0001) {
    vec2 cc = vUv - 0.5;
    float cs = cos(uEntryRot), sn = sin(uEntryRot);
    vec2 ruv = 0.5 + mat2(cs, -sn, sn, cs) * cc;
    vec2 px = uDofTexel * (1.0 + uEntryBlur * 42.0);
    vec3 c0 = texture(tScene, ruv).rgb;
    vec3 cA = (texture(tScene, ruv + vec2(px.x, 0.0)).rgb
             + texture(tScene, ruv - vec2(px.x, 0.0)).rgb
             + texture(tScene, ruv + vec2(0.0, px.y)).rgb
             + texture(tScene, ruv - vec2(0.0, px.y)).rgb) * 0.25;
    vec3 bl = mix(c0, cA, clamp(uEntryBlur, 0.0, 1.0));
    vec2 dir = normalize(cc + vec2(1e-6));
    vec2 off = dir * px * (0.4 + uEntryChrom);
    vec3 ch;
    ch.r = texture(tScene, ruv + off).r;
    ch.g = c0.g;
    ch.b = texture(tScene, ruv - off).b;
    // 色散只加在高频边缘（轮廓彩边），不铺满整屏
    float edgeW = clamp(length(cA - c0) * 8.0, 0.0, 1.0);
    c = mix(bl, ch, clamp(uEntryChrom, 0.0, 1.0) * edgeW);
    // 眩晕时暗角更重（边缘压暗）
    c *= 1.0 - 0.5 * uEntryVig * smoothstep(0.2, 0.75, length(cc));
  }
  c *= (1.0 - clamp(uEntryBlack, 0.0, 1.0));

  // 1) 高光：filmic shoulder（峰值压到 ~0.965，>0.9 仍保留层次与色相）
  //    → 过曝灯箱不再是"纯白纸"，而是"发光但不过曝"的白暖光源。
  if (uRolloff > 0.5) {
    float knee = 0.78;
    float peak = 0.965;
    float m = max(max(c.r, c.g), c.b);
    if (m > knee) {
      float mapped = knee + (peak - knee) * (1.0 - exp(-(m - knee) / (peak - knee)));
      c *= mapped / m;
    }
    //    过曝区专项：① 边缘 3–5 px 柔化 ② 暖白偏移+轻微降饱和 ③ 低频亮度扰动（台阶）
    //    注意：hot 掩膜用**模糊后的亮度**，这样边界两侧一起过渡（只模糊亮侧会留硬边）
    vec2 px = uDofTexel * 2.4;
    vec3 s0 = texture(tScene, vUv).rgb;
    vec3 sA = (texture(tScene, vUv + vec2(px.x, 0.0)).rgb
             + texture(tScene, vUv - vec2(px.x, 0.0)).rgb
             + texture(tScene, vUv + vec2(0.0, px.y)).rgb
             + texture(tScene, vUv - vec2(0.0, px.y)).rgb) * 0.25;
    vec3 cBlur = sA + (c - s0);              // 只柔化边缘，能量保持一致
    float lb = dot(cBlur, vec3(0.2126, 0.7152, 0.0722));
    float hot = smoothstep(0.66, 0.93, lb);
    if (hot > 0.01) {
      c = mix(c, cBlur, hot * 0.68);
      // 暖白（发光体不该是纯白）+ 轻微降饱和
      float mm = max(max(c.r, c.g), c.b);
      vec3 warm = vec3(mm) * vec3(1.03, 1.0, 0.95);
      c = mix(c, mix(c, warm, 0.55), hot);
      // 2026-11-16 删除：这里原来是 floor(vUv*vec2(44,25)) 的屏幕固定格噪声
      // （1280 宽下每格 29 px，±2.5% 亮度）。它只在 hot（过曝白）区域生效，于是
      // 在白色店面上显成一片灰色马赛克，且因为用 vUv 而钉死在屏幕上、随视角跟着走。
      // 高光只保留上面的边缘柔化 + 暖白偏移，不再做格状亮度扰动。
    }
  }

  // 2) 胶片式 S 曲线：两端 0/1 不动，只压中间调与暗部
  c = max(c - uCurve * c * (1.0 - c) * (1.0 - c), 0.0);

  // 2.5) 暖光（L1）：暗部抬升 + 色温推暖 + 暗部去蓝。
  //      这是"整体暖光 + 吃面渐变"的唯一调色入口，由 channels.warmth / channels.lift 驱动；
  //      两个都为 0 时整段不执行 → 完全回到原观感（可 ?warmth=0&lift=0 回退）。
  //      顺序放在 S 曲线之后：曲线先把暗部压下去，lift 再把它抬回"暖灰"，
  //      而不是用降低对比的方式整体发灰。
  if (uLift > 0.001 || uWarmth > 0.001) {
    float lw = dot(c, vec3(0.2126, 0.7152, 0.0722));

    // ① 暗部抬升：只抬 l<0.35 的部分，抬的是"暖灰"（0.085,0.058,0.032），不是灰白。
    //    目的：地面 p50 从 0.06 抬到 0.12–0.15，但不让纯黑浮成雾。
    //    uLift=1 时暗部最多 +0.085；默认 0.22 → +0.019，吃面中 0.38 → +0.032。
    c += vec3(0.085, 0.058, 0.032) * (1.0 - smoothstep(0.0, 0.35, lw)) * uLift;

    // ② 色温：暗部与中间调推暖；高光只保留 38% 的暖化 ——
    //    完全不暖高光的话，灯箱/柜台会保持纯白，和暖地面割裂；全暖又会让灯箱发黄发假。
    float warmW = uWarmth * mix(1.0, 0.38, smoothstep(0.72, 0.98, lw));
    c *= mix(vec3(1.0), vec3(1.10, 1.0, 0.84), warmW);
    c.b *= mix(1.0, 0.86, warmW * (1.0 - smoothstep(0.05, 0.32, lw)));

    // ③ 高光柔化：把过曝的灯箱/柜台白从 1.0 压到 ~0.88。
    //    治愈感的敌人是"刺眼的白"——白块把老板的轮廓吃掉，也让画面读起来紧。
    c *= mix(1.0, 0.92, uWarmth * smoothstep(0.72, 1.0, lw));
  }

  // 3) 可交互物白 outline：mask 外扩 − mask = 1px 轮廓，叠微弱 sin 闪烁
  if (uOutline > 0.5) {
    float m = texture(tMask, vUv).r;
    float e = max(
      max(texture(tMask, vUv + vec2(uMaskTexel.x, 0.0)).r,
          texture(tMask, vUv - vec2(uMaskTexel.x, 0.0)).r),
      max(texture(tMask, vUv + vec2(0.0, uMaskTexel.y)).r,
          texture(tMask, vUv - vec2(0.0, uMaskTexel.y)).r));
    float flick = 0.82 + 0.18 * sin(uTime * 2.7 + 0.6);
    float ol = clamp(e - m, 0.0, 1.0) * flick;
    c = mix(c, vec3(0.95, 0.92, 0.86), clamp(ol, 0.0, 1.0) * 0.55);
  }

  // 4) 相机快门白闪（在曲线与 outline 之后，保证是"闪白"而不是被压暗）
  c = mix(c, vec3(1.0), clamp(uFlash, 0.0, 1.0));

  // 5) 纸感三件（全部默认 0，只有 URL 打开才生效；A/B 用 ?dither/?fiber/?warmShift）
  //    抖动：白噪声，不用 Bayer 4×4 —— 我们的点云在暗部是大片低亮度，
  //    4×4 有序图案会显成规则网格（实测 ?dither=1 地面出现方格）。
  //    只在中暗部加：纯黑与亮部不动，banding 只发生在"平滑渐变的中间调"。
  if (uDither > 0.001) {
    float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    float lum0 = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float amp = smoothstep(0.004, 0.03, lum0) * (1.0 - smoothstep(0.45, 0.85, lum0));
    c += (n - 0.5) * uDither * amp / 255.0;
  }
  //    纸纤维：固定 uv 网格的高频噪声，只轻微动亮度，不引入颜色
  if (uFiber > 0.001) {
    float fiber = fract(sin(dot(floor(vUv * vec2(320.0, 210.0)), vec2(12.9898, 78.233))) * 43758.5453);
    c *= 1.0 + (fiber - 0.5) * 0.06 * uFiber;
  }
  //    暖色抬升：只推暗部（按亮度加权），亮部不动 —— 空的黑不是死黑
  if (uWarmShift > 0.001) {
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    vec3 warm = c * vec3(1.055, 1.0, 0.93) + vec3(0.012, 0.009, 0.005) * (1.0 - lum);
    c = mix(c, warm, uWarmShift);
  }

  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

// 蒸汽合成：steamRT 里是 pre-multiplied alpha，直接 over 到场景 RT 上。
// 这一步必须在 bloom 之前，蒸汽才能参与辉光（参与光照合成的一部分）。
const STEAM_MERGE_FRAG = /* glsl */`
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tSteam;
void main(){ o = texture(tSteam, vUv); }`;

function makeQuadMaterial(frag, uniforms) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: QUAD_VERT,
    fragmentShader: frag,
    uniforms,
    depthTest: false, depthWrite: false, transparent: false,
    blending: THREE.NoBlending,
  });
}

export class PostFX {
  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {{strength?:number, threshold?:number, knee?:number, radius?:number, wide?:number}} params
   */
  constructor(renderer, params = {}) {
    this.renderer = renderer;
    this.enabled = true;
    this.params = {
      strength: 0.25,    // bloom 总强度（默认克制档）
      threshold: 0.88,   // 亮部阈值（luma，显示空间；街景招牌最亮 1.0、地砖 ~0.5）
      knee: 0.16,        // soft-knee 宽度
      radius: 1.2,       // 半分辨率模糊半径（texel 倍数）
      wide: 0.25,        // 宽晕权重
      wideRadius: 2.2,   // 1/4 分辨率模糊半径
      rolloff: 1,        // 高光柔滚降（>1.0 不硬切）
      rolloffKnee: 0.9,  // 滚降起点（显示空间）
      curve: 0.30,       // 胶片 S 曲线（2026-11-17：0.45→0.18→0.30。0.45 把暗部压掉 30%；0.18 又太亮，吃面提亮没有落差）
      dither: 1,         // 抖动（默认开：±1/255，视觉不可见，但暗部平台从 78% 降到 38%）
      fiber: 0,          // 纸纤维（0 = 关；0.5 左右可辨）
      warmShift: 0,      // 暗部暖色抬升（0 = 关；0.3–0.5 可辨）
      warmth: 0,         // L1 暖光（0 = 原观感；运行时由 channels.warmth 覆盖）
      lift: 0,           // L1 暗部抬升（运行时由 channels.lift 覆盖）
      ...params,
    };

    // HalfFloat 需要 EXT_color_buffer_float；没有就退回 8 bit（观感略钝，但不崩）。
    this.useHalf = renderer.extensions.has('EXT_color_buffer_float');
    this.steamDepth = true;          // 蒸汽软粒子是否用场景深度（?steamDepth=0 关掉做对比）
    const type = this.useHalf ? THREE.HalfFloatType : THREE.UnsignedByteType;

    this.w = 0; this.h = 0;

    // 场景 RT：带深度纹理，给 outline / 软粒子用
    this.sceneRT = this._makeRT(1, 1, type, true);
    this.sceneRT.depthTexture = new THREE.DepthTexture(1, 1);
    this.sceneRT.depthTexture.format = THREE.DepthFormat;
    this.sceneRT.depthTexture.type = THREE.UnsignedIntType;

    // 模糊用的 RT（无深度）
    this.halfA = this._makeRT(1, 1, type, false);
    this.halfB = this._makeRT(1, 1, type, false);
    this.quarterA = this._makeRT(1, 1, type, false);
    this.quarterB = this._makeRT(1, 1, type, false);

    // 蒸汽 RT（pre-multiplied alpha，无深度；遮挡/软边在蒸汽 shader 里用场景深度算）
    this.steamRT = this._makeRT(1, 1, type, false);

    // 全屏三角形：position 必须给 3 分量（three 的 computeBoundingSphere 会读 z，
    // 给 2 分量会得到 NaN 半径并刷警告），实际只用 xy。
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      -1, -1, 0, 3, -1, 0, -1, 3, 0,
    ]), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([
      0, 0, 2, 0, 0, 2,
    ]), 2));
    this.quad = new THREE.Mesh(g, null);
    this.quad.frustumCulled = false;
    this.quadScene = new THREE.Scene();
    this.quadScene.add(this.quad);
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadCam.position.z = 1;

    this.matBright = makeQuadMaterial(BRIGHT_FRAG, {
      tSrc: { value: null }, uThreshold: { value: 0.88 }, uKnee: { value: 0.16 },
    });
    this.matBlur = makeQuadMaterial(BLUR_FRAG, {
      tSrc: { value: null }, uDir: { value: new THREE.Vector2(1 / 512, 0) },
    });
    this.matComposite = makeQuadMaterial(COMPOSITE_FRAG, {
      tScene: { value: null }, tBloom: { value: null }, tWide: { value: null },
      tMask: { value: null },
      uMaskTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
      uOutline: { value: 0 }, uFlash: { value: 0 }, uTime: { value: 0 },
      uPhoneRect: { value: new THREE.Vector4(0, 0, 1, 1) },
      uDofTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
      uDof: { value: 0 }, uDark: { value: 0 },
      uEntryBlack: { value: 0 }, uEntryBlur: { value: 0 }, uEntryChrom: { value: 0 },
      uEntryRot: { value: 0 }, uEntryVig: { value: 0 },
      uBloom: { value: 0.25 }, uWide: { value: 0.25 },
      uRolloff: { value: 1 }, uRolloffKnee: { value: 0.9 }, uCurve: { value: 0.45 },
      uDither: { value: 1 }, uFiber: { value: 0 }, uWarmShift: { value: 0 },
      uWarmth: { value: 0 }, uLift: { value: 0 },
    });
    // 没有 outline 时也绑一张 1x1 黑图，避免采样未绑定的 sampler2D
    this.emptyMask = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
    this.emptyMask.needsUpdate = true;
    this._outline = null;
    this._time = 0;
    // 蒸汽合成 pass：pre-multiplied over（src=1, dst=1-srcAlpha）
    this.matSteamMerge = makeQuadMaterial(STEAM_MERGE_FRAG, { tSteam: { value: null } });
    this.matSteamMerge.transparent = true;
    this.matSteamMerge.blending = THREE.CustomBlending;
    this.matSteamMerge.blendEquation = THREE.AddEquation;
    this.matSteamMerge.blendSrc = THREE.OneFactor;
    this.matSteamMerge.blendDst = THREE.OneMinusSrcAlphaFactor;
    this.matSteamMerge.blendEquationAlpha = THREE.AddEquation;
    this.matSteamMerge.blendSrcAlpha = THREE.OneFactor;
    this.matSteamMerge.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    this.matSteamMerge.depthTest = false;
    this.matSteamMerge.depthWrite = false;
  }

  _makeRT(w, h, type, depth) {
    return new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
      type,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: depth,
      stencilBuffer: false,
      generateMipmaps: false,
    });
  }

  /** URL / 调试改参，可在运行时改；undefined 表示"保持默认" */
  configure(opts = {}) {
    for (const [k, v] of Object.entries(opts)) {
      if (v !== undefined) this.params[k] = v;
    }
    const u = this.matComposite.uniforms;
    u.uBloom.value = this.params.strength;
    u.uWide.value = this.params.wide;
    u.uRolloff.value = this.params.rolloff;
    u.uRolloffKnee.value = this.params.rolloffKnee;
    u.uCurve.value = this.params.curve;
    u.uDither.value = this.params.dither;
    u.uFiber.value = this.params.fiber;
    u.uWarmShift.value = this.params.warmShift;
    u.uWarmth.value = this.params.warmth;
    u.uLift.value = this.params.lift;
    this.matBright.uniforms.uThreshold.value = this.params.threshold;
    this.matBright.uniforms.uKnee.value = this.params.knee;
    return this;
  }

  /** 每帧由 stage.frame 调用：暖光通道（整体暖光 / 吃面渐变 / 结尾推镜）。
   *  NaN 防御：任何一个通道传成 NaN 都会让 uniform 变 NaN → 整屏黑，
   *  这里的 Number.isFinite 兜底比"排查黑屏"便宜得多。 */
  setWarmth(w = 0, lift = 0) {
    const u = this.matComposite.uniforms;
    u.uWarmth.value = Number.isFinite(w) ? w : 0;
    u.uLift.value = Number.isFinite(lift) ? lift : 0;
  }

  get strength() { return this.params.strength; }
  set strength(v) { this.configure({ strength: v }); }
  get rolloff() { return this.params.rolloff > 0.5; }

  setSize(w, h) {
    w = Math.max(2, Math.floor(w)); h = Math.max(2, Math.floor(h));
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1);
    const qw = Math.max(1, w >> 2), qh = Math.max(1, h >> 2);

    this.sceneRT.setSize(w, h);
    // 显式同步深度纹理尺寸（setSize 在部分 three 版本里不改 image 尺寸）
    const dt = this.sceneRT.depthTexture;
    if (dt && dt.image) { dt.image.width = w; dt.image.height = h; dt.needsUpdate = true; }

    this.halfA.setSize(hw, hh);
    this.halfB.setSize(hw, hh);
    this.quarterA.setSize(qw, qh);
    this.quarterB.setSize(qw, qh);
    this.steamRT.setSize(w, h);
  }

  /** 全屏 pass：把 mat 画到 target（null = 画布） */
  _pass(mat, target) {
    const r = this.renderer;
    this.quad.material = mat;
    r.setRenderTarget(target);
    r.render(this.quadScene, this.quadCam);
  }

  _blur(srcTex, dst, dirX, dirY, radius) {
    const u = this.matBlur.uniforms;
    u.tSrc.value = srcTex;
    u.uDir.value.set(dirX * radius, dirY * radius);
    this._pass(this.matBlur, dst);
  }

  _copy(srcTex, dst) {
    // uDir=0 → 5 次采样同一点，等价复制（同时利用线性过滤做降采样）
    this._blur(srcTex, dst, 0, 0, 0);
  }

  /** 蒸汽 pass：独立 RT 里画（软边/遮挡用场景深度算），再 pre-multiplied over 回 sceneRT */
  _renderSteam(steamScene, camera) {
    const r = this.renderer;
    steamScene.traverse((o) => {
      const u = o.material && o.material.uniforms;
      if (u && u.uDepth) {
        u.uDepth.value = this.sceneRT.depthTexture;
        u.uScene.value = this.sceneRT.texture;
        u.uUseDepth.value = this.steamDepth ? 1 : 0;
      }
    });
    const prevClear = r.getClearColor(new THREE.Color());
    const prevAlpha = r.getClearAlpha();
    r.setClearColor(0x000000, 0);
    r.setRenderTarget(this.steamRT);
    r.render(steamScene, camera);

    // 合回场景：不要清掉 sceneRT 的底图
    const ac = r.autoClear;
    r.autoClear = false;
    this.matSteamMerge.uniforms.tSteam.value = this.steamRT.texture;
    this._pass(this.matSteamMerge, this.sceneRT);
    r.autoClear = ac;
    r.setClearColor(prevClear, prevAlpha);
    r.setRenderTarget(null);
  }

  /**
   * 主入口：Stage.frame 每帧调用
   * @param opts {{time?:number, outline?:{texture, texelX, texelY}|null}}
   */
  render(scene, camera, steamScene = null, opts = {}) {
    const r = this.renderer;
    this._outline = opts.outline || null;
    this._time = opts.time ?? 0;
    this._cameraFx = opts.cameraFx || null;

    // 1. 场景 → 离屏（深度写入 sceneRT.depthTexture）
    r.setRenderTarget(this.sceneRT);
    r.render(scene, camera);

    // 2. 蒸汽 → steamRT → 合回 sceneRT（先于 bloom，所以汽会参与辉光）
    if (steamScene && steamScene.children.length) this._renderSteam(steamScene, camera);

    const p = this.params;
    if (p.strength <= 0) { this._composite(); return; }

    const hw = this.halfA.width, hh = this.halfA.height;
    const qw = this.quarterA.width, qh = this.quarterA.height;
    // 半径按 900p 归一化：DPR 1 / 1.5 / 4K 下 bloom 的视觉半径保持一样大，
    // 否则高分屏上光晕会缩成一条边（texel 是物理像素）。
    const k = this.h / 900;

    // 2. 亮部 → 1/2
    this.matBright.uniforms.tSrc.value = this.sceneRT.texture;
    this._pass(this.matBright, this.halfA);

    // 3. 1/2 两级高斯：halfA → halfB → halfA
    this._blur(this.halfA.texture, this.halfB, 1 / hw, 0, p.radius * k);
    this._blur(this.halfB.texture, this.halfA, 0, 1 / hh, p.radius * k);

    // 4. 1/4 宽晕：halfA → quarterA（降采样）→ quarterB → quarterA
    this._copy(this.halfA.texture, this.quarterA);
    this._blur(this.quarterA.texture, this.quarterB, 1 / qw, 0, p.wideRadius * k);
    this._blur(this.quarterB.texture, this.quarterA, 0, 1 / qh, p.wideRadius * k);

    // 5. 合成
    this._composite();
  }

  _composite() {
    const u = this.matComposite.uniforms;
    u.tScene.value = this.sceneRT.texture;
    u.tBloom.value = this.halfA.texture;
    u.tWide.value = this.quarterA.texture;
    const fx = this._cameraFx || {};
    u.uBloom.value = this.params.strength * (fx.bloomMul || 1);
    u.uWide.value = this.params.wide;
    // B：白 outline（没有矩形时就绑 1x1 黑图，uOutline=0 时被 shader 跳过）
    const o = this._outline;
    u.tMask.value = o ? o.texture : this.emptyMask;
    u.uMaskTexel.value.set(o ? o.texelX : 1 / 1280, o ? o.texelY : 1 / 720);
    u.uOutline.value = o ? 1 : 0;
    u.uTime.value = this._time;
    u.uFlash.value = this._flash || 0;
    u.uDof.value = fx.dof || 0;
    const en = this._entry || {};
    u.uEntryBlack.value = en.black || 0;
    u.uEntryBlur.value = en.blur || 0;
    u.uEntryChrom.value = en.chrom || 0;
    u.uEntryRot.value = en.rot || 0;
    u.uEntryVig.value = en.vig || 0;
    u.uDark.value = fx.dark || 0;
    if (fx.phoneRect) u.uPhoneRect.value.copy(fx.phoneRect);
    u.uDofTexel.value.set(1 / this.w, 1 / this.h);
    this._pass(this.matComposite, null);
  }

  /** 入场参数（黑场/模糊/色散）；由 main 入场状态机每帧写入 */
  setEntry(black, blur, chrom, rot, vig) { this._entry = { black, blur, chrom, rot, vig }; }

  /** 相机快门白闪（0..1）；由 Stage.frame 每帧写入 */
  setFlash(v) { this._flash = v; }

  dispose() {
    for (const rt of [this.sceneRT, this.steamRT, this.halfA, this.halfB, this.quarterA, this.quarterB]) rt.dispose();
    this.emptyMask.dispose();
    this.quad.geometry.dispose();
    for (const m of [this.matBright, this.matBlur, this.matComposite, this.matSteamMerge]) m.dispose();
  }
}
