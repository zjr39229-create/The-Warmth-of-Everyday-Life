// freeze 同机位：PBR on / pbrOff 对照，用于差分出手机 bbox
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
try {
  for (const [name, q] of [['freeze-pbr', 'noIntro=1&hud=0&pitch=-45&yaw=49&freeze=1'], ['freeze-off', 'pbrOff=1&noIntro=1&hud=0&pitch=-45&yaw=49&freeze=1']]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?' + q, { waitUntil: 'load', timeout: 240000 });
    await page.waitForFunction(() => !!window.__stats, { timeout: 240000 });
    await page.waitForTimeout(3500);
    await page.screenshot({ path: path.join(OUT, name + '.png') });
    console.log(name, 'ok');
    await page.close();
  }
} finally { await browser.close(); }
