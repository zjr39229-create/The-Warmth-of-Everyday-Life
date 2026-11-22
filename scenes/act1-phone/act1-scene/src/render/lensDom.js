/**
 * R16-V：全局 DOM lens pass（#lens-stage + SVG displacement filter）。
 *
 * 目标：鱼眼是**全局最高后处理**——把页面所有视觉层（#view WebGL、#phone canvas、
 * .screen-overlay / 玻璃 / 灰尘 / 字幕等 DOM）包进单一 #lens-stage，并对其应用一份
 * SVG feDisplacementMap，使用与 final shader 完全相同的镜头映射（k1/k2/scale）。
 * 主 WebGL final 在全局模式下不再 warp（post.lens.global = true），避免双畸变。
 *
 * 黑边：不画圆角矩形；DOM filter 在源图之外产生透明，stage 背景 #000 自然露出，
 * 于是矩形四边被鱼眼拉弯后自然形成黑边。
 *
 * 映射定义（与 shader 一致，屏幕归一坐标，y 向下）：
 *   aspect = W/H
 *   c0 = ((u-0.5)*aspect, (v-0.5))
 *   f  = 1 + k1*|c0|² + k2*|c0|⁴
 *   src = 0.5 + c0 * f * scale / vec2(aspect,1)   （x 要除回 aspect）
 *
 * 【方向语义（务必按此理解，R16 口径更正）】
 *   lensMapUV(u,v)     = 视觉/屏幕输出坐标 → 源采样坐标（= WebGL final 的 duv；也用于"截图→DOM 逻辑"）
 *   lensInverseUV(q)   = DOM 逻辑/源坐标 → 视觉屏幕坐标（用于"DOM 逻辑→截图"、逻辑点在屏幕上的位置）
 *   SVG feDisplacementMap 在输出 u 处采样源 s=lensMapUV(u)，故 DOM 源 q 显示在屏幕 u=lensInverseUV(q)。
 */
const NS = 'http://www.w3.org/2000/svg';

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

/** 与 shader 完全一致的映射（屏幕归一坐标，y 向下） */
export function lensMapUV(post, u, v) {
  const { k1, k2, scale } = post.lens;
  const W = post.baseWidth || 1280;
  const H = post.baseHeight || 720;
  const aspect = Math.max(0.3, W / H);
  const cx = (u - 0.5) * aspect;
  const cy = v - 0.5;
  const r2 = cx * cx + cy * cy;
  const f = 1 + k1 * r2 + k2 * r2 * r2;
  return {
    x: 0.5 + (cx * f * scale) / aspect,
    y: 0.5 + cy * f * scale,
  };
}

/** 逆映射：屏幕（滤后）归一坐标 → 未滤波 DOM 坐标（指针补偿用；不动点迭代） */
export function lensInverseUV(post, u, v) {
  let pu = u, pv = v;
  for (let i = 0; i < 24; i++) {
    const f = lensMapUV(post, pu, pv);
    const du = f.x - u, dv = f.y - v;
    pu -= du; pv -= dv;
    if (Math.abs(du) < 1e-5 && Math.abs(dv) < 1e-5) break;
  }
  return { x: clamp01(pu), y: clamp01(pv) };
}

/**
 * 安装全局 lens pass。幂等；返回 controller（可 update/dispose/disable）。
 * 只应在 DOM 可用时调用（浏览器）；node 单测/无 DOM 环境直接跳过。
 */
