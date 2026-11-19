// 光球视觉取证 / 性能采样（浏览器，1280×720 dGPU；必须走全局浏览器锁）。
//
// 产出（落 .tmp/orb-shots/）：
//   01-corridor.png        走廊（黄昏暖白）——光球悬停在前方
//   02-stair-entry.png     楼梯口——光球在梯段/楼梯口
//   03-night.png           夜间（t≈110s）——光球变暗金
//   04-overlay-on.png      后置绘制 ON（DOF 对焦在手机附近，光球仍清晰）
//   05-overlay-off.png     后置绘制 OFF（对照：被 DOF 糊）
//   report.json            截图参数 + orb.path/walkPath 快照 + 帧时间（p50/p95/平均 fps）+ GPU/chrome 负载
//
// 用法（浏览器锁槽内跑；--quick 精简（默认），--perf=秒 控制性能采样时长）：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name orb-shots `
//     -Command "node scenes/act1-phone/act1-scene/test/orb-shots.mjs --html=.tmp/orb.html"
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const htmlArg = (args.find((a) => a.startsWith('--html=')) || '').slice('--html='.length);
const perfArg = (args.find((a) => a.startsWith('--perf=')) || '').slice('--perf='.length);
const PERF_SEC = perfArg ? Math.max(2, Math.min(30, Number(perfArg) || 6)) : 6;
const HTML = htmlArg ? path.resolve(process.cwd(), htmlArg) : path.join(ROOT, '.tmp', 'orb.html');
const OUT = path.join(ROOT, '.tmp', 'orb-shots');
fs.mkdirSync(OUT, { recursive: true });
const URL = 'file:///' + HTML.replace(/\\/g, '/') + '?dpr=1&autoplay=1&phone=0&screen=0';

const t0 = Date.now();
const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.setDefaultTimeout(300000);
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
const warns = [];
page.on('console', (m) => { if (m.type() === 'warning') warns.push(m.text()); });
await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !!window.__TEST && window.__TEST.ready, null, { timeout: 180000 });
await page.waitForFunction(() => !window.__TEST.world || window.__TEST.world.pending() === 0, null, { timeout: 180000 });
const tLoaded = Date.now();

const base = await page.evaluate(() => {
  const T = window.__TEST;
  T.hideUI(); T.skipFade();
  const gl = T.engine.renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return {
    gpu: String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown'),
    size: [T.post.width, T.post.height],
    css: [window.innerWidth, window.innerHeight],
    canonicalOverlayRegistered: !!(T.post && T.post.orbOverlay),
  };
});
base.chromeBaseline = process.env.DSH_CHROME_COUNT ? Number(process.env.DSH_CHROME_COUNT) : null;
base.contended = base.chromeBaseline != null && base.chromeBaseline > 4;

/** 页面内：seek(t) + 放玩家 + 让光球出现并看向它（每帧），等待 settle 帧 */
async function poseAndSettle(p) {
  return page.evaluate(async ({ x, z, feet, t, frames }) => {
    const T = window.__TEST;
    const O = T.orb;
    const P = T.player;
    const frame = () => new Promise((res) => requestAnimationFrame(res));
    if (t != null && typeof T.seek === 'function') T.seek(t);
    if (T.clock && typeof T.clock.pause === 'function') T.clock.pause();
    P.setPose(x, feet, z, P.yaw, 0);
    if (O && typeof O.reseatTo === 'function') O.reseatTo(P);
    O.spawnAhead(P);
    for (let i = 0; i < frames; i++) {
      const dx = O.pos.x - P.pos.x, dz = O.pos.z - P.pos.z, dy = O.pos.y - (P.feet + 1.62);
      const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz) || 1);
      P.yaw = P.targetYaw = yaw; P.pitch = P.targetPitch = pitch;
      await frame();
    }
    return {
      state: O.state,
      pos: { x: +O.pos.x.toFixed(2), y: +O.pos.y.toFixed(2), z: +O.pos.z.toFixed(2) },
      d: +Math.hypot(O.pos.x - P.pos.x, O.pos.y - (P.feet + 1.62), O.pos.z - P.pos.z).toFixed(2),
      sunT: T.env && T.env.sunT, elev: T.env && +T.env.elevation.toFixed(2),
      player: { x: +P.pos.x.toFixed(2), feet: +P.feet.toFixed(2), z: +P.pos.z.toFixed(2) },
      overlay: T.post && T.post.orbOverlay ? T.post.orbOverlay.snapshot() : null,
    };
  }, p);
}

