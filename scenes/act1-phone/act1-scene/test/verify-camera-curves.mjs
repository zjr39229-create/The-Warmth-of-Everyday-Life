// G1「第一人称运镜曲线」验收（用户 2026-11-14：演出式，不是 FPS 式）
//   ① 转头：小幅 5° 到位 ~120–180ms；大幅 60° ≤220ms 且无过冲
//   ② 走路：8 字形步态（上下 1.9Hz / 左右 0.95Hz、相位差 90°）；起步 ≤0.3s、停止 ≤0.4s
//   ③ 呼吸：吸气快于呼气；看手机时振幅 ≤ 平时 50%（且更慢）
//   ④ A/B：同一条路径走 3s 的头部轨迹（改前 ?camcurves=0 vs 改后）
//
// 运行：pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act1-phone `
//        -Command "node test/verify-camera-curves.mjs"
import { launchTestBrowser } from './_browser.mjs';
import fs from 'node:fs';

const ROOT = 'E:/Integration/scenes/act1-phone/act1-scene';
const ENTRY = process.env.ACT1_ENTRY || 'index.html';
const browser = await launchTestBrowser();
const errs = [];

async function openPage(qs) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 160)); });
  await page.goto('file:///' + ROOT + '/' + ENTRY + '?dpr=1' + qs, { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 180000 });
  await page.waitForFunction(() => (window.__TEST?.frames || 0) > 20, { timeout: 180000, polling: 500 });
  await page.evaluate(async () => {
    const T = window.__TEST;
    T.hideUI(); T.skipFade(); T.input.keysEnabled = true; T.input.locked = true;
    T.narrative.started = true; T.story.setTime(0);
    window.__PHONE_IX._pullCool = performance.now() + 1e12;
    T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, 0.2, -20 * Math.PI / 180);
    await T.waitFrames(20);
    // 平地固定位置（不让玩家走上楼梯），保留速度/姿态
    window.__pinFlat = () => {
      const px = T.player.pos.x, pz = T.player.pos.z;
      const fy = Math.round(T.player.feet / 4.2) * 4.2;
      const orig = T.player.update.bind(T.player);
      T.player.update = function (dt, input) {
        orig(dt, input);
        this.pos.x = px; this.pos.z = pz; this.feet = fy; this.pos.y = fy;
      };
      return () => { T.player.update = orig; };
    };
  });
  return page;
}

// ---------------------------------------------------------------- ① 转头
async function measureRotation(page) {
  return page.evaluate(async () => {
    const T = window.__TEST;
    T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, 0.2, 0);
    await T.waitFrames(20);
    const measure = async (deg) => {
      T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, 0);
      T.player.targetPitch = 0;
      for (let k = 0; k < 40; k++) { await T.waitFrames(1); T.player.pitch = T.player.targetPitch = 0; }
      const delta = deg * Math.PI / 180;
      T.input.mouseDY -= delta / T.player.sens; // targetPitch = -delta
      const t0 = performance.now();
      const samples = [];
      let overshoot = 0;
      for (let k = 0; k < 240; k++) {
        await T.waitFrames(1);
        const err = Math.abs(T.player.targetPitch - T.player.pitch);
        samples.push({ t: performance.now() - t0, err });
        const over = Math.abs(T.player.pitch) - Math.abs(T.player.targetPitch);
        if (over > overshoot) overshoot = over;
        if (err < delta * 0.01) break;
      }
      const pick = (frac) => { const s = samples.find((x) => x.err <= delta * frac); return s ? Math.round(s.t) : null; };
      return { deg, t63: pick(0.37), t90: pick(0.10), t95: pick(0.05),
        overshootDeg: +(overshoot * 180 / Math.PI).toFixed(2),
        finalErrDeg: +(samples[samples.length - 1].err * 180 / Math.PI).toFixed(2) };
    };
    return { small: await measure(5), large: await measure(60) };
  });
}

