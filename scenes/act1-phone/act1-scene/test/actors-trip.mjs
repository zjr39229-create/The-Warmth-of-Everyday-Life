// 第二轮 · 终局转场浏览器取证（新 app · 1280×720 · dGPU）
//
// 通过 wrapper 串行跑：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name round2-show `
//     -Command "node scenes/act1-phone/act1-scene/test/actors-trip.mjs"
// 开发产物：node build.mjs --out=.tmp/dev-show.html
// 也可用 ACT1_URL 指向任意构建（http 或 file:// 绝对路径）。
//
// 取证/断言（用户优化 8）：
//   1) 新时间轴：total∈[3.2,4.0]、硬切时刻≈3.28s、整个坠落 >2s
//   2) dolly zoom：FOV 单调 58→≈100（相机 fov 通道）
//   3) 手机**全程不淡出**：坠落中 screenFade≡0 / selfEmission≡1（trip 与 device 双通道采样）
//   4) 冲击帧：trip.phase==='black' + finaleBlack===1 + post.finaleSnapshot().black===1
//   5) 硬切帧像素级全黑：截图解码 maxLuma ≤ 0.02（两张：cut+几帧 / +300ms）
//   6) 手机硬切隐形：device.snapshot().hardHidden===true，屏幕浮层不可见
//   7) 黑场保持：cut 后持续 black=1；outro 最终 done（standalone → act1-ended）
//   8) 帧序列截图：stagger / mid-fall / near-cut / hard-cut ×2 → _work/act1-rework/verify/round2/ws-f/
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));   // .../act1-scene
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DEV = path.join(ROOT, '.tmp', 'dev-show.html');
const PAGE = (() => {
  const env = process.env.ACT1_URL;
  if (env) return /^https?:/i.test(env) ? env : 'file:///' + path.resolve(env).replace(/\\/g, '/');
  return 'file:///' + DEV.replace(/\\/g, '/');
})();
const EVID = path.resolve(ROOT, '..', '..', '..', '_work', 'act1-rework', 'verify', 'round2', 'ws-f');
fs.mkdirSync(EVID, { recursive: true });

// ---------------- 极简 8-bit PNG 解码（只看亮度，够用；无依赖）
function decodePNG(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not png');
  let off = 8, w = 0, h = 0, bitDepth = 0, colorType = 0;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bitDepth = data[8]; colorType = data[9]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (bitDepth !== 8) throw new Error('bitDepth ' + bitDepth);
  const ch = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * ch;
  const out = Buffer.alloc(h * stride);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const ft = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = out.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? cur[x - ch] : 0, b = prev[x], c = x >= ch ? prev[x - ch] : 0;
      let v = line[x];
      if (ft === 1) v = (v + a) & 255;
      else if (ft === 2) v = (v + b) & 255;
      else if (ft === 3) v = (v + ((a + b) >> 1)) & 255;
      else if (ft === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
      cur[x] = v;
    }
    prev = cur;
  }
  return { w, h, ch, data: out };
}
function maxLuma(pngBuf) {
  const img = decodePNG(pngBuf);
  let max = 0;
  for (let i = 0; i < img.w * img.h; i++) {
    const o = i * img.ch;
    const l = 0.2126 * img.data[o] + 0.7152 * img.data[o + 1] + 0.0722 * img.data[o + 2];
    if (l > max) max = l;
  }
  return { maxLuma: max / 255, w: img.w, h: img.h };
}

const report = { kind: 'round2-trip-finale', page: PAGE, view: '1280x720@1', checks: [], shots: [], trace: [], fatal: null };
let pass = 0, fail = 0;
const check = (cond, name, detail = '') => {
  report.checks.push({ name, ok: !!cond, detail });
  if (cond) { pass++; console.log(`PASS  ${name}${detail ? '  — ' + detail : ''}`); }
  else { fail++; console.log(`FAIL  ${name}${detail ? '  — ' + detail : ''}`); }
};
async function shot(page, name) {
  const p = path.join(EVID, name);
  const buf = await page.screenshot({ path: p });
  report.shots.push(p);
  console.log(`  📷 ${name}`);
  return buf;
}

