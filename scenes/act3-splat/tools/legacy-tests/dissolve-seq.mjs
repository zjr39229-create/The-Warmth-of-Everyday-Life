// dissolve 三帧 + 键盘弹出态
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
  await page.waitForTimeout(600);
  // 键盘弹出态（进输入态即弹，无需点击）
  const kb = await page.evaluate(() => {
    const el = document.getElementById('screen');
    const k = document.getElementById('screenKb');
    return { cls: el.className, display: getComputedStyle(k).display, kbRect: (() => { const r = k.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })() };
  });
  console.log('keyboard popup', JSON.stringify(kb));
  await page.screenshot({ path: path.join(OUT, 'kb-auto-popup.png') });
  await page.keyboard.type('好');
  await hit(page, 'send');
  await page.waitForFunction(() => window.__act3.state.phase === 'tap', { timeout: 15000 });
  await page.click('#c', { position: { x: 640, y: 360 } });
  const t0 = Date.now();
  for (const [name, at] of [['dissolve-02', 260], ['dissolve-05', 470], ['dissolve-08', 760]]) {
    await page.waitForTimeout(Math.max(0, at - (Date.now() - t0)));
    const st = await page.evaluate(() => ({
      body: getComputedStyle(document.querySelector('.phone-body')).opacity,
      screenDisplay: getComputedStyle(document.getElementById('screen')).display,
      phase: window.__act3.state.phase,
    }));
    console.log(name, JSON.stringify(st));
    await page.screenshot({ path: path.join(OUT, name + '.png') });
  }
  // end 帧（standalone 无黑场，记录 end 后画面）
  await page.waitForFunction(() => window.__act3.state.phase === 'end' || window.__act3.state.ended, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(OUT, 'end-frame.png') });
  console.log('end frame captured, errs', errs.length);
  await page.close();
} finally { await browser.close(); }