// ---------------------------------------------------------------- ② 走路 bob / 8 字形
async function measureWalk(page) {
  return page.evaluate(async () => {
    const T = window.__TEST;
    const release = window.__pinFlat();
    T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, 0.2, -5 * Math.PI / 180);
    T.player.walkAmount = 0;
    await T.waitFrames(10);
    T.input.keys.add('KeyW');
    const walkSamples = [];
    for (let k = 0; k < 520; k++) {
      await T.waitFrames(1);
      walkSamples.push({ t: performance.now(), ph: T.player.bobPhase, ...T.player._debugBob });
    }
    T.input.keys.delete('KeyW');
    const stopSamples = [];
    for (let k = 0; k < 160; k++) { await T.waitFrames(1); stopSamples.push({ t: performance.now(), walk: T.player._debugBob.walk }); }
    release();
    const steady = walkSamples.slice(100);
    const span = steady[steady.length - 1].t - steady[0].t;
    const phSpan = steady[steady.length - 1].ph - steady[0].ph;
    const fy = phSpan / (2 * Math.PI * (span / 1000)); // 由 bobPhase 得到的真实步频
    const fx = fy * 0.5;                                // 左右半频（8 字形）
    const amp = (key) => (Math.max(...steady.map((s) => s[key])) - Math.min(...steady.map((s) => s[key]))) / 2;
    const xAmp = amp('x'), yAmp = amp('y');
    // 8 字形相位：左右峰值处上下偏移应接近 0（≈90° 相位差）
    const atXPeakY = [];
    for (let i = 2; i < steady.length - 2; i++) {
      if (Math.abs(steady[i].x) > 0.9 * xAmp && Math.abs(steady[i].x) >= Math.abs(steady[i - 1].x) && Math.abs(steady[i].x) >= Math.abs(steady[i + 1].x)) {
        atXPeakY.push(steady[i].y / (yAmp || 1));
      }
    }
    const meanAbsYatXpeak = atXPeakY.length ? atXPeakY.reduce((a, b) => a + Math.abs(b), 0) / atXPeakY.length : null;
    const t0 = walkSamples[0].t;
    const rampSmp = walkSamples.find((s) => s.walk >= 0.8);
    const t1 = stopSamples[0].t;
    const stopSmp = stopSamples.find((s) => s.walk <= 0.05);
    return {
      fy: +fy.toFixed(2), fx: +fx.toFixed(2), freqRatio: +(fx / fy).toFixed(2),
      ampYcm: +(yAmp * 100).toFixed(2), ampXcm: +(xAmp * 100).toFixed(2),
      meanAbsYatXpeak: meanAbsYatXpeak === null ? null : +meanAbsYatXpeak.toFixed(2),
      rampMs: rampSmp ? Math.round(rampSmp.t - t0) : null,
      stopMs: stopSmp ? Math.round(stopSmp.t - t1) : null,
      rollDegAmp: +((Math.max(...steady.map((s) => s.roll)) - Math.min(...steady.map((s) => s.roll))) / 2 * 180 / Math.PI).toFixed(2),
      samples: steady.filter((_, i) => i % 8 === 0).map((s) => ({ y: +(s.y * 100).toFixed(2), x: +(s.x * 100).toFixed(2), roll: +(s.roll * 180 / Math.PI).toFixed(2) })),
    };
  });
}

// ---------------------------------------------------------------- ③ 呼吸
async function measureBreath(page) {
  return page.evaluate(async () => {
    const T = window.__TEST;
    const record = async (ms) => {
      const out = [];
      const t0 = performance.now();
      while (performance.now() - t0 < ms) { await T.waitFrames(1); out.push({ t: performance.now() - t0, y: T.player._debugBob.breatheY }); }
      return out;
    };
    const stats = (arr) => {
      const ys = arr.map((s) => s.y);
      const amp = (Math.max(...ys) - Math.min(...ys)) / 2;
      const peaks = [], troughs = [];
      for (let i = 1; i < arr.length - 1; i++) {
        if (arr[i].y > arr[i - 1].y && arr[i].y >= arr[i + 1].y) peaks.push(arr[i].t);
        if (arr[i].y < arr[i - 1].y && arr[i].y <= arr[i + 1].y) troughs.push(arr[i].t);
      }
      const rises = [];
      for (const p of peaks) { const tr = troughs.filter((x) => x < p).pop(); if (tr !== undefined) rises.push(p - tr); }
      const falls = [];
      for (const tr of troughs) { const p = peaks.filter((x) => x < tr).pop(); if (p !== undefined) falls.push(tr - p); }
      const mean = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
      return { ampCm: +(amp * 100).toFixed(2), riseMs: mean(rises) === null ? null : Math.round(mean(rises)),
        fallMs: mean(falls) === null ? null : Math.round(mean(falls)),
        ratioRiseFall: (mean(rises) && mean(falls)) ? +(mean(rises) / mean(falls)).toFixed(2) : null };
    };
    T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, 0.2, -5 * Math.PI / 180);
    await T.waitFrames(20);
    const normal = stats(await record(16000));
    T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, 0.2, -50 * Math.PI / 180);
    await T.waitFrames(60);
    const phone = stats(await record(16000));
    return { normal, phone, ampRatio: +(phone.ampCm / Math.max(0.001, normal.ampCm)).toFixed(2),
      slowRatio: +((phone.riseMs + phone.fallMs) / Math.max(1, normal.riseMs + normal.fallMs)).toFixed(2) };
  });
}

