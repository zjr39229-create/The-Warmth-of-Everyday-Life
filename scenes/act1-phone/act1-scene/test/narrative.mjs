// 目标链：报警 → 过场 → 光点 → 到达 → 下一段 → 无限远 → 关机
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto('file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?dpr=1', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 30000 });
await page.click('#enterBtn');
await page.waitForFunction(() => window.__TEST.input.keysEnabled, { timeout: 90000 });

const seekDone = () => page.waitForFunction(
  () => window.__TEST.narrative.state === 0 && window.__TEST.input.keysEnabled,
  null,
  { timeout: 90000 }
);
const snap = () => page.evaluate(() => {
  const T = window.__TEST;
  return {
    beat: T.narrative.beat,
    state: T.narrative.state,
    beacon: +T.beacon.fade.toFixed(2),
    battery: +T.story.battery.toFixed(1),
    floor: T.story.floor,
    keys: T.input.keysEnabled,
    dead: T.story.dead,
  };
});

console.log('起始:', JSON.stringify(await snap()));

await page.evaluate(() => { window.__TEST.story.battery = 19.9; });
await page.waitForFunction(() => window.__TEST.narrative.started === true, { timeout: 60000 });
const during = await page.evaluate(() => ({
  state: window.__TEST.narrative.state,
  keys: window.__TEST.input.keysEnabled,
  using: window.__TEST.phone._using,
  raise: window.__TEST.phone.raiseTarget,
}));
console.log('过场中:', JSON.stringify(during));
console.log('  键鼠阻塞?', !during.keys ? 'PASS' : 'FAIL');
console.log('  已进玩手机模式?', during.using ? 'PASS' : 'FAIL');
console.log('  手机已举起?', during.raise > 0.5 ? 'PASS' : 'FAIL');

await seekDone();
const b0 = await snap();
console.log('第 1 段就绪:', JSON.stringify(b0));
console.log('  光点可见?', b0.beacon > 0.5 ? 'PASS' : 'FAIL');
console.log('  键鼠恢复?', b0.keys ? 'PASS' : 'FAIL');
console.log('  保险 15%?', b0.floor === 15 ? 'PASS' : 'FAIL');
const post0 = await page.evaluate(() => ({ using: window.__TEST.phone._using, raise: window.__TEST.phone.raiseTarget }));
console.log('  过场后仍在玩手机模式?', post0.using === false ? 'PASS 已退出' : 'FAIL');
console.log('  手机保持举起?', post0.raise > 0.5 ? 'PASS' : 'FAIL 被收起了');

// 走到第二个光点 → 触发下一段过场
await page.evaluate(() => {
  const T = window.__TEST;
  const b = T.narrative.currentBeat;
  const bb = T.beacon.pos;
  T.player.setPose(bb.x, b.floor * 4.2, bb.z, 0, 0);
});
await page.waitForFunction(
  () => window.__TEST.narrative.beat >= 1 && window.__TEST.narrative.state === 0 && window.__TEST.input.keysEnabled,
  null,
  { timeout: 90000 }
);
console.log('第 2 段就绪:', JSON.stringify(await snap()));

// 走到第三个光点 → 进入"追不到"的最终阶段
await page.evaluate(() => {
  const T = window.__TEST;
  const b = T.narrative.currentBeat;
  const bb = T.beacon.pos;
  T.player.setPose(bb.x, b.floor * 4.2, bb.z, 0, 0);
});
await page.waitForFunction(() => window.__TEST.narrative.state === 2, null, { timeout: 90000 });
console.log('进入最终追逐:', JSON.stringify(await snap()));
await page.evaluate(() => {
  const T = window.__TEST;
  T.player.setPose(150, 0, 12, -Math.PI / 2, 0.02);
  T.narrative.beacon.pos.x = 200;
});
await page.evaluate(() => window.__TEST.waitFrames(6));
const chase1 = await page.evaluate(() => ({ bx: window.__TEST.beacon.pos.x, px: window.__TEST.player.pos.x }));
await page.evaluate(() => {
  const T = window.__TEST;
  T.player.setPose(195, 0, 12, -Math.PI / 2, 0.02);
});
await page.evaluate(() => window.__TEST.waitFrames(6));
const chase2 = await page.evaluate(() => ({ bx: window.__TEST.beacon.pos.x, px: window.__TEST.player.pos.x }));
console.log('追逐: 玩家', chase1.px.toFixed(0), '光点', chase1.bx.toFixed(0),
  '→ 玩家', chase2.px.toFixed(0), '光点', chase2.bx.toFixed(0));
console.log('  光点会后退?', chase2.bx > chase1.bx ? 'PASS' : 'FAIL');
console.log('  永远差 26m?', Math.abs(chase2.bx - chase2.px - 26) < 2 ? 'PASS' : 'FAIL');

await page.evaluate(() => { window.__TEST.story.startFinalCountdown(4); });
await page.waitForTimeout(9000);
const end = await snap();
console.log('结束:', JSON.stringify(end), end.dead ? 'PASS 已关机' : 'FAIL');

await browser.close();
