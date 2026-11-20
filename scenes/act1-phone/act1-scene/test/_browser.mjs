// 统一的浏览器启动器 + QA 公共工具（qa-perf 维护）
//
// 规则（Lead 定）：
//   · 浏览器验证必须走 _work/tools/run-browser-test.ps1（串行锁 + chrome 钉 6 核）
//   · 迭代用 640×360，1280×720 只出终版图
//   · 测完必须 browser.close()
//   · 启动后自检：UNMASKED_RENDERER_WEBGL 是软件渲染（SwiftShader/llvmpipe）→ 警告并回退
//     SwiftShader；任何厂商的硬件 GPU（AMD/Intel/Apple/NVIDIA）都直接使用。
//     （旧规则要求 NVIDIA，结果在 AMD/Intel 机器上所有验收都静默跑在 SwiftShader 上，
//     只在真实 GPU 出现的渲染缺陷因此全部漏检。）
//
// 本文件同时是 QA 侧的公共库（test/e2e/**、test/perf/** 只从这里取浏览器/证据/统计工具）：
//   launchTestBrowser() / CHROME_PATH / REPO_ROOT / SCENE_ROOT
//   newPage(browser, {width,height})       → {page, errors:{pageErrors,consoleErrors}}
//   canonicalBuildInfo()                   → canonical index.html 的 {file,size,mtime,md5}
//   chromeBaseline()                       → {chromeBaseline, contended, timingReliable}
//   statsMs() / statsFps()                 → 帧时间/fps 的 p50/p95/p99
//   evidenceDir(sub)                       → 本轮证据目录（env ACT1_EVIDENCE_DIR 优先）
//   writeJson(file,obj) / saveExtras()
//   emitResult(result)                     → 打印 `##RESULT##{json}` 并落盘 <evidence>/<name>.json
//                                           （run-all.mjs 用这行汇总 results.json）
//
// 用法：
//   import { launchTestBrowser } from './_browser.mjs';
//   const browser = await launchTestBrowser();
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SCENE_ROOT = path.resolve(HERE, '..');            // scenes/act1-phone/act1-scene
export const REPO_ROOT = path.resolve(HERE, '..', '..', '..', '..'); // 仓库根

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
export const CHROME_PATH = CHROME;

// 注意：不要再手动加 --headless=new —— Playwright 自己会传 headless 参数，
// 重复/冲突会导致 renderer 进程直接崩（表现为 "Target page has been closed"）。
export const GPU_ARGS = [
  '--use-angle=d3d11',
  '--enable-gpu',
  '--disable-gpu-sandbox',
  '--no-sandbox',
  '--allow-file-access-from-files',
  '--disable-dev-shm-usage',
];
const SW_ARGS = [
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--disable-gpu-sandbox',
  '--allow-file-access-from-files',
];

async function probeGpu(browser) {
  const page = await browser.newPage();
  try {
    const info = await page.evaluate(() => {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      if (!gl) return null;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
      };
    });
    return info;
  } finally {
    await page.close();
  }
}

/**
 * 启动测试浏览器（默认硬件 dGPU；只有拿到软件渲染器时才回退 SwiftShader 并警告）。
 * @param {{forceGpu?: 'd3d11'|'swiftshader', args?: string[], env?: object}} [opts]
 */
export async function launchTestBrowser(opts = {}) {
  const force = opts.forceGpu;
  const baseArgs = force === 'swiftshader' ? SW_ARGS : GPU_ARGS;
  const args = [...baseArgs, ...(opts.args || [])];
  let browser = await chromium.launch({ executablePath: CHROME, args, env: opts.env });
  let info = await probeGpu(browser);
  // 任何硬件 GPU 都可以用；只有软件光栅化器（SwiftShader / llvmpipe / ANGLE software）
  // 才回退。旧规则要求 NVIDIA：在 AMD/Intel 机器上每次都静默回退 SwiftShader，
  // 使得只在真实 GPU 上出现的渲染缺陷（亮斑/串珠边）无法被验收发现。
  const software = !info || /swiftshader|llvmpipe|software|basic render/i.test(String(info.renderer));
  if (software && force !== 'swiftshader') {
    console.warn('[browser] ⚠ 只拿到软件渲染器，回退 SwiftShader：', JSON.stringify(info));
    await browser.close();
    browser = await chromium.launch({ executablePath: CHROME, args: SW_ARGS, env: opts.env });
    info = await probeGpu(browser);
  } else if (!software) {
    console.log('[browser] GPU:', info.renderer);
  }
  browser.__rendererInfo = info;
  return browser;
}

/** 新建页面 + 错误采集（pageerror / console.error 分开记，判定时都算错） */
export async function newPage(browser, { width = 1280, height = 720, deviceScaleFactor = 1, label = 'page' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor });
  const page = await context.newPage();
  page.setDefaultTimeout(180000);
  const errors = { pageErrors: [], consoleErrors: [] };
  page.on('pageerror', (e) => {
    const msg = String((e && e.stack) || e).slice(0, 600);
    errors.pageErrors.push(msg);
    console.error(`[${label}] pageerror:`, msg.split('\n')[0]);
  });
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = String(m.text()).slice(0, 400);
    errors.consoleErrors.push(text);
  });
  return { page, context, errors };
}

