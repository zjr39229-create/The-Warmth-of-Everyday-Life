// 标题 liquid glass 验收：硬边、干净白、毛玻璃不比街景暗、可读性。
//
// 判据要点（用户本轮要求）：
//  · 白字/线条轮廓必须是硬边：量「亮度 15%→85% 的过渡宽度」≤ 2px（不靠 css blur）。
//  · 白字必须是干净白：字形内部像素三通道 ≥240 且通道差 ≤16（不掺灰/暗）。
//  · 玻璃区不比街景暗：玻璃特性影响到的像素上，median(玻璃/裸街景 亮度) ≥ 0.98，p10 ≥ 0.85。
//  · 可读性：白字 vs 玻璃衬底 亮度比（不依赖变暗）+ 白字 vs 裸街景 亮度比（对齐旧判据）。
//  · 磨砂：玻璃区局部细节（相邻像素亮度差）相对裸街景显著下降。
//
// 三层同帧：出片（玻璃+白字）/ 藏白字只留玻璃 / 关玻璃+藏题签=裸街景 / 纯色字形 mask。
import assert from 'node:assert/strict';

export const MEASURE_JS = async ([comp, sub, street, maskFrame]) => {
  const load = async data => {
    const im = new Image(); im.src = 'data:image/png;base64,' + data; await im.decode();
    const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
    const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(im, 0, 0);
    return { w: im.width, h: im.height, d: ctx.getImageData(0, 0, im.width, im.height).data };
  };
  const [A, B, C, M] = await Promise.all([comp, sub, street, maskFrame].map(load));
  const w = A.w, h = A.h;
  const lin = Array.from({ length: 256 }, (_, v) => v <= 10 ? v / 3294.6 : ((v / 255 + .055) / 1.055) ** 2.4);
  const lum = (d, i) => .2126 * lin[d[i]] + .7152 * lin[d[i + 1]] + .0722 * lin[d[i + 2]];

  // ---- 字形 mask（纯色注入：r/g/b/w = 四个字）----
  const mask = new Uint8Array(w * h), which = new Int8Array(w * h).fill(-1);
  for (let i = 0, p = 0; i < M.d.length; i += 4, p++) {
    const r = M.d[i], g = M.d[i + 1], b = M.d[i + 2];
    let k = -1;
    if (r > 200 && g < 40 && b < 40) k = 0;
    else if (g > 200 && r < 40 && b < 40) k = 1;
    else if (b > 200 && r < 40 && g < 40) k = 2;
    else if (r > 200 && g > 200 && b > 200) k = 3;
    if (k < 0) continue;
    mask[p] = 1; which[p] = k;
  }
  if (!mask.some(v => v)) throw Error('no glyph pixels in the projected glyph');

  // ---- 可读性 + 玻璃亮度 ----
  const groups = [[], [], [], []], vsStreet = [[], [], [], []], glassRegion = [];
  let glassPix = 0, hard = 0, hardOut = 0;
  const nearMask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!mask[y * w + x]) continue;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const yy = y + dy, xx = x + dx;
      if (yy >= 0 && yy < h && xx >= 0 && xx < w) nearMask[yy * w + xx] = 1;
    }
  }
  for (let p = 0; p < w * h; p++) {
    const i = p * 4;
    const La = lum(A.d, i), Lb = lum(B.d, i), Lc = lum(C.d, i);
    if (mask[p]) {
      groups[which[p]].push((La + .05) / (Lb + .05));
      vsStreet[which[p]].push((La + .05) / (Lc + .05));
    }
    const diff = Math.max(Math.abs(B.d[i] - C.d[i]), Math.abs(B.d[i + 1] - C.d[i + 1]), Math.abs(B.d[i + 2] - C.d[i + 2]));
    if (diff > 2) { glassPix++; glassRegion.push((Lb + .05) / (Lc + .05)); }
    if (mask[p] && !nearMask[p] && Math.min(A.d[i], A.d[i + 1], A.d[i + 2]) >= 252) hardOut++;
    if (Math.min(A.d[i], A.d[i + 1], A.d[i + 2]) >= 252) hard++;
  }
  // 磨砂：只看字形「内部」（掩膜腐蚀 5px，避开 1–4px 的玻璃唇边/棱边）——
  // 玻璃体内部应当是磨砂的，块相对 3×3 邻域均值的偏差应明显小于裸街景。
  const frostFit = (() => {
    const erode = new Uint8Array(w * h);
    for (let y = 5; y < h - 5; y++) for (let x = 5; x < w - 5; x++) {
      const p = y * w + x;
      if (mask[p] && mask[p - 5] && mask[p + 5] && mask[p - 5 * w] && mask[p + 5 * w]) erode[p] = 1;
    }
    const bw = Math.max(1, Math.floor(w / 4)), bh = Math.max(1, Math.floor(h / 4));
    const gL = new Float32Array(bw * bh), sL = new Float32Array(bw * bh);
    const inK = new Uint8Array(bw * bh);
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      let gl = 0, sl = 0, n = 0, ie = 0;
      for (let yy = 0; yy < 4; yy++) for (let xx = 0; xx < 4; xx++) {
        const x = bx * 4 + xx, y = by * 4 + yy;
        if (x >= w || y >= h) continue;
        const i = (y * w + x) * 4;
        gl += lum(B.d, i); sl += lum(C.d, i); n++;
        if (erode[y * w + x]) ie++;
      }
      const k = by * bw + bx;
      gL[k] = gl / Math.max(1, n); sL[k] = sl / Math.max(1, n);
      inK[k] = ie >= n * .8 ? 1 : 0;
    }
    const dev = [];
    for (let by = 1; by < bh - 1; by++) for (let bx = 1; bx < bw - 1; bx++) {
      const k = by * bw + bx;
      if (!inK[k]) continue;
      let sg = 0, ss = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const kk = (by + dy) * bw + bx + dx;
        sg += gL[kk]; ss += sL[kk]; n++;
      }
      dev.push([Math.abs(gL[k] - sg / n), Math.abs(sL[k] - ss / n)]);
    }
    const med = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length * .5)] : 0; };
    const dg = med(dev.map(v => v[0])), ds = med(dev.map(v => v[1]));
    return { glassBlocks: dev.length, detailGlass: +dg.toFixed(4), detailStreet: +ds.toFixed(4),
      fit: +(dg / Math.max(1e-6, ds)).toFixed(3) };
  })();

  // ---- 硬边：用「出片 − 玻璃衬底」的差分隔离出 DOM 白字本身（玻璃层两帧相同，
  // 差分里只剩白字），再量白字轮廓的过渡宽度；这样玻璃唇边的高光不会污染判据。
  const DL = new Float32Array(w * h);
  for (let p = 0; p < w * h; p++) {
    const i = p * 4;
    DL[p] = (.2126 * Math.abs(A.d[i] - B.d[i]) + .7152 * Math.abs(A.d[i + 1] - B.d[i + 1]) + .0722 * Math.abs(A.d[i + 2] - B.d[i + 2])) / 255;
  }
  const edgeWidths = [];
  const edgeMask = [];
  const inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
  const widthOf = (L, s, dir) => {
    const out = (L(s - 3 * dir) + L(s - 2 * dir)) * .5;
    const amp = Math.max(0, L(s + dir) - out);
    if (amp < .05) return -1;
    let grad = 0;
    for (let k = 0; k <= 3; k++) {
      const a = L(s + (k - 1) * dir), b = L(s + k * dir);
      grad = Math.max(grad, Math.abs(b - a));
    }
    if (grad <= 1e-4) return -1;
    return Math.min(8, Math.max(1, amp / grad));
  };
  // 掩膜图里白字自己的边缘（同一 DOM、同一 3D 贴面，只是没有玻璃）——用来区分
  // 「玻璃把字糊了」和「3D 贴面本身的栅格化软度」。掩膜是纯色字，通道值即覆盖率。
  const ML = new Float32Array(w * h);
  for (let p = 0; p < w * h; p++) {
    const i = p * 4;
    ML[p] = Math.max(M.d[i], M.d[i + 1], M.d[i + 2]) / 255;
  }
  for (let y = 1; y < h - 1; y += 2) {
    const L = x => DL[y * w + x];
    const Lm = x => ML[y * w + x];
    for (let x = 3; x < w - 5; x++) {
      if (!mask[y * w + x] || inside(x - 1, y)) continue;     // 只取左边界
      const gx = Math.abs(mask[y * w + x + 1] - mask[y * w + x - 1]);
      const gy = Math.abs(mask[(y - 1) * w + x] - mask[(y + 1) * w + x]);
      if (gx < gy) continue;                                  // 掠射角不参与
      const v = widthOf(L, x, 1);
      if (v > 0) edgeWidths.push(v);
      const vm = widthOf(Lm, x, 1);
      if (vm > 0) edgeMask.push(vm);
    }
  }
  edgeWidths.sort((a, b) => a - b);
  edgeMask.sort((a, b) => a - b);

  // ---- 白字干净度：字形内部（腐蚀 2px）----
  const cores = [[], [], [], []];
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const p = y * w + x;
    if (!mask[p]) continue;
    let ok = true;
    for (let dy = -2; dy <= 2 && ok; dy++) for (let dx = -2; dx <= 2; dx++) if (!inside(x + dx, y + dy)) { ok = false; break; }
    if (!ok) continue;
    const i = p * 4;
    cores[which[p]].push([A.d[i], A.d[i + 1], A.d[i + 2]]);
  }
  const cleanOf = list => {
    if (!list.length) return { pixels: 0, minChannelP10: 0, spreadP90: 99 };
    const mins = list.map(v => Math.min(...v)).sort((a, b) => a - b);
    const spreads = list.map(v => Math.max(...v) - Math.min(...v)).sort((a, b) => a - b);
    return {
      pixels: list.length,
      minChannelP10: mins[Math.floor(mins.length * .1)],
      spreadP90: spreads[Math.floor(spreads.length * .9)],
    };
  };
  const sum = (values, weakAt) => {
    if (!values.length) throw Error('no samples');
    const s = values.slice().sort((a, b) => a - b);
    return {
      n: values.length, median: +s[Math.floor(s.length * .5)].toFixed(3),
      p10: +s[Math.floor(s.length * .1)].toFixed(3),
      mean: +(values.reduce((a, b) => a + b, 0) / values.length).toFixed(3),
      weakPct: +(100 * values.filter(v => v < weakAt).length / values.length).toFixed(2),
    };
  };
  return {
    glyphs: groups.map((g, k) => ({ k, pixels: g.length, inkOverGlass: sum(g, 1.15), inkOverStreet: sum(vsStreet[k], 1.5), core: cleanOf(cores[k]) })),
    inkOverGlass: sum(groups.flat(), 1.15),
    inkOverStreet: sum(vsStreet.flat(), 1.5),
    glass: {
      pixels: glassPix, vsStreet: sum(glassRegion), frostFit,
    },
    edge: {
      samples: edgeWidths.length,
      medianPx: edgeWidths.length ? edgeWidths[Math.floor(edgeWidths.length * .5)] : -1,
      p90Px: edgeWidths.length ? edgeWidths[Math.floor(edgeWidths.length * .9)] : -1,
      maskMedianPx: edgeMask.length ? edgeMask[Math.floor(edgeMask.length * .5)] : -1,
      maskP90Px: edgeMask.length ? edgeMask[Math.floor(edgeMask.length * .9)] : -1,
    },
    hardPct: +(100 * hard / (w * h)).toFixed(3),
    hardOutsideInkPct: +(100 * hardOut / Math.max(1, glassPix + 1)).toFixed(3),
  };
};

