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

// mask 与源材质**整个 uniforms 对象共享引用**（Stage.frame 写源材质即同步到 mask），
// 并且连 defines 一起照抄。
//
// 2026-11-17 的 bug：这里原本是手写白名单 SHARED，只抄 18 个 uniform，两个东西漏了：
//   · defines —— 蒙皮材质的 SKIN 宏没带过去，MASK 那遍 #ifdef SKIN 不成立，
//     画的是 bin 里的**绑定姿势**（1.70 m 站立 A-pose），不是骨骼摆出来的坐姿/走姿；
//     于是白框比真人高半米、还偏一截，看着像"被删掉的 NPC 留在原地"。
//   · uBoneTex —— 骨矩阵纹理不在白名单里，蒙皮也谈不上。
// 白名单这种写法本身就是 bug 源头（加新 uniform 要记得来这里补一行），改成整份共享。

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
    const src = pts.material;
    let mp = this.cache.get(pts.uuid);
    // 源材质被换过（热重载 rig / 切渲染模式）时，旧 mask 还指着旧的 uniforms 对象，
    // 继续用就会画出一个"停在旧姿势"的白框。按 srcMat 校验并重建。
    if (mp && mp.userData.srcMat === src) return mp;
    if (mp) { this.scene.remove(mp); mp.material.dispose(); this.cache.delete(pts.uuid); }
    const mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: POINT_VERT,
      fragmentShader: MASK_FRAG,
      // SKIN 等 define 必须跟着走，否则蒙皮物件的剪影是绑定姿势（见文件头那段注释）
      defines: { ...(src.defines || {}) },
      uniforms: src.uniforms || {},
      depthTest: false, depthWrite: false, transparent: false, blending: THREE.NoBlending,
    });
    mp = new THREE.Points(pts.geometry, mat);
    mp.frustumCulled = false;
    mp.userData.mask = true;
    mp.userData.srcMat = src;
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
