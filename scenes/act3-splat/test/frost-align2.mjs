// 毛玻璃对齐硬门禁：遮罩形状 vs DOM 白字墨迹（屏幕空间 IoU / 重心偏移），并保存叠加图
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat, readFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.resolve(root, '../../.tmp/act3-print/frost-align-test');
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
  await page.goto('http://127.0.0.1:' + server.address().port + '/viewer.html?preload=1&scale=0.85&frostdbg=2');
  await page.waitForFunction(() => window.__act3?.ready() || document.querySelector('#err').textContent, {}, { polling: 100 });
  const photo = JSON.parse(await readFile(path.join(root, 'test/fixtures/act2-photo.json'))).dataURL;
  await page.evaluate(url => { for (const [type, payload] of [['photo', { dataURL: url }], ['activate', {}]]) window.postMessage({ v: 1, type, payload }, location.origin); }, photo);
  await page.waitForFunction(() => window.__act3.state.started && document.querySelector('#screenPhoto').src.startsWith('data:'), {}, { polling: 20 });
  const seek = t => page.evaluate(t => window.__act3.advanceTo(t), t);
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
  await page.evaluate(() => { window.__act3.params.LOOK.grain = 0; });
  await page.evaluate(() => { window.__act3.params.TIME.speed = 1; });
  await seek(20);
  await page.evaluate(() => { window.__act3.params.TIME.speed = 0; });
  const grab = async () => {
    await page.evaluate(() => window.__act3.render());
    await page.waitForTimeout(150);
    await page.evaluate(() => window.__act3.render());
    await page.waitForTimeout(150);
    return (await page.screenshot()).toString('base64');
  };
  // A：毛玻璃遮罩（红色调试）＋ 隐藏 DOM 白字
  await page.evaluate(() => {
    const st = document.createElement('style');
    st.textContent = '#inscription svg text{fill:transparent!important}';
    document.head.append(st);
  });
  const dbg = await page.evaluate(() => ({
    items: window.__postDebug?.frost?.items?.length ?? -1,
    n: window.__postDebug ? window.__postDebug.gl.getUniform(window.__postDebug.pComp, window.__postDebug.uComp.uFrostN) : 'no-post',
    frostdbg: window.__postDebug ? window.__postDebug.gl.getUniform(window.__postDebug.pComp, window.__postDebug.uComp.uFrostDebug) : 'x',
    phase: window.__act3.state.phase, t: window.__act3.state.t,
    canvas: [document.querySelector('#c').width, document.querySelector('#c').height],
    css: [innerWidth, innerHeight], stateCss: window.__act3.state.css,
    quad: window.__postDebug?.frost?.items?.[0]?.quad,
    size: window.__postDebug?.frost?.items?.[0]?.size,
  }));
  console.log('DBG', JSON.stringify(dbg));
  const glass = await grab();
  // B：DOM 白字墨迹（关闭毛玻璃）
  await page.evaluate(() => {
    document.querySelectorAll('style').forEach(s => { if (s.textContent.includes('fill:transparent')) s.remove(); });
    window.__postDebug.frost.clear();
  });
  const ink = await grab();
  // C：毛玻璃 + 白字（最终观感，留档）
  await page.evaluate(() => { location.reload(); });
  await page.waitForFunction(() => window.__act3?.ready(), {}, { polling: 100 });

  const report = await page.evaluate(async ([g64, i64]) => {
    const load = async data => {
      const im = new Image(); im.src = 'data:image/png;base64,' + data; await im.decode();
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0);
      return { w: im.width, h: im.height, d: x.getImageData(0, 0, im.width, im.height).data };
    };
    const [G, I] = await Promise.all([load(g64), load(i64)]);
    const w = G.w, h = G.h;
    const gf = new Uint8Array(w * h), wf = new Uint8Array(w * h);
    let gSum = 0, wSum = 0;
    for (let p = 0; p < w * h; p++) {
      const i = p * 4;
      const gr = G.d[i], gg = G.d[i + 1], gb = G.d[i + 2];
      if (gr > 150 && gg < 90 && gb < 90) { gf[p] = 1; gSum++; }
      const mr = I.d[i], mg = I.d[i + 1], mb = I.d[i + 2];
      if (Math.min(mr, mg, mb) > 238) { wf[p] = 1; wSum++; }
    }
    // 只统计标题区域（避免画面里其他白/红像素）
    let bx = 0, by = 0, bw = 0, bh = 0;
    for (let p = 0; p < w * h; p++) if (wf[p]) { bx = p % w; by = (p / w) | 0; break; }
    let ex = 0, ey = 0;
    for (let p = w * h - 1; p >= 0; p--) if (wf[p]) { ex = p % w; ey = (p / w) | 0; break; }
    bx = Math.max(0, bx - 20); by = Math.max(0, by - 20); ex = Math.min(w - 1, ex + 20); ey = Math.min(h - 1, ey + 20);
    const inside = (p) => { const x = p % w, y = (p / w) | 0; return x >= bx && x <= ex && y >= by && y <= ey; };
    let inter = 0, union = 0, gN = 0, wN = 0;
    let gx = 0, gy = 0, wx = 0, wy = 0;
    for (let p = 0; p < w * h; p++) {
      if (!inside(p)) continue;
      if (gf[p]) { gN++; gx += p % w; gy += (p / w) | 0; }
      if (wf[p]) { wN++; wx += p % w; wy += (p / w) | 0; }
      if (gf[p] || wf[p]) union++;
      if (gf[p] && wf[p]) inter++;
    }
    return {
      bbox: [bx, by, ex, ey], glassPixels: gN, inkPixels: wN,
      iou: union ? inter / union : 0,
      centroidDx: gN && wN ? gx / gN - wx / wN : 99,
      centroidDy: gN && wN ? gy / gN - wy / wN : 99,
      overlay: (() => {
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const x = c.getContext('2d');
        const id = x.createImageData(w, h);
        for (let p = 0; p < w * h; p++) {
          const i = p * 4;
          if (gf[p] || wf[p]) {
            id.data[i] = gf[p] ? 255 : 0;
            id.data[i + 1] = wf[p] ? 255 : 0;
            id.data[i + 2] = 0;
            id.data[i + 3] = 255;
          } else id.data[i + 3] = 0;
        }
        x.putImageData(id, 0, 0);
        return c.toDataURL('image/png');
      })(),
    };
  }, [glass, ink]);

  const overlay = report.overlay.split(',')[1];
  delete report.overlay;
  await writeFile(path.join(out, 'overlay.png'), Buffer.from(overlay, 'base64'));
  await writeFile(path.join(out, 'glass.png'), Buffer.from(glass, 'base64'));
  await writeFile(path.join(out, 'ink.png'), Buffer.from(ink, 'base64'));
  console.log('REPORT', JSON.stringify(report));
  assert(report.inkPixels > 5000, 'no DOM ink captured: ' + JSON.stringify(report));
  assert(report.glassPixels > 5000, 'no frost mask captured: ' + JSON.stringify(report));
  assert(report.iou >= 0.80, 'frost mask must overlap DOM ink: ' + JSON.stringify(report));
  assert(Math.abs(report.centroidDx) <= 6 && Math.abs(report.centroidDy) <= 6, 'frost mask must be centred on DOM ink: ' + JSON.stringify(report));
  assert.deepEqual(errors, []);
  console.log('PASS frost align: IoU ' + report.iou.toFixed(3) + ', centroid Δ (' + report.centroidDx.toFixed(1) + ', ' + report.centroidDy.toFixed(1) + '), glass ' + report.glassPixels + ' px, ink ' + report.inkPixels + ' px');
} finally {
  await browser?.close();
  server.closeAllConnections?.();
  server.close();
}
