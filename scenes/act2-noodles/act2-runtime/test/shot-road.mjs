// A 版验收：转身机位看背街车（3 连续帧）+ 默认机位不出画 + 投影车长
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'road');
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'] });
try {
  // 1) 转身看背街
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?noIntro=1&hud=0&pitch=-14&yaw=124&vehicleNow=1', { waitUntil: 'load', timeout: 180000 });
    await page.waitForFunction(() => !!window.__stats, { timeout: 180000 });
    await page.evaluate(() => { if (window.__vehicle) { window.__vehicle.t0 = null; window.__vehicle.next = 0; } });
    await page.waitForFunction(() => !!window.__vehicle?.t0, { timeout: 5000 });
    for (let i = 0; i < 3; i++) {
      await page.waitForTimeout(700);
      await page.screenshot({ path: path.join(OUT, `road-turn-${i + 1}.png`) });
      const st = await page.evaluate(() => ({ x: window.__vehicle?.pts?.material?.uniforms?.uOrigin?.value?.x, vis: !!window.__vehicle?.pts?.visible }));
      console.log('turn frame', i + 1, JSON.stringify(st));
    }
    // 投影车长（车身沿 x 3.2m）
    const len = await page.evaluate(() => {
      const v = window.__act2.view; const { fwd, right, up } = v.basis();
      const focal = (innerHeight / 2) / Math.tan(v.fov * Math.PI / 360);
      const origin = window.__vehicle.pts.material.uniforms.uOrigin.value;
      const proj = (x, y, z) => {
        const dx = x - v.eye.x, dy = y - v.eye.y, dz = z - v.eye.z;
        const qx = dx * right.x + dy * right.y + dz * right.z;
        const qy = dx * up.x + dy * up.y + dz * up.z;
        const qz = dx * fwd.x + dy * fwd.y + dz * fwd.z;
        return qz > 0.05 ? [innerWidth / 2 + focal * qx / qz, innerHeight / 2 - focal * qy / qz] : null;
      };
      const a = proj(origin.x - 1.6, origin.y - 0.6, origin.z);
      const b = proj(origin.x + 1.6, origin.y - 0.6, origin.z);
      return a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : null;
    });
    console.log('projected car length px =', len && len.toFixed(0));
    await page.close();
  }
  // 2) 默认低头机位：车不应入画
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?noIntro=1&hud=0&pitch=-48&yaw=50.6&vehicleNow=1', { waitUntil: 'load', timeout: 180000 });
    await page.waitForFunction(() => !!window.__stats, { timeout: 180000 });
    await page.evaluate(() => { if (window.__vehicle) { window.__vehicle.t0 = null; window.__vehicle.next = 0; } });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(OUT, 'road-default.png') });
    console.log('default shot ok');
    await page.close();
  }
} finally { await browser.close(); }
