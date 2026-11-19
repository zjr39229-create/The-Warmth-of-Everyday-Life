// orb-motion 门禁（浏览器）——光球运动的合法性：
//   ① 每帧光球都在**同帧 walkPath** 折线上（只允许沿拓扑一维运动，不穿墙/不悬空）；
//   ② 相邻帧位移 <0.6m；单帧速度无突跳（用 _dbg.vel 与位移估算）；
//   ③ 与玩家距离 2–12m 的帧占比 >85%（含楼梯折叠，阈值按新实现收敛）；
//   ④ 无冻结帧（玩家在走、距离 <10m 时，光球不能连续 1e-4 不动超过 2s）；
//   ⑤ 走过 ≥6 个拓扑节点。
//
// 适配 2026-11-17 新实现（拓扑游标 + gap 状态机 + 角点净空折线）。
// 用法（走全局浏览器锁）：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name orb-motion `
//     -Command "node scenes/act1-phone/act1-scene/test/orb-motion.mjs"
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const HTML = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, '.tmp', 'orb.html');
const OUT = path.join(ROOT, '.tmp', 'orb-motion');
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
  T.setPose(-12.0, 3 * 4.2, 12.0, -Math.PI / 2, 0);
  O.spawnAhead(P);
  await T.waitFrames(30);

  let prev = null, maxOff = 0, maxStep = 0, maxDv = 0;
  let inRange = 0, total = 0, freeze = 0, offViol = 0, stepViol = 0;
  let prevV = 0, dvInit = false, prevOn = true;
  const nodesSeen = new Set();
  const positions = [];
  const FRAMES = 3600;
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
  for (let f = 0; f < FRAMES; f++) {
    // 转向：沿 walkPath 前方 2m（与 fullflow WALK bot 相同前视策略）
    const wpSteer = O.walkPath;
    if (wpSteer && wpSteer.length > 1) {
      let acc = 0, ahead = wpSteer[wpSteer.length - 1];
      for (let i = 1; i < wpSteer.length; i++) {
        acc += Math.hypot(wpSteer[i].x - wpSteer[i - 1].x, wpSteer[i].z - wpSteer[i - 1].z);
        if (acc >= 2) { ahead = wpSteer[i]; break; }
      }
      const dx = ahead.x - P.pos.x, dz = ahead.z - P.pos.z;
      if (Math.abs(dx) + Math.abs(dz) > 0.05) { P.yaw = P.targetYaw = Math.atan2(-dx, -dz); }
    }
    P.pitch = P.targetPitch = 0;
    await frame();
    const dbg = O._dbg || {};
    const orb = O.pos;
    const wpNow = O.walkPath || [];
    const off = wpNow.length > 1 ? distPoly(orb, wpNow) : 0;
    if (off > maxOff) maxOff = off;
    if (off > 0.05) offViol++;
    const dP3 = Math.hypot(orb.x - P.pos.x, orb.y - (P.feet + 1.62), orb.z - P.pos.z);
    const onScreen = (() => {
      // 简单视锥判定（相机矩阵可能未同步，用 yaw 近似）：只用于"从画外进入"的豁免
      const dx = orb.x - P.pos.x, dz = orb.z - P.pos.z;
      const yaw = Math.atan2(-dx, -dz);
      let dy = Math.abs(((yaw - P.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      return dy < Math.PI / 2;
    })();
    if (prev && f > 5) {
      const vi = (typeof dbg.vel === 'number') ? dbg.vel : prevV;
      const step = Math.hypot(orb.x - prev.x, orb.y - prev.y, orb.z - prev.z);
      if (step > maxStep) maxStep = step;
      const dv = dvInit ? Math.abs(vi - prevV) : 0;
      dvInit = true;
      if (dv > maxDv) maxDv = dv;
      if (step > 0.6) {
        if (!prevOn && onScreen) { /* 从画外进入：豁免 */ } else stepViol++;
      }
      const pSpeed = Math.hypot(P.vel.x, P.vel.z);
      if (step < 1e-4 && pSpeed > 0.3 && dP3 < 10) freeze++;
      prevV = vi;
    }
    prev = { x: orb.x, y: orb.y, z: orb.z };
    prevOn = onScreen;
    if (dP3 >= 2 && dP3 <= 12) inRange++;
    total++;
    const cx = Math.floor(P.pos.x / 24);
    for (let df = -1; df <= 1; df++) {
      const f2 = Math.round((P.feet + 0.4) / 4.2) + df;
      const rec = T.world.chunks.get(cx + ',0,' + f2);
      if (!rec || !rec.topo) continue;
      for (const n of rec.topo.nodes) {
        if (Math.hypot(n.x - P.pos.x, n.z - P.pos.z) < 1.5 && Math.abs(n.y - P.feet) < 2.5) nodesSeen.add(n.id);
      }
    }
    if (f % 30 === 0) {
      positions.push({ t: +(f / 60).toFixed(1), px: +P.pos.x.toFixed(2), feet: +P.feet.toFixed(2), pz: +P.pos.z.toFixed(2), ox: +orb.x.toFixed(2), oy: +orb.y.toFixed(2), oz: +orb.z.toFixed(2), d: +dP3.toFixed(2), v: +(dbg.vel || 0).toFixed(2), node: dbg.nodeId || '', state: dbg.presence ? dbg.presence.state : '' });
    }
  }
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
  return {
    maxOff: +maxOff.toFixed(4), maxStep: +maxStep.toFixed(3), maxDv: +maxDv.toFixed(3),
    offViol, stepViol, freeze, inRangeRatio: inRange / Math.max(1, total),
    nodesSeen: [...nodesSeen], feetEnd: +P.feet.toFixed(2), positions,
  };
});
await page.screenshot({ path: path.join(OUT, 'final.png') });
console.log('MOTION ' + JSON.stringify({ ...run, positions: undefined, nodes: run.nodesSeen.length }));
console.log('POSITIONS_JSON ' + JSON.stringify(run.positions));
console.log('PAGEERRORS:', errs.length ? errs.slice(0, 3).join(' | ') : 'none');
console.log('WARNINGS:', warns.slice(0, 3).join(' | ') || 'none');
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ ...run, pageErrors: errs, warnings: warns }, null, 1));
await browser.close();

const checks = [
  ['orb 在 walkPath 上（<0.05m）', run.maxOff < 0.05, String(run.maxOff)],
  ['单帧位移 <0.6m', run.maxStep < 0.6, String(run.maxStep)],
  ['单帧 Δv 无突跳（<0.35）', run.maxDv < 0.35, String(run.maxDv)],
  ['2–12m 帧占比 >85%', run.inRangeRatio > 0.85, String(run.inRangeRatio.toFixed(3))],
  ['无冻结帧', run.freeze === 0, String(run.freeze)],
  ['走过 ≥6 个拓扑节点', run.nodesSeen.length >= 6, String(run.nodesSeen.length)],
  ['无 pageerror', errs.length === 0, errs.slice(0, 2).join(' | ')],
];
for (const [n, ok, v] of checks) console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  [${v}]`);
const pass = checks.every((q) => q[1]);
console.log(pass ? 'RESULT: PASS' : 'RESULT: FAIL');
process.exit(pass ? 0 : 1);
