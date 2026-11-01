import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: false, args: ['--disable-gpu-sandbox', '--disable-features=CalculateNativeWinOcclusion'] });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
await p.goto('http://127.0.0.1:5173/');
await p.waitForFunction(() => !document.getElementById('bootEnter').disabled);
await p.click('#bootEnter');
await p.waitForTimeout(3300);
await p.evaluate(() => window.__SHIJING__.trigger('sound'));
await p.waitForTimeout(1900);
console.log(await p.evaluate(() => {
  const s = document.getElementById('story');
  const t = document.querySelector('.ticket');
  const tech = document.querySelector('.techline');
  const sr = s.getBoundingClientRect();
  return { story: { top: sr.top, h: sr.height, bottom: sr.bottom, scroll: s.scrollHeight, client: s.clientHeight }, ticket: t.getBoundingClientRect().toJSON(), tech: tech.getBoundingClientRect().toJSON() };
}));
await b.close();
