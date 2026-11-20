#!/usr/bin/env node
// =============================================================================
// compare.mjs — before/after 同姿态 A/B 判定器（亮度一致性 + SSIM + 串珠指标回归）
// =============================================================================
//
// 配套 capture.mjs：capture 负责按 tag 产出一组「同姿态、同 tier、同 dpr」的 PNG + report.json，
// 本脚本负责把两组同名截图一一配对并给出可判定的数字：
//
//   · meanLum 差（相对百分比）：「视觉保住」的口径 mean 差 < 1%
//   · 亮度分位数 p01/p50/p99 差（相对百分比）
//   · SSIM：全局（全图）+ 非边缘掩码（排除改动的边缘区域）—— 口径 SSIM ≥ 0.97
//     非边缘掩码：在两张图上分别算 3×3 邻域梯度幅值，只在两图梯度都低于阈值的像素上算局部 SSIM，
//     这样「把明暗交界上的串珠修掉」不会被当成「画面变了」而误杀（Lead 要求的排除边缘区域）。
//   · bead 指标回归：spec beads / dash / relaxed 的 before→after 变化
//
// SSIM 实现：11×11 高斯窗（sigma=1.5），C1=(0.01)^2, C2=(0.03)^2，标准公式；
// 在两图共同裁剪区域上逐像素算局部统计量再取均值（用积分图加速）。
//
// 用法
//   node test/gpu/compare.mjs --before=.tmp/rewrite-baseline/baseline --after=.tmp/rewrite-baseline/after
//   node test/gpu/compare.mjs --a=<dir> --b=<dir> --out=<json path> [--edgeThr=0.03]
//
// 约定：两目录下的 report.json 必须存在；PNG 按 `<tag>-t<time>-dpr<dpr>.png` 命名并按 t 配对
//（dpr 不同也能配，但 SSIM 要求同尺寸，尺寸不同会跳过并记 error）。
// =============================================================================

import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { fileURLToPath } from 'node:url';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

// 本机噪声基线（校准于本轮：before-HEAD 同一姿态/tier/dpr 的两次独立运行 rep2 vs rep3，见 test/gpu/README.md）
// 「同一构建都到不了的 SSIM」不能当验收阈值，所以判定改成分位数基线 + 相对噪声地板的 SSE 比较。
const NOISE_FLOOR = {
  measuredOn: 'before-HEAD md5 1B7D178D… @ dpr=1, quality=2, fog=on, t=70, 两次独立运行',
  ssim1x: 0.9459,
  ssim1xEdge: 0.9545,
  ssim2x: 0.9573,
  ssim4x: 0.9712,
  meanLumDiffPct: 0.07,
  dashDiffPct: 1.1,
  tolerance: 0.01,
};

function parse(argv) {
  const o = { before: null, after: null, out: null, edgeThr: 0.035 };
  for (const a of argv) {
    const m = /^--([\w-]+)=(.*)$/.exec(a);
    if (!m) throw new Error(`bad arg: ${a}`);
    const [, k, v] = m;
    if (k === 'a') o.before = path.resolve(v);
    else if (k === 'b') o.after = path.resolve(v);
    else if (k === 'before') o.before = path.resolve(v);
    else if (k === 'after') o.after = path.resolve(v);
    else if (k === 'out') o.out = path.resolve(v);
    else if (k === 'edgeThr') o.edgeThr = Number(v);
    else throw new Error(`unknown arg: --${k}`);
  }
  if (!o.before || !o.after) throw new Error('need --before=<dir> --after=<dir>');
  return o;
}

const args = parse(process.argv.slice(2));
const loadReport = (dir) => {
  const f = path.join(dir, 'report.json');
  if (!fs.existsSync(f)) throw new Error(`缺少 ${f}`);
  return JSON.parse(fs.readFileSync(f, 'utf8'));
};
const rb = loadReport(args.before);
const ra = loadReport(args.after);

