// 聊天发送后事件/类名时序排查
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT3_URL || 'http://127.0.0.1:8124/scenes/act3-splat/viewer.html';
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'] });
const hit = async (page, k) => {
  const p = await page.evaluate((kk) => { const el = document.querySelector('[data-k="' + kk + '"]'); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, k);
  await page.mouse.click(p.x, p.y);
};
const snap = (page, tag) => page.evaluate((t) => {
  const st = window.__act3.state;
  return {
    tag: t, phase: st.phase, t: +st.t.toFixed(2), events: st.events.length,
    bubbles: [...document.querySelectorAll('#screenChat .chat-bubble')].map((e) => ({ text: e.textContent.slice(0, 12), on: e.classList.contains('on') })),
  };
}, tag);
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(BASE + '?hud=0&dprMax=1', { waitUntil: 'load', timeout: 240000 });
  await page.waitForFunction(() => window.__act3?.state?.phase === 'typing', { timeout: 60000 });
  await page.waitForTimeout(400);
  await page.keyboard.type('好');
  await hit(page, 'send');
  const out = [];
  let prev = 0;
  for (const ms of [80, 250, 600, 1500, 2200]) {
    await page.waitForTimeout(ms - prev); prev = ms;
    out.push(await snap(page, 'after ' + ms + 'ms'));
  }
  console.log(JSON.stringify(out, null, 1));
  await page.close();
} finally { await browser.close(); }
