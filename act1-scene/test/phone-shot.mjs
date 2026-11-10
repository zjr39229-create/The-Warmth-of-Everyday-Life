// 本地验收脚本：无头 Chrome 打开构建产物，等手机模型加载完，截一张图。
// 用法：node test/phone-shot.mjs [输出名]
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const out = process.argv[2] || 'shot-phone.png';

const browser = await chromium.launch({
  executablePath: CHROME,
  args: [
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--disable-gpu-sandbox',
    '--allow-file-access-from-files',
  ],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));

const url = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?debug=1';
await page.goto(url, { waitUntil: 'load', timeout: 60000 });

// 等手机图层出现
await page.waitForFunction(() => !!window.__TEST, { timeout: 30000 }).catch(() => {});
const state = await page.evaluate(async () => {
  const t0 = performance.now();
  while (performance.now() - t0 < 45000) {
    const p = window.__TEST && window.__TEST.phone;
    if (p && (p.ready || p.error)) return { ready: p.ready, error: p.error, tris: p.triangles, ms: p.loadMs };
    await new Promise((r) => setTimeout(r, 200));
  }
  return { ready: false, error: 'timeout' };
});
console.log('phone state:', JSON.stringify(state));

// 让场景多跑几帧，关掉 UI 再截图
await page.evaluate(async () => {
  if (window.__TEST?.waitFrames) await window.__TEST.waitFrames(30);
  window.__TEST?.hideUI?.();
  window.__TEST?.skipFade?.();
});
await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(ROOT, 'screenshots', out) });

console.log('--- console ---');
for (const l of logs.slice(-25)) console.log(l);
await browser.close();
console.log('saved screenshots/' + out);
