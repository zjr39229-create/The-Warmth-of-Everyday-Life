// 光球后置绘制（post 的 orb overlay pass）—— 解决"光球被 DOF 糊成一团"。
//
// 位置：post 管线 **DOF 之后、final 之前**（由 render-visual 在 post.js 里留了钩子）：
//   scene → GI → fog → composite → FXAA → autoExposure → DOF → **[orbOverlay]** → bloom → final
//   · 画进 post 提供的 HDR targetRT（该 RT 已是 DOF 后的画面拷贝）；
//   · 之后的 final pass 会统一做曝光/ACES/冷暖 grade/去饱和/量化/暗角/颗粒/sRGB/黑场，
//     所以本 overlay **不需要**自己补黑场/暗角（旧方案"搬到 post 之后"的代价被消除了）。
//
// 职责：
//   ① 按光球世界坐标 → 屏幕坐标画"清晰核心 + 柔和辉光 + 很淡的暗色轮廓"；
//   ② 用 `ctx.depthTexture`（sceneRT 的深度）做**逐像素遮挡**：被墙挡住 → **完全不可见**（occlude=0）。
//      2026-11-17 第二轮用户反馈："光球在墙后也能看见"是 bug；旧 recon 05 §5.2 的"隔墙留一点光"
//      风格资产作废。另外 Orb 侧还有 `segmentBlocked` 视线 probe 作为整颗隐藏的兜底（防深度边缘漏光）。
//   ③ 全部 uniform/材质/几何预分配，render() 里零 new；光球不可见时直接返回
//      `{texture: ctx.colorTexture}`（不画、也不额外占用一张 RT）。
//
// 接口（Lead 2026-11-17 冻结）：
//   const overlay = new OrbOverlay();          // 光球模块持有
//   post.setOrbOverlay(overlay);               // App 装配一次
//   overlay.render(ctx) → null | {texture};    // post 每帧调一次（ctx 见下）
//   overlay.setOrb(x,y,z,intensity,visible);   // 光球每帧写"当前帧画面参数"（标量，不分配）
//   overlay.enabled = false;                   // 调试/对比：整体关闭
//
// ctx = { renderer, targetRT, targetTexture, colorTexture, depthTexture, camera, scene,
//         width, height, dt, frame, post }
//
// 调试开关：URL `?orbOverlay=0` 关闭（Orb 侧读取）；运行时 `overlay.enabled=false`。
import * as THREE from 'three';
import { MEDIUM } from './fog.js';

