// 背景明度采样器（第一幕专用，给 shared/subtitle-core.js 的明度自适应用）
//
// 做法：把后处理最后一道 finalMat（已经过曝光/调色/淡入的最终画面）渲染到一张
// 24×14 的 RGBA8 小 RT，readPixels 读回来算亮度网格。字幕按它所在屏幕位置查网格。
//
// 为什么不用场景 HDR RT：字幕叠在**最终成片**上，可读性取决于成片的明度（含雾/泛光/量化），
// 不是场景原始 HDR 亮度。finalMat 的 uniforms 在上一帧 post.render 里已写好，所以这里复用
// 上一帧的成片（**延迟 1 帧**，肉眼不可察）。
//
// 铁律（性能/纪律）
//   · 限流 **5Hz**（REFRESH_MS=200ms）—— 每帧读回会把 GPU→CPU 同步变成瓶颈；
//   · 只在字幕存在时被 core 调用（core 的 _applyTone 每 0.2s 一次）；
//   · 失败静默降级成常量 0.5（不崩、不阻塞 rAF）；?luma=0 由 App 决定不装本采样器。
import * as THREE from 'three';

const GRID_W = 24;
const GRID_H = 14;
export const REFRESH_MS = 200;          // 5Hz 上限
const MAX_FAIL = 30;                    // 连续失败上限（超过退化成常量）

/** 从 post 里找"最终成片"材质与全屏 quad（兼容 render-visual 的命名重构） */
function resolveFinalPass(post) {
  if (!post) return null;
  const mat = post.finalMat || post.finalMaterial || post.material || null;
  const quad = post.quad || null;
  const scene = post.quadScene || post.fullscreenScene || null;
  const camera = post.quadCamera || post.fullscreenCamera || null;
  if (!mat || !quad || !scene || !camera) return null;
  return { mat, quad, scene, camera };
}

/** 材质的颜色来源：优先上一帧合成图，其次任意 sampler2D 贴图 */
function resolveSourceTexture(mat) {
  const u = mat && mat.uniforms;
  if (!u) return null;
  for (const key of ['tComposite', 'tScene', 'tColor', 'tInput', 'tDiffuse']) {
    const v = u[key] && u[key].value;
    if (v && v.isTexture) return v;
  }
  for (const key of Object.keys(u)) {
    const v = u[key] && u[key].value;
    if (v && v.isTexture) return v;
  }
  return null;
}

/**
 * @param {object} deps
 *  renderer  three WebGLRenderer
 *  post      act1 的 Post 实例（读 finalMat / quad / quadScene / quadCamera）
 * @returns {(x:number, y:number) => number} 屏幕 CSS 像素 → 0..1 明度（失败返回 0.5）
 */
export function createLumaSampler({ renderer, post } = {}) {
  const pass = resolveFinalPass(post);
  if (!renderer || !pass || !pass.mat.uniforms) return null;

  let rt = null;
  let buf = null;
  let grid = null;
  let last = -1e9;
  let failed = 0;
  let shown = 0;
  let inFlight = false;
  let disposed = false;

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
    if (disposed || inFlight || !ensure()) return false;
    if (!resolveSourceTexture(pass.mat)) return false;   // 第一帧还没有成片
    const r = renderer;
    const prevTarget = r.getRenderTarget();
    const prevAutoClear = r.autoClear;
    const prevMaterial = pass.quad.material;
    try {
      pass.quad.material = pass.mat;
      r.setRenderTarget(rt);
      r.render(pass.scene, pass.camera);
      inFlight = true;
      r.readRenderTargetPixelsAsync(rt, 0, 0, GRID_W, GRID_H, buf).then(() => {
        if (disposed) return;
        for (let i=0; i<grid.length; i++) {
          const o = i*4;
          grid[i] = (.2126*buf[o]+.7152*buf[o+1]+.0722*buf[o+2])/255;
        }
        shown++;
      }).catch(() => { failed++; }).finally(() => {
        inFlight = false;
        if (disposed) rt?.dispose();
      });
    } catch (e) {
      inFlight = false;
      failed++;
      return false;
    } finally {
      pass.quad.material = prevMaterial;
      r.setRenderTarget(prevTarget);
      r.autoClear = prevAutoClear;
    }
    return true;
  };

  const sample = (x, y) => {
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    if (now - last >= REFRESH_MS) {       // 5Hz 限流：绝不在每帧里 readPixels
      last = now;
      refresh();
    }
    if (!shown || !grid || failed > MAX_FAIL) return 0.5;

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

  sample.snapshot = () => ({ gridW: GRID_W, gridH: GRID_H, hz: 1000 / REFRESH_MS, failed, shown, last: +last.toFixed(1) });
  sample.dispose = () => {
    disposed = true;
    if (!inFlight) rt?.dispose();
  };
  return sample;
}