// ---------------------------------------------------------------- 构建指纹 / 负载
export function canonicalBuildInfo() {
  const file = path.join(SCENE_ROOT, 'index.html');
  try {
    const st = fs.statSync(file);
    return {
      file: 'scenes/act1-phone/act1-scene/index.html',
      size: st.size,
      mtime: st.mtime.toISOString(),
      mtimeMs: st.mtimeMs,
      md5: crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex').toUpperCase(),
    };
  } catch (e) {
    return { file: 'scenes/act1-phone/act1-scene/index.html', error: String(e) };
  }
}

/** wrapper（run-browser-test.ps1）会设 DSH_CHROME_COUNT；>4 说明有并发 chrome → 计时不可信 */
export function chromeBaseline() {
  const raw = process.env.DSH_CHROME_COUNT;
  const chromeBaseline = raw == null || raw === '' ? -1 : Number(raw);
  const contended = chromeBaseline > 4;
  return { chromeBaseline, contended, timingReliable: !contended };
}

// ---------------------------------------------------------------- 统计
/** 升序百分比（与 perf-monitor.ps1 的 Get-PerfStats 同口径：ceil(q*n)-1） */
export function percentile(values, q) {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const i = Math.min(v.length - 1, Math.max(0, Math.ceil(q * v.length) - 1));
  return v[i];
}

export function statsMs(frameMs) {
  const v = frameMs.filter((x) => Number.isFinite(x));
  if (!v.length) return null;
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const sorted = [...v].sort((a, b) => a - b);
  return {
    n: v.length,
    min: +sorted[0].toFixed(2),
    p50: +percentile(sorted, 0.5).toFixed(2),
    p95: +percentile(sorted, 0.95).toFixed(2),
    p99: +percentile(sorted, 0.99).toFixed(2),
    max: +sorted[sorted.length - 1].toFixed(2),
    mean: +mean.toFixed(2),
  };
}

export function statsFps(frameMs) {
  const v = frameMs.filter((x) => Number.isFinite(x) && x > 0);
  if (!v.length) return null;
  const fps = v.map((ms) => 1000 / ms);
  const sorted = [...fps].sort((a, b) => a - b);
  const mean = fps.reduce((a, b) => a + b, 0) / fps.length;
  return {
    n: fps.length,
    p50: +percentile(sorted, 0.5).toFixed(1),
    p95: +percentile(sorted, 0.95).toFixed(1),
    p99: +percentile(sorted, 0.99).toFixed(1),
    mean: +mean.toFixed(1),
    min: +sorted[0].toFixed(1),
    // 长帧计数（帧时间口径，常用预算阈值）
    over16_7: v.filter((x) => x > 16.7).length,
    over33_3: v.filter((x) => x > 33.3).length,
    over50: v.filter((x) => x > 50).length,
  };
}

// ---------------------------------------------------------------- 证据目录
/**
 * 本轮证据目录。优先 env ACT1_EVIDENCE_DIR（run-all/perf 会注入），
 * 否则回落到 _work/act1-rework/verify/tmp/<时间戳>/<sub>。
 */
export function evidenceDir(sub = '') {
  const base = process.env.ACT1_EVIDENCE_DIR
    || path.join(REPO_ROOT, '_work', 'act1-rework', 'verify', 'tmp', stamp());
  const dir = sub ? path.join(base, sub) : base;
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj, null, 2));
  return file;
}

/** 仓库相对路径（证据里统一用 / 分隔） */
export function rel(file) {
  return path.relative(REPO_ROOT, file).replace(/\\/g, '/');
}

// ---------------------------------------------------------------- 结果上报
/**
 * 统一结果行：最后一行 `##RESULT##{json}`，run-all.mjs 逐条解析。
 * result = {name, kind, pass, status?, ms?, numbers, evidence[], notes[], error?}
 */
export function emitResult(result) {
  const line = '##RESULT##' + JSON.stringify(result);
  console.log('\n' + line);
  try {
    const dir = evidenceDir();
    fs.writeFileSync(path.join(dir, result.name + '.json'), JSON.stringify(result, null, 2));
  } catch (e) {
    console.warn('[emitResult] 落盘失败:', String(e));
  }
  return result;
}

/** 汇总 checks → result；status: pass|fail|pending|error */
export function resultFromChecks({ name, kind, checks, numbers = {}, evidence = [], notes = [], pending = null, error = null }) {
  const failed = checks.filter((c) => !c.ok);
  const pass = !error && !pending && failed.length === 0 && checks.length > 0;
  return {
    name,
    kind,
    pass,
    status: error ? 'error' : pending ? 'pending' : pass ? 'pass' : 'fail',
    checks: checks.map((c) => ({ ok: !!c.ok, label: c.label, detail: c.detail })),
    failed: failed.map((c) => c.label),
    numbers,
    evidence,
    notes: pending ? [pending, ...notes] : notes,
    error: error ? String(error).slice(0, 2000) : null,
  };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
