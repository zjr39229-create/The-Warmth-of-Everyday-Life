// USE 姿态构图验收（方案 A：USE.pos.y 抬 20mm）：
//   1) 1280×720 / 960×540 各一张全身图
//   2) 断言：屏幕底边、机身底边都不再溢出视口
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

async function run(w, h, name) {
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
    const half = { x: 38.965, y: 81.455, z: 4.5 }; // 模型毫米
    const mw = ph.phone.matrixWorld.elements;
    const inv = cam.matrixWorldInverse.elements;
    const proj = cam.projectionMatrix.elements;
    const mul = (m, v) => [
      m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12] * v[3],
      m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13] * v[3],
      m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14] * v[3],
      m[3] * v[0] + m[7] * v[1] + m[11] * v[2] + m[15] * v[3],
    ];
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < 8; i++) {
      const v = [(i & 1 ? half.x : -half.x), (i & 2 ? half.y : -half.y), (i & 4 ? half.z : -half.z), 1];
      const world = mul(mw, v);
      const view = mul(inv, world);
      const ndc = mul(proj, view);
      const y = (-ndc[1] / ndc[3] * 0.5 + 0.5) * innerHeight;
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    const rect = document.querySelector('.screen-overlay').getBoundingClientRect();
    return {
      usePosY: +ph.pivot.position.y.toFixed(4),
      screen: { top: +rect.top.toFixed(1), bottom: +rect.bottom.toFixed(1), h: +rect.height.toFixed(1) },
      screenBottomMargin: +(innerHeight - rect.bottom).toFixed(1),
      body: { top: +minY.toFixed(1), bottom: +maxY.toFixed(1), h: +(maxY - minY).toFixed(1) },
      bodyBottomMargin: +(innerHeight - maxY).toFixed(1),
      screenHPercent: +(rect.height / innerHeight * 100).toFixed(1),
      bodyHPercent: +((maxY - minY) / innerHeight * 100).toFixed(1),
    };
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(ROOT, 'screenshots', name) });
  console.log(name, JSON.stringify(r));
  const ok = r.screenBottomMargin >= 0 && r.bodyBottomMargin >= 0;
  console.log(`  ${w}x${h} 底边不溢出: ${ok ? 'PASS' : 'FAIL'}`);
  await page.close();
  return { ...r, ok };
}

const a = await run(1280, 720, 'shot-use-frame-1280.png');
const b = await run(960, 540, 'shot-use-frame-960.png');
await browser.close();
console.log('PASS' in globalThis ? '' : '');
process.exitCode = a.ok && b.ok ? 0 : 1;
