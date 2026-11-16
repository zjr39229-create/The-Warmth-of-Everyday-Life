// 校验 lightrig.js 接线：默认 = measured，?rig=old = old
import { createRequire } from 'node:module';
const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8134/scenes/act2-noodles/act2-runtime/';
const b = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'] });
try {
  for (const q of ['', 'rig=old']) {
    const page = await b.newPage({ viewport: { width: 640, height: 360 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(BASE + '?' + q, { waitUntil: 'load', timeout: 120000 });
    await page.waitForFunction(() => !!window.__stats, { timeout: 120000 });
    const r = await page.evaluate(() => window.__lightrig || null);
    console.log(`[rig] '${q || "(default)"}' → mode=${r && r.mode} keyDir=${r && JSON.stringify(r.key.direction)} errs=${errs.length ? errs[0] : 'none'}`);
    await page.close();
  }
} finally { await b.close(); }
