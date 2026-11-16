// 快速冒烟：确认页面主循环在跑、没有 per-frame 异常（tick 一挂，__TEST.waitFrames 就会永久挂起）。
// 用法（必须走 wrapper）：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act1-actors -Command "node test/actors-smoke.mjs"
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errors = [];
page.on('pageerror', (e) => errors.push('[pageerror] ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : String(e))));
page.on('console', (m) => { if (m.type() === 'error') errors.push('[console.error] ' + m.text()); });

try {
  const url = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/');
  await page.goto(url + '?dpr=1&phone=0&screen=0&sun=manual', { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.__TEST && !!window.__ACTORS, { timeout: 30000 });

  // 采样 frames 增量：tick 活着才会涨
  const t0 = await page.evaluate(() => ({ frames: window.__TEST.frames, now: performance.now() }));
  await page.waitForTimeout(2500);
  const t1 = await page.evaluate(() => ({ frames: window.__TEST.frames, now: performance.now() }));
  const fps = (t1.frames - t0.frames) / ((t1.now - t0.now) / 1000);
  console.log(`frames ${t0.frames} → ${t1.frames}  (${fps.toFixed(1)} fps)`);
  console.log(fps > 0.5 ? 'PASS  tick 在跑' : 'FAIL  tick 已停（fps≈0）');

  const st = await page.evaluate(() => window.__ACTORS.getStats());
  console.log('actors:', JSON.stringify({ shadows: st.shadows && { count: st.shadows.count }, trip: st.trip.state }));

  // 再推进 6 帧，确认 waitFrames 不挂
  const advanced = await Promise.race([
    page.evaluate(() => window.__TEST.waitFrames(6).then(() => 'ok')),
    new Promise((r) => setTimeout(() => r('timeout'), 20000)),
  ]);
  console.log(advanced === 'ok' ? 'PASS  waitFrames(6) 正常' : 'FAIL  waitFrames(6) 超时（tick 挂了）');
} catch (e) {
  console.log('ERROR', e && e.message ? e.message : e);
} finally {
  console.log('errors:', errors.length ? errors.slice(0, 5).join('\n  ') : '(none)');
  await browser.close();
}
// 显式退出：Playwright 偶尔会在 close 后留着事件循环句柄，导致 wrapper 一直等锁
process.exit(0);
