// C 阶段静态关键帧（按 Lead 2026-11-12 18:0x 要求：不用 GIF，静态帧够判断）
//
// ⚠ 只在 canonical index.html 上跑，由 Lead 构建；本脚本**不构建**。
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act1-actors -Command "node test/actors-trip-capture.mjs"
//
// 产出（.tmp/actors-mock/，全部 1280×720）：
//   trip-v1-cut.png / trip-v2-cut.png / trip-v3-cut.png  各预设"切黑前最后一帧"（看出坠落方向 + 楼梯井环境）
//   phone-fall.png   带手机、坠落中：手机在眼前（电量将尽，屏幕暗）
//   phone-black.png  切黑后冻结帧：手机仍在眼前、屏幕全黑（用户最在意的那一下）
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MOCK = path.join(ROOT, '.tmp', 'actors-mock');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const fileUrl = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/');
fs.mkdirSync(MOCK, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => { if (cond) pass++; else fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const wait = (n) => page.evaluate((k) => window.__TEST.waitFrames(k), n);

async function setupStairAndTrip() {
  await page.evaluate(async () => {
    const T = window.__TEST;
    T.hideUI(); T.skipFade();
    const cx = 7, f = 2;
    T.setPose((cx + 0.5) * 24, f * 4.2, 14.68, Math.PI, -0.20);
    await T.waitChunks(40);
    await T.waitFrames(8);
    T.narrative.stairInfo = { ok: true, forced: false, column: cx, targets: [{ x: (cx + 0.5) * 24, z: 14.68, f, kind: 'stair' }] };
    T.narrative.triggerTrip('capture');
    await T.waitFrames(1);
  });
}

try {
  // ---------------- 1) 三套预设：切黑前最后一帧
  for (const preset of ['v1', 'v2', 'v3']) {
    await page.goto(`${fileUrl}?dpr=1&phone=0&screen=0&sun=manual&trip=${preset}`, { waitUntil: 'load', timeout: 120000 });
    await page.waitForFunction(() => !!window.__ACTORS && !!window.__TEST, { timeout: 30000 });
    await setupStairAndTrip();

    let prev = null;
    let cutShot = null;
    let fallShot = null;
    let lastShot = null;
    for (let i = 0; i < 60; i++) {
      await wait(1);
      const st = await page.evaluate(() => window.__ACTORS.trip.getStats());
      const file = path.join(MOCK, `_tmp-${preset}.png`);
      await page.screenshot({ path: file });
      lastShot = file;
      // 可读的坠落中段：约 35% cut 时刻（刚踏空、还在楼梯/栏杆上方，能看出坠落方向与楼梯井环境）
      if (!fallShot && st.state === 'fall' && st.t >= 0.35 * (st.cutT || 1.4)) {
        fallShot = file;
        fs.copyFileSync(file, path.join(MOCK, `trip-${preset}-fall.png`));
      }
      if (st.state === 'hold') { cutShot = prev || file; break; }
      prev = file;
    }
    if (cutShot) {
      fs.copyFileSync(cutShot, path.join(MOCK, `trip-${preset}-cut.png`));
    }
    if (lastShot) fs.copyFileSync(lastShot, path.join(MOCK, `trip-${preset}-last.png`));
    // 清掉中间帧
    for (const f of fs.readdirSync(MOCK)) if (f.startsWith(`_tmp-${preset}`)) { try { fs.unlinkSync(path.join(MOCK, f)); } catch (e) {} }
    const st = await page.evaluate(() => window.__ACTORS.trip.getStats());
    ok(`trip ${preset}：坠落中段 + 切黑前最后一帧已出`,
      !!cutShot && fs.existsSync(path.join(MOCK, `trip-${preset}-fall.png`)) &&
      fs.existsSync(path.join(MOCK, `trip-${preset}-cut.png`)),
      `state=${st.state} cut=${st.cutT}s`);
  }

  // ---------------- 2) 带手机：坠落中 + 切黑后（屏幕全黑）
  await page.goto(`${fileUrl}?dpr=1&screen=0&sun=manual&trip=v1`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.__TEST && !!window.__TEST.phone && window.__TEST.phone.ready, { timeout: 60000 });
  await page.evaluate(async () => {
    // 电量将尽的状态：beat 推到 3（story.floor → 0，电量不会被保险夹回 15）
    const T = window.__TEST;
    T.narrative.beat = 3;
    T.story.battery = 1.5;
    await T.waitFrames(4);
  });
  await setupStairAndTrip();
  // 坠落中（t≈0.65–0.85）
  let fell = null;
  for (let i = 0; i < 40; i++) {
    await wait(1);
    const st = await page.evaluate(() => window.__ACTORS.trip.getStats());
    if (st.t >= 0.65 && st.state === 'fall') {
      fell = st;
      await page.screenshot({ path: path.join(MOCK, 'phone-fall.png') });
      break;
    }
    if (st.state === 'hold') break;
  }
  ok('带手机·坠落中帧已出', !!fell && fs.existsSync(path.join(MOCK, 'phone-fall.png')),
    fell ? `t=${fell.t} y=${fell.camY}` : 'missed mid-fall window');
  // 切黑后："手机仍在眼前"的那一下 —— 在淡出中途截（fade≈0.5），既能看到手机剪影/场景残余，
  // 又已经是黑场语言；完全黑掉以后（fade=0）连手机都看不见，那一帧没有信息量。
  let blackInfo = null;
  let midFade = null;
  for (let i = 0; i < 80; i++) {
    await wait(1);
    blackInfo = await page.evaluate(() => {
      const T = window.__TEST;
      const st = window.__ACTORS.trip.getStats();
      const ui = document.querySelector('.screen-overlay');
      return {
        state: st.state, fade: T.post.fade, ended: document.body.classList.contains('act1-ended'),
        screenOpacity: ui ? parseFloat(getComputedStyle(ui).opacity) : null,
        camRoll: st.camRoll, camY: st.camY,
      };
    });
    if (blackInfo.state === 'hold' && blackInfo.fade < 0.75 && !midFade) {
      midFade = { ...blackInfo };
      await page.screenshot({ path: path.join(MOCK, 'phone-black.png') });
      // 继续跑到全黑，确认最终状态
      continue;
    }
    if (blackInfo.state === 'hold' && blackInfo.fade < 0.02) break;
  }
  ok('带手机·切黑中途帧已出（手机仍在眼前）', !!midFade && fs.existsSync(path.join(MOCK, 'phone-black.png')),
    midFade ? `fade=${midFade.fade.toFixed(2)} camRoll=${midFade.camRoll} camY=${midFade.camY}` : 'no mid-fade frame');
  ok('切黑后场景最终全黑', blackInfo && blackInfo.fade < 0.02, `fade=${blackInfo && blackInfo.fade}`);
} catch (e) {
  console.log('ERROR', e && e.message ? e.message : e);
  fail++;
} finally {
  if (errors.length) console.log('page errors:', errors.slice(0, 6).join(' | '));
  await browser.close();
  console.log(`\n${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
}
