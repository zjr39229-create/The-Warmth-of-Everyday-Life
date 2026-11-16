// 视野 debuff 的观感：挂 12 条未确认
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto('file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?dpr=1', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => !!window.__TEST?.messages, { timeout: 30000 });
await page.click('#enterBtn');
await page.waitForFunction(() => window.__TEST.input.keysEnabled, { timeout: 90000 });

await page.evaluate(async () => {
  const T = window.__TEST;
  T.phone.raiseTarget = 0;
  T.story.setUnread(12);
  await T.waitFrames(40);
});
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-vision.png') });
const info = await page.evaluate(() => ({
  focus: +window.__TEST.post.focus.toFixed(2),
  vision: +window.__TEST.story.visionRadius.toFixed(2),
}));
console.log(JSON.stringify(info));
await browser.close();
