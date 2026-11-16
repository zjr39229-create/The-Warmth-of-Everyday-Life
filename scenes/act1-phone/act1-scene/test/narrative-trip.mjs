// 第一幕收尾验收（2026-11-12 用户指令后重写）：
//   1) 电量是**严格时间曲线**：0s = 21% → 60s = 11% → 120s = 1% → 之后恒 1%
//   2) 电量不因确认消息变化（spendMessage 已 no-op）
//   3) 到 1% 之后**不再自动摔倒**、不再自动掉电、不再走快走
//   4) 摔倒只由 act1-world 的"走进楼梯间"调用 narrative.triggerTrip() 触发；
//      triggerTrip 链路（状态机 / 锁键 / 镜头 / 黑场）保持不变
//
// 用 SwiftShader 跑（无 GPU 也能过）；不依赖真实 120 秒等待，用 story.setTime 跳时间。
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const ENTRY = process.env.ACT1_ENTRY || 'index.html'; // 可用 ACT1_ENTRY=index.preview.html 跑临时构建
const URL_BASE = 'file:///' + path.join(ROOT, ENTRY).replace(/\\/g, '/') + '?dpr=1&glass=0';

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = [];
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') logs.push(`[error] ${m.text()}`); });
await page.goto(URL_BASE, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => !!window.__TEST?.narrative, { timeout: 120000 });

// 1) 严格时间曲线 + 消息不扣电 + 1% 后不自动摔倒
const curve = await page.evaluate(async () => {
  const T = window.__TEST, s = T.story;
  T.hideUI();
  T.skipFade();
  // 装一个探针：world.ensureStairAhead 不应被自动调用（只有 act1-world 主动调）
  let stairCalls = 0;
  T.narrative.world = { ensureStairAhead() { stairCalls++; return { ok: true, targets: [] }; } };
  s.setTime(0); await T.waitFrames(2);

  const out = {};
  out.b0 = +s.battery.toFixed(2);
  out.t0 = +s.storyTime.toFixed(3);
  s.setTime(60);
  out.b60 = +s.battery.toFixed(2);
  out.st60 = +s.storyTime.toFixed(3);
  out.clock60 = s.clock;
  s.setTime(120);
  out.b120 = +s.battery.toFixed(2);
  out.st120 = +s.storyTime.toFixed(3);
  out.clock120 = s.clock;
  out.sun120 = +s.sunT.toFixed(4);
  // 120s 之后：时间继续走也不该有任何变化
  s.setTime(200);
  out.b200 = +s.battery.toFixed(2);
  out.st200 = +s.storyTime.toFixed(3);
  out.sun200 = +s.sunT.toFixed(4);
  // 确认消息不扣电
  s.setTime(60);
  const before = s.battery;
  s.spendMessage('task');
  s.spendMessage('story');
  out.spendDelta = +(s.battery - before).toFixed(3);
  // 1% 跑 60 帧：不自动摔倒 / 不快走 / 不调楼梯保证
  s.setTime(120);
  await T.waitFrames(60);
  out.stateAt1 = T.narrative.state;
  out.tripReasonAt1 = T.narrative.tripReason || null;
  out.fastWalk = T.narrative.fastWalk;
  out.walkMul = T.player.walkSpeedMul;
  out.dead = s.dead;
  out.stairCalls = stairCalls;
  out.bAfter = +s.battery.toFixed(2);
  return out;
});
console.log('curve:', JSON.stringify(curve));

// 2) triggerTrip 链路（模拟 act1-world 在楼梯间调用）
const trip = await page.evaluate(async () => {
  const T = window.__TEST;
  T.narrative.triggerTrip('stair');
  await T.waitFrames(1);
  const state = T.narrative.state;
  const keys = T.input.keysEnabled;
  const look = T.player.lookOverride;
  await T.waitFrames(3);
  const fall = T.player.fallOffset;
  return { state, keys, hasLook: !!look, fall };
});
console.log('trip:', JSON.stringify(trip));

await page.waitForTimeout(2600);
const ended = await page.evaluate(() => ({
  ended: document.body.classList.contains('act1-ended'),
  endFlag: window.__TEST.outroEnded === true,
  fade: window.__TEST.post.fade,
}));
console.log('after:', JSON.stringify(ended));

await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-trip.png') });
if (logs.length) console.log('errors:', logs.slice(0, 6).join(' | '));
await browser.close();
