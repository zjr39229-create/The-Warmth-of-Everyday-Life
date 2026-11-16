// U15 漂移验证：同机位拍两帧（间隔 400ms），量近景/远景运动量
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'u15');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
try {
  for (const [name, q] of [
    ['drift-new', 'noIntro=1&hud=0&pitch=-40&yaw=48'],
    ['drift-x4', 'noIntro=1&hud=0&pitch=-40&yaw=48&drift=4'],
  ]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?' + q, { waitUntil: 'load', timeout: 180000 });
    await page.waitForFunction(() => !!window.__stats && document.getElementById('load')?.style.display === 'none', { timeout: 180000 });
    await page.evaluate(() => new Promise((r) => { let n = 0; const f = () => (++n >= 5 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(OUT, name + '-a.png') });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, name + '-b.png') });
    await page.close();
  }
} finally {
  await browser.close();
}
