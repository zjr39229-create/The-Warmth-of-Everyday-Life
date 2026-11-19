// _round3.mjs —— 第三轮（重量感抖动 / 手机稳定性 / 体积云世界固定）QA 测量库
//
// 依赖 _round2.mjs 的浏览器启动/指针锁/helper；本库只加：
//   · installPhoneSampler / readRows：逐帧采样 手机姿态·rigLag·屏幕矩形·bounds·相机·手感快照·contextLost
//   · installCloudSampler / readCloudRows：逐帧采样 guidance.snapshot().seals（含 kind）+ playerNode + orbDir
//   · posePlayer：精确设置 x/feet/z/yaw/pitch（同时写 targetYaw/targetPitch，避免视角缓动污染）
//   · readGuidance / readSealList：单次快照（snapshot + live guideState 的 kind 兜底）
//
// 判据口径见 _work/act1-rework/verify/round3/qa/CRITERIA.md
import {
  withRound2, bootStandalone, lockPointer, readPhone, setPitch, setPose, sleep, waitFrames,
  ensureQQHome, findClickableItems, findClickPoints, moveCursorTo, cursorHit, installClickSpy,
  clearClicks, readClicks, readDevice,
} from './_round2.mjs';

export {
  withRound2, bootStandalone, lockPointer, readPhone, setPitch, setPose, sleep, waitFrames,
  ensureQQHome, findClickableItems, findClickPoints, moveCursorTo, cursorHit, installClickSpy,
  clearClicks, readClicks, readDevice,
};

