// clip 包"导出 → 重载"自检：验证 lab/src/clipjson.js 的二进制格式与加载器一致。
//   node tools/clip_roundtrip.mjs
// 做法：从页面导出内置 3 条 clip 成包 → 写到 _eval/clippack/ → 重新加载页面（?clips=）→
// 对比两边的库清单（名字/帧数/自然速度/步频），差 >2% 就报错。
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUTDIR = path.join(ROOT, '_eval/clippack');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream', '.f32': 'application/octet-stream', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/lab/index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--use-angle=d3d11', '--enable-gpu', '--no-first-run'], defaultViewport: { width: 800, height: 600 } });
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errs.push(m.text()); });

async function waitReady(url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  const t0 = Date.now();
  while (Date.now() - t0 < 45000) {
    if (await page.evaluate(() => !!(window.LAB && window.LAB.ready)).catch(() => false)) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

const base = `http://127.0.0.1:${PORT}/lab/index.html?assets=/assets/dist`;
if (!(await waitReady(base))) { console.error('首次加载失败', errs); process.exit(1); }
const before = await page.evaluate(() => window.LAB.api.library());
const pack = await page.evaluate(() => window.LAB.api.exportClipPack());
if (pack.err) { console.error(pack); process.exit(1); }
fs.mkdirSync(OUTDIR, { recursive: true });
for (const [name, b64] of Object.entries(pack.files)) {
  fs.writeFileSync(path.join(OUTDIR, name), Buffer.from(b64, 'base64'));
}
for (const cl of pack.index.clips) cl.name = 'rt_' + cl.name;   // 模拟外部包，避免与内置 clip 重名
fs.writeFileSync(path.join(OUTDIR, 'index.json'), JSON.stringify(pack.index, null, 2));
const bytes = Object.values(pack.files).reduce((a, b) => a + Buffer.from(b, 'base64').length, 0);
console.log(`导出了 ${pack.index.clips.length} 条 clip / ${(bytes / 1024).toFixed(0)} KB → _eval/clippack/`);

if (!(await waitReady(`${base}&clips=/_eval/clippack`))) { console.error('重载失败', errs); process.exit(1); }
const after = await page.evaluate(() => window.LAB.api.library());
const notice = await page.evaluate(() => window.LAB.bootNotice || null);
console.log('重载后库：', after.map((c) => `${c.name}(${c.kind},${c.frames}f,${c.speed}m/s)`).join(' | '));
if (notice) console.log('notice:', notice);

let bad = 0;
for (const b of before) {
  const a = after.find((x) => x.name === 'rt_' + b.name);
  if (!a) { console.log(`✗ ${b.name} 丢失`); bad++; continue; }
  const dSpeed = Math.abs((a.speed - b.speed) / Math.max(0.01, b.speed));
  const ok = a.frames === b.frames && dSpeed < 0.02;
  if (!ok) { console.log(`✗ ${b.name}: frames ${b.frames}→${a.frames}, speed ${b.speed}→${a.speed}`); bad++; }
  else console.log(`✓ ${b.name}: ${a.frames} 帧, speed ${a.speed} (差 ${(dSpeed * 100).toFixed(2)}%)`);
}
console.log(bad === 0 ? '\nROUNDTRIP OK' : `\nROUNDTRIP FAILED (${bad})`);
if (errs.length) console.log('pages errors:', errs.slice(0, 5));
await browser.close();
server.close();
process.exit(bad === 0 ? 0 : 1);

