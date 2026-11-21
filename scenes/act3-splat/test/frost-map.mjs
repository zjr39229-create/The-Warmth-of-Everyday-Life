// 毛玻璃坐标系门禁：quad→uv 映射 + mask atlas 墨迹与 DOM 字形纸面 bbox 对齐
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
  await page.waitForTimeout(300);
  const snapUrl = await page.evaluate(() => window.__act3.snapshot());
  await page.evaluate(() => {
    const st = document.createElement('style');
    st.textContent = '#c{visibility:hidden!important} #inscription svg text{fill:#ffffff!important}';
    document.head.append(st);
  });
  await page.waitForTimeout(200);
  const inkUrl = (await page.screenshot()).toString('base64');
  await writeFile(path.join(out, 'uv.png'), Buffer.from(snapUrl.split(',')[1], 'base64'));

  // 页内同时取：quad、canvas 尺寸、atlas 墨迹 bbox、DOM 字形纸面 bbox
  const data = await page.evaluate(async (ink64) => {
    const pd = window.__postDebug;
    const item = pd.frost.items[0];
    const c = document.querySelector('#c');
    const img = new Image();
    img.src = window.__act3.snapshot();
    await img.decode();
    const cv = document.createElement('canvas');
    cv.width = img.width; cv.height = img.height;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const px = ctx.getImageData(0, 0, img.width, img.height).data;
    const at = (x, y) => {
      const X = Math.max(0, Math.min(img.width - 1, Math.round(x)));
      const Y = Math.max(0, Math.min(img.height - 1, Math.round(y)));
      const i = (Y * img.width + X) * 4;
      return [px[i], px[i + 1], px[i + 2]];
    };
    const dpr = c.width / innerWidth;
    const q = item.quad;
    // 用与 shader 同形的单应（paper→screen）算采样点，避免用 bilinear 近似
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
    const [Wp, Hp] = item.size;
    const H = homography([[0, 0], [Wp, 0], [Wp, Hp], [0, Hp]], q);
    const fwd = (u, v) => {
      const x = H[0] * u + H[1] * v + H[2], y = H[3] * u + H[4] * v + H[5], w2 = H[6] * u + H[7] * v + 1;
      return [x / w2, y / w2];
    };
    const sample = (u, v) => { const p = fwd(u * Wp, v * Hp); return at(p[0] * dpr, p[1] * dpr); };
    const corners = [sample(0.08, 0.08), sample(0.92, 0.08), sample(0.92, 0.92), sample(0.08, 0.92)];
    const center = sample(0.5, 0.5);
    // atlas 墨迹 bbox
    const fc = pd.frost.canvas;
    const fctx = fc.getContext('2d', { willReadFrequently: true });
    const s = item.slot;
    const a = fctx.getImageData(s.x, s.y, s.w, s.h).data;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
      if (a[(y * s.w + x) * 4 + 3] > 128) {
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      }
    }
    // atlas slot 内 1px padding：纸面坐标 = (slot 内像素 - 1)
    const paperMask = { x0: x0 - 1, y0: y0 - 1, x1: x1 - 1, y1: y1 - 1 };
    // DOM 字形纸面 bbox：viewBox → paper 映射
    const svg = document.querySelector('#inscription svg');
    const pcs = getComputedStyle(document.querySelector('#inscription'));
    const padL = parseFloat(pcs.paddingLeft), padT = parseFloat(pcs.paddingTop);
    const small = document.querySelector('#inscription small');
    const scs = small ? getComputedStyle(small) : null;
    const smallH = small ? small.offsetHeight + (parseFloat(scs.marginTop) || 0) + (parseFloat(scs.marginBottom) || 0) : 0;
    const contentW = document.querySelector('#inscription').clientWidth - padL - parseFloat(pcs.paddingRight);
    const svgH = parseFloat(getComputedStyle(svg).height);
    const vbW = 428, vbH = 100;
    const k = Math.min(contentW / vbW, svgH / vbH);
    const ox = padL + (contentW - vbW * k) / 2, oy = padT + smallH + (svgH - vbH * k) / 2;
    let tx0 = 1e9, ty0 = 1e9, tx1 = -1e9, ty1 = -1e9;
    for (const t of svg.querySelectorAll('text')) {
      const bb = t.getBBox();
      const ct = t.parentElement.getCTM();
      const pts = [[bb.x, bb.y], [bb.x + bb.width, bb.y], [bb.x, bb.y + bb.height], [bb.x + bb.width, bb.y + bb.height]];
      for (const [ux, uy] of pts) {
        const p = new DOMPoint(ux, uy).matrixTransform(ct);
        const px2 = ox + p.x * k, py2 = oy + p.y * k;
        tx0 = Math.min(tx0, px2); ty0 = Math.min(ty0, py2); tx1 = Math.max(tx1, px2); ty1 = Math.max(ty1, py2);
      }
    }
    // DOM 墨迹（CSS px，来自隐藏 canvas 的页面截图）
    const im2 = new Image(); im2.src = 'data:image/png;base64,' + ink64; await im2.decode();
    const c2 = document.createElement('canvas'); c2.width = im2.width; c2.height = im2.height;
    const x2 = c2.getContext('2d', { willReadFrequently: true }); x2.drawImage(im2, 0, 0);
    const d2 = x2.getImageData(0, 0, im2.width, im2.height).data;
    let ix0 = 1e9, iy0 = 1e9, ix1 = -1e9, iy1 = -1e9, inkN = 0;
    for (let y = 0; y < im2.height; y++) for (let x = 0; x < im2.width; x++) {
      const i = (y * im2.width + x) * 4;
      if (Math.min(d2[i], d2[i + 1], d2[i + 2]) > 238) {
        inkN++; ix0 = Math.min(ix0, x); iy0 = Math.min(iy0, y); ix1 = Math.max(ix1, x); iy1 = Math.max(iy1, y);
      }
    }
    // 遮罩墨迹（纸面）→ 屏幕（用同一 H）
    const mp = [[paperMask.x0, paperMask.y0], [paperMask.x1, paperMask.y0], [paperMask.x1, paperMask.y1], [paperMask.x0, paperMask.y1]]
      .map(([u, v]) => {
        const x = H[0] * u + H[1] * v + H[2], y = H[3] * u + H[4] * v + H[5], w2 = H[6] * u + H[7] * v + 1;
        return [x / w2, y / w2];
      });
    const msx0 = Math.min(...mp.map(p => p[0])), msx1 = Math.max(...mp.map(p => p[0]));
    const msy0 = Math.min(...mp.map(p => p[1])), msy1 = Math.max(...mp.map(p => p[1]));
    return { corners, center, paperMask, ink: { x0: ix0, y0: iy0, x1: ix1, y1: iy1, n: inkN },
      maskScreen: { x0: msx0, y0: msy0, x1: msx1, y1: msy1 },
      slot: { w: s.w, h: s.h }, paper: item.size,
      maskState: window.__frostMaskState, scale: pd.gl.getUniform(pd.pComp, pd.uComp.uFrostScale), canvasW: c.width, innerW: innerWidth };
  }, inkUrl);

  console.log('MAP', JSON.stringify(data));
  const [c00, c10, c11, c01] = data.corners;
  const near = (got, want, tol = 10) => got.every((v, i) => Math.abs(v - want[i]) <= tol);
  const e = (t) => t * 255;
  assert(near(c00, [e(0.08), e(0.08), 0]), 'uv at (0.08,0.08): ' + JSON.stringify(c00));
  assert(near(c10, [e(0.92), e(0.08), 0]), 'uv at (0.92,0.08): ' + JSON.stringify(c10));
  assert(near(c11, [e(0.92), e(0.92), 0]), 'uv at (0.92,0.92): ' + JSON.stringify(c11));
  assert(near(c01, [e(0.08), e(0.92), 0]), 'uv at (0.08,0.92): ' + JSON.stringify(c01));
  assert(near(data.center, [e(0.5), e(0.5), 0], 12), 'uv at center: ' + JSON.stringify(data.center));

  // 遮罩（纸面）映射到屏幕后，与 DOM 墨迹比较（CSS px）
  const mk = data.maskScreen, ink = data.ink;
  const dx = (mk.x0 + mk.x1) / 2 - (ink.x0 + ink.x1) / 2;
  const dy = (mk.y0 + mk.y1) / 2 - (ink.y0 + ink.y1) / 2;
  const dw = (mk.x1 - mk.x0) - (ink.x1 - ink.x0);
  const dh = (mk.y1 - mk.y0) - (ink.y1 - ink.y0);
  console.log('SCREEN', JSON.stringify({ maskScreen: mk, ink, dx, dy, dw, dh }));
  assert(ink.n > 5000, 'no DOM ink: ' + JSON.stringify(ink));
  assert(Math.abs(dx) <= 10 && Math.abs(dy) <= 10, 'frost mask must align with DOM ink (screen px): ' + JSON.stringify({ dx, dy }));
  assert(Math.abs(dw) <= 24 && Math.abs(dh) <= 24, 'frost mask size must match DOM ink: ' + JSON.stringify({ dw, dh }));
  assert.deepEqual(errors, []);
  console.log('PASS frost map: uv corners ok, ink Δ(' + dx.toFixed(1) + ', ' + dy.toFixed(1) + '), size Δ(' + sw.toFixed(1) + ', ' + sh.toFixed(1) + ')');
} finally {
  await browser?.close();
  server.closeAllConnections?.();
  server.close();
}