const browser = await chromium.launch({
  executablePath: CHROME, headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox', '--enable-gpu-rasterization', '--ignore-gpu-blocklist', '--no-sandbox'],
});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.setDefaultTimeout(120000);
const errors = [];
page.on('pageerror', (e) => errors.push(String(e && e.message || e).slice(0, 300)));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)); });
const snap = () => page.evaluate(() => {
  const T = window.__TEST;
  const tr = T.trip;
  const s = tr && typeof tr.snapshot === 'function' ? tr.snapshot() : null;
  const dev = T.phone && T.phone.device;
  const dsnap = dev && typeof dev.snapshot === 'function' ? dev.snapshot() : null;
  const post = T.post;
  return {
    s,
    tripScreenFade: s ? s.screenFade : null,
    tripSelfEmission: s ? s.selfEmission : null,
    deviceScreenFade: dsnap ? dsnap.screenFade : null,
    deviceSelfEmission: dsnap ? dsnap.selfEmission : null,
    deviceHardHidden: dsnap ? dsnap.hardHidden : null,
    phoneCanvasVisibility: (() => { const el = document.getElementById('phone'); return el ? getComputedStyle(el).visibility : null; })(),
    overlay: (() => {
      const el = document.querySelector('.screen-overlay');
      if (!el) return null;
      const cs = getComputedStyle(el);
      return { visibility: cs.visibility, display: cs.display, opacity: cs.opacity };
    })(),
    finale: post && typeof post.finaleSnapshot === 'function' ? post.finaleSnapshot() : null,
    camFov: T.engine && T.engine.camera ? +T.engine.camera.fov.toFixed(2) : null,
    camRoll: T.engine && T.engine.camera ? +T.engine.camera.rotation.z.toFixed(4) : null,
    camY: T.engine && T.engine.camera ? +T.engine.camera.position.y.toFixed(2) : null,
    outroDone: !!(T.trip && T.trip.outro && T.trip.outro.done),
    ended: document.body.classList.contains('act1-ended'),
    pageErrors: T.pageErrors ? T.pageErrors.length : null,
    frames: T.frames,
  };
});

