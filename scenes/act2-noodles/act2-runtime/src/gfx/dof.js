// 景深（P1–P2）：CoC 预过滤 + 半分辨率圆盘 gather。
//
// 为什么这里能这么简单：第二幕的投影是自己算的，深度缓冲里存的是**线性视距**——
//     gl_Position.z = (z - 0.1) / (uFar - 0.1) * 2 - 1
// 所以 z_view = 0.1 + depth * (uFar - 0.1)，一条式子就还原成米，不需要反投影矩阵、
// 不需要透视除法还原。蒸汽软粒子（materials.js 的 STEAM_FRAG）用的就是这条式子，
// 两处必须共用同一个 near/far，否则"汽的遮挡深度"和"景深的焦点距离"各算各的。
//
// 管线（两张半分辨率 RT，尺寸只跟舞台有关，与谁调用无关）：
//
//   深度纹理 ──► CoC 预过滤（2×2 取 max，rg = 近 / 远）──────────► cocRT
//   场景颜色 ──► 圆盘 gather（16 tap 黄金角螺旋，按 CoC 加权）──► dofRT
//                     ▼
//   合成 pass 按**全分辨率** CoC 把「锐」和「虚」混起来（见 post.js 的 COMPOSITE_FRAG）
//
// 三个关键决定，都是踩过的坑：
//   1) CoC 存 0..1 的「占 maxCoc 的比例」而不是像素 —— 分辨率 / DPR 变了不用重建
//      uniform，900p 归一化（和 bloom 的 k = h/900 同一套）统一在 post.js 换算。
//   2) CoC 预过滤对 2×2 取 **max** —— 筷子、电线这类细物体如果被邻居的浅 CoC 平均掉，
//      会出现"细的前景不虚、背后的背景虚"这种反物理的裂缝。
//   3) gather 的每个采样按 `c0 / s0` 降权 —— 比中心更虚的采样说明它在更后面，
//      让它糊到前景上就是经典的 intensity leakage（人/碗边缘一圈发亮的光晕）。
//
// 不用六边形 bokeh（BF3 的分离卷积）的原因：那是为了"光圈形状"这一个卖点花 7 个 pass，
// 而我们的点本来就是硬方块，圆斑形状在 900p 的点阵里几乎看不出来。16 tap 圆盘够用。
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

// CoC 预过滤：深度 → 近/远两个 CoC（单位 = maxCoc 的比例），2×2 取 max。
const COC_FRAG = /* glsl */`
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tDepth;
uniform vec2 uTexel;      // 1 / 全分辨率（深度纹理是全分辨率的）
uniform float uNear, uFar;
uniform float uFocus;     // 焦点视距（米）
uniform float uMaxCoc;    // 全分辨率像素（只用来把 CoC 归一化成 0..1）
uniform float uNearK, uFarK;
uniform float uBase;      // 对焦点上的残留虚化（0..1，占 maxCoc 的比例）= "眼睛蒙了一层"

vec2 cocAt(vec2 uv){
  float d = texture(tDepth, uv).r;
  float z = uNear + d * (uFar - uNear);       // 线性深度 → 米
  float dz = abs(z - uFocus);
  // 两侧用不同的形状（这是"看起来像不像镜头"的关键）：
  //   远侧 (z-F)/z —— 物理形式，焦点 2 倍距离处只到最大虚化的一半，越远才越接近渐近值。
  //                  用 (z-F)/F 的话 1.24 m 就顶满了，整个中景会糊成一团泥。
  //   近侧 (F-z)/F —— 保持线性、由 nearK 控制：极近处（手、桌沿）本来就该糊。
  float k = z < uFocus
    ? dz / max(uFocus, 1e-3) * uNearK
    : dz / max(z, 1e-3) * uFarK;
  // ★ 底噪：焦点处 CoC 本来是恒 0（永远锐利），加 uBase 才有"整幅都蒙着"的可能。
  //   第二幕 S0 的"看不清"就靠它；默认 0 = 与第一幕逐位一致。
  k = min(1.0, uBase + k);
  return z < uFocus ? vec2(k * uMaxCoc, 0.0) : vec2(0.0, k * uMaxCoc);
}

void main(){
  vec2 t = uTexel * 0.5;
  vec2 c0 = cocAt(vUv + vec2(-t.x, -t.y));
  vec2 c1 = cocAt(vUv + vec2( t.x, -t.y));
  vec2 c2 = cocAt(vUv + vec2( t.x,  t.y));
  vec2 c3 = cocAt(vUv + vec2(-t.x,  t.y));
  vec2 m = max(max(c0, c1), max(c2, c3));
  float inv = 1.0 / max(uMaxCoc, 1e-3);
  o = vec4(clamp(m.x * inv, 0.0, 1.0), clamp(m.y * inv, 0.0, 1.0), 0.0, 1.0);
}`;

