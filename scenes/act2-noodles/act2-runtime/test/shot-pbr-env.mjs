// PBR envmap 验证 + 点云对照 + 入场耗时 + pan 手采样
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
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'] });
try {
  for (const [name, q, wait] of [
    ['pbr-envmap', 'pbrPhone=1&hud=0&pitch=-45&yaw=49&noIntro=1', 6000],
    ['pbr-off-compare', 'noIntro=1&hud=0&pitch=-45&yaw=49', 1200],
  ]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('console', (m) => { const t = m.text(); if (t.includes('pbrPhone') || t.includes('envmap')) console.log('console:', t); });
    await page.goto(BASE + '?' + q, { waitUntil: 'load', timeout: 240000 });
    await page.waitForFunction(() => !!window.__stats, { timeout: 240000 });
    await page.waitForTimeout(wait);
    const info = await page.evaluate(() => ({ timings: window.__timings, pbr: !!window.__pbrPhone, kids: window.__pbrPhone?.children?.length || 0 }));
    console.log(name, JSON.stringify(info));
    await page.screenshot({ path: path.join(OUT, name + '.png') });
    await page.close();
  }
  // pan 手采样：直接拨 t0，不依赖 waitForFunction
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?noIntro=1&hud=0&pitch=-14&yaw=124&vehicleNow=1', { waitUntil: 'load', timeout: 240000 });
    await page.waitForFunction(() => !!window.__stats, { timeout: 240000 });
    await page.evaluate(() => { if (window.__vehicle) { window.__vehicle.t0 = performance.now(); window.__vehicle.pts.visible = true; window.__vehicle.shadow.visible = true; window.__vehicle.reflection.visible = true; } });
    const samples = [];
    for (let i = 0; i < 12; i++) {
      await page.waitForTimeout(500);
      const st = await page.evaluate(() => ({ pan: window.__carPan, x: window.__vehicle?.pts?.material?.uniforms?.uOrigin?.value?.x }));
      samples.push(st);
    }
    console.log('pan samples:', JSON.stringify(samples.map((s) => [s.x && +s.x.toFixed(2), s.pan && +s.pan.toFixed(2)])));
    fs.writeFileSync(path.join(OUT, 'pan-samples.json'), JSON.stringify(samples, null, 1));
    await page.close();
  }
} finally { await browser.close(); }
