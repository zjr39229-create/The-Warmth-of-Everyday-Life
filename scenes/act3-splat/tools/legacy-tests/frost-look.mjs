import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat, readFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../', import.meta.url));
const out = path.resolve(root, '../../.tmp/act3-print/frost-final-look');
await mkdir(out, { recursive: true });
const { chromium } = createRequire(new URL('../../../act1-phone/act1-scene/package.json', import.meta.url))('playwright-core');
const server = createServer(async (req, res) => {
  const file = path.resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
  try { const info = await stat(file); res.writeHead(200, { 'Content-Length': info.size, 'Content-Type': ({ '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css' }) [path.extname(file)] || 'application/octet-stream' }); createReadStream(file).pipe(res); }
  catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 810 } });
page.setDefaultTimeout(30000);
const errors = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:' + server.address().port + '/viewer.html?preload=1&scale=0.85&cards=0');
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
await page.evaluate(() => { window.__act3.params.LOOK.grain = 0; });
await page.evaluate(() => { window.__act3.params.TIME.speed = 1; });
await seek(20);
await page.evaluate(() => { window.__act3.params.TIME.speed = 0; });
await page.waitForTimeout(600);

// 1) 画布（毛玻璃）快照
const canvasUrl = await page.evaluate(() => window.__act3.snapshot());
await writeFile(path.join(out, 'canvas.png'), Buffer.from(canvasUrl.split(',')[1], 'base64'));
// 2) 红遮罩（用于 pop 检查的 mask 区域）
const redUrl = await page.evaluate(() => { window.__frostdbgMode = 1; const u = window.__act3.snapshot(); window.__frostdbgMode = 0; return u; });
// 3) 关掉毛玻璃后的画布（同一时刻）
const offUrl = await page.evaluate(() => { window.__postDebug.frost.clear(); const u = window.__act3.snapshot(); return u; });
await writeFile(path.join(out, 'canvas-off.png'), Buffer.from(offUrl.split(',')[1], 'base64'));
// 4) DOM 图层（隐藏 canvas，元素保持原样；用于合成最终观感）
await page.evaluate(() => {
  const st = document.createElement('style');
  st.id = 'dom-layer';
  st.textContent = '#c{visibility:hidden!important}';
  document.head.append(st);
});
await page.waitForTimeout(200);
const domBuf = await page.screenshot();
await writeFile(path.join(out, 'dom.png'), domBuf);
// 5) 合成：final = canvas*(1-a) + white*a，a 来自 DOM 图层的亮度（白元素在黑板上的 alpha）
const stats = await page.evaluate(async ([canvas64, red64, off64, dom64]) => {
  const load = async (b64) => { const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); return { w: im.width, h: im.height, d: x.getImageData(0, 0, im.width, im.height).data, c }; };
  const C = await load(canvas64), R = await load(red64), O = await load(off64), D = await load(dom64);
  // 合成
  const outC = document.createElement('canvas'); outC.width = D.w; outC.height = D.h;
  const ox = outC.getContext('2d');
  const cimg = document.createElement('canvas'); cimg.width = C.w; cimg.height = C.h;
  cimg.getContext('2d').drawImage(C.c, 0, 0);
  const scaled = document.createElement('canvas'); scaled.width = D.w; scaled.height = D.h;
  scaled.getContext('2d').drawImage(cimg, 0, 0, D.w, D.h);
  const cut = scaled.getContext('2d').getImageData(0, 0, D.w, D.h).data;
  const outImg = ox.createImageData(D.w, D.h);
  for (let i = 0; i < cut.length; i += 4) {
    const a = Math.min(1, Math.max(D.d[i], D.d[i + 1], D.d[i + 2]) / 255);
    for (let k = 0; k < 3; k++) outImg.data[i + k] = cut[i + k] * (1 - a) + 255 * a;
    outImg.data[i + 3] = 255;
  }
  ox.putImageData(outImg, 0, 0);
  // pop 检查：毛玻璃开/关时，mask 区域外的差值
  const redMask = (x, y) => { const X = Math.round(x * C.w / D.w), Y = Math.round(y * C.h / D.h); const i = (Y * R.w + X) * 4; return R.d[i] > 150 && R.d[i + 1] < 60 && R.d[i + 2] < 60; };
  let outside = 0, outsideN = 0, inside = 0, insideN = 0;
  for (let y = 0; y < D.h; y += 2) for (let x = 0; x < D.w; x += 2) {
    const X = Math.round(x * C.w / D.w), Y = Math.round(y * C.h / D.h);
    const iC = (Y * C.w + X) * 4, iO = (Y * O.w + X) * 4;
    const d = Math.abs(C.d[iC] - O.d[iO]) + Math.abs(C.d[iC + 1] - O.d[iO + 1]) + Math.abs(C.d[iC + 2] - O.d[iO + 2]);
    if (redMask(x, y)) { inside += d; insideN++; } else { outside += d; outsideN++; }
  }
  return {
    composite: outC.toDataURL('image/png'),
    pop: { outsideMean: outside / Math.max(1, outsideN), insideMean: inside / Math.max(1, insideN) },
  };
}, [canvasUrl.split(',')[1], redUrl.split(',')[1], offUrl.split(',')[1], domBuf.toString('base64')]);
await writeFile(path.join(out, 'final-look.png'), Buffer.from(stats.composite.split(',')[1], 'base64'));
console.log('POP', JSON.stringify(stats.pop), 'ERR', JSON.stringify(errors));
await browser.close();
server.close();
