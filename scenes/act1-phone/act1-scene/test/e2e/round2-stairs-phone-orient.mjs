// e2e-round2-stairs-phone-orient：必修 3 —— 下楼梯大低头看手机时，手机应朝画面中心倾斜（不是向外侧）
//
// 与 phone-visual（WS-B）冻结口径一致（`device.screenQuad()`：由 screenArea 世界矩阵 × 相机投影算，与 DOM 单应同源）：
//   前置：真实楼梯（world.isOnStairs===true）、phoneControl.snapshot().stairsMix>0.99、phoneIn>0.95（pitch ≤-78°）
//   判据（比例无关）：
//     · normalHorizontalDeg = atan2(normal.x, normal.z) < -8°   = 屏幕法线朝画面中心（PASS）；> +8° = 向外（旧 bug）
//     · normal.z ≥ 0.93（文字可读，不拧怪角度）
//     · leftRightRatio（左/右竖边投影长度比）< 0.97（近边在右 = 朝内偏；旧实现 ≈1.13）
//     · |centerDx| ≤ 90px @1280 宽（手机仍在画面内，不飞出）
//   旧版（BB157F34）预期红：normalHorizontalDeg≈+16.8°、leftRightRatio≈1.132（且旧 device 无 screenQuad → 判红并记录 DOM 兜底量）
import {
  withRound2, bootStandalone, readPhone, setPose, overlayMatrix, sleep, waitFrames, readDevice,
} from './_round2.mjs';

