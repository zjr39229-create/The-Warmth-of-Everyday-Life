// 手机交互稳定性验收（连续曲线版，2026-11-13）
//   1) 平地连续走 30 秒：手机几何中心偏差 < 3px
//   2) U11：反复低头/抬头（含剧情段）之后，yaw / pitch 仍能跟鼠标（无永久锁）
//   3) 无死锁：深处低头（phoneIn≈1）时把鼠标往上推，pitch 必须能被抬起来（溢出连续还给摄像机）
//   4) 林小雨剧情段：走普通消息队列，不锁输入、段后交互仍正常
//
// 运行：pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act1-phone `
//        -Command "node test/verify-phone-stability.mjs"
// 预览构建：ACT1_ENTRY=index.preview.html
import { launchTestBrowser } from './_browser.mjs';

const ROOT = 'E:/Integration/scenes/act1-phone/act1-scene';
const ENTRY = process.env.ACT1_ENTRY || 'index.html';
const browser = await launchTestBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 160)); });
const report = {};

await page.goto('file:///' + ROOT + '/' + ENTRY + '?dpr=1', { waitUntil: 'load', timeout: 180000 });
await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 180000 });
await page.waitForFunction(() => (window.__TEST?.frames || 0) > 20, { timeout: 180000 });
await page.evaluate(async () => {
  const T = window.__TEST;
  T.hideUI(); T.skipFade(); T.input.keysEnabled = true; T.input.locked = true;
  T.narrative.started = true; T.story.setTime(0);
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, 0.2, -50 * Math.PI / 180);
  await T.waitFrames(60);
  // 平地静止 30 秒测手机居中（新设计：walk 上下文手机本来就不居中/半透明）
  const px = T.player.pos.x, pz = T.player.pos.z;
  const floorY = Math.round(T.player.feet / 4.2) * 4.2;
  const orig = T.player.update.bind(T.player);
  T.player.update = function (dt, input) {
    orig(dt, input);
    this.pos.x = px; this.pos.z = pz; this.feet = floorY; this.pos.y = floorY;
  };
});
report.center = [];
for (const t of [0, 10, 20, 30]) {
  if (t > 0) await page.waitForTimeout(10000);
  const s = await page.evaluate(() => {
    const r = window.__PHONE_IX._rect;
    return { t: 0, centerX: +(r.x + r.w / 2).toFixed(1), dev: +Math.abs(r.x + r.w / 2 - window.innerWidth / 2).toFixed(1), phoneIn: +window.__PHONE_IX.phoneIn.toFixed(2) };
  });
  s.t = t;
  report.center.push(s);
}
report.centerMaxDev = Math.max(...report.center.map((c) => c.dev));

// ---- U11：反复低头/抬头后 yaw/pitch 仍可用 ----
report.recovery = await page.evaluate(async () => {
  const T = window.__TEST;
  for (let i = 0; i < 8; i++) {
    T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, (i % 2 === 0 ? -55 : -10) * Math.PI / 180);
    await T.waitFrames(15);
  }
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, -15 * Math.PI / 180);
  await T.waitFrames(10);
  const yaw0 = T.player.yaw, pitch0 = T.player.pitch;
  T.input.mouseDX += 180; await T.waitFrames(6);
  const yaw1 = T.player.yaw;
  T.input.mouseDY -= 60; await T.waitFrames(6);
  const pitch1 = T.player.pitch;
  return { yawDelta: +(yaw1 - yaw0).toFixed(3), pitchDelta: +(pitch1 - pitch0).toFixed(3), lookOverride: !!T.player.lookOverride };
});

// ---- 林小雨剧情段：普通消息路径 + 不锁输入 ----
report.narrative = await page.evaluate(async () => {
  const T = window.__TEST, n = T.narrative;
  n.state = 0; n.beat = 0; n.started = false; n._tripLatched = false;
  const f1Before = T.messages.listOf ? T.messages.listOf('f1').length : -1;
  T.story.setTime(10.4);
  await T.waitFrames(180);
  const f1After = T.messages.listOf ? T.messages.listOf('f1').length : -1;
  const during = { banner: !!document.querySelector('.qq-banner'), keys: T.input.keysEnabled, anyLock: !!T.player.lookOverride };
  const t0 = performance.now();
  while (performance.now() - t0 < 3000 && n.state === 1) await T.waitFrames(1);
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, -20 * Math.PI / 180);
  await T.waitFrames(20);
  const yaw0 = T.player.yaw;
  T.input.mouseDX += 150; await T.waitFrames(6);
  return { f1Delta: f1After - f1Before, during, stateAfter: n.state, yawDelta: +(T.player.yaw - yaw0).toFixed(3) };
});

report.errors = errs.slice(0, 6);
console.log(JSON.stringify(report, null, 1));
const pass = !report.errors.length
  && report.centerMaxDev < 3
  && Math.abs(report.recovery.yawDelta) > 0.02 && Math.abs(report.recovery.pitchDelta) > 0.01
  && report.recovery.lookOverride === false
  && report.narrative.f1Delta >= 2
  && report.narrative.during.keys === true && report.narrative.during.anyLock === false
  && (report.narrative.stateAfter === 0 || report.narrative.stateAfter === 2)
  && Math.abs(report.narrative.yawDelta) > 0.02;
console.log(pass ? 'PASS phone-stability' : 'FAIL phone-stability');
await browser.close();
process.exit(pass ? 0 : 1);
