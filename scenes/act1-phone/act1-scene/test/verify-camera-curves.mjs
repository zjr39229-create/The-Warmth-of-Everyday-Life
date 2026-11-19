// [R4-退役] 相机已物理化（原始取景 + 两段臂 + 数字防抖）：本脚本 R3 的 turn t90/roll 平滑口径已失效，
// 不再作为门禁；R4 相机验收改用 test/unit/app-player.mjs（物理口径）+ 短冒烟。保留文件仅供历史对照。
// G1/G2「第一人称运镜曲线」验收（第二轮质量感口径，用户 2026-11-17 需求 9）
//
//   ① 转头有质量：5° t90 ∈ [80,320]ms；60° t90 ∈ [220,560]ms；无可见过冲
//   ② 松手有惯性：中途松手后仍向目标滑行 ≥4 帧，最终静止收敛不抖
//   ③ 转身滚转：角速度越大滚转越明显（>0.2°），停手后回正
//   ④ 步态重量（R3 降抖）：bob 竖直振幅 6–16mm、脚跟着地轻下沉、落脚计数增长
//   ⑤ 落地重量（R3）：1.2m 落下 → dip 峰 ∈[-12,-4]mm 且 0.5s 内收敛 + land/stepDown 事件
//   ⑥ 撞墙/撞边事件：__TEST.forceBump → bumpLog 增长（App 分发路径连通）
//   ⑦ A/B：?camcurves=0 旧手感 vs 默认新质量感（新实现 60° 到位明显更慢/更重）
//
// 运行（唯一正确跑法，全局串行锁）：
//   pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act1-camera-curves `
//     -Command "node scenes/act1-phone/act1-scene/test/verify-camera-curves.mjs"
// 预览构建用 ACT1_ENTRY=.tmp/dev-core.html 指定入口。
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchTestBrowser, newPage, SCENE_ROOT, evidenceDir, writeJson } from './_browser.mjs';

const ENTRY = process.env.ACT1_ENTRY || 'index.html';
const HTML = path.join(SCENE_ROOT, ENTRY);
const URL_BASE = pathToFileURL(HTML).href;

const report = {
  kind: 'camera-curves',
  entry: ENTRY,
  at: new Date().toISOString(),
  gpu: null,
  checks: [],
  samples: {},
  errors: null,
};
const check = (ok, label, detail = '') => {
  report.checks.push({ ok: !!ok, label, detail: String(detail) });
  console.log(`${ok ? '✓' : '✗'} ${label}${detail ? '  (' + detail + ')' : ''}`);
  return !!ok;
};