/** 页面内逐帧采样器（手机稳定性的核心观测面）。返回 { startPageTime } */
export async function installPhoneSampler(page) {
  return page.evaluate(() => {
    const start = performance.now();
    const S = { t0: start, rows: [], marks: [], ctxLost: 0, ctxEvents: [] };
    window.__R3S = S;
    try {
      const c = document.querySelector('canvas');
      if (c) c.addEventListener('webglcontextlost', (e) => { S.ctxLost++; S.ctxEvents.push({ t: performance.now() - S.t0, type: e.type }); }, false);
      window.addEventListener('webglcontextlost', () => { S.ctxLost++; }, true);
    } catch (e) { /* ignore */ }
    const tick = () => {
      const T = window.__TEST || {};
      const dev = T.phone && T.phone.device ? T.phone.device : null;
      const ctl = T.phoneControl || null;
      const p = T.player || null;
      const cam = T.engine && T.engine.camera ? T.engine.camera : null;
      let ds = null; let cs = null; let feel = null;
      try { ds = dev && typeof dev.snapshot === 'function' ? dev.snapshot() : null; } catch (e) { ds = null; }
      try { cs = ctl && typeof ctl.snapshot === 'function' ? ctl.snapshot() : null; } catch (e) { cs = null; }
      try { feel = p && typeof p.snapshotFeel === 'function' ? p.snapshotFeel() : null; } catch (e) { feel = null; }
      S.rows.push({
        t: performance.now() - S.t0,
        phoneIn: cs ? cs.phoneIn : (ds ? ds.phoneIn : null),
        pitch: p ? p.pitch : null, yaw: p ? p.yaw : null,
        feet: p ? p.feet : null, px: p && p.pos ? p.pos.x : null, pz: p && p.pos ? p.pos.z : null,
        speed: p && p.vel ? Math.hypot(p.vel.x || 0, p.vel.z || 0) : null,
        rig: ds && ds.rigLag ? {
          deg: ds.rigLag.deg, posMm: ds.rigLag.posMm, camRateDeg: ds.rigLag.camRateDeg,
          settled: !!ds.rigLag.settled, snapped: !!ds.rigLag.snapped, lagScale: ds.rigLag.lagScale,
        } : null,
        rect: ds && ds.screenRect ? { x: ds.screenRect.x, y: ds.screenRect.y, w: ds.screenRect.w, h: ds.screenRect.h } : null,
        bounds: ds ? { violations: ds.boundsViolations, last: ds.lastBoundsViolations } : null,
        pose: ds && ds.pose ? { x: ds.pose.x, y: ds.pose.y, z: ds.pose.z, rx: ds.pose.rx, ry: ds.pose.ry, rz: ds.pose.rz } : null,
        devBob: ds && ds.bob ? { yMm: ds.bob.yMm, xMm: ds.bob.xMm, stepMm: ds.bob.stepMm } : null,
        cam: cam ? { x: cam.position.x, y: cam.position.y, z: cam.position.z, rx: cam.rotation.x, ry: cam.rotation.y, rz: cam.rotation.z, fov: cam.fov } : null,
        feel: feel ? {
          bobY: feel.bobY, bobX: feel.bobX, roll: feel.roll, dip: feel.dip, turnRoll: feel.turnRoll,
          walkAmount: feel.walkAmount, stepStrikes: feel.stepStrikes, bumpCounts: feel.bumpCounts,
        } : null,
      });
      if (S.rows.length > 9000) S.rows.shift();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return { startPageTime: start };
  });
}

export async function now(page) { return page.evaluate(() => performance.now()); }

export async function mark(page, name) {
  return page.evaluate((n) => {
    if (!window.__R3S) return null;
    window.__R3S.marks.push({ name: n, t: performance.now() - window.__R3S.t0 });
    return window.__R3S.t0;
  }, name);
}

export async function readRows(page) {
  return page.evaluate(() => (window.__R3S
    ? { rows: window.__R3S.rows, marks: window.__R3S.marks, ctxLost: window.__R3S.ctxLost, ctxEvents: window.__R3S.ctxEvents }
    : { rows: [], marks: [], ctxLost: 0, ctxEvents: [] }));
}

/** 精确设置玩家姿态（同时写 target，避免视角缓动把 pitch 拉回旧值） */
export async function posePlayer(page, { x, feet, z, yaw, pitch }) {
  return page.evaluate(({ x, feet, z, yaw, pitch }) => {
    const T = window.__TEST; const p = T.player;
    const y = Number.isFinite(yaw) ? yaw : p.yaw;
    const pt = Number.isFinite(pitch) ? pitch : 0.02;
    T.setPose(x, feet, z, y, pt);
    if ('targetYaw' in p) p.targetYaw = y;
    if ('yaw' in p) p.yaw = y;
    if ('targetPitch' in p) p.targetPitch = pt;
    if ('pitch' in p) p.pitch = pt;
    return { x, feet, z, yaw: y, pitch: pt };
  }, { x, feet, z, yaw, pitch });
}

/** 单次读 guidance：snapshot 为主，live guideState 补 kind；统一成 {seals:[{x,y,z,r,density,kind}], playerNode, orbDir, active, playerPos} */
export async function readGuidance(page) {
  return page.evaluate(() => {
    const T = window.__TEST || {};
    let gs = null;
    try { gs = T.guidance && typeof T.guidance.snapshot === 'function' ? T.guidance.snapshot() : null; } catch (e) { gs = null; }
    const liveState = (() => { try { return window.__GUIDE_STATE || null; } catch (e) { return null; } })();
    const live = liveState && Array.isArray(liveState.seals) ? liveState.seals : null;
    const norm = (arr) => (Array.isArray(arr) ? arr.map((s, i) => {
      const l = live && live[i] ? live[i] : null;
      return {
        x: s.x, y: s.y, z: s.z, r: s.r, density: s.density,
        kind: s.kind || (l && l.kind) || null,
        stair: s.stair != null ? !!s.stair : (l ? !!l.stair : null),
        liveKind: l ? (l.kind || null) : null,
      };
    }) : []);
    const seals = norm(gs && gs.seals);
    const lightSeals = norm(gs && gs.lightSeals);
    const player = T.player || null;
    return {
      active: gs ? !!gs.active : null,
      paused: gs ? !!gs.paused : null,
      playerNode: gs && gs.playerNode ? { cx: gs.playerNode.cx, f: gs.playerNode.f } : null,
      playerPos: gs && gs.playerPos ? gs.playerPos : (player ? { x: player.pos.x, y: player.feet, z: player.pos.z } : null),
      orbDir: gs && gs.orbDir ? { x: gs.orbDir.x, z: gs.orbDir.z, smoothed: gs.orbDir.smoothed || null, source: gs.orbDir.source || null } : null,
      pathLen: gs && Array.isArray(gs.path) ? gs.path.length : null,
      seals,
      lightSeals,
      cloudRegion: gs && gs.cloudRegion ? gs.cloudRegion : null,
      cloudFadePhase: gs && gs.cloudFadePhase ? gs.cloudFadePhase : (liveState ? liveState.cloudFadePhase : null),
      sealCounts: gs && gs.sealCounts ? gs.sealCounts : null,
      reanchors: gs && gs.cloudRegion && Number.isFinite(gs.cloudRegion.reanchors) ? gs.cloudRegion.reanchors : (liveState && Number.isFinite(liveState.cloudReanchors) ? liveState.cloudReanchors : null),
      liveSealCount: live ? live.length : null,
      liveKinds: live ? live.map((s) => s.kind || null) : null,
    };
  });
}

/** 页面内体积云逐帧采样器（seals 世界坐标稳定性）。 */
export async function installCloudSampler(page) {
  return page.evaluate(() => {
    const start = performance.now();
    const S = { t0: start, rows: [], ctxLost: 0 };
    window.__R3C = S;
    try {
      const c = document.querySelector('canvas');
      if (c) c.addEventListener('webglcontextlost', () => { S.ctxLost++; }, false);
    } catch (e) { /* ignore */ }
    const tick = () => {
      const T = window.__TEST || {};
      let gs = null;
      try { gs = T.guidance && typeof T.guidance.snapshot === 'function' ? T.guidance.snapshot() : null; } catch (e) { gs = null; }
      const live = (() => { try { return window.__GUIDE_STATE && Array.isArray(window.__GUIDE_STATE.seals) ? window.__GUIDE_STATE.seals : null; } catch (e) { return null; } })();
      const mapSeals = (arr) => (Array.isArray(arr) ? arr.map((s, i) => {
        const l = live && live[i] ? live[i] : null;
        return { x: s.x, y: s.y, z: s.z, r: s.r, density: s.density, kind: s.kind || (l && l.kind) || null, stair: s.stair != null ? !!s.stair : (l ? !!l.stair : null) };
      }) : []);
      const p = T.player || null;
      let fog = null;
      try {
        const fs = T.post && T.post.fog && typeof T.post.fog.snapshot === 'function' ? T.post.fog.snapshot() : null;
        if (fs && fs.dense && Array.isArray(fs.dense.items)) {
          fog = {
            denseSum: +fs.dense.items.reduce((a, it) => a + (Number(it.density) || 0), 0).toFixed(4),
            denseCount: Number.isFinite(fs.dense.count) ? fs.dense.count : fs.dense.items.length,
            lightSum: fs.light && Array.isArray(fs.light.items) ? +fs.light.items.reduce((a, it) => a + (Number(it.density) || 0), 0).toFixed(4) : null,
            lightCount: fs.light && Number.isFinite(fs.light.count) ? fs.light.count : null,
          };
        }
      } catch (e) { fog = null; }
      S.rows.push({
        t: performance.now() - S.t0,
        active: gs ? !!gs.active : null,
        cloudRegion: gs && gs.cloudRegion ? gs.cloudRegion : null,
        cloudFadePhase: gs && gs.cloudFadePhase ? gs.cloudFadePhase : null,
        reanchors: gs && gs.cloudRegion && Number.isFinite(gs.cloudRegion.reanchors) ? gs.cloudRegion.reanchors : null,
        cloudCounts: gs && gs.sealCounts ? gs.sealCounts : null,
        fog,
        playerNode: gs && gs.playerNode ? { cx: gs.playerNode.cx, f: gs.playerNode.f } : null,
        playerPos: gs && gs.playerPos ? gs.playerPos : (p ? { x: p.pos.x, y: p.feet, z: p.pos.z } : null),
        orbDir: gs && gs.orbDir ? { x: gs.orbDir.x, z: gs.orbDir.z, smoothed: gs.orbDir.smoothed || null, source: gs.orbDir.source || null } : null,
        seals: mapSeals(gs && gs.seals),
        lightSeals: mapSeals(gs && gs.lightSeals),
        liveSealCount: live ? live.length : null,
        liveKinds: live ? live.map((s) => s.kind || null) : null,
      });
      if (S.rows.length > 6000) S.rows.shift();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return { startPageTime: start };
  });
}

export async function readCloudRows(page) {
  return page.evaluate(() => (window.__R3C
    ? { rows: window.__R3C.rows, ctxLost: window.__R3C.ctxLost }
    : { rows: [], ctxLost: 0 }));
}

export async function readQuad(page) {
  return page.evaluate(() => {
    try {
      const d = window.__TEST.phone && window.__TEST.phone.device;
      if (d && typeof d.screenQuad === 'function') {
        const q = d.screenQuad();
        if (q && q.center) return { ...q, viewport: [window.innerWidth, window.innerHeight] };
      }
    } catch (e) { /* ignore */ }
    return null;
  });
}

/** 页面内读 canvas 尺寸/是否 context lost（备用） */
export async function ctxState(page) {
  return page.evaluate(() => {
    try {
      const c = document.querySelector('canvas');
      const gl = c && (c.getContext('webgl2') || c.getContext('webgl'));
      return { hasCanvas: !!c, lost: !!(gl && gl.isContextLost && gl.isContextLost()) };
    } catch (e) { return { hasCanvas: false, lost: false }; }
  });
}
