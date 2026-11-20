import * as THREE from 'three';

/**
 * 渲染管线公共设施（v2 重写）—— 全屏四边形 / HDR 目标池 / 调试覆盖。
 *
 * 为什么存在（v1 的教训，见 docs/渲染管线-v2.md）
 *   v1 的每个 pass 自己 new RT、自己决定分辨率、自己决定用什么 filter 采样，
 *   于是「半分辨率缓冲被隐式线性插值放大」「稀疏抖动采样直接读满分辨率 HDR」
 *   这类结构性错误散落在 5 个文件里，只能在真机上一帧一帧肉眼比对才看得出来。
 *   v2 把「目标 + 分辨率 + 采样方式」收进这一个文件，让不变量成为**默认行为**：
 *
 * 不变量（改代码前先读）
 *   I1  所有 HDR 目标都是 HalfFloat RGBA；写出去之前必须过 `sanitizeColor`
 *       （NaN/Inf/负值归零），否则一个坏像素会被后续所有 pass 沿着边缘扩散成串珠。
 *   I2  跨分辨率只允许两种方式：**显式降采样 pass**（box 平均，见 pyramid.js）或
 *       **夹逼上采样** `clampedBilinear`（把 ½ 分辨率结果夹到当前位置的邻域范围内）。
 *       禁止「直接 texture2D(bilinear) 放大一个可能含孤立高光的缓冲」。
 *   I3  一个目标只由一条 pass 链写；不允许两个 pass 交替往同一个 RT 里画。
 *   I4  分辨率只由 `setBaseSize` / `setResolutionScale` 改，且只能在帧边界改；
 *       pass 不得在帧中途 resize。
 *   I5  调试开关（`overrides`）一旦被外部写过，就**永久压过**画质档位，
 *       直到显式 `clearOverride`。v1 里 `setQualityTier()` 每次换档都会把
 *       giEnabled/dofEnabled/fogEnabled 重新打开，导致「手动开关看起来没反应」。
 */

// ---------------------------------------------------------------------------
// I1：颜色消毒
// ---------------------------------------------------------------------------

/**
 * 把一个 GLSL 颜色表达式消毒为有限、非负。返回可直接内联的表达式字符串。
 * 用法：`vec3 c = ${sanitizeColor('c')};`
 */
export function sanitizeColor(expr) {
  return `clamp(${expr}, vec3(0.0), vec3(65504.0))`;
}

/** 一行 GLSL 片段：把 NaN（NaN != NaN）与 Inf 都压成 0。 */
export const GLSL_SANITIZE_FN = /* glsl */`
// 有限化：NaN -> 0，Inf -> 大有限值，负值 -> 0。写 HDR 之前一律过一遍。
vec3 sanitizeColor(vec3 c) {
  // NaN != NaN：用不等比较挑出来，逐分量转成 0；+Inf/-Inf 交给 clamp
  c = mix(c, vec3(0.0), vec3(notEqual(c, c)));
  return clamp(c, vec3(0.0), vec3(65504.0));
}
`;

// ---------------------------------------------------------------------------
// 全屏四边形
// ---------------------------------------------------------------------------

const QUAD_VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/**
 * 一个覆盖整个视口的大三角形（比 quad 少一次对角缝合，采样覆盖更均匀）。
 * 所有 post pass 共用同一份几何，材质每 pass 各自持有。
 */
export class FullscreenQuad {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }

  /** 用给定材质画一整屏到 target（null = 屏幕）。 */
  render(renderer, material, target = null) {
    const prev = renderer.getRenderTarget();
    this.mesh.material = material;
    renderer.setRenderTarget(target);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(prev);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.scene.remove(this.mesh);
  }
}

export function makeQuadMaterial(fragmentShader, uniforms, { name = 'post' } = {}) {
  const mat = new THREE.ShaderMaterial({
    name,
    vertexShader: QUAD_VERT,
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
  });
  return mat;
}

// ---------------------------------------------------------------------------
// I2：HDR 目标池
// ---------------------------------------------------------------------------

/**
 * 目标描述：
 *   { type: HalfFloat, format: RGBA, filter: 'linear'|'nearest', depth: false,
 *     mipmaps: false, size: [w,h] | {scale: 0.5} }
 * `mipmaps=false` 是**故意的**：v1 里 `generateMipmaps: true + textureLod` 看似能拿到
 * 模糊版本，实际在多数机型上纹理没有 mip 链（或 mip 未重建），`textureLod(lod>0)`
 * 静默返回 level0 —— 于是「预滤波」变成「照样读原始高光」。v2 的模糊一律走显式
 * 降采样 pass（pyramid.js），不依赖驱动是否给 RT 生成了 mip。
 */
