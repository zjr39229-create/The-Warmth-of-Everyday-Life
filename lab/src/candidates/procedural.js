// 候选 A：程序化步态 + 两骨 IK —— E:\Integration 第二幕 src/rig/motions/walk.js 的直接移植
// （坐标换成 Y-up / 前方 -Z；基准姿势用 idle 首帧，而不是 bind 的 T-pose）。
//
// 移植目的不是"打败它"，而是**给出下限基线**：同一台 lab、同一个角色、同一套指标下，
// 正弦步态到底差在哪、差多少。
import * as THREE from 'three';
import { Pose, fk, rotateWorld } from '../mathpose.js';
import { solveLeg } from '../ik.js';
import { approach, lerp, smoothstep } from '../anim.js';

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

export const PROC_DEFAULTS = {
  stride: 0.74, duty: 0.62, stepH: 0.05, ankleZ: 0.09,
  heelStrike: -14, toeOff: 20,
  pelvisBob: 0.022, pelvisSway: 0.014, pelvisYaw: 3.0, pelvisRoll: 1.5,
  shoulderCounter: 0.55, armSwing: 20, armOut: 2.5, elbow: 14, lean: 3.0,
  chestBob: 1.2, headBob: 1.0, headStab: 0.6, reach: 0.985,
  accel: 2.0, adaptiveStride: false,
};

export class ProceduralCandidate {
  constructor(rt, params = {}, meta = {}) {
    this.id = meta.id || 'A';
    this.label = meta.label || 'A 程序化+IK（现状复刻）';
    this.note = meta.note || '正弦步态 + 位移推相位 + 两骨 IK 钉踝（act2 walk.js 移植）';
    this.rt = rt;
    this.info = rt.info;
    this.p = { ...PROC_DEFAULTS, ...params };
    this.base = new Pose(rt.info);
    this.pose = new Pose(rt.info);
    this.world = { pos: null, quat: null, mat: null };
    this.rootPos = new THREE.Vector3();
    this.rootYaw = 0;
    this.reset();
  }

  reset() {
    const { char } = this.rt;
    // 基准姿势：优先 idle 首帧（手臂自然下垂），否则 rest
    if (this.rt.base) this.base.copyFrom(this.rt.base);
    else this.base.copyFrom(char.restPose);
    this.pose.copyFrom(this.base);
    this.rootPos.set(0, 0, 0);
    this.rootYaw = 0;
    this.headingErr = 0;
    this.phase = 0;
    this.speed = 0;
    this.stepCount = 0;
    this.contactL = true; this.contactR = false;
    this.leg = this.measureLeg();
    const info = this.info;
    this.hipRestY = info.restPos[info.sem.hips].y;
    this.footX = {
      L: info.restPos[info.sem.footL].x,
      R: info.restPos[info.sem.footR].x,
    };
    this.hipRestY = this.base.hipsPos.y;
    this.lastTarget = new THREE.Vector3();
  }

  measureLeg() {
    const { info } = this;
    const world = this.world;
    const S = info.sem;
    fk(info, this.base, world);
    const H = world.pos[S.upLegL].clone();
    const K = world.pos[S.legL].clone();
    const F = world.pos[S.footL].clone();
    return { L1: H.distanceTo(K), L2: K.distanceTo(F), total: H.distanceTo(K) + K.distanceTo(F) };
  }

