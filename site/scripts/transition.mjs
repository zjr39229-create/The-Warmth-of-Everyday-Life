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

await page.evaluate(() => window.__SHIJING__.trigger('flavor'));
await page.waitForTimeout(1800);
await page.evaluate(() => window.__SHIJING__.trigger('light'));
await page.waitForTimeout(1900);
await page.evaluate(() => window.__SHIJING__.trigger('light'));
await page.waitForTimeout(280);
await page.screenshot({ path: `${OUT}/20-transition-280.png` });
await page.waitForTimeout(420);
await page.screenshot({ path: `${OUT}/21-transition-700.png` });
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/22-transition-1000.png` });
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/23-transition-1400.png` });
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/24-transition-2000.png` });
await page.waitForTimeout(1600);
console.log('after transition', await page.evaluate(() => window.__SHIJING__.state()));
await page.screenshot({ path: `${OUT}/25-chengdu-front.png` });

await page.evaluate(() => window.__SHIJING__.jumpTo(2));
await page.waitForTimeout(3400);
console.log('changsha', await page.evaluate(() => window.__SHIJING__.state()));
await page.screenshot({ path: `${OUT}/26-changsha-front.png` });
await page.evaluate(() => window.__SHIJING__.trigger('flavor'));
await page.waitForTimeout(1900);
await page.screenshot({ path: `${OUT}/27-changsha-flavor.png` });

await page.evaluate(() => window.__SHIJING__.trigger('sound'));
await page.waitForTimeout(1900);
await page.screenshot({ path: `${OUT}/28-changsha-sound.png` });

await browser.close();
