import { chromium } from 'playwright-core';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const browser = await chromium.launch({ executablePath: EDGE, headless: false, args: ['--disable-gpu-sandbox', '--no-first-run', '--no-default-browser-check', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion', '--force-device-scale-factor=1'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !document.getElementById('bootEnter').disabled, { timeout: 60000 });
await page.click('#bootEnter');
await page.waitForTimeout(3300);
await page.screenshot({ path: 'C:\\DSH\\design\\build\\shots\\f0-front.png' });
await page.evaluate(() => window.__SHIJING__.trigger('light'));
await page.waitForTimeout(2000);
await page.evaluate(() => window.__SHIJING__.trigger('light'));
for (const [ms, name] of [[1200, 'f1'], [800, 'f2'], [650, 'f3'], [800, 'f4']]) {
  await page.waitForTimeout(ms);
  const s = await page.evaluate(() => window.__SHIJING__.state());
  console.log(name, { current: s.current, shot: s.shot, transitioning: s.transitioning, fov: s.fov, radial: s.radial, cam: s.camera, cross: [s.crossA, s.crossB] });
  await page.screenshot({ path: `C:\\DSH\\design\\build\\shots\\${name}.png` });
}
console.log('errors', errors);
await browser.close();
