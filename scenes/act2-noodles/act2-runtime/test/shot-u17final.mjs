// U17 定稿：B 路径三帧（驶入/居中/驶出）+ 抬头视角整体图
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'u17');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(BASE + '?noIntro=1&hud=0&pitch=-8&yaw=20&vehicleNow=1', { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => !!window.__stats && document.getElementById('load')?.style.display === 'none', { timeout: 180000 });
  await page.evaluate(() => { if (window.__vehicle) { window.__vehicle.t0 = null; window.__vehicle.next = 0; } });
  await page.waitForFunction(() => !!window.__vehicle?.t0, { timeout: 5000 });
  const shots = [[2700, 'veh-in'], [1500, 'veh-mid'], [1400, 'veh-out']];
  for (const [dt, name] of shots) {
    await page.waitForTimeout(dt);
    await page.screenshot({ path: path.join(OUT, name + '.png') });
    const st = await page.evaluate(() => ({ visible: !!window.__vehicle?.pts?.visible, origin: window.__vehicle?.pts?.material?.uniforms?.uOrigin?.value?.toArray?.() }));
    console.log(name, JSON.stringify(st));
  }
  // 抬头视角整体图（同一机位、但让车再走一次）
  await page.evaluate(() => { if (window.__vehicle) { window.__vehicle.t0 = null; window.__vehicle.next = 0; } });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT, 'view-up.png') });
  if (errs.length) console.log('errors:', errs.slice(0, 3).join(' | '));
  await page.close();
} finally {
  await browser.close();
}
