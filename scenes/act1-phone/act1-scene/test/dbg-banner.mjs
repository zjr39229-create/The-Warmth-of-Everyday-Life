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
page.on('console', (m) => { if (m.type() === 'error') console.log('[err]', m.text()); });
await page.goto('file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?dpr=1', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 30000 });
await page.evaluate(() => { window.__TEST.hideUI(); window.__TEST.skipFade(); });
const info = await page.evaluate(async () => {
  const before = document.querySelectorAll('.qq-banner').length;
  window.__QQ.notify();
  await window.__TEST.waitFrames(8);
  const els = [...document.querySelectorAll('.qq-banner')];
  return {
    before,
    hasQQ: !!window.__QQ,
    count: els.length,
    rect: els[0] ? els[0].getBoundingClientRect().toJSON() : null,
    screenRect: document.querySelector('.screen-overlay')?.getBoundingClientRect().toJSON(),
    html: document.querySelector('.qq-screen')?.className,
    childCount: document.querySelector('.qq-screen')?.children.length,
  };
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
