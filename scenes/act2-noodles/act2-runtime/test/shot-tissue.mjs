// 抽纸交互验证 + 出图
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'tissue');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
try {
  // A) outline + 宋体提示（highlight 调试口）
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?hud=0&pitch=-40&yaw=48&highlight=tissue&freeze=1', { waitUntil: 'load', timeout: 180000 });
    await page.waitForFunction(() => !!window.__stats, { timeout: 180000 });
    await page.evaluate(() => new Promise((r) => { let n = 0; const f = () => (++n >= 6 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
    await page.screenshot({ path: path.join(OUT, 'tissue-outline.png') });
    console.log('outline shot ok');
    await page.close();
  }
  // B) 抽 3 次：纸屑反馈 + 计数
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(BASE + '?hud=1&pitch=-40&yaw=48', { waitUntil: 'load', timeout: 180000 });
    await page.waitForFunction(() => !!window.__stats && document.getElementById('load')?.style.display === 'none', { timeout: 180000 });
    await page.waitForFunction(() => !window.__act2?.intro || window.__act2.intro.active === false, { timeout: 20000 });
    const r1 = await page.evaluate(() => window.__interact.activateById('tissue'));
    await page.waitForTimeout(180);
    await page.screenshot({ path: path.join(OUT, 'tissue-pull1.png') });
    await page.waitForTimeout(1200);
    await page.evaluate(() => window.__interact.activateById('tissue'));
    await page.waitForTimeout(1200);
    await page.evaluate(() => window.__interact.activateById('tissue'));
    await page.waitForTimeout(300);
    const st = await page.evaluate(() => ({
      pulls: window.__tissuePulls,
      enabled: window.__interact.get('tissue')?.enabled,
      ret: window.__interact.activateById('tissue'),
    }));
    console.log('firstActivate=', r1, 'state=', JSON.stringify(st));
    await page.screenshot({ path: path.join(OUT, 'tissue-pull3.png') });
    if (errs.length) console.log('errors:', errs.slice(0, 3).join(' | '));
    await page.close();
  }
} finally {
  await browser.close();
}
