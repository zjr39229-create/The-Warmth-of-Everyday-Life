// test/e2e/_e2e.mjs —— 第一幕 E2E 公共层（qa-perf 维护）
//
// 职责：
//   1) 目标解析：默认 file:// canonical index.html?dpr=1；env ACT1_URL / --url 覆盖；
//      --preview 用 .tmp/qa-preview.html（qa 自己构建的当前 src 预览，避免抢 Lead 的 canonical）。
//   2) 本地静态服务 + iframe harness：需要「嵌入外壳」语义（transition postMessage / 指针锁）
//      的用例用 harness 模式——同一个 http 源里 iframe 加载 target.html，
//      页面把收到的 postMessage 收进 window.__QA.messages，供 node 侧断言。
//   3) boot：加载 → 等 #start.show / __TEST → 真实点击 #enterBtn → 等 story.started / 帧推进。
//   4) 通用断言/证据/结果：check() / saveShot() / finish()（走 _browser.mjs 的 emitResult）。
//
// 约定（所有 e2e 文件）：
//   · 最后一个表达式调用 finish(...)，它打印 `##RESULT##{json}` 并 process.exit(0/1)
//   · 未经 run-browser-test.ps1 直接跑时会打印 CONTENDED 警告（计时不可信但功能断言仍有效）
//   · 所有截图落 <ACT1_EVIDENCE_DIR>/shots/*.png（run-all 传 1280×720）
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  REPO_ROOT, SCENE_ROOT, canonicalBuildInfo, chromeBaseline, evidenceDir, writeJson, rel,
  sleep, resultFromChecks, emitResult, newPage,
} from '../_browser.mjs';

export {
  REPO_ROOT, SCENE_ROOT, canonicalBuildInfo, chromeBaseline, evidenceDir, writeJson, rel, sleep, newPage,
};

export const CANONICAL = path.join(SCENE_ROOT, 'index.html');
export const PREVIEW = path.join(SCENE_ROOT, '.tmp', 'qa-preview.html');

// ---------------------------------------------------------------- 参数 / 环境
export function parseArgs(argv = process.argv.slice(2)) {
  const out = { _: [] };
  for (const a of argv) {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
    if (!m) { out._.push(a); continue; }
    out[m[1]] = m[2] === undefined ? true : m[2];
  }
  return out;
}

export const ARGS = parseArgs();

// 第二轮：支持用 ACT1_URL 覆盖目标（各 owner 的 .tmp/dev-*.html 开发产物）
//   ACT1_URL=file:///E:/Integration/scenes/act1-phone/act1-scene/.tmp/dev-orb.html
//   或 ACT1_URL=E:\Integration\...\.tmp\dev-orb.html
function envTargetBase() {
  const v = process.env.ACT1_URL;
  if (!v) return null;
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : 'file:///' + v.replace(/\\/g, '/');
}

