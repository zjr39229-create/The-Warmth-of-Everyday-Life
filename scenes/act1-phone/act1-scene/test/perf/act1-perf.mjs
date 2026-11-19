// test/perf/act1-perf.mjs —— 第一幕性能报告（1280×720 dpr1，默认 10s 预热 + 20s 采样 = 30s）
//
// 判据（ACT1-DESIGN-v2 §11 A10；PLAN §0-6；BRIEF §5）：
//   · 1280×720 dpr1 dGPU：p50 ≥ 58fps、p95 ≥ 50fps、平均 ≥ 55fps
//   · 无 contextLoss / 无 pageerror；记录 UNMASKED_RENDERER_WEBGL、draw calls、tris、quality tier
//   · 报告必须带 chrome 基线数与 GPU 名；chrome>4 → contended=true、timingReliable=false
//   · 外部机器负载（nvidia-smi / CPU / chrome 计数）由 _work/act1-rework/tools/perf-monitor.ps1
//     采样，事后用 test/perf/report.mjs 合并成 PERF-REPORT.md
//
// 跑法（推荐：套 perf-monitor 采外部负载）：
//   $env:QA_PERF_OUT = "E:\Integration\_work\act1-rework\verify\perf\<stamp>"
//   pwsh -File E:\Integration\_work\act1-rework\tools\perf-monitor.ps1 -Name act1-perf `
//     -OutDir $env:QA_PERF_OUT -NodeScript scenes/act1-phone/act1-scene/test/perf/act1-perf.mjs -TimeoutSec 300
//   node scenes/act1-phone/act1-scene/test/perf/report.mjs --dir=<stamp 目录>
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execSync } from 'node:child_process';
import {
  launchTestBrowser, newPage, canonicalBuildInfo, chromeBaseline, statsMs, statsFps,
  percentile, emitResult, writeJson, evidenceDir, rel, REPO_ROOT, SCENE_ROOT, sleep,
} from '../_browser.mjs';

const NAME = 'perf-act1';
const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
  return m ? [m[1], m[2] === undefined ? true : m[2]] : [a, true];
}));

const WARMUP_SEC = Number(args.warmup || 10);
const SAMPLE_SEC = Number(args.sample || 20);
const WIDTH = 1280;
const HEIGHT = 720;
const cb = chromeBaseline();
const build = canonicalBuildInfo();
const stampStr = (() => {
  const d = new Date(); const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
})();
const OUT = path.resolve(args.out || process.env.QA_PERF_OUT
  || path.join(REPO_ROOT, '_work', 'act1-rework', 'verify', 'perf', `${stampStr}-${args.label || 'act1'}`));
fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });

function nvidia() {
  try {
    const line = execSync('nvidia-smi --query-gpu=name,driver_version,utilization.gpu,memory.used,memory.total,temperature.gpu,clocks.sm,power.draw --format=csv,noheader', { encoding: 'utf8', timeout: 15000 }).trim().split('\n')[0];
    const f = line.split(',').map((s) => s.trim());
    return { name: f[0], driver: f[1], utilPct: Number(f[2]), memUsedMiB: Number(f[3]), memTotalMiB: Number(f[4]), tempC: Number(f[5]), smClockMHz: Number(f[6]), powerW: Number(f[7]) };
  } catch (e) { return { error: String(e).slice(0, 200) }; }
}

const target = (() => {
  const envUrl = process.env.ACT1_URL;
  if (args.url) return args.url;
  if (envUrl) return envUrl + (envUrl.includes('?') ? '&' : '?') + 'dpr=1';
  const preview = path.join(SCENE_ROOT, '.tmp', 'qa-preview.html');
  const file = args.preview ? preview : path.join(SCENE_ROOT, 'index.html');
  return 'file:///' + file.replace(/\\/g, '/') + '?dpr=1';
})();

// 第二轮性能预算模式：帧时间 p50 ≤9ms / p95 ≤9.5ms（默认仍用第一轮 fps 口径，便于对照）
const BUDGET = String(args.budget || process.env.QA_PERF_BUDGET || 'fps');
const ROUND2_BUDGET = { p50Ms: 9.0, p95Ms: 9.5 };

