// orb-stability 门禁（用户 2026-11-14：①贴脸不动 ②跑偏再回来）
// 1) 贴脸卡死：max(WAIT 且 dist<4 且玩家移动) ≤1.0s
// 2) 无跑偏再回来：3s 内方向反转次数 reversals ≤1
// 3) 玩家 12m 内时，相邻两次选择的目标节点"到玩家距离"不增加 >6m
// 4) 节点单调不减（serial）
// 5) 与玩家距离始终 2–14m
// 6) 30s：FLY ≥3 段、每段 8–12m
// 打印每次状态切换原因（seen/toward/close/timeout/arrive）+ 30s 状态/距离序列（0.5s）
//
// 用法：node test/orb-stability.mjs [html]
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const HTML = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'index.html');
const OUT = path.join(ROOT, '.tmp', 'orb-stability');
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
  const dbg = () => b._dbg || {};
  const pres = () => dbg().presence || {};
  const state = () => pres().state || '?';
  const gameDt = () => (dbg().dt ? dbg().dt : 1 / 60);
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  let gameT = 0;
  const frameG = async () => { await frame(); gameT += gameDt(); };
  const lookAtOrb = (away = false) => {
    const dx = b.pos.x - T.player.pos.x, dz = b.pos.z - T.player.pos.z;
    const yaw = Math.atan2(-dx, -dz) + (away ? Math.PI : 0);
    T.player.yaw = yaw; T.player.targetYaw = yaw;
  };
  const press = () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
  const release = () => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
  T.setPose(-12.0, 3 * 4.2, 12.0, -Math.PI / 2, 0);
  for (let i = 0; i < 20; i++) { lookAtOrb(true); await frameG(); }
  press();

  const seq = [];
  let maxDist = 0, minDist = 99, below2 = 0, below2Max = 0;
  const targetDist = new Map(); // nextId -> dist when selected
  let targetIncViol = 0, lastNext = null, lastNextDist = null, lastTargetCheck = null;
  let prevSerial = pres().serial || 0, serialBack = 0;
  const t0 = gameT;
  let stopT = 0, stopped = false;
  while (gameT - t0 < 30) {
    const dist = Math.hypot(b.pos.x - T.player.pos.x, b.pos.z - T.player.pos.z);
    maxDist = Math.max(maxDist, dist); minDist = Math.min(minDist, dist);
    below2 = dist < 2 ? below2 + gameDt() : 0;
    below2Max = Math.max(below2Max, below2);
    // 贴脸测试：接近后停 0.8s 再继续走（模拟"凑近看它"）
    if (dist < 4 && !stopped) { stopped = true; stopT = gameT; release(); }
    if (stopped && gameT - stopT > 0.8) { stopped = false; press(); }
    if (!stopped) { lookAtOrb(false); press(); } else { lookAtOrb(false); }
    await frameG();
    const st = state();
    const pSerial = pres().serial || 0;
    if (pSerial < prevSerial) serialBack++;
    prevSerial = pSerial;
    // 目标节点距离检查
    const nx = pres().log; // unused
    const nextId = dbg().nextId;
    if (nextId && nextId !== lastNext) {
      // 读取目标节点世界坐标：用 walkPath 近似（cursor 下一点）
      const wp = b.walkPath || [];
      const p2 = wp.length > 3 ? wp[Math.min(4, wp.length - 1)] : null;
      if (p2 && dist < 12) {
        const dnew = Math.hypot(p2.x - T.player.pos.x, p2.z - T.player.pos.z);
        if (lastNextDist !== null && dnew > lastNextDist + 6) targetIncViol++;
        lastNextDist = dnew;
      }
      lastNext = nextId;
    }
    if (seq.length === 0 || gameT - t0 - seq[seq.length - 1].t >= 0.5) {
      seq.push({ t: +(gameT - t0).toFixed(2), s: st, dist: +dist.toFixed(2), node: dbg().nodeId, serial: pSerial });
    }
  }
  release();
  const segs = (b._presence && b._presence.segments) ? b._presence.segments : [];
  const log = (b._presence && b._presence.log) ? b._presence.log.slice(-30) : [];
  return {
    maxCloseWait: +(pres().maxCloseWait || 0).toFixed(2),
    reversals: pres().reversals || 0,
    blocked: pres().blocked || 0,
    targetIncViol, serialBack,
    minDist: +minDist.toFixed(2), maxDist: +maxDist.toFixed(2), below2Max: +below2Max.toFixed(2),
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
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(run, null, 1));
await browser.close();
const checks = [
  ['贴脸等待 ≤1.0s', run.maxCloseWait <= 1.0, run.maxCloseWait],
  ['反转次数 ≤1/30s', run.reversals <= 1, run.reversals],
  ['目标距离不增 >6m', run.targetIncViol === 0, run.targetIncViol],
  ['节点不倒退', run.serialBack === 0, run.serialBack],
  ['最大距离 ≤14m', run.maxDist <= 14, run.maxDist],
  ['无贴脸停留 >0.3s', run.below2Max <= 0.3, `${run.below2Max}s (min ${run.minDist}m)`],
  ['FLY ≥3 段', run.flights >= 3, run.flights],
  ['每段 8–12m', run.segDists.every((d) => d >= 8 && d <= 12), JSON.stringify(run.segDists)],
];
for (const [n, ok, v] of checks) console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  [${v}]`);
const pass = checks.every((q) => q[1]);
console.log(pass ? 'RESULT: PASS' : 'RESULT: FAIL');
process.exit(pass ? 0 : 1);
