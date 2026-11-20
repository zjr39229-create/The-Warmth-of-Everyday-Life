#!/usr/bin/env node
/**
 * Walking Lab · 主评测器
 *
 *   node tools/eval.mjs                       # 默认：全部候选 × S1–S5，写 out/
 *   node tools/eval.mjs --port 8311 --out out
 *   node tools/eval.mjs --candidates a,b --scenarios S1,S3
 *   node tools/eval.mjs --page /lab/mock.html?eval=1     # 用 mock 自测链路
 *   node tools/eval.mjs --gpu auto|headless|headed|swiftshader
 *
 * 行为严格按 lab/CONTRACT.md §5：
 *   serve（未运行则 spawn，退出清理）→ puppeteer-core 连本机 Chrome →
 *   开 ?eval=1 → 等 LAB.ready（60s）→ 逐候选 × 逐场景
 *   select → reset → startTrace → 按时间线驱动 setCommand（页面内 rAF 60Hz，
 *   失败退化为 Node 侧 100ms）→ 固定时长 → stopTrace → getMetrics → 3 张截图
 *   → 合理性校验（NaN/Inf、fps=0、trace 不足、截图空白）→ 落盘
 *   out/<scenario>__<cand>.json
 *
 * GPU 关键结论（本机实测，详见 docs/31-评测工具说明.md）：
 *   headless:true + --use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist
 *   在本机（AMD 890M）拿到的是**真 GPU**（ANGLE/D3D11），不是 SwiftShader。
 *   若别的机器上退化成 SwiftShader，--gpu auto 会自动改用离屏有头窗口。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { startServer, REPO_ROOT } from './serve.mjs';

/* ========================================================================== */
/* 场景脚本（CONTRACT §5）                                                     */
/* ========================================================================== */

const CMD_DEFAULTS = { speed: 0, heading: 0, turnRate: 90, gaze: null, ground: { slopeDeg: 0 } };
const cmd = (over = {}) => ({ ...CMD_DEFAULTS, ...over, ground: { slopeDeg: 0, ...(over.ground || {}) } });

const SCENARIOS = {
  S1: {
    id: 'S1', name: '匀速直走', duration: 6,
    desc: 'speed=1.4, heading=0，持续 6 s',
    timeline: () => [{ t: 0, cmd: cmd({ speed: 1.4, heading: 0 }) }],
  },
  S2: {
    id: 'S2', name: '变速', duration: 9,
    desc: 'speed 1.4→1.0→1.6，各 3 s（在本 lab 动作库覆盖范围内，避免把“库覆盖不足”误记为“算法失败”）',
    timeline: () => [
      { t: 0, cmd: cmd({ speed: 1.4, heading: 0 }) },
      { t: 3, cmd: cmd({ speed: 1.0, heading: 0 }) },
      { t: 6, cmd: cmd({ speed: 1.6, heading: 0 }) },
    ],
  },
  S3: {
    id: 'S3', name: '转向', duration: 6,
    desc: 'heading 0→90（turnRate 90°/s），3 s 后回 0',
    timeline: () => [
      { t: 0, cmd: cmd({ speed: 1.0, heading: 90 }) },
      { t: 3, cmd: cmd({ speed: 1.0, heading: 0 }) },
    ],
  },
  S4: {
    id: 'S4', name: '启停', duration: 8,
    desc: '走 0–3.2 s → speed=0 停 3.2–6.0 s → 6.0 s 再走；按 S4a/S4b/S4c 三个窗口分别取数',
    timeline: () => [
      { t: 0, cmd: cmd({ speed: 1.4, heading: 0 }) },
      { t: 3.2, cmd: cmd({ speed: 0, heading: 0 }) },
      { t: 6.0, cmd: cmd({ speed: 1.4, heading: 0 }) },
    ],
    // 分窗取数（metricsRange）：a=稳定行走 / b=已停稳 / c=重启瞬态
    windows: [
      { id: 'S4a', name: 'S4a 稳定行走', t0: 1.5, t1: 3.0, desc: '停止前稳态行走（滑移/速度误差可与 b 对比）' },
      { id: 'S4b', name: 'S4b 已停稳', t0: 4.5, t1: 5.8, desc: '完全停稳后（站立时候选可能不自报 contact → 滑移/步频不可测，按 — 处理）', allowNullCadence: true, allowNullFootSlide: true },
      { id: 'S4c', name: 'S4c 重启', t0: 6.0, t1: 6.4, desc: '起步瞬态，只报 latToTarget/起步响应（窗口短 → 帧数阈值按比例）', allowNullCadence: true, latencyOnly: true },
    ],
  },
  S5: {
    id: 'S5', name: '绕桩', duration: 12,
    desc: 'heading = 35°·sin(2πt/4)（±35°，周期 4 s），共 12 s',
    timeline: () => {
      const points = [];
      for (let i = 0; i <= 12 * 60; i++) {
        const t = i / 60;
        points.push({ t, cmd: cmd({ speed: 1.4, heading: 35 * Math.sin((2 * Math.PI * t) / 4) }) });
      }
      return points;
    },
  },
};

/** CONTRACT §3 字段（顺序即报表顺序）。 */
const METRIC_KEYS = [
  'id', 't', 'fps', 'cpuMs', 'gpuMs', 'animMs', 'memMB',
  'footSlideMmPerSec', 'contactRatio', 'cadence', 'strideLen', 'footClearance',
  'pelvisBob', 'pelvisSway', 'hipShoulderYaw', 'armSwingRange',
  'kneeFlexAtContact', 'maxKneeFlexSwing', 'ankleAtToeOff',
  'jerkRMS', 'popMax', 'latToTarget', 'speedErr',
];

const ANIM_MS_HARD_LIMIT = 1.0; // CONTRACT §6 硬门槛
const STEADY_WINDOW_SEC = 3; // 稳态窗口：metricsSince(3)，跳过入场过渡
const MIN_WINDOW_FRAMES = 120; // 断言底线：稳态窗口至少 120 帧（≈2 s @60Hz）

/* ========================================================================== */
/* 小工具                                                                     */
/* ========================================================================== */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmt = (v, d = 2) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(d) : String(v));

function parseCli(argv) {
  const o = {
    port: 8311,
    base: null,
    out: 'out',
    shotsDir: 'shots/eval',
    page: '/lab/index.html?eval=1',
    candidates: null,
    scenarios: null,
    gpu: 'auto', // auto | headless | headed | swiftshader
    serve: true,
    chrome: null,
    views: ['side', 'front', 'track'],
    traceEvery: 2,
    readyTimeout: 60000,
    blankRatio: 0.02,
    noShots: false,
    quiet: false,
  };
  const bool = (v) => v !== 'false' && v !== '0';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const eq = a.indexOf('=');
    const key = eq >= 0 ? a.slice(0, eq) : a;
    const take = () => (eq >= 0 ? a.slice(eq + 1) : argv[++i]);
    switch (key) {
      case '--port': o.port = Number(take()); break;
      case '--base': o.base = take().replace(/\/+$/, ''); break;
      case '--out': o.out = take(); break;
      case '--shots-dir': o.shotsDir = take(); break;
      case '--page': o.page = take(); break;
      case '--candidates': o.candidates = take().split(',').map((s) => s.trim()).filter(Boolean); break;
      case '--scenarios': o.scenarios = take().split(',').map((s) => s.trim().toUpperCase()).filter(Boolean); break;
      case '--gpu': o.gpu = take(); break;
      case '--chrome': o.chrome = take(); break;
      case '--views': o.views = take().split(',').map((s) => s.trim()).filter(Boolean); break;
      case '--trace-every': o.traceEvery = Math.max(1, Number(take())); break;
      case '--ready-timeout': o.readyTimeout = Number(take()); break;
      case '--blank-ratio': o.blankRatio = Number(take()); break;
      case '--no-serve': o.serve = false; break;
      case '--no-shots': o.noShots = true; break;
      case '--quiet': o.quiet = true; break;
      case '--help': case '-h': printHelp(); process.exit(0); break;
      default:
        if (key.startsWith('-')) console.warn(`[eval] 忽略未知参数: ${a}`);
    }
  }
  if (o.candidates && o.candidates.length === 0) o.candidates = null;
  if (o.scenarios && o.scenarios.length === 0) o.scenarios = null;
  return o;
}

