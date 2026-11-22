// C4 · 外壳联调 e2e：shell 里加载/激活 act3 → iframe 内真键盘打字 → Enter → 点击放下手机 → 标题。
//
// 端口：**自带 server**（只服仓库根目录，listen 0），不再要求外部 8123/8134。
//      也可用 SHELL_URL 指向已有服务（例如 ACT3 站点根 /shell/index.html）。
//
// 判定（当前 act3 实际发出的协议）：
//   ready>0、progress>=1、iframe 内真键盘 typed==='好'、Enter 后进入 tap、
//   点击后进入 title、pageerror/console error 为空。
// 只记录不判：orb:spawn / orb:project / orb:hide / end ——
//   act3 的 src/main.js 目前只实现 ready/progress/input（msg.js 里的 sendOrb*/sendEnd
//   尚未被调用）。这是产品缺口，不是本测试能修的；脚本把它们写进 gaps 便于对账。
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
const REPO = path.resolve(ROOT, '../..');
const OUT = path.join(ROOT, '_work', 'shots');
fs.mkdirSync(OUT, { recursive: true });
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const MIME = {
  '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.bin': 'application/octet-stream', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  '.mp4': 'video/mp4', '.webm': 'video/webm',
};
let server = null;
let SHELL = process.env.SHELL_URL;
if (!SHELL) {
  server = createServer(async (req, res) => {
    const file = path.resolve(REPO, '.' + new URL(req.url, 'http://localhost').pathname);
    if (!file.startsWith(path.resolve(REPO) + path.sep)) { res.writeHead(403).end(); return; }
    try {
      const info = await stat(file);
      res.writeHead(200, { 'Content-Length': info.size, 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      createReadStream(file).pipe(res);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  SHELL = 'http://127.0.0.1:' + server.address().port + '/shell/index.html';
  console.log('self-served repo at', SHELL);
}

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
const errors = [];
let result = null;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(SHELL, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.Shell, null, { timeout: 60000 });

  // 记录外壳收到的消息（场景 ↔ 外壳协议验证）
  await page.evaluate(() => {
    window.__msgs = [];
    window.addEventListener('message', (e) => {
      const d = e.data;
      if (!d || d.v !== 1) return;
      window.__msgs.push({ type: d.type, payload: d.payload });
    });
  });

  await page.evaluate(async () => {
    // 直接激活 act3（跳过 act1/起始页）；起始页遮罩会挡住鼠标，先藏掉
    const sc = document.getElementById('startcard');
    if (sc) sc.style.display = 'none';
    await window.Shell.activate('act3');
  });
  await page.waitForFunction(() => window.Shell.entries.get('act3')?.ready, null, { timeout: 60000 });
  const frame = page.frames().find((f) => f.url().includes('act3-splat/viewer.html'));
  if (!frame) throw new Error('找不到 act3 iframe');
  await frame.waitForFunction(() => window.__act3 && window.__act3.ready(), null, { timeout: 30000 });

  // 真键盘：先快进到"可打字"，再点画面（这次点击会同时聚焦 iframe 与输入框）
  await frame.evaluate(() => window.__act3.advanceTo(3.15));
  await page.mouse.click(640, 360);
  try { await frame.evaluate(() => window.focus()); } catch (e) { /* ignore */ }
  await page.keyboard.type('好');
  await frame.waitForFunction(() => document.getElementById('reply').value.length > 0, null, { timeout: 10000 });
  const typed = await frame.evaluate(() => document.getElementById('reply').value);
  await page.keyboard.press('Enter');
  await frame.waitForFunction(() => window.__act3.state.phase === 'tap', null, { timeout: 15000 });
  await page.screenshot({ path: path.join(OUT, 'shell-e2e-tap.png') });

  // 点击放下手机 → 标题（标题在 clickT + 0.55s；不再等并不存在的 #title 元素）
  await page.mouse.click(640, 360);
  await frame.waitForFunction(() => window.__act3.state.phase === 'title', null, { timeout: 20000 });
  await page.screenshot({ path: path.join(OUT, 'shell-e2e-title.png') });
  const clickT = await frame.evaluate(() => window.__act3.state.clickT);
  const frames = await frame.evaluate(() => window.__act3.state.frames);
  await frame.evaluate((t) => window.__act3.advanceTo(t), clickT + 9.3);
  await frame.waitForFunction((f) => window.__act3.state.frames >= f + 2, frames, { timeout: 15000 });

  const msgs = await page.evaluate(() => window.__msgs);
  const count = (t) => msgs.filter((m) => m.type === t).length;
  const hasPayload = (t) => msgs.some((m) => m.type === t && m.payload && Object.keys(m.payload).length > 0);
  result = {
    typed,
    ready: count('ready') > 0,
    readyPayload: hasPayload('ready'),
    progressCount: count('progress'),
    progressPayload: hasPayload('progress'),
    orbSpawn: count('orb:spawn'),
    orbProject: count('orb:project'),
    orbHide: count('orb:hide'),
    end: count('end'),
    input: count('input'),
    shutter: count('shutter'),
    phase: await frame.evaluate(() => window.__act3.state.phase),
    errors: errors.slice(0, 6),
  };
  result.gaps = ['orb:spawn', 'orb:project', 'orb:hide', 'end'].filter((t) => count(t) === 0);
  console.log('E2E', JSON.stringify(result));
  await page.screenshot({ path: path.join(OUT, 'shell-e2e-end.png') });
} finally {
  await browser.close();
  if (server) { server.closeAllConnections?.(); server.close(); }
}
const ok = !!result && result.ready && result.readyPayload && result.progressCount >= 1
  && result.typed === '好' && result.phase === 'title' && result.errors.length === 0;
// orb:* / end 目前 act3 未发出（产品缺口），只记录在 gaps，不判失败。
if (result && result.gaps && result.gaps.length) console.log('E2E protocol gaps (recorded, not enforced):', result.gaps.join(', '));
console.log(ok ? 'E2E PASS' : 'E2E FAIL');
if (!ok) process.exitCode = 1;
