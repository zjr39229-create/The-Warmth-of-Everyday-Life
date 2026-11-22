// 采集第二幕真机照片 fixture（只读动 act2，不改 act2 代码）
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const ACT2 = process.env.ACT2_URL || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'test', 'fixtures');
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e.message || e)));
  await page.goto(ACT2 + '?camera=1&cameraShot=1&noIntro=1&hud=0', { waitUntil: 'load', timeout: 240000 });
  await page.waitForFunction(() => !!window.__act2?.camera?.photo, { timeout: 60000 });
  await page.waitForTimeout(400);
  const photo = await page.evaluate(() => {
    const p = window.__act2.camera.photo;
    return typeof p === 'string' ? p : (p.dataURL || p.dataUrl || p.url || '');
  });
  console.log('photo prefix:', photo.slice(0, 30), 'len:', photo.length, 'errs:', errs.length);
  fs.writeFileSync(path.join(OUT, 'act2-photo.json'), JSON.stringify({ dataURL: photo, note: '第二幕相机页真机照片，仅测试夹具' }));
  await page.close();
} finally { await browser.close(); }
