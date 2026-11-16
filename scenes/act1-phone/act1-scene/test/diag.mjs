// 临时诊断脚本：检查页面是否正常运行、tick 是否还在跑。
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));

await page.goto('file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?debug=1', {
  waitUntil: 'load',
  timeout: 60000,
});
await page.waitForTimeout(4000);

const s = await page.evaluate(() => ({
  hasTest: !!window.__TEST,
  frames: window.__TEST?.frames,
  ready: window.__READY,
  phoneReady: window.__TEST?.phone?.ready,
  phoneErr: window.__TEST?.phone?.error,
  raise: window.__TEST?.phone?.raise,
  limit: window.__TEST?.player?.pitchLimit,
  pitch: window.__TEST?.player?.pitch,
}));
console.log('state', JSON.stringify(s));
console.log('--- logs ---');
logs.slice(-15).forEach((l) => console.log(l));
await browser.close();
