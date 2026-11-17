// 20 骨骨架：局部 TRS → 世界矩阵 → 蒙皮矩阵（world × inverseBind）。
//
// 全部在「模型空间」算：x = 右, y = 后（面朝 −y）, z = 上，脚底 z = 0。
// 摆到世界里仍然交给材质的 uBasis / uOrigin，所以渲染链、后期、雾都不受影响。
//
// 为什么用 DataTexture 传骨矩阵而不是 uniform mat4[]：
//   20 根骨 = 80 个 vec4，虽然还在 WebGL2 的顶点 uniform 下限（256）之内，
//   但一旦以后加手指/道具骨就会顶到上限；贴图没有这个上限，也和 three 自己的蒙皮做法一致。
import * as THREE from 'three';

export class Skeleton {
  constructor(rig) {
    const bones = rig.bones || [];
    this.rig = rig;
    this.n = bones.length;
    this.names = bones.map((b) => b.name);
    this.index = {};
    this.names.forEach((n, i) => { this.index[n] = i; });

    this.parent = new Int32Array(this.n);
    this.restP = [];
    this.restQ = [];
    this.p = [];          // 当前局部位置
    this.q = [];          // 当前局部旋转
    this.world = [];
    this.ibm = [];
    this.skinData = new Float32Array(this.n * 16);

    for (let i = 0; i < this.n; i++) {
      const b = bones[i];
      this.parent[i] = b.parent ?? -1;
      this.restP[i] = new THREE.Vector3().fromArray(b.rest.p);
      this.restQ[i] = new THREE.Quaternion().fromArray(b.rest.q);
      this.p[i] = this.restP[i].clone();
      this.q[i] = this.restQ[i].clone();
      this.world[i] = new THREE.Matrix4();
      this.ibm[i] = new THREE.Matrix4().set(...b.ibm);   // set() 是行主序
    }

    this._m = new THREE.Matrix4();
    this._one = new THREE.Vector3(1, 1, 1);
    this._tmp = new THREE.Matrix4();

    this.tex = new THREE.DataTexture(this.skinData, 4, Math.max(1, this.n),
      THREE.RGBAFormat, THREE.FloatType);
    this.tex.minFilter = THREE.NearestFilter;
    this.tex.magFilter = THREE.NearestFilter;
    this.tex.generateMipmaps = false;
    this.tex.needsUpdate = true;

    this.update();
    // 中立姿势下每根骨的世界朝向：IK 里"把脚掌摆平"要拿它当基准
    this.restWorldQ = [];
    for (let i = 0; i < this.n; i++) {
      this.restWorldQ.push(new THREE.Quaternion().setFromRotationMatrix(this.world[i]));
    }
  }

  /** 骨名 → 索引；没有就 −1（调用方自己决定要不要报错）。 */
  bone(name) {
    const i = this.index[name];
    return i === undefined ? -1 : i;
  }

  has(name) { return this.index[name] !== undefined; }

  /** 回到中立 A-pose（烘焙时的绑定姿势）。 */
  reset() {
    for (let i = 0; i < this.n; i++) {
      this.p[i].copy(this.restP[i]);
      this.q[i].copy(this.restQ[i]);
    }
    return this;
  }

  /** 在 rest 基础上叠加一个**局部**旋转（轴是这根骨自己的坐标系）。 */
  rotate(name, axis, deg) {
    const i = this.bone(name);
    if (i < 0) return this;
    const q = new THREE.Quaternion().setFromAxisAngle(axis, deg * Math.PI / 180);
    this.q[i].multiply(q);
    return this;
  }

  /** 在 rest 基础上叠加一个**模型空间**旋转（轴是固定的 x=右 / y=后 / z=上）。
   *  做"前后摆手""躯干前倾"这类动作必须用这个：局部轴会随骨骼朝向转，摆出来是斜的
   *  （2026-11-17 踩过：用局部轴摆手臂，看着像在左右甩）。
   *  代价：每次要刷新一次 FK（20 次矩阵乘），一帧十几次，可忽略。 */
  rotateWorld(name, axis, deg) {
    const i = this.bone(name);
    if (i < 0) return this;
    this.update();
    const q = new THREE.Quaternion().setFromAxisAngle(axis, deg * Math.PI / 180);
    const wq = this.worldQuat(i, new THREE.Quaternion());
    this.setWorldQuat(i, q.multiply(wq));
    return this;
  }

  /** 世界位置（模型空间）—— IK 的输入。 */
  pos(i, out = new THREE.Vector3()) {
    return out.setFromMatrixPosition(this.world[i]);
  }

  /** 前向/骨骼方向：从 i 指向它某个子骨（用子骨位置 − 自身位置）。 */
  dirTo(childName, out = new THREE.Vector3()) {
    const c = this.bone(childName);
    if (c < 0) return out.set(0, 0, 0);
    return out.setFromMatrixPosition(this.world[c])
      .sub(new THREE.Vector3().setFromMatrixPosition(this.world[this.parent[c]]));
  }

  /** FK + 蒙皮矩阵，每帧调一次。 */
  update() {
    for (let i = 0; i < this.n; i++) {
      const local = this._m.compose(this.p[i], this.q[i], this._one);
      const pi = this.parent[i];
      if (pi < 0) this.world[i].copy(local);
      else this.world[i].multiplyMatrices(this.world[pi], local);
    }
    for (let i = 0; i < this.n; i++) {
      const sm = this._tmp.multiplyMatrices(this.world[i], this.ibm[i]);
      sm.toArray(this.skinData, i * 16);      // toArray 写的是列主序，正好是纹理要的
    }
    this.tex.needsUpdate = true;
    return this;
  }

  /** 一根骨头在世界里的朝向（用于把 IK 解算结果写回局部旋转）。 */
  worldQuat(i, out = new THREE.Quaternion()) {
    return out.setFromRotationMatrix(this.world[i]);
  }

  /** 设置一根骨的世界朝向：内部换算成相对父骨的局部旋转。 */
  setWorldQuat(i, qWorld) {
    const pi = this.parent[i];
    const qParent = pi < 0
      ? new THREE.Quaternion()
      : this.worldQuat(pi, new THREE.Quaternion());
    this.q[i].copy(qParent.invert().multiply(qWorld));
    return this;
  }
}
