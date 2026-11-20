// 指标：从 trace（逐帧世界关键点 + 自报接触）算出可比的步态数字。
// 全部只用 trace，不碰候选内部——这样 A/B/C 是同一把尺子量的。
//
// 参考区间（人正常行走，见 docs/30-METRICS.md 的出处）：
//   cadence 100–120 步/分 · 双支撑 ~20–25% · 步幅/身高 ~0.7–0.8
//   摆动相最小离地 0.01–0.03 m · 骨盆竖直起伏峰峰 0.04–0.06 m
//   髋-肩反向扭转 6–12° · 上臂前后摆 25–40° · 触地膝屈 5–10°
//   摆动相最大膝屈 55–70° · 离地踝跖屈 15–25°
import { Pose } from './mathpose.js';

const DT = 1 / 60;

function seg(a, b) { return { x: b[0] - a[0], y: b[1] - a[1], z: b[2] - a[2] }; }
function len(v) { return Math.hypot(v.x, v.y, v.z); }
function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
function angleBetween(a, b) {
  const la = len(a), lb = len(b);
  if (la < 1e-9 || lb < 1e-9) return 0;
  return Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (la * lb)))) * 180 / Math.PI;
}
function yawOf(rootYaw) { return rootYaw || 0; }
/** 世界向量 → 角色朝向局部（前进 = -Z, 右 = +X）。 */
function toLocal(v, yaw) {
  const c = Math.cos(-yaw), s = Math.sin(-yaw);
  return { x: v.x * c + v.z * s, y: v.y, z: -v.x * s + v.z * c };
}
function p2a(p) { return [p[0], p[1], p[2]]; }

/** 由 trace 的运动学独立判定触地相（三方共用同一把尺子）。
 *  判据：脚相对髋、沿角色前方向的速度为负（支撑期脚向后滑）+ 该脚接近自己的最低点。 */
