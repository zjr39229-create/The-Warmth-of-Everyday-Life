// 候选 B：动作库状态机 + 交叉淡入 + 脚部锁定 IK（"最常见的第一反应"的**做好了的版本**）。
//
// 故意把它做到不耍赖：
//   · 三态 idle / walk / run，带迟滞；
//   · 播放速率 = 指令速度 / 该 clip 的自然速度（保证直线不靠滑步凑速度）；
//   · 状态切换 0.22 s slerp 交叉淡入；
//   · 触地脚锁在世界点（foot lock + 两骨 IK），转向时抵消根节点旋转。
// 这样它的失败只可能来自**结构**：状态是离散的、混合是插值的、速度靠 timeScale 硬凑。
import * as THREE from 'three';
import { Pose, fk } from '../mathpose.js';
import { solveLeg } from '../ik.js';
import { sampleClip, loopDuration, approach, smoothstep, ContactTracker } from '../anim.js';

export class StateMachineCandidate {
  constructor(rt) {
    this.id = 'B';
    this.label = 'B 状态机+淡入+脚锁';
    this.note = '三态交叉淡入、timeScale 跟速、触地脚锁世界点';
    this.rt = rt;
    this.info = rt.info;
    this.pose = new Pose(rt.info);
    this.prevPose = new Pose(rt.info);
    this.tmpPose = new Pose(rt.info);
    this.world = { pos: null, quat: null, mat: null };
    this.rootPos = new THREE.Vector3();
    this.rootYaw = 0;
    this.clips = { ...rt.clips };   // 副本：下面会把 walk/run 换成库里的最近速度档
    // 扩库后：walk/run 变成"按速度选 clip"，等价于把 blendspace 离散化到最近档。
    // 这样就不用靠 timeScale 硬凑速度（那会把步频推到 200+ 或变成慢动作）。
    const lib = rt.library || [];
    const bySpeed = (kind) => lib
      .filter((l) => l.kind === kind && (l.clip.naturalSpeed || 0) > 0.2)
      .map((l) => l.clip)
      .sort((a, b) => a.naturalSpeed - b.naturalSpeed);
    this.libWalk = bySpeed('walk');
    this.libRun = bySpeed('run');
    this.reset();
  }

  reset() {
    this.rootPos.set(0, 0, 0);
    this.rootYaw = 0;
    this.speed = 0;
    this.state = 'idle';
    this.prevState = 'idle';
    this.t = { idle: 0, walk: 0, run: 0 };
    this.fade = 1;               // 1 = 已经淡完
    this.fadeDur = 0.22;
    this.contacts = new ContactTracker();
    this.lock = {
      L: { on: false, target: new THREE.Vector3(), t: 0 },
      R: { on: false, target: new THREE.Vector3(), t: 0 },
    };
    this.contactL = true; this.contactR = true;
    this.sampleState(this.state, this.pose, 0);
    this.prevPose.copyFrom(this.pose);
  }

  get clip() { return this.clips[this.state]; }
  get prevClip() { return this.clips[this.prevState]; }

  sampleState(st, outPose, tOverride) {
    const c = this.clips[st];
    const ld = loopDuration(c);
    const t = (tOverride !== undefined ? tOverride : this.t[st]) % ld;
    sampleClip(c, t, outPose);
    return t;
  }

