// shell/tools/verify-story.mjs —— 剧情驱动三幕接力验收（真实 act1 postMessage，不模拟、不主动调 Shell.go）
//
// 流程：
//   起外壳 ?auto=1&dev=0 → 真实点击外壳「进入」→ 真实点击 act1「点击进入」
//   → 用 act1 自己的 __TEST.narrative.triggerTrip() 让第一幕自己走完 绊倒→outro→postMessage
//   → 断言外壳收到 transition 后自动 黑场 → 黑场里加载/激活 act2 → 揭开
//
// 关键验收（写进 report）：
//   · sceneStats.transitions === 1，lastTransition = {from:'act1', next:'act2', duration:1800(1.8s 已归一化), hold:1200}
//   · 测试脚本调用 Shell.go / flash / endShow 次数 = 0（转场完全由 scene 消息触发）
//   · contextLoss 全程 0；shellErrors = 0；黑场期间 act2 iframe 未以 opacity:1 露出（无加载条）
//   · act1 产物 build（size/mtime/md5）记录在 report.build
//
// 经 wrapper（640×360 + GPU）：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name shell `
//     -Command "node E:\Integration\shell\tools\verify-story.mjs"
import { chromium } from './_playwright.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '..', '..');
const BASE = process.env.SHELL_BASE || 'http://127.0.0.1:8134';
const SHOTDIR = process.env.SHELL_OUT || path.resolve(here, '..', 'screenshots');
const VIEW = (process.env.SHELL_VIEW || '640x360').split('x').map(Number);
const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const GPU = process.env.GPU || 'd3d11';
const ACT1 = path.join(REPO, 'scenes', 'act1-phone', 'act1-scene', 'index.html');

const build = (() => {
  try {
    const st = fs.statSync(ACT1);
    return {
      file: 'scenes/act1-phone/act1-scene/index.html',
      size: st.size,
      mtime: st.mtime.toISOString(),
      md5: crypto.createHash('md5').update(fs.readFileSync(ACT1)).digest('hex').toUpperCase(),
    };
  } catch (e) {
    return { error: String(e) };
  }
})();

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
page.setDefaultTimeout(180000);

const report = {
  kind: 'story-driven',
  view: VIEW.join('x'),
  gpu: GPU,
  build,
  checks: [],
  notes: [],
  sceneStats: null,
  contextLoss: {},
  shellErrors: [],
  sceneErrors: [],
  shots: [],
};
const consoleErrors = [];
page.on('console', (m) => {
  if (m.type() !== 'error') return;
  const url = (m.location && m.location().url) || '';
  if (/(act1-scene|act2-runtime|act3-splat)/i.test(url)) report.sceneErrors.push(`[console] ${m.text()} @${url}`);
  else consoleErrors.push(`[console] ${m.text()}`);
});
page.on('pageerror', (e) => {
  const stack = String((e && e.stack) || '');
  if (/(act1-scene|act2-runtime|act3-splat)/i.test(stack)) report.sceneErrors.push('[pageerror] ' + String(e));
  else consoleErrors.push('[pageerror] ' + String(e));
});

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
async function shot(name) {
  const file = path.join(SHOTDIR, name);
  await page.screenshot({ path: file });
  report.shots.push(file);
  console.log('  📷 ' + name);
}
function analyzeLoadingVisibility(samples, target) {
  let violation = null;
  let minWash = 1;
  let maxWashWhileLoading = 0;
  let sawLoading = false;
  for (const s of samples) {
    const e = s.entries.find((x) => x.id === target);
    if (!e) continue;
    if (!e.ready) {
      sawLoading = true;
      maxWashWhileLoading = Math.max(maxWashWhileLoading, s.wash.opacity);
    }
    if (s.current !== target) {
      minWash = Math.min(minWash, s.wash.opacity);
      if (e.opacity === '1' && !e.ready) violation = { opacity: e.opacity, ready: e.ready, wash: s.wash.opacity };
    }
  }
  return { violation, minWashWhileTargetNotCurrent: minWash, maxWashWhileTargetLoading: maxWashWhileLoading, sawLoading };
}
async function gpuInfo() {
  return page.evaluate(() => {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return { renderer: 'NO-WEBGL' };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return { renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) };
  });
}

