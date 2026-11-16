// USE 姿态构图测量：屏幕/机身到视口四边的余量，以及两个修正方案的量化差异。
// 用法：node test/measure-use.mjs
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL_BASE = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?dpr=1&glass=0';

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});

async function measure(w, h) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await page.goto(URL_BASE, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 120000 });
  const r = await page.evaluate(async () => {
    const T = window.__TEST;
    T.hideUI();
    T.skipFade();
    T.phone.setRaise(1);
    T.phone.raise = 1;
    T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, -0.62);
    await T.waitFrames(3);
    T.phone.toggleUse();
    await T.waitFrames(20);

    const ph = T.phone;
    const cam = ph.camera;
    cam.updateMatrixWorld();
    ph.phone.updateWorldMatrix(true, false);

    // 手工投影：局部包围盒 8 角 → 世界 → NDC → CSS px
    // 注意：几何顶点是毫米单位、phone 根节点 scale 0.001，所以喂进去的角点也必须用毫米。
    const mm = 1;
    const half = { x: 38.965 * mm, y: 81.455 * mm, z: 4.5 * mm };
    const mw = ph.phone.matrixWorld.elements;
    const inv = cam.matrixWorldInverse.elements;
    const proj = cam.projectionMatrix.elements;
    const mul = (m, v) => [
      m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12] * v[3],
      m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13] * v[3],
      m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14] * v[3],
      m[3] * v[0] + m[7] * v[1] + m[11] * v[2] + m[15] * v[3],
    ];
    let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
    for (let i = 0; i < 8; i++) {
      const v = [(i & 1 ? half.x : -half.x), (i & 2 ? half.y : -half.y), (i & 4 ? half.z : -half.z), 1];
      const world = mul(mw, v);
      const view = mul(inv, world);
      const ndc = mul(proj, view);
      const x = (ndc[0] / ndc[3] * 0.5 + 0.5) * innerWidth;
      const y = (-ndc[1] / ndc[3] * 0.5 + 0.5) * innerHeight;
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    }

    const el = document.querySelector('.screen-overlay');
    const rect = el.getBoundingClientRect();
    const fov = cam.fov;
    const dist = ph.focusDistance;
    const pxPerM = innerHeight / (2 * dist * Math.tan((fov * Math.PI) / 360));
    return {
      viewport: [innerWidth, innerHeight],
      fov, dist: +dist.toFixed(4), pxPerM: +pxPerM.toFixed(1),
      usePosY: +ph.pivot.position.y.toFixed(4),
      screen: { top: +(rect.top).toFixed(1), bottom: +(rect.bottom).toFixed(1), left: +(rect.left).toFixed(1), right: +(rect.right).toFixed(1), h: +(rect.height).toFixed(1), w: +(rect.width).toFixed(1) },
      screenBottomMargin: +(innerHeight - rect.bottom).toFixed(1),
      screenTopMargin: +(rect.top).toFixed(1),
      screenHPercent: +(rect.height / innerHeight * 100).toFixed(1),
      body: { top: +minY.toFixed(1), bottom: +maxY.toFixed(1), left: +minX.toFixed(1), right: +maxX.toFixed(1), h: +(maxY - minY).toFixed(1) },
      bodyBottomMargin: +(innerHeight - maxY).toFixed(1),
      bodyTopMargin: +minY.toFixed(1),
      bodyHPercent: +((maxY - minY) / innerHeight * 100).toFixed(1),
    };
  });
  await page.close();
  return r;
}

const a = await measure(1280, 720);
const b = await measure(960, 540);
console.log('1280x720:', JSON.stringify(a, null, 1));
console.log('960x540 :', JSON.stringify(b, null, 1));

// 方案量化
for (const m of [a, b]) {
  const [w, h] = m.viewport;
  const over = Math.max(0, m.body.bottom - h);
  const shiftPx = -over; // 机身底边对齐视口底边需要的上移像素（负数=上移）
  const shiftM = over / m.pxPerM;
  const newTop = m.body.top - over;
  // 方案 B：距离 0.17 → 0.175
  const scale = m.dist / 0.175;
  console.log(`--- ${w}x${h} ---`);
  console.log(`  现状: 屏底余量 ${m.screenBottomMargin}px / 机身底溢出 ${-m.bodyBottomMargin}px / 机身占屏高 ${m.bodyHPercent}% / 屏占屏高 ${m.screenHPercent}%`);
  console.log(`  A 抬 USE.pos.y: 上移 ${(-shiftPx).toFixed(1)}px = ${(-shiftM * 1000).toFixed(1)}mm; 机身顶 ${m.body.top} → ${newTop.toFixed(1)}px; 屏幕占屏高不变 ${m.screenHPercent}%`);
  console.log(`  B 距离 0.17→0.175: 整体缩小 ${((1 - scale) * 100).toFixed(1)}%; 机身占屏高 ${m.bodyHPercent}% → ${(m.bodyHPercent * scale).toFixed(1)}%; 屏占屏高 ${m.screenHPercent}% → ${(m.screenHPercent * scale).toFixed(1)}%; 机身底剩余 ${(m.bodyBottomMargin + m.body.h * (1 - scale) * (m.body.bottom > h ? 0 : 1)).toFixed(1)}px`);
}
await browser.close();
