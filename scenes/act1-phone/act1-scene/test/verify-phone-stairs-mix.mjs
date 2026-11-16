// 楼梯"放松"改为**阈值窗口下移** + stairsMix 离梯硬归零（用户 2026-11-16）
// 判据：
//  1) 平地站立：stairsMix=0、低头 -38° → phoneIn ≥0.99
//  2) 走入楼梯井：0.5s 内 stairsMix→1
//  3) 楼梯内低头 -50°：phoneIn ≤0.10（允许更大角度低头看台阶）
//  4) 楼梯内低头 -60°：phoneIn ≤0.45
//  5) 离开楼梯回走廊：0.5s 内 stairsMix=0；低头 -38° → phoneIn ≥0.99（Bug2）
//  6) 反复 10 次"进楼梯→出来→平地低头"：每次 phoneIn ≥0.99
//  7) 楼梯内任意俯仰：camShareY ≥0.70（永不硬控）
//
// 运行：pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act1-phone `
//        -Command "node test/verify-phone-stairs-mix.mjs"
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
await page.waitForFunction(() => (window.__TEST?.frames || 0) > 20, { timeout: 180000, polling: 500 });

await page.evaluate(async () => {
  const T = window.__TEST;
  T.hideUI(); T.skipFade(); T.input.keysEnabled = true; T.input.locked = true;
  T.narrative.started = true; T.story.setTime(0);
  window.__PHONE_IX._pullCool = performance.now() + 1e12;
  const origPU = T.player.update.bind(T.player);
  T.player.update = function (dt, input) { this.gazeImpulse = 0; this.gazeVel = 0; origPU(dt, input); };
  window.__flatPos = { x: T.player.pos.x, z: T.player.pos.z, feet: Math.round(T.player.feet / 4.2) * 4.2 };
  // 找真实楼梯井 bbox 中心
  const recs = [];
  for (const r of T.world.chunks.values()) if ((r.type === 'stair' || r.type === 'roof_stair') && r.stairBox) recs.push(r);
  recs.sort((a, b) => (a.f - b.f) || (a.cx - b.cx));
  const rec = recs.find((r) => r.f >= 2) || recs[0];
  window.__stairPos = rec ? {
    x: (rec.stairBox.minX + rec.stairBox.maxX) / 2,
    z: (rec.stairBox.minZ + rec.stairBox.maxZ) / 2,
    feet: (rec.stairBox.minY + rec.stairBox.maxY) / 2,
    bbox: rec.stairBox, cx: rec.cx, f: rec.f,
  } : null;
  window.__target = { ...window.__flatPos };
  if (!window.__pinInstalled) {
    window.__pinInstalled = true;
    const orig = T.player.update.bind(T.player);
    T.player.update = function (dt, input) {
      orig(dt, input);
      this.pos.x = window.__target.x; this.pos.z = window.__target.z;
      this.feet = window.__target.feet; this.pos.y = window.__target.feet;
    };
  }
  window.__goFlat = () => { window.__target = { ...window.__flatPos }; };
  window.__goStairs = () => { window.__target = { x: window.__stairPos.x, z: window.__stairPos.z, feet: window.__stairPos.feet }; };
  window.__setPitch = async (deg) => {
    for (let k = 0; k < 3; k++) { await T.waitFrames(1); T.player.pitch = T.player.targetPitch = deg * Math.PI / 180; }
  };
  window.__goFlat();
  await T.waitFrames(20);
});

// 1) 平地站立
report.c1 = await page.evaluate(async () => {
  const T = window.__TEST, ix = window.__PHONE_IX;
  window.__goFlat();
  await T.waitFrames(30);
  await window.__setPitch(-38);
  await T.waitFrames(6);
  return { stairsMix: +ix.stairsMix.toFixed(3), onStairs: T.world.isOnStairs(T.player.pos.x, T.player.pos.z, T.player.feet),
    phoneIn: +ix.phoneIn.toFixed(3) };
});

