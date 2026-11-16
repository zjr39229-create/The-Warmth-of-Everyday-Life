// shell/tools/verify-auto.mjs —— 剧情驱动模式验收（模拟场景 postMessage，不依赖 act1 真实接线）
//
// 验收点：
//   1) ?auto=1（默认）下，收到 {type:'transition',payload:{to,next,duration,hold}} 自动起纯色 → 换幕 → 揭开
//   2) 收到 {type:'end'} 自动黑场收尾
//   3) 黑场等待期间目标幕的 iframe 始终 opacity:0（加载 UI 被纯色盖住），全程无加载条
//   4) 转场忙时连续两条 transition 会排队，按顺序执行
//   5) ?auto=0 时忽略场景消息（保持脚本/dev 控制）
//   6) 加载→activate 期间 webglcontextlost=0
//
// 经 wrapper（640×360 + GPU）：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name shell `
//     -Command "node E:\Integration\shell\tools\verify-auto.mjs"
import { chromium } from './_playwright.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.SHELL_BASE || 'http://127.0.0.1:8134';
const OUT = process.env.SHELL_OUT || path.resolve(here, '..');
const VIEW = (process.env.SHELL_VIEW || '640x360').split('x').map(Number);
const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const GPU = process.env.GPU || 'd3d11';

const args = [
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
  '--autoplay-policy=no-user-gesture-required',
  '--no-sandbox',
];
if (GPU === 'swiftshader') args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
else args.push('--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox', '--enable-gpu-rasterization', '--ignore-gpu-blocklist');

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args });
const ctx = await browser.newContext({ viewport: { width: VIEW[0], height: VIEW[1] }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.setDefaultTimeout(120000);

const report = { view: VIEW.join('x'), gpu: GPU, checks: [], samples: {}, contextLoss: {} };
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !/WebGLProgram|useProgram|shader|Failed to load resource|GL Driver/i.test(m.text())) errors.push(m.text()); });

