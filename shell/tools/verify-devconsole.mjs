// shell/tools/verify-devconsole.mjs —— dev 控制台按钮回归（切幕 / 黑白转场 / 光球 demo / 圆环）
//
// 必须经 _work/tools/run-browser-test.ps1 串行 + 钉核；默认 640×360 + SwiftShader（省 GPU）。
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name shell `
//     -Command "node E:\Integration\shell\tools\verify-devconsole.mjs"
//
// 环境变量：
//   SHELL_BASE  默认 http://127.0.0.1:8134
//   SHELL_VIEW  "640x360"（默认）| "1280x720"
//   CHROME      Chrome 可执行文件
//   GPU         "swiftshader"（默认）| "d3d11"
//
// 只做按钮级回归，不重拍全套验收图；输出 shell/screenshots/14-devconsole.png。

import { chromium } from './_playwright.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '..', '..');
const ACT1 = path.join(REPO, 'scenes', 'act1-phone', 'act1-scene', 'index.html');
const build = (() => {
  try {
    const st = fs.statSync(ACT1);
    return { file: 'scenes/act1-phone/act1-scene/index.html', size: st.size, mtime: st.mtime.toISOString(), md5: crypto.createHash('md5').update(fs.readFileSync(ACT1)).digest('hex').toUpperCase() };
  } catch (e) { return { error: String(e) }; }
})();
const BASE = process.env.SHELL_BASE || 'http://127.0.0.1:8134';
const OUT = process.env.SHELL_OUT || path.resolve(here, '..', 'screenshots');
const VIEW = (process.env.SHELL_VIEW || '640x360').split('x').map(Number);
const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const GPU = process.env.GPU || 'd3d11';
fs.mkdirSync(OUT, { recursive: true });

const args = [
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
  '--autoplay-policy=no-user-gesture-required',
  '--no-sandbox',
];
if (GPU === 'swiftshader') args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
else args.push('--use-angle=d3d11', '--enable-gpu', '--disable-gpu-sandbox', '--enable-gpu-rasterization', '--ignore-gpu-blocklist');

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args });
const ctx = await browser.newContext({ viewport: { width: VIEW[0], height: VIEW[1] }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.setDefaultTimeout(180000);

const errors = [];
const sceneErrs = [];
const checks = [];
let seenGpu = null;
let gpuWarning = false;
const report = { kind: 'devconsole', at: new Date().toISOString(), build, chromeBaseline: Number(process.env.DSH_CHROME_COUNT || 0), view: VIEW.join('x'), gpu: GPU, renderer: null, gpuWarning: false, checks: [], shellErrors: [], sceneNoise: [], errors: [], contextLoss: {} };
report.contended = report.chromeBaseline > 4;
page.on('console', (m) => {
  if (m.type() !== 'error') return;
  const url = (m.location && m.location().url) || '';
  const fromScene = /(act1-scene|act2-runtime|act3-splat)/i.test(url);
  const t = `[console] ${m.text()}`;
  if (fromScene) sceneErrs.push(t + ` @${url}`);
  else errors.push(t);
});
page.on('pageerror', (e) => {
  const stack = String((e && e.stack) || '');
  const fromScene = /(act1-scene|act2-runtime|act3-splat)/i.test(stack);
  const t = '[pageerror] ' + String(e);
  if (fromScene) sceneErrs.push(t + ' @scene');
  else errors.push(t);
});

const snap = () => page.evaluate(() => (window.Shell ? Shell.snapshot() : null));
// 自检：确认没有静默回退到集显/SwiftShader（lead 要求打印 renderer）
async function gpuInfo() {
  return page.evaluate(() => {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return { renderer: 'NO-WEBGL', vendor: '' };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : '',
    };
  });
}
function check(ok, label) {
  checks.push({ ok: !!ok, label });
  console.log(`  ${ok ? '✓' : '✗'} ${label}`);
  return !!ok;
}
async function waitFor(desc, fn, timeout = 120000) {
  const t0 = Date.now();
  await page.waitForFunction(fn, null, { timeout, polling: 120 });
  console.log(`    · ${desc} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
}
async function click(sel) {
  await page.click(sel, { timeout: 15000 });
  await page.waitForTimeout(120);
}

