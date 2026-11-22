// C5 · 性能门禁：?bench=1 在**标题段稳态**采 5 s，fps / worstFrameMs 参与判定。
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
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SIZE = (process.argv[2] || '1280x720').split('x').map(Number);
const WINDOW_T = 16.2; // 标题段稳态（标题在 t≈13.05 开始，?bench=1 原来只到 t≈15.7）
const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.bin': 'application/octet-stream' };

// build 留痕：和 verify-act3 一样取这三个文件的 md5
const md5 = f => crypto.createHash('md5').update(fs.readFileSync(path.join(ROOT, f))).digest('hex');
const build = { 'viewer.html': md5('viewer.html'), 'points.bin': md5('points.bin'), 'src/main.js': md5('src/main.js') };

let server = null, BASE = process.env.ACT3_URL;
if (!BASE) {
  server = createServer(async (req, res) => {
    const file = path.resolve(ROOT, '.' + new URL(req.url, 'http://localhost').pathname);
    if (!file.startsWith(path.resolve(ROOT) + path.sep)) { res.writeHead(403).end(); return; }
    try {
      const info = await stat(file);
      res.writeHead(200, { 'Content-Length': info.size, 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      createReadStream(file).pipe(res);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  BASE = 'http://127.0.0.1:' + server.address().port + '/viewer.html';
  console.log('self-served act3 at', BASE);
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
  await page.goto(BASE + '?bench=1&hud=0&dprMax=1', { waitUntil: 'load', timeout: 180000 });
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
