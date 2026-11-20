// 两骨 IK + 脚掌摆平（移植自 E:\Integration 第二幕 rig/ik.js，坐标约定改成 Y-up / 前方 -Z）。
//
// 与 act2 的差别只有坐标系；算法本身（余弦定理定膝、aimAt 改世界朝向、脚掌按世界水平+
// 俯仰重建）原样保留 —— 因为这三步在 act2 里已经踩过坑（局部轴摆动看起来是斜的）。
import * as THREE from 'three';
import { fk, setWorldQuat } from './mathpose.js';

const _a = new THREE.Vector3(), _b = new THREE.Vector3();
const _dir = new THREE.Vector3(), _pole = new THREE.Vector3();
const _q = new THREE.Quaternion(), _xAxis = new THREE.Vector3(1, 0, 0);
/** 模型空间里的"前方"：由 info.fwdZ 决定（Xbot 是 +Z，Soldier 是 -Z）。 */
function fwdOf(info) { return new THREE.Vector3(0, 0, info.fwdZ || -1); }

/** 把 bone 的朝向转到「从它指向 to」的方向（绕自身枢轴，位置不动）。 */
function aimAt(info, pose, world, bi, ci, to) {
  if (bi < 0 || ci < 0) return;
  fk(info, pose, world);
  _a.copy(world.pos[bi]); _b.copy(world.pos[ci]);
  _dir.copy(_b).sub(_a);
  if (_dir.lengthSq() < 1e-12) return;
  _dir.normalize();
  _pole.copy(to).sub(_a);
  if (_pole.lengthSq() < 1e-12) return;
  _pole.normalize();
  _q.setFromUnitVectors(_dir, _pole);
  setWorldQuat(info, pose, world, bi, _q.clone().multiply(world.quat[bi]));
  fk(info, pose, world);
}

/** 解一条腿，返回够不到的差额（米）。target 在模型空间（相对角色原点，Y-up）。 */
export function solveLeg(info, pose, world, side, target, footPitch = 0, maxReach = 0.985, restWorldQ = null) {
  const S = info.sem;
  const hip = side === 'L' ? S.upLegL : S.upLegR;
  const knee = side === 'L' ? S.legL : S.legR;
  const foot = side === 'L' ? S.footL : S.footR;
  if (hip < 0 || knee < 0 || foot < 0) return 0;
  fk(info, pose, world);
  const H = world.pos[hip].clone();
  const K0 = world.pos[knee].clone();
  const F0 = world.pos[foot].clone();
  const L1 = H.distanceTo(K0);
  const L2 = K0.distanceTo(F0);
  const leg = (L1 + L2) * maxReach;
  const T = target.clone();
  const d = H.distanceTo(T);
  const over = Math.max(0, d - leg);
  const dc = Math.min(d, leg);
  const lo = Math.max(1e-3, Math.abs(L1 - L2) + 1e-3);
  const dd = Math.max(lo, dc);
  const a = (L1 * L1 - L2 * L2 + dd * dd) / (2 * dd);
  const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  _dir.copy(T).sub(H);
  const FWD = fwdOf(info);
  if (_dir.lengthSq() < 1e-9) _dir.copy(FWD);
  _dir.normalize();
  // 膝盖朝前：模型空间 -Z 是前方，投影掉沿腿分量
  _pole.copy(FWD).addScaledVector(_dir, -_dir.dot(FWD));
  if (_pole.lengthSq() < 1e-9) _pole.set(0, 1, 0);
  _pole.normalize();
  const K = H.clone().addScaledVector(_dir, a).addScaledVector(_pole, h);
  aimAt(info, pose, world, hip, knee, K);
  aimAt(info, pose, world, knee, foot, T);
  // 脚掌：无视小腿角度，按世界水平 + 俯仰重新摆平
  if (restWorldQ) {
    fk(info, pose, world);
    const base = restWorldQ[foot];
    const q = new THREE.Quaternion().setFromAxisAngle(_xAxis, footPitch * Math.PI / 180).multiply(base);
    setWorldQuat(info, pose, world, foot, q);
    fk(info, pose, world);
  }
  return over;
}

export function solveArm(info, pose, world, side, target, bend = 0) {
  const S = info.sem;
  const ua = side === 'L' ? S.armL : S.armR;
  const la = side === 'L' ? S.foreArmL : S.foreArmR;
  const hd = side === 'L' ? S.handL : S.handR;
  if (ua < 0 || la < 0 || hd < 0) return 0;
  fk(info, pose, world);
  const Sv = world.pos[ua].clone();
  const L1 = Sv.distanceTo(world.pos[la]);
  const L2 = world.pos[la].distanceTo(world.pos[hd]);
  const T = target.clone();
  const d0 = Sv.distanceTo(T);
  const dd = Math.min(Math.max(d0, Math.abs(L1 - L2) + 1e-3), (L1 + L2) * 0.995);
  const a = (L1 * L1 - L2 * L2 + dd * dd) / (2 * dd);
  const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  _dir.copy(T).sub(Sv).normalize();
  const outX = side === 'L' ? 0.5 : -0.5;
  const fz = info.fwdZ || -1;
  _pole.set(outX, 0.15, -fz * 1).addScaledVector(_dir, -_dir.dot(new THREE.Vector3(outX, 0.15, -fz)));
  if (_pole.lengthSq() < 1e-9) _pole.set(0, 0, -fz);
  _pole.normalize();
  const K = Sv.clone().addScaledVector(_dir, a).addScaledVector(_pole, h);
  aimAt(info, pose, world, ua, la, K);
  aimAt(info, pose, world, la, hd, T);
  return Math.max(0, d0 - (L1 + L2) * 0.995);
}

/** 计算 rest 姿势下每根骨的世界朝向（脚掌摆平要用它当基准）。 */
export function restWorldQuats(info, restPose) {
  const world = { pos: null, quat: null, mat: null };
  fk(info, restPose, world);
  return world.quat.map((q) => q.clone());
}

