// B1 界面验收：会话列表页 + 聊天页（USE 姿态，全屏 + 屏幕特写）
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL_BASE = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?dpr=1&glass=0';

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = [];
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(URL_BASE, { waitUntil: 'load', timeout: 180000 });
await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 180000 });

await page.evaluate(async () => {
  const T = window.__TEST;
  T.hideUI();
  T.skipFade();
  T.phone.setRaise(1);
  T.phone.raise = 1;
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, -0.62);
  await T.waitFrames(3);
  T.phone.toggleUse();
  await T.waitFrames(10);
  window.__QQ.push('g1', { from: '辅导员', kind: 'task', text: '20届全国大学生软件创新大赛已正式开赛，请各班转发。@全体成员' });
  window.__QQ.push('g2', { from: '班长-靳小轩', kind: 'task', text: '明天的选举十分重要，请大家务必参加' });
  window.__QQ.push('f1', { from: '林小雨', kind: 'story', text: '我在四楼自习室，你来四楼吧' });
  await T.waitFrames(4);
});
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-b1-home.png') });

async function zoom(name) {
  const b = await page.evaluate(() => {
    const r = document.querySelector('.screen-overlay').getBoundingClientRect();
    const pad = 36;
    return { x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad), width: Math.min(innerWidth, r.width + pad * 2), height: Math.min(innerHeight, r.height + pad * 2) };
  });
  await page.screenshot({ path: path.join(ROOT, 'screenshots', name), clip: b });
}
await zoom('shot-b1-home-zoom.png');

await page.evaluate(async () => {
  window.__QQ.open('g1');
  await window.__TEST.waitFrames(5);
});
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-b1-chat.png') });
await zoom('shot-b1-chat-zoom.png');

console.log(JSON.stringify(await page.evaluate(() => ({
  tabs: [...document.querySelectorAll('.qq-tab-label')].map((e) => e.textContent),
  composer: !!document.querySelector('.qq-composer'),
  rows: document.querySelectorAll('.qq-item').length,
}))));
if (logs.length) console.log('errors:', logs.slice(0, 6).join(' | '));
await browser.close();