try {
  console.log(`[verify-story] build: ${build.size} B / md5 ${build.md5} / ${build.mtime}`);
  await page.goto(`${BASE}/shell/index.html?auto=1&dev=0&r=${Date.now()}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.Shell, null, { timeout: 30000 });
  const boot = await snap();
  check(boot.auto === true, `auto=1（scene 消息驱动）`);
  const gpu = await gpuInfo();
  report.gpuInfo = gpu;
  if (GPU !== 'swiftshader') check(/NVIDIA/i.test(gpu.renderer || ''), `GPU 自检 NVIDIA（${gpu.renderer}）`);

  // 1) 真实点击外壳「进入」
  await page.click('#enterBtn');
  await page.waitForFunction(() => {
    const s = window.Shell && Shell.snapshot();
    const card = document.getElementById('startcard');
    return s && s.current === 'act1' && s.entries.some((e) => e.id === 'act1' && e.ready) &&
      card && getComputedStyle(card).display === 'none';
  }, null, { timeout: 120000, polling: 150 });
  check(true, '真实点击外壳「进入」→ act1 ready');
  const sEnter = await snap();
  check(sEnter.audio.unlocked === true, `外壳 AudioContext 已解锁（ctx=${sEnter.audio.ctxState}）`);
  await page.waitForTimeout(900);
  await shot('16-story-act1.png');

  // 2) 外壳统一启动（act1 起始层已被外壳隐藏）；旧版本才需要点 act1「点击进入」
  const f1 = page.frames().find((f) => /act1-scene/.test(f.url()));
  if (!f1) throw new Error('找不到 act1 iframe');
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
      console.log('  ! 常规点击失败，改 DOM click:', String(e).slice(0, 100));
      await f1.evaluate(() => document.getElementById('enterBtn')?.click());
    }
    console.log('  ✓ 真实点击 act1「点击进入」');
  } else {
    console.log('  ✓ 外壳统一启动：act1 起始层已隐藏（单启动层）');
  }
  await page.waitForTimeout(2500);

  // 3b) 预载（契约 §5）：act1 播放期间后台加载 act2；等它 ready（模拟真实播放时间）
  let preloadWaitMs = null;
  try {
    const tPre = Date.now();
    await waitSnap('后台预载 act2 ready', (s) => s.entries.some((e) => e.id === 'act2' && e.ready), 25000);
    preloadWaitMs = Date.now() - tPre;
    check(true, `act1 播放期间后台预载 act2 已 ready（${preloadWaitMs}ms）`);
  } catch (e) {
    check(false, '后台预载 act2 未在 25s 内 ready（转场将走黑场兜底）');
  }
  report.preloadBefore = (await snap()).preload;

  // 3) 埋计数器：确认测试脚本不主动调 Shell.go/flash/endShow
  await page.evaluate(() => {
    window.__TESTCALLS = { go: 0, flash: 0, endShow: 0, washTransition: 0 };
    for (const name of ['go', 'flash', 'endShow']) {
      const orig = Shell[name].bind(Shell);
      Shell[name] = (...a) => { window.__TESTCALLS[name]++; return orig(...a); };
    }
    const origWash = Shell.wash.transition.bind(Shell.wash);
    Shell.wash.transition = (...a) => { window.__TESTCALLS.washTransition++; return origWash(...a); };
  });

  // 4) 让 act1 自己触发 trip → outro → postMessage
  const trip = await f1.evaluate(() => {
    const n = window.__TEST && window.__TEST.narrative;
    if (!n) return { ok: false, reason: 'no __TEST.narrative' };
    n.triggerTrip('verify-story');
    return { ok: true, state: n.state };
  });
  check(trip.ok, `调用 act1 __TEST.narrative.triggerTrip()（${JSON.stringify(trip)}）`);
  const triggerAt = Date.now();

  // 5) 等 scene 消息到达（sceneStats.transitions ≥ 1）
  const { s: sMsg, samples: samplesMsg } = await waitSnap(
    'scene transition 消息到达',
    (s) => s.sceneStats && s.sceneStats.transitions >= 1,
    45000
  );
  const lastT = sMsg.sceneStats.lastTransition || {};
  check(lastT.from === 'act1' && lastT.next === 'act2', `scene transition：${lastT.from} → ${lastT.next}（to=${lastT.to}）`);
  check(lastT.duration === 1800 && lastT.hold === 1200, `场景 payload 时长归一化：duration=${lastT.duration}ms（原 1.8s）、hold=${lastT.hold}ms`);
  await page.waitForTimeout(250);
  await shot('17-story-black.png');

  // 6) 黑场里等 act2 加载/激活 → 揭开
  const { s: s2, samples: samples2 } = await waitSnap(
    'scene 驱动 act2',
    (s) => s.current === 'act2' && s.entries.some((e) => e.id === 'act2' && e.ready),
    90000
  );
  check(s2.current === 'act2', '外壳收到消息后自动：黑场 → 加载/激活 act2 → 揭开');
  const a2 = analyzeLoadingVisibility(samples2, 'act2');
  check(!a2.violation, `黑场期间 act2 iframe 未以 opacity:1 露出（loading 时 max wash=${a2.maxWashWhileTargetLoading.toFixed(2)}）`);
  const msgToReveal = ((Date.now() - triggerAt) / 1000).toFixed(1);
  report.notes.push(`triggerTrip → act2 ready 总耗时 ${msgToReveal}s`);
  check(s2.contextLoss.total === 0, `全程 webglcontextlost=0（实测 ${s2.contextLoss.total}）`);
  await page.waitForTimeout(500);
  await shot('18-story-act2.png');

  // 6b) 预载命中 / 音频切幕是否结算（go() 的 finally 在揭开后才写 preload.last）
  const { s: s2done } = await waitSnap(
    '预载/音频结算',
    (s) => s.preload && s.preload.last && s.preload.last.actId === 'act2' && !s.busy,
    20000
  );
  check(s2done.preload.last.hit === true, `预载命中：last.hit=${s2done.preload.last.hit} waitMs=${s2done.preload.last.waitMs} hitRate=${s2done.preload.hitRate}`);
  check(s2done.audio.act === 'act2', `切幕后 audio.act=${s2done.audio.act}（sceneEnter 已切到 act2）`);
  report.preload = s2done.preload;
  report.audio = s2done.audio;

  // 7) 测试脚本调用计数（0 = 转场完全由 scene 消息推进）
  const calls = await page.evaluate(() => window.__TESTCALLS);
  report.testCalls = calls;
  check(calls.go === 0 && calls.flash === 0 && calls.endShow === 0, `测试脚本主动调用 Shell.go/flash/endShow = 0（${JSON.stringify(calls)}）`);
  report.how = `act1 outro postMessage → sceneStats.transitions=${sMsg.sceneStats.transitions}；测试脚本调用 Shell.go=${calls.go}`;
  report.sceneStats = sMsg.sceneStats;
  report.contextLoss = { afterAct2: s2.contextLoss };

  // 8) dev=0 不出现 dev UI
  const devUI = await page.evaluate(() => ({
    bodyDev: document.body.classList.contains('dev'),
    panel: !!document.querySelector('#devpanel') && getComputedStyle(document.querySelector('#devpanel')).display !== 'none',
    btn: !!document.querySelector('#devbtn') && getComputedStyle(document.querySelector('#devbtn')).display !== 'none',
  }));
  check(!devUI.bodyDev && !devUI.panel && !devUI.btn, `?dev=0：dev UI 不出现（${JSON.stringify(devUI)}）`);
} catch (e) {
  console.error('FATAL:', String(e && e.stack ? e.stack : e).slice(0, 800));
  report.fatal = String(e);
  await page.screenshot({ path: path.join(SHOTDIR, '_story-fatal.png') }).catch(() => {});
}

const failed = report.checks.filter((c) => !c.ok);
report.shellErrors = consoleErrors;
fs.writeFileSync(path.join(REPO, 'shell', 'verify-story.json'), JSON.stringify(report, null, 2));
console.log(`\n[verify-story] checks ${report.checks.length - failed.length}/${report.checks.length} passed | shellErrors=${report.shellErrors.length} | sceneErrors=${report.sceneErrors.length} | fatal=${!!report.fatal}`);
for (const f of failed) console.log('  FAIL:', f.label);
for (const e of report.shellErrors.slice(0, 10)) console.log('  ERR:', e);

await browser.close();
process.exit(failed.length || report.shellErrors.length || report.fatal ? 1 : 0);
