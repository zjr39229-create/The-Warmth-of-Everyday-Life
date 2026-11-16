// U17：俯视看车辆路径；侧视看车身完整性
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'u17');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
try {
  for (const [name, q, wait] of [
    ['top-early', 'noIntro=1&vehicleNow=1&hud=0&pitch=-82&yaw=0', 700],
    ['top-mid', 'noIntro=1&vehicleNow=1&hud=0&pitch=-82&yaw=0', 3200],
    ['side-mid', 'noIntro=1&vehicleNow=1&hud=0&pitch=-8&yaw=12', 3200],
  ]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(BASE + '?' + q, { waitUntil: 'load', timeout: 180000 });
    await page.waitForFunction(() => !!window.__stats && document.getElementById('load')?.style.display === 'none', { timeout: 180000 });
    await page.evaluate(() => { if (window.__vehicle) { window.__vehicle.t0 = null; window.__vehicle.next = 0; } });
    await page.waitForTimeout(wait);
    await page.screenshot({ path: path.join(OUT, name + '.png') });
    const st = await page.evaluate(() => ({ visible: !!window.__vehicle?.pts?.visible, origin: window.__vehicle?.pts?.material?.uniforms?.uOrigin?.value?.toArray?.() }));
    console.log(name, JSON.stringify(st));
    if (errs.length) console.log('errors:', errs.slice(0, 2).join(' | '));
    await page.close();
  }
} finally {
  await browser.close();
}