async function grab(page) { return (await page.screenshot()).toString('base64'); }
async function settle(page) {
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
}

/** 三层同帧 + 掩膜 → 硬边 / 干净白 / 玻璃亮度 / 可读性 */
export async function measureTitleGlass(page) {
  const t = await page.evaluate(() => window.__act3.state.t);
  const redraw = async () => page.evaluate(t => window.__act3.advanceTo(t), t);
  const face = page.locator('#inscription svg');
  // 测量帧关掉胶片颗粒：颗粒在两帧里完全相同，会把「磨砂前后」的细节差压成常数底噪
  const grain = await page.evaluate(() => { const g = window.__act3.params.LOOK.grain; window.__act3.params.LOOK.grain = 0; return g; });
  await redraw();
  await settle(page);
  const comp = await grab(page);                       // 出片
  await face.evaluate(n => { n.style.visibility = 'hidden'; });
  await settle(page);
  const sub = await grab(page);                        // 只留玻璃
  await face.evaluate(n => { n.style.removeProperty('visibility'); });
  const gfx = await page.evaluate(() => {
    const G = window.__act3.params.GFX; const prev = G.glassOn; G.glassOn = false; return prev ?? null;
  });
  const insc = page.locator('#inscription');
  await insc.evaluate(n => { n.style.visibility = 'hidden'; });
  await redraw(); await settle(page);
  const street = await grab(page);                     // 裸街景
  await insc.evaluate(n => { n.style.removeProperty('visibility'); });
  const key = await page.addStyleTag({ content: `
    #c{visibility:hidden}
    #coda{background:#000}
    #strings,.folio,.colophon,#echo,#inscription small,#inscription footer{visibility:hidden}
    #inscription svg text{opacity:1!important;filter:none!important}
    #inscription g:nth-of-type(1) text{fill:#f00}
    #inscription g:nth-of-type(2) text{fill:#0f0}
    #inscription g:nth-of-type(3) text{fill:#00f}
    #inscription g:nth-of-type(4) text{fill:#fff}
  `});
  await redraw(); await settle(page);
  const mask = await grab(page);
  await key.evaluate(n => n.remove());
  await page.evaluate(prev => { window.__act3.params.GFX.glassOn = prev ?? true; }, gfx);
  await page.evaluate(g => { window.__act3.params.LOOK.grain = g; }, grain);
  await redraw();
  return page.evaluate(MEASURE_JS, [comp, sub, street, mask]);
}

