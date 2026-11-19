// e2e-stability：随机输入/传送压力测试 + rAF 看门狗（A11 / PF-10 / PF-11）
//
// 判据（ACT1-DESIGN-v2 §11 A11；recon 01 §6.3）：
//   · 默认 300s（5 分钟）随机鼠标/键盘/传送/impact/seek 压力下：无 pageerror、无冻结
//   · rAF 看门狗：连续 3 次采样（2s 间隔）帧数不增长 → FAIL
//   · contextLoss=0（新契约暴露时）；JS heap 增长 <30%（PF-10，Chrome 暴露时）
//   · 记录最长帧间隔（in-page rAF 采样）与动作计数
//
// 参数：--seconds=N（默认 300；快速轮可用 60）/ env STABILITY_SEC
// 跑法：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name qa-stability -TimeoutSec 600 `
//     -Command "node scenes/act1-phone/act1-scene/test/e2e/stability.mjs --seconds=300"
import { launchTestBrowser } from '../_browser.mjs';
import { guardWrapper, bootStandalone, makeChecks, saveShot, finish, canonicalBuildInfo, fileUrl, newPage, parseArgs } from './_e2e.mjs';

const NAME = 'e2e-stability';
const cb = guardWrapper(NAME);
const build = canonicalBuildInfo();
const { checks, check } = makeChecks();
const numbers = { build: build.md5, chromeBaseline: cb.chromeBaseline, contended: cb.contended };
const evidence = [];
const notes = [];
let browser = null;
let errors = null;

const args = parseArgs();
const SECONDS = Math.max(10, Number(args.seconds || process.env.STABILITY_SEC || 300));
numbers.requestedSec = SECONDS;

// 页面内 rAF 采样器（记录最长帧间隔/长帧数）
const INSTALL_SAMPLER = () => {
  window.__QA_FR = { n: 0, maxGap: 0, over250: 0, over500: 0, gaps: [], last: performance.now() };
  const tick = () => {
    const now = performance.now();
    const gap = now - window.__QA_FR.last;
    window.__QA_FR.last = now;
    window.__QA_FR.n++;
    if (gap > window.__QA_FR.maxGap) window.__QA_FR.maxGap = gap;
    if (gap > 250) window.__QA_FR.over250++;
    if (gap > 500) window.__QA_FR.over500++;
    if (window.__QA_FR.gaps.length < 20 && gap > 200) window.__QA_FR.gaps.push(+gap.toFixed(0));
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

const rand = (n) => Math.floor(Math.random() * n);
// 硬超时：页面挂死（evaluate 永不返回）时 5s 内必须失败退出，绝不无限挂（2026-11-17 锁事故教训）
function withTimeout(promise, ms, tag) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`${tag} timeout ${ms}ms`)), ms)),
  ]);
}
const evalT = (page, fn, arg, ms = 5000) => withTimeout(page.evaluate(fn, arg), ms, 'evaluate');
// 鼠标/键盘/CDP 调用也可能因页面挂死永不返回 → 所有输入原语都套 4s 超时
const actT = (promise, ms = 4000) => withTimeout(promise, ms, 'input');
const pick = (arr) => arr[rand(arr.length)];