function printHelp() {
  console.log(`Walking Lab · 评测器

用法: node tools/eval.mjs [选项]
  --port <n>          静态服务端口（默认 8311）
  --base <url>        已有服务地址（给了就不 spawn；默认 http://127.0.0.1:<port>）
  --out <dir>         结果 json 目录（默认 out）
  --shots-dir <dir>   截图目录（默认 shots/eval）
  --page <path|url>   评测页（默认 /lab/index.html?eval=1）
  --candidates a,b    候选子集（默认取页面 window.LAB.candidates 全部）
  --scenarios S1,S5   场景子集（默认 S1–S5）
  --gpu auto|headless|headed|swiftshader   GPU 策略（默认 auto）
  --chrome <exe>      Chrome 路径
  --views side,front,track                 截图视角
  --trace-every 2     trace 抽样间隔（每 N 帧存 1）
  --ready-timeout 60000                    等 LAB.ready 的超时（ms）
  --blank-ratio 0.02  截图非背景像素比例阈值（低于视为空白）
  --no-serve          不 spawn serve（假定已有服务）
  --no-shots          不截图
  --quiet             少打印
`);
}

async function writeJson(file, obj) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(obj, null, 2) + '\n', 'utf8');
  await fsp.rename(tmp, file);
}

/** JSON 安全化：NaN/Infinity/undefined/function → null，并回报被替换的路径。 */
function jsonSafe(value, badPaths = [], p = '') {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) { badPaths.push(p || '<root>'); return null; }
    return value;
  }
  if (typeof value === 'function' || typeof value === 'undefined') return null;
  if (Array.isArray(value)) return value.map((v, i) => jsonSafe(v, badPaths, `${p}[${i}]`));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = jsonSafe(v, badPaths, p ? `${p}.${k}` : k);
    return out;
  }
  return value;
}

/* ========================================================================== */
/* 静态服务                                                                   */
/* ========================================================================== */

async function httpProbe(url, timeout = 2000) {
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store', redirect: 'manual' });
    return { ok: true, status: res.status, headers: res.headers, text: await res.text().catch(() => '') };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  } finally {
    clearTimeout(to);
  }
}

