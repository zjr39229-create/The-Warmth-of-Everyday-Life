// 光斑门禁（v4）：透明度驱动、多纺锤光斑、慢游走、随机生灭、所有线/斗拱同一套逻辑、带光晕。
// 检查真正的渲染结果（Canvas 光斑层），不检查中间亮度场。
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

  const snapshots = [];
  for (const t of [20, 20.6, 21.2, 21.8, 22.4]) {
    await seek(t);
    await page.evaluate(() => { window.__act3.params.TIME.speed = 0; });
    await page.waitForTimeout(120);
    snapshots.push(await page.evaluate(() => JSON.parse(JSON.stringify(window.__lineSpots || {}))));
    await page.evaluate(() => { window.__act3.params.TIME.speed = 1; });
  }

  const first = snapshots[0];
  const lineCount = (first.lines || []).length;
  console.log('SPOTS', JSON.stringify({ groups: first.groups, lines: lineCount, marks: (first.marks || []).length, spawns: first.spawns }));
  assert.equal(lineCount, 7, 'seven guide lines share the spot logic');
  assert.equal((first.marks || []).length, 30, 'all dougong/arc marks share the same spot logic');
  assert.equal(first.groups, 37, 'one spot group per element (7 lines + 30 marks)');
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
      if (a > 8) total++;
      if (a > 150) bright++;
      if (a > 24 && a <= 150) mid++;
      if (a > 8) levels.add(a >> 4);
    }
    return { w: c.width, h: c.height, bright, mid, total, levels: levels.size };
  });
  console.log('CANVAS', JSON.stringify(px));
  assert(px, 'light-sheet canvas must exist');
  assert(px.bright > 200, 'bright spot pixels expected: ' + JSON.stringify(px));
  assert(px.mid > px.bright * 1.5, 'halo must be soft (many mid-level pixels): ' + JSON.stringify(px));
  assert(px.levels >= 6, 'alpha must vary (soft spindle, not a hard rectangle): ' + px.levels);

  const domInfo = await page.evaluate(() => ({
    veils: document.querySelectorAll('.glow-veil').length,
    lightSheet: document.querySelectorAll('.light-sheet').length,
  }));
  assert.equal(domInfo.veils, 0, 'no screen-space glow overlay');
  assert.equal(domInfo.lightSheet, 1, 'one shared light sheet');
  assert.deepEqual(errors, []);
  await writeFile(path.join(out, 'report.json'), JSON.stringify({ snapshots, px }, null, 1));
  console.log('PASS spot-gate: transparency-driven spindles, slow random wander, halo, unified for lines+marks');
} finally {
  await browser?.close();
  server.closeAllConnections?.();
  server.close();
}
