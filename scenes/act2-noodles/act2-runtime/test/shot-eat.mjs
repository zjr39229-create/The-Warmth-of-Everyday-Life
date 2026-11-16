// 10 步吃面：程序化连吃 10 口，验证步数与节奏，出 bite1 / bite10 两帧
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'eat');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(BASE + '?hud=1&pitch=-48&yaw=50.6', { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => !!window.__stats && document.getElementById('load')?.style.display === 'none', { timeout: 180000 });
  const t0 = Date.now();
  for (let i = 1; i <= 10; i++) {
    await page.evaluate(() => window.__act2.startEat());
    await page.waitForFunction((n) => window.__act2.state.bites >= n, i, { timeout: 30000 });
    await page.waitForFunction(() => window.__act2.state.busy === false, { timeout: 30000 });
    const st = await page.evaluate(() => ({ bites: window.__act2.state.bites, phase: window.__act2.state.phase, steam: window.__act2.channels?.steam }));
    console.log(`bite ${i}:`, JSON.stringify(st));
    if (i === 1) { await page.screenshot({ path: path.join(OUT, 'eat-bite1.png') }); }
  }
  console.log('10 bites took', ((Date.now() - t0) / 1000).toFixed(1), 's');
  const end = await page.evaluate(() => ({ bites: window.__act2.state.bites, phase: window.__act2.state.phase }));
  console.log('end:', JSON.stringify(end));
  await page.screenshot({ path: path.join(OUT, 'eat-bite10.png') });
  if (errs.length) console.log('errors:', errs.slice(0, 3).join(' | '));
  await page.close();
} finally {
  await browser.close();
}
