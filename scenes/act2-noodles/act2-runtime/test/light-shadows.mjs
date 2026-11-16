// P2 地面接触阴影 A/B：同机位 on/off + 加载耗时 + 稳态 fps
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8134/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'light');
fs.mkdirSync(OUT, { recursive: true });

const VIEWS = [
  ['npc', 'pitch=-6.41&yaw=17.75'],
  ['street', 'pitch=-8&yaw=20'],
  ['hero', 'pitch=-48&yaw=50.6'],
];

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
const report = { views: {} };
try {
  const only = process.env.AB_VIEWS ? process.env.AB_VIEWS.split(',') : null;
  for (const [name, q] of VIEWS) {
    if (only && !only.includes(name)) continue;
    for (const shadow of ['on', 'off']) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      const errs = [];
      page.on('pageerror', (e) => errs.push(e.message));
      const t0 = Date.now();
      await page.goto(BASE + `?${q}&freeze=1&hud=0` + (shadow === 'off' ? '&shadow=0' : ''),
        { waitUntil: 'load', timeout: 180000 });
      await page.waitForFunction(() => !!window.__stats, { timeout: 180000 });
      await page.waitForFunction(() => document.getElementById('load')?.style.display === 'none',
        { timeout: 180000 });
      const loadMs = Date.now() - t0;
      const gs = await page.evaluate(() => window.__groundshadow || null);
      const fps = await page.evaluate(() => new Promise((res) => {
        let n = 0; const s = performance.now();
        const tick = () => { n++; if (performance.now() - s < 2000) requestAnimationFrame(tick); else res(n / ((performance.now() - s) / 1000)); };
        requestAnimationFrame(tick);
      }));
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await page.waitForTimeout(100);
      const f = path.join(OUT, `shadow-${shadow}-${name}.png`);
      await page.screenshot({ path: f });
      report.views[`${name}-${shadow}`] = { fps: +fps.toFixed(1), loadMs, gs, file: path.relative(ROOT, f), errs };
      console.log(`[shadow] ${name} ${shadow}: fps ${fps.toFixed(1)}  load ${loadMs}ms  gs=${JSON.stringify(gs)}  ${errs.length ? 'ERR ' + errs[0] : ''}`);
      await page.close();
    }
  }
} finally { await browser.close(); }
fs.writeFileSync(path.join(OUT, 'shadow-ab.json'), JSON.stringify(report, null, 2));
console.log('[shadow] report →', path.join(OUT, 'shadow-ab.json'));
