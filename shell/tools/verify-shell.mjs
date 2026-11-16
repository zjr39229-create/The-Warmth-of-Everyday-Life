// shell/tools/verify-shell.mjs — 外壳验收（三幕接力 + 转场 + 光球跨幕 + 圆环），输出截图
//
// 运行（必须经 _work/tools/run-browser-test.ps1 串行 + 钉核；视口默认 640×360）：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name shell `
//     -Command "node E:\Integration\shell\tools\verify-shell.mjs"
//
// 依赖：playwright-core（装在仓库外，不污染仓库）。解析顺序：
//   1) 环境变量 PLAYWRIGHT_CORE = playwright-core 的目录或 index.js 路径
//   2) %TEMP%\shell-verify\node_modules\playwright-core（本机临时安装）
//   3) 常规 require('playwright-core')（NODE_PATH / 当前目录 node_modules）
//
// 环境变量：
//   SHELL_BASE   静态服务地址，默认 http://127.0.0.1:8134（serve.ps1 默认端口）
//   SHELL_OUT    截图目录，默认 shell/screenshots
//   SHELL_VIEW   "640x360"（默认）| "1280x720"
//   CHROME       Chrome 可执行文件，默认 Windows 常见路径
//   GPU          "d3d11"（默认，独显快）| "swiftshader"（无 GPU 机器兜底）
//
// 注意：
//   · 外壳 iframe 里是真实三幕渲染，单次截图 = 同时跑 act1 WebGL / act2 点云，很重。
//   · 全程只截静态帧，不做录帧；结束必 close()。
//   · 页面里会自检 WEBGL_debug_renderer_info：d3d11 模式下 renderer 不含 NVIDIA 会告警（防静默回退集显）。
//   · 本脚本会重新生成 shell/screenshots/00..13；00 起始页单独开一页拍。

import { chromium } from './_playwright.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.SHELL_BASE || 'http://127.0.0.1:8134';
const OUT = process.env.SHELL_OUT || path.resolve(here, '..', 'screenshots');
const VIEW = (process.env.SHELL_VIEW || '640x360').split('x').map(Number);
const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const GPU = process.env.GPU || 'd3d11';
fs.mkdirSync(OUT, { recursive: true });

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

const logs = [];
const errors = [];
const sceneErrs = [];
const http404 = [];
const report = { viewport: VIEW.join('x'), gpu: GPU, shots: [], snapshots: {}, notes: [] };

function attach(p) {
  p.setDefaultTimeout(180000);
  p.on('console', (m) => {
    const t = `[${m.type()}] ${m.text()}`;
    logs.push(t);
    if (m.type() !== 'error') return;
    const url = (m.location && m.location().url) || '';
    if (/(act1-scene|act2-runtime|act3-splat)/i.test(url)) sceneErrs.push(t + ` @${url}`);
    else errors.push(t);
  });
  p.on('pageerror', (e) => {
    const stack = String((e && e.stack) || '');
    const t = '[pageerror] ' + String(e);
    logs.push(t);
    if (/(act1-scene|act2-runtime|act3-splat)/i.test(stack)) sceneErrs.push(t + ' @scene');
    else errors.push(t);
  });
  p.on('response', (r) => {
    if (r.status() >= 400) http404.push(`[http ${r.status()}] ${r.url()}`);
  });
}

const snap = (p) => p.evaluate(() => (window.Shell ? Shell.snapshot() : null));

// GPU 自检：d3d11 模式下必须看到 NVIDIA，否则打印告警（防静默回退集显/SwiftShader）
async function gpuInfo(p) {
  return p.evaluate(() => {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return { renderer: 'NO-WEBGL', vendor: '' };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : '',
    };
  });
}

