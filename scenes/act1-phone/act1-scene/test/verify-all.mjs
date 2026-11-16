// 一轮跑完（D3D11 真 GPU，640×360 迭代 + 1280×720 终版图）：
//   1. shader 错误四变体对比：默认 / ?glass=0 / ?phone=green / 两者都关
//      → 定位 D3D11/ANGLE 下 "THREE.WebGLProgram: Shader Error" 来自哪套 program
//   2. D 抬头力反馈：新任务消息 → player.gazeImpulse/targetPitch 变化
//   3. B1 列表页 / 聊天页（640 预览 + 1280×720 终版）
//   4. C 左滑露出 → 滑到底确认 → 右滑返回
// 用法：pwsh -File _work\tools\run-browser-test.ps1 -Name act1-phone -Command "node scenes/act1-phone/act1-scene/test/verify-all.mjs"
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchTestBrowser } from './_browser.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const BASE = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?dpr=1';

const browser = await launchTestBrowser();
const report = { shader: {}, d: null, b1: {}, c: {}, errors: [] };

// 抓 program info log 的来源（判断 X3595 来自 DOF / 玻璃 / 其它）
const INIT_SCRIPT = () => {
  window.__PROG_LOGS = [];
  const wrapCtx = (Ctx) => {
    if (!Ctx) return;
    const orig = Ctx.prototype.getProgramInfoLog;
    if (!orig) return;
    Ctx.prototype.getProgramInfoLog = function (prog) {
      const log = orig.call(this, prog);
      if (log && log.trim() && window.__PROG_LOGS.length < 12) {
        let defs = '';
        try {
          const sh = this.getAttachedShaders ? this.getAttachedShaders(prog) : [];
          for (const s of sh || []) {
            const src = this.getShaderSource(s) || '';
            defs += ' ' + ((src.match(/#define [A-Z0-9_]+/g) || []).join(' '));
          }
        } catch (e) { /* ignore */ }
        window.__PROG_LOGS.push({ log: log.slice(0, 300), defs: defs.trim().slice(0, 500) });
      }
      return log;
    };
  };
  wrapCtx(window.WebGLRenderingContext);
  wrapCtx(window.WebGL2RenderingContext);
};

const SHADER_RE = /Shader Error|WebGLProgram|VALIDATE_STATUS|GL_INVALID/i;

async function newPage(w = 640, h = 360) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(`[pageerror] ${e.message}`));
  page.on('console', (m) => {
    const t = m.text();
    if (m.type() === 'error' || SHADER_RE.test(t)) errs.push(`[${m.type()}] ${t}`);
  });
  return { page, errs };
}

async function ready(page) {
  await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 180000 });
  await page.waitForFunction(() => (window.__TEST?.frames || 0) > 40, { timeout: 180000 });
}

// ---------------- 1. shader 四变体 ----------------
async function variant(label, query) {
  const { page, errs } = await newPage();
  await page.addInitScript(INIT_SCRIPT);
  await page.goto(BASE + query, { waitUntil: 'load', timeout: 180000 });
  try { await ready(page); } catch (e) { errs.push(`[fatal] ${e.message}`); }
  // 进 USE 让手机 + 玻璃都渲染
  await page.evaluate(async () => {
    const T = window.__TEST;
    T.hideUI(); T.skipFade();
    T.phone.setRaise(1); T.phone.raise = 1;
    T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, -0.62);
    await T.waitFrames(4);
    T.phone.toggleUse();
    await T.waitFrames(12);
  }).catch((e) => errs.push(`[fatal] ${e.message}`));
  const gpu = await page.evaluate(() => {
    const gl = document.querySelector('#view').getContext('webgl2');
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'n/a';
  }).catch(() => 'n/a');
  const shaderErrs = errs.filter((e) => SHADER_RE.test(e));
  const progLogs = await page.evaluate(() => window.__PROG_LOGS || []).catch(() => []);
  report.shader[label] = { gpu, shaderErrs: shaderErrs.length, totalErrs: errs.length, sample: shaderErrs.slice(0, 2), progLogs };
  console.log(`[shader] ${label}: shaderErrs=${shaderErrs.length} totalErrs=${errs.length}`);
  shaderErrs.slice(0, 2).forEach((e) => console.log('   ', e.slice(0, 600)));
  await page.close();
}

await variant('A_default', '');
await variant('B_glass0', '&glass=0');
await variant('C_green', '&phone=green');
await variant('D_glass0_green', '&glass=0&phone=green');

