// 照片呈现验收：第二幕真机照片 fixture → 手机屏；测成像感 + UI 不被盖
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
const fixture = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'act2-photo.json'), 'utf8')).dataURL;
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(BASE + '?shot=typing&hud=0&dprMax=1', { waitUntil: 'load', timeout: 240000 });
  await page.waitForFunction(() => !!window.__act3, { timeout: 240000 });
  await page.waitForTimeout(600);
  const rect0 = await page.evaluate(() => {
    const el = document.getElementById('screen');
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height, cls: el.className };
  });
  await page.screenshot({ path: path.join(OUT, 'photo-placeholder.png') });
  const dec = await page.evaluate((u) => new Promise((res) => {
    const img = new Image();
    img.onload = () => res({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => res(null);
    img.src = u;
  }), fixture);
  await page.evaluate((u) => window.__act3.setPhoto(u), fixture);
  await page.waitForTimeout(1200);
  const info = await page.evaluate(() => {
    const el = document.getElementById('screen');
    const img = document.getElementById('screenPhoto');
    const bar = el.querySelector('.screen-bar');
    const barR = bar ? bar.getBoundingClientRect() : null;
    const r = el.getBoundingClientRect();
    return {
      rect: { x: r.x, y: r.y, w: r.width, h: r.height },
      cls: el.className,
      img: { src: img.src.slice(0, 40), w: img.naturalWidth, h: img.naturalHeight, complete: img.complete },
      barVisible: !!bar && getComputedStyle(bar).display !== 'none' && barR.width > 0,
      barText: bar ? bar.textContent.trim() : null,
      caption: document.getElementById('screenCaption')?.textContent || '',
    };
  });
  fs.writeFileSync(path.join(OUT, 'photo-info.json'), JSON.stringify({ fixtureDecode: dec, info, placeholderRect: rect0 }, null, 1));
  await page.screenshot({ path: path.join(OUT, 'photo-fixture.png') });
  console.log(JSON.stringify({ dec, cls: info.cls, img: info.img, barVisible: info.barVisible }, null, 1));
  await page.close();
} finally { await browser.close(); }
