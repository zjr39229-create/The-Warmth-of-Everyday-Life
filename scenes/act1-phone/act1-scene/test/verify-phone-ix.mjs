// 手机基础交互（纯函数模型 version）：U13 自由抬头 / 手机姿态 / 光标与点击基础
// 注意：完整的看手机曲线判定在 test/verify-phone-aim.mjs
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
  window.__PHONE_IX._pullCool = performance.now() + 1e12;
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, 0.2, -20 * Math.PI / 180);
  await T.waitFrames(30);
});

// 1) -5° 自由转头（不被手机吞）
report.freeLook = await page.evaluate(async () => {
  const T = window.__TEST, ix = window.__PHONE_IX;
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, 0.2, -5 * Math.PI / 180);
  await T.waitFrames(20);
  const yaw0 = T.player.yaw;
  T.input.mouseDX += 200;
  await T.waitFrames(6);
  return { yawDelta: +(T.player.yaw - yaw0).toFixed(3), camShareY: +ix.camShareY.toFixed(2), phoneIn: +ix.phoneIn.toFixed(2) };
});

// 2) U13：抬头可超过 84°（无软锁）
report.lookUp = await page.evaluate(async () => {
  const T = window.__TEST;
  T.input.mouseDY -= 4000;
  await T.waitFrames(20);
  return { pitchDeg: +(T.player.pitch * 180 / Math.PI).toFixed(1) };
});

// 3) 手机姿态随 pitch 连续（-50 → -8）
report.pose = await page.evaluate(async () => {
  const T = window.__TEST, ix = window.__PHONE_IX;
  const rows = [];
  for (const d of [-50, -38, -20, -8]) {
    T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, 0.2, d * Math.PI / 180);
    for (let k = 0; k < 120; k++) {
      await T.waitFrames(1); T.player.pitch = T.player.targetPitch = d * Math.PI / 180;
      if (Math.abs(T.phone._use - ix.phoneIn) < 0.01) break;
    }
    const b = T.phone.screenBounds();
    rows.push({ deg: d, phoneIn: +ix.phoneIn.toFixed(2), use: +T.phone._use.toFixed(2),
      opacity: +ix.phoneOpacity.toFixed(2), camShareY: +ix.camShareY.toFixed(2),
      heightPct: b ? +b.heightPct.toFixed(1) : null });
  }
  return { rows };
});

// 4) 深低头时手机 UI 可点（phoneIn≈1）
report.click = await page.evaluate(async () => {
  const T = window.__TEST, ix = window.__PHONE_IX;
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, 0.2, -50 * Math.PI / 180);
  await T.waitFrames(20);
  window.__QQ.close(); await T.waitFrames(8);
  const el = document.querySelector('.qq-item');
  if (!el) return { missing: true };
  const r = el.getBoundingClientRect();
  window.__fired = 0;
  el.addEventListener('click', () => { window.__fired++; }, true);
  ix._vc.x = r.x + r.width / 2; ix._vc.y = r.y + r.height / 2; ix._vcInit = true;
  await T.waitFrames(3);
  const send = (type) => window.dispatchEvent(new MouseEvent(type, {
    bubbles: true, cancelable: true, button: 0, buttons: type === 'mousedown' ? 1 : 0,
    clientX: ix.cursor.x, clientY: ix.cursor.y,
  }));
  send('mousedown'); await T.waitFrames(2); send('mouseup'); await T.waitFrames(5);
  return { fired: window.__fired, chat: !!document.querySelector('.qq-chat') };
});

report.errors = errs.slice(0, 6);
console.log(JSON.stringify(report, null, 1));
const pass = !report.errors.length
  && Math.abs(report.freeLook.yawDelta) > 0.02 && report.freeLook.camShareY >= 0.95
  && report.lookUp.pitchDeg > 84.5
  && report.pose.rows.every((r, i) => i === 0 || r.use <= report.pose.rows[i - 1].use + 0.02)
  && report.pose.rows[3].heightPct < 40
  && (report.click.fired >= 1 || report.click.chat === true);
console.log(pass ? 'PASS phone-ix' : 'FAIL phone-ix');
await browser.close();
process.exit(pass ? 0 : 1);
