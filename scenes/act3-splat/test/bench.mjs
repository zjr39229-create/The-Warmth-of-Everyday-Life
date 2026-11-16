// 帧率基准：?bench=1 会在标题阶段保持主循环运行（DOF+bloom+rays 全开）。
// 用法：node test/bench.mjs [1280x720]
// 通过全局串行锁跑：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act3 `
//        -Command "cd 'E:\Integration\scenes\act3-splat'; node test/bench.mjs 1280x720"
import { createRequire } from 'node:module';
const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT3_URL || 'http://127.0.0.1:8123/scenes/act3-splat/viewer.html';
const SIZE = (process.argv[2] || '1280x720').split('x').map(Number);

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
try {
  const page = await browser.newPage({ viewport: { width: SIZE[0], height: SIZE[1] } });
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await page.goto(BASE + '?bench=1&hud=0&dprMax=1', { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(
    () => { const p = document.getElementById('pick'); return p && getComputedStyle(p).display === 'none'; },
    null,
    { timeout: 180000 }
  );
  const gpu = await page.evaluate(() => {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
  });
  await page.waitForTimeout(1200); // 预热
  const fps = await page.evaluate(() => new Promise((resolve) => {
    const t0 = performance.now();
    let n = 0, worst = 0, last = t0;
    const f = () => {
      const now = performance.now();
      const dt = now - last; last = now;
      if (n > 8) worst = Math.max(worst, dt);
      n++;
      if (now - t0 < 5000) requestAnimationFrame(f);
      else resolve({
        fps: +((n * 1000) / (now - t0)).toFixed(1),
        worstFrameMs: +worst.toFixed(1),
        canvas: [document.getElementById('c').width, document.getElementById('c').height],
        phase: window.__act3?.state?.phase,
        t: +(window.__act3?.state?.t || 0).toFixed(1),
      });
    };
    requestAnimationFrame(f);
  }));
  console.log('BENCH', JSON.stringify({ size: SIZE, gpu, ...fps, errors: errs.slice(0, 4) }));
} finally {
  await browser.close();
}