const INSTALL_SAMPLER = () => {
  window.__qa = { frames: [], sampling: false, t0: 0, t1: 0 };
  const tick = (t) => {
    if (window.__qa.sampling) window.__qa.frames.push(t);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

async function pageNumbers(page) {
  return page.evaluate(() => {
    const T = window.__TEST || {};
    let perf = null;
    try { perf = typeof T.getPerf === 'function' ? T.getPerf() : null; } catch (e) { perf = null; }
    let quality = null;
    try { quality = T.quality && typeof T.quality.snapshot === 'function' ? T.quality.snapshot() : (T.quality || null); } catch (e) { quality = null; }
    const info = T.engine && T.engine.renderer ? T.engine.renderer.info : null;
    const rendererName = (() => {
      try {
        const c = document.createElement('canvas');
        const gl = c.getContext('webgl2') || c.getContext('webgl');
        const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
        return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null;
      } catch (e) { return null; }
    })();
    const ctxLoss = T.contextLost && Number.isFinite(T.contextLost.total) ? T.contextLost.total : (Number.isFinite(T.contextLost) ? T.contextLost : (Number.isFinite(window.__CTX_LOSS) ? window.__CTX_LOSS : null));
    const post = T.post || {};
    return {
      perf,
      quality,
      calls: info ? info.render.calls : (perf ? perf.calls : null),
      triangles: info ? info.render.triangles : (perf ? perf.triangles : null),
      internal: perf && perf.internal ? perf.internal : (post.width && post.height ? [post.width, post.height] : null),
      css: [window.innerWidth, window.innerHeight],
      dpr: window.devicePixelRatio,
      rendererName,
      contextLoss: ctxLoss,
      chunks: perf ? perf.chunks : null,
      pending: perf ? perf.pending : null,
      frames: T.frames || 0,
    };
  });
}

const result = {
  name: NAME,
  kind: 'perf',
  pass: false,
  status: 'error',
  numbers: {},
  evidence: [],
  notes: [],
};
let browser = null;
const pageErrors = [];

try {
  const machineStart = nvidia();
  const chromeCountStart = (() => { try { return Number(execSync('powershell -NoProfile -Command "(Get-Process chrome -ErrorAction SilentlyContinue | Measure-Object).Count"', { encoding: 'utf8', timeout: 20000 }).trim()); } catch (e) { return null; } })();
  console.log(`[perf] target=${target}`);
  console.log(`[perf] build=${build.md5} size=${build.size}`);
  console.log(`[perf] chromeBaseline(env)=${cb.chromeBaseline} chromeNow=${chromeCountStart} gpu=${machineStart.name}`);
  console.log(`[perf] viewport=${WIDTH}x${HEIGHT} dpr=1 warmup=${WARMUP_SEC}s sample=${SAMPLE_SEC}s`);

  browser = await launchTestBrowser();
  const { page, errors } = await newPage(browser, { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, label: NAME });
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  const t0 = Date.now();
  await page.goto(target + (target.includes('?') ? '&' : '?') + 'r=' + Date.now(), { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(() => {
    const s = document.getElementById('start');
    return !!(s && s.classList.contains('show')) && !!(window.__TEST && (window.__TEST.ready || window.__READY));
  }, null, { timeout: 180000, polling: 120 });
  const bootMs = Date.now() - t0;
  const before = await pageNumbers(page);
  await page.click('#enterBtn', { force: true }).catch(() => {});
  await page.waitForTimeout(1500);
  await page.evaluate(INSTALL_SAMPLER);

  // 预热（让 chunk 流送/着色器编译/JIT 稳定）
  console.log(`[perf] 预热 ${WARMUP_SEC}s ...`);
  const warmSnap = await pageNumbers(page);
  await sleep(WARMUP_SEC * 1000);

  // 采样窗口
  const snapshots = [];
  await page.evaluate(() => { window.__qa.frames = []; window.__qa.t0 = performance.now(); window.__qa.sampling = true; });
  const sampleT0 = Date.now();
  while (Date.now() - sampleT0 < SAMPLE_SEC * 1000) {
    snapshots.push(await pageNumbers(page));
    await sleep(1000);
  }
  const endSnap = await page.evaluate(() => { window.__qa.sampling = false; window.__qa.t1 = performance.now(); return { frames: window.__qa.frames.slice(), t0: window.__qa.t0, t1: window.__qa.t1 }; });
  const sampleWall = Date.now() - sampleT0;
  const machineEnd = nvidia();

  // 帧间隔统计（rAF 时间戳；剔除暂停/切页造成的异常首帧）
  const ts = endSnap.frames.filter((x) => Number.isFinite(x));
  const frameMs = [];
  for (let i = 1; i < ts.length; i++) {
    const d = ts[i] - ts[i - 1];
    if (Number.isFinite(d) && d > 0 && d < 2000) frameMs.push(d);
  }
  const fms = statsMs(frameMs);
  const ffps = statsFps(frameMs);
  const calls = snapshots.map((s) => s.calls).filter((x) => Number.isFinite(x));
  const tris = snapshots.map((s) => s.triangles).filter((x) => Number.isFinite(x));
  const tiers = snapshots.map((s) => (s.quality && Number.isFinite(s.quality.tier) ? s.quality.tier : (s.perf && Number.isFinite(s.perf.tier) ? s.perf.tier : null))).filter((x) => x != null);
  const internal = (snapshots.find((s) => s.internal) || {}).internal || null;

  const renderer = endSnap && snapshots.length ? snapshots[snapshots.length - 1].rendererName : null;
  const gpuOk = /NVIDIA/i.test(String(renderer || browser.__rendererInfo && browser.__rendererInfo.renderer || ''));
  const ctxLoss = (snapshots.find((s) => s.contextLoss != null) || {}).contextLoss;
  const avgFps = frameMs.length ? frameMs.length / ((ts[ts.length - 1] - ts[0]) / 1000) : 0;

  const thresholds = { p50: 58, p95: 50, mean: 55 };
  const metrics = {
    p50: ffps ? ffps.p50 : null,
    p95: ffps ? ffps.p95 : null,
    mean: ffps ? ffps.mean : null,
    fpsAvgMeasured: +avgFps.toFixed(1),
  };
  const fpsMet = ffps && metrics.p50 >= thresholds.p50 && metrics.p95 >= thresholds.p95 && metrics.mean >= thresholds.mean;
  const round2Met = fms && fms.p50 <= ROUND2_BUDGET.p50Ms && fms.p95 <= ROUND2_BUDGET.p95Ms;
  const met = BUDGET === 'round2' ? !!round2Met : !!fpsMet;
  const pass = !!met && gpuOk && (ctxLoss == null || ctxLoss === 0) && pageErrors.length === 0 && !cb.contended;

  const numbers = {
    budget: BUDGET,
    build: build.md5, buildSize: build.size, target, viewport: [WIDTH, HEIGHT], dpr: 1, bootMs,
    warmupSec: WARMUP_SEC, sampleSec: SAMPLE_SEC, sampleWallSec: +(sampleWall / 1000).toFixed(2),
    frames: fms, fps: ffps, fpsAvgMeasured: metrics.fpsAvgMeasured,
    // 原始帧时间（ms）+ 相对时间（s），供 p95 长帧热点定位（含 2296 帧 ≈ 30KB）
    frameMsRaw: frameMs.slice(0, 4000).map((v) => +v.toFixed(2)),
    frameTsRaw: (() => { const out = []; for (let i = 0; i < ts.length && i < 4000; i++) out.push(+(((ts[i] - ts[0]) / 1000)).toFixed(3)); return out; })(),
    thresholds, round2Budget: ROUND2_BUDGET, fpsMet: !!fpsMet, round2Met: !!round2Met, met,
    renderer, rendererProbe: browser.__rendererInfo ? browser.__rendererInfo.renderer : null, gpuOk,
    internalRes: internal, cssRes: endSnap && snapshots.length ? snapshots[snapshots.length - 1].css : null,
    drawCalls: calls.length ? { p50: percentile(calls, 0.5), max: Math.max(...calls) } : null,
    triangles: tris.length ? { p50: percentile(tris, 0.5), max: Math.max(...tris) } : null,
    qualityTier: tiers.length ? { p50: percentile(tiers, 0.5), max: Math.max(...tiers) } : null,
    qualitySnapshot: (snapshots[snapshots.length - 1] || {}).quality || null,
    contextLoss: ctxLoss == null ? null : ctxLoss,
    pageErrors: pageErrors.length,
    chunks: endSnap && snapshots.length ? snapshots[snapshots.length - 1].chunks : null,
    before: { calls: before.calls, triangles: before.triangles },
    warm: { calls: warmSnap.calls, triangles: warmSnap.triangles },
    chromeBaseline: cb.chromeBaseline, chromeCountStart, chromeCountEnd: (() => { try { return Number(execSync('powershell -NoProfile -Command "(Get-Process chrome -ErrorAction SilentlyContinue | Measure-Object).Count"', { encoding: 'utf8', timeout: 20000 }).trim()); } catch (e) { return null; } })(),
    contended: cb.contended, timingReliable: !cb.contended && chromeCountStart != null && chromeCountStart <= 4,
    gpuStart: machineStart, gpuEnd: machineEnd,
    machine: { cpu: os.cpus()[0] && os.cpus()[0].model, cores: os.cpus().length, ramGB: +(os.totalmem() / 1073741824).toFixed(1), node: process.version, platform: process.platform },
    samplingNote: '帧时间来自页面内 rAF 时间戳（headless 无 vsync 限制，帧时间≈渲染耗时）；外部机器负载见 summary.json/perf-monitor',
  };

  // 截图（性能窗口代表性帧）
  const shotFiles = [];
  for (const [name, wait] of [['perf-01-warm', 0], ['perf-02-mid', Math.max(0, Math.floor(SAMPLE_SEC / 2))]]) {
    if (wait) { /* 采样已结束，补拍当前 */ }
    const f = path.join(OUT, 'shots', name + '.png');
    await page.screenshot({ path: f }).catch(() => {});
    shotFiles.push(rel(f));
  }
  numbers.shots = shotFiles;
  result.numbers = numbers;
  result.evidence = [rel(writeJson(path.join(OUT, 'perf.json'), { name: NAME, at: new Date().toISOString(), numbers })), ...shotFiles];
  result.pass = pass;
  result.status = pass ? 'pass' : 'fail';
  result.checks = [
    { ok: metrics.p50 >= thresholds.p50, label: `fps p50 ≥ ${thresholds.p50}`, detail: String(metrics.p50) },
    { ok: metrics.p95 >= thresholds.p95, label: `fps p95 ≥ ${thresholds.p95}`, detail: String(metrics.p95) },
    { ok: metrics.mean >= thresholds.mean, label: `fps 平均 ≥ ${thresholds.mean}`, detail: String(metrics.mean) },
    { ok: gpuOk, label: 'dGPU（NVIDIA 渲染器）', detail: String(renderer) },
    { ok: ctxLoss == null || ctxLoss === 0, label: 'contextLoss=0', detail: String(ctxLoss) },
    { ok: pageErrors.length === 0, label: '无 pageerror', detail: String(pageErrors.length) },
    { ok: !cb.contended, label: 'chrome 基线 ≤4（计时可信）', detail: `chrome=${cb.chromeBaseline}` },
  ];
  result.failed = result.checks.filter((c) => !c.ok).map((c) => c.label);
  result.notes = cb.contended
    ? ['CONTENDED：chrome>4，外部并发浏览器导致计时不可信（timingReliable=false）']
    : [];
  if (!gpuOk) result.notes.push('未命中 NVIDIA dGPU（可能回退 SwiftShader/集显）');

  console.log(`[perf] ${pass ? 'PASS' : 'FAIL'} p50=${metrics.p50}fps p95=${metrics.p95} mean=${metrics.mean} avg=${metrics.fpsAvgMeasured} calls=${numbers.drawCalls && numbers.drawCalls.p50} tris=${numbers.triangles && numbers.triangles.p50}`);
  console.log(`[perf] report -> ${OUT}`);
} catch (e) {
  console.error('FATAL:', String((e && e.stack) || e).slice(0, 2000));
  result.status = 'error';
  result.error = String(e).slice(0, 2000);
  result.notes.push('perf 采集失败');
  result.checks = [{ ok: false, label: 'perf 采集完成', detail: String(e).slice(0, 300) }];
} finally {
  if (browser) await browser.close().catch(() => {});
  result.numbers = result.numbers || {};
  result.numbers.pageErrorsList = pageErrors.slice(0, 5);
  writeJson(path.join(OUT, 'perf.json'), { name: NAME, at: new Date().toISOString(), ...result });
  emitResult(result);
}

process.exit(result.pass ? 0 : 1);
