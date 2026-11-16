// 第二轮修复回归（用户 2026-11-12 指令：电量曲线 / 点不动 / 反射连续 / 过场时间 / 光球等待）
//
// 运行（必须走全局串行锁的真实 GPU）：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act1-phone `
//        -Command "node test/verify-round2.mjs"
// 需要预览构建时可加 ACT1_ENTRY=index.preview.html 环境变量（不碰 canonical）。
import { launchTestBrowser } from './_browser.mjs';

const ROOT = 'E:/Integration/scenes/act1-phone/act1-scene';
const ENTRY = process.env.ACT1_ENTRY || 'index.html';
const browser = await launchTestBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 160)); });
const report = {};

await page.goto('file:///' + ROOT + '/' + ENTRY + '?dpr=1', { waitUntil: 'load', timeout: 180000 });
await page.waitForFunction(() => !!window.__TEST?.phone?.ready, { timeout: 180000 });
// 走真实流程：点「进入」→ 等入场动画结束
await page.click('#enterBtn').catch(() => {});
await page.waitForFunction(() => window.__TEST.input.keysEnabled === true, { timeout: 60000 });
await page.waitForTimeout(500);

/** 连续曲线版：低头到 -45° = 完全操作手机（没有 E、没有状态） */
async function enterHandheld() {
  await page.evaluate(async () => {
    const T = window.__TEST;
    T.narrative.started = true;      // 测试里不要被过场打断
    T.story.setTime(0);
    T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, T.player.yaw, -45 * Math.PI / 180);
    await T.waitFrames(60);
  });
}

// ---- B. 点不动修复 ----
await enterHandheld();

const clickAt = async (sel) => {
  const ok = await page.evaluate(async (s) => {
    const el = document.querySelector(s);
    if (!el) return false;
    const b = el.getBoundingClientRect();
    const ix = window.__PHONE_IX;
    ix._vc = { x: b.x + b.width / 2, y: b.y + b.height / 2 };

    await window.__TEST.waitFrames(2);
    return true;
  }, sel);
  if (!ok) return { missing: sel };
  await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(520);
  return page.evaluate(() => ({ chat: !!document.querySelector('.qq-chat'), home: !!document.querySelector('.qq-home') }));
};
report.click = {};
report.click.entered = await page.evaluate(async () => {
  const T = window.__TEST;
  const r = window.__PHONE_IX._rect;
  // 把鼠标放进屏幕矩形（Playwright 无法直接派发 mousemove，用 CDP 式 mouse.move 由外层做）
  const ixx = window.__PHONE_IX;
  return { using: T.phone._using, state: ixx.state, phoneIn: +ixx.phoneIn.toFixed(2), wInteract: +ixx.wInteract.toFixed(2), cursorMode: ixx.cursorMode, rect: r && { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) } };
});
if (report.click.entered.rect) {
  const r0 = report.click.entered.rect;
  await page.mouse.move(r0.x + r0.w * 0.5, r0.y + r0.h * 0.5);
  await page.waitForTimeout(150);
}
report.click.rowToChat = await clickAt('.qq-item');
report.click.backToHome = await clickAt('.qq-back');
// 确保 g1 里有一条任务消息可滑（调度器按时间推，测试不能等）
await page.evaluate(async () => {
  window.__QQ.push('g1', { from: '林小雨', kind: 'task', text: '（滑动测试消息）' });
  window.__QQ.open('g1');
  await window.__TEST.waitFrames(6);
});
report.click.rows = await page.evaluate(() => document.querySelectorAll('.qq-msg-wrap').length);
const box = await page.evaluate(() => {
  const el = document.querySelector('.qq-msg-wrap[data-task="1"]:not([data-acked="1"])') || document.querySelector('.qq-msg-wrap');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
});
if (box) {
  await page.evaluate(async (b) => {
    const ix = window.__PHONE_IX;
    ix._vc = { x: b.x + b.w * 0.4, y: b.y + b.h * 0.5 };

    await window.__TEST.waitFrames(2);
  }, box);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.evaluate(async () => {
      window.__TEST.input.mouseDX -= 13;
      window.__TEST.input.mouseDY += 0;
      await window.__TEST.waitFrames(2);
    });
    await page.waitForTimeout(16);
  }
  await page.mouse.up(); await page.waitForTimeout(450);
  report.click.reveal = await page.evaluate(() => {
    const w = document.querySelector('.qq-msg-wrap.open');
    return w ? getComputedStyle(w.querySelector('.qq-swipe-content')).transform : null;
  });
  await page.evaluate(async (b) => {
    const ix = window.__PHONE_IX;
    // 直接对准"已读"按钮（.qq-swipe-act），比按坐标猜更稳
    const ack = document.querySelector('.qq-msg-wrap.open .qq-swipe-act');
    if (ack) {
      const r = ack.getBoundingClientRect();
      ix._vc = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    } else {
      ix._vc = { x: b.x + b.w - 100, y: b.y + b.h * 0.5 };
    }
    await window.__TEST.waitFrames(2);
  }, box);
  await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(800);
  report.click.ack = await page.evaluate(() => document.querySelectorAll('.qq-msg-wrap[data-acked="1"]').length);
}