async function ensureServer(opts, pageUrl) {
  const base = (opts.base || `http://127.0.0.1:${opts.port}`).replace(/\/+$/, '');
  const ping = await httpProbe(`${base}/__ping`, 2000);
  if (ping.ok) {
    let kind = null;
    try { kind = JSON.parse(ping.text).kind; } catch { /* 外部服务 */ }
    const pageCheck = await httpProbe(pageUrl, 4000);
    const cc = pageCheck.headers && pageCheck.headers.get ? pageCheck.headers.get('cache-control') : null;
    const warnings = [];
    if (kind !== 'walking-lab-serve/1') {
      warnings.push(`端口 ${base} 上已有服务（不是 tools/serve.mjs），无法确认 no-store（Cache-Control=${cc || '未发送'}），修改可能被浏览器缓存吃掉`);
    }
    if (pageCheck.ok && pageCheck.status >= 400) {
      throw new Error(`评测页 ${pageUrl} 返回 HTTP ${pageCheck.status}。确认 --page 路径正确、root 下有该文件。`);
    }
    return { base, origin: base, kind: 'existing', warnings, close: async () => {} };
  }

  if (!opts.serve) {
    throw new Error(`--no-serve 指定了，但 ${base} 上没有服务（/__ping 失败：${ping.error || '无响应'}）`);
  }

  const args = [path.join(REPO_ROOT, 'tools', 'serve.mjs'), '--port', String(opts.port), '--root', REPO_ROOT];
  const child = spawn(process.execPath, args, { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  const logs = [];
  const cap = (d) => { for (const line of String(d).split(/\r?\n/)) if (line) { logs.push(line); if (logs.length > 60) logs.shift(); } };
  child.stdout.on('data', cap);
  child.stderr.on('data', cap);
  let exited = false;
  child.on('exit', (code) => { exited = true; if (code && code !== 0) console.warn(`[eval] serve 子进程退出 code=${code}`); });

  const close = async () => {
    if (exited) return;
    try { child.kill(); } catch { /* noop */ }
    // Windows 下 kill 有时不立刻生效，给一点时间；不行再强杀
    await sleep(150);
    if (!exited) { try { child.kill('SIGKILL'); } catch { /* noop */ } }
  };

  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (exited) throw new Error(`serve 子进程启动失败：\n${logs.join('\n')}`);
    const p = await httpProbe(`${base}/__ping`, 800);
    if (p.ok) return { base, origin: base, kind: 'spawned', warnings: [], child, close };
    await sleep(150);
  }
  await close();
  throw new Error(`等待 serve 就绪超时（${base}/__ping 15s 无响应）：\n${logs.join('\n')}`);
}

/* ========================================================================== */
/* Chrome / GPU                                                               */
/* ========================================================================== */

const COMMON_ARGS = [
  '--no-first-run',
  '--no-default-browser-check',
  '--mute-audio',
  '--hide-scrollbars',
  '--force-device-scale-factor=1',
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  // Windows 的“窗口遮挡检测”会把离屏窗口降到 1fps，必须关
  '--disable-features=CalculateNativeWinOcclusion,Translate,BackForwardCache',
  '--disable-dev-shm-usage',
  '--disable-extensions',
  '--disable-sync',
];

const GPU_MODES = {
  headless: () => ({
    name: 'headless-new+d3d11',
    headless: true,
    args: [...COMMON_ARGS, '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
  }),
  headed: () => ({
    name: 'headed-offscreen',
    headless: false,
    args: [...COMMON_ARGS, '--window-position=-2400,0', '--window-size=1280,800'],
  }),
  swiftshader: () => ({
    name: 'headless-swiftshader',
    headless: true,
    args: [...COMMON_ARGS, '--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  }),
};

const SOFTWARE_RE = /swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render|basic render driver|warp|angle \(.*swiftshader/i;

function isSoftwareRenderer(renderer) {
  return !!renderer && SOFTWARE_RE.test(String(renderer));
}

function findChrome(opts) {
  const candidates = [
    opts.chrome,
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe') : null,
  ].filter(Boolean);
  for (const c of candidates) {
    try { if (fs.statSync(c).isFile()) return c; } catch { /* 下一个 */ }
  }
  throw new Error(
    `找不到 Chrome。候选路径：\n${candidates.map((c) => '  - ' + c).join('\n')}\n` +
      `用 --chrome <exe> 指定，或设环境变量 CHROME_PATH。`,
  );
}

/** 在 about:blank 里读 WebGL renderer 字符串，判断真 GPU / SwiftShader。 */
const PROBE_RENDERER_FN = () => {
  try {
    const canvas = document.createElement('canvas');
    const gl2 = canvas.getContext('webgl2');
    const gl = gl2 || canvas.getContext('webgl');
    if (!gl) return { ok: false, reason: 'WebGL 上下文创建失败', webgl2: false, renderer: null, vendor: null };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      ok: true,
      webgl2: !!gl2,
      renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
      version: gl.getParameter(gl.VERSION),
    };
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err), renderer: null, vendor: null };
  }
};

async function launchAndProbe(chrome, modeDef) {
  const t0 = Date.now();
  const browser = await puppeteer.launch({
    executablePath: chrome,
    headless: modeDef.headless,
    args: modeDef.args,
    defaultViewport: { width: 1280, height: 800, deviceScaleFactor: 1 },
    timeout: 60000,
    protocolTimeout: 240000,
  });
  const page = await browser.newPage();
  try {
    await page.goto('about:blank', { timeout: 15000 });
    const gpu = await page.evaluate(PROBE_RENDERER_FN);
    return { browser, gpu, ms: Date.now() - t0 };
  } catch (err) {
    await browser.close().catch(() => {});
    throw err;
  } finally {
    await page.close().catch(() => {});
  }
}

/**
 * 选 GPU 通路并返回 browser。
 * auto：先 headless+真实 GPU 参数 → 若 SwiftShader 则改离屏有头窗口 → 都不行再退回 SwiftShader 并标注。
 */
async function launchBrowser(opts, chrome) {
  const attempts = [];
  const order = opts.gpu === 'auto' ? ['headless', 'headed'] : [opts.gpu];
  const invalid = order.filter((m) => !GPU_MODES[m]);
  if (invalid.length) throw new Error(`--gpu 只能是 auto|headless|headed|swiftshader，收到: ${invalid.join(',')}`);

  for (const name of order) {
    const def = GPU_MODES[name]();
    try {
      const { browser, gpu, ms } = await launchAndProbe(chrome, def);
      const software = isSoftwareRenderer(gpu.renderer);
      attempts.push({ mode: def.name, headless: def.headless, args: def.args, gpu, software, ms, ok: true });
      if (!software) {
        return { browser, mode: def, gpu, attempts, software: false, warnings: [] };
      }
      if (opts.gpu !== 'auto') {
        // 用户显式指定：照用，但把“fps 不可信”写进结果
        return {
          browser, mode: def, gpu, attempts, software: true,
          warnings: [`renderer 是软件光栅（${gpu.renderer || 'unknown'}），fps/耗时不可信，仅验证功能链路`],
        };
      }
      // auto：关掉这个浏览器，继续试下一种模式
      await browser.close().catch(() => {});
    } catch (err) {
      attempts.push({ mode: def.name, headless: def.headless, args: def.args, ok: false, error: String((err && err.message) || err), ms: 0 });
    }
  }

  // auto 且所有模式都拿不到真 GPU → 退回 SwiftShader（功能可用，性能不可信）
  const fb = GPU_MODES.swiftshader();
  try {
    const { browser, gpu, ms } = await launchAndProbe(chrome, fb);
    attempts.push({ mode: fb.name, headless: fb.headless, args: fb.args, gpu, software: true, ok: true, ms });
    return {
      browser, mode: fb, gpu, attempts, software: true,
      warnings: [
        `所有 GPU 通路都退化为软件光栅（最后 renderer=${gpu.renderer || 'unknown'}）。` +
          `fps / cpuMs / animMs 不能当真，只验证功能链路。`,
      ],
    };
  } catch (err) {
    attempts.push({ mode: fb.name, ok: false, error: String((err && err.message) || err) });
    throw new Error(`Chrome 启动失败，所有 GPU 模式都不行：\n${JSON.stringify(attempts, null, 2)}`);
  }
}

/* ========================================================================== */
/* 页面：等 ready / 诊断                                                       */
/* ========================================================================== */

function attachDiagnostics(page) {
  const diag = { console: [], errors: [], requestFailed: [] };
  page.on('console', (msg) => {
    const type = msg.type();
    if (type === 'error' || type === 'warning') {
      diag.console.push({ type, text: msg.text().slice(0, 2000) });
      if (diag.console.length > 80) diag.console.shift();
    }
  });
  page.on('pageerror', (err) => {
    diag.errors.push(String((err && err.stack) || err).slice(0, 4000));
    if (diag.errors.length > 20) diag.errors.shift();
  });
  page.on('requestfailed', (req) => {
    diag.requestFailed.push({ url: req.url(), error: req.failure() ? req.failure().errorText : 'unknown' });
    if (diag.requestFailed.length > 40) diag.requestFailed.shift();
  });
  return diag;
}

function printDiagnostics(diag, pageUrl) {
  console.error(`\n[eval] 页面诊断（${pageUrl}）：`);
  if (diag.errors.length) {
    console.error('[eval]   pageerror:');
    for (const e of diag.errors) console.error('    ' + e.split('\n').slice(0, 6).join('\n    '));
  } else {
    console.error('[eval]   pageerror: 无');
  }
  if (diag.console.length) {
    console.error('[eval]   console error/warn:');
    for (const c of diag.console.slice(-12)) console.error(`    [${c.type}] ${c.text}`);
  } else {
    console.error('[eval]   console error/warn: 无');
  }
  if (diag.requestFailed.length) {
    console.error('[eval]   请求失败:');
    for (const r of diag.requestFailed.slice(-10)) console.error(`    ${r.url} → ${r.error}`);
  }
}

async function waitLabReady(page, timeoutMs, diag, pageUrl) {
  try {
    await page.waitForFunction(() => !!(window.LAB && window.LAB.ready === true), { timeout: timeoutMs, polling: 100 });
    return;
  } catch {
    const state = await page
      .evaluate(() => {
        let webgl = false;
        try {
          const c = document.createElement('canvas');
          webgl = !!(c.getContext('webgl2') || c.getContext('webgl'));
        } catch { /* noop */ }
        const LAB = window.LAB;
        return {
          hasLAB: !!LAB,
          version: LAB && LAB.version,
          ready: LAB && LAB.ready,
          candidateIds: LAB && Array.isArray(LAB.candidates) ? LAB.candidates.map((c) => c.id) : null,
          apiKeys: LAB && LAB.api ? Object.keys(LAB.api) : null,
          title: document.title,
          bodyLen: document.body ? document.body.innerHTML.length : 0,
          webgl,
        };
      })
      .catch((err) => ({ evalFailed: String((err && err.message) || err) }));
    printDiagnostics(diag, pageUrl);
    console.error('[eval] 页面状态: ' + JSON.stringify(state, null, 2));
    throw new Error(
      `等待 window.LAB.ready === true 超时（${timeoutMs}ms）。` +
        `页面可能：脚本报错 / three 没加载 / ready 忘了置 true / 资源 404（见上面的诊断）。`,
    );
  }
}

/* ========================================================================== */
/* 驱动：页面内 rAF 60Hz（主）/ Node 侧 100ms（退化）                          */
/* ========================================================================== */

async function armScenario(page, cand, initialCmd) {
  // 契约 §5：每场景开始前 reset()；顺序按 eval.mjs 要求 select → reset → startTrace
  // 额外把 t=0 的指令先给上，避免 trace 开头几帧还停在 reset 后的 speed=0
  await page.evaluate(
    ({ id, cmd0 }) => {
      const L = window.LAB;
      L.api.setPaused(false);
      if (typeof L.api.setQuality === 'function') L.api.setQuality('mid');
      L.api.select(id);
      L.api.reset();
      if (cmd0) L.api.setCommand(cmd0);
      L.api.startTrace();
    },
    { id: cand, cmd0: initialCmd || null },
  );
}

async function driveInPage(page, points, duration, candId) {
  const started = await page.evaluate(
    ({ points, duration, candId: activeId }) => {
      const L = window.LAB;
      if (!L || !L.api || typeof L.api.setCommand !== 'function') {
        return { ok: false, reason: 'LAB.api.setCommand 不可用' };
      }
      const rec = { start: performance.now(), ticks: 0, cmdUpdates: 0, done: false, elapsed: 0, err: null, duration, maxAnimMs: 0, maxAnimMsSteady: 0, maxAnimMsAt: null, animSamples: 0 };
      window.__LAB_EVAL = rec;
      let idx = 0;
      const tick = () => {
        try {
          const now = (performance.now() - rec.start) / 1000;
          let due = null;
          while (idx < points.length && points[idx].t <= now + 1e-9) { due = points[idx]; idx++; }
          if (due && due.cmd) { L.api.setCommand(due.cmd); rec.cmdUpdates++; }
          // 采样本帧 animMs：记录全程最大值 + 稳态窗口(t>=3s)最大值（硬门槛用稳态，排除启动 warmup）
          try {
            if (typeof L.api.stats === 'function') {
              const row = L.api.stats().find((o) => o && o.id === activeId);
              if (row && Number.isFinite(row.animMs)) {
                if (row.animMs > rec.maxAnimMs) { rec.maxAnimMs = row.animMs; rec.maxAnimMsAt = +now.toFixed(3); }
                if (now >= 3 && row.animMs > rec.maxAnimMsSteady) rec.maxAnimMsSteady = row.animMs;
                rec.animSamples++;
              }
            }
          } catch { /* 采样失败不影响驱动 */ }
          rec.ticks++;
          rec.elapsed = now;
          if (now >= duration) { rec.done = true; return; }
          requestAnimationFrame(tick);
        } catch (err) {
          rec.err = String((err && err.message) || err);
          rec.done = true;
        }
      };
      requestAnimationFrame(tick);
      return { ok: true };
    },
    { points, duration, candId },
  );
  if (!started.ok) throw new Error('页面内驱动不可用: ' + started.reason);

  const waitMs = Math.ceil((duration + 30) * 1000);
  let timedOut = false;
  try {
    await page.waitForFunction(() => !!(window.__LAB_EVAL && window.__LAB_EVAL.done === true), { timeout: waitMs, polling: 100 });
  } catch {
    timedOut = true;
  }
  const rec = await page
    .evaluate(() => {
      const r = window.__LAB_EVAL;
      return r
        ? {
            ticks: r.ticks, cmdUpdates: r.cmdUpdates, elapsed: r.elapsed, done: r.done, err: r.err, duration: r.duration,
            maxAnimMs: r.maxAnimMs, maxAnimMsSteady: r.maxAnimMsSteady, maxAnimMsAt: r.maxAnimMsAt, animSamples: r.animSamples,
          }
        : null;
    })
    .catch(() => null);
  if (!rec) throw new Error('页面内驱动记录丢失（页面可能崩溃或跳转）');
  if (rec.err) throw new Error('页面内驱动异常: ' + rec.err);
  if (timedOut || !rec.done) {
    throw new Error(`页面内 rAF 驱动未在 ${Math.round(waitMs / 1000)}s 内完成（ticks=${rec.ticks}, elapsed=${fmt(rec.elapsed, 2)}s），rAF 可能被节流`);
  }
  const elapsed = rec.elapsed || duration;
  return {
    mode: 'in-page-raf',
    driverHz: elapsed > 0 ? rec.ticks / elapsed : 0,
    cmdUpdateHz: elapsed > 0 ? rec.cmdUpdates / elapsed : 0,
    ticks: rec.ticks,
    cmdUpdates: rec.cmdUpdates,
    elapsed,
    maxAnimMs: rec.animSamples > 0 ? rec.maxAnimMs : null,
    maxAnimMsSteady: rec.animSamples > 0 ? rec.maxAnimMsSteady : null,
    maxAnimMsAt: rec.maxAnimMsAt,
    animSamples: rec.animSamples,
    note: null,
  };
}

async function driveFromNode(page, points, duration, candId) {
  const start = Date.now();
  let idx = 0;
  let updates = 0;
  let ticks = 0;
  let maxAnimMs = null;
  let maxAnimMsSteady = null;
  for (;;) {
    const now = (Date.now() - start) / 1000;
    const due = [];
    while (idx < points.length && points[idx].t <= now + 1e-9) { due.push(points[idx].cmd); idx++; }
    if (due.length) {
      await page.evaluate((cmds) => { for (const c of cmds) window.LAB.api.setCommand(c); }, due);
      updates += due.length;
    }
    ticks++;
    if (ticks % 5 === 0) {
      try {
        const am = await page.evaluate((id) => {
          const st = window.LAB.api.stats ? window.LAB.api.stats() : null;
          const row = st && st.find((o) => o && o.id === id);
          return row && Number.isFinite(row.animMs) ? row.animMs : null;
        }, candId);
        if (am != null) {
          maxAnimMs = Math.max(maxAnimMs == null ? am : maxAnimMs, am);
          if (now >= 3) maxAnimMsSteady = Math.max(maxAnimMsSteady == null ? am : maxAnimMsSteady, am);
        }
      } catch { /* 忽略采样错误 */ }
    }
    if (now >= duration) break;
    await sleep(100);
  }
  const elapsed = (Date.now() - start) / 1000;
  return {
    mode: 'node-interval-100ms',
    driverHz: elapsed > 0 ? ticks / elapsed : 0,
    cmdUpdateHz: elapsed > 0 ? updates / elapsed : 0,
    ticks,
    cmdUpdates: updates,
    elapsed,
    maxAnimMs,
    maxAnimMsSteady,
    maxAnimMsAt: null,
    animSamples: null,
    note: '页面内 rAF 驱动失败，已退化为 Node 侧 100ms 驱动（真实驱动频率见 driverHz）',
  };
}

/* ========================================================================== */
/* PNG 统计：截图为 8bit PNG，用内置 zlib 解码，统计“非背景像素比例”             */
/* ========================================================================== */

function decodePng(bufIn) {
  const buf = Buffer.isBuffer(bufIn) ? bufIn : Buffer.from(bufIn);
  const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 8 || buf.subarray(0, 8).compare(SIG) !== 0) throw new Error('不是 PNG');
  let off = 8;
  let w = 0, h = 0, bitDepth = 0, colorType = 0, interlace = 0;
  const idat = [];
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    off += 12 + len;
  }
  if (!w || !h) throw new Error('IHDR 解析失败');
  if (bitDepth !== 8) throw new Error(`暂不支持 bitDepth=${bitDepth}（Chrome 截图通常为 8）`);
  if (interlace !== 0) throw new Error('暂不支持 interlace PNG');
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 0 ? 1 : colorType === 4 ? 2 : 0;
  if (!channels) throw new Error(`不支持的 colorType=${colorType}`);

  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * channels;
  const out = Buffer.alloc(h * stride);
  const bpp = channels;
  let p = 0;
  for (let y = 0; y < h; y++) {
    const filter = raw[p++];
    const rowOut = out.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? rowOut[x - bpp] : 0;
      const b = prev ? prev[x] : 0;
      const c = prev && x >= bpp ? prev[x - bpp] : 0;
      const v = raw[p + x];
      let r;
      switch (filter) {
        case 0: r = v; break;
        case 1: r = v + a; break;
        case 2: r = v + b; break;
        case 3: r = v + ((a + b) >> 1); break;
        case 4: {
          const pp = a + b - c;
          const pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c);
          r = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
          break;
        }
        default: throw new Error(`未知 PNG filter=${filter}`);
      }
      rowOut[x] = r & 0xff;
    }
    p += stride;
  }
  return { width: w, height: h, channels, data: out };
}

