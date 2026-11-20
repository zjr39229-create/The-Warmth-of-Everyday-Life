// 速度能力曲线：把候选推到 0.6–2.4 m/s 的每一档，量它能跑多宽、在哪一档开始崩。
//   node tools/speed_sweep.mjs --out out/speed-sweep.json [--cands A2,B,C] [--speeds 0.6,0.9,...]
//
// 为什么单独做这个：用户反馈"没法处理不同速度"。单场景平均分看不出这件事，
// 必须**逐速段**看：稳态速度误差、步频是否仍在人区间、脚滑、以及步频×步长是否自洽。
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(ROOT, opt('out', 'out/speed-sweep.json'));
const CANDS = (opt('cands', 'A2,B,C')).split(',').map((s) => s.trim()).filter(Boolean);
const SPEEDS = (opt('speeds', '0.6,0.8,1.0,1.2,1.4,1.7,2.0,2.4')).split(',').map(Number);
const HOLD = +opt('hold', 3.2);           // 每档保持秒数（前 1 s 为过渡，取稳态）
const URLPATH = opt('page', '/lab/index.html?assets=/assets/dist&eval=1');
const CHROME = opt('chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream', '.wasm': 'application/wasm' };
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

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--no-first-run', '--no-default-browser-check', '--disable-background-timer-throttling'],
  defaultViewport: { width: 1280, height: 800 },
});
const page = await browser.newPage();
const logs = [];
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
await page.goto(`http://127.0.0.1:${PORT}${URLPATH}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
const t0 = Date.now();
while (Date.now() - t0 < 45000) {
  if (await page.evaluate(() => !!(window.LAB && window.LAB.ready)).catch(() => false)) break;
  await new Promise((r) => setTimeout(r, 300));
}

const results = [];
for (const cand of CANDS) {
  for (const sp of SPEEDS) {
    const r = await page.evaluate(async (cand, sp, hold) => {
      const api = window.LAB.api;
      api.select(cand);
      api.setMode('solo');
      api.setCommand({ speed: sp, heading: 0, turnRate: 90 });
      await new Promise((r) => setTimeout(r, 1200));      // 过渡
      api.startTrace();                                   // 只抓稳态
      await new Promise((r) => setTimeout(r, hold * 1000));
      api.stopTrace();
      const m = api.metricsSince(1.0);
      return {
        cand, cmdSpeed: sp, windowFrames: m.windowFrames,
        spd: m.speedAvg, cadence: m.cadence, stride: m.strideLen, strideH: m.stridePerHeight,
        slide: m.footSlideMmPerSec, ds: m.doubleSupport, bob: m.pelvisBob,
        kneeRange: m.kneeFlexRange, animMs: m.animMs, extra: m.extra,
      };
    }, cand, sp, HOLD);
    // 自洽性：cadence/60 × 步长 应 ≈ 速度（差 >25% 说明步频与步长关系被打断）
    const cad = r.cadence, st = r.stride;
    const implied = cad && st ? (cad / 60) * st : null;
    r.impliedSpeed = implied ? +implied.toFixed(3) : null;
    r.consistencyErr = (implied && r.spd) ? +(((implied - r.spd) / r.spd) * 100).toFixed(1) : null;
    r.speedErr = (r.spd != null && isFinite(sp)) ? +(r.spd - sp).toFixed(3) : null;
    // 人区间：慢走 90–120、常速 100–125、快走 110–140、跑 150–200
    r.cadenceBand = cad == null ? 'n/a' : (cad < 85 ? 'too-slow' : cad < 100 ? 'slow' : cad <= 145 ? 'ok' : cad <= 200 ? 'fast' : 'too-fast');
    r.verdict = (r.speedErr != null && Math.abs(r.speedErr) > 0.25) ? 'speed-off'
      : (r.slide != null && r.slide > 300) ? 'slide-bad'
      : (r.consistencyErr != null && Math.abs(r.consistencyErr) > 25) ? 'gait-broken'
      : 'ok';
    results.push(r);
    console.log(`${cand} @${sp} → spd ${r.spd?.toFixed(2)} cad ${cad?.toFixed(0)} stride ${st?.toFixed(2)} slide ${r.slide?.toFixed(0)} implied ${r.impliedSpeed} err ${r.consistencyErr}% ${r.verdict}`);
  }
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ generated: new Date().toISOString(), speeds: SPEEDS, hold: HOLD, results, logs }, null, 2));
console.log('\nwritten', OUT);
if (logs.length) console.log('page errors:', logs.slice(0, 5).join('\n'));
await browser.close();
server.close();
process.exit(0);