await withRound2('e2e-round2-stairs-phone-orient', async (ctx) => {
  const { check, numbers, notes } = ctx;
  const { page } = await ctx.newPage();
  await bootStandalone(page, { settleMs: 1000 });
  await sleep(500);

  // 定位楼梯 → 深下楼梯中段（feet 低于本层地面），确认 isOnStairs 与 stairsMix
  const stair = await page.evaluate(() => {
    const T = window.__TEST, w = T.world, p = T.player;
    const dx = -Math.sin(p.yaw), dz = -Math.cos(p.yaw);
    const r = w.ensureStairAhead({ x: p.pos.x, z: p.pos.z, feet: p.feet, dirX: dx, dirZ: dz, maxCols: 3 });
    const q = r && r.targets && r.targets[0];
    if (!q) return null;
    T.setPose(q.x, q.f * 4.2 - 1.1, q.z + 2.0, 0, -0.2);
    return { ...q, floorH: 4.2, isOnStairs: (() => { try { return T.world.isOnStairs(T.player.pos.x, T.player.pos.z, T.player.feet); } catch (e) { return null; } })() };
  });
  numbers.stair = stair;
  check(!!stair, '定位到楼梯（ensureStairAhead）', JSON.stringify(stair || {}));
  check(stair && stair.isOnStairs === true, '玩家处于楼梯段（world.isOnStairs=true）', JSON.stringify(stair && stair.isOnStairs));

  // 等 stairsMix 收敛
  const t0 = Date.now();
  let p1 = await readPhone(page);
  while (Date.now() - t0 < 3000 && !(p1.stairsMix != null && p1.stairsMix > 0.99)) { await sleep(100); p1 = await readPhone(page); }
  numbers.stairsMix = p1.stairsMix;
  check(p1.stairsMix != null && p1.stairsMix > 0.99, 'stairsMix>0.99（楼梯上下文完全生效）', String(p1.stairsMix));

  // 大低头看手机（stairs 窗口 full=-78°：pitch=-79° 确保 phoneIn≈1）
  await page.evaluate(() => {
    const T = window.__TEST, p = T.player;
    T.setPose(p.pos.x, p.feet, p.pos.z, p.yaw, -1.38); // -79°
  });
  await sleep(400);
  // phone-visual 口径：量 screenQuad 前把相机定住 180 帧（player.pitch/targetPitch/yaw/targetYaw 固定），
  // 否则新消息视线拉力/惯性滞后会额外偏 10–20px → 假红
  await page.evaluate(() => new Promise((resolve) => {
    const T = window.__TEST, p = T.player;
    const pitch = -1.38, yaw = p.yaw;
    let n = 0;
    const tick = () => {
      p.pitch = pitch; p.targetPitch = pitch;
      p.yaw = yaw; p.targetYaw = yaw;
      if (++n < 180) requestAnimationFrame(tick);
      else resolve(true);
    };
    requestAnimationFrame(tick);
  }));
  const phone = await readPhone(page);
  numbers.phone = { phoneIn: phone.phoneIn, stairsMix: phone.stairsMix, pitch: phone.pitch };
  check(phone.phoneIn != null && phone.phoneIn > 0.95, '深低头（-79°）后 phoneIn>0.95（手机举满）', String(phone.phoneIn));

  // 优先 device.screenQuad()（owner 冻结接口），DOM overlay 兜底
  const dev = await readDevice(page);
  let quad = null;
  {
    const t0 = Date.now();
    while (Date.now() - t0 < 8000) {
      quad = await page.evaluate(() => {
        try {
          const T = window.__TEST || {};
          const d = T.phone && T.phone.device;
          if (d && d.ready && typeof d.screenQuad === 'function') {
            const q = d.screenQuad();
            if (q && q.center) return { ...q, viewport: [window.innerWidth, window.innerHeight] };
          }
          return null;
        } catch (e) { return null; }
      }).catch(() => null);
      if (quad) break;
      await sleep(150);
    }
  }
  numbers.screenQuad = quad;
  numbers.deviceApi = dev && dev.api;
  check(!!quad, 'device.screenQuad() 可用（phone-visual 冻结接口；旧版无 → 红）', JSON.stringify(quad ? { center: quad.center, normalHorizontalDeg: quad.normalHorizontalDeg } : (dev && dev.api)));

  if (quad) {
    const W = quad.viewport ? quad.viewport[0] : 1280;
    const centerDx = Number.isFinite(quad.centerDx) ? quad.centerDx : (quad.center ? quad.center.x - W / 2 : null);
    const normalHorizontalDeg = Number.isFinite(quad.normalHorizontalDeg)
      ? quad.normalHorizontalDeg
      : (quad.normal ? (Math.atan2(quad.normal.x, quad.normal.z) * 180 / Math.PI) : null);
    const leftRightRatio = Number.isFinite(quad.leftRightRatio) ? quad.leftRightRatio : null;
    const normalZ = quad.normal ? quad.normal.z : null;
    numbers.quadMetrics = { centerDx: +Number(centerDx).toFixed(2), normalHorizontalDeg: +Number(normalHorizontalDeg).toFixed(2), leftRightRatio, normalZ };
    const W2 = quad.viewport ? quad.viewport[0] : 1280;
    const centerDxNorm = centerDx == null ? null : Math.abs(centerDx) / W2;
    const areaNorm = Number.isFinite(quad.areaPx2) ? quad.areaPx2 / (W2 * (quad.viewport ? quad.viewport[1] : 720)) : null;
    const topSlope = Number.isFinite(quad.topSlopePx) ? quad.topSlopePx : null;
    numbers.quadNorm = { centerDxNorm: centerDxNorm == null ? null : +centerDxNorm.toFixed(4), areaNorm: areaNorm == null ? null : +areaNorm.toFixed(4), topSlopePx: topSlope };
    check(normalHorizontalDeg != null && normalHorizontalDeg <= -8, '屏幕法线朝画面中心（normalHorizontalDeg ≤ -8°）', `normalHorizontalDeg=${normalHorizontalDeg}°（旧 bug≈+16.84°）`);
    check(normalZ != null && normalZ >= 0.93, '屏幕可读角度（normal.z ≥ 0.93）', String(normalZ));
    check(leftRightRatio != null && leftRightRatio <= 0.97, '左右竖边投影比 ≤0.97（近边在右=朝内偏）', String(leftRightRatio));
    check(centerDxNorm != null && centerDxNorm <= 0.07, '手机仍在画面内（|centerDx|/W ≤0.07）', `centerDxNorm=${centerDxNorm}`);
    check(areaNorm != null && areaNorm >= 0.12 && areaNorm <= 0.30, '屏幕投影面积占比 0.12–0.30（不退化/不飞出）', String(areaNorm));
    if (topSlope != null) check(topSlope <= -12, '屏幕顶边斜向画面中心（topSlopePx ≤ -12px）', String(topSlope));
    else notes.push('screenQuad 未提供 topSlopePx（可选加强判据跳过）');
  } else {
    // 旧版兜底：记录 DOM overlay 量（矩阵/矩形），但判据按 red 记录
    const ov = await overlayMatrix(page);
    numbers.overlayFallback = ov;
    notes.push('旧 device 无 screenQuad()：按 DOM overlay 兜底量记录（matrix3d/rect），判据按"接口缺失"红');
  }

  await ctx.shot('round2-stairs-phone-orient');
  await page.evaluate(() => { const T = window.__TEST, p = T.player; T.setPose(p.pos.x, p.feet, p.pos.z, p.yaw, 0.02); });
  await sleep(600);
  await ctx.shot('round2-stairs-phone-down');
  if (!quad) notes.push('旧版预期红：screenQuad 缺失 + 旧倾斜方向（+16.8°/1.132）由 phone-visual before/after 证据佐证');
});