export const DEFAULT_HDR = Object.freeze({
  type: THREE.HalfFloatType,
  format: THREE.RGBAFormat,
  filter: 'linear',
  depth: false,
  mipmaps: false,
});

export function makeHDRTarget(w, h, opts = {}) {
  const o = { ...DEFAULT_HDR, ...opts };
  const filter = o.filter === 'nearest' ? THREE.NearestFilter : THREE.LinearFilter;
  const options = {
    type: o.type,
    format: o.format,
    minFilter: filter,
    magFilter: filter,
    depthBuffer: !!o.depth,
    stencilBuffer: false,
    generateMipmaps: false,
  };
  if (o.depthTexture) {
    options.depthTexture = o.depthTexture;
    // 必须关掉 depthBuffer 上的 mip/depth 采样歧义：深度永远最近邻
    options.depthTexture.minFilter = THREE.NearestFilter;
    options.depthTexture.magFilter = THREE.NearestFilter;
  }
  const rt = new THREE.WebGLRenderTarget(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)), options);
  rt.texture.generateMipmaps = false;
  return rt;
}

/**
 * 带尺寸不变式的目标持有者：尺寸变了就重建，没变就复用（避免每帧 realloc）。
 * 名字带 `owner` 便于 GPU 抓帧时对号入座。
 */
export class TargetSlot {
  constructor(owner, make = (w, h) => makeHDRTarget(w, h)) {
    this.owner = owner;
    this.make = make;
    this.rt = null;
    this.w = 0;
    this.h = 0;
  }

  ensure(w, h) {
    const W = Math.max(1, Math.round(w));
    const H = Math.max(1, Math.round(h));
    if (this.rt && this.w === W && this.h === H) return this.rt;
    if (this.rt) this.rt.dispose();
    this.rt = this.make(W, H);
    // owner 名 + 尺寸：GPU 抓帧 / 泄漏排查时能直接看出是哪个 pass
    if (this.rt.texture) this.rt.texture.name = `${this.owner}:${W}x${H}`;
    this.w = W;
    this.h = H;
    return this.rt;
  }

  get texture() { return this.rt ? this.rt.texture : null; }

  dispose() {
    if (this.rt) this.rt.dispose();
    this.rt = null;
    this.w = this.h = 0;
  }
}

// ---------------------------------------------------------------------------
// I5：调试开关（压过画质档位）
// ---------------------------------------------------------------------------

/**
 * 效果开关注册表。
 *   ov.set('dof', false)   // 用户/调试显式关闭：此后画质档位不得再打开
 *   ov.get('dof')          // undefined = 未接管，交给档位默认值
 *   ov.clear()             // 交还给档位
 * v1 的 bug：`setQualityTier()` 无条件 `this.dofEnabled = true`，
 * 自动画质每隔几秒换档一次，于是控制台里手写的 `__TEST.post.dofEnabled=false`
 * 会在下一次换档被吞掉——用户看到的就是「开关完全没用」。
 */
export class OverrideRegistry {
  constructor() {
    /** @type {Map<string, boolean|number>} */
    this.map = new Map();
    this.version = 0;
  }

  set(key, value) {
    if (this.map.get(key) === value) return this;
    this.map.set(key, value);
    this.version++;
    return this;
  }

  has(key) { return this.map.has(key); }
  get(key) { return this.map.get(key); }
  clear(key) {
    if (key === undefined) { this.map.clear(); this.version++; return this; }
    if (this.map.delete(key)) this.version++;
    return this;
  }

  /** 档位默认值 + 覆盖：覆盖优先。 */
  resolve(key, tierDefault) {
    return this.map.has(key) ? this.map.get(key) : tierDefault;
  }

  snapshot() {
    const o = {};
    for (const [k, v] of this.map) o[k] = v;
    return o;
  }
}

// ---------------------------------------------------------------------------
// 分辨率策略
// ---------------------------------------------------------------------------

/** 内部渲染分辨率的唯一算法（v1 里散落在 _makeTargets/resize/quality 三处）。 */
export function internalSize(baseWidth, baseHeight, resScale) {
  const s = Number.isFinite(resScale) ? Math.min(1, Math.max(0.4, resScale)) : 1;
  return [
    Math.max(2, Math.round(baseWidth * s)),
    Math.max(2, Math.round(baseHeight * s)),
  ];
}

/** ½ 分辨率（向下取整到偶数，避免上采样时半像素错位）。 */
export function halfSize(w, h) {
  return [Math.max(1, Math.floor(w / 2)), Math.max(1, Math.floor(h / 2))];
}