export function installDomLens({ post, doc = typeof document !== 'undefined' ? document : null, win = typeof window !== 'undefined' ? window : null } = {}) {
  if (!post || !doc || !win || !doc.body) return null;
  if (post._domLens) return post._domLens;

  const body = doc.body;
  // 1) stage：包住所有视觉层；黑底 + 裁切（自然黑边来自源外透明）
  let stage = doc.getElementById('lens-stage');
  if (!stage) {
    stage = doc.createElement('div');
    stage.id = 'lens-stage';
    stage.style.cssText = [
      'position:fixed', 'left:0', 'top:0', 'width:100%', 'height:100%',
      'overflow:hidden', 'background:#000', 'z-index:0',
    ].join(';');
    body.insertBefore(stage, body.firstChild);
  }
  // 2) SVG filter defs（放在 stage 外，避免被自身滤镜影响）
  let svg = doc.getElementById('lens-svg');
  if (!svg) {
    svg = doc.createElementNS(NS, 'svg');
    svg.id = 'lens-svg';
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;pointer-events:none;';
    body.appendChild(svg);
  }
  svg.innerHTML = `
    <defs>
      <filter id="lens-fisheye" x="0" y="0" width="100%" height="100%"
              filterUnits="objectBoundingBox" primitiveUnits="userSpaceOnUse"
              color-interpolation-filters="sRGB">
        <feImage id="lens-map" result="lensMap" x="0" y="0" width="100%" height="100%" preserveAspectRatio="none"/>
        <feDisplacementMap id="lens-disp" in="SourceGraphic" in2="lensMap" scale="1"
              xChannelSelector="R" yChannelSelector="G"/>
      </filter>
    </defs>`;
  const mapEl = svg.querySelector('#lens-map');
  const dispEl = svg.querySelector('#lens-disp');

  // 3) 把现有视觉层移入 stage（boot/start/debug/svg 保持平直，仅游戏画面走 lens）
  const KEEP_OUT = new Set(['lens-stage', 'lens-svg', 'boot', 'start', 'debug']);
  const adopt = (el) => {
    if (!el || el.nodeType !== 1) return;
    if (KEEP_OUT.has(el.id)) return;
    const tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK' || tag === 'SVG') return;
    if (el.parentElement === stage) return;
    stage.appendChild(el);
  };
  for (const el of Array.from(body.children)) adopt(el);
  // 动态创建的 overlay（phone/screen/glass/dust/subtitles）自动收编，保持单一 wrapper
  const mo = new win.MutationObserver((records) => {
    for (const r of records) for (const node of r.addedNodes) adopt(node);
  });
  mo.observe(body, { childList: true });

  // 4) 位移贴图：屏幕归一映射 → 像素位移，编码到 RGBA
  const mapCanvas = doc.createElement('canvas');
  const mapCtx = mapCanvas.getContext('2d', { willReadFrequently: false });
  let lastMap = null;
  const rebuildMap = () => {
    const W = Math.max(2, Math.round(stage.clientWidth || win.innerWidth || 1280));
    const H = Math.max(2, Math.round(stage.clientHeight || win.innerHeight || 720));
    post.baseWidth = W; post.baseHeight = H;
    // 贴图分辨率：保持平滑径向映射即可，1/2 屏幕（上限 1400/1000）够用
    const mw = Math.max(64, Math.min(1600, Math.round(W)));
    const mh = Math.max(64, Math.min(1200, Math.round(H)));
    mapCanvas.width = mw; mapCanvas.height = mh;
    const img = mapCtx.createImageData(mw, mh);
    const data = img.data;
    const P = post.lensParams();
    let maxDisp = 1e-3;
    const scaleUV = 1 / Math.max(mw, mh); // unused placeholder
    // 先算最大位移，统一 feDisplacementMap 的 scale（px）
    const dispX = new Float32Array(mw * mh);
    const dispY = new Float32Array(mw * mh);
    for (let my = 0; my < mh; my++) {
      for (let mx = 0; mx < mw; mx++) {
        const u = (mx + 0.5) / mw, v = (my + 0.5) / mh;
        const s = lensMapUV(post, u, v);
        const dx = (s.x - u) * W;
        const dy = (s.y - v) * H;
        dispX[my * mw + mx] = dx;
        dispY[my * mw + mx] = dy;
        const a = Math.max(Math.abs(dx), Math.abs(dy));
        if (a > maxDisp) maxDisp = a;
      }
    }
    const scalePx = 2 * maxDisp;
    let k = 0;
    for (let my = 0; my < mh; my++) {
      for (let mx = 0; mx < mw; mx++) {
        const dx = dispX[my * mw + mx];
        const dy = dispY[my * mw + mx];
        data[k] = Math.round(clamp01(0.5 + dx / scalePx) * 255);
        data[k + 1] = Math.round(clamp01(0.5 + dy / scalePx) * 255);
        data[k + 2] = 128;
        data[k + 3] = 255;
        k += 4;
      }
    }
    mapCtx.putImageData(img, 0, 0);
    const dataUrl = mapCanvas.toDataURL('image/png');
    mapEl.setAttribute('href', dataUrl);
    mapEl.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', dataUrl);
    dispEl.setAttribute('scale', String(scalePx.toFixed(3)));
    lastMap = { W, H, mw, mh, maxDispPx: +maxDisp.toFixed(2), scalePx: +scalePx.toFixed(2), k1: P.k1, k2: P.k2, scale: P.scale, aspect: +(W / H).toFixed(4) };
    return lastMap;
  };

  const controller = {
    stage,
    svg,
    enabled: true,
    lastMap: null,
    update() { if (!controller.enabled) return null; const m = rebuildMap(); controller.lastMap = m; return m; },
    setEnabled(on) {
      controller.enabled = !!on;
      stage.style.filter = controller.enabled ? 'url(#lens-fisheye)' : 'none';
      post.lens.global = controller.enabled;
      return controller.enabled;
    },
    /** 视觉/截图像素 → DOM 逻辑像素（截图取样换算；q = lensMapUV(u)） */
    toDomPoint(x, y) {
      const W = stage.clientWidth || win.innerWidth, H = stage.clientHeight || win.innerHeight;
      const p = lensMapUV(post, x / W, y / H);
      return { x: p.x * W, y: p.y * H };
    },
    /** DOM 逻辑像素 → 视觉/屏幕像素（逻辑点在屏幕上的位置；u = lensInverseUV(q)） */
    toScreenPoint(x, y) {
      const W = stage.clientWidth || win.innerWidth, H = stage.clientHeight || win.innerHeight;
      const p = lensInverseUV(post, x / W, y / H);
      return { x: p.x * W, y: p.y * H };
    },
    dispose() {
      mo.disconnect();
      stage.style.filter = 'none';
      post.lens.global = false;
      post._domLens = null;
    },
  };
  controller.update();
  stage.style.filter = 'url(#lens-fisheye)';
  post.lens.global = true;
  post._domLens = controller;
  // resize：重建位移贴图（resize 不是每帧操作）
  let resizeTimer = 0;
  const onResize = () => {
    if (resizeTimer) return;
    resizeTimer = win.requestAnimationFrame(() => { resizeTimer = 0; controller.update(); });
  };
  win.addEventListener('resize', onResize, { passive: true });
  post._domLensResize = onResize;
  return controller;
}

/** 调试/QA：全局 lens pass 的可读快照（无 DOM 时 null） */
export function domLensSnapshot(post) {
  const c = post && post._domLens;
  return c ? { enabled: c.enabled, filter: c.stage.style.filter, map: c.lastMap, stage: [c.stage.clientWidth, c.stage.clientHeight] } : null;
}
