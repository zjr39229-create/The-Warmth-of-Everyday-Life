import { chromium } from 'playwright-core';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const browser = await chromium.launch({ executablePath: EDGE, headless: false, args: ['--disable-gpu-sandbox', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion', '--force-device-scale-factor=1'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !document.getElementById('bootEnter').disabled, { timeout: 60000 });
await page.click('#bootEnter');
await page.waitForTimeout(3300);
const state = () => page.evaluate(() => window.__SHIJING__.state());
const brief = (s) => ({ current: s.current, shot: s.shot, flightTo: s.flightTo, trans: s.transitioning, crossA: s.crossA, crossB: s.crossB, fov: +s.fov.toFixed(1), pending: s.pendingJump });

// early retarget
await page.evaluate(() => window.__SHIJING__.trigger('light'));
await page.waitForTimeout(1900);
await page.evaluate(() => window.__SHIJING__.trigger('light'));
await page.waitForTimeout(450);
await page.evaluate(() => document.querySelector('.loc-nav button[data-i="3"]').click());
await page.waitForTimeout(900);
console.log('early retarget mid', brief(await state()));
await page.screenshot({ path: 'C:\\DSH\\design\\build\\shots\\stab-early.png' });
await page.waitForTimeout(2200);
console.log('early retarget end', brief(await state()));

// late retarget
await page.evaluate(() => window.__SHIJING__.trigger('light'));
await page.waitForTimeout(1900);
await page.evaluate(() => window.__SHIJING__.trigger('light'));
await page.waitForTimeout(1700);
await page.evaluate(() => document.querySelector('.loc-nav button[data-i="0"]').click());
await page.waitForTimeout(700);
console.log('late retarget mid', brief(await state()));
await page.waitForTimeout(2200);
console.log('late retarget landed1', brief(await state()));
await page.waitForTimeout(900);
console.log('late retarget next', brief(await state()));
await page.waitForTimeout(2900);
console.log('late retarget landed2', brief(await state()));

// theme interrupt twice, then watch layer opacities
await page.evaluate(() => window.__SHIJING__.trigger('light'));
await page.waitForTimeout(1900);
await page.evaluate(() => window.__SHIJING__.trigger('light'));
await page.waitForTimeout(700);
await page.keyboard.press('KeyA');
await page.waitForTimeout(160);
await page.keyboard.press('KeyD');
await page.waitForTimeout(1200);
const seq = [];
for (let i = 0; i < 10; i++) {
  const s = await page.evaluate(() => window.__SHIJING__.state());
  seq.push({ t: i * 150, a: +s.crossA.toFixed(2), b: +s.crossB.toFixed(2), shot: s.shot, trans: s.transitioning });
  await page.waitForTimeout(150);
}
console.log('interrupt sequence', seq);
console.log('final', brief(await state()), 'errors', errors);
await page.screenshot({ path: 'C:\\DSH\\design\\build\\shots\\stab-final.png' });
await browser.close();
