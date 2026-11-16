// 剧情节奏验收（用户 2026-11-13：时间是唯一控制器）
//   1) 站着不动 120 秒：三段过场分别在 10/45/85 秒出现（与位置无关）
//   2) 电量到 1% 后：站着不摔；走进**任意一段楼梯**就摔（连续试 3 段不同的楼梯）
//
// 运行：pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act1-phone `
//        -Command "node test/verify-narrative-timing.mjs"
// 预览构建：ACT1_ENTRY=index.preview.html
import { launchTestBrowser } from './_browser.mjs';

const ROOT = 'E:/Integration/scenes/act1-phone/act1-scene';
const ENTRY = process.env.ACT1_ENTRY || 'index.html';
const browser = await launchTestBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 160)); });
const report = {};

await page.goto('file:///' + ROOT + '/' + ENTRY + '?dpr=1', { waitUntil: 'load', timeout: 180000 });
await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 180000 });
await page.waitForFunction(() => (window.__TEST?.frames || 0) > 20, { timeout: 180000 });
await page.evaluate(async () => {
  const T = window.__TEST;
  T.hideUI(); T.skipFade(); T.input.keysEnabled = true; T.input.locked = true;
  T.narrative.started = true; T.story.setTime(0);
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, 0, 0.01);
  await T.waitFrames(10);
  window.__pos0 = { x: T.player.pos.x, z: T.player.pos.z };
});

// ---------------- 1. 站着不动：10/45/85 三段过场 ----------------
report.standing = await page.evaluate(async () => {
  const T = window.__TEST, s = T.story, n = T.narrative;
  const o = { cuts: [] };
  const waitCutDone = async () => {
    const t0 = performance.now();
    while (performance.now() - t0 < 3000 && n.state === 1) await T.waitFrames(1);
  };
  n.state = 0; n.beat = 0; n.started = false; n._tripLatched = false;
  s.setTime(0); await T.waitFrames(4);
  o.state0 = n.state;
  s.setTime(10.2); await T.waitFrames(6);
  o.cuts.push({ at: 10, state: n.state, beat: n.beat });
  await waitCutDone();
  s.setTime(45.2); await T.waitFrames(6);
  o.cuts.push({ at: 45, state: n.state, beat: n.beat });
  await waitCutDone();
  s.setTime(85.2); await T.waitFrames(6);
  o.cuts.push({ at: 85, state: n.state, beat: n.beat });
  await waitCutDone();
  o.stateAfterAll = n.state; o.beatAfterAll = n.beat;
  // 全程玩家没动
  const p0 = window.__pos0;
  o.playerDelta = +Math.hypot(T.player.pos.x - p0.x, T.player.pos.z - p0.z).toFixed(2);
  // 1%：站着（平地）不摔
  s.setTime(120); await T.waitFrames(120);
  o.at1State = n.state; o.at1Trip = n.state === 3; o.battery = +s.battery.toFixed(1);
  return o;
});

// ---------------- 2. 1% 后：任意楼梯触发摔倒（连续 3 段） ----------------
report.trips = [];
for (let i = 0; i < 3; i++) {
  const r = await page.evaluate(async (idx) => {
    const T = window.__TEST, s = T.story, n = T.narrative;
    // 挑第 idx 个不同的 stair chunk
    const recs = [];
    for (const r of T.world.chunks.values()) if (r.type === 'stair' || r.type === 'roof_stair') recs.push(r);
    const uniq = [];
    const seen = new Set();
    for (const r of recs) { const k = r.cx + ':' + r.f; if (!seen.has(k)) { seen.add(k); uniq.push(r); } }
    // 三段覆盖**不同楼梯列 + 不同楼层**：colA[0] / colB[0] / colA[1]
    uniq.sort((a, b) => (a.cx - b.cx) || (a.f - b.f));
    const cols = [...new Set(uniq.map((r) => r.cx))].sort((a, b) => a - b);
    const colA = uniq.filter((r) => r.cx === cols[0]);
    const colB = uniq.filter((r) => r.cx === (cols[1] !== undefined ? cols[1] : cols[0]));
    const picks = [colA[0], colB[0], (colA[1] || colB[1])];
    const rec = picks[idx];
    if (!rec) return { error: 'not enough stair chunks', n: uniq.length };
    // 重置剧情/输入状态（模拟"下一次尝试"）
    n.state = 0; n.beat = 0; n.started = true; n._tripLatched = false;
    n._outroStarted = false; n.tripReason = null;
    T.input.keysEnabled = true; T.input.enabled = true;
    T.player.fallOffset = 0; T.player.lookOverride = null;
    document.body.classList.remove('act1-ended');
    s.setTime(120); // 电量 1%
    // 站到**真实楼梯井 bbox 中心**（isOnStairs 现在是空间判据，走廊中心不再算楼梯）
    const H = 4.2;
    const b = rec.stairBox;
    const midFeet = b ? (b.minY + b.maxY) / 2 : rec.f * H + 2.0;
    const x = b ? (b.minX + b.maxX) / 2 : (rec.cx + 0.5) * 24;
    const z = b ? (b.minZ + b.maxZ) / 2 : (rec.wz ?? 12);
    const orig = T.player.update.bind(T.player);
    T.player.update = function (dt, input) { orig(dt, input); this.feet = midFeet; this.pos.y = midFeet; };
    T.player.setPose(x, midFeet, z, 0, 0);
    let tripped = false, frames = 0;
    for (let k = 0; k < 60; k++) {
      await T.waitFrames(1); frames++;
      if (n.state === 3) { tripped = true; break; }
    }
    T.player.update = orig;
    const out = { cx: rec.cx, f: rec.f, x: +x.toFixed(1), z: +z.toFixed(1), midFeet: +midFeet.toFixed(1),
      tripped, frames, reason: n.tripReason, onStairs: T.world.isOnStairs(x, z, midFeet) };
    // 立刻清掉 TRIP（避免 0.9s 后黑场转场影响下一轮）
    n.state = 0; n._outroStarted = false;
    T.input.keysEnabled = true; T.input.enabled = true;
    return out;
  }, i);
  report.trips.push(r);
}

report.errors = errs.slice(0, 6);
console.log(JSON.stringify(report, null, 1));
const st = report.standing;
const pass = !report.errors.length
  && st.state0 === 0
  && st.cuts.length === 3
  && st.cuts.every((c) => c.state === 1)
  && st.cuts[0].beat === 0 && st.cuts[1].beat === 1 && st.cuts[2].beat === 2
  && st.playerDelta < 1
  && st.at1Trip === false
  && report.trips.length === 3
  && report.trips.every((t) => t.tripped === true);
console.log(pass ? 'PASS narrative-timing' : 'FAIL narrative-timing');
await browser.close();
process.exit(pass ? 0 : 1);
