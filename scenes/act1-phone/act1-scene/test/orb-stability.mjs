// orb-stability 门禁（浏览器）——"贴脸/方向锁/不横跳"的稳定性：
//   ① 贴脸卡死：WAIT 且 dist<4 且玩家在移动 的累计时长 ≤1.0s（贴脸要立刻飞走）；
//   ② 跑偏再回来：方向反转次数（stats.flips）≤1/30s；
//   ③ 玩家 12m 内时，相邻两次选择的节点"到玩家距离"不增加 >6m；
//   ④ 节点单调不减（serial）；
//   ⑤ 直线距离始终 ≤14m；
//   ⑥ 无"贴脸停留 >0.5s"（直线距离 <1.5m 连续帧）；
//   ⑦ 30s 内 FLY ≥3 段且每段 8–12m。
//
// 适配 2026-11-17 新实现（gap 状态机/角点净空/追赶恢复）。
// 用法（走全局浏览器锁）：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name orb-stability `
//     -Command "node scenes/act1-phone/act1-scene/test/orb-stability.mjs"
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const HTML = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, '.tmp', 'orb.html');
const OUT = path.join(ROOT, '.tmp', 'orb-stability');
fs.mkdirSync(OUT, { recursive: true });
const URL = 'file:///' + HTML.replace(/\\/g, '/') + '?dpr=1&autoplay=1&sun=manual&phone=0&screen=0';

const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.setDefaultTimeout(900000);
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
const warns = [];
page.on('console', (m) => { if (m.type() === 'warning') warns.push(m.text()); });
await page.addInitScript(() => {
  const realNow = performance.now.bind(performance);
  let vt = realNow();
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf(() => { vt += 1000 / 60; cb(vt); });
  try { Object.defineProperty(performance, 'now', { value: () => vt, configurable: true }); } catch (e) { /* noop */ }
});
await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !!window.__TEST && window.__TEST.ready, null, { timeout: 180000 });
await page.waitForFunction(() => !window.__TEST.world || window.__TEST.world.pending() === 0, null, { timeout: 180000 });

