// 动作库的"物理量"：接触相、自然速度、步幅、步频；以及按时间采样 Pose。
// B（状态机）与 C（Motion Matching）都从这里取数，保证两者只差"检索/混合策略"。
import * as THREE from 'three';
import { Pose, fk } from './mathpose.js';

const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

export function analyzeClip(info, clip, opts = {}) {
  const S = info.sem;
  const frames = clip.frames;
  const nF = frames.length;
  const footL = S.footL, footR = S.footR, toeL = S.toeL, toeR = S.toeR;
  const fwd = info.fwdZ || -1;
  const fps = clip.fps;
  const lowY = (fi, f) => {
    let y = f.worldPos[fi].y;
    if (fi === footL && toeL >= 0) y = Math.min(y, f.worldPos[toeL].y);
    if (fi === footR && toeR >= 0) y = Math.min(y, f.worldPos[toeR].y);
    return y;
  };
  // ① 脚相对髋的"沿前方"坐标（模型空间里，前方向 = fwd·Z）
  const relL = new Float32Array(nF), relR = new Float32Array(nF);
  const yL = new Float32Array(nF), yR = new Float32Array(nF);
  let minYL = Infinity, minYR = Infinity;
  for (let i = 0; i < nF; i++) {
    const f = frames[i];
    const h = f.worldPos[f.hipsIndex];
    relL[i] = (f.worldPos[footL].z - h.z) * fwd;
    relR[i] = (f.worldPos[footR].z - h.z) * fwd;
    yL[i] = lowY(footL, f); yR[i] = lowY(footR, f);
    minYL = Math.min(minYL, yL[i]); minYR = Math.min(minYR, yR[i]);
  }
  const minY = Math.min(minYL, minYR);
  // ② 沿前方的相对速度（m/s，3 帧滑动平均）
  const vel = (arr) => {
    const v = new Float32Array(nF);
    for (let i = 1; i < nF; i++) v[i] = (arr[i] - arr[i - 1]) * fps;
    const s = new Float32Array(nF);
    for (let i = 0; i < nF; i++) {
      let a = 0, n = 0;
      for (let k = -1; k <= 1; k++) { const j = i + k; if (j >= 0 && j < nF) { a += v[j]; n++; } }
      s[i] = a / Math.max(1, n);
    }
    return s;
  };
  const vL = vel(relL), vR = vel(relR);
  // ③ 触地判据：脚（踝/趾取低者）离各自最低点 < band 即触地。
  //    对 Xbot 这类趾能真正落地的骨架，高度判据最干净；CMU 那种"趾常驻 3–5 cm"
  //    的骨架要用速度判据（见 assets/dist/ref/gait_ref.json 的 method）。
  const vThr = opts.contactVel ?? -0.30;
  const band = opts.contactBand ?? 0.035;
  const useVel = opts.contactVel !== undefined;
  const contactL = new Uint8Array(nF), contactR = new Uint8Array(nF);
  let travel = 0, steps = 0, prevL = 0, prevR = 0;
  for (let i = 0; i < nF; i++) {
    const cL = useVel ? ((vL[i] < vThr) && yL[i] - minYL < 0.06) : (yL[i] - minYL < band);
    const cR = useVel ? ((vR[i] < vThr) && yR[i] - minYR < 0.06) : (yR[i] - minYR < band);
    contactL[i] = cL ? 1 : 0; contactR[i] = cR ? 1 : 0;
    if (cL && !prevL) steps++;
    if (cR && !prevR) steps++;
    prevL = cL; prevR = cR;
    if (i > 0) {
      // 支撑相：脚相对身体向后移动的距离 = 身体前进的距离
      if (cL && contactL[i - 1]) travel += Math.max(0, relL[i - 1] - relL[i]);
      if (cR && contactR[i - 1]) travel += Math.max(0, relR[i - 1] - relR[i]);
    }
  }
  // ② 形态学清理：先删掉 <3 帧的孤立"触地岛"（摆动中脚背擦地会造出假岛），
  //    再补掉 <3 帧的空隙。否则一次摆动会被数成两步，步频直接翻倍。
  const clean = (a) => {
    const n = a.length;
    for (let i = 0; i < n; i++) {
      if (!a[i]) continue;
      let j = i; while (j < n && a[j]) j++;
      if (j - i < 3) for (let k = i; k < j; k++) a[k] = 0;
      i = j;
    }
    for (let i = 1; i < n - 1; i++) {
      if (a[i]) continue;
      if (a[i - 1] && a[i + 1]) a[i] = 1;
      else if (a[i - 1] && !a[i + 1] && i + 2 < n && a[i + 2]) a[i] = 1;
    }
    return a;
  };
  clean(contactL); clean(contactR);
  steps = 0;
  const nb = nF - 1;
  for (let i = 0; i < nb; i++) {
    const prev = (i - 1 + nb) % nb;
    if (contactL[i] && !contactL[prev]) steps++;
    if (contactR[i] && !contactR[prev]) steps++;
  }
  const dt = 1 / fps;
  // 循环 clip 首尾相接，位移按 (nF-1) 帧算
  const duration = Math.max(dt, (nF - 1) * dt);
  const naturalSpeed = travel / duration;
  const cadence = (steps / duration) * 60;
  const duty = (contactL.reduce((a, b) => a + b, 0) + contactR.reduce((a, b) => a + b, 0)) / (2 * nF);
  return { contactL, contactR, minY, thr: minY + band, naturalSpeed, cadence, steps, travel, duration, duty, minYL, minYR };
}

