// 长勺（或任何 100% 绑在 Hand.R 上的挂件）的朝向工具。
//
// 为什么要单独一个文件：stir（老板/煮面阿姨）和 cook（阿姨的"煮面→放下→等面→环视"）
// 是两套状态机，但**"把勺尖指向锅心"这件事必须只有一份实现** ——
// 两份的话迟早一份修了 bug 另一份没修，画面上就是"同一个人换个动作勺子就跑偏"。
//
// 原理（stir.js 里原来的三行注释，搬过来）：
//   勺子在**手骨局部**里的方向是恒定的（烘焙时就绑死了），所以只要知道当前手骨的世界朝向，
//   就能算出勺子现在指向哪；再用一个最短弧旋转把它转到"手 → 锅里那一点"的方向上。
//   IK 只保证"手在哪"，手绕小臂轴的转角是任意的 —— 不管它，勺尖会横到身体另一侧去。
import * as THREE from 'three';

/** 中立姿势下，勺尖（或挂件远端）在手骨局部坐标里的**单位**方向。
 *  @param sk Skeleton
 *  @param vec 模型空间的 勺尖−手骨（stir 的 ladleVec / 烘焙时反解出来的那份）
 *  @returns THREE.Vector3 | null（没有 Hand.R 或没给 vec 时） */
export function ladleLocalOf(sk, vec) {
  const hi = sk.bone('Hand.R');
  if (hi < 0 || !vec || vec.length !== 3) return null;
  const d = new THREE.Vector3().fromArray(vec).normalize();
  return d.applyQuaternion(sk.restWorldQ[hi].clone().invert()).normalize();
}

/** 把手骨转一下，让勺尖指向 target（模型空间）。
 *  @param amount 0..1 —— 1 = 完全指过去，0 = 不动。换段插值用得到：
 *                从"在锅里画圈"过渡到"把勺子放下"时，指向要渐渐松开，手才不会瞬间拧一下。 */
export function aimLadle(sk, handIdx, ladleLocal, target, amount = 1) {
  if (handIdx < 0 || !ladleLocal || amount <= 0) return;
  const hp = sk.pos(handIdx, new THREE.Vector3());
  const qc = sk.worldQuat(handIdx, new THREE.Quaternion());
  const dcur = ladleLocal.clone().applyQuaternion(qc).normalize();
  const dwant = new THREE.Vector3(target.x, target.y, target.z).sub(hp).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(dcur, dwant);
  if (amount < 1) q.slerp(new THREE.Quaternion(), 1 - amount);
  sk.setWorldQuat(handIdx, q.multiply(qc));
  sk.update();
}
