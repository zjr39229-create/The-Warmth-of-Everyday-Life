// 白点隔离：默认 / 手机全黑(phoneDim=0.05) / structured 三种
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT3_URL || 'http://127.0.0.1:8124/scenes/act3-splat/viewer.html';
const OUT = path.join(ROOT, '_work', 'shots', 'verify');
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'] });
try {
  for (const [name, extra] of [
    ['edge-default', ''],
    ['edge-darkphone', '&phoneDim=0.05'],
    ['edge-structured', '&phoneStyle=structured'],
  ]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?shot=typing&hud=0&dprMax=1' + extra, { waitUntil: 'load', timeout: 240000 });
    await page.waitForFunction(() => !!window.__act3, { timeout: 240000 });
    await page.waitForTimeout(600);
    const rect = await page.evaluate(() => { const r = document.getElementById('screen').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; });
    fs.writeFileSync(path.join(OUT, name + '-rect.json'), JSON.stringify(rect));
    await page.screenshot({ path: path.join(OUT, name + '.png') });
    console.log(name, 'screen rect', rect.map((v) => Math.round(v)));
    await page.close();
  }
} finally { await browser.close(); }
