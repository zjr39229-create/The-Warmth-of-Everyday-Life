// 两骨 IK + 脚掌摆平。
//
// 只做「动画级」的姿势修正：把踝关节钉到目标点，膝朝前弯，脚掌按下压角摆平。
// 不做物理、不做接触力——因为我们自己生成步态，支撑期的目标**本来就是**世界固定的，
// 所以这里不存在"脚滑"这个概念，只有"够不够得着"。
import * as THREE from 'three';

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _out = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _xAxis = new THREE.Vector3(1, 0, 0);
const _fwd = new THREE.Vector3(0, -1, 0);

/** 把 bone 的朝向转到「从它指向 to」的方向（绕自身枢轴，位置不动）。
 *  childName：用来量"当前朝向"的下游骨。 */
function aimAt(sk, boneName, childName, to) {
  const bi = sk.bone(boneName), ci = sk.bone(childName);
  if (bi < 0 || ci < 0) return;
  sk.pos(bi, _a); sk.pos(ci, _b);
  _dir.copy(_b).sub(_a);
  if (_dir.lengthSq() < 1e-12) return;
  _dir.normalize();
  _pole.copy(to).sub(_a);
  if (_pole.lengthSq() < 1e-12) return;
  _pole.normalize();
  _q.setFromUnitVectors(_dir, _pole);
  const wq = sk.worldQuat(bi, new THREE.Quaternion());
  sk.setWorldQuat(bi, _q.multiply(wq));
}

/**
 * 解一条腿：髋（UpperLeg）→ 膝（LowerLeg）→ 踝（Foot）钉到 ankleTarget。
 * @param {string} side 'L' | 'R'
 * @param {THREE.Vector3} ankleTarget 模型空间的踝目标
 * @param {number} footPitch 脚掌俯仰（度，正 = 脚尖朝下）
 * @param {number} maxReach 可用腿长比例（0.98 起步；留一点余量防"锁死直腿"）
 * @param {number} kneeOut 膝盖外张 0..1（0 = 原来的"膝朝前"；1 = 膝朝她自己那一侧的外侧）。
 *   为什么用 0..1 的混合权重而不是角度：角度在"髋→踝"接近竖直时会翻面/跳变，
 *   权重有界、拖到头也只是把膝的朝向掰到侧面，不会把腿甩出去。
 *   踝目标不动，所以**脚的位置一点不变** —— 这正是要和"双脚外张"分开的那件事。
 * @returns {number} 实际够不到的差额（米，0 = 够得着）—— 上层拿它压骨盆
 */
export function solveLeg(sk, side, ankleTarget, footPitch = 0, maxReach = 0.985, kneeOut = 0) {
  const hipName = `UpperLeg.${side}`, kneeName = `LowerLeg.${side}`, footName = `Foot.${side}`;
  const hi = sk.bone(hipName), ki = sk.bone(kneeName), fi = sk.bone(footName);
  if (hi < 0 || ki < 0 || fi < 0) return 0;

  const H0 = sk.pos(hi, new THREE.Vector3());
  const K0 = sk.pos(ki, new THREE.Vector3());
  const F0 = sk.pos(fi, new THREE.Vector3());
  const L1 = H0.distanceTo(K0);
  const L2b = K0.distanceTo(F0);
  const leg = (L1 + L2b) * maxReach;

  const H = H0;
  const T = ankleTarget;
  const d = H.distanceTo(T);
  const over = Math.max(0, d - leg);
  const dc = Math.min(d, leg);
  const lo = Math.max(1e-3, Math.abs(L1 - L2b) + 1e-3);
  const dd = Math.max(lo, dc);

  // 膝角：余弦定理 → 髋到膝的投影 a、膝到轴的偏移 h
  const a = (L1 * L1 - L2b * L2b + dd * dd) / (2 * dd);
  const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));

  _dir.copy(T).sub(H);
  if (_dir.lengthSq() < 1e-9) _dir.set(0, 0, -1);
  _dir.normalize();
  // 膝盖朝前：模型空间 −y 是前方；投影掉沿腿的分量
  _pole.copy(_fwd).addScaledVector(_dir, -_dir.dot(_fwd));
  if (_pole.lengthSq() < 1e-9) _pole.set(0, 0, 1);
  _pole.normalize();
  // 膝外张：把"膝朝前"朝**她自己那一侧的外侧**掰（模型 +x = 她的左手边）
  const ko = Math.max(0, Math.min(1, Number(kneeOut) || 0));
  if (ko > 0) {
    _out.set(side === 'L' ? 1 : -1, 0, 0);
    _out.addScaledVector(_dir, -_dir.dot(_out));
    if (_out.lengthSq() > 1e-9) {
      _out.normalize();
      _pole.lerp(_out, ko).normalize();
    }
  }

  const K = H.clone().addScaledVector(_dir, a).addScaledVector(_pole, h);
  aimAt(sk, hipName, kneeName, K);
  sk.update();
  aimAt(sk, kneeName, footName, T);
  sk.update();

  // 脚掌：无视小腿角度，按"世界水平 + 俯仰"重新摆平
  sk.setWorldQuat(fi, _q.setFromAxisAngle(_xAxis, footPitch * Math.PI / 180)
    .multiply(sk.restWorldQ[fi]));
  sk.update();
  return over;
}

