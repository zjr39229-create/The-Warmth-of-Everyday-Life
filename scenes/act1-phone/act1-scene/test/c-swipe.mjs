// C 滑动确认验收：左滑露出「已读/删除」/ 滑到底直接确认 / 右滑返回。
// 目标文件：.tmp/index-test.html（act1-world 的 layout.js 报错期间的临时产物）
// 用法：node test/c-swipe.mjs
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TARGET = (process.env.TEST_HTML || 'index.html');
const URL_BASE = 'file:///' + path.join(ROOT, TARGET).replace(/\\/g, '/') + '?dpr=1&glass=0';

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const logs = [];
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') logs.push(`[error] ${m.text()}`); });
await page.goto(URL_BASE, { waitUntil: 'load', timeout: 180000 });
await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 180000 });

// 进玩手机模式 + 塞三条任务消息并打开会话
await page.evaluate(async () => {
  const T = window.__TEST;
  T.hideUI();
  T.skipFade();
  T.phone.setRaise(1);
  T.phone.raise = 1;
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, -0.62);
  await T.waitFrames(3);
  T.phone.toggleUse();
  await T.waitFrames(6);
  document.body.classList.add('phone-using'); // 无头下没有真实的 pointerlock 状态，直接开 DOM 交互
  window.__QQ.push('g1', { from: '辅导员', kind: 'task', text: '第一条：明天下午三点实验室集合，收到请回复。' });
  window.__QQ.push('g1', { from: '辅导员', kind: 'task', text: '第二条：请尽快提交奖学金申请材料。' });
  window.__QQ.push('g1', { from: '王老师', kind: 'task', text: '第三条：下周四期中考试，时长90分钟。' });
  window.__QQ.open('g1');
  await T.waitFrames(4);
});
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-swipe-0-list.png') });
console.log('before:', JSON.stringify(await page.evaluate(() => ({
  unread: window.__TEST.messages.unread,
  battery: +window.__TEST.story.battery.toFixed(1),
  rows: document.querySelectorAll('.qq-msg-wrap').length,
  taskRows: document.querySelectorAll('.qq-msg-wrap[data-task="1"]').length,
}))));

async function rowBox(idx) {
  return page.evaluate((i) => {
    const rows = document.querySelectorAll('.qq-msg-wrap[data-task="1"]:not([data-acked="1"])');
    const el = rows[i];
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  }, idx);
}

async function drag(box, dx, steps = 6, shots, atXRatio = 0.35) {
  const sx = box.x + box.w * atXRatio;
  const sy = box.y + box.h * 0.5;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(sx + (dx * i) / steps, sy, { steps: 1 });
    if (shots && shots[i]) {
      await page.screenshot({ path: path.join(ROOT, 'screenshots', shots[i]) });
    }
  }
  await page.mouse.up();
}

// 1) 左滑一半 → 露出按钮
let box = await rowBox(0);
await drag(box, -90, 6, { 3: 'shot-swipe-1-drag.png' });
await page.waitForTimeout(350);
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-swipe-2-reveal.png') });
const revealed = await page.evaluate(() => {
  const w = document.querySelector('.qq-msg-wrap[data-task="1"]:not([data-acked="1"])');
  return { open: w.classList.contains('open'), x: getComputedStyle(w.querySelector('.qq-swipe-content')).transform };
});
console.log('reveal:', JSON.stringify(revealed));

// 2) 换下一行滑到底 → 直接确认（盖章）
box = await rowBox(1);
const before = await page.evaluate(() => ({ unread: window.__TEST.messages.unread, battery: +window.__TEST.story.battery.toFixed(1) }));
await drag(box, -200, 8);
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-swipe-3-stamp.png') });
await page.waitForTimeout(600);
const afterAck = await page.evaluate(() => ({
  unread: window.__TEST.messages.unread,
  battery: +window.__TEST.story.battery.toFixed(1),
  acked: document.querySelectorAll('.qq-msg-wrap[data-acked="1"]').length,
}));
console.log('ack:', JSON.stringify({ before, afterAck }));
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-swipe-4-acked.png') });

// 3) 右滑返回（从聊天区内部起手）
const cb = await page.evaluate(() => {
  const r = document.querySelector('.qq-chat').getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
});
await page.mouse.move(cb.x + cb.w * 0.5, cb.y + cb.h * 0.5);
await page.mouse.down();
for (let i = 1; i <= 6; i++) await page.mouse.move(cb.x + cb.w * 0.5 + (140 * i) / 6, cb.y + cb.h * 0.5, { steps: 1 });
await page.mouse.up();
await page.waitForTimeout(500);
const view = await page.evaluate(() => ({
  home: !!document.querySelector('.qq-home'),
  chat: !!document.querySelector('.qq-chat'),
}));
console.log('back-swipe:', JSON.stringify(view));
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-swipe-5-back.png') });

if (logs.length) console.log('errors:', logs.slice(0, 6).join(' | '));
await browser.close();

