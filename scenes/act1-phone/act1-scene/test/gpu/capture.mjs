#!/usr/bin/env node
// =============================================================================
// capture.mjs — 真实 GPU 下的「串珠 / beaded dashes」取证 + 性能基准
// =============================================================================
//
// 背景：AMD(ANGLE D3D11) 实机上，暗/暖场景里几何轮廓（吊顶板条、窗框、墙面收边）
// 会贴着一圈密集琥珀色「串珠小短划」。此前所有自动化验证其实静默跑在 SwiftShader 上，
// 所以这个缺陷没人量到过。本脚本的作用是**造一把尺子**：固定的姿态锁定、固定的视口/DPR、
// 截图 + 在 PNG 像素上跑 bead 指标 + 稳态帧时间采样，输出 report.json / summary.md，
// 供 Lead 在改后处理管线时做同姿态 A/B。
//
// 关键约定
//   1. 真 GPU 门禁：启动后读 UNMASKED_RENDERER_WEBGL，含 swiftshader/llvmpipe/software
//      就直接抛错退出（exit 2），绝不静默降级。
//   2. 姿态漂移：相机在两次运行之间会漂，所以**每一张截图前都重新 pose-lock**
//      （clock.pause + freezeHandheld(true) + seek(t) + setPose + skipFade）。
//      A/B 更可靠的做法是同一次 page session 内连续拍（本脚本每张图都是同一 session）。
//   3. 确定性：固定 viewport、固定 deviceScaleFactor、固定画质档（setQuality 强制，
//      关掉自适应）、剧情时钟暂停（不依赖真实墙钟动画）。
//   4. 不改构建：只读 index.html（默认 ROOT/index.html），绝不跑 build.mjs。
//
// 用法
//   node test/gpu/capture.mjs --tag=baseline --dpr=1.5 --headed --times=30,45,70,95
//   node test/gpu/capture.mjs --tag=baseline-dpr1 --dpr=1 --times=30,45,70,95
//
//   参数（都有默认值）
//     --url=<path>     要测的 html（默认 <ROOT>/index.html；可指向临时构建产物做 A/B）
//     --out=<dir>      产物目录（默认 <ROOT>/.tmp/rewrite-baseline）
//     --tag=<label>    产物前缀 / 子目录名（默认 run）
//     --dpr=1|1.25|1.5 deviceScaleFactor（同时透传给页面 ?dpr=，即手机层 RT 上限）
//     --width=1280 --height=720   固定视口（CSS px）
//     --times=30,45,70,95         剧情秒（每张图都会 seek 到这个秒数）
//     --quality=0|1|2             强制画质档（默认 2；自适应档会随帧时间跳档，破坏 A/B）
//     --fog=on|off                雾（默认 on=产品默认；off=老探针复现串珠用的暗场配置）
//     --pose=x,y,z,yaw,pitch      覆盖取证姿态（默认暗场走廊的 canonical 姿态）
//     --settle=<ms>    pose-lock 后的沉降时间（默认 150ms，约 9 帧）
//     --frames=<n>     稳态帧时间采样帧数（默认 120）
//     --headed         有头运行（默认 headless；两种模式都走真 GPU）
//
// 产物
//   <out>/<tag>/<tag>-t<t>-dpr<dpr>.png    截图
//   <out>/<tag>/report.json                机器可读报告
//   <out>/<tag>/summary.md                 人读摘要（含 16×16 热力图 ASCII）
//
// ---------------------------------------------------------------------------
// BEAD METRIC（严格按定义实现；Lead 的验收口径就是这一段）
// ---------------------------------------------------------------------------
//   把截图 PNG 解码到 canvas、取 ImageData，逐像素算亮度（sRGB 直接加权，0..1）：
//       lum = (0.2126 R + 0.7152 G + 0.0722 B) / 255
//   对每个像素取它的 3×3 邻域（**含中心像素本身，共 9 个样本**）：
//       mean9   = 9 个亮度的均值
//       median9 = 9 个亮度的中位数
//   满足全部三条即记为一个 bead（串珠像素）：
//       (1) lum    >= max(0.055, 2.2 * median9)   —— 明显亮于邻域
//       (2) lum    >= 1.8 * mean9                 —— 局部对比度足够
//       (3) mean9   < 0.45                        —— 邻域是暗区（不是明亮窗户/天空内部）
//   也就是「暗而带纹理的区域里孤立发亮的小点」。图像边界按 clamp（复制边缘像素）处理。
//   指标：
//       beads                 计数
//       beadsPerMegapixel     beads / (W*H/1e6)，跨 DPR 可比
//       heatmap               16×16 计数网格（行优先，自左上起）
//       meanLum / medianLum   整幅亮度均值 / 中位数
//   PNG 解码走 Chrome 自己（data URL → Image → canvas → getImageData），不引第三方库。
//
// ---------------------------------------------------------------------------
// PERF
// ---------------------------------------------------------------------------
//   每个时间点 pose-lock 后，丢弃 15 帧预热，再采 120 个原始 rAF 间隔（ms），
//   换算 fps=1000/ms，报 p50 / p90 / mean。调用量取 __TEST.post.stats
//   （post.js 在场景 pass 结束后从 renderer.info.render 抄下来的 calls/triangles），
//   同时附一份读取时刻的 engine.renderer.info.render 原值（infoRender）。
// =============================================================================

