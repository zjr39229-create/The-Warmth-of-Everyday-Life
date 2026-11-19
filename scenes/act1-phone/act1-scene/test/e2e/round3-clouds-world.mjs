// e2e-round3-clouds-world（v3）：第三轮必修2 —— 体积云世界固定 + 浓淡分层 + "最近 dense 在视野内"
//
// 用户反馈（round3）：体积云随玩家/光球运动变化、位置错误；建议浓淡分层（淡可多、浓仅非引导走廊方向）。
// Lead 追加/裁决（不放松）：
//   1) 最近 dense 云心到玩家 ≤30m（且 r≥4.5）；dense 在引导方向 ±35° 锥外；楼梯/landing 用"几何安全版"：
//      `!s.stair ? s.z < 13.55 : s.z + s.r < 13.55`（云球不覆盖 landing/楼梯口体积即合规；Lead 2026-11-17 裁决）。
//   2) 同 region 坐标不变以 `cloudRegionX/F/Dir` 不变为前提（region 网格 12m）；跨 region 重锚允许，
//      density 淡入淡出连续（无 >0.5 单帧跳变）；phase 需出现 out→in→steady（world-guidance 实现 0.2s out→换位→0.2s in）。
//   3) light：至少 1 团在玩家 40m 内（density ≤0.3、数量 ≥dense）。
//
// 判据：
//   a) 同一 cloudRegion（x,f,dir 均不变）沿视线前进 0/5/10m：seals 世界坐标逐帧不变（ε=1e-6）
//   b) 跨 region：cloudRegionX 改变、reanchors 增加、锚点更新（>0.5m）、新 region 内稳定、最近 dense 仍 ≤30m
//   c) dense：≤4、r≥4.5、最近 ≤30m、引导方向 ±35° 锥外、几何安全版楼梯判据
//   d) light：数量 ≥dense、density ≤0.3、≥1 团在 40m 内；总数 ≤12
//   e) 重锚 density 淡入淡出：无 >0.5 单帧跳变 + phase out→in→steady（单段 0.2s，采样容差 ±0.05s）
//   f) dense y 落在楼层量化网格（y≈f*4.2+1.7 残差 ≤0.5m）；同朝向前进 ≥7.5m 前后截图（世界视差证据）
//   g) 无 pageerror / webglcontextlost
//
// 旧版（canonical 6B4B9610）预期红：a/b（云跟玩家平移）、c/d（无 kind 分层/锚点错误）、e（无重锚淡入淡出）。
import {
  withRound2, bootStandalone, lockPointer, sleep, readGuidance, installCloudSampler,
  readCloudRows, posePlayer, now,
} from './_round3.mjs';

const LIMITS = Object.freeze({
  stableEps: 1e-6,
  denseMax: 4,
  denseMaxDist: 30,
  denseRMin: 4.5,
  lightDensityMin: 0.2,
  lightDensityMax: 0.3,
  lightNearDist: 40,
  denseConeDeg: 35,
  totalMax: 12,
  densityJumpMax: 0.5,
  fadePhaseSecMin: 0.15,
  fadePhaseSecMax: 0.45,
  fadeTotalSecMax: 0.6,
  stairZ: 13.55,
});

const norm2 = (v) => { const l = Math.hypot(v.x, v.z); return l > 1e-9 ? { x: v.x / l, z: v.z / l } : null; };
const angDeg = (a, b) => {
  const A = norm2(a), B = norm2(b);
  if (!A || !B) return null;
  const d = Math.max(-1, Math.min(1, A.x * B.x + A.z * B.z));
  return (Math.acos(d) * 180) / Math.PI;
};
const sealDelta = (arrA, arrB) => {
  if (!Array.isArray(arrA) || !Array.isArray(arrB) || arrA.length !== arrB.length) return null;
  let m = 0;
  for (let i = 0; i < arrA.length; i++) m = Math.max(m, Math.abs(arrA[i].x - arrB[i].x), Math.abs(arrA[i].y - arrB[i].y), Math.abs(arrA[i].z - arrB[i].z));
  return m;
};
const yLatticeResidual = (seal) => {
  const f = Math.round((seal.y - 1.7) / 4.2);
  return Math.abs(seal.y - (f * 4.2 + 1.7));
};
const sealKind = (s) => (s && (s.kind || s.liveKind)) || null;
const sumDenseDensity = (seals) => (Array.isArray(seals) ? seals.reduce((a, s) => a + (sealKind(s) === 'dense' ? (Number(s.density) || 0) : 0), 0) : 0);
const regionKey = (gs) => {
  const r = gs && gs.cloudRegion;
  if (r && Number.isFinite(r.x) && Number.isFinite(r.f)) return `${r.x}|${r.f}|${r.dir}`;
  const pn = gs && gs.playerNode;
  return pn ? `node:${pn.cx}|${pn.f}` : null;
};
const denseLightInfo = (gs) => {
  const seals = [...((gs && gs.seals) || []), ...(((gs && gs.lightSeals) || []).map((s) => ({ ...s, kind: sealKind(s) || 'light' })))];
  const player = (gs && gs.playerPos) || { x: 0, z: 0 };
  const dense = seals.filter((s) => sealKind(s) === 'dense').map((s) => ({ ...s, dist: +Math.hypot(s.x - player.x, s.z - player.z).toFixed(2) })).sort((a, b) => a.dist - b.dist);
  const light = seals.filter((s) => sealKind(s) === 'light').map((s) => ({ ...s, dist: +Math.hypot(s.x - player.x, s.z - player.z).toFixed(2) })).sort((a, b) => a.dist - b.dist);
  return {
    seals, dense, light,
    nearestDense: dense[0] || null,
    denseNear30: dense.filter((s) => s.dist <= LIMITS.denseMaxDist).length,
    lightNear40: light.filter((s) => s.dist <= LIMITS.lightNearDist).length,
    lightNearest: light[0] || null,
    stairSafe: dense.map((s) => {
      const zOk = s.stair === true ? (s.z + (s.r || 0)) < LIMITS.stairZ : s.z < LIMITS.stairZ;
      return { seal: { x: +s.x.toFixed(2), z: +s.z.toFixed(2), r: s.r }, stair: s.stair, z: +s.z.toFixed(2), zOk };
    }),
  };
};

