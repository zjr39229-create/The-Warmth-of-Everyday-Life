// 屏内聊天 + 外部输入条彻底隐藏 验收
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
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'] });
const hit = async (page, k) => {
  const p = await page.evaluate((kk) => {
    const el = document.querySelector('[data-k="' + kk + '"]');
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, k);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(140);
};
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e.message || e)));
  await page.goto(BASE + '?shot=typing&hud=0&dprMax=1', { waitUntil: 'load', timeout: 240000 });
  await page.waitForFunction(() => !!window.__act3, { timeout: 240000 });
  await page.waitForTimeout(700);
  const frame = await page.evaluate(() => {
    const sr = document.getElementById('screen').getBoundingClientRect();
    const bubbles = [...document.querySelectorAll('#screenChat .chat-bubble')].map((el) => {
      const r = el.getBoundingClientRect();
      const inside = r.x >= sr.x - 1 && r.y >= sr.y - 1 && r.right <= sr.right + 1 && r.bottom <= sr.bottom + 1;
      return { text: el.textContent.slice(0, 20), on: el.classList.contains('on'), rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], inside };
    });
    return { screen: [Math.round(sr.x), Math.round(sr.y), Math.round(sr.width), Math.round(sr.height)], bubbles };
  });
  console.log('chat frame', JSON.stringify(frame, null, 1));
  await page.screenshot({ path: path.join(OUT, 'chat-in-screen.png') });
  // 交互：打字 → 外部条应视觉消失
  await page.keyboard.type('来');
  await hit(page, 'h');
  await page.waitForTimeout(200);
  const bars = await page.evaluate(() => {
    const rb = document.getElementById('replybar');
    const cs = getComputedStyle(rb);
    const r = rb.getBoundingClientRect();
    return { opacity: cs.opacity, clip: cs.clipPath, rect: [Math.round(r.width), Math.round(r.height)], kbText: document.getElementById('kbText').textContent };
  });
  console.log('replybar while kb:', JSON.stringify(bars));
  await page.screenshot({ path: path.join(OUT, 'chat-typing.png') });
  await hit(page, 'send');
  await page.waitForTimeout(1700);
  const after = await page.evaluate(() => {
    const sr = document.getElementById('screen').getBoundingClientRect();
    return {
      phase: window.__act3.state.phase,
      sentText: window.__act3.state.sentText,
      bubbles: [...document.querySelectorAll('#screenChat .chat-bubble')].map((el) => {
        const r = el.getBoundingClientRect();
        return { text: el.textContent.slice(0, 26), on: el.classList.contains('on'), inside: r.x >= sr.x - 1 && r.right <= sr.right + 1 && r.y >= sr.y - 1 && r.bottom <= sr.bottom + 1 };
      }),
    };
  });
  console.log('after send', JSON.stringify(after));
  await page.screenshot({ path: path.join(OUT, 'chat-reply.png') });
  console.log('errs', errs.length);
  await page.close();
} finally { await browser.close(); }