// 圆盘 gather：16 tap 黄金角螺旋（面积均匀，不会像极坐标网格那样在圆心堆采样）。
const GATHER_FRAG = /* glsl */`
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tColor;
uniform sampler2D tCoc;
uniform vec2 uTexel;      // 1 / 半分辨率
uniform float uMaxCoc;    // 半分辨率像素
uniform float uRad;       // 半径总倍率（?dof=2 的极限档用它）
uniform float uBokeh;     // 1 = 16 tap 黄金角圆盘；0 = 4 邻域软模糊（无 bokeh 形状）

void main(){
  vec3 sum = texture(tColor, vUv).rgb;
  float ws = 1.0;
  vec2 c2 = texture(tCoc, vUv).rg;
  float c0 = max(c2.r, c2.g);
  float radius = c0 * uRad * uMaxCoc;

  // 半径不到半个像素就别开循环了：对焦区里 99% 的像素走这条捷径
  if (radius > 0.35) {
    if (uBokeh > 0.5) {
      for (int i = 0; i < 16; i++) {
        float fi = float(i) + 0.5;
        float r = sqrt(fi * 0.0625);              // /16 → 面积均匀地铺满圆盘
        float a = fi * 2.39996323;                // 黄金角
        vec2 uv = vUv + vec2(cos(a), sin(a)) * (r * radius * uTexel);
        vec3 sc = texture(tColor, uv).rgb;
        vec2 s2 = texture(tCoc, uv).rg;
        float s0 = max(s2.r, s2.g);
        // 比中心更虚 = 在更后面 → 降权，治"背景糊到前景上"
        float w = clamp(c0 / max(s0, 0.12), 0.0, 1.0);
        sum += sc * w;
        ws += w;
      }
    } else {
      // 无 bokeh 形状的软模糊：4 邻域（半径略收，避免和圆盘观感差太多）
      float rr = radius * 0.75;
      vec2 dx = vec2(rr * uTexel.x, 0.0), dy = vec2(0.0, rr * uTexel.y);
      sum += texture(tColor, vUv + dx).rgb + texture(tColor, vUv - dx).rgb
           + texture(tColor, vUv + dy).rgb + texture(tColor, vUv - dy).rgb;
      ws += 4.0;
    }
  }
  o = vec4(sum / ws, 1.0);
}`;

function quadMaterial(frag, uniforms) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: QUAD_VERT,
    fragmentShader: frag,
    uniforms,
    depthTest: false, depthWrite: false, transparent: false,
    blending: THREE.NoBlending,
  });
}

