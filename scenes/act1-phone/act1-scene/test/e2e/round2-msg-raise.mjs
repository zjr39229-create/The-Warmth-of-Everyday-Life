// e2e-round2-msg-raise：必修 4 —— 新消息到达后 1s 内手机深度抬起（phoneIn≥0.85）
//
// 用户问题：消息来了手机只抬一点点（旧版视线拉力目标 pitch=-30°，对称曲线下 phoneIn≈0.69），
// 楼梯上 -30° 甚至根本没开窗（楼梯窗口 -48/-78），看不到新消息。
// 新要求：消息拉力目标必须随 stairsMix 映射到"raise≥0.9 的 pitch"，并保证 1s 内实际完成抬手。
//
// 判据：
//   A. 平地：手机放下（pitch≈0，phoneIn<0.3）→ push 一条 task 消息 → 1s 内 phoneIn 峰值 ≥0.85；
//   B. 楼梯：站上楼梯（stairsMix→1）、pitch=-20° → push 消息 → 1s 内 phoneIn ≥0.85
//      （旧版楼梯窗口在 -48° 以下，-20° 时 phoneIn=0 → 必然红）。
//
// 旧版（BB157F34）预期红：A 峰值≈0.69、B=0。
import { withRound2, bootStandalone, readPhone, setPitch, setPose, sleep, seek, pauseDirector, waitGazeIdle } from './_round2.mjs';
import { fileUrl } from './_e2e.mjs';

async function samplePhoneIn(page, ms = 1100, step = 60) {
  const t0 = Date.now();
  const samples = [];
  while (Date.now() - t0 < ms) {
    const st = await readPhone(page);
    samples.push({ at: Date.now() - t0, phoneIn: st.phoneIn, pitch: st.pitch });
    await sleep(step);
  }
  return samples;
}

function summarize(samples, target = 0.85) {
  const max = samples.reduce((a, s) => (s.phoneIn != null && s.phoneIn > a ? s.phoneIn : a), -1);
  const hit = samples.find((s) => s.phoneIn != null && s.phoneIn >= target);
  return { max: +max.toFixed(3), reachedAtMs: hit ? hit.at : null, n: samples.length };
}

