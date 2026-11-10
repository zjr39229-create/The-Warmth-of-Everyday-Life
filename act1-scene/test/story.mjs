// S6：电量 / 昼夜 / 低电量 / 关机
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
await page.waitForFunction(() => !!window.__TEST?.story, { timeout: 30000 });

const r = await page.evaluate(async () => {
  const T = window.__TEST;
  T.hideUI(); T.skipFade();
  const wait = (n) => T.waitFrames(n);
  const s = T.story;
  s.battery = 18; s.dead = false; s._warned = false;
  await wait(3);

  const start = { b: +s.battery.toFixed(2), clock: s.clock, sun: +s.sunT.toFixed(3) };

  // 跑 120 帧，看电量和时间是否在走
  await wait(120);
  const later = { b: +s.battery.toFixed(2), clock: s.clock, sun: +s.sunT.toFixed(3), envSun: +T.env.sunT.toFixed(3) };

  // 处理一条消息
  const beforeMsg = s.battery;
  s.spendMessage();
  await wait(2);
  const afterMsg = s.battery;

  // 低电量提醒（阈值已改为 20%）
  s.battery = 19.9; s._warned = false;
  await wait(25);
  const lowBanner = document.querySelector('.qq-banner-title')?.textContent || null;
  const dimClass = document.querySelector('.qq-screen')?.className;

  // 关机
  s.battery = 0.05;
  await wait(30);
  return {
    start, later,
    msgDelta: +(beforeMsg - afterMsg).toFixed(2),
    lowBanner, dimClass,
    dead: s.dead,
    deadClass: document.querySelector('.qq-screen')?.className,
    bodyDead: document.body.classList.contains('phone-dead'),
  };
});

console.log('初始      :', JSON.stringify(r.start));
console.log('120 帧后  :', JSON.stringify(r.later));
console.log('  电量在掉?', r.later.b < r.start.b ? 'PASS' : 'FAIL');
console.log('  时间在走?', r.later.clock !== r.start.clock ? 'PASS' : 'FAIL');
console.log('  昼夜联动?', Math.abs(r.later.envSun - r.later.sun) < 0.01 ? 'PASS' : 'FAIL');
console.log('处理消息  : -' + r.msgDelta + '%', r.msgDelta > 1.4 ? 'PASS' : 'FAIL');
console.log('低电量横幅:', r.lowBanner, r.lowBanner ? 'PASS' : 'FAIL');
console.log('关机      : dead=' + r.dead, 'class=' + r.deadClass, r.bodyDead ? 'PASS' : 'FAIL');

await page.evaluate(async () => {
  const T = window.__TEST;
  T.story.battery = 7; T.story.dead = false; T.story._warned = true;
  document.body.classList.remove('phone-dead');
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, 0.9, -0.4);
  await T.waitFrames(6);
  if (!T.phone._using) T.phone.toggleUse();
  await T.waitFrames(40);
});
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-lowbatt.png') });
await browser.close();
console.log('saved shot-lowbatt.png');
