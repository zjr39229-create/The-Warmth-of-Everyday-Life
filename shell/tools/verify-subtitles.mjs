// shell/tools/verify-subtitles.mjs —— "两套字幕同框"验收（第一幕 hei 场景内层 vs 外壳 song 层）
//
// 同一张画面里同时发射：
//   · 第一幕：act1 自己的 Subtitles 实例（场景内 #act-subs，z=3，黑体 hei）—— 走 act1 真实实例，不新造层
//   · 外壳  ：shell.js 的 SubtitleLayer（#shell-subs，song 宋体）—— 与第一幕同一份 shared/subtitle-core.js
//
// 断言：
//   1) 两个层都存在且 class 分别是 act-sub-hei / act-sub-song（同一份 core 的产物）
//   2) 两次采样的 transform/opacity/filter 都在变化（逐帧驱动，不是 CSS transition）
//   3) 两边的 font-family / 字号曲线来自同一张 STYLES（记录数值供 parity 对照）
//   4) 同 id 重发不叠行（外壳层）
//   5) 层序：#subtitle(z=20) 在 #wash(z=30) 之下
//
// 经 wrapper：pwsh -File ...run-browser-test.ps1 -Name shell -TimeoutSec 600 `
//   -Command "node E:\Integration\shell\tools\verify-subtitles.mjs"
import { chromium } from './_playwright.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '..', '..');
const BASE = process.env.SHELL_BASE || 'http://127.0.0.1:8134';
const SHOTDIR = path.resolve(here, '..', 'screenshots');
const VIEW = (process.env.SHELL_VIEW || '640x360').split('x').map(Number);
const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const GPU = process.env.GPU || 'd3d11';
const ACT1 = path.join(REPO, 'scenes', 'act1-phone', 'act1-scene', 'index.html');

const build = (() => {
  try {
    const st = fs.statSync(ACT1);
    return { size: st.size, mtime: st.mtime.toISOString(), md5: crypto.createHash('md5').update(fs.readFileSync(ACT1)).digest('hex').toUpperCase() };
  } catch (e) {
    return { error: String(e) };
  }
})();

