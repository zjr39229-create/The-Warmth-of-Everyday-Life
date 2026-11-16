// U23 验收：连续跟 3 个 NPC 说话 → 3 条台词并存、各自生命周期；导出时间线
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
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(BASE + '?noIntro=1&hud=0&pitch=-8&yaw=18', { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => !!window.__stats && document.getElementById('load')?.style.display === 'none', { timeout: 180000 });
  // 连点 3 个 NPC（间隔 600ms，保证三条都在）
  for (const [id, wait] of [['npc_sit_01', 600], ['npc_stand_01', 600], ['npc_walk_01', 600]]) {
    const ok = await page.evaluate((x) => window.__interact.activateById(x), id);
    console.log('activate', id, ok);
    await page.waitForTimeout(wait);
  }
  const now = await page.evaluate(() => performance.now());
  const live = await page.evaluate(() => Array.from(document.querySelectorAll('.dlgline')).map((e) => ({ text: e.textContent, op: e.style.opacity, top: e.style.top })));
  console.log('live lines =', live.length, JSON.stringify(live));
  await page.screenshot({ path: path.join(OUT, 'u23-three-lines.png') });
  // 等各自生命周期结束
  await page.waitForTimeout(4200);
  const log = await page.evaluate(() => window.__dialogueLog);
  const alive = await page.evaluate(() => document.querySelectorAll('.dlgline').length);
  console.log('log =', JSON.stringify(log));
  console.log('alive after 4.2s =', alive);
  fs.writeFileSync(path.join(OUT, 'timeline.json'), JSON.stringify({ now, live, log }, null, 1));
  if (errs.length) console.log('errors:', errs.slice(0, 3).join(' | '));
  await page.close();
} finally { await browser.close(); }
