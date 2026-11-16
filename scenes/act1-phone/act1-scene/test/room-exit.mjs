// 教室→走廊出口门禁（Lead 2026-11-13）：
// 从教室里 5 个不同位置（角落/桌后/过道/门口/后排）出发，只用 walkPath 引导 + 真实 W 输入，
// 必须全部能走到走廊中心 z≈12（不传送、不瞬移）。
// 这条保证"出生在教室/被瞬移进教室"都不会卡死。
//
// 用法：node test/room-exit.mjs [html]
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const HTML = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'index.html');
const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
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

const starts = [
  { name: '教室后排西侧', x: 2.5, z: 21.0 },
  { name: '课桌间过道', x: 12.9, z: 20.8 },
  { name: '门口内侧', x: 16.0, z: 17.05 },
  { name: '教室东侧桌后', x: 21.5, z: 20.2 },
  { name: '教室前部', x: 8.0, z: 15.2 },
];
const out = await page.evaluate(async (starts) => {
  const T = window.__TEST;
  T.hideUI(); T.skipFade(); T.setSun(0.30);
  T.narrative.started = true; T.narrative.state = 0;
  T.narrative._cutReady = () => false;
  T.input.keysEnabled = true; T.input.enabled = true;
  const res = [];
  for (const s of starts) {
    T.setPose(s.x, 4 * 4.2, s.z, 0, 0);          // 4 层教室
    await T.waitFrames(60);
    let frames = 0, reached = false, minZ = 99;
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
    for (; frames < 900; frames++) {
      const p = T.player;
      // 转向：walkPath 前方 4m（与 shell bot 相同）
      const wp = T.beacon.walkPath || [];
      if (wp.length > 1) {
        let acc = 0, ahead = wp[wp.length - 1];
        for (let i = 1; i < wp.length; i++) {
          acc += Math.hypot(wp[i].x - wp[i - 1].x, wp[i].z - wp[i - 1].z);
          if (acc >= 4) { ahead = wp[i]; break; }
        }
        const dx = ahead.x - p.pos.x, dz = ahead.z - p.pos.z;
        if (Math.abs(dx) + Math.abs(dz) > 0.05) p.yaw = Math.atan2(-dx, -dz);
      }
      await new Promise((r) => requestAnimationFrame(r));
      if (T.player.pos.z < minZ) minZ = T.player.pos.z;
      if (T.player.pos.z <= 12.9 && T.player.pos.z > 10.6) { reached = true; break; } // 已到走廊中心线
    }
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
    res.push({ ...s, reached, frames, minZ: +minZ.toFixed(2), end: { x: +T.player.pos.x.toFixed(1), z: +T.player.pos.z.toFixed(1) } });
    await T.waitFrames(30);
  }
  return res;
}, starts);

const fails = out.filter((r) => !r.reached);
for (const r of out) console.log(`${r.reached ? 'PASS' : 'FAIL'}  ${r.name}  (${r.x},${r.z}) → end(${r.end.x},${r.end.z}) minZ=${r.minZ} frames=${r.frames}`);
console.log('PAGEERRORS:', errs.length ? errs.slice(0, 2).join(' | ') : 'none');
await browser.close();
if (fails.length || errs.length) { console.log(`RESULT: FAIL (${fails.length})`); process.exit(1); }
console.log('RESULT: PASS');
