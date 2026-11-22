// lab 动作/骨架运行时（从 lab/motion-fusion 的 mathpose + clipjson + anim/layers 精简移植）
//
// 纯数学层：Pose / FK / clip 采样 / SpeedBlendspace / 惯性过渡 / GPU 骨矩阵打包。
// 不依赖 three；数据由 data/lab-xbot.js 提供（浏览器/测试显式 decodeLabData()）。
//
// 空间：模型空间 Y-up、米；xbot 前方 +Z（渲染层再旋转到世界 X 轴）。
// 蒙皮：p' = Σ w_j · (W_j · R_j⁻¹) p，R_j 是绑定姿势世界矩阵（xbot 的 rest rotation 全单位，
//       故 R_j⁻¹ = T(-restPos_j)）；渲染层把 (W_j·R_j⁻¹) 写进 bone texture。
import { decodeLabData } from './data/lab-xbot.js';

export const JOINT_COUNT = 67;
export const CLIP_FPS = 30;

let _decoded = null;
/** 解码一次（base64 → typed arrays）。node 也能调用（不做任何 DOM 操作）。 */
export function loadLab() {
  if (!_decoded) _decoded = decodeLabData();
  return _decoded;
}

export function makePose(n = JOINT_COUNT) {
  const pose = {
    n,
    q: new Float32Array(n * 4),                 // 局部四元数 x,y,z,w
    hips: new Float32Array(3),                  // 根骨局部平移（米；渲染时 x/z 会被置 0 做 in-place）
  };
  pose.q.fill(0);
  for (let i = 0; i < n; i++) pose.q[i * 4 + 3] = 1;
  return pose;
}

/** 含运动学缓冲/矩阵的 per-NPC 动画状态（构造时一次分配，零逐帧分配）。 */
export function makeAnimState(rig, seed = 0.5) {
  const n = rig.jointCount;
  const clips = loadLab().clips;
  return {
    n,
    pose: makePose(n),
    poseB: makePose(n),           // blendspace 第二 clip 采样缓冲
    poseOut: makePose(n),         // 混合结果
    phases: new Float32Array(clips.length),
    weights: new Float32Array(clips.length),
    speedSmooth: 1.1,
    worldPos: new Float32Array(n * 3),
    worldQuat: new Float32Array(n * 4),
    skin: new Float32Array(n * 16),   // 列主序 mat4 = W_j · R_j⁻¹
    seed: seed % 1,
    distance: 0,
    initialized: false,
  };
}

// ---------------- quat/vec helpers（x,y,z,w）
function qNorm(q, o) {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  o[0] = q[0] / l; o[1] = q[1] / l; o[2] = q[2] / l; o[3] = q[3] / l;
}
function qMul(a, b, o) {
  const ax = a[0], ay = a[1], az = a[2], aw = a[3];
  const bx = b[0], by = b[1], bz = b[2], bw = b[3];
  o[0] = aw * bx + ax * bw + ay * bz - az * by;
  o[1] = aw * by - ax * bz + ay * bw + az * bx;
  o[2] = aw * bz + ax * by - ay * bx + az * bw;
  o[3] = aw * bw - ax * bx - ay * by - az * bz;
}
function qSlerp(a, b, t, o) {
  let ax = a[0], ay = a[1], az = a[2], aw = a[3];
  let bx = b[0], by = b[1], bz = b[2], bw = b[3];
  let dot = ax * bx + ay * by + az * bz + aw * bw;
  if (dot < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; dot = -dot; }
  if (dot > 0.9995) {
    o[0] = ax + (bx - ax) * t; o[1] = ay + (by - ay) * t;
    o[2] = az + (bz - az) * t; o[3] = aw + (bw - aw) * t;
    qNorm(o, o);
    return o;
  }
  const theta = Math.acos(Math.min(1, dot));
  const sin = Math.sin(theta);
  const wa = Math.sin((1 - t) * theta) / sin;
  const wb = Math.sin(t * theta) / sin;
  o[0] = ax * wa + bx * wb; o[1] = ay * wa + by * wb;
  o[2] = az * wa + bz * wb; o[3] = aw * wa + bw * wb;
  qNorm(o, o);
  return o;
}
function qRotate(q, v, o) {
  const x = v[0], y = v[1], z = v[2];
  const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  o[0] = x + qw * tx + (qy * tz - qz * ty);
  o[1] = y + qw * ty + (qz * tx - qx * tz);
  o[2] = z + qw * tz + (qx * ty - qy * tx);
  return o;
}

const _q1 = new Float32Array(4), _q2 = new Float32Array(4), _v1 = new Float32Array(3);

