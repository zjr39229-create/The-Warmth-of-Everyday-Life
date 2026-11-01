import { chromium } from 'playwright-core';
import fs from 'node:fs';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = 'C:\\DSH\\design\\build\\shots';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({
  executablePath: EDGE, headless: false,
  args: ['--disable-gpu-sandbox', '--no-first-run', '--no-default-browser-check', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion', '--force-device-scale-factor=1'],
});
const sizes = [
  [1920, 1080, '1920'],
  [1440, 900, '1440'],
  [1280, 720, '1280'],
  [390, 844, '390'],
];
const results = [];
for (const [w, h, name] of sizes) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !document.getElementById('bootEnter').disabled, { timeout: 60000 });
  await page.click('#bootEnter');
  await page.waitForTimeout(3300);
  await page.evaluate(() => window.__SHIJING__.trigger('flavor'));
  await page.waitForTimeout(2000);
  const metrics = await page.evaluate(() => {
    const r = document.getElementById('story').getBoundingClientRect();
    return {
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      scrollH: document.documentElement.scrollHeight,
      innerH: window.innerHeight,
      story: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      storyScroll: { h: document.getElementById('story').scrollHeight, client: document.getElementById('story').clientHeight },
      state: window.__SHIJING__.state(),
    };
  });
  results.push({ viewport: `${w}x${h}`, ...metrics, errors });
  await page.screenshot({ path: `${OUT}/60-${name}-story.png` });
  await page.close();
}
console.log(JSON.stringify(results, null, 2));
await browser.close();
