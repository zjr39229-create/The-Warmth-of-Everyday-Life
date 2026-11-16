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
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') console.log('console:', m.text().slice(0, 200)); });
  await page.goto(BASE + '?pbrPhone=1&hud=0&pitch=-45&yaw=49&freeze=1', { waitUntil: 'load', timeout: 240000 });
  await page.waitForFunction(() => !!window.__stats, { timeout: 240000 });
  await page.waitForTimeout(1200);
  const st = await page.evaluate(() => ({ has: !!window.__pbrPhone, kids: window.__pbrPhone ? window.__pbrPhone.children.length : 0 }));
  console.log('pbrPhone:', JSON.stringify(st));
  await page.screenshot({ path: path.join(OUT, 'pbrphone-1.png') });
  if (errs.length) console.log('errors:', errs.slice(0, 3).join(' | '));
  await page.close();
} finally { await browser.close(); }
