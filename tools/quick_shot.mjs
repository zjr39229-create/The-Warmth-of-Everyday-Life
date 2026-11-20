// 快速视觉/报错检查（lead 自用，和 gauger 的 eval.mjs 独立）。
//   node tools/quick_shot.mjs [--url /lab/index.html] [--secs 6] [--out shots/quick.png] [--w 1280] [--h 800]
// 起一个 no-store 静态服务 + 真实 GPU 的 Chrome（离屏窗口），抓 console/pageerror + 截图。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
let PORT = +opt('port', 0);
const URLPATH = opt('url', '/lab/index.html');
const SECS = +opt('secs', 6);
const OUT = path.resolve(ROOT, opt('out', 'shots/quick.png'));
const W = +opt('w', 1280), H = +opt('h', 800);
const HEADLESS = opt('headless', '0') === '1';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/lab/index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
PORT = server.address().port;

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: HEADLESS ? 'new' : false,
  args: [`--window-size=${W},${H}`, '--window-position=-2400,0', '--use-angle=d3d11', '--enable-gpu',
    '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--no-first-run', '--no-default-browser-check'],
  defaultViewport: { width: W, height: H },
});
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack || ''}`));
page.on('requestfailed', (r) => logs.push(`[reqfail] ${r.url()} ${r.failure()?.errorText}`));

await page.goto(`http://127.0.0.1:${PORT}${URLPATH}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
const t0 = Date.now();
let ready = false;
while (Date.now() - t0 < 45000) {
  ready = await page.evaluate(() => !!(window.LAB && window.LAB.ready)).catch(() => false);
  const be = await page.evaluate(() => window.LAB && window.LAB.bootError).catch(() => null);
  if (ready || be) break;
  await new Promise((r) => setTimeout(r, 500));
}
const info = await page.evaluate(() => {
  try { return { ready: window.LAB?.ready, bootError: window.LAB?.bootError || null, renderer: window.LAB?.api?.rendererInfo?.(), stats: window.LAB?.api?.stats?.() }; }
  catch (e) { return { err: String(e) }; }
}).catch((e) => ({ evalErr: String(e) }));

// 若要求，跑固定指令序列
const drive = opt('drive', '');
if (drive && info.ready) {
  await page.evaluate(async (spec, secs) => {
    window.LAB.api.select(spec.id || 'C');
    window.LAB.api.setMode('solo');
    window.LAB.api.startTrace();
    window.LAB.api.setCommand({ speed: 1.4, heading: 0, turnRate: 90 });
    await new Promise((r) => setTimeout(r, secs * 1000));
  }, JSON.parse(drive), SECS);
} else {
  await new Promise((r) => setTimeout(r, SECS * 1000));
}
const SPD = opt('speed', '');
if (SPD) { await page.evaluate((v) => window.LAB.api.setCommand({ speed: +v }), SPD).catch(() => {}); }
const PROF = opt('profile', '');
if (PROF) { await page.evaluate((p) => window.LAB.api.setProfile('D', JSON.parse(p)), PROF).catch(() => {}); }
const ACT = opt('action', '');
if (ACT) { await page.evaluate((a) => window.LAB.api.setAction(a), ACT).catch(() => {}); }
await new Promise((r) => setTimeout(r, +(opt('settle', 1500))));
const REN = opt('render', '');
if (REN) { await page.evaluate((r) => window.LAB.api.setRenderMode(r), REN).catch(() => {}); }
const CAM = opt('cam', '');
if (CAM) { await page.evaluate((c) => window.LAB.api.snapshotCamera(c), CAM).catch(() => {}); }
fs.mkdirSync(path.dirname(OUT), { recursive: true });
await page.screenshot({ path: OUT });
const m = await page.evaluate(() => { try { return window.LAB?.api?.getMetrics?.(); } catch (e) { return null; } });
const JSOPT = opt('js', '');
if (JSOPT) {
  const r = await page.evaluate(new Function('return (async()=>{' + JSOPT + '})()')).catch((e) => 'JSERR ' + e.message);
  console.log('--- js ---');
  console.log(JSON.stringify(r, null, 2));
}
console.log(JSON.stringify({ ready, info, metrics: m }, null, 2));
console.log('--- console ---');
console.log(logs.slice(0, 60).join('\n'));
console.log('screenshot:', OUT);
await browser.close();
server.close();






