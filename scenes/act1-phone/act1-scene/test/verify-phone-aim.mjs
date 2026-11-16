// 取代 U26(阻力段)/U29(脱扣耦合)/U35(上下文阈值表)；
// 那些机制已在 U36 中删除，判据演化为"纯函数不变式"（camShareY 底线 + 单调性 + 无漂移）。
// 手机 2026-11-14 新报两个 bug 的验收：
//   Bug1 上半部分不能操作 → camShare 与光标位置解耦（光标顶到手机屏幕上沿才有"抬头权"）
//   Bug2 过一段时间手机举不起来 → lookOverride 泄漏看门狗 + 过场结束断言
//
// Bug1 判据：
//  1) 手机全升 + 光标在屏幕 y∈[15%,90%] 内移动 → pitch 变化 <1.5°
//  2) 光标推到顶部 10% → 0.7s 内抬到 -20° 以上
//  3) 抬头后往下推 → 0.7s 内回到 phoneIn>0.95（无死区）
//  4) 反复 20 次抬头/低头 → 20/20
// Bug2 判据：
//  5) 站着不动 120s（含 10/45/85 三次过场），0/20/50/90/115s 采样：lookOverride===null、-45° 时 phoneIn>0.95
//  6) 每次过场结束后 1s 内 lookOverride 必须为 null
//  7) window.__IX_LEAK 本次必须为 0
//
// 运行：pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act1-phone `
//        -Command "node test/verify-phone-aim.mjs"
import { launchTestBrowser } from './_browser.mjs';

const ROOT = 'E:/Integration/scenes/act1-phone/act1-scene';
const ENTRY = process.env.ACT1_ENTRY || 'index.html';
const browser = await launchTestBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
const warns = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => {
  if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 160));
  if (m.type() === 'warning') warns.push(m.text());
});
const report = {};

await page.goto('file:///' + ROOT + '/' + ENTRY + '?dpr=1', { waitUntil: 'load', timeout: 180000 });
await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 180000 });
await page.waitForFunction(() => (window.__TEST?.frames || 0) > 20, { timeout: 180000, polling: 500 });

await page.evaluate(async () => {
  const T = window.__TEST;
  T.hideUI(); T.skipFade(); T.input.keysEnabled = true; T.input.locked = true;
  T.narrative.started = true; T.story.setTime(0);
  window.__PHONE_IX._pullCool = performance.now() + 1e12;
  const origPU = T.player.update.bind(T.player);
  T.player.update = function (dt, input) { this.gazeImpulse = 0; this.gazeVel = 0; origPU(dt, input); };
  window.__flatPos = { x: T.player.pos.x, z: T.player.pos.z, feet: Math.round(T.player.feet / 4.2) * 4.2 };
  window.__pin = () => {
    const T2 = window.__TEST;
    if (window.__pinRelease) window.__pinRelease();
    const orig = T2.player.update.bind(T2.player);
    const p = window.__flatPos;
    T2.player.update = function (dt, input) { orig(dt, input); this.pos.x = p.x; this.pos.z = p.z; this.feet = p.feet; this.pos.y = p.feet; };
    window.__pinRelease = () => { T2.player.update = orig; window.__pinRelease = null; };
    T2.player.setPose(p.x, p.feet, p.z, 0.2, -20 * Math.PI / 180);
  };
  window.__pin();
  await T.waitFrames(10);
  T.player.pitch = T.player.targetPitch = -50 * Math.PI / 180;
  await T.waitFrames(10);
  const ix = window.__PHONE_IX;
  const r = ix._rect;
  ix._vc.x = r.x + r.w * 0.5; ix._vc.y = r.y + r.h * 0.5; ix._vcInit = true;
  await T.waitFrames(3);
});

// ---- Bug1-1：全升 + 光标在 y∈[15%,90%] 移动 → pitch 变化 <1.5° ----
report.c1 = await page.evaluate(async () => {
  const T = window.__TEST, ix = window.__PHONE_IX;
  T.player.pitch = T.player.targetPitch = -50 * Math.PI / 180;
  await T.waitFrames(8);
  const r = ix._rect;
  ix._vc.y = r.y + r.h * 0.9; await T.waitFrames(2);
  const p0 = T.player.pitch;
  const px = (0.75 * r.h) / Math.max(0.001, ix.cursorShareY);
  T.input.mouseDY -= px;
  await T.waitFrames(30);
  const cy = (ix.cursor.y - r.y) / r.h;
  return { dpDeg: +(Math.abs(T.player.pitch - p0) * 180 / Math.PI).toFixed(2),
    cursorCy: +cy.toFixed(2), camShareY: +ix.camShareY.toFixed(2), phoneIn: +ix.phoneIn.toFixed(2) };
});

