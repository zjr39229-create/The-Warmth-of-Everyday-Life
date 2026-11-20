// 姿态表示 + FK + 语义骨骼映射 + 世界空间旋转（移植自 E:\Integration 第二幕 rig/skeleton.js 的数学）。
//
// 设计约束：lab 里三个候选必须共用同一套"姿态 → 骨骼"通路，才能公平比较。
//   Pose  = 每骨局部四元数（与 skeleton.bones 同序）+ 根骨局部位置
//   FK     = Pose → 世界位置/朝向
//   候选只负责"这一帧姿态长什么样"，不直接碰 three 的 Bone。
import * as THREE from 'three';

const _m = new THREE.Matrix4();
const _mq = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);

/** 语义名 → 骨索引。混音器骨架名有 mixamorig: / mixamorig / 无前缀几种。 */
const SEM = {
  hips: ['hips'], spine: ['spine'], chest: ['spine2', 'spine1', 'chest'],
  neck: ['neck'], head: ['head'],
  shoulderL: ['leftshoulder'], shoulderR: ['rightshoulder'],
  armL: ['leftarm'], armR: ['rightarm'],
  foreArmL: ['leftforearm'], foreArmR: ['rightforearm'],
  handL: ['lefthand'], handR: ['righthand'],
  upLegL: ['leftupleg'], upLegR: ['rightupleg'],
  legL: ['leftleg'], legR: ['rightleg'],
  footL: ['leftfoot'], footR: ['rightfoot'],
  toeL: ['lefttoebase'], toeR: ['righttoebase'],
};

export function normalizeBoneName(n) {
  return String(n).toLowerCase().replace(/^mixamorig[:_]?/, '').replace(/[:_\s]/g, '');
}

export function buildRigInfo(skeleton, scale = 1) {
  const bones = skeleton.bones;
  const n = bones.length;
  const parent = new Int32Array(n);
  const restPos = [], restQuat = [];
  const idx = {};
  for (let i = 0; i < n; i++) {
    const b = bones[i];
    idx[normalizeBoneName(b.name)] = i;
  }
  const byName = new Map();
  for (let i = 0; i < n; i++) byName.set(bones[i].name, i);
  for (let i = 0; i < n; i++) {
    const b = bones[i];
    let p = b.parent;
    while (p && !byName.has(p.name)) p = p.parent;
    parent[i] = p && byName.has(p.name) ? byName.get(p.name) : -1;
    restPos.push(new THREE.Vector3().copy(b.position).multiplyScalar(scale));
    restQuat.push(new THREE.Quaternion().copy(b.quaternion));
  }
  const sem = {};
  for (const [k, cands] of Object.entries(SEM)) {
    sem[k] = -1;
    for (const c of cands) {
      if (idx[c] !== undefined) { sem[k] = idx[c]; break; }
    }
    if (sem[k] < 0) {
      // 退化：模糊匹配
      for (const key in idx) {
        if (cands.some((c) => key.includes(c))) { sem[k] = idx[key]; break; }
      }
    }
  }
  return { n, bones, parent, restPos, restQuat, sem, index: idx, scale };
}

export class Pose {
  constructor(info) {
    this.info = info;
    this.n = info.n;
    this.q = new Float32Array(this.n * 4);
    this.hipsPos = new THREE.Vector3();
    this.fromRest();
  }
  fromRest() {
    const { restQuat, restPos, sem } = this.info;
    for (let i = 0; i < this.n; i++) {
      this.q[i * 4] = restQuat[i].x; this.q[i * 4 + 1] = restQuat[i].y;
      this.q[i * 4 + 2] = restQuat[i].z; this.q[i * 4 + 3] = restQuat[i].w;
    }
    const h = sem.hips >= 0 ? sem.hips : 0;
    this.hipsPos.copy(restPos[h]);
    this.hipsIndex = h;
    return this;
  }
  copyFrom(o) { this.q.set(o.q); this.hipsPos.copy(o.hipsPos); return this; }
  setQ(i, q) { this.q[i * 4] = q.x; this.q[i * 4 + 1] = q.y; this.q[i * 4 + 2] = q.z; this.q[i * 4 + 3] = q.w; return this; }
  getQ(i, out = new THREE.Quaternion()) { return out.set(this.q[i * 4], this.q[i * 4 + 1], this.q[i * 4 + 2], this.q[i * 4 + 3]); }
  /** this = lerp(a,b,t)（四元数 slerp）。 */
  blend(a, b, t) {
    for (let i = 0; i < this.n; i++) {
      const o = i * 4;
      _q1.set(a.q[o], a.q[o + 1], a.q[o + 2], a.q[o + 3]);
      _q2.set(b.q[o], b.q[o + 1], b.q[o + 2], b.q[o + 3]);
      _q1.slerp(_q2, t);
      this.setQ(i, _q1);
    }
    this.hipsPos.copy(a.hipsPos).lerp(b.hipsPos, t);
    return this;
  }
  getBoneWorldPos(i, world, out) { return out.copy(world.pos[i]); }
}
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

