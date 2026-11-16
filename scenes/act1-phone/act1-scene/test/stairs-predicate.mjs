// stairs-predicate 门禁（Lead 2026-11-14）：
// isOnStairs 必须用"楼梯井空间 bbox"判定，而不是 chunk 类型（整格 24m）。
// 1) 所有 chunk 走廊中心（z=12）任意层 → false（覆盖"走廊走过某位置手机沉底"）
// 2) 真实楼梯井内（z≥13.9，x=井中心，各层）→ true
// 3) 梯段中段（feet 在两层之间）→ true
// 4) 过渡连续：楼梯列 x=井中心，z=13.7..19.9 不应出现 true/false 抖动；走廊 z=10.5..13.5 全 false
// 5) 楼梯列走廊（x=井中心, z=10.5..13.5）→ 全 false（用户 bug 的核心）
//
// 用法：node test/stairs-predicate.mjs [html]
import { chromium } from 'playwright-core';
import path from 'node:path';
const ROOT = path.dirname(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')));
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
const r = await page.evaluate(async () => {
  const T = window.__TEST;
  T.hideUI(); T.skipFade();
  T.narrative.started = true; T.narrative.state = 0; T.narrative._cutReady = () => false;
  const W = T.world;
  const CH = 24, FH = 4.2;
  const fails = [];
  const isStairCol = (cx) => ((cx % 6) + 6) % 6 === 1;
  // 1) 走廊中心：全部 chunk × 层
  let corridorTrue = [];
  for (let f = 0; f <= 4; f++) {
    for (let cx = -8; cx <= 8; cx++) {
      const x = (cx + 0.5) * CH;
      for (const z of [12.0, 11.2, 12.8]) {
        if (W.isOnStairs(x, z, f * FH)) corridorTrue.push({ cx, f, z });
      }
    }
  }
  // 1b) 反向密集覆盖：走廊上沿 x 每 1m（不只中心）× 多个 z × 每层，必须全 false
  let denseSamples = 0, denseHits = 0;
  const denseBad = [];
  for (let f = 0; f <= 4; f++) {
    for (let cx = -8; cx <= 8; cx++) {
      for (let x = cx * CH + 0.5; x < (cx + 1) * CH; x += 1) {
        for (const z of [10.5, 11.5, 12.0, 13.0, 13.4, 13.54]) {
          denseSamples++;
          if (W.isOnStairs(x, z, f * FH)) {
            denseHits++;
            if (denseBad.length < 10) denseBad.push({ cx, f, x: +x.toFixed(2), z });
          }
        }
      }
    }
  }
  // 2) 楼梯井内：真实楼梯列（预载 chunk 后查询）
  const stairTrue = [];
  for (const cx of [-11, 1, 7]) {
    const x = (cx + 0.5) * CH;
    for (const f of [3, 2, 1, 0]) {
      // 让 chunk 加载：传送到井边
      T.setPose(x, f * FH, 14.0, Math.PI, 0.1);
      await T.waitFrames(8);
      for (const [z, feet] of [[14.0, f * FH], [16.5, f * FH + 1.0], [19.0, f * FH + 2.1]]) {
        const ok = W.isOnStairs(x, z, feet);
        if (!ok) fails.push({ why: 'stair-well false', cx, f, z, feet });
        else stairTrue.push({ cx, f, z });
      }
    }
  }
  // 3) 连续性：楼梯列走廊（z 10.5..13.5）全 false；楼梯井（13.7..19.9）全 true
  const continuity = [];
  for (const cx of [1, 7]) {
    const x = (cx + 0.5) * CH;
    const f = 3;
    T.setPose(x, f * FH, 14.0, Math.PI, 0.1);
    await T.waitFrames(10);
    let corridorHits = 0, corridorSamples = 0, wellMiss = 0, wellSamples = 0;
    for (let z = 10.5; z <= 13.5; z += 0.2) { corridorSamples++; if (W.isOnStairs(x, z, f * FH)) corridorHits++; }
    for (let z = 13.8; z <= 19.9; z += 0.2) { wellSamples++; if (!W.isOnStairs(x, z, f * FH + 0.9)) wellMiss++; }
    continuity.push({ cx, corridorHits, corridorSamples, wellMiss, wellSamples });
    if (corridorHits) fails.push({ why: '走廊仍判在楼梯上', cx, corridorHits });
    if (wellMiss) fails.push({ why: '楼梯井出现断点', cx, wellMiss });
    // 边界：z=13.54（走廊内）必须 false，z=13.62（井内）必须 true
    if (W.isOnStairs(x, 13.54, f * FH)) fails.push({ why: '边界 z=13.54 误判为楼梯', cx });
    if (!W.isOnStairs(x, 13.62, f * FH)) fails.push({ why: '边界 z=13.62 未判为楼梯', cx });
  }
  return { corridorTrue, denseSamples, denseHits, denseBad, stairTrueCount: stairTrue.length, continuity, fails };
});
console.log('CORRIDOR_TRUE', JSON.stringify(r.corridorTrue.slice(0, 10)), 'count', r.corridorTrue.length);
console.log('DENSE_CORRIDOR', JSON.stringify({ samples: r.denseSamples, hits: r.denseHits, bad: r.denseBad }));
console.log('STAIR_TRUE', r.stairTrueCount);
console.log('CONTINUITY', JSON.stringify(r.continuity));
console.log('PAGEERRORS:', errs.slice(0, 3).join(' | ') || 'none');
const pass = r.corridorTrue.length === 0 && r.denseHits === 0 && r.fails.length === 0 && r.stairTrueCount > 0;
if (r.fails.length) console.log('FAILS', JSON.stringify(r.fails.slice(0, 10)));
console.log(pass ? 'RESULT: PASS' : 'RESULT: FAIL');
process.exit(pass ? 0 : 1);
