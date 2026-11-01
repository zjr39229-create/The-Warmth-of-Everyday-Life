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
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !document.getElementById('bootEnter').disabled, { timeout: 60000 });
await page.bringToFront();
await page.click('#bootEnter');
await page.waitForTimeout(3400);
await page.mouse.move(960, 540);
await page.waitForTimeout(900);
const hideCursor = () => page.evaluate(() => {
  const c = document.querySelector('.cursor-ring');
  if (c) c.style.display = 'none';
});
await hideCursor();
await page.screenshot({ path: `${OUT}/s-front.png` });

await page.evaluate(() => window.__SHIJING__.trigger('flavor'));
await page.waitForTimeout(1900);
await page.mouse.move(280, 220);
await page.waitForTimeout(800);
await hideCursor();
await page.screenshot({ path: `${OUT}/s-flavor.png` });

await page.evaluate(() => window.__SHIJING__.trigger('light'));
await page.waitForTimeout(1900);
await page.mouse.move(1700, 900);
await page.waitForTimeout(700);
await hideCursor();
await page.screenshot({ path: `${OUT}/s-light.png` });

await page.evaluate(() => window.__SHIJING__.trigger('light'));
await page.waitForTimeout(1450);
await hideCursor();
await page.screenshot({ path: `${OUT}/s-stretch.png` });
await page.waitForTimeout(300);
await hideCursor();
await page.screenshot({ path: `${OUT}/s-flight.png` });
await page.waitForTimeout(1400);
await hideCursor();
await page.screenshot({ path: `${OUT}/s-after.png` });

// open a panel, then drag while it is open
await page.evaluate(() => window.__SHIJING__.goFront());
await page.waitForTimeout(1600);
await page.evaluate(() => window.__SHIJING__.trigger('flavor'));
await page.waitForTimeout(1900);
await page.mouse.move(1520, 600);
await page.mouse.down();
for (let i = 1; i <= 10; i++) await page.mouse.move(1520 - i * 46, 600 - i * 19);
await page.waitForTimeout(220);
await hideCursor();
await page.screenshot({ path: `${OUT}/s-drag.png` });
await page.mouse.up();
await page.waitForTimeout(1800);

// interrupt a flight with A
await page.evaluate(() => window.__SHIJING__.goFront());
await page.waitForTimeout(1500);
await page.evaluate(() => window.__SHIJING__.trigger('light'));
await page.waitForTimeout(1800);
await page.evaluate(() => window.__SHIJING__.trigger('light'));
await page.waitForTimeout(800);
await page.keyboard.press('KeyA');
await page.waitForTimeout(1900);
await hideCursor();
await page.screenshot({ path: `${OUT}/s-interrupt.png` });

// Changsha front
await page.evaluate(() => window.__SHIJING__.jumpTo(2));
await page.waitForTimeout(3400);
await page.mouse.move(960, 540);
await page.waitForTimeout(700);
await hideCursor();
await page.screenshot({ path: `${OUT}/s-changsha.png` });

console.log('state', await page.evaluate(() => window.__SHIJING__.state()));
console.log('errors', errors);
await browser.close();
