// e2e-round2-trip-finale：优化 8 —— 终局重做验收（更长下降 + 希区柯克变焦 dolly + 硬切黑 + 手机硬切隐形不淡出）
//
// 与 actors-show（WS-F）/ phone-visual（WS-B）/ render-visual（WS-E）冻结符号对齐：
//   trip.snapshot(): state/phase/total/cutT/blackStartT/screenFade/selfEmission/phoneCut/finaleP/finaleBlack/cam.fov
//   硬切帧可观测符号 = `phase==='black' && finaleBlack===1`
//   手机：device.snapshot().hardHidden / screen.snapshot().hardHidden / #phone visibility hidden
//   后期：post.finaleSnapshot().{active,p,black,fovK}
// 判据（独立验收）：
//   1) trip 时间轴 total ∈ [3.2,4.0]s（旧版 1.78 → 红）
//   2) 硬切前不淡出手机：t∈[15%,65%]·total 内 screenFade ≤0.05 且 selfEmission ≥0.95（旧版淡出 → 红）
//   3) dolly zoom 生效：相机 fov 从 ≤60 升到 ≥90（下降段单调）
//   4) 硬切帧：screenFade≥0.95、selfEmission≤0.05、phoneCut=true、finaleBlack=1；+2 帧后整帧 maxLuma ≤0.02 且 post.finaleSnapshot().black===1
//   5) 手机硬切隐形：device.setHardHidden 存在、device.snapshot().hardHidden===true、#phone visibility hidden（旧版无接口 → 红）
//   6) 外壳红线不变：transition payload to=black / duration 1800 / hold 1200 / next=act2，只一次
import {
  withRound2, bootHarness, seek, setPose, sleep, waitFrames, analyzeScreenshot, sampleFinale,
} from './_round2.mjs';

const TRIP_MIN = 3.2;
const TRIP_MAX = 4.0;

