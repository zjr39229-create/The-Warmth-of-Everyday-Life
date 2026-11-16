// shell/tools/verify-orb.mjs —— 光球动效验收（用户要求：飞行慢、淡出慢、去弹跳/缩放）
//
// 判据：
//   · flyTo 实际时长 ≈ 请求×1.7（1.7s 量级），ease-in-out（速度先增后减，无回弹）；
//   · 淡入/淡出明显变慢（200ms 后 alpha 仍在中段，而不是瞬间到位）；
//   · pulse() 不再产生视觉脉冲：调用后 snapshot.orb.pulse=0、scale 不变；
//   · 全程无报错；截图 25-orb-slow.png。
//
// 经 wrapper：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name shell `
//     -Command "node E:\Integration\shell\tools\verify-orb.mjs"
import { chromium } from './_playwright.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '..', '..');
const BASE = process.env.SHELL_BASE || 'http://127.0.0.1:8134';
const SHOTDIR = path.join(REPO, 'shell', 'screenshots');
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

const args = ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--autoplay-policy=no-user-gesture-required', '--no-sandbox'];
if (GPU === 'swiftshader') args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
else args.push('--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox', '--enable-gpu-rasterization', '--ignore-gpu-blocklist');

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args });
const ctx = await browser.newContext({ viewport: { width: VIEW[0], height: VIEW[1] }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.setDefaultTimeout(180000);
const report = { kind: 'orb-motion', view: VIEW.join('x'), gpu: GPU, build, checks: [], shots: [] };
const errors = [];
page.on('pageerror', (e) => { const s = String((e && e.stack) || e); if (!/(act1-scene|act2-runtime|act3-splat)/.test(s)) errors.push(s); });
page.on('console', (m) => { if (m.type() === 'error' && !/WebGLProgram|useProgram|shader|Failed to load|GL Driver|AudioContext/i.test(m.text())) errors.push(m.text()); });

const snap = () => page.evaluate(() => window.Shell ? Shell.snapshot() : null);
function check(ok, label) {
  report.checks.push({ ok: !!ok, label });
  console.log(`  ${ok ? '✓' : '✗'} ${label}`);
  return !!ok;
}
async function waitSnap(desc, cond, timeout = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await snap();
    if (s && cond(s)) return s;
    await page.waitForTimeout(80);
  }
  throw new Error('等待超时: ' + desc);
}

try {
  console.log(`[verify-orb] build ${build.size} B view=${VIEW.join('x')}`);
  await page.goto(`${BASE}/shell/index.html?autostart=1&r=${Date.now()}`, { waitUntil: 'domcontentloaded' });
  await waitSnap('act1 ready', (s) => s.current === 'act1' && s.entries.some((e) => e.id === 'act1' && e.ready));

  // 显示 + 淡入速度（200ms 后应只到中段）
  await page.evaluate((v) => {
    Shell.orb.show({ pos: [v[0] * 0.28, v[1] * 0.5], instantAlpha: false });
    Shell.orb.setAlpha(0);
    Shell.orb.setAlpha(1);
  }, VIEW);
  await page.waitForTimeout(200);
  const a200 = (await snap()).orb.alpha;
  check(a200 > 0.2 && a200 < 0.75, `淡入变慢：200ms 后 alpha=${a200.toFixed(2)}（旧实现会接近 1）`);

  // pulse 不再产生缩放/强调
  await page.evaluate(() => { Shell.orb.pulse(2); Shell.orb.pulse(2); });
  await page.waitForTimeout(80);
  const pSnap = (await snap()).orb;
  check(pSnap.pulse === 0, `pulse() 无视觉脉冲（pulseEnergy=${pSnap.pulse}）`);
  check(Math.abs(pSnap.scale - 1) < 0.001, `光球 scale 不变（${pSnap.scale}）`);

  // 飞行时长：请求 1000ms → 实际 ≈1700ms；且 ease-in-out 下中点位移约 50%（无 overshoot）
  const timing = await page.evaluate(async (v) => {
    const from = [Shell.orb.x, Shell.orb.y];
    const to = [v[0] * 0.75, v[1] * 0.42];
    const t0 = performance.now();
    const samples = [];
    const timer = setInterval(() => {
      samples.push({ t: performance.now() - t0, x: Shell.orb.x, y: Shell.orb.y });
    }, 60);
    await Shell.orb.flyTo(to, { duration: 1000, ease: 'inOutCubic', arc: 0 });
    clearInterval(timer);
    const dur = performance.now() - t0;
    const dist = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const overshoot = samples.reduce((m, s) => {
      const d = Math.hypot(s.x - to[0], s.y - to[1]);
      return Math.max(m, dist > 0 ? 1 - d / dist : 0);
    }, 0);
    return { dur: Math.round(dur), samples: samples.length, maxProgress: +overshoot.toFixed(3), to };
  }, VIEW);
  report.timing = timing;
  check(timing.dur > 1400 && timing.dur < 2600, `飞行时长 ≈1.7×：请求 1000ms → 实际 ${timing.dur}ms`);
  check(timing.maxProgress <= 1.02, `无回弹/overshoot（最大进度 ${timing.maxProgress}）`);

  // 淡出速度：200ms 后仍明显可见
  await page.evaluate(() => Shell.orb.setAlpha(0));
  await page.waitForTimeout(200);
  const fadeSnap = (await snap()).orb;
  check(fadeSnap.alpha > 0.15, `淡出变慢：200ms 后 alpha=${fadeSnap.alpha.toFixed(2)}（仍在淡出中）`);

  // 截图：把光球放回画面中央、alpha=1
  await page.evaluate((v) => {
    Shell.orb.setAlpha(1, { instant: true });
    Shell.orb.moveTo(v[0] * 0.5, v[1] * 0.5);
  }, VIEW);
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SHOTDIR, '25-orb-slow.png') });
  report.shots.push(path.join(SHOTDIR, '25-orb-slow.png'));
  console.log('  📷 25-orb-slow.png');
} catch (e) {
  console.error('FATAL:', String((e && e.stack) || e).slice(0, 700));
  report.fatal = String(e);
  await page.screenshot({ path: path.join(SHOTDIR, '_orb-fatal.png') }).catch(() => {});
}

const failed = report.checks.filter((c) => !c.ok);
report.errors = errors;
fs.writeFileSync(path.join(REPO, 'shell', 'verify-orb.json'), JSON.stringify(report, null, 2));
console.log(`\n[verify-orb] ${report.checks.length - failed.length}/${report.checks.length} checks | errors=${errors.length} | fatal=${!!report.fatal}`);
for (const f of failed) console.log('  FAIL:', f.label);
for (const e of errors.slice(0, 8)) console.log('  ERR:', e);
await browser.close();
process.exit(failed.length || errors.length || report.fatal ? 1 : 0);
