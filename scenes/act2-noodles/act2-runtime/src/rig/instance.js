// 一个「会动的人」：骨架 + 行为（motion） + 走路位移。
//
// 职责边界：
//   Skeleton  只管 FK / 蒙皮矩阵
//   motion    （walk.js / idle.js …）只管摆姿势
//   RigInstance 管时间、位移、可见性这些"这个人的状态"
import * as THREE from 'three';

const _v = new THREE.Vector3();

export class RigInstance {
  /** @param {Skeleton} skel @param {object} pr props.json 里那一条
   *  @param {THREE.Vector3} fwd 这个 NPC 的**世界**前进方向（由 layout 用 basisFromYaw 算好传进来）。
   *         必须是世界空间的单位向量：沿它走能保持 h 不变（basisFromYaw 已经把它投到 UP 平面上了）。 */
  constructor(skel, pr, fwd) {
    this.sk = skel;
    this.pr = pr;
    this.motion = null;
    this.last = undefined;
    this.time = 0;
    this.fwd = fwd ? fwd.clone() : new THREE.Vector3(0, 0, 1);

    // 走路位移（米，沿模型空间 -y 即"前方"）
    this.travel = 0;
    this.laps = 0;
    this.baseOrigin = new THREE.Vector3().fromArray(pr.at || [0, 0, 0]);
    this.origin = this.baseOrigin.clone();
    this._f = new THREE.Vector3();

    // 相位（walk 用；外部可读，debug 面板要显示）
    this.phase = 0;
    this.speed = 0;

    // 路径循环：走完 → 淡出 → 等一会 → 回起点淡入（用户选的行为）
    this.path = (pr.motion && pr.motion.path) || null;
    this.state = this.path ? 'walk' : 'idle';   // 没有路径的（坐着 / 站着）不该显示成 walk
    this.fade = 1;
    this.timer = 0;
  }

  setMotion(m, opts = {}) {
    if (this.motion && this.motion.exit) this.motion.exit(this.sk, this);
    this.motion = m;
    if (m && m.enter) m.enter(this.sk, this, opts);
    return this;
  }

  /** 路径状态机：walk → out（淡出）→ wait（隐身等待）→ in（淡入）→ walk。
   *  淡出用现有的 uFade 通道（逐点丢弃），不引入半透明混合，不破坏"不透明点云"的渲染约定。 */
  _pathStep(dt) {
    const P = this.path;
    if (!P) return;
    const fo = P.fadeOut ?? 0.4, pa = P.pause ?? 3.0, fi = P.fadeIn ?? 0.5;
    if (this.state === 'walk') {
      this.fade = 1;
      if (this.travel >= (P.length ?? 4)) { this.state = 'out'; this.timer = 0; }
    } else if (this.state === 'out') {
      this.timer += dt;
      this.fade = Math.max(0, 1 - this.timer / fo);
      if (this.timer >= fo) { this.state = 'wait'; this.timer = 0; this.resetPath(); }
    } else if (this.state === 'wait') {
      this.fade = 0;
      this.timer += dt;
      if (this.timer >= pa) { this.state = 'in'; this.timer = 0; }
    } else if (this.state === 'in') {
      this.timer += dt;
      this.fade = Math.min(1, this.timer / fi);
      if (this.timer >= fi) { this.state = 'walk'; this.fade = 1; }
    }
  }

  /** 回到路径起点（重走）。 */
  resetPath() {
    this.laps = 0;
    this.phase = 0;
    this.travel = 0;
    this.last = undefined;
    this.origin.copy(this.baseOrigin);
  }

  /** 每帧；nowMs 用与 layout.updateFrames 同一个时钟（wall clock，暂停/切后台都不会漂）。
   *  frozen=true（?freeze=1）时不推进时间、不推进路径状态机，姿势停在上一帧 ——
   *  否则出 A/B 对比图时 NPC 还在走/搅锅，"逐像素可比"就不成立。 */
  update(nowMs, frozen = false) {
    const t = nowMs / 1000;
    const dt = (frozen || this.last === undefined) ? 0 : Math.min(0.05, Math.max(0, t - this.last));
    this.last = t;
    if (!frozen) this.time += dt;

    this.sk.reset();
    // 隐身等待期间不要推进相位，否则淡入时人已经走到半路了
    if (this.motion) {
      this.motion.apply(this.sk, this, (frozen || this.state === 'wait') ? 0 : dt);
    }
    this._pathStep(frozen ? 0 : dt);
    this.sk.update();          // FK + 蒙皮矩阵（必须每帧一次，否则摆的姿势不出画面）

    // 位移 → 世界：沿这个人的"前方向"推 uOrigin。
    // 注意用的是 layout 给的**世界**前向（已投影到 UP 平面），不是 rig.json 里的模型空间 up
    // ——2026-11-17 踩过：拿模型空间的 (0,0,1) 去投影世界方向，直接把方向投成零向量，
    // 结果 travel 一直在涨、人却纹丝不动。
    this.origin.copy(this.baseOrigin).addScaledVector(this.fwd, this.travel);
    return this;
  }
}