export function detectContacts(F, opt = {}) {
  const n = F.length;
  const dtD = n > 1 ? ((F[n - 1].t - F[0].t) / (n - 1)) || (1 / 60) : 1 / 60;
  const L = new Uint8Array(n), R = new Uint8Array(n);
  const vThr = opt.vThr ?? -0.25;
  const band = opt.band ?? 0.08;
  const fwdOf = (f) => {
    const y = f.rootYaw || 0;
    return [-Math.sin(y), 0, -Math.cos(y)];
  };
  const rel = (f, s) => {
    const hip = f.joints ? f.joints.hips : f.hips;
    const ft = f.joints ? (s === 'L' ? f.joints.footL : f.joints.footR) : (s === 'L' ? f.footL : f.footR);
    return [ft[0] - hip[0], ft[1] - hip[1], ft[2] - hip[2]];
  };
  // 触地高度取踝与趾的较低者：脚锁把踝钉在 ~9 cm 时，真正贴地的是趾（2026-11-20 踩过）
  const yOf = (f, s) => {
    const j = f.joints || f;
    const foot = s === 'L' ? j.footL : j.footR;
    const toe = s === 'L' ? j.toeL : j.toeR;
    return foot[1];   // 只用踝：趾的摆幅由脚掌俯仰决定，混进来会让接触相抖动
  };
  let minYL = Infinity, minYR = Infinity;
  for (let i = 0; i < n; i++) { minYL = Math.min(minYL, yOf(F[i], 'L')); minYR = Math.min(minYR, yOf(F[i], 'R')); }
  // 沿前方速度（3 帧平滑）
  const vL = new Float32Array(n), vR = new Float32Array(n);
  for (let i = 1; i < n; i++) {
    const fw = fwdOf(F[i]);
    const a = rel(F[i - 1], 'L'), b = rel(F[i], 'L');
    const c = rel(F[i - 1], 'R'), d = rel(F[i], 'R');
    vL[i] = ((b[0] - a[0]) * fw[0] + (b[2] - a[2]) * fw[2]) / dtD;
    vR[i] = ((d[0] - c[0]) * fw[0] + (d[2] - c[2]) * fw[2]) / dtD;
  }
  for (let i = 0; i < n; i++) {
    let sL = 0, sR = 0, m = 0;
    for (let k = -1; k <= 1; k++) { const j = i + k; if (j >= 0 && j < n) { sL += vL[j]; sR += vR[j]; m++; } }
    sL /= m; sR /= m;
    // 统一口径：速度判据（支撑期脚相对髋向后滑）+ 接近各自最低点。
    // 对"脚锁"类候选，脚相对髋仍以身体速度后退，这是正确的支撑相；但也可能把混合段的
    // 摆动帧误标成触地 → 另给 `slideSelfContact`（按候选自报接触相算滑移）做交叉校验。
    L[i] = (sL < vThr && yOf(F[i], 'L') - minYL < band) ? 1 : 0;
    R[i] = (sR < vThr && yOf(F[i], 'R') - minYR < band) ? 1 : 0;
  }
  // 形态学清理：删 <3 帧孤立触地岛 → 补 <3 帧空隙（避免一次摆动被数成两步）
  const clean = (a) => {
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
  clean(L); clean(R);
  return { L, R };
}

export function computeMetrics(trace, ctx = {}) {
  // trace 帧是 CONTRACT §4 的形状（关节在 joints 子对象里）；这里摊平一层，函数内部直接用 footL 等。
  const F = (trace.frames || []).map((f) => (f.joints ? { ...f, ...f.joints } : f));
  // dt 必须由时间戳推：页面可能是 60/120/144 Hz，写死 1/60 会让滑步/抖动按刷新率缩放
  const dt = F.length > 1 ? ((F[F.length - 1].t - F[0].t) / (F.length - 1)) || (1 / 60) : 1 / 60;
  const out = {
    nFrames: F.length, duration: F.length * dt,
    cadence: null, strideLen: null, contactRatio: null, doubleSupport: null,
    footSlideMmPerSec: null, footSlideMaxMm: null, footClearance: null,
    pelvisBob: null, pelvisSway: null, hipShoulderYaw: null, armSwingRange: null,
    kneeFlexAtContact: null, maxKneeFlexSwing: null, ankleAtToeOff: null,
    jerkRMS: null, popMax: null, latToTarget: null, speedErr: null, slideSelfContact: null,
    kneeFlexRange: null, hipFlexRange: null, ankleRange: null, stanceRatio: null,
    speedAvg: null, rootPath: null, contactsSelfReported: null, contactSource: null,
  };
  if (F.length < 10) return out;

  // ── 触地相：**统一由 trace 的运动学独立判定**，不用候选自报（自报口径各不相同，没法比）。
  //    判据与动作库那边一致：脚相对髋"沿前方"的速度为负（往后滑）+ 接近各自最低点。
  const selfContactL = F.map((f) => !!f.contactL);
  const selfContactR = F.map((f) => !!f.contactR);
  // 用**候选自报**接触相算一遍滑移（脚锁类候选的真实滑步看这个）
  {
    let s = 0, c2 = 0;
    for (let i = 1; i < F.length; i++) {
      for (const side of ['L', 'R']) {
        const c0 = side === 'L' ? selfContactL[i - 1] : selfContactR[i - 1];
        const c1 = side === 'L' ? selfContactL[i] : selfContactR[i];
        if (!(c0 && c1)) continue;
        const a = side === 'L' ? F[i - 1].footL : F[i - 1].footR;
        const b = side === 'L' ? F[i].footL : F[i].footR;
        const v = Math.hypot(b[0] - a[0], b[2] - a[2]) / dt;
        s += v * v; c2++;
      }
    }
    out.slideSelfContact = c2 ? Math.sqrt(s / c2) * 1000 : null;
  }
  const det = detectContacts(F);
  for (let i = 0; i < F.length; i++) { F[i].contactL = det.L[i]; F[i].contactR = det.R[i]; }
  out.contactSource = 'trace-kinematic';

  // ── 步态事件：脚跟着地 = 接触上升沿
  const steps = [];               // {t, side, frame}
  const stepF = { L: [], R: [] };
  for (let i = 1; i < F.length; i++) {
    for (const s of ['L', 'R']) {
      const cur = s === 'L' ? F[i].contactL : F[i].contactR;
      const prev = s === 'L' ? F[i - 1].contactL : F[i - 1].contactR;
      if (cur && !prev) { steps.push({ t: F[i].t, side: s, i }); stepF[s].push(i); }
    }
  }
  steps.sort((a, b) => a.t - b.t);
  if (steps.length >= 2) {
    const dtAvg = (steps[steps.length - 1].t - steps[0].t) / (steps.length - 1);
    out.cadence = 60 / Math.max(1e-3, dtAvg);
  }

  // ── 支撑/双支撑占比
  let nL = 0, nR = 0, nBoth = 0;
  for (const f of F) { if (f.contactL) nL++; if (f.contactR) nR++; if (f.contactL && f.contactR) nBoth++; }
  out.stanceRatio = (nL + nR) / (2 * F.length);   // 单脚支撑占比（信息量指标）
  out.doubleSupport = nBoth / F.length;
  out.contactRatio = out.doubleSupport;          // 契约里 contactRatio 指双支撑占比
  out.contactsSelfReported = false;

  // ── 脚滑：支撑相脚的世界水平速度（mm/s）；以及被锁帧内的总位移
  let slideSum = 0, slideN = 0, slideMax = 0;
  for (let i = 1; i < F.length; i++) {
    for (const s of ['L', 'R']) {
      const cur = s === 'L' ? F[i].contactL : F[i].contactR;
      const prev = s === 'L' ? F[i - 1].contactL : F[i - 1].contactR;
      if (!(cur && prev)) continue;
      const a = s === 'L' ? F[i - 1].footL : F[i - 1].footR;
      const b = s === 'L' ? F[i].footL : F[i].footR;
      const v = Math.hypot(b[0] - a[0], b[2] - a[2]) / dt;
      slideSum += v * v; slideN++;
      slideMax = Math.max(slideMax, v);
    }
  }
  out.footSlideMmPerSec = slideN ? Math.sqrt(slideSum / slideN) * 1000 : null;   // RMS，契约口径
  out.footSlideMaxMm = slideMax * 1000 * dt;

  // ── 步幅 / 速度（用根位移）
  let dist = 0;
  for (let i = 1; i < F.length; i++) {
    dist += Math.hypot(F[i].rootPos[0] - F[i - 1].rootPos[0], F[i].rootPos[2] - F[i - 1].rootPos[2]);
  }
  out.rootPath = dist;
  const dur = Math.max(1e-3, F[F.length - 1].t - F[0].t);
  const avgSpeed = dist / dur;
  out.speedAvg = avgSpeed;
  if (steps.length >= 2) {
    // 步长 = 窗口总位移 / 步数。不能除 (steps-1)：dist 是整窗位移，
    // (steps-1) 只对应"首步→末步"的区间，口径不一致会系统性偏大 20–40%（2026-11-20 修正）。
    out.strideLen = dist / Math.max(1, steps.length);
    out.stridePerHeight = ctx.height ? out.strideLen / ctx.height : null;
  }
  // 速度误差（稳态后 1 s 起）
  const tail = F.filter((f) => f.t > F[0].t + 1.0);
  if (tail.length) {
    const cmdS = tail.reduce((a, f) => a + (f.cmd?.speed ?? 0), 0) / tail.length;
    const actDist = (() => {
      let d = 0;
      for (let i = 1; i < tail.length; i++) d += Math.hypot(tail[i].rootPos[0] - tail[i - 1].rootPos[0], tail[i].rootPos[2] - tail[i - 1].rootPos[2]);
      return d / Math.max(1e-3, tail[tail.length - 1].t - tail[0].t);
    })();
    out.speedErr = actDist - cmdS;
  }

  // ── 摆动相最小离地（取触地前 0.15 s 内的最低点）
  let minClear = Infinity;
  for (const st of steps) {
    const i0 = st.i;
    for (let i = Math.max(0, i0 - 9); i < i0; i++) {
      const p = st.side === 'L' ? F[i].footL : F[i].footR;
      minClear = Math.min(minClear, p[1]);
    }
  }
  out.footClearance = Number.isFinite(minClear) ? minClear : null;

  // ── 骨盆起伏 / 左右摆（局部系，去掉整体位移）
  const hipY = F.map((f) => f.joints.hips[1]);
  const hipLat = F.map((f) => {
    const v = { x: f.joints.hips[0] - f.rootPos[0], y: 0, z: f.joints.hips[2] - f.rootPos[2] };
    return toLocal(v, yawOf(f.rootYaw)).x;
  });
  const ptp = (a) => Math.max(...a) - Math.min(...a);
  out.pelvisBob = ptp(hipY);
  out.pelvisSway = ptp(hipLat);

  // ── 髋-肩反向扭转
  const yawOfVec = (a, b) => {
    // 髋左右 → 朝向；肩左右 → 朝向；两者之差
    const vH = seg(a.joints.hipL || a.joints.hips, a.joints.hipR || a.joints.hips);
    const vS = seg(a.joints.shoulderL || a.joints.chest, a.joints.shoulderR || a.joints.chest);
    return Math.atan2(vS.x, vS.z) - Math.atan2(vH.x, vH.z);
  };
  let yawMin = Infinity, yawMax = -Infinity;
  for (const f of F) {
    if (!f.joints.hipL || !f.joints.hipR || !f.joints.shoulderL || !f.joints.shoulderR) continue;
    const a = Math.atan2(f.joints.hipR[0] - f.joints.hipL[0], f.joints.hipR[2] - f.joints.hipL[2]);
    const b = Math.atan2(f.joints.shoulderR[0] - f.joints.shoulderL[0], f.joints.shoulderR[2] - f.joints.shoulderL[2]);
    let d = (b - a) * 180 / Math.PI;
    while (d > 180) d -= 360; while (d < -180) d += 360;
    yawMin = Math.min(yawMin, d); yawMax = Math.max(yawMax, d);
  }
  out.hipShoulderYaw = Number.isFinite(yawMin) ? yawMax - yawMin : null;

  // ── 手臂摆幅：上臂相对躯干（胸→髋 轴）的夹角峰峰值，单位**度**（契约口径）
  const armAng = { L: [], R: [] };
  for (const f of F) {
    if (!f.joints.elbowL || !f.joints.elbowR) continue;
    const up = {
      x: f.joints.chest[0] - f.joints.hips[0],
      y: f.joints.chest[1] - f.joints.hips[1],
      z: f.joints.chest[2] - f.joints.hips[2],
    };
    const ul = len(up) || 1e-9;
    for (const s of ['L', 'R']) {
      const sh = s === 'L' ? f.joints.shoulderL : f.joints.shoulderR;
      const el = s === 'L' ? f.joints.elbowL : f.joints.elbowR;
      const v = { x: el[0] - sh[0], y: el[1] - sh[1], z: el[2] - sh[2] };
      const vl = len(v) || 1e-9;
      const cos = Math.max(-1, Math.min(1, (v.x * up.x + v.y * up.y + v.z * up.z) / (vl * ul)));
      armAng[s].push(Math.acos(cos) * 180 / Math.PI);
    }
  }
  out.armSwingRange = (armAng.L.length && armAng.R.length) ? Math.max(ptp(armAng.L), ptp(armAng.R)) : null;

  // ── 关节活动幅度（与 gait_ref.json 同名同义，便于直接对表）
  const flexSeries = (key, invert) => {
    const a = [];
    for (const f of F) { const v = f.angles && f.angles[key]; if (v != null) a.push(invert ? 180 - v : v); }
    return a;
  };
  const kn = flexSeries('kneeL', true).concat(flexSeries('kneeR', true));
  const hp = flexSeries('hipL', true).concat(flexSeries('hipR', true));
  const an = flexSeries('ankleL', false).concat(flexSeries('ankleR', false));
  out.kneeFlexRange = kn.length ? ptp(kn) : null;
  out.hipFlexRange = hp.length ? ptp(hp) : null;
  out.ankleRange = an.length ? ptp(an) : null;

  // ── 关节角：触地膝屈 / 摆动最大膝屈 / 离地踝跖屈
  const kneeAtContact = [], kneeSwingMax = [], ankleToeOff = [];
  for (const st of steps) {
    const ang = F[st.i].angles;
    if (!ang) continue;
    const k = st.side === 'L' ? ang.kneeL : ang.kneeR;
    if (k != null) kneeAtContact.push(180 - k);
  }
  // 摆动相（单脚不触地）最大膝屈
  for (let i = 0; i < F.length; i++) {
    const ang = F[i].angles;
    if (!ang) break;
    if (!F[i].contactL && ang.kneeL != null) kneeSwingMax.push(180 - ang.kneeL);
    if (!F[i].contactR && ang.kneeR != null) kneeSwingMax.push(180 - ang.kneeR);
  }
  // 离地瞬间踝角（接触下降沿）
  for (let i = 1; i < F.length; i++) {
    for (const s of ['L', 'R']) {
      const cur = s === 'L' ? F[i].contactL : F[i].contactR;
      const prev = s === 'L' ? F[i - 1].contactL : F[i - 1].contactR;
      if (!cur && prev) {
        const ang = F[i].angles;
        const a = ang && (s === 'L' ? ang.ankleL : ang.ankleR);
        if (a != null) ankleToeOff.push(a);
      }
    }
  }
  out.kneeFlexAtContact = kneeAtContact.length ? avg(kneeAtContact) : null;
  out.maxKneeFlexSwing = kneeSwingMax.length ? Math.max(...kneeSwingMax) : null;
  out.ankleAtToeOff = ankleToeOff.length ? avg(ankleToeOff) : null;

  // ── 平滑度：关节角二阶差分的 RMS（jerk 用三阶）
  out.jerkRMS = computeJerkRMS(F, dt);
  out.popMax = computePopMax(F, dt);

  // ── 转向响应：朝向误差首次 <5° 的时间（只在"指令确实变过"之后计时）
  const errs = F.map((f) => {
    const target = (f.cmd?.heading ?? 0) * Math.PI / 180;
    let d = target - (f.rootYaw || 0);
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return Math.abs(d) * 180 / Math.PI;
  });
  const changed = errs.findIndex((e) => e > 8);
  let lat = null;
  if (changed >= 0) {
    for (let i = changed; i < errs.length; i++) {
      if (errs[i] < 5) { lat = (F[i].t - F[changed].t) * 1000; break; }
    }
  }
  out.latToTarget = lat;

  out.latencyMs = ctx.latencyMs ?? null;
  return out;
}

function avg(a) { return a.reduce((x, y) => x + y, 0) / a.length; }

function angleSeries(F) {
  const keys = ['kneeL', 'kneeR', 'hipL', 'hipR', 'ankleL', 'ankleR', 'elbowL', 'elbowR'];
  const series = {};
  for (const k of keys) series[k] = [];
  for (const f of F) {
    const a = f.angles;
    if (!a) return null;
    for (const k of keys) series[k].push(a[k] ?? 0);
  }
  return series;
}

function computeJerkRMS(F, DT) {
  const s = angleSeries(F);
  if (!s) return null;
  let sum = 0, n = 0;
  for (const k in s) {
    const v = s[k];
    for (let i = 3; i < v.length; i++) {
      const j = (v[i] - 3 * v[i - 1] + 3 * v[i - 2] - v[i - 3]) / (DT ** 3);
      sum += j * j; n++;
    }
  }
  if (!n) return null;
  // 度/秒³ 的量级太大，取 log10 便于比较
  return Math.log10(Math.sqrt(sum / n) + 1);
}

function computePopMax(F, DT) {
  const s = angleSeries(F);
  if (!s) return null;
  let maxAcc = 0;
  for (const k in s) {
    const v = s[k];
    for (let i = 2; i < v.length; i++) {
      const acc = (v[i] - 2 * v[i - 1] + v[i - 2]) / (DT * DT);
      maxAcc = Math.max(maxAcc, Math.abs(acc));
    }
  }
  return maxAcc;
}










