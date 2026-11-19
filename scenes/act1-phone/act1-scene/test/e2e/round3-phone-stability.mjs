// e2e-round3-phone-stability：第三轮必修1 —— 重量感抖动过狠过生硬 + 手机抬起/放下偶发异常（异常变大靠近屏幕）
//
// 用户反馈（round3）：①重量感抖动过狠过生硬；手机抬起/放下偶发异常（如异常变大、靠近屏幕）。
// Lead recon：canonical 6B4B9610 → maxRigLagDeg=54.4°、屏幕投影面积单帧跳变 36.8×、maxAreaOverMedian=36.6、
//   minPivotZ=-0.4135、raised pitch 二阶差分 0.008；根因=rig 旋转限幅反转 + 抖动幅度过大。
//
// 判据（独立、不放宽用户要求）：
//   a) maxRigLagDeg ≤8°；手机抬起（phoneIn>0.9）时 ≤2°
//   b) 抬起态（phoneIn>0.95）屏幕投影面积：单帧跳变 ≤15%、maxAreaOverMedian ≤1.15
//   c) raise/lower 各在 1.5s 内到端点（≥0.95 / ≤0.1），中途无反向抖动（单调容差 0.06）
//   d) pivot 距相机 z ∈ [-0.44,-0.14]；device.snapshot().boundsViolations===0（无 violations）
//   e) 真实点击回归：pointer lock 下点击 QQ item 必须产生 UI DOM click；-20° 安全带顶半屏 item 可点
//   f) 相机手感：走路竖直 bob 峰峰 ≤10mm；落地 dip ≤12mm；滚转（roll+turnRoll）≤1°
//   g) 无 pageerror / webglcontextlost
//
// 旧版（canonical 6B4B9610）预期红：a/b/d 及部分手感项。
import {
  withRound2, bootStandalone, lockPointer, readPhone, setPitch, sleep, now, installPhoneSampler,
  readRows, posePlayer, readDevice, ensureQQHome, findClickableItems, findClickPoints, moveCursorTo,
  cursorHit, installClickSpy, clearClicks, readClicks, readQuad,
} from './_round3.mjs';
import { pauseDirector, waitGazeIdle } from './_round2.mjs';

const LIMITS = Object.freeze({
  rigMaxDeg: 8,
  rigRaisedMaxDeg: 2,
  areaJumpRatio: 0.15,
  areaOverMedian: 1.15,
  raiseSec: 1.5,
  lowerSec: 1.5,
  monotonicTol: 0.06,
  pivotZMin: -0.44,
  pivotZMax: -0.14,
  bobP2PMm: 10,
  landDipMm: 12,
  turnRollDeg: 1.0,
  walkRollRmsDeg: 2.0,
  frameRollDeltaDeg: 0.3,
});

const areaOf = (r) => (r.rect && r.rect.w > 0 && r.rect.h > 0 ? r.rect.w * r.rect.h : null);
const pct = (v, d = 3) => (Number.isFinite(v) ? +v.toFixed(d) : null);

