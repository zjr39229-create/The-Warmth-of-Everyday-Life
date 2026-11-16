// stair-visibility 门禁（Lead 2026-11-14：楼梯井内部无光照 / 看不到台阶）
// 1) 楼梯段（landing / flightA / mid / upper）画面亮度中位数 ≥0.10
// 2) 台阶边缘可见：画面竖向亮度梯度 ≥0.002（不是一片平）
// 3) 光球在楼梯里的照明确实增强（SpotLight intensity 高于走廊）
// 测量用截图 PNG 解码后计算（不依赖额外 npm 库）。
//
// 用法：node test/stair-visibility.mjs [html]
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const HTML = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'index.html');
const OUT = path.join(ROOT, '.tmp', 'stair-visibility');
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.setDefaultTimeout(600000);
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.addInitScript(() => {
  const realNow = performance.now.bind(performance);
  let vt = realNow();
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf(() => { vt += 1000 / 60; cb(vt); });
  try { Object.defineProperty(performance, 'now', { value: () => vt, configurable: true }); } catch (e) {}
});
await page.goto('file:///' + HTML.replace(/\\/g, '/') + '?dpr=1&sun=manual&phone=0&screen=0', { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !!window.__TEST, null, { timeout: 120000 });
await page.waitForFunction(() => window.__TEST.world.pending() === 0, null, { timeout: 120000 });
await page.evaluate(() => {
  const T = window.__TEST;
  T.hideUI(); T.skipFade();
  T.narrative.started = true; T.narrative.state = 0; T.narrative._cutReady = () => false;
  T.input.keysEnabled = false; T.input.enabled = false;
});
// 用截图 PNG 在页面里解码算亮度（避免额外依赖）
async function brightnessOf(buf) {
  const b64 = buf.toString('base64');
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const cv = document.createElement('canvas');
    cv.width = img.width; cv.height = img.height;
    const g = cv.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, cv.width, cv.height).data;
    const W = cv.width, H = cv.height;
    const lum = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) {
      const o = i * 4;
      lum[i] = (0.2126 * d[o] + 0.7152 * d[o + 1] + 0.0722 * d[o + 2]) / 255;
    }
    const arr = Array.from(lum).sort((a, b) => a - b);
    const median = arr[Math.floor(arr.length / 2)];
    const row = [];
    for (let y = 0; y < H; y++) {
      let s = 0;
      for (let x = 0; x < W; x++) s += lum[y * W + x];
      row.push(s / W);
    }
    const seg = row.slice(Math.floor(H * 0.2), Math.floor(H * 0.8));
    let grad = 0;
    for (let i = 1; i < seg.length; i++) grad += Math.abs(seg[i] - seg[i - 1]);
    grad /= Math.max(1, seg.length - 1);
    return { median: +median.toFixed(4), grad: +grad.toFixed(5) };
  }, b64);
}
const cols = [1, 7];
const results = [];
for (const sun of [0.5, 0.05]) {
  for (const cx of cols) {
    const colX = (cx + 0.5) * 24;
    for (const f of [3, 2, 1, 0]) {
      const fy = f * 4.2;
      const poses = [
        ['landing', colX, fy, 15.0, Math.PI, 0.15],
        ['flightA', colX - 1.13, fy + 0.9, 16.6, 0, -0.3],
        ['mid', colX, fy + 2.1, 19.5, 0, -0.4],
        ['upper', colX, fy + 4.2, 14.5, Math.PI, 0.1],
      ];
      for (const [tag, x, y, z, yaw, pitch] of poses) {
        const name = `s${sun}_c${cx}_f${f}_${tag}`;
        await page.evaluate(async ([s2, x2, y2, z2, yaw2, pitch2]) => {
          const T = window.__TEST;
          T.setSun(s2); T.setPose(x2, y2, z2, yaw2, pitch2);
          await T.waitFrames(45);
        }, [sun, x, y, z, yaw, pitch]);
        const buf = await page.screenshot({ path: path.join(OUT, name + '.png') });
        const m = await brightnessOf(buf);
        results.push({ name, sun, cx, f, tag, ...m });
      }
    }
  }
}
// 光球楼梯照明增强检查
const lightCheck = await page.evaluate(async () => {
  const T = window.__TEST;
  const b = T.beacon;
  T.setPose(12.0, 3 * 4.2, 12.0, -Math.PI / 2, 0);   // cx0 非楼梯 chunk
  await T.waitFrames(30);
  const corridor = b.light.intensity;
  const colX = 1.5 * 24;
  T.setPose(colX, 3 * 4.2, 15.0, Math.PI, 0.1);
  await T.waitFrames(30);
  const stairs = b.light.intensity;
  return { corridor: +corridor.toFixed(2), stairs: +stairs.toFixed(2), inStairs: !!b._inStairs };
});
for (const r of results) console.log(`${r.median >= 0.10 && r.grad >= 0.002 ? 'PASS' : 'FAIL'}  ${r.name}  median=${r.median} grad=${r.grad}`);
const minMed = results.reduce((a, r) => Math.min(a, r.median), 1);
const minGrad = results.reduce((a, r) => Math.min(a, r.grad), 1);
console.log('SUMMARY', JSON.stringify({ minMedian: +minMed.toFixed(4), minGrad: +minGrad.toFixed(5), lightCheck }));
console.log('PAGEERRORS:', errs.slice(0, 3).join(' | ') || 'none');
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ results, lightCheck }, null, 1));
await browser.close();
const pass = minMed >= 0.10 && minGrad >= 0.002 && lightCheck.stairs > lightCheck.corridor * 1.5 && !errs.length;
console.log(pass ? 'RESULT: PASS' : 'RESULT: FAIL');
process.exit(pass ? 0 : 1);