async function oneAction(page) {
  const kind = pick(['mousemove', 'mousemove', 'key', 'key', 'click', 'teleport', 'pose', 'impact', 'seek']);
  try {
    if (kind === 'mousemove') {
      for (let i = 0; i < 3; i++) await actT(page.mouse.move(200 + rand(900), 150 + rand(450)));
    } else if (kind === 'key') {
      await actT(page.keyboard.press(pick(['KeyW', 'KeyA', 'KeyS', 'KeyD'])));
    } else if (kind === 'click') {
      await actT(page.mouse.click(300 + rand(700), 200 + rand(350)));
    } else if (kind === 'teleport') {
      await evalT(page, () => {
        const T = window.__TEST;
        const types = T.typesAround ? Object.keys(T.typesAround()) : [];
        if (types.length && typeof T.gotoType === 'function') T.gotoType(types[Math.floor(Math.random() * types.length)]);
      });
    } else if (kind === 'pose') {
      await evalT(page, () => {
        const T = window.__TEST;
        const p = T.player;
        if (!p) return;
        const dx = (Math.random() - 0.5) * 6, dz = (Math.random() - 0.5) * 6;
        const yaw = (Math.random() - 0.5) * Math.PI * 2;
        const pitch = (Math.random() - 0.5) * 1.2;
        T.setPose(p.pos.x + dx, p.feet, p.pos.z + dz, yaw, pitch);
      });
    } else if (kind === 'impact') {
      await evalT(page, () => {
        const T = window.__TEST;
        if (typeof T.forceImpact === 'function') T.forceImpact();
      });
    } else if (kind === 'seek') {
      await evalT(page, () => {
        const T = window.__TEST;
        if (typeof T.seek === 'function') T.seek(5 + Math.random() * 110);
        else if (T.story) T.story.battery = 12 + Math.random() * 8; // 旧实现：只在 12–20% 区间跳，避免误触 trip
      });
    }
    return kind;
  } catch (e) {
    return kind + ':err';
  }
}

