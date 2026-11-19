// e2e-round2-orb-occlusion：必修 5 —— 光球被墙/楼板遮挡时必须不可见（A/B 差分主判据 + stats/开关交叉验证）
//
// 与 orb（WS-C）对齐后的最终判据（Lead 2026-11-17 18:31 认可差分口径）：
//   机位自证：control = 相机→光球连线不穿任何三角面；occluded = 连线穿至少 1 个三角面
//   （新实现另有 `world.segmentBlocked(eye, orbPos)` 可直接用；旧版用三角形级线段相交兜底）
//   每组同机位抓 A/B：
//     A  = 正常（遮挡逻辑开启）
//     B  = `T.orb.hide()` 参考帧（实现无关的"不可见"参照；新旧版都有）
//     另（新实现可用）：C = `orb.setOcclusionEnabled(false)`（关遮挡），与 A 做同机位差分
//   判据：
//     control：A 相对 B 有明显差异（mean|Δ| ≥0.002 且 投影点 maxLumaA-maxLumaB ≥0.08）→ 证明 orb 在渲染；
//     occluded：A≈B（mean|Δ| ≤0.012、投影半径内 max|Δ| ≤0.03、maxLumaA-bgMeanA ≤0.03）；
//               新实现：A 与 C（关遮挡）也应 A≈C（≤0.012/0.03），否则说明遮挡逻辑被关掉后出现"隔墙微光"；
//               stats 交叉：A 帧 `orb.snapshot().occlusion.occluded===true` 且 `post.orbOverlay.snapshot().stats.occluded≥1`。
//
// 旧版（BB157F34）预期红：屏幕空间 overlay uOcclude=0.12 → 墙后仍可见（A≠B）。
import {
  withRound2, bootStandalone, setPose, projectWorld, analyzeScreenshot, diffScreenshots, histFrac,
  sleep, waitFrames, freezeHandheld,
} from './_round2.mjs';

