// U18 近景三张 + 顶部物体识别（hide=TISSUE 对照）
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'u18');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'] });
try {
  const shots = [
    ['near-bowl', 'hud=0&pitch=-56&yaw=49&freeze=1'],
    ['near-powerbank', 'hud=0&pitch=-52&yaw=57&freeze=1'],
    ['near-noodles', 'hud=0&pitch=-62&yaw=48&fov=35&freeze=1'],
    ['default', 'hud=0&pitch=-40&yaw=48&freeze=1'],
    ['default-hide-tissue', 'hud=0&pitch=-40&yaw=48&freeze=1&hide=TISSUE'],
  ];
  for (const [name, q] of shots) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?' + q, { waitUntil: 'load', timeout: 180000 });
    await page.waitForFunction(() => !!window.__stats && document.getElementById('load')?.style.display === 'none', { timeout: 180000 });
    await page.evaluate(() => new Promise((r) => { let n = 0; const f = () => (++n >= 6 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
    await page.screenshot({ path: path.join(OUT, name + '.png') });
    console.log(name, 'ok');
    await page.close();
  }
} finally { await browser.close(); }