/** 目标文件的真实路径（ACT1_URL > --url(不解析) > --preview > canonical） */
export function resolveTargetPath() {
  const v = process.env.ACT1_URL;
  if (v) {
    let p = /^file:\/\//i.test(v) ? decodeURIComponent(v.replace(/^file:\/\//i, '')) : v;
    // file:///E:/xxx → /E:/xxx → E:/xxx（Windows 盘符路径去掉多余前导斜杠，避免 E:\E:\...）
    if (/^\/[A-Za-z]:[\\/]/.test(p)) p = p.slice(1);
    return path.normalize(p.replace(/\//g, path.sep));
  }
  if (ARGS.preview || ARGS.preview === '') {
    if (!fs.existsSync(PREVIEW)) throw new Error(`--preview 但 ${PREVIEW} 不存在；先跑 node .tmp/build-preview.mjs --out=.tmp/qa-preview.html`);
    return PREVIEW;
  }
  return CANONICAL;
}

/** 目标构建指纹（dev 产物也记录，便于证据标注） */
export function targetBuildInfo() {
  const file = resolveTargetPath();
  try {
    const st = fs.statSync(file);
    return {
      file: rel(file),
      size: st.size,
      mtime: st.mtime.toISOString(),
      md5: crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex').toUpperCase(),
      isCanonical: path.resolve(file) === path.resolve(CANONICAL),
      isDevBuild: /[\\/]\.tmp[\\/]/.test(file),
    };
  } catch (e) {
    return { file: rel(file), error: String(e).slice(0, 300) };
  }
}

export function targetFile() {
  const env = envTargetBase();
  if (env) return null; // 显式 URL（ACT1_URL）
  if (ARGS.url) return null; // 显式 URL
  if (ARGS.preview || ARGS.preview === '') {
    if (!fs.existsSync(PREVIEW)) throw new Error(`--preview 但 ${PREVIEW} 不存在；先跑 node .tmp/build-preview.mjs --out=.tmp/qa-preview.html`);
    return PREVIEW;
  }
  return CANONICAL;
}

/** file:// URL（standalone 模式，不带外壳注入） */
export function fileUrl(extra = '?dpr=1') {
  const env = envTargetBase();
  if (env) {
    if (!extra) return env;
    return env + (env.includes('?') ? '&' + extra.slice(1) : extra);
  }
  const f = targetFile() || CANONICAL;
  const base = 'file:///' + f.replace(/\\/g, '/');
  if (!extra) return base;
  return base + (base.includes('?') ? '&' + extra.slice(1) : extra);
}

export function httpTargetUrl(origin) {
  return origin + '/__qa/target.html?dpr=1';
}

/** 未走 wrapper 的提示（计时字段不可信，但功能断言仍有效） */
export function guardWrapper(label) {
  const cb = chromeBaseline();
  if (cb.chromeBaseline < 0) {
    console.warn(`[${label}] ⚠ 未检测到 DSH_CHROME_COUNT：可能没有走 run-browser-test.ps1（串行锁/亲和性缺失），计时数字不可信`);
  } else if (cb.contended) {
    console.warn(`[${label}] ⚠ CONTENDED: chrome=${cb.chromeBaseline} (>4) — 计时不可信`);
  }
  return cb;
}

// ---------------------------------------------------------------- 静态服务 + harness
const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.bin': 'application/octet-stream', '.woff2': 'font/woff2',
};

const HARNESS_HTML = (targetSrc) => `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>act1 QA harness</title>
<style>html,body{margin:0;width:100%;height:100%;background:#000;overflow:hidden}
#f{width:100%;height:100%;border:0;display:block;background:#000}</style></head>
<body>
<iframe id="f" allow="fullscreen; autoplay; encrypted-media; pointer-lock" allowfullscreen src="${targetSrc}"></iframe>
<script>
window.__QA = { messages: [], errors: [], iframeLoaded: false, t0: performance.now() };
window.addEventListener('message', function (e) {
  try { window.__QA.messages.push({ data: e.data, at: performance.now() }); } catch (_) {}
});
window.addEventListener('error', function (e) { window.__QA.errors.push(String((e && e.message) || e)); });
document.getElementById('f').addEventListener('load', function () { window.__QA.iframeLoaded = true; });
</script>
</body></html>`;

/**
 * 启动 QA 静态服务（随机端口）。提供：
 *   /__qa/harness.html      外壳语义 harness（iframe + postMessage 采集）
 *   /__qa/target.html       当前 target（canonical 或 preview，单文件 inline 构建）
 *   /scenes/** /shell/**    仓库静态文件（给 fullflow/自检用）
 * @returns {{origin:string, port:number, close:()=>Promise<void>}}
 */
export async function startStaticServer({ target = null, port = 0 } = {}) {
  const targetPath = target || resolveTargetPath();
  const targetBytes = fs.readFileSync(targetPath);
  const server = http.createServer((req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      const pathname = decodeURIComponent(url.pathname);
      if (pathname === '/__qa/harness.html') {
        res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
        res.end(HARNESS_HTML('/__qa/target.html'));
        return;
      }
      if (pathname === '/__qa/target.html') {
        res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
        res.end(targetBytes);
        return;
      }
      if (pathname === '/__qa/health') {
        res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('ok'); return;
      }
      // 仓库静态资源（只读；限制在仓库根内）
      let file = path.resolve(REPO_ROOT, '.' + pathname);
      // 目录 → index.html（与 python http.server 行为一致：act2/act3 用目录 URL 预载）
      if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
        const idxFile = path.join(file, 'index.html');
        if (fs.existsSync(idxFile)) file = idxFile;
      }
      if (!file.startsWith(REPO_ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found'); return;
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      fs.createReadStream(file).pipe(res);
    } catch (e) {
      res.writeHead(500); res.end(String(e));
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  const p = server.address().port;
  return {
    origin: `http://127.0.0.1:${p}`,
    port: p,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

/** 在同源 harness 里打开 target，等 __TEST 就绪，返回 {page, frame, errors} */
export async function openHarness(browser, opts = {}) {
  const { width = 1280, height = 720, timeout = 150000 } = opts;
  const server = opts.server || await startStaticServer();
  const { page, errors } = await newPageSafe(browser, { width, height, label: 'harness' });
  page.on('pageerror', (e) => errors.pageErrors.push('harness: ' + String(e).slice(0, 400)));
  await page.goto(server.origin + '/__qa/harness.html', { waitUntil: 'domcontentloaded', timeout });
  const frame = await waitForFrame(page, /__qa\/target\.html/, timeout);
  await waitTestReady(frame, timeout);
  return { page, frame, server, errors, close: async () => { await page.context().close().catch(() => {}); } };
}

export async function waitForFrame(page, re, timeout = 150000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const f = page.frames().find((fr) => re.test(fr.url()));
    if (f) return f;
    await page.waitForTimeout(200);
  }
  throw new Error('等待 iframe 超时: ' + re);
}

/** 等 __TEST 可用的最小面（旧/新契约都有的 ready/frames） */
export async function waitTestReady(frame, timeout = 150000) {
  await frame.waitForFunction(() => !!(window.__TEST && (window.__TEST.ready || window.__READY)), null, { timeout, polling: 120 });
}

/** 等 __TEST.frames 涨到 n（rAF 在推进） */
export async function waitFrames(frame, n = 10, timeout = 60000) {
  const start = await frame.evaluate(() => (window.__TEST && window.__TEST.frames) || 0).catch(() => 0);
  await frame.waitForFunction(
    ({ start, n }) => ((window.__TEST && window.__TEST.frames) || 0) >= start + n,
    { start, n }, { timeout, polling: 60 },
  ).catch(() => {});
  return frame.evaluate(() => (window.__TEST && window.__TEST.frames) || 0).catch(() => -1);
}

// newPage 在 _browser.mjs，这里惰性转发避免循环 import 噪音
async function newPageSafe(browser, opts) {
  const mod = await import('../_browser.mjs');
  return mod.newPage(browser, opts);
}

// ---------------------------------------------------------------- boot（旧/新契约通用）
/**
 * standalone boot：goto file:// → 等 #start.show + __TEST → 真实点击 #enterBtn
 * @returns {{page, errors, numbers, checks}} numbers.bootMs / frames / batteryAtClick 等
 */
export async function bootStandalone(page, { url = null, timeout = 150000, settleMs = 1200 } = {}) {
  const t0 = Date.now();
  const target = url || fileUrl('?dpr=1&r=' + Date.now());
  await page.goto(target, { waitUntil: 'domcontentloaded', timeout });
  await page.waitForFunction(() => {
    const s = document.getElementById('start');
    return !!(s && s.classList.contains('show')) && !!(window.__TEST && (window.__TEST.ready || window.__READY));
  }, null, { timeout, polling: 120 });
  const bootMs = Date.now() - t0;
  const before = await page.evaluate(() => {
    const s = document.getElementById('start');
    const b = document.getElementById('enterBtn');
    const r = b ? b.getBoundingClientRect() : null;
    const hit = r ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
    return {
      show: !!s && s.classList.contains('show'),
      display: s ? getComputedStyle(s).display : null,
      pointerEvents: s ? getComputedStyle(s).pointerEvents : null,
      enterBtn: !!b,
      enterDisabled: !!(b && b.disabled),
      hitInStart: !!(hit && s && (hit === s || s.contains(hit))),
      injected: !!document.getElementById('shell-hide-act1-start'),
      ready: !!(window.__TEST && window.__TEST.ready),
    };
  });
  if (before.enterBtn) await page.click('#enterBtn', { force: true }).catch(() => {});
  await page.waitForTimeout(settleMs);
  const started = await page.evaluate(() => {
    const st = window.__TEST && window.__TEST.story;
    const clk = window.__TEST && window.__TEST.clock;
    const started = !!(st && (st.started || st.elapsed > 0)) || !!(clk && clk.t > 0);
    return { started, frames: (window.__TEST && window.__TEST.frames) || 0, battery: st && Number.isFinite(st.battery) ? st.battery : null };
  });
  return { bootMs, before, started, settleMs };
}

// ---------------------------------------------------------------- 断言 / 证据 / 收尾
export function makeChecks() {
  const checks = [];
  const check = (ok, label, detail = '') => {
    checks.push({ ok: !!ok, label, detail });
    console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? '  (' + detail + ')' : ''}`);
    return !!ok;
  };
  return { checks, check };
}

export function shotDir() {
  return evidenceDir('shots');
}

export async function saveShot(page, name) {
  const dir = shotDir();
  const file = path.join(dir, name.endsWith('.png') ? name : name + '.png');
  await page.screenshot({ path: file, timeout: 60000 }).catch((e) => console.warn('[shot] 失败:', String(e).slice(0, 200)));
  return rel(file);
}

/** 收集 page 内 __TEST.pageErrors / contextLost（旧实现可能没有，返回 null 表示「无此接口」） */
export async function pageTestErrors(frameOrPage) {
  return frameOrPage.evaluate(() => {
    const t = window.__TEST || {};
    const out = { pageErrors: null, contextLost: null };
    try {
      if (Array.isArray(t.pageErrors)) out.pageErrors = t.pageErrors;
      else if (t.pageErrors && Number.isFinite(t.pageErrors.length)) out.pageErrors = Array.from(t.pageErrors);
    } catch (_) {}
    try {
      if (t.contextLost && Number.isFinite(t.contextLost.total)) out.contextLost = t.contextLost.total;
      else if (Number.isFinite(t.contextLost)) out.contextLost = t.contextLost;
      else if (Number.isFinite(window.__CTX_LOSS)) out.contextLost = window.__CTX_LOSS;
    } catch (_) {}
    return out;
  }).catch(() => ({ pageErrors: null, contextLost: null }));
}

/**
 * 统一收尾：checks 全绿 → pass；pending 非空 → status=pending（不算 PASS）；
 * error → status=error。打印 ##RESULT## 并退出。
 * @param {{name,kind,checks,numbers,evidence,notes,pending,error,page?,errors?,browser?}} opts
 */
export async function finish(opts) {
  const { name, kind = 'e2e', checks = [], numbers = {}, evidence = [], notes = [], pending = null, error = null, browser = null, page = null } = opts;
  const extra = [];
  if (page) {
    const t = await pageTestErrors(page);
    if (t.contextLost != null) numbers.contextLoss = t.contextLost;
    extra.push(...evidence);
  }
  if (opts.errors) {
    const pe = opts.errors.pageErrors || [];
    const ce = opts.errors.consoleErrors || [];
    numbers.pageErrors = pe.length;
    numbers.consoleErrors = ce.length;
    if (pe.length) notes.push('pageerror: ' + pe.slice(0, 3).join(' | '));
    if (ce.length) notes.push('console.error: ' + ce.slice(0, 3).join(' | '));
  }
  if (browser) await browser.close().catch(() => {});
  const result = resultFromChecks({ name, kind, checks, numbers, evidence: [...new Set(extra)], notes, pending, error });
  emitResult(result);
  process.exit(result.pass ? 0 : 1);
}

/** 包一层统一异常出口：FATAL 也要落 ##RESULT##（runner 才能记 error 而不是超时） */
export function guardMain(name, kind, fn) {
  fn().catch(async (e) => {
    console.error('FATAL:', String((e && e.stack) || e).slice(0, 2000));
    const result = resultFromChecks({ name, kind, checks: [], numbers: {}, evidence: [], notes: [], error: e });
    emitResult(result);
    process.exit(1);
  });
}

export const sleepMs = sleep;