import { chromium } from 'playwright-core';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// ------------------------------------------------------------------ 路径 / 参数
const HERE = path.dirname(fileURLToPath(import.meta.url));   // <ROOT>/test/gpu
const ROOT = path.resolve(HERE, '..', '..');                 // <ROOT>
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const DEFAULTS = {
  url: path.join(ROOT, 'index.html'),
  out: path.join(ROOT, '.tmp', 'rewrite-baseline'),
  dpr: 1,
  width: 1280,
  height: 720,
  times: '30,45,70,95',
  tag: 'run',
  quality: 2,
  headed: false,
  settle: 150,
  frames: 120,
  fog: 'on',
  pose: '27,16.8,12.0,-1.5707963267948966,-0.02',
};

function parseArgs(argv) {
  const o = { ...DEFAULTS };
  for (const raw of argv) {
    const m = /^--([A-Za-z0-9_-]+)(?:=(.*))?$/.exec(raw);
    if (!m) throw new Error(`不认识的参数形式: ${raw}`);
    const key = m[1];
    const val = m[2];
    switch (key) {
      case 'headed': o.headed = true; break;
      case 'url': o.url = path.resolve(val); break;
      case 'out': o.out = path.resolve(val); break;
      case 'tag': o.tag = String(val); break;
      case 'dpr': o.dpr = Number(val); break;
      case 'width': o.width = Number(val); break;
      case 'height': o.height = Number(val); break;
      case 'times': o.times = String(val); break;
      case 'quality': o.quality = String(val); break;
      case 'settle': o.settle = Number(val); break;
      case 'frames': o.frames = Number(val); break;
      case 'fog': o.fog = String(val); break;
      case 'pose': o.pose = String(val); break;
      case 'help': case 'h': o.help = true; break;
      default: throw new Error(`不认识的参数: --${key}`);
    }
  }
  const times = String(o.times).split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n));
  if (!times.length) throw new Error('--times 必须至少给一个秒数');
  const p = String(o.pose).split(',').map(Number);
  if (p.length !== 5 || p.some((n) => !Number.isFinite(n))) throw new Error('--pose 需要 5 个数: x,y,z,yaw,pitch');
  if (!(o.dpr > 0)) throw new Error('--dpr 必须是正数');
  if (!['0', '1', '2', 'auto'].includes(String(o.quality))) throw new Error('--quality 只接受 0|1|2|auto');
  if (!['on', 'off'].includes(String(o.fog))) throw new Error('--fog 只接受 on|off');
  return {
    ...o,
    times,
    pose: { x: p[0], y: p[1], z: p[2], yaw: p[3], pitch: p[4] },
    frames: Math.max(30, Math.round(o.frames)),
    settle: Math.max(0, Math.round(o.settle)),
  };
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(0, 60).join('\n'));
  process.exit(0);
}

const OUT_DIR = path.join(args.out, args.tag);
fs.mkdirSync(OUT_DIR, { recursive: true });

const GPU_ARGS = [
  '--use-angle=d3d11',
  '--enable-gpu',
  '--disable-gpu-sandbox',
  '--no-sandbox',
  '--allow-file-access-from-files',
  '--disable-dev-shm-usage',
];
const SOFTWARE_RE = /swiftshader|llvmpipe|software|basic render/i;

const log = (...a) => console.log('[capture]', ...a);
const stamp = () => new Date().toISOString();

// ------------------------------------------------------------------ 统计小工具
function percentile(sortedAsc, q) {
  if (!sortedAsc.length) return null;
  const i = Math.min(sortedAsc.length - 1, Math.max(0, Math.ceil(q * sortedAsc.length) - 1));
  return sortedAsc[i];
}
function fpsStats(framesMs) {
  const v = framesMs.filter((x) => Number.isFinite(x) && x > 0);
  if (!v.length) return { p50: 0, p90: 0, mean: 0, n: 0 };
  const fps = v.map((ms) => 1000 / ms).sort((a, b) => a - b);
  const mean = fps.reduce((a, b) => a + b, 0) / fps.length;
  const r = (x) => Math.round(x * 10) / 10;
  return {
    p50: r(percentile(fps, 0.5)),
    p90: r(percentile(fps, 0.9)),
    mean: r(mean),
    msP50: Math.round((1000 / percentile(fps, 0.5)) * 100) / 100,
    n: fps.length,
  };
}

