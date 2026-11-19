// 光源空间的**点溅射阴影图**（P3）。
//
// 为什么不再用 OBB：盒子的剪影永远是"圆角方块"，凳子四条腿、圆柱垃圾桶、椭圆盘子
// 投出来都一样 —— 用户说的"投影只是一块圆斑"就是这个。这里让**点自己投**：
// 沿光线方向做一次正交投影，把每个投射物的点按世界尺寸溅射进一张深度图，
// 承接面再投影进去比深度。剪影 = 物件自己的点集，四条腿就是四条腿。
//
// 为什么不用 shadow map 的常规做法（模板/背面/级联）：我们没有面片、没有三角形，
// 但也不需要 —— 点云本身就是一组"表面样本"，正交投影 + 深度测试天然得到最近表面。
//
// 实现要点（都是踩过的）：
//   · 深度不写进深度纹理，而是**写进颜色**：RT 开深度测试 + 深度写入，
//     只有最近的那个点通过深度测试，于是颜色里就是"最近表面深度"。
//     这样不需要 EXT_float_blend（MIN 混合在 float RT 上要它），也不需要采样深度纹理。
//   · 点的屏幕尺寸按"世界尺寸 / 一个纹素的世界尺寸"给，宁大勿小 ——
//     点比纹素小就会漏孔，漏孔 = 光从洞里漏进来（细小的亮斑比脏一点难受得多）。
//   · 包围球取所有投射物的联合球：一帧一张图，物件之间自然互相投影。
//     分辨率 1024²、联合球半径 ~2.5 m → 5 mm/纹素，四条凳子腿分得开。
//
// 开关：CONFIG.shadow.map.enabled；?smap=0 关（回退 OBB）。
import * as THREE from 'three';
import { RIG } from './lightrig.js';
import { SHADOW_MAP_U } from './materials.js';

const LNLO = -7.824046, LNSC = 5.703782;

const SPLAT_VERT = /* glsl */`
precision highp float;
in vec3 position;
in vec4 aPacked;
uniform mat3 uBasis;
uniform vec3 uOrigin;
uniform mat4 uVP;          // 世界 → 光空间（RawShaderMaterial 没有内置矩阵，必须自己给）
uniform float uTexel;      // 一个纹素的世界尺寸（米）
out float vZ;
const float LNLO = ${LNLO}, LNSC = ${LNSC};
void main(){
  vec3 wp = uBasis * position + uOrigin;
  vec4 cp = uVP * vec4(wp, 1.0);
  gl_Position = cp;
  float ws = exp(LNLO + aPacked.a * LNSC);           // 这个点负责的世界尺寸
  gl_PointSize = clamp(ws / max(uTexel, 1e-6) * 1.8, 2.0, 24.0);
  vZ = cp.z;
}`;

const SPLAT_FRAG = /* glsl */`
precision highp float;
in float vZ;
out vec4 o;
void main(){
  // 存的是 NDC 深度（-1..1）映射到 0..1，和承接面那边的算法完全一致
  o = vec4(vZ * 0.5 + 0.5, 0.0, 0.0, 1.0);
}`;

const _v = new THREE.Vector3();
const _c = new THREE.Vector3();

export class SplatShadowMap {
  constructor(renderer, cfg = {}) {
    this.renderer = renderer;
    this.cfg = cfg;
    this.size = Math.max(64, cfg.size | 0 || 1024);
    this.enabled = cfg.enabled !== false;
    this.casters = [];            // [{ pts, mat, basis, origin }]
    this._built = false;
    this._box = new THREE.Box3();
    this._boxCache = new WeakMap();

    const rtOpts = {
      type: THREE.FloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
      stencilBuffer: false,
      generateMipmaps: false,
    };
    this.rt = new THREE.WebGLRenderTarget(this.size, this.size, rtOpts);
    this.rt.texture.name = 'shadowSplat';
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 10);
    this.scene = new THREE.Scene();
    this.dummy = new THREE.Object3D();     // 让 three 有"相机"可传（我们用自己的 cam）
    this._vp = new THREE.Matrix4();
    this._vpU = { value: this._vp };

    // 指向光源的方向 = −sign.dir（和代理阴影用同一个，不能各算各的）
    const d = RIG.sign.direction;
    this.toLight = new THREE.Vector3(-d[0], -d[1], -d[2]).normalize();
    this.up0 = new THREE.Vector3().fromArray(RIG.forward || [0, 0, 1]).normalize();
    // forward 和 toLight 不能平行，否则 lookAt 退化
    if (Math.abs(this.up0.dot(this.toLight)) > 0.95) this.up0.set(0, 0, 1);

