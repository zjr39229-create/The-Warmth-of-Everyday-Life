// 第三幕系统验收：白天判定/入场/手机/打字/发送/放下/标题/end/fps/pageerror + build md5
// 运行：ACT3_URL=http://127.0.0.1:8124/scenes/act3-splat/viewer.html node test/verify-act3.mjs
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import crypto from 'node:crypto';
const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT3_URL || 'http://127.0.0.1:8124/scenes/act3-splat/viewer.html';
const OUT = path.join(ROOT, '_work', 'shots', 'verify');
fs.mkdirSync(OUT, { recursive: true });

const md5 = (f) => crypto.createHash('md5').update(fs.readFileSync(path.join(ROOT, f))).digest('hex');
const build = { 'viewer.html': md5('viewer.html'), 'points.bin': md5('points.bin'), 'src/main.js': md5('src/main.js') };

const result = { build, pageerrors: [], shots: {}, checks: {}, messages: [], fps: null, ms: {} };
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'] });
const shot = async (page, name) => {
  await page.screenshot({ path: path.join(OUT, name + '.png') });
  result.shots[name] = path.join('_work', 'shots', 'verify', name + '.png');
};
try {
  // A) 静态分镜（?shot= 冻结）
  const pageA = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  pageA.on('pageerror', (e) => result.pageerrors.push(String(e.message || e)));
  for (const name of ['enter', 'typing', 'sent', 'tap', 'title']) {
    await pageA.goto(BASE + '?shot=' + name + '&hud=0&dprMax=1', { waitUntil: 'load', timeout: 240000 });
    await pageA.waitForFunction(() => !!window.__act3, { timeout: 240000 });
    await pageA.waitForTimeout(500);
    const st = await pageA.evaluate(() => ({ phase: window.__act3.state.phase, t: window.__act3.state.t, ready: !!window.__act3.state.started }));
    result.checks['shot_' + name] = st;
    await shot(pageA, 'shot-' + name);
  }
  await pageA.close();

  // B) 交互全流程（真键盘打字 → 删除 → 发送 → 放下 → 标题 → end）
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.addInitScript(() => {
    window.__msgs = [];
    window.addEventListener('message', (e) => {
      const d = e.data || {};
      window.__msgs.push({ type: d.type, phase: d.phase || null, hasPayload: !!d.payload });
    });
  });
  page.on('pageerror', (e) => result.pageerrors.push(String(e.message || e)));
  const t0 = Date.now();
  await page.goto(BASE + '?autoplay=1&hud=0&dprMax=1', { waitUntil: 'load', timeout: 240000 });
  await page.waitForFunction(() => window.__act3?.state?.phase === 'typing', { timeout: 60000 });
  result.ms.toTyping = Date.now() - t0;
  const reply = page.locator('#reply');
  await page.click('#c', { position: { x: 640, y: 600 } }).catch(() => {});
  await reply.focus().catch(() => {});
  const typing = [];
  for (const ch of ['来', '了', '！']) {
    await page.keyboard.type(ch, { delay: 40 });
    await page.waitForTimeout(180);
    typing.push({ key: ch, value: await reply.inputValue() });
  }
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(180);
  typing.push({ key: 'Backspace', value: await reply.inputValue() });
  result.checks.typing = typing;
  await shot(page, 'interactive-typing');
  await page.keyboard.type('好', { delay: 40 });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => ['sent', 'tap', 'raise'].includes(window.__act3.state.phase), { timeout: 15000 });
  result.checks.phaseAfterEnter = await page.evaluate(() => window.__act3.state.phase);
  result.checks.sentText = await page.evaluate(() => window.__act3.state.sentText);
  await page.waitForTimeout(400);
  await shot(page, 'interactive-sent');
  // 等"点击放下手机"
  await page.waitForFunction(() => window.__act3.state.phase === 'tap', { timeout: 20000 });
  await page.click('#c', { position: { x: 640, y: 600 } });
  await page.waitForFunction(() => window.__act3.state.phase === 'raise', { timeout: 10000 });
  await page.waitForTimeout(900);
  await shot(page, 'interactive-raise');
  // 标题
  await page.waitForFunction(() => window.__act3.state.phase === 'title', { timeout: 20000 });
  await page.waitForTimeout(500);
  result.checks.titleVisible = await page.evaluate(() => {
    const el = document.getElementById('title');
    const cs = getComputedStyle(el);
    return { visible: cs.opacity !== '0' && cs.display !== 'none', opacity: cs.opacity };
  });
  await shot(page, 'interactive-title');
  // end（独立运行也发到 window message）
  await page.waitForFunction(() => window.__msgs.some((m) => m.type === 'end') || window.__act3.state.ended, { timeout: 30000 }).catch(() => {});
  result.messages = await page.evaluate(() => window.__msgs);
  result.checks.endSent = result.messages.some((m) => m.type === 'end') || await page.evaluate(() => !!window.__act3.state.ended);
  result.ms.total = Date.now() - t0;
  // fps
  result.fps = await page.evaluate(() => new Promise((res) => {
    let n = 0; const t = performance.now();
    const f = () => { n++; const d = performance.now() - t; if (d >= 2000) res(n / (d / 1000)); else requestAnimationFrame(f); };
    requestAnimationFrame(f);
  }));
  await page.close();
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(OUT, 'verify.json'), JSON.stringify(result, null, 1));
console.log(JSON.stringify(result, null, 1));