async function waitFor(p, desc, fn, timeout = 180000) {
  const t0 = Date.now();
  await p.waitForFunction(fn, null, { timeout, polling: 150 });
  console.log(`  ✓ ${desc} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  report.notes.push(`wait ${desc} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
async function shot(p, name) {
  const file = path.join(OUT, name);
  await p.screenshot({ path: file });
  report.shots.push(file);
  console.log('  📷 ' + name);
}
async function waitFrame(p, re, timeout = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    for (const f of p.frames()) if (re.test(f.url())) return f;
    await p.waitForTimeout(120);
  }
  throw new Error('frame not found: ' + re);
}

// ---------------------------------------------------------------- 00 起始页
console.log(`[shell-verify] base=${BASE} out=${OUT} view=${VIEW.join('x')} gpu=${GPU}`);
let page = await ctx.newPage();
attach(page);
try {
  await page.goto(`${BASE}/shell/index.html?r=${Date.now()}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  const boot = await snap(page);
  if (!boot) throw new Error('window.Shell 不存在：shell.js 没跑起来');
  const gpu = await gpuInfo(page);
  console.log(`[gpu] ${gpu.renderer}`);
  report.renderer = gpu;
  if (GPU !== 'swiftshader' && !/NVIDIA/i.test(gpu.renderer)) {
    console.warn('⚠ GPU 警告：renderer 不含 NVIDIA，可能静默回退到集显/SwiftShader');
    report.gpuWarning = true;
  }
  await shot(page, '00-startcard.png');
  await page.close();

  // ---------------------------------------------------------------- 正式流程（清爽模式，无 dev UI）
  page = await ctx.newPage();
  attach(page);
  await page.goto(`${BASE}/shell/index.html?autostart=1&r=${Date.now()}`, { waitUntil: 'domcontentloaded' });
  await waitFor(page, 'act1 ready + 起始页退场', () => {
    const s = window.Shell && Shell.snapshot();
    const card = document.getElementById('startcard');
    return s && s.current === 'act1' && s.entries.some((e) => e.id === 'act1' && e.ready) &&
      card && getComputedStyle(card).display === 'none';
  });

  // 验收（lead 要求）：加载→activate 期间 webglcontextlost 必须为 0
  const s1 = await snap(page);
  report.contextLoss = { afterAct1ReadyAndActivate: s1.contextLoss, sceneUrls: s1.sceneUrls };
  if (s1.contextLoss && s1.contextLoss.total === 0) {
    console.log('  ✓ webglcontextlost=0（加载 → activate 期间）');
  } else {
    console.warn('  ⚠ 加载→activate 期间出现 webglcontextlost:', JSON.stringify(s1.contextLoss));
    report.notes.push('WARN webglcontextlost during load/activate: ' + JSON.stringify(s1.contextLoss));
  }
  await page.waitForTimeout(600);
  await page.mouse.move(VIEW[0] * 0.6, VIEW[1] * 0.6);
  await shot(page, '01-act1.png');
  report.snapshots.act1 = await snap(page);
  report.audio = report.snapshots.act1.audio;
  report.preloadAtAct1 = report.snapshots.act1.preload;
  console.log(`  · audio: unlocked=${report.audio.unlocked} act=${report.audio.act} nodes=${report.audio.active.length}`);
  console.log(`  · preload@act1: ${JSON.stringify(report.preloadAtAct1 && report.preloadAtAct1.next)}`);

  try {
    const f1 = await waitFrame(page, /act1-scene/);
    const act1Started = await f1.evaluate(() => {
      const s = document.getElementById('start');
      if (!s) return true;
      const cs = getComputedStyle(s);
      return cs.display === 'none' || cs.opacity === '0' || s.classList.contains('gone');
    });
    if (!act1Started) {
      try {
        await f1.click('#enterBtn', { timeout: 15000 });
      } catch (e) {
        // 新构建里 boot 可能还在淡出；兜底用 DOM click（无手势→指针锁可能被拒，但 intro 会播）
        console.log('  ! 常规点击失败，改 DOM click:', String(e).slice(0, 100));
        await f1.evaluate(() => document.getElementById('enterBtn')?.click());
      }
      console.log('  ✓ 点击 act1「点击进入」');
    } else {
      console.log('  ✓ 外壳统一启动：act1 起始层已隐藏（单启动层）');
    }
  } catch (e) {
    console.log('  ! act1 点击失败:', String(e).slice(0, 140));
  }
  await page.waitForTimeout(6500);
  await page.mouse.move(VIEW[0] * 0.48, VIEW[1] * 0.53);
  await shot(page, '02-act1-playing.png');

  // 光球自带动画
  const demoP = page.evaluate(() => Shell.orbDemo());
  await page.waitForTimeout(2600);
  await shot(page, '03-orb-demo-act1.png');
  await demoP;
  await page.waitForTimeout(400);

  // 光球跨幕
  const acrossP = page.evaluate(() => Shell.orbAcrossDemo());
  await waitFor(page, '光球在第一幕出现', () => {
    const s = Shell.snapshot();
    return s.orb.visible && s.orb.alpha > 0.6 && s.wash.opacity < 0.05;
  });
  await page.waitForTimeout(900);
  await shot(page, '04-orb-act1.png');
  await waitFor(page, '黑场盖下来（光球仍在画面上）', () => {
    const s = Shell.snapshot();
    return s.wash.opacity > 0.35 && s.wash.opacity < 0.85;
  });
  await shot(page, '05-orb-into-black.png');
  await waitFor(page, '黑场全实 + 光球在黑里重新亮起', () => {
    const s = Shell.snapshot();
    return s.current === 'act2' && s.wash.opacity > 0.98 && s.orb.alpha > 0.85;
  });
  await page.waitForTimeout(300);
  await shot(page, '06-black-hold-orb.png');
  report.snapshots.blackHold = await snap(page);
  await waitFor(page, 'act2 从黑里揭开 + 光球仍在', () => {
    const s = Shell.snapshot();
    return s.current === 'act2' && s.wash.opacity < 0.25 && s.orb.alpha > 0.5;
  });
  await shot(page, '07-act2-orb-reveal.png');
  await acrossP;
  await page.waitForTimeout(700);
  await page.mouse.move(VIEW[0] * 0.55, VIEW[1] * 0.58);
  await shot(page, '08-act2.png');
  report.snapshots.act2 = await snap(page);
  report.preloadAfterAct2 = report.snapshots.act2.preload;
  console.log(`  · preload: ${JSON.stringify(report.preloadAfterAct2.last)} hitRate=${report.preloadAfterAct2.hitRate}`);
  console.log(`  · audio@act2: act=${report.snapshots.act2.audio.act} nodes=${report.snapshots.act2.audio.active.length}`);
  // 圆环光标局部（跨幕样式一致：act2）
  await page.screenshot({ path: path.join(OUT, '11-cursor-act2.png'), clip: { x: VIEW[0] * 0.4, y: VIEW[1] * 0.35, width: 120, height: 120 } });
  report.shots.push(path.join(OUT, '11-cursor-act2.png'));

  // 白场 → 第三幕
  const go3 = page.evaluate(() => Shell.go('act3', { to: 'white', duration: 1100, hold: 350 }));
  await waitFor(page, '白场全实', () => {
    const s = Shell.snapshot();
    return s.wash.opacity > 0.98 && s.wash.color === 'white';
  });
  await shot(page, '09-white.png');
  await go3;
  await waitFor(page, 'act3 就绪', () => {
    const s = Shell.snapshot();
    return s.current === 'act3' && s.entries.some((e) => e.id === 'act3' && e.ready);
  });
  await page.mouse.move(VIEW[0] * 0.44, VIEW[1] * 0.5);
  await page.waitForTimeout(700);
  await shot(page, '10-act3.png');
  report.snapshots.act3 = await snap(page);
  await page.screenshot({ path: path.join(OUT, '12-cursor-act3.png'), clip: { x: VIEW[0] * 0.3, y: VIEW[1] * 0.3, width: 120, height: 120 } });
  report.shots.push(path.join(OUT, '12-cursor-act3.png'));

  // 黑场结束
  const endP = page.evaluate(() => Shell.endShow());
  await waitFor(page, '黑场结束（保持全黑）', () => Shell.snapshot().wash.opacity > 0.99);
  await page.waitForTimeout(1000);
  await shot(page, '13-end-black.png');
  await endP;
  report.snapshots.end = await snap(page);
  report.contextLoss.final = report.snapshots.end.contextLoss;
  report.preloadFinal = report.snapshots.end.preload;
  console.log(`  · preload final: ${JSON.stringify(report.preloadFinal.last)} hitRate=${report.preloadFinal.hitRate}`);
} catch (e) {
  console.error('FATAL:', String(e && e.stack ? e.stack : e).slice(0, 700));
  report.fatal = String(e);
  await shot(page, '_fatal.png').catch(() => {});
}

// ---------------------------------------------------------------- 汇总
const noise = /WebGLProgram|useProgram|Failed to load resource|GL Driver Message|shader/i;
report.errors = errors;
report.http404 = http404;
report.sceneErrors = errors.filter((e) => noise.test(e)).concat(sceneErrs);
report.shellErrors = errors.filter((e) => !noise.test(e));
report.logs = logs.slice(-100);
fs.writeFileSync(path.join(OUT, '..', 'verify-report.json'), JSON.stringify(report, null, 2));
console.log(`\n[shell-verify] shell errors=${report.shellErrors.length} scene noise=${report.sceneErrors.length} fatal=${!!report.fatal} shots=${report.shots.length}`);
for (const e of report.shellErrors.slice(0, 10)) console.log('  ', e);

await browser.close();
process.exit(report.fatal || report.shellErrors.length ? 2 : 0);
