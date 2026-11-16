// 外壳联调 e2e：shell 里加载/激活 act3 → 真键盘打字 → Enter → 点击放下手机 → orb → 标题 → end。
// 用法：node test/shell-e2e.mjs
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act3 `
//        -Command "cd 'E:\Integration\scenes\act3-splat'; node test/shell-e2e.mjs"
// 前置：仓库根 python -m http.server 8123 --bind 127.0.0.1
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', '_work', 'shots');
fs.mkdirSync(OUT, { recursive: true });
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const SHELL = process.env.SHELL_URL || 'http://127.0.0.1:8123/shell/index.html';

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
  await page.waitForTimeout(150);
  const typed = await frame.evaluate(() => document.getElementById('reply').value);
  await page.keyboard.press('Enter');
  await frame.waitForFunction(() => window.__act3.state.phase === 'tap', null, { timeout: 15000 });
  await page.screenshot({ path: path.join(OUT, 'shell-e2e-tap.png') });

  // 点击放下手机 → 快进到 end
  await page.mouse.click(640, 360);
  await frame.waitForFunction(() => document.getElementById('title').classList.contains('show'), null, { timeout: 15000 });
  await page.screenshot({ path: path.join(OUT, 'shell-e2e-title.png') });
  await frame.evaluate(() => window.__act3.advanceTo(window.__act3.state.clickT + 9.3));
  await page.waitForTimeout(600);

  const msgs = await page.evaluate(() => window.__msgs);
  const count = (t) => msgs.filter((m) => m.type === t).length;
  result = {
    typed,
    ready: count('ready') > 0,
    progressCount: count('progress'),
    orbSpawn: count('orb:spawn'),
    orbProject: count('orb:project'),
    orbHide: count('orb:hide'),
    end: count('end'),
    input: count('input'),
    shutter: count('shutter'),
    phase: await frame.evaluate(() => window.__act3.state.phase),
    errors: errors.slice(0, 6),
  };
  console.log('E2E', JSON.stringify(result));
  await page.screenshot({ path: path.join(OUT, 'shell-e2e-end.png') });
} finally {
  await browser.close();
}
const ok = result && result.ready && result.orbSpawn >= 1 && result.orbProject >= 5
  && result.end >= 1 && result.typed === '好' && result.errors.length === 0;
// orb:hide 需要外壳 shell.js 新增 case（当前 v1 未实现，只记录不判失败）
console.log(ok ? 'E2E PASS' : 'E2E FAIL');
if (!ok) process.exitCode = 1;

