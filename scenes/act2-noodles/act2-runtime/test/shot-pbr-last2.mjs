// PBR 下快门回归 + 空载 fps 复测（on/off）
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'u1phone');
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'] });
const fps = async (page, ms = 2000) => page.evaluate((t) => new Promise((res) => {
  let n = 0; const t0 = performance.now();
  const f = () => { n++; if (performance.now() - t0 >= t) res(n / ((performance.now() - t0) / 1000)); else requestAnimationFrame(f); };
  requestAnimationFrame(f);
}), ms);
try {
  // 1) 快门回归
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?camera=1&cameraShot=1&noIntro=1&hud=0', { waitUntil: 'load', timeout: 240000 });
    await page.waitForFunction(() => window.__act2?.camera?.photo || ['birds','dark','whiteout','exit','frozen'].includes(window.__act2?.camera?.state), { timeout: 30000 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT, 'camera-shot-pbr.png') });
    const st = await page.evaluate(() => ({
      photo: !!window.__act2.camera.photo,
      len: (window.__act2.camera.photo?.dataURL || window.__act2.camera.photo || '').length || 0,
      rt: [window.__act2.camera.rt?.width, window.__act2.camera.rt?.height],
      state: window.__act2.camera.state,
      pbr: !!window.__pbrPhone,
    }));
    console.log('camera shot:', JSON.stringify(st));
    await page.close();
  }
  // 2) fps on
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?noIntro=1&hud=0&pitch=-45&yaw=49', { waitUntil: 'load', timeout: 240000 });
    await page.waitForFunction(() => !!window.__pbrPhone, { timeout: 40000 });
    await page.waitForTimeout(500);
    const f = await fps(page);
    console.log('fps pbr-on:', f.toFixed(1));
    await page.close();
  }
  // 3) fps off
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?pbrOff=1&noIntro=1&hud=0&pitch=-45&yaw=49', { waitUntil: 'load', timeout: 240000 });
    await page.waitForFunction(() => !!window.__stats, { timeout: 240000 });
    await page.waitForTimeout(500);
    const f = await fps(page);
    console.log('fps pbr-off:', f.toFixed(1));
    await page.close();
  }
} finally { await browser.close(); }
