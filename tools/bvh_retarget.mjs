// CMU BVH → Xbot 骨架 重定向，导出 lab 的 clip 包（二进制）。
//   node tools/bvh_retarget.mjs [--src assets/raw2/cmu] [--out assets/dist2/clips-cmu] [--fps 30]
//
// 目标：**由构造保证不滑脚**。分两步：
//  ① 旋转重定向：ΔW = W_cmu_anim · W_cmu_rest⁻¹；W_tgt = R_global · ΔW · R_global⁻¹ · W_tgt_rest
//     （CMU 的 BVH 静止姿势 = 全零旋转 ⇒ W_cmu_rest = I；R_global 由行走方向估计，转到模型前方 +Z）
//  ② 根位移**重建**而不是照抄：用重定向后姿势里"支撑脚相对髋的水平位移"反推根位移，
//     再令每帧最低脚 y = 0。这样步幅/步频/速度三者天然自洽，脚不会滑。
//     （照抄 CMU 的根位移会因骨长比例不同而系统性滑步——2026-11-20 实测踩过。）
//
// 采样：CMU 120 Hz → 30 Hz（隔 4 帧取 1），跳过开头 0.35 s 的 T-pose 过渡。
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';

const ROOT = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const SRC = path.resolve(ROOT, opt('src', 'assets/raw2/cmu'));
const OUT = path.resolve(ROOT, opt('out', 'assets/dist2/clips-cmu'));
const OUT_FPS = +opt('fps', 30);
const MANIFEST = path.resolve(ROOT, opt('manifest', 'assets/dist/MANIFEST.json'));

// ── 骨映射：CMU(cgspeed 命名) → Mixamo 归一化名 ─────────────────────────
const MAP = {
  hip: 'hips', abdomen: 'spine', chest: 'spine1', neck: 'neck', neck1: 'head',
  rshoulder: 'rightarm', relbow: 'rightforearm', rhand: 'righthand',
  lshoulder: 'leftarm', lelbow: 'leftforearm', lhand: 'lefthand',
  rhip: 'rightupleg', rknee: 'rightleg', rfoot: 'rightfoot', 'toe1-1.r': 'righttoebase',
  lhip: 'leftupleg', lknee: 'leftleg', lfoot: 'leftfoot', 'toe1-1.l': 'lefttoebase',
};
const norm = (n) => String(n).toLowerCase().replace(/^mixamorig[:_]?/, '').replace(/[:_\s]/g, '');

function parseBVH(text) {
  const lines = text.split(/\r?\n/);
  const joints = [];
  const stack = [];
  let cur = null, i = 0;
  for (; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (line === 'MOTION') break;
    const mRoot = /^ROOT\s+(\S+)/.exec(line);
    const mJoint = /^JOINT\s+(\S+)/.exec(line);
    if (mRoot || mJoint) {
      cur = { name: (mRoot || mJoint)[1], parent: stack.length ? stack[stack.length - 1] : -1, offset: [0, 0, 0], channels: [] };
      joints.push(cur);
      stack.push(joints.length - 1);
      continue;
    }
    if (line === '{') continue;
    if (line === '}') { stack.pop(); continue; }
    if (line.startsWith('OFFSET')) { cur.offset = line.split(/\s+/).slice(1).map(Number); continue; }
    if (line.startsWith('CHANNELS')) { cur.channels = line.split(/\s+/).slice(2); continue; }
    if (line === 'End Site') { i++; continue; }
  }
  const frames = [];
  let frameTime = 1 / 120, declared = -1;
  for (; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (line.startsWith('Frames:')) { declared = +line.split(':')[1].trim(); continue; }
    if (line.startsWith('Frame Time:')) { frameTime = +line.split(':')[1].trim(); continue; }
    const toks = line.split(/\s+/).map(Number);
    if (toks.length > 3) frames.push(toks);
  }
  return { joints, frames, frameTime, declared };
}

function frameToWorld(bvh, vals) {
  const { joints } = bvh;
  const n = joints.length;
  const localQ = new Array(n), localP = new Array(n), worldQ = new Array(n), worldP = new Array(n);
  let k = 0;
  for (let j = 0; j < n; j++) {
    const J = joints[j];
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    let hasPos = false;
    for (const ch of J.channels) {
      const v = vals[k++];
      const c = ch[0];
      if (/pos/i.test(ch)) {
        hasPos = true;
        if (c === 'X') p.x = v; else if (c === 'Y') p.y = v; else p.z = v;
      } else {
        const axis = c === 'X' ? new THREE.Vector3(1, 0, 0) : c === 'Y' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
        q.multiply(new THREE.Quaternion().setFromAxisAngle(axis, v * Math.PI / 180));
      }
    }
    localQ[j] = q;
    localP[j] = hasPos ? p.clone() : new THREE.Vector3(...J.offset);
  }
  for (let j = 0; j < n; j++) {
    const pj = joints[j].parent;
    if (pj < 0) { worldQ[j] = localQ[j].clone(); worldP[j] = localP[j].clone(); }
    else {
      worldQ[j] = worldQ[pj].clone().multiply(localQ[j]);
      worldP[j] = localP[j].clone().applyQuaternion(worldQ[pj]).add(worldP[pj]);
    }
  }
  return { worldQ, worldP, localQ };
}