const shots = {};
shots.corridor = await poseAndSettle({ x: -12, z: 12, feet: 3 * 4.2, t: 20, frames: 70 });
await page.screenshot({ path: path.join(OUT, '01-corridor.png') });

shots.stair = await poseAndSettle({ x: (7 + 0.5) * 24 - 6, z: 12, feet: 2 * 4.2, t: 60, frames: 110 });
await page.screenshot({ path: path.join(OUT, '02-stair-entry.png') });

shots.night = await poseAndSettle({ x: -12, z: 12, feet: 1 * 4.2, t: 110, frames: 70 });
await page.screenshot({ path: path.join(OUT, '03-night.png') });

// ---- overlay 开/关对比：DOF 对焦手机 0.2m，光球在 6–10m ----
const overlayInfo = await page.evaluate(async () => {
  const T = window.__TEST;
  const O = T.orb;
  const P = T.player;
  const frame = () => new Promise((res) => requestAnimationFrame(res));
  if (typeof T.seek === 'function') T.seek(30);
  if (T.clock && typeof T.clock.pause === 'function') T.clock.pause();
  P.setPose(-12, 4 * 4.2, 12, P.yaw, 0);
  O.reseatTo(P); O.spawnAhead(P);
  for (let i = 0; i < 120; i++) {
    const dx = O.pos.x - P.pos.x, dz = O.pos.z - P.pos.z, dy = O.pos.y - (P.feet + 1.62);
    P.yaw = P.targetYaw = Math.atan2(-dx, -dz);
    P.pitch = P.targetPitch = Math.atan2(dy, Math.hypot(dx, dz) || 1);
    await frame();
  }
  // 模拟"手机举起"：DOF 对焦 0.2m（光球必被糊）
  T.post.dof.focusDistance = 0.2;
  T.post.dof.strength = 0.02;
  T.post.dof.maxCoc = 0.014;
  O.setOverlayEnabled(true);
  if (T.post && typeof T.post.setOrbOverlay === 'function') T.post.setOrbOverlay(O.overlay);
  for (let i = 0; i < 10; i++) await frame();
  return {
    d: +Math.hypot(O.pos.x - P.pos.x, O.pos.z - P.pos.z).toFixed(2),
    state: O.state,
    dof: { focus: T.post.dof.focusDistance, strength: T.post.dof.strength, maxCoc: T.post.dof.maxCoc },
    overlayOn: O.overlay.snapshot(),
  };
});
await page.screenshot({ path: path.join(OUT, '04-overlay-on.png') });
const overlayOff = await page.evaluate(async () => {
  const T = window.__TEST;
  const O = T.orb;
  const frame = () => new Promise((res) => requestAnimationFrame(res));
  O.setOverlayEnabled(false);
  if (T.post && typeof T.post.setOrbOverlay === 'function') T.post.setOrbOverlay(null);
  for (let i = 0; i < 10; i++) await frame();
  return { overlayOff: O.overlay.snapshot(), postOverlay: T.post ? !!T.post.orbOverlay : null };
});
await page.screenshot({ path: path.join(OUT, '05-overlay-off.png') });
// 恢复
await page.evaluate(() => {
  const T = window.__TEST;
  if (T.orb) T.orb.setOverlayEnabled(true);
  if (T.post && typeof T.post.setOrbOverlay === 'function' && T.orb) T.post.setOrbOverlay(T.orb.overlay);
});

// ---- orb.path / walkPath 快照（兼容面 + 滚动窗口） ----
const apiSnap = await page.evaluate(async () => {
  const T = window.__TEST;
  const O = T.orb;
  const frame = () => new Promise((res) => requestAnimationFrame(res));
  if (typeof T.seek === 'function') T.seek(75);
  if (T.clock && typeof T.clock.pause === 'function') T.clock.pause();
  P0: {
    const P = T.player;
    P.setPose(-12, 2 * 4.2, 12, P.yaw, 0);
    O.reseatTo(P); O.spawnAhead(P);
  }
  for (let i = 0; i < 40; i++) await frame();
  const wp = O.walkPath || [];
  const path = O.path || [];
  const bwp = T.beacon.walkPath || [];
  const route = O._route || null;
  let maxStep = 0;
  for (let i = 1; i < bwp.length; i++) {
    maxStep = Math.max(maxStep, Math.hypot(bwp[i].x - bwp[i - 1].x, bwp[i].y - bwp[i - 1].y, bwp[i].z - bwp[i - 1].z));
  }
  return {
    pathLen: path.length, pathFirst: path[0] || null, pathLast: path[path.length - 1] || null,
    walkPathLen: wp.length, walkPathMaxStep: +maxStep.toFixed(3),
    beaconWalkPathLen: bwp.length,
    routePoints: route && route.points ? route.points.length : null,
    routeLength: route && Number.isFinite(route.length) ? +route.length.toFixed(2) : null,
    snapshot: O.snapshot(),
    beaconPos: { x: +T.beacon.pos.x.toFixed(2), y: +T.beacon.pos.y.toFixed(2), z: +T.beacon.pos.z.toFixed(2) },
    beaconSt: { state: T.beacon.st.state, fstate: T.beacon.st.fstate },
  };
});

