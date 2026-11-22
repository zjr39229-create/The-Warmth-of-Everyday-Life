// 一次性诊断：打印手机点云在屏幕上的投影范围 vs 屏幕四角，定位"边框过宽"。
import { createRequire } from 'node:module';
const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT3_URL || 'http://127.0.0.1:8123/scenes/act3-splat/viewer.html';

const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto(BASE + '?shot=enter&hud=0&dprMax=1', { waitUntil: 'load', timeout: 180000 });
await page.waitForFunction(() => { const p = document.getElementById('pick'); return p && getComputedStyle(p).display === 'none'; }, null, { timeout: 180000 });
const info = await page.evaluate(() => {
  const a = window.__act3;
  const e = a.phoneExtent();
  const o = a.phoneOutliers(8);
  return 'EXT ' + JSON.stringify(e) + ' OUT ' + JSON.stringify(o) + ' CAM ' + JSON.stringify({ pos: a.camera.pos, yaw: a.camera.yaw, pitch: a.camera.pitch, fov: a.camera.fov });
});
console.log(info);
await browser.close();


