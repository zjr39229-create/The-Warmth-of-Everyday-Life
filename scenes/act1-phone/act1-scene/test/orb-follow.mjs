// 光球"无限向下"连续引导验收（真实输入：W + 转视角，不传送）
//
// 用户 2026-11-13 设计：时间是唯一控制器；光球永远指向前方下一个 8m / 下一段楼梯，
// 无限向下滚动；玩家不动它就等。摔倒 = 电量 ≤1% + 玩家走进任意一段楼梯。
//
// 判据：
//   A. 跟着光球连续走 3 分钟（虚拟时钟）：光球从不停止超过 2 秒（玩家落后>12m 的等待除外）
//   B. 玩家至少下 3 层楼
//   C. 全程光球↔玩家距离 3–12m（≥90% 采样）
//   D. 电量 1% 后走进任意楼梯 → trip；连续 3 次都触发
//
// 稳定只读入口：`beacon._route`（程序化滚动窗口 → {points, waypoints, length}）与
// `world.isOnStairs(x,z,feet)`。
// 用法：node test/orb-follow.mjs [html]（建议用 run-browser-test.ps1 串行跑）
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const HTML = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'index.html');
const OUT = path.join(ROOT, '.tmp', 'orb-follow');
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.setDefaultTimeout(600000);
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.addInitScript(() => {
  const realNow = performance.now.bind(performance);
  let vt = realNow();
  const step = 1000 / 60;            // 虚拟 60fps：3 分钟 = 10800 帧
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf(() => { vt += step; cb(vt); });
  try { Object.defineProperty(performance, 'now', { value: () => vt, configurable: true }); } catch (e) {}
});
await page.goto('file:///' + HTML.replace(/\\/g, '/') + '?dpr=1&sun=manual&phone=0&screen=0', { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !!window.__TEST, null, { timeout: 120000 });
await page.waitForFunction(() => window.__TEST.world.pending() === 0, null, { timeout: 120000 });

const FAILS = [];
const LINES = [];
const check = (n, ok, d = '') => { LINES.push(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  ' + d : ''}`); if (!ok) FAILS.push(n); };

const run = await page.evaluate(async () => {
  const T = window.__TEST;
  T.hideUI(); T.skipFade(); T.setSun(0.30);
  T.post.dofEnabled = false;
  T.narrative.started = true; T.narrative.state = 0;
  // 这条门禁只验"引导能不能带着一直往下走"，不验过场：禁掉剧情时间点自动过场
  T.narrative._cutReady = () => false;
  T.input.keysEnabled = true; T.input.enabled = true;
  T.setPose(-12.0, 12.6, 12.0, -Math.PI / 2, 0);
  await T.waitFrames(180);

  // ---- A. 连续跟随 3 分钟 ----
  const samples = [];
  const stillEvents = [];
  const floorSeq = [Math.round(T.player.feet / 4.2)];
  let orbStillT = 0, lastOrb = { x: T.beacon.pos.x, z: T.beacon.pos.z };
  let minFloor = Math.round(T.player.feet / 4.2);
  let maxDist = 0, minDist = 99, outRange = 0, movingSamples = 0;
  let stuckFrames = 0, strafeFrames = 0, detourFrames = 0;
  const stairCols = []; let prevCx = Math.floor(T.player.pos.x / 24);
  const isStairCol = (cx) => ((cx % 6) + 6) % 6 === 1;   // layout: 1,7,13…
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
  const FRAMES = 10800;
  for (let f = 0; f < FRAMES; f++) {
    const st = T.beacon.st, p = T.player, o = T.beacon.pos;
    const speed = Math.hypot(p.vel.x, p.vel.z);
    const cxNow = Math.floor(p.pos.x / 24);
    if (cxNow !== prevCx) { if (isStairCol(cxNow)) stairCols.push({ t: +(f / 60).toFixed(1), cx: cxNow, x: +p.pos.x.toFixed(1), z: +p.pos.z.toFixed(1), feet: +p.feet.toFixed(2), dir: T.beacon._dir, wp1: T.beacon.walkPath && T.beacon.walkPath[1] ? { x: +T.beacon.walkPath[1].x.toFixed(1), y: +T.beacon.walkPath[1].y.toFixed(2), z: +T.beacon.walkPath[1].z.toFixed(1) } : null }); prevCx = cxNow; }
    if (T.narrative.state === 1 || T.narrative.state === 3) T.narrative.state = 0; // 测试专用
    if (speed < 0.15) stuckFrames++; else stuckFrames = Math.max(0, stuckFrames - 2);
    if (stuckFrames > 20 && detourFrames <= 0) { detourFrames = 60; }
    // 转向：朝光球（>20m 时沿路线前方）；卡住时绕行到走廊南侧（avenue 花坛/家具会占北半）
    let tx = o.x, tz = o.z;
    if (detourFrames > 0) { detourFrames--; tz = 11.0; }
    const dd = Math.hypot(o.x - p.pos.x, o.z - p.pos.z);
    if (detourFrames <= 0 && dd > 20 && T.beacon._route && T.beacon._route.points.length > 1) {
      const pts = T.beacon._route.points;
      let bi = 0, bd = Infinity;
      for (let i = 0; i < pts.length; i++) { const d2 = Math.hypot(pts[i].x - p.pos.x, pts[i].z - p.pos.z); if (d2 < bd) { bd = d2; bi = i; } }
      const tp = pts[Math.min(pts.length - 1, bi + 1)];
      tx = tp.x; tz = tp.z;
    }
    const dx = tx - p.pos.x, dz = tz - p.pos.z;
    // 贴到光球（d<2）时改为沿 walkPath 前方 4m 走（否则朝光球会原地打转/撞墙）
    if (detourFrames <= 0 && dd < 2 && T.beacon.walkPath && T.beacon.walkPath.length > 1) {
      const wp = T.beacon.walkPath;
      let acc = 0, ahead = wp[wp.length - 1];
      for (let i = 1; i < wp.length; i++) {
        acc += Math.hypot(wp[i].x - wp[i - 1].x, wp[i].z - wp[i - 1].z);
        if (acc >= 4) { ahead = wp[i]; break; }
      }
      tx = ahead.x; tz = ahead.z;
    }
    const ddx = tx - p.pos.x, ddz = tz - p.pos.z;
    if (Math.abs(ddx) + Math.abs(ddz) > 0.02) p.yaw = Math.atan2(-ddx, -ddz);
    await new Promise((r) => requestAnimationFrame(r));

    const moved = Math.hypot(o.x - lastOrb.x, o.z - lastOrb.z);
    const dNow = Math.hypot(o.x - p.pos.x, o.z - p.pos.z);
    // 只有"玩家在走 + 光球在 12.5m 内"才算异常停住（玩家站着不动时它本来就该等）
    if (dNow < 12.5 && moved < 0.05 && speed > 0.5) orbStillT += 1 / 60; else orbStillT = 0;
    if (orbStillT > 2.0 && stillEvents.length < 5) stillEvents.push({ t: +(f / 60).toFixed(1), d: +dNow.toFixed(1), state: st.state });
    lastOrb = { x: o.x, z: o.z };
    if (dNow > maxDist) maxDist = dNow;
    if (dNow < minDist) minDist = dNow;
    if (speed > 0.5) { movingSamples++; if (dNow < 3.0 || dNow > 12.0) outRange++; }
    const floor = Math.round(p.feet / 4.2);
    if (floor < minFloor) { minFloor = floor; floorSeq.push(floor); }
    if (f % 30 === 0) samples.push({ t: +(f / 60).toFixed(1), d: +dNow.toFixed(2), floor, ox: +o.x.toFixed(1), oz: +o.z.toFixed(1), oy: +o.y.toFixed(2), st: st.state, px: +p.pos.x.toFixed(1), pz: +p.pos.z.toFixed(1) });
  }
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
  const phaseA = {
    seconds: FRAMES / 60, stillEvents, floorSeq, minFloor, floorDrops: floorSeq[0] - minFloor,
    maxDist: +maxDist.toFixed(2), minDist: +minDist.toFixed(2),
    inRange: movingSamples ? (movingSamples - outRange) / movingSamples : 0,
    stairCols, samples: samples.length, final: { px: +T.player.pos.x.toFixed(1), pz: +T.player.pos.z.toFixed(1), py: +T.player.feet.toFixed(2), beat: T.narrative.beat, nstate: T.narrative.state },
  };

  // ---- B. 电量 1% + 走进任意楼梯：连续 3 次触发 trip ----
  const tripTries = [];
  const narr = T.narrative;
  let count = 0;
  const orig = narr.triggerTrip.bind(narr);
  narr.triggerTrip = (reason) => { count++; return orig(reason); };
  T.story.battery = 1; T.story.dead = false;
  for (let trial = 0; trial < 3; trial++) {
    count = 0;
    T.narrative.state = 0; T.narrative.beat = 0;
    T.input.keysEnabled = true; T.input.enabled = true;
    T.beacon.st.tripFired = false; T.beacon._tripLogged = false;
    T.narrative._tripLatched = false;
    T.story.battery = 1; T.story.dead = false;
    const floors = [3, 2, 1];
    const f = floors[trial];
    let colX = null;
    for (let cx = -20; cx <= 20 && colX === null; cx++) {
      const rec = T.world.chunks.get(cx + ',0,' + f);
      if (rec && rec.type === 'stair') colX = (cx + 0.5) * 24;
    }
    T.setPose(colX, f * 4.2, 12 + 2.2, Math.PI, 0);
    await T.waitFrames(30);
    tripTries.push({ trial, floor: f, trips: count, state: T.narrative.state, isOnStairs: T.world.isOnStairs(T.player.pos.x, T.player.pos.z, T.player.feet) });
  }
  return { phaseA, tripTries };
});
await page.screenshot({ path: path.join(OUT, 'final.png') });

const A = run.phaseA;
console.log('PHASE-A', JSON.stringify({ seconds: A.seconds, floorSeq: A.floorSeq, minFloor: A.minFloor, maxDist: A.maxDist, minDist: A.minDist, inRange: A.inRange, stillEvents: A.stillEvents.slice(0, 3), stairCols: A.stairCols, final: A.final }));
console.log('TRIPS', JSON.stringify(run.tripTries));
check('A 连续跟随 3 分钟：光球没有"停止 >2s"（玩家在 12m 内时）', A.stillEvents.length === 0, JSON.stringify(A.stillEvents.slice(0, 3)));
check('B 至少下了 3 层楼', A.floorDrops >= 3, `floorSeq=${A.floorSeq.join('→')}`);
check('C 全程跟随距离 3–12m（≥90% 采样）', A.inRange >= 0.9, `min=${A.minDist} max=${A.maxDist} inRange=${(100 * A.inRange).toFixed(1)}%`);
const trips = run.tripTries.filter((t) => t.trips >= 1 && t.state === 3).length;
check('D 电量 1% 走进楼梯 → trip，连续 3 次都触发', trips === 3 && run.tripTries.every((t) => t.isOnStairs), JSON.stringify(run.tripTries));

console.log('\n===== orb-follow (infinite-down bot) =====');
for (const l of LINES) console.log(l);
console.log('PAGEERRORS:', errs.length ? errs.slice(0, 3).join(' | ') : 'none');
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ run, errs, fails: FAILS }, null, 1));
await browser.close();
if (FAILS.length || errs.length) { console.log(`\nRESULT: FAIL (${FAILS.length})`); process.exit(1); }
console.log('\nRESULT: PASS');
