// 毛玻璃坐标系门禁：quad→uv（shader vs 页面数学）＋ 遮罩↔DOM 字形（屏幕空间）
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat, readFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.resolve(root, '../../.tmp/act3-print/frost-map');
await mkdir(out, { recursive: true });
const { chromium } = createRequire(new URL('../../act1-phone/act1-scene/package.json', import.meta.url))('playwright-core');

const server = createServer(async (req, res) => {
  const file = path.resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
  try {
    const info = await stat(file);
    res.writeHead(200, {
      'Content-Length': info.size,
      'Content-Type': ({ '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' })[path.extname(file)] || 'application/octet-stream',
    });
    createReadStream(file).pipe(res);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));

const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 810 } });
page.setDefaultTimeout(30000);
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
try {
  await page.goto('http://127.0.0.1:' + server.address().port + '/viewer.html?preload=1&scale=0.85&frostdbg=3');
  await page.waitForFunction(() => window.__act3?.ready() || document.querySelector('#err').textContent, {}, { polling: 100 });
  const photo = JSON.parse(await readFile(path.join(root, 'test/fixtures/act2-photo.json'))).dataURL;
  await page.evaluate(url => { for (const [type, payload] of [['photo', { dataURL: url }], ['activate', {}]]) window.postMessage({ v: 1, type, payload }, location.origin); }, photo);
  await page.waitForFunction(() => window.__act3.state.started && document.querySelector('#screenPhoto').src.startsWith('data:'), {}, { polling: 20 });
  const seek = t => page.evaluate(x => window.__act3.advanceTo(x), t);
  await seek(8);
  const b = await page.locator('.notice').boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await seek(10.4);
  await page.locator('#reply').focus();
  await page.keyboard.insertText('这就来。');
  await seek(10.46);
  await page.keyboard.press('Enter');
  await seek(12.5);
  await page.mouse.click(30, 200);
  await page.evaluate(() => { window.__act3.params.TIME.speed = 1; });
  await seek(20);
  await page.evaluate(() => { window.__act3.params.TIME.speed = 0; });
  await page.waitForTimeout(400);
  const snapUrl = await page.evaluate(() => window.__act3.snapshot());
  await writeFile(path.join(out, 'uv.png'), Buffer.from(snapUrl.split(',')[1], 'base64'));
  await page.evaluate(() => {
    const st = document.createElement('style');
    st.textContent = '#c{visibility:hidden!important} #inscription svg text{fill:#ffffff!important} #strings,#inscription small,#inscription footer,.folio,.colophon,#tapHint,.reply-hint{display:none!important}';
    document.head.append(st);
  });
  await page.waitForTimeout(200);
  const inkUrl = (await page.screenshot()).toString('base64');
  await writeFile(path.join(out, 'ink.png'), Buffer.from(inkUrl, 'base64'));

  const data = await page.evaluate(async (ink64) => {
    const homography = (src, dst) => {
      const A = [], b = [];
      for (let i = 0; i < 4; i++) {
        const [u, v] = src[i], [x, y] = dst[i];
        A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x);
        A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y);
      }
      const n = 8;
      for (let col = 0; col < n; col++) {
        let piv = col;
        for (let r = col + 1; r < n; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
        [A[col], A[piv]] = [A[piv], A[col]]; [b[col], b[piv]] = [b[piv], b[col]];
        const d = A[col][col]; if (Math.abs(d) < 1e-12) return null;
        for (let c = col; c < n; c++) A[col][c] /= d; b[col] /= d;
        for (let r = 0; r < n; r++) {
          if (r === col) continue;
          const f2 = A[r][col]; if (!f2) continue;
          for (let c = col; c < n; c++) A[r][c] -= f2 * A[col][c];
          b[r] -= f2 * b[col];
        }
      }
      return [b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], 1];
    };
    const invert3 = (m) => {
      const a = m[0], b = m[1], c = m[2], d = m[3], e = m[4], f = m[5], g = m[6], h = m[7], i = m[8];
      const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
      const det = a * A + b * B + c * C; const id = 1 / det;
      return [A * id, -(b * i - c * h) * id, (b * f - c * e) * id,
        B * id, (a * i - c * g) * id, -(a * f - c * d) * id,
        C * id, -(a * h - b * g) * id, (a * e - b * d) * id];
    };
    const pd = window.__postDebug;
    const item = pd.frost.items[0];
    const [Wp, Hp] = item.size;
    const H = homography([[0, 0], [Wp, 0], [Wp, Hp], [0, Hp]], item.quad);
    const Hi = invert3(H);
    const fwd = (u, v) => {
      const x = H[0] * u + H[1] * v + H[2], y = H[3] * u + H[4] * v + H[5], w2 = H[6] * u + H[7] * v + 1;
      return [x / w2, y / w2];
    };
    const back = (x, y) => {
      const px = Hi[0] * x + Hi[1] * y + Hi[2], py = Hi[3] * x + Hi[4] * y + Hi[5], w3 = Hi[6] * x + Hi[7] * y + Hi[8];
      return [px / w3 / Wp, py / w3 / Hp];
    };
    const cv = document.querySelector('#c');
    const dpr = cv.width / innerWidth;
    const img = new Image(); img.src = window.__act3.snapshot(); await img.decode();
    const cc = document.createElement('canvas'); cc.width = img.width; cc.height = img.height;
    const ctx = cc.getContext('2d', { willReadFrequently: true }); ctx.drawImage(img, 0, 0);
    const px = ctx.getImageData(0, 0, img.width, img.height).data;
    const at = (x, y) => {
      const X = Math.max(0, Math.min(img.width - 1, Math.round(x)));
      const Y = Math.max(0, Math.min(img.height - 1, Math.round(y)));
      const i = (Y * img.width + X) * 4;
      return [px[i], px[i + 1], px[i + 2]];
    };
    // 红色遮罩帧（mode=1）：直接在屏幕空间取遮罩像素 bbox/重心
    const grabMode = async (mode) => {
      window.__frostdbgMode = mode;
      const url = window.__act3.snapshot();
      const im = new Image(); im.src = url; await im.decode();
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0);
      return { w: im.width, h: im.height, d: x.getImageData(0, 0, im.width, im.height).data };
    };
    const redImg = await grabMode(1);
    window.__frostdbgMode = 0;
    let rx0 = 1e9, ry0 = 1e9, rx1 = -1e9, ry1 = -1e9, rN = 0, rcx = 0, rcy = 0;
    for (let y = 0; y < redImg.h; y++) for (let x = 0; x < redImg.w; x++) {
      const i = (y * redImg.w + x) * 4;
      if (redImg.d[i] > 150 && redImg.d[i + 1] < 90 && redImg.d[i + 2] < 90) {
        rN++; rcx += x / dpr; rcy += y / dpr;
        rx0 = Math.min(rx0, x / dpr); ry0 = Math.min(ry0, y / dpr); rx1 = Math.max(rx1, x / dpr); ry1 = Math.max(ry1, y / dpr);
      }
    }
    const maskPixels = { n: rN, cx: rcx / Math.max(1, rN), cy: rcy / Math.max(1, rN), x0: rx0, y0: ry0, x1: rx1, y1: ry1 };

    const pts = [[0.08, 0.08], [0.92, 0.08], [0.92, 0.92], [0.08, 0.92], [0.5, 0.5]];
    const samples = pts.map(([u, v]) => {
      const [x, y] = fwd(u * Wp, v * Hp);
      return { want: [u, v], css: [x, y], color: at(x * dpr, y * dpr), back: back(x, y) };
    });
    const s = item.slot;
    const fctx = pd.frost.canvas.getContext('2d', { willReadFrequently: true });
    const a = fctx.getImageData(s.x, s.y, s.w, s.h).data;
    let mx0 = 1e9, my0 = 1e9, mx1 = -1e9, my1 = -1e9;
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
      if (a[(y * s.w + x) * 4 + 3] > 128) { mx0 = Math.min(mx0, x); my0 = Math.min(my0, y); mx1 = Math.max(mx1, x); my1 = Math.max(my1, y); }
    }
    const paperMask = { x0: mx0 - 1, y0: my0 - 1, x1: mx1 - 1, y1: my1 - 1 };
    const mp = [[paperMask.x0, paperMask.y0], [paperMask.x1, paperMask.y0], [paperMask.x1, paperMask.y1], [paperMask.x0, paperMask.y1]].map(([u, v]) => fwd(u, v));
    const maskScreen = {
      x0: Math.min(...mp.map(p => p[0])), y0: Math.min(...mp.map(p => p[1])),
      x1: Math.max(...mp.map(p => p[0])), y1: Math.max(...mp.map(p => p[1])),
    };
    const im2 = new Image(); im2.src = 'data:image/png;base64,' + ink64; await im2.decode();
    const c2 = document.createElement('canvas'); c2.width = im2.width; c2.height = im2.height;
    const x2 = c2.getContext('2d', { willReadFrequently: true }); x2.drawImage(im2, 0, 0);
    const d2 = x2.getImageData(0, 0, im2.width, im2.height).data;
    const pad = 80;
    const bx0 = Math.max(0, Math.floor(maskScreen.x0 - pad)), by0 = Math.max(0, Math.floor(maskScreen.y0 - pad));
    const bx1 = Math.min(im2.width - 1, Math.ceil(maskScreen.x1 + pad)), by1 = Math.min(im2.height - 1, Math.ceil(maskScreen.y1 + pad));
    let ix0 = 1e9, iy0 = 1e9, ix1 = -1e9, iy1 = -1e9, inkN = 0;
    for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) {
      const i = (y * im2.width + x) * 4;
      if (Math.min(d2[i], d2[i + 1], d2[i + 2]) > 238) { inkN++; ix0 = Math.min(ix0, x); iy0 = Math.min(iy0, y); ix1 = Math.max(ix1, x); iy1 = Math.max(iy1, y); }
    }
    // DOM 墨迹 → 纸面（用 Hinv 反算四角）
    const inkPaperPts = [[ix0, iy0], [ix1, iy0], [ix1, iy1], [ix0, iy1]].map(([x, y]) => {
      const px2 = Hi[0] * x + Hi[1] * y + Hi[2], py2 = Hi[3] * x + Hi[4] * y + Hi[5], w3 = Hi[6] * x + Hi[7] * y + Hi[8];
      return [px2 / w3, py2 / w3];
    });
    const inkPaper = {
      x0: Math.min(...inkPaperPts.map(p => p[0])), y0: Math.min(...inkPaperPts.map(p => p[1])),
      x1: Math.max(...inkPaperPts.map(p => p[0])), y1: Math.max(...inkPaperPts.map(p => p[1])),
    };
    return { samples, paperMask, inkPaper, maskPixels, maskScreen, ink: { x0: ix0, y0: iy0, x1: ix1, y1: iy1, n: inkN, crop: [bx0, by0, bx1, by1] }, dpr, canvas: [img.width, img.height] };
  }, inkUrl);

  console.log('SAMPLES', JSON.stringify(data.samples.map(s => ({ w: s.want, c: s.css, col: s.color, b: s.back }))));
  console.log('MASK', JSON.stringify({ maskScreen: data.maskScreen, ink: data.ink, paperMask: data.paperMask, inkPaper: data.inkPaper }));
  for (const s of data.samples) {
    assert(Math.abs(s.back[0] - s.want[0]) < 0.01 && Math.abs(s.back[1] - s.want[1]) < 0.01, 'page inverse homography mismatch: ' + JSON.stringify(s));
    if (Math.abs(s.color[0] - s.back[0] * 255) > 14 || Math.abs(s.color[1] - s.back[1] * 255) > 14) {
      console.log('UV-MISMATCH', JSON.stringify(s));
    }
  }
  const mp = data.maskPixels, ink = data.ink;
  const icx = (ink.x0 + ink.x1) / 2, icy = (ink.y0 + ink.y1) / 2;
  const dx = mp.cx - icx, dy = mp.cy - icy;
  const dw = (mp.x1 - mp.x0) - (ink.x1 - ink.x0), dh = (mp.y1 - mp.y0) - (ink.y1 - ink.y0);
  console.log('SCREEN', JSON.stringify({ maskPixels: { n: mp.n, cx: mp.cx, cy: mp.cy, box: [mp.x0, mp.y0, mp.x1, mp.y1] }, ink, dx, dy, dw, dh }));
  assert(mp.n > 8000, 'no frost mask pixels: ' + JSON.stringify(mp));
  assert(ink.n > 5000, 'no DOM ink in crop: ' + JSON.stringify(ink));
  assert(Math.abs(dx) <= 4 && Math.abs(dy) <= 4, 'mask must be centred on ink: ' + JSON.stringify({ dx, dy }));
  assert(Math.abs(dw) <= 12 && Math.abs(dh) <= 12, 'mask size must match ink: ' + JSON.stringify({ dw, dh }));
  assert.deepEqual(errors, []);
  console.log('PASS frost map: Δ(' + dx.toFixed(1) + ',' + dy.toFixed(1) + ') sizeΔ(' + dw.toFixed(1) + ',' + dh.toFixed(1) + ')');
} finally {
  await browser?.close();
  server.closeAllConnections?.();
  server.close();
}