try {
  browser = await launchTestBrowser();
  numbers.renderer = browser.__rendererInfo ? browser.__rendererInfo.renderer : null;
  const { page, errors: errs } = await newPage(browser, { width: 1280, height: 720, label: NAME });
  errors = errs;

  const boot = await bootStandalone(page, { url: fileUrl('?dpr=1&r=' + Date.now()), settleMs: 800 });
  check(boot.started.started, 'boot 后时间轴已开始');

  try { await withTimeout(page.evaluate(INSTALL_SAMPLER), 10000, 'install-sampler'); } catch (e) { numbers.stallReason = 'install-sampler: ' + String(e).slice(0, 120); }
  const heap0 = await page.evaluate(() => (performance.memory ? performance.memory.usedJSHeapSize : null)).catch(() => null);

  const t0 = Date.now();
  const samples = [];
  const actionCounts = {};
  let actions = 0;
  let stagnantRuns = 0;
  let maxStagnantRun = 0;
  let tripSeen = false;
  let frozen = false;
  let lastBeat = -1;
  let lastSampleAt = 0;

  const hardDeadline = t0 + (SECONDS + 90) * 1000; // 终极兜底：绝不无限挂（2026-11-17 锁事故教训）
  while ((Date.now() - t0) / 1000 < SECONDS) {
    if (Date.now() > hardDeadline) { frozen = true; numbers.stallReason = 'hard deadline'; break; }
    // 每个 tick 1 个动作（平均 ~450ms 一次）；动作前打心跳，挂死时日志能看到最后动作
    const planned = actions % 9;
    console.log(`[stability] #${actions} -> ${['mouse','mouse','key','key','click','teleport','pose','impact','seek'][planned]}`);
    const k = await oneAction(page);
    actionCounts[k] = (actionCounts[k] || 0) + 1;
    numbers.lastAction = k;
    actions++;
    await page.waitForTimeout(200 + rand(300));

    // 每 2s 采样一次帧数 → 看门狗（连续 3 次不增长即 FAIL）
    if (Date.now() - lastSampleAt >= 2000) {
      lastSampleAt = Date.now();
      let s = null;
      try {
        s = await evalT(page, () => {
          const T = window.__TEST || {};
          return { frames: T.frames || 0, trip: (T.narrative && T.narrative.state) === 3, beat: T.narrative ? T.narrative.beat : null, ended: !!document.body.classList.contains('act1-ended'), ctx: (T.contextLost && T.contextLost.total) ?? null };
        }, null, 5000);
      } catch (e) {
        frozen = true;
        numbers.stallReason = 'evaluate timeout: ' + String(e).slice(0, 160);
        break;
      }
      if (!s) { frozen = true; numbers.stallReason = 'sample returned null'; break; }
      samples.push({ at: +((Date.now() - t0) / 1000).toFixed(1), frames: s.frames, trip: s.trip });
      if (s.trip) tripSeen = true;
      if (s.beat != null) lastBeat = s.beat;
      if (samples.length >= 2) {
        if (samples[samples.length - 1].frames <= samples[samples.length - 2].frames) {
          stagnantRuns++;
          maxStagnantRun = Math.max(maxStagnantRun, stagnantRuns + 1);
          if (stagnantRuns + 1 >= 3) { frozen = true; break; }
        } else stagnantRuns = 0;
      }
      if (s.ended) { numbers.endedAtSec = +((Date.now() - t0) / 1000).toFixed(1); break; }
    }
  }

  const wallSec = +((Date.now() - t0) / 1000).toFixed(1);
  numbers.durationSec = wallSec;
  numbers.actions = actions;
  numbers.actionCounts = actionCounts;
  numbers.samples = samples.length;
  numbers.maxStagnantRun = maxStagnantRun;
  numbers.tripSeen = tripSeen;
  numbers.finalBeat = lastBeat;

  const fr = await page.evaluate(() => window.__QA_FR).catch(() => null);
  numbers.raf = fr ? { n: fr.n, maxGapMs: +Number(fr.maxGap).toFixed(1), over250: fr.over250, over500: fr.over500, slowGaps: fr.gaps } : null;
  const heap1 = await page.evaluate(() => (performance.memory ? performance.memory.usedJSHeapSize : null)).catch(() => null);
  if (heap0 && heap1) {
    numbers.heap = { startMB: +(heap0 / 1048576).toFixed(1), endMB: +(heap1 / 1048576).toFixed(1), growthPct: +(((heap1 - heap0) / heap0) * 100).toFixed(1) };
  }

  check(wallSec >= SECONDS * 0.95, `压力测试跑满 ${SECONDS}s`, `${wallSec}s`);
  check(!frozen, '全程无冻结（无连续 3 次采样帧数不增长）', `采样 ${samples.length} 次、最长停涨 ${maxStagnantRun} 次`);
  // 长帧：随机传送/seek 会强制同步 chunk 生成/着色器编译，偶发 >500ms 是压力测试本身的代价，
  // 不作为"冻结"判据（冻结由 rAF 看门狗 + 采样停涨判定）；这里只做限额参考，防止整体卡死。
  if (fr) check(fr.over500 <= 10, '长帧（>500ms）≤10 次/60s（随机传送触发 chunk 生成，参考项）', `maxGap=${numbers.raf.maxGapMs}ms over500=${fr.over500} slow=${JSON.stringify(fr.gaps)}`);
  check((errs.pageErrors || []).length === 0, '无 pageerror', (errs.pageErrors || []).slice(0, 3).join(' | '));
  const ctxVals = samples.length ? await page.evaluate(() => { const T = window.__TEST || {}; if (T.contextLost && Number.isFinite(T.contextLost.total)) return T.contextLost.total; if (Number.isFinite(T.contextLost)) return T.contextLost; return null; }).catch(() => null) : null;
  numbers.contextLoss = ctxVals;
  if (ctxVals != null) check(ctxVals === 0, 'contextLoss=0', String(ctxVals));
  else notes.push('页面未暴露 contextLost（旧实现）；由 shell fullflow 全程断言');
  if (numbers.heap) check(numbers.heap.growthPct < 30, 'JS heap 增长 <30%（PF-10）', JSON.stringify(numbers.heap));
  else notes.push('performance.memory 不可用，跳过 heap 检查');

  if (numbers.stallReason) notes.push('stall: ' + numbers.stallReason);
  try { evidence.push(await saveShot(page, 'stability-01-end.png')); } catch (e) { notes.push('end 截图失败: ' + String(e).slice(0, 120)); }
} catch (e) {
  console.error('FATAL:', String((e && e.stack) || e).slice(0, 1500));
  checks.push({ ok: false, label: 'stability 流程未抛异常', detail: String(e).slice(0, 300) });
  numbers.fatal = String(e).slice(0, 1000);
} finally {
  if (browser) await withTimeout(browser.close(), 15000, 'browser.close').catch(() => {});
}

await finish({ name: NAME, kind: 'e2e', checks, numbers, evidence, notes, errors });
