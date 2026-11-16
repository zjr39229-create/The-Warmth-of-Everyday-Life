// 玩手机模式：视角接管 + 鼠标交给 UI + 退出回正的两种分支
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

const r = await page.evaluate(async () => {
  const T = window.__TEST;
  T.hideUI(); T.skipFade();
  const wait = (n) => T.waitFrames(n);
  const setP = (yaw, pitch) => T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, yaw, pitch);

  // A：进入前 -0.40（比手机姿态高）→ 应该低下去，退出再抬回来
  setP(0.9, -0.4);
  await wait(10);
  T.phone.toggleUse();
  await wait(45);
  const A = {
    pitch: +T.player.pitch.toFixed(3),
    yaw: +T.player.yaw.toFixed(3),
    peUI: getComputedStyle(document.querySelector('.so-ui')).pointerEvents,
    peCanvas: getComputedStyle(document.querySelector('#view')).pointerEvents,
  };
  T.phone.toggleUse();
  await wait(60);
  const A2 = { pitch: +T.player.pitch.toFixed(3), override: !!T.player.lookOverride };

  // B：进入前 -0.70（比手机姿态更低）→ 进入不抬头，退出也不动
  setP(0.9, -0.7);
  await wait(10);
  T.phone.toggleUse();
  await wait(45);
  const B = { pitch: +T.player.pitch.toFixed(3) };
  T.phone.toggleUse();
  await wait(40);
  const B2 = { pitch: +T.player.pitch.toFixed(3), override: !!T.player.lookOverride };
  return { A, A2, B, B2 };
});

const q = Math.PI / 2;
console.log('A 进入(-0.40) →', JSON.stringify(r.A));
console.log('  pitch 压到 -0.52?', Math.abs(r.A.pitch + 0.5236) < 0.04 ? 'PASS' : 'FAIL');
console.log('  yaw 回正 90°?', Math.abs(r.A.yaw / q - Math.round(r.A.yaw / q)) < 0.02 ? 'PASS' : 'FAIL');
console.log('  UI 可点 / canvas 不吃点击?', r.A.peUI === 'auto' && r.A.peCanvas === 'none' ? 'PASS' : 'FAIL');
console.log('A 退出 →', JSON.stringify(r.A2), Math.abs(r.A2.pitch + 0.4) < 0.05 ? 'PASS 抬回进入前' : 'FAIL');
console.log('B 进入(-0.70) →', JSON.stringify(r.B), r.B.pitch < -0.65 ? 'PASS 没有抬头' : 'FAIL');
console.log('B 退出 →', JSON.stringify(r.B2), Math.abs(r.B2.pitch + 0.7) < 0.05 && !r.B2.override ? 'PASS 保持不动' : 'FAIL');

await page.evaluate(async () => {
  const T = window.__TEST;
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, 0.9, -0.4);
  await T.waitFrames(6);
  T.phone.toggleUse();
  await T.waitFrames(40);
  window.__QQ.notify();
  await T.waitFrames(2);
});
await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-use-mode.png') });
await browser.close();
console.log('saved shot-use-mode.png');