// ── 目标角色（Xbot）静止姿势 ────────────────────────────────────────────
const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
const ch = manifest.characters[0];
const targetBones = ch.bones;
const targetIdx = new Map();
targetBones.forEach((b, i) => targetIdx.set(norm(b), i));
const rest = ch.restPose;
const restLocalQ = targetBones.map((b) => new THREE.Quaternion().fromArray(rest[b].q));
const restLocalP = targetBones.map((b) => new THREE.Vector3().fromArray(rest[b].p));
const PARENT_NAME = {
  hips: null, spine: 'hips', spine1: 'spine', spine2: 'spine1', neck: 'spine2', head: 'neck',
  leftshoulder: 'spine2', leftarm: 'leftshoulder', leftforearm: 'leftarm', lefthand: 'leftforearm',
  rightshoulder: 'spine2', rightarm: 'rightshoulder', rightforearm: 'rightarm', righthand: 'rightforearm',
  leftupleg: 'hips', leftleg: 'leftupleg', leftfoot: 'leftleg', lefttoebase: 'leftfoot',
  rightupleg: 'hips', rightleg: 'rightupleg', rightfoot: 'rightleg', righttoebase: 'rightfoot',
};
const targetParent = targetBones.map((b) => {
  const pn = PARENT_NAME[norm(b)];
  return pn === undefined ? -2 : (pn === null ? -1 : (targetIdx.get(pn) ?? -2));
});
const restWorldQ = new Array(targetBones.length);
for (let i = 0; i < targetBones.length; i++) {
  const p = targetParent[i];
  restWorldQ[i] = p >= 0 ? restWorldQ[p].clone().multiply(restLocalQ[i]) : restLocalQ[i].clone();
}
const HIP = targetIdx.get('hips');
const FOOT_JOINTS = ['lefttoebase', 'righttoebase', 'leftfoot', 'rightfoot'].map((n) => targetIdx.get(n)).filter((i) => i >= 0);
const FEET = ['leftfoot', 'rightfoot'].map((n) => targetIdx.get(n)).filter((i) => i >= 0);

function fkTarget(q, hipsP, n) {
  const wq = new Array(n), pos = new Array(n);
  for (let j = 0; j < n; j++) {
    const p = targetParent[j];
    const o = j * 4;
    const lq = new THREE.Quaternion(q[o], q[o + 1], q[o + 2], q[o + 3]);
    wq[j] = p >= 0 ? wq[p].clone().multiply(lq) : lq.clone();
  }
  for (let j = 0; j < n; j++) {
    const p = targetParent[j];
    const lp = j === HIP ? hipsP : restLocalP[j];
    pos[j] = p >= 0 ? lp.clone().applyQuaternion(wq[p]).add(pos[p]) : lp.clone();
  }
  return { wq, pos };
}

const files = fs.readdirSync(SRC).filter((f) => f.toLowerCase().endsWith('.bvh')).sort();
fs.mkdirSync(OUT, { recursive: true });
const index = { format: 'walklab-clips/1', targetCharacter: ch.id, fps: OUT_FPS, boneNames: targetBones, clips: [] };
const report = [];
const nT = targetBones.length;
const hipsZero = new THREE.Vector3(0, 0, 0);

