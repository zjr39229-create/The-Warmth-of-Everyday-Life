// 默认机位（不 freeze 也行，但用 freeze 保确定性）抓桌面道具清晰度
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'clarity');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
try {
  for (const [name, q] of [
    ['props-default', 'pitch=-48&yaw=50.6&freeze=1&hud=0'],
    ['props-zoom', 'pitch=-46&yaw=49&freeze=1&hud=0&fov=28'],
  ]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(BASE + '?' + q, { waitUntil: 'load', timeout: 180000 });
    await page.waitForFunction(() => !!window.__stats && document.getElementById('load')?.style.display === 'none', { timeout: 180000 });
    await page.evaluate(() => new Promise((res) => { let n = 0; const f = () => { if (++n >= 8) res(); else requestAnimationFrame(f); }; requestAnimationFrame(f); }));
    await page.screenshot({ path: path.join(OUT, name + '.png') });
    console.log(name, 'ok');
    if (errs.length) console.log('  errors:', errs.slice(0, 3).join(' | '));
    await page.close();
  }
} finally {
  await browser.close();
}
