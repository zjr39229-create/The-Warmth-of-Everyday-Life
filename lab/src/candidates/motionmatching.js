// 候选 C：Motion Matching（数据驱动检索）—— 本 lab 主张的主方案。
//
// 原理（Clavet 2018 / UE5 GASP 同构）：
//   1) 把动作库每个采样帧的"未来轨迹 + 过去轨迹 + 双脚位置/速度 + 髋速度"拼成特征向量；
//   2) 运行时按**指令**造一个"期望特征"（我要以 1.4 m/s 朝前走 0.6 s 会到哪）；
//   3) 在库里找最近的一帧，从那一帧接着播；换帧时用 0.16 s 的姿势插值过渡；
//   4) 库里的帧自带真实体重转移/跟趾滚动/摆臂耦合——所以**不需要**任何正弦参数。
//
// 与 B 的根本区别：状态不是离散的，速度不是 timeScale 硬凑的，切换不是"淡入淡出"而是
// 检索到"当前处境最像的那一帧"。这就是它能同时吃下 变速 + 转向 + 启停 的原因。
import * as THREE from 'three';
import { Pose, fk } from '../mathpose.js';
import { solveLeg } from '../ik.js';
import { sampleClip, loopDuration, ContactTracker } from '../anim.js';

const RATES = [0.7, 0.85, 1.0, 1.15, 1.3];
// 每条 clip 允许的时间缩放范围。范围给太宽会造出"慢动作跑"（高抬膝 + 低步频），
// 那是假步态，检索会自己钻进去（2026-11-20 实测：cmd 1.38 锁进 run@0.7）。
const CLIP_RATES = { walk: [0.85, 1.0, 1.15], run: [1.0, 1.08, 1.16], idle: [1] };
const FUT = [0.2, 0.4, 0.6];
const PAST = [-0.2, -0.4];

// 特征权重（每一项都按身高归一，再乘权重）
const W = {
  fut: 1.0, past: 0.6, footPos: 0.9, footVel: 0.25, hipsVel: 0.4, speed: 0.9, phase: 0.12, phaseAlign: 0.25,
};
const BIAS_CONTINUE = 0.02;    // 偏好"继续播下一帧"，避免无意义跳帧

export class MotionMatchingCandidate {
  constructor(rt) {
    this.id = 'C';
    this.label = 'C Motion Matching';
    this.note = '特征检索 + 惯性过渡 + 脚锁；库 = walk/run/idle × 5 档速度';
    this.rt = rt;
    this.info = rt.info;
    this.H = rt.char.entry.height || 1.8;
    this.fdir = (rt.info.fwdZ || -1);      // 模型空间前方向的 z 符号
    this.mflip = -this.fdir;               // 世界(内部) ↔ 模型空间 的 z/x 翻号
    this.pose = new Pose(rt.info);
    this.prevPose = new Pose(rt.info);
    this.blendPose = new Pose(rt.info);
    this.world = { pos: null, quat: null, mat: null };
    this.rootPos = new THREE.Vector3();
    this.rootYaw = 0;
    this.db = this.buildDB();
    this.reset();
  }

  buildDB() {
    const rt = this.rt;
    const H = this.H;
    const entries = [];
    const hasExtra = !!rt.hasExtraClips;
    // 库 = 3 条内置 clip（+ 外部 CMU 重定向包）。
    // 有外部库时**不再做速率变形**：真实片段已经覆盖了不同速度，变形只会把步频-步长关系打乱。
    const lib = (rt.library && rt.library.length) ? rt.library
      : [{ clip: rt.clips.walk, kind: 'walk' }, { clip: rt.clips.run, kind: 'run' }, { clip: rt.clips.idle, kind: 'idle' }].filter((x) => x.clip);
    for (const item of lib) {
      const clip = item.clip;
      const name = item.kind;
      if (!clip || !clip.frames || clip.frames.length < 2) continue;
      const nF = clip.frames.length;
      const loopN = Math.max(1, nF - 1);              // 首尾同帧
      const rates = hasExtra ? [1] : (CLIP_RATES[name] || RATES.slice(1, 4));
      for (const rate of rates) {
        const speed = (clip.naturalSpeed || 0) * rate;
        for (let i = 0; i < loopN; i++) {
          const fut = new Float32Array(FUT.length * 2);
          const past = new Float32Array(PAST.length * 2);
          for (let k = 0; k < FUT.length; k++) {
            fut[k * 2] = 0; fut[k * 2 + 1] = this.fdir * speed * FUT[k];   // 沿模型空间前方
          }
          for (let k = 0; k < PAST.length; k++) {
            past[k * 2] = 0; past[k * 2 + 1] = this.fdir * speed * PAST[k];
          }
          entries.push({
            clip, name, clipName: clip.name, rate, speed,
            i, n: loopN,
            fut, past,
            phase: (clip.phase ? clip.phase[i] : 0),
            footRel: new Float32Array([clip.footRel[i * 4], clip.footRel[i * 4 + 1], clip.footRel[i * 4 + 2], clip.footRel[i * 4 + 3]]),
            footVel: new Float32Array([clip.footVel[i * 4] * rate * clip.fps, clip.footVel[i * 4 + 1] * rate * clip.fps,
              clip.footVel[i * 4 + 2] * rate * clip.fps, clip.footVel[i * 4 + 3] * rate * clip.fps]),
            hipsVel: new Float32Array([0, this.fdir * speed]),
          });
        }
      }
    }
    // 预归一到"身高单位"，检索时只做差方
    for (const e of entries) {
      for (let k = 0; k < e.fut.length; k++) e.fut[k] /= H;
      for (let k = 0; k < e.past.length; k++) e.past[k] /= H;
      for (let k = 0; k < e.footRel.length; k++) e.footRel[k] /= H;
      for (let k = 0; k < e.footVel.length; k++) e.footVel[k] *= Math.sqrt(1 / H) / 1.0;
      for (let k = 0; k < e.hipsVel.length; k++) e.hipsVel[k] *= Math.sqrt(1 / H);
    }
    return entries;
  }

