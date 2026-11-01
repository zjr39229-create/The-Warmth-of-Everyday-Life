import { chromium } from 'playwright-core';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const URL = process.argv[2] || 'http://127.0.0.1:5173/';
const browser = await chromium.launch({
  executablePath: EDGE,
  headless: false,
  args: [
    '--disable-gpu-sandbox', '--no-first-run', '--no-default-browser-check',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion',
    '--force-device-scale-factor=1',
  ],
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
const errors = [];
const bad = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('response', (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`); });

const t0 = Date.now();
await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => {
  const b = document.getElementById('bootEnter');
  return b && !b.disabled;
}, { timeout: 90000 });
const loadMs = Date.now() - t0;
await page.bringToFront();
await page.click('#bootEnter');
await page.waitForTimeout(3400);

const report = { url: URL, loadMs, errors, badRequests: bad, steps: {} };
const state = () => page.evaluate(() => window.__SHIJING__.state());
report.steps.front = await state();

async function key(code, wait = 1900) {
  await page.keyboard.press(code);
  await page.waitForTimeout(wait);
  return state();
}

report.steps.keyA_flavor = await key('KeyA');
report.steps.keyD_sound = await key('KeyD');
report.steps.keyW_light = await key('KeyW');
report.steps.keyW_next = await key('KeyW', 3600);
report.steps.keyS_lane = await key('KeyS');
report.steps.key0_front = await key('Digit0', 1600);

// drag right-to-left, should choose flavor
await page.mouse.move(1500, 560);
await page.mouse.down();
for (let i = 1; i <= 8; i++) await page.mouse.move(1500 - i * 45, 560 - i * 3);
await page.mouse.up();
await page.waitForTimeout(2000);
report.steps.dragLeft = await state();

// switch theme inside the story panel
await page.click('.story-tabs button[data-theme="light"]');
await page.waitForTimeout(1900);
report.steps.tabLight = await state();

// jump via filmstrip
await page.keyboard.press('Digit0');
await page.waitForTimeout(1400);
await page.click('.loc-nav button[data-i="3"]');
await page.waitForTimeout(3600);
report.steps.jumpXian = await state();

// FPS over 3s
const r1 = await page.evaluate(() => window.__SHIJING__.state().raf);
const time1 = Date.now();
await page.waitForTimeout(3000);
const r2 = await page.evaluate(() => window.__SHIJING__.state().raf);
report.fps = +(((r2 - r1) * 1000) / (Date.now() - time1)).toFixed(1);
report.gpu = await page.evaluate(() => {
  const gl = window.__SHIJING__._renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
});
report.draw = await page.evaluate(() => {
  const r = window.__SHIJING__._renderer.info.render;
  return { calls: r.calls, triangles: r.triangles, points: r.points };
});
report.final = await state();
report.errors = errors;
report.badRequests = bad;
console.log(JSON.stringify(report, null, 2));
await page.screenshot({ path: 'C:\\DSH\\design\\build\\shots\\audit-final.png' });
await browser.close();
