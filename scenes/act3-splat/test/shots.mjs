// 分镜截图（640×360 迭代用；1280×720 用 node test/shots.mjs 1280x720 ...）
// 每个 shot 走 ?shot=NAME：boot 里按 1/60 快进到固定时间点后停 rAF，再截屏。
// 用法：node test/shots.mjs [尺寸] [shot 列表] [both] [+key=val ...]
//   both = 每张再出一版 &post=0&rays=0（标准像素粒子 + 无后期 的对照）
// 端口：默认自带 server（act3 根目录，listen 0）；也可 ACT3_URL 指向已有服务。
// 这是**人审工具**，不进验收（无断言）。必须通过全局串行锁跑：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act3 `
//        -Command "cd 'E:\Integration\scenes\act3-splat'; node test/shots.mjs"
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const OUT = path.join(ROOT, '_work', 'shots');
fs.mkdirSync(OUT, { recursive: true });
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.bin': 'application/octet-stream' };
let server = null;
let BASE = process.env.ACT3_URL;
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
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  BASE = 'http://127.0.0.1:' + server.address().port + '/viewer.html';
}
// 用法：node test/shots.mjs [1280x720] [enter,msg1,title] [both | +key=val ...]
//   both = 每张再出一版 &post=0&rays=0（无后期对照）
//   +key=val ... = 追加到 URL 的参数（多个用空格分隔；避免命令行里出现 &）
const SIZE = (process.argv[2] || '640x360').split('x').map(Number);
const SHOTS = (process.argv[3] || 'enter,msg1,msg2,typing,sent,reply,tap,raise,title').split(',');
const BOTH = process.argv[4] === 'both';
const rawExtra = process.argv.slice(4).filter((a) => a !== 'both').join('&');
const EXTRA = rawExtra ? '&' + rawExtra.replace(/^&+/, '') : '';
const tag = EXTRA.replace(/^&/, '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
const variants = [];
for (const name of SHOTS) {
  variants.push({ name, suffix: '' });
  if (BOTH) variants.push({ name: name + '_raw', suffix: '&post=0&rays=0' });
}

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
try {
  for (const { name, suffix } of variants) {
    const page = await browser.newPage({ viewport: { width: SIZE[0], height: SIZE[1] } });
    const errs = [];
    page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
    await page.goto(BASE + '?shot=' + name.replace('_raw', '') + '&hud=0&dprMax=1' + EXTRA + suffix, { waitUntil: 'load', timeout: 180000 });
    await page.waitForFunction(
      () => { const p = document.getElementById('pick'); return p && getComputedStyle(p).display === 'none'; },
      null,
      { timeout: 180000 }
    );
    await page.waitForTimeout(950); // 等 CSS 过渡（气泡/标题）跑完
    const p = path.join(OUT, `${name}${tag ? '_' + tag : ''}_${SIZE[0]}x${SIZE[1]}.png`);
    await page.screenshot({ path: p });
    const info = await page.evaluate(() => ({
      phase: window.__act3?.state?.phase,
      t: +(window.__act3?.state?.t || 0).toFixed(2),
      bubbles: document.querySelectorAll('.bwrap.on').length,
      coda: document.getElementById('coda')?.hidden === false,
      vertical: !!document.getElementById('inscription')?.classList.contains('vertical'),
    }));
    console.log(name, JSON.stringify(info), errs.length ? '| ERR ' + errs.slice(0, 4).join(' || ') : '');
    await page.close();
  }
} finally {
  await browser.close();
  if (server) { server.closeAllConnections?.(); server.close(); }
}