/** 采样 clip（time 秒；loop 时 wrap）；写入 pose。 */
export function sampleClip(clip, time, pose) {
  const n = pose.n;
  const dur = Math.max(1e-4, clip.duration);
  let u = time / dur;
  if (clip.loop) { u -= Math.floor(u); } else { u = u < 0 ? 0 : u > 1 ? 1 : u; }
  const frames = clip.frames;
  const fpos = u * (clip.loop ? frames : frames - 1);
  const f0 = Math.min(frames - 1, Math.floor(fpos));
  const f1 = clip.loop ? (f0 + 1) % frames : Math.min(frames - 1, f0 + 1);
  const fr = fpos - Math.floor(fpos);
  const q = clip.q, h = clip.hips;
  const QS = 1 / 32767, HS = 1 / 10000;
  for (let i = 0; i < n; i++) {
    const o0 = (f0 * n + i) * 4, o1 = (f1 * n + i) * 4;
    _q1[0] = q[o0] * QS; _q1[1] = q[o0 + 1] * QS; _q1[2] = q[o0 + 2] * QS; _q1[3] = q[o0 + 3] * QS;
    _q2[0] = q[o1] * QS; _q2[1] = q[o1 + 1] * QS; _q2[2] = q[o1 + 2] * QS; _q2[3] = q[o1 + 3] * QS;
    qSlerp(_q1, _q2, fr, _q1);
    pose.q[i * 4] = _q1[0]; pose.q[i * 4 + 1] = _q1[1]; pose.q[i * 4 + 2] = _q1[2]; pose.q[i * 4 + 3] = _q1[3];
  }
  const h0 = f0 * 3, h1 = f1 * 3;
  pose.hips[0] = (h[h0] + (h[h1] - h[h0]) * fr) * HS;
  pose.hips[1] = (h[h0 + 1] + (h[h1 + 1] - h[h0 + 1]) * fr) * HS;
  pose.hips[2] = (h[h0 + 2] + (h[h1 + 2] - h[h0 + 2]) * fr) * HS;
  return pose;
}

/** 两个 Pose 混合（四元数 slerp + hips lerp）写入 out。 */
export function blendPose(a, b, t, out) {
  const n = out.n;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    _q1[0] = a.q[o]; _q1[1] = a.q[o + 1]; _q1[2] = a.q[o + 2]; _q1[3] = a.q[o + 3];
    _q2[0] = b.q[o]; _q2[1] = b.q[o + 1]; _q2[2] = b.q[o + 2]; _q2[3] = b.q[o + 3];
    qSlerp(_q1, _q2, t, _q1);
    out.q[o] = _q1[0]; out.q[o + 1] = _q1[1]; out.q[o + 2] = _q1[2]; out.q[o + 3] = _q1[3];
  }
  out.hips[0] = a.hips[0] + (b.hips[0] - a.hips[0]) * t;
  out.hips[1] = a.hips[1] + (b.hips[1] - a.hips[1]) * t;
  out.hips[2] = a.hips[2] + (b.hips[2] - a.hips[2]) * t;
  return out;
}

/**
 * FK：Pose → 世界位置/四元数（写入 state.worldPos/worldQuat），再算蒙皮矩阵 W_j·T(-restPos_j)。
 * in-place：hips 的水平位移被归零（由 NPC 自身世界位置推进），保留竖直起伏。
 */