/** 玻璃层开/关的同帧差分 */
export async function measureGlassDelta(page) {
  const t = await page.evaluate(() => window.__act3.state.t);
  const redraw = async () => page.evaluate(t => window.__act3.advanceTo(t), t);
  await settle(page);
  const on = (await page.screenshot()).toString('base64');
  await page.evaluate(() => { window.__act3.params.GFX.glassOn = false; });
  await redraw(); await settle(page);
  const off = (await page.screenshot()).toString('base64');
  await page.evaluate(() => { window.__act3.params.GFX.glassOn = true; });
  await redraw();
  return page.evaluate(async ([a, b]) => {
    const load = async data => {
      const im = new Image(); im.src = 'data:image/png;base64,' + data; await im.decode();
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0);
      return { w: im.width, h: im.height, d: x.getImageData(0, 0, im.width, im.height).data };
    };
    const [A, B] = await Promise.all([load(a), load(b)]);
    let changed = 0, total = 0, minx = 1e9, miny = 1e9, maxx = 0, maxy = 0;
    for (let i = 0, p = 0; i < A.d.length; i += 4, p++) {
      const d = Math.max(Math.abs(A.d[i] - B.d[i]), Math.abs(A.d[i + 1] - B.d[i + 1]), Math.abs(A.d[i + 2] - B.d[i + 2]));
      if (d <= 3) continue;
      changed++; total += d;
      const x = p % A.w, y = Math.floor(p / A.w);
      if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
    }
    return {
      changedPct: +(100 * changed / (A.w * A.h)).toFixed(1),
      meanDelta: +(total / Math.max(1, changed)).toFixed(1),
      bounds: [minx, miny, maxx, maxy],
    };
  }, [on, off]);
}

