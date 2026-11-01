import { chromium } from 'playwright-core';
import fs from 'node:fs';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = 'C:\\DSH\\design\\build\\shots';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({
  executablePath: EDGE,
  headless: false,
  args: [
    '--disable-gpu-sandbox', '--no-first-run', '--no-default-browser-check',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--disable-features=CalculateNativeWinOcclusion',
    '--force-device-scale-factor=1',
  ],
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
page.on('console', (m) => { if (m.type() === 'error') console.log('[console error]', m.text()); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !document.getElementById('bootEnter').disabled, { timeout: 60000 });
await page.bringToFront();
await page.click('#bootEnter');
await page.waitForTimeout(3200);
await page.screenshot({ path: `${OUT}/10-front.png` });
console.log('front', await page.evaluate(() => window.__SHIJING__.state()));

await page.evaluate(() => window.__SHIJING__.trigger('flavor'));
await page.waitForTimeout(1900);
await page.screenshot({ path: `${OUT}/11-flavor.png` });
console.log('flavor', await page.evaluate(() => window.__SHIJING__.state()));

await page.evaluate(() => window.__SHIJING__.trigger('sound'));
await page.waitForTimeout(1900);
await page.screenshot({ path: `${OUT}/12-sound.png` });

await page.evaluate(() => window.__SHIJING__.trigger('light'));
await page.waitForTimeout(1900);
await page.screenshot({ path: `${OUT}/13-light.png` });
console.log('light', await page.evaluate(() => window.__SHIJING__.state()));

await page.evaluate(() => window.__SHIJING__.trigger('light'));
await page.waitForTimeout(3400);
await page.screenshot({ path: `${OUT}/14-next.png` });
console.log('next', await page.evaluate(() => window.__SHIJING__.state()));

await page.evaluate(() => window.__SHIJING__.trigger('lane'));
await page.waitForTimeout(1900);
await page.screenshot({ path: `${OUT}/15-lane.png` });

await page.evaluate(() => window.__SHIJING__.jumpTo(2));
await page.waitForTimeout(3200);
await page.screenshot({ path: `${OUT}/16-changsha.png` });

await browser.close();
