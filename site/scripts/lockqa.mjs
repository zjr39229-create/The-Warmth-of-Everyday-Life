import { chromium } from 'playwright-core';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const b = await chromium.launch({ executablePath: EDGE, headless: false, args: ['--disable-gpu-sandbox', '--disable-features=CalculateNativeWinOcclusion', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto('http://127.0.0.1:5173/');
await p.waitForFunction(() => !document.getElementById('bootEnter').disabled);
await p.click('#bootEnter');
await p.waitForTimeout(3300);
const st = () => p.evaluate(() => window.__SHIJING__.state());
const br = (s) => ({ c: s.current, sh: s.shot, fl: s.flightTo, tr: s.transitioning, a: +s.crossA.toFixed(2), b: +s.crossB.toFixed(2), p: s.pendingJump });

await p.evaluate(() => window.__SHIJING__.trigger('light'));
await p.waitForTimeout(1900);
await p.evaluate(() => window.__SHIJING__.trigger('light'));
await p.waitForTimeout(800);
await p.keyboard.press('KeyA');
await p.waitForTimeout(100);
await p.evaluate(() => document.querySelector('.loc-nav button[data-i="3"]').click());
await p.waitForTimeout(300);
console.log('during restore + nav', br(await st()));
await p.waitForTimeout(1100);
console.log('after queue starts', br(await st()));
await p.waitForTimeout(2300);
console.log('landed', br(await st()));

await p.keyboard.down('KeyA');
await p.waitForTimeout(400);
for (let i = 0; i < 6; i++) {
  await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyA', key: 'a', repeat: true, bubbles: true })));
  await p.waitForTimeout(80);
}
await p.keyboard.up('KeyA');
console.log('hold repeat', br(await st()), 'errors', errs);
await b.close();
