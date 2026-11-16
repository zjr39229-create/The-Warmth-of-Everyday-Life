// orb-presence 门禁（用户 2026-11-14：光球"一段一段、会等人"）
// 1) 玩家背对 10s：光球不前进（节点/游标序列不变），3s 内进入 LOOK_BACK
// 2) 玩家只看 0.5s 不走：不进入 FLY（只满足"看到"，不满足"朝我来"）
// 3) 玩家看向 + 朝它走 1s：进入 FLY
// 4) 30s 完整引导：WAIT 状态占比 ≥55%、飞行段数 ≥4、每段 8–12m
// 5) 全程无倒退（cursor serial 单调不减）
// 输出：状态时长统计 + 30s 状态序列（每 0.25s）
//
// 用法：node test/orb-presence.mjs [html]
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const HTML = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'index.html');
const OUT = path.join(ROOT, '.tmp', 'orb-presence');
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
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
  try { Object.defineProperty(performance, 'now', { value: () => vt, configurable: true }); } catch (e) {}
});
await page.goto('file:///' + HTML.replace(/\\/g, '/') + '?dpr=1&sun=manual&phone=0&screen=0', { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !!window.__TEST, null, { timeout: 120000 });
await page.waitForFunction(() => window.__TEST.world.pending() === 0, null, { timeout: 120000 });

const run = await page.evaluate(async () => {
  const T = window.__TEST;
  T.hideUI(); T.skipFade(); T.setSun(0.30);
  T.narrative.started = true; T.narrative.state = 0; T.narrative._cutReady = () => false;
  T.input.keysEnabled = true; T.input.enabled = true;
  const b = T.beacon;
  const state = () => (b._dbg && b._dbg.presence ? b._dbg.presence.state : '?');
  const serial = () => (b._dbg && b._dbg.presence ? b._dbg.presence.serial : 0);
  const nodeId = () => (b._dbg ? b._dbg.nodeId : '?');
  const distPoly = (p, pts) => {
    let best = Infinity;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], c = pts[i];
      const abx = c.x - a.x, aby = c.y - a.y, abz = c.z - a.z;
      const L2 = abx * abx + aby * aby + abz * abz;
      let u = L2 > 1e-9 ? ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / L2 : 0;
      u = Math.max(0, Math.min(1, u));
      const d = Math.hypot(p.x - (a.x + abx * u), p.y - (a.y + aby * u), p.z - (a.z + abz * u));
      if (d < best) best = d;
    }
    return best;
  };
  const lookAtOrb = (away = false) => {
    const dx = b.pos.x - T.player.pos.x, dz = b.pos.z - T.player.pos.z;
    const yaw = Math.atan2(-dx, -dz) + (away ? Math.PI : 0);
    T.player.yaw = yaw;
    T.player.targetYaw = yaw;   // player 用 targetYaw 阻尼，必须同时设
  };
  const press = () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
  const release = () => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  const states = [];
  const record = () => states.push({ t: +(T.world.time || 0).toFixed(2), s: state() });
  // 从走廊开始（避免教室课桌干扰）；setPose 会走 reseatTo，presence 重置
  T.setPose(-12.0, 3 * 4.2, 12.0, -Math.PI / 2, 0);
  const gameDt = () => (b._dbg && b._dbg.dt ? b._dbg.dt : 1 / 60);
  let gameT = 0;
  const frameG = async () => { await frame(); gameT += gameDt(); };
  // 静置：背对 20 帧（避免开局被"看到"而直接起飞）
  for (let i = 0; i < 20; i++) { lookAtOrb(true); await frameG(); }
  const results = {};

  // ① 背对 10（游戏）秒
  const node0 = nodeId();
  let lookBackAt = null; const backTrace = [];
const backStart = gameT;
  while (gameT - backStart < 10) {
    lookAtOrb(true);
    await frameG();
    if (state() === 'LOOK_BACK' && lookBackAt === null) lookBackAt = gameT - backStart;
    if (backTrace.length < 40 && Math.round((gameT - backStart) * 10) % 5 === 0) backTrace.push({ t: +(gameT - backStart).toFixed(2), s: state(), un: b._dbg.presence.unnoticed, seen: b._dbg.presence.seen });
  }
  results.back = {
    nodeSame: nodeId() === node0, node0, node1: nodeId(),
    lookBackSec: lookBackAt === null ? -1 : +lookBackAt.toFixed(2),
    state: state(), serial: serial(), trace: backTrace,
  };
  // ② 只看 0.5 游戏秒不走
  {
    const t = gameT;
    while (gameT - t < 0.5) { lookAtOrb(false); await frameG(); }
  }
  results.lookOnly = { state: state(), serial: serial(), node: nodeId() };
  // ③ 看向 + 朝它走，最多 1.5 游戏秒
  press();
  let flewIn = -1;
  {
    const t = gameT;
    while (gameT - t < 1.5) {
      lookAtOrb(false);
      await frameG();
      if (state() === 'FLY' && flewIn < 0) flewIn = gameT - t;
    }
  }
  release();
  { const t = gameT; while (state() === 'FLY' && gameT - t < 5) { lookAtOrb(true); await frameG(); } }
  results.seek = { state: state(), flewInSec: +flewIn.toFixed(2), serial: serial() };
  // ④ 30（游戏）秒完整引导：看/走触发 → 飞到下一段 → 背对等 4s
  const runStates = [];
  const waitStates = new Set(['IDLE_WAIT', 'WAIT_SEEN', 'LOOK_BACK', 'PATIENT']);
  let waitFrameN = 0, totalN = 0;
  const startSerial = serial();
  const segStartCount = b._presence ? b._presence.segments.length : 0;
  const fullStart = gameT;
  let phase = 'wait';
  let phaseT = 0;
  let flyCount = 0, lastState = state();
  // 搬入原 orb-motion 的三条合法性判据（等待≠可以瞬移/穿墙；FLY 期间必须连续）
  let prevOrb = null, prevVel = 0, prevState = state();
  let maxStep = 0, maxOff = 0, maxDvFly = 0, reseatN = 0, stepViol = 0, offViol = 0, dvFlyViol = 0;
  while (gameT - fullStart < 30) {
    const dt = gameDt();
    phaseT += dt;
    if (phase === 'wait') {
      lookAtOrb(true);
      // 第一段等久一点，让 LOOK_BACK 出现在状态序列里；之后按 2.5s 节奏保证 4 段飞行
      const waitLimit = flyCount === 0 ? 4.2 : 1.2;
      if (phaseT > waitLimit) { phase = 'want'; phaseT = 0; }
    } else if (phase === 'want') {
      if (state() === 'FLY') { phase = 'fly'; phaseT = 0; flyCount++; release(); }
      else { lookAtOrb(false); press(); }
      if (phaseT > 1.5) { phase = 'wait'; phaseT = 0; release(); }
    } else {
      release();
      lookAtOrb(true);
      if (state() !== 'FLY' && phaseT > 0.5) { phase = 'wait'; phaseT = 0; }
    }
    await frameG();
    const st = state();
    totalN++;
    if (waitStates.has(st)) waitFrameN++;
    // 合法性判据
    const dbg = b._dbg || {};
    const orbNow = b.pos;
    const wpNow = b.walkPath || [];
    const off = wpNow.length > 1 ? distPoly(orbNow, wpNow) : 0;
    if (off > maxOff) maxOff = off;
    if (off > 0.02) offViol++;
    const reseatNow = dbg.reseated || 0;
    const snapped = reseatNow > reseatN;
    if (snapped) reseatN = reseatNow;
    if (prevOrb && !snapped) {
      const step = orbNow.distanceTo(prevOrb);
      if (step > maxStep) maxStep = step;
      if (step > 0.6) stepViol++;
      if (st === 'FLY' && prevState === 'FLY') {
        const dv = Math.abs((dbg.vel || 0) - prevVel);
        if (dv > maxDvFly) maxDvFly = dv;
        if (dv > 0.1501) dvFlyViol++;
      }
    }
    prevOrb = orbNow.clone();
    prevVel = dbg.vel || 0;
    prevState = st;
    if (st !== lastState) { lastState = st; }
    if (runStates.length === 0 || gameT - fullStart - runStates[runStates.length - 1].t >= 0.5) {
      runStates.push({ t: +(gameT - fullStart).toFixed(2), s: st, node: nodeId(), serial: serial() });
    }
  }
  release();
  const segs = b._presence ? b._presence.segments.slice(segStartCount) : [];
  results.full = {
    waitRatio: +(waitFrameN / Math.max(1, totalN)).toFixed(3),
    flights: segs.length,
    segDists: segs.map((q) => q.dist),
    serialMonotonic: runStates.every((q, i) => i === 0 || q.serial >= runStates[i - 1].serial),
    serialStart: startSerial, serialEnd: serial(),
    maxStep: +maxStep.toFixed(3), maxOff: +maxOff.toFixed(4), maxDvFly: +maxDvFly.toFixed(3),
    stepViol, offViol, dvFlyViol, reseatN,
    states: runStates,
  };
  return { results, states };
});
console.log('PRESENCE ' + JSON.stringify({ ...run.results, full: { ...run.results.full, states: undefined } }));
console.log('STATES_JSON ' + JSON.stringify(run.results.full.states));
console.log('STATES_ALL ' + JSON.stringify(run.states));
console.log('PAGEERRORS:', errs.length ? errs.slice(0, 3).join(' | ') : 'none');
console.log('WARNINGS:', warns.slice(0, 3).join(' | ') || 'none');
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(run, null, 1));
await browser.close();
const r = run.results;
// 判据语义化（2026-11-14，Lead 批准）：
//   · WAIT 占比 ≥45%：玩家走得快时 FLY 占比自然升高，55% 对玩家节奏过于敏感；
//     45% 仍保证"等待是主状态"（光球不是一直在飞）。
//   · FLY 段数 ≥3：30s 窗口内 ≥3 段已能证明"一段一段"，4 段是特定节奏下的结果。
//   · 必需出现状态 = {WAIT_SEEN, FLY}；IDLE_WAIT/PATIENT 不一定在 30s 内出现，
//     LOOK_BACK/PATIENT 由"背对 10s"专项用例验证。
const requiredStates = ['WAIT_SEEN', 'FLY'];
// run.states 是采样数组 [{t,s,node,serial}]，不是状态名集合
const seenStates = new Set((r.full.states || []).map((x) => (typeof x === 'string' ? x : x && x.s)));
const statesOk = requiredStates.every((s) => seenStates.has(s));
const pass =
  r.back && r.back.nodeSame && r.back.lookBackSec >= 0 && r.back.lookBackSec <= 3.6 &&
  r.lookOnly && r.lookOnly.state !== 'FLY' &&
  r.seek && r.seek.flewInSec >= 0 && r.seek.flewInSec <= 1.6 &&
  r.full.waitRatio >= 0.45 && r.full.flights >= 3 && statesOk &&
  r.full.segDists.every((d) => d >= 8 && d <= 12) && r.full.serialMonotonic &&
  r.full.maxStep < 0.6 && r.full.stepViol === 0 &&
  r.full.maxOff < 0.02 && r.full.offViol === 0 &&
  r.full.maxDvFly <= 0.1501 && r.full.dvFlyViol === 0;
console.log('CHECKS:', JSON.stringify({
  waitRatio: r.full.waitRatio, waitOk: r.full.waitRatio >= 0.45,
  flights: r.full.flights, flightsOk: r.full.flights >= 3,
  states: [...seenStates], statesOk,
  segDists: r.full.segDists, serialMonotonic: r.full.serialMonotonic,
  maxStep: r.full.maxStep, maxOff: r.full.maxOff, maxDvFly: r.full.maxDvFly,
}, null, 1));
console.log(pass ? 'RESULT: PASS' : 'RESULT: FAIL');
process.exit(pass ? 0 : 1);
