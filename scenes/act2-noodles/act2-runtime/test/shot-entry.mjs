// 入场状态机 + 凝视转场通知 验收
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
  // A) 入场三帧
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(BASE + '?hud=0&pitch=-48&yaw=50.6', { waitUntil: 'load', timeout: 180000 });
    await page.waitForFunction(() => !!window.__stats && document.getElementById('load')?.style.display === 'none', { timeout: 180000 });
    // 从 __act2.intro 的 t0 起算不方便，用相对时间近似
    await page.waitForTimeout(2400);
    await page.screenshot({ path: path.join(OUT, 'entry-240.png') });
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT, 'entry-300.png') });
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUT, 'entry-380.png') });
    const done = await page.evaluate(() => ({ done: !window.__act2?.intro?.active, out: window.__act2?.intro?.done }));
    console.log('entry frames captured', JSON.stringify(done));
    if (errs.length) console.log('  errors:', errs.slice(0, 3).join(' | '));
    await page.close();
  }

  // B) 凝视转场：等 act2-transition-request（本地事件，等价 postMessage 的 payload）
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript(() => {
      window.__tx = null;
      window.addEventListener('act2-transition-request', (e) => { window.__tx = e.detail; });
    });
    await page.goto(BASE + '?hud=0&gaze=1', { waitUntil: 'load', timeout: 180000 });
    await page.waitForFunction(() => !!window.__tx, { timeout: 30000 });
    const tx = await page.evaluate(() => window.__tx);
    console.log('transition request:', JSON.stringify(tx));
    await page.screenshot({ path: path.join(OUT, 'entry-ending.png') });
    if (errs.length) console.log('  errors:', errs.slice(0, 3).join(' | '));
    await page.close();
  }
} finally {
  await browser.close();
}
