// 差异可视化：before / after / |diff|×6 三联图 + 16×16 网格
// 用法: node .tmp/rewrite-baseline/diffmap.mjs <beforeDir> <afterDir> <t> <out.png>
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const [beforeDir, afterDir, t, outPath] = process.argv.slice(2);
const rel = (dir) => {
  const r = JSON.parse(fs.readFileSync(path.join(dir, 'report.json'), 'utf8'));
  const e = r.times.find((x) => String(x.t) === String(t));
  if (!e) throw new Error(`no t=${t} in ${dir}`);
  return path.join(dir, e.file);
};
const fa = path.resolve(rel(beforeDir)), fb = path.resolve(rel(afterDir));
const b64 = (f) => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--allow-file-access-from-files'] });
const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
const res = await page.evaluate(async ({ dA, dB }) => {
  const decode = async (u) => {
    const img = new Image();
    await new Promise((r, j) => { img.onload = r; img.onerror = () => j(new Error('fail')); img.src = u; });
    const cv = document.createElement('canvas'); cv.width = img.naturalWidth; cv.height = img.naturalHeight;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(img, 0, 0);
    return { cv, cx, w: cv.width, h: cv.height, px: cx.getImageData(0, 0, cv.width, cv.height) };
  };
  const A = await decode(dA), B = await decode(dB);
  const w = A.w, h = A.h;
  const lum = (img) => {
    const o = new Float32Array(w * h);
    for (let i = 0, p = 0; i < w * h; i++, p += 4) o[i] = (0.2126 * img.px.data[p] + 0.7152 * img.px.data[p + 1] + 0.0722 * img.px.data[p + 2]) / 255;
    return o;
  };
  const LA = lum(A), LB = lum(B);

  const out = document.createElement('canvas');
  out.width = w; out.height = h * 3;
  const c = out.getContext('2d');
  c.drawImage(A.cv, 0, 0);
  c.drawImage(B.cv, 0, h);
  // diff 面板
  const diff = c.createImageData(w, h);
  const amp = 6;
  for (let i = 0, p = 0; i < w * h; i++, p += 4) {
    const d = Math.min(1, Math.abs(LA[i] - LB[i]) * amp);
    const v = Math.round(d * 255);
    diff.data[p] = v; diff.data[p + 1] = v; diff.data[p + 2] = v; diff.data[p + 3] = 255;
  }
  c.putImageData(diff, 0, h * 2);
  // 网格
  c.strokeStyle = 'rgba(0,255,0,0.45)'; c.lineWidth = 1;
  for (let k = 1; k < 16; k++) {
    const x = Math.round(k * w / 16), y = Math.round(k * h / 16);
    for (let p = 0; p < 3; p++) {
      c.beginPath(); c.moveTo(x, p * h); c.lineTo(x, (p + 1) * h); c.stroke();
      c.beginPath(); c.moveTo(0, p * h + y); c.lineTo(w, p * h + y); c.stroke();
    }
  }
  // 标签
  c.font = 'bold 22px monospace'; c.fillStyle = 'rgba(0,255,0,0.9)';
  c.fillText('BEFORE', 8, 28); c.fillText('AFTER', 8, h + 28); c.fillText('|DIFF| x6', 8, h * 2 + 28);
  return { w, h, dataUrl: out.toDataURL('image/png') };
}, { dA: b64(fa), dB: b64(fb) });
fs.writeFileSync(path.resolve(outPath), Buffer.from(res.dataUrl.split(',')[1], 'base64'));
console.log(`wrote ${outPath}  (${res.w}x${res.h * 3})`);
await browser.close();
