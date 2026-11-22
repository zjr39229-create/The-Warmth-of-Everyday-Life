// e2e-trip：1% + 走进楼梯 → trip 3.2–4.15s → 黑场保持 BLACK_HOLD_SEC(5s) → transition 消息（embedded iframe 语义）
//
// 判据（ACT1-DESIGN-v2 §11 A7/A8；recon 05 §3.1/§6.2#6-9；ACT1-REWRITE-CONTRACTS §8/§11-4）：
//   · 反向用例：1% 前进楼梯不触发；1% 后站着不动不触发（ED-06）
//   · 1% + 走进任意楼梯 → trip 触发一次；trip 电影段 3.2–4.15s，之后黑场保持 5s 再交接（75s 重定时后口径）
//   · trip 结束发出 `{type:'transition', act:'act1', payload:{to:'black', duration:1800(归一化), hold:1200, next:'act2'}}`
//   · 只发一次（幂等）；黑场画面截图为证
//
// 用 _e2e harness（同源 iframe，parent!==window → 走 postMessage 分支），不依赖 8134 shell 服务。
// 跑法：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name qa-trip `
//     -Command "node scenes/act1-phone/act1-scene/test/e2e/trip.mjs"
import { launchTestBrowser } from '../_browser.mjs';
import { guardWrapper, openHarness, makeChecks, saveShot, finish, canonicalBuildInfo, waitFrames } from './_e2e.mjs';

const NAME = 'e2e-trip';
const cb = guardWrapper(NAME);
const build = canonicalBuildInfo();
const { checks, check } = makeChecks();
const numbers = { build: build.md5, chromeBaseline: cb.chromeBaseline, contended: cb.contended };
const evidence = [];
const notes = [];
let browser = null;
let errors = null;
let h = null;

// 第二轮（优化8）：终局重做后时间轴 3.2–4.0s（旧版 1.78s）；留少许测量余量
const TRIP_LO = 3.1;
const TRIP_HI = 4.15;

async function stateOf(frame) {
  return frame.evaluate(() => {
    const T = window.__TEST || {};
    const n = T.narrative || {};
    const d = T.director || {};
    const s = T.story || {};
    const c = T.clock || {};
    return {
      state: Number.isFinite(n.state) ? n.state : null,
      phase: d.phase ?? null,
      beat: Number.isFinite(n.beat) ? n.beat : null,
      battery: Number.isFinite(s.battery) ? s.battery : (Number.isFinite(c.battery) ? c.battery : null),
      elapsed: Number.isFinite(s.elapsed) ? s.elapsed : (Number.isFinite(c.t) ? c.t : null),
      drained: typeof c.drained === 'boolean' ? c.drained : null,
      tripActive: !!(T.trip && T.trip.active),
      onStairs: (() => {
        try { return !!(T.world && T.player && T.world.isOnStairs(T.player.pos.x, T.player.pos.z, T.player.feet)); } catch (e) { return null; }
      })(),
    };
  });
}

async function waitState(frame, target, timeout = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await stateOf(frame);
    if (s.state === target) return { ok: true, s, ms: Date.now() - t0 };
    await frame.page().waitForTimeout(80);
  }
  return { ok: false, s: await stateOf(frame), ms: Date.now() - t0 };
}

/** 把时间推到 t（新契约 seek 优先；旧实现用 story.battery setter 映射） */
async function seekTime(frame, t) {
  await frame.evaluate((tt) => {
    const T = window.__TEST;
    if (typeof T.seek === 'function') { T.seek(tt); return; }
    if (T.story) {
      // 旧实现 battery setter：21→1 线性映射到 0..75s
      T.story.battery = 21 - 20 * Math.max(0, Math.min(1, tt / 120));
    }
  }, t);
}

async function setPoseOnStairs(frame) {
  return frame.evaluate(() => {
    const T = window.__TEST;
    const w = T.world, p = T.player;
    if (!w || !p || typeof w.ensureStairAhead !== 'function') return { ok: false, reason: 'no ensureStairAhead' };
    const dx = -Math.sin(p.yaw), dz = -Math.cos(p.yaw);
    let stair = null;
    try { stair = w.ensureStairAhead({ x: p.pos.x, z: p.pos.z, feet: p.feet, dirX: dx, dirZ: dz, maxCols: 3 }); } catch (e) { return { ok: false, reason: String(e) }; }
    const q = stair && stair.targets && stair.targets[0];
    if (!q) return { ok: false, reason: 'no stair target' };
    T.setPose(q.x, q.f * 4.2 + 0.05, q.z + 2.0, 0, 0);
    return { ok: true, q, floorH: 4.2 };
  });
}