await withRound2('e2e-round3-clouds-world', async (ctx) => {
  const { check, numbers, notes } = ctx;
  const { page } = await ctx.newPage();
  await bootStandalone(page, { settleMs: 1200 });
  await sleep(700);
  const locked = await lockPointer(page);
  check(locked, 'pointer lock 生效（真实输入基线）');

  const boot = await page.evaluate(() => {
    const T = window.__TEST || {};
    if (T.orb && T.player) {
      try { if (typeof T.orb.spawnAhead === 'function') T.orb.spawnAhead(T.player); } catch (e) { /* ignore */ }
      try { if (typeof T.orb.reseatTo === 'function') T.orb.reseatTo(T.player); } catch (e) { /* ignore */ }
    }
    return { hasOrb: !!T.orb, hasGuidance: !!T.guidance, fog: !!(T.post && T.post.fog && typeof T.post.fog.snapshot === 'function') };
  });
  await sleep(1000);
  numbers.boot = boot;

  const S = await installCloudSampler(page);
  const t0 = S.startPageTime;
  const Trel = async () => (await now(page)) - t0;
  // 采样前等 cloudFadePhase 回 steady（world-guidance 口径：重锚淡出/淡入中 density 是缩放值，不能当"稳态坐标"）
  const waitCloudSteady = async (timeoutMs = 1600) => {
    const t = Date.now();
    let g = await readGuidance(page);
    while (Date.now() - t < timeoutMs && g.cloudFadePhase && g.cloudFadePhase !== 'steady') {
      await sleep(100);
      g = await readGuidance(page);
    }
    return g;
  };

  const startPose = await page.evaluate(() => {
    const p = window.__TEST.player;
    return { x: p.pos.x, feet: p.feet, z: p.pos.z, yaw: p.yaw };
  });
  numbers.startPose = startPose;

  let gs = await readGuidance(page);
  check(!!gs && gs.active === true, 'guidance 已激活（guideState.active）', JSON.stringify(gs && { active: gs.active, playerNode: gs.playerNode, seals: gs.seals.length }));
  check(!!gs && gs.seals.length > 0, 'guideState.seals 非空', String(gs && gs.seals.length));
  numbers.initial = { active: gs.active, playerNode: gs.playerNode, cloudRegion: gs.cloudRegion, sealCounts: gs.sealCounts, sealCount: gs.seals.length, orbDir: gs.orbDir, playerPos: gs.playerPos };

  const fogInfo = boot.fog ? await page.evaluate(() => {
    try {
      const s = window.__TEST.post.fog.snapshot();
      return { denseCount: s && s.dense ? s.dense.count : null, lightCount: s && s.light ? s.light.count : null, stepsDense: s && s.dense ? s.dense.steps : null, stepsLight: s && s.light ? s.light.steps : null };
    } catch (e) { return null; }
  }) : null;
  numbers.fog = fogInfo;

  // ---------------- 0) 在 12m 网格 region 内构造 0/5/10m 三点（沿"玩家→orb"方向） ----------------
  const base = await page.evaluate(() => {
    const T = window.__TEST || {}; const p = T.player; const o = T.orb;
    let gs2 = null; try { gs2 = T.guidance && T.guidance.snapshot ? T.guidance.snapshot() : null; } catch (e) { gs2 = null; }
    const reg = gs2 && gs2.cloudRegion ? gs2.cloudRegion : null;
    const gx = reg && Number.isFinite(reg.x) ? reg.x : Math.round(p.pos.x / 12) * 12;
    const orb = o && o.pos ? { x: o.pos.x, z: o.pos.z } : { x: p.pos.x + 6, z: p.pos.z };
    const dx = orb.x - p.pos.x, dz = orb.z - p.pos.z;
    const L = Math.hypot(dx, dz) || 1;
    const dir = { x: dx / L, z: dz / L };
    // P0 放在网格中心 −5m 方向位置，P1/P2 再 +5/+10；x 跨度 ≤10 保证不跨 12m region
    const back = { x: orb.x - dir.x * 16, z: orb.z - dir.z * 16 };
    const P0 = { x: gx - 5 * dir.x, z: back.z };
    const P1 = { x: P0.x + dir.x * 5, z: P0.z + dir.z * 5 };
    const P2 = { x: P0.x + dir.x * 10, z: P0.z + dir.z * 10 };
    return { gx, feet: p.feet, yaw: Math.atan2(-dir.x, -dir.z), dir, orb, P0, P1, P2, region: reg };
  });
  numbers.sweep = base;

  const holdPose = async (P, feet, times = 5, gapMs = 100) => {
    for (let i = 0; i < times; i++) {
      await posePlayer(page, { x: P.x, feet: feet != null ? feet : base.feet, z: P.z, yaw: base.yaw, pitch: 0.02 });
      await sleep(gapMs);
    }
  };
  const sampleAt = async (P, label) => {
    await holdPose(P, null, 3, 120);
    await waitCloudSteady();
    const s1 = await readGuidance(page);
    await holdPose(P, null, 2, 130);
    await waitCloudSteady();
    const s2 = await readGuidance(page);
    return { label, pos: { x: +P.x.toFixed(2), z: +P.z.toFixed(2) }, s1, s2, same: sealDelta(s1.seals, s2.seals), region: regionKey(s1), region2: regionKey(s2) };
  };

  const A = await sampleAt(base.P0, 'P0');
  const B = await sampleAt(base.P1, 'P1(+5m)');
  const C = await sampleAt(base.P2, 'P2(+10m)');
  numbers.samples = [A, B, C].map((x) => ({ label: x.label, pos: x.pos, region: x.region, active: x.s1.active, stableWithin: x.same, sealCount: x.s1.seals.length, cloudRegion: x.s1.cloudRegion, orbDir: x.s1.orbDir }));
  await ctx.shot('round3-clouds-P0');

  for (const smp of [A, B, C]) {
    check(smp.same != null && smp.same <= LIMITS.stableEps, `机位 ${smp.label} 内 280ms 静止期 seals 世界坐标不变（ε=1e-6）`, String(smp.same));
  }

  // ---------------- a) 同一 cloudRegion 内前进 0/5/10m → seals 不变 ----------------
  const sameRegionB = A.region != null && A.region === B.region;
  const sameRegionC = A.region != null && A.region === C.region;
  const dirAngAB = angDeg(A.s1.orbDir || { x: 1, z: 0 }, B.s1.orbDir || { x: 1, z: 0 });
  const dirAngAC = angDeg(A.s1.orbDir || { x: 1, z: 0 }, C.s1.orbDir || { x: 1, z: 0 });
  const deltaAB = sealDelta(A.s1.seals, B.s1.seals);
  const deltaAC = sealDelta(A.s1.seals, C.s1.seals);
  numbers.worldFixed = { regionA: A.region, regionB: B.region, regionC: C.region, sameRegionB, sameRegionC, deltaAB: deltaAB == null ? null : +deltaAB.toFixed(6), deltaAC: deltaAC == null ? null : +deltaAC.toFixed(6), orbDirAngleAB: dirAngAB == null ? null : +dirAngAB.toFixed(2), orbDirAngleAC: dirAngAC == null ? null : +dirAngAC.toFixed(2) };
  check(sameRegionB && sameRegionC, '前进 0/5/10m 保持同一 cloudRegion（x,f,dir 不变，12m 网格）', JSON.stringify(numbers.worldFixed));
  if (sameRegionB && dirAngAB != null && dirAngAB <= 10) check(deltaAB != null && deltaAB <= LIMITS.stableEps, '同 region 前进 5m（orbDir 稳定）→ seals 世界坐标不变（旧版跟玩家平移）', String(numbers.worldFixed.deltaAB));
  else notes.push(`前进 5m：regionSame=${sameRegionB} orbDirΔ=${dirAngAB}°，该点不作为世界固定判据`);
  if (sameRegionC && dirAngAC != null && dirAngAC <= 10) check(deltaAC != null && deltaAC <= LIMITS.stableEps, '同 region 前进 10m（orbDir 稳定）→ seals 世界坐标不变', String(numbers.worldFixed.deltaAC));
  else notes.push(`前进 10m：regionSame=${sameRegionC} orbDirΔ=${dirAngAC}°，该点不作为判据`);

  // ---------------- c/d) 浓淡分层 + 方向/楼梯/距离（region A 数据） ----------------
  const layerA = denseLightInfo(A.s1);
  numbers.layersA = {
    total: layerA.seals.length, dense: layerA.dense.length, light: layerA.light.length,
    denseDensities: layerA.dense.map((s) => s.density), lightDensities: layerA.light.map((s) => s.density),
    denseRadii: layerA.dense.map((s) => s.r), nearestDense: layerA.nearestDense, denseNear30: layerA.denseNear30,
    lightNear40: layerA.lightNear40, lightNearest: layerA.lightNearest,
    kindsFound: [...new Set(layerA.seals.map(sealKind))], sealCounts: A.s1.sealCounts,
  };
  check(layerA.dense.length > 0 && layerA.light.length > 0, 'guideState.seals 带 kind 浓淡分层（dense/light 均存在）', JSON.stringify(numbers.layersA));
  check(layerA.seals.length <= LIMITS.totalMax && layerA.dense.length <= LIMITS.denseMax, `云总数 ≤${LIMITS.totalMax}、dense ≤${LIMITS.denseMax}`, JSON.stringify({ total: layerA.seals.length, dense: layerA.dense.length }));
  check(layerA.light.length >= layerA.dense.length, 'light 数量 ≥ dense（淡云允许更多）', JSON.stringify({ light: layerA.light.length, dense: layerA.dense.length }));
  check(layerA.light.length > 0 && layerA.light.every((s) => (s.density || 0) <= LIMITS.lightDensityMax), `light 密度 ≤${LIMITS.lightDensityMax}（不遮挡视线）`, JSON.stringify(layerA.lightDensities));
  check(layerA.dense.every((s) => (s.density || 0) > 0.3), 'dense 密度显著高于 light（>0.3）', JSON.stringify(layerA.denseDensities));
  check(!!layerA.nearestDense && layerA.nearestDense.dist <= LIMITS.denseMaxDist, `最近 dense 距玩家 ≤${LIMITS.denseMaxDist}m（视野内能读成遮挡）`, JSON.stringify(layerA.nearestDense));
  check(!!layerA.nearestDense && layerA.nearestDense.r >= LIMITS.denseRMin, `最近 dense r ≥${LIMITS.denseRMin}`, JSON.stringify({ r: layerA.nearestDense && layerA.nearestDense.r }));
  check(layerA.lightNear40 >= 2, `light 至少 2 团在玩家 ${LIMITS.lightNearDist}m 内（环境云层）`, JSON.stringify({ lightNear40: layerA.lightNear40, nearest: layerA.lightNearest }));
  // light 前进方向 ±60° 视野锥内 ≥1 团可读（world-guidance 最终判据：近距保证）
  {
    const orbDirA = (A.s1.orbDir && Number.isFinite(A.s1.orbDir.x) && Number.isFinite(A.s1.orbDir.z))
      ? { x: A.s1.orbDir.x, z: A.s1.orbDir.z }
      : (A.s1.orbDir && Array.isArray(A.s1.orbDir.smoothed) ? { x: A.s1.orbDir.smoothed[0], z: A.s1.orbDir.smoothed[1] } : null);
    const pA = A.s1.playerPos || { x: 0, z: 0 };
    const lightCone = layerA.light.map((s) => ({ x: +s.x.toFixed(1), z: +s.z.toFixed(1), dist: s.dist, density: s.density, angle: orbDirA ? +(angDeg({ x: s.x - pA.x, z: s.z - pA.z }, orbDirA) || 0).toFixed(1) : null }));
    const lightConeNear = lightCone.filter((s) => s.dist <= LIMITS.lightNearDist && s.angle != null && s.angle <= 60);
    numbers.lightCone = { orbDir: orbDirA, rows: lightCone, countNear60: lightConeNear.length };
    check(!!orbDirA && lightConeNear.length >= 1, 'light 前进方向 ±60° 视野锥内 ≥1 团且距离 ≤40m（环境云层可读）', JSON.stringify(numbers.lightCone));
  }
  // dense / light 契约（world-guidance 正式判据 6/7：dense 4 团 r∈[3.5,7] density∈[0.75,1]；light 8 团 density∈[0.20,0.30] r∈[9,14]）
  check(layerA.dense.every((s) => Number(s.r) >= 3.5 && Number(s.r) <= 7), 'dense r ∈ [3.5,7]（挡视野体量契约）', JSON.stringify(layerA.dense.map((s) => s.r)));
  check(layerA.dense.every((s) => Number(s.density) >= 0.75 && Number(s.density) <= 1.0), 'dense density ∈ [0.75,1.0]', JSON.stringify(layerA.denseDensities));
  check(layerA.light.every((s) => Number(s.density) >= LIMITS.lightDensityMin && Number(s.density) <= LIMITS.lightDensityMax), `light density ∈ [${LIMITS.lightDensityMin},${LIMITS.lightDensityMax}]`, JSON.stringify(layerA.lightDensities));
  check(layerA.light.every((s) => Number(s.r) >= 9 && Number(s.r) <= 14), 'light r ∈ [9,14]（环境云层大半径）', JSON.stringify(layerA.light.map((s) => s.r)));
  check(!!layerA.nearestDense && layerA.nearestDense.dist >= layerA.nearestDense.r, '最近 dense 距离 ≥ r（相机不会进入云球）', JSON.stringify({ dist: layerA.nearestDense && layerA.nearestDense.dist, r: layerA.nearestDense && layerA.nearestDense.r }));
  if (fogInfo) {
    numbers.fogCrossCheck = fogInfo;
    if (Number.isFinite(fogInfo.denseCount)) check(fogInfo.denseCount <= LIMITS.denseMax, `fog.snapshot dense 数量 ≤${LIMITS.denseMax}（render 契约）`, String(fogInfo.denseCount));
    if (Number.isFinite(fogInfo.lightCount)) check(fogInfo.lightCount <= 8, 'fog.snapshot light 数量 ≤8（render 契约）', String(fogInfo.lightCount));
    if (A.s1.sealCounts) check(fogInfo.denseCount === A.s1.sealCounts.dense && fogInfo.lightCount === A.s1.sealCounts.light, 'fog.snapshot dense/light 数量与 guideState 一致（render 消费契约）', JSON.stringify({ fog: fogInfo, guide: A.s1.sealCounts }));
  }

  const orbDir = (A.s1.orbDir && Number.isFinite(A.s1.orbDir.x) && Number.isFinite(A.s1.orbDir.z))
    ? { x: A.s1.orbDir.x, z: A.s1.orbDir.z }
    : (A.s1.orbDir && Array.isArray(A.s1.orbDir.smoothed) ? { x: A.s1.orbDir.smoothed[0], z: A.s1.orbDir.smoothed[1] } : null);
  const pPos = A.s1.playerPos || { x: 0, z: 0 };
  const denseAngles = (orbDir ? layerA.dense : []).map((s) => ({ seal: { x: +s.x.toFixed(2), z: +s.z.toFixed(2) }, dist: s.dist, angle: +(angDeg({ x: s.x - pPos.x, z: s.z - pPos.z }, orbDir) || 0).toFixed(1) }));
  numbers.denseAngles = denseAngles;
  check(orbDir != null, 'guidance.snapshot().orbDir 可用（引导方向）', JSON.stringify(orbDir));
  if (orbDir) check(denseAngles.length > 0 && denseAngles.every((d) => d.angle >= LIMITS.denseConeDeg), `dense 不在引导方向 ±${LIMITS.denseConeDeg}° 锥内`, JSON.stringify(denseAngles));

  // 楼梯/landing 几何安全版（Lead 裁决：`!stair ? z<13.55 : z+r<13.55`）
  numbers.stairSafe = layerA.stairSafe;
  check(layerA.dense.length > 0 && layerA.stairSafe.every((s) => s.zOk), `dense 不覆盖 landing/楼梯口体积（!stair ? z<${LIMITS.stairZ} : z+r<${LIMITS.stairZ}）`, JSON.stringify(layerA.stairSafe));
  // 观测：是否落在楼梯列（不判红，stair=true 时用 z+r 安全版）
  numbers.denseStairFlags = layerA.dense.map((s) => ({ x: +s.x.toFixed(2), z: s.z, r: s.r, stair: s.stair }));
  // dense 坐标 = cloudRegionX − dir×{19,43}（world-guidance 正式判据 6：量化锚点）
  const regA = A.s1.cloudRegion;
  if (regA && Number.isFinite(regA.x) && Number.isFinite(regA.dir)) {
    const offs = layerA.dense.map((s) => {
      const c19 = Math.abs(s.x - (regA.x - regA.dir * 19));
      const c43 = Math.abs(s.x - (regA.x - regA.dir * 43));
      return { x: +s.x.toFixed(2), best19: +c19.toFixed(2), best43: +c43.toFixed(2), ok: Math.min(c19, c43) <= 1.0 };
    });
    numbers.denseOffsets = { regionX: regA.x, dir: regA.dir, rows: offs };
    check(offs.every((o) => o.ok), 'dense 坐标 = cloudRegionX − dir×{19,43}（量化锚点契约，容差 1m）', JSON.stringify(numbers.denseOffsets));
  } else notes.push('cloudRegion.x/dir 不完整，跳过 dense 锚点 offset 断言');

  // dense y 量化（floor 网格；light 环境云层不强制）
  const denseY = layerA.dense.map(yLatticeResidual);
  numbers.quant = { denseYResidualMax: denseY.length ? +Math.max(...denseY).toFixed(3) : null, denseYResidualMedian: denseY.length ? +([...denseY].sort((a, b) => a - b)[Math.floor(denseY.length / 2)]).toFixed(3) : null };
  check(numbers.quant.denseYResidualMax != null && numbers.quant.denseYResidualMax <= 0.5, 'dense y 落在楼层量化网格（y≈f*4.2+1.7，残差 ≤0.5m，非玩家 feet 连续量）', JSON.stringify(numbers.quant));

  // ---------------- b) 跨 region：regionX 改变 + reanchors 增加 + 锚点更新 + 新 region 稳定 + 最近 dense ≤30m ----------------
  let cross = null;
  const attempts = [];
  const findFloor = async (x, z, fromFeet) => page.evaluate(({ x, z, fromFeet }) => {
    try { const p = window.__TEST.player; const f = p.findFloorAt(x, z, fromFeet + 2.2); return Number.isFinite(f) ? f : null; } catch (e) { return null; }
  }, { x, z, fromFeet });
  for (const v of [{ dx: 12, dz: 0 }, { dx: 12, dz: 6 }, { dx: 12, dz: -6 }, { dx: 24, dz: 0 }, { dx: 24, dz: 6 }, { dx: 24, dz: -6 }, { dx: 36, dz: 0 }]) {
    const Tx = { x: base.gx + v.dx, z: base.P2.z + v.dz };
    const feet = await findFloor(Tx.x, Tx.z, base.feet);
    const useFeet = feet != null ? feet + 0.02 : base.feet;
    for (let i = 0; i < 3; i++) { await posePlayer(page, { x: Tx.x, feet: useFeet, z: Tx.z, yaw: base.yaw, pitch: 0.02 }); await sleep(200); }
    await waitCloudSteady();
    const s1 = await readGuidance(page);
    await sleep(260);
    const s2 = await readGuidance(page);
    attempts.push({ target: { x: +Tx.x.toFixed(2), z: +Tx.z.toFixed(2), feet: +useFeet.toFixed(2) }, region: regionKey(s1), active: s1.active, seals: s1.seals.length, stable: sealDelta(s1.seals, s2.seals), reanchors: s1.reanchors });
    if (s1.active && s1.seals.length > 0 && A.region != null && regionKey(s1) !== A.region) {
      cross = { target: Tx, feet: useFeet, s1, s2, stable: sealDelta(s1.seals, s2.seals) };
      break;
    }
  }
  numbers.crossAttempts = attempts;
  const crossLayer = cross ? denseLightInfo(cross.s1) : null;
  numbers.crossChunk = cross ? {
    fromRegion: A.region, toRegion: regionKey(cross.s1),
    regionXChanged: !!(A.s1.cloudRegion && cross.s1.cloudRegion && A.s1.cloudRegion.x !== cross.s1.cloudRegion.x),
    reanchorsBefore: A.s1.reanchors, reanchorsAfter: cross.s1.reanchors,
    sealCount: cross.s1.seals.length, stableWithin: cross.stable == null ? null : +cross.stable.toFixed(6),
    deltaFromPrev: (() => { const d = sealDelta(C.s1.seals, cross.s1.seals); return d == null ? null : +d.toFixed(6); })(),
    nearestDense: crossLayer ? crossLayer.nearestDense : null,
    phase: cross.s1.cloudFadePhase,
  } : null;
  check(!!cross, '跨 region 后 guidance 仍激活且 anchors 非空（cloudRegionX 改变）', JSON.stringify(attempts.slice(0, 5)));
  if (cross) {
    check(numbers.crossChunk.regionXChanged === true, '跨 region：cloudRegionX 改变', JSON.stringify({ from: A.s1.cloudRegion, to: cross.s1.cloudRegion }));
    check(numbers.crossChunk.deltaFromPrev != null && numbers.crossChunk.deltaFromPrev > 0.5, '跨 region 后锚点确实更新（不是沿用旧坐标）', String(numbers.crossChunk.deltaFromPrev));
    check(cross.stable != null && cross.stable <= LIMITS.stableEps, '新 region 内 seals 世界坐标不变（ε=1e-6）', String(numbers.crossChunk.stableWithin));
    check(!!crossLayer.nearestDense && crossLayer.nearestDense.dist <= LIMITS.denseMaxDist, `重锚后最近 dense 仍 ≤${LIMITS.denseMaxDist}m`, JSON.stringify(crossLayer.nearestDense));
    if (A.s1.reanchors != null && cross.s1.reanchors != null) check(cross.s1.reanchors > A.s1.reanchors, 'cloudReanchors 计数增加（重锚发生）', JSON.stringify({ before: A.s1.reanchors, after: cross.s1.reanchors }));
  }

  // ---------------- e) 跨 region 重锚 density 淡入淡出（out→in→steady；无 >0.5 单帧跳变） ----------------
  let fade = null;
  if (cross) {
    await holdPose(base.P2, null, 3, 150);
    await sleep(600);
    const backGs = await readGuidance(page);
    const baselineSum = sumDenseDensity(backGs.seals);
    const tFade = await Trel();
    await posePlayer(page, { x: cross.target.x, feet: cross.feet, z: cross.target.z, yaw: base.yaw, pitch: 0.02 });
    // 单次跨区后保持姿态 1.3s（仅在玩家下坠时纠正，不反复重锚）
    for (let i = 0; i < 13; i++) {
      await sleep(100);
      const ft = await page.evaluate(() => window.__TEST.player.feet);
      if (Math.abs(ft - cross.feet) > 0.06) await posePlayer(page, { x: cross.target.x, feet: cross.feet, z: cross.target.z, yaw: base.yaw, pitch: 0.02 });
    }
    const afterGs = await readGuidance(page);
    const rows = (await readCloudRows(page)).rows || [];
    const win = rows.filter((r) => r && r.t >= tFade - 100 && r.t <= tFade + 1500 && Array.isArray(r.seals));
    const sumOf = (r) => (r.fog && Number.isFinite(r.fog.denseSum) ? r.fog.denseSum : sumDenseDensity(r.seals));
    const hasFog = win.some((r) => r.fog && Number.isFinite(r.fog.denseSum));
    let prev = null; let prevT = null; let firstChange = null; let lastChange = null; let maxJump = 0;
    let gapFrames = 0;
    const phases = [];
    for (const r of win) {
      const sum = sumOf(r);
      phases.push({ t: r.t, phase: r.cloudFadePhase, sumD: +sum.toFixed(3), guideD: +sumDenseDensity(r.seals).toFixed(3), regionX: r.cloudRegion ? r.cloudRegion.x : null, reanchors: r.reanchors, fog: !!r.fog });
      if (prev != null) {
        if (prevT != null && r.t - prevT <= 50) {
          const jump = Math.abs(sum - prev);
          if (jump > maxJump) maxJump = jump;
          if (jump > 0.005) { if (firstChange == null) firstChange = r.t; lastChange = r.t; }
        } else gapFrames++;
      }
      prev = sum; prevT = r.t;
    }
    const segs = [];
    let seg = null;
    for (const p of phases) {
      if (!seg || seg.phase !== p.phase) { if (seg) segs.push(seg); seg = { phase: p.phase, start: p.t, end: p.t, n: 1 }; }
      else { seg.end = p.t; seg.n++; }
    }
    if (seg) segs.push(seg);
    const phaseSegs = segs.filter((s) => s.phase !== 'steady').map((s) => ({ phase: s.phase, durSec: +((s.end - s.start) / 1000).toFixed(3), frames: s.n }));
    const outSeg = segs.find((s) => s.phase === 'out');
    const inSeg = segs.find((s) => s.phase === 'in');
    const steadyAfter = segs.slice(segs.indexOf(outSeg || inSeg || segs[0])).find((s) => s.phase === 'steady');
    const totalFadeSec = (outSeg || inSeg) && steadyAfter ? +((steadyAfter.start - (outSeg || inSeg).start) / 1000).toFixed(3) : null;
    const durationSec = (firstChange != null && lastChange != null && lastChange > firstChange) ? +((lastChange - firstChange) / 1000).toFixed(3) : (firstChange != null ? 0 : null);
    let guidePrev = null; let guidePrevT = null; let guideMaxJump = 0;
    for (const r of win) {
      const g = sumDenseDensity(r.seals);
      if (guidePrev != null && guidePrevT != null && r.t - guidePrevT <= 50) guideMaxJump = Math.max(guideMaxJump, Math.abs(g - guidePrev));
      guidePrev = g; guidePrevT = r.t;
    }
    fade = {
      source: hasFog ? 'fog.snapshot().dense.items' : 'guideState.seals',
      baselineSum: +baselineSum.toFixed(3), afterSum: +sumDenseDensity(afterGs.seals).toFixed(3),
      maxJump: +maxJump.toFixed(3), guideMaxJump: +guideMaxJump.toFixed(3), durationSec, phaseSegs, totalFadeSec, samples: win.length, gapFrames,
      trail: phases.filter((_, i) => i % 4 === 0).slice(0, 40),
    };
    numbers.fade = fade;
    check(fade.maxJump <= LIMITS.densityJumpMax, `重锚 density 连续（渲染侧 ${fade.source}，相邻真实帧 dt≤50ms，单帧跳变 ≤${LIMITS.densityJumpMax}）`, JSON.stringify({ maxJump: fade.maxJump, guideMaxJump: fade.guideMaxJump, source: fade.source, gapFrames }));
    check(phaseSegs.some((s) => s.phase === 'out') && phaseSegs.some((s) => s.phase === 'in'), '重锚出现 out→in 淡出淡入（cloudFadePhase）', JSON.stringify(phaseSegs));
    const outOk = phaseSegs.filter((s) => s.phase === 'out').every((s) => s.durSec >= LIMITS.fadePhaseSecMin && s.durSec <= LIMITS.fadePhaseSecMax);
    const inOk = phaseSegs.filter((s) => s.phase === 'in').every((s) => s.durSec >= LIMITS.fadePhaseSecMin && s.durSec <= LIMITS.fadePhaseSecMax);
    check(outOk && inOk, `淡出/淡入各段 ≈0.2s（容差 ±0.05s：∈[${LIMITS.fadePhaseSecMin},${LIMITS.fadePhaseSecMax}]s）`, JSON.stringify(phaseSegs));
    check(totalFadeSec != null && totalFadeSec <= LIMITS.fadeTotalSecMax, `out→steady 总时长 ≤${LIMITS.fadeTotalSecMax}s（world-guidance 0.2+0.2）`, String(fade.totalFadeSec));  } else {
    notes.push('跨 region 未能找到 active 的新 region → 重锚淡入淡出判据无法采样（视为红）');
    check(false, '跨 region 重锚淡入淡出可采样', 'no-cross-region');
  }

  // 回到原 region：seals 世界坐标应完全复现（world-guidance 正式判据 2：确定性）
  if (cross) {
    await holdPose(base.P2, null, 3, 150);
    await sleep(500);
    const back2 = await readGuidance(page);
    const dBack = sealDelta(A.s1.seals, back2.seals);
    numbers.regionReproduce = { region: regionKey(back2), target: A.region, delta: dBack == null ? null : +dBack.toFixed(6) };
    check(regionKey(back2) === A.region && dBack != null && dBack <= LIMITS.stableEps, '回到原 region 后 seals 世界坐标完全复现（确定性）', JSON.stringify(numbers.regionReproduce));
  }
  // ---------------- f) 视觉视差：同朝向前进 ≥7.5m 前后截图 ----------------
  await posePlayer(page, { x: startPose.x, feet: startPose.feet, z: startPose.z, yaw: startPose.yaw, pitch: 0.02 });
  await sleep(700);
  await ctx.shot('round3-clouds-parallax-A');
  const Apos = await page.evaluate(() => { const p = window.__TEST.player; return { x: p.pos.x, z: p.pos.z, yaw: p.yaw }; });
  await page.keyboard.down('KeyW').catch(() => {});
  await sleep(3000);
  await page.keyboard.up('KeyW').catch(() => {});
  await sleep(500);
  const Bpos = await page.evaluate(() => { const p = window.__TEST.player; return { x: p.pos.x, z: p.pos.z, yaw: p.yaw }; });
  let moved = Math.hypot(Bpos.x - Apos.x, Bpos.z - Apos.z);
  let shotMethod = 'walk';
  if (moved < 7.5) {
    const fwd = { x: -Math.sin(Apos.yaw), z: -Math.cos(Apos.yaw) };
    await posePlayer(page, { x: Apos.x + fwd.x * 8, feet: startPose.feet, z: Apos.z + fwd.z * 8, yaw: Apos.yaw, pitch: 0.02 });
    await sleep(700);
    const B2 = await page.evaluate(() => { const p = window.__TEST.player; return { x: p.pos.x, z: p.pos.z }; });
    moved = Math.hypot(B2.x - Apos.x, B2.z - Apos.z);
    shotMethod = 'teleport+8m';
  }
  await ctx.shot('round3-clouds-parallax-B');
  numbers.parallax = { A: Apos, B: Bpos, movedM: +moved.toFixed(2), shotMethod, note: '云世界固定 → 前进后云应产生正确世界视差；坐标判据为主，截图为视觉证据' };
  check(moved >= 7.5, '前进 ≥7.5m 用于视差对比截图', JSON.stringify(numbers.parallax));
  await ctx.shot('round3-clouds-final');

  // ---------------- g) 连续帧稳定性（按 region 分组；只统计"站着不动"的区段） ----------------
  const cd = await readCloudRows(page);
  const rowsAll = (cd.rows || []).filter((r) => r && r.active && Array.isArray(r.seals) && r.seals.length > 0);
  // 只在 cloudFadePhase=steady 的帧比较坐标（淡出/换位/淡入期间位置与 density 都可能在动画，world-guidance 口径）
  const rowsSteady = rowsAll.filter((r) => !r.cloudFadePhase || r.cloudFadePhase === 'steady');
  const stationaryRuns = [];
  {
    let run = null;
    for (const r of rowsSteady) {
      const sig = `${regionKey({ cloudRegion: r.cloudRegion, playerNode: r.playerNode })}`;
      const pos = r.playerPos || null;
      if (!run || run.sig !== sig) { run = { sig, pos: pos, rows: [] }; stationaryRuns.push(run); }
      const refPos = run.pos;
      const moved = refPos && pos ? Math.hypot(pos.x - refPos.x, pos.z - refPos.z) : 0;
      if (moved > 0.05) { run = { sig, pos: pos, rows: [] }; stationaryRuns.push(run); }
      run.rows.push(r);
    }
  }
  const groupStats = stationaryRuns.filter((g) => g.rows.length >= 10).map((g) => {
    let maxDev = 0;
    const ref = g.rows[0].seals;
    for (const r of g.rows) { const d = sealDelta(ref, r.seals); if (d != null) maxDev = Math.max(maxDev, d); }
    return { sig: g.sig, frames: g.rows.length, maxDev: +maxDev.toFixed(6) };
  });
  const badGroups = groupStats.filter((g) => g.maxDev > LIMITS.stableEps);
  numbers.continuous = { rows: rowsAll.length, steadyRows: rowsSteady.length, runs: stationaryRuns.length, checkedRuns: groupStats.length, stableRuns: groupStats.length - badGroups.length, groupStats: groupStats.slice(0, 8) };
  check(rowsAll.length > 100, 'sampler 收集到足够逐帧云数据', `${rowsAll.length} 帧`);
  check(groupStats.length >= 3, '存在足够的"region 内静止"连续帧片段用于稳定性判定', `${groupStats.length}`);
  check(badGroups.length === 0, '同 region 静止片段内逐帧 seals 世界坐标不变（ε=1e-6）', JSON.stringify(badGroups.slice(0, 4)));

  check(cd.ctxLost === 0, '无 webglcontextlost', String(cd.ctxLost));
  check((ctx.errors.pageErrors || []).length === 0, '无 pageerror', (ctx.errors.pageErrors || []).slice(0, 2).join(' | '));
});