await withRound2('e2e-round2-trip-finale', async (ctx) => {
  const { check, numbers, notes } = ctx;
  const { page, frame, server, errors } = await ctx.openHarness();
  numbers.server = server.origin;

  await frame.waitForFunction(() => { const s = document.getElementById('start'); return !!(s && s.classList.contains('show')); }, null, { timeout: 120000, polling: 120 }).catch(() => {});
  const box = await frame.evaluate(() => { const b = document.getElementById('enterBtn') || document.getElementById('start'); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.mouse.click(box.x, box.y);
  await sleep(1000);
  await waitFrames(frame, 5);

  await seek(frame, 120);
  const drained = await (async () => {
    const t0 = Date.now();
    while (Date.now() - t0 < 20000) {
      const c = await frame.evaluate(() => ({ drained: !!(window.__TEST.clock && window.__TEST.clock.drained), t: window.__TEST.clock ? window.__TEST.clock.t : null }));
      if (c.drained || (c.t != null && c.t >= 119.9)) return c;
      await sleep(150);
    }
    return null;
  })();
  numbers.drained = drained;
  check(!!drained, '时间到 120s（clock.drained）', JSON.stringify(drained));

  await setPose(frame, 2.0, 0.05, 2.0, 0, 0.01);
  await sleep(500);

  // 注入帧级采样器（覆盖 trip 全部可观测符号 + 相机 fov + 手机 device + post finale）
  await frame.evaluate(() => {
    window.__QA_TRIP = { start: null, rows: [] };
    const row = () => {
      const T = window.__TEST || {};
      let tr = null;
      try { tr = T.trip && typeof T.trip.snapshot === 'function' ? T.trip.snapshot() : null; } catch (e) { tr = null; }
      const post = T.post || {};
      const eng = T.engine || {};
      const cam = eng.camera || null;
      const dev = T.phone && T.phone.device ? T.phone.device : null;
      let devSnap = null;
      try { devSnap = dev && typeof dev.snapshot === 'function' ? dev.snapshot() : null; } catch (e) { devSnap = null; }
      let finaleSnap = null;
      try { finaleSnap = post && typeof post.finaleSnapshot === 'function' ? post.finaleSnapshot() : null; } catch (e) { finaleSnap = null; }
      return {
        at: performance.now(),
        state: T.narrative ? T.narrative.state : null,
        tripT: tr ? tr.t : null,
        tripState: tr ? tr.state : null,
        tripPhase: tr ? tr.phase : null,
        total: tr ? tr.total : null,
        cutT: tr ? tr.cutT : null,
        blackStartT: tr ? tr.blackStartT : null,
        screenFade: tr && Number.isFinite(tr.screenFade) ? tr.screenFade : null,
        selfEmission: tr && Number.isFinite(tr.selfEmission) ? tr.selfEmission : null,
        phoneCut: tr ? !!tr.phoneCut : null,
        finaleP: tr && Number.isFinite(tr.finaleP) ? tr.finaleP : null,
        finaleBlack: tr && Number.isFinite(tr.finaleBlack) ? tr.finaleBlack : null,
        fov: cam ? cam.fov : null,
        fade: Number.isFinite(post.fade) ? post.fade : null,
        postFinale: finaleSnap,
        devHardHidden: devSnap ? !!devSnap.hardHidden : null,
        devApi: { setHardHidden: !!(dev && typeof dev.setHardHidden === 'function') },
      };
    };
    const tick = () => {
      const r = row();
      if (window.__QA_TRIP.start == null && r.state === 3) window.__QA_TRIP.start = r.at;
      if (window.__QA_TRIP.start != null) window.__QA_TRIP.rows.push(r);
      if (window.__QA_TRIP.rows.length > 4000) window.__QA_TRIP.rows.shift();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  const stair = await frame.evaluate(() => {
    const T = window.__TEST, w = T.world, p = T.player;
    const dx = -Math.sin(p.yaw), dz = -Math.cos(p.yaw);
    const r = w.ensureStairAhead({ x: p.pos.x, z: p.pos.z, feet: p.feet, dirX: dx, dirZ: dz, maxCols: 3 });
    const q = r && r.targets && r.targets[0];
    if (!q) return null;
    T.setPose(q.x, q.f * 4.2 + 0.05, q.z + 2.0, 0, 0);
    return { ...q };
  });
  numbers.stair = stair;
  const trig = await (async () => {
    const t0 = Date.now();
    while (Date.now() - t0 < 12000) {
      const st = await frame.evaluate(() => { const T = window.__TEST; return { state: T.narrative ? T.narrative.state : null, hasTrip: !!(T.trip && T.trip.snapshot) }; });
      if (st.state === 3) return { ok: true, ms: Date.now() - t0 };
      await sleep(50);
    }
    return { ok: false };
  })();
  numbers.tripTriggered = trig;
  check(trig.ok, '1% + 走进楼梯 → trip 触发', JSON.stringify(trig));
  if (!trig.ok) return;

  const totalInfo = await frame.evaluate(() => { try { const s = window.__TEST.trip.snapshot(); return { total: s.total, cutT: s.cutT, blackStartT: s.blackStartT, preset: s.preset }; } catch (e) { return null; } });
  numbers.tripTotal = totalInfo;
  const total = totalInfo && Number.isFinite(totalInfo.total) ? totalInfo.total : 1.78;
  numbers.tripTotalSec = total;
  check(total >= TRIP_MIN && total <= TRIP_MAX, `trip 时间轴 total ∈ [${TRIP_MIN},${TRIP_MAX}]s（更久下降）`, `total=${total}s preset=${totalInfo && totalInfo.preset}`);

  await sleep(Math.max(0, total * 1000 * 0.2));
  await ctx.shot('round2-trip-20pct');
  const mid1 = await sampleFinale(frame);
  numbers.mid20 = mid1 && { tripT: mid1.tr && mid1.tr.t, screenFade: mid1.tr && mid1.tr.screenFade, selfEmission: mid1.tr && mid1.tr.selfEmission, fov: mid1.fov, phase: mid1.tr && mid1.tr.phase };
  await sleep(Math.max(0, total * 1000 * 0.4));
  await ctx.shot('round2-trip-60pct');
  const mid2 = await sampleFinale(frame);
  numbers.mid60 = mid2 && { tripT: mid2.tr && mid2.tr.t, screenFade: mid2.tr && mid2.tr.screenFade, selfEmission: mid2.tr && mid2.tr.selfEmission, fov: mid2.fov, phase: mid2.tr && mid2.tr.phase, finaleP: mid2.tr && mid2.tr.finaleP };

  // 等硬切帧（phase==='black' && finaleBlack===1），再等 2 帧抓全黑
  let cut = null;
  {
    const t0 = Date.now();
    while (Date.now() - t0 < Math.max(9000, total * 1000 + 4000)) {
      const st = await sampleFinale(frame);
      const tr = (st && st.tr) || {};
      // 新实现：phase==='black' 且 finaleBlack===1；旧实现无 finaleBlack 字段 → 退化用 phase/state 判定（仍按真实帧取证）
      const isBlack = tr.phase === 'black' || tr.state === 'hold' || tr.state === 'black';
      const finaleOk = (tr.finaleBlack == null) ? true : tr.finaleBlack === 1;
      if (isBlack && finaleOk) { cut = st; break; }
      await sleep(25);
    }
  }
  numbers.cutState = cut && {
    tripT: cut.tr && cut.tr.t, phase: cut.tr && cut.tr.phase, screenFade: cut.tr && cut.tr.screenFade,
    selfEmission: cut.tr && cut.tr.selfEmission, phoneCut: cut.tr && cut.tr.phoneCut,
    finaleP: cut.tr && cut.tr.finaleP, finaleBlack: cut.tr && cut.tr.finaleBlack, fov: cut.fov,
    devHardHidden: cut.devHardHidden, devApi: cut.tr ? cut.tr.devApi : null, postFinale: cut.finaleSnap,
  };
  check(!!cut, '捕捉到硬切帧（trip.phase=black 且 finaleBlack=1）', JSON.stringify(numbers.cutState));
  if (cut) {
    const tr = cut.tr || {};
    check(tr.screenFade != null && tr.screenFade >= 0.95, '硬切帧：手机屏幕已全黑（screenFade≥0.95）', String(tr.screenFade));
    check(tr.selfEmission != null && tr.selfEmission <= 0.05, '硬切帧：机身自发光归零（selfEmission≤0.05，硬切不淡出）', String(tr.selfEmission));
    check(tr.phoneCut === true, '硬切帧：trip.phoneCut===true（硬切标志）', String(tr.phoneCut));
    check(cut.finaleSnap != null && cut.finaleSnap.black === 1, '硬切帧：post.finaleSnapshot().black===1（render-visual 终局层）', JSON.stringify(cut.finaleSnap));
    await waitFrames(frame, 2);
    await sleep(80);
    const after = await sampleFinale(frame);
    numbers.hardCutAfter = after && { phase: after.tr && after.tr.phase, finaleBlack: after.tr && after.tr.finaleBlack, fade: after.fade, devHardHidden: after.devHardHidden, fov: after.fov };
    await ctx.shot('round2-trip-hardcut-frame');
    const buf = await page.screenshot({ timeout: 60000 });
    const an = await analyzeScreenshot(page, buf, { full: true });
    const full = an.regions[0];
    numbers.hardCutPixels = { max: full.max, mean: full.mean, p95: full.p95, size: an.size };
    check(full.max <= 0.02, '硬切后画面像素级全黑（整帧 maxLuma≤0.02）', JSON.stringify(numbers.hardCutPixels));
    check(after && after.finaleSnap && after.finaleSnap.black === 1, '硬切后 post.finaleSnapshot().black===1（保持全黑）', JSON.stringify(after && after.finaleSnap));
    const phoneCutState = await frame.evaluate(() => {
      const T = window.__TEST || {};
      const dev = T.phone && T.phone.device ? T.phone.device : null;
      const screen = T.phone && T.phone.screen ? T.phone.screen : null;
      const snap = (o) => { try { return o && typeof o.snapshot === 'function' ? o.snapshot() : null; } catch (e) { return null; } };
      const overlay = document.querySelector('.screen-overlay');
      const phoneEl = document.getElementById('phone');
      const ring = document.getElementById('act1-ring');
      return {
        api: { setHardHidden: !!(dev && typeof dev.setHardHidden === 'function') },
        device: snap(dev), screen: snap(screen),
        overlay: overlay ? { display: getComputedStyle(overlay).display, visibility: getComputedStyle(overlay).visibility, opacity: parseFloat(getComputedStyle(overlay).opacity) } : null,
        phoneVisibility: phoneEl ? phoneEl.style.visibility : null,
        ringOn: !!(ring && ring.classList.contains('on')),
        tripFinale: (() => { try { const f = T.trip && T.trip.finale; return f && f.snapshot ? f.snapshot() : null; } catch (e) { return null; } })(),
      };
    });
    numbers.hardCutPhone = phoneCutState;
    check(phoneCutState.api.setHardHidden === true, '手机硬切接口 device.setHardHidden 存在', JSON.stringify(phoneCutState.api));
    const devHidden = !!(phoneCutState.device && phoneCutState.device.hardHidden === true);
    const scrHidden = !!(phoneCutState.screen && (phoneCutState.screen.hardHidden === true || phoneCutState.screen.display === 'none' || phoneCutState.screen.visibility === 'hidden'));
    const domHidden = phoneCutState.phoneVisibility === 'hidden' || (phoneCutState.overlay && phoneCutState.overlay.display === 'none');
    check(devHidden, 'device.snapshot().hardHidden===true', JSON.stringify(phoneCutState.device && { hardHidden: phoneCutState.device.hardHidden }));
    check(scrHidden, 'screen.snapshot() 硬隐藏（hardHidden/display:none/visibility:hidden）', JSON.stringify(phoneCutState.screen && { hardHidden: phoneCutState.screen.hardHidden, display: phoneCutState.screen.display, visibility: phoneCutState.screen.visibility }));
    check(domHidden, '#phone visibility=hidden 或 .screen-overlay display:none（DOM 层硬切）', JSON.stringify({ phoneVisibility: phoneCutState.phoneVisibility, overlay: phoneCutState.overlay }));
    check(phoneCutState.ringOn === false, '屏内光标环已隐藏（#act1-ring 无 .on）', String(phoneCutState.ringOn));
    await sleep(250);
    await ctx.shot('round2-trip-after-black');
  }

  const got = await page.waitForFunction(
    () => window.__QA && window.__QA.messages.some((m) => m.data && m.data.type === 'transition'),
    null, { timeout: 25000, polling: 50 },
  ).then(() => true).catch(() => false);
  check(got, 'trip 结束后发出 transition 消息');
  if (got) {
    const msg = await page.evaluate(() => {
      const arr = window.__QA.messages.filter((m) => m.data && m.data.type === 'transition');
      return { n: arr.length, data: arr[0] && arr[0].data, at: arr[0] && arr[0].at };
    });
    const p = (msg.data && msg.data.payload) || {};
    const durNorm = p.duration > 20 ? p.duration : p.duration * 1000;
    numbers.transition = { n: msg.n, payload: p };
    check(p.to === 'black' && p.hold === 1200 && p.next === 'act2', 'transition payload = to:black / hold:1200 / next:act2（外壳红线不变）', JSON.stringify(p));
    check(Number.isFinite(durNorm) && Math.abs(durNorm - 1800) <= 1, 'duration 归一化 1800ms（1.8s 写法不变）', String(p.duration));
    check(msg.n === 1, 'transition 只发一次（幂等）', `n=${msg.n}`);
  }

  const tripData = await frame.evaluate(() => { const T = window.__QA_TRIP; return T ? { start: T.start, rows: T.rows.slice(-1600) } : null; });
  if (tripData && tripData.rows && tripData.rows.length) {
    const rows = tripData.rows;
    const wallDuration = rows.length > 1 ? (rows[rows.length - 1].at - tripData.start) / 1000 : null;
    numbers.timeline = { samples: rows.length, wallDurationSec: wallDuration == null ? null : +wallDuration.toFixed(3), tripTotalSec: total };
    const lo = total * 0.15, hi = total * 0.65;
    const win = rows.filter((r) => r.tripT != null && r.tripT >= lo && r.tripT <= hi);
    const maxSF = win.reduce((a, r) => (r.screenFade != null && r.screenFade > a ? r.screenFade : a), -1);
    const minSE = win.reduce((a, r) => (r.selfEmission != null && r.selfEmission < a ? r.selfEmission : a), 2);
    numbers.preCut = { samples: win.length, maxScreenFade: +Math.max(-1, maxSF).toFixed(3), minSelfEmission: +Math.min(2, minSE).toFixed(3) };
    if (win.length) {
      check(maxSF <= 0.05, '硬切前手机屏幕不淡出（screenFade≤0.05，旧版淡出→红）', JSON.stringify(numbers.preCut));
      check(minSE >= 0.95, '硬切前机身自发光保持 1（selfEmission≥0.95）', JSON.stringify(numbers.preCut));
    } else notes.push('未采到 pre-cut 区间样本（检查 trip.snapshot 是否暴露 tripT/screenFade/selfEmission）');
    const fovs = rows.map((r) => r.fov).filter((v) => Number.isFinite(v));
    if (fovs.length > 3) {
      const minFov = Math.min(...fovs), maxFov = Math.max(...fovs);
      const cutRow = rows.find((r) => r.tripPhase === 'black');
      const fallFovs = rows.filter((r) => r.tripPhase === 'fall' && r.fov != null).map((r) => r.fov);
      const monotonic = fallFovs.every((v, i) => i === 0 || v >= fallFovs[i - 1] - 0.5); // 严格单调（actors-show 已修交界回弹；0.5° 仅容采样抖动）
      numbers.dolly = { minFov: +minFov.toFixed(2), maxFov: +maxFov.toFixed(2), monotonic, cutFov: cutRow ? cutRow.fov : null, fovTrace: fallFovs.filter((_, i) => i % 12 === 0).map((v) => +v.toFixed(1)) };
      check(minFov <= 60 && maxFov >= 90, '希区柯克 dolly zoom 生效（fov 从 ≤60 升到 ≥90）', JSON.stringify(numbers.dolly));
      check(monotonic, '下降段 fov 单调上升（无回弹）', String(monotonic));
    } else notes.push('未采到相机 fov 样本');
    if (wallDuration != null) {
      check(wallDuration >= total - 0.2 && wallDuration <= total + 1.2, '实测 trip 墙钟 = total + 黑场尾巴（[total-0.2, total+1.2]s）', `wall=${wallDuration.toFixed(2)}s total=${total}s`);
    }
  } else notes.push('未取到帧级 trip 采样（window.__QA_TRIP 丢失？）');

  check(errors && (errors.pageErrors || []).length === 0, '无 pageerror', ((errors && errors.pageErrors) || []).slice(0, 2).join(' | '));
});
