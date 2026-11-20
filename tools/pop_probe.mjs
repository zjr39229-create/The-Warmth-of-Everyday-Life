// 切换质量探针：在已知时刻触发"上层动作开/关、停、起步"，量切换前后的关节角速度/加速度峰值。
//   node tools/pop_probe.mjs [--cands B,D] [--out out/pop-probe.json]
//
// 为什么单独做：`popMax` 是整个窗口的最大值，混了稳态与切换，看不出"切换那一下有多弹"。
// 这里按事件切窗：pre = [T-0.40, T-0.05]，post = [T, T+0.60]，比较峰值与"超调比"。
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const CANDS = (opt('cands', 'B,D')).split(',').map((s) => s.trim());
const OUT = path.resolve(ROOT, opt('out', 'out/pop-probe.json'));
const URLPATH = opt('page', '/lab/index.html?assets=/assets/dist&clips=/assets/dist2/clips-cmu&eval=1');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream', '.f32': 'application/octet-stream', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/lab/index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;
const TIMING = opt('timing', '');
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--use-angle=d3d11', '--enable-gpu', '--no-first-run'], defaultViewport: { width: 900, height: 600 } });
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${PORT}${URLPATH}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
let t0 = Date.now();
while (Date.now() - t0 < 45000) {
  if (await page.evaluate(() => !!(window.LAB && window.LAB.ready)).catch(() => false)) break;
  await new Promise((r) => setTimeout(r, 300));
}

const results = [];
for (const cand of CANDS) {
  if (TIMING) await page.evaluate((t) => { window.__probeTiming = JSON.parse(t); }, TIMING);
  const data = await page.evaluate(async (cand) => {
    const api = window.LAB.api;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const mark = (ev, label) => {
      const tr = api.getTrace();
      const t = tr.frames.length ? tr.frames[tr.frames.length - 1].t : 0;
      ev.push({ label, t: +t.toFixed(3) });
    };
    // B 没有上层动作，只测停/起步；D 额外测动作开关
    api.select(cand);
    api.setMode('solo');
    if (window.__probeTiming) api.setTiming(cand, window.__probeTiming);
    api.setCommand({ speed: 1.2, heading: 0 });
    await sleep(600);
    api.startTrace();
    const ev = [];
    await sleep(2200);
    if (cand === 'D') { api.setAction('phone'); mark(ev, 'actionOn'); await sleep(1600); api.setAction('none'); mark(ev, 'actionOff'); await sleep(1600); }
    else { await sleep(1600); }
    api.setCommand({ speed: 0.0 }); mark(ev, 'stop'); await sleep(1400);
    api.setCommand({ speed: 1.2 }); mark(ev, 'start'); await sleep(1600);
    api.stopTrace();
    const tr = api.getTrace();
    return { ev, frames: tr.frames.map((f) => ({ t: +f.t.toFixed(3), a: f.angles, st: f.state })) };
  }, cand);

  const F = data.frames;
  const keys = ['kneeL', 'kneeR', 'hipL', 'hipR', 'ankleL', 'ankleR', 'elbowL', 'elbowR'];
  // 每帧角速度（度/帧）与角加速度（度/帧²）
  const vel = F.map((f, i) => {
    if (!i) return null;
    const v = {};
    for (const k of keys) {
      const a = F[i - 1].a?.[k], b = f.a?.[k];
      v[k] = a != null && b != null ? Math.abs(b - a) : 0;
    }
    v.max = Math.max(...keys.map((k) => v[k] || 0));
    return v;
  });
  const acc = vel.map((v, i) => {
    if (!i || !v || !vel[i - 1]) return null;
    const a = {};
    for (const k of keys) a[k] = Math.abs((v[k] || 0) - (vel[i - 1][k] || 0));
    a.max = Math.max(...keys.map((k) => a[k] || 0));
    return a;
  });
  const win = (t0, t1) => F.map((f, i) => ({ f, i })).filter(({ f }) => f.t >= t0 && f.t <= t1);
  const peak = (arr, pick) => Math.max(0, ...arr.map(({ i }) => (arr.pick === 'vel' ? vel[i]?.max : acc[i]?.max) || 0));
  const med = (a) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : 0; };
  const peakVel = (arr) => med(arr.map(({ i }) => vel[i]?.max || 0));   // 基线用中位数，抗单帧异常
  const peakAcc = (arr) => med(arr.map(({ i }) => acc[i]?.max || 0));
  const maxVel = (arr) => Math.max(0, ...arr.map(({ i }) => vel[i]?.max || 0));
  const maxVelAcc = (arr) => Math.max(0, ...arr.map(({ i }) => acc[i]?.max || 0));

  // 基线 = "正常走路"窗口里的角速度中位数（而不是事件前 0.3 s —— 停住时基线≈0，比值会爆）
  const dtMed = (() => {
    const d = [];
    for (let i = 1; i < F.length; i++) d.push(F[i].t - F[i - 1].t);
    d.sort((a, b) => a - b);
    return d.length ? d[Math.floor(d.length / 2)] : 1 / 60;
  })();
  const walkWin = F.map((f, i) => ({ f, i })).filter(({ f }) => f.t >= 1.4 && f.t <= 2.2);
  const walkBase = med(walkWin.map(({ i }) => vel[i]?.max || 0));
  const rows = [];
  for (const e of data.ev) {
    const pre = win(e.t - 0.40, e.t - 0.05);
    const post = win(e.t, e.t + 0.60);
    const pv = peakVel(pre), av = maxVel(post);
    const pa = peakAcc(pre), aa = maxVelAcc(post);
    rows.push({
      cand, event: e.label, t: e.t,
      walkBase: +walkBase.toFixed(2), dtMs: +(dtMed * 1000).toFixed(1),
      velPostPeak: +av.toFixed(2), velVsWalk: walkBase > 0.01 ? +(av / walkBase).toFixed(2) : null,
      accPostPeak: +aa.toFixed(2),
      framesPost: post.length,
    });
  }
  console.log(`\n=== ${cand} (trace dt≈${(dtMed * 1000).toFixed(1)}ms, 走路基线 ${walkBase.toFixed(2)} °/帧) ===`);
  for (const r of rows) {
    console.log(`${r.event.padEnd(9)} 峰值 ${String(r.velPostPeak).padStart(6)} °/帧  ×基线 ${String(r.velVsWalk).padStart(5)}   加速度峰值 ${String(r.accPostPeak).padStart(6)}`);
  }
  results.push({ cand, dtMs: +(dtMed * 1000).toFixed(1), walkBase: +walkBase.toFixed(2), rows, frames: F.length });
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ generated: new Date().toISOString(), results }, null, 2));
console.log('\nwritten', OUT);
await browser.close();
server.close();
process.exit(0);