// ---- Bug1-2：顶部 10% → 0.7s 内抬到 -20° ----
report.headUp = await page.evaluate(async () => {
  const T = window.__TEST, ix = window.__PHONE_IX;
  T.player.pitch = T.player.targetPitch = -50 * Math.PI / 180;
  await T.waitFrames(8);
  const r = ix._rect;
  ix._vc.x = r.x + r.w * 0.5; ix._vc.y = r.y + r.h * 0.03;
  ix._vcInit = true;
  await T.waitFrames(2);
  const t0 = performance.now();
  let ms = null;
  while (performance.now() - t0 < 1500) {
    T.input.mouseDY -= 40;
    await T.waitFrames(1);
    if (T.player.pitch > -20 * Math.PI / 180) { ms = Math.round(performance.now() - t0); break; }
  }
  return { ms, pitchDeg: +(T.player.pitch * 180 / Math.PI).toFixed(1),
    camShareY: +ix.camShareY.toFixed(2), cursorLift: +(ix.cursorLift || 0).toFixed(2) };
});

// ---- Bug1-3：下推 0.7s 回 phoneIn>0.95 ----
report.backDown = await page.evaluate(async () => {
  const T = window.__TEST, ix = window.__PHONE_IX;
  const r = ix._rect;
  ix._vc.y = r.y + r.h * 0.6; await T.waitFrames(3);
  const t0 = performance.now();
  let ms = null;
  while (performance.now() - t0 < 1500) {
    T.input.mouseDY += 40;
    await T.waitFrames(1);
    if (ix.phoneIn > 0.95) { ms = Math.round(performance.now() - t0); break; }
  }
  return { ms, phoneIn: +ix.phoneIn.toFixed(2), pitchDeg: +(T.player.pitch * 180 / Math.PI).toFixed(1) };
});

// ---- Bug1-4：20 次抬头/低头 ----
report.cycles = await page.evaluate(async () => {
  const T = window.__TEST, ix = window.__PHONE_IX;
  const rows = [];
  for (let i = 0; i < 20; i++) {
    T.player.pitch = T.player.targetPitch = -50 * Math.PI / 180;
    const r = ix._rect;
    ix._vc.y = r.y + r.h * 0.03; ix._vcInit = true;
    await T.waitFrames(4);
    const t0 = performance.now();
    let up = null;
    while (performance.now() - t0 < 1500) {
      T.input.mouseDY -= 40;
      await T.waitFrames(1);
      if (T.player.pitch > -20 * Math.PI / 180) { up = Math.round(performance.now() - t0); break; }
    }
    ix._vc.y = r.y + r.h * 0.6;
    const t1 = performance.now();
    let down = null;
    while (performance.now() - t1 < 1500) {
      T.input.mouseDY += 40;
      await T.waitFrames(1);
      if (ix.phoneIn > 0.95) { down = Math.round(performance.now() - t1); break; }
    }
    rows.push({ up, down });
  }
  const ok = rows.filter((x) => x.up !== null && x.up <= 700 && x.down !== null && x.down <= 700).length;
  return { ok, total: rows.length, allOK: ok === rows.length,
    worstUp: Math.max(...rows.map((x) => x.up ?? 9999)), worstDown: Math.max(...rows.map((x) => x.down ?? 9999)) };
});

// ---- Bug2：站着不动 120s（含 10/45/85 过场）----
report.leak = await page.evaluate(async () => {
  const T = window.__TEST;
  window.__IX_LEAK = 0;
  // 重放三段过场：重置剧情状态与 beat（否则前面的测试已经推进到 FINAL，10/45 不会再触发）
  const n = T.narrative;
  n.state = 0; n.beat = 0; n.started = false; n._tripLatched = false;
  n._outroStarted = false; n.tripReason = null;
  T.player.fallOffset = 0; T.player.lookOverride = null;
  T.story.setTime(0);
  T.input.keys.clear();
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, 0.2, -5 * Math.PI / 180);
  await T.waitFrames(10);
  const samples = [];
  const cutEnds = [];
  let prevState = T.narrative.state;
  const t0 = performance.now();
  const take = async (elapsed) => {
    const lookOverride = T.player.lookOverride;
    T.player.pitch = T.player.targetPitch = -45 * Math.PI / 180;
    await T.waitFrames(2);
    const phoneIn = window.__PHONE_IX.phoneIn;
    T.player.pitch = T.player.targetPitch = -5 * Math.PI / 180;
    await T.waitFrames(2);
    samples.push({ elapsed, lookOverrideIsNull: lookOverride === null || lookOverride === undefined,
      phoneIn: +phoneIn.toFixed(2), leak: window.__IX_LEAK || 0, state: T.narrative.state });
  };
  const marks = [0, 20, 50, 90, 115];
  let mi = 0;
  while (performance.now() - t0 < 120000) {
    await T.waitFrames(1);
    const el = (performance.now() - t0) / 1000;
    if (mi < marks.length && el >= marks[mi]) { await take(Math.round(el)); mi++; }
    if (prevState === 1 && T.narrative.state !== 1) {
      const endT = performance.now();
      let nullAt = null;
      while (performance.now() - endT < 1000) {
        await T.waitFrames(1);
        if (T.player.lookOverride === null || T.player.lookOverride === undefined) { nullAt = Math.round(performance.now() - endT); break; }
      }
      cutEnds.push({ beat: T.narrative.beat, nullAt, state: T.narrative.state });
    }
    prevState = T.narrative.state;
  }
  await take(120);
  return { samples, cutEnds, leak: window.__IX_LEAK || 0, elapsedSec: Math.round((performance.now() - t0) / 1000) };
});

