// 车辆驶过：?vehicleNow=1 强制一辆，拍两张（后街视角）
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'vehicle');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(BASE + '?hud=0&pitch=-6&yaw=18&vehicleNow=1', { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => !!window.__stats && document.getElementById('load')?.style.display === 'none', { timeout: 180000 });
  await page.waitForFunction(() => !window.__act2?.intro || window.__act2.intro.active === false, { timeout: 20000 });
  await page.evaluate(() => { if (window.__vehicle) { window.__vehicle.t0 = null; window.__vehicle.next = 0; } });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(OUT, 'vehicle-a.png') });
  const st = await page.evaluate(() => ({ visible: !!window.__vehicle?.pts?.visible, t0: window.__vehicle?.t0 }));
  console.log('vehicle state:', JSON.stringify(st));
  await page.waitForTimeout(1400);
  await page.screenshot({ path: path.join(OUT, 'vehicle-b.png') });
  if (errs.length) console.log('errors:', errs.slice(0, 3).join(' | '));
  await page.close();
} finally {
  await browser.close();
}
