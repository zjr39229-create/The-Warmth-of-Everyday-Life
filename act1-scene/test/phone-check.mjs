// S2 手感自检 + 两张交付图：
//   1) 平视手持（HOLD）
//   2) 低头玩手机（USE）：手机居中放大、停止晃动、走路变慢
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = [];
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') logs.push(`[error] ${m.text()}`); });

const url = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?debug=1&dpr=1';
await page.goto(url, { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => !!window.__TEST?.phone, { timeout: 30000 });

const r = await page.evaluate(async () => {
  const T = window.__TEST;
  const wait = (n) => T.waitFrames(n);
  for (let i = 0; i < 60 && !T.phone.ready; i++) await wait(2);
  T.phone.setRaise(1);

  // 平视
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, 0.02);
  await wait(15);
  const hold = {
    use: +T.phone._use.toFixed(2),
    spd: +(T.player.speedScale ?? 1).toFixed(2),
    limit: +(T.player.pitchLimit?.max ?? 9).toFixed(2),
    cov: +(T.phone.screenCoverage() * 100).toFixed(0),
    dof: +T.post.dof.strength.toFixed(4),
    coc: +T.post.dof.maxCoc.toFixed(4),
  };

  // 平视时按 E：不应该能进（阈值 -0.4）
  T.phone.toggleUse();
  const enterAtLevel = T.phone._using;
  if (T.phone._using) T.phone.toggleUse();

  // 低头（-0.6 rad ≈ -34°）：只是"可进入"，不应该自动进
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, -0.6);
  await wait(40);
  const downIdle = {
    canUse: T.phone._canUse,
    using: T.phone._using,
    use: +T.phone._use.toFixed(2),
    spd: +(T.player.speedScale ?? 1).toFixed(2),
  };

  // 按 E 进入
  T.phone.toggleUse();
  await wait(35);
  const used = {
    using: T.phone._using,
    use: +T.phone._use.toFixed(2),
    spd: +(T.player.speedScale ?? 1).toFixed(2),
    cov: +(T.phone.screenCoverage() * 100).toFixed(0),
    dof: +T.post.dof.strength.toFixed(4),
    coc: +T.post.dof.maxCoc.toFixed(4),
  };

  // 抬头后仍然保持（不自动退出），再按 E 退出
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, 0.02);
  await wait(15);
  const afterLookUp = { using: T.phone._using };
  T.phone.toggleUse();
  await wait(35);
  const exited = { using: T.phone._using, use: +T.phone._use.toFixed(2), spd: +(T.player.speedScale ?? 1).toFixed(2) };

  // 回归：玩手机状态下按 Q，必须退出玩手机并把手机放下
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, -0.6);
  await wait(5);
  T.phone.toggleUse();
  await wait(20);
  const beforeQ = { using: T.phone._using, raise: +T.phone.raise.toFixed(2) };
  T.phone.toggle(); // Q
  await wait(35);
  const afterQ = { using: T.phone._using, raise: +T.phone.raise.toFixed(2), dof: +T.post.dof.strength.toFixed(4) };

  // 抬头测试：阻力门槛现在是 -0.05
  // 抬头测试前先把手机举回来（刚按 Q 放下了，放下时是没有俯仰限制的）
  T.phone.setRaise(1);
  await wait(20);
  T.player.targetPitch = 2.0;
  await wait(10);
  const up = +T.player.pitch.toFixed(3);

  return { hold, enterAtLevel, downIdle, used, afterLookUp, exited, beforeQ, afterQ, up };
});

console.log('平视        :', JSON.stringify(r.hold));
console.log('玩手机      :', JSON.stringify(r.used));
console.log('景深差      : 手持 ' + r.hold.dof + ' / 玩手机 ' + r.used.dof, r.used.dof > r.hold.dof + 0.005 ? 'PASS 玩手机更糊' : 'FAIL 没拉开');
console.log('玩手机按Q前 :', JSON.stringify(r.beforeQ));
console.log('玩手机按Q后 :', JSON.stringify(r.afterQ), r.afterQ.using === false && r.afterQ.raise < 0.3 ? 'PASS 已放下' : 'FAIL 没放下');
console.log('平视按E     :', r.enterAtLevel ? 'FAIL 平视也能进' : 'PASS 平视进不去');
console.log('低头未按E   :', JSON.stringify(r.downIdle), r.downIdle.using === false ? 'PASS 不自动进入' : 'FAIL 自动进入了');
console.log('按E进入     :', JSON.stringify(r.used), r.used.use > 0.85 ? 'PASS' : 'FAIL');
console.log('抬头仍保持  :', JSON.stringify(r.afterLookUp), r.afterLookUp.using ? 'PASS 不自动退出' : 'FAIL');
console.log('再按E退出   :', JSON.stringify(r.exited), r.exited.use < 0.15 ? 'PASS' : 'FAIL');
console.log('抬头阻力    : 推到 2.0 →', r.up, r.up < 0.95 ? 'PASS 被压住' : 'FAIL 没压住');

// 交付图
await page.setViewportSize({ width: 1280, height: 720 });
await page.evaluate(async () => { window.__TEST.hideUI(); window.__TEST.skipFade(); });

await page.evaluate(async () => {
  const T = window.__TEST;
  T.phone.setRaise(1);
  if (T.phone._using) T.phone.toggleUse();   // 交付图 1：手持
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, 0.02);
  await T.waitFrames(25);
});
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-s2-hold.png') });

await page.evaluate(async () => {
  const T = window.__TEST;
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, -0.62);
  await T.waitFrames(3);
  T.phone.toggleUse();          // 低头后按 E 才进入
  await T.waitFrames(25);
});
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-s2-use.png') });

if (logs.length) { console.log('--- errors ---'); logs.slice(0, 8).forEach((l) => console.log(l)); }
await browser.close();
console.log('saved shot-s2-hold.png / shot-s2-use.png');
