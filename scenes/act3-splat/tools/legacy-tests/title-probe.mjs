// 标题可读性专项：?shot=title 后等过渡完成，测 DOM 位置/透明度 + 截图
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
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(BASE + '?shot=title&hud=0&dprMax=1', { waitUntil: 'load', timeout: 240000 });
  await page.waitForFunction(() => !!window.__act3, { timeout: 240000 });
  await page.waitForTimeout(3000);
  const info = await page.evaluate(() => {
    const el = document.getElementById('title');
    const t = el.querySelector('.t');
    const r = t.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const ts = getComputedStyle(t);
    return { cls: el.className, opacity: cs.opacity, color: ts.color, font: ts.fontFamily, rect: [r.x, r.y, r.width, r.height], text: t.textContent };
  });
  console.log('title info', JSON.stringify(info));
  await page.screenshot({ path: path.join(OUT, 'title-late.png') });
  await page.close();
} finally { await browser.close(); }
