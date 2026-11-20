// Walking Lab 主程序：场景 / 装载 / 三候选并行 / 指标 / 外部 API（见 lab/CONTRACT.md）。
import * as THREE from 'three';
import { loadManifest, loadCharacter, cloneCharacter, loadPointCloud, makePointCloudMaterial, makePointsGeometry, uploadBoneMatrices } from './rig.js';
import { loadClipPack, exportClipPack } from './clipjson.js';
import { fk, applyPose, Pose } from './mathpose.js';
import { enrichClip } from './anim.js';
import { restWorldQuats } from './ik.js';
import { ProceduralCandidate } from './candidates/procedural.js';
import { StateMachineCandidate } from './candidates/statemachine.js';
import { MotionMatchingCandidate } from './candidates/motionmatching.js';
import { LayeredCandidate } from './candidates/layered.js';
import { computeMetrics } from './metrics.js';

const $ = (s) => document.querySelector(s);
const errEl = $('#err');
const state = {
  ready: false, paused: false, mode: 'compare', renderMode: 'mesh',
  candidates: [], active: 0, time: 0,
  cmd: { speed: 0, heading: 0, turnRate: 90, gaze: null, ground: { slopeDeg: 0 } },
  cmdTimeline: null, timelineT0: 0,
  trace: null, tracing: false,
  camMode: 'track',
  lastMetrics: null,
  quality: 'mid',
};

// ── 场景 ────────────────────────────────────────────────
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.setClearColor(0x0d0f12, 1);
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x0d0f12, 14, 46);
const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 200);
const hemi = new THREE.HemisphereLight(0xbfd4ff, 0x2a2320, 1.1);
scene.add(hemi);
const key = new THREE.DirectionalLight(0xfff0d8, 1.9);
key.position.set(4, 8, 5);
scene.add(key);
const rim = new THREE.DirectionalLight(0x86a8ff, 0.7);
rim.position.set(-5, 4, -6);
scene.add(rim);

// 地面：1 m 网格 + 一条中线（便于目测步幅/滑步）
const grid = new THREE.GridHelper(60, 60, 0x2a3542, 0x1a222b);
grid.position.y = 0;
scene.add(grid);
const groundGeo = new THREE.PlaneGeometry(60, 60); groundGeo.rotateX(-Math.PI / 2);
const ground = new THREE.Mesh(groundGeo, new THREE.MeshBasicMaterial({ color: 0x0a0d11 }));
ground.position.y = -0.002; scene.add(ground);

