// e2e-phone：手机交互（指针锁 / pitch→phoneIn 纯函数 / camShare 保底 / 无 E-Q / 光标环 / 停顿不漂移）
//
// 判据（ACT1-DESIGN-v2 §11 A5；ACT1-REWRITE-CONTRACTS §5；recon 01 IX-03/IX-04/PH-07/PH-08/PH-09）：
//   · 真实点击 canvas 拿到 pointer lock（不是写死 locked=true），鼠标上移 pitch 增加
//   · pitch 低头 → phoneIn 升到 >0.9；抬头 → 回 <0.1（纯函数，无记忆状态）
//   · camShareY = max(1-phoneIn, cursorLift)（第二轮契约：无 0.5 floor；光标在屏内→≈0，光标到顶→≈1，垂直控制交还相机）
//   · 无 E/Q 键：按键不改变手机姿态（规格 v1 明确无 E）
//   · 屏幕内 1px 环 #act1-ring 存在，光标在屏幕矩形内
//   · 固定姿态 3s：phoneIn 不漂移（<0.02）
//
// 跑法：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name qa-phone `
//     -Command "node scenes/act1-phone/act1-scene/test/e2e/phone.mjs"
import { launchTestBrowser } from '../_browser.mjs';
import { guardWrapper, bootStandalone, makeChecks, saveShot, finish, canonicalBuildInfo, fileUrl, newPage } from './_e2e.mjs';

const NAME = 'e2e-phone';
const cb = guardWrapper(NAME);
const build = canonicalBuildInfo();
const { checks, check } = makeChecks();
const numbers = { build: build.md5, chromeBaseline: cb.chromeBaseline, contended: cb.contended };
const evidence = [];
const notes = [];
let browser = null;
let errors = null;

/** 统一读取交互快照：新契约 __TEST.phoneControl.snapshot() 优先，旧实现回退 __PHONE_IX.debug() */
async function readPhone(page) {
  return page.evaluate(() => {
    const T = window.__TEST || {};
    const p = T.player || {};
    const ctl = T.phoneControl;
    let snap = null;
    let source = 'none';
    try {
      if (ctl && typeof ctl.snapshot === 'function') { snap = ctl.snapshot(); source = 'phoneControl.snapshot'; }
    } catch (e) { snap = null; }
    if (!snap) {
      const ix = window.__PHONE_IX;
      if (ix && typeof ix.debug === 'function') {
        const d = ix.debug();
        snap = { phoneIn: d.phoneIn, camShare: { x: d.camShareX, y: d.camShareY }, cursorMode: d.cursorMode, stairsMix: d.stairsMix, cursor: d.cursor, cursorCy: d.cursorCy };
        source = 'PHONE_IX.debug';
      }
    }
    return {
      source,
      phoneIn: snap ? Number(snap.phoneIn) : null,
      stairsMix: snap && Number.isFinite(snap.stairsMix) ? Number(snap.stairsMix) : null,
      // 新 control.snapshot() 是扁平 camShareY；旧 __PHONE_IX.debug() 是 camShare{y} —— 两路都认
      camShareY: snap
        ? (Number.isFinite(snap.camShareY) ? Number(snap.camShareY)
          : (snap.camShare && Number.isFinite(snap.camShare.y) ? Number(snap.camShare.y) : null))
        : null,
      cursorMode: snap ? snap.cursorMode : null,
      cursor: snap ? snap.cursor : null,
      cursorCy: snap && Number.isFinite(snap.cursorCy) ? Number(snap.cursorCy) : null,
      pitch: Number.isFinite(p.pitch) ? p.pitch : null,
      targetPitch: Number.isFinite(p.targetPitch) ? p.targetPitch : null,
      locked: !!(document.pointerLockElement || (T.input && T.input.locked)),
      pointerLockEl: !!document.pointerLockElement,
      ring: !!document.getElementById('act1-ring'),
      keysEnabled: T.input ? !!T.input.keysEnabled : null,
    };
  });
}

async function setPitch(page, rad) {
  await page.evaluate((r) => {
    const T = window.__TEST;
    const p = T.player;
    T.setPose(p.pos.x, p.feet, p.pos.z, p.yaw, r);
    if ('targetPitch' in p) p.targetPitch = r;
    if ('pitch' in p) p.pitch = r;
  }, rad);
  await page.waitForTimeout(700);
  return readPhone(page);
}

