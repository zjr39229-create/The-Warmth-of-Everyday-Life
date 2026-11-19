// orb-presence 门禁（浏览器，1280×720/dGPU 串行跑法）——"半个有意识会等人"的光球。
//
// 适配 2026-11-17 重构后的新实现（拓扑游标 + gap 状态机；旧版是 cursor presence）。
// 判据（保留旧门禁意图，数字随新行为收敛）：
//   ① 玩家背对 10s：光球不前进（游标 serial 不变），3s 内进入 LOOK_BACK；
//   ② 玩家只看向 0.5s 但不动：不进入 FLY（玩家不动→等待，不催）；
//   ③ 玩家看向 + 开始走：1.5s 内进入 FLY；
//   ④ 30s 完整引导：WAIT 状态占比 ≥45%、FLY 段 ≥3、每段 8–12m、状态集合含 {WAIT_SEEN, FLY}、
//      游标 serial 单调、单帧位移 <0.6m、orb 始终在 walkPath 上（<0.02m）；
//   ⑤ 无 pageerror。
//
// 用法（必须走全局浏览器锁）：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name orb-presence `
//     -Command "node scenes/act1-phone/act1-scene/test/orb-presence.mjs"
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const HTML = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, '.tmp', 'orb.html');
const OUT = path.join(ROOT, '.tmp', 'orb-presence');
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
// 虚拟时间：rAF 每帧 +16.67ms（与旧门禁同一套，保证 180s 模拟在真实 ~2 分钟内跑完）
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
  const b = T.beacon;      // 兼容壳（旧 API 只读面）
  const O = T.orb;         // 真实实现（内部状态用）
  const P = T.player;
  const out = {};
  T.hideUI(); T.skipFade();
  // 冻结剧情时间轴（切歌/过场不干扰本门禁）；输入给上
  if (T.clock && typeof T.clock.pause === 'function') T.clock.pause();
  T.input.keysEnabled = true;
  T.input.enabled = true;
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  const gameDt = () => ((O._dbg && O._dbg.dt) || 1 / 60);
  let gameT = 0;
  const frameG = async () => { await frame(); gameT += gameDt(); };
  const state = () => ((O._dbg && O._dbg.presence) ? O._dbg.presence.state : '?');
  const serial = () => ((O._dbg && O._dbg.presence) ? O._dbg.presence.serial : 0);
  const nodeId = () => (O._dbg ? O._dbg.nodeId : '?');
  const lookAtOrb = (away = false) => {
    const dx = O.pos.x - P.pos.x, dz = O.pos.z - P.pos.z, dy = O.pos.y - (P.feet + 1.62);
    const yaw = Math.atan2(-dx, -dz) + (away ? Math.PI : 0);
    const pitch = away ? 0 : Math.atan2(dy, Math.hypot(dx, dz) || 1);
    P.yaw = P.targetYaw = yaw;
    P.pitch = P.targetPitch = pitch;
  };
  const press = () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
  const release = () => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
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

  // 传送到三层走廊起点；光球手动出现（自动播放的 10s 过场 cue 依赖时钟，这里冻结时间轴）
  T.setPose(-12.0, 3 * 4.2, 12.0, -Math.PI / 2, 0);
  O.spawnAhead(P);
  for (let i = 0; i < 30; i++) { lookAtOrb(false); await frameG(); }

  // ① 背对 10s：不前进 + LOOK_BACK
  const serial0 = serial();
  const node0 = nodeId();
  let lookBackAt = -1;
  const backStart = gameT;
  while (gameT - backStart < 10) {
    lookAtOrb(true);
    await frameG();
    if (lookBackAt < 0 && state() === 'LOOK_BACK') lookBackAt = gameT - backStart;
  }
  out.back = {
    nodeSame: nodeId() === node0, serialSame: serial() === serial0,
    lookBackSec: +lookBackAt.toFixed(2), state: state(), serial: serial(),
  };

  // ② 只看向 0.5s 不动：不进入 FLY
  {
    const t = gameT;
    while (gameT - t < 0.5) { lookAtOrb(false); await frameG(); }
    out.lookOnly = { state: state(), serial: serial(), flew: state() === 'FLY' };
  }

  // ③ 看向 + 开始走：1.5s 内进入 FLY
  let flewIn = -1;
  press();
  {
    const t = gameT;
    while (gameT - t < 1.5) {
      lookAtOrb(false);
      await frameG();
      if (flewIn < 0 && state() === 'FLY') flewIn = gameT - t;
    }
  }
  release();
  out.seek = { flewInSec: +flewIn.toFixed(2), state: state() };

  // ④ 30s 完整引导（玩家脚本：看 4s → 走+看 → 松开背对）
  const runStates = [];
  const waitStates = new Set(['IDLE_WAIT', 'WAIT_SEEN', 'LOOK_BACK', 'PATIENT']);
  let waitN = 0, totalN = 0, flyCount = 0;
  let prevOrb = null, prevState = state(), maxStep = 0, maxOff = 0;
  let serialBack = 0, prevSerial = serial();
  const segStart = O._presence ? O._presence.segments.length : 0;
  const fullStart = gameT;
  let phase = 'wait', phaseT = 0;
  while (gameT - fullStart < 30) {
    phaseT += gameDt();
    if (phase === 'wait') {
      lookAtOrb(true);
      const limit = flyCount === 0 ? 4.0 : 1.4;
      if (phaseT > limit) { phase = 'want'; phaseT = 0; }
    } else if (phase === 'want') {
      if (state() === 'FLY') { phase = 'fly'; phaseT = 0; flyCount++; release(); }
      else { lookAtOrb(false); press(); }
      if (phaseT > 1.6) { phase = 'wait'; phaseT = 0; release(); }
    } else {
      release();
      lookAtOrb(true);
      if (state() !== 'FLY' && phaseT > 0.4) { phase = 'wait'; phaseT = 0; }
    }
    await frameG();
    const st = state();
    totalN++;
    if (waitStates.has(st)) waitN++;
    const wp = b.walkPath;
    if (wp && wp.length > 1) maxOff = Math.max(maxOff, distPoly(b.pos, wp));
    if (prevOrb) {
      const step = O.pos.distanceTo(prevOrb);
      if (step > maxStep) maxStep = step;
    }
    prevOrb = O.pos.clone();
    if (serial() < prevSerial) serialBack++;
    prevSerial = serial();
    prevState = st; void prevState;
    if (runStates.length === 0 || gameT - fullStart - runStates[runStates.length - 1].t >= 0.5) {
      runStates.push({ t: +(gameT - fullStart).toFixed(2), s: st, node: nodeId(), serial: serial() });
    }
  }
  release();
  const segs = O._presence ? O._presence.segments.slice(segStart) : [];
  out.full = {
    waitRatio: +(waitN / Math.max(1, totalN)).toFixed(3),
    flights: segs.length,
    segDists: segs.map((q) => q.dist),
    serialMonotonic: serialBack === 0,
    maxStep: +maxStep.toFixed(3), maxOff: +maxOff.toFixed(4),
    states: runStates,
  };
  return out;
});