function resize() {
  const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / Math.max(1, h); camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

// ── 运行时上下文 ─────────────────────────────────────────
let rt = null;

/** 外部 clip 归类：靠名字与自算速度，不靠文件名约定（CMU 的描述里带 walk/run/turn/stop）。 */
function classifyClip(name, clip) {
  const n = String(name).toLowerCase();
  const sp = clip.naturalSpeed || 0;
  if (/stop|halt|brake/.test(n)) return 'stop';
  if (/turn|veer|pivot|circle/.test(n)) return 'turn';
  if (/idle|stand|breath/.test(n)) return 'idle';
  if (/run|jog|sprint/.test(n) || sp >= 1.9) return 'run';
  if (/slow/.test(n)) return 'walk';
  if (sp > 0.2) return 'walk';
  return 'idle';
}
function pickClips(db) {
  const byName = {};
  for (const k of db.order) byName[k.toLowerCase()] = db.clips[k];
  const find = (re) => db.order.map((n) => db.clips[n]).find((c) => re.test(c.name));
  const idle = byName.idle || find(/idle|stand|breath/i);
  const walk = byName.walk || find(/walk/i);
  const run = byName.run || byName.jog || find(/run|jog|sprint/i);
  const fallback = db.order.map((n) => db.clips[n]).sort((a, b) => (a.naturalSpeed || 0) - (b.naturalSpeed || 0));
  return {
    idle: idle || fallback[0],
    walk: walk || fallback[Math.min(1, fallback.length - 1)],
    run: run || fallback[fallback.length - 1],
  };
}

async function boot() {
  try {
    const qs = new URLSearchParams(location.search);
    const ASSETS = qs.get('assets') || '/assets/dist';
    const manifest = await loadManifest(ASSETS);
    const entry = manifest.characters[0];
    const char = await loadCharacter(entry, ASSETS);
    for (const name of char.db.order) enrichClip(char.info, char.db.clips[name]);
    const clips = pickClips(char.db);
    const base = new Pose(char.info);
    const idleClip = clips.idle;
    base.copyFrom(idleClip ? idleClip.frames[0] : char.restPose);
    const restWorldQ = restWorldQuats(char.info, base);
    const modelFlip = String(entry.forward || '-Z').trim().toUpperCase().startsWith('+') ? Math.PI : 0;
    rt = { info: char.info, char, clips, restPose: char.restPose, restWorldQ, base, height: entry.height || 1.8, modelFlip };

    // 外部动作库（CMU 重定向产物）：?clips=/assets/dist2/clips-cmu
    // 这是"扩库"的入口：不改变任何候选代码，只让库里多出一堆真人片段。
    rt.library = [
      { clip: clips.idle, kind: 'idle' },
      { clip: clips.walk, kind: 'walk' },
      { clip: clips.run, kind: 'run' },
    ].filter((x) => x.clip);
    // 没显式指定 clips 时，自动用默认 CMU 库（否则 D 只剩 walk/run/idle 三档，速度滑块等于摆设）
    let clipPackUrl = qs.get('clips');
    if (!clipPackUrl) {
      try {
        const r = await fetch('/assets/dist2/clips-cmu/index.json', { method: 'HEAD', cache: 'no-store' });
        if (r.ok) { clipPackUrl = '/assets/dist2/clips-cmu'; console.log('[lab] 自动加载默认 CMU 动作库', clipPackUrl); }
      } catch (e) { /* 没有就用内置 3 条 */ }
    }
    if (clipPackUrl) {
      try {
        const pack = await loadClipPack(clipPackUrl, char.info, char, {
          onProgress: (n) => console.log('clip', n),
        });
        for (const name of Object.keys(pack)) {
          if (char.db.clips[name]) { console.warn('跳过重名 clip', name); continue; }
          const c = pack[name];
          enrichClip(char.info, c);
          char.db.clips[name] = c;
          char.db.order.push(name);
          rt.library.push({ clip: c, kind: classifyClip(name, c) });
        }
        rt.hasExtraClips = true;
        console.log(`外部动作库已载入 ${Object.keys(pack).length} 条，库共 ${rt.library.length} 条`);
      } catch (e) {
        console.warn('外部动作库加载失败：', e.message);
        window.LAB.bootNotice = String(e.message);
      }
    }

    // 点云（可选）
    let pc = null;
    try { if (entry.points) pc = await loadPointCloud(entry, ASSETS); } catch (e) { console.warn('点云加载失败', e.message); }

    const defs = [
      () => new ProceduralCandidate(rt),
      () => new ProceduralCandidate(
        rt, { adaptiveStride: true },
        {
          id: 'A2',
          label: 'A2 程序化调优（步幅随速）',
          note: '同 A，但步幅按速度线性调整（两行改动的"调过的程序化"，用来堵"你只是没调好"）',
        },
      ),
      () => new StateMachineCandidate(rt),
      () => new MotionMatchingCandidate(rt),
      () => new LayeredCandidate(rt),
    ];
    for (let i = 0; i < defs.length; i++) {
      const cand = defs[i]();
      const clone = cloneCharacter(char);
      const group = new THREE.Group();
      // 模型自带朝向要和 lab 内部约定（前方 = -Z）对齐：MANIFEST 里 Xbot 是 +Z、Soldier 是 -Z。
      // 只转视觉组，内部 rootYaw / IK / 指标全在 -Z 约定下算，互不污染。
      const orient = new THREE.Group();
      const flip = rt.modelFlip > 0;
      orient.rotation.y = flip ? Math.PI : 0;
      orient.add(clone.scene);
      group.add(orient);
      scene.add(group);
      const inst = {
        cand, clone, group, orient, flip, laneX: 0,
        points: null, footMarks: [], trail: null, trailPos: new Float32Array(3 * 900), trailN: 0,
        animMs: 0, last: null,
      };
      if (pc) {
        const mat = makePointCloudMaterial(clone.skeleton.bones.length, 0.016, 9);
        const p = new THREE.Points(makePointsGeometry(pc), mat);
        p.matrixAutoUpdate = false; p.matrix.identity();
        p.frustumCulled = false;   // 骨骼在 shader 里变形，几何包围球还停在原点，会被误剔除
        p.visible = false; p.renderOrder = 1;
        scene.add(p);
        inst.points = p;
      }
      // 轨迹线
      const tg = new THREE.BufferGeometry();
      tg.setAttribute('position', new THREE.BufferAttribute(inst.trailPos, 3));
      tg.setDrawRange(0, 0);
      inst.trail = new THREE.Line(tg, new THREE.LineBasicMaterial({ color: 0x6fb3ff, transparent: true, opacity: 0.55 }));
      inst.trail.frustumCulled = false;
      scene.add(inst.trail);
      // 脚印池
      for (let k = 0; k < 120; k++) {
        const m = new THREE.Mesh(new THREE.RingGeometry(0.035, 0.055, 12),
          new THREE.MeshBasicMaterial({ color: 0x55d68a, transparent: true, opacity: 0.0, side: THREE.DoubleSide }));
        m.rotation.x = -Math.PI / 2;
        scene.add(m);
        inst.footMarks.push(m);
      }
      inst.footMarkN = 0;
      state.candidates.push(inst);
    }
    buildHUD();
    state.ready = true;
    $('#loading').remove();
    window.LAB.ready = true;
    applyMode();
    applyRenderMode();
    resize();
    console.log('%c Walking Lab 已就绪 ', 'background:#1d2b3a;color:#cfe6ff;padding:2px 6px;border-radius:3px',
      '\n候选：', window.LAB.api.listCandidates().map((c) => `${c.id} ${c.label}`).join(' | '),
      '\n最常用：LAB.api.setCommand({speed:1.2,heading:0})  LAB.api.setAction("phone")',
      '\n走姿风格：LAB.api.setProfile("D",{strideBias:0.85,lean:4,armSwingAmp:1.3,toeOut:5})',
      '\n过渡时长：LAB.api.setTiming("D",{actionIn:0.2,actionOut:0.3,speedAccel:1.8})',
      '\n全部用法：LAB.api.help()   动作库：LAB.api.library()   指标：LAB.api.metricsSince(3)');
    requestAnimationFrame(loop);
  } catch (e) {
    errEl.textContent = `BOOT FAIL: ${e.message}\n${e.stack || ''}`;
    console.error(e);
    window.LAB.bootError = String(e && e.stack || e);
  }
}

// ── HUD ─────────────────────────────────────────────────
function buildHUD() {
  const panels = $('#panels');
  panels.innerHTML = '';
  for (const inst of state.candidates) {
    const d = document.createElement('div');
    d.className = 'panel';
    d.innerHTML = `<h3>${inst.cand.label}</h3>
      <div class="row">状态<b data-f="state">–</b></div>
      <div class="row">速度 m/s<b data-f="speed">–</b></div>
      <div class="row">anim ms<b data-f="anim">–</b></div>
      <div class="row">滑步 mm/s<b data-f="slide">–</b></div>
      <div class="row">步频 步/分<b data-f="cad">–</b></div>
      <div class="row">双支撑 %<b data-f="ds">–</b></div>`;
    panels.appendChild(d);
    inst.hud = d;
  }
}

// ── 主循环 ───────────────────────────────────────────────
let lastT = performance.now();
let frameCount = 0, fpsAcc = 0, fps = 0, cpuAcc = 0, cpuMs = 0;

function loop(now) {
  requestAnimationFrame(loop);
  const rawDt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  const dt = state.paused ? 0 : rawDt;
  const t0 = performance.now();

  state.time += dt;
  applyTimeline();

  for (let i = 0; i < state.candidates.length; i++) {
    const inst = state.candidates[i];
    if (state.mode === 'solo' && i !== state.active) { inst.group.visible = false; if (inst.points) inst.points.visible = false; continue; }
    inst.group.visible = true;
    const a0 = performance.now();
    const res = inst.cand.update(dt, state.cmd);
    inst.animMs = performance.now() - a0;
    inst.last = res;
    inst.group.position.set(inst.laneX + res.rootPos.x, 0, res.rootPos.z);
    inst.group.rotation.set(0, res.rootYaw, 0);
    inst.group.updateMatrixWorld(true);
    // 姿态写进克隆骨架
    const pose = res.pose;
    const bones = inst.clone.skeleton.bones;
    for (let b = 0; b < rt.info.n; b++) {
      bones[b].quaternion.fromArray(pose.q, b * 4);
    }
    const hi = pose.hipsIndex;
    bones[hi].position.copy(pose.hipsPos).divideScalar(rt.info.scale || 1);
    inst.group.updateMatrixWorld(true);
    inst.clone.skeleton.update();
    if (inst.points && state.renderMode === 'points') {
      uploadBoneMatrices(inst.clone.skeleton, inst.points.material, bones.length);
    }
    updateFootMarks(inst, res, dt);
    updateTrail(inst, res);
    if (dt > 0 && state.tracing) pushTrace(inst, res, dt);
  }
  updateCamera(dt);
  if (dt > 0) updateHUD(dt);
  renderer.render(scene, camera);
  const cpu = performance.now() - t0;
  cpuAcc += cpu; frameCount++; fpsAcc += rawDt;
  if (fpsAcc >= 0.5) { fps = frameCount / fpsAcc; cpuMs = cpuAcc / frameCount; fpsAcc = 0; frameCount = 0; cpuAcc = 0; }
  const st = $('#stat'); if (st) st.textContent = `${fps.toFixed(0)} fps · ${cpuMs.toFixed(2)} ms cpu`;
}

function applyTimeline() {
  const tl = state.cmdTimeline;
  if (!tl) return;
  const t = state.time - state.timelineT0;
  let cur = tl[0];
  for (const k of tl) { if (k.t <= t) cur = k; else break; }
  if (cur && cur.cmd) Object.assign(state.cmd, cur.cmd);
}

// ── 脚印 / 轨迹 ──────────────────────────────────────────
function updateFootMarks(inst, res, dt) {
  const S = rt.info.sem;
  for (const side of ['L', 'R']) {
    const ci = side === 'L' ? S.footL : S.footR;
    const key = side + 'c';
    const on = side === 'L' ? res.contactL : res.contactR;
    if (on && !inst[key]) {
      const wp = inst.clone.skeleton.bones[ci].getWorldPosition(new THREE.Vector3());
      const m = inst.footMarks[inst.footMarkN % inst.footMarks.length];
      inst.footMarkN++;
      m.position.set(wp.x, 0.004, wp.z);
      m.material.opacity = 0.85;
      m.userData.t = 0;
    }
    inst[key] = on;
  }
  for (const m of inst.footMarks) {
    if (m.material.opacity > 0) {
      m.userData.t = (m.userData.t || 0) + dt;
      m.material.opacity = Math.max(0, 0.85 - m.userData.t * 0.09);
    }
  }
}

function updateTrail(inst, res) {
  const n = inst.trailN;
  const p = inst.trailPos;
  const x = res.rootPos.x + inst.laneX, z = res.rootPos.z;
  if (n > 0) {
    const dx = x - p[(n - 1) * 3], dz = z - p[(n - 1) * 3 + 2];
    if (dx * dx + dz * dz < 0.01) { drawTrail(inst); return; }
  }
  const cap = p.length / 3;
  if (n < cap) { p[n * 3] = x; p[n * 3 + 1] = 0.01; p[n * 3 + 2] = z; inst.trailN = n + 1; }
  else {
    p.copyWithin(0, 3); p[(cap - 1) * 3] = x; p[(cap - 1) * 3 + 1] = 0.01; p[(cap - 1) * 3 + 2] = z;
  }
  drawTrail(inst);
}
function drawTrail(inst) {
  inst.trail.geometry.attributes.position.needsUpdate = true;
  inst.trail.geometry.setDrawRange(0, inst.trailN);
  inst.trail.visible = $('#trail').checked;
}

// ── 相机 ────────────────────────────────────────────────
const camTarget = new THREE.Vector3();
function updateCamera(dt) {
  const inst = state.candidates[state.mode === 'solo' ? state.active : 0];
  const focusZ = inst && inst.last ? inst.last.rootPos.z : 0;
  const yaw = inst && inst.last ? inst.last.rootYaw : 0;
  const laneC = state.mode === 'solo' ? (inst ? inst.laneX : 0) : 0;
  const m = state.camMode;
  const px = laneC, pz = focusZ;
  let camPos, look;
  const side = 4.2, up = 1.25;
  if (m === 'side') { camPos = [px + 4.0, 1.35, pz - focusOff()]; look = [px, 1.0, pz]; }
  else if (m === 'front') { camPos = [px, 1.5, pz + 4.2]; look = [px, 1.0, pz]; }
  else if (m === 'back') { camPos = [px, 1.5, pz - 4.2]; look = [px, 1.0, pz]; }
  else if (m === 'top') { camPos = [px, 6.5, pz + 0.01]; look = [px, 0, pz]; }
  else { // track：斜后方，能看到躯干扭转与摆臂
    const bx = Math.sin(yaw), bz = Math.cos(yaw);
    camPos = [px + bx * 3.6 + 1.4 * Math.cos(yaw), 1.55, pz + bz * 3.6 - 1.4 * Math.sin(yaw)];
    look = [px, 1.0, pz - 0.2];
  }
  camTarget.set(look[0], look[1], look[2]);
  camera.position.lerp(new THREE.Vector3(camPos[0], camPos[1], camPos[2]), state.paused ? 1 : Math.min(1, dt * 6));
  camera.lookAt(camTarget);
}
function focusOff() { return 0; }

// ── HUD 更新 ────────────────────────────────────────────
let hudAcc = 0;
function updateHUD(dt) {
  hudAcc += dt;
  if (hudAcc < 0.5) return;
  hudAcc = 0;
  const arr = state.trace ? state.trace[state.active] : [];
  const win = arr.filter((f) => f.t > state.time - 8);
  const m = computeMetrics({ frames: win }, { height: rt.height });
  state.lastMetrics = m;
  for (let i = 0; i < state.candidates.length; i++) {
    const inst = state.candidates[i];
    if (!inst.hud) continue;
    const r = inst.last || {};
    const set = (f, v, cls) => {
      const el = inst.hud.querySelector(`[data-f="${f}"]`);
      if (!el) return;
      el.textContent = v;
      el.className = cls || '';
    };
    set('state', r.state || '–');
    set('speed', (r.extra?.speed ?? 0).toFixed(2));
    set('anim', inst.animMs.toFixed(2), inst.animMs > 1.0 ? 'warn' : 'ok');
    if (i === state.active && m.footSlideMmPerSec != null) {
      set('slide', m.footSlideMmPerSec.toFixed(0), m.footSlideMmPerSec < 60 ? 'ok' : m.footSlideMmPerSec < 150 ? 'warn' : 'bad');
      set('cad', m.cadence ? m.cadence.toFixed(0) : '–');
      set('ds', m.doubleSupport != null ? (m.doubleSupport * 100).toFixed(0) : '–');
    }
  }
}

// ── trace ────────────────────────────────────────────────
function jointWorld(inst, idx) {
  if (idx < 0) return [0, 0, 0];
  const v = inst.clone.skeleton.bones[idx].getWorldPosition(new THREE.Vector3());
  return [v.x - inst.laneX, v.y, v.z];
}
function pushTrace(inst, res, dt) {
  const S = rt.info.sem;
  const arr = state.trace[state.candidates.indexOf(inst)];
  const bones = inst.clone.skeleton.bones;
  const gp = (i) => (i < 0 ? new THREE.Vector3() : bones[i].getWorldPosition(new THREE.Vector3()));
  const hips = gp(S.hips), head = gp(S.head), chest = gp(S.chest);
  const footL = gp(S.footL), footR = gp(S.footR);
  const kneeL = gp(S.legL), kneeR = gp(S.legR);
  const handL = gp(S.handL), handR = gp(S.handR);
  const hipL = gp(S.upLegL), hipR = gp(S.upLegR);
  const shL = gp(S.shoulderL), shR = gp(S.shoulderR);
  const toL = (v) => [v.x - inst.laneX, v.y, v.z];
  const ang = (a, b, c) => {
    const v1 = new THREE.Vector3().subVectors(a, b), v2 = new THREE.Vector3().subVectors(c, b);
    const l1 = v1.length(), l2 = v2.length();
    if (l1 < 1e-9 || l2 < 1e-9) return 0;
    return Math.acos(Math.max(-1, Math.min(1, v1.dot(v2) / (l1 * l2)))) * 180 / Math.PI;
  };
  const ankleL = gp(S.toeL), ankleR = gp(S.toeR);
  const elbow = (sh, el, hd) => Math.acos(Math.max(-1, Math.min(1,
    new THREE.Vector3().subVectors(sh, el).normalize().dot(new THREE.Vector3().subVectors(hd, el).normalize())))) * 180 / Math.PI;
  arr.push({
    t: state.time,
    cmd: { speed: state.cmd.speed, heading: state.cmd.heading },
    joints: {
      hips: toL(hips), head: toL(head), chest: toL(chest),
      footL: toL(footL), footR: toL(footR), kneeL: toL(kneeL), kneeR: toL(kneeR),
      handL: toL(handL), handR: toL(handR),
      elbowL: toL(gp(S.foreArmL)), elbowR: toL(gp(S.foreArmR)),
      toeL: toL(gp(S.toeL)), toeR: toL(gp(S.toeR)),
      hipL: toL(hipL), hipR: toL(hipR), shoulderL: toL(shL), shoulderR: toL(shR),
    },
    angles: {
      kneeL: ang(hipL, kneeL, footL), kneeR: ang(hipR, kneeR, footR),
      hipL: ang(chest, hipL, kneeL), hipR: ang(chest, hipR, kneeR),
      ankleL: ang(kneeL, footL, ankleL), ankleR: ang(kneeR, footR, ankleR),
      elbowL: elbow(shL, gp(S.foreArmL), handL), elbowR: elbow(shR, gp(S.foreArmR), handR),
    },
    rootPos: [res.rootPos.x, res.rootPos.y, res.rootPos.z],
    rootYaw: res.rootYaw,
    contactL: !!res.contactL, contactR: !!res.contactR,
    state: res.state || '',
  });
  if (arr.length > 60 * 45) arr.shift();
}

// ── 外部 API ────────────────────────────────────────────
window.LAB = window.LAB || {};
window.LAB.version = 1;
window.LAB.ready = false;
window.LAB.api = {
  listCandidates: () => state.candidates.map((c) => ({ id: c.cand.id, label: c.cand.label, note: c.cand.note })),
  select(id) {
    const i = state.candidates.findIndex((c) => c.cand.id === id);
    if (i < 0) throw new Error(`no candidate ${id}`);
    state.active = i;
    $('#sel').value = id;
    this.reset();
    return true;
  },
  setCommand(cmd) { Object.assign(state.cmd, cmd || {}); return state.cmd; },
  /** 步频/步幅解耦：给 cadence(步/分) 与 stride(米/步)，速度 = cadence/60 × stride。
   *  传 null 恢复"按速度自动推断"。 */
  setGait(id, gait) {
    const inst = state.candidates.find((x) => x.cand.id === id);
    if (!inst || !inst.cand.gait) return null;
    if (gait === null) { inst.cand.gait = { cadence: null, stride: null }; return { ...inst.cand.gait }; }
    Object.assign(inst.cand.gait, gait || {});
    return { ...inst.cand.gait };
  },
  /** 每个 NPC 的走姿风格（同一套 clip，参数不同就像不同人）。 */
  setProfile(id, profile) {
    const inst = state.candidates.find((x) => x.cand.id === id);
    if (!inst || !inst.cand.profile) return null;
    Object.assign(inst.cand.profile, profile || {});
    return { ...inst.cand.profile };
  },
  /** 过渡时长（秒）：换动作/换层/加速。 */
  setTiming(id, timing) {
    const inst = state.candidates.find((x) => x.cand.id === id);
    if (!inst || !inst.cand.timing) return null;
    Object.assign(inst.cand.timing, timing || {});
    return { ...inst.cand.timing };
  },
  /** 用法速查（给组员看的那一页，直接 print 也行）。 */
  help() {
    return {
      一句话: 'D 候选 = 移动层(blendspace) + 表演层(骨骼遮罩动作) + 惯性化过渡；参数都可现场调。',
      常用: {
        走路: "LAB.api.setCommand({ speed: 1.2, heading: 0 })",
        上层动作: "LAB.api.setAction('phone')   // 'stir' | 'eat' | 'none'",
        走姿风格: "LAB.api.setProfile('D', { strideBias: 0.85, lean: 4, armSwingAmp: 1.3, toeOut: 5, headDown: 2 })",
        过渡时长: "LAB.api.setTiming('D', { actionIn: 0.2, actionOut: 0.35, speedAccel: 1.5 })",
        全库清单: 'LAB.api.library()',
        稳态指标: 'LAB.api.metricsSince(3)',
      },
      候选: this.listCandidates(),
      迁移到第二幕: '见 docs/47-接入指南.md；点云渲染不用改，动作层只输出每骨局部四元数。',
    };
  },
  /** 上层表演动作：none | phone | stir | eat（只对 D 候选有效） */
  setAction(name) { state.cmd.action = name || 'none'; return state.cmd.action; },
  setTimeline(timeline, t0) { state.cmdTimeline = timeline; state.timelineT0 = t0 ?? state.time; return true; },
  clearTimeline() { state.cmdTimeline = null; },
  command: () => ({ ...state.cmd }),
  reset() {
    state.time = 0;
    state.trace = state.candidates.map(() => []);
    for (const inst of state.candidates) {
      inst.cand.reset();
      inst.trailN = 0; inst.footMarkN = 0;
      inst.footMarkN = 0;
      for (const m of inst.footMarks) m.material.opacity = 0;
    }
    state.cmdTimeline = null;
    return true;
  },
  startTrace() { this.reset(); state.tracing = true; return true; },
  stopTrace() { state.tracing = false; return state.trace.map((a) => a.length); },
  getTrace(candId) {
    const i = candId ? state.candidates.findIndex((c) => c.cand.id === candId) : state.active;
    return { dt: 1 / 60, frames: state.trace[i] };
  },
  getMetrics(candId) {
    const i = candId ? state.candidates.findIndex((c) => c.cand.id === candId) : state.active;
    const inst = state.candidates[i];
    const m = computeMetrics({ frames: state.trace[i] || [] }, { height: rt ? rt.height : 1.8 });
    m.id = inst.cand.id;
    m.t = state.time;
    m.fps = +fps.toFixed(1);
    m.cpuMs = +cpuMs.toFixed(2);
    m.gpuMs = null;   // 契约要求有这个键；WebGL2 timer query 未启用，明确给 null 而不是缺键
    m.animMs = +inst.animMs.toFixed(3);
    m.memMB = performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null;
    m.extra = inst.last ? inst.last.extra : null;
    return m;
  },
  setPaused(v) { state.paused = !!v; return state.paused; },
  setMode(m) { state.mode = m === 'solo' ? 'solo' : 'compare'; applyMode(); return state.mode; },
  setRenderMode(m) { state.renderMode = m === 'points' ? 'points' : 'mesh'; $('#render').value = state.renderMode; applyRenderMode(); return state.renderMode; },
  setQuality(q) {
    state.quality = q;
    const pr = q === 'low' ? 0.75 : q === 'high' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    renderer.setPixelRatio(pr); resize();
    for (const inst of state.candidates) if (inst.points) inst.points.material.uniforms.uSize.value = q === 'low' ? 0.024 : 0.016;
    return pr;
  },
  snapshotCamera(name) { state.camMode = name || 'track'; $('#cam').value = state.camMode; updateCamera(0.5); return state.camMode; },
  stats() {
    return state.candidates.map((c) => ({ id: c.cand.id, animMs: +c.animMs.toFixed(3), state: c.last && c.last.state, extra: c.last && c.last.extra }));
  },
  rendererInfo() {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return { renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown', version: gl.getParameter(gl.VERSION) };
  },
  debugDump() {
    if (!rt) return { err: 'not ready' };
    const inst = state.candidates[state.active];
    const S = rt.info.sem;
    const gp = (i) => {
      if (i < 0) return null;
      const v = inst.clone.skeleton.bones[i].getWorldPosition(new THREE.Vector3());
      return [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)];
    };
    const sk = inst.clone.skinned;
    sk.geometry.computeBoundingBox();
    const bb = sk.geometry.boundingBox;
    const inScene = new Set(); inst.clone.scene.traverse((o) => inScene.add(o.uuid));
    return {
      bones: { hips: gp(S.hips), head: gp(S.head), footL: gp(S.footL), kneeL: gp(S.legL), handL: gp(S.handL) },
      meshBB: [bb.min.toArray().map((v) => +v.toFixed(3)), bb.max.toArray().map((v) => +v.toFixed(3))],
      sceneScale: inst.clone.scene.scale.toArray(),
      boneCount: inst.clone.skeleton.bones.length,
      bonesInScene: inst.clone.skeleton.bones.filter((b) => inScene.has(b.uuid)).length,
      sem: S,
      skinCheck: skinCheck(inst),
      meshes: (() => { const a = []; inst.clone.scene.traverse((o) => { if (o.isMesh) a.push({ name: o.name, skinned: !!o.isSkinnedMesh, verts: o.geometry.attributes.position?.count, mat: Array.isArray(o.material) ? 'array' : (o.material && o.material.name) || '', color: o.material && o.material.color ? '#' + o.material.color.getHexString() : null, visible: o.visible }); }); return a; })(),
      clips: rt.clips ? Object.fromEntries(Object.entries(rt.clips).map(([k, c]) => [k, c ? { name: c.name, dur: +c.duration.toFixed(2), nat: +(c.naturalSpeed || 0).toFixed(2), cad: +(c.cadence || 0).toFixed(0) } : null])) : null,
      hipsRestPos: rt.info.restPos[S.hips] ? rt.info.restPos[S.hips].toArray().map((v) => +v.toFixed(3)) : null,
    };
  },
  /** 动作库诊断：接触相、自然速度、脚轨迹范围——定位"库里数据不对"这一类问题。 */
  debugPose(candId) {
    const inst = state.candidates.find((c) => c.cand.id === (candId || 'A'));
    if (!inst) return { err: 'no cand' };
    const S = rt.info.sem;
    const bones = inst.clone.skeleton.bones;
    const gp = (i) => bones[i].getWorldPosition(new THREE.Vector3()).toArray().map((v) => +v.toFixed(3));
    const q = (i) => bones[i].quaternion.toArray().map((v) => +v.toFixed(4));
    const qmap = {};
    for (const k of ['armL', 'armR', 'foreArmL', 'foreArmR', 'upLegL', 'upLegR', 'legL', 'legR', 'spine', 'neck', 'handL', 'handR']) {
      if (S[k] != null && S[k] >= 0) qmap[k] = q(S[k]);
    }
    return {
      state: inst.last && inst.last.state,
      extra: inst.last && inst.last.extra,
      armLq: q(S.armL), foreLq: q(S.foreArmL),
      q: qmap,
      shL: gp(S.shoulderL), elL: gp(S.foreArmL), haL: gp(S.handL),
      hips: gp(S.hips), chest: gp(S.chest),
    };
  },
  /** 库内 clip 的循环缝检：首帧与末帧在关键骨上的角度差（>15° 说明循环处会"跳一下"）。 */
  clipSeam() {
    if (!rt) return [];
    const S = rt.info.sem;
    const bones = ['armL', 'armR', 'foreArmL', 'foreArmR', 'spine'];
    const ang = (a, b) => {
      let d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
      d = Math.min(1, d);
      return +(2 * Math.acos(d) * 180 / Math.PI).toFixed(1);
    };
    const out = [];
    for (const l of (rt.library || [])) {
      const c = l.clip;
      if (!c || !c.frames || c.frames.length < 3) continue;
      const a = c.frames[0], b = c.frames[c.frames.length - 1];
      let m = 0;
      for (const k of bones) {
        const i = S[k];
        if (i == null || i < 0) continue;
        m = Math.max(m, ang(a.q.subarray(i * 4, i * 4 + 4), b.q.subarray(i * 4, i * 4 + 4)));
      }
      out.push({ name: c.name, kind: l.kind, frames: c.frames.length, loopDur: +(c.loopDur || 0).toFixed(2), cadence: Math.round(c.cadence || 0), speed: +(c.naturalSpeed || 0).toFixed(2), seamDeg: m });
    }
    return out.sort((x, y) => y.seamDeg - x.seamDeg);
  },
  debugClip(name) {
    if (!rt) return { err: 'not ready' };
    const c = rt.clips[name || 'walk'];
    if (!c) return { err: 'no clip' };
    const S = rt.info.sem;
    const zs = [], ys = [], hz = [];
    for (const f of c.frames) {
      zs.push(+f.worldPos[S.footL].z.toFixed(3));
      ys.push(+f.worldPos[S.footL].y.toFixed(3));
      hz.push(+f.hipsPos.z.toFixed(3));
    }
    let cL = 0, cR = 0;
    for (let i = 0; i < c.frames.length; i++) { if (c.contactL[i]) cL++; if (c.contactR[i]) cR++; }
    const fyL = [], fyR = [], tzL = [], tyL = [];
    const toey = (i) => (S.toeL >= 0 ? c.frames[i].worldPos[S.toeL].y : NaN);
    for (let i = 0; i < c.frames.length; i++) {
      fyL.push(+c.frames[i].worldPos[S.footL].y.toFixed(3));
      fyR.push(+c.frames[i].worldPos[S.footR].y.toFixed(3));
      tyL.push(+toey(i).toFixed(3));
      tzL.push(+c.frames[i].worldPos[S.footL].z.toFixed(3));
    }
    return {
      name: c.name, nFrames: c.frames.length, fps: c.fps, dur: +c.duration.toFixed(3),
      naturalSpeed: +c.naturalSpeed.toFixed(3), cadence: +c.cadence.toFixed(1),
      minY: +c.minY.toFixed(4), contactFramesL: cL, contactFramesR: cR,
      footZmin: Math.min(...zs), footZmax: Math.max(...zs), footYmin: Math.min(...ys), footYmax: Math.max(...ys),
      hipsZmin: Math.min(...hz), hipsZmax: Math.max(...hz),
      first6z: zs.slice(0, 12),
      fyL, fyR, tyL, tzL,
      patL: Array.from(c.contactL).join(''), patR: Array.from(c.contactR).join(''),
      relL: Array.from(c.frames).map((f) => +(f.worldPos[S.footL].z - f.worldPos[f.hipsIndex].z).toFixed(2)),
      hipsRest: rt.info.restPos[S.hips].toArray().map((v) => +v.toFixed(3)),
      clipFrames0hips: c.frames[0].hipsPos.toArray().map((v) => +v.toFixed(3)),
      restBonePosHips: rt.info.bones[S.hips].position.toArray().map((v) => +v.toFixed(3)),
    };
  },
  /** 导出当前动作库为 clip 包（base64），用于"导出→重载"自检与与 assets 对表。 */
  async exportClipPack() {
    if (!rt) return { err: 'not ready' };
    const { index, files } = exportClipPack(rt.char, rt.info);
    const enc = (f32) => {
      const u8 = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength);
      let s = '';
      for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
      return btoa(s);
    };
    const outFiles = {};
    for (const k of Object.keys(files)) outFiles[k] = enc(files[k]);
    return { index, files: outFiles };
  },
  /** 动作库清单（名字/类型/自然速度/帧数），扩库后一眼看全。 */
  library() {
    if (!rt || !rt.library) return [];
    return rt.library.map((l) => ({
      name: l.clip.name, kind: l.kind, frames: l.clip.frames.length,
      fps: l.clip.fps, speed: +(l.clip.naturalSpeed || 0).toFixed(2),
      cadence: +(l.clip.cadence || 0).toFixed(0), source: l.clip.source || (l.clip.fromPack ? 'pack' : 'glTF'),
    }));
  },
  /** 任意时间窗指标（S4 这类"停-走"场景要分窗看，别把瞬态混进稳态）。 */
  metricsRange(t0, t1) {
    const i = state.active;
    const F = (state.trace[i] || []).filter((f) => f.t >= (t0 ?? 0) && f.t <= (t1 ?? 1e9));
    const m = computeMetrics({ frames: F }, { height: rt ? rt.height : 1.8 });
    m.id = state.candidates[i].cand.id;
    m.windowFrames = F.length;
    m.extra = state.candidates[i].last ? state.candidates[i].last.extra : null;
    return m;
  },
  /** 稳态窗口指标：跳过入场过渡（默认 t>=3 s）。*/
  metricsSince(seconds) {
    const i = state.active;
    const F = (state.trace[i] || []).filter((f) => f.t >= (seconds ?? 3));
    const m = computeMetrics({ frames: F }, { height: rt ? rt.height : 1.8 });
    m.id = state.candidates[i].cand.id;
    m.windowFrames = F.length;
    m.extra = state.candidates[i].last ? state.candidates[i].last.extra : null;
    return m;
  },
};
function skinCheck(inst) {
  const sk = inst.clone.skinned;
  if (!sk) return null;
  const g = sk.geometry;
  const pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  if (!si || !sw) return { err: 'no skin attrs' };
  const bm = inst.clone.skeleton.boneMatrices;
  const n = Math.min(400, pos.count);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const m = new THREE.Matrix4(), acc = new THREE.Vector3();
  let wsumBad = 0;
  for (let i = 0; i < n; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(pos, i);
    const w = [sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i)];
    const idx = [si.getX(i), si.getY(i), si.getZ(i), si.getW(i)];
    if (Math.abs(w[0] + w[1] + w[2] + w[3] - 1) > 0.01) wsumBad++;
    acc.set(0, 0, 0);
    for (let k = 0; k < 4; k++) {
      if (w[k] <= 0) continue;
      m.fromArray(bm, idx[k] * 16);
      const v = p.clone().applyMatrix4(m);
      acc.addScaledVector(v, w[k]);
    }
    for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], acc.getComponent(k)); max[k] = Math.max(max[k], acc.getComponent(k)); }
  }
  return {
    n, wsumBad, min: min.map((v) => +v.toFixed(3)), max: max.map((v) => +v.toFixed(3)),
    sampleW: [sw.getX(0), sw.getY(0), sw.getZ(0), sw.getW(0)],
    sampleIdx: [si.getX(0), si.getY(0), si.getZ(0), si.getW(0)],
    boneCount: inst.clone.skeleton.bones.length, bmLen: bm.length,
  };
}

