// shell/tools/verify-camera-live.mjs —— 相机页**真实链路**（act2 `?camera=1`，不模拟事件）
//
// 验：act2 自己进 camera 状态 → 真实 act2-camera-enter/screenRect（含呼吸）→ 外壳取景框对齐 →
//    外壳快门按钮 → act2-shutter（act2 自己接、幂等）→ act2-shot 真实照片 → 外壳存 photo。
// 注意：act2-whiteout / act2-camera-exit 还没发（等 act2 下一步），所以本脚本不验退出。
//
// 经 wrapper：pwsh -File ...run-browser-test.ps1 -Name shell -TimeoutSec 600 `
//   -Command "node E:\Integration\shell\tools\verify-camera-live.mjs"
import { chromium } from './_playwright.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '..', '..');
const BASE = process.env.SHELL_BASE || 'http://127.0.0.1:8134';
const SHOTDIR = path.resolve(here, '..', 'screenshots');
const VIEW = (process.env.SHELL_VIEW || '640x360').split('x').map(Number);
const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const GPU = process.env.GPU || 'd3d11';
const ACT1 = path.join(REPO, 'scenes', 'act1-phone', 'act1-scene', 'index.html');

const build = (() => {
  try {
    const st = fs.statSync(ACT1);
    return { size: st.size, mtime: st.mtime.toISOString(), md5: crypto.createHash('md5').update(fs.readFileSync(ACT1)).digest('hex').toUpperCase() };
  } catch (e) { return { error: String(e) }; }
})();