// 2) 进楼梯：0.5s 内 stairsMix→1
report.c2 = await page.evaluate(async () => {
  const T = window.__TEST, ix = window.__PHONE_IX;
  window.__goStairs();
  const t0 = performance.now();
  let ms = null;
  while (performance.now() - t0 < 1200) {
    await T.waitFrames(1);
    if (ix.stairsMix >= 0.99) { ms = Math.round(performance.now() - t0); break; }
  }
  return { ms, stairsMix: +ix.stairsMix.toFixed(3), onStairs: T.world.isOnStairs(T.player.pos.x, T.player.pos.z, T.player.feet) };
});

// 3) 楼梯 -50°：phoneIn ≤0.10
report.c3 = await page.evaluate(async () => {
  const T = window.__TEST, ix = window.__PHONE_IX;
  window.__goStairs();
  await T.waitFrames(20);
  await window.__setPitch(-50);
  await T.waitFrames(6);
  return { phoneIn: +ix.phoneIn.toFixed(3), pitchDeg: +(T.player.pitch * 180 / Math.PI).toFixed(1),
    pNoneDeg: +(ix.pNone * 180 / Math.PI).toFixed(1), pFullDeg: +(ix.pFull * 180 / Math.PI).toFixed(1) };
});

// 4) 楼梯 -60°：phoneIn ≤0.45；7) 楼梯任意俯仰 camShareY ≥0.70
report.c4 = await page.evaluate(async () => {
  const T = window.__TEST, ix = window.__PHONE_IX;
  window.__goStairs();
  await T.waitFrames(20);
  const rows = [];
  for (const d of [-10, -30, -50, -55, -60, -70, -89]) {
    await window.__setPitch(d);
    await T.waitFrames(4);
    rows.push({ deg: d, phoneIn: +ix.phoneIn.toFixed(3), camShareY: +ix.camShareY.toFixed(3) });
  }
  return rows;
});

// 5) 离开楼梯：0.5s 内 stairsMix=0，然后 -38° phoneIn≥0.99
report.c5 = await page.evaluate(async () => {
  const T = window.__TEST, ix = window.__PHONE_IX;
  window.__goFlat();
  const t0 = performance.now();
  let ms = null;
  while (performance.now() - t0 < 1200) {
    await T.waitFrames(1);
    if (ix.stairsMix === 0) { ms = Math.round(performance.now() - t0); break; }
  }
  await window.__setPitch(-38);
  await T.waitFrames(6);
  return { ms, stairsMix: +ix.stairsMix.toFixed(3), phoneIn: +ix.phoneIn.toFixed(3),
    onStairs: T.world.isOnStairs(T.player.pos.x, T.player.pos.z, T.player.feet) };
});

// 6) 10 次循环
report.c6 = await page.evaluate(async () => {
  const T = window.__TEST, ix = window.__PHONE_IX;
  const rows = [];
  for (let i = 0; i < 10; i++) {
    window.__goStairs();
    let inMs = null;
    const t0 = performance.now();
    while (performance.now() - t0 < 1200) { await T.waitFrames(1); if (ix.stairsMix >= 0.9) { inMs = Math.round(performance.now() - t0); break; } }
    window.__goFlat();
    const t1 = performance.now();
    let outMs = null;
    while (performance.now() - t1 < 1200) { await T.waitFrames(1); if (ix.stairsMix === 0) { outMs = Math.round(performance.now() - t1); break; } }
    await window.__setPitch(-38);
    await T.waitFrames(4);
    rows.push({ inMs, outMs, phoneIn: +ix.phoneIn.toFixed(3) });
  }
  const ok = rows.filter((r) => r.inMs !== null && r.outMs !== null && r.outMs <= 500 && r.phoneIn >= 0.99).length;
  return { ok, total: rows.length, allOK: ok === rows.length, sample: rows[0], worstOut: Math.max(...rows.map((r) => r.outMs ?? 9999)) };
});

