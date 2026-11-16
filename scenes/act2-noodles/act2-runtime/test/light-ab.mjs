// 光照 A/B：同机位截图（prefix 由环境变量 AB_PREFIX 给，默认 before）
// 用法：pwsh -File _work/tools/run-browser-test.ps1 -Name act2-light -Command "node test/light-ab.mjs"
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
const PREFIX = process.env.AB_PREFIX || 'before';
fs.mkdirSync(OUT, { recursive: true });

// npc：对准 npc_sit_01（props.json: at=[3.712,0.858,2.326]，由视线反算）
const VIEWS = [
  ['npc', 'pitch=-6.41&yaw=17.75&freeze=1&hud=0'],
  ['street', 'pitch=-8&yaw=20&freeze=1&hud=0'],
  ['hero', 'pitch=-48&yaw=50.6&freeze=1&hud=0'],
];

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
const report = { prefix: PREFIX, views: {} };
try {
  for (const [name, q] of VIEWS) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(BASE + '?' + q, { waitUntil: 'load', timeout: 180000 });
    await page.waitForFunction(
      () => !!window.__stats && document.getElementById('load')?.style.display === 'none',
      { timeout: 180000 });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    // 两帧后再截（uniform/帧同步）
    await page.waitForTimeout(120);
    const file = path.join(OUT, `${PREFIX}-${name}.png`);
    await page.screenshot({ path: file });
    const info = await page.evaluate(() => ({
      eye: window.__act2.view.eye.toArray().map((v) => +v.toFixed(4)),
      yaw: +window.__act2.view.yaw.toFixed(4), pitch: +window.__act2.view.pitch.toFixed(4),
      fov: window.__act2.view.fov,
      rig: window.__lightrig ? window.__lightrig.key : null,
    }));
    report.views[name] = { file: path.relative(ROOT, file), info, errs };
    console.log(`[ab] ${PREFIX}-${name} → ${file}`);
    await page.close();
  }
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(OUT, `ab-${PREFIX}.json`), JSON.stringify(report, null, 2));
console.log('[ab] report →', path.join(OUT, `ab-${PREFIX}.json`));