  update(dt, cmd) {
    const { info, world } = this;
    const S = info.sem;

    // ① 根运动
    this.speed = approach(this.speed, cmd.speed, 2.0 * dt);
    const targetYaw = (cmd.heading ?? 0) * Math.PI / 180;
    const maxTurn = (cmd.turnRate ?? 120) * Math.PI / 180 * dt;
    let dy = targetYaw - this.rootYaw;
    while (dy > Math.PI) dy -= 2 * Math.PI;
    while (dy < -Math.PI) dy += 2 * Math.PI;
    this.rootYaw += Math.max(-maxTurn, Math.min(maxTurn, dy));
    const fwd = new THREE.Vector3(-Math.sin(this.rootYaw), 0, -Math.cos(this.rootYaw));
    this.rootPos.addScaledVector(fwd, this.speed * dt);
    const sp0 = Math.max(0, cmd.speed ?? 0);

    // ①.5 扩库模式：按速度把 walk/run 换成库里最近的档
    const pickNearest = (list, target) => {
      let best = list[0], bd = Infinity;
      for (const cl of list) { const d = Math.abs((cl.naturalSpeed || 0) - target); if (d < bd) { bd = d; best = cl; } }
      return best;
    };
    if (this.libWalk.length) this.clips.walk = pickNearest(this.libWalk, sp0);
    if (this.libRun.length) this.clips.run = pickNearest(this.libRun, sp0);

    // ② 状态选择（迟滞），并按自然速度定 timeScale
    let next = this.state;
    const sp = this.speed;
    if (this.state === 'idle') { if (sp > 0.22) next = sp > 1.95 ? 'run' : 'walk'; }
    else if (this.state === 'walk') { if (sp < 0.15) next = 'idle'; else if (sp > 2.05) next = 'run'; }
    else { if (sp < 1.85) next = sp < 0.15 ? 'idle' : 'walk'; }
    if (next !== this.state) {
      this.prevState = this.state;
      this.state = next;
      this.fade = 0;
      // 把上一状态的时间冻结在切走的那一帧
      this.freezePrev = this.t[this.prevState];
    }
    if (this.fade < 1) this.fade = Math.min(1, this.fade + dt / this.fadeDur);

    // ③ 推进时间
    const c = this.clip;
    let rate = 1;
    if (this.state !== 'idle') {
      const nat = Math.max(0.2, c.naturalSpeed);
      // 扩库后档位很密，速率只做 ±20% 微调，保证步频仍在人区间
      rate = Math.max(0.8, Math.min(1.2, sp / nat));
    }
    this.t[this.state] = (this.t[this.state] + dt * rate) % loopDuration(c);
    if (this.fade < 1) this.t[this.prevState] = (this.t[this.prevState] + dt * rate * 0.5) % loopDuration(this.prevClip);

    // ④ 采样 + 交叉淡入
    this.sampleState(this.state, this.pose);
    if (this.fade < 1) {
      this.sampleState(this.prevState, this.tmpPose, this.freezePrev + this.fade * this.fadeDur * 0.5);
      const u = smoothstep(this.fade);
      const blended = new Pose(info);
      blended.blend(this.tmpPose, this.pose, u);
      this.pose.copyFrom(blended);
    }

    // ⑤ 脚锁：**由库帧的接触相驱动**（不是由抬脚高度驱动）。
    // 原因：脚锁 IK 会把脚钉在地面高度上，如果再用"脚高"判触地，就会永远判成触地（自证循环）。
    fk(info, this.pose, world);
    const ci = ((Math.floor(this.t[this.state] * c.fps) % c.frames.length) + c.frames.length) % c.frames.length;
    const dbContact = { L: !!c.contactL[ci], R: !!c.contactR[ci] };
    const rigYaw = this.rootYaw + (this.rt.modelFlip || 0);
    const Yax = new THREE.Vector3(0, 1, 0);
    for (const side of ['L', 'R']) {
      const fi = side === 'L' ? S.footL : S.footR;
      const L = this.lock[side];
      const grounded = dbContact[side];
      if (grounded && !L.on) {
        L.on = true; L.t = 0;
        L.target.copy(world.pos[fi]).applyAxisAngle(Yax, rigYaw).add(this.rootPos);
      }
      if (!grounded) L.on = false;
      if (L.on) {
        L.t += dt;
        // 锁太久说明该抬脚了：交给 clip
        if (L.t > 0.75) { L.on = false; continue; }
        const lo = L.target.clone().sub(this.rootPos).applyAxisAngle(Yax, -rigYaw);
        const tgt = new THREE.Vector3(lo.x, world.pos[fi].y, lo.z);
        solveLeg(info, this.pose, world, side, tgt, 0, 0.985, null);
      }
    }

    // ⑥ 接触标志（给指标用）：直接用库帧的意图 + 迟滞，保证步频/双支撑可测
    fk(info, this.pose, world);
    this.contactL = this.contacts.update('L', dbContact.L ? 0 : 1, 0.5, 0.2);
    this.contactR = this.contacts.update('R', dbContact.R ? 0 : 1, 0.5, 0.2);
    return {
      pose: this.pose, rootPos: this.rootPos, rootYaw: this.rootYaw,
      contactL: this.contactL, contactR: this.contactR,
      state: this.state, extra: { rate, fade: this.fade },
    };
  }
}







