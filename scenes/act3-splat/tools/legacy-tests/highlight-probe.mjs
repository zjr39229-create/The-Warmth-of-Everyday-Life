// 高光统计：entry/title 两帧的 >240 / >200 占比、p99
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT3_URL || 'http://127.0.0.1:8124/scenes/act3-splat/viewer.html';
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'] });
try {
  for (const shot of ['entry', 'title']) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?shot=' + shot + '&hud=0&dprMax=1', { waitUntil: 'load', timeout: 240000 });
    await page.waitForFunction(() => !!window.__act3, { timeout: 240000 });
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(ROOT, '_work', 'shots', 'verify', 'hl-' + shot + '.png') });
    console.log(shot, 'ok');
    await page.close();
  }
} finally { await browser.close(); }