const QUAD_VERT = /* glsl */`
${MEDIUM}
uniform vec3 uEye, uSubject;
varying float vTransmission;
void main() {
  vTransmission = pathTransmission(uEye,uSubject);
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// 暗色轮廓（normal blending 压暗一圈，保证白墙前可读）
const RIM_FRAG = /* glsl */`
precision highp float;
uniform vec2 uCenter;     // 屏幕像素坐标
uniform vec2 uResolution; // 渲染分辨率（像素）
uniform float uCorePx;    // 核心半径（像素）
uniform float uHaloPx;    // 辉光半径（像素）
uniform sampler2D tDepth;
uniform float uNear, uFar, uOrbDist, uDepthOn;
uniform float uRimAlpha;  // 暗轮廓强度
uniform float uIntensity; // 0..1（可见性 × 亮度）
varying float vTransmission;
void main() {
  vec2 p = gl_FragCoord.xy - uCenter;
  float d = length(p);
  // 只画在核心外侧一圈：内缘 smoothstep，外缘在辉光半径附近淡出
  float inner = smoothstep(uCorePx * 1.55, uCorePx * 1.05, d);   // 1 = 进入核心外圈
  float outer = smoothstep(uHaloPx * 0.95, uHaloPx * 0.45, d);   // 1 = 在辉光内
  float mask = inner * outer;
  if (mask <= 0.001) discard;
  float fogVis = vTransmission;
  if (uDepthOn > .5) {
    float depth = texture2D(tDepth, gl_FragCoord.xy/uResolution).r;
    float viewDepth = uNear*uFar/(uFar-depth*(uFar-uNear));
    mask *= smoothstep(uOrbDist-.22,uOrbDist+.02,viewDepth);
  }
  gl_FragColor = vec4(vec3(0.02), mask * uRimAlpha * uIntensity * fogVis);
}
`;

// 核心 + 辉光（additive，画在 HDR 空间，交给 final 统一 tonemap）
const CORE_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tDepth;
uniform vec2 uCenter;
uniform vec2 uResolution;
uniform float uCorePx;
uniform float uHaloPx;
uniform vec3 uCoreColor;   // HDR（≈2.4 级别）
uniform vec3 uHaloColor;   // HDR
uniform float uGlint;
uniform float uIntensity;
uniform float uOrbDist;    // 光球到相机的视深（米）
uniform float uNear;
uniform float uFar;
uniform float uOcclude;    // 被挡时的可见系数（0=完全不可见）
uniform float uOccludeBias;
uniform float uDepthOn;    // 0 = 不做深度遮挡（调试）
varying float vTransmission;

float viewDistOf(float d) {
  // 透视深度 → 视距（米）；d=1 → far
  float viewZ = (uNear * uFar) / ((uFar - uNear) * d - uFar);
  return -viewZ;
}

void main() {
  vec2 p = gl_FragCoord.xy - uCenter;
  float d = length(p);
  if (abs(p.x) > uHaloPx * 5.5 || abs(p.y) > uHaloPx * 1.25) discard;
  float core = exp(-length(p / max(vec2(1.0),uCorePx * vec2(1.35,.64))) * 1.8);
  // 辉光：指数衰减（保留旧 sprite 的柔和观感）
  float halo = exp(-pow(d / max(uHaloPx, 1.0), 1.55) * 2.3);
  halo *= smoothstep(uHaloPx * 1.25, uHaloPx * 0.35, d);
  // 深度遮挡：逐像素比较"该像素的场景距离"与"光球距离"
  float vis = 1.0;
  if (uDepthOn > 0.5) {
    float sd = texture2D(tDepth, gl_FragCoord.xy / uResolution).x;
    float sceneDist = sd >= 0.9999995 ? 1e5 : viewDistOf(sd);
    vis = smoothstep(uOrbDist - 0.22 - uOccludeBias, uOrbDist + 0.02, sceneDist);
    vis = mix(uOcclude, 1.0, vis);
  }
  // 体积云遮挡（屏幕空间）：云后光球平滑淡出（用 fog 纹理的透射率 .a）
  float fogVis = vTransmission;
  float streak = exp(-abs(p.y)/max(.88,uCorePx*.11)-abs(p.x)/(uHaloPx*1.9));
  float veil = exp(-length(p / (uHaloPx*vec2(.92,.26))) * 1.9);
  streak *= (1.-smoothstep(3.9,5.5,abs(p.x)/uHaloPx))*uGlint;
  vec3 col = uCoreColor*(core*1.6+streak*1.45) + uHaloColor*(veil*.78+halo*.13);
  if(max(col.r,max(col.g,col.b)) < .003) discard;
  gl_FragColor = vec4(col, clamp(uIntensity * vis * fogVis,0.,1.));
}
`;