const args = [
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  '--autoplay-policy=no-user-gesture-required', '--no-sandbox',
];
if (GPU === 'swiftshader') args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
else args.push('--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox', '--enable-gpu-rasterization', '--ignore-gpu-blocklist');

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args });
const ctx = await browser.newContext({ viewport: { width: VIEW[0], height: VIEW[1] }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.setDefaultTimeout(180000);

const report = { kind: 'subtitle-parity-visual', view: VIEW.join('x'), gpu: GPU, build, checks: [], samples: {}, shots: [] };
const errors = [];
page.on('pageerror', (e) => { const s = String(e && e.stack || e); if (!/(act1-scene|act2-runtime|act3-splat)/.test(s)) errors.push(s); });
page.on('console', (m) => { if (m.type() === 'error' && !/WebGLProgram|useProgram|shader|Failed to load|GL Driver/i.test(m.text())) errors.push(m.text()); });

function check(ok, label) {
  report.checks.push({ ok: !!ok, label });
  console.log(`  ${ok ? '✓' : '✗'} ${label}`);
  return !!ok;
}
function strokeWidth(l) { const m = String((l && l.textStroke) || '').match(/^([\\d.]+)px/); return m ? +m[1] : 0; }
function colorLuma(c) {
  const m = String(c || '').match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const [r, g, b] = m[1].split(',').map(Number);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}
async function waitFor(desc, fn, timeout = 120000) {
  const t0 = Date.now();
  await page.waitForFunction(fn, null, { timeout, polling: 120 });
  console.log(`    · ${desc} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
}
async function readLines() {
  return page.evaluate(() => {
    const shellRoot = document.querySelector('#shell-subs');
    const lines = [...(shellRoot ? shellRoot.querySelectorAll('.act-sub-line') : [])].map((el) => ({
      cls: el.className,
      text: el.textContent,
      transform: el.style.transform,
      opacity: el.style.opacity,
      filter: el.style.filter,
      color: getComputedStyle(el).color,
      textShadow: getComputedStyle(el).textShadow,
      textStroke: getComputedStyle(el).webkitTextStroke || getComputedStyle(el).textStroke || '',
      render: el.dataset.render || null,
      fontFamily: getComputedStyle(el).fontFamily,
      fontWeight: getComputedStyle(el).fontWeight,
      fontSize: getComputedStyle(el).fontSize,
    }));
    const zSub = document.querySelector('#subtitle') ? getComputedStyle(document.querySelector('#subtitle')).zIndex : null;
    const zWash = document.querySelector('#wash') ? getComputedStyle(document.querySelector('#wash')).zIndex : null;
    const f = document.querySelector('#frame-act1');
    let act1 = null;
    try {
      const doc = f.contentDocument;
      const root = doc.querySelector('#act-subs');
      const al = root ? [...root.querySelectorAll('.act-sub-line')] : [];
      act1 = al.map((el) => ({
        cls: el.className, text: el.textContent,
        transform: el.style.transform, opacity: el.style.opacity, filter: el.style.filter,
        color: getComputedStyle(el).color,
        textShadow: getComputedStyle(el).textShadow,
        textStroke: getComputedStyle(el).webkitTextStroke || getComputedStyle(el).textStroke || '',
        render: el.dataset.render || null,
        fontFamily: getComputedStyle(el).fontFamily, fontWeight: getComputedStyle(el).fontWeight,
        fontSize: getComputedStyle(el).fontSize,
        rootId: root.id,
      }));
    } catch (e) { act1 = 'err:' + e; }
    return { lines, zSub, zWash, act1 };
  });
}

try {
  console.log(`[verify-subtitles] build: ${build.size} B / md5 ${build.md5} / ${build.mtime}`);
  await page.goto(`${BASE}/shell/index.html?autostart=1&r=${Date.now()}`, { waitUntil: 'domcontentloaded' });
  await waitFor('act1 ready', () => {
    const s = window.Shell && Shell.snapshot();
    const card = document.getElementById('startcard');
    return s && s.current === 'act1' && s.entries.some((e) => e.id === 'act1' && e.ready) && card && getComputedStyle(card).display === 'none';
  });
  await page.waitForTimeout(500);

  const f1 = page.frames().find((f) => /act1-scene/.test(f.url()));
  if (!f1) throw new Error('找不到 act1 iframe');
  const started = await f1.evaluate(() => {
    const s = document.getElementById('start');
    if (!s) return true;
    const cs = getComputedStyle(s);
    return cs.display === 'none' || cs.opacity === '0' || s.classList.contains('gone');
  });
  if (!started) {
    try { await f1.click('#enterBtn', { timeout: 15000 }); }
    catch (e) { await f1.evaluate(() => document.getElementById('enterBtn')?.click()); }
  }
  await page.waitForTimeout(2600);

  const core = await page.evaluate(() => ({ version: Shell.subtitleCoreVersion, styles: Object.keys(Shell.subtitleStyles) }));
  check(core.version === '1.1.0' && core.styles.includes('hei') && core.styles.includes('song'), `外壳字幕 core=${core.version} styles=${core.styles.join('/')}（新版：无描边/明度自适应/降速）`);

  // 外壳层：song 宋体（屏幕上 1/3）
  await page.evaluate((v) => {
    Shell.subtitle({
      style: 'song',
      text: '晚上吃夜宵来不来？',
      life: 6000,
      screenPos: { x: v[0] / 2, y: v[1] * 0.28 },
    });
  }, VIEW);
  // 第一幕：hei 黑体（场景内层，用 act1 自己的 Subtitles 实例与核心曲线）
  const act1Emit = await f1.evaluate((v) => {
    const subs = window.__ACTORS && window.__ACTORS.subtitles;
    if (!subs) return { ok: false, reason: 'no __ACTORS.subtitles' };
    subs.emit({ text: '你 在 看 什 么', screen: { x: v[0] / 2, y: v[1] * 0.68 }, style: 'hei', life: 6 });
    return { ok: true, rootId: subs.root && subs.root.id, cls: subs.constructor && subs.constructor.name };
  }, VIEW);
  check(act1Emit.ok, `第一幕 hei 发射（${JSON.stringify(act1Emit)}）`);

  await page.waitForTimeout(320);
  const s1 = await readLines();
  report.samples.t320 = s1;
  const shell1 = s1.lines[0];
  const act11 = Array.isArray(s1.act1) ? s1.act1[0] : null;
  check(!!shell1 && /act-sub-song/.test(shell1.cls), `外壳层存在 song 行（${shell1 ? shell1.text : '无'}）`);
  check(!!act11 && /act-sub-hei/.test(act11.cls), `第一幕层存在 hei 行（${act11 ? act11.text : '无'}）`);
  check(s1.zSub === '20' && s1.zWash === '30', `层序 #subtitle(z=${s1.zSub}) < #wash(z=${s1.zWash})`);

  // 用户硬指令 1：无描边/无阴影（he i/song 两套都要）
  const noStroke = (l) => !!l && (!l.textShadow || l.textShadow === 'none') && strokeWidth(l) === 0;
  check(noStroke(shell1) && noStroke(act11), `无描边/无阴影（song shadow=${shell1 && shell1.textShadow} stroke=${shell1 && shell1.textStroke}；hei shadow=${act11 && act11.textShadow} stroke=${act11 && act11.textStroke}）`);

  // 亮背景（act1 白天）可读性：外壳 song 默认 luma 采样（act1=0.72）→ 深色字；截图 19b
  const brightLuma = colorLuma(shell1 && shell1.color);
  check(brightLuma != null && brightLuma < 0.5, `亮背景自动深色字（color=${shell1 && shell1.color}, luma=${brightLuma == null ? '?' : brightLuma.toFixed(2)}）`);
  await page.screenshot({ path: path.join(SHOTDIR, '19b-subtitles-bright.png') });
  report.shots.push(path.join(SHOTDIR, '19b-subtitles-bright.png'));
  console.log('  📷 19b-subtitles-bright.png（亮底：深色字）');

  // 逐帧驱动：约 300ms 后再采样，transform/opacity/filter 应有变化
  await page.waitForTimeout(300);
  const s2 = await readLines();
  report.samples.t620 = s2;
  const shell2 = s2.lines[0];
  const act12 = Array.isArray(s2.act1) ? s2.act1[0] : null;
  const shellMoving = shell1 && shell2 && (shell1.transform !== shell2.transform || shell1.opacity !== shell2.opacity || shell1.filter !== shell2.filter);
  const act1Moving = act11 && act12 && (act11.transform !== act12.transform || act11.opacity !== act12.opacity || act11.filter !== act12.filter);
  check(!!shellMoving, '外壳 song 行在逐帧变化（transform/opacity/filter）');
  check(!!act1Moving, '第一幕 hei 行在逐帧变化（transform/opacity/filter）');
  report.parity = {
    shell: { cls: shell1 && shell1.cls, fontFamily: shell1 && shell1.fontFamily, fontWeight: shell1 && shell1.fontWeight, fontSize: shell1 && shell1.fontSize },
    act1: act11 ? { cls: act11.cls, fontFamily: act11.fontFamily, fontWeight: act11.fontWeight, fontSize: act11.fontSize, rootId: act11.rootId } : null,
  };

  // 同 id 重发不叠行（外壳层）
  const before = await page.evaluate(() => document.querySelectorAll('#shell-subs .act-sub-line').length);
  await page.evaluate(() => {
    Shell.subtitle({ style: 'song', text: '同 id 第一版', id: 'replace-test', life: 5000, screenPos: { x: 200, y: 300 } });
    Shell.subtitle({ style: 'song', text: '同 id 第二版', id: 'replace-test', life: 5000, screenPos: { x: 200, y: 300 } });
  });
  await page.waitForTimeout(100);
  const after = await page.evaluate(() => ({
    total: document.querySelectorAll('#shell-subs .act-sub-line').length,
    texts: [...document.querySelectorAll('#shell-subs .act-sub-line')].map((el) => el.textContent),
  }));
  const flat = (t) => String(t).replace(/[\s\u00a0]/g, '');
  check(after.total === before + 1 && after.texts.some((t) => flat(t).includes('同id第二版')), `同 id 重发替换旧行（${before}→${after.total}）`);
  await page.evaluate(() => Shell.clearSubtitles());

  // 同框截图：锁住 act1 的后期 fade（fadeLock 才不会被淡入逻辑拉回 1），把场景压暗；
  // 场景内字幕是 DOM（不受 post 影响），外壳字幕在覆盖层——两者都能在同帧看清。
  await f1.evaluate(() => {
    try {
      const T = window.__TEST;
      if (T.post) {
        T.post.fadeLock = true;
        T.post.fade = 0.2;
      }
    } catch (e) { /* 老构建没有 post.fade */ }
  });
  await page.waitForTimeout(700);
  // 同框截图：song 放中上、hei 放中下，两层同一帧（场景已压暗）
  await page.evaluate((v) => {
    Shell.clearSubtitles();
    Shell.subtitle({ style: 'song', text: '夜宵来不来', life: 8000, screenPos: { x: v[0] / 2, y: v[1] * 0.28 }, tone: 'light' });
  }, VIEW);
  await f1.evaluate((v) => {
    const subs = window.__ACTORS && window.__ACTORS.subtitles;
    if (subs) { subs.clear(); subs.emit({ text: '你 在 看 什 么', screen: { x: v[0] / 2, y: v[1] * 0.66 }, style: 'hei', life: 8 }); }
  }, VIEW);
  await page.waitForTimeout(950);
  await page.screenshot({ path: path.join(SHOTDIR, '19-subtitles-frame.png') });
  report.shots.push(path.join(SHOTDIR, '19-subtitles-frame.png'));
  console.log('  📷 19-subtitles-frame.png');

  // 暗背景可读性：同一套 core，luma 采样 0.18 → 浅色字；同帧 hei/song 都无描边
  const sDark = await readLines();
  report.samples.dark = sDark;
  const darkShell = sDark.lines[0];
  const darkAct1 = Array.isArray(sDark.act1) ? sDark.act1[0] : null;
  const darkLuma = colorLuma(darkShell && darkShell.color);
  check(darkLuma != null && darkLuma > 0.5, `暗背景浅色字（tone:light 显式；color=${darkShell && darkShell.color}, luma=${darkLuma == null ? '?' : darkLuma.toFixed(2)}）`);
  const noStrokeDark = (l) => !!l && (!l.textShadow || l.textShadow === 'none') && strokeWidth(l) === 0;
  check(noStrokeDark(darkShell) && noStrokeDark(darkAct1), `暗底同帧无描边/无阴影（暗底 song=${darkShell && darkShell.render}, hei=${darkAct1 && darkAct1.render}）`);

  // 切到第二幕（夜市暗底）验证"auto 明度自适应"：shell luma 采样 act2=0.18 → 浅色字
  await page.evaluate(() => Shell.go('act2', { to: 'black', duration: 400, hold: 0 }));
  await page.waitForFunction(() => {
    const s = window.Shell && Shell.snapshot();
    return s && s.current === 'act2' && s.entries.some((e) => e.id === 'act2' && e.ready);
  }, null, { timeout: 90000 });
  await page.waitForTimeout(700);
  await page.evaluate((v) => {
    Shell.clearSubtitles();
    Shell.subtitle({ style: 'song', text: '夜市暗底浅字', life: 6000, screenPos: { x: v[0] / 2, y: v[1] * 0.5 } });
  }, VIEW);
  await page.waitForTimeout(700);
  const sAct2 = await readLines();
  report.samples.act2 = sAct2;
  const act2Line = sAct2.lines[0];
  const act2Luma = colorLuma(act2Line && act2Line.color);
  check(act2Luma != null && act2Luma > 0.5, `act2 暗底 auto 浅色字（color=${act2Line && act2Line.color}, luma=${act2Luma == null ? '?' : act2Luma.toFixed(2)}, render=${act2Line && act2Line.render}）`);
  check(noStrokeDark(act2Line), `act2 暗底无描边/无阴影（shadow=${act2Line && act2Line.textShadow}, stroke=${act2Line && act2Line.textStroke}）`);
  await page.screenshot({ path: path.join(SHOTDIR, '19c-subtitles-dark.png') });
  report.shots.push(path.join(SHOTDIR, '19c-subtitles-dark.png'));
  console.log('  📷 19c-subtitles-dark.png（act2 暗底：浅色字）');
} catch (e) {
  console.error('FATAL:', String(e && e.stack ? e.stack : e).slice(0, 700));
  report.fatal = String(e);
  await page.screenshot({ path: path.join(SHOTDIR, '_subtitles-fatal.png') }).catch(() => {});
}

const failed = report.checks.filter((c) => !c.ok);
report.errors = errors;
fs.writeFileSync(path.join(REPO, 'shell', 'verify-subtitles.json'), JSON.stringify(report, null, 2));
console.log(`\n[verify-subtitles] checks ${report.checks.length - failed.length}/${report.checks.length} passed | shellErrors=${errors.length} | fatal=${!!report.fatal}`);
for (const f of failed) console.log('  FAIL:', f.label);
for (const e of errors.slice(0, 10)) console.log('  ERR:', e);

await browser.close();
process.exit(failed.length || errors.length || report.fatal ? 1 : 0);