// ------------------------------------------------------------------ 页面内：bead 指标
// 这个函数被序列化进页面执行。返回纯 JSON。
async function beadMetricInPage(payload) {
  const { dataUrl, grid } = payload;
  const img = new Image();
  const decoded = new Promise((resolve, reject) => {
    img.onload = () => resolve(true);
    img.onerror = () => reject(new Error('PNG decode failed in page'));
  });
  img.src = dataUrl;
  await decoded;
  const w = img.naturalWidth | 0;
  const h = img.naturalHeight | 0;
  if (!w || !h) throw new Error('decoded image has zero size');

  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const px = ctx.getImageData(0, 0, w, h).data;

  const n = w * h;
  const lum = new Float32Array(n);
  let sum = 0;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const v = (0.2126 * px[p] + 0.7152 * px[p + 1] + 0.0722 * px[p + 2]) / 255;
    lum[i] = v;
    sum += v;
  }
  const sorted = Float32Array.from(lum).sort();
  const pct = (q) => (n ? sorted[Math.min(n - 1, Math.max(0, Math.round(q * (n - 1))))] : 0);
  const medianLum = n ? (n & 1 ? sorted[n >> 1] : (sorted[(n >> 1) - 1] + sorted[n >> 1]) / 2) : 0;
  const meanLum = n ? sum / n : 0;
  const lumP = { p01: pct(0.01), p05: pct(0.05), p50: pct(0.5), p95: pct(0.95), p99: pct(0.99) };

  // 16×16 热力图（beads 主口径 + dash 诊断各一份；主口径在默认配置下为 0 时用 dash 看分布）
  const g = Math.max(2, grid | 0);
  const heat = new Array(g * g).fill(0);
  const heatDash = new Array(g * g).fill(0);
  const cellX = new Int32Array(w);
  const cellY = new Int32Array(h);
  for (let x = 0; x < w; x++) cellX[x] = Math.min(g - 1, Math.floor((x * g) / w));
  for (let y = 0; y < h; y++) cellY[y] = Math.min(g - 1, Math.floor((y * g) / h));

  // 9 个样本的插入排序（含中心像素）
  const win = new Float64Array(9);
  const median9 = () => {
    const a = win;
    for (let i = 1; i < 9; i++) {
      const v = a[i];
      let j = i - 1;
      while (j >= 0 && a[j] > v) { a[j + 1] = a[j]; j--; }
      a[j + 1] = v;
    }
    return a[4];
  };

  // 主口径 beads（任务规定，严格实现）
  let beads = 0;
  // 补充诊断（**不是**验收口径，只用来在「低对比」配置下也能做 before/after A/B）：
  //   beadsRelaxed : 把 2.2×median / 1.8×mean 放宽到 1.6×/1.6×，阈值下限 0.10，暗区门槛不变
  //   dash         : 低对比虚线纹理 —— 邻域(8 样本, 不含中心)均值 < 0.55 且
  //                  v >= 1.10×mean8 且 v-mean8 >= 0.015（fog on + tier2 时串珠只有 ~1.2× 反差，
  //                  主口径数不出来，这条能数出来；HEAD vs WIP 同姿态校准 614 → 126）
  let beadsRelaxed = 0;
  let dash = 0;
  const at = (x, y) => {
    const xx = x < 0 ? 0 : x >= w ? w - 1 : x;   // clamp（复制边缘像素）
    const yy = y < 0 ? 0 : y >= h ? h - 1 : y;
    return lum[yy * w + xx];
  };

  for (let y = 0; y < h; y++) {
    const rowCell = cellY[y] * g;
    for (let x = 0; x < w; x++) {
      const v = lum[y * w + x];
      let k = 0;
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const val = at(x + dx, y + dy);
          win[k++] = val;
          s += val;
        }
      }
      const mean9 = s / 9;
      const mean8 = (s - v) / 8;

      // ---- 补充诊断 2：低对比虚线纹理（不依赖 median，先算，代价低）
      if (mean8 < 0.55 && v >= 1.1 * mean8 && v - mean8 >= 0.015) {
        dash++;
        heatDash[rowCell + cellX[x]]++;
      }

      if (mean9 >= 0.45) continue;                       // 条件(3) 暗区
      const med9 = median9();
      if (v >= 1.6 * mean9 && v >= Math.max(0.10, 1.6 * med9)) beadsRelaxed++;

      if (v < 1.8 * mean9) continue;                     // 条件(2) 局部对比
      const thr = Math.max(0.055, 2.2 * med9);           // 条件(1)
      if (v >= thr) {
        beads++;
        heat[rowCell + cellX[x]]++;
      }
    }
  }

  const perMpx = (c) => (n ? Math.round((c / (n / 1e6)) * 100) / 100 : 0);
  const r5 = (v) => Math.round(v * 1e5) / 1e5;
  return {
    w, h,
    beads,
    beadsPerMegapixel: perMpx(beads),
    meanLum: r5(meanLum),
    medianLum: r5(medianLum),
    lumP: { p01: r5(lumP.p01), p05: r5(lumP.p05), p50: r5(lumP.p50), p95: r5(lumP.p95), p99: r5(lumP.p99) },
    diagnostics: {
      beadsRelaxed,
      beadsRelaxedPerMegapixel: perMpx(beadsRelaxed),
      dash,
      dashPerMegapixel: perMpx(dash),
      dashRule: 'mean8 < 0.55 && v >= 1.10*mean8 && v-mean8 >= 0.015 (mean8 excludes centre)',
    },
    grid: g,
    heatmap: heat,
    heatmapDash: heatDash,
  };
}

