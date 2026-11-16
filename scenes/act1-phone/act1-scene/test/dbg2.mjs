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
await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 30000 });
await page.evaluate(() => { window.__TEST.hideUI(); window.__TEST.skipFade(); });

const sample = async (label) => {
  const v = await page.evaluate(async () => {
    window.__QQ.notify();
    const out = [];
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 250));
      out.push(document.querySelectorAll('.qq-banner').length);
    }
    return out;
  });
  console.log(label, JSON.stringify(v));
};

await sample('普通姿态:');
await page.evaluate(async () => {
  const T = window.__TEST;
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, -0.62);
  await T.waitFrames(4);
  T.phone.toggleUse();
  await T.waitFrames(20);
});
await sample('玩手机姿态:');
await browser.close();
