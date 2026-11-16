// B 回合 · bloom / curve 终版对照（真 GPU，6 张，一次锁）。
//
// 必须通过 _work/tools/run-browser-test.ps1 运行（串行 + chrome 钉 6 核）：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act2-visual -Command "node test/shot-post.mjs"
// 需要先起静态服务：仓库根 `python -m http.server 8124 --bind 127.0.0.1`
// playwright-core 只有 act1-scene/node_modules 里有一份，用 createRequire 显式指过去。
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL
  || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'postfx', 'gpu');
fs.mkdirSync(OUT, { recursive: true });

const CAM = 'pitch=0&yaw=51&freeze=1&hud=0';
// bloom 三档（curve 保持默认 0.45）；curve 三档（bloom 保持默认 0.25）
const SHOTS = [
  ['gpu-bloom-0.15', `${CAM}&bloomStrength=0.15`],
  ['gpu-bloom-0.25', `${CAM}&bloomStrength=0.25`],
  ['gpu-bloom-0.40', `${CAM}&bloomStrength=0.40`],
  ['gpu-curve-0.25', `${CAM}&curve=0.25`],
  ['gpu-curve-0.45', `${CAM}&curve=0.45`],
  ['gpu-curve-0.65', `${CAM}&curve=0.65`],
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
    const renderer = await page.evaluate(() => {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      if (!gl) return 'NO_WEBGL';
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
    });
    if (!/NVIDIA|RTX|GeForce/i.test(renderer)) throw new Error('不是 NVIDIA GPU：' + renderer);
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
