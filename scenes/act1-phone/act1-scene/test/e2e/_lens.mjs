// test/e2e/_lens.mjs —— R16 全局 lens 坐标换算（QA 像素断言专用）
//
// 背景（R16 phone-visual 上线全局鱼眼：`#lens-stage` + SVG feDisplacementMap）：
//   · `device.screenQuad()` / `device.screenRect` / `screen.snapshot()` / DOM 布局仍是 **lens 前的逻辑坐标**；
//   · 截图（page.screenshot）是 **lens 变换后的视觉坐标**；
//   · 纯数值断言（normalHorizontalDeg / leftRightRatio / |centerDx| / 面积比 / brightness 等）用逻辑坐标/快照即可，
//     不需要换算；只有「在截图里按坐标找像素/几何位置」需要换算。
//
// 映射方向（已由 QA 短探针 `_work/act1-rework/verify/round16/qa/lens-probe-*` 实测，5 个纯色标记平均误差 0.68px）：
//   截图视觉坐标 = post.lensInversePoint(逻辑坐标)    ← 逻辑 DOM 元素在截图中的位置（feDisplacementMap 采样语义）
//   逻辑坐标     = post.lensMapPoint(截图视觉坐标)    ← 截图某像素对应回未滤波 DOM 的坐标
//   （注意：这是与 phone-visual 口头通知相反的实测方向；`lensMapPoint` 是「屏幕→源」，不是「逻辑→视觉」。）
//
// 回退：`post.lens.global === false` / lens 未安装时映射退化为恒等；本 helper 自动处理。
//
// 用法：
//   import { logicalToScreenshot, logicalRectToScreenshot, lensInfo } from './_lens.mjs';
//   const p = await logicalToScreenshot(page, rect.x + rect.w / 2, rect.y + rect.h / 2);
//   const box = await logicalRectToScreenshot(page, quadBBox);
//   // 若要给原生 clientX/Y 事件命中逻辑元素：直接用逻辑坐标（事件坐标系=DOM 布局坐标系），不要用视觉坐标。
export async function lensInfo(page) {
  return page.evaluate(() => {
    const post = window.__TEST && window.__TEST.post;
    if (!post || typeof post.lensParams !== 'function') return { available: false, global: false, params: null };
    const p = post.lensParams();
    const global = !!(p && p.global !== false && post.lens && post.lens.global !== false);
    return { available: true, global, params: p };
  }).catch(() => ({ available: false, global: false, params: null }));
}

/** 逻辑坐标（lens 前 DOM/快照坐标）→ 截图视觉坐标（px）。lens 关闭/不可用时恒等。 */
export async function logicalToScreenshot(page, x, y) {
  return page.evaluate(([x, y]) => {
    const post = window.__TEST && window.__TEST.post;
    if (!post || typeof post.lensInversePoint !== 'function' || !post.lens || post.lens.global === false) {
      return { x, y, mapped: false };
    }
    const p = post.lensInversePoint(x, y);
    return { x: p.x, y: p.y, mapped: true };
  }, [x, y]).catch(() => ({ x, y, mapped: false }));
}

/** 截图视觉坐标（px）→ 逻辑坐标（lens 前 DOM/快照坐标）。lens 关闭/不可用时恒等。 */
export async function screenshotToLogical(page, x, y) {
  return page.evaluate(([x, y]) => {
    const post = window.__TEST && window.__TEST.post;
    if (!post || typeof post.lensMapPoint !== 'function' || !post.lens || post.lens.global === false) {
      return { x, y, mapped: false };
    }
    const p = post.lensMapPoint(x, y);
    return { x: p.x, y: p.y, mapped: true };
  }, [x, y]).catch(() => ({ x, y, mapped: false }));
}

/**
 * 逻辑矩形（如 device.screenRect）→ 截图视觉外接矩形（四角映射后取 bbox）。
 * @returns {{x:number,y:number,w:number,h:number,mapped:Array}}
 */
export async function logicalRectToScreenshot(page, rect) {
  const pts = [
    [rect.x, rect.y],
    [rect.x + rect.w, rect.y],
    [rect.x + rect.w, rect.y + rect.h],
    [rect.x, rect.y + rect.h],
  ];
  const mapped = await page.evaluate((pts) => {
    const post = window.__TEST && window.__TEST.post;
    const useLens = !!(post && typeof post.lensInversePoint === 'function' && post.lens && post.lens.global !== false);
    return pts.map(([x, y]) => (useLens ? post.lensInversePoint(x, y) : { x, y }));
  }, pts).catch(() => pts.map(([x, y]) => ({ x, y })));
  const xs = mapped.map((p) => p.x), ys = mapped.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y, mapped };
}

/**
 * 逻辑矩形中心 → 截图视觉中心（用于「按中心点取像素」类断言）。
 */
export async function logicalCenterToScreenshot(page, rect) {
  return logicalToScreenshot(page, rect.x + rect.w / 2, rect.y + rect.h / 2);
}

export default { lensInfo, logicalToScreenshot, screenshotToLogical, logicalRectToScreenshot, logicalCenterToScreenshot };
