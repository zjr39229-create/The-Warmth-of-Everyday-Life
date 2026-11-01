import { chromium } from 'playwright-core';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const browser = await chromium.launch({ executablePath: EDGE, headless: false, args: ['--disable-gpu-sandbox', '--no-first-run', '--no-default-browser-check', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion', '--force-device-scale-factor=1'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !document.getElementById('bootEnter').disabled, { timeout: 60000 });
await page.click('#bootEnter');
await page.waitForTimeout(3300);

const state = () => page.evaluate(() => window.__SHIJING__.state());

// 1) drag during a flight should abort and rotate, then apply on release
await page.evaluate(() => window.__SHIJING__.trigger('light'));
await page.waitForTimeout(1900);
await page.evaluate(() => window.__SHIJING__.trigger('light'));
await page.waitForTimeout(800);
await page.mouse.move(1500, 650);
await page.mouse.down();
for (let i = 1; i <= 10; i++) await page.mouse.move(1500 - i * 45, 650 - i * 22);
await page.waitForTimeout(250);
await page.screenshot({ path: 'C:\\DSH\\design\\build\\shots\\d1-drag-flight.png' });
console.log('drag mid flight', await state());
await page.mouse.up();
await page.waitForTimeout(1900);
console.log('after drag-flight', await state());
await page.screenshot({ path: 'C:\\DSH\\design\\build\\shots\\d2-after-drag-flight.png' });

// 2) nav during a flight should queue a new flight without a cut
await page.evaluate(() => window.__SHIJING__.trigger('light'));
await page.waitForTimeout(500);
await page.evaluate(() => document.querySelector('.loc-nav button[data-i="3"]').click());
await page.waitForTimeout(500);
await page.screenshot({ path: 'C:\\DSH\\design\\build\\shots\\d3-nav-queue.png' });
console.log('nav queued', await state());
await page.waitForTimeout(3000);
console.log('nav finished', await state());
await page.screenshot({ path: 'C:\\DSH\\design\\build\\shots\\d4-nav-finished.png' });

// 3) Escape during the intro should settle to front
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !document.getElementById('bootEnter').disabled, { timeout: 60000 });
await page.click('#bootEnter');
await page.waitForTimeout(450);
await page.keyboard.press('Escape');
await page.waitForTimeout(1700);
console.log('intro escape', await state());
await page.screenshot({ path: 'C:\\DSH\\design\\build\\shots\\d5-intro-escape.png' });

console.log('errors', errors);
await browser.close();
