import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat, readFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.resolve(root, '../../.tmp/act3-print/flow-stills');
await mkdir(out, { recursive: true });
const { chromium } = createRequire(new URL('../../act1-phone/act1-scene/package.json', import.meta.url))('playwright-core');
const times = (process.argv[2] || '18.5,20,21.6,23.2').split(',').map(Number);
const query = process.argv[3] || '';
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
await page.goto('http://127.0.0.1:' + server.address().port + '/viewer.html?preload=1&scale=0.85' + query);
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
for (const t of times) {
  await seek(t);
  await page.evaluate(() => { window.__act3.params.TIME.speed = 0; });
  await page.waitForTimeout(220);
  const canvasUrl = await page.evaluate(() => window.__act3.snapshot());
  await writeFile(path.join(out, `canvas-${t}.png`), Buffer.from(canvasUrl.split(',')[1], 'base64'));
  await page.evaluate(() => {
    let st = document.getElementById('dom-layer');
    if (!st) { st = document.createElement('style'); st.id = 'dom-layer'; document.head.append(st); }
    st.textContent = '#c{visibility:hidden!important}';
  });
  await page.waitForTimeout(140);
  const domBuf = await page.screenshot();
  await writeFile(path.join(out, `dom-${t}.png`), domBuf);
  await page.evaluate(() => { const st = document.getElementById('dom-layer'); if (st) st.textContent = ''; });
  await page.evaluate(() => { window.__act3.params.TIME.speed = 1; });
}
// 合成最后的几帧，便于直接看
const comp = await page.evaluate(async (urls) => {
  const load = async b64 => { const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode(); return im; };
  const outUrls = [];
  for (const [c64, d64] of urls) {
    const C = await load(c64), D = await load(d64);
    const c = document.createElement('canvas'); c.width = D.width; c.height = D.height;
    const x = c.getContext('2d');
    x.drawImage(C, 0, 0, D.width, D.height);
    const d = document.createElement('canvas'); d.width = D.width; d.height = D.height;
    const dx = d.getContext('2d'); dx.drawImage(D, 0, 0);
    const dd = dx.getImageData(0, 0, D.width, D.height).data;
    const id = x.getImageData(0, 0, D.width, D.height);
    for (let i = 0; i < id.data.length; i += 4) {
      const a = Math.min(1, Math.max(dd[i], dd[i + 1], dd[i + 2]) / 255);
      for (let k = 0; k < 3; k++) id.data[i + k] = id.data[i + k] * (1 - a) + 255 * a;
    }
    x.putImageData(id, 0, 0);
    outUrls.push(c.toDataURL('image/png'));
  }
  return outUrls;
}, await Promise.all(times.map(async t => [
  (await readFile(path.join(out, `canvas-${t}.png`))).toString('base64'),
  (await readFile(path.join(out, `dom-${t}.png`))).toString('base64'),
])));
for (let i = 0; i < times.length; i++) {
  await writeFile(path.join(out, `final-${times[i]}.png`), Buffer.from(comp[i].split(',')[1], 'base64'));
}
console.log('FLOW STILLS', times.join(','), 'ERR', JSON.stringify(errors));
await browser.close();
server.close();
