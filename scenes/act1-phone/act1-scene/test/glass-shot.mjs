// A2 验收：玻璃反射三档强度对照 + 反射层单独导出（判断"可读"）。
// 用法：node test/glass-shot.mjs            → 0.25 / 0.5 / 1 三档 + 灰尘调试图
//       node test/glass-shot.mjs --quick    → 只出 1 档
// 输出：screenshots/shot-glass-s1.png(-layer/-zoom) / -s05 / -s025 / shot-dust.png
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL_BASE = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?dpr=1';

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});

async function shot(url, name, { zoom = false, layer = false } = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const logs = [];
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') logs.push(`[error] ${m.text()}`); });
  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 120000 });
  await page.evaluate(async () => {
    const T = window.__TEST;
    T.hideUI();
    T.skipFade();
    T.phone.setRaise(1);
    T.phone.raise = 1;
    T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, -0.62);
    await T.waitFrames(3);
    T.phone.toggleUse();
    await T.waitFrames(20);
  });
  const stats = await page.evaluate(() => ({
    glass: window.__GLASS ? window.__GLASS.stats : null,
    dust: document.querySelector('.so-dust')?.style.opacity,
  }));
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(ROOT, 'screenshots', name) });
  if (layer) {
    const dataUrl = await page.evaluate(() => document.querySelector('.so-glass').toDataURL('image/png'));
    fs.writeFileSync(path.join(ROOT, 'screenshots', name.replace('.png', '-layer.png')),
      Buffer.from(dataUrl.split(',')[1], 'base64'));
    const dustUrl = await page.evaluate(() => getComputedStyle(document.querySelector('.so-dust')).backgroundImage);
    const m = /url\("?data:image\/png;base64,(.+?)"?\)/.exec(dustUrl || '');
    if (m) fs.writeFileSync(path.join(ROOT, 'screenshots', name.replace('.png', '-dust.png')), Buffer.from(m[1], 'base64'));
  }
  if (zoom) {
    const b = await page.evaluate(() => {
      const el = document.querySelector('.screen-overlay');
      const r = el.getBoundingClientRect();
      const pad = 40;
      return { x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad), width: Math.min(innerWidth, r.width + pad * 2), height: Math.min(innerHeight, r.height + pad * 2) };
    });
    await page.screenshot({ path: path.join(ROOT, 'screenshots', name.replace('.png', '-zoom.png')), clip: b });
  }
  console.log(name, JSON.stringify(stats));
  if (logs.length) console.log('  errors:', logs.slice(0, 5).join(' | '));
  await page.close();
}

await shot(URL_BASE + '&glass=1', 'shot-glass-s1.png', { zoom: true, layer: true });
if (!process.argv.includes('--quick')) {
  await shot(URL_BASE + '&glass=0.5', 'shot-glass-s05.png', { layer: true });
  await shot(URL_BASE + '&glass=0.25', 'shot-glass-s025.png');
  await shot(URL_BASE + '&dust=2', 'shot-dust.png', { layer: true });
}
await browser.close();
console.log('done');
