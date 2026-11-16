// A1-fix 验收：碗的接触阴影（修复前/后）与桌面纹理（flat / textured）
//
// 必须通过 _work/tools/run-browser-test.ps1 运行；需要 8124 静态服务。
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act2-visual -Command "node test/shot-a1-fix.mjs"
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'a1', 'fix');
fs.mkdirSync(OUT, { recursive: true });

const CAM2 = 'pitch=-48&yaw=50.6&freeze=1&hud=0';
const CAM3 = 'pitch=-48&yaw=50.6&lean=1&freeze=1&hud=0';
// flat = 白桌·无纹理（但已经带新的接触阴影）→ 阴影的"修后"、纹理的"修前"
const SHOTS = [
  ['fix-p2-shadow', `${CAM2}&table=flat`],
  ['fix-p2-texture', CAM2],
  ['fix-p3-shadow', `${CAM3}&table=flat`],
  ['fix-p3-texture', CAM3],
];

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
try {
  for (const [name, q] of SHOTS) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(BASE + '?' + q, { waitUntil: 'load', timeout: 180000 });
    await page.waitForFunction(
      () => !!window.__stats && document.getElementById('load')?.style.display === 'none',
      { timeout: 180000 }
    );
    await page.evaluate(() => new Promise((res) => {
      let n = 0;
      const f = () => { if (++n >= 6) res(); else requestAnimationFrame(f); };
      requestAnimationFrame(f);
    }));
    await page.screenshot({ path: path.join(OUT, name + '.png') });
    console.log(name, 'ok', errs.length ? '| errors: ' + errs.join(' | ') : '');
    await page.close();
  }
} finally {
  await browser.close();
}
