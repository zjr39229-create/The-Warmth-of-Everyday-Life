// act3 基线探针（只读，不改 viewer）：
//   1) 640×360 / 1280×720 两档稳态帧率（当前裸 WebGL2 viewer，未加任何后期）
//   2) GPU / WebGL2 能力位（half-float RT / depth texture / 点径上限）
//   3) 起始机位截图（隐藏调试 UI），存到 _work/notes/，给"镜像 vs 正确"对照用
//
// 必须通过全局串行锁跑：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act3 `
//        -Command "cd 'E:\Integration\scenes\act3-splat'; node test/perf-probe.mjs"
// 静态服务：仓库根 `python -m http.server 8124 --bind 127.0.0.1`（默认 8124）
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', '..', '_work', 'notes');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT3_URL || 'http://127.0.0.1:8124/scenes/act3-splat/viewer.html';

const SIZES = [
  [640, 360],
  [1280, 720],
];

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});

const out = { base: BASE, gpu: null, gl: null, runs: [], shots: [] };

try {
  for (const [w, h] of SIZES) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    const t0 = Date.now();
    await page.goto(BASE, { waitUntil: 'load', timeout: 180000 });
    if (!out.gpu) {
      out.gpu = await page.evaluate(() => {
        const c = document.createElement('canvas');
        const gl = c.getContext('webgl2');
        if (!gl) return 'NO_WEBGL2';
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        return {
          renderer: ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER)),
          vendor: ext ? String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)) : '',
          version: String(gl.getParameter(gl.VERSION)),
        };
      });
      out.gl = await page.evaluate(() => {
        const c = document.createElement('canvas');
        const gl = c.getContext('webgl2');
        const has = (n) => !!gl.getExtension(n);
        gl.getExtension('EXT_color_buffer_float');
        return {
          colorBufferFloat: has('EXT_color_buffer_float'),
          colorBufferHalfFloat: has('EXT_color_buffer_half_float'),
          floatBlend: has('EXT_float_blend'),
          pointSizeRange: Array.from(gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) || []),
          maxTex: gl.getParameter(gl.MAX_TEXTURE_SIZE),
        };
      });
    }
    await page.waitForFunction(
      () => {
        const p = document.getElementById('pick');
        return p && getComputedStyle(p).display === 'none';
      },
      { timeout: 180000 }
    );
    const loadMs = Date.now() - t0;
    await page.evaluate(() => new Promise((r) => setTimeout(r, 1000))); // 预热
    const fps = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const t0 = performance.now();
          let n = 0;
          let worst = 0;
          let last = t0;
          const f = () => {
            const now = performance.now();
            worst = Math.max(worst, now - last);
            last = now;
            n++;
            if (now - t0 < 4000) requestAnimationFrame(f);
            else
              resolve({
                fps: +((n * 1000) / (now - t0)).toFixed(1),
                worstFrameMs: +worst.toFixed(1),
                canvas: [document.getElementById('c').width, document.getElementById('c').height],
                dpr: devicePixelRatio,
              });
          };
          requestAnimationFrame(f);
        })
    );
    out.runs.push({ size: [w, h], loadMs, ...fps, errors: errs.slice(0, 4) });
    console.log(JSON.stringify(out.runs[out.runs.length - 1]));

    if (w === 1280) {
      // 隐藏调试 UI，截三张：起始机位 / 低头 -15° / 抬头 +4°（给机位与镜像对照）
      await page.evaluate(() => {
        for (const id of ['hud', 'fps', 'bar', 'pick']) {
          const el = document.getElementById(id);
          if (el) el.style.display = 'none';
        }
      });
      const shots = [
        ['viewer-before-startcam', null, null],
        ['viewer-before-pitchm15', -15, null],
        ['viewer-before-pitchp4', 4, null],
      ];
      for (const [name, pitchDeg] of shots) {
        await page.evaluate((pitchDeg) => {
          try {
            // eslint-disable-next-line no-undef
            if (pitchDeg === null) cam.pitch = 0.9 * Math.PI / 180;
            // eslint-disable-next-line no-undef
            else cam.pitch = pitchDeg * Math.PI / 180;
          } catch (e) {
            /* cam 不可见就保持默认 */
          }
        }, pitchDeg);
        await page.evaluate(
          () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        );
        const p = path.join(OUT, name + '.png');
        await page.locator('#c').screenshot({ path: p });
        out.shots.push(p);
        console.log('shot', p);
      }
    }
    await page.close();
  }
} finally {
  await browser.close();
}

console.log('PROBE ' + JSON.stringify(out, null, 1));
