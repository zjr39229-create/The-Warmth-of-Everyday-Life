// A3 蒸汽验收：同一机位 关汽 / 开汽 / 推镜终点（真 GPU，1280×720）。
//
// 必须通过 _work/tools/run-browser-test.ps1 运行；需要 8124 静态服务：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act2-visual -Command "node test/shot-a3.mjs"
//
// 验收判据（Lead 定）：
//   1) 招牌能从汽后透出来（不是被整片糊住）；
//   2) 能看清单粒子边缘（不是一坨白）；
//   3) 大块 >0.98 纯白像素：旧版 2.5%，目标 <0.3%；
//   4) 与 bloom 叠加不过曝。
// 指标由 tools/regress_metrics.py 从这些图算（回归门禁用）。
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'a3');
fs.mkdirSync(OUT, { recursive: true });

const SHOTS = [
  ['a3-steam-off', 'pitch=0&yaw=51&freeze=1&hud=0'],
  ['a3-steam-on', 'pitch=0&yaw=51&freeze=1&hud=0&steam=1'],
  ['a3-gaze-end', 'gazeEnd=1&freeze=1&hud=0'],
  ['a3-gaze-end-no-steam', 'gazeEnd=1&steam=0&freeze=1&hud=0'],
  ['a3-steam-bloom-off', 'pitch=0&yaw=51&freeze=1&hud=0&steam=1&bloom=0'],
  ['a3-steam-intense', 'pitch=0&yaw=51&freeze=1&hud=0&steam=1&steamIntensity=1.4'],
  ['a3-steam-post-off', 'pitch=0&yaw=51&freeze=1&hud=0&steam=1&post=0'],
  ['a3-steam-nodepth', 'pitch=0&yaw=51&freeze=1&hud=0&steam=1&steamDepth=0'],
  ['a3-steam-debug', 'pitch=0&yaw=51&freeze=1&hud=0&steam=1&steamDebug=1'],
  ['a3-steam-flip', 'pitch=0&yaw=51&freeze=1&hud=0&steam=1&steamFlip=1'],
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
    // freeze 下主循环只画 3 帧；等 8 帧确保首帧/后期/蒸汽 RT 都出图
    await page.evaluate(() => new Promise((res) => {
      let n = 0;
      const f = () => { if (++n >= 8) res(); else requestAnimationFrame(f); };
      requestAnimationFrame(f);
    }));
    await page.screenshot({ path: path.join(OUT, name + '.png') });
    console.log(name, 'ok', errs.length ? '| errors: ' + errs.join(' | ') : '');
    await page.close();
  }
} finally {
  await browser.close();
}