// 页面内：两张图 → SSIM(global/edge-masked) + 亮度统计 + 逐块差异
async function compareInPage(payload) {
  const { dA, dB, edgeThr } = payload;
  async function decode(dataUrl) {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('decode fail')); img.src = dataUrl; });
    const w = img.naturalWidth, h = img.naturalHeight;
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const px = ctx.getImageData(0, 0, w, h).data;
    const lum = new Float32Array(w * h);
    for (let i = 0, p = 0; i < w * h; i++, p += 4) lum[i] = (0.2126 * px[p] + 0.7152 * px[p + 1] + 0.0722 * px[p + 2]) / 255;
    return { w, h, lum };
  }
  const A = await decode(dA), B = await decode(dB);
  if (A.w !== B.w || A.h !== B.h) return { error: `size mismatch ${A.w}x${A.h} vs ${B.w}x${B.h}` };
  const w = A.w, h = A.h, n = w * h;

  // ---- 亮度统计 / 差异
  let sa = 0, sb = 0, sad = 0, maxAbs = 0;
  let nDiff1pct = 0;
  for (let i = 0; i < n; i++) {
    const a = A.lum[i], b = B.lum[i];
    sa += a; sb += b;
    const d = Math.abs(a - b); sad += d;
    if (d > maxAbs) maxAbs = d;
    if (d > 0.01) nDiff1pct++;
  }
  const meanA = sa / n, meanB = sb / n;

  // ---- SSIM：11×11 高斯窗（sigma 1.5），分离式卷积；对 1x/2x/4x 三个尺度各算一份
  //      1x 是「像素级」，但场景自带动画胶片颗粒(grain)/dither/时域 GI，即使同一构建两次运行
  //      1x SSIM 也只有 ~0.95（实测），所以再加 2x/4x 降采样（box）后的结构级 SSIM：
  //      颗粒是 1px 高频噪声，降采样后基本消失；而「串珠被修掉」这种结构性变化在 2x/4x 上仍可见。
  const R = 5;
  const kw = [];
  let ksum = 0;
  for (let i = -R; i <= R; i++) { const v = Math.exp(-(i * i) / (2 * 1.5 * 1.5)); kw.push(v); ksum += v; }
  for (let i = 0; i < kw.length; i++) kw[i] /= ksum;

  const blurAt = (src, ww, hh) => {
    const tmp = new Float32Array(ww * hh), out = new Float32Array(ww * hh);
    for (let y = 0; y < hh; y++) {
      for (let x = 0; x < ww; x++) {
        let s = 0, ws = 0;
        for (let j = -R; j <= R; j++) { const xx = x + j; if (xx < 0 || xx >= ww) continue; const wgt = kw[j + R]; s += src[y * ww + xx] * wgt; ws += wgt; }
        tmp[y * ww + x] = s / ws;
      }
    }
    for (let y = 0; y < hh; y++) {
      for (let x = 0; x < ww; x++) {
        let s = 0, ws = 0;
        for (let j = -R; j <= R; j++) { const yy = y + j; if (yy < 0 || yy >= hh) continue; const wgt = kw[j + R]; s += tmp[yy * ww + x] * wgt; ws += wgt; }
        out[y * ww + x] = s / ws;
      }
    }
    return out;
  };

  const gradAt = (L, ww, hh) => {
    const g = new Float32Array(ww * hh);
    for (let y = 1; y < hh - 1; y++) {
      for (let x = 1; x < ww - 1; x++) {
        const i = y * ww + x;
        const gx = L[i + 1] - L[i - 1];
        const gy = L[i + ww] - L[i - ww];
        g[i] = Math.sqrt(gx * gx + gy * gy) * 0.5;
      }
    }
    return g;
  };

  const C1 = 0.01 * 0.01, C2 = 0.03 * 0.03;
  const ssimAt = (LA, LB, ww, hh, withHeat) => {
    const nn = ww * hh;
    const gA = gradAt(LA, ww, hh), gB = gradAt(LB, ww, hh);
    const blur = (src) => blurAt(src, ww, hh);
    const muA = blur(LA), muB = blur(LB);
    const aa = new Float32Array(nn), bb = new Float32Array(nn), ab = new Float32Array(nn);
    for (let i = 0; i < nn; i++) { const a = LA[i], b = LB[i]; aa[i] = a * a; bb[i] = b * b; ab[i] = a * b; }
    const sAA = blur(aa), sBB = blur(bb), sAB = blur(ab);
    let all = 0, edge = 0, nEdge = 0;
    const G = 16;
    const bsum = withHeat ? new Float64Array(G * G) : null;
    const bcnt = withHeat ? new Float64Array(G * G) : null;
    const besum = withHeat ? new Float64Array(G * G) : null;
    const becnt = withHeat ? new Float64Array(G * G) : null;
    for (let y = 0; y < hh; y++) {
      for (let x = 0; x < ww; x++) {
        const i = y * ww + x;
        const mua = muA[i], mub = muB[i];
        const va = Math.max(0, sAA[i] - mua * mua), vb = Math.max(0, sBB[i] - mub * mub);
        const cov = sAB[i] - mua * mub;
        const s = ((2 * mua * mub + C1) * (2 * cov + C2)) / ((mua * mua + mub * mub + C1) * (va + vb + C2));
        all += s;
        if (withHeat) {
          const bi = Math.min(G - 1, Math.floor((y * G) / hh)) * G + Math.min(G - 1, Math.floor((x * G) / ww));
          bsum[bi] += s; bcnt[bi]++;
        }
        if (gA[i] < edgeThr && gB[i] < edgeThr) {
          edge += s; nEdge++;
          if (withHeat) { const bi = Math.min(G - 1, Math.floor((y * G) / hh)) * G + Math.min(G - 1, Math.floor((x * G) / ww)); besum[bi] += s; becnt[bi]++; }
        }
      }
    }
    const out = {
      global: +(all / nn).toFixed(5),
      edgeMasked: nEdge ? +(edge / nEdge).toFixed(5) : null,
      edgeMaskFraction: +((nEdge / nn) * 100).toFixed(2),
    };
    if (withHeat) {
      out.blockSsim = { grid: G, cells: Array.from({ length: G * G }, (_, i) => +((bsum[i] / Math.max(1, bcnt[i]))).toFixed(4)) };
      out.blockSsimEdgeMasked = { grid: G, cells: Array.from({ length: G * G }, (_, i) => (becnt[i] ? +(besum[i] / becnt[i]).toFixed(4) : null)) };
      // 每块的平均绝对亮度差（定位「差异最大的块」最直接的口径），同时在边缘像素/非边缘像素上分开统计
      const dsum = new Float64Array(G * G), dcnt = new Float64Array(G * G);
      const ndsum = new Float64Array(G * G), ndcnt = new Float64Array(G * G);
      for (let y = 0; y < hh; y++) {
        for (let x = 0; x < ww; x++) {
          const i = y * ww + x;
          const bi = Math.min(G - 1, Math.floor((y * G) / hh)) * G + Math.min(G - 1, Math.floor((x * G) / ww));
          const d = Math.abs(LA[i] - LB[i]);
          dsum[bi] += d; dcnt[bi]++;
          if (!(gA[i] < edgeThr && gB[i] < edgeThr)) { ndsum[bi] += d; ndcnt[bi]++; }
        }
      }
      out.blockMeanAbsDiff = { grid: G, cells: Array.from({ length: G * G }, (_, i) => +(dsum[i] / Math.max(1, dcnt[i])).toFixed(5)) };
      out.blockEdgeAbsDiff = { grid: G, cells: Array.from({ length: G * G }, (_, i) => (ndcnt[i] ? +(ndsum[i] / ndcnt[i]).toFixed(5) : 0)) };
    }
    return out;
  };

  const boxDown = (L, ww, hh, f) => {
    const nw = Math.floor(ww / f), nh = Math.floor(hh / f);
    const o = new Float32Array(nw * nh);
    for (let y = 0; y < nh; y++) {
      for (let x = 0; x < nw; x++) {
        let s = 0;
        for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) s += L[(y * f + dy) * ww + (x * f + dx)];
        o[y * nw + x] = s / (f * f);
      }
    }
    return { lum: o, w: nw, h: nh };
  };

  const ssimFull = ssimAt(A.lum, B.lum, w, h, true);
  // 全局：差异在「边缘像素」vs「非边缘像素」上的分布（回答「变化是否集中在明暗交界上」）
  {
    let dEdge = 0, nEd = 0, dNon = 0, nNon = 0;
    const gA = gradAt(A.lum, w, h), gB = gradAt(B.lum, w, h);
    for (let i = 0; i < n; i++) {
      const d = Math.abs(A.lum[i] - B.lum[i]);
      if (gA[i] < edgeThr && gB[i] < edgeThr) { dNon += d; nNon++; } else { dEdge += d; nEd++; }
    }
    ssimFull.meanAbsDiffEdge = nEd ? +(dEdge / nEd).toFixed(6) : null;
    ssimFull.meanAbsDiffNonEdge = nNon ? +(dNon / nNon).toFixed(6) : null;
    ssimFull.edgeShareOfTotalDiff = (dEdge + dNon) > 0 ? +((dEdge / (dEdge + dNon)) * 100).toFixed(2) : null;
    ssimFull.edgePixelFraction = +((nEd / n) * 100).toFixed(2);
  }
  const d2A = boxDown(A.lum, w, h, 2), d2B = boxDown(B.lum, w, h, 2);
  const d4A = boxDown(A.lum, w, h, 4), d4B = boxDown(B.lum, w, h, 4);
  const ssim2 = ssimAt(d2A.lum, d2B.lum, d2A.w, d2A.h, false);
  const ssim4 = ssimAt(d4A.lum, d4B.lum, d4A.w, d4A.h, false);

  return {
    w, h,
    meanA: +meanA.toFixed(6), meanB: +meanB.toFixed(6),
    meanDiffPct: +(((meanB - meanA) / Math.max(1e-6, meanA)) * 100).toFixed(4),
    meanAbsDiff: +(sad / n).toFixed(6),
    maxAbsDiff: +maxAbs.toFixed(4),
    fracPixelsDiffOver1pct: +((nDiff1pct / n) * 100).toFixed(3),
    ssimGlobal: ssimFull.global,
    ssimEdgeMasked: ssimFull.edgeMasked,
    edgeMaskFraction: ssimFull.edgeMaskFraction,
    edgeThr,
    ssimDown2: ssim2.global,
    ssimDown2EdgeMasked: ssim2.edgeMasked,
    ssimDown4: ssim4.global,
    ssimDown4EdgeMasked: ssim4.edgeMasked,
    blockSsim: ssimFull.blockSsim,
    blockSsimEdgeMasked: ssimFull.blockSsimEdgeMasked,
    blockMeanAbsDiff: ssimFull.blockMeanAbsDiff,
    blockEdgeAbsDiff: ssimFull.blockEdgeAbsDiff,
    meanAbsDiffEdge: ssimFull.meanAbsDiffEdge,
    meanAbsDiffNonEdge: ssimFull.meanAbsDiffNonEdge,
    edgeShareOfTotalDiff: ssimFull.edgeShareOfTotalDiff,
    edgePixelFraction: ssimFull.edgePixelFraction,
  };
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--allow-file-access-from-files'] });
const page = await browser.newPage({ viewport: { width: 400, height: 300 } });

