// 毛玻璃坐标系门禁：
// A. quad→uv：shader 调试输出（绕过后处理）与页面单应反算逐点一致；
// B. 逐字形对齐：红遮罩像素与 DOM 墨迹像素都通过同一单应逆变换回纸面，
//    在每个 DOM 字形的纸面 x 区间内比较中心/尺寸（纸面 px）。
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
  await page.goto('http://127.0.0.1:' + server.address().port + '/viewer.html?preload=1&scale=0.85');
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
  await page.waitForTimeout(500);

  // 红遮罩（canvas 快照）
  const redUrl = await page.evaluate(() => {
    window.__frostdbgMode = 1;
    const u = window.__act3.snapshot();
    window.__frostdbgMode = 0;
    return u;
  });
  await writeFile(path.join(out, 'red.png'), Buffer.from(redUrl.split(',')[1], 'base64'));
  // DOM 墨迹（隐藏 canvas / 其他白色 UI，白字不透明）
  await page.evaluate(() => {
    const st = document.createElement('style');
    st.textContent = '#c{visibility:hidden!important} #inscription svg text{fill:#ffffff!important} #strings,#inscription small,#inscription footer,.folio,.colophon,#tapHint,.reply-hint,.light-sheet{display:none!important}';
    document.head.append(st);
  });
  await page.waitForTimeout(200);
  const inkBuf = await page.screenshot();
  await writeFile(path.join(out, 'ink.png'), inkBuf);

  const data = await page.evaluate(async ([red64, ink64]) => {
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
          const f = A[r][col]; if (!f) continue;
          for (let c = col; c < n; c++) A[r][c] -= f * A[col][c];
          b[r] -= f * b[col];
        }
      }
      return [b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], 1];
    };
    const pd = window.__postDebug;
    const item = pd.frost.items[0];
    const [Wp, Hp] = item.size;
    const H = homography([[0, 0], [Wp, 0], [Wp, Hp], [0, Hp]], item.quad);
    const det = H[0] * (H[4] * H[8] - H[5] * H[7]) - H[1] * (H[3] * H[8] - H[5] * H[6]) + H[2] * (H[3] * H[7] - H[4] * H[6]);
    const inv = [(H[4] * H[8] - H[5] * H[7]) / det, -(H[1] * H[8] - H[2] * H[7]) / det, (H[1] * H[5] - H[2] * H[4]) / det,
      -(H[3] * H[8] - H[5] * H[6]) / det, (H[0] * H[8] - H[2] * H[6]) / det, -(H[0] * H[5] - H[2] * H[3]) / det,
      (H[3] * H[7] - H[4] * H[6]) / det, -(H[0] * H[7] - H[1] * H[6]) / det, (H[0] * H[4] - H[1] * H[3]) / det];
    const toPaper = (x, y) => {
      const px = inv[0] * x + inv[1] * y + inv[2], py = inv[3] * x + inv[4] * y + inv[5], w = inv[6] * x + inv[7] * y + inv[8];
      return [px / w, py / w];
    };
    const load = async (b64) => {
      const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode();
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0);
      return { w: im.width, h: im.height, d: x.getImageData(0, 0, im.width, im.height).data };
    };
    const R = await load(red64), I = await load(ink64);
    const dpr = document.querySelector('#c').width / innerWidth;
    const paperPoints = (img, test, scale) => {
      const pts = [];
      for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
        const i = (y * img.w + x) * 4;
        if (test(img.d, i)) pts.push(toPaper(x / scale, y / scale));
      }
      return pts;
    };
    const redPts = paperPoints(R, (d, i) => d[i] > 150 && d[i + 1] < 60 && d[i + 2] < 60, dpr);
    const inkPts = paperPoints(I, (d, i) => Math.min(d[i], d[i + 1], d[i + 2]) > 238, 1);
    // A. uv 采样（同一 H 前向）
    const fwd = (u, v) => { const x = H[0] * u + H[1] * v + H[2], y = H[3] * u + H[4] * v + H[5], w = H[6] * u + H[7] * v + 1; return [x / w, y / w]; };
    const grabUV = async () => {
      window.__frostdbgMode = 3;
      const url = window.__act3.snapshot();
      window.__frostdbgMode = 0;
      const im = new Image(); im.src = url; await im.decode();
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0);
      return { w: im.width, h: im.height, d: x.getImageData(0, 0, im.width, im.height).data };
    };
    const U = await grabUV();
    const at = (img, cssX, cssY) => {
      const X = Math.max(0, Math.min(img.w - 1, Math.round(cssX * dpr)));
      const Y = Math.max(0, Math.min(img.h - 1, Math.round(cssY * dpr)));
      const i = (Y * img.w + X) * 4;
      return [img.d[i] / 255, img.d[i + 1] / 255];
    };
    const pts = [[0.1, 0.1], [0.5, 0.5], [0.9, 0.9], [0.1, 0.9], [0.9, 0.1]];
    const uvSamples = pts.map(([u, v]) => {
      const css = fwd(u * Wp, v * Hp);
      return { want: [u, v], seen: at(U, css[0], css[1]) };
    });
    // B. 逐字形区间（DOM text 纸面 x 区间）
    const svg = document.querySelector('#inscription svg');
    const glyphRanges = [...svg.querySelectorAll('text')].map(t => {
      const r = t.getBoundingClientRect();
      const corners = [[r.x, r.y], [r.x + r.width, r.y], [r.x + r.width, r.y + r.height], [r.x, r.y + r.height]].map(([x, y]) => toPaper(x, y));
      return {
        ch: t.textContent,
        x0: Math.min(...corners.map(p => p[0])), x1: Math.max(...corners.map(p => p[0])),
        y0: Math.min(...corners.map(p => p[1])), y1: Math.max(...corners.map(p => p[1])),
      };
    });
    const stats = (list, a, b) => {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, n = 0, cx = 0, cy = 0;
      for (const [x, y] of list) {
        if (x < a || x > b) continue;
        n++; cx += x; cy += y;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      return n ? { n, x0, y0, x1, y1, cx: cx / n, cy: cy / n } : null;
    };
    // C. 回归：毛玻璃开关时，遮罩区域外不应有整屏变化（旧 bug：blur 复用 bloom 纹理 → 全屏泛光）
    const onUrl = window.__act3.snapshot();
    window.__postDebug.frost.clear();
    const offUrl2 = window.__act3.snapshot();
    const loadC = async (b64) => {
      const im = new Image(); im.src = b64; await im.decode();
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0);
      return { w: im.width, h: im.height, d: x.getImageData(0, 0, im.width, im.height).data };
    };
    const ON = await loadC(onUrl), OFF = await loadC(offUrl2);
    let outside = 0, outsideN = 0, inside = 0, insideN = 0;
    for (let y = 0; y < ON.h; y += 2) for (let x = 0; x < ON.w; x += 2) {
      const i = (y * ON.w + x) * 4;
      const d = Math.abs(ON.d[i] - OFF.d[i]) + Math.abs(ON.d[i + 1] - OFF.d[i + 1]) + Math.abs(ON.d[i + 2] - OFF.d[i + 2]);
      const isMask = R.d[i] > 150 && R.d[i + 1] < 90;
      if (isMask) { inside += d; insideN++; } else { outside += d; outsideN++; }
    }
    const pop = { outsideMean: outside / Math.max(1, outsideN), insideMean: inside / Math.max(1, insideN) };
    const perGlyph = glyphRanges.map(g => {
      const m = stats(redPts, g.x0, g.x1);
      const k = stats(inkPts, g.x0, g.x1);
      if (!m || !k) return { ch: g.ch, missing: true, range: g };
      return {
        ch: g.ch, range: g,
        mask: m, ink: k,
        dx: m.cx - k.cx, dy: m.cy - k.cy,
        dw: (m.x1 - m.x0) - (k.x1 - k.x0), dh: (m.y1 - m.y0) - (k.y1 - k.y0),
      };
    });
    return { uvSamples, perGlyph, pop, counts: { red: redPts.length, ink: inkPts.length } };
  }, [redUrl.split(',')[1], inkBuf.toString('base64')]);

  for (const s of data.uvSamples) {
    const du = Math.max(Math.abs(s.seen[0] - s.want[0]), Math.abs(s.seen[1] - s.want[1]));
    assert(du <= 0.006, 'shader uv must match page homography: ' + JSON.stringify(s));
  }
  console.log('UV OK: 5 points within 0.006 uv');
  console.log('POP', JSON.stringify(data.pop));
  assert(data.pop.outsideMean <= 8, 'frost must not pop a full-screen filter when enabled: ' + JSON.stringify(data.pop));
  assert(data.pop.insideMean > data.pop.outsideMean * 3, 'frost must actually change the glyph area: ' + JSON.stringify(data.pop));
  for (const g of data.perGlyph) {
    console.log('GLYPH', g.ch, JSON.stringify(g.missing ? 'missing' : {
      dx: +g.dx.toFixed(2), dy: +g.dy.toFixed(2), dw: +g.dw.toFixed(2), dh: +g.dh.toFixed(2),
    }));
  }
  assert(data.counts.red > 30000 && data.counts.ink > 30000, 'insufficient pixels: ' + JSON.stringify(data.counts));
  for (const g of data.perGlyph) {
    assert(!g.missing, 'glyph ' + g.ch + ' missing data');
    assert(Math.abs(g.dx) <= 2 && Math.abs(g.dy) <= 2, 'glyph ' + g.ch + ' centre mismatch (paper px): ' + JSON.stringify(g));
    assert(Math.abs(g.dw) <= 6 && Math.abs(g.dh) <= 6, 'glyph ' + g.ch + ' size mismatch (paper px): ' + JSON.stringify(g));
  }
  assert.deepEqual(errors, []);
  await writeFile(path.join(out, 'report.json'), JSON.stringify(data, null, 1));
  console.log('PASS frost-map: uv exact + per-glyph alignment within 2px / 6px (paper space)');
} finally {
  await browser?.close();
  server.closeAllConnections?.();
  server.close();
}