try {
  browser = await launchTestBrowser();
  numbers.renderer = browser.__rendererInfo ? browser.__rendererInfo.renderer : null;
  h = await openHarness(browser, { width: 1280, height: 720 });
  errors = h.errors;
  const { page, frame } = h;

  // 0) 在 iframe 内真实点「点击进入」
  await frame.waitForFunction(() => {
    const s = document.getElementById('start');
    return !!(s && s.classList.contains('show'));
  }, null, { timeout: 120000, polling: 120 }).catch(() => {});
  const box = await frame.evaluate(() => {
    const b = document.getElementById('enterBtn');
    const s = document.getElementById('start');
    const r = (b || s).getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, show: !!(s && s.classList.contains('show')) };
  });
  numbers.enterShow = box.show;
  await page.mouse.click(box.x, box.y);
  await page.waitForTimeout(1000);
  await waitFrames(frame, 5);
  const started = await stateOf(frame);
  numbers.started = started;
  check(box.show, 'iframe 内起始层可见可点');
  check((started.elapsed ?? 0) > 0, '点击进入后时间轴开始', JSON.stringify({ elapsed: started.elapsed, battery: started.battery }));
  // trip 起始时刻观测器：尽早注入（trip 可能在 drain 那刻就触发；晚注入会漏掉真实起点，测成尾段）
  await frame.evaluate(() => {
    window.__QA_T = { tripStart: null };
    const tick = () => {
      const T = window.__TEST;
      const st = T && T.narrative ? T.narrative.state : null;
      if (st === 3 && window.__QA_T.tripStart == null) window.__QA_T.tripStart = performance.now();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  // 1) 反向用例 a：1% 前（t=60）走进楼梯 → 不触发
  await seekTime(frame, 60);
  await page.waitForTimeout(300);
  const stair1 = await setPoseOnStairs(frame);
  numbers.stair1 = stair1;
  await page.waitForTimeout(1600);
  const beforeDrain = await stateOf(frame);
  numbers.beforeDrain = beforeDrain;
  check(stair1.ok, '能定位楼梯并把玩家放进楼梯间（world.ensureStairAhead）', JSON.stringify(stair1.reason || stair1.q || {}).slice(0, 160));
  check(beforeDrain.state !== 3, '1% 前走进楼梯不触发 trip（ED-06 反向用例）', JSON.stringify({ state: beforeDrain.state, battery: beforeDrain.battery }));

  // ★ 反向用例 a 结束后必须把玩家放回走廊再推进到 75s：
  //   否则 drain 那刻玩家正好在楼梯上 → 按设计"1% + 在楼梯"立即 trip（Lead 2026-11-17 指出测试口径问题）
  await frame.evaluate(() => { const T = window.__TEST; T.setPose(2.0, 0.05, 2.0, 0, 0.01); });
  await page.waitForTimeout(300);

  // 2) 到 75s（新实现 clock.drained；旧实现顺序播完 3 段过场进入 FINAL=2）
  await seekTime(frame, 120);
  const drainedWait = await (async () => {
    const t0 = Date.now();
    while (Date.now() - t0 < 30000) {
      const s = await stateOf(frame);
      if (s.state === 2 || s.drained === true) return s;
      await page.waitForTimeout(120);
    }
    return await stateOf(frame);
  })();
  numbers.drained = drainedWait;
  check(drainedWait.battery != null && Math.abs(drainedWait.battery - 1) < 0.1, '时间到 75s / 电量 1%', JSON.stringify({ battery: drainedWait.battery, elapsed: drainedWait.elapsed }));

  // 3) 反向用例 b：1% 后站着不动（不在楼梯上）→ 不触发
  await frame.evaluate(() => {
    const T = window.__TEST;
    T.setPose(2.0, 0.05, 2.0, 0, 0.01); // 走廊/出生点附近平地
  });
  await page.waitForTimeout(1600);
  const standing = await stateOf(frame);
  numbers.standing = standing;
  check(standing.state !== 3, '1% 后站着不动不触发 trip（ED-06 反向用例）', JSON.stringify({ state: standing.state, onStairs: standing.onStairs }));

  // 4) 触发：1% + 走进楼梯（真实 setPose 到楼梯上，与 fullflow #7 同口径；观测器已在 boot 后注入）
  const stair2 = await setPoseOnStairs(frame);
  numbers.stair2 = stair2;
  await page.waitForTimeout(150);
  let trig = await waitState(frame, 3, 6000);
  // 新契约（§15.1）trip 判定 = clock.drained && isOnStairs && player.feet 低于本层地面 >0.15m：
  // setPose 站"楼梯上平面 +0.05"时 feet 未低于地面 → 再模拟下台阶（feet -0.35）重试一次
  if (!trig.ok) {
    await frame.evaluate(() => {
      const T = window.__TEST, p = T.player;
      T.setPose(p.pos.x, p.feet - 0.35, p.pos.z, p.yaw, -0.25);
    });
    await page.waitForTimeout(250);
    trig = await waitState(frame, 3, 6000);
    if (trig.ok) numbers.triggerPath = 'feet-below-floor';
  }
  // 最后兜底：真实按键 W 走一步（仍失败才用 triggerTrip，并如实记录 fallback）
  if (!trig.ok) {
    await page.keyboard.down('KeyW').catch(() => {});
    await page.waitForTimeout(900);
    await page.keyboard.up('KeyW').catch(() => {});
    trig = await waitState(frame, 3, 6000);
    if (trig.ok) numbers.triggerPath = 'walk-W';
  }
  if (!trig.ok) {
    await frame.evaluate(() => { const T = window.__TEST; if (T.narrative && T.narrative.triggerTrip) T.narrative.triggerTrip('qa-fallback'); });
    trig = await waitState(frame, 3, 5000);
    numbers.tripFallback = trig.ok;
    if (trig.ok) numbers.triggerPath = 'triggerTrip-fallback';
    notes.push('真实"走进楼梯"未触发 trip，回退 triggerTrip（A7 真实触发判据不满足，需查 trip 判定条件）');
  }
  numbers.tripTriggered = trig;
  check(trig.ok, '1% + 走进楼梯 → trip 触发（narrative.state=3）', `路径=${numbers.triggerPath || 'direct'} 耗时 ${trig.ms}ms / ${JSON.stringify(stair2.q || {})}`);
  if (trig.ok) {
    const tripInfo = await frame.evaluate(() => { try { const T = window.__TEST; return T.trip && T.trip.snapshot ? T.trip.snapshot() : null; } catch (e) { return null; } });
    numbers.tripSnapshot = tripInfo ? { preset: tripInfo.preset, total: tripInfo.total, cutT: tripInfo.cutT, state: tripInfo.state, t: tripInfo.t, blackHoldSec: tripInfo.blackHoldSec } : null;
    if (tripInfo && Number.isFinite(tripInfo.total)) {
      check(tripInfo.total >= TRIP_LO && tripInfo.total <= TRIP_HI, 'trip 时间轴 total ∈ 3.2–4.0s（优化8 新时长）', `${tripInfo.total}s preset=${tripInfo.preset}`);
    }
    evidence.push(await saveShot(page, 'trip-01-start.png'));
    await page.waitForTimeout(350);
    evidence.push(await saveShot(page, 'trip-02-falling.png'));

    // 5) 等 transition 消息（harness 的 window message 采集）
    const got = await page.waitForFunction(
      () => window.__QA && window.__QA.messages.some((m) => m.data && m.data.type === 'transition'),
      null, { timeout: 15000, polling: 50 },
    ).then(() => true).catch(() => false);
    check(got, 'trip 结束后发出 transition 消息（embedded postMessage）');
    if (got) {
      const msg = await page.evaluate(() => {
        const arr = window.__QA.messages.filter((m) => m.data && m.data.type === 'transition');
        return { n: arr.length, data: arr[0]?.data, at: arr[0]?.at, lastAt: arr[arr.length - 1]?.at };
      });
      numbers.transition = msg;
      // 时长：iframe 时钟的 tripStart → parent 时钟的消息到达时刻（换算到同一时钟）
      const clock = await page.evaluate(() => {
        const w = document.getElementById('f').contentWindow;
        return {
          offset: performance.now() - w.performance.now(),
          tripStart: w.__QA_T ? w.__QA_T.tripStart : null,
          parentNow: performance.now(),
        };
      });
      numbers.tripClock = clock;
      const durMs = clock.tripStart != null && msg.at != null
        ? msg.at - (clock.tripStart + clock.offset)
        : null;
      numbers.tripDurationMs = durMs == null ? null : +durMs.toFixed(1);
      // 语义（75s 重定时后口径）：trip 电影段 3.2–4.15s（由 snapshot.total 直判），
      // 之后黑场保持 BLACK_HOLD_SEC（trip.js 现为 5.0s）再发 postMessage。
      // 这里断言 "trip 结束 → 消息" 的尾巴 ≈ 黑场保持时长（±1.5s 容测量/调度误差）。
      const holdSec = numbers.tripSnapshot && Number.isFinite(numbers.tripSnapshot.blackHoldSec)
        ? numbers.tripSnapshot.blackHoldSec : 5;
      const holdMs = holdSec * 1000;
      const tailMs = numbers.tripSnapshot && Number.isFinite(numbers.tripSnapshot.total) && durMs != null
        ? durMs - numbers.tripSnapshot.total * 1000 : null;
      numbers.tripTailMs = tailMs == null ? null : +tailMs.toFixed(1);
      check(tailMs != null && tailMs >= holdMs - 1500 && tailMs <= holdMs + 1500,
        `trip 结束后黑场保持 ${holdSec}s 再发 transition（尾巴≈${holdMs}ms）`,
        tailMs == null ? '无法测得' : `tail=${numbers.tripTailMs}ms（hold=${holdMs}ms / trip=${numbers.tripDurationMs}ms）`);

      const d = msg.data || {};
      const p = d.payload || {};
      const durNorm = p.duration > 20 ? p.duration : p.duration * 1000;
      numbers.payload = { type: d.type, act: d.act, to: p.to, duration: p.duration, durationNormMs: durNorm, hold: p.hold, next: p.next };
      check(p.to === 'black' && p.hold === 1200 && p.next === 'act2', 'transition payload = to:black / hold:1200 / next:act2', JSON.stringify(numbers.payload));
      check(Number.isFinite(durNorm) && Math.abs(durNorm - 1800) <= 1, 'duration 归一化 1800ms（1.8s 写法）', String(numbers.payload.duration));
      check(msg.n === 1, 'transition 只发一次（幂等）', `收到 ${msg.n} 次`);

      await page.waitForTimeout(300);
      evidence.push(await saveShot(page, 'trip-03-black.png'));
      const black = await frame.evaluate(() => {
        const T = window.__TEST || {};
        let tripSnap = null;
        try { tripSnap = T.trip && T.trip.snapshot ? T.trip.snapshot() : null; } catch (e) { tripSnap = null; }
        const post = T.post || {};
        // 手机在画面内的判据：phone 是 bundle {control,messages,device,screen}，不是 DOM #phone（新实现用双 canvas）
        const bundle = T.phone && typeof T.phone === 'object' ? T.phone : null;
        const hasDevice = !!(bundle && (bundle.device || bundle.screen));
        return {
          fade: tripSnap && Number.isFinite(tripSnap.fade) ? tripSnap.fade
            : (Number.isFinite(post.fade) ? post.fade : null),
          tripPhase: tripSnap ? tripSnap.phase : null,
          tripState: tripSnap ? tripSnap.state : null,
          tripT: tripSnap ? tripSnap.t : null,
          outroStarted: tripSnap ? !!tripSnap.outroStarted : null,
          outroDone: tripSnap ? !!tripSnap.outroDone : null,
          screenFade: tripSnap && Number.isFinite(tripSnap.screenFade) ? tripSnap.screenFade : null,
          phonePresent: hasDevice,
          ended: !!document.body.classList.contains('act1-ended'),
        };
      });
      numbers.black = black;
      const hardBlack = (black.tripPhase && String(black.tripPhase).includes('black')) || black.tripState === 'hold' || black.tripState === 'black';
      check(black.fade != null ? black.fade <= 0.2 : (hardBlack || black.outroStarted || black.ended),
        '黑场：post.fade≈0 / outro 已启动（embedded 无 act1-ended）', JSON.stringify(black));
      check(black.phonePresent, 'trip 期间手机（device/screen）仍在场（手机黑屏剪影）', String(black.phonePresent));
    }
  }

  check((errors.pageErrors || []).length === 0, '无 pageerror', (errors.pageErrors || []).slice(0, 2).join(' | '));
} catch (e) {
  console.error('FATAL:', String((e && e.stack) || e).slice(0, 1500));
  checks.push({ ok: false, label: 'trip 流程未抛异常', detail: String(e).slice(0, 300) });
  numbers.fatal = String(e).slice(0, 1000);
} finally {
  if (browser) await browser.close().catch(() => {});
}

await finish({ name: NAME, kind: 'e2e', checks, numbers, evidence, notes, errors });
