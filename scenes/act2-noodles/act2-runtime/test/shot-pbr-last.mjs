// 最后验证：freeze 下 PBR 可见 + pbrOff 回退点云（拿起时）+ fps 复核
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
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?noIntro=1&hud=0&pitch=-45&yaw=49&freeze=1', { waitUntil: 'load', timeout: 240000 });
    await page.waitForFunction(() => !!window.__stats, { timeout: 240000 });
    await page.waitForTimeout(1500);
    const st = await page.evaluate(() => ({ pbr: !!window.__pbrPhone, kids: window.__pbrPhone?.children?.length || 0 }));
    console.log('freeze pbr:', JSON.stringify(st));
    await page.screenshot({ path: path.join(OUT, 'freeze-pbr.png') });
    await page.close();
  }
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?pbrOff=1&camera=1&noIntro=1&hud=0', { waitUntil: 'load', timeout: 240000 });
    await page.waitForFunction(() => window.__act2?.camera?.active, { timeout: 30000 });
    await page.waitForTimeout(1200);
    const st = await page.evaluate(() => ({ pbr: !!window.__pbrPhone, pts: !!window.__phnRec?.pts?.visible, state: window.__act2.camera.state }));
    const f = await fps(page);
    console.log('pbrOff pickup:', JSON.stringify(st), 'fps=', f.toFixed(1));
    await page.screenshot({ path: path.join(OUT, 'pickup-pbrOff-pointcloud.png') });
    await page.close();
  }
} finally { await browser.close(); }