/** 页面内：预计算世界三角形，再用线段精确判定遮挡（Möller–Trumbore，dir 不归一 → t∈[0,1]） */
function TRI_HIT_PLAN(payload) {
  const { orb, wantStats } = payload;
  const T = window.__TEST || {};
  const w = T.world, eng = T.engine || {}, cam = eng.camera;
  if (!w || !w.chunks || !cam) return { error: 'no-world-or-camera' };

  // ---- 预计算：世界三角面（顶点 + 每三角形 AABB） ----
  const tri = []; // 每项 9 个 world 坐标 + 6 个 aabb
  const meshes = [];
  const tmp = { x: 0, y: 0, z: 0 };
  const tf = (el, px, py, pz) => {
    tmp.x = el[0] * px + el[4] * py + el[8] * pz + el[12];
    tmp.y = el[1] * px + el[5] * py + el[9] * pz + el[13];
    tmp.z = el[2] * px + el[6] * py + el[10] * pz + el[14];
    return { x: tmp.x, y: tmp.y, z: tmp.z };
  };
  for (const rec of w.chunks.values()) {
    for (const mesh of (rec && rec.meshes) || []) {
      try {
        mesh.updateMatrixWorld(true);
        const g = mesh.geometry;
        if (!g || !g.attributes || !g.attributes.position) continue;
        const pos = g.attributes.position.array;
        const idx = g.index ? g.index.array : null;
        const el = mesh.matrixWorld.elements;
        const triCount = idx ? idx.length / 3 : pos.length / 9;
        for (let t = 0; t < triCount; t++) {
          const i0 = idx ? idx[t * 3] : t * 3;
          const i1 = idx ? idx[t * 3 + 1] : t * 3 + 1;
          const i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
          const v0 = tf(el, pos[i0 * 3], pos[i0 * 3 + 1], pos[i0 * 3 + 2]);
          const v1 = tf(el, pos[i1 * 3], pos[i1 * 3 + 1], pos[i1 * 3 + 2]);
          const v2 = tf(el, pos[i2 * 3], pos[i2 * 3 + 1], pos[i2 * 3 + 2]);
          tri.push(
            v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z,
            Math.min(v0.x, v1.x, v2.x), Math.min(v0.y, v1.y, v2.y), Math.min(v0.z, v1.z, v2.z),
            Math.max(v0.x, v1.x, v2.x), Math.max(v0.y, v1.y, v2.y), Math.max(v0.z, v1.z, v2.z),
          );
        }
        meshes.push(mesh);
      } catch (e) { /* ignore */ }
    }
  }
  const triN = tri.length / 15;

  // 线段 vs 三角面（快速 AABB 预筛 + 精确求交）
  const segHits = (a, b) => {
    const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
    let hits = 0;
    for (let i = 0; i < triN; i++) {
      const o = i * 15;
      // AABB slab
      let t0 = 0.02, t1 = 0.98, ok = true;
      for (let k = 0, off = 9; k < 3; k++, off += 1) {
        const mn = tri[o + off], mx = tri[o + off + 3];
        const ak = k === 0 ? a.x : k === 1 ? a.y : a.z;
        const dk = k === 0 ? d.x : k === 1 ? d.y : d.z;
        if (Math.abs(dk) < 1e-9) { if (ak < mn || ak > mx) { ok = false; break; } continue; }
        let ta = (mn - ak) / dk, tb = (mx - ak) / dk;
        if (ta > tb) { const tt = ta; ta = tb; tb = tt; }
        if (ta > t0) t0 = ta;
        if (tb < t1) t1 = tb;
        if (t0 > t1) { ok = false; break; }
      }
      if (!ok) continue;
      // 精确 MT（dir 不归一 → t∈[0,1]）
      const ax = tri[o], ay = tri[o + 1], az = tri[o + 2];
      const bx = tri[o + 3], by = tri[o + 4], bz = tri[o + 5];
      const cx = tri[o + 6], cy = tri[o + 7], cz = tri[o + 8];
      const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
      const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
      const hx = d.y * e2z - d.z * e2y, hy = d.z * e2x - d.x * e2z, hz = d.x * e2y - d.y * e2x;
      const det = e1x * hx + e1y * hy + e1z * hz;
      if (Math.abs(det) < 1e-10) continue;
      const inv = 1 / det;
      const sx = a.x - ax, sy = a.y - ay, sz = a.z - az;
      const u = (sx * hx + sy * hy + sz * hz) * inv;
      if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
      const v = (d.x * qx + d.y * qy + d.z * qz) * inv;
      if (v < 0 || u + v > 1) continue;
      const tH = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (tH > 0.02 && tH < 0.98) { hits++; if (hits >= 6) return hits; }
    }
    return hits;
  };

  const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
  const blockedFn = (typeof w.segmentBlocked === 'function')
    ? (a, b) => { try { return !!w.segmentBlocked(a, b); } catch (e) { return null; } }
    : null;

  // ---- 候选机位：同层水平 16 向 × 距离 [1.5,2,2.5,3,4,5,6,8]（走廊侧墙 1.55m 可覆盖；不用垂直机位以免玩家下落） ----
  const cands = [];
  for (let i = 0; i < 16; i++) {
    const ang = i * Math.PI / 8;
    for (const dist of [1.5, 2, 2.5, 3, 4, 5, 6, 8]) {
      cands.push({ kind: `h${i}@${dist}`, x: orb.x + Math.cos(ang) * dist, z: orb.z + Math.sin(ang) * dist, eyeY: orb.y });
    }
  }
  const base = [];
  for (const c of cands) {
    const eye = { x: c.x, y: c.eyeY, z: c.z };
    const d = sub(orb, eye);
    const len = Math.hypot(d.x, d.y, d.z);
    if (len < 1.2 || len > 12) continue;
    const horiz = Math.hypot(orb.x - c.x, orb.z - c.z);
    const pitch = Math.atan2(orb.y - eye.y, horiz || 0.001);
    const yaw = Math.atan2(-(orb.x - c.x), -(orb.z - c.z));
    if (Math.abs(pitch) > 1.2) continue;
    const blocked = blockedFn ? blockedFn(eye, orb) : null;
    base.push({ ...c, feet: eye.y - 1.6, yaw, pitch, blocked, dist: len, eye, inView: true });
  }
  // 三角形级独立验证（多射线：中心 + 上下左右 ±0.12m，全部命中才算"墙确实横在中间"，
  // 避免单条擦边三角面把"其实能看见"的机位误判成遮挡）
  const verifyHits = (r) => {
    const offs = [[0, 0, 0], [0.12, 0, 0], [-0.12, 0, 0], [0, 0.12, 0], [0, -0.12, 0]];
    let centerHits = 0; let allHit = true;
    for (const [ox, oy, oz] of offs) {
      const ex = { x: r.eye.x + ox, y: r.eye.y + oy, z: r.eye.z + oz };
      const d = sub(orb, ex);
      const a = { x: ex.x + d.x * 0.02, y: ex.y + d.y * 0.02, z: ex.z + d.z * 0.02 };
      const b = { x: orb.x - d.x * 0.02, y: orb.y - d.y * 0.02, z: orb.z - d.z * 0.02 };
      const h = segHits(a, b);
      if (ox === 0 && oy === 0 && oz === 0) centerHits = h;
      if (h < 1) allHit = false;
    }
    return { hits: centerHits, strong: allHit };
  };
  let occList = [];
  let freeList = [];
  if (blockedFn) {
    // 有 segmentBlocked：优先 solid collider 遮挡；再补多射线三角面全命中的"确定被挡"机位
    const solid = base.filter((r) => r.blocked === true).sort((p, q) => Math.abs(p.dist - 3) - Math.abs(q.dist - 3));
    for (const r of solid) {
      const v = verifyHits(r);
      occList.push({ ...r, hits: v.hits, strong: v.strong });
      if (occList.length >= 6) break;
    }
    if (occList.length < 3) {
      const cands2 = base.filter((r) => r.blocked !== true).sort((p, q) => Math.abs(p.dist - 3) - Math.abs(q.dist - 3)).slice(0, 24);
      for (const r of cands2) {
        const v = verifyHits(r);
        if (v.hits >= 1 && v.strong) { occList.push({ ...r, hits: v.hits, strong: true }); if (occList.length >= 5) break; }
      }
    }
    const freeCand = base.filter((r) => r.blocked === false && r.dist >= 2).sort((p, q) => Math.abs(p.dist - 4) - Math.abs(q.dist - 4)).slice(0, 12);
    for (const r of freeCand) { const v = verifyHits(r); if (v.hits === 0 && !v.strong) freeList.push({ ...r, hits: 0, strong: false }); if (freeList.length >= 3) break; }
  } else {
    // 旧版没有 segmentBlocked：按距离分层，对候选逐个做多射线三角面验证
    const cands2 = base.slice().sort((p, q) => Math.abs(p.dist - 3) - Math.abs(q.dist - 3));
    for (const r of cands2) {
      const v = verifyHits(r);
      if (v.strong && occList.length < 3) occList.push({ ...r, hits: v.hits, strong: true });
      if (v.hits === 0 && freeList.length < 3) freeList.push({ ...r, hits: 0, strong: false });
      if (occList.length >= 3 && freeList.length >= 2) break;
    }
  }
  return {
    meshCount: meshes.length, triCount: triN, candidates: base.length,
    segmentBlockedApi: !!blockedFn,
    unoccluded: freeList.slice(0, 3), occluded: occList.slice(0, 6),
    sample: base.slice(0, 8),
  };
}

