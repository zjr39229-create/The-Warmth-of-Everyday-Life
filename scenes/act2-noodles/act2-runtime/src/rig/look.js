// 「以观众镜头为中心」的环视。
//
// 为什么不能写死一个角度：摊位上的人到底在往哪边看，取决于**玩家站在哪**。
// 写死"向右 46°"的话，玩家绕到另一侧，她就是在盯着一堵墙看。
// 所以这里只描述"相对镜头的方位角"，角度由 `cameraAngleTo()` 每帧现算：
//   环视中心 = 玩家镜头相对她的方位；环视 = 绕这个中心左右偏 ±sweep 度。
// 镜头换了位置，她跟着改，代码里没有任何世界绝对方向。
//
// 符号约定（这个仓库里踩过两次，写清楚）：
//   · 模型空间 x = 右、y = 后（面朝 −y）、z = 上；**她自己的右手边是 −x**（Hand.R 在负 x）。
//   · 绕 +Z 转**正**角 = 正面从 −y 转向 +x = 转向她的**左**边。
//     所以"往右看"一律取负角。本文件对外只说"yawRight 正 = 她的右手边"，内部负责取负。
import * as THREE from 'three';
import { RIG } from '../gfx/lightrig.js';
import { currentEye } from './eye.js';

const Z = new THREE.Vector3(0, 0, 1);
const X = new THREE.Vector3(1, 0, 0);
const UP = new THREE.Vector3().fromArray(RIG.up || [0, -1, 0]).normalize();
const _t = new THREE.Vector3();
const _h = new THREE.Vector3();
const _r = new THREE.Vector3();

/** 她自己的**右**方向（世界）。注意是 cross(fwd, UP)，不是 cross(UP, fwd) —— 后者是她的左边。 */
export function rightOf(fwd, out = new THREE.Vector3()) {
  return out.crossVectors(fwd, UP).normalize();
}

/**
 * 某个世界点相对她的方位。
 * @returns {null|{yawRight:number, pitchUp:number, dist:number}}
 *   yawRight：度，正 = 在她右手边，负 = 左手边，±180 = 正后方
 *   pitchUp ：度，正 = 在她眼睛上方（要抬眼看），负 = 在下方
 *   dist    ：水平距离（米）
 */
export function angleToPoint(inst, point, eyeH = 1.62) {
  if (!point || !inst || !inst.origin || !inst.fwd) return null;
  _t.copy(point).sub(inst.origin);
  const above = _t.dot(UP);
  _h.copy(_t).addScaledVector(UP, -above);
  const dist = _h.length();
  if (dist < 1e-4) return null;
  rightOf(inst.fwd, _r);
  const yawRight = Math.atan2(_h.dot(_r), _h.dot(inst.fwd)) * 180 / Math.PI;
  const pitchUp = Math.atan2(above - eyeH, Math.max(dist, 0.2)) * 180 / Math.PI;
  return { yawRight, pitchUp, dist };
}

/**
 * 镜头相对她的方位（= 环视中心）。
 * 眼位从 rig/eye.js 的注入点取（main.js 开机时 setEyeSource(() => view.eye)）：
 * motion 是数据驱动创建的，拿不到 main.js 里那个 view。
 * 取不到（离线烘焙 / 还没 boot 完）就返回 null，调用方自己退回固定角。
 */
export function cameraAngleTo(inst, eye, eyeH = 1.62) {
  return angleToPoint(inst, eye || currentEye(), eyeH);
}

/** 三段分摊。大角度转身**必须让躯干多担一点**：只拧脖子的话头会掉下来，
 *  而且躯干不转、手臂还支在柜台上，人看上去像被钉住了。 */
export const LOOK_SPLIT = { chest: 0.22, neck: 0.34, head: 0.44 };

/**
 * 只转**躯干**那一段（Chester）。
 * 为什么单独拿出来：手臂 IK 是"把手放到模型空间里的某个绝对点"，如果先 IK 再把胸腔拧走，
 * 手会跟着胸腔一起甩出去 —— 搭在柜台上的手会在台面上滑一段。
 * 所以顺序必须是：先拧躯干 → 再解手臂 IK → 最后转脖子和头。
 */
export function applyLookTorso(sk, yawRight, split = LOOK_SPLIT) {
  sk.rotateWorld('Chest', Z, -yawRight * split.chest);
}

/** 脖子 + 头那两段（在手臂 IK 之后调）。 */
export function applyLookHead(sk, yawRight, pitchDown, split = LOOK_SPLIT) {
  const y = -yawRight;                     // 往右 = 负角（见头注释）
  sk.rotateWorld('Neck', Z, y * split.neck);
  sk.rotateWorld('Head', Z, y * split.head);
  if (pitchDown) {
    sk.rotateWorld('Neck', X, pitchDown * 0.45);
    sk.rotateWorld('Head', X, pitchDown * 0.55);
  }
}

/**
 * 把"往右 yawRight 度 / 低头 pitchDown 度"摊到 Chest / Neck / Head 三段。
 * 便捷版（一步到底）：**只在没有手臂 IK 的场合用**；有 IK 的照上面的顺序分两步调。
 * @param split 三段各占多少（默认 .22 / .34 / .44）
 */
export function applyLook(sk, yawRight, pitchDown, split = LOOK_SPLIT) {
  applyLookTorso(sk, yawRight, split);
  applyLookHead(sk, yawRight, pitchDown, split);
}

