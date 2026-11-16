// NPC 进场观感检查（4 个 NPC + 1 个走路 A/B）
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'npc');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
try {
  for (const [name, q] of [
    ['npc-wide', 'pitch=-8&yaw=48&freeze=1&hud=0'],
    ['npc-back', 'pitch=-5&yaw=20&freeze=1&hud=0'],
  ]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(BASE + '?' + q, { waitUntil: 'load', timeout: 180000 });
    await page.waitForFunction(() => !!window.__stats, { timeout: 180000 });
    await page.evaluate(() => new Promise((res) => {
      let n = 0;
      const f = () => { if (++n >= 8) res(); else requestAnimationFrame(f); };
      requestAnimationFrame(f);
    }));
    const ids = await page.evaluate(() => (window.__act2?.stage?.scene?.children || [])
      .filter((o) => o.isPoints).map((o) => o.userData && o.userData.id).filter(Boolean));
    console.log(name, 'points objects:', ids.length, '| npc ids:', ids.filter((s) => String(s).startsWith('npc')).join(','));
    await page.screenshot({ path: path.join(OUT, name + '.png') });
    if (errs.length) console.log('  errors:', errs.join(' | '));
    await page.close();
  }
} finally {
  await browser.close();
}