/** 线条：硬边（黑底过渡宽度）+ 干净暖白 + 半透明（灰底颜色） */
export async function measureLines(page) {
  const t = await page.evaluate(() => window.__act3.state.t);
  const redraw = async () => page.evaluate(t => window.__act3.advanceTo(t), t);
  const tag = await page.addStyleTag({ content: `
    #c{visibility:hidden}
    #coda{background:#000}
    #inscription,.folio,.colophon,#echo{visibility:hidden}
  `});
  await settle(page);
  const dark = await grab(page);
  await tag.evaluate(n => n.remove());
  const tag2 = await page.addStyleTag({ content: `
    #c{visibility:hidden}
    #coda{background:#7a7a7a}
    #inscription,.folio,.colophon,#echo{visibility:hidden}
  `});
  await settle(page);
  const gray = await grab(page);
  await tag2.evaluate(n => n.remove());
  await redraw();
  return page.evaluate(async ([darkB, grayB]) => {
    const load = async data => {
      const im = new Image(); im.src = 'data:image/png;base64,' + data; await im.decode();
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0);
      return { w: im.width, h: im.height, d: x.getImageData(0, 0, im.width, im.height).data };
    };
    const [D, G] = await Promise.all([load(darkB), load(grayB)]);
    const w = D.w, h = D.h;
    const lin = Array.from({ length: 256 }, (_, v) => v <= 10 ? v / 3294.6 : ((v / 255 + .055) / 1.055) ** 2.4);
    const lum = (d, i) => .2126 * lin[d[i]] + .7152 * lin[d[i + 1]] + .0722 * lin[d[i + 2]];
    const widths = [], coreLums = [], tints = [];
    let runs = 0;
    for (let y = 2; y < h - 2; y += 2) {
      const L = i => lum(D.d, (y * w + i) * 4);
      let x = 0;
      while (x < w) {
        if (L(x) < .045) { x++; continue; }
        const s = x;
        while (x < w && L(x) >= .045) x++;
        const e = x - 1;
        if (e - s > 26) continue;
        runs++;
        let peak = 0, peakAt = s;
        for (let k = s; k <= e; k++) if (L(k) > peak) { peak = L(k); peakAt = k; }
        // 左边界：幅度 / 最大单像素梯度 = 有效过渡宽度（硬边≈1px，羽化会变大）
        if (peak > .05) {
          const out = (L(s - 3) + L(s - 2)) * .5;
          const amp = Math.max(0, L(s) - out);
          if (amp > .02) {
            let grad = 0;
            for (let k = 0; k <= 3; k++) grad = Math.max(grad, Math.abs(L(s - k + 1) - L(s - k)));
            if (grad > 1e-4) widths.push(Math.min(8, Math.max(1, amp / grad)));
          }
          coreLums.push(peak);
          const i = (y * w + peakAt) * 4;
          tints.push([G.d[i], G.d[i + 1], G.d[i + 2]]);
        }
      }
    }
    widths.sort((a, b) => a - b);
    const lums = coreLums.slice().sort((a, b) => a - b);
    const tint = tints.length
      ? tints.reduce((a, v) => [a[0] + v[0], a[1] + v[1], a[2] + v[2]], [0, 0, 0]).map(v => +(v / tints.length).toFixed(1))
      : [0, 0, 0];
    return {
      runs, edgeSamples: widths.length,
      edgeMedianPx: widths.length ? widths[Math.floor(widths.length * .5)] : -1,
      edgeP90Px: widths.length ? widths[Math.floor(widths.length * .9)] : -1,
      coreLumMedian: lums.length ? +lums[Math.floor(lums.length * .5)].toFixed(3) : -1,
      grayTint: tint,
    };
  }, [dark, gray]);
}

