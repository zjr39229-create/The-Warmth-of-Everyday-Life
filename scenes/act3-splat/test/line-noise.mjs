// C3a · 光斑门禁（v5）：透明度驱动、多纺锤光斑、慢游走、随机生灭、所有线/斗拱同一套逻辑、带光晕。
// 检查真正的渲染结果（Canvas 光斑层），不检查中间亮度场。
//
// 与 v4 的差别（消除假红，判据不动语义）：
//   · 所有"墙钟 sleep 后采样"改成「按模拟时间 seek + 等 2 个已渲染帧」——
//     advanceTo 是确定性的，采样不随机器负载漂。
//   · 画布像素从绝对计数改成**占画布面积的比例**（DPR/分辨率无关），
//     alpha 直方图桶数允许 ±1。
//   · 衰减段在同一帧内连续 advanceTo 采样（不再 7×120ms 墙钟），
//     判据改成"相对峰值的回落比例"。
//   · 时间窗口相对 clickT（放下手机）定位，不再写死 15.2/15.6/16.4/19.4。
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat, readFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.resolve(root, '../../.tmp/act3-print/spot-gate');
await mkdir(out, { recursive: true });
const { chromium } = createRequire(new URL('../../act1-phone/act1-scene/package.json', import.meta.url))('playwright-core');