console.log(`[devconsole] base=${BASE} view=${VIEW.join('x')} gpu=${GPU}`);

try {
  // ---- 冷启动：启动层唯一 / 进入按钮命中 / 一次点击开始（正常用户路径，无 autostart/dev） ----
  // 用同一个 page 先走冷启动，再 goto autostart 测 dev 面板（避免第二个 page 造成后台节流/焦点副作用）
  try {
    await page.goto(`${BASE}/shell/index.html?r=${Date.now()}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.Shell && !!document.getElementById('startcard'), null, { timeout: 30000 });
    await page.waitForTimeout(450);
    const probe = await page.evaluate(() => {
      const btn = document.getElementById('enterBtn');
      const sc = document.getElementById('startcard');
      const r = btn.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      const cs = getComputedStyle(sc);
      const pe = (id) => getComputedStyle(document.getElementById(id)).pointerEvents;
      return {
        hitId: hit && hit.id, hitTag: hit && hit.tagName, z: cs.zIndex, pe: cs.pointerEvents,
        iframes: document.querySelectorAll('iframe.scene-frame').length,
        orb: pe('orb'), wash: pe('wash'), cursor: pe('cursor'), subtitle: pe('subtitle'),
      };
    });
    check(probe.hitId === 'enterBtn', `冷启动：进入按钮命中（hit=${probe.hitId || probe.hitTag}, z=${probe.z}, pe=${probe.pe}, iframes=${probe.iframes}）`);
    check(probe.orb === 'none' && probe.wash === 'none' && probe.cursor === 'none' && probe.subtitle === 'none', `冷启动：装饰层不接指针（orb/wash/cursor/subtitle=${probe.orb}/${probe.wash}/${probe.cursor}/${probe.subtitle}）`);
    await page.click('#enterBtn');
    await page.waitForFunction(() => {
      const s = window.Shell && Shell.snapshot();
      return s && s.current === 'act1' && s.entries.some((e) => e.id === 'act1' && e.ready);
    }, null, { timeout: 180000, polling: 200 });
    await page.waitForFunction(() => {
      const sc = document.getElementById('startcard');
      return sc && getComputedStyle(sc).display === 'none';
    }, null, { timeout: 5000, polling: 100 }).catch(() => {});
    const after = await page.evaluate(() => {
      const f = document.querySelector('#frame-act1');
      let st = null;
      try {
        const d = f && f.contentDocument;
        const s = d && d.getElementById('start');
        st = s ? { display: getComputedStyle(s).display, show: s.classList.contains('show'), gone: s.classList.contains('gone') } : null;
      } catch (e) { /* ignore */ }
      return { startcard: getComputedStyle(document.getElementById('startcard')).display, act1: st };
    });
    check(after.startcard === 'none' && after.act1 && after.act1.display === 'none', `冷启动：一次点击进入 act1（startcard=${after.startcard}, act1#start=${after.act1 && after.act1.display}）`);
  } catch (e) {
    check(false, '冷启动断言异常: ' + String(e).slice(0, 160));
  }

  await page.goto(`${BASE}/shell/index.html?dev=1&autostart=1&glass=0&hud=0&r=${Date.now()}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.Shell && Shell.snapshot().current === 'act1', null, { timeout: 180000, polling: 200 });
  await page.waitForTimeout(300);
  // 外壳统一启动会替玩家开始 act1，可能已进 pointer lock；开发面板鼠标点击前先退出锁定（等价按 Esc）
  {
    const f1init = page.frames().find((f) => /act1-scene/.test(f.url()));
    if (f1init) {
      await f1init.evaluate(() => { try { document.exitPointerLock && document.exitPointerLock(); } catch (e) { /* ignore */ } }).catch(() => {});
      await page.waitForTimeout(250);
    }
  }
  const s0 = await snap();
  check(s0.current === 'act1', '外壳进入第一幕（autostart）');

  // 场景参数透传：外壳 URL 上的 glass/hud 应出现在对应幕的 iframe URL 上
  check(/glass=0/.test(s0.sceneUrls.act1 || ''), '参数透传：act1 URL 含 glass=0（' + (s0.sceneUrls.act1 || '') + '）');
  const cl0 = s0.contextLoss || { total: -1 };
  check(cl0.total === 0, `加载→activate 期间 webglcontextlost=0（实测 ${cl0.total}）`);
  report.contextLoss = { afterAct1: cl0 };

  // GPU 自检
  const gpu = await gpuInfo();
  console.log(`  [gpu] ${gpu.renderer}`);
  seenGpu = gpu;
  if (GPU !== 'swiftshader' && !/NVIDIA/i.test(gpu.renderer)) {
    console.warn('  ⚠ GPU 警告：renderer 不含 NVIDIA，可能静默回退到集显/SwiftShader');
    gpuWarning = true;
  }
  check(GPU === 'swiftshader' || /NVIDIA/i.test(gpu.renderer), 'GPU 自检：renderer 含 NVIDIA（d3d11 模式）');
  check(await page.isVisible('#devpanel'), 'dev 面板默认展开');
  check(await page.isVisible('#devbtn'), 'DEV 悬浮按钮可见');

  // ---- 圆环开/关（两次回到原状；act1 的 cursor 消息可能和点击抢状态，重试到稳定）
  const toggleCursorTo = async (want) => {
    for (let i = 0; i < 4; i++) {
      if ((await snap()).cursor.enabled === want) return true;
      await click('#devpanel [data-action="cursor"]');
      await page.waitForTimeout(150);
    }
    return (await snap()).cursor.enabled === want;
  };
  check(await toggleCursorTo(false), '圆环按钮：关');
  check(await toggleCursorTo(true), '圆环按钮：再开');

  // ---- cursor 消息（act1 HANDHELD）：postMessage 隐藏/恢复全局环
  const f1 = page.frames().find((f) => /act1-scene/.test(f.url()));
  if (f1) {
    await f1.evaluate(() => window.parent.postMessage({ v: 1, type: 'cursor', act: 'act1', payload: { visible: false } }, '*'));
    await waitFor('cursor 消息 → 全局环隐藏', () => !Shell.snapshot().cursor.enabled);
    check((await snap()).cursor.enabled === false, 'cursor 消息：visible:false → 全局环隐藏（HANDHELD）');
    await f1.evaluate(() => window.parent.postMessage({ v: 1, type: 'cursor', act: 'act1', payload: { visible: true } }, '*'));
    await waitFor('cursor 消息 → 全局环恢复', () => Shell.snapshot().cursor.enabled);
    check((await snap()).cursor.enabled === true, 'cursor 消息：visible:true → 全局环恢复（PHONE_DOWN）');
  } else {
    check(false, '找不到 act1 frame（cursor 消息断言跳过）');
  }

  // ---- 字幕样例（shared/subtitle-core.js 逐帧驱动）
  await click('#devpanel [data-action="subtitle"]');
  await waitFor('字幕元素出现', () => document.querySelectorAll('.act-sub-line').length > 0);
  const subInfo = await page.evaluate(() => ({
    core: Shell.subtitleCoreVersion,
    styles: Object.keys(Shell.subtitleStyles),
    lines: [...document.querySelectorAll('.act-sub-line')].map((el) => el.className),
  }));
  check(subInfo.lines.length > 0, `字幕样例按钮（core=${subInfo.core}, styles=${subInfo.styles.join('/')}）`);
  check(subInfo.core === '1.1.0' && subInfo.styles.includes('hei') && subInfo.styles.includes('song'), '字幕 core 版本 1.1.0/两套 STYLES 来自 shared/subtitle-core.js（无描边/明度自适应）');

  // ---- 音频总线骨架（契约 §8）：环境床 / UI 音 / 全停
  await click('#devpanel [data-action="audioBed"]');
  const aud1 = (await snap()).audio;
  check(aud1.unlocked === true && aud1.active.length > 0, `音频总线：环境床已开（ctx=${aud1.ctxState} nodes=${aud1.active.length} act=${aud1.act}）`);
  await click('#devpanel [data-action="audioUI"]');
  const aud2 = (await snap()).audio;
  check(aud2.active.some((n) => n.bus === 'ui'), '音频总线：UI 音节点已创建');
  await click('#devpanel [data-action="audioStop"]');
  const aud3 = (await snap()).audio;
  check(aud3.active.length === 0, '音频总线：全停后无活动节点');
  report.audio = aud3;

  // ---- 接口别名（契约 §2.1 兼容层）：name→id、dataUrl→dataURL 不能被删掉
  const audioAlias = await page.evaluate(async () => {
    const a = Shell.audioBus;
    if (!a || !a.handle) return { ok: false };
    await a.handle({ action: 'play', bus: 'ui', name: 'ui_ring', gain: 0.2 });
    await new Promise((r) => setTimeout(r, 60));
    const node = a.state().active.find((n) => n.id === 'ui_ring');
    a.stop('ui_ring', 30);
    return { ok: !!node, node: node || null };
  });
  check(audioAlias.ok, 'audio 别名：payload 用 {name:"ui_ring"} 也能播放');

  const photoAlias = await page.evaluate(() => {
    Shell.setPhoto({ dataUrl: 'data:image/jpeg;base64,QUFB', width: 1, height: 1 });
    const p = Shell.getPhoto() || {};
    return { dataURL: p.dataURL || null, width: p.width };
  });
  check(!!photoAlias.dataURL && photoAlias.dataURL.startsWith('data:image/jpeg;base64,'), 'photo 别名：payload 用 {dataUrl:"data:..."} 也能被外壳接收');

  // ---- 黑场
  await click('#devpanel [data-action="flash"][data-to="black"]');
  await waitFor('黑场全实', () => Shell.snapshot().wash.opacity > 0.9);
  check((await snap()).wash.color === 'black', '黑场按钮：wash=black 且盖满');
  const pe = await page.evaluate(() => {
    const f = document.querySelector('#stage iframe');
    return f ? getComputedStyle(f).pointerEvents : 'no-frame';
  });
  check(pe === 'none', `转场期间 iframe pointer-events=none（实测 ${pe}）`);
  await waitFor('黑场揭开', () => !Shell.snapshot().wash.busy && Shell.snapshot().wash.opacity < 0.05);

  // ---- 白场
  await click('#devpanel [data-action="flash"][data-to="white"]');
  await waitFor('白场全实', () => Shell.snapshot().wash.opacity > 0.9);
  check((await snap()).wash.color === 'white', '白场按钮：wash=white 且盖满');
  await waitFor('白场揭开', () => !Shell.snapshot().wash.busy && Shell.snapshot().wash.opacity < 0.05);

  // ---- 切幕按钮：黑→第二幕（真实加载 21MB 点云，SwiftShader 下稍慢）
  // 切幕前把环藏起来，验证外壳在切幕后会自动恢复
  if (f1) {
    await f1.evaluate(() => window.parent.postMessage({ v: 1, type: 'cursor', act: 'act1', payload: { visible: false } }, '*'));
    await waitFor('切幕前光标隐藏', () => !Shell.snapshot().cursor.enabled);
  }
  await click('#devpanel [data-action="go"][data-act="act2"]');
  await waitFor('切到 act2', () => Shell.snapshot().current === 'act2', 240000);
  const s2 = await snap();
  check(s2.current === 'act2' && s2.entries.some((e) => e.id === 'act2' && e.ready), '切幕按钮：黑→第二幕（act2 ready）');
  check(s2.cursor.enabled === true, '切幕自动恢复全局环（即使上一幕没收光标）');
  check(/hud=0/.test(s2.sceneUrls.act2 || ''), '参数透传：act2 URL 含 hud=0（' + (s2.sceneUrls.act2 || '') + '）');
  report.preloadAfterAct2 = s2.preload;
  // 上一幕要等 wash 完全揭开后才销毁（所以不能立刻断言）
  await waitFor('上一幕销毁', () => !Shell.snapshot().entries.some((e) => e.id === 'act1'), 20000);
  check(!(await snap()).entries.some((e) => e.id === 'act1'), '切幕后 act1 已销毁（释放 WebGL 上下文）');

  // ---- 第二幕交互桥（window.__interact）：anchors / 成对 highlight / focus → 外壳宋体字幕
  let intReady = false;
  try {
    await waitFor('act2 __interact ready', () => {
      const s = Shell.snapshot();
      return s.interact && s.interact.ready;
    }, 25000);
    intReady = true;
  } catch (e) { /* 下面断言会失败 */ }
  // act2 现在有 5.4s 入场：入场期间场景不更新 interact.view（anchors 暂为空），等入场结束再断言
  {
    const f2 = page.frames().find((f) => /act2-runtime/.test(f.url()));
    if (f2) {
      try {
        await f2.waitForFunction(() => !window.__act2 || !window.__act2.intro || window.__act2.intro.active === false, null, { timeout: 30000, polling: 150 });
        await waitFor('act2 入场结束/anchor 就绪', () => {
          const it = Shell.snapshot().interact;
          return it && it.ready && it.ids.length > 0;
        }, 30000);
      } catch (e) { /* 下面断言会给出失败原因 */ }
    }
  }
  const si = (await snap()).interact || { ready: false, ids: [], anchors: [] };
  check(intReady, 'act2 __interact 已就绪（轮询）');
  // 2026-11-21：第二幕情节层转正后，s0 里**唯一**可点的是【充电】（碗要电量 ≥3% 才亮），
  // 所以这里用 powerbank 当"锚点在屏内 + 光球吸附 + highlight 成对"的样本。
  check(si.ids.includes('powerbank'), `anchors 含 powerbank（s0 只亮充电宝；ids=${JSON.stringify(si.ids)}）`);
  // NPC 重做后新增了 npc_* 锚点（部分在画面外是正常的）；只要求可交互道具在 viewport 内
  const keyAnchors = (si.anchors || []).filter((a) => a.id === 'powerbank');
  const anchorsInView = keyAnchors.length >= 1 && keyAnchors.every((a) => a.x > 0 && a.x < VIEW[0] && a.y > 0 && a.y < VIEW[1]);
  check(anchorsInView, `关键 anchors 在 viewport 内（${JSON.stringify(keyAnchors.map((a) => ({ id: a.id, x: a.x, y: a.y })))}；场景 props/npc 锚点 ${si.anchors.length} 个，NPC 可在屏外）`);
  await page.evaluate(() => Shell.attachOrb('powerbank', { duration: 300 }));
  await waitFor('orb 吸附 powerbank + highlight', () => {
    const s = Shell.snapshot();
    return s.orb.attached === 'powerbank' && s.interact && s.interact.highlighted.includes('powerbank');
  }, 15000);
  check(true, '光球吸附 powerbank + act2 highlight(true)');
  await page.evaluate(() => Shell.detachOrb());
  await waitFor('解除吸附后 highlight 清除', () => {
    const s = Shell.snapshot();
    return s.interact && s.interact.highlighted.length === 0 && !s.orb.attached;
  }, 10000);
  check(true, '解除吸附 → highlight 成对清除');
  const f2 = page.frames().find((f) => /act2-runtime/.test(f.url()));
  if (f2) {
    await f2.evaluate(() => window.dispatchEvent(new CustomEvent('act2-focus', { detail: { id: 'bowl', label: 'E　　吃 面' } })));
    await page.waitForTimeout(300);
    const lines = await page.evaluate(() => [...document.querySelectorAll('.act-sub-line')].map((el) => ({ text: el.textContent, cls: el.className })));
    const flat = (t) => String(t).replace(/[\s\u00a0]/g, '');
    check(lines.some((l) => flat(l.text).includes('吃面') && /act-sub-song/.test(l.cls)), `act2-focus → 外壳宋体字幕（${JSON.stringify(lines)}）`);
    // 空 label 不许回退到 id（npc_walk_01 这类内部标识绝不能出现在画面/截图）
    await f2.evaluate(() => window.dispatchEvent(new CustomEvent('act2-focus', { detail: { id: 'npc_walk_01', label: '' } })));
    await page.waitForTimeout(300);
    const leak = await page.evaluate(() => [...document.querySelectorAll('.act-sub-line')].some((el) => /npc_walk_01|act2-focus-/.test(el.textContent)));
    check(!leak, '空 label 不回退 id（npc_walk_01 不出现在字幕）');
    const promptHidden = await f2.evaluate(() => {
      const p = document.querySelector('#prompt');
      return !p || getComputedStyle(p).display === 'none';
    });
    check(promptHidden, '外壳接管后 act2 #prompt 已隐藏');
  } else {
    check(false, '找不到 act2 frame（交互桥断言跳过）');
  }
  report.interact = (await snap()).interact;

  // ---- 光球 demo（不等待整段动画跑完，只验证启动 + 可见，然后停掉）
  await click('#devpanel [data-action="orb"]');
  await waitFor('光球出现', () => {
    const s = Shell.snapshot();
    return s.orb.visible && s.orb.alpha > 0.4;
  }, 30000);
  check((await snap()).orb.visible, '光球 demo 按钮：光球出现');
  // 截图用：停掉 demo 并把光球摆到面板右侧（不在遮住的地方），看清 dev 面板 + 光球
  await page.evaluate((v) => {
    Shell.orb.stopDemo();
    Shell.orb.show({ pos: [v[0] * 0.68, v[1] * 0.52], instantAlpha: true });
    Shell.orb.setAlpha(1);
    Shell.orb.pulse(1.4);
  }, VIEW);
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, '14-devconsole.png') });
  console.log('  📷 14-devconsole.png');
  await page.evaluate(() => {
    Shell.orb.stopDemo();
    Shell.orb.hide({ instant: true });
  });

  // ---- 关闭按钮 / DEV 悬浮按钮
  await page.click('#devClose');
  await page.waitForTimeout(120);
  check(!(await page.isVisible('#devpanel')), 'dev 面板关闭按钮');
  await page.click('#devbtn');
  await page.waitForTimeout(120);
  check(await page.isVisible('#devpanel'), 'DEV 悬浮按钮可重新展开面板');
  report.contextLoss.end = (await snap()).contextLoss;
} catch (e) {
  console.error('FATAL:', String(e && e.stack ? e.stack : e).slice(0, 700));
  checks.push({ ok: false, label: '未捕获异常: ' + String(e).slice(0, 200) });
  try { await page.screenshot({ path: path.join(OUT, '_devconsole-fatal.png') }); } catch {}
}

// 场景侧噪声（act1 在 ANGLE 下的 shader 告警 / 资源 404 / 场景 iframe 内异常）不算外壳错误
const noise = /WebGLProgram|useProgram|Failed to load resource|GL Driver Message|shader|AudioContext/i;
const shellErrors = errors.filter((e) => !noise.test(e));
const sceneNoise = errors.filter((e) => noise.test(e)).concat(sceneErrs);
const failed = checks.filter((c) => !c.ok);
report.renderer = seenGpu;
report.gpuWarning = gpuWarning;
report.checks = checks;
report.shellErrors = shellErrors;
report.sceneNoise = sceneNoise;
report.errors = errors;
fs.writeFileSync(path.join(OUT, '..', 'verify-devconsole.json'), JSON.stringify(report, null, 2));
console.log(`\n[devconsole] checks ${checks.length - failed.length}/${checks.length} passed | shellErrors=${shellErrors.length} | sceneNoise=${sceneNoise.length}`);
for (const f of failed) console.log('  FAIL:', f.label);
for (const e of shellErrors.slice(0, 10)) console.log('  ERR:', e);

await browser.close();
process.exit(failed.length || shellErrors.length ? 1 : 0);
