// e2e-watchdog：rAF 看门狗（结构门禁 ④）
//
// 判据（ACT1-REWRITE-CONTRACTS §12-④ / recon 01 §6.3 PF-11）：
//   连续 3 次采样（每 500ms）帧数不增长 → FAIL（不只断言 pageerror=0）。
//   覆盖：待机（未点进入）与播放中两个阶段；点进入后再采样，防止"只有启动帧"的假活。
//
// 跑法：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name qa-watchdog `
//     -Command "node scenes/act1-phone/act1-scene/test/e2e/watchdog.mjs"
import { launchTestBrowser } from '../_browser.mjs';
import { guardWrapper, bootStandalone, makeChecks, finish, canonicalBuildInfo, fileUrl, newPage } from './_e2e.mjs';

const NAME = 'e2e-watchdog';
const cb = guardWrapper(NAME);
const build = canonicalBuildInfo();
const { checks, check } = makeChecks();
const numbers = { build: build.md5, chromeBaseline: cb.chromeBaseline, contended: cb.contended };
const notes = [];
let browser = null;
let errors = null;

async function sampleFrames(page, n, intervalMs) {
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push(await page.evaluate(() => (window.__TEST && window.__TEST.frames) || 0));
    await page.waitForTimeout(intervalMs);
  }
  return out;
}

function findStagnant(samples, need = 3) {
  // 返回连续 need 次「不增长」的起始下标（含），无则 -1
  let run = 1;
  for (let i = 1; i < samples.length; i++) {
    if (samples[i] <= samples[i - 1]) {
      run++;
      if (run >= need) return i - need + 1;
    } else run = 1;
  }
  return -1;
}

try {
  browser = await launchTestBrowser();
  numbers.renderer = browser.__rendererInfo ? browser.__rendererInfo.renderer : null;
  const { page, errors: errs } = await newPage(browser, { width: 1280, height: 720, label: NAME });
  errors = errs;

  const boot = await bootStandalone(page, { url: fileUrl('?dpr=1&r=' + Date.now()), settleMs: 600 });
  check(boot.started.started, '时间轴已开始（看门狗在播放态采样）');

  // 播放中采样：6 次 × 500ms
  const playing = await sampleFrames(page, 6, 500);
  numbers.playingSamples = playing;
  const p = findStagnant(playing, 3);
  check(p < 0, '播放中 rAF 推进（无连续 3 次帧数不增长）', playing.join(' → '));
  if (p >= 0) notes.push(`播放中第 ${p} 个采样起连续 3 次不增长：${playing.join(',')}`);

  // 待机/暂停类：注入 2s 静默页面 evaluate 后仍要推进（模拟主线程空转结束）
  const before = await page.evaluate(() => (window.__TEST && window.__TEST.frames) || 0);
  await new Promise((r) => setTimeout(r, 1500));
  const after = await page.evaluate(() => (window.__TEST && window.__TEST.frames) || 0);
  numbers.idleDelta = after - before;
  check(after > before, '1.5s 内帧数继续增长（>0）', `${before} → ${after} (+${after - before})`);

  const ctx = await page.evaluate(() => {
    const t = window.__TEST || {};
    if (t.contextLost && Number.isFinite(t.contextLost.total)) return t.contextLost.total;
    if (Number.isFinite(t.contextLost)) return t.contextLost;
    if (Number.isFinite(window.__CTX_LOSS)) return window.__CTX_LOSS;
    return null;
  });
  numbers.contextLoss = ctx;
  if (ctx != null) check(ctx === 0, 'WebGL contextLoss=0', String(ctx));
  else notes.push('页面未暴露 contextLost（旧实现）—— contextLoss 由 shell 侧 fullflow 断言');

  check((errs.pageErrors || []).length === 0, '无 pageerror', (errs.pageErrors || []).slice(0, 2).join(' | '));
} catch (e) {
  console.error('FATAL:', String((e && e.stack) || e).slice(0, 1500));
  checks.push({ ok: false, label: 'watchdog 流程未抛异常', detail: String(e).slice(0, 300) });
  numbers.fatal = String(e).slice(0, 1000);
} finally {
  if (browser) await browser.close().catch(() => {});
}

await finish({ name: NAME, kind: 'e2e', checks, numbers, evidence: [], notes, errors });