  reset() {
    this.rootPos.set(0, 0, 0);
    this.rootYaw = 0;
    this.speed = 0;
    this.cur = this.db.find((e) => e.name === 'idle') || this.db[0];
    this.prev = this.cur;
    this.curFrame = this.cur.i;
    this.blend = 1;
    this.blendDur = 0.16;
    this.searchAcc = 0;
    this.dwell = 0;
    this.rateSel = null;
    this.rateSelAcc = 0;
    this.contactL = true; this.contactR = true;
    this.hipVelWorld = new THREE.Vector3();
    this.contacts = new ContactTracker();
    this.lock = { L: { on: false, target: new THREE.Vector3(), t: 0 }, R: { on: false, target: new THREE.Vector3(), t: 0 } };
    this.jumps = 0;
    this.searchMs = 0;
    this.samplePose(this.pose, 0);
    this.prevPose.copyFrom(this.pose);
  }

  samplePose(out, tOffset) {
    const c = this.cur.clip;
    const ld = loopDuration(c);
    const t = (((this.curFrame / c.fps) + (tOffset || 0)) % ld + ld) % ld;
    sampleClip(c, t, out);
    return out;
  }

  /** 按指令造期望特征（局部系：前方 -Z，右 +X）。 */
  buildQuery(cmd, dt) {
    const H = this.H;
    const sp = cmd.speed;
    const yawNow = this.rootYaw;
    const targetYaw = (cmd.heading ?? 0) * Math.PI / 180;
    const maxTurn = (cmd.turnRate ?? 120) * Math.PI / 180;
    const fut = new Float32Array(FUT.length * 2);
    const past = new Float32Array(PAST.length * 2);
    // 朝向误差按 maxTurn 限速收敛，积分位置
    let px = 0, pz = 0;
    const tsp = 0.08;
    for (let k = 0; k < FUT.length; k++) {
      let tt = 0, x = 0, z = 0;
      while (tt < FUT[k] - 1e-6) {
        const stepT = Math.min(tsp, FUT[k] - tt);
        tt += stepT;
        let dh = targetYaw - yawNow;
        dh = ((dh + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
        const yawT = yawNow + Math.sign(dh) * Math.min(Math.abs(dh), maxTurn * tt);
        const rel = yawT - yawNow;
        x += -Math.sin(rel) * sp * stepT;
        z += -Math.cos(rel) * sp * stepT;
      }
      fut[k * 2] = this.mflip * x / H; fut[k * 2 + 1] = this.mflip * z / H;
    }
    for (let k = 0; k < PAST.length; k++) {
      past[k * 2] = 0; past[k * 2 + 1] = this.mflip * (-sp * PAST[k]) / H;
    }
    // 脚/髋的当前状态：从实际姿态取（这也是 MM 的做法）
    fk(this.rt.info, this.pose, this.world);
    const S = this.rt.info.sem;
    const h = this.world.pos[S.hips];
    const fl = this.world.pos[S.footL], fr = this.world.pos[S.footR];
    const footRel = new Float32Array([(fl.x - h.x) / H, (fl.z - h.z) / H, (fr.x - h.x) / H, (fr.z - h.z) / H]);
    const footVel = this.cur.footVel; // 用当前库帧的速度近似
    // 髋的"期望"速度（不是实际速度）—— 用实际速度会让 idle 帧因为"我现在确实不动"而永远胜出，
    // 人就永远起不来步（这是上一版 jumps=0 的根因之一）。
    const hipsVel = new Float32Array([0, this.mflip * (-sp) * Math.sqrt(1 / H)]);
    const curPhase = this.cur.clip && this.cur.clip.phase
      ? this.cur.clip.phase[Math.min(this.cur.clip.phase.length - 1, Math.max(0, Math.round(this.curFrame)))]
      : 0;
    return { fut, past, footRel, footVel, hipsVel, speed: sp, phase: curPhase };
  }

  /** 暴力检索（库小；生产可换 KD-tree/PCA，见报告 §性能）。
   *  速度带门控：只在"速度接近指令"的库里挑。没有这道门，检索会被脚部特征带偏，
   *  以 1.38 m/s 走着走着会锁进 run 帧（实测 2026-11-20：state 全程 run、滑步 257 mm/s）。 */
  search(q) {
    const t0 = performance.now();
    let best = this.cur, bestCost = Infinity, bestIdx = -1;
    let near = null, nearCost = Infinity;          // 相位不远的候选（可安全跳）
    let contCost = Infinity, contEntry = null;
    const db = this.db;
    const band = this.rt.hasExtraClips
      ? (q.speed < 0.25 ? 0.2 : Math.max(0.18, 0.14 * q.speed))
      : (q.speed < 0.25 ? 0.25 : Math.max(0.25, 0.18 * q.speed));
    // 速度带兜底：如果带内一个候选都没有（库覆盖不到的慢/快速度），就放宽到"最接近的那一簇"。
    // 不放宽会退化成"没有候选可用、原地播 idle 却还在往前走"——那是纯滑步。
    let bandEff = band;
    if (this.rateSel != null) {
      let minD = Infinity;
      for (const e of db) {
          if (this.rateSel != null && e.rate !== this.rateSel && e.name !== 'idle') continue;
        minD = Math.min(minD, Math.abs(e.speed - q.speed));
      }
      if (minD > bandEff) bandEff = minD + 0.05;
    }
    const curI = this.cur.i, curN = this.cur.n;
    for (let k = 0; k < db.length; k++) {
      const e = db[k];
      if (this.rateSel != null && e.rate !== this.rateSel && e.name !== 'idle') continue;
      if (this.allowedKinds && !this.allowedKinds.has(e.name)) continue;
      if (this.rt.hasExtraClips && !this.allowCross && e.clip !== this.cur.clip) continue;
      if (Math.abs(e.speed - q.speed) > bandEff) continue;
      let c = 0;
      for (let j = 0; j < e.fut.length; j++) { const d = e.fut[j] - q.fut[j]; c += W.fut * d * d; }
      for (let j = 0; j < e.past.length; j++) { const d = e.past[j] - q.past[j]; c += W.past * d * d; }
      for (let j = 0; j < 4; j++) { const d = e.footRel[j] - q.footRel[j]; c += W.footPos * d * d; }
      for (let j = 0; j < 4; j++) { const d = e.footVel[j] - q.footVel[j]; c += W.footVel * d * d; }
      for (let j = 0; j < 2; j++) { const d = e.hipsVel[j] - q.hipsVel[j]; c += W.hipsVel * d * d; }
      // 期望速度项：没有这一项，库里的 idle 帧会因为脚不动而永远赢，人就原地站着。
      const dsp = e.speed - q.speed; c += W.speed * dsp * dsp;
      // 识别"顺播下一帧"这一项：它是免费的（不跳帧、无过渡），必须拿它当基准
      const isCont = e.clip === this.cur.clip && e.rate === this.cur.rate && e.i === (curI + 1) % curN;
      if (isCont) { contCost = c; contEntry = e; }
      // 跨 clip 换段的相位对齐代价：禁止'跳到半个周期之外'（这是中速段不稳的根因）
      if (this.rt.hasExtraClips && e.clip !== this.cur.clip) {
        let dp = Math.abs((e.phase || 0) - (q.phase || 0));
        if (dp > 0.5) dp = 1 - dp;
        c += W.phaseAlign * dp;
      }
      if (e === this.cur) c -= BIAS_CONTINUE;
      // 分两级：相位相近的直接竞争；相位远（>4 帧）的必须**明显更好**才允许跳。
      let dphi = 0;
      if (e.clip === this.cur.clip) {
        dphi = Math.min(Math.abs(e.i - (curI + 1)) % curN, curN - Math.abs(e.i - (curI + 1)) % curN);
      } else dphi = 99;
      if (dphi <= 4 && c < nearCost) { nearCost = c; near = e; }
      if (c < bestCost) { bestCost = c; best = e; bestIdx = k; }
    }
    this.searchMs = performance.now() - t0;
    return { best, bestCost, near, nearCost, contCost, contEntry };
  }

  update(dt, cmd) {
    const { info, world } = this;
    const S = info.sem;

    // ① 根运动速度：跟**指令**速度（限加速度），不跟当前库帧速度。
    //    MM 的库帧只决定"姿势怎么摆"，位移由控制器给 —— 否则换帧瞬间速度会跳变，
    //    脚上就会出现几十厘米/秒的滑步（2026-11-20 实测 284→改善）。
    // 外部库模式：根速度跟**选中片段的真实速度**（离散档位），否则 cmd 与片段速度的差
    // 会全部变成脚滑（实测 1.4 m/s 时滑移 216–243 mm/s）。基础模式仍跟指令。
    const targetSpeed = this.rt.hasExtraClips ? Math.max(0, this.cur.speed || 0) : Math.max(0, cmd.speed ?? 0);
    this.speed = this.speed < targetSpeed ? Math.min(targetSpeed, this.speed + 2.2 * dt) : Math.max(targetSpeed, this.speed - 2.2 * dt);
    const targetYaw = (cmd.heading ?? 0) * Math.PI / 180;
    const maxTurn = (cmd.turnRate ?? 120) * Math.PI / 180 * dt;
    let dy = targetYaw - this.rootYaw;
    while (dy > Math.PI) dy -= 2 * Math.PI;
    while (dy < -Math.PI) dy += 2 * Math.PI;
    const applied = Math.max(-maxTurn, Math.min(maxTurn, dy));
    this.rootYaw += applied;
    const fwd = new THREE.Vector3(-Math.sin(this.rootYaw), 0, -Math.cos(this.rootYaw));
    const prevPos = this.rootPos.clone();
    this.rootPos.addScaledVector(fwd, this.speed * dt);
    this.hipVelWorld.copy(this.rootPos).sub(prevPos).divideScalar(Math.max(1e-4, dt));

    // ② 先定播放速率（0.5 s 一次），再在该速率的子库里检索。
    //    为什么不让检索自由挑速率：cmd 1.4 m/s 时 0.85/1.0/1.15 三档都落在速度带里，
    //    检索会在三档间来回跳，相位被加速、步频虚高（实测 165 步/分、滑步 471 mm/s）。
    //    这也是"库里速度档少"时的标准折中：速率锁外圈，检索只在姿势空间里挑。
    this.rateSelAcc += dt;
    if (this.rt.hasExtraClips) {
      // 外部库模式：库里就是真实速度档，速率固定 1.0。
      // 但**要按"当前处境"限类**：直走时只允许 walk/run/idle，转向时才放 turn 进来，
      // 停下时才放 stop —— 否则 25 条库里那些 turn/stop 片段会因为姿势相似被误选，
      // 表现就是"直走却出现 193 步/分"（2026-11-20 实测）。
      this.rateSel = 1; this.clipSel = null;
      let dh = ((cmd.heading ?? 0) * Math.PI / 180) - this.rootYaw;
      while (dh > Math.PI) dh -= 2 * Math.PI;
      while (dh < -Math.PI) dh += 2 * Math.PI;
      const headingErrDeg = Math.abs(dh) * 180 / Math.PI;
      const sp = cmd.speed ?? 0;
      this.allowedKinds = new Set(['idle', 'walk', 'run']);
      if (headingErrDeg > 12) this.allowedKinds.add('turn');
      if (sp < 0.35) this.allowedKinds.add('stop');
      // 跨 clip 换段门控：只有速度档明显变了、或当前 clip 已不合处境时才允许跨。
      // 不门控会频繁跨 clip 跳段，而 clip 之间的相位没有对齐 → 步频被推高（实测 215）。
      this.allowCross = Math.abs(sp - (this.cur.speed || 0)) > 0.2 || !this.allowedKinds.has(this.cur.name);
    } else if (this.rateSelAcc >= 0.5 && this.db.length) {
      this.rateSelAcc = 0;
      const sp = Math.max(0, cmd.speed ?? 0);
      let bestRate = null, bestD = Infinity;
      for (const e of this.db) {
        if (e.name !== 'walk' && e.name !== 'run') continue;
        const d = Math.abs(e.speed - sp);
        if (d < bestD) { bestD = d; bestRate = e.rate; }
      }
      this.rateSel = bestRate;
    }
    this.searchAcc += dt;
    this.dwell += dt;
    if (this.searchAcc >= 0.10 && this.dwell >= 0.16) {
      this.searchAcc = 0;
      const q = this.buildQuery(cmd, dt);
      const { best, bestCost, near, nearCost, contCost } = this.search(q);
      // 关键区分：best 就是"顺播下一帧"时**不算换帧**——只是把索引对齐到整数帧，
      // 不起过渡、不计 jump、不重置 dwell。早期版本把它当换帧，于是每 0.1 s 就起一次
      // 0.16 s 的混合，姿势被反复平均掉 → 滑步 370 mm/s、步频虚高（2026-11-20 定位）。
      const contNext = best.clip === this.cur.clip && best.rate === this.cur.rate
        && best.i === (this.cur.i + 1) % this.cur.n;
      const MARGIN = 0.02;
      const better = !contNext && best !== this.cur
        && !(contCost < Infinity && bestCost > contCost - MARGIN);
      // 规则（稳定版）：
      //  · 同 clip 内只允许"近距离修正"（相位 ≤4 帧）；远相位跳帧会给 S1 直走凭空加速；
      //  · 换 clip / 换速率（idle→walk、walk→run、启停）才允许大跳 —— 这正是 MM 该做的事。
      const sameClip = best.clip === this.cur.clip && best.rate === this.cur.rate;
      const pick = sameClip ? (near && near !== this.cur ? near : null) : best;
      const allow = better && pick;
      if (contNext) {
        this.cur = best;            // 静默对齐，不混合
      } else if (allow) {
        this.prev = this.cur;
        this.cur = pick;
        this.blend = 0;
        this.curFrame = pick.i;
        this.jumps++;
        this.dwell = 0;
      }
    }

    // ③ 沿当前库帧往前走（播放速度 = 该帧 rate）
    const c = this.cur.clip;
    this.curFrame += dt * c.fps * this.cur.rate;
    if (this.curFrame >= this.cur.n) this.curFrame -= this.cur.n;

    // ④ 取姿势 + 过渡
    this.samplePose(this.pose, 0);
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / this.blendDur);
      const u = this.blend * this.blend * (3 - 2 * this.blend);
      this.blendPose.blend(this.prevPose, this.pose, u);
      this.pose.copyFrom(this.blendPose);
    }
    this.prevPose.copyFrom(this.pose);

    // ⑤ 脚锁（与 B 同一套；MM 本身已大幅降低滑步，脚锁处理转向/换帧残差）
    // 接触相由**当前库帧**决定（不是由抬脚高度）——否则脚锁把脚钉在地上后，自证"永远触地"。
    fk(info, this.pose, world);
    const Y = new THREE.Vector3(0, 1, 0);
    const rigYaw = this.rootYaw + (this.rt.modelFlip || 0);
    const di = ((Math.round(this.curFrame) % this.cur.n) + this.cur.n) % this.cur.n;
    const dbContact = { L: !!c.contactL[di], R: !!c.contactR[di] };
    let lockedN = 0, overMax = 0;
    for (const side of ['L', 'R']) {
      const fi = side === 'L' ? S.footL : S.footR;
      const L = this.lock[side];
      const grounded = dbContact[side];
      if (grounded && !L.on) {
        L.on = true; L.t = 0;
        L.target.copy(world.pos[fi]).applyAxisAngle(Y, rigYaw).add(this.rootPos);
      }
      if (!grounded) L.on = false;
      if (L.on) {
        L.t += dt;
        if (L.t > 0.75) { L.on = false; continue; }
        lockedN++;
        const lo = L.target.clone().sub(this.rootPos).applyAxisAngle(Y, -rigYaw);
        const tgt = new THREE.Vector3(lo.x, world.pos[fi].y, lo.z);
        const ov = solveLeg(info, this.pose, world, side, tgt, 0, 0.985, null);
        overMax = Math.max(overMax, ov);
      }
    }

    fk(info, this.pose, world);
    this.contactL = this.contacts.update('L', dbContact.L ? 0 : 1, 0.5, 0.2);
    this.contactR = this.contacts.update('R', dbContact.R ? 0 : 1, 0.5, 0.2);
    return {
      pose: this.pose, rootPos: this.rootPos, rootYaw: this.rootYaw,
      contactL: this.contactL, contactR: this.contactR,
      state: this.cur.name,
      extra: { dbSize: this.db.length, jumps: this.jumps, searchMs: this.searchMs, speed: this.speed, from: this.cur.name, lockedN, rate: this.cur.rate, rateSel: this.rateSel, overMax: +overMax.toFixed(3) },
    };
  }
}
