// ---------------- 2~4. D + B1 + C（一个页面） ----------------
{
  const { page, errs } = await newPage(640, 360);
  await page.goto(BASE, { waitUntil: 'load', timeout: 180000 });
  await ready(page);
  await page.evaluate(async () => {
    const T = window.__TEST;
    T.hideUI(); T.skipFade();
    // 关掉剧情过场：否则电量掉到 20% 以下时会 auto-open 会话，
    // 在 C 的"右滑返回"之后又把 view 切回 chat，测试会误判失败（不是产品 bug）。
    T.narrative.started = true;
    T.story.battery = 21;
    T.phone.setRaise(1); T.phone.raise = 1;
    T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, 0.01);
    await T.waitFrames(3);
  });

  // D：抬头状态收到新任务 → 视线被拽回手机
  report.d = await page.evaluate(async () => {
    const T = window.__TEST;
    T.player.pitch = 0; T.player.targetPitch = 0;
    await T.waitFrames(2);
    const before = T.player.targetPitch;
    window.__QQ.push('g1', { from: '辅导员', kind: 'task', text: 'D 测试：把视线拉回手机。' });
    await T.waitFrames(1);
    const impulse = T.player.gazeImpulse;
    const vel = T.player.gazeVel;
    await T.waitFrames(4);
    return {
      before: +before.toFixed(4),
      impulse: +(impulse ?? 0).toFixed(3),
      vel: +(vel ?? 0).toFixed(3),
      after: +T.player.targetPitch.toFixed(4),
      delta: +(T.player.targetPitch - before).toFixed(4),
      phoneTug: +((T.phone._tug || 0) * 1000).toFixed(1),
    };
  });
  console.log('[D]', JSON.stringify(report.d));

  // B1：列表页（先 640 预览）
  await page.evaluate(async () => {
    const T = window.__TEST;
    T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, -0.62);
    await T.waitFrames(2);
    if (!T.phone._using) T.phone.toggleUse();
    await T.waitFrames(6);
    document.body.classList.add('phone-using');
  });
  const shotZoom = async (name) => {
    await page.waitForTimeout(300);
    const b = await page.evaluate(() => {
      const r = document.querySelector('.screen-overlay').getBoundingClientRect();
      const pad = 26;
      return { x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad), width: Math.min(innerWidth, r.width + pad * 2), height: Math.min(innerHeight, r.height + pad * 2) };
    });
    await page.screenshot({ path: path.join(ROOT, 'screenshots', name), clip: b });
  };
  await shotZoom('shot-all-b1-home-640.png');

  await page.evaluate(async () => {
    const T = window.__TEST;
    window.__QQ.push('g1', { from: '辅导员', kind: 'task', text: '第二条：请尽快提交奖学金申请材料。' });
    window.__QQ.push('g1', { from: '王老师', kind: 'task', text: '第三条：下周四期中考试，时长90分钟。' });
    window.__QQ.open('g1');
    await T.waitFrames(4);
  });
  await shotZoom('shot-all-b1-chat-640.png');

  // 终版图：1280×720
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(300);
  await shotZoom('shot-all-b1-chat-1280.png');
  await page.evaluate(async () => { window.__QQ.close(); await window.__TEST.waitFrames(3); });
  await shotZoom('shot-all-b1-home-1280.png');
  await page.evaluate(async () => { window.__QQ.open('g1'); await window.__TEST.waitFrames(3); });

  // C：左滑露出 → 滑到底确认 → 右滑返回（在 1280×720 下操作，坐标从 bounding box 取）
  const rowBox = (i) => page.evaluate((idx) => {
    const rows = document.querySelectorAll('.qq-msg-wrap[data-task="1"]:not([data-acked="1"])');
    const el = rows[idx];
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  }, i);
  const drag = async (box, dx, steps = 8) => {
    const sx = box.x + box.w * 0.35;
    const sy = box.y + box.h * 0.5;
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    for (let i = 1; i <= steps; i++) {
      await page.mouse.move(sx + (dx * i) / steps, sy, { steps: 1 });
      await page.waitForTimeout(14); // 模拟真实指针事件间隔（16ms 左右）
    }
    await page.mouse.up();
  };
  // 把可能挡住的横幅藏掉（它 7 秒自动消失，但软/硬渲染下帧数不定）
  await page.evaluate(() => { document.querySelectorAll('.qq-banner').forEach((e) => { e.style.display = 'none'; }); });
  const before = await page.evaluate(() => ({ unread: window.__TEST.messages.unread, battery: +window.__TEST.story.battery.toFixed(1) }));
  let b = await rowBox(0);
  await drag(b, -90);
  await page.waitForTimeout(320);
  await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-all-c-reveal-1280.png') });
  report.c.reveal = await page.evaluate(() => {
    const w = document.querySelector('.qq-msg-wrap[data-task="1"]:not([data-acked="1"])');
    return { open: w.classList.contains('open'), x: getComputedStyle(w.querySelector('.qq-swipe-content')).transform };
  });
  b = await rowBox(1);
  await drag(b, -200);
  await page.screenshot({ path: path.join(ROOT, 'screenshots', 'shot-all-c-stamp-1280.png') });
  await page.waitForTimeout(700);
  report.c.ack = { before, after: await page.evaluate(() => ({ unread: window.__TEST.messages.unread, battery: +window.__TEST.story.battery.toFixed(1), acked: document.querySelectorAll('.qq-msg-wrap[data-acked="1"]').length })) };
  // 右滑返回
  const cb = await page.evaluate(() => {
    const r = document.querySelector('.qq-chat').getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
  await page.mouse.move(cb.x + cb.w * 0.5, cb.y + cb.h * 0.5);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) {
    await page.mouse.move(cb.x + cb.w * 0.5 + (140 * i) / 8, cb.y + cb.h * 0.5, { steps: 1 });
    await page.waitForTimeout(14);
  }
  report.c.backMid = await page.evaluate(() => {
    const el = document.querySelector('.qq-chat');
    return { transform: el.style.transform, opacity: el.style.opacity };
  });
  await page.mouse.up();
  await page.waitForTimeout(1200);
  report.c.back = await page.evaluate(() => ({
    home: !!document.querySelector('.qq-home'),
    chat: !!document.querySelector('.qq-chat'),
    transform: document.querySelector('.qq-chat')?.style.transform || null,
  }));
  console.log('[C]', JSON.stringify(report.c));

  report.errors = errs.filter((e) => !SHADER_RE.test(e)).slice(0, 10);
  await page.close();
}

console.log('\n=== 汇总 ===');
console.log(JSON.stringify(report, null, 1));
await browser.close();