    this._enabledWanted = this.enabled;
  }

  /** 只在物件集合变化时重建 Points（每件一个 draw，共用同一份材质参数） */
  setCasters(list) {
    this.casters = list.filter((c) => c && c.pts && c.mat);
    this.casterIds = this.casters.map((c) => c.id || '?');
    this.scene.clear();
    for (const c of this.casters) {
      const m = new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: SPLAT_VERT,
        fragmentShader: SPLAT_FRAG,
        uniforms: {
          // ★ 按引用共享：调摆位台时 uBasis/uOrigin 变了，这边自动跟着变
          uBasis: c.mat.uniforms.uBasis,
          uOrigin: c.mat.uniforms.uOrigin,
          uVP: this._vpU,
          uTexel: { value: 0.005 },
        },
        depthTest: true, depthWrite: true,
        blending: THREE.NoBlending,
      });
      const p = new THREE.Points(c.pts.geometry, m);
      p.frustumCulled = false;
      p.matrixAutoUpdate = false;
      this.scene.add(p);
      c.splatMat = m;
      c.splatPts = p;
    }
    this._built = true;
  }

  /** 每个几何只量一次本地包围盒 */
  _localBox(geom) {
    let b = this._boxCache.get(geom);
    if (b) return b;
    if (!geom.boundingBox) geom.computeBoundingBox();
    b = geom.boundingBox.clone();
    this._boxCache.set(geom, b);
    return b;
  }

  /** 联合包围球：所有投射物的世界 AABB 并起来 */
  _union() {
    const box = this._box.makeEmpty();
    for (const c of this.casters) {
      const lb = this._localBox(c.pts.geometry);
      const b = c.mat.uniforms.uBasis.value;
      const o = c.mat.uniforms.uOrigin.value;
      // 8 个角逐个变换（盒子会跟着 uBasis 转）
      for (let i = 0; i < 8; i++) {
        _v.set(i & 1 ? lb.max.x : lb.min.x,
               i & 2 ? lb.max.y : lb.min.y,
               i & 4 ? lb.max.z : lb.min.z).applyMatrix3(b).add(o);
        box.expandByPoint(_v);
      }
    }
    return box;
  }

  /**
   * 每帧一次：算相机 → 渲深度图 → 写共享 uniform。
   * @param {number} [dpr] 主视口 dpr（纹素世界尺寸用不到它，但保留给点径换算）
   */
  update() {
    if (!this.enabled || !this.casters.length) {
      SHADOW_MAP_U.uShMapOn.value = 0;
      return;
    }
    for (const c of this.casters) if (c.splatPts) c.splatPts.visible = c.pts.visible !== false;
    const box = this._union();
    if (box.isEmpty()) { SHADOW_MAP_U.uShMapOn.value = 0; return; }
    box.getCenter(_c);
    const radius = Math.max(0.2, box.getSize(_v).length() * 0.5);

    const cam = this.cam;
    cam.position.copy(_c).addScaledVector(this.toLight, radius * 1.5);
    cam.up.copy(this.up0);
    cam.lookAt(_c);
    cam.left = -radius; cam.right = radius;
    cam.top = radius; cam.bottom = -radius;
    cam.near = 0.01; cam.far = radius * 3.0;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);

    // 一个纹素的世界尺寸（正交：直接是视野宽度 / 分辨率）
    const texel = (radius * 2) / this.size;
    for (const c of this.casters) if (c.splatMat) c.splatMat.uniforms.uTexel.value = texel;

    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    const prevClear = r.getClearColor(new THREE.Color());
    const prevAlpha = r.getClearAlpha();
    r.setRenderTarget(this.rt);
    r.setClearColor(0xffffff, 1);        // 清成"远平面"：空的地方深度 = 1.0，不会当成遮挡
    r.clear(true, true, false);
    r.render(this.scene, cam);
    r.setRenderTarget(prevTarget);
    r.setClearColor(prevClear, prevAlpha);

    this._vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    SHADOW_MAP_U.uShVP.value.copy(this._vp);
    SHADOW_MAP_U.uShMap.value = this.rt.texture;
    SHADOW_MAP_U.uShMapOn.value = 1;
    SHADOW_MAP_U.uShMapTexel.value = 1.0 / this.size;
    SHADOW_MAP_U.uShMapBias.value = this.cfg.bias ?? 0.0018;
    SHADOW_MAP_U.uShMapSoft.value = this.cfg.soft ?? 1.0;
    // PCSS 的半影换算：dz 是 0..1 的归一化深度，跨度约 3R；纹素世界尺寸 = 2R/size。
    // 想要「相距 d 米 → 约 d*k 米宽半影」：
    //   penTexel = (dz差) * 3R * (size / 2R) * k = (dz差) * 1.5 * size * k
    const k = this.cfg.penumbra ?? 0.18;
    SHADOW_MAP_U.uShMapPenK.value = 1.5 * this.size * k;
    SHADOW_MAP_U.uShMapPenMin.value = this.cfg.penMin ?? 0.6;
    SHADOW_MAP_U.uShMapPenMax.value = this.cfg.penMax ?? 6.0;
    this._radius = radius;
  }

  setEnabled(on) {
    this.enabled = !!on;
    if (!this.enabled) SHADOW_MAP_U.uShMapOn.value = 0;
  }

  stats() {
    return {
      on: SHADOW_MAP_U.uShMapOn.value,
      casters: this.casters.length,
      size: this.size,
      radius: +(this._radius || 0).toFixed(2),
      texel: +((this._radius ? (this._radius * 2) / this.size : 0) * 1000).toFixed(1),   // mm
    };
  }
}

/** 给 main.js 判断"这台机器能不能开"：需要 EXT_color_buffer_float / 半浮点可渲染 */
export function splatShadowSupported(renderer) {
  try {
    const gl = renderer.getContext();
    return !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  } catch {
    return false;
  }
}