const run = await page.evaluate(async () => {
  const T = window.__TEST;
  const O = T.orb;
  const P = T.player;
  T.hideUI(); T.skipFade();
  if (T.clock && typeof T.clock.pause === 'function') T.clock.pause();
  T.input.keysEnabled = true; T.input.enabled = true;
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  const gameDt = () => ((O._dbg && O._dbg.dt) || 1 / 60);
  const pres = () => (O._dbg && O._dbg.presence) || {};
  const state = () => pres().state || '?';
  const lookAtOrb = (away = false) => {
    const dx = O.pos.x - P.pos.x, dz = O.pos.z - P.pos.z, dy = O.pos.y - (P.feet + 1.62);
    const yaw = Math.atan2(-dx, -dz) + (away ? Math.PI : 0);
    const pitch = away ? 0 : Math.atan2(dy, Math.hypot(dx, dz) || 1);
    P.yaw = P.targetYaw = yaw;
    P.pitch = P.targetPitch = pitch;
  };
  const press = () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
  const release = () => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
  T.setPose(-12.0, 3 * 4.2, 12.0, -Math.PI / 2, 0);
  O.spawnAhead(P);
  for (let i = 0; i < 30; i++) { lookAtOrb(true); await frame(); }
  press();

  let gameT = 0;
  const seq = [];
  let maxDist = 0, minDist = 99, below15 = 0, below15Max = 0;
  let serialBack = 0, prevSerial = pres().serial || 0;
  let lastNext = null, lastNextDist = null, targetIncViol = 0;
  const t0 = gameT;
  let stopT = 0, stopped = false;
  while (gameT - t0 < 30) {
    gameT += gameDt();
    const dist = Math.hypot(O.pos.x - P.pos.x, O.pos.z - P.pos.z);
    maxDist = Math.max(maxDist, dist);
    minDist = Math.min(minDist, dist);
    below15 = dist < 1.5 ? below15 + gameDt() : 0;
    below15Max = Math.max(below15Max, below15);
    // 贴脸测试：接近后停 0.8s 再继续走（模拟"凑近看它"）
    if (dist < 4 && !stopped) { stopped = true; stopT = gameT; release(); }
    if (stopped && gameT - stopT > 0.8) { stopped = false; press(); }
    if (!stopped) { lookAtOrb(false); press(); } else { lookAtOrb(false); }
    await frame();
    const pSerial = pres().serial || 0;
    if (pSerial < prevSerial) serialBack++;
    prevSerial = pSerial;
    // 目标节点距离检查（用 walkPath 前方点近似"下一次选择的目标"）
    const nextId = (O._dbg && O._dbg.nextId) || null;
    if (nextId && nextId !== lastNext) {
      const wp = O.walkPath || [];
      const p2 = wp.length > 3 ? wp[Math.min(4, wp.length - 1)] : null;
      if (p2 && dist < 12) {
        const dnew = Math.hypot(p2.x - P.pos.x, p2.z - P.pos.z);
        if (lastNextDist !== null && dnew > lastNextDist + 6) targetIncViol++;
        lastNextDist = dnew;
      }
      lastNext = nextId;
    }
    if (seq.length === 0 || gameT - t0 - seq[seq.length - 1].t >= 0.5) {
      seq.push({ t: +(gameT - t0).toFixed(2), s: state(), dist: +dist.toFixed(2), node: O._dbg.nodeId, serial: pSerial });
    }
  }
  release();
  const segs = (O._presence && O._presence.segments) ? O._presence.segments : [];
  const log = (O._presence && O._presence.log) ? O._presence.log.slice(-30) : [];
  return {
    maxCloseWait: +(pres().maxCloseWait || 0).toFixed(2),
    reversals: pres().reversals || 0,
    blocked: pres().blocked || 0,
    targetIncViol, serialBack,
    minDist: +minDist.toFixed(2), maxDist: +maxDist.toFixed(2), below15Max: +below15Max.toFixed(2),
    flights: segs.length, segDists: segs.map((q) => q.dist),
    closeWaitNow: pres().closeWait || 0,
    finalState: state(), finalReason: pres().reason || '',
    transitions: log, seq,
  };
});
console.log('STABILITY ' + JSON.stringify({ ...run, seq: undefined, transitions: undefined }));
console.log('TRANSITIONS ' + JSON.stringify(run.transitions));
console.log('SEQ ' + JSON.stringify(run.seq));
console.log('PAGEERRORS:', errs.length ? errs.slice(0, 3).join(' | ') : 'none');
console.log('WARNINGS:', warns.slice(0, 3).join(' | ') || 'none');
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ ...run, pageErrors: errs, warnings: warns }, null, 1));
await browser.close();

const checks = [
  ['贴脸等待 ≤1.0s', run.maxCloseWait <= 1.0, run.maxCloseWait],
  ['反转次数 ≤1/30s', run.reversals <= 1, run.reversals],
  ['目标距离不增 >6m', run.targetIncViol === 0, run.targetIncViol],
  ['节点不倒退', run.serialBack === 0, run.serialBack],
  ['直线距离始终 ≤14m', run.maxDist <= 14, run.maxDist],
  ['无贴脸停留 >0.5s', run.below15Max <= 0.5, `${run.below15Max}s (min ${run.minDist}m)`],
  ['FLY ≥3 段', run.flights >= 3, run.flights],
  ['每段 8–12m', run.segDists.every((d) => d >= 8 && d <= 12), JSON.stringify(run.segDists)],
  ['无 pageerror', errs.length === 0, errs.slice(0, 2).join(' | ')],
];
for (const [n, ok, v] of checks) console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  [${v}]`);
const pass = checks.every((q) => q[1]);
console.log(pass ? 'RESULT: PASS' : 'RESULT: FAIL');
process.exit(pass ? 0 : 1);