export class Dof {
  /** @param {THREE.WebGLRenderer} renderer */
  constructor(renderer) {
    this.renderer = renderer;
    this.on = true;
    // maxCoc / nearK / farK 是"观感参数"：单位统一是 900p 归一化像素
    // 物理镜头（LOOK.dof）：focal/fNumber/sensorHeight 决定 CoC 上限；maxCoc 是艺术夹子
    this.params = {
      maxCoc: 10, nearK: 0.85, farK: 1.0, rad: 1.0, base: 0,
      physical: false, focalMm: 42, fNumber: 1.8, sensorHeightMm: 24, bokeh: true,
      physMaxCoc: 30, physNearK: 0.55, physFarK: 1.8,
      // 对焦手感（2026-11-22）：慢变焦 + 缓慢随机对错焦，别永远糊成一团
      smoothMin: 0.7, huntOn: true, huntAmp: 0.045, huntHz: 0.055,
      _physKey: '', _physFull: Infinity,
    };
    this.focus = 0.62;       // 目标焦点视距（米），由 Stage 每帧写
    this.focusCur = 0.62;    // 平滑后的实际值（吃面前倾时眼睛前移，焦点跟过去）
    this.smooth = 0.2;       // 秒；0 = 硬切
    this._hunt = 0;           // 缓慢对错焦的当前偏移（米）
    this._huntT = 0;
    this._t = 0;
    this.w = 0; this.h = 0;

    // HalfFloat 需要 EXT_color_buffer_float；没有就退回 8 bit（CoC 只有 1/255 的台阶，够用）
    const type = renderer.extensions.has('EXT_color_buffer_float')
      ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.type = type;
    this.cocRT = this._rt(1, 1, type);
    this.dofRT = this._rt(1, 1, type);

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

    this.matCoc = quadMaterial(COC_FRAG, {
      tDepth: { value: null },
      uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
      uNear: { value: 0.1 }, uFar: { value: 60 },
      uFocus: { value: 0.62 }, uMaxCoc: { value: 10 },
      uNearK: { value: 0.85 }, uFarK: { value: 1.0 },
      uBase: { value: 0 },
    });
    this.matGather = quadMaterial(GATHER_FRAG, {
      tColor: { value: null }, tCoc: { value: null },
      uTexel: { value: new THREE.Vector2(1 / 640, 1 / 360) },
      uMaxCoc: { value: 5 }, uRad: { value: 1 }, uBokeh: { value: 1 },
    });
  }

