// B 验收：白 outline（focus / highlight / 无焦点）+ 蒸汽浓度两档（默认 vs +40%）
//
// 必须通过 _work/tools/run-browser-test.ps1 运行；需要 8124 静态服务。
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT2_URL || 'http://127.0.0.1:8124/scenes/act2-noodles/act2-runtime/';
const OUT = path.join(ROOT, 'shots', 'b');
fs.mkdirSync(OUT, { recursive: true });

const SHOTS = [
  // 白 outline：低头看碗（焦点在碗上）
  ['b-outline-focus', 'pitch=-48&yaw=50.6&freeze=1&hud=0'],
  // 无焦点：同一俯角但偏航 13°，碗不在 8° 锥内 → 不应有 outline / 提示
  ['b-outline-off', 'pitch=-48&yaw=64&freeze=1&hud=0'],
  // 光球 highlight 与玩家焦点独立：俯角 -60（不聚焦碗）但强制点亮碗
  ['b-highlight-only', 'pitch=-60&yaw=50.6&freeze=1&hud=0&highlight=bowl'],
  ['b-outline-off-samecam', 'pitch=-48&yaw=50.6&freeze=1&hud=0&outline=0'],
  // 蒸汽浓度：默认 / +40%
  ['b-steam-1.0', 'pitch=0&yaw=51&freeze=1&hud=0&steam=1'],
  ['b-steam-1.4', 'pitch=0&yaw=51&freeze=1&hud=0&steam=1&steamIntensity=1.4'],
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
    // 顺便把注册表接口的运行时状态记下来（外壳/光球契约自检）
    const api = await page.evaluate(() => {
      const it = window.__interact;
      if (!it) return { ok: false };
      return {
        ok: true,
        ids: it.items.map((i) => i.id),
        focus: it.focus ? it.focus.id : null,
        anchors: it.anchors(undefined, { w: 1280, h: 720 }),
        labels: it.items.map((i) => ({ id: i.id, label: i.label, enabled: i.enabled })),
      };
    });
    console.log(name, 'ok | focus=', api.focus, '| anchors=', JSON.stringify(api.anchors?.map((a) => [a.id, Math.round(a.screenPos.x), Math.round(a.screenPos.y)])));
    await page.evaluate(() => new Promise((res) => {
      let n = 0;
      const f = () => { if (++n >= 8) res(); else requestAnimationFrame(f); };
      requestAnimationFrame(f);
    }));
    await page.screenshot({ path: path.join(OUT, name + '.png') });
    if (errs.length) console.log('  errors:', errs.join(' | '));
    await page.close();
  }
} finally {
  await browser.close();
}

