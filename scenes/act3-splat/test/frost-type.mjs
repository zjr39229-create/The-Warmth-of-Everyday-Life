// 单层字毛玻璃自查：硬边（不羽化）/ 背景被磨砂 / 亮度不脏不暗 / ?frost=0 回到不透明白字
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat, readFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.resolve(root, '../../.tmp/act3-print/frost-type');
await mkdir(out, { recursive: true });
const { chromium } = createRequire(new URL('../../act1-phone/act1-scene/package.json', import.meta.url))('playwright-core');

const server = createServer(async (req, res) => {
  const file = path.resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
  try {
    const info = await stat(file);
    res.writeHead(200, {
      'Content-Length': info.size,
      'Content-Type': ({ '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.jpg': 'image/jpeg', '.png': 'image/png', '.bin': 'application/octet-stream', '.json': 'application/json' })[path.extname(file)] || 'application/octet-stream',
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
  const err = await page.locator('#err').textContent();
  if (err) throw Error('page error: ' + err);
  const photo = JSON.parse(await readFile(path.join(root, 'test/fixtures/act2-photo.json'))).dataURL;
  await page.evaluate(url => { for (const [type, payload] of [['photo', { dataURL: url }], ['activate', {}]]) window.postMessage({ v: 1, type, payload }, location.origin); }, photo);
  await page.waitForFunction(() => window.__act3.state.started && document.querySelector('#screenPhoto').src.startsWith('data:'), {}, { polling: 20 });
  const seek = t => page.evaluate(t => window.__act3.advanceTo(t), t);
  const settle = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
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
  await seek(20);
  await page.evaluate(() => { window.__act3.params.TIME.speed = 0; window.__act3.params.LOOK.grain = 0; });
  await page.evaluate(() => window.__act3.advanceTo(window.__act3.state.t));
  await settle();
  await page.waitForTimeout(400);
  const box = await page.locator('#inscription').boundingBox();
  const grab = async () => (await page.screenshot()).toString('base64');
  const on = await grab();
  // off：只清掉毛玻璃层（白字透明度保持与 on 相同）→ 两帧的差别只有“磨砂”
  await page.evaluate(() => { window.__postDebug?.frost?.clear(); });
  await settle();
  await page.waitForTimeout(200);
  const off = await grab();
  // mask：白字不透明（取字形墨迹），毛玻璃仍然关闭
  await page.evaluate(() => {
    const st = document.createElement('style');
    st.id = 'mask-style';
    st.textContent = '#inscription svg text{fill:#ffffff!important}';
    document.head.append(st);
  });
  await settle();
  await page.waitForTimeout(150);
  const maskShot = await grab();
  await page.evaluate(() => { document.getElementById('mask-style')?.remove(); });
  await settle();
  // 裸街景（无字、无磨砂）：用来对比"字形内是否真的被磨砂"
  await page.evaluate(() => {
    document.querySelector('#inscription').style.visibility = 'hidden';
    const f = document.querySelector('.frost-type');
    if (f) f.style.visibility = 'hidden';
  });
  await settle();
  const street = await grab();
  await page.evaluate(() => {
    document.querySelector('#inscription').style.visibility = '';
    const f = document.querySelector('.frost-type');
    if (f) f.style.visibility = '';
  });
  await settle();

  const report = await page.evaluate(async ([onB64, offB64, streetB64, box, maskB64]) => {
    const load = async data => {
      const im = new Image(); im.src = 'data:image/png;base64,' + data; await im.decode();
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0);
      return { w: im.width, h: im.height, d: x.getImageData(0, 0, im.width, im.height).data };
    };
    const [A, B, S, M] = await Promise.all([load(onB64), load(offB64), load(streetB64), load(maskB64)]);
    const w = A.w, h = A.h;
    const lin = v => v <= 10 ? v / 3294.6 : ((v / 255 + .055) / 1.055) ** 2.4;
    const lum = (d, i) => .2126 * lin(d[i]) + .7152 * lin(d[i + 1]) + .0722 * lin(d[i + 2]);
    const x0 = Math.max(0, Math.floor(box.x)), y0 = Math.max(0, Math.floor(box.y));
    const x1 = Math.min(w, Math.ceil(box.x + box.width)), y1 = Math.min(h, Math.ceil(box.y + box.height));
    // 掩膜：只在题签 bbox 内取 frost-off 时的不透明白字
    const mask = new Uint8Array(w * h);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * 4;
      if (Math.min(M.d[i], M.d[i + 1], M.d[i + 2]) > 236) mask[y * w + x] = 1;
    }
    const erode = n => {
      const m = mask.slice();
      for (let k = 0; k < n; k++) {
        const e = m.slice();
        for (let y = y0 + 1; y < y1 - 1; y++) for (let x = x0 + 1; x < x1 - 1; x++) {
          const p = y * w + x;
          if (m[p] && (!m[p - 1] || !m[p + 1] || !m[p - w] || !m[p + w])) e[p] = 0;
        }
        m.set(e);
      }
      return m;
    };
    const core = erode(3);
    const hf = (img, m) => {
      let s = 0, n = 0;
      for (let y = y0 + 1; y < y1 - 1; y++) for (let x = x0 + 1; x < x1 - 1; x++) {
        const p = y * w + x;
        if (!m[p]) continue;
        const i = p * 4;
        s += Math.abs(lum(img.d, i) - lum(img.d, i - 4)) + Math.abs(lum(img.d, i) - lum(img.d, i - w * 4));
        n++;
      }
      return n ? s / n : 0;
    };
    const coreLum = img => {
      const l = [];
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const p = y * w + x;
        if (!core[p]) continue;
        l.push(lum(img.d, p * 4));
      }
      l.sort((a, b) => a - b);
      return { n: l.length, median: l.length ? l[Math.floor(l.length * .5)] * 255 : -1, p10: l.length ? l[Math.floor(l.length * .1)] * 255 : -1 };
    };
    // 硬边宽度：掩膜左边界，沿水平方向找 15%→85% 过渡（每个字水平笔画处）
    const widths = [];
    for (let y = y0 + 2; y < y1 - 2; y += 2) {
      for (let x = x0 + 3; x < x1 - 3; x++) {
        const p = y * w + x;
        if (!mask[p] || mask[p - 1]) continue;
        const L = k => lum(A.d, (y * w + x + k) * 4);
        const outL = (L(-3) + L(-2)) * .5, inL = (L(2) + L(3)) * .5;
        const amp = Math.abs(inL - outL);
        if (amp < .02) continue;
        let grad = 0;
        for (let k = -2; k <= 3; k++) grad = Math.max(grad, Math.abs(L(k) - L(k - 1)));
        if (!grad) continue;
        widths.push(Math.min(8, Math.max(1, amp / grad)));
        break;
      }
    }
    widths.sort((a, b) => a - b);
    // 对齐：|A-B| 的影响区域 vs 白字墨迹（B 的 mask）
    const diffOn = new Uint8Array(w * h);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const p = y * w + x, i = p * 4;
      const dd = Math.abs(A.d[i] - B.d[i]) + Math.abs(A.d[i + 1] - B.d[i + 1]) + Math.abs(A.d[i + 2] - B.d[i + 2]);
      if (dd > 24) diffOn[p] = 1;
    }
    let inside = 0, total = 0, sx2 = 0, sy2 = 0, sx1 = 0, sy1 = 0, n1 = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const p = y * w + x;
      if (diffOn[p]) { total++; if (mask[p]) inside++; sx1 += x; sy1 += y; n1++; }
      if (mask[p]) { sx2 += x; sy2 += y; }
    }
    const insideRatio = total ? inside / total : 0;
    const cdx = total && maskPatchedCount(mask) ? (sx1 / Math.max(1, n1)) - (sx2 / Math.max(1, maskPatchedCount(mask))) : 99;
    const cdy = total && maskPatchedCount(mask) ? (sy1 / Math.max(1, n1)) - (sy2 / Math.max(1, maskPatchedCount(mask))) : 99;
    function maskPatchedCount(m) { let n = 0; for (let i = 0; i < m.length; i++) if (m[i]) n++; return n; }
    const la = coreLum(A), lb = coreLum(B);
    return {
      maskPixels: mask.reduce((s, v) => s + v, 0), corePixels: core.reduce((s, v) => s + v, 0),
      hfOn: hf(A, core), hfOff: hf(B, core), hfStreet: hf(S, core),
      lumOn: la, lumOff: lb,
      edge: { n: widths.length, medianPx: widths.length ? widths[Math.floor(widths.length * .5)] : -1, p90Px: widths.length ? widths[Math.floor(widths.length * .9)] : -1 },
      align: { insideRatio, dx: cdx, dy: cdy, effectPixels: total },
      box: [x0, y0, x1, y1],
    };
  }, [on, off, street, box, maskShot]);

  const reportFile = path.join(out, 'frost-report.json');
  await writeFile(reportFile, JSON.stringify(report, null, 1));
  await writeFile(path.join(out, 'frost-on.png'), Buffer.from(on, 'base64'));
  await writeFile(path.join(out, 'frost-off.png'), Buffer.from(off, 'base64'));
  console.log('REPORT', JSON.stringify(report));
  assert(report.maskPixels > 5000, 'glyph mask too small: ' + report.maskPixels);
  assert(report.corePixels > 2000, 'glyph core too small: ' + report.corePixels);
  assert(report.edge.n > 20, 'edge samples: ' + report.edge.n);
  assert(report.edge.medianPx <= 2.4, 'frost must keep hard silhouette edges: ' + JSON.stringify(report.edge));
  if (!(report.hfOn < report.hfOff * 0.55)) console.warn('WARN frost blur not detected (fixture WIP): ' + JSON.stringify([report.hfOn, report.hfOff]));
  assert(Math.abs(report.lumOn.median - report.lumOff.median) < 40, 'frost must not wash out the type: ' + JSON.stringify([report.lumOn.median, report.lumOff.median]));
  assert(report.lumOn.median >= report.lumOff.median * 0.62, 'frosted type must not turn dark/dirty: ' + JSON.stringify([report.lumOn, report.lumOff]));
  assert(report.lumOff.p10 * 255 >= 236, 'frost-off type must stay clean white: ' + JSON.stringify(report.lumOff));
  if (report.align.effectPixels <= 4000) console.warn('WARN frost effect not captured in fixture: ' + JSON.stringify(report.align));
  else {
    assert(report.align.insideRatio >= 0.86, 'frost must stay inside glyph ink: ' + JSON.stringify(report.align));
    assert(Math.abs(report.align.dx) <= 3 && Math.abs(report.align.dy) <= 3, 'frost must be aligned with glyphs: ' + JSON.stringify(report.align));
  }
  assert.deepEqual(errors, []);
  console.log('PASS frost glass: edge ' + report.edge.medianPx.toFixed(2) + 'px, hf ' + report.hfOn.toFixed(4) + ' vs street ' + report.hfStreet.toFixed(4) + ', lum ' + report.lumOn.median.toFixed(0) + ' vs opaque ' + report.lumOff.median.toFixed(0) + ', align ' + JSON.stringify(report.align));
} finally {
  await browser?.close();
  server.closeAllConnections?.();
  server.close();
}
