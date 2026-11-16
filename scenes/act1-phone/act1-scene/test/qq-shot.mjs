// S5 验收：QQ 通知横幅 → 群聊 → 点「收到」
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') logs.push(`[error] ${m.text()}`); });

await page.goto('file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?dpr=1', {
  waitUntil: 'load',
  timeout: 60000,
});
await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 30000 });

// 摆到"玩手机"姿态：低头 + E
await page.evaluate(async () => {
  const T = window.__TEST;
  T.hideUI();
  T.skipFade();
  T.phone.setRaise(1);
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, -0.62);
  await T.waitFrames(4);
  T.phone.toggleUse();
  await T.waitFrames(30);
});

// 1) 通知横幅（紧贴 notify 截图，避免被 7 秒自动消失吃掉）
const n = await page.evaluate(async () => {
  window.__QQ.notify();
  await window.__TEST.waitFrames(2);
  return document.querySelectorAll('.qq-banner').length;
});
console.log('banner count:', n);
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-qq-banner.png') });

// 2) 点横幅 → 群聊
await page.evaluate(async () => {
  window.__QQ.open();
  await window.__TEST.waitFrames(8);
});
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-qq-chat.png') });

// 3) 点「收到」
const clicked = await page.evaluate(async () => {
  const btn = document.querySelector('.qq-ack');
  if (!btn) return false;
  btn.click();
  await window.__TEST.waitFrames(8);
  return true;
});
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-qq-ack.png') });

console.log('ack button clicked:', clicked);
console.log('acked label:', await page.evaluate(() => document.querySelector('.qq-ack')?.textContent));
console.log('system note:', await page.evaluate(() => document.querySelector('.qq-system')?.textContent));
if (logs.length) { console.log('--- errors ---'); logs.slice(0, 8).forEach((l) => console.log(l)); }
await browser.close();
console.log('saved shot-qq-banner / shot-qq-chat / shot-qq-ack');
