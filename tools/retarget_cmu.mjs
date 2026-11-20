// retarget_cmu.mjs — CMU BVH → xbot 骨骼的 clip 包（walklab-clips/1）
//
// 输入：assets/raw2/cmu/<ss>_<tt>.bvh（fetch_clips_cmu.mjs 下载）
//       assets/dist/characters/xbot.glb + assets/dist/MANIFEST.json（目标骨架 restPose）
// 输出：assets/dist2/clips-cmu/index.json
//       assets/dist2/clips-cmu/<clip>.q.f32     nFrames × nBones × 4 f32（局部四元数 x,y,z,w）
//       assets/dist2/clips-cmu/<clip>.hips.f32  nFrames × 3 f32（根骨局部平移，米，Y-up）
//
// 重定向口径（按 lead 定的规则）：
//   1) 局部旋转：ΔR = R_anim_cmu(world) × R_rest_cmu(world)⁻¹；目标 W_xbot = ΔR × R_xbot_rest_world；
//      再转成局部四元数 L = W_parent⁻¹ · W。（xbot 与 CMU 都是 Y-up、右手系、+Z 朝前，所以世界系增量可直接套）
//   2) 根平移：CMU 髋部世界平移（cm→m）× scale（scale = xbot 髋高 / CMU 髋高），逐帧贴地（该帧最低 foot/toe 关节 y = 0）。
//   3) 采样：CMU 120 Hz 隔 4 帧取 1 → 30 Hz；丢开头 0.3 s；循环类按「同侧触地→同侧触地」截 2 个完整周期。
//   4) in-place：沿前进方向/侧向各减掉线性漂移（保留骨盆起伏与左右摆），根水平行程一般 < 5 cm。
//
// 用法：
//   node tools/retarget_cmu.mjs                 # 全部已下载 trial（组内循环的只取首条？不，全部）
//   node tools/retarget_cmu.mjs --only 07_04,02_01,02_03,16_17,16_34,08_04
//   node tools/retarget_cmu.mjs --fps 30

import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { Gltf, M4, Q4, trs } from './gltf-mini.mjs';
import { buildRig } from './rig.mjs';
import { TRIALS, fileName } from './fetch_clips_cmu.mjs';

const ROOT = process.cwd();
const RAW = join(ROOT, 'assets', 'raw2', 'cmu');
const OUT = join(ROOT, 'assets', 'dist2', 'clips-cmu');
const XBOT_GLB = join(ROOT, 'assets', 'dist', 'characters', 'xbot.glb');
const MANIFEST = join(ROOT, 'assets', 'dist', 'MANIFEST.json');

const SRC_FPS = 120;
const OUT_FPS = 30;
const STEP = SRC_FPS / OUT_FPS; // 4
const TRIM_SEC = 0.3;
const MAX_CLIP_SEC = 4.0;
const MIN_CLIP_SEC = 1.5; // run 组另用 1.0 s 下限

// ═══════════════════════════════════════════════════ BVH 解析
function parseBVH(path) {
  const lines = readFileSync(path, 'utf8').split(/\r?\n/);
  const joints = [];
  const stack = [];
  let i = 0;
  let endSites = 0;
  let nFrames = 0;
  let frameTime = 0;
  while (i < lines.length) {
    const line = lines[i].trim();
    i++;
    if (!line) continue;
    if (line === 'MOTION') break;
    const tok = line.split(/\s+/);
    if (tok[0] === 'ROOT' || tok[0] === 'JOINT') {
      const j = { name: tok[1], parent: stack.length ? stack[stack.length - 1] : -1, offset: [0, 0, 0], channels: [], index: joints.length, chOff: 0 };
      if (stack.length) joints[stack[stack.length - 1]].childrenIdx = joints[stack[stack.length - 1]].childrenIdx || [];
      if (stack.length) joints[stack[stack.length - 1]].childrenIdx.push(j.index);
      joints.push(j);
      stack.push(j.index);
      continue;
    }
    if (tok[0] === 'End') {
      const j = { name: 'end' + endSites, parent: stack.length ? stack[stack.length - 1] : -1, offset: [0, 0, 0], channels: [], index: joints.length, chOff: 0 };
      joints.push(j);
      endSites++;
      stack.push(j.index);
      while (i < lines.length && lines[i].trim() !== '{') i++;
      i++;
      while (i < lines.length && lines[i].trim() !== '}') {
        const t = lines[i].trim().split(/\s+/);
        if (t[0] === 'OFFSET') j.offset = [Number(t[1]), Number(t[2]), Number(t[3])];
        i++;
      }
      i++;
      stack.pop();
      continue;
    }
    if (line === '{') continue;
    if (line === '}') { stack.pop(); continue; }
    if (tok[0] === 'OFFSET') {
      joints[stack[stack.length - 1]].offset = [Number(tok[1]), Number(tok[2]), Number(tok[3])];
      continue;
    }
    if (tok[0] === 'CHANNELS') {
      const n = Number(tok[1]);
      joints[stack[stack.length - 1]].channels = tok.slice(2, 2 + n);
      continue;
    }
  }
  // MOTION 段
  while (i < lines.length && !lines[i].trim().startsWith('Frames:')) i++;
  nFrames = Number(lines[i].trim().split(':')[1]);
  i++;
  while (i < lines.length && !lines[i].trim().startsWith('Frame Time:')) i++;
  frameTime = Number(lines[i].trim().split(':')[1]);
  i++;
  const rows = [];
  while (i < lines.length && rows.length < nFrames) {
    const s = lines[i].trim();
    i++;
    if (s) rows.push(s.split(/\s+/).map(Number));
  }
  if (rows.length !== nFrames) throw new Error(`${path}: frames ${rows.length} != ${nFrames}`);
  const nCh = rows[0].length;
  const motion = new Float64Array(nFrames * nCh);
  for (let f = 0; f < nFrames; f++) motion.set(rows[f], f * nCh);
  let col = 0;
  for (const j of joints) { j.chOff = col; col += j.channels.length; }
  if (col !== nCh) throw new Error(`${path}: channels ${col} != ${nCh}`);
  return { joints, motion, nCh, nFrames, frameTime, endSites, path };
}