export function fkInto(rig, state, pose = state.poseOut) {
  const n = rig.jointCount;
  const parent = rig.parent, order = rig.order, restPos = rig.restPos;
  const wp = state.worldPos, wq = state.worldQuat;
  for (let k = 0; k < order.length; k++) {
    const i = order[k];
    const pi = parent[i];
    const qi = i * 4, o = i * 4;
    if (pi < 0) {
      wp[i * 3] = 0;                       // in-place：根骨水平归零
      wp[i * 3 + 1] = pose.hips[1];
      wp[i * 3 + 2] = 0;
      qNorm(pose.q.subarray(o, o + 4), wq.subarray(qi, qi + 4));
    } else {
      // 局部平移 = restPos[i]-restPos[parent]（rest rotation 全单位）
      _v1[0] = restPos[i * 3] - restPos[pi * 3];
      _v1[1] = restPos[i * 3 + 1] - restPos[pi * 3 + 1];
      _v1[2] = restPos[i * 3 + 2] - restPos[pi * 3 + 2];
      qRotate(wq.subarray(pi * 4, pi * 4 + 4), _v1, _v1);
      wp[i * 3] = wp[pi * 3] + _v1[0];
      wp[i * 3 + 1] = wp[pi * 3 + 1] + _v1[1];
      wp[i * 3 + 2] = wp[pi * 3 + 2] + _v1[2];
      qMul(wq.subarray(pi * 4, pi * 4 + 4), pose.q.subarray(o, o + 4), wq.subarray(qi, qi + 4));
      qNorm(wq.subarray(qi, qi + 4), wq.subarray(qi, qi + 4));
    }
  }
  // skin matrix = W_j · T(-restPos_j)；列主序 mat4
  const skin = state.skin;
  for (let i = 0; i < n; i++) {
    const qi = i * 4, o = i * 16;
    const qx = wq[qi], qy = wq[qi + 1], qz = wq[qi + 2], qw = wq[qi + 3];
    const x2 = qx + qx, y2 = qy + qy, z2 = qz + qz;
    const xx = qx * x2, xy = qx * y2, xz = qx * z2;
    const yy = qy * y2, yz = qy * z2, zz = qz * z2;
    const wx = qw * x2, wy = qw * y2, wz = qw * z2;
    // 旋转矩阵（列主序）
    const r00 = 1 - (yy + zz), r01 = xy + wz, r02 = xz - wy;
    const r10 = xy - wz, r11 = 1 - (xx + zz), r12 = yz + wx;
    const r20 = xz + wy, r21 = yz - wx, r22 = 1 - (xx + yy);
    // M = W · T(-restPos)：平移 = worldPos - R·restPos（R 为单位旋转时必须先转再减，
    // 否则 T-pose 绑定下手臂/腿这类远离原点的骨段会被整体甩出去）
    const rpx = r00 * restPos[i * 3] + r01 * restPos[i * 3 + 1] + r02 * restPos[i * 3 + 2];
    const rpy = r10 * restPos[i * 3] + r11 * restPos[i * 3 + 1] + r12 * restPos[i * 3 + 2];
    const rpz = r20 * restPos[i * 3] + r21 * restPos[i * 3 + 1] + r22 * restPos[i * 3 + 2];
    const px = wp[i * 3] - rpx;
    const py = wp[i * 3 + 1] - rpy;
    const pz = wp[i * 3 + 2] - rpz;
    // 列主序：[r00 r10 r20 0][r01 r11 r21 0][r02 r12 r22 0][tx ty tz 1]
    skin[o] = r00; skin[o + 1] = r10; skin[o + 2] = r20; skin[o + 3] = 0;
    skin[o + 4] = r01; skin[o + 5] = r11; skin[o + 6] = r21; skin[o + 7] = 0;
    skin[o + 8] = r02; skin[o + 9] = r12; skin[o + 10] = r22; skin[o + 11] = 0;
    skin[o + 12] = px; skin[o + 13] = py; skin[o + 14] = pz; skin[o + 15] = 1;
  }
  return state;
}

/**
 * SpeedBlendspace：按速度在相邻两条 walk clip 间混合；相位按"走过距离/每循环距离"积分，
 * 权重用惯性过渡（lab layers 的 Inertializer 精简版：指数 damp）平滑。
 * @returns state.poseOut（混合后的 Pose；in-place，hips 水平会被 FK 归零）
 */
export function stepBlendspace(rig, clips, state, dt, speed) {
  const n = clips.length;
  // 目标权重：速度落在哪两条 clip 之间（clips 已按 speed 升序）
  let a = 0, b = 0, wa = 1;
  if (speed <= clips[0].speed) { a = b = 0; }
  else if (speed >= clips[n - 1].speed) { a = b = n - 1; }
  else {
    let i = 0;
    while (i + 1 < n && clips[i + 1].speed <= speed) i++;
    a = i; b = i + 1;
    wa = 1 - (speed - clips[a].speed) / Math.max(1e-6, clips[b].speed - clips[a].speed);
  }
  const smooth = state.initialized ? Math.min(1, dt * 8) : 1;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const target = a === b ? (i === a ? 1 : 0) : (i === a ? wa : (i === b ? 1 - wa : 0));
    state.weights[i] += (target - state.weights[i]) * smooth;
    total += state.weights[i];
  }
  if (!(total > 1e-6)) { state.weights[a] = 1; total = 1; }
  // 距离积分 + 相位（每 clip 一个循环距离）
  state.distance += Math.max(0, speed) * dt;
  let bestA = -1, bestB = -1, bw = 0;
  for (let i = 0; i < n; i++) {
    const w = state.weights[i] / total;
    if (w < 1e-4) continue;
    if (bestA < 0) { bestA = i; bw = w; }
    else if (bestB < 0) { bestB = i; bw = w; }
  }
  if (bestA < 0) bestA = a;
  const clipA = clips[bestA];
  const cycleA = Math.max(1e-3, clipA.speed * clipA.duration);
  const timeA = (state.distance / cycleA + state.seed) * clipA.duration;
  sampleClip(clipA, timeA, state.pose);
  if (bestB >= 0) {
    const clipB = clips[bestB];
    const cycleB = Math.max(1e-3, clipB.speed * clipB.duration);
    const timeB = (state.distance / cycleB + state.seed) * clipB.duration;
    sampleClip(clipB, timeB, state.poseB);
    blendPose(state.pose, state.poseB, bw, state.poseOut);
  } else {
    blendPose(state.pose, state.pose, 0, state.poseOut);
  }
  state.initialized = true;
  return state.poseOut;
}

/** 便捷：速度 → 动画一帧（采样 + FK + 蒙皮矩阵），供 pedestrians 渲染层调用。 */
export function animateNPC(rig, clips, state, dt, speed) {
  stepBlendspace(rig, clips, state, dt, speed);
  fkInto(rig, state, state.poseOut);
  return state;
}