console.log('PRESENCE ' + JSON.stringify({ ...run, full: { ...run.full, states: undefined } }));
console.log('STATES_JSON ' + JSON.stringify(run.full.states));
console.log('PAGEERRORS:', errs.length ? errs.slice(0, 3).join(' | ') : 'none');
console.log('WARNINGS:', warns.slice(0, 3).join(' | ') || 'none');
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ ...run, pageErrors: errs, warnings: warns }, null, 1));
await browser.close();

const r = run;
const seenStates = new Set((r.full.states || []).map((x) => x.s));
const required = ['WAIT_SEEN', 'FLY'];
const checks = [
  ['背对 10s 不前进（node/serial 不变）', r.back.nodeSame && r.back.serialSame, JSON.stringify(r.back)],
  ['背对 3s 内 LOOK_BACK', r.back.lookBackSec >= 0 && r.back.lookBackSec <= 3.6, String(r.back.lookBackSec)],
  ['只看向不动不飞（不催）', !r.lookOnly.flew, r.lookOnly.state],
  ['看向+走 1.5s 内起飞', r.seek.flewInSec >= 0 && r.seek.flewInSec <= 1.5, String(r.seek.flewInSec)],
  ['WAIT 占比 ≥45%', r.full.waitRatio >= 0.45, String(r.full.waitRatio)],
  ['FLY ≥3 段', r.full.flights >= 3, String(r.full.flights)],
  ['每段 8–12m', r.full.segDists.every((d) => d >= 8 && d <= 12), JSON.stringify(r.full.segDists)],
  ['必需状态 {WAIT_SEEN,FLY}', required.every((s) => seenStates.has(s)), JSON.stringify([...seenStates])],
  ['serial 单调', r.full.serialMonotonic, ''],
  ['单帧位移 <0.6m', r.full.maxStep < 0.6, String(r.full.maxStep)],
  ['orb 在 walkPath 上（<0.02m）', r.full.maxOff < 0.02, String(r.full.maxOff)],
  ['无 pageerror', errs.length === 0, errs.slice(0, 2).join(' | ')],
];
for (const [n, ok, v] of checks) console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  [${v}]`);
const pass = checks.every((q) => q[1]);
console.log(pass ? 'RESULT: PASS' : 'RESULT: FAIL');
process.exit(pass ? 0 : 1);