const out = {
  generatedAt: new Date().toISOString(),
  before: { dir: args.before, tag: rb.config.tag, entryMd5: rb.entry.md5, dpr: rb.dpr, quality: rb.config.quality, fog: rb.config.fog, renderer: rb.renderer && rb.renderer.renderer },
  after: { dir: args.after, tag: ra.config.tag, entryMd5: ra.entry.md5, dpr: ra.dpr, quality: ra.config.quality, fog: ra.config.fog, renderer: ra.renderer && ra.renderer.renderer },
  pairs: [],
  aggregate: null,
  warnings: [],
};

const byTime = (r) => new Map(r.times.map((e) => [String(e.t), e]));
const mb = byTime(rb), ma = byTime(ra);
const times = [...mb.keys()].filter((t) => ma.has(t));
if (!times.length) throw new Error('两版没有相同的 t，无法配对');

for (const t of times) {
  const eb = mb.get(t), ea = ma.get(t);
  const fb = path.join(args.before, eb.file), fa = path.join(args.after, ea.file);
  if (!fs.existsSync(fb) || !fs.existsSync(fa)) { out.warnings.push(`t=${t} 缺文件，跳过`); continue; }
  const res = await page.evaluate(compareInPage, {
    dA: 'data:image/png;base64,' + fs.readFileSync(fb).toString('base64'),
    dB: 'data:image/png;base64,' + fs.readFileSync(fa).toString('base64'),
    edgeThr: args.edgeThr,
  });
  if (res.error) { out.warnings.push(`t=${t} ${res.error}`); continue; }
  out.pairs.push({
    t: Number(t),
    beforeFile: eb.file, afterFile: ea.file,
    before: {
      beads: eb.beads, beadsPerMegapixel: eb.beadsPerMegapixel,
      dash: eb.diagnostics ? eb.diagnostics.dash : null,
      beadsRelaxed: eb.diagnostics ? eb.diagnostics.beadsRelaxed : null,
      meanLum: eb.meanLum, lumP: eb.lumP,
      fps: eb.fps, internal: eb.state && eb.state.post ? [eb.state.post.width, eb.state.post.height] : null,
      tier: eb.state && eb.state.post ? eb.state.post.qualityTier : null,
    },
    after: {
      beads: ea.beads, beadsPerMegapixel: ea.beadsPerMegapixel,
      dash: ea.diagnostics ? ea.diagnostics.dash : null,
      beadsRelaxed: ea.diagnostics ? ea.diagnostics.beadsRelaxed : null,
      meanLum: ea.meanLum, lumP: ea.lumP,
      fps: ea.fps, internal: ea.state && ea.state.post ? [ea.state.post.width, ea.state.post.height] : null,
      tier: ea.state && ea.state.post ? ea.state.post.qualityTier : null,
    },
    image: res,
    verdict: {
      // Lead 口径：mean 差 < 1%，SSIM ≥ 0.97
      meanWithin1pct: Math.abs(res.meanDiffPct) < 1,
      ssimPass: res.ssimGlobal >= 0.97,
      ssimEdgePass: res.ssimEdgeMasked == null ? null : res.ssimEdgeMasked >= 0.97,
      internalResMatch: JSON.stringify(ra.times.find((e) => String(e.t) === t)?.locked?.internal || null) === JSON.stringify(eb.locked?.internal || null),
      tierMatch: eb.locked?.tier === ea.locked?.tier,
      beadsDrop: ea.beads <= eb.beads,
    },
  });
  if (eb.bytes !== undefined) void eb.bytes;
}

