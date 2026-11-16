// U21 四帧：按 intro.t0 精确等 t≈0.2 / 1.5 / 3.0 / 4.8
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'u21');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(BASE + '?hud=0&pitch=-40&yaw=48', { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => !!window.__stats && window.__act2?.intro?.t0, { timeout: 180000 });
  for (const [target, name] of [[0.2, 'u21-t000'], [1.5, 'u21-t150'], [3.0, 'u21-t300'], [4.8, 'u21-t500']]) {
    await page.waitForFunction((tt) => window.__act2?.intro?.t0 && (performance.now() - window.__act2.intro.t0) / 1000 >= tt, target, { timeout: 20000, polling: 20 });
    await page.screenshot({ path: path.join(OUT, name + '.png') });
    const st = await page.evaluate(() => ({ t: window.__act2?.intro?.t0 ? (performance.now() - window.__act2.intro.t0) / 1000 : null, active: window.__act2?.intro?.active }));
    console.log(name, JSON.stringify(st));
  }
  if (errs.length) console.log('errors:', errs.slice(0, 3).join(' | '));
  await page.close();
} finally {
  await browser.close();
}