/** 在 clip 的 t 秒处采样 Pose（帧间 slerp + 髋位置 lerp）。 */
export function sampleClip(clip, t, out) {
  const nF = clip.frames.length;
  const x = Math.max(0, Math.min(nF - 1.0001, t * clip.fps));
  const i0 = Math.floor(x), i1 = Math.min(nF - 1, i0 + 1);
  const u = x - i0;
  const a = clip.frames[i0], b = clip.frames[i1];
  out.blend(a, b, u);
  return { pose: out, i0, i1, u };
}

/** 循环播放时长（clip 首尾同帧，循环时长 = (nF-1)/fps）。 */
export function loopDuration(clip) { return Math.max(1 / clip.fps, (clip.frames.length - 1) / clip.fps); }

/** 给每个动作库帧算若干派生量（供特征用）。就地扩展 clip。 */
export function enrichClip(info, clip) {
  // ① 去掉首尾的"绑定姿势帧"（T-pose/rest）：CMU 导出的头几帧常常是绑定姿势，
  //    循环回绕到它就会"每周期闪一下 T-pose"（用户实测现象的直接原因）。
  //    只看大关节（腿/臂/前臂/脊柱）：这些在正常运动帧里必然有明显旋转，
  //    而绑定帧里几乎全是单位四元数。手指/脚趾等小关节在正常帧里也可能接近单位，不能算。
  const majorIdx = ['upLegL', 'upLegR', 'legL', 'legR', 'armL', 'armR', 'foreArmL', 'foreArmR', 'spine']
    .map((k) => info.sem[k]).filter((i) => i != null && i >= 0);
  const isBindish = (f) => {
    if (!majorIdx.length) return false;
    let moved = 0;
    for (const bi of majorIdx) if (Math.abs(f.q[bi * 4 + 3]) < 0.999) moved++;
    return moved <= 1;
  };
  while (clip.frames.length > 3 && isBindish(clip.frames[0])) clip.frames.shift();
  while (clip.frames.length > 3 && isBindish(clip.frames[clip.frames.length - 1])) clip.frames.pop();

  // ② 裁成"恰好一个步态周期"，而且**按姿势自相似去找周期长度**，不是按触地沿裁。
  //    只按触地裁的片段首尾手臂可能差 100°+，循环时每周期跳一下（实测 run 片段 122.8°），
  //    就是用户看到的"每周期 T-pose 一闪"。这里用关键骨的四元数距离找最像第 0 帧的那一帧。
  const pre = analyzeClip(info, clip);
  const nF0 = clip.frames.length;
  const loopN0 = Math.max(1, nF0 - 1);
  const estFrames = Math.max(10, Math.round((pre.cadence > 20 ? 120 / pre.cadence : 1.1) * clip.fps));
  const nameCheck = ['armL', 'armR', 'foreArmL', 'foreArmR', 'upLegL', 'upLegR', 'spine', 'hips'];
  const boneIdx = nameCheck.map((k) => info.sem[k]).filter((i) => i != null && i >= 0);
  const poseDiff = (i, j) => {
    const a = clip.frames[i], b = clip.frames[j];
    let s = 0;
    for (const bi of boneIdx) {
      const o = bi * 4;
      const d = Math.abs(a.q[o] * b.q[o] + a.q[o + 1] * b.q[o + 1] + a.q[o + 2] * b.q[o + 2] + a.q[o + 3] * b.q[o + 3]);
      s += 2 * Math.acos(Math.min(1, d)) * 180 / Math.PI;
    }
    return s;
  };
  const lo = Math.max(12, Math.round(estFrames * 0.75));
  const hi = Math.min(nF0 - 2, Math.round(estFrames * 1.35));
  let bestJ = -1, bestD = Infinity;
  for (let j = lo; j <= hi; j++) {
    const d = poseDiff(0, j);
    if (d < bestD) { bestD = d; bestJ = j; }
  }
  if (bestJ > 12 && bestJ < nF0 - 2 && bestD < 24 * boneIdx.length) {
    clip.frames = clip.frames.slice(0, bestJ + 1);
    clip.trimmedCycleFromPose = +bestD.toFixed(1);
  } else if (pre.contactL) {
    // 退路：按触地沿裁
    const onsets = [];
    for (let i = 0; i < loopN0; i++) {
      const p = (i - 1 + loopN0) % loopN0;
      if (pre.contactL[i] && !pre.contactL[p]) onsets.push(i);
    }
    if (onsets.length >= 2) {
      const a = onsets[0], b = onsets[1];
      if (b - a + 1 >= 12 && b - a + 1 < nF0 - 2) clip.frames = clip.frames.slice(a, b + 1);
    }
  }
  const d = analyzeClip(info, clip);
  clip.contactL = d.contactL; clip.contactR = d.contactR;
  clip.naturalSpeed = d.naturalSpeed;
  clip.cadence = d.cadence;
  clip.minY = d.minY;
  clip.loopDur = loopDuration(clip);
  clip.phase = buildPhase(clip);      // 步态相位 0..1（0 = 左脚触地瞬间）
  clip.phaseTable = buildPhaseTable(clip.phase);   // 240 格相位→帧号查表（运行期 O(1)）
  clip.phaseTime = buildPhaseTime(clip.phase, clip.fps);   // 240 格相位→**连续时间**（平滑采样用）
  // 每帧脚位置（相对髋）与速度（米/帧），统一算一次
  const nF = clip.frames.length;
  const S = info.sem;
  clip.footRel = new Float32Array(nF * 4);   // [Lx,Lz,Rx,Rz]
  clip.footVel = new Float32Array(nF * 4);
  for (let i = 0; i < nF; i++) {
    const f = clip.frames[i];
    const h = f.worldPos[f.hipsIndex];
    const fl = f.worldPos[S.footL], fr = f.worldPos[S.footR];
    clip.footRel[i * 4] = fl.x - h.x; clip.footRel[i * 4 + 1] = fl.z - h.z;
    clip.footRel[i * 4 + 2] = fr.x - h.x; clip.footRel[i * 4 + 3] = fr.z - h.z;
  }
  for (let i = 0; i < nF; i++) {
    const j = Math.min(nF - 1, i + 1);
    clip.footVel[i * 4] = clip.footRel[j * 4] - clip.footRel[i * 4];
    clip.footVel[i * 4 + 1] = clip.footRel[j * 4 + 1] - clip.footRel[i * 4 + 1];
    clip.footVel[i * 4 + 2] = clip.footRel[j * 4 + 2] - clip.footRel[i * 4 + 2];
    clip.footVel[i * 4 + 3] = clip.footRel[j * 4 + 3] - clip.footRel[i * 4 + 3];
  }
  return clip;
}

