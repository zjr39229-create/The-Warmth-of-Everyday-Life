// 静止安全门禁（Lead/用户 2026-11-13 · U12）：
// 第一幕站在原地不动 60 秒（虚拟时钟），位置漂移必须 < 1cm（不允许世界/空气墙/隐形 collider 推玩家）。
// 两个位置：走廊中线、楼梯口平台。actors 的 impact 判定属于 act1-actors，另有其门禁。
//
// 用法：node test/static-safety.mjs [html]
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const HTML = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'index.html');
const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.setDefaultTimeout(600000);
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.addInitScript(() => {
  const realNow = performance.now.bind(performance);
  let vt = realNow();
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf(() => { vt += 1000 / 60; cb(vt); });
  try { Object.defineProperty(performance, 'now', { value: () => vt, configurable: true }); } catch (e) {}
});
await page.goto('file:///' + HTML.replace(/\\/g, '/') + '?dpr=1&sun=manual&phone=0&screen=0', { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !!window.__TEST, null, { timeout: 120000 });
await page.waitForFunction(() => window.__TEST.world.pending() === 0, null, { timeout: 120000 });
const out = await page.evaluate(async () => {
  const T = window.__TEST;
  T.hideUI(); T.skipFade(); T.setSun(0.30);
  T.narrative.started = true; T.narrative.state = 0; T.narrative._cutReady = () => false;
  T.input.keysEnabled = true; T.input.enabled = true;
  const spots = [{ name: '走廊中线(24,12)', x: 24, z: 12, feet: 3 * 4.2 }, { name: '楼梯口平台(36,13.2)', x: 36, z: 13.2, feet: 3 * 4.2 }];
  const res = [];
  for (const s of spots) {
    T.setPose(s.x, s.feet, s.z, 0, 0);
    await T.waitFrames(30);
    const p0 = { x: T.player.pos.x, z: T.player.pos.z };
    let maxDev = 0;
    for (let f = 0; f < 3600; f++) {
      await new Promise((r) => requestAnimationFrame(r));
      const d = Math.hypot(T.player.pos.x - p0.x, T.player.pos.z - p0.z);
      if (d > maxDev) maxDev = d;
    }
    res.push({ name: s.name, drift: +Math.hypot(T.player.pos.x - p0.x, T.player.pos.z - p0.z).toFixed(4), maxDev: +maxDev.toFixed(4) });
  }
  return res;
});
const fails = out.filter((r) => r.maxDev > 0.01);
for (const r of out) console.log(`${r.maxDev <= 0.01 ? 'PASS' : 'FAIL'}  ${r.name}: drift=${r.maxDev}m（60s 静止）`);
console.log('PAGEERRORS:', errs.length ? errs.slice(0, 2).join(' | ') : 'none');
await browser.close();
if (fails.length || errs.length) { console.log(`RESULT: FAIL (${fails.length})`); process.exit(1); }
console.log('RESULT: PASS');