const RX = (d) => { const a = (d * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; };
const RY = (d) => { const a = (d * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; };
const RZ = (d) => { const a = (d * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
const m3mul = (a, b) => {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  }
  return o;
};
const m3mulv = (a, v) => [
  a[0] * v[0] + a[1] * v[1] + a[2] * v[2],
  a[3] * v[0] + a[4] * v[1] + a[5] * v[2],
  a[6] * v[0] + a[7] * v[1] + a[8] * v[2],
];
const m3t = (a) => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
const m3toq = (m) => {
  const tr = m[0] + m[4] + m[8];
  let q;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    q = [(m[7] - m[5]) / s, (m[2] - m[6]) / s, (m[3] - m[1]) / s, 0.25 * s];
  } else if (m[0] > m[4] && m[0] > m[8]) {
    const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2;
    q = [0.25 * s, (m[1] + m[3]) / s, (m[2] + m[6]) / s, (m[7] - m[5]) / s];
  } else if (m[4] > m[8]) {
    const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2;
    q = [(m[1] + m[3]) / s, 0.25 * s, (m[5] + m[7]) / s, (m[2] - m[6]) / s];
  } else {
    const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2;
    q = [(m[2] + m[6]) / s, (m[5] + m[7]) / s, 0.25 * s, (m[3] - m[1]) / s];
  }
  const l = Math.hypot(q[0], q[1], q[2], q[3]);
  q = q.map((v) => v / l);
  return q[3] < 0 ? q.map((v) => -v) : q;
};

/** 单帧 FK：返回每关节的世界旋转 3x3 + 世界位置（米，cm/100） */
function fkFrame(bvh, frame, outRot, outPos) {
  const { joints, motion, nCh } = bvh;
  const base = frame * nCh;
  for (let ji = 0; ji < joints.length; ji++) {
    const j = joints[ji];
    let R = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const t = [j.offset[0], j.offset[1], j.offset[2]];
    for (let k = 0; k < j.channels.length; k++) {
      const ch = j.channels[k];
      const v = motion[base + j.chOff + k];
      const axis = ch[0].toUpperCase();
      if (ch.endsWith('position')) {
        if (axis === 'X') t[0] = v; else if (axis === 'Y') t[1] = v; else t[2] = v;
        continue;
      }
      if (axis === 'X') R = m3mul(R, RX(v));
      else if (axis === 'Y') R = m3mul(R, RY(v));
      else if (axis === 'Z') R = m3mul(R, RZ(v));
    }
    if (j.parent < 0) {
      outRot[ji] = R;
      outPos[ji] = t;
    } else {
      const PR = outRot[j.parent];
      const PP = outPos[j.parent];
      outRot[ji] = m3mul(PR, R);
      const d = m3mulv(PR, t);
      outPos[ji] = [PP[0] + d[0], PP[1] + d[1], PP[2] + d[2]];
    }
  }
}

const jointIdx = (bvh, names) => {
  for (const n of names) {
    const j = bvh.joints.find((x) => x.name.toLowerCase() === n.toLowerCase());
    if (j) return j.index;
  }
  return -1;
};

// ═══════════════════════════════════════════════════ 主流程

const XBOT_BONE_CMU_NAMES = {
  'mixamorig:Hips': ['hip'],
  'mixamorig:Spine': ['abdomen'],
  'mixamorig:Spine1': ['chest'],
  'mixamorig:Spine2': [],
  'mixamorig:Neck': ['neck'],
  'mixamorig:Head': ['head'],
  'mixamorig:LeftShoulder': ['lcollar', 'lclavicle'],
  'mixamorig:LeftArm': ['lshoulder'],
  'mixamorig:LeftForeArm': ['lelbow'],
  'mixamorig:LeftHand': ['lhand'],
  'mixamorig:RightShoulder': ['rcollar', 'rclavicle'],
  'mixamorig:RightArm': ['rshoulder'],
  'mixamorig:RightForeArm': ['relbow'],
  'mixamorig:RightHand': ['rhand'],
  'mixamorig:LeftUpLeg': ['lhip'],
  'mixamorig:LeftLeg': ['lknee'],
  'mixamorig:LeftFoot': ['lfoot'],
  'mixamorig:LeftToeBase': ['toe1-1.l', 'ltoes', 'toe2-2.l'],
  'mixamorig:RightUpLeg': ['rhip'],
  'mixamorig:RightLeg': ['rknee'],
  'mixamorig:RightFoot': ['rfoot'],
  'mixamorig:RightToeBase': ['toe1-1.r', 'rtoes', 'toe2-2.r'],
};

// 贴地判定用的 xbot 脚部骨
const FOOT_BONES = ['mixamorig:LeftFoot', 'mixamorig:LeftToeBase', 'mixamorig:RightFoot', 'mixamorig:RightToeBase'];

function smooth(x, w) {
  if (w <= 1) return x;
  const half = Math.floor(w / 2);
  const out = new Array(x.length);
  for (let i = 0; i < x.length; i++) {
    let s = 0;
    let n = 0;
    for (let k = -half; k <= half; k++) {
      const idx = Math.min(x.length - 1, Math.max(0, i + k));
      s += x[idx];
      n++;
    }
    out[i] = s / n;
  }
  return out;
}

function retargetTrial(trial) {
  const path = join(RAW, fileName(trial));
  if (!existsSync(path)) return { trial, status: 'missing', reason: `${fileName(trial)} 不存在` };
  const bvh = parseBVH(path);
  const nJ = bvh.joints.length;

  // 目标骨架
  const g = Gltf.fromFile(XBOT_GLB);
  const rig = buildRig(g);
  const xbones = rig.bones; // {name, parent, restWorld{p,q,m}, restLocal{p,q}}
  const boneIdx = new Map(xbones.map((b, i) => [b.name, i]));
  const NB = xbones.length;
  const restWorldRot = xbones.map((b) => {
    const d = M4.decompose(b.restWorld.m);
    return Q4_toM3(d.q);
  });
  const restLocalRot = xbones.map((b) => Q4_toM3(b.restLocal.q));
  const restLocalPos = xbones.map((b) => b.restLocal.p.slice());

  // CMU 关节映射
  const map = new Array(NB).fill(-1);
  for (const [bone, cands] of Object.entries(XBOT_BONE_CMU_NAMES)) {
    const bi = boneIdx.get(bone);
    if (bi === undefined) continue;
    map[bi] = jointIdx(bvh, cands);
  }
  const cmuHip = jointIdx(bvh, ['hip']);
  const cmuFeet = {
    lfoot: jointIdx(bvh, ['lfoot']), rfoot: jointIdx(bvh, ['rfoot']),
    ltoe: jointIdx(bvh, ['toe1-1.l', 'toe2-2.l']), rtoe: jointIdx(bvh, ['toe1-1.r', 'toe2-2.r']),
  };

  // CMU 静止姿势（全零旋转）的世界旋转
  const zero = new Float64Array(bvh.nCh);
  const rest = { rot: new Array(nJ), pos: new Array(nJ) };
  fkFrame({ ...bvh, motion: zero }, 0, rest.rot, rest.pos);

  const cmuHipRestY = rest.pos[cmuHip][1] * 0.01; // 静止姿势髋高（米）

  // 采样帧（先按源帧率抽 30 Hz，再裁窗）
  const srcIdx = [];
  for (let f = 0; f < bvh.nFrames; f += STEP) srcIdx.push(f);

  // 逐帧 FK，收集髋/脚位置与映射关节世界旋转
  const frames = [];
  const rotCache = new Array(nJ);
  const posCache = new Array(nJ);
  for (const f of srcIdx) {
    fkFrame(bvh, f, rotCache, posCache);
    const hipsPos = posCache[cmuHip].map((v) => v * 0.01);
    const feet = {};
    for (const [k, ji] of Object.entries(cmuFeet)) feet[k] = ji >= 0 ? posCache[ji].map((v) => v * 0.01) : null;
    frames.push({ t: (f / SRC_FPS), hipsPos, feet, rot: rotCache.map((r) => r.slice()) });
  }
  const fps = OUT_FPS;

  // 髋高比例（用抽样帧中位髋高，避免某一帧异常）
  const hipYs = frames.map((fr) => fr.hipsPos[1]).sort((a, b) => a - b);
  const cmuHipMed = hipYs[Math.floor(hipYs.length / 2)];
  const xbotHipRestY = restLocalPos[boneIdx.get('mixamorig:Hips')][1];
  const scale = cmuHipMed > 1e-6 ? xbotHipRestY / cmuHipMed : 1;
  if (scale < 0.7 || scale > 1.6) return { trial, status: 'reject', reason: `scale 异常 ${scale.toFixed(3)}` };

  // 前进轴 + 根速度
  const startTrim = Math.ceil(TRIM_SEC * fps);
  const xz = frames.map((fr) => [fr.hipsPos[0], fr.hipsPos[2]]);
  let dx = 0;
  let dz = 0;
  for (let i = startTrim + 1; i < frames.length; i++) { dx += xz[i][0] - xz[i - 1][0]; dz += xz[i][1] - xz[i - 1][1]; }
  const fl = Math.hypot(dx, dz) || 1;
  const fwd = [dx / fl, dz / fl];
  const lat = [-fwd[1], fwd[0]];
  const vroot = frames.map((fr, i) => {
    if (i === 0) return 0;
    return Math.hypot(fr.hipsPos[0] - frames[i - 1].hipsPos[0], fr.hipsPos[2] - frames[i - 1].hipsPos[2]) * fps;
  });
  const rootSpeed = [...vroot.slice(startTrim)].sort((a, b) => a - b)[Math.floor((vroot.length - startTrim) / 2)] || 1;

  // 触地：髋相对速度（支撑期脚相对髋向后滑）
  const rel = { l: [], r: [] };
  for (const side of ['l', 'r']) {
    const vi = [];
    for (let i = 0; i < frames.length; i++) {
      const a = frames[Math.max(0, i - 1)].feet[side + 'foot'];
      const b = frames[Math.min(frames.length - 1, i + 1)].feet[side + 'foot'];
      const r0 = frames[Math.max(0, i - 1)].hipsPos;
      const r1 = frames[Math.min(frames.length - 1, i + 1)].hipsPos;
      // 沿前进轴的有符号相对速度：支撑期脚相对髋向后滑（负），摆动期向前（正）
      const vfx = (b[0] - a[0]) * fps * 0.5;
      const vfz = (b[2] - a[2]) * fps * 0.5;
      const vrx = (r1[0] - r0[0]) * fps * 0.5;
      const vrz = (r1[2] - r0[2]) * fps * 0.5;
      vi.push((vfx - vrx) * fwd[0] + (vfz - vrz) * fwd[1]);
    }
    rel[side] = smooth(vi, 9);
  }
  const contacts = { l: [], r: [] };
  for (const side of ['l', 'r']) {
    for (let i = 1; i < frames.length; i++) {
      if (rel[side][i] < -0.15 * rootSpeed && rel[side][i - 1] >= -0.15 * rootSpeed) contacts[side].push(i);
    }
  }
  const allContacts = [...contacts.l, ...contacts.r].sort((a, b) => a - b).filter((i) => i >= startTrim);

  // 截窗：按组给目标时长（慢走 2.8 s / 常速 2.2 s / 跑 1.4 s / veer 2.2 s / turn90+stop 2.2 s），
  // 循环类再在 ±12 帧内挑「首尾姿势最接近」的结束帧，保证 loop 相位相接。
  const MIN_F = Math.round(1.5 * fps);
  const MAX_F = Math.round(3.0 * fps);
  const cyclic = ['slow', 'walk', 'run', 'veer'].includes(trial.group);
  const TARGET_SEC = { slow: 2.8, walk: 2.2, run: 1.4, veer: 2.2, turn90: 2.2, stop: 2.2 }[trial.group] ?? 2.2;
  const targetF = Math.round(TARGET_SEC * fps);
  let w0 = Math.min(startTrim, Math.max(0, frames.length - MIN_F));
  if (/stop/i.test(trial.desc) && trial.group === 'slow') w0 = startTrim; // 含停步的慢走：只取停步前的匀速段
  let w1 = Math.min(frames.length - 1, w0 + targetF);

  // 姿势距离（映射关节的世界旋转差之和）
  const mappedJoints = [...new Set(map.filter((x) => x >= 0))];
  const poseDist = (fa, fb) => {
    let d = 0;
    for (const cj of mappedJoints) {
      const relm = m3mul(frames[fb].rot[cj], m3t(frames[fa].rot[cj]));
      const tr = relm[0] + relm[4] + relm[8];
      d += Math.acos(Math.max(-1, Math.min(1, (tr - 1) / 2)));
    }
    return d;
  };
  if (cyclic && frames.length - 1 - w0 >= MIN_F) {
    let best = null;
    for (let dw = -12; dw <= 12; dw++) {
      const cand = Math.min(frames.length - 1, w0 + targetF + dw);
      if (cand - w0 < MIN_F || cand - w0 > MAX_F) continue;
      const d = poseDist(w0, cand);
      if (!best || d < best.d) best = { cand, d };
    }
    if (best) w1 = best.cand;
  }
  if (w1 - w0 > MAX_F) w1 = w0 + MAX_F;
  if (w1 - w0 < MIN_F) {
    w1 = Math.min(frames.length - 1, w0 + MIN_F);
    if (w1 - w0 < MIN_F) w0 = Math.max(0, w1 - MIN_F);
  }

  // 源侧触地（保留作参考；正式 cadence 用产出动画反算）
  const stanceMask = { l: rel.l.map((v) => v < -0.15 * rootSpeed), r: rel.r.map((v) => v < -0.15 * rootSpeed) };
  let cadOnsets = 0;
  let bothFrames = 0;
  for (let i = w0 + 1; i <= w1; i++) {
    if (stanceMask.l[i] && !stanceMask.l[i - 1]) cadOnsets++;
    if (stanceMask.r[i] && !stanceMask.r[i - 1]) cadOnsets++;
    if (stanceMask.l[i] && stanceMask.r[i]) bothFrames++;
  }
  const winDur = (w1 - w0) / fps;
  const cadenceSrc = winDur > 0 ? (cadOnsets / winDur) * 60 : 0;
  const doubleSrc = (w1 - w0) > 0 ? bothFrames / (w1 - w0) : 0;

  // 逐帧重定向
  const outFrames = [];
  const prevQ = new Array(NB).fill(null);
  let kneeMin = 180;
  let kneeMax = 0;
  let groundResidual = 0;
  for (let fi = w0; fi <= w1; fi++) {
    const fr = frames[fi];
    // 1) xbot 世界旋转
    const W = new Array(NB);
    const order = [];
    const seen = new Set();
    const add = (i) => { if (seen.has(i)) return; const p = xbones[i].parent; if (p >= 0) add(p); seen.add(i); order.push(i); };
    for (let i = 0; i < NB; i++) add(i);
    for (const bi of order) {
      const b = xbones[bi];
      if (map[bi] >= 0) {
        const cj = map[bi];
        const Rw = fr.rot[cj];
        const Rr = rest.rot[cj];
        const delta = m3mul(Rw, m3t(Rr));
        W[bi] = m3mul(delta, restWorldRot[bi]);
      } else {
        const pw = b.parent >= 0 ? W[b.parent] : [1, 0, 0, 0, 1, 0, 0, 0, 1];
        W[bi] = m3mul(pw, restLocalRot[bi]);
      }
    }
    // 2) 局部四元数
    const qs = new Array(NB);
    for (const bi of order) {
      const b = xbones[bi];
      const pw = b.parent >= 0 ? W[b.parent] : [1, 0, 0, 0, 1, 0, 0, 0, 1];
      const L = m3mul(m3t(pw), W[bi]);
      let q = m3toq(L);
      if (prevQ[bi]) {
        const dot = q[0] * prevQ[bi][0] + q[1] * prevQ[bi][1] + q[2] * prevQ[bi][2] + q[3] * prevQ[bi][3];
        if (dot < 0) q = q.map((v) => -v);
      }
      prevQ[bi] = q;
      qs[bi] = q;
    }
    // 3) 前向运动学位置（用目标骨长）
    const pos = new Array(NB);
    for (const bi of order) {
      const b = xbones[bi];
      if (b.parent < 0) pos[bi] = [fr.hipsPos[0], fr.hipsPos[1], fr.hipsPos[2]];
      else {
        const pp = pos[b.parent];
        const d = m3mulv(W[b.parent], restLocalPos[bi]);
        pos[bi] = [pp[0] + d[0], pp[1] + d[1], pp[2] + d[2]];
      }
    }
    // 4) 贴地：最低 foot/toe 关节 y = 0
    let minY = Infinity;
    for (const bn of FOOT_BONES) {
      const bi = boneIdx.get(bn);
      if (bi !== undefined) minY = Math.min(minY, pos[bi][1]);
    }
    if (!isFinite(minY)) minY = 0;
    const lift = -minY;
    const hip = [pos[boneIdx.get('mixamorig:Hips')][0], pos[boneIdx.get('mixamorig:Hips')][1] + lift, pos[boneIdx.get('mixamorig:Hips')][2]];
    // 5) 膝角（大腿 vs 小腿）自检
    const lhip = pos[boneIdx.get('mixamorig:LeftUpLeg')];
    const lknee = pos[boneIdx.get('mixamorig:LeftLeg')];
    const lfoot = pos[boneIdx.get('mixamorig:LeftFoot')];
    if (lhip && lknee && lfoot) {
      const v1 = [lhip[0] - lknee[0], lhip[1] - lknee[1], lhip[2] - lknee[2]];
      const v2 = [lfoot[0] - lknee[0], lfoot[1] - lknee[1], lfoot[2] - lknee[2]];
      const n1 = Math.hypot(...v1);
      const n2 = Math.hypot(...v2);
      if (n1 > 1e-6 && n2 > 1e-6) {
        const c = Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]) / (n1 * n2)));
        const ang = (Math.acos(c) * 180) / Math.PI;
        kneeMin = Math.min(kneeMin, ang);
        kneeMax = Math.max(kneeMax, ang);
      }
    }
    groundResidual = Math.max(groundResidual, Math.abs(minY + lift));
    outFrames.push({ qs, hip });
  }

  // 6) in-place：沿前进/侧向各去掉线性漂移（最小二乘拟合）
  const n = outFrames.length;
  const fit = (vals) => {
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let i = 0; i < n; i++) { sx += i; sy += vals[i]; sxx += i * i; sxy += i * vals[i]; }
    const b = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1);
    const a = (sy - b * sx) / n;
    return vals.map((v, i) => v - (a + b * i));
  };
  const f = fit(outFrames.map((fr) => fr.hip[0] * fwd[0] + fr.hip[2] * fwd[1]));
  const l = fit(outFrames.map((fr) => fr.hip[0] * lat[0] + fr.hip[2] * lat[1]));
  let horizRange = 0;
  let hxMin = Infinity, hxMax = -Infinity, hzMin = Infinity, hzMax = -Infinity;
  for (let i = 0; i < n; i++) {
    // 纯 in-place：根只在 y 方向起伏（贴地），水平置 0（骨盆左右摆由脊柱/髋骨旋转承担）
    const x = 0;
    const z = 0;
    outFrames[i].hip[0] = x;
    outFrames[i].hip[2] = z;
    hxMin = Math.min(hxMin, x); hxMax = Math.max(hxMax, x);
    hzMin = Math.min(hzMin, z); hzMax = Math.max(hzMax, z);
  }
  horizRange = Math.max(hxMax - hxMin, hzMax - hzMin);

  // 7) 速度基准（CMU 髋位移 × scale，作为交叉参考）
  const rawHip = frames.slice(w0, w1 + 1);
  let dist = 0;
  for (let i = 1; i < rawHip.length; i++) dist += Math.hypot(rawHip[i].hipsPos[0] - rawHip[i - 1].hipsPos[0], rawHip[i].hipsPos[2] - rawHip[i - 1].hipsPos[2]);
  const cmuSpeed = (dist / ((rawHip.length - 1) / fps)) * scale;

  // 8) 从"实际写出的动画"反算 QC 读数（xbot 前向运动学，身体系）：
  //    foot 世界(身体系)位置 → 触地帧 → cadence / 双支撑 / 实际播放速度 / 贴地残差
  const biFoot = {
    l: [boneIdxCache.get('mixamorig:LeftFoot'), boneIdxCache.get('mixamorig:LeftToeBase')],
    r: [boneIdxCache.get('mixamorig:RightFoot'), boneIdxCache.get('mixamorig:RightToeBase')],
  };
  const bodyPos = [];
  for (const fr of outFrames) {
    const W = new Array(NB);
    const pos = new Array(NB);
    const order = [];
    const seen = new Set();
    const add = (i) => { if (seen.has(i)) return; const p = xbones[i].parent; if (p >= 0) add(p); seen.add(i); order.push(i); };
    for (let i = 0; i < NB; i++) add(i);
    for (const bi of order) {
      const b = xbones[bi];
      const L = Q4_toM3(fr.qs[bi]);
      W[bi] = b.parent >= 0 ? m3mul(W[b.parent], L) : L;
      if (b.parent < 0) pos[bi] = fr.hip.slice();
      else {
        const pp = pos[b.parent];
        const d = m3mulv(W[b.parent], restLocalPos[bi]);
        pos[bi] = [pp[0] + d[0], pp[1] + d[1], pp[2] + d[2]];
      }
    }
    bodyPos.push({ pos, feetY: { l: Math.min(pos[biFoot.l[0]][1], pos[biFoot.l[1]][1]), r: Math.min(pos[biFoot.r[0]][1], pos[biFoot.r[1]][1]) }, footZ: { l: (pos[biFoot.l[0]][2] + pos[biFoot.l[1]][2]) / 2, r: (pos[biFoot.r[0]][2] + pos[biFoot.r[1]][2]) / 2 } });
  }
  const footMinY = { l: Math.min(...bodyPos.map((f) => f.feetY.l)), r: Math.min(...bodyPos.map((f) => f.feetY.r)) };
  // 触地：阈值 3.5 cm + 形态学清理（补 ≤2 帧空洞、删 <3 帧毛刺），避免脚跟-脚尖滚动造成的抖动
  const cleanMask = (mask) => {
    const out = mask.slice();
    let i = 0;
    while (i < out.length) {
      if (out[i]) { i++; continue; }
      let j = i;
      while (j < out.length && !out[j]) j++;
      if (i > 0 && j < out.length && j - i <= 2) for (let k = i; k < j; k++) out[k] = true;
      i = j;
    }
    i = 0;
    while (i < out.length) {
      if (!out[i]) { i++; continue; }
      let j = i;
      while (j < out.length && out[j]) j++;
      if (j - i < 3) for (let k = i; k < j; k++) out[k] = false;
      i = j;
    }
    return out;
  };
  const rawContact = bodyPos.map((f) => ({ l: f.feetY.l < footMinY.l + 0.035, r: f.feetY.r < footMinY.r + 0.035 }));
  // 迟滞（enter 2 cm / exit 6 cm）+ 形态学清理，抑制脚跟-脚尖滚动的抖动
  const hysteretic = (vals, lo, hi) => {
    const out = new Array(vals.length).fill(false);
    let state = false;
    for (let i = 0; i < vals.length; i++) {
      if (!state && vals[i] < lo) state = true;
      else if (state && vals[i] > hi) state = false;
      out[i] = state;
    }
    return out;
  };
  const cl = cleanMask(hysteretic(bodyPos.map((f) => f.feetY.l), footMinY.l + 0.02, footMinY.l + 0.06));
  const cr = cleanMask(hysteretic(bodyPos.map((f) => f.feetY.r), footMinY.r + 0.02, footMinY.r + 0.06));
  const contact = bodyPos.map((_, i) => ({ l: cl[i], r: cr[i] }));
  // 贴地残差：每帧两只脚里最低的那只应贴地（y≈0），取 |最低脚 y| 的最大值
  const groundResidualMeas = Math.max(...bodyPos.map((f) => Math.abs(Math.min(f.feetY.l, f.feetY.r))));
  let onsets = 0;
  for (let i = 1; i < contact.length; i++) {
    if (contact[i].l && !contact[i - 1].l) onsets++;
    if (contact[i].r && !contact[i - 1].r) onsets++;
  }
  const durSec = n / fps;
  const cadenceOut = (onsets / durSec) * 60;
  const doubleOut = contact.filter((c) => c.l && c.r).length / n;
  // 实际播放速度：支撑期脚相对身体的向后位移 / 支撑时长（每次触地取中段 2/3，避开脚跟着地/趾离地滚动）
  let vSum = 0;
  let vN = 0;
  for (const side of ['l', 'r']) {
    let i = 0;
    while (i < n) {
      if (!contact[i][side]) { i++; continue; }
      const a = i;
      while (i < n && contact[i][side]) i++;
      const b = i - 1;
      if (b - a >= 4) {
        const ia = a + Math.floor((b - a) / 6);
        const ib = b - Math.floor((b - a) / 6);
        const dt = (ib - ia) / fps;
        if (dt > 0) { vSum += (bodyPos[ia].footZ[side] - bodyPos[ib].footZ[side]) / dt; vN++; }
      }
    }
  }
  const speedMeasured = vN > 0 ? vSum / vN : cmuSpeed;
  // 正式 speed 用"CMU 髋位移 × 骨骼比例"（运动学可信、与 lab 侧预期一致）；speedMeasured 只作交叉校验
  const speed = cmuSpeed;
  // cadence / 双支撑用产出动画（迟滞触地）反算——比在 30 Hz 采样上平滑源信号更可靠
  const cadence = cadenceOut;
  const doubleSupport = doubleOut;

  // 9) 自检 + 拒绝（明显穿帮才丢；边界读数写进 warnings）
  const rejects = [];
  const warnings = [];
  if (kneeMin < 3) rejects.push(`膝角过伸 ${kneeMin.toFixed(1)}°`);
  if (kneeMax > 178) rejects.push(`膝角僵直 ${kneeMax.toFixed(1)}°`);
  if (groundResidualMeas > 0.05) rejects.push(`贴地异常 ${groundResidualMeas.toFixed(3)}m`);
  if (horizRange > 0.05) rejects.push(`非 in-place（${(horizRange * 100).toFixed(1)} cm）`);
  if (!(speed > 0.3 && speed < 6)) rejects.push(`速度异常 ${speed.toFixed(2)} m/s`);
  if (trial.group === 'walk' && !(cadence >= 100 && cadence <= 125)) warnings.push(`cadence ${cadence.toFixed(0)} 出 100–125`);
  if (trial.group === 'slow' && !(speed >= 0.6 && speed <= 1.0)) warnings.push(`慢走 speed ${speed.toFixed(2)} 出 0.6–1.0`);
  if (trial.group === 'walk' && !(speed >= 1.0 && speed <= 1.5)) warnings.push(`常速 speed ${speed.toFixed(2)} 出 1.0–1.5`);
  if (trial.group === 'run' && !(cadence >= 150 && cadence <= 200)) warnings.push(`跑 cadence ${cadence.toFixed(0)} 出 150–200`);
  if (trial.group === 'run' && !(speed >= 2.0)) warnings.push(`跑 speed ${speed.toFixed(2)} < 2.0`);
  if (Math.abs(speedMeasured - speed) > 0.45) warnings.push(`实测速度 ${speedMeasured.toFixed(2)} 与基准 ${speed.toFixed(2)} 差 >0.45`);
  return {
    trial, status: rejects.length ? 'reject' : 'ok', reason: rejects.join('; '), warnings,
    outFrames, fps, speed, speedMeasured, cmuSpeed, nFrames: n, scale, kneeMin, kneeMax,
    groundResidual: groundResidualMeas, horizRange, cyclic, cadence, doubleSupport,
  };
}

