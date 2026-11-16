// P3 地面湿反射 A/B：同机位 on/off + 加载耗时 + 稳态 fps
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
  ['street', 'pitch=-8&yaw=20'],
  ['npc', 'pitch=-6.41&yaw=17.75'],
  ['hero', 'pitch=-48&yaw=50.6'],
];
const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
const report = { views: {} };
try {
  for (const [name, q] of VIEWS) {
    for (const refl of ['on', 'off']) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      const errs = [];
      page.on('pageerror', (e) => errs.push(e.message));
      const t0 = Date.now();
      await page.goto(BASE + `?${q}&freeze=1&hud=0` + (refl === 'off' ? '&refl=0' : ''),
        { waitUntil: 'load', timeout: 180000 });
      await page.waitForFunction(() => !!window.__stats, { timeout: 180000 });
      await page.waitForFunction(() => document.getElementById('load')?.style.display === 'none',
        { timeout: 180000 });
      const loadMs = Date.now() - t0;
      const gr = await page.evaluate(() => window.__groundrefl || null);
      await page.waitForTimeout(1200);
      const fps = await page.evaluate(() => new Promise((res) => {
        let n = 0; const s = performance.now();
        const tick = () => { n++; if (performance.now() - s < 2000) requestAnimationFrame(tick); else res(n / ((performance.now() - s) / 1000)); };
        requestAnimationFrame(tick);
      }));
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await page.waitForTimeout(100);
      const f = path.join(OUT, `refl-${refl}-${name}.png`);
      await page.screenshot({ path: f });
      report.views[`${name}-${refl}`] = { fps: +fps.toFixed(1), loadMs, gr, file: path.relative(ROOT, f), errs };
      console.log(`[refl] ${name} ${refl}: fps ${fps.toFixed(1)} load ${loadMs}ms ${JSON.stringify(gr)} ${errs.length ? 'ERR ' + errs[0] : ''}`);
      await page.close();
    }
  }
} finally { await browser.close(); }
fs.writeFileSync(path.join(OUT, 'refl-ab.json'), JSON.stringify(report, null, 2));
console.log('[refl] report →', path.join(OUT, 'refl-ab.json'));
