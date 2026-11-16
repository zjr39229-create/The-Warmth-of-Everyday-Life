// X1 点击触发 + X2 台词节奏（世界锚点/停留/淡出）
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'x12');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
try {
  // X1：默认机位对着碗，点两下（第一下锁指针，第二下触发吃面）
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(BASE + '?noIntro=1&hud=1&pitch=-40&yaw=48', { waitUntil: 'load', timeout: 180000 });
    await page.waitForFunction(() => !!window.__stats && document.getElementById('load')?.style.display === 'none', { timeout: 180000 });
    await page.waitForTimeout(400);
    const prompt = await page.evaluate(() => document.getElementById('prompt').textContent);
    console.log('prompt text =', JSON.stringify(prompt));
    await page.mouse.click(640, 360);
    await page.waitForTimeout(300);
    await page.mouse.click(640, 360);
    await page.waitForTimeout(500);
    const st = await page.evaluate(() => ({ bites: window.__act2.state.bites, busy: window.__act2.state.busy, locked: !!document.pointerLockElement }));
    console.log('after clicks =', JSON.stringify(st));
    await page.screenshot({ path: path.join(OUT, 'x1-click-eat.png') });
    if (errs.length) console.log('errors:', errs.slice(0, 3).join(' | '));
    await page.close();
  }
  // X2：NPC 台词出现 → 焦点移开 → 记录 opacity 时间线
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE + '?noIntro=1&hud=0&pitch=-8&yaw=18', { waitUntil: 'load', timeout: 180000 });
    await page.waitForFunction(() => !!window.__stats, { timeout: 180000 });
    await page.evaluate(() => { window.__interact.activateById('npc_sit_01'); window.__interact.focus = window.__interact.get('npc_sit_01'); });
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(OUT, 'x2-dialogue-in.png') });
    // 模拟鼠标离开 NPC（focus 变 null，开始 1s 停留）
    await page.evaluate(() => { window.__interact.focus = null; });
    const timeline = [];
    for (let i = 0; i < 10; i++) {
      await page.waitForTimeout(250);
      timeline.push(await page.evaluate(() => ({ t: performance.now(), op: getComputedStyle(document.getElementById('dlg')).opacity, mode: window.__act2?.dialogueLabel?.mode })));
    }
    console.log('leave timeline =', JSON.stringify(timeline.map((x) => x.op)));
    await page.screenshot({ path: path.join(OUT, 'x2-dialogue-out.png') });
    await page.close();
  }
} finally {
  await browser.close();
}