// ------------------------------------------------------------------ 页面内：稳态帧时间
// 丢 warmup 帧预热，再采 samples 个原始 rAF 间隔（ms）。
async function sampleFrameTimesInPage({ warmup, samples }) {
  return await new Promise((resolve) => {
    const out = [];
    let last = 0;
    let i = 0;
    const total = warmup + samples;
    const step = (now) => {
      if (last > 0 && i > warmup) out.push(now - last);
      last = now;
      i++;
      if (i >= total) return resolve(out);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

// ------------------------------------------------------------------ 页面内：收敛等待
// pose-lock 之后画面并不是立刻稳定的：DOF 的 _smoothStrength/_smoothMaxCoc 用真实 dt 做
// 指数逼近（postfx/dof.js），镜头瞬移还会把 _speed 顶起来触发动态模糊。实测同样的
// 参数两次运行，一次拍到「糊掉的钟面」一次拍到「清晰的串珠」。所以要等到这些状态量稳定，
// 否则 before/after 的像素级指标不可比。
async function waitSettledInPage({ maxFrames }) {
  const T = window.__TEST;
  const p = T.post;
  const d = p && p.dof;
  const read = () => [
    p && Number.isFinite(p.fade) ? p.fade : 0,
    d && Number.isFinite(d._smoothStrength) ? d._smoothStrength : 0,
    d && Number.isFinite(d._smoothMaxCoc) ? d._smoothMaxCoc : 0,
    d && Number.isFinite(d._smoothFocus) ? d._smoothFocus : 0,
  ];
  const eps = 1e-5;
  let prev = read();
  let stable = 0;
  const speedOf = () => (d && Number.isFinite(d._speed) ? d._speed : 0);
  for (let i = 0; i < maxFrames; i++) {
    await new Promise((r) => requestAnimationFrame(r));
    const cur = read();
    let same = true;
    for (let k = 0; k < cur.length; k++) if (Math.abs(cur[k] - prev[k]) > eps) { same = false; break; }
    stable = same ? stable + 1 : 0;
    prev = cur;
    // 3 帧稳定 + 相机速度衰减到位（避免动态模糊）
    if (stable >= 3 && speedOf() < 0.05) {
      return { frames: i + 1, converged: true, values: cur, speed: speedOf() };
    }
  }
  return { frames: maxFrames, converged: false, values: prev, speed: speedOf() };
}

// ------------------------------------------------------------------ 启动 + 进入
function fail(msg, extra) {
  const err = new Error(msg);
  if (extra) err.extra = extra;
  return err;
}

const report = {
  generatedAt: stamp(),
  entry: { file: args.url, size: null, mtime: null },
  renderer: null,
  dpr: args.dpr,
  viewport: { width: args.width, height: args.height },
  config: {
    tag: args.tag, quality: args.quality, settleMs: args.settle, frames: args.frames,
    fog: args.fog, pose: args.pose, times: args.times, headed: args.headed,
  },
  times: [],
  aggregate: null,
  _frameMsPool: [],
  pageErrors: [],
  consoleErrors: [],
  warnings: [],
  error: null,
};

let browser = null;
let ctx = null;
let page = null;
let gpuInfo = null;
let naturalTier = null;
let postInfo = null;

const tryWriteReport = () => {
  try {
    fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  } catch (e) { console.error('[capture] 写 report.json 失败:', String(e)); }
  try {
    fs.writeFileSync(path.join(OUT_DIR, 'summary.md'), renderSummary(report).join('\n'));
  } catch (e) { console.error('[capture] 写 summary.md 失败:', String(e)); }
};

try {
  const entryStat = fs.statSync(args.url);
  report.entry.size = entryStat.size;
  report.entry.mtime = entryStat.mtime.toISOString();
  report.entry.md5 = crypto.createHash('md5').update(fs.readFileSync(args.url)).digest('hex').toUpperCase();

  browser = await chromium.launch({
    executablePath: CHROME,
    headless: !args.headed,
    args: GPU_ARGS,
  });

  // 真 GPU 门禁（在业务页面之前用一张空白页自检，避免被页面自己的 GL 状态干扰）
  {
    const probe = await browser.newPage();
    gpuInfo = await probe.evaluate(() => {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      if (!gl) return null;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
        version: gl.getParameter(gl.VERSION),
        isWebGL2: typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext,
      };
    });
    await probe.close();
    report.renderer = gpuInfo;
    if (!gpuInfo || !gpuInfo.renderer) throw fail('拿不到 WebGL 上下文 / renderer 字符串');
    if (SOFTWARE_RE.test(String(gpuInfo.renderer))) {
      throw fail(
        `真 GPU 门禁失败：UNMASKED_RENDERER_WEBGL = "${gpuInfo.renderer}"（软件光栅化器）。` +
        '本次数据不可用于视觉验收，直接失败而不是静默降级。'
      );
    }
    log('GPU:', gpuInfo.renderer, '|', gpuInfo.vendor);
  }

  ctx = await browser.newContext({
    viewport: { width: args.width, height: args.height },
    deviceScaleFactor: args.dpr,
  });
  page = await ctx.newPage();
  page.setDefaultTimeout(240000);
  page.on('pageerror', (e) => {
    const msg = String((e && e.stack) || e).slice(0, 800);
    report.pageErrors.push(msg);
    console.error('[capture] pageerror:', msg.split('\n')[0]);
  });
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = String(m.text()).slice(0, 500);
    report.consoleErrors.push(t);
    console.error('[capture] console.error:', t.slice(0, 200));
  });

  // ?dpr= 透传给手机层（device.js 的 RT 上限）；?quality= 强制画质档，禁掉自适应跳档
  const url = pathToFileURL(args.url);
  url.search = `?dpr=${args.dpr}&quality=${args.quality}`;
  log('goto', url.href);
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__TEST?.ready && document.querySelector('#start.show'), null, { timeout: 240000 });
  await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('#start')).opacity) > 0.99, null, { timeout: 60000 });

  // 首次进入 + 真 GPU 复检（读业务页面自己的 canvas，确认不是软件回退）
  const liveGpu = await page.evaluate(() => {
    const c = document.querySelector('canvas');
    if (!c) return { error: 'no canvas' };
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return { error: 'no gl context on page canvas' };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
      canvas: [c.width, c.height],
      css: [c.clientWidth, c.clientHeight],
    };
  });
  report.renderer.page = liveGpu;
  if (liveGpu.error) throw fail(`页面 canvas 异常: ${liveGpu.error}`);
  if (SOFTWARE_RE.test(String(liveGpu.renderer))) {
    throw fail(`真 GPU 门禁失败（页面 canvas）："${liveGpu.renderer}" 是软件光栅化器`);
  }
  log('page canvas GPU:', liveGpu.renderer, 'canvas px', liveGpu.canvas, 'css', liveGpu.css);

  const entryBox = await page.locator('#enterBtn').boundingBox();
  if (!entryBox) throw fail('找不到 #enterBtn 的 boundingBox（开始界面没出来？）');
  await page.mouse.click(entryBox.x + entryBox.width / 2, entryBox.y + entryBox.height / 2);
  await page.waitForFunction(() => window.__TEST.clock.started, null, { timeout: 120000 });

  // 进入后的冻结准备：跳过淡入、摘掉 lock-lost、行人自动生成关掉
  await page.evaluate(() => {
    const t = window.__TEST;
    t.skipFade();
    document.body.classList.remove('lock-lost');
    if (t.pedestrians) t.pedestrians.autoSpawn = false;
  });

  // 记录自适应档位的自然落点，然后强制到请求的档位（A/B 必须关掉自适应）
  naturalTier = await page.evaluate(() => {
    const q = window.__TEST.quality;
    if (!q) return null;
    try { return { tier: q.tier, auto: typeof q.auto === 'boolean' ? q.auto : null, forced: typeof q.forced === 'boolean' ? q.forced : null }; } catch (e) { return null; }
  });
  if (args.quality !== 'auto') {
    const applied = await page.evaluate((v) => window.__TEST.setQuality(v), Number(args.quality));
    report.warnings.push(`强制画质档 ${args.quality}（setQuality → ${applied}）；自然档位=${JSON.stringify(naturalTier)}`);
  } else {
    report.warnings.push('--quality=auto：画质档会随帧时间自适应跳档，跨运行 A/B 可能不同档，慎用');
  }
  log('natural quality tier:', JSON.stringify(naturalTier));

  const readState = () => page.evaluate(() => {
    const t = window.__TEST;
    const p = t.post;
    const e = t.engine;
    const r = e && e.renderer ? e.renderer : null;
    const num = (v) => (Number.isFinite(v) ? Math.round(v * 1e4) / 1e4 : null);
    return {
      storyT: t.clock && Number.isFinite(t.clock.t) ? num(t.clock.t) : null,
      battery: t.clock && Number.isFinite(t.clock.battery) ? num(t.clock.battery) : null,
      quality: t.quality ? { tier: t.quality.tier, auto: t.quality.auto, forced: t.quality.forced } : null,
      post: p ? {
        width: p.width, height: p.height,
        baseWidth: p.baseWidth ?? null, baseHeight: p.baseHeight ?? null,
        resScale: num(p.resScale), qualityTier: p.qualityTier,
        fogEnabled: !!p.fogEnabled, giEnabled: !!p.giEnabled, dofEnabled: !!p.dofEnabled,
        bloomEnabled: !!p.bloomEnabled, aaEnabled: !!p.aaEnabled,
        fade: num(p.fade),
      } : null,
      stats: p && p.stats ? {
        calls: p.stats.calls ?? null,
        triangles: p.stats.triangles ?? null,
        geometries: p.stats.geometries ?? null,
        textures: p.stats.textures ?? null,
      } : null,
      infoRender: r && r.info ? { calls: r.info.render.calls, triangles: r.info.render.triangles } : null,
      infoMemory: r && r.info ? { geometries: r.info.memory.geometries, textures: r.info.memory.textures, programs: r.info.programs ?? null } : null,
      canvas: r ? [r.domElement.width, r.domElement.height] : null,
      css: [window.innerWidth, window.innerHeight],
      dpr: window.devicePixelRatio,
    };
  });

  // pose-lock：每一张截图前都重跑一遍（Lead 要求：画质档也必须每张前钉死，两版同 tier 才可比）
  const lockPose = (t) => page.evaluate(({ t, pose, settle, fog, quality }) => {
    const T = window.__TEST;
    T.clock.pause();
    T.freezeHandheld(true);
    T.seek(t);
    T.clock.pause();
    // 画质档：先关自适应再强制到指定档（否则 quality.update 会根据帧时间跳档，
    // 导致 before/after 的内部分辨率 resScale 不同，视觉差异归因不清）
    if (T.quality && quality != null) {
      T.quality.auto = false;
      try { T.setQuality(quality); } catch (e) { /* 旧构建可能没有 setQuality */ }
    }
    T.setPose(pose.x, pose.y, pose.z, pose.yaw, pose.pitch);
    T.skipFade();
    document.body.classList.remove('lock-lost');
    // 雾是「串珠」复现的关键变量：老探针 g16/g18/g19 都是关雾的暗场才拍到，
    // 所以这里显式写成请求值，避免被页面/画质逻辑改回默认。
    if (T.post) T.post.fogEnabled = fog === 'on';
    return {
      t: T.clock.t,
      pos: [T.player.pos.x, T.player.pos.y, T.player.pos.z],
      yaw: T.player.yaw, pitch: T.player.pitch,
      fogEnabled: T.post ? !!T.post.fogEnabled : null,
      tier: T.quality ? T.quality.tier : null,
      tierAuto: T.quality ? T.quality.auto : null,
      internal: T.post ? [T.post.width, T.post.height] : null,
      resScale: T.post && Number.isFinite(T.post.resScale) ? Math.round(T.post.resScale * 1e4) / 1e4 : null,
      settle,
    };
  }, { t, pose: args.pose, settle: args.settle, fog: args.fog, quality: args.quality === 'auto' ? null : Number(args.quality) });

  // 先落一次姿态，把该区域 chunk 流式补齐（第一次从出生点跑到取证点是跨 chunk 的）
  await lockPose(args.times[0]);
  await page.evaluate(() => window.__TEST.waitChunks(200));
  await page.evaluate(() => window.__TEST.waitFrames(8));
  log('world chunks ready');

  for (const t of args.times) {
    const file = `${args.tag}-t${t}-dpr${args.dpr}.png`;
    const filePath = path.join(OUT_DIR, file);

    const locked = await lockPose(t);
    await page.evaluate(() => window.__TEST.waitFrames(2));   // 2 帧动画
    if (args.settle > 0) await page.waitForTimeout(args.settle); // + 短沉降（让 DOF/GI 时域平滑收敛）
    // 关键：等到 DOF/动态模糊状态量真正稳定（否则「糊掉的钟面」和「清晰的串珠」会混进同一组 A/B）
    const settleInfo = await page.evaluate(waitSettledInPage, { maxFrames: 90 });
    if (!settleInfo.converged) report.warnings.push(`t=${t} 状态量在 ${settleInfo.frames} 帧内未收敛（DOF/动态模糊可能仍在动）`);

    const png = await page.screenshot({ type: 'png', timeout: 120000 });
    fs.writeFileSync(filePath, png);

    // PNG 解码 + 指标：交给页面（Chrome 自己的 PNG 解码器 + canvas → getImageData）
    const dataUrl = 'data:image/png;base64,' + png.toString('base64');
    const metric = await page.evaluate(beadMetricInPage, { dataUrl, grid: 16 });

    // 稳态帧时间
    const frameMs = await page.evaluate(sampleFrameTimesInPage, { warmup: 15, samples: args.frames });
    const fps = fpsStats(frameMs);

    const state = await readState();
    const entry = {
      t,
      file,
      bytes: png.length,
      imagePixels: [metric.w, metric.h],
      beads: metric.beads,
      beadsPerMegapixel: metric.beadsPerMegapixel,
      meanLum: metric.meanLum,
      medianLum: metric.medianLum,
      lumP: metric.lumP,
      diagnostics: metric.diagnostics,
      heatmap: { grid: metric.grid, cells: metric.heatmap },
      heatmapDash: { grid: metric.grid, cells: metric.heatmapDash },
      fps,
      calls: state.stats ? state.stats.calls : null,
      triangles: state.stats ? state.stats.triangles : null,
      infoRender: state.infoRender,
      infoMemory: state.infoMemory,
      locked,
      settle: settleInfo,
      state,
    };
    report.times.push(entry);
    report._frameMsPool.push(...frameMs);
    if (!postInfo) postInfo = state.post;
    log(
      `t=${t} -> ${file}  ${metric.w}x${metric.h}  beads=${metric.beads}` +
      ` (${metric.beadsPerMegapixel}/Mpx) dash=${metric.diagnostics.dash} relaxed=${metric.diagnostics.beadsRelaxed}` +
      ` meanLum=${metric.meanLum} p50=${metric.lumP.p50} p99=${metric.lumP.p99} fps p50=${fps.p50} p90=${fps.p90} mean=${fps.mean}` +
      ` calls=${entry.calls} tris=${entry.triangles} internal=${state.post ? state.post.width + 'x' + state.post.height : '?'}` +
      ` settle=${settleInfo.frames}f${settleInfo.converged ? '' : '(未收敛)'}`
    );

    // 黑场/空帧自检：报告里明确写出来，不静默重试
    if (metric.meanLum < 0.012) {
      report.warnings.push(`t=${t} 截图接近全黑（meanLum=${metric.meanLum}）— 该帧不可用于视觉判定`);
      log(`⚠ t=${t} frame looks black (meanLum=${metric.meanLum})`);
    }
    if (report.pageErrors.length) {
      log(`⚠ 页面已抛 ${report.pageErrors.length} 个 pageerror，见 report.json`);
    }
  }

  const beadsTotal = report.times.reduce((a, e) => a + e.beads, 0);
  const fpsValues = report.times.map((e) => e.fps.mean).filter((v) => v > 0);
  const pool = report._frameMsPool.filter((v) => Number.isFinite(v) && v > 0);
  const poolFps = pool.map((ms) => 1000 / ms);
  const poolMeanFps = poolFps.length ? poolFps.reduce((a, b) => a + b, 0) / poolFps.length : 0;
  report.aggregate = {
    beads: beadsTotal,
    beadsPerMegapixelMean: report.times.length
      ? Math.round((report.times.reduce((a, e) => a + e.beadsPerMegapixel, 0) / report.times.length) * 100) / 100
      : null,
    meanFps: fpsValues.length ? Math.round((fpsValues.reduce((a, b) => a + b, 0) / fpsValues.length) * 10) / 10 : null,
    // 「整段 120 帧平均」：所有时间点的帧并池后取 fps 均值（与 per-time fps.mean 同口径）
    avgFpsAllFrames: poolMeanFps > 0 ? Math.round(poolMeanFps * 10) / 10 : null,
    pooledFrames: pool.length,
    // 补充诊断汇总（非验收口径）
    dashTotal: report.times.reduce((a, e) => a + (e.diagnostics ? e.diagnostics.dash : 0), 0),
    beadsRelaxedTotal: report.times.reduce((a, e) => a + (e.diagnostics ? e.diagnostics.beadsRelaxed : 0), 0),
    timesCaptured: report.times.length,
  };
  delete report._frameMsPool;
  log('aggregate:', JSON.stringify(report.aggregate));
} catch (e) {
  report.error = { message: String(e && e.message ? e.message : e), stack: String(e && e.stack ? e.stack : '').slice(0, 4000) };
  console.error('[capture] FAILED:', report.error.message);
  if (report.pageErrors.length) console.error('[capture] pageErrors:\n' + report.pageErrors.join('\n---\n'));
  if (report.consoleErrors.length) console.error('[capture] consoleErrors:\n' + report.consoleErrors.join('\n---\n'));
  tryWriteReport();
  if (browser) await browser.close().catch(() => {});
  process.exit(2);
}