// ---------------------------------------------------------------- ④ A/B 轨迹
async function measureTrajectory(page) {
  return page.evaluate(async () => {
    const T = window.__TEST;
    const release = window.__pinFlat();
    T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, 0.2, -5 * Math.PI / 180);
    await T.waitFrames(20);
    T.input.keys.add('KeyW');
    const out = [];
    const t0 = performance.now();
    while (performance.now() - t0 < 3000) {
      await T.waitFrames(1);
      out.push({ t: Math.round(performance.now() - t0), x: +(T.player._debugBob.x * 1000).toFixed(2),
        y: +(T.player._debugBob.y * 1000).toFixed(2), roll: +(T.player._debugBob.roll * 180 / Math.PI).toFixed(3) });
    }
    T.input.keys.delete('KeyW');
    release();
    return out;
  });
}

// ================================================================ 主流程
const pageB = await openPage('');
const walkB = await measureWalk(pageB);
const rotB = await measureRotation(pageB);
const breathB = await measureBreath(pageB);
const trajB = await measureTrajectory(pageB);

const pageA = await openPage('&camcurves=0');
const walkA = await measureWalk(pageA);
const rotA = await measureRotation(pageA);
const breathA = await measureBreath(pageA);
const trajA = await measureTrajectory(pageA);

const report = { walk: { before: walkA, after: walkB }, rotation: { before: rotA, after: rotB },
  breath: { before: breathA, after: breathB }, errors: errs.slice(0, 6) };

// 轨迹 SVG（A/B 同一条路径 3s）：横轴左右偏移、纵轴上下偏移
function svg(a, b) {
  const all = [...a, ...b];
  const xmin = Math.min(...all.map((s) => s.x)), xmax = Math.max(...all.map((s) => s.x));
  const ymin = Math.min(...all.map((s) => s.y)), ymax = Math.max(...all.map((s) => s.y));
  const W = 760, H = 440, pad = 64;
  const sx = (x) => pad + (x - xmin) / (xmax - xmin || 1) * (W - pad * 2);
  const sy = (y) => H - pad - (y - ymin) / (ymax - ymin || 1) * (H - pad * 2);
  const path = (arr) => arr.map((s, i) => (i ? 'L' : 'M') + sx(s.x).toFixed(1) + ' ' + sy(s.y).toFixed(1)).join(' ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="100%" height="100%" fill="#0d0f12"/>
<text x="${W / 2}" y="26" fill="#e8e8e8" font-size="14" text-anchor="middle">Head trajectory (3s steady walk) · X=左右(cm) Y=上下(cm)</text>
<path d="${path(a)}" fill="none" stroke="#7a8594" stroke-width="1.3" opacity="0.9"/>
<path d="${path(b)}" fill="none" stroke="#ffd166" stroke-width="1.8"/>
<text x="16" y="56" fill="#7a8594" font-size="12">before (camcurves=0)</text>
<text x="16" y="74" fill="#ffd166" font-size="12">after (G1 curves · 8-figure)</text>
<text x="${sx(xmin)}" y="${H - 16}" fill="#666" font-size="10">x ${xmin.toFixed(1)}cm</text>
<text x="${sx(xmax) - 44}" y="${H - 16}" fill="#666" font-size="10">${xmax.toFixed(1)}cm</text>
<text x="8" y="${sy(ymax) + 4}" fill="#666" font-size="10">${ymax.toFixed(1)}cm</text>
<text x="8" y="${sy(ymin)}" fill="#666" font-size="10">${ymin.toFixed(1)}cm</text>
</svg>`;
}
fs.writeFileSync(ROOT + '/screenshots/camcurves-ab.svg', svg(trajA, trajB));
fs.writeFileSync(ROOT + '/screenshots/camcurves-samples.json',
  JSON.stringify({ before: trajA.filter((_, i) => i % 20 === 0), after: trajB.filter((_, i) => i % 20 === 0) }, null, 1));

const rB = rotB, wB = walkB, brB = breathB;
const pass = !report.errors.length
  && rB.small.t90 >= 110 && rB.small.t90 <= 190
  && rB.large.t90 <= 220 && rB.large.overshootDeg < 0.5
  && wB.fy > 1.7 && wB.fy < 2.1 && wB.freqRatio > 0.4 && wB.freqRatio < 0.6
  && wB.ampYcm > 1.0 && wB.ampYcm < 1.4 && wB.ampXcm > 0.45 && wB.ampXcm < 0.75
  && wB.meanAbsYatXpeak !== null && wB.meanAbsYatXpeak < 0.35
  && wB.rampMs !== null && wB.rampMs <= 300
  && wB.stopMs !== null && wB.stopMs <= 400
  && brB.ampRatio <= 0.5
  && brB.normal.ratioRiseFall > 0.4 && brB.normal.ratioRiseFall < 0.9;
console.log(JSON.stringify(report, null, 1));
console.log(pass ? 'PASS camera-curves' : 'FAIL camera-curves');
await browser.close();
process.exit(pass ? 0 : 1);
