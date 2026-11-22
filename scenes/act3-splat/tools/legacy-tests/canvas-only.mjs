// 诊断：只截 canvas（无 DOM 叠加），确认"边框外的散点"是不是来自 WebGL 点云。
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', '..', '_work', 'shots');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT3_URL || 'http://127.0.0.1:8123/scenes/act3-splat/viewer.html';
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const EXTRA = process.env.ACT3_EXTRA || '';
const OUTFILE = process.env.ACT3_OUT || 'u18_canvas_only.png';
await page.goto(BASE + '?shot=enter&scene=0&flatbg=1&post=0&screen=0&hud=0&dprMax=1' + EXTRA, { waitUntil: 'load', timeout: 180000 });
await page.waitForFunction(() => { const p = document.getElementById('pick'); return p && getComputedStyle(p).display === 'none'; }, null, { timeout: 180000 });
await page.waitForTimeout(300);
const el = await page.$('#c');
await el.screenshot({ path: path.join(OUT, OUTFILE) });
const ext = await page.evaluate(() => window.__act3.phoneExtent());
console.log('CANVAS EXT ' + JSON.stringify(ext));
await browser.close();

