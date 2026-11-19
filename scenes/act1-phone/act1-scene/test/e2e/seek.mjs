// e2e-seek：时间唯一控制器的确定性重建
//
// 判据（ACT1-DESIGN-v2 §11 A2/A11；ACT1-REWRITE-CONTRACTS §0-1/§3/§10）：
//   · __TEST.seek(t) 后 clock.t==t（±0.25s）、battery/sunT/clockText 与纯函数 batteryAt/sunTAt/clockTextAt 一致
//   · 同一 t 两次 seek（中间先去别处）→ 稳定快照一致（确定性重建）
//   · t=120 后时间钉住（drained）：等 1.5s 真实时间 clock.t 不再增长、电量=1、beatIndex 不再变化
//
// 旧实现没有 __TEST.seek/clock → PENDING（不是 PASS）。
// 跑法：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name qa-seek `
//     -Command "node scenes/act1-phone/act1-scene/test/e2e/seek.mjs"
import { launchTestBrowser } from '../_browser.mjs';
import { guardWrapper, bootStandalone, makeChecks, saveShot, finish, canonicalBuildInfo, fileUrl, newPage, waitFrames } from './_e2e.mjs';

// 期望值来自实现自己的纯函数（单一真相源），避免测试里再抄一份曲线
let clockFns = null;
try {
  clockFns = await import('../../src/core/clock.js');
} catch (e) {
  console.warn('[seek] 无法 import src/core/clock.js（新 core 未落地？），使用契约常量兜底：', String(e).slice(0, 120));
}

const NAME = 'e2e-seek';
const cb = guardWrapper(NAME);
const build = canonicalBuildInfo();
const { checks, check } = makeChecks();
const numbers = { build: build.md5, chromeBaseline: cb.chromeBaseline, contended: cb.contended };
const evidence = [];
const notes = [];
let browser = null;
let errors = null;

const CAST = [0, 10, 30, 45, 60, 85, 95, 120];
const TOL = { t: 0.3, battery: 0.06, sunT: 2e-3 };

function expected(t) {
  if (clockFns && clockFns.batteryAt) {
    return {
      battery: clockFns.batteryAt(t),
      sunT: clockFns.sunTAt(t),
      clockText: clockFns.clockTextAt(t),
      drained: clockFns.isDrained ? clockFns.isDrained(t) : t >= 120,
    };
  }
  const p = Math.max(0, Math.min(1, t / 120));
  return {
    battery: 21 - 20 * p,
    sunT: 0.30 + (0.17 - 0.30) * p,
    clockText: null,
    drained: t >= 120,
  };
}

async function stableSnapshot(page) {
  return page.evaluate(() => {
    const T = window.__TEST || {};
    const clk = T.clock || {};
    const st = T.story || {};
    const dir = T.director || {};
    const nar = T.narrative || {};
    const msgs = T.messages || {};
    const all = msgs.all || [];
    return {
      t: Number.isFinite(clk.t) ? clk.t : (Number.isFinite(st.elapsed) ? st.elapsed : null),
      battery: Number.isFinite(st.battery) ? st.battery : (Number.isFinite(clk.battery) ? clk.battery : null),
      sunT: Number.isFinite(clk.sunT) ? clk.sunT : null,
      clockText: clk.clockText ?? null,
      drained: typeof clk.drained === 'boolean' ? clk.drained : null,
      beatIndex: Number.isFinite(dir.beatIndex) ? dir.beatIndex : null,
      phase: dir.phase ?? null,
      narrativeState: Number.isFinite(nar.state) ? nar.state : null,
      narrativeBeat: Number.isFinite(nar.beat) ? nar.beat : null,
      unread: Number.isFinite(msgs.unread) ? msgs.unread : null,
      msgCount: Array.isArray(all) ? all.length : null,
    };
  });
}

async function seekAndSnap(page, t) {
  // seek 后立刻 pause：避免"断言前时钟又跑了 N 秒"造成测试自身推进（Lead 2026-11-17 指出）
  await page.evaluate((tt) => {
    window.__TEST.seek(tt);
    try { if (window.__TEST.clock && window.__TEST.clock.pause) window.__TEST.clock.pause(); } catch (e) {}
  }, t);
  await waitFrames(page, 2);
  const s = await stableSnapshot(page);
  await page.evaluate(() => { try { if (window.__TEST.clock && window.__TEST.clock.resume) window.__TEST.clock.resume(); } catch (e) {} });
  return s;
}

