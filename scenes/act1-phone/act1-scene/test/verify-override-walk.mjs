// 复现实验：沿走廊中线从 x=-8 走到 x=+8（真实 W 键），检查 lookOverride 每一步
// 判据：整段走完，除主动过场/摔倒外，lookOverride === null 的帧占比 100%。
// 一旦发现泄漏，打印 __OVR 里的 tag + 位置（哪个逻辑设的）。
//
// 运行：pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act1-phone `
//        -Command "node test/verify-override-walk.mjs"
import { launchTestBrowser } from './_browser.mjs';
import fs from 'node:fs';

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
await page.waitForFunction(() => (window.__TEST?.frames || 0) > 20, { timeout: 180000, polling: 500 });

async function runWalk(startX, yaw, label, pitchDeg = -5, zPos = 12, feetOverride = null) {
  return page.evaluate(async ({ startX, yaw, label, pitchDeg, zPos, feetOverride }) => {
    const T = window.__TEST;
    T.hideUI(); T.skipFade(); T.input.keysEnabled = true; T.input.locked = true;
    T.narrative.started = true; T.story.setTime(0);
    const n = T.narrative;
    // 重放状态（避免前面测试推进过 beat）
    n.state = 0; n.beat = 0; n.started = false; n._tripLatched = false; n._outroStarted = false;
    T.player.fallOffset = 0; T.player.lookOverride = null;
    window.__OVR = [];
    window.__IX_LEAK = 0;

    const floorY = feetOverride !== null ? feetOverride : Math.round(T.player.feet / 4.2) * 4.2;
    const z = zPos;
    const orig = T.player.update.bind(T.player);
    T.player.update = function (dt, input) {
      orig(dt, input);
      this.pos.x = this.pos.x; this.pos.z = z; this.feet = floorY; this.pos.y = floorY;
    };
    T.player.setPose(startX, floorY, z, yaw, pitchDeg * Math.PI / 180);
    T.input.keys.clear();
    T.input.keys.add('KeyW');

    const samples = [];
    const leaks = [];
    let lastSample = -1e9;
    const t0 = performance.now();
    while (performance.now() - t0 < 9000) {
      await T.waitFrames(1);
      const now = performance.now();
      if (now - lastSample >= 500) {
        lastSample = now;
        const ovr = T.player.lookOverride;
        const allowed = n.state === 1 || n.state === 3; // 过场/摔倒态允许
        const rec = {
          t: Math.round(now - t0),
          x: +T.player.pos.x.toFixed(2), z: +T.player.pos.z.toFixed(2), feet: +T.player.feet.toFixed(2),
          pitchDeg: +(T.player.pitch * 180 / Math.PI).toFixed(1),
          targetPitchDeg: +(T.player.targetPitch * 180 / Math.PI).toFixed(1),
          lookOverride: ovr ? 'SET' : null,
          pitchLimit: T.player.pitchLimit || null,
          state: n.state,
          tripState: (window.__ACTORS && window.__ACTORS.trip && window.__ACTORS.trip.state) || null,
          phoneIn: +window.__PHONE_IX.phoneIn.toFixed(2),
          stairsMix: +window.__PHONE_IX.stairsMix.toFixed(2),
          camShareY: +window.__PHONE_IX.camShareY.toFixed(2),
          onStairs: T.world.isOnStairs(T.player.pos.x, T.player.pos.z, T.player.feet),
        };
        samples.push(rec);
        if (!allowed && ovr) {
          const lastSet = (window.__OVR || []).filter((o) => o.set).pop();
          leaks.push({ ...rec, lastTag: lastSet ? lastSet.tag : null, lastSetAt: lastSet || null });
        }
      }
    }
    T.input.keys.clear();
    T.player.update = orig;
    const x0 = startX, x1 = T.player.pos.x;
    return { label, startX, yaw, endX: +x1.toFixed(2), moved: +(x1 - x0).toFixed(2),
      samples, leaks, ovr: window.__OVR || [], leakCount: window.__IX_LEAK || 0,
      finalLookOverride: T.player.lookOverride };
  }, { startX, yaw, label, pitchDeg, zPos, feetOverride });
}

// 走廊中线：前进方向 = (-sin yaw, -cos yaw)；yaw=-π/2 → +x
report.walkA = await runWalk(-8, -Math.PI / 2, 'x:-8→+8 yaw=-90°');
report.walkB = await runWalk(8, Math.PI / 2, 'x:+8→-8 yaw=+90°');
report.walkC = await runWalk(-8, -Math.PI / 2 + 0.25, 'x:-8→+8 偏 14°');

// 穿过"楼梯列"的走廊段（低头 -45°）：isOnStairs 应恒 false、phoneIn 恒 >0.95、camShareY ≤0.05
report.stairCol = await page.evaluate(async () => {
  const T = window.__TEST;
  const recs = [];
  for (const r of T.world.chunks.values()) if (r.type === 'stair' || r.type === 'roof_stair') recs.push(r);
  const rec = recs[0];
  return rec ? { x: (rec.cx + 0.5) * 24, z: 12, feet: rec.f * 4.2 } : null;
});
if (report.stairCol) {
  const half = 24;
  report.crossWalk = await runWalk(report.stairCol.x - half, -Math.PI / 2, 'cross stair column', -45, 12, report.stairCol.feet);
}

report.errors = errs.slice(0, 6);
const allLeaks = [...report.walkA.leaks, ...report.walkB.leaks, ...report.walkC.leaks];
const ovrSets = [...report.walkA.ovr, ...report.walkB.ovr, ...report.walkC.ovr];
report.summary = {
  walks: [report.walkA, report.walkB, report.walkC].map((w) => ({ label: w.label, moved: w.moved, samples: w.samples.length,
    leakFrames: w.leaks.length, finalLookOverride: w.finalLookOverride, leakCount: w.leakCount })),
  ovrSets: ovrSets.filter((o) => o.set),
  totalLeaks: allLeaks.length,
};
console.log(JSON.stringify({ summary: report.summary, samplesA: report.walkA.samples, leaks: allLeaks, errors: report.errors }, null, 1));

const cw = report.crossWalk;
const crossOK = !!cw && cw.samples.length > 4
  && cw.samples.every((s) => s.onStairs === false && s.phoneIn > 0.95 && s.camShareY <= 0.05 && !s.lookOverride)
  && cw.leakCount === 0;
const pass = !report.errors.length && allLeaks.length === 0
  && report.walkA.moved > 12 && report.walkB.moved < -12
  && report.walkA.leakCount === 0 && report.walkB.leakCount === 0 && report.walkC.leakCount === 0
  && crossOK;
console.log('CROSS_WALK', JSON.stringify(report.crossWalk ? report.crossWalk.samples : null));
console.log('CRITERIA cross) 楼梯列走廊段 isOnStairs=false / phoneIn>0.95 / camShareY<=0.05 / lookOverride=null : ' + (crossOK ? 'PASS' : 'FAIL'));
console.log(pass ? 'PASS override-walk' : 'FAIL override-walk');
await browser.close();
process.exit(pass ? 0 : 1);
