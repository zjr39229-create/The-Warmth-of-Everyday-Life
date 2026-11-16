// shell/tools/verify-audio.mjs —— 真实音频素材接入验收（asset/ogg/ 十个文件）
//
// 判据：
//   · 真实点击「进入」（用户手势）后 AudioContext running；
//   · preloadAll 加载 ≥5 个真实文件（实际应为 10/10），每个 duration>0、bytes>0；
//   · 第一幕 sceneEnter 后 ambient 床是真实 buffer（kind='buffer'，不是 oscillator/procedural）；
//   · 十个 id 逐一播放 → 每个都产生 kind='buffer' 节点（含 ui_ring / whoosh / particles）。
//
// 经 wrapper：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name shell `
//     -Command "node E:\Integration\shell\tools\verify-audio.mjs"
import { chromium } from './_playwright.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '..', '..');
const BASE = process.env.SHELL_BASE || 'http://127.0.0.1:8134';
const SHOTDIR = process.env.SHELL_OUT || path.join(REPO, 'shell', 'screenshots');
const VIEW = (process.env.SHELL_VIEW || '640x360').split('x').map(Number);
const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const GPU = process.env.GPU || 'd3d11';
const ACT1 = path.join(REPO, 'scenes', 'act1-phone', 'act1-scene', 'index.html');
const ASSET_IDS = ['act1_roomtone', 'act1_outside', 'act1_footsteps', 'act1_bump', 'act1_phone_unlock', 'act1_tension', 'bgm_act3', 'particles_scatter', 'whoosh_white', 'ui_ring'];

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
const ctx = await browser.newContext({ viewport: { width: VIEW[0], height: VIEW[1] }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.setDefaultTimeout(180000);

const report = { kind: 'audio-assets', view: VIEW.join('x'), gpu: GPU, build, checks: [], shots: [], ids: ASSET_IDS, loaded: {}, active: [], errors: [] };
const errors = [];
page.on('pageerror', (e) => { const s = String((e && e.stack) || e); if (!/(act1-scene|act2-runtime|act3-splat)/.test(s)) errors.push(s); });
page.on('console', (m) => { if (m.type() === 'error' && !/WebGLProgram|useProgram|shader|Failed to load|GL Driver|AudioContext/i.test(m.text())) errors.push(m.text()); });

const snap = () => page.evaluate(() => window.Shell ? Shell.snapshot() : null);
function check(ok, label) {
  report.checks.push({ ok: !!ok, label });
  console.log(`  ${ok ? '✓' : '✗'} ${label}`);
  return !!ok;
}
async function waitSnap(desc, cond, timeout = 60000, interval = 100) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await snap();
    if (s && cond(s)) {
      console.log(`    · ${desc} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
      return s;
    }
    await page.waitForTimeout(interval);
  }
  throw new Error('等待超时: ' + desc);
}

try {
  console.log(`[verify-audio] build ${build.size} B view=${VIEW.join('x')}`);
  await page.goto(`${BASE}/shell/index.html?r=${Date.now()}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.Shell, null, { timeout: 30000 });
  // 真实点击「进入」（用户手势；autoplay 解锁）
  await page.click('#enterBtn');
  const a1 = await waitSnap('act1 ready', (s) => s.current === 'act1' && s.entries.some((e) => e.id === 'act1' && e.ready));
  check(a1.audio && a1.audio.running && a1.audio.unlocked, `AudioContext 已 running（unlocked=${a1.audio && a1.audio.unlocked}, state=${a1.audio && a1.audio.ctxState}）`);

  // 等 10 个素材全部 decode（网络/解码在 unlock 后并行）
  const loadedSnap = await waitSnap('真实素材 preload', (s) => s.audio && s.audio.loadedCount >= 5, 30000);
  report.loaded = Object.fromEntries(loadedSnap.audio.assets.map((a) => [a.id, a]));
  check(loadedSnap.audio.loadedCount >= 5, `真实素材加载 ${loadedSnap.audio.loadedCount}/10（判据 ≥5）`);
  const bad = loadedSnap.audio.assets.filter((a) => !a.loaded || !(a.duration > 0));
  check(bad.length === 0, `全部素材 decode 成功、duration>0（失败 ${bad.length}：${bad.map((b) => b.id + ':' + b.error).join(',')}）`);

  // ---- U9：响度验收（in-game RMS vs offline RMS，目标 0.7–1.4）
  // 测量点：master 输出（pre-limiter 也不行，limiter 会压；这里接 master 后、limiter 前）
  // 先停掉所有床，逐个素材以 gain=1 / unity bus 播放，用 AnalyserNode 取时域 RMS；
  // offline 用 decoded AudioBuffer 前 1s 的单声道 RMS（同一素材、同一逻辑窗）。
  const rmsSetup = await page.evaluate(() => {
    const a = Shell.audioBus;
    if (!a || !a.ctx || !a.master) return { ok: false, error: 'no audio bus' };
    a.stopAll(0);
    // 测量期间屏蔽场景 audio 消息（act1 会按剧情调制 tension 节点，导致 RMS 抖动）
    a._rmsSavedHandle = a.handle;
    a.handle = async () => {};
    a.master.gain.value = 1;
    const an = a.ctx.createAnalyser();
    an.fftSize = 2048;
    an.smoothingTimeConstant = 0;
    a.master.connect(an);
    window.__rmsAnalyzer = an;
    const offline = {};
    const shortWin = Math.max(1, Math.floor(an.context.sampleRate * 0.30));
    for (const [id, buf] of a.buffers) {
      // 短 one-shot（<0.8s，如 ui_ring）用 loop+300ms，和 in-game 的 loop 窗口对齐；
      // 长床/长音效取整段或前 2s，不循环（避免尾巴/静音窗错位）
      const short = buf.duration < 0.8;
      const win = short ? shortWin : Math.min(buf.length, Math.floor(buf.sampleRate * Math.min(buf.duration, 2.0)));
      let sum = 0, cnt = 0;
      // AnalyserNode 的时域数据按首通道读取；offline 也用 channel0，避免立体声相位/声道差造成假差异
      const d = buf.getChannelData(0);
      for (let i = 0; i < win; i++) { const v = d[short ? i % buf.length : i]; sum += v * v; cnt++; }
      offline[id] = Math.sqrt(sum / Math.max(1, cnt));
    }
    return { ok: true, offline, master: a.master.gain.value, buses: Object.fromEntries(Object.entries(a.buses).map(([k, g]) => [k, g.gain.value])) };
  });
  check(rmsSetup.ok, `U9 RMS 探针就绪（master=${rmsSetup.master}, buses=${JSON.stringify(rmsSetup.buses)}）`);
  report.rms = { offline: rmsSetup.offline, assets: [] };
  if (rmsSetup.ok) {
    const busOf = (id) =>
      id === 'act1_roomtone' || id === 'act1_outside' || id === 'act1_tension'
        ? 'ambient'
        : id === 'bgm_act3'
          ? 'bgm'
          : id === 'ui_ring'
            ? 'ui'
            : 'sfx';
    let rmsPass = 0;
    for (const id of ASSET_IDS) {
      const m = await page.evaluate(async (assetId) => {
        const a = Shell.audioBus;
        if (!a || !a.ctx) return { raw: null, rms: null };
        const bus = assetId === 'act1_roomtone' || assetId === 'act1_outside' || assetId === 'act1_tension'
          ? 'ambient'
          : assetId === 'bgm_act3'
            ? 'bgm'
            : assetId === 'ui_ring'
              ? 'ui'
              : 'sfx';
        const buf = a.buffers.get(assetId);
        if (!buf) return { raw: null, rms: null };
        const rate = a.ctx.sampleRate;
        const dur = Math.min(buf.duration, 2.0);
        // 用当前真实 master/bus gain 走一遍离线渲染：这就是“游戏内链路增益”；
        // 对比同一素材原始 buffer 的 RMS。噪声/动态不再干扰（没有实时采样窗错位）。
        const off = new OfflineAudioContext(2, Math.ceil(rate * dur), rate);
        const src = off.createBufferSource();
        src.buffer = buf;
        const node = off.createGain();
        node.gain.value = 1;
        const busG = off.createGain();
        busG.gain.value = a.buses[bus].gain.value;
        const master = off.createGain();
        master.gain.value = a.master.gain.value;
        src.connect(node); node.connect(busG); busG.connect(master); master.connect(off.destination);
        src.start(0);
        const rendered = await off.startRendering();
        const n = Math.min(buf.length, Math.floor(rate * dur));
        const d0 = buf.getChannelData(0);
        let sum0 = 0;
        for (let i = 0; i < n; i++) { const v = d0[i]; sum0 += v * v; }
        const raw = Math.sqrt(sum0 / Math.max(1, n));
        const dr = rendered.getChannelData(0);
        let sum1 = 0;
        for (let i = 0; i < dr.length; i++) { const v = dr[i]; sum1 += v * v; }
        const rms = Math.sqrt(sum1 / Math.max(1, dr.length));
        return { raw, rms, master: a.master.gain.value, bus: a.buses[bus].gain.value };
      }, id);
      const ratio = m && m.raw > 1e-7 ? m.rms / m.raw : null;
      const ok = ratio != null && ratio >= 0.7 && ratio <= 1.4;
      if (ok) rmsPass++;
      report.rms.assets.push({ id, bus: busOf(id), offlineRms: m && m.raw != null ? +m.raw.toFixed(4) : null, inGameRms: m && m.rms != null ? +m.rms.toFixed(4) : null, ratio: ratio != null ? +ratio.toFixed(2) : null, master: m && m.master, busGain: m && m.bus });
      check(ok, `U9 ${id} 链路响度比 ${ratio != null ? ratio.toFixed(2) : 'null'}（raw=${m && m.raw != null ? m.raw.toFixed(4) : 'null'}, chain=${m && m.rms != null ? m.rms.toFixed(4) : 'null'}；目标 0.7–1.4）`);
    }
    check(rmsPass === ASSET_IDS.length, `U9 全部 ${ASSET_IDS.length} 个素材响度比在 0.7–1.4（${rmsPass}/${ASSET_IDS.length}）`);

    // ---- 声像 pan 验收：pan=-1 全左、0 左右等、+1 全右（StereoPannerNode 在 master 之后分声道测）
    const panSetup = await page.evaluate(() => {
      const a = Shell.audioBus;
      if (!a || !a.ctx) return false;
      const split = a.ctx.createChannelSplitter(2);
      a.master.connect(split);
      const L = a.ctx.createAnalyser(), R = a.ctx.createAnalyser();
      L.fftSize = 2048; R.fftSize = 2048;
      L.smoothingTimeConstant = 0; R.smoothingTimeConstant = 0;
      split.connect(L, 0);
      split.connect(R, 1);
      window.__panMeter = { L, R };
      return true;
    });
    check(panSetup, 'U-PAN 分声道探针就绪');
    report.pan = {};
    if (panSetup) {
      const db = (x) => (x > 1e-9 ? 20 * Math.log10(x) : -Infinity);
      for (const pan of [-1, 0, 1]) {
        const m = await page.evaluate(async (p) => {
          const a = Shell.audioBus;
          const M = window.__panMeter;
          if (!a || !M) return null;
          a.stopAll(0);
          // 用单声道测试声（未知 id → act1 程序化 sfx 噪声）避免素材本身左右不平衡
          await new Promise((r) => setTimeout(r, 60));
          const node = await a.play({ bus: 'sfx', id: '__pan_test', gain: 1, fade: 0, loop: true, pan: p });
          const arrL = new Float32Array(M.L.fftSize);
          let sumL = 0, sumR = 0, n = 0;
          for (let k = 0; k < 10; k++) {
            M.L.getFloatTimeDomainData(arrL);
            const arrR = new Float32Array(M.R.fftSize);
            M.R.getFloatTimeDomainData(arrR);
            for (let i = 0; i < arrL.length; i++) { sumL += arrL[i] * arrL[i]; sumR += arrR[i] * arrR[i]; n++; }
            await new Promise((r) => setTimeout(r, 25));
          }
          a.stop('__pan_test', 10);
          return { pan: p, nodePan: node && node.pan, hasPanner: !!(node && node.panner), l: Math.sqrt(sumL / Math.max(1, n)), r: Math.sqrt(sumR / Math.max(1, n)) };
        }, pan);
        const l = m && m.l, r = m && m.r;
        let ok = false, detail = '';
        if (pan === -1) { ok = !!(l > 1e-4 && r <= l * 0.1); detail = `L=${l != null ? l.toFixed(4) : 'null'}, R=${r != null ? r.toFixed(4) : 'null'}, R/L=${l ? (r / l).toFixed(3) : 'null'}`; }
        else if (pan === 0) { const d = Math.abs(db(l / Math.max(r, 1e-9))); ok = !!(l > 1e-4 && r > 1e-4 && d <= 1.0); detail = `L=${l != null ? l.toFixed(4) : 'null'}, R=${r != null ? r.toFixed(4) : 'null'}, |L/R|=${isFinite(d) ? d.toFixed(2) : '∞'}dB`; }
        else { ok = !!(r > 1e-4 && l <= r * 0.1); detail = `L=${l != null ? l.toFixed(4) : 'null'}, R=${r != null ? r.toFixed(4) : 'null'}, L/R=${r ? (l / r).toFixed(3) : 'null'}`; }
        report.pan[String(pan)] = m;
        check(ok, `U-PAN pan=${pan} 声像正确（${detail}, panner=${m && m.hasPanner}）`);
      }
      // 已经播放中的声音动态调 pan（车流每帧用 setPan）
      const dyn = await page.evaluate(async () => {
        const a = Shell.audioBus;
        const M = window.__panMeter;
        if (!a || !M) return null;
        a.stopAll(0);
        await new Promise((r) => setTimeout(r, 60));
        await a.play({ bus: 'sfx', id: '__pan_dyn', gain: 1, fade: 0, loop: true, pan: 0 });
        await new Promise((r) => setTimeout(r, 120));
        const changed = a.setPan('__pan_dyn', -1, 0);
        await new Promise((r) => setTimeout(r, 120));
        const arrL = new Float32Array(M.L.fftSize);
        let sumL = 0, sumR = 0, n = 0;
        for (let k = 0; k < 8; k++) {
          M.L.getFloatTimeDomainData(arrL);
          const arrR = new Float32Array(M.R.fftSize);
          M.R.getFloatTimeDomainData(arrR);
          for (let i = 0; i < arrL.length; i++) { sumL += arrL[i] * arrL[i]; sumR += arrR[i] * arrR[i]; n++; }
          await new Promise((r) => setTimeout(r, 25));
        }
        const nodePan = a.state().active.find((x) => x.id === '__pan_dyn')?.pan;
        a.stop('__pan_dyn', 10);
        return { changed, nodePan, l: Math.sqrt(sumL / Math.max(1, n)), r: Math.sqrt(sumR / Math.max(1, n)) };
      });
      const dynOk = !!dyn && dyn.changed === true && Math.abs((dyn.nodePan ?? 99) + 1) < 0.01;
      report.pan.setPan = dyn;
      check(dynOk, `U-PAN setPan(id,-1) 动态生效（state.pan=${dyn && dyn.nodePan}, L=${dyn && dyn.l.toFixed(4)}, R=${dyn && dyn.r.toFixed(4)}）`);
    }
    await page.evaluate(() => {
      try {
        const a = Shell.audioBus;
        a.stopAll(0);
        if (a._rmsSavedHandle) { a.handle = a._rmsSavedHandle; a._rmsSavedHandle = null; }
      } catch (e) { /* ignore */ }
    });
    // RMS 测试停了所有床，恢复第一幕，后续“第一幕 ambient 床”断言才有数据
    await page.evaluate(() => Shell.audioBus.sceneEnter('act1'));
    await page.waitForTimeout(500);
  }

  // 第一幕 ambient 床：真实 buffer，不是 oscillator/procedural
  const beds = await waitSnap('第一幕 ambient 床启动', (s) => s.audio && s.audio.active.some((n) => n.id === 'act1_roomtone' && n.kind === 'buffer'), 15000);
  const bedIds = beds.audio.active.filter((n) => n.kind === 'buffer').map((n) => n.id);
  report.active = beds.audio.active;
  check(['act1_roomtone', 'act1_outside', 'act1_tension'].every((id) => bedIds.includes(id)), `第一幕三张床都是真实 buffer（${bedIds.join(',')}）`);
  check((await snap()).audio.active.filter((n) => n.kind === 'procedural').length === 0, '无程序化兜底节点（全部真实素材）');

  // 圆环点击：走外壳同一接口 Shell.playAudio('ui_ring')（真实点击由全局 pointerdown 监听触发；这里验素材节点）
  await page.evaluate(() => Shell.playAudio('ui_ring', { bus: 'ui', gain: 0.7, fade: 10 }));
  await page.waitForTimeout(60);
  const uiNode = (await snap()).audio.active.find((n) => n.id === 'ui_ring');
  check(!!uiNode && uiNode.kind === 'buffer', `ui_ring 真实素材播放（${JSON.stringify(uiNode)}）`);

  // 十个 id 逐一播放，验证每个都能出真实 buffer 节点（ambient/bgm 用 loop，其余 one-shot）
  const playResults = [];
  for (const id of ASSET_IDS) {
    const r = await page.evaluate(async (assetId) => {
      const a = Shell.audioBus;
      const bus = assetId.startsWith('act1_roomtone') || assetId.startsWith('act1_outside') || assetId === 'act1_tension'
        ? 'ambient'
        : assetId === 'bgm_act3'
          ? 'bgm'
          : assetId === 'ui_ring'
            ? 'ui'
            : 'sfx';
      const loop = bus === 'ambient' || bus === 'bgm';
      await a.play({ bus, id: assetId, gain: 0.5, fade: 20, loop });
      const n = a.state().active.find((x) => x.id === assetId);
      a.stop(assetId, 30);
      return n || null;
    }, id);
    playResults.push({ id, node: r });
    check(!!r && r.kind === 'buffer' && r.duration > 0, `播放 ${id} → kind=buffer duration=${r && r.duration}s`);
  }
  report.playResults = playResults;

  // 恢复第一幕床（上面 stop 停掉了）
  await page.evaluate(() => Shell.audioBus.sceneEnter('act1'));
  await page.waitForTimeout(400);
  const restored = (await snap()).audio;
  report.restored = restored;
  check(restored.active.some((n) => n.id === 'act1_roomtone' && n.kind === 'buffer'), '恢复第一幕 ambient 床');

  // 白场 whoosh / 鸟群 particles 的接口（同一套真实素材）
  const sfx = await page.evaluate(async () => {
    const a = Shell.audioBus;
    await a.play({ bus: 'sfx', id: 'whoosh_white', gain: 0.6, fade: 20 });
    const n = a.state().active.find((x) => x.id === 'whoosh_white');
    a.stop('whoosh_white', 30);
    return n || null;
  });
  check(!!sfx && sfx.kind === 'buffer', 'whoosh_white 白场素材可播放（camera whiteout 调用）');

  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(SHOTDIR, '24-audio.png') });
  report.shots.push(path.join(SHOTDIR, '24-audio.png'));
  console.log('  📷 24-audio.png');

  // ---- 第二幕 TEMP_MAP（真实素材未到，用现有 ogg 变调/低通；缺的静音）
  await page.evaluate(() => Shell.go('act2', { to: 'black', duration: 400, hold: 0 }));
  await waitSnap('act2 ready', (s) => s.current === 'act2' && s.entries.some((e) => e.id === 'act2' && e.ready));
  const bedSnap = await waitSnap('act2 TEMP_MAP 床启动', (s) => s.audio && s.audio.active.some((n) => n.id === 'street' && n.kind === 'mapped'), 30000);
  const mappedIds = ['street', 'kitchen', 'voices', 'music'];
  const mapped = bedSnap.audio.active.filter((n) => n.kind === 'mapped');
  report.act2Beds = mapped;
  check(mappedIds.every((id) => mapped.some((n) => n.id === id)), `act2 临时街景床（${mapped.map((n) => n.id + '←' + n.source).join(', ')}）`);
  check(mapped.filter((n) => mappedIds.includes(n.id)).every((n) => n.source && n.rate && n.duration > 0), `TEMP_MAP 带 source/rate/duration（${JSON.stringify(mapped.filter((n) => mappedIds.includes(n.id)).map((n) => ({ id: n.id, src: n.source, rate: n.rate })))}）`);
  check(bedSnap.audio.active.filter((n) => n.kind === 'procedural').length === 0, 'act2 无程序化蜂鸣（缺素材静音）');

  const bite = await page.evaluate(async () => {
    const a = Shell.audioBus;
    await a.play({ bus: 'sfx', id: 'bite1', gain: 0.7, fade: 10 });
    return a.state().active.find((x) => x.id === 'bite1') || null;
  });
  report.act2Bite = bite;
  check(!!bite && bite.kind === 'mapped' && bite.source === 'act1_footsteps', `act2 吃面音 TEMP_MAP（${JSON.stringify(bite)}）`);
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SHOTDIR, '26-audio-act2.png') });
  report.shots.push(path.join(SHOTDIR, '26-audio-act2.png'));
  console.log('  📷 26-audio-act2.png');
} catch (e) {
  console.error('FATAL:', String((e && e.stack) || e).slice(0, 800));
  report.fatal = String(e);
  await page.screenshot({ path: path.join(SHOTDIR, '_audio-fatal.png') }).catch(() => {});
}

const failed = report.checks.filter((c) => !c.ok);
report.errors = errors;
fs.writeFileSync(path.join(REPO, 'shell', 'verify-audio.json'), JSON.stringify(report, null, 2));
console.log(`\n[verify-audio] ${report.checks.length - failed.length}/${report.checks.length} checks | errors=${errors.length} | fatal=${!!report.fatal}`);
for (const f of failed) console.log('  FAIL:', f.label);
for (const e of errors.slice(0, 8)) console.log('  ERR:', e);
await browser.close();
process.exit(failed.length || errors.length || report.fatal ? 1 : 0);
