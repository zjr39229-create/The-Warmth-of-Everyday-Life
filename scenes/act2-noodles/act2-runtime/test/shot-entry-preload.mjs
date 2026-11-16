// 验证：预载期间入场不播；收到外壳 activate 后才从黑场开始
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'entry');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(BASE + '?preload=1&hud=0&pitch=-48&yaw=50.6', { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => !!window.__stats, { timeout: 180000 });
  await page.waitForTimeout(6000);
  const before = await page.evaluate(() => ({ active: window.__act2?.intro?.active, started: window.__act2?.intro?.started, done: window.__act2?.intro?.done, time: window.__act2?.state?.time }));
  console.log('preload 6s:', JSON.stringify(before));

  await page.evaluate(() => window.postMessage({ v: 1, type: 'activate', act: 'act2' }, '*'));
  await page.waitForTimeout(1500);
  const mid = await page.evaluate(() => ({ active: window.__act2?.intro?.active, started: window.__act2?.intro?.started, done: window.__act2?.intro?.done, time: window.__act2?.state?.time }));
  console.log('activate+1.5s:', JSON.stringify(mid));
  await page.screenshot({ path: path.join(OUT, 'entry-activate-150.png') });

  await page.waitForTimeout(4300);
  const after = await page.evaluate(() => ({ active: window.__act2?.intro?.active, done: window.__act2?.intro?.done }));
  console.log('activate+5.8s:', JSON.stringify(after));
  await page.screenshot({ path: path.join(OUT, 'entry-activate-580.png') });
  await page.close();
} finally {
  await browser.close();
}