  _rt(w, h, type) {
    return new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
      type,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    });
  }

  setSize(w, h) {
    w = Math.max(2, Math.floor(w)); h = Math.max(2, Math.floor(h));
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1);
    this.cocRT.setSize(hw, hh);
    this.dofRT.setSize(hw, hh);
  }

  _pass(mat, target) {
    const r = this.renderer;
    this.quad.material = mat;
    r.setRenderTarget(target);
    r.render(this.quadScene, this.quadCam);
  }

  /**
   * 跑一遍景深。
   * @param {THREE.Texture} colorTex 场景色（全分辨率）
   * @param {THREE.Texture} depthTex 场景深度（全分辨率，线性深度）
   * @param {number} fullW @param {number} fullH 全分辨率尺寸
   * @param {number} near @param {number} far 与顶点着色器同一套 near/far
   * @returns {{color:THREE.Texture, coc:THREE.Texture, maxCoc:number}|null}
   */
  render(colorTex, depthTex, fullW, fullH, near, far) {
    if (!this.on || !depthTex || !colorTex) return null;
    if (!this.w || !this.h) this.setSize(fullW, fullH);

    // 焦点距离平滑：吃面前倾时眼睛会前移十几厘米，硬切会"跳焦"
    const now = performance.now();
    const dt = this._t ? Math.min(0.1, (now - this._t) / 1000) : 0;
    this._t = now;
    // 慢变焦：物理模式下不低于 smoothMin（0.7s），焦点追目标时不再"啪"一下切过去
    const sm = Math.max(this.smooth, this.params.smoothMin || 0);
    if (sm > 0.001 && dt > 0) {
      const k = Math.min(1, 1 - Math.exp(-3 * dt / sm));
      this.focusCur += (this.focus - this.focusCur) * k;
    } else {
      this.focusCur = this.focus;
    }
    // 缓慢的"对错焦"：两个不同频率正弦叠加，像人眼在暗处慢慢找焦点（而不是永远糊死）
    this._huntT += dt;
    const P0 = this.params;
    const huntTarget = (P0.huntOn === false) ? 0
      : (P0.huntAmp || 0) * (0.65 * Math.sin(this._huntT * Math.PI * 2 * (P0.huntHz || 0.055))
        + 0.35 * Math.sin(this._huntT * Math.PI * 2 * (P0.huntHz || 0.055) * 0.41 + 1.3));
    this._hunt += (huntTarget - this._hunt) * Math.min(1, dt * 1.6);

    // 900p 归一化：换分辨率/DPR 时虚化半径的**视觉大小**不变（和 bloom 的 k 同一套约定）
    const k = Math.max(0.5, fullH / 900);
    // ---- 物理光圈：薄透镜 CoC 上限（缓存：只在参数变化时重算，逐帧只做一次乘法） ----
    let physFull = Infinity;
    const P = this.params;
    if (P.physical && P.focalMm > 0 && P.fNumber > 0) {
      const f = P.focalMm, N = P.fNumber, sh = P.sensorHeightMm > 0 ? P.sensorHeightMm : 24;
      const focusMm = Math.max(50, this.focusCur * 1000);
      // 无穷远端的 CoC（mm）：c = f² / (N·(s−f))；再按传感器高度换算成像素
      const cInf = (f * f) / (N * Math.max(1, focusMm - f));
      physFull = (cInf / sh) * fullH;
    }
    // 物理模式：段表每帧写的 maxCoc/nearK/farK 不参与上限，改用 LOOK 的 physMaxCoc/physNearK/physFarK；
    // 这样既保留 S0 的 base 脉冲，又不会被"段表 7px 上限"吃掉。
    const phys = !!this.params.physical;
    const artCoc = phys ? (this.params.physMaxCoc ?? 30) : this.params.maxCoc;
    const artFull = artCoc * this.params.rad * k;
    const maxCocFull = Math.max(0.5, Math.min(artFull, Number.isFinite(physFull) ? Math.max(1.5, physFull) : artFull));
    // 缓存物理上限（参数/焦点不变时不重复算）
    this._physCache = maxCocFull;

    const a = this.matCoc.uniforms;
    a.tDepth.value = depthTex;
    a.uTexel.value.set(1 / fullW, 1 / fullH);
    a.uNear.value = near;
    a.uFar.value = far;
    a.uFocus.value = Math.max(0.05, this.focusCur + this._hunt);
    a.uMaxCoc.value = maxCocFull;
    a.uNearK.value = phys ? (this.params.physNearK ?? 0.55) : this.params.nearK;
    a.uFarK.value = phys ? (this.params.physFarK ?? 1.8) : this.params.farK;
    a.uBase.value = Math.max(0, Math.min(1, this.params.base || 0));
    this._pass(this.matCoc, this.cocRT);

    const b = this.matGather.uniforms;
    b.tColor.value = colorTex;
    b.tCoc.value = this.cocRT.texture;
    b.uTexel.value.set(1 / this.w, 1 / this.h);
    b.uMaxCoc.value = maxCocFull * 0.5;      // 全分辨率像素 → 半分辨率像素
    b.uRad.value = this.params.rad;
    b.uBokeh.value = this.params.bokeh === false ? 0 : 1;
    this._pass(this.matGather, this.dofRT);

    return { color: this.dofRT.texture, coc: this.cocRT.texture, maxCoc: maxCocFull };
  }

  /** 调试读数（HUD / __act2） */
  stats() {
    return {
      on: this.on,
      focus: +this.focusCur.toFixed(3),
      target: +this.focus.toFixed(3),
      maxCoc: this.params.maxCoc,
      base: this.params.base || 0,
      rad: this.params.rad,
      halfW: this.w >> 1, halfH: this.h >> 1,
    };
  }

  dispose() {
    this.cocRT.dispose();
    this.dofRT.dispose();
    this.quad.geometry.dispose();
    this.matCoc.dispose();
    this.matGather.dispose();
  }
}