export function lerp(a, b, t) { return a + (b - a) * t; }
export function smoothstep(t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }
export function approach(cur, target, maxDelta) {
  if (cur < target) return Math.min(target, cur + maxDelta);
  return Math.max(target, cur - maxDelta);
}

/** 触地判定（2 帧迟滞 + 分离带）。直接比阈值会让脚在阈值附近抖动，接触相被切成碎片
 *  —— 表现是步频翻倍、脚滑指标虚高。B/C 共用。 */
export class ContactTracker {
  constructor() { this.reset(); }
  reset() {
    this.hold = { L: 0, R: 0 };
    this.state = { L: true, R: true };
  }
  update(side, y, thr, releaseBand = 0.012) {
    if (y < thr) {
      this.hold[side] = Math.min(4, this.hold[side] + 1);
      if (this.hold[side] >= 2) this.state[side] = true;
    } else if (y > thr + releaseBand) {
      this.hold[side] = 0;
      this.state[side] = false;
    }
    return this.state[side];
  }
}


/** 步态相位标签：0 = 左脚触地瞬间，0→duty 支撑相，duty→1 摆动相；每周期重置。
 *  为什么需要：跨 clip 换段时，如果只按"姿势像"挑帧，会挑到相位差半个周期的帧 ——
 *  换一次段跳半个周期，步频就被推高（实测 190–215 步/分）。有了相位标签才能对齐。 */
