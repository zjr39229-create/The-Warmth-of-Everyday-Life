import { chromium } from 'playwright-core';
import fs from 'node:fs';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = 'C:\\DSH\\design\\build\\shots';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({
  executablePath: EDGE, headless: false,
  args: ['--disable-gpu-sandbox', '--no-first-run', '--no-default-browser-check', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion', '--force-device-scale-factor=1'],
});
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text()); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !document.getElementById('bootEnter').disabled, { timeout: 60000 });
await page.click('#bootEnter');
await page.waitForTimeout(3400);
await page.evaluate(() => window.__SHIJING__.goFront());
await page.waitForTimeout(1400);
await page.screenshot({ path: `${OUT}/50-mobile-front.png` });
await page.evaluate(() => window.__SHIJING__.trigger('flavor'));
await page.waitForTimeout(2000);
await page.screenshot({ path: `${OUT}/51-mobile-flavor.png` });
await page.evaluate(() => window.__SHIJING__.trigger('light'));
await page.waitForTimeout(2000);
await page.screenshot({ path: `${OUT}/52-mobile-light.png` });
console.log(await page.evaluate(() => window.__SHIJING__.state()));
await browser.close();
