// 背景明度采样器（第一幕专用，给 shared/subtitle-core.js 的明度自适应用）
//
// 做法：把后处理最后一道 finalMat（已经过曝光/调色/淡入的最终画面）渲染到一张
// 24×14 的 RGBA8 小 RT，readPixels 读回来算亮度网格。字幕按它所在屏幕位置查网格。
//
// 为什么不用场景 HDR RT：字幕叠在**最终成片**上，可读性取决于成片的明度（含雾/泛光/量化），
// 不是场景原始 HDR 亮度。finalMat 的 uniforms 在上一帧 post.render 里已写好，所以这里复用
// 上一帧的成片（延迟 1 帧，肉眼不可察）。
//
// 成本：24×14=336 px 的一次全屏 quad + 一次同步 readPixels，内部限流 5Hz，
// 且只有字幕存在时才会被调用。?luma=0 可整体关闭（退化成常量 0.5）。
import * as THREE from 'three';

const GRID_W = 24;
const GRID_H = 14;
const REFRESH_MS = 200;

/**
 * @param {object} deps
 *  renderer  three WebGLRenderer
 *  post      act1 的 Post 实例（读 finalMat / quad / quadScene / quadCamera）
 * @returns {(x:number, y:number) => number} 屏幕 CSS 像素 → 0..1 明度
 */
export function createLumaSampler({ renderer, post } = {}) {
  if (!renderer || !post || !post.finalMat || !post.quad) return null;

  let rt = null;
  let buf = null;
  let grid = null;
  let last = -1e9;
  let failed = 0;

  const ensure = () => {
    if (rt) return true;
    try {
      rt = new THREE.WebGLRenderTarget(GRID_W, GRID_H, {
        type: THREE.UnsignedByteType,
        format: THREE.RGBAFormat,
        depthBuffer: false,
        stencilBuffer: false,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
      });
      rt.texture.generateMipmaps = false;
      buf = new Uint8Array(GRID_W * GRID_H * 4);
      grid = new Float32Array(GRID_W * GRID_H);
      return true;
    } catch (e) {
      rt = null;
      return false;
    }
  };

  const refresh = () => {
    if (!ensure()) return false;
    const u = post.finalMat.uniforms;
    if (!u.tComposite || !u.tComposite.value) return false;   // 第一帧还没有成片
    const r = renderer;
    const prevTarget = r.getRenderTarget();
    const prevAutoClear = r.autoClear;
    const prevMaterial = post.quad.material;
    try {
      post.quad.material = post.finalMat;
      r.setRenderTarget(rt);
      r.render(post.quadScene, post.quadCamera);
      r.readRenderTargetPixels(rt, 0, 0, GRID_W, GRID_H, buf);
    } catch (e) {
      failed++;
      return false;
    } finally {
      post.quad.material = prevMaterial;
      r.setRenderTarget(prevTarget);
      r.autoClear = prevAutoClear;
    }
    // readPixels 原点在左下；grid 行 0 = 画面底部
    for (let i = 0; i < GRID_W * GRID_H; i++) {
      const o = i * 4;
      grid[i] = (0.2126 * buf[o] + 0.7152 * buf[o + 1] + 0.0722 * buf[o + 2]) / 255;
    }
    return true;
  };

  return (x, y) => {
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    if (now - last >= REFRESH_MS) {
      last = now;
      refresh();
    }
    if (!grid || failed > 30) return 0.5;

    const W = (typeof window !== 'undefined' ? window.innerWidth : 1280) || 1;
    const H = (typeof window !== 'undefined' ? window.innerHeight : 720) || 1;
    const gx = Math.min(GRID_W - 1, Math.max(0, Math.round((x / W) * (GRID_W - 1))));
    const gy = Math.min(GRID_H - 1, Math.max(0, Math.round((1 - y / H) * (GRID_H - 1))));

    // 3×3 邻域平均：字幕一般 100px 高，单格太锐会把背后的窗棂当背景
    let sum = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const px = gx + dx, py = gy + dy;
        if (px < 0 || px >= GRID_W || py < 0 || py >= GRID_H) continue;
        sum += grid[py * GRID_W + px];
        n++;
      }
    }
    return n ? sum / n : 0.5;
  };
}