// 楼梯 -55° 截图（手机应几乎没出现，能看到台阶）
report.stairPos = await page.evaluate(async () => {
  const T = window.__TEST;
  window.__goStairs();
  await T.waitFrames(40);
  await window.__setPitch(-55);
  // 朝向：沿走廊（z 轴）看，尽量看到梯段
  T.player.yaw = Math.PI;
  await T.waitFrames(8);
  return { ...window.__stairPos, phoneIn: +window.__PHONE_IX.phoneIn.toFixed(3),
    camShareY: +window.__PHONE_IX.camShareY.toFixed(3),
    onStairs: T.world.isOnStairs(T.player.pos.x, T.player.pos.z, T.player.feet) };
});
await page.screenshot({ path: ROOT + '/screenshots/stairs-mix-55.png' });

report.errors = errs.slice(0, 6);
console.log(JSON.stringify({ c1: report.c1, c2: report.c2, c3: report.c3, c4: report.c4, c5: report.c5, c6: report.c6,
  stairPos: report.stairPos, errors: report.errors }, null, 1));
const c1 = !report.errors.length && report.c1.stairsMix === 0 && report.c1.onStairs === false && report.c1.phoneIn >= 0.99;
const c2 = report.c2.ms !== null && report.c2.ms <= 500 && report.c2.stairsMix >= 0.99 && report.c2.onStairs === true;
const c3 = report.c3.phoneIn <= 0.10;
const c4 = report.c4.find((r) => r.deg === -60).phoneIn <= 0.45;
const c7 = report.c4.every((r) => r.camShareY >= 0.70);
const row70 = report.c4.find((r) => r.deg === -70);
// 第 8 条（Lead 2026-11-16 追加）：楼梯深低头 -70° → phoneIn ≤0.85 且 camShareY ≥0.70（"能不能用手机"）
// 设计意图：-50°/-60° 是"看路/看台阶"（phoneIn 0.013/0.352），-70° 才"深低头用手机"（0.825）；
// 不要为了压小 -70° 的 phoneIn 把阈值再往下推，否则楼梯上会根本用不了手机。
const c8 = !!row70 && row70.phoneIn <= 0.85 && row70.camShareY >= 0.70;
const c5 = report.c5.ms !== null && report.c5.ms <= 500 && report.c5.stairsMix === 0 && report.c5.phoneIn >= 0.99;
const c6 = report.c6.allOK === true;
console.log('CRITERIA 1) 平地 stairsMix=0 / -38° phoneIn>=0.99 : ' + (c1 ? 'PASS' : 'FAIL') + ' ' + JSON.stringify(report.c1));
console.log('CRITERIA 2) 进楼梯 0.5s 内 mix→1 : ' + (c2 ? 'PASS' : 'FAIL') + ' ' + JSON.stringify(report.c2));
console.log('CRITERIA 3) 楼梯 -50° phoneIn<=0.10 : ' + (c3 ? 'PASS' : 'FAIL') + ' ' + JSON.stringify(report.c3));
console.log('CRITERIA 4) 楼梯 -60° phoneIn<=0.45 : ' + (c4 ? 'PASS' : 'FAIL'));
console.log('CRITERIA 5) 离开 0.5s mix=0 / -38° phoneIn>=0.99 : ' + (c5 ? 'PASS' : 'FAIL') + ' ' + JSON.stringify(report.c5));
console.log('CRITERIA 6) 10 次循环 : ' + (c6 ? 'PASS' : 'FAIL') + ' ' + JSON.stringify(report.c6));
console.log('CRITERIA 7) 楼梯 camShareY>=0.70 : ' + (c7 ? 'PASS' : 'FAIL'));
console.log('CRITERIA 8) 楼梯 -70° phoneIn<=0.85 & camShareY>=0.70 : ' + (c8 ? 'PASS' : 'FAIL') + ' ' + JSON.stringify(row70));
const pass = c1 && c2 && c3 && c4 && c5 && c6 && c7;
console.log(pass ? 'PASS phone-stairs-mix' : 'FAIL phone-stairs-mix');
await browser.close();
process.exit(pass ? 0 : 1);