function applyMode() {
  const solo = state.mode === 'solo';
  const n = state.candidates.length;
  for (let i = 0; i < n; i++) {
    const inst = state.candidates[i];
    inst.laneX = solo ? 0 : (i - (n - 1) / 2) * 1.35;
    inst.group.visible = !solo || i === state.active;
    if (inst.points) inst.points.visible = (!solo || i === state.active) && state.renderMode === 'points';
    if (inst.trail) inst.trail.visible = !solo || i === state.active;
  }
}
function applyRenderMode() {
  const pts = state.renderMode === 'points';
  for (const inst of state.candidates) {
    if (!inst.points) { if (pts) state.renderMode = 'mesh'; continue; }
    inst.points.visible = pts && (state.mode !== 'solo' || state.candidates.indexOf(inst) === state.active);
    inst.clone.scene.visible = !pts;
  }
  $('#renderer').textContent = pts ? (state.candidates[0].points ? '点云蒙皮' : '点云缺失·退回网格') : '网格';
}

// ── 控件 ────────────────────────────────────────────────
function wireUI() {
  const sel = $('#sel');
  sel.innerHTML = state.candidates.map((c) => `<option value="${c.cand.id}">${c.cand.label}</option>`).join('');
  sel.onchange = () => {
    state.active = state.candidates.findIndex((c) => c.cand.id === sel.value);
    if (state.mode === 'solo') applyMode();
  };
  $('#mode').onchange = (e) => { state.mode = e.target.value; applyMode(); applyRenderMode(); };
  $('#cam').onchange = (e) => { state.camMode = e.target.value; };
  $('#heading').oninput = (e) => { state.cmd.heading = +e.target.value; $('#headingV').textContent = e.target.value; };
  $('#speed').oninput = (e) => { state.cmd.speed = +e.target.value; $('#speedV').textContent = e.target.value; };
  // 步频 / 步幅：勾上"解耦"才生效（速度 = 步频/60 × 步幅，由 D 候选自己算）
  const syncGait = () => {
    const on = $('#gaitOn').checked;
    const cad = +$('#cadence').value, str = +$('#stride').value;
    for (const inst of state.candidates) {
      if (!inst.cand.gait) continue;
      if (on) inst.cand.gait = { cadence: cad, stride: str };
      else inst.cand.gait = { cadence: null, stride: null };
    }
    $('#cadenceV').textContent = on ? cad : '自动';
    $('#strideV').textContent = on ? str : '自动';
    if (on) {
      const v = (cad / 60) * str;
      state.cmd.speed = +v.toFixed(2);
      $('#speed').value = v.toFixed(2); $('#speedV').textContent = v.toFixed(2);
    }
  };
  $('#gaitOn').onchange = syncGait;
  $('#cadence').oninput = (e) => { $('#cadenceV').textContent = $('#gaitOn').checked ? e.target.value : '自动'; syncGait(); };
  $('#stride').oninput = (e) => { $('#strideV').textContent = $('#gaitOn').checked ? e.target.value : '自动'; syncGait(); };
  $('#action').onchange = (e) => { state.cmd.action = e.target.value; };
  $('#stopT').oninput = (e) => {
    const v = +e.target.value; $('#stopTV').textContent = v;
    for (const inst of state.candidates) if (inst.cand.timing) inst.cand.timing.stop = v;
  };
  $('#randStyle').onclick = () => {
    const rnd = (a, b) => a + Math.random() * (b - a);
    const prof = { strideBias: +rnd(0.8, 1.2).toFixed(2), lean: +rnd(-1, 7).toFixed(1), armSwingAmp: +rnd(0.7, 1.5).toFixed(2), sway: +rnd(0, 3).toFixed(1), headDown: +rnd(0, 4).toFixed(1), toeOut: +rnd(0, 6).toFixed(1), bobAmp: +rnd(0.9, 1.15).toFixed(2) };
    for (const inst of state.candidates) if (inst.cand.profile) Object.assign(inst.cand.profile, prof);
    console.log('[lab] 随机走姿', prof);
  };
  $('#render').onchange = (e) => { state.renderMode = e.target.value; applyRenderMode(); };
  $('#psize').oninput = (e) => {
    for (const inst of state.candidates) if (inst.points) inst.points.material.uniforms.uSize.value = +e.target.value * 0.012;
  };
  $('#pause').onclick = () => { state.paused = !state.paused; $('#pause').classList.toggle('on', state.paused); };
  $('#reset').onclick = () => window.LAB.api.reset();
  $('#trail').onchange = () => { for (const inst of state.candidates) inst.trail.visible = $('#trail').checked; };
  $('#footprint').onchange = () => {
    for (const inst of state.candidates) for (const m of inst.footMarks) m.visible = $('#footprint').checked;
  };
}

// 自动跑：默认让三个候选都在走，方便肉眼对比
function autopilot() {
  const q = new URLSearchParams(location.search);
  if (q.get('eval') === '1') {
    state.mode = 'solo'; $('#mode').value = 'solo';
    state.camMode = 'side'; $('#cam').value = 'side';
    $('#panels').style.display = 'none';
    return;
  }
  state.cmd.speed = 1.4; $('#speed').value = 1.4; $('#speedV').textContent = '1.4';
}

boot().then(() => { wireUI(); autopilot(); applyMode(); applyRenderMode(); });






