export function buildPhase(clip) {
  const nF = clip.frames.length;
  const loopN = Math.max(1, nF - 1);
  const out = new Float32Array(nF);
  const c = clip.contactL;
  // 找左脚触地上升沿作为周期起点
  const onsets = [];
  for (let i = 0; i < loopN; i++) {
    const prev = (i - 1 + loopN) % loopN;
    if (c[i] && !c[prev]) onsets.push(i);
  }
  if (!onsets.length) return out;                 // 非步态 clip（idle/turn）：全 0
  const start = onsets[0];
  const period = onsets.length >= 2 ? (onsets[1] - start + loopN) % loopN : loopN;
  const dutyFrames = Math.max(1, Math.round(period * 0.6));
  for (let k = 0; k < loopN; k++) {
    const i = (start + k) % loopN;
    const p = k < dutyFrames ? (k / dutyFrames) * 0.6 : 0.6 + ((k - dutyFrames) / Math.max(1, period - dutyFrames)) * 0.4;
    out[i] = Math.min(0.999, p);
  }
  out[nF - 1] = out[0];
  return out;
}

/** 相位→帧号查表：240 格足够细（一个周期 ~30 帧），运行期 O(1)，也避免 NaN 相位导致取到第 0 帧
 *  （第 0 帧常常是接近 T-pose 的起始帧，这就是"每个周期闪一下 T-pose"的来源）。 */
export function buildPhaseTable(phase) {
  const PT = 240;
  const n = phase.length;
  if (!n) return null;
  const loopN = Math.max(1, n - 1);
  const table = new Int16Array(PT);
  for (let k = 0; k < PT; k++) {
    const target = k / PT;
    let best = 0, bd = Infinity;
    for (let i = 0; i < loopN; i++) {
      let d = Math.abs(phase[i] - target);
      if (d > 0.5) d = 1 - d;
      if (d < bd) { bd = d; best = i; }
    }
    table[k] = best;
  }
  return table;
}

/** 相位 → **连续时间**（秒）。之前用"相位查表取帧号"再按单帧采样 → 30 fps 台阶，
 *  就是用户说的"一顿一顿、人偶感"。这里把相位插成时间，sampleClip 内部再 slerp，动作才连续。 */
export function buildPhaseTime(phase, fps) {
  const PT = 240;
  const n = phase.length;
  if (!n) return null;
  const loopN = Math.max(1, n - 1);
  const out = new Float32Array(PT);
  for (let k = 0; k < PT; k++) {
    const target = k / PT;
    let best = 0, bd = Infinity;
    for (let i = 0; i < loopN; i++) {
      let d = Math.abs(phase[i] - target);
      if (d > 0.5) d = 1 - d;
      if (d < bd) { bd = d; best = i; }
    }
    // 在 best 附近线性插值出精确时间
    const i0 = best, i1 = Math.min(loopN - 1, i0 + 1);
    const p0 = phase[i0], p1 = phase[i1];
    let u = 0.5;
    if (i1 !== i0 && Math.abs(p1 - p0) > 1e-6) u = Math.max(0, Math.min(1, (target - p0) / (p1 - p0)));
    out[k] = (i0 + u) / fps;
  }
  return out;
}

export function timeAtPhase(clip, p) {
  const ph = ((p % 1) + 1) % 1;
  if (!Number.isFinite(ph)) return 0;
  if (clip.phaseTime) {
    const key = Math.round(ph * 240) % 240;
    return clip.phaseTime[key];
  }
  return ph * loopDuration(clip);
}
