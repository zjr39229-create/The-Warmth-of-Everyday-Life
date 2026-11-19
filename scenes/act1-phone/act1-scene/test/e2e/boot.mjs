// e2e-boot：启动链路（standalone file://）
//
// 覆盖：加载 → 「点击进入」可见可点 → 真实点击 → 时间轴开始（story.started / clock.t）→
//       电量下降 → rAF 在推进（帧数 3 次采样不冻结）→ #boot 最终不可见 → 无 pageerror。
// 对应：SH-05 / SH-02 / PF-11 / XC-07（standalone file:// 可直开）；设计 v2 A1/A12 前置。
//
// 跑法（必须经 wrapper）：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name qa-boot `
//     -Command "node scenes/act1-phone/act1-scene/test/e2e/boot.mjs"
import { launchTestBrowser } from '../_browser.mjs';
import {
  guardWrapper, bootStandalone, makeChecks, saveShot, finish, canonicalBuildInfo, fileUrl, newPage,
} from './_e2e.mjs';

const NAME = 'e2e-boot';
const cb = guardWrapper(NAME);
const build = canonicalBuildInfo();
const { checks, check } = makeChecks();
const numbers = { build: build.md5, buildSize: build.size, chromeBaseline: cb.chromeBaseline, contended: cb.contended };
const evidence = [];
const notes = [];
let browser = null;
let errors = null;

try {
  browser = await launchTestBrowser();
  numbers.renderer = browser.__rendererInfo ? browser.__rendererInfo.renderer : null;
  const { page, errors: errs } = await newPage(browser, { width: 1280, height: 720, label: NAME });
  errors = errs;

  const boot = await bootStandalone(page, { url: fileUrl('?dpr=1&r=' + Date.now()), settleMs: 800 });
  numbers.bootMs = boot.bootMs;
  numbers.ready = boot.before.ready;

  check(boot.before.show, '起始层 #start 带 .show 且可见', `display=${boot.before.display} pe=${boot.before.pointerEvents}`);
  check(!!boot.before.enterBtn && !boot.before.enterDisabled, '#enterBtn 存在且未 disabled', `disabled=${boot.before.enterDisabled}`);
  check(boot.before.hitInStart, '进入按钮区域命中起始层（elementFromPoint）');
  check(!boot.before.injected, 'standalone 无外壳注入节点（#shell-hide-act1-start 不存在）');
  check(boot.bootMs < 20000, '就绪耗时 < 20s（历史 5–7s）', `${boot.bootMs}ms`);

  // 点击后：时间轴开始 + 电量下降
  check(boot.started.started, '点击进入后时间轴开始（story.started / clock.t>0）', JSON.stringify({ started: boot.started.started, battery: boot.started.battery }));
  const b0 = boot.started.battery;
  await page.waitForTimeout(2200);
  const after = await page.evaluate(() => {
    const st = window.__TEST && window.__TEST.story;
    const clk = window.__TEST && window.__TEST.clock;
    const start = document.getElementById('start');
    const bootEl = document.getElementById('boot');
    const bootStyle = bootEl ? getComputedStyle(bootEl) : null;
    return {
      battery: st && Number.isFinite(st.battery) ? st.battery : null,
      elapsed: st ? st.elapsed : (clk ? clk.t : null),
      frames: (window.__TEST && window.__TEST.frames) || 0,
      startGone: !!(start && (start.classList.contains('gone') || getComputedStyle(start).display === 'none')),
      bootHidden: !bootEl || bootStyle.display === 'none' || (bootEl.classList.contains('gone') && parseFloat(bootStyle.opacity) < 0.05),
      dom: ['view', 'phone', 'start', 'boot', 'enterBtn'].filter((id) => !!document.getElementById(id)),
    };
  });
  numbers.battery = { before: b0, after: after.battery };
  numbers.elapsed = after.elapsed;
  check(after.battery != null && b0 != null && after.battery < b0, '电量随时间下降', `${b0} → ${after.battery}`);
  check(after.startGone, '点击后起始层隐藏（#start.gone / display:none）');
  check(after.bootHidden, '#boot 最终不可见（contract §11）');
  check(after.dom.length === 5, 'DOM 契约节点齐全（#view/#phone/#start/#boot/#enterBtn）', after.dom.join(','));

  // rAF 看门狗：3 次采样帧数必须增长（不是只看 pageerror=0）
  const samples = [];
  for (let i = 0; i < 4; i++) {
    samples.push(await page.evaluate(() => (window.__TEST && window.__TEST.frames) || 0));
    await page.waitForTimeout(500);
  }
  numbers.frameSamples = samples;
  const stagnant = [];
  for (let i = 1; i < samples.length; i++) if (samples[i] <= samples[i - 1]) stagnant.push(i);
  check(stagnant.length === 0, 'rAF 在推进（4 次采样帧数严格增长）', samples.join(' → '));

  // pageerror：采集器 + 页面自报两路都要空
  const selfErrors = await page.evaluate(() => (window.__TEST && Array.isArray(window.__TEST.pageErrors) ? window.__TEST.pageErrors.length : null));
  numbers.selfPageErrors = selfErrors;
  check((errs.pageErrors || []).length === 0, '无 pageerror（Playwright 采集）', (errs.pageErrors || []).slice(0, 2).join(' | '));
  if (selfErrors != null) check(selfErrors === 0, '__TEST.pageErrors 为空', String(selfErrors));
  check((errs.consoleErrors || []).length === 0, '无 console.error', (errs.consoleErrors || []).slice(0, 2).join(' | '));

  evidence.push(await saveShot(page, 'boot-01-start.png'));
  await page.evaluate(() => { const s = document.getElementById('start'); if (s && !s.classList.contains('gone')) s.classList.add('gone'); }).catch(() => {});
  evidence.push(await saveShot(page, 'boot-02-playing.png'));
} catch (e) {
  console.error('FATAL:', String((e && e.stack) || e).slice(0, 1500));
  checks.push({ ok: false, label: 'boot 流程未抛异常', detail: String(e).slice(0, 300) });
  numbers.fatal = String(e).slice(0, 1000);
} finally {
  if (browser) await browser.close().catch(() => {});
}

await finish({ name: NAME, kind: 'e2e', checks, numbers, evidence, notes, errors });
