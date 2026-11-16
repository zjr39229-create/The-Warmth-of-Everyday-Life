// pan 验收：6s 内每 0.5s 采样 pan + 左右符号确认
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
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(BASE + '?noIntro=1&hud=0&pitch=-14&yaw=124&vehicleNow=1', { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => !!window.__stats, { timeout: 180000 });
  await page.evaluate(() => { if (window.__vehicle) { window.__vehicle.t0 = null; window.__vehicle.next = 0; } });
  await page.waitForFunction(() => !!window.__vehicle?.t0, { timeout: 5000 });
  const samples = [];
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(500);
    const st = await page.evaluate(() => ({ pan: window.__carPan, x: window.__vehicle?.pts?.material?.uniforms?.uOrigin?.value?.x }));
    samples.push(st);
    console.log(i, 'x=', st.x?.toFixed(2), 'pan=', st.pan?.toFixed(2));
  }
  // 左边（x 小、即将出画）vs 右边（x 大、刚入画）：pan 应左负右正
  const first = samples[0], last = samples[samples.length - 1];
  console.log('entry near x=', first.x?.toFixed(1), 'pan=', first.pan?.toFixed(2), '(应偏负=左)');
  console.log('late near x=', last.x?.toFixed(1), 'pan=', last.pan?.toFixed(2), '(应偏正=右)');
  fs.writeFileSync(path.join(OUT, 'pan-samples.json'), JSON.stringify(samples, null, 1));
  await page.close();
} finally { await browser.close(); }
