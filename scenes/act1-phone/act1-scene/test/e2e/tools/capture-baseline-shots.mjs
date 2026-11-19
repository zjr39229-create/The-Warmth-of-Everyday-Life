// capture-baseline-shots.mjs —— 拍 canonical 旧版基线截帧（before/after 对照证据）
//
// 用途：canonical index.html（旧实现，md5 A0361AC7）即将被 Lead 重建覆盖，
// 本脚本在覆盖前用 1280×720 dpr1 dGPU 拍一组状态截帧，存
//   _work/act1-rework/baseline/shots-canonical/
// 并写 manifest.json + index.md（每张的状态/参数/命令/负载）。
//
// 要求（Lead 2026-11-17）：
//   1 出生点 2 HOLD 手持手机 3 USE/QQ 聊天 4 t≈12s 过场后 5 t≈60s 夜间走廊
//   6 t≈100s 低电量 7 撞人瞬间 8 trip 序列 3+1 帧 9 楼梯间
//
// 鲁棒性：旧版在大时间跳转（60→100）时出现过一次 page crash，
//   因此拆成 3 个独立会话（A 前段 / B 低电量+撞人+楼梯+trip / C USE-QQ），
//   每个会话独立 goto，失败重试 1 次；已拍到的图不丢。
//
// 跑法（必须经 wrapper；串行锁 + 6 核亲和）：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name qa-baseline-shots -TimeoutSec 900 `
//     -Command "node scenes/act1-phone/act1-scene/test/e2e/tools/capture-baseline-shots.mjs"
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import { launchTestBrowser, newPage, chromeBaseline, REPO_ROOT, SCENE_ROOT } from '../../_browser.mjs';
import { guardWrapper, fileUrl } from '../_e2e.mjs';