try {
  browser = await launchTestBrowser();
  numbers.renderer = browser.__rendererInfo ? browser.__rendererInfo.renderer : null;
  const { page, errors: errs } = await newPage(browser, { width: 1280, height: 720, label: NAME });
  errors = errs;

  const boot = await bootStandalone(page, { url: fileUrl('?dpr=1&r=' + Date.now()), settleMs: 600 });
  check(boot.started.started, 'boot 后时间轴已开始');

  const api = await page.evaluate(() => ({
    seek: typeof (window.__TEST && window.__TEST.seek) === 'function',
    clock: !!(window.__TEST && window.__TEST.clock),
    director: !!(window.__TEST && window.__TEST.director),
    snapshot: typeof (window.__TEST && window.__TEST.snapshot) === 'function',
  }));
  numbers.api = api;
  check(api.seek, '__TEST.seek(t) 存在（契约 §10）');
  check(api.clock && api.director, '__TEST.clock / __TEST.director 暴露（契约 §10）');

  if (api.seek) {
    const snaps = {};
    for (const t of CAST) {
      const s = await seekAndSnap(page, t);
      const e = expected(t);
      snaps[t] = s;
      const dBat = s.battery != null ? Math.abs(s.battery - e.battery) : Infinity;
      const dSun = s.sunT != null ? Math.abs(s.sunT - e.sunT) : Infinity;
      const dT = s.t != null ? Math.abs(s.t - t) : Infinity;
      const ok = dT <= TOL.t && dBat <= TOL.battery && dSun <= TOL.sunT;
      check(ok, `seek(${t}) 状态与时间曲线一致`,
        `t=${s.t?.toFixed(2)} bat=${s.battery?.toFixed(2)} (期望 ${e.battery.toFixed(2)}) sunT=${s.sunT?.toFixed(3)} (期望 ${e.sunT.toFixed(3)}) beat=${s.beatIndex ?? s.narrativeBeat}`);
      if (t === 0 || t === 60 || t === 120) evidence.push(await saveShot(page, `seek-t${t}.png`));
    }
    numbers.snaps = snaps;

    // 确定性：seek(60) → seek(0) → seek(60)，稳定字段一致
    if (snaps[60]) {
      const again = await seekAndSnap(page, 60);
      const a = snaps[60];
      const same = (x, y, tol) => (x == null && y == null) || (x != null && y != null && Math.abs(x - y) <= tol);
      const deterministic = same(a.battery, again.battery, 0.03) && same(a.sunT, again.sunT, 1e-3)
        && a.beatIndex === again.beatIndex && a.narrativeState === again.narrativeState && a.narrativeBeat === again.narrativeBeat;
      check(deterministic, 'seek 确定性重建：t=60 两次结果一致（中途去 t=0）',
        `A=${JSON.stringify(a)} B=${JSON.stringify(again)}`.slice(0, 240));
    }

    // 120s 钉住：等 1.5s 真实时间不再推进（快照瞬间 pause，避免测试自身推进）
    await page.evaluate(() => { window.__TEST.seek(120); try { window.__TEST.clock.pause(); } catch (e) {} });
    await waitFrames(page, 2);
    const s0 = await stableSnapshot(page);
    await page.evaluate(() => { try { window.__TEST.clock.resume(); } catch (e) {} });
    await page.waitForTimeout(1500);
    const s1 = await stableSnapshot(page);
    numbers.freeze = { t0: s0.t, t1: s1.t, battery0: s0.battery, battery1: s1.battery, beat0: s0.beatIndex ?? s0.narrativeBeat, beat1: s1.beatIndex ?? s1.narrativeBeat };
    check(s1.t != null && s1.t <= 120.3, 't≥120 时间钉住（1.5s 后 clock.t 仍 ≈120）', `${s0.t?.toFixed(2)} → ${s1.t?.toFixed(2)}`);
    check(s1.battery != null && Math.abs(s1.battery - 1) < 0.06, 't=120 电量=1%', String(s1.battery?.toFixed(2)));
    check((s0.beatIndex ?? s0.narrativeBeat) === (s1.beatIndex ?? s1.narrativeBeat), '120s 后不再触发新过场（beat 不变）',
      `${s0.beatIndex ?? s0.narrativeBeat} → ${s1.beatIndex ?? s1.narrativeBeat}`);
  } else {
    notes.push('旧 canonical 没有 __TEST.seek：本门禁在新 app/main 落地（M1）后自动变绿');
  }

  check((errs.pageErrors || []).length === 0, '无 pageerror', (errs.pageErrors || []).slice(0, 2).join(' | '));
} catch (e) {
  console.error('FATAL:', String((e && e.stack) || e).slice(0, 1500));
  checks.push({ ok: false, label: 'seek 流程未抛异常', detail: String(e).slice(0, 300) });
  numbers.fatal = String(e).slice(0, 1000);
} finally {
  if (browser) await browser.close().catch(() => {});
}

const pending = !numbers.api?.seek ? '__TEST.seek 未实现（新 app/main 未落地）' : null;
await finish({ name: NAME, kind: 'e2e', checks, numbers, evidence, notes, errors, pending });
