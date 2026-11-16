// 光照专项 · 现状基线：同机位截图 + 实测 raf 帧率
// 用法（仓库根目录）：
//   pwsh -NoProfile -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act2-light `
//     -Command "node scenes/act2-noodles/act2-runtime/test/light-baseline.mjs"
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8134/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'light');
fs.mkdirSync(OUT, { recursive: true });

const VIEWS = [
  ['hero', 'pitch=-48&yaw=50.6&freeze=1&hud=0'],
  ['street', 'pitch=-8&yaw=20&freeze=1&hud=0'],
  ['stalls', 'pitch=-2&yaw=40&freeze=1&hud=0'],
];

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
const report = { base: BASE, views: {} };
try {
  for (const [name, q] of VIEWS) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(BASE + '?' + q, { waitUntil: 'load', timeout: 180000 });
    const renderer = await page.evaluate(() => {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      if (!gl) return 'NO_WEBGL';
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
    });
    if (!/NVIDIA|RTX|GeForce/i.test(renderer)) throw new Error('不是 NVIDIA GPU：' + renderer);
    await page.waitForFunction(
      () => !!window.__stats && document.getElementById('load')?.style.display === 'none',
      { timeout: 180000 }
    );
    // 自己的 raf 计数（不依赖 HUD 文本）
    const fps = await page.evaluate(() => new Promise((res) => {
      let n = 0; const t0 = performance.now();
      const tick = () => {
        n++;
        if (performance.now() - t0 < 1500) requestAnimationFrame(tick);
        else res(n / ((performance.now() - t0) / 1000));
      };
      requestAnimationFrame(tick);
    }));
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const file = path.join(OUT, `before-${name}.png`);
    await page.screenshot({ path: file });
    const stats = await page.evaluate(() => ({ ...window.__stats, cam: {
      eye: window.__act2.view.eye.toArray().map((v) => +v.toFixed(3)),
      yaw: +window.__act2.view.yaw.toFixed(3), pitch: +window.__act2.view.pitch.toFixed(3),
      fov: window.__act2.view.fov } }));
    report.views[name] = { fps: +fps.toFixed(1), file: path.relative(ROOT, file), stats, errs };
    console.log(`[baseline] ${name}: ${fps.toFixed(1)} fps → ${file}`);
    await page.close();
  }
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(OUT, 'baseline.json'), JSON.stringify(report, null, 2));
console.log('[baseline] report →', path.join(OUT, 'baseline.json'));
