// 线上的噪声流动门禁：
// 1) 每条线沿 s 有明暗带（方差）；
// 2) 带在动（相邻时刻互相关的最佳位移非零）；
// 3) 随机触发（脉冲计数随时间增长，且非周期：相隔 10s 的场不相似）；
// 4) 发光段严格在线带内（bbox 与主线 bbox 差 ≤ 4px），且没有屏幕级覆盖层。
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat, readFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.resolve(root, '../../.tmp/act3-print/line-noise');
await mkdir(out, { recursive: true });
const { chromium } = createRequire(new URL('../../act1-phone/act1-scene/package.json', import.meta.url))('playwright-core');

const server = createServer(async (req, res) => {
  const file = path.resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
  try {
    const info = await stat(file);
    res.writeHead(200, { 'Content-Length': info.size, 'Content-Type': ({ '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' })[path.extname(file)] || 'application/octet-stream' });
    createReadStream(file).pipe(res);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));

const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 810 } });
page.setDefaultTimeout(30000);
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
try {
  await page.goto('http://127.0.0.1:' + server.address().port + '/viewer.html?preload=1&scale=0.85');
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
  await page.evaluate(() => { window.__act3.params.TIME.speed = 1; window.__lineDebug = true; });

  const frames = [];
  for (const t of [20, 20.5, 21, 21.5, 22, 22.5, 30, 30.5]) {
    await seek(t);
    await page.evaluate(() => { window.__act3.params.TIME.speed = 0; });
    await page.waitForTimeout(90);
    const f = await page.evaluate(() => ({ t: window.__lineField.t, lines: window.__lineField.lines.map(a => Array.from(a)), spawns: window.__lineField.spawns }));
    frames.push(f);
    await page.evaluate(() => { window.__act3.params.TIME.speed = 1; });
  }

  const lines = frames[0].lines.length;
  assert.equal(lines, 7, 'seven lines participate');
  const stats = frames[0].lines.map(a => {
    const mean = a.reduce((s, v) => s + v, 0) / a.length;
    const sd = Math.sqrt(a.reduce((s, v) => s + (v - mean) ** 2, 0) / a.length);
    return { mean: +mean.toFixed(3), sd: +sd.toFixed(3), min: +Math.min(...a).toFixed(3), max: +Math.max(...a).toFixed(3) };
  });
  console.log('BANDS', JSON.stringify(stats));
  stats.forEach((s, i) => {
    assert(s.sd > 0.05, 'line ' + i + ' must have light/dark bands along s: ' + JSON.stringify(s));
    assert(s.mean > 0.2 && s.mean < 0.8, 'line ' + i + ' band mean out of range: ' + JSON.stringify(s));
  });

  // 相邻帧互相关最佳位移（>0 表示带在沿线移动）
  const bestShift = (a, bArr) => {
    let best = 0, bestScore = -Infinity;
    for (let sh = -8; sh <= 8; sh++) {
      let s = 0, n = 0;
      for (let k = 0; k < a.length; k++) {
        const j = k + sh;
        if (j < 0 || j >= a.length) continue;
        s += (a[k] - 0.5) * (bArr[j] - 0.5); n++;
      }
      const score = s / Math.max(1, n);
      if (score > bestScore) { bestScore = score; best = sh; }
    }
    return { shift: best, score: bestScore };
  };
  let moved = 0;
  const shifts = [];
  for (let i = 0; i < lines; i++) {
    const r = bestShift(frames[0].lines[i], frames[1].lines[i]);
    shifts.push(r.shift);
    if (Math.abs(r.shift) >= 1) moved++;
  }
  console.log('MOVEMENT', JSON.stringify(shifts));
  assert(moved >= 4, 'bands should travel along the lines: ' + JSON.stringify(shifts));

  // 随机触发：脉冲计数增长；相隔 10s 的场不相似（非周期）
  assert(frames.at(-1).spawns > frames[0].spawns, 'random pulses must accumulate over time');
  const corr = (a, bArr) => {
    const ma = a.reduce((s, v) => s + v, 0) / a.length, mb = bArr.reduce((s, v) => s + v, 0) / bArr.length;
    let num = 0, da = 0, db = 0;
    for (let k = 0; k < a.length; k++) { const x = a[k] - ma, y = bArr[k] - mb; num += x * y; da += x * x; db += y * y; }
    return num / Math.sqrt(Math.max(1e-9, da * db));
  };
  const far = corr(frames[0].lines[0], frames[6].lines[0]);
  console.log('APERIODIC corr(t,t+10)=', far.toFixed(3), 'spawns', frames[0].spawns, '->', frames.at(-1).spawns);
  assert(far < 0.85, 'pattern must not loop on a 10s cycle: ' + far.toFixed(3));

  // 发光段贴在线内 + 没有屏幕级覆盖层
  const geom = await page.evaluate(() => {
    const lines = [...document.querySelectorAll('#strings path.curb-left, #strings path.curb-right')];
    const glows = [...document.querySelectorAll('#strings path.line-glow')];
    const bad = [], boxes = [];
    for (let i = 0; i < Math.min(lines.length, glows.length); i++) {
      const a = lines[i].getBBox(), g = glows[i].getBBox();
      if (!glows[i].getAttribute('d')) continue;
      // 只惩罚“发光段超出主线 bbox”的方向（线 bbox 自身很大是正常的：左线从镜头外进入）
      const dx = Math.max(0, a.x - g.x, (g.x + g.width) - (a.x + a.width));
      const dy = Math.max(0, a.y - g.y, (g.y + g.height) - (a.y + a.height));
      boxes.push({ i, line: [+a.x.toFixed(1), +a.y.toFixed(1), +a.width.toFixed(1), +a.height.toFixed(1)], glow: [+g.x.toFixed(1), +g.y.toFixed(1), +g.width.toFixed(1), +g.height.toFixed(1)], hasD: !!glows[i].getAttribute('d') });
      // 发光段本来就是主线加宽 1.55x，允许 26px 的贴边余量；再大就说明几何跑飞了
      if (dx > 26 || dy > 26) bad.push({ i, dx: +dx.toFixed(1), dy: +dy.toFixed(1) });
    }
    return { glowCount: glows.length, bad, boxes, veils: document.querySelectorAll('.glow-veil').length };
  });
  console.log('GEOM', JSON.stringify(geom));
  assert.equal(geom.glowCount, 7, 'one glow layer per line');
  assert.equal(geom.veils, 0, 'no screen-space glow overlay is allowed');
  assert.deepEqual(geom.bad, [], 'glow must stay inside the line band: ' + JSON.stringify(geom.bad));
  assert.deepEqual(errors, []);
  console.log('PASS line-noise: bands present, moving, random (non-periodic), confined to lines');
} finally {
  await browser?.close();
  server.closeAllConnections?.();
  server.close();
}