// ---- 性能采样（真实 rAF 短窗；镜头 = 三层走廊夜前黄昏，含光球+overlay） ----
const perf = await page.evaluate(async (sec) => {
  const T = window.__TEST;
  const frame = () => new Promise((res) => requestAnimationFrame(res));
  if (typeof T.seek === 'function') T.seek(60);
  if (T.clock && typeof T.clock.pause === 'function') T.clock.pause();
  const P = T.player;
  P.setPose(-12, 3 * 4.2, 12, P.yaw, 0);
  if (T.orb) { T.orb.reseatTo(P); T.orb.spawnAhead(P); }
  await frame(); await frame();
  const start = performance.now();
  const dts = [];
  let last = start;
  while (performance.now() - start < sec * 1000) {
    await frame();
    const n = performance.now();
    dts.push(n - last);
    last = n;
  }
  dts.sort((a, b) => a - b);
  const pct = (p) => dts[Math.min(dts.length - 1, Math.floor(dts.length * p))];
  const avg = dts.reduce((a, b) => a + b, 0) / Math.max(1, dts.length);
  return {
    frames: dts.length, avgMs: +avg.toFixed(2), p50Ms: +pct(0.5).toFixed(2), p95Ms: +pct(0.95).toFixed(2), p99Ms: +pct(0.99).toFixed(2),
    avgFps: +(1000 / avg).toFixed(1), p50Fps: +(1000 / pct(0.5)).toFixed(1), p95Fps: +(1000 / pct(0.95)).toFixed(1),
    perf: T.getPerf ? T.getPerf() : null,
    orb: T.orb ? T.orb.snapshot() : null,
  };
}, PERF_SEC);

const report = {
  generatedAt: new Date().toISOString(),
  html: HTML,
  loadMs: tLoaded - t0,
  totalMs: Date.now() - t0,
  pageErrors: errs,
  warnings: warns.slice(0, 10),
  base,
  shots,
  overlayCompare: { on: overlayInfo, off: overlayOff },
  api: apiSnap,
  perf,
};
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));

console.log('SHOTS ' + JSON.stringify({ corridor: shots.corridor, stair: shots.stair, night: shots.night }));
console.log('OVERLAY ' + JSON.stringify(report.overlayCompare));
console.log('API ' + JSON.stringify({ pathLen: apiSnap.pathLen, walkPathLen: apiSnap.walkPathLen, walkPathMaxStep: apiSnap.walkPathMaxStep, routePoints: apiSnap.routePoints, routeLength: apiSnap.routeLength, beaconSt: apiSnap.beaconSt, state: apiSnap.snapshot.state, serial: apiSnap.snapshot.serial }));
console.log('PERF ' + JSON.stringify({ gpu: base.gpu, size: base.size, contended: base.contended, chromeBaseline: base.chromeBaseline, avgFps: perf.avgFps, p50Fps: perf.p50Fps, p95Fps: perf.p95Fps, p99Ms: perf.p99Ms, calls: perf.perf && perf.perf.calls, tris: perf.perf && perf.perf.triangles }));
console.log('TIMING loadMs=' + (tLoaded - t0) + ' totalMs=' + (Date.now() - t0));
console.log('PAGEERRORS:', errs.length ? errs.slice(0, 3).join(' | ') : 'none');
console.log('SCREENSHOTS:', fs.readdirSync(OUT).filter((f) => f.endsWith('.png')).join(', '));
await browser.close();
const pass = errs.length === 0 && perf.avgFps >= 30 && apiSnap.walkPathMaxStep <= 1.2;
console.log(pass ? 'RESULT: PASS' : 'RESULT: FAIL');
process.exit(pass ? 0 : 1);