export class OrbOverlay {
  constructor(opts = {}) {
    this.enabled = opts.enabled !== false;
    this.name = 'orbOverlay';
    // ---- 光球每帧写入的画面参数（标量/预分配颜色，render 里只读） ----
    this.orbX = 0; this.orbY = 0; this.orbZ = 0;
    this.intensity = 0;
    this.visible = false;
    this.coreColor = new THREE.Color(2.4, 2.2, 1.95);
    this.haloColor = new THREE.Color(1.8, 1.65, 1.45);
    // 视觉常量（与旧 sprite 观感对齐；距离远时收敛到最小像素尺寸，设计 §4"30m 外≈24px"）
    this.coreWorld = 0.13;     // 核心世界半径（米）
    this.haloWorld = 0.62;     // 辉光世界半径（米）
    this.minCorePx = 5.5;
    this.maxCorePx = 26;
    this.minHaloPx = 24;
    this.maxHaloPx = 170;
    this.rimAlpha = 0;
    this.occlude = 0.0;      // 被遮挡时可见系数：0 = 完全不可见（用户判定旧 0.12 是 bug）
    this.occludeBias = 0.0;
    this.depthOn = true;
    this.occluded = false;    // Orb 的视线 probe 置位：整颗隐藏（比逐像素深度更保险，防墙边缘漏光）

    // ---- GPU 资源（一次创建） ----
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.geometry = geo;
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.rimMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT, fragmentShader: RIM_FRAG,
      transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uCenter: { value: new THREE.Vector2(0, 0) },
        uResolution: { value: new THREE.Vector2(1280, 720) },
        uCorePx: { value: 8 },
        uHaloPx: { value: 40 },
        tDepth: { value: null }, uNear: { value: .07 }, uFar: { value: 320 },
        uOrbDist: { value: 5 }, uDepthOn: { value: 1 },
        uRimAlpha: { value: 0.30 },
        uIntensity: { value: 0 },
        uEye: { value: new THREE.Vector3() },
        uSubject: { value: new THREE.Vector3() },
        uMedium: { value: new THREE.Vector3() },
      },
    });
    this.coreMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT, fragmentShader: CORE_FRAG,
      transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        tDepth: { value: null },
        uCenter: { value: new THREE.Vector2(0, 0) },
        uResolution: { value: new THREE.Vector2(1280, 720) },
        uCorePx: { value: 8 },
        uHaloPx: { value: 40 },
        uCoreColor: { value: this.coreColor },
        uHaloColor: { value: this.haloColor },
        uGlint: { value: 1 },
        uIntensity: { value: 0 },
        uOrbDist: { value: 5 },
        uNear: { value: 0.07 },
        uFar: { value: 320 },
        uOcclude: { value: 0 },
        uOccludeBias: { value: 0 },
        uDepthOn: { value: 1 },
        uEye: { value: new THREE.Vector3() },
        uSubject: { value: new THREE.Vector3() },
        uMedium: { value: new THREE.Vector3() },
      },
    });
    this.rimMesh = new THREE.Mesh(geo, this.rimMat);
    this.rimMesh.frustumCulled = false;
    this.coreMesh = new THREE.Mesh(geo, this.coreMat);
    this.coreMesh.frustumCulled = false;
    this.rimMesh.renderOrder = 0;
    this.coreMesh.renderOrder = 1;
    this.scene.add(this.rimMesh);
    this.scene.add(this.coreMesh);

    // 预分配向量（render 里零 new）
    this._v = new THREE.Vector3();
    this._v4 = new THREE.Vector4();
    this._ndc = new THREE.Vector3();
    this.stats = { draws: 0, skipped: 0, occluded: 0, occludedFrames: 0 };
    this._lastCtx = null;
  }

  /** 视线遮挡 probe 结果（Orb 每帧写；true = 整颗不可见，不画 overlay） */
  setOccluded(v) { this.occluded = !!v; }

  /** 光球每帧写画面参数（标量；不分配）。 */
  setOrb(x, y, z, intensity, visible) {
    this.orbX = x; this.orbY = y; this.orbZ = z;
    this.intensity = intensity;
    this.visible = visible;
  }

  /** 取当前帧屏幕信息（调试/测试用；render 内部复用同一套计算） */
  project(camera, width, height) {
    const v = this._v.set(this.orbX, this.orbY, this.orbZ);
    camera.updateMatrixWorld();
    const ndc = v.project(camera);
    const dist = -this._v4.set(this.orbX, this.orbY, this.orbZ, 1).applyMatrix4(camera.matrixWorldInverse).z;
    return { ndcX: ndc.x, ndcY: ndc.y, ndcZ: ndc.z, dist };
  }

  /**
   * post 每帧调用（DOF 之后、final 之前）。画进 ctx.targetRT。
   * @returns {null|{texture}} null = 用 overlay RT；{texture} = 不画，直接沿用该纹理
   */
  render(ctx) {
    if (this.occluded) this.stats.occludedFrames++;
    if (!this.enabled || !this.visible || this.occluded || this.intensity <= 0.002) {
      if (this.occluded) this.stats.occluded++;
      this.stats.skipped++;
      return { texture: ctx.colorTexture };
    }
    const r = ctx.renderer;
    const cam = ctx.camera;
    if (!r || !ctx.targetRT || !cam) { this.stats.skipped++; return { texture: ctx.colorTexture }; }
    const w = ctx.width || 1280, h = ctx.height || 720;

    // ---- 投影（零分配：复用向量） ----
    cam.updateMatrixWorld();
    const v = this._v.set(this.orbX, this.orbY, this.orbZ);
    const ndc = v.project(cam);
    const viewZ = this._v4.set(this.orbX, this.orbY, this.orbZ, 1).applyMatrix4(cam.matrixWorldInverse).z;
    const orbDist = -viewZ;
    if (ndc.z < -1 || ndc.z > 1 || orbDist <= 0.05) { this.stats.skipped++; return { texture: ctx.colorTexture }; }
    const cx = (ndc.x + 1) * 0.5 * w;
    const cy = (ndc.y + 1) * 0.5 * h;
    if (cx < -w * 0.6 || cx > w * 1.6 || cy < -h * 0.6 || cy > h * 1.6) { this.stats.skipped++; return { texture: ctx.colorTexture }; }

    // ---- 屏幕尺寸（随距离收敛，最远保持最小像素尺寸） ----
    const fovRad = (cam.fov || 58) * Math.PI / 180;
    const pxPerRad = h / (2 * Math.tan(fovRad * 0.5));
    const corePx = clampNum((this.coreWorld / orbDist) * pxPerRad, this.minCorePx, this.maxCorePx);
    const haloPx = clampNum((this.haloWorld / orbDist) * pxPerRad, this.minHaloPx, this.maxHaloPx);
    const distFade = clampNum(1 - (orbDist - 26) / 18, 0.25, 1); // 远处轻微衰减（26m 起）
    const intensity = clampNum(this.intensity, 0, 1) * distFade;

    // ---- uniforms（只写值，不换对象） ----
    const ru = this.rimMat.uniforms;
    ru.uCenter.value.set(cx, cy);
    ru.uResolution.value.set(w, h);
    ru.uCorePx.value = corePx;
    ru.uHaloPx.value = haloPx;
    ru.uRimAlpha.value = this.rimAlpha;
    ru.uIntensity.value = intensity;
    const cu = this.coreMat.uniforms;
    cu.tDepth.value = ctx.depthTexture || null;
    cu.uCenter.value.set(cx, cy);
    cu.uResolution.value.set(w, h);
    cu.uCorePx.value = corePx;
    cu.uHaloPx.value = haloPx;
    cu.uIntensity.value = intensity;
    const seconds = performance.now() * .001;
    cu.uGlint.value = .89 + .08*Math.sin(seconds*18) + .03*Math.sin(seconds*31);
    cu.uOrbDist.value = orbDist;
    cu.uNear.value = cam.near || 0.07;
    cu.uFar.value = cam.far || 320;
    cu.uOcclude.value = this.occlude;
    cu.uOccludeBias.value = this.occludeBias;
    cu.uDepthOn.value = (this.depthOn && ctx.depthTexture) ? 1 : 0;
    for (const uniforms of [cu,ru]) {
      uniforms.uEye.value.setFromMatrixPosition(cam.matrixWorld);
      uniforms.uSubject.value.set(this.orbX,this.orbY,this.orbZ);
      if (ctx.post?.fogEnabled) uniforms.uMedium.value.copy(ctx.fog.material.uniforms.uMedium.value);
      else uniforms.uMedium.value.set(0,0,0);
    }
    ru.tDepth.value = cu.tDepth.value;
    ru.uOrbDist.value = orbDist;
    ru.uNear.value = cu.uNear.value;
    ru.uFar.value = cu.uFar.value;
    ru.uDepthOn.value = cu.uDepthOn.value;

    // ---- 画进 HDR targetRT（保留已有 DOF 画面；autoClear 必须关） ----
    const prevRT = r.getRenderTarget();
    const prevAutoClear = r.autoClear;
    r.setRenderTarget(ctx.targetRT);
    r.autoClear = false;
    this.coreMat.blending = THREE.AdditiveBlending;
    r.render(this.scene, this.camera);
    r.autoClear = prevAutoClear;
    r.setRenderTarget(prevRT);
    this.stats.draws++;
    this._lastCtx = ctx;
    // null = 用 overlayRT（post 由 targetTexture 取到）
    return null;
  }

  dispose() {
    this.geometry.dispose();
    this.rimMat.dispose();
    this.coreMat.dispose();
    this.scene.clear();
  }

  snapshot() {
    return {
      enabled: this.enabled,
      name: this.name,
      visible: this.visible,
      occluded: this.occluded,
      intensity: +this.intensity.toFixed(3),
      stats: { ...this.stats },
    };
  }
}

function clampNum(v, a, b) { return v < a ? a : (v > b ? b : v); }
