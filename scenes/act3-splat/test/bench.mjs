// C5 · 性能门禁：?bench=1 在**标题段稳态**采 5 s，fps / worstFrameMs 参与判定。
//
// 基础态：URL 带 cards=0（与 C1/C2/C3 一致）。逐字卡片层（默认开启）是叠在基础演出之上的
// 额外开销；本门禁守的是"核心标题段（点云基础路径）"的性能线（实测 56–59 fps，留 55 的余量）。
// 手机真模型层（src/gfx/phone3d.js）正在并入，属另一条预算。three 已 vendor 进本幕
// （vendor/three/），所以 act3 根与仓库根两种 server 根都走同一条 GLB 机身路径；
// 要测生产入口就把 ACT3_URL 指到仓库根服务的 /scenes/act3-splat/viewer.html。
//
// 用法：
//   node test/bench.mjs [1280x720]
//   ACT3_URL=http://127.0.0.1:<port>/scenes/act3-splat/viewer.html node test/bench.mjs 1280x720
// 不设 ACT3_URL 时自带 server（只服 act3 根目录，listen 0），不依赖 8123/8124/8134。
//
// 判定：fps >= 55 且 worstFrameMs <= 33（PASS）；DSH_CHROME_COUNT > 4 说明有别的浏览器在抢
// CPU（run-browser-test.ps1 会设置），本次标记 contended 并跳过判定，但仍打印数字。
//
// 留痕（吸收 verify-act3 唯一有价值的部分）：一行 BENCH {...}，含
//   viewer.html / points.bin / src/main.js 的 md5 + gpu + canvas + phase + t。
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const ACT3 = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SIZE = (process.argv[2] || '1280x720').split('x').map(Number);
const WINDOW_T = 16.2; // 标题段稳态（标题在 t≈13.05 开始，?bench=1 原来只到 t≈15.7）
const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.bin': 'application/octet-stream' };

// build 留痕：和 verify-act3 一样取这三个文件的 md5
const md5 = f => crypto.createHash('md5').update(fs.readFileSync(path.join(ACT3, f))).digest('hex');
const build = { 'viewer.html': md5('viewer.html'), 'points.bin': md5('points.bin'), 'src/main.js': md5('src/main.js') };

let server = null, BASE = process.env.ACT3_URL;
if (!BASE) {
  server = createServer(async (req, res) => {
    const file = path.resolve(ACT3, '.' + new URL(req.url, 'http://localhost').pathname);
    if (!file.startsWith(path.resolve(ACT3) + path.sep)) { res.writeHead(403).end(); return; }
    try {
      const info = await stat(file);
      res.writeHead(200, { 'Content-Length': info.size, 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      createReadStream(file).pipe(res);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  BASE = 'http://127.0.0.1:' + server.address().port + '/viewer.html';
  console.log('self-served act3 (point-cloud basic path) at', BASE);
}

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: SIZE[0], height: SIZE[1] } });
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await page.goto(BASE + '?bench=1&hud=0&dprMax=1&cards=0', { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(
    () => { const p = document.getElementById('pick'); return p && getComputedStyle(p).display === 'none'; },
    null,
    { timeout: 180000 }
  );
  const gpu = await page.evaluate(() => {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
  });
  // 预热：等 70 个已渲染帧（≈1.2 s；替代墙钟 sleep）
  const warmFrom = await page.evaluate(() => window.__act3?.state?.frames || 0);
  await page.waitForFunction((f) => (window.__act3?.state?.frames || 0) >= f + 70, warmFrom, { polling: 32, timeout: 120000 });
  // 跳到标题段稳态（?bench=1 的 advanceTo(9.5) 之后由我们接管）
  const atStart = await page.evaluate((T) => { window.__act3.advanceTo(T); return { t: window.__act3.state.t, phase: window.__act3.state.phase }; }, WINDOW_T);
  if (atStart.phase !== 'title') {
    failed = true;
    console.log('BENCH', JSON.stringify({ size: SIZE, gpu, build, error: 'window not in title phase', atStart, errors: errs.slice(0, 4) }));
    throw new Error('bench window must sit in the title segment, got phase=' + atStart.phase + ' t=' + atStart.t);
  }
  // 进标题段后再空转 60 帧（≈1 s）：advanceTo 是同步快进，标题段的纹理/图集/光斑画布是在
  // 后续真实帧里才上传的；不等它们落地就采样，测到的是"快进后的补课时间"，不是稳态。
  const titleFrames = await page.evaluate(() => window.__act3.state.frames);
  await page.waitForFunction((f) => window.__act3.state.frames >= f + 60, titleFrames, { polling: 16, timeout: 60000 });
  const fps = await page.evaluate(() => new Promise((resolve) => {
    const t0 = performance.now();
    let n = 0, worst = 0, last = t0;
    const f = () => {
      const now = performance.now();
      const dt = now - last; last = now;
      if (n > 8) worst = Math.max(worst, dt);
      n++;
      if (now - t0 < 5000) requestAnimationFrame(f);
      else resolve({
        fps: +((n * 1000) / (now - t0)).toFixed(1),
        worstFrameMs: +worst.toFixed(1),
        canvas: [document.getElementById('c').width, document.getElementById('c').height],
        phase: window.__act3?.state?.phase,
        t: +(window.__act3?.state?.t || 0).toFixed(1),
      });
    };
    requestAnimationFrame(f);
  }));
  const contended = Number(process.env.DSH_CHROME_COUNT || 0) > 4;
  const ok = fps.fps >= 55 && fps.worstFrameMs <= 33 && fps.phase === 'title';
  console.log('BENCH', JSON.stringify({
    size: SIZE, gpu, build, ...fps,
    window: { from: WINDOW_T, seconds: 5 },
    contended, pass: contended ? null : ok,
    errors: errs.slice(0, 4),
  }));
  if (contended) console.log('BENCH contended: DSH_CHROME_COUNT=' + process.env.DSH_CHROME_COUNT + ' — timing not trusted, judgement skipped');
  else if (!ok) { failed = true; console.error('BENCH FAIL: need fps>=55 && worstFrameMs<=33 && phase=title, got ' + JSON.stringify(fps)); }
  else console.log('BENCH PASS: title segment steady state');
} finally {
  await browser.close();
  if (server) { server.closeAllConnections?.(); server.close(); }
}
if (failed) process.exitCode = 1;