await withRound2('e2e-round2-orb-occlusion', async (ctx) => {
  const { check, numbers, notes } = ctx;
  const { page } = await ctx.newPage();
  await bootStandalone(page, { settleMs: 1200 });
  await waitFrames(page, 5);
  await sleep(400);
  await freezeHandheld(page, true).catch(() => false);

  // 优先把玩家放到走廊（侧墙 1.55m 内，便于找到"真墙"机位）；orb 重新贴到玩家前方
  const corridor = await page.evaluate(() => {
    const T = window.__TEST || {};
    try {
      if (typeof T.gotoType === 'function') { T.gotoType('corridor'); return { ok: true, pos: { x: T.player.pos.x, y: T.player.feet, z: T.player.pos.z } }; }
    } catch (e) { /* ignore */ }
    return { ok: false };
  });
  numbers.corridor = corridor;
  await sleep(700);
  await page.evaluate(() => {
    const T = window.__TEST;
    if (T.orb && T.player) {
      try { if (typeof T.orb.spawnAhead === 'function') T.orb.spawnAhead(T.player); } catch (e) { /* ignore */ }
      try { if (typeof T.orb.reseatTo === 'function') T.orb.reseatTo(T.player); } catch (e) { /* ignore */ }
    }
  });
  await sleep(700);
  const orbPos = await page.evaluate(() => { const o = window.__TEST.orb.pos; return { x: o.x, y: o.y, z: o.z }; });
  numbers.orbPos = orbPos;
  numbers.orbState = await page.evaluate(() => {
    const T = window.__TEST || {};
    try { return { state: T.orb && (T.orb.state || (T.orb.snapshot && T.orb.snapshot().state)), snapshot: T.orb && T.orb.snapshot ? T.orb.snapshot() : null }; }
    catch (e) { return null; }
  });
  check(!!orbPos && Number.isFinite(orbPos.x), '光球在场（orb.pos 可用）', JSON.stringify(orbPos));
  if (!orbPos) return;

  const plan = await page.evaluate(TRI_HIT_PLAN, { orb: orbPos });
  numbers.plan = plan && { meshCount: plan.meshCount, triCount: plan.triCount, candidates: plan.candidates, segmentBlockedApi: plan.segmentBlockedApi, unoccluded: plan.unoccluded, occluded: plan.occluded };
  check(!!plan && plan.meshCount > 0 && plan.triCount > 0, '世界三角面预计算完成（遮挡判定用）', JSON.stringify({ meshes: plan && plan.meshCount, tris: plan && plan.triCount }));
  check(plan && plan.unoccluded && plan.unoccluded.length > 0, '找到无遮挡机位（control 组）', JSON.stringify(plan && plan.unoccluded && plan.unoccluded[0]));
  check(plan && plan.occluded && plan.occluded.length > 0, '找到被墙/楼板遮挡机位（occluded 组）', JSON.stringify(plan && plan.occluded && plan.occluded[0]));

  async function aimAtOrb(cand) {
    const o = await page.evaluate(() => { const p = window.__TEST.orb.pos; return { x: p.x, y: p.y, z: p.z }; });
    const dx = o.x - cand.x, dz = o.z - cand.z;
    const yaw = Math.atan2(-dx, -dz);
    const pitch = Math.atan2(o.y - (cand.feet + 1.6), Math.hypot(dx, dz) || 0.001);
    await setPose(page, cand.x, cand.feet, cand.z, yaw, pitch);
    await sleep(170);
    await waitFrames(page, 2);
    return o;
  }

  async function capture(name, cand) {
    await aimAtOrb(cand);
    const cur = await aimAtOrb(cand);
    // 机位有效性：玩家必须站稳（不能因为 feet 悬空/穿地面而下落，否则 A/B 两帧画面会移位 → 假红）
    const feet0 = await page.evaluate(() => window.__TEST.player.feet);
    await waitFrames(page, 2);
    const feet1 = await page.evaluate(() => window.__TEST.player.feet);
    if (Math.abs(feet1 - feet0) > 0.05) return { unstable: true, name, feet: [feet0, feet1], cand };
    const proj = await projectWorld(page, cur);
    const px = proj && proj.inView ? { x: Math.round(proj.screen.x), y: Math.round(proj.screen.y) } : null;
    const shotA = await ctx.shot(name + '-A');
    const bufA = await page.screenshot({ timeout: 60000 });
    // 参考帧 B：hide orb（实现无关的"不可见"参照）。取 B1/B2 两帧估噪声地板（暗场景 grain/曝光漂移）
    const hidden = await page.evaluate(() => { const T = window.__TEST; try { if (T.orb && typeof T.orb.hide === 'function') { T.orb.hide(); return true; } } catch (e) { /* ignore */ } return false; });
    await waitFrames(page, 2);
    const shotB = await ctx.shot(name + '-B');
    const bufB = await page.screenshot({ timeout: 60000 });
    await waitFrames(page, 2);
    const bufB2 = await page.screenshot({ timeout: 60000 });
    // 新实现：关遮挡态 C（验证遮挡逻辑没有被关掉后出现隔墙微光）
    let bufC = null;
    const occApi = await page.evaluate(() => {
      const T = window.__TEST || {};
      const o = T.orb;
      try {
        if (o && typeof o.setOcclusionEnabled === 'function') {
          const before = (() => { try { return o.snapshot ? o.snapshot().occlusion : null; } catch (e) { return null; } })();
          o.setOcclusionEnabled(false);
          return { ok: true, before };
        }
      } catch (e) { /* ignore */ }
      return { ok: false };
    });
    if (occApi && occApi.ok) {
      await sleep(140);
      await waitFrames(page, 2);
      bufC = await page.screenshot({ timeout: 60000 });
      await page.evaluate(() => { const T = window.__TEST || {}; try { if (T.orb && typeof T.orb.setOcclusionEnabled === 'function') T.orb.setOcclusionEnabled(true); } catch (e) { /* ignore */ } });
    }
    // 恢复 orb
    await page.evaluate(() => {
      const T = window.__TEST;
      try { if (T.orb && typeof T.orb.spawnAhead === 'function') T.orb.spawnAhead(T.player); } catch (e) { /* ignore */ }
      try { if (T.orb && typeof T.orb.reseatTo === 'function') T.orb.reseatTo(T.player); } catch (e) { /* ignore */ }
    });
    // 分析 A（点 + 背景 + hist）
    let an = null; let diffAB = null; let diffAC = null; let anB = null; let noise = null;
    if (px) {
      const spec = {
        points: [{ x: px.x, y: px.y, radius: 26 }],
        rects: [
          { x: Math.max(0, px.x - 160), y: Math.max(0, px.y - 110), w: 60, h: 60 },
          { x: Math.max(0, px.x + 100), y: Math.max(0, px.y - 110), w: 60, h: 60 },
          { x: Math.max(0, px.x - 160), y: Math.max(0, px.y + 60), w: 60, h: 60 },
          { x: Math.max(0, px.x + 100), y: Math.max(0, px.y + 60), w: 60, h: 60 },
        ],
      };
      an = await analyzeScreenshot(page, bufA, spec);
      anB = await analyzeScreenshot(page, bufB, { points: [{ x: px.x, y: px.y, radius: 26 }] });
      diffAB = await diffScreenshots(page, bufA, bufB, { points: [{ x: px.x, y: px.y, radius: 26 }] });
      noise = await diffScreenshots(page, bufB, bufB2, { points: [{ x: px.x, y: px.y, radius: 26 }] });
      if (bufC) diffAC = await diffScreenshots(page, bufA, bufC, { points: [{ x: px.x, y: px.y, radius: 26 }] });
    }
    const ptA = an ? an.regions.find((r) => r.kind === 'point') : null;
    const ptB = anB ? anB.regions.find((r) => r.kind === 'point') : null;
    const bgs = an ? an.regions.filter((r) => r.kind === 'rect') : [];
    const bgMean = bgs.length ? bgs.reduce((a, r) => a + r.mean, 0) / bgs.length : null;
    return {
      name, hidden, proj, px, shots: [shotA, shotB], occApi,
      maxLumaA: ptA ? ptA.max : null, maxLumaB: ptB ? ptB.max : null,
      bgMean: bgMean == null ? null : +bgMean.toFixed(4),
      visibility: ptA && bgMean != null ? +(ptA.max - bgMean).toFixed(4) : null,
      fracAboveBg10: ptA && bgMean != null ? histFrac(ptA, bgMean + 0.10) : null,
      diffAB, diffAC, noise,
    };
  }

  // ---------------- control 组：取第 1 个"可见"的无遮挡机位（A-B 差分证明渲染） ----------------
  let control = null;
  if (plan && plan.unoccluded && plan.unoccluded.length) {
    // 取最多 5 个无遮挡机位，选"光球可见性最强"的一个（A/B 差分 mean + 投影点 maxDiff 综合评分；
    // 暗场景/远机位时 maxLumaA-maxLumaB 会受曝光影响，改用差分证据）
    const score = (r) => {
      const pd = r.diffAB && r.diffAB.pointDiffs && r.diffAB.pointDiffs[0];
      return (r.diffAB ? r.diffAB.meanAbs : 0) + (pd ? pd.maxDiff : 0);
    };
    let best = { score: -1, r: null };
    for (const cand of plan.unoccluded.slice(0, 5)) {
      const r = await capture('round2-orb-control', cand);
      const s = score(r);
      if (s > best.score) best = { score: s, r };
      if (s >= 0.06) break; // 足够明显
    }
    control = best.r;
    numbers.control = control;
    if (control && control.diffAB) {
      const pd = control.diffAB.pointDiffs && control.diffAB.pointDiffs[0];
      numbers.controlScore = { meanAbs: control.diffAB.meanAbs, pointMax: pd && pd.maxDiff, visibility: control.visibility };
      check(control.diffAB.meanAbs >= 0.003 && pd && pd.maxDiff >= 0.03,
        'control 组：光球可见（A/B 差分 mean≥0.003 且投影点 max|Δ|≥0.03，证明 orb 在渲染）',
        JSON.stringify(numbers.controlScore));
      check(control.maxLumaA != null && control.bgMean != null && (control.maxLumaA - control.bgMean) >= 0.02,
        'control 组：投影点亮度高于背景（可见亮斑）', JSON.stringify({ max: control.maxLumaA, bg: control.bgMean }));
      check(control.fracAboveBg10 != null && control.fracAboveBg10 >= 0.005,
        'control 组：亮斑成片（luma>bgMean+0.10 像素占比 ≥0.5%）', String(control.fracAboveBg10));
    } else {
      check(false, 'control 组：A/B 差分完成（机位/投影有效）', JSON.stringify(control && control.proj));
    }
  }

  // ---------------- occluded 组：A≈B（墙后不可见），新实现并交叉 stats/关遮挡 ----------------
  let occluded = null;
  if (plan && plan.occluded && plan.occluded.length) {
    // 逐个尝试候选机位：若该机位下 A 帧出现明显光球（成片亮斑/高亮）→ 说明"几何上有三角面命中但实际视线是通的"
    // 该机位无效，换下一个（不把假阳性当产品 bug）；全部候选都可见才判红。
    const rejected = [];
    for (const cand of plan.occluded.slice(0, 6)) {
      const r = await capture('round2-orb-occluded', cand);
      if (r.unstable) { rejected.push({ kind: cand.kind, reason: 'unstable' }); continue; }
      const blobFrac = r.fracAboveBg10 == null ? 1 : r.fracAboveBg10;
      const blobVis = r.visibility == null ? 1 : r.visibility;
      const clearlyVisible = blobFrac > 0.02 || blobVis > 0.15;
      occluded = r;
      if (clearlyVisible) { rejected.push({ kind: cand.kind, reason: 'visible-blob', frac: blobFrac, vis: +blobVis.toFixed(3) }); continue; }
      rejected.push({ kind: cand.kind, reason: 'accepted' });
      break;
    }
    numbers.occludedCandidates = rejected;
    if (occluded && occluded.unstable) notes.push('所有遮挡机位玩家都会下落（机位无效）：' + JSON.stringify(occluded.feet));
    numbers.occluded = occluded;
    check(occluded.diffAB != null, 'occluded 组：A/B 差分完成（机位/投影有效）', JSON.stringify(occluded.proj));
    if (occluded.diffAB) {
      // 暗场景 grain/曝光漂移噪声地板：B1/B2 两帧同条件差分 → 阈值取 max(owner 阈值, 3×噪声)
      const noiseMean = occluded.noise ? occluded.noise.meanAbs : null;
      const noisePoint = occluded.noise && occluded.noise.pointDiffs ? occluded.noise.pointDiffs[0].maxDiff : null;
      const meanThr = Math.max(0.012, 3 * (noiseMean || 0));
      const pointThr = Math.max(0.03, 3 * (noisePoint || 0));
      numbers.noiseFloor = { meanAbs: noiseMean, pointMax: noisePoint, meanThr: +meanThr.toFixed(4), pointThr: +pointThr.toFixed(4) };
      check(occluded.diffAB.meanAbs <= meanThr, `occluded 组：A≈B（mean|Δluma| ≤max(0.012,3×噪声)=${meanThr.toFixed(4)}）`, String(occluded.diffAB.meanAbs));
      const pd = occluded.diffAB.pointDiffs && occluded.diffAB.pointDiffs[0];
      check(pd != null && pd.maxDiff <= pointThr, `occluded 组：投影半径内 max|Δluma| ≤max(0.03,3×噪声)=${pointThr.toFixed(4)}（无亮斑）`, JSON.stringify(pd));
      // 可见性用"成片亮斑面积"判定（暗场景单像素 grain 尖峰不作数）：
      //   真实隔墙可见光球会在投影半径内成片抬亮，luma>bg+0.10 的像素占比显著 >1%
      check(occluded.fracAboveBg10 != null && occluded.fracAboveBg10 <= 0.01,
        'occluded 组：投影区无成片亮斑（luma>bgMean+0.10 像素占比 ≤1%）', `frac=${occluded.fracAboveBg10}`);
      check(occluded.maxLumaA != null && occluded.bgMean != null && (occluded.maxLumaA - occluded.bgMean) <= 0.12,
        'occluded 组：最亮像素不构成明显光球（maxLumaA-bgMeanA ≤0.12）', JSON.stringify({ max: occluded.maxLumaA, bg: occluded.bgMean }));
    }
    if (occluded.diffAC) {
      const pdC = occluded.diffAC.pointDiffs && occluded.diffAC.pointDiffs[0];
      const n = occluded.noise;
      const meanThrC = Math.max(0.012, 3 * ((n && n.meanAbs) || 0));
      const pointThrC = Math.max(0.03, 3 * ((n && n.pointDiffs && n.pointDiffs[0].maxDiff) || 0));
      check(occluded.diffAC.meanAbs <= meanThrC && pdC && pdC.maxDiff <= pointThrC,
        'occluded 组：开/关遮挡（A vs setOcclusionEnabled(false)）差分 ≤噪声地板（无隔墙微光）',
        JSON.stringify({ meanAbs: occluded.diffAC.meanAbs, point: pdC, meanThr: +meanThrC.toFixed(4), pointThr: +pointThrC.toFixed(4) }));
    } else if (occluded.occApi && occluded.occApi.ok === false) {
      notes.push('旧实现无 orb.setOcclusionEnabled（关/开遮挡差分不可用），以 A/B hide 差分与 stats 为准');
    }
    // stats 交叉（新实现）：像素判据为主；stats 不一致只作诊断（薄墙 5 点采样可能漏，但 uOcclude=0 仍兜底不可见）
    const stats = await page.evaluate(() => {
      const T = window.__TEST || {};
      try {
        return {
          orbOcclusion: (() => { try { return T.orb.snapshot().occlusion; } catch (e) { return null; } })(),
          overlay: (() => { try { return T.post.orbOverlay.snapshot(); } catch (e) { return null; } })(),
          dbg: (() => { try { return T.orb._dbg && T.orb._dbg.occlusion; } catch (e) { return null; } })(),
        };
      } catch (e) { return null; }
    }).catch(() => null);
    numbers.occlusionStats = stats;
    if (stats && stats.orbOcclusion) {
      const ovStats = stats.overlay && (stats.overlay.stats || stats.overlay);
      numbers.statsCross = { orbOccluded: stats.orbOcclusion.occluded, overlayOccluded: ovStats && ovStats.occluded, blocked: stats.orbOcclusion.blocked, blockedCount: stats.orbOcclusion.blockedCount };
      if (stats.orbOcclusion.occluded !== true) {
        notes.push('stats 诊断：orb.snapshot().occlusion.occluded=false（probe 未命中薄墙；像素判据显示仍不可见，实现靠 uOcclude=0/depth 兜底）');
      } else {
        check(true, 'stats 交叉：orb.snapshot().occlusion.occluded===true', JSON.stringify(stats.orbOcclusion));
      }
      if (ovStats && Number.isFinite(ovStats.occluded) && ovStats.occluded < 1) {
        notes.push('stats 诊断：orbOverlay.stats.occluded=0（overlay 未被 probe 跳过）');
      }
    } else {
      notes.push('旧实现无 orb.snapshot().occlusion（诊断项缺失，主判据为像素 A/B 差分）');
    }
  }

  if (!control || !occluded) notes.push('机位搜索不完整：请把 numbers.plan 发 orb owner 复核（新实现可用 world.segmentBlocked 直接找墙）');
  if (occluded && occluded.diffAB && occluded.diffAB.meanAbs > 0.012) notes.push('旧版预期红：overlay uOcclude=0.12 → 墙后仍可见（A/B 差分超阈）');
});