/** 返回 {decoded, width, height, nonBgRatio, meanLuma, dominantRGB, samples} */
function pngStats(buf) {
  const img = decodePng(buf);
  const { width: w, height: h, channels, data } = img;
  const total = w * h;
  const step = Math.max(1, Math.floor(Math.sqrt(total / 250000))); // 控制采样量 ≤ ~25 万像素
  const hist = new Map();
  let sumR = 0, sumG = 0, sumB = 0, n = 0;
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * channels;
      const r = data[i];
      const g = channels >= 3 ? data[i + 1] : r;
      const b = channels >= 3 ? data[i + 2] : r;
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      let e = hist.get(key);
      if (!e) { e = { count: 0, r: 0, g: 0, b: 0 }; hist.set(key, e); }
      e.count++; e.r += r; e.g += g; e.b += b;
      sumR += r; sumG += g; sumB += b; n++;
    }
  }
  let mode = null;
  for (const e of hist.values()) if (!mode || e.count > mode.count) mode = e;
  const dominantRGB = mode ? [Math.round(mode.r / mode.count), Math.round(mode.g / mode.count), Math.round(mode.b / mode.count)] : null;
  const nonBgRatio = mode ? 1 - mode.count / n : 0;
  const meanLuma = n ? Math.round((sumR * 0.2126 + sumG * 0.7152 + sumB * 0.0722) / n) : 0;
  return {
    decoded: true,
    width: w,
    height: h,
    samples: n,
    nonBgRatio: Math.round(nonBgRatio * 10000) / 10000,
    meanLuma,
    dominantRGB,
    distinctBuckets: hist.size,
  };
}

