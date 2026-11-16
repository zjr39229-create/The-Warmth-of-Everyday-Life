// A1 终版对比图：P2/P3 × 绿桌/白桌（1280×720，同机位同参数，只差桌子）。
//
// 必须通过 _work/tools/run-browser-test.ps1 运行（串行 + chrome 钉 6 核）：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act2-visual -Command "node test/shot-a1.mjs"
//
// playwright-core 只有 act1-scene/node_modules 里有一份，这里用 createRequire 显式指过去
// （act2-runtime 不装自己的 node_modules，避免和 act1 抢依赖）。
// 需要先起静态服务：仓库根 `python -m http.server 8124 --bind 127.0.0.1`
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
const OUT = path.join(ROOT, 'shots', 'a1');
fs.mkdirSync(OUT, { recursive: true });

// [名字, 查询串]；P2 = 常态，P3 = 吃面弯腰；白桌用 ?table=white（同几何同点位，只差反照率）
const SHOTS = [
  ['a1-p2-green', 'pitch=-48&yaw=50.6&freeze=1&hud=0'],
  ['a1-p2-white', 'pitch=-48&yaw=50.6&freeze=1&hud=0&table=white'],
  ['a1-p3-green', 'pitch=-48&yaw=50.6&lean=1&freeze=1&hud=0'],
  ['a1-p3-white', 'pitch=-48&yaw=50.6&lean=1&freeze=1&hud=0&table=white'],
];

const browser = await chromium.launch({
  executablePath: CHROME,
  // 真 GPU（RTX 5060）：颜色/曝光才和用户看到的一致；不要 swiftshader
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
try {
  for (const [name, q] of SHOTS) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(BASE + '?' + q, { waitUntil: 'load', timeout: 180000 });
    // 开跑前确认真 GPU：用页面的 WebGL 上下文读 UNMASKED_RENDERER_WEBGL
    const renderer = await page.evaluate(() => {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      if (!gl) return 'NO_WEBGL';
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
                 : String(gl.getParameter(gl.RENDERER));
    });
    console.log('[gpu]', name, renderer);
    if (!/NVIDIA|RTX|GeForce/i.test(renderer)) {
      throw new Error('不是 NVIDIA GPU，终止出图：' + renderer);
    }
    // boot 完成：__stats 已写、载入层已隐藏
    await page.waitForFunction(
      () => !!window.__stats && document.getElementById('load')?.style.display === 'none',
      { timeout: 180000 }
    );
    // freeze 模式下主循环只画 3 帧就停；这里再等 6 帧确保首帧与后期 RT 都已出图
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