/** 手臂：把 Hand 钉到目标点（够不到就伸直）。
 *
 *  @param {object} [opts] 肘的方位（不给 = 原来的"肘朝下外"）
 *    opts.pole  模型空间的一个方向：肘会落在「肩→手 轴 + 这个方向 × 肘半径」那一侧。
 *               用来做"手从身后绕过去"这种动作 —— 默认那套（往下往外）会让肘横在胸前，
 *               看着像在摸对方的脸而不是绕到背后。见 motions/grandma.js 的 _patPole()。
 *               传进来的向量会先投到 ⊥ 肩→手 轴的平面上（不要求它已经垂直于轴）。
 */
export function solveArm(sk, side, handTarget, bend = 0.0, opts = null) {
  const ua = `UpperArm.${side}`, la = `LowerArm.${side}`, hd = `Hand.${side}`;
  const ui = sk.bone(ua), li = sk.bone(la), hi = sk.bone(hd);
  if (ui < 0 || li < 0 || hi < 0) return 0;
  const S = sk.pos(ui, new THREE.Vector3());
  sk.pos(li, _b); const L1 = S.distanceTo(_b);
  const K0 = sk.pos(li, new THREE.Vector3());
  const L2 = K0.distanceTo(sk.pos(hi, new THREE.Vector3()));
  const T = handTarget;
  const d0 = S.distanceTo(T);
  const dd = Math.min(Math.max(d0, Math.abs(L1 - L2) + 1e-3), (L1 + L2) * 0.995);
  const a = (L1 * L1 - L2 * L2 + dd * dd) / (2 * dd);
  const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  _dir.copy(T).sub(S).normalize();
  const poleIn = opts && opts.pole;
  if (poleIn && poleIn.lengthSq() > 1e-12) {
    // 调用方给的方向：只保留"垂直于轴"的那一部分
    _pole.copy(poleIn).addScaledVector(_dir, -poleIn.dot(_dir));
    if (_pole.lengthSq() < 1e-9) _pole.set(0, 0, -1);
  } else {
    // 默认：肘朝下外（模型空间 −z 是下）
    _pole.set(0.5 * (side === 'L' ? 1 : -1), 0.15, -1)
      .addScaledVector(_dir, -_dir.dot(new THREE.Vector3(0.5 * (side === 'L' ? 1 : -1), 0.15, -1)));
    if (_pole.lengthSq() < 1e-9) _pole.set(0, 0, -1);
  }
  _pole.normalize();
  const K = S.clone().addScaledVector(_dir, a).addScaledVector(_pole, h);
  aimAt(sk, ua, la, K);
  sk.update();
  aimAt(sk, la, hd, T);
  sk.update();
  return Math.max(0, d0 - (L1 + L2) * 0.995);
}