/** FK：Pose → 世界位置数组 / 世界朝向数组。 */
export function fk(info, pose, world) {
  const { parent, restPos, restQuat, n } = info;
  if (!world.pos) {
    world.pos = Array.from({ length: n }, () => new THREE.Vector3());
    world.quat = Array.from({ length: n }, () => new THREE.Quaternion());
    world.mat = Array.from({ length: n }, () => new THREE.Matrix4());
  }
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    _q1.set(pose.q[o], pose.q[o + 1], pose.q[o + 2], pose.q[o + 3]);
    // 根骨（或找不到父骨）用 hipsPos 覆盖局部平移
    const local = i === pose.hipsIndex ? pose.hipsPos : restPos[i];
    const pi = parent[i];
    if (pi < 0) {
      world.pos[i].copy(local);
      world.quat[i].copy(_q1);
    } else {
      world.pos[i].copy(local).applyQuaternion(world.quat[pi]).add(world.pos[pi]);
      world.quat[i].copy(world.quat[pi]).multiply(_q1);
    }
    world.mat[i].compose(world.pos[i], world.quat[i], _one);
  }
  return world;
}

/** 在 rest 基础上再叠加一个**局部**旋转。 */
export function rotateLocal(info, pose, boneName, axis, deg) {
  const i = resolveBone(info, boneName);
  if (i < 0) return -1;
  pose.getQ(i, _q1);
  _q2.setFromAxisAngle(axis, deg * Math.PI / 180);
  pose.setQ(i, _q1.multiply(_q2));
  return i;
}

/** 在 rest 基础上叠加一个**模型空间**旋转（act2 rotateWorld 的等价物）。
 *  ⚠ 必须先 fk：act2 原实现里 rotateWorld 内部就调了一次 sk.update()。
 *  漏掉会变成"后一次旋转覆盖前一次"（同一条骨上连续两次 rotateWorld，第一次白做）。 */
export function rotateWorld(info, pose, world, boneName, axis, deg) {
  const i = resolveBone(info, boneName);
  if (i < 0) return -1;
  fk(info, pose, world);
  const q = new THREE.Quaternion().setFromAxisAngle(axis, deg * Math.PI / 180);
  const wq = world.quat[i].clone();
  setWorldQuat(info, pose, world, i, q.multiply(wq));
  fk(info, pose, world);
  return i;
}

export function setWorldQuat(info, pose, world, i, qWorld) {
  const pi = info.parent[i];
  const pq = pi < 0 ? new THREE.Quaternion() : world.quat[pi].clone();
  pose.setQ(i, pq.invert().multiply(qWorld));
}

export function resolveBone(info, nameOrIdx) {
  if (typeof nameOrIdx === 'number') return nameOrIdx;
  if (info.sem[nameOrIdx] !== undefined && info.sem[nameOrIdx] >= 0) return info.sem[nameOrIdx];
  const norm = normalizeBoneName(nameOrIdx);
  return info.index[norm] === undefined ? -1 : info.index[norm];
}

/** 把 Pose 写进 three 骨架。 */
export function applyPose(info, pose, hipsWorld) {
  const { bones } = info;
  for (let i = 0; i < info.n; i++) {
    bones[i].quaternion.fromArray(pose.q, i * 4);
  }
  const hi = pose.hipsIndex;
  if (hipsWorld) {
    bones[hi].position.copy(info.restPos[hi]).add(hipsWorld);
  } else {
    bones[hi].position.copy(pose.hipsPos);
  }
}

export { _v };

