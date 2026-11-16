// ③ 验证：NPC 聚焦不再向外发 focus 事件（不会把 id 画到画面上）
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'u23');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(BASE + '?noIntro=1&hud=0&pitch=-8&yaw=18', { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => !!window.__stats, { timeout: 180000 });
  await page.evaluate(() => { window.__focusLog = []; window.addEventListener('act2-focus', (e) => window.__focusLog.push(e.detail)); });
  // 手动把焦点设到 NPC 上（模拟鼠标扫过），并等一帧触发 update 事件比较
  await page.evaluate(() => window.__interact.activateById('npc_walk_01'));
  await page.waitForTimeout(300);
  const npcLog = await page.evaluate(() => window.__focusLog);
  // 再把焦点设到碗，应该仍能发出正常 focus（非 silent）
  await page.evaluate(() => { window.__interact.focus = window.__interact.get('B01'); });
  await page.waitForTimeout(300);
  const bowlLog = await page.evaluate(() => window.__focusLog.filter((x) => x.id === 'B01'));
  console.log('focus events after NPC focus =', JSON.stringify(npcLog));
  console.log('bowl focus events (should be non-empty):', JSON.stringify(bowlLog));
  await page.screenshot({ path: path.join(OUT, 'u23-npc-no-label.png') });
  await page.close();
} finally { await browser.close(); }