const NAME = 'baseline-canonical-shots';
const cb = guardWrapper(NAME);
const CANONICAL = path.join(SCENE_ROOT, 'index.html');
const OUT = path.join(REPO_ROOT, '_work', 'act1-rework', 'baseline', 'shots-canonical');
const SHOTS = path.join(OUT, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

const md5 = (f) => crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex').toUpperCase();
const buildBefore = { md5: md5(CANONICAL), size: fs.statSync(CANONICAL).size, mtime: fs.statSync(CANONICAL).mtime.toISOString() };

function nvidia() {
  try {
    const line = execSync('nvidia-smi --query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,clocks.sm,power.draw --format=csv,noheader,nounits', { encoding: 'utf8', timeout: 15000 }).trim().split('\n')[0];
    const f = line.split(',').map((s) => s.trim());
    return { name: f[0], utilPct: Number(f[1]), memUsedMiB: Number(f[2]), memTotalMiB: Number(f[3]), tempC: Number(f[4]), smClockMHz: Number(f[5]), powerW: Number(f[6]) };
  } catch (e) { return { error: String(e).slice(0, 200) }; }
}

const manifest = {
  kind: 'baseline-canonical-shots',
  at: new Date().toISOString(),
  purpose: '第一幕旧版（canonical A0361AC7）1280×720 dpr1 基线截帧 —— 重构 before/after 对照',
  canonical: { file: 'scenes/act1-phone/act1-scene/index.html', ...buildBefore },
  env: { chromeBaseline: cb.chromeBaseline, contended: cb.contended, gpuStart: nvidia() },
  shots: [],
  sessions: [],
  failures: [],
};
const failures = manifest.failures;

let browser = null;
let page = null;
let errors = null;
const T0 = Date.now();
const consoleTail = [];

async function shot(name, state, params, note = '') {
  const file = path.join(SHOTS, name + '.png');
  await page.screenshot({ path: file, timeout: 60000 });
  const item = {
    file: path.relative(REPO_ROOT, file).replace(/\\/g, '/'),
    name, state, params, note,
    atMs: Date.now() - T0,
    viewport: { width: 1280, height: 720 }, dpr: 1,
  };
  const i = manifest.shots.findIndex((s) => s.name === name);
  if (i >= 0) manifest.shots[i] = item; else manifest.shots.push(item);
  console.log(`  📷 ${name}.png  [${state}] ${note}`);
  return item;
}

async function gotoBoot(urlExtra = '', settleMs = 1600) {
  page.on('crash', () => console.error('[shots] ⚠ page crash'));
  page.on('console', (m) => { consoleTail.push({ type: m.type(), text: String(m.text()).slice(0, 200) }); if (consoleTail.length > 80) consoleTail.shift(); });
  const url = fileUrl('?dpr=1' + urlExtra + '&r=' + Date.now());
  console.log(`[shots] goto ${url}`);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(() => {
    const s = document.getElementById('start');
    return !!(s && s.classList.contains('show')) && !!(window.__TEST && window.__TEST.ready);
  }, null, { timeout: 180000, polling: 120 });
  await page.click('#enterBtn', { force: true }).catch(() => {});
  await page.waitForTimeout(settleMs);
  await page.evaluate(() => { try { window.__TEST.hideUI(); } catch (e) {} });
}

async function freshPage() {
  if (page && !page.isClosed()) await page.context().close().catch(() => {});
  const np = await newPage(browser, { width: 1280, height: 720, deviceScaleFactor: 1, label: NAME });
  page = np.page;
  errors = np.errors;
  return page;
}

// ---------------- 会话 A：出生点 → HOLD → t≈12 过场 → t≈60 夜 ----------------
async function sessionA() {
  await freshPage();
  await gotoBoot();
  await page.waitForTimeout(1800);

  await shot('01-spawn', 'spawn: 点击进入后站立', { t: '~2s', pitch: 0 }, '起始层隐藏后的第一帧观感');

  await page.evaluate(() => {
    const T = window.__TEST, p = T.player;
    T.setPose(p.pos.x, p.feet, p.pos.z, p.yaw, -0.75);
  });
  await page.waitForTimeout(1200);
  const holdState = await page.evaluate(() => {
    const d = window.__PHONE_IX && window.__PHONE_IX.debug ? window.__PHONE_IX.debug() : null;
    return d ? { phoneIn: d.phoneIn, camShareY: d.camShareY, state: d.state, phoneOpacity: d.phoneOpacity } : null;
  });
  await shot('02-hold', 'HOLD 手持手机（低头）', { pitchDeg: -43, 'phoneIn/camShareY/state': holdState }, 'pitch=-0.75rad 触发手机举到视线内');

  await page.evaluate(() => window.__TEST.story.setTime(11.5));
  await page.waitForTimeout(1300);
  const cutState = await page.evaluate(() => ({
    t: +window.__TEST.story.elapsed.toFixed(2),
    battery: +window.__TEST.story.battery.toFixed(2),
    narrativeState: window.__TEST.narrative.state,
    beat: window.__TEST.narrative.beat,
    unread: window.__TEST.messages ? window.__TEST.messages.unread : null,
  }));
  await shot('04-cutscene-t12', 't≈12s 第一段过场（消息横幅）', cutState, 'story.setTime(11.5) 后等 1.3s');

  await page.evaluate(() => window.__TEST.story.setTime(60));
  await page.waitForTimeout(3400); // 等 45s 过场（2.2s 序列）播完，取干净的夜间走廊
  const nightState = await page.evaluate(() => ({
    t: +window.__TEST.story.elapsed.toFixed(2),
    battery: +window.__TEST.story.battery.toFixed(2),
    sunT: +window.__TEST.story.sunT.toFixed(3),
    clock: window.__TEST.story.clock,
    elev: window.__TEST.env ? +window.__TEST.env.elevation.toFixed(2) : null,
  }));
  await shot('05-night-t60', 't≈60s 入夜走廊', nightState, '午夜曲线中段（暖白→夜）');
}

// ---------------- 会话 B：t≈100 低电量 → 撞人 → 楼梯间 → trip ----------------
async function sessionB() {
  await freshPage();
  await gotoBoot();
  await page.waitForTimeout(1500);

  // 单一跳转到 100s（避免 60→100 连续跳转；旧版会顺序播完 3 段过场后进 FINAL）
  await page.evaluate(() => window.__TEST.story.setTime(100));
  await page.waitForTimeout(7500); // 3 段过场 × ~2.2s + FINAL 稳定
  const lowState = await page.evaluate(() => ({
    t: +window.__TEST.story.elapsed.toFixed(2),
    battery: +window.__TEST.story.battery.toFixed(2),
    sunT: +window.__TEST.story.sunT.toFixed(3),
    clock: window.__TEST.story.clock,
    narrativeState: window.__TEST.narrative.state,
    post: window.__TEST.post ? { binary: window.__TEST.post.binary, sat: window.__TEST.post.satScale } : null,
  }));
  await shot('06-lowbattery-t100', 't≈100s 低电量（黑白化/量化）', lowState, '电量≈2%，观察去饱和与低位深');

  // 撞人：__ACTORS.forceImpact() → +140ms / +560ms
  await page.evaluate(() => { window.__ACTORS.forceImpact(); });
  await page.waitForTimeout(140);
  const impactState = await page.evaluate(() => ({
    t: +window.__TEST.story.elapsed.toFixed(2),
    subs: document.querySelectorAll('#subs .act-sub-hei, #subs .act-sub-song, #act-subs .act-sub-hei').length,
  }));
  await shot('07a-impact-onset', '撞人瞬间（镜头倾斜/手机晃）', impactState, '__ACTORS.forceImpact() +140ms');
  await page.waitForTimeout(420);
  await shot('07b-impact-subtitle', '撞人字幕（黑体大字，压在手机下）', { note: '+560ms' }, '字幕发射后');

  // 楼梯间：ensureStairAhead → setPose 站上楼梯
  const stair = await page.evaluate(() => {
    const T = window.__TEST, w = T.world, p = T.player;
    const dx = -Math.sin(p.yaw), dz = -Math.cos(p.yaw);
    const r = w.ensureStairAhead({ x: p.pos.x, z: p.pos.z, feet: p.feet, dirX: dx, dirZ: dz, maxCols: 3 });
    const q = r && r.targets && r.targets[0];
    if (!q) return null;
    T.setPose(q.x, q.f * 4.2 + 0.05, q.z + 2.0, 0, 0.02);
    return { ...q, floorH: 4.2 };
  });
  manifest.stair = stair;
  await page.waitForTimeout(1200);
  await shot('09a-stairs', '楼梯间（站在楼梯上）', { stair }, 'ensureStairAhead + setPose（与 fullflow #7 同口径）');
  await page.evaluate(() => {
    const T = window.__TEST, p = T.player;
    T.setPose(p.pos.x, p.feet, p.pos.z, p.yaw, -0.55);
  });
  await page.waitForTimeout(900);
  await shot('09b-stairs-lookdown', '楼梯间低头（看台阶）', { pitchDeg: -31.5 }, '手机让位看楼梯');

  // trip 序列：triggerTrip 后按真实时间抓
  const tripT0 = Date.now();
  await page.evaluate(() => window.__TEST.narrative.triggerTrip('qa-baseline-shots'));
  await page.waitForTimeout(180);
  const tripState = await page.evaluate(() => ({ state: window.__TEST.narrative.state, t: +window.__TEST.story.elapsed.toFixed(2) }));
  await shot('08a-trip-fall', 'trip 序列 1/4：失衡/下坠', { ...tripState, sinceTriggerMs: Date.now() - tripT0 }, 'triggerTrip 后 ~180ms');
  await page.waitForTimeout(420);
  await shot('08b-trip-fall2', 'trip 序列 2/4：直落', { sinceTriggerMs: Date.now() - tripT0 }, '~600ms');
  await page.waitForTimeout(450);
  await shot('08c-trip-black', 'trip 序列 3/4：硬切黑（手机剪影）', { sinceTriggerMs: Date.now() - tripT0 }, '~1050ms');
  await page.waitForTimeout(900);
  await shot('08d-trip-ended', 'trip 序列 4/4：结束（全黑/ended）', { sinceTriggerMs: Date.now() - tripT0 }, 'outro 之后');
}

// ---------------- 会话 C：legacy USE/QQ（?phoneUse=e） ----------------
async function sessionC() {
  await freshPage();
  await gotoBoot('&phoneUse=e', 1500);
  // 低头让手机进入 HANDHELD（legacy：Q=升降、E=toggleUse）
  await page.evaluate(() => {
    const T = window.__TEST, p = T.player;
    T.setPose(p.pos.x, p.feet, p.pos.z, p.yaw, -0.65);
  });
  await page.waitForTimeout(900);
  await page.keyboard.press('KeyQ').catch(() => {});
  await page.waitForTimeout(700);
  await page.keyboard.press('KeyE').catch(() => {});
  await page.waitForTimeout(1200);
  let useState = await readUseState();
  if (!useState.using) {
    await page.evaluate(() => { const ph = window.__TEST.phone; if (ph) ph.raiseTarget = 1; });
    await page.waitForTimeout(900);
    await page.evaluate(() => {
      const ph = window.__TEST.phone;
      if (!ph) return;
      if (typeof ph._enterUse === 'function') { try { ph._enterUse({ keepLook: true, silent: true }); return; } catch (e) {} }
      if (typeof ph.toggleUse === 'function') ph.toggleUse();
    });
    await page.waitForTimeout(1200);
    useState = await readUseState();
  }
  console.log(`[shots] USE 状态: ${JSON.stringify({ using: useState.using, raise: useState.raise, use: useState.use })}`);
  await shot('03a-use-qq-home', 'USE 模式 · 手机居中 · QQ 会话列表', { phoneUse: 'e(legacy)', pitchDeg: -37, ...useState }, '?phoneUse=e + 低头 + Q/E');

  const clicked = await page.evaluate(() => {
    const els = [...document.querySelectorAll('.qq-item, .qq-conv, [class*="qq-item"]')];
    if (!els.length) return { ok: false, count: 0 };
    els[0].click();
    return { ok: true, count: els.length, text: (els[0].textContent || '').slice(0, 60) };
  });
  await page.waitForTimeout(1100);
  const chatState = await page.evaluate(() => ({
    chat: !!document.querySelector('.qq-chat'),
    bubbles: document.querySelectorAll('.qq-bubble, .qq-msg, [class*="qq-bubble"]').length,
    title: (document.querySelector('.qq-chat-title') || {}).textContent || null,
  }));
  await shot('03b-qq-chat', 'USE 模式 · QQ 聊天（消息/滑删）', { clicked, ...chatState }, '点击第一个会话');
}

async function readUseState() {
  return page.evaluate(() => {
    const d = window.__PHONE_IX && window.__PHONE_IX.debug ? window.__PHONE_IX.debug() : null;
    const ph = window.__TEST.phone;
    return { debug: d, using: !!(ph && ph._using), raise: ph ? +ph.raise.toFixed(2) : null, use: ph ? +ph._use.toFixed(2) : null };
  });
}

(async () => {
  try {
    browser = await launchTestBrowser();
    manifest.env.gpuProbe = browser.__rendererInfo ? browser.__rendererInfo.renderer : null;

    const sessions = [
      ['A', sessionA, 4, ['01-spawn', '02-hold', '04-cutscene-t12', '05-night-t60']],
      ['B', sessionB, 9, ['06-lowbattery-t100', '07a-impact-onset', '07b-impact-subtitle', '09a-stairs', '09b-stairs-lookdown', '08a-trip-fall', '08b-trip-fall2', '08c-trip-black', '08d-trip-ended']],
      ['C', sessionC, 2, ['03a-use-qq-home', '03b-qq-chat']],
    ];
    for (const [id, fn, expect, names] of sessions) {
      let ok = false;
      for (let attempt = 1; attempt <= 2 && !ok; attempt++) {
        const t = Date.now();
        try {
          await fn();
          const got = names.filter((n) => fs.existsSync(path.join(SHOTS, n + '.png')));
          ok = got.length >= expect;
          manifest.sessions.push({ id, attempt, ok, shots: got.length, expect, ms: Date.now() - t });
          console.log(`[shots] 会话 ${id} #${attempt} ${ok ? 'OK' : 'INCOMPLETE'} (${got.length}/${expect})`);
        } catch (e) {
          console.error(`[shots] 会话 ${id} #${attempt} FAILED: ${String(e).slice(0, 300)}`);
          manifest.sessions.push({ id, attempt, ok: false, error: String(e).slice(0, 500), ms: Date.now() - t });
          failures.push(`会话 ${id} #${attempt}: ${String(e).slice(0, 300)}`);
        }
      }
    }

    manifest.env.gpuEnd = nvidia();
    manifest.env.pageErrors = errors ? errors.pageErrors.length : null;
    manifest.env.consoleErrors = errors ? errors.consoleErrors.length : null;
    manifest.env.consoleTail = consoleTail.slice(-20);
    manifest.buildAfter = { md5: md5(CANONICAL), size: fs.statSync(CANONICAL).size, mtime: fs.statSync(CANONICAL).mtime.toISOString() };
    manifest.canonicalUnchangedDuringRun = manifest.buildAfter.md5 === buildBefore.md5;
    if (!manifest.canonicalUnchangedDuringRun) failures.push('canonical 在抓图期间被重建（md5 变化）——截图可能混版本，需重拍');
    manifest.durationMs = Date.now() - T0;
    manifest.errors = { pageErrors: (errors && errors.pageErrors.slice(0, 5)) || [], consoleErrors: (errors && errors.consoleErrors.slice(0, 5)) || [] };
    manifest.ok = manifest.shots.length >= 15 && manifest.canonicalUnchangedDuringRun;

    fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
    console.log(`[shots] ${manifest.shots.length} 张 → ${OUT}`);
    console.log(`[shots] canonical md5 保持 ${buildBefore.md5} ? ${manifest.canonicalUnchangedDuringRun}`);
  } catch (e) {
    console.error('FATAL:', String((e && e.stack) || e).slice(0, 2000));
    failures.push(String(e).slice(0, 500));
    manifest.ok = false;
    try { manifest.env.gpuEnd = nvidia(); fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({ ...manifest, failures }, null, 2)); } catch (_) {}
  } finally {
    if (browser) await browser.close().catch(() => {});
  }

  // ---------------- index.md ----------------
  const md = [];
  md.push('# 第一幕旧版基线截帧（canonical A0361AC7）');
  md.push('');
  md.push('> 用途：重构 before/after 对照。canonical 已被 Lead 重建覆盖后，这是旧实现唯一留档。');
  md.push(`> 抓拍时间：${manifest.at}`);
  md.push(`> canonical：\`${manifest.canonical.file}\` md5=\`${manifest.canonical.md5}\` size=${manifest.canonical.size} mtime=${manifest.canonical.mtime}`);
  md.push(`> 视口：1280×720 dpr1 / GPU：${manifest.env.gpuProbe || '—'}`);
  md.push(`> chrome 基线=${manifest.env.chromeBaseline} / contended=${manifest.env.contended} / 抓图耗时=${((manifest.durationMs || 0) / 1000).toFixed(1)}s`);
  md.push(`> GPU 起跑：util=${manifest.env.gpuStart?.utilPct}% mem=${manifest.env.gpuStart?.memUsedMiB}/${manifest.env.gpuStart?.memTotalMiB}MiB temp=${manifest.env.gpuStart?.tempC}°C smClk=${manifest.env.gpuStart?.smClockMHz}MHz`);
  md.push(`> GPU 结束：util=${manifest.env.gpuEnd?.utilPct}% mem=${manifest.env.gpuEnd?.memUsedMiB}MiB temp=${manifest.env.gpuEnd?.tempC}°C`);
  md.push(`> 失败：${failures.length ? failures.join('；') : '无'}`);
  md.push('');
  md.push('## 截图清单');
  md.push('');
  md.push('| # | 文件 | 状态 | 参数 | 备注 |');
  md.push('|---|---|---|---|---|');
  const order = ['01-spawn', '02-hold', '03a-use-qq-home', '03b-qq-chat', '04-cutscene-t12', '05-night-t60', '06-lowbattery-t100', '07a-impact-onset', '07b-impact-subtitle', '08a-trip-fall', '08b-trip-fall2', '08c-trip-black', '08d-trip-ended', '09a-stairs', '09b-stairs-lookdown'];
  const byName = new Map(manifest.shots.map((s) => [s.name, s]));
  order.forEach((n, i) => {
    const s = byName.get(n);
    if (s) md.push(`| ${i + 1} | [${s.name}.png](shots/${s.name}.png) | ${s.state} | \`${JSON.stringify(s.params).slice(0, 160)}\` | ${s.note || ''} |`);
    else md.push(`| ${i + 1} | ${n}.png（缺失） | — | — | 该会话失败，见 manifest.failures |`);
  });
  md.push('');
  md.push('## 复现命令');
  md.push('');
  md.push('```pwsh');
  md.push('pwsh -File E:\\Integration\\_work\\tools\\run-browser-test.ps1 -Name qa-baseline-shots -TimeoutSec 900 `');
  md.push('  -Command "node scenes/act1-phone/act1-scene/test/e2e/tools/capture-baseline-shots.mjs"');
  md.push('```');
  md.push('');
  md.push('## 说明');
  md.push('');
  md.push('- 分 3 个独立会话（A 前段 / B 低电量+撞人+楼梯+trip / C USE-QQ），每会话失败自动重试 1 次（旧版在 60→100 连续跳转时曾 page crash）。');
  md.push('- 会话 C 用 `?phoneUse=e`（旧版 Q/E 调试开关）：低头 + Q 举起 + E 进 USE → QQ 会话列表 → 点击会话进聊天。');
  md.push('- 时间跳转用旧 `__TEST.story.setTime(sec)`；撞人用 `__ACTORS.forceImpact()`；trip 用 `__TEST.narrative.triggerTrip()`（与 fullflow 同口径）。');
  md.push('- trip 四帧按真实时间抓：~180ms / ~600ms / ~1050ms / ~1950ms（旧版 trip 预设 ~1.7s）。');
  md.push('- 截图均为 `page.screenshot` 视口原图（1280×720 PNG，dpr1，未缩放）。');
  md.push('');
  if (failures.length) { md.push('## ⚠ 失败'); md.push(''); for (const f of failures) md.push('- ' + f); }
  fs.writeFileSync(path.join(OUT, 'index.md'), md.join('\n'));
  console.log(`[shots] index -> ${path.join(OUT, 'index.md')}`);
  process.exit(manifest.ok ? 0 : 1);
})().catch((e) => { console.error('FATAL-IIFE', e); process.exit(1); });
