// 屏内键盘验收 v2：用真实鼠标坐标点击按键（避免 Playwright visibility 误判）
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
const keyAt = async (page, k) => page.evaluate((kk) => {
  const el = document.querySelector('[data-k="' + kk + '"]');
  const r = el.getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height };
}, k);
const hit = async (page, k) => {
  const p = await keyAt(page, k);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(120);
  return p;
};
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e.message || e)));
  await page.goto(BASE + '?hud=0&dprMax=1', { waitUntil: 'load', timeout: 240000 });
  await page.waitForFunction(() => window.__act3?.state?.phase === 'typing', { timeout: 60000 });
  await page.waitForTimeout(500);
  const kb = await page.evaluate(() => {
    const el = document.getElementById('screen');
    const k = document.getElementById('screenKb');
    const r = k.getBoundingClientRect();
    return { cls: el.className, display: getComputedStyle(k).display, rect: [r.x, r.y, r.width, r.height] };
  });
  await page.screenshot({ path: path.join(OUT, 'kb-empty.png') });
  await page.keyboard.type('来');
  const kh = await hit(page, 'h');
  const ka = await hit(page, 'a');
  const ko = await hit(page, 'o');
  const v1 = await page.evaluate(() => ({ input: document.getElementById('reply').value, kb: document.getElementById('kbText').textContent }));
  await hit(page, 'backspace');
  const v2 = await page.evaluate(() => ({ input: document.getElementById('reply').value, kb: document.getElementById('kbText').textContent }));
  await page.screenshot({ path: path.join(OUT, 'kb-typed.png') });
  await hit(page, 'send');
  await page.waitForTimeout(400);
  const st = await page.evaluate(() => ({ phase: window.__act3.state.phase, sentText: window.__act3.state.sentText }));
  console.log(JSON.stringify({ kb, keyHit: { h: kh, a: ka, o: ko }, v1, v2, st, errs }, null, 1));
  await page.screenshot({ path: path.join(OUT, 'kb-sent.png') });
  await page.close();
} finally { await browser.close(); }
