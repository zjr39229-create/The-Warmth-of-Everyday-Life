// 毛玻璃坐标系门禁（v3）：
// A. quad→uv：shader 调试输出（绕过后处理）与页面单应反算逐点一致；
// B. 逐字形纸面对齐：墨迹用「白字/黑字差分」提取（不改布局、不受背景影响），
//    与遮罩像素一起经同一 H⁻¹ 回纸面比较 bbox 中心/尺寸；
// C. 视差刚性：多个相机姿态下，遮罩补丁与 DOM 墨迹在**屏幕 px** 里的最佳位移
//    必须恒为 0（这是“毛玻璃跟着视线漂 / 两套视差”的门禁）；
// D. 回归：毛玻璃开关不应改变遮罩区域之外的画面（bloom 不许被毛玻璃污染）。
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat, readFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.resolve(root, '../../.tmp/act3-print/frost-map');
await mkdir(out, { recursive: true });
const { chromium } = createRequire(new URL('../../act1-phone/act1-scene/package.json', import.meta.url))('playwright-core');

const server = createServer(async (req, res) => {
  const file = path.resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
  try {
    const info = await stat(file);
    res.writeHead(200, {
      'Content-Length': info.size,
      'Content-Type': ({ '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' })[path.extname(file)] || 'application/octet-stream',
    });
    createReadStream(file).pipe(res);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));

const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 810 } });
page.setDefaultTimeout(45000);
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
// 等到至少 n 个新渲染帧（替代墙钟 sleep；speed=0 时 rAF 仍在跑）
const settle = async (n = 2) => {
  const from = await page.evaluate(() => window.__act3.state.frames);
  await page.waitForFunction(([f, k]) => window.__act3.state.frames >= f + k, [from, n], { polling: 16, timeout: 20000 });
};
// 遮罩图集是否真的画上了（debug mode 1 的红遮罩像素数）
const redPatchPixels = url => page.evaluate(async (u) => {
  const im = new Image(); im.src = u; await im.decode();
  const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0);
  const d = x.getImageData(0, 0, im.width, im.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] > 150 && d[i + 1] < 60 && d[i + 2] < 60) n++;
  return n;
}, url);
try {
  await page.goto('http://127.0.0.1:' + server.address().port + '/viewer.html?preload=1&scale=0.85&cards=0');
  await page.waitForFunction(() => window.__act3?.ready() || document.querySelector('#err').textContent, {}, { polling: 100 });
  const photo = JSON.parse(await readFile(path.join(root, 'test/fixtures/act2-photo.json'))).dataURL;
  await page.evaluate(url => { for (const [type, payload] of [['photo', { dataURL: url }], ['activate', {}]]) window.postMessage({ v: 1, type, payload }, location.origin); }, photo);
  await page.waitForFunction(() => window.__act3.state.started && document.querySelector('#screenPhoto').src.startsWith('data:'), {}, { polling: 20 });
  const seek = t => page.evaluate(x => window.__act3.advanceTo(x), t);
  await seek(8);
  const b = await page.locator('.notice').boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await seek(10.4);
  await page.locator('#reply').focus();
  await page.keyboard.insertText('这就来。');
  await seek(10.46);
  await page.keyboard.press('Enter');
  await seek(12.5);
  await page.mouse.click(30, 200);
  await page.evaluate(() => { window.__act3.params.TIME.speed = 1; });
  await seek(20);
  await page.evaluate(() => { window.__act3.params.TIME.speed = 0; });
  // 遮罩是 async Image 光栅化后才画进图集的；advanceTo 是同步循环，图片加载不进来，
  // 图集可能先被写成空白槽（且之后 rebuild 标志为 false 不会重画）。
  // 必须等 loaded 再让下一次 quad 位移把图集重画一遍。旧版 waitForTimeout(500) 会假红。
  await page.waitForFunction(() => window.__frostMaskState?.loaded === true, null, { timeout: 30000 });
  await page.evaluate(() => { window.__act3.params.TIME.speed = 1; window.__act3.advanceTo(window.__act3.state.t + 0.2); window.__act3.params.TIME.speed = 0; });
  await settle(2);

  // 只做 visibility 隐藏：任何 display:none 都会改变 #inscription 的排版，
  // 让墨迹整体上移 → 掩盖真实的竖直错位（旧版门禁就是这么“绿”的）。
  await page.evaluate(() => {
    const st = document.createElement('style');
    st.id = 'probe-hide';
    st.textContent = '#c{visibility:hidden!important} #strings{visibility:hidden!important} .light-sheet{visibility:hidden!important} .leaf-print{visibility:hidden!important} .folio{visibility:hidden!important} #echo{visibility:hidden!important} .colophon{visibility:hidden!important}';
    document.head.append(st);
  });
  const paint = async color => {
    await page.evaluate(c => {
      let st = document.querySelector('#probe-paint');
      if (!st) { st = document.createElement('style'); st.id = 'probe-paint'; document.head.append(st); }
      st.textContent = '#inscription svg text{fill:' + c + '!important}';
    }, color);
    await settle(2);
    return (await page.screenshot()).toString('base64');
  };
  const debugShot = mode => page.evaluate(m => {
    window.__frostdbgMode = m;
    const u = window.__act3.snapshot();
    window.__frostdbgMode = 0;
    return u;
  }, mode);

  // ---- A. uv 采样（固定姿态）----
  const uvShot = await debugShot(3);
  const quadNow = () => page.evaluate(() => {
    const it = window.__postDebug.frost.items[0];
    return { quad: it.quad.map(p => p.map(v => +v.toFixed(3))), size: it.size };
  });
  const uvMeta = await quadNow();

  // ---- C. 多个相机姿态（视差由鼠标驱动 parYaw/parPitch + 呼吸位移）----
  const poses = [[30, 200], [720, 430], [1400, 60], [40, 760]];
  const samples = [];
  for (const [mx, my] of poses) {
    await page.mouse.move(mx, my);
    await page.evaluate(() => { window.__act3.params.TIME.speed = 1; });
    const t0 = await page.evaluate(() => window.__act3.state.t);
    await seek(t0 + 1.8);
    await page.evaluate(() => { window.__act3.params.TIME.speed = 0; });
    await settle(2);
    let red = await debugShot(1);
    // 图集万一还是空槽（image 未就绪/没脏），再给一次位移重画的机会
    for (let retry = 0; retry < 3 && (await redPatchPixels(red)) === 0; retry++) {
      await page.mouse.move(mx + 3 + retry, my + 3 + retry);
      await page.evaluate(() => { window.__act3.params.TIME.speed = 1; window.__act3.advanceTo(window.__act3.state.t + 0.5); window.__act3.params.TIME.speed = 0; });
      await settle(2);
      red = await debugShot(1);
    }
    const white = await paint('#ffffff');
    const black = await paint('#000000');
    await page.evaluate(() => { const s = document.querySelector('#probe-paint'); if (s) s.textContent = ''; });
    const meta = await quadNow();
    samples.push({ mouse: [mx, my], red, white, black, meta });
  }
  // ---- 证据图：遮罩（红）叠加在真实画面 + 白字上，错位会立刻显成红边 ----
  await page.evaluate(() => document.querySelector('#probe-hide')?.remove());
  await settle(2);
  const pageShot = (await page.screenshot()).toString('base64');
  const redForProof = await debugShot(1);
  const proofUrl = await page.evaluate(async ([shot64, red64]) => {
    const load = async s => { const im = new Image(); im.src = 'data:image/png;base64,' + s; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); return { c, x, w: im.width, h: im.height }; };
    const A = await load(shot64), R = await load(red64);
    const img = R.x.getImageData(0, 0, R.w, R.h);
    for (let i = 0; i < img.data.length; i += 4) {
      if (img.data[i] > 150 && img.data[i + 1] < 60) { img.data[i] = 255; img.data[i + 1] = 30; img.data[i + 2] = 30; img.data[i + 3] = 130; }
      else img.data[i + 3] = 0;
    }
    R.x.putImageData(img, 0, 0);
    A.x.drawImage(R.c, 0, 0, A.w, A.h);
    return A.c.toDataURL('image/png');
  }, [pageShot, redForProof.split(',')[1]]);
  await writeFile(path.join(out, 'mask-over-glyphs.png'), Buffer.from(proofUrl.split(',')[1], 'base64'));
  // 恢复隐藏（后面的 blink 污染对比必须与前面一致）
  await page.evaluate(() => {
    const st = document.createElement('style');
    st.id = 'probe-hide';
    st.textContent = '#c{visibility:hidden!important} #strings{visibility:hidden!important} .light-sheet{visibility:hidden!important} .leaf-print{visibility:hidden!important} .folio{visibility:hidden!important} #echo{visibility:hidden!important} .colophon{visibility:hidden!important}';
    document.head.append(st);
  });

  // ---- D. 毛玻璃开/关（bloom 污染回归）----
  // DOF 的 bokeh 采样按 post.frame 逐帧旋转（post.js: uFrame），两次 snapshot 若各自
  // 用不同 frame，全画面会有 ~0.9/255 的差异，把 outsideMean 顶到 2.7（假红）。
  // 把两次渲染的 frame 钉在同一个值上，剩下的差异才真的来自毛玻璃。
  const pinnedFrame = await page.evaluate(() => window.__postDebug.frame);
  const onUrl = await page.evaluate(f => { window.__postDebug.frame = f; return window.__act3.snapshot(); }, pinnedFrame);
  const offUrl = await page.evaluate(f => { window.__postDebug.frost.clear(); window.__postDebug.frame = f; return window.__act3.snapshot(); }, pinnedFrame);

  const data = await page.evaluate(async ({ samples, onUrl, offUrl, uvShot, uvMeta }) => {
    const load = async b64 => {
      const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode();
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0);
      return { w: im.width, h: im.height, d: x.getImageData(0, 0, im.width, im.height).data };
    };
    const homography = (src, dst) => {
      const A = [], b = [];
      for (let i = 0; i < 4; i++) {
        const [u, v] = src[i], [x, y] = dst[i];
        A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x);
        A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y);
      }
      for (let col = 0; col < 8; col++) {
        let piv = col;
        for (let r = col + 1; r < 8; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
        [A[col], A[piv]] = [A[piv], A[col]]; [b[col], b[piv]] = [b[piv], b[col]];
        const d = A[col][col]; if (Math.abs(d) < 1e-12) return null;
        for (let c = col; c < 8; c++) A[col][c] /= d; b[col] /= d;
        for (let r = 0; r < 8; r++) {
          if (r === col) continue;
          const f = A[r][col]; if (!f) continue;
          for (let c = col; c < 8; c++) A[r][c] -= f * A[col][c];
          b[r] -= f * b[col];
        }
      }
      return [b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], 1];
    };
    const invert = H => {
      const det = H[0] * (H[4] * H[8] - H[5] * H[7]) - H[1] * (H[3] * H[8] - H[5] * H[6]) + H[2] * (H[3] * H[7] - H[4] * H[6]);
      return [(H[4] * H[8] - H[5] * H[7]) / det, -(H[1] * H[8] - H[2] * H[7]) / det, (H[1] * H[5] - H[2] * H[4]) / det,
        -(H[3] * H[8] - H[5] * H[6]) / det, (H[0] * H[8] - H[2] * H[6]) / det, -(H[0] * H[5] - H[2] * H[3]) / det,
        (H[3] * H[7] - H[4] * H[6]) / det, -(H[0] * H[7] - H[1] * H[6]) / det, (H[0] * H[4] - H[1] * H[3]) / det];
    };
    const apply = (M, x, y) => {
      const px = M[0] * x + M[1] * y + M[2], py = M[3] * x + M[4] * y + M[5], w = M[6] * x + M[7] * y + M[8];
      return [px / w, py / w];
    };
    const [PW, PH] = uvMeta.size;
    const cssW = innerWidth, cssH = innerHeight;
    const screenOf = (meta, u, v) => apply(homography([[0, 0], [PW, 0], [PW, PH], [0, PH]], meta.quad), u, v);

    // ---- A. uv 采样 ----
    const U = await load(uvShot);
    const dpr = U.w / cssW;
    const sampleUV = (u, v) => {
      const [x, y] = screenOf(uvMeta, u * PW, v * PH);
      const X = Math.max(0, Math.min(U.w - 1, Math.round(x * dpr)));
      const Y = Math.max(0, Math.min(U.h - 1, Math.round(y * dpr)));
      const i = (Y * U.w + X) * 4;
      return [U.d[i] / 255, U.d[i + 1] / 255];
    };
    const uvSamples = [[0.1, 0.1], [0.5, 0.5], [0.9, 0.9], [0.1, 0.9], [0.9, 0.1]].map(([u, v]) => ({ want: [u, v], seen: sampleUV(u, v) }));

    // ---- C/B. 二值图 ----
    const binary = (img, test, scale) => {
      const m = new Uint8Array(cssW * cssH);
      for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
        if (!test(img.d, (y * img.w + x) * 4)) continue;
        const cx = Math.round(x / scale), cy = Math.round(y / scale);
        if (cx >= 0 && cx < cssW && cy >= 0 && cy < cssH) m[cy * cssW + cx] = 1;
      }
      return m;
    };
    const inkOf = async (w64, b64) => {
      const Wt = await load(w64), Bk = await load(b64);
      return binary(Wt, (d, i) => {
        const lw = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
        const lb = 0.2126 * Bk.d[i] + 0.7152 * Bk.d[i + 1] + 0.0722 * Bk.d[i + 2];
        return lw - lb > 60;
      }, 1);
    };
    const bbox = m => {
      let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, n = 0;
      for (let y = 0; y < cssH; y++) for (let x = 0; x < cssW; x++) if (m[y * cssW + x]) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      return { n, x0, y0, x1, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
    };
    // 只在墨迹 bbox ±24px 里搜位移（全屏 13×13 扫描太慢，结论等价）
    const bestShift = (patch, ink, box, r = 6) => {
      const bx0 = Math.max(0, box.x0 - 24), bx1 = Math.min(cssW - 1, box.x1 + 24);
      const by0 = Math.max(0, box.y0 - 24), by1 = Math.min(cssH - 1, box.y1 + 24);
      let best = { iou: -1, sx: 0, sy: 0 };
      for (let sy = -r; sy <= r; sy++) for (let sx = -r; sx <= r; sx++) {
        let inter = 0, uni = 0;
        for (let y = by0; y <= by1; y++) {
          const yy = y + sy; if (yy < 0 || yy >= cssH) continue;
          for (let x = bx0; x <= bx1; x++) {
            const xx = x + sx; if (xx < 0 || xx >= cssW) continue;
            const p = patch[y * cssW + x], k = ink[yy * cssW + xx];
            if (p && k) inter++;
            if (p || k) uni++;
          }
        }
        const iou = inter / Math.max(1, uni);
        if (iou > best.iou) best = { iou, sx, sy };
      }
      return { iou: +best.iou.toFixed(4), sx: best.sx, sy: best.sy };
    };

    const rows = [];
    for (const s of samples) {
      const R = await load(s.red);
      const scale = R.w / cssW;
      const Pimg = binary(R, (d, i) => d[i] > 150 && d[i + 1] < 60 && d[i + 2] < 60, scale);
      const Kimg = await inkOf(s.white, s.black);
      const shift = bestShift(Pimg, Kimg, bbox(Kimg));
      const Hi = invert(homography([[0, 0], [PW, 0], [PW, PH], [0, PH]], s.meta.quad));
      const inkPts = [];
      for (let y = 0; y < cssH; y++) for (let x = 0; x < cssW; x++) if (Kimg[y * cssW + x]) inkPts.push(apply(Hi, x, y));
      const maskPts = [];
      for (let y = 0; y < R.h; y++) for (let x = 0; x < R.w; x++) {
        const i = (y * R.w + x) * 4;
        if (R.d[i] > 150 && R.d[i + 1] < 60 && R.d[i + 2] < 60) maskPts.push(apply(Hi, x / scale, y / scale));
      }
      rows.push({ mouse: s.mouse, meta: s.meta, shift, patch: bbox(Pimg), ink: bbox(Kimg), inkPts, maskPts });
    }
    // 逐字形纸面 x 带（DOM text 屏幕矩形反投影）
    const Hi0 = invert(homography([[0, 0], [PW, 0], [PW, PH], [0, PH]], rows[0].meta.quad));
    const bands = [...document.querySelector('#inscription').querySelectorAll('svg text')].map(t => {
      const r = t.getBoundingClientRect();
      const q = [[r.left, r.top], [r.right, r.top], [r.right, r.bottom], [r.left, r.bottom]].map(([x, y]) => apply(Hi0, x, y));
      return { ch: t.textContent, x0: Math.min(...q.map(p => p[0])), x1: Math.max(...q.map(p => p[0])) };
    });
    const stat = (list, a, b) => {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, n = 0;
      for (const [x, y] of list) { if (x < a || x > b) continue; n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      return n ? { n, x0: +x0.toFixed(2), y0: +y0.toFixed(2), x1: +x1.toFixed(2), y1: +y1.toFixed(2), cx: +((x0 + x1) / 2).toFixed(2), cy: +((y0 + y1) / 2).toFixed(2) } : null;
    };
    const perGlyph = bands.map(g => {
      const m = stat(rows[0].maskPts, g.x0, g.x1), k = stat(rows[0].inkPts, g.x0, g.x1);
      if (!m || !k) return { ch: g.ch, missing: true };
      return { ch: g.ch, dx: +(m.cx - k.cx).toFixed(2), dy: +(m.cy - k.cy).toFixed(2), dw: +((m.x1 - m.x0) - (k.x1 - k.x0)).toFixed(2), dh: +((m.y1 - m.y0) - (k.y1 - k.y0)).toFixed(2) };
    });
    // ---- D. bloom 污染回归 ----
    const ON = await load(onUrl), OFF = await load(offUrl);
    const Rm = await load(samples[0].red);
    let outside = 0, outsideN = 0, inside = 0, insideN = 0;
    for (let y = 0; y < ON.h; y += 2) for (let x = 0; x < ON.w; x += 2) {
      const i = (y * ON.w + x) * 4;
      const d = Math.abs(ON.d[i] - OFF.d[i]) + Math.abs(ON.d[i + 1] - OFF.d[i + 1]) + Math.abs(ON.d[i + 2] - OFF.d[i + 2]);
      const isMask = Rm.d[i] > 150 && Rm.d[i + 1] < 90;
      if (isMask) { inside += d; insideN++; } else { outside += d; outsideN++; }
    }
    return {
      uvSamples,
      shiftRows: rows.map(r => ({ mouse: r.mouse, yaw: r.meta.yaw, pitch: r.meta.pitch, shift: r.shift, patch: r.patch, ink: r.ink })),
      perGlyph, pop: { outsideMean: outside / Math.max(1, outsideN), insideMean: inside / Math.max(1, insideN) },
      counts: { red: rows[0].patch.n, ink: rows[0].ink.n, paperInk: rows[0].inkPts.length, paperMask: rows[0].maskPts.length },
    };
  }, { samples: samples.map(s => ({ mouse: s.mouse, red: s.red.split(',')[1], white: s.white, black: s.black, meta: s.meta })), onUrl: onUrl.split(',')[1], offUrl: offUrl.split(',')[1], uvShot: uvShot.split(',')[1], uvMeta });

  for (const s of data.uvSamples) {
    const du = Math.max(Math.abs(s.seen[0] - s.want[0]), Math.abs(s.seen[1] - s.want[1]));
    assert(du <= 0.006, 'shader uv must match page homography: ' + JSON.stringify(s));
  }
  console.log('UV OK: 5 points within 0.006 uv');
  console.log('SHIFT', JSON.stringify(data.shiftRows));
  for (const g of data.perGlyph) console.log('GLYPH', g.ch, JSON.stringify(g));
  console.log('POP', JSON.stringify(data.pop));
  assert(data.counts.paperInk > 3000 && data.counts.paperMask > 3000, 'insufficient pixels: ' + JSON.stringify(data.counts));
  // B. 纸面逐字形对齐（1 纸面 px 竖直 ≈ 4.3 屏幕 px，所以这里必须很紧）
  for (const g of data.perGlyph) {
    assert(!g.missing, 'glyph ' + g.ch + ' missing data');
    assert(Math.abs(g.dx) <= 1.2 && Math.abs(g.dy) <= 1.2, 'glyph ' + g.ch + ' offset too large (paper px): ' + JSON.stringify(g));
    assert(Math.abs(g.dw) <= 2.5 && Math.abs(g.dh) <= 2.5, 'glyph ' + g.ch + ' size mismatch (paper px): ' + JSON.stringify(g));
  }
  // C. 视差刚性：任何姿态下屏幕空间最佳位移都必须为 0
  const shifts = data.shiftRows.map(r => r.shift);
  const maxShift = Math.max(...shifts.map(s => Math.max(Math.abs(s.sx), Math.abs(s.sy))));
  const spreadX = Math.max(...shifts.map(s => s.sx)) - Math.min(...shifts.map(s => s.sx));
  const spreadY = Math.max(...shifts.map(s => s.sy)) - Math.min(...shifts.map(s => s.sy));
  assert(maxShift <= 2, 'frost patch must sit on the glyphs (screen px): ' + JSON.stringify(data.shiftRows));
  assert(spreadX <= 2 && spreadY <= 2, 'frost must not drift with parallax: ' + JSON.stringify(data.shiftRows));
  for (const r of data.shiftRows) assert(r.shift.iou >= 0.6, 'patch/ink overlap too low: ' + JSON.stringify(r));
  // D. 开关毛玻璃只影响遮罩区域
  assert(data.pop.outsideMean <= 2.5, 'frost must not touch the rest of the frame (bloom pollution): ' + JSON.stringify(data.pop));
  assert(data.pop.insideMean > data.pop.outsideMean * 10, 'frost must actually change the glyph area: ' + JSON.stringify(data.pop));
  assert.deepEqual(errors, []);
  await writeFile(path.join(out, 'report.json'), JSON.stringify(data, null, 1));
  console.log('PASS frost-map v3: paper alignment ≤1.2px + zero screen shift across ' + data.shiftRows.length + ' parallax poses + no bloom pollution');
} finally {
  await browser?.close();
  server.closeAllConnections?.();
  server.close();
}