try {
  await page.goto(PAGE + '?autoplay=1&dpr=1&sun=manual', { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(() => !!(window.__TEST && window.__TEST.trip && window.__TEST.engine && window.__TEST.frames > 5), null, { timeout: 180000 });
  await page.waitForFunction(() => window.__TEST.clock && window.__TEST.clock.t > 0.2, null, { timeout: 30000 }).catch(() => {});
  await page.evaluate(async () => {
    const T = window.__TEST;
    T.hideUI(); T.skipFade();
    // 站到楼梯平台（stair 列 cx=7, f=2, z=14.68）→ trip 可解析 stair/shaft 路径
    T.setPose((7 + 0.5) * 24, 2 * 4.2, 14.68, Math.PI, -0.2);
    await T.waitChunks(120);
    await T.waitFrames(8);
  });
  const base = await page.evaluate(() => {
    const T = window.__TEST;
    const gl = document.getElementById('view').getContext('webgl2') || document.getElementById('view').getContext('webgl');
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return {
      gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : (gl ? gl.getParameter(gl.RENDERER) : null),
      trip: T.trip.snapshot(),
      hasFinale: typeof T.post.setFinale === 'function',
      hasFinaleSnapshot: typeof T.post.finaleSnapshot === 'function',
      hasHardCut: !!(T.phone && T.phone.device && typeof T.phone.device.setHardHidden === 'function'),
      hasBump: typeof T.camera.bump === 'function',
    };
  });
  report.base = base;
  check(/NVIDIA|RTX|GeForce/i.test(base.gpu || ''), 'dGPU（NVIDIA D3D11）', base.gpu);
  check(base.hasFinale && base.hasFinaleSnapshot, 'post.setFinale/finaleSnapshot 已接线');
  check(base.hasHardCut, 'device.setHardHidden 已接线');
  check(!!base.trip && base.trip.preset === 'v1', 'trip 预设 v1', JSON.stringify(base.trip && { preset: base.trip.preset, total: base.trip.total }));

  // ---- 触发（真实 director 路径的兜底入口：__TEST.narrative.triggerTrip）
  await page.evaluate(() => window.__TEST.narrative.triggerTrip('browser-evidence'));
  const startSnap = await snap();
  check(!!startSnap.s && startSnap.s.active === true, 'trip 已接管（active）');
  check(startSnap.s && startSnap.s.mode !== 'flat', '路径模式 = stair/shaft（不是 flat 兜底）', startSnap.s && startSnap.s.mode);

  // ---- 逐帧跟踪 + 关键时刻截图
  const seen = { stagger: false, mid: false, nearCut: false, cut: false };
  let blackShot = null;
  let last = null;
  const trace = report.trace;
  for (let i = 0; i < 4000; i++) {
    await page.evaluate(() => window.__TEST.waitFrames(1));
    const r = await snap();
    if (!r.s) break;
    last = r;
    const t = r.s.t;
    trace.push({
      t, phase: r.s.phase, fov: r.camFov, roll: r.camRoll, y: r.camY,
      sf: r.tripScreenFade, se: r.tripSelfEmission,
      dSf: r.deviceScreenFade, dSe: r.deviceSelfEmission,
      black: r.s.finaleBlack, phoneCut: r.s.phoneCut, hidden: r.deviceHardHidden,
      postBlack: r.finale ? r.finale.black : null,
    });
    if (!seen.stagger && r.s.phase === 'fall' && t > 0.5) {
      seen.stagger = true;
      await shot(page, 'trip-01-stagger.png');
    } else if (!seen.mid && r.s.phase === 'fall' && t > 1.7) {
      seen.mid = true;
      await shot(page, 'trip-02-mid-fall-dollyzoom.png');
    } else if (!seen.nearCut && r.s.phase === 'fall' && t > 2.95) {
      seen.nearCut = true;
      await shot(page, 'trip-03-near-cut.png');
    }
    if (!seen.cut && r.s.phase === 'black') {
      seen.cut = true;
      blackShot = await shot(page, 'trip-04-hard-cut.png');
      break;
    }
  }
  fs.writeFileSync(path.join(EVID, 'trace.json'), JSON.stringify(trace));

  // ---- 时间轴 / dolly zoom / 不淡出
  const fallFrames = trace.filter((f) => f.phase === 'fall');
  const cutFrame = trace.find((f) => f.phase === 'black') || last;
  check(seen.stagger && seen.mid && seen.nearCut && seen.cut, '关键帧截图齐全（stagger/mid/near-cut/hard-cut）');
  check(!!cutFrame && cutFrame.t >= 3.1 && cutFrame.t <= 3.9, `硬切时刻 ${cutFrame && cutFrame.t}s ≈3.28s（含帧粒度）`);
  check(Number.isFinite(last.s.fallDuration) ? last.s.fallDuration > 2.0 : false, `坠落段 ${last.s.fallDuration}s > 2.0s`);
  const fovs = fallFrames.map((f) => f.fov).filter(Number.isFinite);
  const monoFov = fovs.every((v, i) => i === 0 || v >= fovs[i - 1] - 1e-6);
  check(monoFov, 'FOV 单调拉大（dolly zoom）', `${fovs[0]} → ${fovs.at(-1)}`);
  check(fovs.length > 20 && fovs.at(-1) > 92, `切黑前 FOV ${fovs.at(-1)}°（>92°）`);
  // FOV 曲线：前段慢、后段加速（fovAdd*uF^1.35）；用后段采样点断言（中段采样点受抽帧位置影响）
  const lateFov = fallFrames.filter((f) => f.t > 2.4).map((f) => f.fov);
  check(lateFov.length > 0 && Math.max(...lateFov) > 90, `坠落后段 FOV 明显变广（${lateFov.length ? Math.max(...lateFov).toFixed(1) : '—'}°）`);
  const earlyFov = fallFrames.filter((f) => f.t > 1.0 && f.t < 1.2).map((f) => f.fov);
  check(earlyFov.length === 0 || Math.min(...earlyFov) < 80, 'FOV 曲线前段较缓（广角冲击留在后段）');
  const idle15to65 = fallFrames.filter((f) => f.t > 0.52 && f.t < 2.25);
  check(idle15to65.length > 20, `15–65% 区间采样 ${idle15to65.length} 帧`);
  check(idle15to65.every((f) => f.sf === 0 && f.se === 1), 'QA 判据：坠落中 screenFade≡0 且 selfEmission≡1（不淡出）',
    `maxSf=${Math.max(...idle15to65.map((f) => f.sf || 0))} minSe=${Math.min(...idle15to65.map((f) => f.se == null ? 1 : f.se))}`);
  check(idle15to65.every((f) => f.dSf === 0 && f.dSe === 1), 'device 通道同样不淡出');
  check(idle15to65.every((f) => f.hidden === false), '硬切前手机未被硬隐藏');

  // ---- 冲击帧：黑 + 手机硬切
  const blackFrame = trace.find((f) => f.phase === 'black');
  check(!!blackFrame && blackFrame.black === 1, '冲击帧 finaleBlack===1');
  check(!!blackFrame && blackFrame.postBlack === 1, '冲击帧 post.finaleSnapshot().black===1');
  check(!!blackFrame && blackFrame.phoneCut === true, '冲击帧 phoneCut===true');
  check(!!blackFrame && blackFrame.hidden === true, '冲击帧 device.hardHidden===true');
  const px = maxLuma(blackShot);
  report.hardCut = { pixel: px, at: blackFrame && blackFrame.t };
  check(px.maxLuma <= 0.02, `硬切帧像素级全黑（maxLuma=${px.maxLuma.toFixed(4)} ≤0.02）`, `${px.w}x${px.h}`);

  // ---- 黑场保持 + 手机浮层不可见 + outro
  await page.waitForTimeout(300);
  const after = await snap();
  await shot(page, 'trip-05-black-hold.png');
  const holdPng = fs.readFileSync(path.join(EVID, 'trip-05-black-hold.png'));
  const pxHold = maxLuma(holdPng);
  report.hold = { pixel: pxHold, snap: after };
  check(pxHold.maxLuma <= 0.03, `黑场保持（+300ms 截图 maxLuma=${pxHold.maxLuma.toFixed(4)}）`);
  check(after.overlay == null || (after.overlay.visibility === 'hidden' || after.overlay.display === 'none' || parseFloat(after.overlay.opacity) < 0.02),
    '手机 DOM 浮层不可见（硬切后无残留帧）', JSON.stringify(after.overlay));
  check(after.tripScreenFade === 1 && after.tripSelfEmission === 0, '硬切后 snapshot：屏幕黑 / 自发光 0');
  await page.waitForFunction(() => {
    const T = window.__TEST;
    const o = T.parts && T.parts.outro;
    return !!(o && o.done);
  }, null, { timeout: 20000 }).catch(() => {});
  const end = await snap();
  report.end = end;
  check(end.outroDone || end.ended, 'outro 交接完成（standalone → act1-ended / embedded → transition）', `done=${end.outroDone} ended=${end.ended}`);
  check(errors.length === 0, '无 pageerror / console error', errors.slice(0, 3).join(' | '));
  report.errors = errors;
  report.gpu = base.gpu;
  report.frames = end.frames;
} catch (e) {
  report.fatal = String(e && e.stack || e).slice(0, 1200);
  console.error('FATAL', report.fatal);
  try { await page.screenshot({ path: path.join(EVID, '_fatal.png') }); } catch (e2) { /* noop */ }
} finally {
  fs.writeFileSync(path.join(EVID, 'report.json'), JSON.stringify(report, null, 2));
  const failed = report.checks.filter((c) => !c.ok);
  console.log(`\n[actors-trip] checks ${report.checks.length - failed.length}/${report.checks.length} passed | pageErrors=${errors.length} | fatal=${!!report.fatal}`);
  for (const f of failed) console.log('  FAIL:', f.name, f.detail || '');
  for (const e of errors.slice(0, 4)) console.log('  ERR:', e);
  await browser.close();
  process.exit(failed.length || report.fatal ? 1 : 0);
}
