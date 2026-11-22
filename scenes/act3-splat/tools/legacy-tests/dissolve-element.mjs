// dissolve 0.5：elementFromPoint 定位暖色块
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT3_URL || 'http://127.0.0.1:8124/scenes/act3-splat/viewer.html';
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'] });
const hit = async (page, k) => {
  const p = await page.evaluate((kk) => { const el = document.querySelector('[data-k="' + kk + '"]'); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, k);
  await page.mouse.click(p.x, p.y);
};
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(BASE + '?hud=0&dprMax=1' + (process.env.ACT3_EXTRA || ''), { waitUntil: 'load', timeout: 240000 });
  await page.waitForFunction(() => window.__act3?.state?.phase === 'typing', { timeout: 60000 });
  await page.waitForTimeout(300);
  await page.keyboard.type('好');
  await hit(page, 'send');
  await page.waitForFunction(() => window.__act3.state.phase === 'tap', { timeout: 15000 });
  await page.click('#c', { position: { x: 640, y: 360 } });
  await page.waitForTimeout(520);
  const info = await page.evaluate(() => {
    const out = [];
    for (const [x, y] of [[660, 320], [600, 300], [720, 400]]) {
      const el = document.elementFromPoint(x, y);
      const chain = [];
      let n = el;
      for (let i = 0; i < 4 && n; i++, n = n.parentElement) {
        const cs = getComputedStyle(n);
        chain.push({ tag: n.tagName, id: n.id, cls: String(n.className).slice(0, 40), display: cs.display, opacity: cs.opacity, bg: cs.backgroundImage !== 'none' ? cs.backgroundImage.slice(0, 60) : cs.backgroundColor, bf: cs.backdropFilter, blend: cs.mixBlendMode, vis: cs.visibility });
      }
      out.push({ at: [x, y], el: el ? el.tagName : null, chain });
    }
    return out;
  });
  console.log(JSON.stringify(info, null, 1));
  fs.writeFileSync(path.join(ROOT, '_work', 'shots', 'verify', 'dissolve-element.json'), JSON.stringify(info, null, 1));
  await page.screenshot({ path: path.join(ROOT, '_work', 'shots', 'verify', 'dissolve-element.png') });
  await page.close();
} finally { await browser.close(); }