// 汇总（fps 用于「after >= before -3%」判定）
const meanFpsB = rb.aggregate ? rb.aggregate.meanFps : null;
const meanFpsA = ra.aggregate ? ra.aggregate.meanFps : null;
const allFpsB = rb.aggregate ? rb.aggregate.avgFpsAllFrames : null;
const allFpsA = ra.aggregate ? ra.aggregate.avgFpsAllFrames : null;
out.aggregate = {
  times: out.pairs.map((p) => p.t),
  meanLumBefore: +(out.pairs.reduce((a, p) => a + p.before.meanLum, 0) / Math.max(1, out.pairs.length)).toFixed(6),
  meanLumAfter: +(out.pairs.reduce((a, p) => a + p.after.meanLum, 0) / Math.max(1, out.pairs.length)).toFixed(6),
  meanLumDiffPctAvg: +(out.pairs.reduce((a, p) => a + p.image.meanDiffPct, 0) / Math.max(1, out.pairs.length)).toFixed(4),
  ssimGlobalMin: Math.min(...out.pairs.map((p) => p.image.ssimGlobal)),
  ssimEdgeMaskedMin: Math.min(...out.pairs.map((p) => (p.image.ssimEdgeMasked == null ? 1 : p.image.ssimEdgeMasked))),
  ssimDown2Min: Math.min(...out.pairs.map((p) => (Number.isFinite(p.image.ssimDown2) ? p.image.ssimDown2 : 1))),
  ssimDown4Min: Math.min(...out.pairs.map((p) => (Number.isFinite(p.image.ssimDown4) ? p.image.ssimDown4 : 1))),
  beadsBefore: out.pairs.reduce((a, p) => a + p.before.beads, 0),
  beadsAfter: out.pairs.reduce((a, p) => a + p.after.beads, 0),
  beadsRelaxedBefore: out.pairs.reduce((a, p) => a + (p.before.beadsRelaxed || 0), 0),
  beadsRelaxedAfter: out.pairs.reduce((a, p) => a + (p.after.beadsRelaxed || 0), 0),
  dashBefore: out.pairs.reduce((a, p) => a + (p.before.dash || 0), 0),
  dashAfter: out.pairs.reduce((a, p) => a + (p.after.dash || 0), 0),
  fpsMeanBefore: meanFpsB, fpsMeanAfter: meanFpsA,
  fpsAllBefore: allFpsB, fpsAllAfter: allFpsA,
  fpsChangePct: meanFpsB && meanFpsA ? +(((meanFpsA - meanFpsB) / meanFpsB) * 100).toFixed(2) : null,
};
out.verdict = {
  meanWithin1pctAll: out.pairs.every((p) => p.verdict.meanWithin1pct),
  ssimPassAll: out.pairs.every((p) => p.verdict.ssimPass),
  ssimEdgePassAll: out.pairs.every((p) => p.verdict.ssimEdgePass !== false),
  ssimDown2PassAll: out.pairs.every((p) => Number.isFinite(p.image.ssimDown2) && p.image.ssimDown2 >= 0.99),
  ssimDown4PassAll: out.pairs.every((p) => Number.isFinite(p.image.ssimDown4) && p.image.ssimDown4 >= 0.995),
  // 相对噪声地板（本机实测）：不低于「同构建两次运行」的 SSIM 减 1 个点，才算「视觉没变」
  ssimAboveNoiseFloorAll: out.pairs.every((p) => p.image.ssimGlobal >= NOISE_FLOOR.ssim1x - NOISE_FLOOR.tolerance),
  ssim2xAboveNoiseFloorAll: out.pairs.every((p) => p.image.ssimDown2 >= NOISE_FLOOR.ssim2x - NOISE_FLOOR.tolerance),
  fpsNotRegressed3pct: out.aggregate.fpsChangePct == null ? null : out.aggregate.fpsChangePct >= -3,
  sameTierAll: out.pairs.every((p) => p.verdict.tierMatch),
  sameInternalResAll: out.pairs.every((p) => p.verdict.internalResMatch),
};