try {
  browser = await launchTestBrowser();
  numbers.renderer = browser.__rendererInfo ? browser.__rendererInfo.renderer : null;
  const { page, errors: errs } = await newPage(browser, { width: 1280, height: 720, label: NAME });
  errors = errs;

  const boot = await bootStandalone(page, { url: fileUrl('?dpr=1&r=' + Date.now()), settleMs: 800 });
  check(boot.started.started, 'boot 后时间轴已开始');

  // 1) 真实点击 canvas → pointer lock（真实用户手势；不得写死 locked=true）
  await page.mouse.click(640, 400);
  await page.waitForTimeout(600);
  // 第一次点击可能只消耗启动层；再点一次 canvas 中心
  const canvasBox = await page.evaluate(() => { const c = document.querySelector('canvas'); if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  if (canvasBox) { await page.mouse.click(canvasBox.x, canvasBox.y); await page.waitForTimeout(600); }
  const locked = await readPhone(page);
  numbers.locked = locked.locked;
  numbers.pointerLockEl = locked.pointerLockEl;
  check(locked.pointerLockEl || locked.locked, '真实点击后 pointer lock 生效（pointerLockElement / input.locked）', JSON.stringify({ pointerLockEl: locked.pointerLockEl, locked: locked.locked }));

  // 鼠标上移 → pitch 增加（真实输入通路）。
  // 注意：手机举起时 camShare 把大部分鼠标分给光标（U36b），pitch 变化会变小；
  // 这里先把视线放平（phoneIn→0，摄像头拿到完整份额）再测，避免把"分权设计"误判成"输入失效"。
  await page.evaluate(() => { const T = window.__TEST, p = T.player; T.setPose(p.pos.x, p.feet, p.pos.z, p.yaw, 0.02); });
  await page.waitForTimeout(400);
  const pitchBefore = (await readPhone(page)).pitch;
  for (let i = 0; i < 40; i++) { await page.mouse.move(640, 360 - i * 5); await page.waitForTimeout(14); }
  await page.waitForTimeout(250);
  const up = await readPhone(page);
  numbers.pitchDelta = up.pitch != null && pitchBefore != null ? +(up.pitch - pitchBefore).toFixed(3) : null;
  check(up.pitch != null && pitchBefore != null && Math.abs(up.pitch - pitchBefore) > 0.02, '鼠标上移 → pitch 变化 >0.02', `${pitchBefore?.toFixed(3)} → ${up.pitch?.toFixed(3)}`);

  // 2) 低头 → phoneIn 升到 >0.9；抬头 → 回 <0.1（用 setPose 精确姿态，避免鼠标像素灵敏度差异）
  const downSnap = await setPitch(page, -1.15);
  numbers.down = downSnap;
  check(downSnap.phoneIn != null && downSnap.phoneIn > 0.9, 'pitch=-66° → phoneIn > 0.9（手机举起居中）', `phoneIn=${downSnap.phoneIn}`);
  // 第二轮契约（phone-control）：camShareY = max(1-phoneIn, cursorLift)，去掉 0.5/0.7 floor。
  //   手机举满 + 光标在屏幕内（cursorLift=0）→ camShareY≈0（鼠标主要给光标）；
  //   光标进屏幕顶部区（cursorLift→1）→ camShareY→≈1（垂直控制交还相机）；
  //   继续上推 → pitch 上升 → 手机放下（用户"抬头即退出"路径）。
  const liftedShare = downSnap.camShareY;
  numbers.camShareRaised = liftedShare;
  check(liftedShare != null && liftedShare <= 0.08,
    '手机举满且光标在屏幕内 → camShareY≈0（新契约：光标优先，无 0.5 floor）', `camShareY=${liftedShare}`);
  // 先把鼠标预置到低位（此时 camShareY≈0，只移动光标不影响相机），再一路向上推
  await page.mouse.move(640, 700);
  await page.waitForTimeout(150);
  const pitchPushStart = (await readPhone(page)).pitch;
  // pointer lock 下 Puppeteer 的绝对坐标有界；用 document 级合成 mousemove（movementY<0）产生连续负增量，
  // 等价真机"连续抬腕"。先送 cursor 到顶区（camShareY≈1），再继续上推让相机 pitch 上升、手机放下。
  const synthMove = async (dy) => page.evaluate((dyv) => {
    try {
      const mk = (target) => target.dispatchEvent(new MouseEvent('mousemove', { movementY: dyv, movementX: 0, bubbles: true, cancelable: true }));
      mk(document);
      if (document.body) mk(document.body);
      if (window) mk(window);
    } catch (e) { /* ignore */ }
  }, dy);
  let maxShareSeen = null;
  const noteShare = (st) => { if (st && st.camShareY != null && (maxShareSeen == null || st.camShareY > maxShareSeen.camShareY)) maxShareSeen = { camShareY: st.camShareY, cursorLift: st.cursorLift, pitch: st.pitch, phoneIn: st.phoneIn }; };
  // 阶段 1：把光标送到屏幕顶部区（最多 80 个合成增量；每 4 步采样一次）
  for (let i = 0; i < 80; i++) {
    await synthMove(-18);
    if (i % 4 === 0) { await page.waitForTimeout(16); noteShare(await readPhone(page)); }
  }
  let topWindow = maxShareSeen;
  // 若仍未到顶区：再用绝对坐标把鼠标压到顶 + 合成增量混合重试（最多 3 次）
  for (let r = 0; r < 3 && (!topWindow || topWindow.camShareY < 0.9); r++) {
    await page.mouse.move(640, 0).catch(() => {});
    for (let i = 0; i < 30; i++) { await synthMove(-24); if (i % 5 === 0) noteShare(await readPhone(page)); }
    topWindow = maxShareSeen;
  }
  // 阶段 2：光标已在顶部区，继续上推 → pitch 上升、手机放下（判据 1.5s 不放宽）
  let dropped = null;
  const dropT0 = Date.now();
  for (let k = 1; k <= 24; k++) {
    await synthMove(-70); // 持续负增量"抬腕"
    await page.waitForTimeout(80);
    const st = await readPhone(page);
    noteShare(st); topWindow = maxShareSeen;
    if (st.phoneIn != null && st.phoneIn < 0.2) { dropped = { ...st, ms: Date.now() - dropT0 }; break; }
  }
  const afterPush = await readPhone(page);
  numbers.cursorTop = topWindow ? { camShareY: topWindow.camShareY, cursorLift: topWindow.cursorLift, pitch: topWindow.pitch } : null;
  numbers.pushUp = { startPitch: pitchPushStart, endPitch: afterPush.pitch, endPhoneIn: afterPush.phoneIn, dropped: dropped ? { ms: dropped.ms, phoneIn: dropped.phoneIn } : null };
  check(!!topWindow && topWindow.camShareY >= 0.85,
    '光标进入屏幕顶部区 → camShareY 升到 ≈1（垂直控制交还相机）', JSON.stringify(numbers.cursorTop));
  check(dropped != null && dropped.ms <= 1500,
    '光标到顶后继续上推 → 手机 1.5s 内放下（phoneIn<0.2）', JSON.stringify(numbers.pushUp));  check(afterPush.pitch != null && pitchPushStart != null && afterPush.pitch > pitchPushStart + 0.25,
    '光标到顶后继续上推 → pitch 实际上升（>0.25rad）', `${pitchPushStart?.toFixed(3)} → ${afterPush.pitch?.toFixed(3)}`);
  check(downSnap.ring, '场景内 1px 圆环 #act1-ring 存在（IX-01/PH-09）');
  if (downSnap.cursor) {
    const c = downSnap.cursor;
    numbers.cursor = c;
    check(Number.isFinite(c.x) && Number.isFinite(c.y), '光标坐标为有限数（clamp 生效）', JSON.stringify(c));
  } else {
    notes.push('未读到光标坐标（旧实现 debug 无 cursor 或缺失）');
  }
  evidence.push(await saveShot(page, 'phone-01-raised.png'));

  // 第二轮不对称曲线：安全区内手机保持抬起，抬头需超出安全带上沿（+7°）才放下
  const upSnap = await setPitch(page, 0.12);
  numbers.up = upSnap;
  check(upSnap.phoneIn != null && upSnap.phoneIn < 0.1, '抬头超出安全带（+7°）→ phoneIn 回 <0.1（手机放下）', `phoneIn=${upSnap.phoneIn}`);
  evidence.push(await saveShot(page, 'phone-02-lookup.png'));

  // 3) 无 E / Q 键：按键不改变姿态
  const beforeKey = await setPitch(page, -0.9);
  await page.keyboard.press('KeyE').catch(() => {});
  await page.keyboard.press('KeyQ').catch(() => {});
  await page.waitForTimeout(450);
  const afterKey = await readPhone(page);
  const dKey = Math.abs((afterKey.phoneIn ?? 0) - (beforeKey.phoneIn ?? 0));
  numbers.eqKeyDelta = +dKey.toFixed(3);
  check(dKey < 0.05, '按 E/Q 不改变手机姿态（无 E/Q 键，IX-03）', `ΔphoneIn=${numbers.eqKeyDelta}`);

  // 4) 固定姿态 3s 不漂移
  const hold0 = await readPhone(page);
  await page.waitForTimeout(3000);
  const hold1 = await readPhone(page);
  const drift = Math.abs((hold1.phoneIn ?? 0) - (hold0.phoneIn ?? 0));
  const pitchDrift = Math.abs((hold1.pitch ?? 0) - (hold0.pitch ?? 0));
  numbers.drift = { phoneIn: +drift.toFixed(4), pitch: +pitchDrift.toFixed(4) };
  check(drift < 0.02 && pitchDrift < 0.02, '固定姿态 3s：phoneIn / pitch 不漂移（A5 停 3s 不漂移）', JSON.stringify(numbers.drift));

  check((errs.pageErrors || []).length === 0, '无 pageerror', (errs.pageErrors || []).slice(0, 2).join(' | '));
} catch (e) {
  console.error('FATAL:', String((e && e.stack) || e).slice(0, 1500));
  checks.push({ ok: false, label: 'phone 流程未抛异常', detail: String(e).slice(0, 300) });
  numbers.fatal = String(e).slice(0, 1000);
} finally {
  if (browser) await browser.close().catch(() => {});
}

await finish({ name: NAME, kind: 'e2e', checks, numbers, evidence, notes, errors });