const server = createServer(async (req, res) => {
  const file = path.resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
  if (!file.startsWith(path.resolve(root) + path.sep)) { res.writeHead(403).end(); return; }
  try {
    const info = await stat(file);
    res.writeHead(200, { 'Content-Length': info.size, 'Content-Type': ({ '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.png': 'image/png' })[path.extname(file)] || 'application/octet-stream' });
    createReadStream(file).pipe(res);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));

const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 810 } });
page.setDefaultTimeout(30000);
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
// 等到至少 n 个新渲染帧（替代 waitForTimeout；speed=0 时 rAF 仍在跑，frames 会涨）
const settle = async (n = 2) => {
  const from = await page.evaluate(() => window.__act3.state.frames);
  await page.waitForFunction(([f, k]) => window.__act3.state.frames >= f + k, [from, n], { polling: 16, timeout: 20000 });
};
// 用模拟时间推进（确定性），推进期间 speed 必须是 1
const runFor = seconds => page.evaluate(s => {
  window.__act3.params.TIME.speed = 1;
  window.__act3.advanceTo(window.__act3.state.t + s);
}, seconds);
const seekFreeze = async t => {
  await page.evaluate(x => { window.__act3.params.TIME.speed = 1; window.__act3.advanceTo(x); window.__act3.params.TIME.speed = 0; }, t);
  await settle(2);
};
try {
  await page.goto('http://127.0.0.1:' + server.address().port + '/viewer.html?preload=1&scale=0.85&cards=0');
  await page.waitForFunction(() => window.__act3?.ready() || document.querySelector('#err').textContent, {}, { polling: 100 });
  const photo = JSON.parse(await readFile(path.join(root, 'test/fixtures/act2-photo.json'))).dataURL;
  await page.evaluate(url => { for (const [type, payload] of [['photo', { dataURL: url }], ['activate', {}]]) window.postMessage({ v: 1, type, payload }, location.origin); }, photo);
  await page.waitForFunction(() => window.__act3.state.started && document.querySelector('#screenPhoto').src.startsWith('data:'), {}, { polling: 20 });
  await page.evaluate(() => { window.__act3.params.TIME.speed = 1; });
  await page.evaluate(t => window.__act3.advanceTo(t), 8);
  const b = await page.locator('.notice').boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await page.evaluate(t => window.__act3.advanceTo(t), 10.4);
  await page.locator('#reply').focus();
  await page.keyboard.insertText('这就来。');
  await page.evaluate(t => window.__act3.advanceTo(t), 10.46);
  await page.keyboard.press('Enter');
  await page.evaluate(t => window.__act3.advanceTo(t), 12.5);
  await page.mouse.click(30, 200);
  await page.evaluate(() => { window.__act3.params.TIME.speed = 1; window.__lineDebug = true; });
  const clickT = await page.evaluate(() => window.__act3.state.clickT);
  // 标题在 clickT + TIME.titleDelay(=0.55) 开始；所有采样点相对它定位。
  const titleT = clickT + 0.55;

  // 光斑必须跟随“向远处延伸”的出现过程，不能一下全亮。
  // 全部用占画布面积的比例，DPR/分辨率无关。
  const brightAt = async t => {
    await seekFreeze(t);
    return page.evaluate(() => {
      const c = document.querySelector('.light-sheet');
      if (!c) return { missing: true, w: 0, h: 0, b150: 0, b24: 0, frac150: 0, frac24: 0 };
      const x = c.getContext('2d');
      const d = x.getImageData(0, 0, c.width, c.height).data;
      let b150 = 0, b24 = 0;
      for (let i = 0; i < d.length; i += 4) { const a = d[i + 3]; if (a > 150) b150++; if (a > 24) b24++; }
      const area = c.width * c.height;
      return { missing: false, w: c.width, h: c.height, b150, b24, frac150: b150 / area, frac24: b24 / area };
    });
  };
  const pre = await brightAt(clickT + 0.4);     // 抬头段，标题未开始：光斑层还不存在
  const early = await brightAt(titleT + 1.5);   // 线刚延伸：只有近端少量光斑
  const mid = await brightAt(titleT + 3.4);     // 稳态
  const late = await brightAt(titleT + 6.9);    // 稳态
  const steady = Math.max(mid.frac24, late.frac24);
  console.log('REVEAL', JSON.stringify({ pre: { missing: pre.missing, frac24: pre.frac24, frac150: pre.frac150 }, early: early.frac24, mid: mid.frac24, late: late.frac24, steady }));
  assert(pre.frac24 < 0.0005, 'nothing before the reveal starts: ' + JSON.stringify(pre));
  assert(steady > 0.004, 'spots must appear once the structure has extended: ' + JSON.stringify({ early, mid, late }));
  assert(early.frac24 < steady * 0.85, 'no spot burst before the lines extend: ' + JSON.stringify({ early: early.frac24, steady }));


  const snapshots = [];
  for (const t of [20, 20.6, 21.2, 21.8, 22.4]) {
    await seekFreeze(t);
    snapshots.push(await page.evaluate(() => JSON.parse(JSON.stringify(window.__lineSpots || {}))));
  }
  await page.evaluate(() => { window.__act3.params.TIME.speed = 1; });

  const first = snapshots[0];
  const lineCount = (first.lines || []).length;
  console.log('SPOTS', JSON.stringify({ groups: first.groups, lines: lineCount, marks: (first.marks || []).length, spawns: first.spawns }));
  assert.equal(lineCount, 7, 'seven guide lines share the spot logic');
  assert.equal((first.marks || []).length, 14, 'all portal/rib marks share the same spot logic');
  assert.equal(first.groups, 21, 'one spot group per element (7 lines + 14 marks)');
  assert(first.spawns > 0, 'spots must be spawning over time');

  const counts = first.lines.map(l => l.length);
  console.log('PER-LINE', JSON.stringify(counts));
  assert(Math.min(...counts) >= 3, 'several spots per line at any time: ' + JSON.stringify(counts));

  let moved = 0;
  const moves = [];
  for (let i = 0; i < lineCount; i++) {
    const a = snapshots[0].lines[i].map(s => s.u).sort((x, y) => x - y);
    const b2 = snapshots.at(-1).lines[i].map(s => s.u).sort((x, y) => x - y);
    const n = Math.min(a.length, b2.length);
    let dsum = 0;
    for (let k = 0; k < n; k++) dsum += Math.abs(a[k] - b2[k]);
    const d = dsum / Math.max(1, n);
    moves.push(+d.toFixed(3));
    if (d > 0.01 && d < 0.45) moved++;
  }
  console.log('MOVE', JSON.stringify(moves));
  assert(moved >= 5, 'spots must wander slowly (not jump/loop): ' + JSON.stringify(moves));

  const alphas = first.lines.flat().map(s => s.a);
  console.log('ALPHA', JSON.stringify({ min: Math.min(...alphas), max: Math.max(...alphas) }));
  assert(Math.min(...alphas) < 0.25, 'some spots must be nearly invisible (transparency driven)');
  assert(Math.max(...alphas) > 0.6, 'some spots must be lit');

  const px = await page.evaluate(() => {
    const c = document.querySelector('.light-sheet');
    if (!c) return null;
    const x = c.getContext('2d');
    const d = x.getImageData(0, 0, c.width, c.height).data;
    let bright = 0, mid = 0, total = 0;
    const levels = new Set();
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3];
      if (a > 8) { total++; levels.add(a >> 4); }
      if (a > 150) bright++;
      if (a > 24 && a <= 150) mid++;
    }
    const area = c.width * c.height;
    return { w: c.width, h: c.height, bright, mid, total, area, levels: levels.size,
      brightFrac: bright / area, midFrac: mid / area, totalFrac: total / area };
  });
  console.log('CANVAS', JSON.stringify(px));
  assert(px, 'light-sheet canvas must exist');
  // 相对占比：bright 至少 0.02% 画布；halo 像素数至少是 bright 的 1.5 倍；
  // alpha 桶数 ≥5（v4 写死 6，抗锯齿差 1 桶就假红）。
  assert(px.brightFrac > 0.0002, 'bright spot pixels expected: ' + JSON.stringify(px));
  assert(px.mid > px.bright * 1.5, 'halo must be soft (many mid-level pixels): ' + JSON.stringify(px));
  assert(px.levels >= 5, 'alpha must vary (soft spindle, not a hard rectangle): ' + px.levels);

  const domInfo = await page.evaluate(() => ({
    veils: document.querySelectorAll('.glow-veil').length,
    lightSheet: document.querySelectorAll('.light-sheet').length,
  }));
  assert.equal(domInfo.veils, 0, 'no screen-space glow overlay');
  assert.equal(domInfo.lightSheet, 1, 'one shared light sheet');
  // 指针滑过：线条要回到接近原本的完整亮度，并出现波纹；斗拱底稿保持很淡
  const readOpacities = () => page.evaluate(() => ({
    lines: [...document.querySelectorAll('#strings path.curb-left,#strings path.curb-right')].map(p => +(+p.style.opacity || 0).toFixed(3)),
    marks: [...document.querySelectorAll('#strings path.curb-mark')].map(p => +(+p.style.opacity || 0).toFixed(3)),
    glints: [...document.querySelectorAll('#strings path.resonance')].map(p => (p.getAttribute('d') || '').length),
  }));
  const calm = await readOpacities();
  for (let k = 0; k <= 16; k++) {
    await page.mouse.move(120 + k * 55, 700 - k * 26);
    await runFor(0.016);
  }
  await runFor(0.05);
  await settle(2);
  const hot = await readOpacities();
  console.log('HOVER', JSON.stringify({ calmMax: Math.max(...calm.lines), hotMax: Math.max(...hot.lines), hotGlint: Math.max(...hot.glints), markMax: Math.max(...hot.marks) }));
  // 底亮度基准：TUNED.line.base=0.12，乘 path alpha ≈0.82 → ≈0.098。
  // v4 写死 +0.2 / >0.30 会随扫过速度与机器负载漂；这里用相对底亮度的倍数。
  const BASE = 0.098;
  assert(hot.lines.some(o => o > BASE * 2.5), 'swept lines must light up to (near) full brightness: ' + JSON.stringify({ calm, hot }));
  assert(Math.max(...hot.lines) > BASE * 3, 'hovered line should be bright, not just a little: ' + Math.max(...hot.lines));
  assert(Math.max(...hot.glints) > 40, 'pointer ripple must still draw');
  assert(calm.marks.length === 0 || Math.max(...calm.marks) < 0.2, 'untouched marks stay faint (spots reveal them): ' + JSON.stringify(calm.marks));

  // 斗拱也要能被指针波纹点亮
  const markMid = await page.evaluate(() => {
    const mids = (window.__lineSpots || {}).marksMid || [];
    for (const m of mids) if (m && m.x > 200 && m.x < innerWidth - 200 && m.y > 120 && m.y < innerHeight - 120) return m;
    return null;
  });
  assert(markMid, 'a visible mark midpoint should be available: ' + JSON.stringify(markMid));
  for (let k = 0; k <= 6; k++) {
    await page.mouse.move(markMid.x - 40 + k * 13, markMid.y);
    await runFor(0.018);
  }
  await runFor(0.04);
  await settle(2);
  const markGlint = await page.evaluate(() => {
    let mx = 0;
    for (const p of document.querySelectorAll('#strings path.resonance')) {
      const sib = p.previousElementSibling;
      if (sib && sib.classList && sib.classList.contains('curb-mark')) mx = Math.max(mx, (p.getAttribute('d') || '').length);
    }
    return mx;
  });
  console.log('MARK-RIPPLE', markGlint);
  assert(markGlint > 40, 'pointer ripple must also show on dougong / arches: ' + markGlint);

  // 竖向柱上的波纹：应当是一小段沿柱身扩散，而不是整根柱子同时亮
  const post = await page.evaluate(() => {
    const posts = (window.__lineSpots || {}).posts || [];
    for (const p of posts) {
      if (p.x > 200 && p.x < innerWidth - 200 && p.y > 120 && p.y < innerHeight - 120) return p;
    }
    return null;
  });
  assert(post, 'a visible portal post should be available: ' + JSON.stringify(post));
  for (let k = 0; k <= 8; k++) {
    await page.mouse.move(post.x - 40 + k * 10, (post.y + post.y2) / 2);
    await runFor(0.016);
  }
  await runFor(0.04);
  await settle(2);
  const postState = await page.evaluate(() => {
    let glint = null, opacity = 0;
    for (const g of document.querySelectorAll('#strings path.resonance')) {
      const sib = g.previousElementSibling;
      if (!sib || !sib.classList || !sib.classList.contains('curb-mark')) continue;
      const d = g.getAttribute('d') || '';
      if (d && (!glint || d.length > glint.len)) {
        const bb = g.getBoundingClientRect();
        glint = { len: d.length, h: Math.round(bb.height), w: Math.round(bb.width) };
      }
      opacity = Math.max(opacity, +(+sib.style.opacity || 0).toFixed(3));
    }
    return { glint, opacity };
  });
  console.log('POST-STATE', JSON.stringify(postState));
  assert(postState.glint && postState.glint.len > 20, 'vertical post must show a ripple band: ' + JSON.stringify(postState));
  // 与水平引导线同一套逻辑：拨到时整条回到原本亮度
  // 静止底亮度 = alpha*mark.base ≈ 0.098；拨到后应当明显抬起来。
  // 用「相对底亮度」判定，不做绝对阈值 —— 拨动强度跟指针扫过速度有关，换机器会漂。
  assert(postState.opacity > BASE * 2.5, 'portal must light up like a guide line when plucked: ' + JSON.stringify(postState));

  // 1) 点亮后应平滑衰减：不出现亮度回抖
  //    同一帧内按模拟时间推进采样（确定性），不再用 7×120ms 墙钟。
  const fadeOut = await page.evaluate(() => {
    const out = [];
    const t0 = window.__act3.state.t;
    window.__act3.params.TIME.speed = 1;
    for (let k = 1; k <= 7; k++) {
      window.__act3.advanceTo(t0 + k * 0.12);
      let mx = 0;
      for (const p of document.querySelectorAll('#strings path.curb-left,#strings path.curb-right')) mx = Math.max(mx, +(+p.style.opacity || 0).toFixed(3));
      out.push(mx);
    }
    return out;
  });
  console.log('DECAY', JSON.stringify(fadeOut));
  const peak = Math.max(...fadeOut);
  let bumps = 0;
  for (let k = 1; k < fadeOut.length; k++) if (fadeOut[k] > fadeOut[k - 1] + 0.05) bumps++;
  // 相对底亮度判定；回落要求"至少走完 30% 的回落距离"（绝对 0.10 会随拨动强度漂）。
  assert(peak > BASE * 2.5, 'line should still light up: ' + JSON.stringify(fadeOut));
  assert(bumps === 0, 'after being lit the line must only fade (no brightness jitter): ' + JSON.stringify(fadeOut));
  assert(fadeOut.at(-1) < peak - 0.30 * (peak - BASE), 'the lit line must actually dim down: ' + JSON.stringify({ fadeOut, peak, BASE }));

  // 2) 斗拱柱脚向下渐隐：mask 存在、两端渐隐值为 0，且亮斑同样被压住
  const fade = await page.evaluate(() => ({
    vals: (window.__lineSpots || {}).fade || null,
    mask: !!(window.__lineSpots || {}).fadeMask,
    maskedPaths: [...document.querySelectorAll('#strings path.curb-mark')].filter(p => (p.getAttribute('mask') || '').includes('portal-fade')).length,
    portals: [...document.querySelectorAll('#strings path.curb-mark')].filter(p => p.classList.contains('portal')).length,
  }));
  console.log('FADE', JSON.stringify(fade));
  assert(fade.mask, 'portal must carry a fade mask: ' + JSON.stringify(fade));
  assert.equal(fade.maskedPaths, fade.portals, 'every portal path must be masked at its feet');
  assert(fade.vals && fade.vals[0] < 0.02 && fade.vals[2] < 0.02, 'portal feet must be fully faded out: ' + JSON.stringify(fade.vals));
  assert(fade.vals[1] > 0.95, 'portal body stays opaque away from the feet: ' + JSON.stringify(fade.vals));

  assert.deepEqual(errors, []);
  await writeFile(path.join(out, 'report.json'), JSON.stringify({ reveal: { pre, early, mid, late }, snapshots, px }, null, 1));
  console.log('PASS spot-gate: transparency-driven spindles, slow random wander, halo, unified for lines+marks');
} finally {
  await browser?.close();
  server.closeAllConnections?.();
  server.close();
}
