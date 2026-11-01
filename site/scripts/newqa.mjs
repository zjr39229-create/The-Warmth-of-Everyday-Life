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
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !document.getElementById('bootEnter').disabled, { timeout: 60000 });
await page.bringToFront();
await page.click('#bootEnter');
await page.waitForTimeout(3400);
const state = () => page.evaluate(() => window.__SHIJING__.state());
console.log('front', await state(), 'errors', errors);
await page.screenshot({ path: `${OUT}/n1-front.png` });

await page.evaluate(() => window.__SHIJING__.trigger('light'));
await page.waitForTimeout(2000);
await page.screenshot({ path: `${OUT}/n2-light.png` });
console.log('light', await state());

await page.evaluate(() => window.__SHIJING__.trigger('light'));
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/n3-flight-mid.png` });
console.log('mid-flight', await state());
await page.waitForTimeout(2400);
await page.screenshot({ path: `${OUT}/n4-flight-end.png` });
console.log('after flight', await state());

// start another flight and interrupt with A
await page.evaluate(() => window.__SHIJING__.trigger('light'));
await page.waitForTimeout(1000);
await page.evaluate(() => window.__SHIJING__.trigger('light'));
await page.waitForTimeout(750);
await page.keyboard.press('KeyA');
await page.waitForTimeout(1800);
await page.screenshot({ path: `${OUT}/n5-interrupted.png` });
console.log('interrupted', await state());

// drag path and camera rotation
const camBefore = await page.evaluate(() => {
  const c = window.__SHIJING__._camera;
  return { x: c.position.x, y: c.position.y, q: c.quaternion.toArray() };
});
await page.mouse.move(1500, 650);
await page.mouse.down();
for (let i = 1; i <= 10; i++) await page.mouse.move(1500 - i * 45, 650 - i * 22);
await page.waitForTimeout(200);
await page.screenshot({ path: `${OUT}/n6-drag.png` });
const camDuring = await page.evaluate(() => {
  const c = window.__SHIJING__._camera;
  return { x: c.position.x, y: c.position.y, q: c.quaternion.toArray(), chip: document.getElementById('dragChipAction').textContent, d: document.getElementById('dragCurve').getAttribute('d') };
});
await page.mouse.up();
await page.waitForTimeout(1900);
console.log('camBefore', camBefore, 'camDuring', camDuring, 'after drag', await state());

// parallax
await page.mouse.move(300, 250);
await page.waitForTimeout(700);
const par = await page.evaluate(() => ({ state: window.__SHIJING__.state(), mx: getComputedStyle(document.getElementById('app')).getPropertyValue('--mx'), my: getComputedStyle(document.getElementById('app')).getPropertyValue('--my'), loc: getComputedStyle(document.getElementById('loc')).translate }));
console.log('parallax', par);
await page.screenshot({ path: `${OUT}/n7-parallax.png` });

// story open and theme swap
await page.evaluate(() => window.__SHIJING__.goFront());
await page.waitForTimeout(1600);
await page.evaluate(() => window.__SHIJING__.trigger('flavor'));
await page.waitForTimeout(1800);
await page.click('.story-tabs button[data-theme="sound"]');
await page.waitForTimeout(80);
await page.screenshot({ path: `${OUT}/n8-card-swap.png` });
await page.waitForTimeout(1600);
await page.screenshot({ path: `${OUT}/n9-card-open.png` });
console.log('card swap', await state());
console.log('ERRORS', errors);
await browser.close();
