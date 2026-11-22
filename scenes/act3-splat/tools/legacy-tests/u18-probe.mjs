// U18 自查：轮廓外散点 + 点径/点距一致性。
// 用法：node test/u18-probe.mjs
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act3 `
//        -Command "cd 'E:\Integration\scenes\act3-splat'; node test/u18-probe.mjs"
// 前置：仓库根 python -m http.server 8123 --bind 127.0.0.1
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', '..', '_work', 'shots');
fs.mkdirSync(OUT, { recursive: true });
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT3_URL || 'http://127.0.0.1:8123/scenes/act3-splat/viewer.html';

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
const result = { stats: {}, errors: [] };
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => result.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') result.errors.push('console: ' + m.text()); });

  const shot = async (name, qs) => {
    await page.goto(`${BASE}?shot=enter&scene=0&hud=0&dprMax=1${qs}`, { waitUntil: 'load', timeout: 180000 });
    await page.waitForFunction(
      () => { const p = document.getElementById('pick'); return p && getComputedStyle(p).display === 'none'; },
      null,
      { timeout: 180000 }
    );
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, name) });
    return page.evaluate(() => window.__act3.phoneStats());
  };

  // A: 默认（rimSize 1.15）有手机 / B: 无手机（用于抠图）
  result.stats.default = await shot('u18_phone_with.png', '');
  await shot('u18_phone_without.png', '&phone=0');
  // 洋红底：精确抠出手机像素（不受颜色/亮度影响）
  result.flatExtent = await shot('u18_phone_flat.png', '&flatbg=1&post=0&rays=0&dof=0&bloom=0&screen=0').then(() => page.evaluate(() => window.__act3.phoneExtent()));
  // C: A/B 旧参数 rimSize 1.45
  result.stats.rim145 = await shot('u18_phone_rim145.png', '&rimSize=1.45');
  fs.writeFileSync(path.join(OUT, 'u18-probe.json'), JSON.stringify(result, null, 1));
  console.log('U18 ' + JSON.stringify(result));
} finally {
  await browser.close();
}
const ok = result.errors.length === 0;
console.log(ok ? 'U18 PROBE OK' : 'U18 PROBE ERRORS');
if (!ok) process.exitCode = 1;




