// 诊断：打开 viewer，打印 console/pageerror，等 25 s 后 dump 关键 DOM 状态。
// pwsh -File ...run-browser-test.ps1 -Name act3 -Command "cd '...act3-splat'; node test/debug.mjs"
import { createRequire } from 'node:module';
const require = createRequire('E:/Integration/scenes/act1-phone/act1-scene/package.json');
const { chromium } = require('playwright-core');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.ACT3_URL || 'http://127.0.0.1:8123/scenes/act3-splat/viewer.html';
const url = BASE + (process.env.ACT3_QS || '?shot=enter&hud=1&dprMax=1');

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const logs = [];
page.on('console', (m) => logs.push(m.type() + ': ' + m.text()));
page.on('pageerror', (e) => logs.push('PAGEERROR: ' + (e.stack || e.message)));
page.on('requestfailed', (r) => logs.push('REQFAIL: ' + r.url() + ' ' + (r.failure() && r.failure().errorText)));
page.on('response', (r) => {
  if (r.status() >= 400) logs.push('HTTP ' + r.status() + ' ' + r.url());
});
await page.goto(url, { waitUntil: 'load', timeout: 180000 });
for (let i = 0; i < 25; i++) {
  await page.waitForTimeout(1000);
  const st = await page.evaluate(() => ({
    pick: document.getElementById('pick')?.style.display,
    err: document.getElementById('err')?.textContent || '',
    ready: window.__act3?.ready ? window.__act3.ready() : null,
    phase: window.__act3?.state?.phase,
    canvas: [document.getElementById('c')?.width, document.getElementById('c')?.height],
  }));
  if (i % 5 === 0 || st.ready) {
    console.log('t=' + i + 's', JSON.stringify(st));
    if (st.ready) break;
  }
}
console.log('--- logs ---');
console.log(logs.slice(0, 40).join('\n'));
await page.screenshot({ path: '_work/shots/_debug.png' });
await browser.close();