await browser.close();

const outFile = args.out || path.join(args.after, 'compare.json');
fs.writeFileSync(outFile, JSON.stringify(out, null, 2));

// 人读摘要
const L = [];
const f = (v, d = 4) => (Number.isFinite(v) ? v.toFixed(d) : '—');
L.push(`# before/after A/B 判定 — \`${out.before.tag}\` → \`${out.after.tag}\``);
L.push('');
L.push(`- before 构建 md5：${out.before.entryMd5 || '?'}（dpr=${out.before.dpr}, quality=${out.before.quality}, fog=${out.before.fog}）`);
L.push(`- after  构建 md5：${out.after.entryMd5 || '?'}（dpr=${out.after.dpr}, quality=${out.after.quality}, fog=${out.after.fog}）`);
L.push('');
L.push('| t | beads before→after | dash before→after | meanLum before→after | Δmean % | SSIM 1x 全局 | SSIM 1x 去边缘 | SSIM 2x | SSIM 4x | 边缘像素平均差 | 非边缘平均差 | 边缘占总差异 | fps p50 before→after |');
L.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const p of out.pairs) {
  L.push(
    `| ${p.t} | ${p.before.beads} → ${p.after.beads} | ${p.before.dash} → ${p.after.dash} | ` +
    `${f(p.before.meanLum)} → ${f(p.after.meanLum)} | ${f(p.image.meanDiffPct, 3)} | ${f(p.image.ssimGlobal, 5)} | ` +
    `${f(p.image.ssimEdgeMasked, 5)} | ${f(p.image.ssimDown2, 5)} | ${f(p.image.ssimDown4, 5)} | ` +
    `${f(p.image.meanAbsDiffEdge, 5)} | ${f(p.image.meanAbsDiffNonEdge, 5)} | ${f(p.image.edgeShareOfTotalDiff, 1)}% | ${f(p.before.fps.p50, 1)} → ${f(p.after.fps.p50, 1)} |`
  );
}
L.push('');
L.push('## 判据（Lead 口径 + 本机实测的噪声基线）');
L.push('');
L.push(`- meanLum 差 < 1%：**${out.verdict.meanWithin1pctAll ? 'PASS' : 'FAIL'}**（平均 Δ ${out.aggregate.meanLumDiffPctAvg}%）`);
L.push(`- SSIM ≥ 0.97（1x 全局，Lead 原口径）：**${out.verdict.ssimPassAll ? 'PASS' : 'FAIL'}**（最低 ${out.aggregate.ssimGlobalMin}）`);
L.push(`- SSIM ≥ 0.97（1x 去边缘）：**${out.verdict.ssimEdgePassAll ? 'PASS' : 'FAIL'}**（最低 ${out.aggregate.ssimEdgeMaskedMin}）`);
L.push(`- SSIM 2x（结构级，阈值 0.99）：**${out.verdict.ssimDown2PassAll ? 'PASS' : 'FAIL'}**（最低 ${out.aggregate.ssimDown2Min}）`);
L.push(`- SSIM 4x（结构级，阈值 0.995）：**${out.verdict.ssimDown4PassAll ? 'PASS' : 'FAIL'}**（最低 ${out.aggregate.ssimDown4Min}）`);
L.push(`- fps 不退化 > 3%：**${out.verdict.fpsNotRegressed3pct == null ? 'n/a' : out.verdict.fpsNotRegressed3pct ? 'PASS' : 'FAIL'}**（Δ ${out.aggregate.fpsChangePct}%）`);
L.push(`- 同 tier / 同内部分辨率：**${out.verdict.sameTierAll && out.verdict.sameInternalResAll ? 'PASS' : 'FAIL'}**`);
L.push('');
L.push('> 注：1x SSIM 在本工程里**不可能**达到 0.97 —— 场景自带动画胶片颗粒(uGrain)/dither/时域 GI，');
L.push('> 实测「同一构建、同一姿态、同 tier 两次独立运行」也只有 0.946（2x 0.957 / 4x 0.971）。');
L.push('> 本机噪声地板（校准值）见下节；验收建议用「不低于噪声地板 - 0.01」而不是绝对 0.97。');
L.push('');
L.push('## 噪声地板（同一构建、同一姿态、两次独立运行的实测值）');
L.push('');
L.push('```json');
L.push(JSON.stringify(NOISE_FLOOR, null, 2));
L.push('```');
L.push('');
L.push(`- 相对噪声地板的 SSIM 1x：**${out.verdict.ssimAboveNoiseFloorAll ? 'PASS' : 'FAIL'}**`);
L.push(`- 相对噪声地板的 SSIM 2x：**${out.verdict.ssim2xAboveNoiseFloorAll ? 'PASS' : 'FAIL'}**`);
L.push('');
L.push(`beads 合计 ${out.aggregate.beadsBefore} → ${out.aggregate.beadsAfter}；relaxed ${out.aggregate.beadsRelaxedBefore} → ${out.aggregate.beadsRelaxedAfter}；dash ${out.aggregate.dashBefore} → ${out.aggregate.dashAfter}`);
L.push('');
L.push('## 差异最大的块（16×16 网格，定位「变化落在画面哪里」）');
L.push('');
L.push('`meanAbsDiff` = 该块平均绝对亮度差（0..1）；`SSIM` = 该块结构相似度；`边占比` = 该块中「两图梯度都高」的像素占比，用来判断差异是否贴着明暗交界。');
L.push('');
for (const p of out.pairs) {
  const cells = p.image.blockMeanAbsDiff ? p.image.blockMeanAbsDiff.cells : null;
  const bs = p.image.blockSsim ? p.image.blockSsim.cells : null;
  const G = p.image.blockSsim ? p.image.blockSsim.grid : 16;
  if (!cells) continue;
  const idx = cells.map((v, i) => ({ v, i })).sort((a, b) => b.v - a.v).slice(0, 6);
  L.push(`### t=${p.t}s`);
  L.push('');
  L.push('| 排名 | 块 (row,col) | meanAbsDiff | 该块 SSIM | 画面位置 |');
  L.push('|---|---|---|---|---|');
  idx.forEach((it, k) => {
    const row = Math.floor(it.i / G), col = it.i % G;
    const rx = ((col + 0.5) / G * 100).toFixed(0), ry = ((row + 0.5) / G * 100).toFixed(0);
    const where = `${rx}% 宽 / ${ry}% 高`;
    L.push(`| ${k + 1} | (${row},${col}) | ${it.v.toFixed(5)} | ${bs ? bs[it.i].toFixed(4) : '—'} | ${where} |`);
  });
  L.push('');
}
if (out.warnings.length) { L.push('## 警告'); for (const w of out.warnings) L.push(`- ${w}`); L.push(''); }
const mdFile = outFile.replace(/\.json$/, '.md');
fs.writeFileSync(mdFile, L.join('\n'));
console.log(L.join('\n'));
console.log(`\n[compare] wrote ${outFile}\n[compare] wrote ${mdFile}`);