async function takeShots(opts, page, cand, scen, gpu) {
  const shots = [];
  if (opts.noShots) return shots;
  await page.evaluate(() => window.LAB.api.setPaused(true));
  for (const view of opts.views) {
    const t0 = Date.now();
    let ok = true;
    try {
      ok = await page.evaluate((v) => window.LAB.api.snapshotCamera(v), view);
    } catch (err) {
      ok = false;
      console.warn(`[eval] snapshotCamera(${view}) 异常: ${(err && err.message) || err}`);
    }
    // 暂停后等两帧，确保 snapshotCamera 生效、画面已重绘
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))).catch(() => {});
    const rel = path.posix.join(opts.shotsDir, `${scen.id}__${cand}__${view}.png`);
    const abs = path.join(REPO_ROOT, rel);
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    let stats;
    try {
      const buf = await page.screenshot({ type: 'png' });
      await fsp.writeFile(abs, buf);
      stats = pngStats(buf);
      if (stats.nonBgRatio < opts.blankRatio) {
        console.warn(`[eval] 截图疑似空白 ${rel}（非背景像素 ${(stats.nonBgRatio * 100).toFixed(2)}%）`);
      }
    } catch (err) {
      stats = { decoded: false, error: String((err && err.message) || err), blank: null };
      console.warn(`[eval] 截图失败 ${rel}: ${stats.error}`);
    }
    shots.push({ view, file: rel, ok: ok !== false, ms: Date.now() - t0, ...stats, renderer: gpu && gpu.renderer });
  }
  return shots;
}

/* ========================================================================== */
/* 合理性校验（CONTRACT §3 / §6 + 任务的 invalid 规则）                        */
/* ========================================================================== */

