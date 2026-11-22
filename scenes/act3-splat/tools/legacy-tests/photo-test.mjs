// 照片跨幕接收端验证：解码后替换 / 解码失败保留占位图 / photo 消息路径。
// 用法：node test/photo-test.mjs
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act3 `
//        -Command "cd 'E:\Integration\scenes\act3-splat'; node test/photo-test.mjs"
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', '..', '_work', 'shots');
fs.mkdirSync(OUT, { recursive: true });
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT3_URL || 'http://127.0.0.1:8123/scenes/act3-splat/viewer.html';

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
const errors = [];
let result = null;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE + '?shot=enter&hud=0&dprMax=1', { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(
    () => { const p = document.getElementById('pick'); return p && getComputedStyle(p).display === 'none'; },
    null,
    { timeout: 180000 }
  );

  // 造一张和占位图完全不同的测试照片（横向渐变 + 色块）
  const testPhoto = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 620; c.height = 1330;
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 0, c.height);
    grd.addColorStop(0, '#0a2a5e'); grd.addColorStop(0.55, '#1f7fbf'); grd.addColorStop(1, '#e8f4ff');
    g.fillStyle = grd; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#ff6a3d'; g.fillRect(60, 240, 500, 360);
    g.fillStyle = '#ffffff'; g.font = 'bold 84px sans-serif'; g.fillText('ACT2 PHOTO', 64, 700);
    g.fillStyle = '#b7ffb7'; g.fillRect(60, 820, 500, 300);
    return c.toDataURL('image/jpeg', 0.9);
  });

  // 1) 正常替换
  const ok1 = await page.evaluate((u) => window.__act3.setPhoto(u), testPhoto);
  const src1 = await page.evaluate(() => document.getElementById('screenPhoto').src.slice(0, 32));
  await page.waitForTimeout(120);
  await page.screenshot({ path: path.join(OUT, 'photo-swap-test.png') });

  // 2) 解码失败：必须保留上一张，不能变白
  const ok2 = await page.evaluate(() => window.__act3.setPhoto('data:image/jpeg;base64,AAAANOTAREALJPEG'));
  const src2 = await page.evaluate(() => document.getElementById('screenPhoto').src.slice(0, 32));

  // 3) photo 消息路径（外壳协议字段）
  const ok3 = await page.evaluate(async (u) => {
    window.postMessage({ v: 1, type: 'photo', act: 'act3', from: 'act2', seq: 7, payload: { dataURL: u, mime: 'image/jpeg', width: 620, height: 1330, ts: Date.now() } }, '*');
    await new Promise((r) => setTimeout(r, 400));
    return document.getElementById('screenPhoto').src.slice(0, 32);
  }, testPhoto);

  result = {
    photoDecoded: ok1 === true,
    srcSwapped: src1.startsWith('data:image/jpeg'),
    badPhotoKept: ok2 === false && src2 === src1,
    messagePath: ok3.startsWith('data:image/jpeg'),
    errors: errors.slice(0, 6),
  };
  console.log('PHOTO', JSON.stringify(result));
} finally {
  await browser.close();
}
const ok = result && result.photoDecoded && result.srcSwapped && result.badPhotoKept
  && result.messagePath && result.errors.length === 0;
console.log(ok ? 'PHOTO PASS' : 'PHOTO FAIL');
if (!ok) process.exitCode = 1;