const snap = () => page.evaluate(() => (window.Shell ? Shell.snapshot() : null));
function check(ok, label) {
  report.checks.push({ ok: !!ok, label });
  console.log(`  ${ok ? '✓' : '✗'} ${label}`);
  return !!ok;
}
async function waitSnap(desc, cond, timeout = 90000, interval = 60) {
  const t0 = Date.now();
  const samples = [];
  while (Date.now() - t0 < timeout) {
    const s = await snap();
    if (s) samples.push(s);
    if (s && cond(s)) {
      console.log(`    · ${desc} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
      return { s, samples };
    }
    await page.waitForTimeout(interval);
  }
  throw new Error('等待超时: ' + desc);
}
function sceneMsg(type, payload, act = 'act1') {
  return page.evaluate(
    ([t, p, a]) => window.postMessage({ v: 1, type: t, act: a, seq: 1, payload: p }, '*'),
    [type, payload, act]
  );
}
/** 分析：目标幕在成为 current 之前，iframe 不能以 opacity:1 出现（否则会露加载条） */
function analyzeLoadingVisibility(samples, target) {
  let violation = null;
  let minWash = 1;
  let sawLoading = false;
  for (const s of samples) {
    const e = s.entries.find((x) => x.id === target);
    if (!e) continue;
    if (!e.ready) sawLoading = true;
    if (s.current !== target) {
      minWash = Math.min(minWash, s.wash.opacity);
      if (e.opacity === '1' && !e.ready) violation = { opacity: e.opacity, ready: e.ready, wash: s.wash.opacity };
    }
  }
  return { violation, minWashWhileTargetNotCurrent: minWash, sawLoading };
}

try {
  // ---------------------------------------------------------------- auto=1（默认）
  await page.goto(`${BASE}/shell/index.html?autostart=1&r=${Date.now()}`, { waitUntil: 'domcontentloaded' });
  const { s: s1 } = await waitSnap('act1 ready', (s) => s.current === 'act1' && s.entries.some((e) => e.id === 'act1' && e.ready));
  check(s1.auto === true && s1.readySoftMs === 5000, `默认 auto=1（readySoftMs=${s1.readySoftMs}）`);
  report.contextLoss.afterAct1 = s1.contextLoss;
  check(s1.contextLoss.total === 0, `act1 加载→activate webglcontextlost=0（实测 ${s1.contextLoss.total}）`);

  // 连续两条 transition：第二条应在第一条忙时排队
  await sceneMsg('transition', { to: 'black', duration: 600, hold: 150, next: 'act2' }, 'act1');
  await page.waitForTimeout(120); // 确保第一条已进入 busy
  await sceneMsg('transition', { to: 'white', duration: 600, hold: 100, next: 'act3' }, 'act2');

  const { s: s2, samples: sm2 } = await waitSnap('剧情消息 → act2', (s) => s.current === 'act2', 90000);
  check(s2.current === 'act2', '收到 transition 自动切到 act2');
  const a2 = analyzeLoadingVisibility(sm2, 'act2');
  check(!a2.violation, `黑场等待期间 act2 iframe 未以 opacity:1 露出（min wash=${a2.minWashWhileTargetNotCurrent.toFixed(2)}）`);
  check(s2.contextLoss.total === 0, 'act1→act2 期间 webglcontextlost=0');
  report.samples.act2Transition = { samples: sm2.length, ...a2 };

  const { s: s3, samples: sm3 } = await waitSnap('排队消息 → act3', (s) => s.current === 'act3', 90000);
  check(s3.current === 'act3', '忙时排队的第二条 transition 被执行（白场 → act3）');
  const a3 = analyzeLoadingVisibility(sm3, 'act3');
  check(!a3.violation, `黑场等待期间 act3 iframe 未以 opacity:1 露出（min wash=${a3.minWashWhileTargetNotCurrent.toFixed(2)}）`);
  check(s3.contextLoss.total === 0, 'act2→act3 期间 webglcontextlost=0');
  report.samples.act3Transition = { samples: sm3.length, ...a3 };

  // end 消息
  await sceneMsg('end', {}, 'act3');
  const { s: s4 } = await waitSnap('end → 黑场停住', (s) => s.wash.opacity > 0.99 && !s.wash.busy, 30000);
  check(s4.wash.opacity > 0.99 && s4.current === 'act3', '收到 end 自动黑场收尾');
  report.contextLoss.final = s4.contextLoss;
  await page.screenshot({ path: path.join(OUT, 'screenshots', '15-auto-end-black.png') });
  console.log('  📷 15-auto-end-black.png');
  await page.close();

  // ---------------------------------------------------------------- auto=0
  const p0 = await ctx.newPage();
  p0.setDefaultTimeout(120000);
  await p0.goto(`${BASE}/shell/index.html?autostart=1&auto=0&r=${Date.now()}`, { waitUntil: 'domcontentloaded' });
  const s0 = await (async () => {
    const t0 = Date.now();
    while (Date.now() - t0 < 90000) {
      const s = await p0.evaluate(() => (window.Shell ? Shell.snapshot() : null));
      if (s && s.current === 'act1' && s.entries.some((e) => e.id === 'act1' && e.ready)) return s;
      await p0.waitForTimeout(80);
    }
    throw new Error('auto=0 页面 act1 未就绪');
  })();
  check(s0.auto === false, '?auto=0 报告 auto=false');
  await p0.evaluate(() => window.postMessage({ v: 1, type: 'transition', act: 'act1', seq: 1, payload: { to: 'black', next: 'act2' } }, '*'));
  await p0.waitForTimeout(2500);
  const s0b = await p0.evaluate(() => Shell.snapshot());
  check(s0b.current === 'act1' && !s0b.busy, '?auto=0 忽略 transition（仍停 act1）');
  await p0.close();
} catch (e) {
  console.error('FATAL:', String(e && e.stack ? e.stack : e).slice(0, 700));
  report.fatal = String(e);
}

const failed = report.checks.filter((c) => !c.ok);
report.errors = errors;
report.shellErrors = errors;
fs.writeFileSync(path.join(OUT, 'verify-auto.json'), JSON.stringify(report, null, 2));
console.log(`\n[verify-auto] checks ${report.checks.length - failed.length}/${report.checks.length} passed | errors=${errors.length} | fatal=${!!report.fatal}`);
for (const f of failed) console.log('  FAIL:', f.label);
for (const e of errors.slice(0, 10)) console.log('  ERR:', e);

await browser.close();
process.exit(failed.length || errors.length || report.fatal ? 1 : 0);
