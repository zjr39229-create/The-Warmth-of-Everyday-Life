// 拾起过渡 + 屏内键盘外观验收（freeze 采样，快）
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT3_URL || 'http://127.0.0.1:8124/scenes/act3-splat/viewer.html';
const OUT = path.join(ROOT, '_work', 'shots', 'verify');
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'] });
try {
  const rows = [];
  for (const t of [0.02, 0.15, 0.3, 0.45, 0.6, 0.9]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + `?t=${t}&freeze=1&hud=0&dprMax=1`, { waitUntil: 'load', timeout: 240000 });
    await page.waitForFunction(() => !!window.__act3, { timeout: 240000 });
    await page.waitForTimeout(400);
    const st = await page.evaluate(() => ({ t: window.__act3.state.t, y: window.__act3.camera.pos[1] }));
    rows.push(st);
    if (t === 0.02 || t === 0.6) await page.screenshot({ path: path.join(OUT, `entry-t${String(t).replace('.', '')}.png`) });
    await page.close();
  }
  console.log('eye samples', JSON.stringify(rows));
  // 屏内键盘外观（typing 冻结帧）：外部输入条应隐藏
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?shot=typing&hud=0&dprMax=1', { waitUntil: 'load', timeout: 240000 });
    await page.waitForFunction(() => !!window.__act3, { timeout: 240000 });
    await page.waitForTimeout(600);
    const st = await page.evaluate(() => ({
      phase: window.__act3.state.phase,
      kbOn: document.getElementById('screen').className,
      replybarOpacity: getComputedStyle(document.getElementById('replybar')).opacity,
      kbRect: (() => { const r = document.getElementById('screenKb').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })(),
    }));
    console.log('kb frame', JSON.stringify(st));
    await page.screenshot({ path: path.join(OUT, 'kb-in-screen.png') });
    await page.close();
  }
} finally { await browser.close(); }
