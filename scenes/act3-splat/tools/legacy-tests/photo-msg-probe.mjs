// 图片消息专项：发送后 0.5s 截图（照片缩略图 + 文字进聊天流）
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT3_URL || 'http://127.0.0.1:8124/scenes/act3-splat/viewer.html';
const OUT = path.join(ROOT, '_work', 'shots', 'verify');
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'] });
const hit = async (page, k) => {
  const p = await page.evaluate((kk) => { const el = document.querySelector('[data-k="' + kk + '"]'); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, k);
  await page.mouse.click(p.x, p.y);
};
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e.message || e)));
  await page.goto(BASE + '?hud=0&dprMax=1', { waitUntil: 'load', timeout: 240000 });
  await page.waitForFunction(() => window.__act3?.state?.phase === 'typing', { timeout: 60000 });
  await page.waitForTimeout(400);
  await page.keyboard.type('来了');
  await hit(page, 'send');
  await page.waitForTimeout(500);
  const st = await page.evaluate(() => {
    const sr = document.getElementById('screen').getBoundingClientRect();
    return {
      phase: window.__act3.state.phase,
      photoUrl: (document.querySelector('.chat-bubble.photo img') || {}).src,
      bubbles: [...document.querySelectorAll('#screenChat .chat-bubble')].map((el) => {
        const r = el.getBoundingClientRect();
        return { cls: el.className, text: el.textContent.slice(0, 10), on: el.classList.contains('on'), inside: r.x >= sr.x - 1 && r.right <= sr.right + 1, area: Math.round(r.width * r.height) };
      }),
      screenArea: Math.round(sr.width * sr.height),
    };
  });
  console.log(JSON.stringify(st, null, 1));
  await page.screenshot({ path: path.join(OUT, 'chat-photo-message.png') });
  console.log('errs', errs.length);
  await page.close();
} finally { await browser.close(); }