function validateResult({
  metrics,
  trace,
  shots,
  drive,
  opts,
  expectedFrames,
  windowFrames,
  windowFramesMin = MIN_WINDOW_FRAMES,
  metricsSource,
  traceRateHz,
  animMsMax,
  animMsMaxGate,
  allowNullCadence = false,
  allowNullFootSlide = false,
}) {
  const reasons = [];
  const warnings = [];
  const missingMetrics = [];
  const badNumeric = [];

  if (!metrics || typeof metrics !== 'object') {
    reasons.push('getMetrics() 返回空/非对象');
  } else {
    for (const k of METRIC_KEYS) if (!(k in metrics)) missingMetrics.push(k);
    if (missingMetrics.length) reasons.push(`metrics 缺字段: ${missingMetrics.join(',')}`);
    for (const [k, v] of Object.entries(metrics)) {
      if (typeof v === 'number' && !Number.isFinite(v)) badNumeric.push(k);
    }
    if (badNumeric.length) reasons.push(`metrics 含 NaN/Infinity: ${badNumeric.join(',')}`);
    if (!(typeof metrics.fps === 'number' && Number.isFinite(metrics.fps) && metrics.fps > 0)) {
      reasons.push(`fps 非法（${fmt(metrics.fps)}），性能指标不可信`);
    } else if (metrics.fps < 45) {
      warnings.push(`fps=${fmt(metrics.fps, 1)} < 45（计时/指标可信度下降，可能受 headless 或后台节流影响）`);
    }

    // ── lead 指定的断言底线（不满足 → invalid，不许改数）───────────────
    if (!allowNullCadence) {
      if (metrics.cadence == null || !Number.isFinite(metrics.cadence)) {
        reasons.push(`cadence 为 ${fmt(metrics.cadence)}（窗口内没有可用步事件）`);
      }
    } else if (metrics.cadence != null && !Number.isFinite(metrics.cadence)) {
      reasons.push(`cadence 为 ${fmt(metrics.cadence)}（非有限值）`);
    }
    if (!(typeof metrics.footSlideMmPerSec === 'number' && Number.isFinite(metrics.footSlideMmPerSec))) {
      if (allowNullFootSlide) {
        warnings.push('该窗口无支撑相样本（站立时页面未自报 contact），footSlide 不可测（按 — 处理，不判 invalid）');
      } else {
        reasons.push(`footSlideMmPerSec 非有限数值（${fmt(metrics.footSlideMmPerSec)}）`);
      }
    }
    // 硬门槛口径：steady window(t>=3s) 内的 animMs 最大值，排除启动 warmup 尖峰；
    // 同时把"全程 max"记进 warning（若它超门槛但稳态达标，说明是 warmup 尖峰）。
    const gateValue = typeof animMsMaxGate === 'number' && Number.isFinite(animMsMaxGate)
      ? animMsMaxGate
      : typeof animMsMax === 'number' && Number.isFinite(animMsMax) ? animMsMax : metrics.animMs;
    if (!(typeof gateValue === 'number' && Number.isFinite(gateValue))) {
      reasons.push(`animMs 缺失/非有限数值（${fmt(gateValue)}）`);
    } else if (gateValue > ANIM_MS_HARD_LIMIT) {
      reasons.push(`硬门槛 animMs 稳态最大值=${fmt(gateValue, 2)}ms > ${ANIM_MS_HARD_LIMIT}ms（CONTRACT §6，判定不通过）`);
    }
    if (
      typeof animMsMax === 'number' && Number.isFinite(animMsMax) && animMsMax > ANIM_MS_HARD_LIMIT &&
      typeof gateValue === 'number' && gateValue <= ANIM_MS_HARD_LIMIT
    ) {
      warnings.push(
        `全程 animMs 最大值 ${fmt(animMsMax, 2)}ms 超门槛，但出现在启动 warmup（稳态 max ${fmt(gateValue, 2)}ms）→ 硬门槛按稳态判达标；原始全程值已保留在 animMsMax`,
      );
    }
    if (!(typeof windowFrames === 'number' && Number.isFinite(windowFrames)) || windowFrames < windowFramesMin) {
      reasons.push(`窗口帧数 ${fmt(windowFrames, 0)} < 阈值 ${windowFramesMin}（窗口不足，指标不可信）`);
    }
    if (metricsSource && !/metrics(Since|Range)\(/.test(metricsSource)) {
      warnings.push(`页面没有可用的 metricsSince/metricsRange，已回退全程 getMetrics()（${metricsSource}）`);
    }
  }

  const frames = trace && Array.isArray(trace.frames) ? trace.frames.length : 0;
  if (typeof traceRateHz === 'number' && traceRateHz > 80) {
    warnings.push(
      `trace 采样率 ${traceRateHz.toFixed(0)}Hz（高刷屏）：lab 已改为按 trace 时间戳推 dt，指标应与刷新率无关；` +
        `若仍有页面写死 DT=1/60，footSlide/jerk/pop 会按 60/rate 偏小`,
    );
  }
  if (!trace || !Array.isArray(trace.frames)) {
    reasons.push('getTrace() 结构非法（缺 frames 数组）');
  } else if (frames < expectedFrames * 0.8) {
    reasons.push(
      `trace 帧数 ${frames} < 期望 ${expectedFrames} × 0.8 = ${Math.round(expectedFrames * 0.8)}（帧率崩/采样不足/驱动频率不够）`,
    );
  }

  const blankThreshold = opts.blankRatio;
  for (const s of shots) {
    if (s.decoded === false) {
      warnings.push(`截图 ${s.view} 解码失败: ${s.error || ''}`);
      continue;
    }
    if (typeof s.nonBgRatio === 'number' && s.nonBgRatio < blankThreshold) {
      s.blank = true;
      warnings.push(`截图 ${s.view} 疑似空白（非背景像素 ${(s.nonBgRatio * 100).toFixed(2)}% < ${(blankThreshold * 100).toFixed(0)}%）`);
    }
  }
  if (shots.length && shots.every((s) => s.blank === true)) {
    reasons.push('三张截图全部空白（scene 没渲染 / 相机没对准 / 页面黑屏）');
  }
  if (!shots.length && !opts.noShots) warnings.push('未产出截图');

  if (drive) {
    if (drive.driverHz < 45) warnings.push(`驱动频率 ${fmt(drive.driverHz, 1)} Hz < 45（setCommand 投递偏慢）`);
    if (drive.note) warnings.push(drive.note);
  }

  return { status: reasons.length ? 'invalid' : 'ok', reasons, warnings, missingMetrics };
}

/* ========================================================================== */
/* 单场景执行                                                                 */
/* ========================================================================== */

async function runOne(ctx, cand, scen) {
  const { page, opts, gpu } = ctx;
  const t0 = Date.now();
  const points = scen.timeline();
  const firstCmd = points.length ? points[0].cmd : null;
  await armScenario(page, cand, firstCmd);

  let drive = null;
  try {
    drive = await driveInPage(page, points, scen.duration, cand);
  } catch (err) {
    const reason = String((err && err.message) || err);
    console.warn(`[eval] ${scen.id}/${cand} 页面内驱动失败，退化 Node 侧驱动：${reason}`);
    await armScenario(page, cand, firstCmd);
    drive = await driveFromNode(page, points, scen.duration, cand);
    drive.note = (drive.note ? drive.note + '；' : '') + reason;
  }
  const elapsedMs = Date.now() - t0;

  // 契约顺序：stopTrace → getMetrics/metricsSince(3)/metricsRange → getTrace → 截图
  await page.evaluate(() => window.LAB.api.stopTrace());
  const snap = await page.evaluate(
    ({ windows }) => {
      const A = window.LAB.api;
      const full = A.getMetrics();
      let steady = null;
      let steadyErr = null;
      if (typeof A.metricsSince === 'function') {
        try {
          steady = A.metricsSince(3);
        } catch (err) {
          steadyErr = String((err && err.message) || err);
        }
      }
      let ranges = null;
      if (Array.isArray(windows) && windows.length) {
        ranges = windows.map((w) => {
          try {
            if (typeof A.metricsRange !== 'function') throw new Error('页面没有 metricsRange');
            return { id: w.id, t0: w.t0, t1: w.t1, metrics: A.metricsRange(w.t0, w.t1) };
          } catch (err) {
            return { id: w.id, t0: w.t0, t1: w.t1, error: String((err && err.message) || err) };
          }
        });
      }
      return { full, steady, steadyErr, ranges, trace: A.getTrace(), command: A.command() };
    },
    { windows: scen.windows || null },
  );
  const shots = await takeShots(opts, page, cand, scen, gpu);
  await page.evaluate(() => window.LAB.api.setPaused(false)).catch(() => {});

  const trace = snap.trace || {};
  const allFrames = Array.isArray(trace.frames) ? trace.frames : [];
  const traceFrames = allFrames.length;
  const traceDt = typeof trace.dt === 'number' && trace.dt > 0 ? trace.dt : 1 / 60;
  // 实际 trace 采样率（lab 每个渲染帧采样一次；高刷屏可能 120Hz）
  let traceRateHz = null;
  if (traceFrames > 2) {
    const a = allFrames[0].t;
    const b = allFrames[traceFrames - 1].t;
    if (typeof a === 'number' && typeof b === 'number' && b > a) traceRateHz = (traceFrames - 1) / (b - a);
  }
  const expectedFrames = Math.round(scen.duration / traceDt);
  const every = Math.max(1, opts.traceEvery);
  const durationMs = Date.now() - t0;
  const fullMetrics = { ...(snap.full || {}) };
  const animMsMax =
    Number.isFinite(drive.maxAnimMs) ? drive.maxAnimMs
      : typeof fullMetrics.animMs === 'number' ? fullMetrics.animMs : null;
  // 硬门槛口径：稳态窗口(t>=3s)最大值，排除启动 warmup 尖峰；无稳态采样则回退全程 max
  const animMsMaxSteady = Number.isFinite(drive.maxAnimMsSteady) ? drive.maxAnimMsSteady : null;
  const animMsMaxGate = animMsMaxSteady != null ? animMsMaxSteady : animMsMax;
  const animMsMaxAt = drive.maxAnimMsAt == null ? null : drive.maxAnimMsAt;

  const base = {
    cand,
    scenario: scen.id,
    shots,
    renderer: gpu.renderer,
    rendererVendor: gpu.vendor,
    gpuMode: gpu.mode,
    ua: ctx.ua,
    ts: new Date().toISOString(),
    scenarioName: scen.name,
    scenarioDesc: scen.desc,
    drive,
    durationMs,
    elapsedMs,
    traceFrames,
    traceDt,
    traceRateHz,
    expectedTraceFrames: expectedFrames,
    traceSampleEvery: every,
    animMsMax,
    animMsMaxSteady,
    animMsMaxGate,
    animMsMaxAt,
    pageUrl: ctx.pageUrl,
  };

  const finalize = ({ metrics, metricsSource, windowFrames, windowFramesMin, allowNullCadence, allowNullFootSlide, traceSample, extraFields }) => {
    const validation = validateResult({
      metrics, trace, shots, drive, opts, expectedFrames, windowFrames, windowFramesMin, metricsSource, traceRateHz, animMsMax, animMsMaxGate, allowNullCadence, allowNullFootSlide,
    });
    const safeBad = [];
    const metricsSafe = jsonSafe(metrics, safeBad);
    const result = {
      ...base,
      ...(extraFields || {}),
      metrics: metricsSafe,
      traceSample: jsonSafe(traceSample),
      scenarioName: (extraFields && extraFields.scenarioName) || scen.name,
      scenarioDesc: (extraFields && extraFields.scenarioDesc) || scen.desc,
      status: validation.status,
      reasons: validation.reasons,
      warnings: validation.warnings,
      missingMetrics: validation.missingMetrics,
      hardGate: {
        metric: 'animMs',
        limit: ANIM_MS_HARD_LIMIT,
        value: animMsMaxGate,
        valueAll: animMsMax,
        valueSteady: animMsMaxSteady,
        pass: !!(typeof animMsMaxGate === 'number' && animMsMaxGate <= ANIM_MS_HARD_LIMIT),
      },
      traceSampleFrames: traceSample.length,
      windowFrames,
      windowFramesMin,
      steadyWindowSec: STEADY_WINDOW_SEC,
      metricsSource,
      extra: metricsSafe && metricsSafe.extra ? metricsSafe.extra : null,
      jumps: metricsSafe && metricsSafe.extra && typeof metricsSafe.extra.jumps === 'number' ? metricsSafe.extra.jumps : null,
      screenshots: shots.map((s) => ({ view: s.view, file: s.file, nonBgRatio: s.nonBgRatio })),
      nanReplaced: safeBad,
    };
    return result;
  };

  // ── 分窗场景（S4a/S4b/S4c）：一次跑完，按 metricsRange 出多条结果 ──
  if (Array.isArray(scen.windows) && scen.windows.length) {
    const rate = traceRateHz && traceRateHz > 1 ? traceRateHz : 60;
    const out = [];
    for (let wi = 0; wi < scen.windows.length; wi++) {
      const w = scen.windows[wi];
      const rec = (snap.ranges || []).find((r) => r.id === w.id) || null;
      const rangeMetrics = rec && rec.metrics ? rec.metrics : null;
      const windowFrames = rangeMetrics ? rangeMetrics.windowFrames ?? rangeMetrics.nFrames ?? 0 : 0;
      const windowFramesMin = Math.max(20, Math.min(MIN_WINDOW_FRAMES, Math.ceil((w.t1 - w.t0) * rate * 0.8)));
      const metrics = rangeMetrics ? { ...fullMetrics, ...rangeMetrics } : { ...fullMetrics };
      if (!rangeMetrics) metrics.windowFrames = 0;
      const metricsSource = rangeMetrics
        ? `metricsRange(${w.t0}, ${w.t1})（分窗）+ getMetrics() 性能字段`
        : `metricsRange 不可用（${rec && rec.error ? rec.error : '未知'}），退回 getMetrics() 全程`;
      const framesInWindow = allFrames.filter((f) => typeof f.t === 'number' && f.t >= w.t0 && f.t <= w.t1);
      const traceSample = framesInWindow.filter((_, i) => i % every === 0);
      out.push(
        finalize({
          metrics,
          metricsSource,
          windowFrames,
          windowFramesMin,
          allowNullCadence: !!w.allowNullCadence,
          allowNullFootSlide: !!w.allowNullFootSlide,
          traceSample,
          extraFields: {
            scenario: w.id,
            scenarioName: w.name,
            scenarioDesc: w.desc,
            window: { t0: w.t0, t1: w.t1, latencyOnly: !!w.latencyOnly },
            runScenario: scen.id,
            runTraceFrames: traceFrames,
            runTraceRateHz: traceRateHz,
            runAnimMsMax: animMsMax,
            runAnimMsMaxSteady: animMsMaxSteady,
            runAnimMsMaxGate: animMsMaxGate,
            animMsMaxWindowNote: 'animMs 最大值取整段 S4 运行（分窗内未单独采样）',
          },
        }),
      );
    }
    return out;
  }

  // ── 普通场景：metricsSince(3) 稳态窗口 ──
  const PERF_METRICS = new Set(['id', 't', 'fps', 'cpuMs', 'gpuMs', 'animMs', 'memMB']);
  const metrics = { ...fullMetrics };
  let metricsSource = 'getMetrics()（全程）';
  let windowFrames = null;
  if (snap.steady) {
    for (const [k, v] of Object.entries(snap.steady)) {
      if (PERF_METRICS.has(k) || k === 'nFrames') continue;
      metrics[k] = v;
    }
    metricsSource = `metricsSince(${STEADY_WINDOW_SEC})（稳态窗口，跳过入场过渡）+ getMetrics() 性能字段`;
    if (typeof snap.steady.windowFrames === 'number') windowFrames = snap.steady.windowFrames;
    else if (typeof snap.steady.nFrames === 'number') windowFrames = snap.steady.nFrames;
  }
  if (windowFrames == null) {
    windowFrames = allFrames.filter((f) => typeof f.t === 'number' && f.t >= STEADY_WINDOW_SEC).length;
    metricsSource = 'getMetrics()（全程）+ trace 回算稳态窗口（页面无 metricsSince）';
  }
  if (snap.steadyErr) metricsSource += `；metricsSince 异常: ${snap.steadyErr}`;
  metrics.windowFrames = windowFrames;
  metrics.steadyWindowSec = STEADY_WINDOW_SEC;

  // S1 步幅交叉核对：3 s 窗口步数少 → 与全程 getMetrics() 对比，差 >15% 标 ⚠
  let strideCheck = null;
  if (scen.id === 'S1') {
    const wv = metrics.strideLen;
    const fv = fullMetrics.strideLen;
    if (typeof wv === 'number' && Number.isFinite(wv) && typeof fv === 'number' && Number.isFinite(fv) && Math.abs(fv) > 1e-9) {
      const diffPct = (Math.abs(wv - fv) / Math.abs(fv)) * 100;
      strideCheck = { window: wv, full: fv, diffPct, warn: diffPct > 15 };
    }
  }

  const traceSample = allFrames.filter((_, i) => i % every === 0);
  const result = finalize({
    metrics,
    metricsSource,
    windowFrames,
    windowFramesMin: MIN_WINDOW_FRAMES,
    allowNullCadence: false,
    traceSample,
    extraFields: { strideCheck, runScenario: scen.id },
  });
  if (strideCheck && strideCheck.warn) {
    result.warnings.push(
      `S1 strideLen 窗口值 ${strideCheck.window.toFixed(3)} vs 全程 ${strideCheck.full.toFixed(3)} 相差 ${strideCheck.diffPct.toFixed(1)}% > 15%（窗口内步数少，用全程值交叉核对）`,
    );
  }
  return [result];
}

/* ========================================================================== */
/* 主流程                                                                     */
/* ========================================================================== */

async function main() {
  const opts = parseCli(process.argv.slice(2));
  const runStart = Date.now();
  const log = (...a) => { if (!opts.quiet) console.log(...a); };

  await fsp.mkdir(path.join(REPO_ROOT, opts.out), { recursive: true });
  await fsp.mkdir(path.join(REPO_ROOT, opts.shotsDir), { recursive: true });

  const chrome = findChrome(opts);
  log(`[eval] Chrome: ${chrome}`);

  const pageUrl = /^https?:/i.test(opts.page)
    ? opts.page
    : `${(opts.base || `http://127.0.0.1:${opts.port}`).replace(/\/+$/, '')}${opts.page}`;

  const srv = await ensureServer(opts, pageUrl);
  log(`[eval] 服务: ${srv.base}（${srv.kind}）${srv.warnings.length ? ' ⚠ ' + srv.warnings.join('；') : ''}`);

  let browser = null;
  let exitCode = 0;
  const meta = {
    tool: 'tools/eval.mjs',
    ts: new Date().toISOString(),
    pageUrl,
    server: { base: srv.base, kind: srv.kind, warnings: srv.warnings },
    chrome,
    gpu: null,
    candidates: null,
    scenarios: null,
    results: [],
    totalMs: 0,
    warnings: [],
  };

  try {
    const launch = await launchBrowser(opts, chrome);
    browser = launch.browser;
    const gpuInfo = { mode: launch.mode.name, headless: launch.mode.headless, renderer: launch.gpu.renderer, vendor: launch.gpu.vendor, webgl2: launch.gpu.webgl2, software: launch.software, attempts: launch.attempts };
    meta.gpu = gpuInfo;
    meta.warnings.push(...launch.warnings);
    for (const w of launch.warnings) console.warn(`[eval] ⚠ ${w}`);
    log(`[eval] GPU: ${gpuInfo.mode} · renderer=${gpuInfo.renderer}${launch.software ? '（软件光栅，fps 不可信）' : '（真 GPU）'}`);

    const version = await browser.version().catch(() => 'unknown');
    meta.chromeVersion = version;

    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
    const diag = attachDiagnostics(page);

    const resp = await page.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch((err) => {
      throw new Error(`打开 ${pageUrl} 失败: ${(err && err.message) || err}`);
    });
    if (resp && resp.status() >= 400) {
      printDiagnostics(diag, pageUrl);
      throw new Error(`评测页返回 HTTP ${resp.status()}：${pageUrl}（404 说明 --page 路径不对或文件还没建）`);
    }
    await waitLabReady(page, opts.readyTimeout, diag, pageUrl);
    log(`[eval] LAB.ready ✓`);

    // 候选清单：CONTRACT §1 要求 window.LAB.candidates；兼容 lab 现有的 api.listCandidates()
    const pageCands = await page.evaluate(() => {
      const L = window.LAB;
      if (!L) return [];
      if (Array.isArray(L.candidates) && L.candidates.length) return L.candidates.map((c) => c.id);
      if (L.api && typeof L.api.listCandidates === 'function') {
        try {
          const list = L.api.listCandidates();
          if (Array.isArray(list)) return list.map((c) => c.id);
        } catch { /* 继续 */ }
      }
      return [];
    });
    if (!pageCands.length) throw new Error('页面既没有 window.LAB.candidates，也没有可用的 LAB.api.listCandidates()，无法确定候选');
    const cands = opts.candidates ? opts.candidates.filter((c) => pageCands.includes(c)) : pageCands;
    const dropped = opts.candidates ? opts.candidates.filter((c) => !pageCands.includes(c)) : [];
    if (dropped.length) console.warn(`[eval] ⚠ 页面上不存在这些候选，已跳过: ${dropped.join(',')}`);
    if (!cands.length) throw new Error(`没有可评测候选。页面候选=[${pageCands.join(',')}]，--candidates=[${(opts.candidates || []).join(',')}]`);

    const scenIds = opts.scenarios ? opts.scenarios.filter((s) => SCENARIOS[s]) : Object.keys(SCENARIOS);
    if (!scenIds.length) throw new Error(`--scenarios 无有效值，可选: ${Object.keys(SCENARIOS).join(',')}`);

    const ua = await page.evaluate(() => navigator.userAgent);
    const pageCandMeta = await page
      .evaluate(() => {
        const L = window.LAB;
        try {
          if (L && L.api && typeof L.api.listCandidates === 'function') return L.api.listCandidates();
          if (L && Array.isArray(L.candidates)) return L.candidates.map((c) => ({ id: c.id, label: c.label, note: c.note }));
        } catch { /* 忽略 */ }
        return [];
      })
      .catch(() => []);
    meta.candidates = pageCands;
    meta.candidateMeta = pageCandMeta;
    meta.scenarioIds = scenIds;
    meta.ua = ua;
    meta.version = version;

    log(`[eval] 候选=[${cands.join(',')}] 场景=[${scenIds.join(',')}] 页面=${pageUrl}`);
    log(`[eval] 预计时长 ≈ ${scenIds.reduce((s, id) => s + SCENARIOS[id].duration, 0) * cands.length}s（+截图/启动开销）`);

    const results = [];
    const timings = {};
    for (const sid of scenIds) {
      const scen = SCENARIOS[sid];
      for (const cand of cands) {
        const runLabel = `${sid}/${cand}`;
        let runResults = [];
        const t0 = Date.now();
        try {
          runResults = await runOne({ page, opts, gpu: gpuInfo, ua, pageUrl }, cand, scen);
        } catch (err) {
          const message = String((err && err.stack) || err);
          console.error(`[eval] ✗ ${runLabel} 执行失败: ${message.split('\n')[0]}`);
          console.error(message.split('\n').slice(1, 6).join('\n'));
          printDiagnostics(diag, pageUrl);
          const windowIds = Array.isArray(scen.windows) && scen.windows.length ? scen.windows.map((w) => w.id) : [sid];
          const windowNames = Array.isArray(scen.windows) && scen.windows.length ? scen.windows.map((w) => w.name) : [scen.name];
          runResults = windowIds.map((wid, i) => ({
            cand,
            scenario: wid,
            scenarioName: windowNames[i],
            scenarioDesc: scen.desc,
            metrics: null,
            traceSample: [],
            shots: [],
            renderer: gpuInfo.renderer,
            gpuMode: gpuInfo.mode,
            ua,
            ts: new Date().toISOString(),
            status: 'invalid',
            reasons: [`评测执行异常: ${message.split('\n')[0]}`],
            warnings: [],
            missingMetrics: METRIC_KEYS.slice(),
            drive: null,
            durationMs: Date.now() - t0,
            hardGate: { metric: 'animMs', limit: ANIM_MS_HARD_LIMIT, value: null, pass: false },
            pageUrl,
            traceFrames: 0,
            expectedTraceFrames: Math.round(scen.duration * 60),
            windowFrames: 0,
            windowFramesMin: MIN_WINDOW_FRAMES,
            steadyWindowSec: STEADY_WINDOW_SEC,
            metricsSource: '执行异常',
            jumps: null,
            extra: null,
            traceRateHz: null,
            animMsMax: null,
            animMsMaxSteady: null,
            animMsMaxGate: null,
            animMsMaxAt: null,
          }));
        }
        for (const result of runResults) {
          const resLabel = `${result.scenario}/${cand}`;
          timings[resLabel] = result.durationMs;
          results.push(result);
          const file = path.join(REPO_ROOT, opts.out, `${result.scenario}__${cand}.json`);
          await writeJson(file, result);
          const st = result.status === 'ok' ? 'ok  ' : 'FAIL';
          const m = result.metrics || {};
          const shotsInfo = (result.shots || []).map((s) => (s.nonBgRatio == null ? '?' : `${(s.nonBgRatio * 100).toFixed(0)}%`)).join('/');
          const gateVal = result.animMsMax != null ? result.animMsMax : m.animMs;
          log(
            `[eval] ${st} ${resLabel.padEnd(7)} ${String(Math.round(result.durationMs / 1000)).padStart(2)}s ` +
              `fps=${fmt(m.fps, 1)} animMax=${fmt(gateVal, 2)}ms cad=${fmt(m.cadence, 1)} slide=${fmt(m.footSlideMmPerSec, 1)} ` +
              `lat=${m.latToTarget == null ? '—' : fmt(m.latToTarget, 0)} wf=${fmt(result.windowFrames, 0)}${result.windowFramesMin && result.windowFramesMin !== 120 ? `/${result.windowFramesMin}` : ''} jumps=${result.jumps == null ? '—' : result.jumps} ` +
              `shots=${(result.shots || []).length}${shotsInfo ? `(${shotsInfo})` : ''}` +
              (result.reasons.length ? `  ✗ ${result.reasons.join('；')}` : ''),
          );
          if (result.status !== 'ok') exitCode = 1;
        }
      }
    }

    meta.results = results.map((r) => ({
      cand: r.cand, scenario: r.scenario, status: r.status, reasons: r.reasons,
      durationMs: r.durationMs, shots: (r.shots || []).map((s) => s.file),
      fps: r.metrics && r.metrics.fps, animMs: r.metrics && r.metrics.animMs, animMsMax: r.animMsMax,
      animMsMaxSteady: r.animMsMaxSteady, animMsMaxGate: r.animMsMaxGate,
      windowFrames: r.windowFrames, windowFramesMin: r.windowFramesMin,
      traceFrames: r.traceFrames, expectedTraceFrames: r.expectedTraceFrames,
    }));
    meta.timings = timings;
    meta.totalMs = Date.now() - runStart;
    meta.okCount = results.filter((r) => r.status === 'ok').length;
    meta.invalidCount = results.length - meta.okCount;
    meta.gpuRenderer = gpuInfo.renderer;

    const resultsFile = path.join(REPO_ROOT, opts.out, 'eval-meta.json');
    await writeJson(resultsFile, meta);
    log(
      `[eval] 完成：${results.length} 个结果（ok=${meta.okCount}, invalid=${meta.invalidCount}）` +
        `  总耗时 ${(meta.totalMs / 1000).toFixed(1)}s`,
    );
    log(`[eval] 结果 json: ${path.relative(REPO_ROOT, path.join(REPO_ROOT, opts.out))}/<scenario>__<cand>.json`);
    log(`[eval] 截图: ${opts.shotsDir}/`);
    log(`[eval] 汇总: node tools/report.mjs --out ${opts.out}`);
  } finally {
    if (browser) await browser.close().catch(() => {});
    await srv.close().catch(() => {});
  }

  process.exitCode = exitCode;
}

main().catch((err) => {
  console.error(`[eval] 致命错误: ${(err && err.stack) || err}`);
  process.exitCode = 1;
});
