// 收尾三图：后街车辆 / NPC 对话（事件+提示）/ 整体默认机位
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'final');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
const boot = async (q) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(BASE + '?' + q, { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => !!window.__stats && document.getElementById('load')?.style.display === 'none', { timeout: 180000 });
  return { page, errs };
};

try {
  // 1) 整体默认机位
  {
    const { page } = await boot('hud=0&pitch=-40&yaw=48&freeze=1');
    await page.evaluate(() => new Promise((r) => { let n = 0; const f = () => (++n >= 6 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
    await page.screenshot({ path: path.join(OUT, 'final-default.png') });
    console.log('default ok');
    await page.close();
  }
  // 2) NPC 对话（焦点/台词事件）
  {
    const { page, errs } = await boot('hud=1&pitch=-40&yaw=48');
    await page.waitForFunction(() => !window.__act2?.intro || window.__act2.intro.active === false, { timeout: 20000 });
    await page.evaluate(() => { window.__focusLog = []; window.addEventListener('act2-focus', (e) => window.__focusLog.push(e.detail)); });
    const r = await page.evaluate(() => window.__interact.activateById('npc_sit_01'));
    await page.waitForTimeout(300);
    const log = await page.evaluate(() => window.__focusLog);
    console.log('npc activate=', r, 'focus events=', JSON.stringify(log));
    await page.screenshot({ path: path.join(OUT, 'final-npc.png') });
    if (errs.length) console.log('errors:', errs.slice(0, 3).join(' | '));
    await page.close();
  }
  // 3) 后街车辆
  {
    const { page, errs } = await boot('hud=0&pitch=-8&yaw=20&vehicleNow=1');
    await page.waitForFunction(() => !window.__act2?.intro || window.__act2.intro.active === false, { timeout: 20000 });
    await page.evaluate(() => { if (window.__vehicle) { window.__vehicle.t0 = null; window.__vehicle.next = 0; } });
    await page.waitForTimeout(3400);
    const st = await page.evaluate(() => ({ visible: !!window.__vehicle?.pts?.visible }));
    console.log('vehicle=', JSON.stringify(st));
    await page.screenshot({ path: path.join(OUT, 'final-vehicle.png') });
    if (errs.length) console.log('errors:', errs.slice(0, 3).join(' | '));
    await page.close();
  }
} finally {
  await browser.close();
}