const args = [
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  '--autoplay-policy=no-user-gesture-required', '--no-sandbox',
];
if (GPU === 'swiftshader') args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
else args.push('--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox', '--enable-gpu-rasterization', '--ignore-gpu-blocklist');

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args });
const ctx = await browser.newContext({ viewport: { width: VIEW[0], height: VIEW[1] }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.setDefaultTimeout(180000);

const report = { kind: 'camera-live', view: VIEW.join('x'), gpu: GPU, build, checks: [], shots: [] };
const errors = [];
page.on('pageerror', (e) => { const s = String((e && e.stack) || e); if (!/(act1-scene|act2-runtime|act3-splat)/.test(s)) errors.push(s); });
page.on('console', (m) => { if (m.type() === 'error' && !/WebGLProgram|useProgram|shader|Failed to load|GL Driver|AudioContext/i.test(m.text())) errors.push(m.text()); });

const snap = () => page.evaluate(() => (window.Shell ? Shell.snapshot() : null));
function check(ok, label) {
  report.checks.push({ ok: !!ok, label });
  console.log(`  ${ok ? '✓' : '✗'} ${label}`);
  return !!ok;
}
async function waitSnap(desc, cond, timeout = 120000, interval = 80) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await snap();
    if (s && cond(s)) {
      console.log(`    · ${desc} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
      return s;
    }
    await page.waitForTimeout(interval);
  }
  throw new Error('等待超时: ' + desc);
}

try {
  console.log(`[camera-live] build: ${build.size} B / md5 ${build.md5} view=${VIEW.join('x')}`);
  // camera=1 会被外壳参数透传白名单拼到 act2 iframe URL
  await page.goto(`${BASE}/shell/index.html?autostart=1&camera=1&hud=0&prompt=0&r=${Date.now()}`, { waitUntil: 'domcontentloaded' });
  await waitSnap('act1 ready', (s) => s.current === 'act1' && s.entries.some((e) => e.id === 'act1' && e.ready));
  await page.evaluate(() => Shell.go('act2', { to: 'black', duration: 400, hold: 0 }));
  await waitSnap('act2 ready', (s) => s.current === 'act2' && s.entries.some((e) => e.id === 'act2' && e.ready));

  const f2 = page.frames().find((f) => /act2-runtime/.test(f.url()));
  if (!f2) throw new Error('找不到 act2 frame');
  const sceneUrl = await page.evaluate(() => Shell.snapshot().sceneUrls.act2);
  check(/camera=1/.test(sceneUrl || ''), `参数透传：act2 URL 含 camera=1（${sceneUrl}）`);

  // 真实 act2 自己进 camera 状态 → 外壳取景 UI
  const sCam = await waitSnap('act2 真实 camera-enter', (s) => s.camera && s.camera.active && s.camera.ui && s.camera.ui.visible, 30000);
  const r1 = sCam.camera.ui.rect;
  const ac1 = r1.w / r1.h;
  console.log(`  DEBUG rect=${JSON.stringify(r1)} aspect=${ac1.toFixed(4)}`);
  check(!!r1 && Math.abs(ac1 - 0.4618) < 0.05, `取景框 aspect≈0.4618（实测 ${ac1.toFixed(4)}，目标 0.4618）`);
  // 与 act2 自己的 screenRect 对照
  const live = await f2.evaluate(() => {
    try {
      const c = window.__act2 && window.__act2.camera;
      if (!c) return null;
      const state = c.state;
      const r = c.screenRect(window.__act2.view);
      const rt = c.rt && c.rt.width ? [c.rt.width, c.rt.height] : (Array.isArray(c.rt) ? c.rt : null);
      return { state, rect: r, aspect: r ? r.w / r.h : null, rt };
    } catch (e) { return { error: String(e) }; }
  });
  check(live && live.state === 'camera', `act2 camera.state=camera（${JSON.stringify(live && live.state)}）`);
  check(!!live && live.rect && Math.abs(live.rect.x - r1.x) < 3 && Math.abs(live.rect.w - r1.w) < 3, `外壳取景框与 act2 screenRect 对齐（外壳 ${JSON.stringify(r1)} vs act2 ${JSON.stringify(live && live.rect)}）`);

  // 呼吸：再等两拍，rect 允许 ±3px 变化，但不应该畸变（aspect 稳定）
  await page.waitForTimeout(900);
  const s2 = await snap();
  const ac2 = s2.camera.ui.rect.w / s2.camera.ui.rect.h;
  check(Math.abs(ac2 - 0.4618) < 0.05, `呼吸后 aspect 仍稳定（${ac2.toFixed(4)}）`);
  await page.screenshot({ path: path.join(SHOTDIR, '21-camera-live.png') });
  report.shots.push(path.join(SHOTDIR, '21-camera-live.png'));
  console.log('  📷 21-camera-live.png');
  report.live = live;

  // 外壳快门 → act2-shutter → act2-shot + 真实照片
  await page.evaluate(() => {
    window.__SHOT_SENT = performance.now();
    Shell.requestCameraShutter();
  });
  const sShot = await waitSnap('真实 act2-shot + 照片', (s) => s.camera && s.camera.shot && s.photo && s.photo.received >= 1, 20000);
  check(sShot.camera.shot, '外壳快门 → act2 收到 act2-shutter → act2-shot（UI 冻结）');
  const photoInfo = sShot.photo.last || {};
  check(sShot.photo.has && (photoInfo.bytes || 0) > 1000, `外壳收到真实照片（bytes=${photoInfo.bytes}）`);
  const camAfter = await f2.evaluate(() => {
    try {
      const c = window.__act2.camera;
      return { state: c.state, frozen: c.frozen };
    } catch (e) { return { error: String(e) }; }
  });
  report.shot = { photo: sShot.photo, camAfter };
  console.log('  DEBUG camAfter=', JSON.stringify(camAfter));
} catch (e) {
  console.error('FATAL:', String(e && e.stack ? e.stack : e).slice(0, 800));
  report.fatal = String(e);
  await page.screenshot({ path: path.join(SHOTDIR, '_camera-live-fatal.png') }).catch(() => {});
}

const failed = report.checks.filter((c) => !c.ok);
report.errors = errors;
fs.writeFileSync(path.join(REPO, 'shell', 'verify-camera-live.json'), JSON.stringify(report, null, 2));
console.log(`\n[camera-live] checks ${report.checks.length - failed.length}/${report.checks.length} passed | shellErrors=${errors.length} | fatal=${!!report.fatal}`);
for (const f of failed) console.log('  FAIL:', f.label);
for (const e of errors.slice(0, 10)) console.log('  ERR:', e);

await browser.close();
process.exit(failed.length || errors.length || report.fatal ? 1 : 0);