  update(dt, cmd) {
    const { info, world } = this;
    const S = info.sem;
    const p = this.p;
    const legLen = this.leg.total * p.reach;

    // ① 根运动：速度限加速度，朝向限角速度
    this.speed = approach(this.speed, cmd.speed, p.accel * dt);
    const targetYaw = (cmd.heading ?? 0) * Math.PI / 180;
    const maxTurn = (cmd.turnRate ?? 120) * Math.PI / 180 * dt;
    let dy = targetYaw - this.rootYaw;
    while (dy > Math.PI) dy -= 2 * Math.PI;
    while (dy < -Math.PI) dy += 2 * Math.PI;
    this.rootYaw += Math.max(-maxTurn, Math.min(maxTurn, dy));
    const fwd = new THREE.Vector3(-Math.sin(this.rootYaw), 0, -Math.cos(this.rootYaw));
    this.rootPos.addScaledVector(fwd, this.speed * dt);

    // ② 相位按位移推进（act2 的核心手法：脚不滑是因为相位不按时间）
    // 步幅：现状复刻用固定值（act2 原样）；调优版按速度线性给步幅 —— 这是任何实现者都会
    // 补上的两行，用来回答"程序化是不是只是没调好"这个质疑。
    const stride = p.adaptiveStride ? Math.max(0.5, 1.05 * this.speed + 0.10) : p.stride;
    const cycleT = stride / Math.max(0.15, this.speed);
    this.phase += dt / cycleT;
    if (this.phase >= 1) { this.phase -= Math.floor(this.phase); this.stepCount += 2; }
    const ph = this.phase;
    const w = 2 * Math.PI * ph;
    const idleW = Math.max(0, Math.min(1, 1 - this.speed / 0.55));

    this.pose.copyFrom(this.base);

    // ③ 骨盆：高度保证最前那只脚够得着；三向摆动 + 扭转 + 侧倾
    const A = stride * p.duty * 0.5;
    const fz = info.fwdZ || -1;          // 模型空间前方向 z 符号（Xbot=+1 / Soldier=-1）
    const hMax = p.ankleZ + Math.sqrt(Math.max(0.02, legLen * legLen - A * A));
    const bob = p.pelvisBob * (0.5 - 0.5 * Math.cos(2 * w));
    const hipY = Math.min(this.hipRestY, hMax) - bob;
    this.pose.hipsPos.set(
      this.base.hipsPos.x + p.pelvisSway * Math.sin(w) * (1 - idleW),
      hipY,
      this.base.hipsPos.z,
    );
    fk(info, this.pose, world);
    rotateWorld(info, this.pose, world, 'hips', Y, p.pelvisYaw * Math.sin(w) * (1 - idleW));
    rotateWorld(info, this.pose, world, 'hips', Z, fz * p.pelvisRoll * Math.cos(w) * (1 - idleW));
    fk(info, this.pose, world);
    rotateWorld(info, this.pose, world, 'spine', Y, -p.pelvisYaw * p.shoulderCounter * Math.sin(w) * (1 - idleW));
    rotateWorld(info, this.pose, world, 'spine', X, -fz * p.lean);
    rotateWorld(info, this.pose, world, 'chest', X, -fz * (p.lean * 0.4 + p.chestBob * Math.cos(2 * w)));
    rotateWorld(info, this.pose, world, 'neck', Y, -p.pelvisYaw * p.shoulderCounter * p.headStab * Math.sin(w) * (1 - idleW));
    rotateWorld(info, this.pose, world, 'neck', X, fz * (p.lean * 0.6 + p.chestBob * 0.5 * Math.cos(2 * w)));
    rotateWorld(info, this.pose, world, 'head', X, fz * p.headBob * Math.cos(2 * w));

    // ④ 手臂前后摆（模型空间 X 轴 = 真正的"前后"）
    for (const side of ['L', 'R']) {
      const lp = this.legPhase(ph, side);
      const swing = Math.cos(2 * Math.PI * lp);
      const arm = side === 'L' ? 'armL' : 'armR';
      const fore = side === 'L' ? 'foreArmL' : 'foreArmR';
      rotateWorld(info, this.pose, world, arm, X, fz * p.armSwing * swing * (1 - idleW));
      rotateWorld(info, this.pose, world, arm, Z, (side === 'L' ? 1 : -1) * p.armOut);
      rotateWorld(info, this.pose, world, fore, X, -fz * ((p.elbow + Math.max(0, swing) * p.elbow * 0.5) * (1 - idleW) + 6));
    }

    // ⑤ 腿：两骨 IK 钉踝；支撑期踝在模型空间恒速后移 ≡ 世界里钉住
    let over = 0;
    for (const side of ['L', 'R']) {
      const lp = this.legPhase(ph, side);
      const t = new THREE.Vector3();
      let pitch;
      if (lp < p.duty) {
        const u = lp / p.duty;
        // 相对身体由"前"走到"后"；前后由 fz 决定
        const yy = fz * A * (1 - 2 * u);
        t.set(this.footX[side], p.ankleZ, yy);
        pitch = lerp(p.heelStrike, p.toeOff, smoothstep(u));
      } else {
        const u = (lp - p.duty) / (1 - p.duty);
        t.set(this.footX[side], p.ankleZ + p.stepH * Math.sin(Math.PI * u), fz * A * (2 * smoothstep(u) - 1));
        pitch = lerp(p.toeOff, p.heelStrike, u);
      }
      // 停住时把脚收到身体正下方，避免"原地还在迈步"
      if (idleW > 0) {
        const restF = info.restPos[S.footL].clone();
        t.lerp(new THREE.Vector3(side === 'L' ? this.footX.L : this.footX.R, p.ankleZ, 0), idleW);
        pitch *= (1 - idleW);
      }
      const o = solveLeg(info, this.pose, world, side, t, pitch, p.reach, this.rt.restWorldQ);
      if (side === 'L') this.lastTarget.copy(t);
      over = Math.max(over, o);
    }
    // ⑥ 停住时整体回到基准（含轻微呼吸）
    if (idleW > 0) {
      this.pose.blend(this.pose, this.base, idleW * 0.85);
    }
    fk(info, this.pose, world);
    const lp = this.legPhase(ph, 'L');
    this.contactL = lp < p.duty;
    this.contactR = this.legPhase(ph, 'R') < p.duty;
    this.reachOver = over;
    // 诊断：IK 实际把踝放到了哪里（模型空间），和目标差多少

    const footNow = world.pos[S.footL];
    const footErr = this.lastTarget ? footNow.distanceTo(this.lastTarget) : 0;
    return {
      pose: this.pose, rootPos: this.rootPos, rootYaw: this.rootYaw,
      contactL: this.contactL, contactR: this.contactR,
      state: idleW > 0.6 ? 'idle' : 'walk',
      extra: { phase: ph, hipY, over, footErr: +footErr.toFixed(3), stride: +stride.toFixed(2) },
    };
  }

  legPhase(ph, side) {
    let lp = ph + (side === 'R' ? 0.5 : 0);
    lp -= Math.floor(lp);
    return lp;
  }
}