// ---- A. 电量严格时间曲线 ----
report.battery = await page.evaluate(async () => {
  const T = window.__TEST, s = T.story;
  T.skipFade();
  const o = {};
  o.started = s.started;
  s.setTime(0); await T.waitFrames(2);
  o.b0 = +s.battery.toFixed(2); o.t0 = +s.storyTime.toFixed(3);
  s.setTime(60); o.b60 = +s.battery.toFixed(2); o.st60 = +s.storyTime.toFixed(3); o.clock60 = s.clock;
  s.setTime(120); o.b120 = +s.battery.toFixed(2); o.st120 = +s.storyTime.toFixed(3); o.sun120 = +s.sunT.toFixed(4);
  s.setTime(200); o.b200 = +s.battery.toFixed(2); o.st200 = +s.storyTime.toFixed(3); o.sun200 = +s.sunT.toFixed(4);
  s.setTime(60);
  const before = s.battery; s.spendMessage('task'); s.spendMessage('story');
  o.spendDelta = +(s.battery - before).toFixed(3);
  s.setTime(120); await T.waitFrames(60);
  o.bAfter1 = +s.battery.toFixed(2);
  o.dead = s.dead; o.state = T.narrative.state; o.tripReason = T.narrative.tripReason || null;
  o.walkMul = T.player.walkSpeedMul;
  s.setTime(0);
  return o;
});

// ---- C. 玻璃反射连续跟随 ----
report.glass = await page.evaluate(async () => {
  const T = window.__TEST;
  T.narrative.started = true; T.story.setTime(0);
  T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, 1.2, -30 * Math.PI / 180);
  await T.waitFrames(40);
  const g = window.__GLASS;
  const r0 = g.stats.renders, f0 = T.frames;
  const costs = [];
  for (let i = 0; i < 30; i++) {
    T.player.setPose(T.player.pos.x, T.player.feet, T.player.pos.z, 1.2 + i * 0.00175, -0.66);
    await T.waitFrames(1);
    costs.push(g.stats.lastCostMs || 0);
  }
  await T.waitFrames(3);
  return {
    async: g.stats.async,
    renders: g.stats.renders - r0,
    frames: T.frames - f0,
    costMedian: costs.slice().sort((a, b) => a - b)[Math.floor(costs.length / 2)],
    bake: g.stats.bake,
  };
});

// ---- D. 过场**纯按时间**（2026-11-13 指令：删掉"走到光球才推进"） ----
report.cutscene = await page.evaluate(async () => {
  const T = window.__TEST, s = T.story, n = T.narrative;
  const o = {};
  T.input.keysEnabled = true; T.input.enabled = true;
  n.state = 0; n.beat = 0; n.started = false; n._tripLatched = false;
  s.setTime(0); await T.waitFrames(3);
  o.stateAt0 = n.state;
  s.setTime(5); await T.waitFrames(3);
  o.stateAt5 = n.state;                       // 5s：不应有过场
  s.setTime(10.2); await T.waitFrames(6);
  o.stateAt10 = n.state; o.beat10 = n.beat;   // 10s：第一段（玩家完全没动）
  // 等第一段过场播完（2.2s 真实时间）
  const t1 = performance.now();
  while (performance.now() - t1 < 2600 && n.state === 1) await T.waitFrames(1);
  o.afterCut0 = n.state;
  s.setTime(45.2); await T.waitFrames(6);
  o.stateAt45 = n.state; o.beat45 = n.beat;   // 45s：第二段，仍然没动
  const t2 = performance.now();
  while (performance.now() - t2 < 2600 && n.state === 1) await T.waitFrames(1);
  s.setTime(85.2); await T.waitFrames(6);
  o.stateAt85 = n.state; o.beat85 = n.beat;   // 85s：第三段
  o.playerMoved = +Math.hypot(T.player.pos.x - o.rectX0 || 0, 0).toFixed(2);
  return o;
});

report.errors = errs.slice(0, 6);
console.log(JSON.stringify(report, null, 1));
const pass = !report.errors.length
  && Math.abs(report.battery.b0 - 21) < 0.5 && report.battery.b60 === 11 && report.battery.b120 === 1 && report.battery.b200 === 1
  && report.battery.spendDelta === 0 && report.battery.dead === false && report.battery.tripReason === null && report.battery.walkMul === 1 && report.battery.bAfter1 === 1
  && report.click.entered.wInteract > 0.9 && report.click.rowToChat.chat === true && report.click.backToHome.home === true
  && report.click.reveal && report.click.reveal.includes('-144') && report.click.ack === 1
  && report.glass.async === true && report.glass.renders >= report.glass.frames * 0.70
  && report.glass.renders > 0 && report.glass.costMedian < 3
  && report.glass.frames / Math.max(1, report.glass.renders) <= 1.35 // 2-slot 异步回读会跳 ~1/4 帧；≤1.35 仍能抓"跳很多"
  && report.cutscene.stateAt0 === 0 && report.cutscene.stateAt5 === 0 && report.cutscene.stateAt10 === 1
  && report.cutscene.afterCut0 === 0
  && report.cutscene.stateAt45 === 1 && report.cutscene.beat45 === 1
  && report.cutscene.stateAt85 === 1 && report.cutscene.beat85 === 2;
console.log(pass ? 'PASS round2' : 'FAIL round2');
await browser.close();
process.exit(pass ? 0 : 1);