for (const file of files) {
  const tag = path.basename(file, '.bvh');
  const bvh = parseBVH(fs.readFileSync(path.join(SRC, file), 'utf8'));
  const nF = bvh.frames.length;
  const srcFps = Math.round(1 / bvh.frameTime);
  const step = Math.max(1, Math.round(srcFps / OUT_FPS));
  const t0 = Math.min(nF - 1, Math.round(0.35 * srcFps));
  const cmuToTgt = bvh.joints.map((J) => {
    const nm = MAP[String(J.name).toLowerCase()];
    return nm ? (targetIdx.get(nm) ?? -1) : -1;
  });
  const hipsCmu = bvh.joints.findIndex((J) => J.name === 'hip');
  const sampleIdx = [];
  for (let f = t0; f < nF; f += step) sampleIdx.push(f);
  const W = sampleIdx.map((f) => frameToWorld(bvh, bvh.frames[f]));

  // ① 行走方向 → R_global（把 CMU 世界里的前进方向转到模型 +Z）
  let dir = new THREE.Vector3();
  for (let i = 1; i < W.length; i++) {
    const d = W[i].worldP[hipsCmu].clone().sub(W[i - 1].worldP[hipsCmu]);
    d.y = 0;
    if (d.lengthSq() > 1e-8) dir.add(d);
  }
  if (dir.lengthSq() < 1e-6) {
    for (const f of [0, Math.floor(W.length / 2)]) {
      for (const j of bvh.joints.map((J, i) => (/foot|toe/i.test(J.name) ? i : -1)).filter((i) => i >= 0)) {
        const d = W[f].worldP[j].clone().sub(W[f].worldP[hipsCmu]); d.y = 0; dir.add(d);
      }
    }
  }
  dir.normalize();
  const yawFix = Math.atan2(dir.x, dir.z);
  const Rg = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -yawFix);
  const RgInv = Rg.clone().invert();

  // ② 旋转重定向（根位移先归零）
  const nSam = W.length;
  const qOut = new Float32Array(nSam * nT * 4);
  const relFeet = [];
  const minFootY = [];
  const footAbsY = [];
  for (let f = 0; f < nSam; f++) {
    const worldT = new Array(nT);
    for (let j = 0; j < nT; j++) {
      const ci = cmuToTgt.indexOf(j);
      if (ci >= 0) {
        const dW = Rg.clone().multiply(W[f].worldQ[ci]).multiply(RgInv);
        worldT[j] = dW.multiply(restWorldQ[j].clone());
      } else {
        const p = targetParent[j];
        worldT[j] = p >= 0 && worldT[p] ? worldT[p].clone().multiply(restLocalQ[j]) : restWorldQ[j].clone();
      }
    }
    for (let j = 0; j < nT; j++) {
      const p = targetParent[j];
      const local = p >= 0 && worldT[p] ? worldT[p].clone().invert().multiply(worldT[j]) : worldT[j].clone();
      const o = (f * nT + j) * 4;
      qOut[o] = local.x; qOut[o + 1] = local.y; qOut[o + 2] = local.z; qOut[o + 3] = local.w;
    }
    const fr = fkTarget(qOut.subarray(f * nT * 4, (f + 1) * nT * 4), hipsZero, nT);
    relFeet.push(FEET.map((fi) => [fr.pos[fi].x, fr.pos[fi].z]));
    footAbsY.push(FEET.map((fi) => fr.pos[fi].y));
    minFootY.push(Math.min(...FOOT_JOINTS.map((fi) => fr.pos[fi].y)));
  }

  // ③ 根位移重建：支撑脚（更低的那只）相对髋的位移取反
  const hipsOut = new Float32Array(nSam * 3);
  let rx = 0, rz = 0;
  hipsOut[0] = 0; hipsOut[1] = -minFootY[0]; hipsOut[2] = 0;
  for (let f = 1; f < nSam; f++) {
    const k = footAbsY[f][0] <= footAbsY[f][1] ? 0 : 1;
    const dx = relFeet[f][k][0] - relFeet[f - 1][k][0];
    const dz = relFeet[f][k][1] - relFeet[f - 1][k][1];
    rx -= dx; rz -= dz;
    hipsOut[f * 3] = rx;
    hipsOut[f * 3 + 1] = -minFootY[f];
    hipsOut[f * 3 + 2] = rz;
  }

  const name = `cmu_${tag}`;
  fs.writeFileSync(path.join(OUT, `${name}.q.f32`), Buffer.from(qOut.buffer));
  fs.writeFileSync(path.join(OUT, `${name}.hips.f32`), Buffer.from(hipsOut.buffer));
  const dur = (nSam - 1) / OUT_FPS;
  const dist = Math.hypot(hipsOut[(nSam - 1) * 3], hipsOut[(nSam - 1) * 3 + 2]);
  index.clips.push({ name, source: `CMU ${tag}`, speed: +(dist / dur).toFixed(2), loop: true, nFrames: nSam, q: `${name}.q.f32`, hips: `${name}.hips.f32` });
  report.push({ name, frames: nSam, durS: +dur.toFixed(2), speed: +(dist / dur).toFixed(2), yawFixDeg: +(yawFix * 180 / Math.PI).toFixed(0) });
  console.log(`${name}: ${nSam} 帧 / ${dur.toFixed(1)}s, 重建速度 ${(dist / dur).toFixed(2)} m/s, yawFix ${(yawFix * 180 / Math.PI).toFixed(0)}°`);
}
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index, null, 1));
console.log(`\n${index.clips.length} 条 clip → ${path.relative(ROOT, OUT)}`);
fs.writeFileSync(path.join(ROOT, 'out/bvh-retarget-report.json'), JSON.stringify({ generated: new Date().toISOString(), src: SRC, out: OUT, report }, null, 2));