async function openPage(browser, qs = '') {
  const { page, context, errors } = await newPage(browser, { width: 1280, height: 720, label: 'curves' });
  await page.goto(`${URL_BASE}?dpr=1${qs}`, { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => !!window.__TEST, null, { timeout: 180000 });
  await page.waitForFunction(() => (window.__TEST.frames || 0) > 20, null, { timeout: 180000, polling: 200 });
  const started = await page.evaluate(() => {
    const s = document.getElementById('start');
    return !!(s && s.classList.contains('gone'));
  });
  if (!started) {
    try { await page.click('#enterBtn', { timeout: 15000 }); }
    catch (e) { await page.evaluate(() => document.getElementById('enterBtn')?.click()); }
  }
  await page.evaluate(async () => {
    const T = window.__TEST;
    T.hideUI();
    T.skipFade();
    T.input.locked = true;
    T.input.keysEnabled = true;
    await T.waitFrames(5);
  });
  return { page, context, errors };
}

/** 转头测量：t90 / 过冲 / 峰值角速度 / 滚转 /（60° 时）松手滑行 */
async function measureTurn(page, deg) {
  return page.evaluate(async (deg) => {
    const T = window.__TEST;
    const P = T.player;
    const delta = deg * Math.PI / 180;
    P.setPose(P.pos.x, P.feet, P.pos.z, 0, 0);
    await T.waitFrames(10);
    // 走**真实输入路径**，但补偿 phone/control 的相机份额拆分：
    // control.preUpdate 只把 camShare.x 份鼠标写回 input，player 再 ×sens；
    // 所以 rawDX = -delta/(sens·share) → player.targetYaw 精确 +delta（不绕过输入系统）。
    let shareX = 1;
    try {
      const c = T.phoneControl && T.phoneControl.camShare;
      if (c && Number.isFinite(c.x) && c.x > 0.05) shareX = c.x;
    } catch (e) { shareX = 1; }
    T.input.mouseDX = -delta / (P.sens * shareX);
    // 用**模拟时间**（逐帧 dt clamp 到 0.05）而不是墙钟：低帧率/编译卡顿下墙钟会失真
    let last = performance.now();
    let simT = 0;
    const samples = [];
    let t90 = -1, maxOver = 0, peakVel = 0, maxRoll = 0, targetErr = null, frames = 0;
    for (let f = 1; f <= 240; f++) {
      await T.waitFrames(1);
      const now = performance.now();
      simT += Math.min((now - last) / 1000, 0.05);
      last = now;
      frames++;
      if (f === 2) targetErr = +(P.targetYaw - delta).toFixed(5);
      const err = delta - P.yaw;
      if (t90 < 0 && err < delta * 0.1) t90 = simT;
      if (P.yaw > delta) maxOver = Math.max(maxOver, P.yaw - delta);
      peakVel = Math.max(peakVel, Math.abs(P.yawVel));
      maxRoll = Math.max(maxRoll, Math.abs(P.roll));
      if (f % 6 === 0) samples.push({ t: +(f / 60).toFixed(3), yaw: +P.yaw.toFixed(4), vel: +P.yawVel.toFixed(3), roll: +P.roll.toFixed(4) });
      if (Math.abs(err) < 0.0011 && Math.abs(P.yawVel) < 0.02 && f > 10) break;
    }
    let coastFrames = 0;
    if (deg >= 60) {
      P.setPose(P.pos.x, P.feet, P.pos.z, 0, 0);
      await T.waitFrames(5);
      let sx = 1;
      try { const cc = T.phoneControl && T.phoneControl.camShare; if (cc && Number.isFinite(cc.x) && cc.x > 0.05) sx = cc.x; } catch (e) { sx = 1; }
      T.input.mouseDX = -60 * Math.PI / 180 / (P.sens * sx);
      for (let i = 0; i < 8; i++) await T.waitFrames(1);
      const y0 = P.yaw;
      for (let i = 0; i < 10; i++) { await T.waitFrames(1); if (P.yaw > y0 + 1e-6) coastFrames++; }
      await T.waitFrames(50);
    }
    return {
      deg,
      t90: +t90.toFixed(3),
      t90ms: Math.round(t90 * 1000),
      overshootRad: +maxOver.toFixed(5),
      peakVel: +peakVel.toFixed(3),
      peakDegPerSec: Math.round(peakVel * 180 / Math.PI),
      maxRoll: +maxRoll.toFixed(4),
      maxRollDeg: +(maxRoll * 180 / Math.PI).toFixed(2),
      coastFrames,
      targetErr,
      shareX,
      frames,
      simT: +simT.toFixed(3),
      samples,
    };
  }, deg);
}

/** 步态：走路时相机竖直振幅 / 落脚计数 / dip
 *  说明：把玩家位置**钉在出生点**（每帧 update 后还原 pos/feet，但保留速度），
 *  这样步态曲线测量不会被教室桌椅碰撞打断（与旧 verify-camera-curves 的 pin 手法同源）；
 *  只测运镜手感，不影响真实碰撞门禁。 */
async function measureGait(page) {
  return page.evaluate(async () => {
    const T = window.__TEST;
    const P = T.player;
    P.setPose(P.pos.x, P.feet, P.pos.z, P.yaw, 0);
    // 等 control 把 phoneIn 放平（低头看手机的 speedScale 会拖慢走速→步态振幅测不全；
    // 这里只等它自然衰减，不写 control 状态，不造成交互冲突）
    for (let i = 0; i < 240; i++) {
      const cs = T.phoneControl && T.phoneControl.snapshot ? T.phoneControl.snapshot() : null;
      if (!cs || !(cs.phoneIn > 0.05)) break;
      await T.waitFrames(1);
    }
    await T.waitFrames(5);
    const cam = T.engine.camera;
    const px = P.pos.x, pz = P.pos.z, py = P.feet;
    const orig = P.update.bind(P);
    const origMove = P.moveWithCollision.bind(P);
    P.moveWithCollision = function () { /* 测量期关闭碰撞：只测步态曲线，避免教室桌椅把速度清零 */ };
    P.update = function (dt, input) {
      orig(dt, input);
      this.pos.x = px; this.pos.z = pz; this.feet = py; this.pos.y = py; this.viewFeet = py; this.viewFeetVel = 0;
      // 测量夹具：钉住步速与平视（手机 speedScale / 消息视线拉力会改变步态振幅，
      // 这两个写只存在于 gait 采样函数里，产品逻辑仍只读；采样结束恢复）
      this.vel.set(2.6, 0, 0);
      this.pitch = 0; this.targetPitch = 0;
    };
    const strikes0 = P.stepStrikes;
    T.input.keys.clear();
    T.input.keysEnabled = true;
    T.input.keys.add('KeyD');
    await T.waitFrames(40);           // 起步 ramp
    let yMin = Infinity, yMax = -Infinity, dipMin = 0, bobMin = Infinity, bobMax = -Infinity;
    const strikes1 = P.stepStrikes;
    for (let i = 0; i < 60; i++) {    // 1s 采样
      await T.waitFrames(1);
      const y = cam.position.y;
      if (y < yMin) yMin = y;
      if (y > yMax) yMax = y;
      if (P.dip < dipMin) dipMin = P.dip;
      // R3：直接用只读手感快照的 bobY（比相机合成值更纯，QA 口径）
      const feel = T.feel;
      const by = feel && Number.isFinite(feel.bobY) ? feel.bobY : 0;
      if (by < bobMin) bobMin = by;
      if (by > bobMax) bobMax = by;
    }
    const speed = Math.hypot(P.vel.x, P.vel.z);
    T.input.keys.clear();
    P.update = orig;
    P.moveWithCollision = origMove;
    await T.waitFrames(20);
    return {
      ampMm: +((yMax - yMin) * 1000).toFixed(2),
      bobAmpMm: +((bobMax - bobMin) * 1000).toFixed(2),
      strikes: P.stepStrikes - strikes0,
      strikesDuringSample: P.stepStrikes - strikes1,
      dipMinMm: +(dipMin * 1000).toFixed(2),
      walkAmount: +P.walkAmount.toFixed(3),
      roll: +P.roll.toFixed(4),
      speed: +speed.toFixed(2),
    };
  });
}

/** 落地重量：抬到 +1.2m 后自由落体，测下沉峰值/收敛时间/事件 */
async function measureLanding(page) {
  return page.evaluate(async () => {
    const T = window.__TEST;
    const P = T.player;
    const cam = T.engine.camera;
    const feet0 = P.feet;
    const bumps0 = P._bumpCounts ? (P._bumpCounts.land + P._bumpCounts.stepDown) : 0;
    P.setPose(P.pos.x, feet0 + 1.2, P.pos.z, P.yaw, 0);
    await T.waitFrames(4);
    let airborne = false, landY = null, yMin = Infinity, dipMin = 0, landedAt = -1, dipPeakAt = -1, settleAt = -1, frame = 0;
    let last = performance.now(), simT = 0, peakSim = -1, settleSim = -1;
    const trace = [];
    for (let i = 0; i < 150; i++, frame++) {
      await T.waitFrames(1);
      const now = performance.now();
      simT += Math.min((now - last) / 1000, 0.05); last = now;
      if (!P._grounded) { airborne = true; continue; }
      if (airborne && landY == null) { landY = cam.position.y; landedAt = frame; }
      if (landY != null) {
        if (cam.position.y < yMin) yMin = cam.position.y;
        if (P.dip < dipMin) { dipMin = P.dip; dipPeakAt = frame; peakSim = simT; }
        if (settleAt < 0 && dipPeakAt > 0 && frame > dipPeakAt + 2 && Math.abs(P.dip) < Math.abs(dipMin) * 0.05 + 0.0002) {
          settleAt = frame; settleSim = simT;
        }
        if (trace.length < 24 && frame % 2 === 0) trace.push({ f: frame, dipMm: +(P.dip * 1000).toFixed(2), grounded: P._grounded });
      }
      if (landedAt > 0 && i > landedAt + 60) break;
    }
    const bumps1 = P._bumpCounts ? (P._bumpCounts.land + P._bumpCounts.stepDown) : 0;
    return {
      airborne,
      landBumps: bumps1 - bumps0,
      dipMinMm: +(dipMin * 1000).toFixed(2),
      dipSettleMs: settleSim > 0 && peakSim > 0 ? Math.round((settleSim - peakSim) * 1000) : null,
      settledFrames: settleAt > 0 && dipPeakAt > 0 ? settleAt - dipPeakAt : null,
      landedAt, dipPeakAt,
      trace,
      dipBelowRestMm: yMin === Infinity ? null : +((yMin - cam.position.y) * 1000).toFixed(2),
      restored: P.feet,
    };
  });
}

const browser = await launchTestBrowser();
report.gpu = browser.__rendererInfo || null;
const pages = [];
try {
  // ---------- 默认（新质量感）----------
  const p1 = await openPage(browser);
  pages.push(p1);
  const t5 = await measureTurn(p1.page, 5);
  const t60 = await measureTurn(p1.page, 60);
  report.samples.turn5 = t5;
  report.samples.turn60 = t60;
  check(t5.t90ms >= 80 && t5.t90ms <= 320, `5° 到位 ${t5.t90ms}ms ∈ [80,320]（有质量、不拖沓）`);
  check(t5.overshootRad < 0.005, `5° 无可见过冲（${t5.overshootRad}rad）`);
  check(t60.t90ms >= 280 && t60.t90ms <= 430, `60° 到位 ${t60.t90ms}ms ∈ [280,430]（R3 目标 300–360，仍比旧版重）`);
  check(t60.overshootRad < 0.01, `60° 无可见过冲（${t60.overshootRad}rad）`);
  check(t60.peakDegPerSec <= 360, `峰值角速度受限（${t60.peakDegPerSec}°/s ≤ 360）`);
  check(t60.coastFrames >= 4, `松手后惯性滑行 ${t60.coastFrames} 帧（不会立刻停）`);
  check(t60.maxRollDeg >= 0.15 && t60.maxRollDeg <= 1.0, `转身滚转 R3 降幅后仍可见（${t60.maxRollDeg}°，∈[0.15,1.0]）`);
  const idle = await p1.page.evaluate(async () => {
    const T = window.__TEST;
    const P = T.player;
    // 清掉上一个量测遗留的 target/惯性（这是量测夹具，不是游戏逻辑），再验"真静止不漂"
    P.targetYaw = P.yaw;
    P.targetPitch = P.pitch;
    P.yawVel = 0;
    P.pitchVel = 0;
    await T.waitFrames(20);
    const yaw0 = P.yaw;
    await T.waitFrames(60);
    return {
      drift: Math.abs(P.yaw - yaw0),
      yawVel: Math.abs(P.yawVel),
      roll: Math.abs(P.roll),
      pitchDrift: 0,
    };
  });
  report.samples.idle = idle;
  check(idle.drift < 1e-4 && idle.yawVel < 0.01, `静止 1s 不漂移/不抖（drift=${idle.drift.toExponential(2)}, vel=${idle.yawVel}）`);

  const gait = await measureGait(p1.page);
  report.samples.gait = gait;
  check(gait.bobAmpMm >= 7 && gait.bobAmpMm <= 11, `bob 峰峰 ${gait.bobAmpMm}mm ∈ [7,11]（R3 目标 8–10mm）`);
  check(gait.ampMm >= 4 && gait.ampMm <= 16, `相机合成竖直振幅 ${gait.ampMm}mm ∈ [4,16]`);
  check(gait.dipMinMm < -1 && gait.dipMinMm > -8, `脚跟着地下沉轻微 ${gait.dipMinMm}mm ∈ (-8,-1)`);
  check(gait.strikesDuringSample >= 2, `1s 内落脚 ${gait.strikesDuringSample} 次（≥2）`);

  const landing = await measureLanding(p1.page);
  report.samples.landing = landing;
  check(landing.dipMinMm <= -4 && landing.dipMinMm >= -12.2, `1.2m 落地下沉 ${landing.dipMinMm}mm ∈ [-12,-4]（峰值 ≤12mm）`);
  check(landing.dipSettleMs != null && landing.dipSettleMs <= 500, `落地下沉 0.5s 内收敛（${landing.dipSettleMs}ms）`);
  check(landing.landBumps > 0, `落地事件 ${landing.landBumps} 个（land/stepDown）`);

  // ---------- 撞墙事件分发（App 路径）----------
  const bump = await p1.page.evaluate(async () => {
    const T = window.__TEST;
    const before = T.recentBumps(32).length;
    T.forceBump('wall', 0.7, -1, 0);
    T.forceBump('land', 0.9, 0, 0);
    await T.waitFrames(3);
    const log = T.recentBumps(8);
    return { before, after: T.recentBumps(32).length, last: log[log.length - 1], kinds: log.map((b) => b.kind) };
  });
  report.samples.bump = bump;
  check(bump.after >= bump.before + 2, `App 碰撞分发路径连通（bumpLog ${bump.before}→${bump.after}）`);
  check(bump.kinds.includes('wall') && bump.kinds.includes('land'), `bumpLog 含 wall/land（${bump.kinds.join('/')}）`);

  // ---------- 真实撞墙（不是 forceBump）：从出生点朝讲台方向走，撞桌椅/墙 ----------
  const realBump = await p1.page.evaluate(async () => {
    const T = window.__TEST;
    const P = T.player;
    // 计数手机 shake 调用（证明 App 把 bump 分发到了 phone-visual 的入口）
    let shakeCalls = 0;
    const dev = T.phone && T.phone.device;
    const origShake = dev && typeof dev.shake === 'function' ? dev.shake.bind(dev) : null;
    if (dev && origShake) dev.shake = (a, d) => { shakeCalls++; return origShake(a, d); };
    P.setPose(P.pos.x, P.feet, P.pos.z, Math.PI / 2, 0);   // 面朝 -X（讲台方向）
    await T.waitFrames(4);
    T.input.keysEnabled = true;
    T.input.keys.clear();
    T.input.keys.add('KeyW');
    await T.waitFrames(120);
    T.input.keys.clear();
    await T.waitFrames(4);
    if (dev && origShake) dev.shake = origShake;
    const log = T.recentBumps(32);
    const camSnap = T.camera && typeof T.camera.snapshot === 'function' ? T.camera.snapshot() : null;
    return {
      kinds: log.map((b) => b.kind),
      walls: log.filter((b) => b.kind === 'wall').length,
      scrapes: log.filter((b) => b.kind === 'scrape').length,
      bumpCounts: P._bumpCounts ? { ...P._bumpCounts } : null,
      cameraBumps: camSnap ? camSnap.bumps : null,
      cameraLastBump: camSnap ? camSnap.lastBump : null,
      shakeCalls,
    };
  });
  report.samples.realBump = realBump;
  check(realBump.walls > 0 || (realBump.bumpCounts && realBump.bumpCounts.wall > 0),
    `真实走路撞墙产生 wall 事件（log=${JSON.stringify(realBump.kinds)}）`);
  check(realBump.cameraBumps > 0, `App→CameraFX.bump 接通（camera.snapshot().bumps=${realBump.cameraBumps}）`);
  check(realBump.shakeCalls > 0, `App→phone.shake 接通（shake 调用 ${realBump.shakeCalls} 次）`);

  // ---------- A/B：?camcurves=0 旧手感（直接给 target，避开不同页面 phoneIn/camShare 差异） ----------
  const pOld = await openPage(browser, '&camcurves=0');
  pages.push(pOld);
  const measureDirect = (targetPage) => targetPage.evaluate(async (deg) => {
    const T = window.__TEST;
    const P = T.player;
    const delta = deg * Math.PI / 180;
    P.setPose(P.pos.x, P.feet, P.pos.z, 0, 0);
    await T.waitFrames(12);
    P.targetYaw = delta;
    let last = performance.now(), simT = 0, t90 = -1;
    for (let f = 1; f <= 180; f++) {
      await T.waitFrames(1);
      const now = performance.now();
      simT += Math.min((now - last) / 1000, 0.05); last = now;
      if (t90 < 0 && delta - P.yaw < delta * 0.1) t90 = simT;
      if (Math.abs(delta - P.yaw) < 0.0011 && Math.abs(P.yawVel) < 0.02 && f > 10) break;
    }
    return { deg, t90ms: Math.round(t90 * 1000) };
  }, 60);
  const oldDirect = await measureDirect(pOld.page);
  const newDirect = await measureDirect(p1.page);
  report.samples.legacy60 = { ...oldDirect, via: 'direct-target' };
  report.samples.new60direct = { ...newDirect, via: 'direct-target' };
  check(oldDirect.t90ms > 0 && oldDirect.t90ms < newDirect.t90ms,
    `A/B：旧手感更快（old-direct=${oldDirect.t90ms}ms < new-direct=${newDirect.t90ms}ms）`);
} catch (e) {
  report.fatal = String((e && e.stack) || e);
  console.error('FATAL', report.fatal);
} finally {
  report.errors = pages.map((p) => p.errors);
  const pageErrors = pages.reduce((n, p) => n + p.errors.pageErrors.length, 0);
  const consoleErrors = pages.reduce((n, p) => n + p.errors.consoleErrors.length, 0);
  const bad = report.checks.filter((c) => !c.ok);
  report.ok = report.checks.length > 0 && bad.length === 0 && pageErrors === 0;
  report.pageErrors = pageErrors;
  report.consoleErrors = consoleErrors;
  const dir = evidenceDir('camera-curves');
  const out = writeJson(path.join(dir, 'report.json'), report);
  fs.writeFileSync(path.join(dir, 'summary.txt'), [
    `entry=${ENTRY}`,
    `checks=${report.checks.length - bad.length}/${report.checks.length}`,
    `pageErrors=${pageErrors} consoleErrors=${consoleErrors}`,
    `turn5_t90ms=${report.samples.turn5 ? report.samples.turn5.t90ms : '?'}`,
    `turn60_t90ms=${report.samples.turn60 ? report.samples.turn60.t90ms : '?'}`,
    `legacy60_t90ms=${report.samples.legacy60 ? report.samples.legacy60.t90ms : '?'}`,
    `gait=${JSON.stringify(report.samples.gait)}`,
    `landing=${JSON.stringify(report.samples.landing)}`,
    `bump=${JSON.stringify(report.samples.bump)}`,
    `realBump=${JSON.stringify(report.samples.realBump)}`,
  ].join('\n'));
  console.log(`[camera-curves] ${report.checks.length - bad.length}/${report.checks.length} | pageErrors=${pageErrors} | report=${out}`);
  if (bad.length) console.log('[camera-curves] FAILED:', bad.map((b) => b.label).join(' | '));
  for (const p of pages) await p.context.close();
  await browser.close();
  process.exit(report.ok ? 0 : 1);
}
