// shell/tools/verify-act1-standalone.mjs —— 确认 act1 独立运行不被外壳启动层修复影响
//
// 背景：外壳在 iframe 内注入 `#start{display:none!important}` + autoStartAct1()。
// 该注入是**运行时 DOM/CSS**，只发生在外壳 iframe 内；本脚本验证双击 act1 自己的
// `index.html`（独立运行）仍然能看到「点击进入」、点击后进入、且没有外壳注入节点。
//
// 经 wrapper：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name shell `
//     -Command "node E:\Integration\shell\tools\verify-act1-standalone.mjs"
import { chromium } from './_playwright.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '..', '..');
const BASE = process.env.SHELL_BASE || 'http://127.0.0.1:8134';
const SHOTDIR = path.join(REPO, 'shell', 'screenshots');
const VIEW = (process.env.SHELL_VIEW || '640x360').split('x').map(Number);
const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const GPU = process.env.GPU || 'd3d11';
const ACT1 = path.join(REPO, 'scenes', 'act1-phone', 'act1-scene', 'index.html');

const build = (() => {
  try {
    const st = fs.statSync(ACT1);
    return { size: st.size, mtime: st.mtime.toISOString(), md5: crypto.createHash('md5').update(fs.readFileSync(ACT1)).digest('hex').toUpperCase() };
  } catch (e) { return { error: String(e) }; }
})();

const args = ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--autoplay-policy=no-user-gesture-required', '--no-sandbox'];
if (GPU === 'swiftshader') args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
else args.push('--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox', '--enable-gpu-rasterization', '--ignore-gpu-blocklist');

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args });
const page = await browser.newPage({ viewport: { width: VIEW[0], height: VIEW[1] }, deviceScaleFactor: 1 });
page.setDefaultTimeout(180000);

const report = { kind: 'act1-standalone', view: VIEW.join('x'), gpu: GPU, build, checks: [], shots: [] };
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
function check(ok, label) {
  report.checks.push({ ok: !!ok, label });
  console.log(`  ${ok ? '✓' : '✗'} ${label}`);
  return !!ok;
}
async function waitFn(desc, fn, timeout = 120000) {
  const t0 = Date.now();
  await page.waitForFunction(fn, null, { timeout, polling: 150 });
  console.log(`    · ${desc} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
}

try {
  console.log(`[act1-standalone] build ${build.size} B / ${build.md5}`);
  await page.goto(`${BASE}/scenes/act1-phone/act1-scene/index.html?r=${Date.now()}`, { waitUntil: 'domcontentloaded' });
  await waitFn('act1 起始层出现（#start.show）', () => {
    const s = document.getElementById('start');
    return !!(s && s.classList.contains('show')) && !!window.__TEST;
  }, 120000);
  const before = await page.evaluate(() => {
    const s = document.getElementById('start');
    const b = document.getElementById('enterBtn');
    const r = b.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      show: s.classList.contains('show'),
      display: getComputedStyle(s).display,
      pe: getComputedStyle(s).pointerEvents,
      hit: hit && (hit.id || hit.className || hit.tagName),
      hitInStart: !!(hit && (hit === s || s.contains(hit))),
      injected: !!document.getElementById('shell-hide-act1-start'),
      iframes: document.querySelectorAll('iframe').length,
    };
  });
  check(before.show && before.display !== 'none' && before.pe === 'auto', `独立运行可见「点击进入」（display=${before.display}, pe=${before.pe}）`);
  check(before.hitInStart, `独立运行进入按钮区域命中起始层（hit=${before.hit}；整层可点）`);
  check(!before.injected && before.iframes === 0, `无外壳注入节点（injected=${before.injected}, iframes=${before.iframes}）`);
  await page.screenshot({ path: path.join(SHOTDIR, '27-act1-standalone-start.png') });
  report.shots.push('shell/screenshots/27-act1-standalone-start.png');

  await page.click('#enterBtn');
  await waitFn('点击后进入（#start.gone）', () => document.getElementById('start').classList.contains('gone'), 60000);
  await page.waitForTimeout(1200);
  const after = await page.evaluate(() => {
    const s = document.getElementById('start');
    return {
      gone: s.classList.contains('gone'),
      display: getComputedStyle(s).display,
      battery: window.__TEST && window.__TEST.story ? +window.__TEST.story.battery.toFixed(2) : null,
      storyStarted: !!(window.__TEST && window.__TEST.story && window.__TEST.story.started),
      injected: !!document.getElementById('shell-hide-act1-start'),
    };
  });
  check(after.gone && !after.injected, `独立运行点击后进入（gone=${after.gone}, injected=${after.injected}）`);
  check(after.storyStarted && after.battery != null && after.battery < 21, `剧情时间已开始（story.started=${after.storyStarted}, battery=${after.battery}）`);
  await page.screenshot({ path: path.join(SHOTDIR, '27-act1-standalone-playing.png') });
  report.shots.push('shell/screenshots/27-act1-standalone-playing.png');
  console.log('  📷 27-act1-standalone-start.png / 27-act1-standalone-playing.png');
} catch (e) {
  console.error('FATAL:', String((e && e.stack) || e).slice(0, 800));
  report.fatal = String(e);
  await page.screenshot({ path: path.join(SHOTDIR, '_act1-standalone-fatal.png') }).catch(() => {});
}

const failed = report.checks.filter((c) => !c.ok);
report.errors = errors;
fs.writeFileSync(path.join(REPO, 'shell', 'verify-act1-standalone.json'), JSON.stringify(report, null, 2));
console.log(`\n[act1-standalone] ${report.checks.length - failed.length}/${report.checks.length} checks | errors=${errors.length} | fatal=${!!report.fatal}`);
for (const f of failed) console.log('  FAIL:', f.label);
await browser.close();
process.exit(failed.length || errors.length || report.fatal ? 1 : 0);