// ---- 走廊"楼梯列"段：低头时 phoneIn 不应被 isOnStairs 误压到 0.45 ----
report.stairColumn = await page.evaluate(async () => {
  const T = window.__TEST, ix = window.__PHONE_IX;
  // 重置剧情/电量/输入（楼梯列 + 低电量会触发 trip，先排除这个干扰，单独看 stairsMix 抑制）
  const n = T.narrative;
  n.state = 0; n.beat = 0; n.started = false; n._tripLatched = false; n._outroStarted = false;
  T.story.setTime(0); T.input.keysEnabled = true; T.input.enabled = true;
  T.player.lookOverride = null; T.player.fallOffset = 0;
  await T.waitFrames(5);
  const recs = [];
  for (const r of T.world.chunks.values()) if (r.type === 'stair' || r.type === 'roof_stair') recs.push(r);
  const rec = recs[0];
  if (!rec) return { missing: true };
  if (window.__pinRelease) window.__pinRelease();
  const x = (rec.cx + 0.5) * 24, z = 12;
  const floorY = rec.f * 4.2;
  const orig = T.player.update.bind(T.player);
  T.player.update = function (dt, input) { orig(dt, input); this.pos.x = x; this.pos.z = z; this.feet = floorY; this.pos.y = floorY; };
  window.__pinRelease = () => { T.player.update = orig; window.__pinRelease = null; };
  T.player.setPose(x, floorY, z, 0.2, -20 * Math.PI / 180);
  await T.waitFrames(20);
  const onStairs = T.world.isOnStairs(x, z, floorY);
  for (let k = 0; k < 120; k++) {
    await T.waitFrames(1);
    T.player.pitch = T.player.targetPitch = -45 * Math.PI / 180;
    if (ix.stairsMix > 0.995) break;
  }
  return { cx: rec.cx, f: rec.f, x, z, feet: floorY, onStairs,
    phoneIn: +ix.phoneIn.toFixed(2), stairsMix: +ix.stairsMix.toFixed(2), camShareY: +ix.camShareY.toFixed(2) };
});

report.mode = await page.evaluate(() => ({ aimOld: window.__PHONE_IX.aimOld }));
report.errors = errs.slice(0, 8);
report.warns = warns.filter((w) => w.includes('leak') || w.includes('IX')).slice(0, 6);
console.log(JSON.stringify(report, null, 1));

const c1 = !report.errors.length && report.c1.dpDeg < 1.5;
const c2 = report.headUp.ms !== null && report.headUp.ms <= 700 && report.headUp.pitchDeg >= -20;
const c3 = report.backDown.ms !== null && report.backDown.ms <= 700 && report.backDown.phoneIn >= 0.95;
const c4 = report.cycles.allOK === true;
const s = report.leak.samples;
const c5 = s.length >= 5 && s.every((x) => x.lookOverrideIsNull === true && x.phoneIn > 0.95);
const c6 = report.leak.cutEnds.length === 3 && report.leak.cutEnds.every((c) => c.nullAt !== null);
const c7 = report.leak.leak === 0;
const c8 = report.stairColumn && report.stairColumn.missing !== true && report.stairColumn.phoneIn > 0.95;
console.log('CRITERIA 1) 全升+光标15~90% 移动 pitch<1.5° : ' + (c1 ? 'PASS' : 'FAIL'));
console.log('CRITERIA 2) 顶部10% 0.7s 内抬到 -20° : ' + (c2 ? 'PASS' : 'FAIL'));
console.log('CRITERIA 3) 下推 0.7s 回 phoneIn>0.95 : ' + (c3 ? 'PASS' : 'FAIL'));
console.log('CRITERIA 4) 20 次循环 : ' + (c4 ? 'PASS' : 'FAIL'));
console.log('CRITERIA 5) 120s 采样 lookOverride=null & phoneIn>0.95 : ' + (c5 ? 'PASS' : 'FAIL'));
console.log('CRITERIA 6) 每次过场结束 1s 内 lookOverride=null : ' + (c6 ? 'PASS' : 'FAIL'));
console.log('CRITERIA 7) __IX_LEAK = ' + report.leak.leak + '（必须 0）: ' + (c7 ? 'PASS' : 'FAIL'));
console.log('CRITERIA 8) 楼梯列走廊段低头 phoneIn>0.95: ' + (c8 ? 'PASS' : 'FAIL') + ' (stairColumn=' + JSON.stringify(report.stairColumn) + ')');
const pass = c1 && c2 && c3 && c4 && c5 && c6 && c7 && c8;
console.log(pass ? 'PASS phone-aim' : 'FAIL phone-aim');
await browser.close();
process.exit(pass ? 0 : 1);
