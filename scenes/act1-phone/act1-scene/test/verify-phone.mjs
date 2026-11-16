// 手机线一次性验证（真实 index.html，640×360，单页面）
//   D  抬头力反馈：新任务消息 → player.gazeImpulse 被写入、targetPitch 下降
//   B1 列表页 / 聊天页截图
//   C  左滑露出 → 滑到底确认（unread↓ battery↓）→ 右滑返回
// 用法：pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act1-phone -Command "node test/verify-phone.mjs"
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
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const logs = [];
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') logs.push(`[error] ${m.text()}`); });

async function zoomShot(name) {
  await page.waitForTimeout(350);
  const b = await page.evaluate(() => {
    const r = document.querySelector('.screen-overlay').getBoundingClientRect();
    const pad = 30;
    return {
      x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad),
      width: Math.min(innerWidth, r.width + pad * 2), height: Math.min(innerHeight, r.height + pad * 2),
    };
  });
  await page.screenshot({ path: path.join(ROOT, 'screenshots', name), clip: b });
}

await page.goto(URL_BASE, { waitUntil: 'load', timeout: 180000 });
await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 180000 });
await page.evaluate(async () => {
  const T = window.__TEST;
  T.hideUI();
  T.skipFade();
  T.phone.setRaise(1);
  T.phone.raise = 1;
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, 0.01);
  await T.waitFrames(3);
});

// ---------- D：抬头状态收到新消息 → 视线被拽回手机 ----------
const d = await page.evaluate(async () => {
  const T = window.__TEST;
  T.player.targetPitch = 0.0;
  T.player.pitch = 0.0;
  await T.waitFrames(2);
  const before = T.player.targetPitch;
  window.__QQ.push('g1', { from: '辅导员', kind: 'task', text: 'D 测试：新消息把视线拉回手机。' });
  await T.waitFrames(1);
  const impulse = T.player.gazeImpulse;
  const vel = T.player.gazeVel;
  const after = T.player.targetPitch;
  await T.waitFrames(3);
  return {
    before: +before.toFixed(4),
    impulse: +(impulse ?? 0).toFixed(3),
    vel: +(vel ?? 0).toFixed(3),
    after1: +after.toFixed(4),
    after3: +T.player.targetPitch.toFixed(4),
    tug: +((T.phone._tug || 0) * 1000).toFixed(1),
  };
});
console.log('D:', JSON.stringify(d));

// ---------- B1：列表页 ----------
await page.evaluate(async () => {
  const T = window.__TEST;
  T.phone.setRaise(1);
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, -0.62);
  await T.waitFrames(2);
  if (!T.phone._using) T.phone.toggleUse();
  await T.waitFrames(6);
  document.body.classList.add('phone-using');
});
await zoomShot('shot-b1-home-640.png');

// ---------- B1 + C：聊天页 ----------
await page.evaluate(async () => {
  const T = window.__TEST;
  window.__QQ.push('g1', { from: '辅导员', kind: 'task', text: '第二条：请尽快提交奖学金申请材料。' });
  window.__QQ.push('g1', { from: '王老师', kind: 'task', text: '第三条：下周四期中考试，时长90分钟。' });
  window.__QQ.open('g1');
  await T.waitFrames(4);
});
await zoomShot('shot-b1-chat-640.png');

async function rowBox(idx) {
  return page.evaluate((i) => {
    const rows = document.querySelectorAll('.qq-msg-wrap[data-task="1"]:not([data-acked="1"])');
    const el = rows[i];
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  }, idx);
}
async function drag(box, dx, steps = 6) {
  const sx = box.x + box.w * 0.35;
  const sy = box.y + box.h * 0.5;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) await page.mouse.move(sx + (dx * i) / steps, sy, { steps: 1 });
  await page.mouse.up();
}
const before = await page.evaluate(() => ({ unread: window.__TEST.messages.unread, battery: +window.__TEST.story.battery.toFixed(1) }));
let box = await rowBox(0);
await drag(box, -90);
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-c-reveal-640.png') });
const reveal = await page.evaluate(() => {
  const w = document.querySelector('.qq-msg-wrap[data-task="1"]:not([data-acked="1"])');
  return { open: w.classList.contains('open'), x: getComputedStyle(w.querySelector('.qq-swipe-content')).transform };
});
box = await rowBox(1);
await drag(box, -200);
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-c-stamp-640.png') });
await page.waitForTimeout(600);
const afterAck = await page.evaluate(() => ({
  unread: window.__TEST.messages.unread,
  battery: +window.__TEST.story.battery.toFixed(1),
  acked: document.querySelectorAll('.qq-msg-wrap[data-acked="1"]').length,
}));
console.log('C-reveal:', JSON.stringify(reveal));
console.log('C-ack:', JSON.stringify({ before, afterAck }));

const cb = await page.evaluate(() => {
  const r = document.querySelector('.qq-chat').getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
});
await page.mouse.move(cb.x + cb.w * 0.5, cb.y + cb.h * 0.5);
await page.mouse.down();
for (let i = 1; i <= 6; i++) await page.mouse.move(cb.x + cb.w * 0.5 + (140 * i) / 6, cb.y + cb.h * 0.5, { steps: 1 });
await page.mouse.up();
await page.waitForTimeout(450);
console.log('C-back:', JSON.stringify(await page.evaluate(() => ({
  home: !!document.querySelector('.qq-home'),
  chat: !!document.querySelector('.qq-chat'),
}))));

if (logs.length) console.log('errors:', logs.slice(0, 8).join(' | '));
await browser.close();
console.log('done');
