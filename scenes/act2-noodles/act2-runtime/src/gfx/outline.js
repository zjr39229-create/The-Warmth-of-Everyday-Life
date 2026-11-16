// 白色 1px 描边（B 回合）。只在第二幕使用。
//
// 做法：把「当前 focus ∪ 光球 highlight」的点云物件，用同一套投影/点径 uniform 再画一遍
// 到一个 mask RT（白色、不做深度写），然后由 PostFX 的合成 pass 做「外扩 − mask」边缘检测，
// 叠 1 个物理像素宽的白线 + 微弱 sin 闪烁。这样：
//   - 不依赖法线/深度边缘（第二幕点云没有法线），轮廓就是物件的剪影；
//   - 点径与主渲染完全一致（共享 uniform 对象引用），近大远小自动成立；
//   - 只在本幕、且仅 focus/highlight 的物件上出线，不会全场铺开。
import * as THREE from 'three';
import { POINT_VERT } from './materials.js';

const MASK_FRAG = /* glsl */`
precision highp float;
out vec4 o;
void main(){ o = vec4(1.0, 1.0, 1.0, 1.0); }`;

// 与 POINT_VERT 共用的动态 uniform（直接共享引用，Stage.frame 写源材质即同步到 mask）
const SHARED = [
  'uEye', 'uRight', 'uUp', 'uFwd', 'uBasis', 'uOrigin',
  'uFocal', 'uW', 'uH', 'uDpr', 'uSizeMul', 'uDotPx',
  'uTime', 'uDrift', 'uFog', 'uExposure', 'uFar', 'uFade',
];

export class OutlinePass {
  constructor(renderer) {
    this.renderer = renderer;
    this.rt = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    });
    this.scene = new THREE.Scene();
    this.cache = new Map();       // 源 Points.uuid → mask Points
    this.cam = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    this.w = 0; this.h = 0;
  }

  setSize(w, h) {
    w = Math.max(2, Math.floor(w)); h = Math.max(2, Math.floor(h));
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    this.rt.setSize(w, h);
  }

  _maskFor(pts) {
    let mp = this.cache.get(pts.uuid);
    if (mp) return mp;
    const src = pts.material;
    const uniforms = {};
    for (const k of SHARED) if (src.uniforms && src.uniforms[k]) uniforms[k] = src.uniforms[k];
    const mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: POINT_VERT,
      fragmentShader: MASK_FRAG,
      uniforms,
      depthTest: false, depthWrite: false, transparent: false, blending: THREE.NoBlending,
    });
    mp = new THREE.Points(pts.geometry, mat);
    mp.frustumCulled = false;
    mp.userData.mask = true;
    this.cache.set(pts.uuid, mp);
    return mp;
  }

  /** @param items [{points: THREE.Points | THREE.Points[]}] */
  render(items) {
    const r = this.renderer;
    this.scene.clear();
    for (const it of items) {
      const list = Array.isArray(it.points) ? it.points : [it.points];
      // 源物件被隐藏（?hide、剧情关掉、帧切换未选中）时不能再画剪影，
      // 否则物件没了、白圈还留在原地。
      for (const p of list) if (p && p.geometry && p.visible !== false) this.scene.add(this._maskFor(p));
    }
    const prevC = r.getClearColor(new THREE.Color());
    const prevA = r.getClearAlpha();
    r.setClearColor(0x000000, 1);
    r.setRenderTarget(this.rt);
    r.clear();
    r.render(this.scene, this.cam);
    r.setClearColor(prevC, prevA);
    r.setRenderTarget(null);
  }

  get texture() { return this.rt.texture; }
  get texelX() { return 1 / Math.max(1, this.w); }
  get texelY() { return 1 / Math.max(1, this.h); }

  dispose() {
    this.rt.dispose();
    for (const mp of this.cache.values()) mp.material.dispose();
    this.cache.clear();
  }
}