await withRound2('e2e-round3-phone-stability', async (ctx) => {
  const { check, numbers, notes } = ctx;
  const { page } = await ctx.newPage();
  await bootStandalone(page, { settleMs: 1000 });
  await sleep(500);
  const locked = await lockPointer(page);
  check(locked, 'pointer lock 生效（真实输入基线）');

  const S = await installPhoneSampler(page);
  const t0 = S.startPageTime; // page performance.now 绝对基准
  const T = async () => (await now(page)) - t0; // 相对采样器时间

  // 暂停 director（scenario t≈3s 会自动推消息 → 视线拉力会把手机抬起/与我们的 raise/lower 冲突）；
  // 先冻结时间轴并等拉力结束，保证 raise/lower 测量是纯曲线行为。
  const paused = await pauseDirector(page, true);
  const idle = await waitGazeIdle(page, 2000);
  numbers.directorPaused = paused;
  numbers.gazeIdle = idle;
  const startPose = await page.evaluate(() => {
    const p = window.__TEST.player;
    return { x: p.pos.x, feet: p.feet, z: p.pos.z, yaw: p.yaw };
  });
  numbers.startPose = startPose;

  // ---------------- 1) 反复 raise/lower（各 4 次；单次环境抖动可重试一次，判据不放宽） ----------------
  const transitions = [];
  const holdPitch = async (rad, totalMs) => {
    const n = Math.ceil(totalMs / 250);
    for (let i = 0; i < n; i++) {
      await setPitch(page, rad);
      await sleep(250);
    }
  };
  const phoneNow = async () => (await readPhone(page)).phoneIn;
  // 起点：先确保手机放下（避免 spawn 就是看手机姿态 + 开场相机动画干扰第一个 lower）
  await holdPitch(0.18, 1200);
  await sleep(400);
  numbers.transitionStartPhoneIn = await phoneNow();
  const runTransition = async (kind) => {
    const targetPhone = kind === 'raise' ? 0.95 : 0.10;
    const tr = await T();
    await holdPitch(kind === 'raise' ? -1.15 : 0.18, 1650);
    await sleep(120);
    return { kind, t0: tr };
  };
  for (let c = 0; c < 4; c++) {
    for (const kind of ['raise', 'lower']) {
      let attempt = await runTransition(kind);
      transitions.push(attempt);
      // 环境干扰（开场相机动画/rAF 断档）导致单次异常 → 先归位再重试一次；判据仍按 1.5s/单调性
      const rowsNow = await page.evaluate((t0) => {
        const S = window.__R3S; if (!S) return [];
        return S.rows.filter((r) => r.t >= t0 && r.t <= t0 + 1500 && r.phoneIn != null).map((r) => r.phoneIn);
      }, attempt.t0);
      const reached = rowsNow.some((p) => (kind === 'raise' ? p >= 0.95 : p <= 0.10));
      if (!reached) {
        attempts.push({ kind, retry: true });
        await holdPitch(kind === 'raise' ? 0.18 : -1.15, 700);
        await holdPitch(kind === 'raise' ? -1.15 : 0.18, 1650);
        transitions.push(await runTransition(kind));
      }
    }
  }
  numbers.transitions = transitions.map((t) => ({ kind: t.kind, t0: pct(t.t0, 0) }));
  numbers.transitionRetries = numbers.transitions.length - 8;

  // ---------------- 2) 平地行走 + 转身（bob/roll 观测窗口） ----------------
  await setPitch(page, 0.02);
  await sleep(450);
  const tWalk = await T();
  await page.keyboard.down('KeyW').catch(() => {});
  await sleep(2200);
  const tWalkStraightEnd = await T(); // 直线走路窗口结束（之后的转身/碰撞不计入 bob/roll 平滑度统计）
  for (let i = 0; i < 14; i++) {
    await page.mouse.move(640 + (i % 2 ? -1 : 1) * (i + 1) * 26, 360);
    await sleep(55);
  }
  await sleep(700);
  await page.keyboard.up('KeyW').catch(() => {});
  const tWalkEnd = await T();
  numbers.walkWindow = { start: pct(tWalk, 0), straightEnd: pct(tWalkStraightEnd, 0), end: pct(tWalkEnd, 0) };

  // ---------------- 3) 撞墙（真实输入；撞不到也保留场景，bump 由相机通道观测） ----------------
  const st = await page.evaluate(() => {
    const p = window.__TEST.player;
    return { x: p.pos.x, feet: p.feet, z: p.pos.z, yaw: p.yaw };
  });
  await posePlayer(page, { x: st.x, feet: st.feet, z: st.z, yaw: 0, pitch: 0.02 });
  await sleep(350);
  await page.keyboard.down('KeyW').catch(() => {});
  await sleep(1500);
  await page.keyboard.up('KeyW').catch(() => {});
  await sleep(350);
  await ctx.shot('round3-phone-walk-wall');

  // ---------------- 4) 半抬 + 快速转身（最易触发 rig lag 的窗口） ----------------
  for (let c = 0; c < 2; c++) {
    await setPitch(page, -0.42);
    await sleep(250);
    await page.keyboard.down('KeyW').catch(() => {});
    for (let i = 0; i < 10; i++) {
      await page.mouse.move(640 + (c % 2 ? -1 : 1) * (i + 1) * 55, 360);
      await sleep(35);
    }
    await page.keyboard.up('KeyW').catch(() => {});
    await sleep(300);
    await setPitch(page, 0.04);
    await sleep(200);
  }

  // ---------------- 5) 真实落地：回到已知站立点，从 1.25m 高处落下（dip 观测窗口） ----------------
  await setPitch(page, 0.02);
  await sleep(350);
  await posePlayer(page, { x: startPose.x, feet: startPose.feet, z: startPose.z, yaw: startPose.yaw, pitch: 0.02 });
  await sleep(500);
  const tLand = await T();
  await posePlayer(page, { x: startPose.x, feet: startPose.feet + 1.25, z: startPose.z, yaw: startPose.yaw, pitch: 0.02 });
  await sleep(1600);
  numbers.landWindow = { start: pct(tLand, 0), end: pct(await T(), 0) };

  // ---------------- 6) 真实点击回归（举满 + 安全带顶半屏） ----------------
  await setPitch(page, -1.15);
  await sleep(1200);
  const home = await ensureQQHome(page);
  await installClickSpy(page);
  let raiseClick = { ui: 0, qq: 0, total: 0 };
  const pick = { clickableCount: 0, total: 0, item: null };
  {
    const items = await findClickableItems(page, '.qq-item');
    const clickable = items.filter((i) => i.clickable);
    pick.total = items.length; pick.clickableCount = clickable.length;
    pick.item = (clickable.length ? clickable : items)[0] || null;
    numbers.raiseClickItem = { total: items.length, clickable: clickable.length };
  }
  if (pick.item) {
    const pts = await findClickPoints(page, pick.item);
    for (const p of (pts.length ? pts : [{ x: pick.item.cx, y: pick.item.cy }]).slice(0, 5)) {
      const mv = await moveCursorTo(page, p.x, p.y);
      await sleep(160);
      const hit = await cursorHit(page);
      if (mv.ok && hit && hit.inItem && !hit.inPad) break;
    }
    await clearClicks(page);
    await page.mouse.click(640, 360);
    await sleep(450);
    let clicks = await readClicks(page);
    if (!clicks.some((c) => c.inUi)) {
      await page.mouse.down(); await sleep(60); await page.mouse.up();
      await sleep(450);
      clicks = await readClicks(page);
    }
    raiseClick = { ui: clicks.filter((c) => c.inUi).length, qq: clicks.filter((c) => c.qq).length, total: clicks.length };
  }
  numbers.raiseClick = raiseClick;

  // 安全带 -20°：屏幕 bbox 内的"屏幕顶半屏"item（举满那次点击可能已进聊天页 → 先回会话列表）
  await ensureQQHome(page);
  await setPitch(page, -0.349);
  await sleep(950);
  const quad = await readQuad(page);
  let safeClick = { ui: 0, qq: 0, total: 0 };
  let safeInfo = null;
  {
    const all = await findClickableItems(page, '.qq-item');
    let bbox = null;
    let pool = all;
    if (quad && quad.corners) {
      const xs = quad.corners.map((p) => p.x), ys = quad.corners.map((p) => p.y);
      bbox = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
      const inScreen = all.filter((i) => i.cx >= bbox.x0 + 3 && i.cx <= bbox.x1 - 3 && i.cy >= bbox.y0 + 3 && i.cy <= bbox.y1 - 3);
      if (inScreen.length) pool = inScreen;
    }
    const clickable = pool.filter((i) => i.clickable);
    const top = (clickable.length ? clickable : pool).sort((a, b) => a.cy - b.cy)[0] || null;
    safeInfo = { total: all.length, inPool: pool.length, clickable: clickable.length, top: top ? Math.round(top.cy) : null, bbox };
    if (top) {
      const pts = await findClickPoints(page, top);
      for (const p of (pts.length ? pts : [{ x: top.cx, y: top.cy }]).slice(0, 5)) {
        const mv = await moveCursorTo(page, p.x, p.y);
        await sleep(160);
        const hit = await cursorHit(page);
        if (mv.ok && hit && hit.inItem && !hit.inPad) break;
      }
      await clearClicks(page);
      await page.mouse.click(640, 360);
      await sleep(450);
      let clicks = await readClicks(page);
      if (!clicks.some((c) => c.inUi)) {
        await page.mouse.down(); await sleep(60); await page.mouse.up();
        await sleep(450);
        clicks = await readClicks(page);
      }
      safeClick = { ui: clicks.filter((c) => c.inUi).length, qq: clicks.filter((c) => c.qq).length, total: clicks.length };
    }
  }
  numbers.safeClick = safeClick;
  numbers.safeClickInfo = safeInfo;
  await ctx.shot('round3-phone-safe-band');

  // 收尾：放下手机，确保采样覆盖完整
  await setPitch(page, 0.18);
  await sleep(500);
  await ctx.shot('round3-phone-raised');

  const data = await readRows(page);
  const devSnap = await readDevice(page);
  const rows = data.rows.filter((r) => Number.isFinite(r.t));
  numbers.samples = rows.length;
  numbers.durationSec = rows.length ? +((rows[rows.length - 1].t - rows[0].t) / 1000).toFixed(2) : 0;
  numbers.ctxLost = data.ctxLost;
  check(data.ctxLost === 0, '无 webglcontextlost', String(data.ctxLost));

  // ---- a) rigLag ----
  const rigRows = rows.filter((r) => r.rig && Number.isFinite(r.rig.deg));
  const maxRig = rigRows.length ? Math.max(...rigRows.map((r) => r.rig.deg)) : null;
  const raisedRigRows = rigRows.filter((r) => r.phoneIn != null && r.phoneIn > 0.9);
  const maxRaisedRig = raisedRigRows.length ? Math.max(...raisedRigRows.map((r) => r.rig.deg)) : null;
  const maxCamRate = rigRows.length ? Math.max(...rigRows.map((r) => r.rig.camRateDeg || 0)) : null;
  numbers.rig = { maxRigLagDeg: pct(maxRig, 2), maxRaisedRigLagDeg: pct(maxRaisedRig, 2), maxCamRateDeg: pct(maxCamRate, 1), frames: rigRows.length };
  check(maxRig != null && maxRig <= LIMITS.rigMaxDeg, `maxRigLagDeg ≤${LIMITS.rigMaxDeg}°（手机相对相机惯性滞后）`, String(numbers.rig.maxRigLagDeg));
  check(maxRaisedRig != null && maxRaisedRig <= LIMITS.rigRaisedMaxDeg, `抬起态（phoneIn>0.9）maxRigLagDeg ≤${LIMITS.rigRaisedMaxDeg}°`, String(numbers.rig.maxRaisedRigLagDeg));

  // ---- b) 抬起态屏幕投影面积 ----
  const areaRows = rows.filter((r) => r.phoneIn > 0.95 && areaOf(r) != null);
  const areas = areaRows.map(areaOf).sort((a, b) => a - b);
  const areaMedian = areas.length ? areas[Math.floor(areas.length / 2)] : null;
  let maxArea = 0; let maxAreaRow = null;
  for (const r of rows) { const a = areaOf(r); if (a != null && a > maxArea) { maxArea = a; maxAreaRow = r; } }
  let maxJump = 0; let maxJumpInfo = null;
  for (let i = 1; i < rows.length; i++) {
    const a0 = areaOf(rows[i - 1]); const a1 = areaOf(rows[i]);
    if (a0 == null || a1 == null) continue;
    if (!(rows[i - 1].phoneIn > 0.9 && rows[i].phoneIn > 0.9)) continue;
    // 只比较相邻真实帧（dt≤50ms）：测试环境偶发 rAF 断档（~1.4s 停顿）不能算"单帧跳变"（phone-visual 口径）
    if (!(rows[i].t - rows[i - 1].t <= 50)) continue;
    const j = Math.abs(a1 - a0) / Math.max(a0, 1e-9);
    if (j > maxJump) {
      maxJump = j;
      maxJumpInfo = { t: pct(rows[i].t, 0), dtMs: pct(rows[i].t - rows[i - 1].t, 1), before: Math.round(a0), after: Math.round(a1), phoneIn: pct(rows[i].phoneIn, 3), pose: rows[i].pose };
    }
  }
  const areaOverMedian = areaMedian ? maxArea / areaMedian : null;
  numbers.area = {
    raisedFrames: areaRows.length,
    median: areaMedian == null ? null : Math.round(areaMedian),
    maxArea: maxArea ? Math.round(maxArea) : null,
    maxAreaOverMedian: pct(areaOverMedian, 3),
    maxSingleFrameJump: pct(maxJump, 3),
    maxJumpInfo,
    maxAreaAt: maxAreaRow ? { t: pct(maxAreaRow.t, 0), phoneIn: pct(maxAreaRow.phoneIn, 3), rect: maxAreaRow.rect, pose: maxAreaRow.pose } : null,
  };
  check(maxJump <= LIMITS.areaJumpRatio, `抬起态屏幕投影面积单帧跳变 ≤${LIMITS.areaJumpRatio * 100}%`, `${(maxJump * 100).toFixed(1)}%`);
  check(areaOverMedian != null && areaOverMedian <= LIMITS.areaOverMedian, `抬起态 maxAreaOverMedian ≤${LIMITS.areaOverMedian}`, String(numbers.area.maxAreaOverMedian));

  // ---- c) raise/lower 端点与单调性 ----
  const transResults = [];
  for (const t of transitions) {
    const win = rows.filter((r) => r.t >= t.t0 && r.t <= t.t0 + 1500 && r.phoneIn != null);
    if (!win.length) { transResults.push({ kind: t.kind, ok: false, reason: 'no-samples' }); continue; }
    const raise = t.kind === 'raise';
    const target = raise ? 0.95 : 0.10;
    const first = win.find((r) => (raise ? r.phoneIn >= target : r.phoneIn <= target));
    const durationMs = first ? +(first.t - t.t0).toFixed(0) : null;
    // 单调性：反向抖动不超过容差
    let extreme = win[0].phoneIn; let maxBack = 0;
    for (const r of win) {
      if (raise) { extreme = Math.max(extreme, r.phoneIn); maxBack = Math.max(maxBack, extreme - r.phoneIn); }
      else { extreme = Math.min(extreme, r.phoneIn); maxBack = Math.max(maxBack, r.phoneIn - extreme); }
    }
    const endRow = win[win.length - 1];
    const reached = raise ? endRow.phoneIn >= 0.95 : endRow.phoneIn <= 0.10;
    const startPitch = win[0].pitch; const endPitch = endRow.pitch;
    const phoneIns = win.map((r) => r.phoneIn);
    transResults.push({
      kind: t.kind, t0: pct(t.t0, 0), durationMs,
      maxBack: pct(maxBack, 3), reached, endPhoneIn: pct(endRow.phoneIn, 3),
      startPitch: pct(startPitch, 3), endPitch: pct(endPitch, 3),
      phoneInMin: pct(Math.min(...phoneIns), 3), phoneInMax: pct(Math.max(...phoneIns), 3),
      ok: reached && durationMs != null && durationMs <= (raise ? LIMITS.raiseSec : LIMITS.lowerSec) * 1000 && maxBack <= LIMITS.monotonicTol,
    });
  }
  numbers.transitionsResult = transResults;
  const badTrans = transResults.filter((t) => !t.ok);
  check(badTrans.length === 0, 'raise/lower 各在 1.5s 内到端点且无中途反向抖动（容差 0.06）', JSON.stringify(badTrans.slice(0, 4)));

  // ---- d) pivot 包络 + boundsViolations ----
  const poseRows = rows.filter((r) => r.pose && Number.isFinite(r.pose.z));
  const pivotMinZ = poseRows.length ? Math.min(...poseRows.map((r) => r.pose.z)) : null;
  const pivotMaxZ = poseRows.length ? Math.max(...poseRows.map((r) => r.pose.z)) : null;
  const boundsRows = rows.filter((r) => r.bounds && Number.isFinite(r.bounds.violations));
  const boundsMax = boundsRows.length ? Math.max(...boundsRows.map((r) => r.bounds.violations)) : null;
  const boundsSum = boundsRows.reduce((a, r) => a + (r.bounds.violations || 0), 0);
  numbers.pivot = {
    minZ: pct(pivotMinZ, 4), maxZ: pct(pivotMaxZ, 4), frames: poseRows.length,
    boundsFrames: boundsRows.length, boundsMax, boundsSum,
  };
  check(pivotMinZ != null && pivotMinZ >= LIMITS.pivotZMin && pivotMaxZ <= LIMITS.pivotZMax,
    `pivot 距相机 z ∈ [${LIMITS.pivotZMin},${LIMITS.pivotZMax}]（异常靠近/变大）`, JSON.stringify(numbers.pivot));
  check(boundsMax === 0, 'device.snapshot().boundsViolations===0（姿态硬包络无违规）', JSON.stringify({ boundsFrames: boundsRows.length, boundsMax }));
  check(devSnap && devSnap.device && devSnap.device.boundsViolations === 0, 'device 快照 boundsViolations 字段存在且为 0', JSON.stringify(devSnap && devSnap.device ? { boundsViolations: devSnap.device.boundsViolations } : null));

  // ---- e) 真实点击回归 ----
  check(home === true, 'QQ 会话列表首页可达', String(home));
  check(raiseClick.qq > 0, '举满手机：真实点击命中 QQ item（round2-realclick 回归）', JSON.stringify(raiseClick));
  check(safeClick.qq > 0, '安全带 -20°：屏幕顶半屏 item 可点（round2-operate-safe 回归）', JSON.stringify({ safe: safeClick, info: safeInfo }));

  // ---- f) 相机手感（bob / 落地 dip / roll 分层判据）----
  // 口径（Lead 2026-11-17 裁决，不放宽"生硬"要求）：
  //   · bob：`snapshotFeel().bobY` 峰峰 ≤10mm；落地 dip 峰值 ≤12mm（相机采样仅旁证）
  //   · roll 三层：① 转向滚转 `turnRoll` 峰值 ≤1.0°；② 走路相机 roll RMS ≤2.0°；
  //     ③ 平滑度：相邻真实帧（dt≤50ms）roll 单帧变化 ≤0.30°（"生硬"的核心是台阶式突变）
  //   · 碰撞 bump 窗口（±0.8s）不计入 roll 统计（撞墙反馈是 round2 独立判据，其 roll 是刻意反馈）
  const median = (arr) => { const s = [...arr].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
  const feelRows = rows.filter((r) => r.feel);
  numbers.feelFrames = feelRows.length;
  const bumpTimes = [];
  {
    let prevCounts = null;
    for (const r of feelRows) {
      const bc = r.feel.bumpCounts;
      if (!bc) continue;
      if (prevCounts) for (const k of Object.keys(bc)) if ((bc[k] || 0) > (prevCounts[k] || 0)) bumpTimes.push(r.t);
      prevCounts = { ...bc };
    }
  }
  const inBumpWindow = (t, pad = 800) => bumpTimes.some((bt) => Math.abs(t - bt) <= pad);
  const camRows = rows.filter((r) => r.cam && Number.isFinite(r.cam.rz) && Number.isFinite(r.cam.y));
  const baseRz = median(camRows.filter((r) => r.t <= 800).map((r) => r.cam.rz));
  const toDeg = (rad) => +((rad * 180) / Math.PI).toFixed(3);
  const rollSeries = camRows.filter((r) => !inBumpWindow(r.t)).map((r) => ({ t: r.t, deg: toDeg(r.cam.rz - (baseRz || 0)) }));
  const walkRoll = rollSeries.filter((r) => r.t >= tWalk && r.t <= tWalkStraightEnd).map((r) => r.deg);
  const walkRollRmsDeg = walkRoll.length ? Math.sqrt(walkRoll.reduce((a, v) => a + v * v, 0) / walkRoll.length) : null;
  let feelWalkRollRmsDeg = null;
  const camRollPeakDeg = rollSeries.reduce((a, r) => Math.max(a, Math.abs(r.deg)), 0);
  // roll 平滑度（Lead 口径：正常走路窗口内相邻真实帧单帧变化 ≤0.30°，不允许台阶式突变）
  // 优先 feel.roll（player 最终滚转，不含 cameraFX 碰撞 bump）；无 feel 时用相机 roll；窗口=连续直线走路 2.2s
  let maxFrameRollDeltaDeg = 0;
  let frameDeltaRow = null;
  let rollSmoothSource = null;
  {
    const feelSeries = feelRows
      .filter((r) => r.t >= tWalk && r.t <= tWalkStraightEnd && Number.isFinite(r.feel.roll))
      .map((r) => ({ t: r.t, deg: toDeg(r.feel.roll) }));
    const series = feelSeries.length >= 8 ? feelSeries : rollSeries.filter((r) => r.t >= tWalk && r.t <= tWalkStraightEnd);
    rollSmoothSource = feelSeries.length >= 8 ? 'snapshotFeel.roll（直线走路窗口）' : 'camera.rotation.z（直线走路窗口）';
    for (let i = 1; i < series.length; i++) {
      const dt = series[i].t - series[i - 1].t;
      if (!(dt <= 50)) continue; // 相邻真实帧（排除 rAF 断档）
      const d = Math.abs(series[i].deg - series[i - 1].deg);
      if (d > maxFrameRollDeltaDeg) { maxFrameRollDeltaDeg = d; frameDeltaRow = { t: pct(series[i].t, 0), dtMs: pct(dt, 1), from: series[i - 1].deg, to: series[i].deg }; }
    }
  }  // bob / dip 相机旁证
  const walkYs = camRows.filter((r) => r.t >= tWalk && r.t <= tWalkStraightEnd).map((r) => r.cam.y);
  const camBobP2PMm = walkYs.length > 8 ? (Math.max(...walkYs) - Math.min(...walkYs)) * 1000 : null;
  const preLand = camRows.filter((r) => r.t >= tLand - 260 && r.t < tLand).map((r) => r.cam.y);
  const landYs = camRows.filter((r) => r.t >= tLand && r.t <= tLand + 1650).map((r) => r.cam.y);
  const landBaseY = preLand.length ? median(preLand) : (landYs.length ? landYs[0] : null);
  const camLandDipMm = landBaseY != null && landYs.length ? (landBaseY - Math.min(...landYs)) * 1000 : null;
  numbers.feelCam = {
    bobP2PMm: camBobP2PMm == null ? null : +camBobP2PMm.toFixed(2), walkSamples: walkYs.length,
    landDipMm: camLandDipMm == null ? null : +camLandDipMm.toFixed(2), landSamples: landYs.length,
    camRollPeakDeg: +camRollPeakDeg.toFixed(3), walkRollRmsDeg: walkRollRmsDeg == null ? null : +walkRollRmsDeg.toFixed(3),
    maxFrameRollDeltaDeg: +maxFrameRollDeltaDeg.toFixed(3), frameDeltaRow, rollSmoothSource,
    bumpWindows: bumpTimes.length,
  };
  const feelValid = feelRows.some((r) => Number.isFinite(r.feel.bobY) && Number.isFinite(r.feel.dip) && Number.isFinite(r.feel.roll));
  if (feelValid) {
    const bobSamples = feelRows.filter((r) => r.t >= tWalk && r.t <= tWalkStraightEnd).map((r) => r.feel.bobY).filter((v) => Number.isFinite(v));
    const feelBobP2P = bobSamples.length ? (Math.max(...bobSamples) - Math.min(...bobSamples)) * 1000 : null;
    const dips = feelRows.filter((r) => r.t >= tLand && r.t <= tLand + 1600).map((r) => r.feel.dip).filter((v) => Number.isFinite(v));
    const feelDipMm = dips.length ? Math.min(...dips) * -1000 : null;
    const turnRollMaxRad = feelRows.reduce((a, r) => Math.max(a, Math.abs(r.feel.turnRoll || 0)), 0);
    // 走路相机 roll RMS：用 player.roll（最终相机滚转分量，不含 cameraFX 碰撞 bump）在走路窗口内 RMS
    const feelWalkRolls = feelRows.filter((r) => r.t >= tWalk && r.t <= tWalkStraightEnd).map((r) => toDeg(Math.abs(r.feel.roll || 0)));
    feelWalkRollRmsDeg = feelWalkRolls.length ? Math.sqrt(feelWalkRolls.reduce((a, v) => a + v * v, 0) / feelWalkRolls.length) : null;
    const playerRollMaxRad = feelRows.filter((r) => !inBumpWindow(r.t)).reduce((a, r) => Math.max(a, Math.abs(r.feel.roll || 0)), 0);
    numbers.feel = {
      bobP2PMm: feelBobP2P == null ? null : +feelBobP2P.toFixed(2), walkSamples: bobSamples.length,
      dipMaxMm: feelDipMm == null ? null : +feelDipMm.toFixed(2), landSamples: dips.length,
      turnRollMaxDeg: toDeg(turnRollMaxRad), playerRollPeakDeg: toDeg(playerRollMaxRad),
      walkRollRmsDeg: feelWalkRollRmsDeg == null ? null : +feelWalkRollRmsDeg.toFixed(3),
      stepStrikes: feelRows[feelRows.length - 1].feel.stepStrikes,
      bumpCounts: feelRows[feelRows.length - 1].feel.bumpCounts,
    };
    check(numbers.feel.bobP2PMm != null && numbers.feel.bobP2PMm <= LIMITS.bobP2PMm, `竖直 bob 峰峰 ≤${LIMITS.bobP2PMm}mm（snapshotFeel.bobY）`, JSON.stringify({ bobP2PMm: numbers.feel.bobP2PMm }));
    check(numbers.feel.dipMaxMm != null && numbers.feel.dipMaxMm <= LIMITS.landDipMm, `落地 dip 峰值 ≤${LIMITS.landDipMm}mm（snapshotFeel.dip）`, JSON.stringify({ dipMaxMm: numbers.feel.dipMaxMm }));
    check(numbers.feel.turnRollMaxDeg <= LIMITS.turnRollDeg, `转向滚转峰值 ≤${LIMITS.turnRollDeg}°（turnRoll）`, String(numbers.feel.turnRollMaxDeg));
  } else {
    numbers.feel = null;
    notes.push('player.snapshotFeel 缺少 bobY/dip/roll 字段（旧构建）→ 手感判据改用相机采样兜底');
    check(camBobP2PMm != null && camBobP2PMm <= LIMITS.bobP2PMm, `相机竖直 bob 峰峰 ≤${LIMITS.bobP2PMm}mm（兜底采样）`, String(numbers.feelCam.bobP2PMm));
    check(camLandDipMm != null && camLandDipMm <= LIMITS.landDipMm, `相机落地 dip ≤${LIMITS.landDipMm}mm（兜底采样）`, String(numbers.feelCam.landDipMm));
  }
  {
    const eff = feelWalkRollRmsDeg != null ? +feelWalkRollRmsDeg.toFixed(3) : numbers.feelCam.walkRollRmsDeg;
    numbers.walkRollRms = { effectiveDeg: eff, source: feelWalkRollRmsDeg != null ? 'snapshotFeel.roll（不含 cameraFX bump）' : 'camera.rotation.z（排除 bump 窗口）', feelDeg: feelWalkRollRmsDeg == null ? null : +feelWalkRollRmsDeg.toFixed(3) };
    check(eff != null && eff <= LIMITS.walkRollRmsDeg, `走路相机 roll RMS ≤${LIMITS.walkRollRmsDeg}°（${numbers.walkRollRms.source}）`, JSON.stringify(numbers.walkRollRms));
  }
  check(maxFrameRollDeltaDeg <= LIMITS.frameRollDeltaDeg, `roll 平滑度：相邻真实帧单帧变化 ≤${LIMITS.frameRollDeltaDeg}°（无台阶式突变）`, JSON.stringify({ maxFrameRollDeltaDeg: numbers.feelCam.maxFrameRollDeltaDeg, row: frameDeltaRow }));
  check((ctx.errors.pageErrors || []).length === 0, '无 pageerror', (ctx.errors.pageErrors || []).slice(0, 2).join(' | '));
});
