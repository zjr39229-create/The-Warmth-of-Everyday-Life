// 标题对比度测量：同一帧出「有标题」和「隐藏标题」两张，用矩形裁出文字区背景算对比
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
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(BASE + '?shot=title&hud=0&dprMax=1', { waitUntil: 'load', timeout: 240000 });
  await page.waitForFunction(() => !!window.__act3, { timeout: 240000 });
  const t0 = Date.now();
  const opacities = [];
  for (const at of [300, 620, 1000, 1500]) {
    await page.waitForTimeout(Math.max(0, at - (Date.now() - t0)));
    opacities.push({ at, op: await page.evaluate(() => getComputedStyle(document.getElementById('title')).opacity) });
  }
  fs.writeFileSync(path.join(OUT, 'title-opacity.json'), JSON.stringify(opacities));
  const rect = await page.evaluate(() => {
    const t = document.getElementById('title').querySelector('.t');
    const r = t.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height, opacity: getComputedStyle(document.getElementById('title')).opacity };
  });
  fs.writeFileSync(path.join(OUT, 'title-rect.json'), JSON.stringify(rect));
  await page.screenshot({ path: path.join(OUT, 'title-on.png') });
  await page.evaluate(() => { document.getElementById('title').style.visibility = 'hidden'; });
  await page.waitForTimeout(120);
  await page.screenshot({ path: path.join(OUT, 'title-off.png') });
  console.log('rect', JSON.stringify(rect));
  await page.close();
} finally { await browser.close(); }