await withRound2('e2e-round2-msg-raise', async (ctx) => {
  const { check, numbers, notes } = ctx;
  const { page } = await ctx.newPage();
  await bootStandalone(page);
  await sleep(400);

  // phone-control 口径：scenario 在 t=3s 会自动推第一条 task 消息（Bug4 拉力会把手机抬起 → 污染基线）。
  // 先暂停 director 时间轴，并等视线拉力结束，再放平手机采基线。
  const paused = await pauseDirector(page, true);
  numbers.directorPaused = paused;
  if (paused) { await seek(page, 0.8).catch(() => {}); } // 回到 t=3s 自动 task 消息之前
  await waitGazeIdle(page, 2500);

  const pushMsg = async () => {
    await page.evaluate(() => {
      const T = window.__TEST;
      if (T.messages && typeof T.messages.push === 'function') {
        T.messages.push('f1', { from: '林小雨', kind: 'task', text: '我到教学楼了，你在几楼？' });
      }
    });
  };

  // ---------------- A. 平地 ----------------
  // 采基线：持续压 pitch=-0.02（每 150ms 重压，抵消视角缓动/残留拉力），直到 phoneIn<0.3 且 pitch 稳定
  let before = await readPhone(page);
  {
    const t0 = Date.now();
    while (Date.now() - t0 < 5000) {
      await setPitch(page, -0.02);
      await sleep(150);
      before = await readPhone(page);
      const p = await page.evaluate(() => window.__TEST.player.pitch);
      if (before.phoneIn != null && before.phoneIn < 0.35 && Math.abs(p + 0.02) < 0.06) break;
    }
  }
  // 兜底：若基线仍被上一轮拉力拖着（慢机/自动消息抢先），先抬过 closeEnd 强制关闭手机，再放平复采
  if (!(before.phoneIn != null && before.phoneIn < 0.35)) {
    await setPitch(page, 0.18);
    await sleep(1600);
    const t1 = Date.now();
    while (Date.now() - t1 < 4000) {
      await setPitch(page, -0.02);
      await sleep(150);
      before = await readPhone(page);
      const p = await page.evaluate(() => window.__TEST.player.pitch);
      if (before.phoneIn != null && before.phoneIn < 0.35 && Math.abs(p + 0.02) < 0.06) break;
    }
    numbers.flatBaselineFallback = true;
  }
  await sleep(250);
  before = await readPhone(page);
  numbers.flatBaselinePitch = await page.evaluate(() => window.__TEST.player.pitch);
  numbers.flatBefore = { phoneIn: before.phoneIn, pitch: before.pitch };
  check(before.phoneIn != null && before.phoneIn < 0.35, '前置：手机放下（pitch≈0 时 phoneIn<0.35；新曲线 -8° 起、-30° 满）', String(before.phoneIn));

  await pushMsg();
  const flatSamples = await samplePhoneIn(page, 1100, 60);
  const flat = summarize(flatSamples);
  numbers.flatRaise = flat;
  numbers.flatTrail = flatSamples.filter((s, i) => i % 3 === 0);
  check(flat.max >= 0.85, '平地：消息到达 1s 内 phoneIn 峰值 ≥0.85（深度抬起）', JSON.stringify(flat));
  check(flat.reachedAtMs != null && flat.reachedAtMs <= 1000, '平地：抬手在 1s 内完成', `reachedAt=${flat.reachedAtMs}ms`);
  // phone-control 口径：同时断言视线目标真的到了（flat 目标 = openFull-5° = -35°，允许 ±3° 容差）
  const flatLast = flatSamples[flatSamples.length - 1] || {};
  numbers.flatPitchTarget = { lastPitch: flatLast.pitch, targetDeg: -35 };
  check(flatLast.pitch != null && flatLast.pitch <= (-35 + 3) * Math.PI / 180,
    '平地：拉力后 pitch 到达目标（≤-32°，防"phoneIn 到了但视角没到"）', `${flatLast.pitch == null ? 'null' : (flatLast.pitch * 180 / Math.PI).toFixed(1)}°`);

  // ---------------- B. 楼梯 ----------------
  await sleep(1400); // 过拉力冷却
  await setPitch(page, -0.02);
  await sleep(400);
  const stair = await page.evaluate(() => {
    const T = window.__TEST, w = T.world, p = T.player;
    const dx = -Math.sin(p.yaw), dz = -Math.cos(p.yaw);
    const r = w.ensureStairAhead({ x: p.pos.x, z: p.pos.z, feet: p.feet, dirX: dx, dirZ: dz, maxCols: 3 });
    const q = r && r.targets && r.targets[0];
    if (!q) return null;
    T.setPose(q.x, q.f * 4.2 + 0.05, q.z + 2.0, 0, -0.349);
    // 深下到楼梯段（feet 低于本层地面），确保 isOnStairs / stairsMix→1（round1 经验：平面 +0.05 不算楼梯）
    T.setPose(q.x, q.f * 4.2 - 1.1, q.z + 2.0, 0, -0.349);
    return { ...q, floorH: 4.2, onStairs: (() => { try { return T.world.isOnStairs(T.player.pos.x, T.player.pos.z, T.player.feet); } catch (e) { return null; } })() };
  });
  numbers.stair = stair;
  // 等 stairsMix 收敛（阻尼 ~0.35s；最多 3s）
  const stairsT0 = Date.now();
  let onStairs = await readPhone(page);
  while (Date.now() - stairsT0 < 3000 && !(onStairs.stairsMix != null && onStairs.stairsMix > 0.9)) {
    await sleep(100);
    onStairs = await readPhone(page);
  }
  numbers.stairsState = { phoneIn: onStairs.phoneIn, stairsMix: onStairs.stairsMix, pitch: onStairs.pitch, waitedMs: Date.now() - stairsT0 };
  check(!!stair, '能定位并站上楼梯（ensureStairAhead）', JSON.stringify(stair || {}));
  check(onStairs.stairsMix != null && onStairs.stairsMix > 0.9, '楼梯上下文生效（stairsMix>0.9）', String(onStairs.stairsMix));

  await pushMsg();
  const stairSamples = await samplePhoneIn(page, 1100, 60);
  const stairRaise = summarize(stairSamples);
  numbers.stairRaise = stairRaise;
  numbers.stairTrail = stairSamples.filter((s, i) => i % 3 === 0);
  check(stairRaise.max >= 0.85, '楼梯上：消息到达 1s 内 phoneIn 峰值 ≥0.85（映射到 raise≥0.9 的 pitch）', JSON.stringify(stairRaise));

  await ctx.shot('round2-msg-raise-stairs');
  await ctx.shot('round2-msg-raise-flat');
  if (flat.max < 0.85) notes.push('旧版预期红：对称曲线 + 拉力目标 -30° → phoneIn 峰值≈0.69');
  if (stairRaise.max < 0.85) notes.push('旧版预期红：楼梯窗口 -48/-78，-20° 时 phoneIn=0');
});