tryWriteReport();
if (browser) await browser.close().catch(() => {});

log(`done -> ${path.join(OUT_DIR, 'report.json')}`);
const failed = report.error || report.times.length !== args.times.length || report.pageErrors.length > 0;
if (failed && !report.error) {
  log('⚠ 有异常（页面报错或截图张数不符），见 report.json；退出码 1');
  process.exit(1);
}

// ============================================================================
// summary.md
// ============================================================================
function renderSummary(r) {
  const L = [];
  const g = r.renderer || {};
  L.push(`# capture 基准报告 — \`${r.config.tag}\``);
  L.push('');
  L.push(`- 生成时间：${r.generatedAt}`);
  L.push(`- 入口：\`${r.entry.file}\`（${r.entry.size} bytes, md5 ${r.entry.md5 || '?'}, mtime ${r.entry.mtime}）`);
  L.push(`- 真 GPU：**${g.renderer || '?'}**（vendor: ${g.vendor || '?'}${g.version ? ', ' + g.version : ''}）`);
  L.push(`- 页面 canvas GPU：${(r.renderer && r.renderer.page && r.renderer.page.renderer) || '?'}`);
  L.push(`- DPR：${r.dpr}　视口：${r.viewport.width}×${r.viewport.height} CSS`);
  L.push(`- 强制画质档：${r.config.quality}　雾：${r.config.fog}　settle：${r.config.settleMs}ms　perf 采样：${r.config.frames} 帧`);
  L.push(`- 姿态（每张图重新锁）：x=${r.config.pose.x} y=${r.config.pose.y} z=${r.config.pose.z} yaw=${r.config.pose.yaw} pitch=${r.config.pose.pitch}`);
  L.push('');
  if (r.error) {
    L.push('## ❌ 运行失败');
    L.push('');
    L.push('```');
    L.push(r.error.message);
    L.push('```');
    L.push('');
  }
  if (r.times.length) {
    L.push('## 数值');
    L.push('');
    L.push('| t (s) | 截图 | 像素 | beads | beads/Mpx | dash | dash/Mpx | relaxed beads | lumP50 | lumP99 | meanLum | medianLum | fps p50 | p90 | mean | calls | tris | post 内部分辨率 | resScale | tier |');
    L.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
    const f = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '—');
    for (const e of r.times) {
      const s = e.state || {};
      const p = s.post || {};
      const d = e.diagnostics || {};
      const lp = e.lumP || {};
      L.push(
        `| ${e.t} | \`${e.file}\` | ${e.imagePixels[0]}×${e.imagePixels[1]} | **${e.beads}** | ${f(e.beadsPerMegapixel)} | ` +
        `${d.dash ?? '—'} | ${f(d.dashPerMegapixel)} | ${d.beadsRelaxed ?? '—'} | ${f(lp.p50, 4)} | ${f(lp.p99, 4)} | ` +
        `${f(e.meanLum, 4)} | ${f(e.medianLum, 4)} | ` +
        `${f(e.fps.p50, 1)} | ${f(e.fps.p90, 1)} | ${f(e.fps.mean, 1)} | ${e.calls ?? '—'} | ${e.triangles ?? '—'} | ` +
        `${p.width ?? '—'}×${p.height ?? '—'} | ${f(p.resScale, 3)} | ${p.qualityTier ?? '—'} |`
      );
    }
    L.push('');
    if (r.aggregate) {
      L.push(
        `**汇总**：beads 合计 **${r.aggregate.beads}**（平均 ${r.aggregate.beadsPerMegapixelMean}/Mpx），` +
        `dash 合计 ${r.aggregate.dashTotal}，relaxed beads 合计 ${r.aggregate.beadsRelaxedTotal}；` +
        `fps：各时间点 mean 的平均 **${r.aggregate.meanFps}**，整段 ${r.aggregate.pooledFrames} 帧并池平均 **${r.aggregate.avgFpsAllFrames}**`
      );
      L.push('');
    }
    L.push('## 16×16 热力图（串珠分布）');
    L.push('');
    L.push('字符按该图全局最大值归一化：` ` 0 · `.` <20% · `:` <40% · `+` <60% · `*` <80% · `#` 其余。');
    L.push('主口径 beads 在默认配置（tier2 + fog on）下恒为 0，所以同时给诊断口径 dash 的热力图 — 那才是串珠的真实分布。');
    L.push('');
    const chars = ' .:+*#';
    const heatBlock = (cells, gg) => {
      const max = Math.max(1, ...cells);
      const rows = [];
      for (let j = 0; j < gg; j++) {
        let row = '';
        for (let i = 0; i < gg; i++) {
          const v = cells[j * gg + i];
          const k = v === 0 ? 0 : Math.min(chars.length - 1, 1 + Math.floor((v / max) * (chars.length - 2)));
          row += chars[k];
        }
        rows.push(row);
      }
      return rows;
    };
    for (const e of r.times) {
      const gg = e.heatmap.grid;
      const dsh = e.heatmapDash || null;
      L.push(`### t=${e.t}s（beads=${e.beads}, dash=${e.diagnostics ? e.diagnostics.dash : '?'}）`);
      L.push('');
      if (e.beads > 0) {
        L.push('beads（主口径）：');
        L.push('');
        L.push('```');
        for (const row of heatBlock(e.heatmap.cells, gg)) L.push(row);
        L.push('```');
        L.push('');
      }
      if (dsh) {
        L.push('dash（诊断口径）：');
        L.push('');
        L.push('```');
        for (const row of heatBlock(dsh.cells, gg)) L.push(row);
        L.push('```');
        L.push('');
      }
    }
    L.push('## 后处理配置（首帧读取）');
    L.push('');
    const p0 = (r.times[0].state || {}).post || {};
    L.push('```json');
    L.push(JSON.stringify(p0, null, 2));
    L.push('```');
    L.push('');
  }
  if (r.warnings.length) {
    L.push('## 提示');
    L.push('');
    for (const w of r.warnings) L.push(`- ${w}`);
    L.push('');
  }
  if (r.pageErrors.length || r.consoleErrors.length) {
    L.push('## 页面错误（原文）');
    L.push('');
    for (const e of r.pageErrors.slice(0, 8)) { L.push('**pageerror**'); L.push('```'); L.push(e); L.push('```'); }
    for (const e of r.consoleErrors.slice(0, 8)) { L.push('**console.error**'); L.push('```'); L.push(e); L.push('```'); }
    L.push('');
  }
  L.push('## 指标定义');
  L.push('');
  L.push('逐像素亮度 `lum = (0.2126R + 0.7152G + 0.0722B)/255`；3×3 邻域（含中心，9 样本）的 mean9 / median9；');
  L.push('同时满足 `lum >= max(0.055, 2.2*median9)`、`lum >= 1.8*mean9`、`mean9 < 0.45` 记为 1 个 bead（暗区孤立亮点）。');
  L.push('边界按 clamp 复制边缘像素。PNG 由 Chrome 页面内解码。');
  L.push('');
  return L;
}