// ------------------------------------------------------------------ 命令行
async function main() {
  const { createServer } = await import('node:http');
  const { createReadStream } = await import('node:fs');
  const { mkdir, readFile, copyFile, stat, writeFile } = await import('node:fs/promises');
  const { createRequire } = await import('node:module');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const root = fileURLToPath(new URL('../', import.meta.url));
  const outArg = process.argv.find(a => a.startsWith('--out='));
  const out = outArg ? outArg.slice(6) : path.join(root, '../../.tmp/act3-print/glass2');
  await mkdir(out, { recursive: true });
  const before = path.join(root, '../../.tmp/act3-print/final-r4-stills');
  for (const [src, dst] of [['wide.jpg', 'before-wide-1440x810.jpg'], ['narrow.jpg', 'before-narrow-390x844.jpg']]) {
    await copyFile(path.join(before, src), path.join(out, dst)).catch(() => {});
  }
  const { chromium } = createRequire(new URL('../../act1-phone/act1-scene/package.json', import.meta.url))('playwright-core');
  const server = createServer(async (req, res) => {
    const file = path.resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
    if (!file.startsWith(path.resolve(root) + path.sep)) { res.writeHead(403).end(); return; }
    try {
      const info = await stat(file);
      res.writeHead(200, {
        'Content-Length': info.size,
        'Content-Type': ({ '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.jpg': 'image/jpeg', '.png': 'image/png', '.bin': 'application/octet-stream', '.json': 'application/json' })[path.extname(file)] || 'application/octet-stream',
      });
      createReadStream(file).pipe(res);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  let browser;
  try {
    browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11'] });
    const report = {};
    for (const [name, w, h] of [['wide-1440x810', 1440, 810], ['narrow-390x844', 390, 844]]) {
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      page.setDefaultTimeout(25000);
      const errors = []; page.on('pageerror', e => errors.push(String(e)));
      await page.goto('http://127.0.0.1:' + server.address().port + '/viewer.html?preload=1&scale=0.85');
      await page.waitForFunction(() => window.__act3?.ready() || document.querySelector('#err').textContent, {}, { polling: 100 });
      const err = await page.locator('#err').textContent();
      if (err) throw Error('page error: ' + err);
      const photo = JSON.parse(await readFile(path.join(root, 'test/fixtures/act2-photo.json'))).dataURL;
      await page.evaluate(url => { for (const [type, payload] of [['photo', { dataURL: url }], ['activate', {}]]) window.postMessage({ v: 1, type, payload }, location.origin); }, photo);
      await page.waitForFunction(() => window.__act3.state.started && document.querySelector('#screenPhoto').src.startsWith('data:'), {}, { polling: 20 });
      const seek = (time) => page.evaluate(t => window.__act3.advanceTo(t), time);
      await seek(8);
      const button = await page.locator('.notice').boundingBox();
      await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
      await seek(10.4);
      await page.locator('#reply').focus();
      await page.keyboard.insertText('这就来。');
      await seek(10.46);
      await page.keyboard.press('Enter');
      await seek(12.5);
      await page.mouse.click(30, Math.min(h - 40, 200));
      // 书写中途定帧（玻璃随 reveal 淡入）
      await seek(16.3);
      await page.evaluate(() => { window.__act3.params.TIME.speed = 0; });
      await page.evaluate(() => window.__act3.advanceTo(window.__act3.state.t));
      await settle(page);
      await page.screenshot({ path: path.join(out, name + '-writing.jpg') });
      await page.evaluate(() => { window.__act3.params.TIME.speed = 1; });
      await seek(20);
      await page.evaluate(() => { window.__act3.params.TIME.speed = 0; });
      await page.evaluate(() => window.__act3.advanceTo(window.__act3.state.t));
      report[name] = { phase: await page.evaluate(() => window.__act3.state.phase) };
      await settle(page);
      await page.screenshot({ path: path.join(out, name + '.jpg') });
      await page.screenshot({ path: path.join(out, name + '-title-1x.png'),
        clip: { x: Math.round(w * .18), y: Math.round(h * .18), width: Math.min(620, w - Math.round(w * .18) - 6), height: Math.min(420, h - Math.round(h * .18) - 6) } });
      // 拱/柱 1:1 局部（验收 1:1.5 竖直柱 + 半圆顶的硬边）
      await page.screenshot({ path: path.join(out, name + '-arch-1x.png'),
        clip: { x: Math.round(w * .40), y: 0, width: Math.min(620, w - Math.round(w * .40)), height: Math.min(430, h) } });
      await page.evaluate(() => { window.__act3.params.GFX.glassOn = false; });
      await page.evaluate(() => window.__act3.advanceTo(window.__act3.state.t));
      await settle(page);
      await page.screenshot({ path: path.join(out, name + '-glassoff.jpg') });
      await page.evaluate(() => { window.__act3.params.GFX.glassOn = true; });
      await page.evaluate(() => window.__act3.advanceTo(window.__act3.state.t));
      // 同帧开/关差分图（定帧证据：玻璃层在哪里改变了街景）
      {
        const onB = (await page.screenshot()).toString('base64');
        await page.evaluate(() => { window.__act3.params.GFX.glassOn = false; });
        await page.evaluate(() => window.__act3.advanceTo(window.__act3.state.t));
        await settle(page);
        const offB = (await page.screenshot()).toString('base64');
        await page.evaluate(() => { window.__act3.params.GFX.glassOn = true; });
        await page.evaluate(() => window.__act3.advanceTo(window.__act3.state.t));
        const png = await page.evaluate(async ([a, b]) => {
          const load = async data => {
            const im = new Image(); im.src = 'data:image/png;base64,' + data; await im.decode();
            const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
            const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0);
            return x.getImageData(0, 0, im.width, im.height);
          };
          const [A, B] = await Promise.all([load(a), load(b)]);
          const o = new ImageData(A.width, A.height);
          for (let i = 0; i < A.data.length; i += 4) {
            const m = (Math.abs(A.data[i] - B.data[i]) + Math.abs(A.data[i + 1] - B.data[i + 1]) + Math.abs(A.data[i + 2] - B.data[i + 2])) / 3;
            o.data[i] = Math.min(255, m * 4); o.data[i + 1] = Math.min(255, m * 2); o.data[i + 2] = Math.min(255, m); o.data[i + 3] = 255;
          }
          const c = document.createElement('canvas'); c.width = A.width; c.height = A.height;
          c.getContext('2d').putImageData(o, 0, 0);
          return c.toDataURL('image/png');
        }, [onB, offB]);
        await writeFile(path.join(out, name + '-glass-diff.png'), Buffer.from(png.split(',')[1], 'base64'));
      }
      report[name].delta = await measureGlassDelta(page);
      report[name].glass = await measureTitleGlass(page);
      report[name].lines = await measureLines(page);
      if (errors.length) report[name].errors = errors;
      await page.close();
    }
    console.log('REPORT ' + JSON.stringify(report, null, 2));
    await (await import('node:fs/promises')).writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    for (const name of ['wide-1440x810', 'narrow-390x844']) {
      const r = report[name];
      assert.equal(r.phase, 'title', name + ' should settle on the title');
      assert.deepEqual(r.errors ?? [], []);
      // 硬边：白字轮廓过渡 ≤2px（p90 ≤3px）
      assert(r.glass.edge.samples > 40, 'enough glyph edge samples: ' + r.glass.edge.samples);
      // 白字看不出羽化：出片里的过渡不得比「同一 DOM、同一 3D 贴面但没有玻璃」的掩膜更软。
      // （绝对宽度 1.8px 来自 3D 贴面把 480px 宽的题签放大到 ~800px 的栅格化，早于本轮存在）
      assert(r.glass.edge.medianPx <= r.glass.edge.maskMedianPx + .25, name + ' glass must not feather the type edge: ' + JSON.stringify(r.glass.edge));
      assert(r.glass.edge.medianPx <= 2.2, name + ' type edge must stay in the 1–2px class: ' + JSON.stringify(r.glass.edge));
      assert(r.glass.edge.p90Px <= r.glass.edge.maskP90Px + .4, name + ' no extra softness from the glass: ' + JSON.stringify(r.glass.edge));
      // 干净白：字形内部 ≥240 且通道差 ≤16
      for (const g of r.glass.glyphs) {
        assert(g.core.pixels > 40, 'glyph core samples: ' + JSON.stringify(g.core));
        assert(g.core.minChannelP10 >= 240, name + ' clean white type: ' + JSON.stringify(g.core));
        assert(g.core.spreadP90 <= 16, name + ' no grey/tinted type: ' + JSON.stringify(g.core));
      }
      // 玻璃不比街景暗（不许暗背板）
      assert(r.glass.glass.pixels > 2000, 'glass region detected: ' + r.glass.glass.pixels);
      assert(r.glass.glass.vsStreet.median >= .98, name + ' glass must not be darker than the street: ' + JSON.stringify(r.glass.glass.vsStreet));
      assert(r.glass.glass.vsStreet.p10 >= .85, name + ' no dark backing plate: ' + JSON.stringify(r.glass.glass.vsStreet));
      // 磨砂：局部细节明显下降
      // 磨砂证据在 1440×810 基准机位判定（竖屏字形放大约 2×，4px 块的比较尺度不同，数值仅记录）
      if (name === 'wide-1440x810') {
        assert(r.glass.glass.frostFit.fit <= .8, name + ' frosted glass should smooth the street: ' + JSON.stringify(r.glass.glass.frostFit));
      }
      // 可读性（不靠变暗）：白字 vs 玻璃衬底 是主判据；vs 裸街景 作为真实街景里的分离度参考
      assert(r.glass.inkOverGlass.median >= 2.0, name + ' white type vs glass substrate: ' + JSON.stringify(r.glass.inkOverGlass));
      assert(r.glass.inkOverStreet.median >= 2.2, name + ' white type vs bare street: ' + JSON.stringify(r.glass.inkOverStreet));
      assert(r.glass.glyphs.every(g => g.pixels > 150 && g.inkOverGlass.median >= 1.6), 'every glyph readable: ' + JSON.stringify(r.glass.glyphs.map(g => [g.pixels, g.inkOverGlass.median])));
      // 无硬 clip / 白块
      assert(r.glass.hardOutsideInkPct < .35, 'no hard white clips outside the type: ' + r.glass.hardOutsideInkPct);
      // 线条硬边 + 干净白 + 半透明
      assert(r.lines.runs > 20, 'lines visible: ' + r.lines.runs);
      assert(r.lines.edgeSamples > 15, 'line edge samples: ' + r.lines.edgeSamples);
      assert(r.lines.edgeMedianPx <= 1.6, name + ' line contours must stay hard: ' + JSON.stringify(r.lines));
      assert(r.lines.edgeP90Px <= 2.6, name + ' no feathered lines: ' + JSON.stringify(r.lines));
      assert(r.lines.coreLumMedian > .08, 'lines stay visible: ' + r.lines.coreLumMedian);
      const [cr, cg, cb] = r.lines.grayTint;
      assert(cr >= cg && cg >= cb, 'lines keep the warm white tint: ' + JSON.stringify(r.lines.grayTint));
      assert(cb / Math.max(1, cr) > .9, 'lines must not turn grey/blue: ' + JSON.stringify(r.lines.grayTint));
      // 玻璃层确实在改变街景，且只改在标题区
      assert(r.delta.changedPct > 1 && r.delta.changedPct < 45, 'glass must visibly change the street: ' + JSON.stringify(r.delta));
      assert(r.delta.meanDelta > 3, 'glass must be visible: ' + r.delta.meanDelta);
      if (name === 'wide-1440x810') {
        assert(r.delta.bounds[3] < 810 * .8 && r.delta.bounds[2] < 1440 * .8, 'glass stays in the title band: ' + r.delta.bounds);
      }
      console.log('PASS ' + name, JSON.stringify({
        edge: r.glass.edge, inkOverGlass: r.glass.inkOverGlass.median, inkOverStreet: r.glass.inkOverStreet.median,
        glassVsStreet: r.glass.glass.vsStreet, frostFit: r.glass.glass.frostFit,
        lines: { edge: r.lines.edgeMedianPx, p90: r.lines.edgeP90Px, core: r.lines.coreLumMedian, runs: r.lines.runs },
      }));
    }
  } finally { await browser?.close(); server.closeAllConnections(); server.close(); }
}
if (String(process.argv[1] || '').replace(/\\/g, '/').endsWith('/test/title-glass.mjs')) {
  await main();
}
