import { chromium } from 'playwright-core';
import fs from 'node:fs';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = 'C:\\DSH\\design\\build\\shots';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({
  executablePath: EDGE, headless: false,
  args: ['--disable-gpu-sandbox', '--no-first-run', '--no-default-browser-check', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion', '--force-device-scale-factor=1'],
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text()); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !document.getElementById('bootEnter').disabled, { timeout: 60000 });
await page.bringToFront();
await page.click('#bootEnter');
await page.waitForTimeout(3200);

for (const [idx, name] of [[3, 'xian'], [4, 'guangzhou'], [0, 'chongqing']]) {
  await page.evaluate((i) => window.__SHIJING__.jumpTo(i), idx);
  await page.waitForTimeout(3300);
  await page.screenshot({ path: `${OUT}/30-${name}-front.png` });
  await page.evaluate(() => window.__SHIJING__.trigger('sound'));
  await page.waitForTimeout(1900);
  await page.screenshot({ path: `${OUT}/31-${name}-sound.png` });
  await page.evaluate(() => window.__SHIJING__.goFront());
  await page.waitForTimeout(1500);
}

// responsive check
await page.setViewportSize({ width: 1280, height: 720 });
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/40-1280-front.png` });
await page.evaluate(() => window.__SHIJING__.trigger('flavor'));
await page.waitForTimeout(1900);
await page.screenshot({ path: `${OUT}/41-1280-flavor.png` });

await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/42-mobile-front.png` });
await page.evaluate(() => window.__SHIJING__.trigger('flavor'));
await page.waitForTimeout(1900);
await page.screenshot({ path: `${OUT}/43-mobile-flavor.png` });

await browser.close();