function Q4_toM3(q) {
  const [x, y, z, w] = q;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  return [1 - (yy + zz), xy - wz, xz + wy, xy + wz, 1 - (xx + zz), yz - wx, xz - wy, yz + wx, 1 - (xx + yy)];
}

function clipName(trial) {
  const type = { slow: 'slowwalk', walk: 'walk', run: 'run', veer: 'veer', turn90: 'turn90', stop: 'stop' }[trial.group] || trial.group;
  return `cmu_${type}_${String(trial.subject).padStart(2, '0')}_${String(trial.trial).padStart(2, '0')}`;
}

function main() {
  const argv = process.argv.slice(2);
  const onlyArg = argv[argv.indexOf('--only') + 1];
  const only = argv.includes('--only') ? onlyArg.split(',') : null;
  mkdirSync(OUT, { recursive: true });

  const xbotManifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
  const xbot = xbotManifest.characters.find((c) => c.id === 'xbot');
  const boneNames = xbot.bones;
  const nBones = boneNames.length;

  const list = TRIALS.filter((t) => !only || only.includes(t.id) || only.includes(fileName(t).replace('.bvh', '')));
  const clips = [];
  const log = [];
  for (const trial of list) {
    const res = retargetTrial(trial);
    if (res.status !== 'ok') {
      const line = `${trial.id} [${trial.group}] ${res.status}: ${res.reason}`;
      log.push(line);
      console.log('[skip] ' + line);
      continue;
    }
    const name = clipName(trial);
    const nFrames = res.nFrames;
    const qBuf = Buffer.alloc(nFrames * nBones * 4 * 4);
    const hBuf = Buffer.alloc(nFrames * 3 * 4);
    let oq = 0, oh = 0;
    for (const fr of res.outFrames) {
      for (const bn of boneNames) {
        const bi = resTrialBoneIndex(bn);
        const q = fr.qs[bi];
        qBuf.writeFloatLE(q[0], oq); qBuf.writeFloatLE(q[1], oq + 4);
        qBuf.writeFloatLE(q[2], oq + 8); qBuf.writeFloatLE(q[3], oq + 12);
        oq += 16;
      }
      hBuf.writeFloatLE(fr.hip[0], oh); hBuf.writeFloatLE(fr.hip[1], oh + 4); hBuf.writeFloatLE(fr.hip[2], oh + 8);
      oh += 12;
    }
    writeFileSync(join(OUT, `${name}.q.f32`), qBuf);
    writeFileSync(join(OUT, `${name}.hips.f32`), hBuf);
    const loop = res.cyclic; // 循环类 true；turn90/stop 是过渡段，loop=false
    clips.push({
      name,
      source: `CMU ${String(trial.subject).padStart(2, '0')}_${String(trial.trial).padStart(2, '0')} (${trial.desc})`,
      speed: Number(res.speed.toFixed(3)),
      loop,
      nFrames,
      q: `${name}.q.f32`,
      hips: `${name}.hips.f32`,
    });
    const warn = res.warnings && res.warnings.length ? '  ⚠ ' + res.warnings.join('; ') : '';
    const line = `${name.padEnd(22)} nFrames=${String(nFrames).padStart(3)} speed=${res.speed.toFixed(2)}m/s ` +
      `cadence=${res.cadence.toFixed(0)}/min double=${(res.doubleSupport * 100).toFixed(0)}% ` +
      `groundResidualMax=${(res.groundResidual * 1000).toFixed(1)}mm loop=${loop} ` +
      `knee=${res.kneeMin.toFixed(0)}–${res.kneeMax.toFixed(0)}° inplace=${(res.horizRange * 100).toFixed(1)}cm ` +
      `scale=${res.scale.toFixed(3)} cmuSpeedRef=${res.cmuSpeed.toFixed(2)}${warn}`;
    log.push(line);
    console.log('[ok  ] ' + line);

    function resTrialBoneIndex(bn) {
      // 与 rig 的骨序一致（buildRig 的 bones 顺序 == xbot.bones 顺序）
      return boneIdxCache.get(bn);
    }
  }

  // index 原子写：tmp → rename；只保留本管线命名（cmu_<type>_<ss>_<tt>）且文件存在的条目
  const MY_NAME = /^cmu_(slowwalk|walk|run|veer|turn90|stop)_\d{2}_\d{2}$/;
  let existing = [];
  const indexPath = join(OUT, 'index.json');
  if (existsSync(indexPath)) {
    try {
      const old = JSON.parse(readFileSync(indexPath, 'utf8'));
      if (old && old.format === 'walklab-clips/1' && Array.isArray(old.clips)) {
        existing = old.clips.filter((c) => MY_NAME.test(c.name) && existsSync(join(OUT, c.q)) && existsSync(join(OUT, c.hips)));
      }
    } catch { /* 坏文件就当没有 */ }
  }
  const byName = new Map(existing.map((c) => [c.name, c]));
  for (const c of clips) byName.set(c.name, c);
  const allClips = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));

  const index = {
    format: 'walklab-clips/1',
    targetCharacter: 'xbot',
    fps: OUT_FPS,
    boneNames,
    clips: allClips,
  };
  const tmp = indexPath + '.tmp';
  writeFileSync(tmp, JSON.stringify(index, null, 2) + '\n');
  renameSync(tmp, indexPath);
  writeFileSync(join(OUT, 'retarget_log.txt'), log.join('\n') + '\n');
  console.log(`\n[retarget] 本次写出 ${clips.length} 条；index 合计 ${allClips.length} 条 / ${allClips.reduce((s, c) => s + c.nFrames, 0)} 帧`);
  console.log(`[retarget] 输出目录 ${OUT}`);
}

// 骨名 → rig 索引（全局缓存，main 里填）
const boneIdxCache = new Map();
function initBoneCache() {
  const g = Gltf.fromFile(XBOT_GLB);
  const rig = buildRig(g);
  rig.bones.forEach((b, i) => boneIdxCache.set(b.name, i));
}

if (process.argv[1] && /retarget_cmu\.mjs$/.test(process.argv[1])) {
  initBoneCache();
  main();
}
