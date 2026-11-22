// 候选 D：多层动画（blendspace 移动 + 骨骼遮罩上层动作 + 惯性化过渡）。
//
// 这是回答"B 太机械、停下/切换就出戏"的方案：三件事分工——
//   · 移动层：SpeedBlendspace，在相邻速度档之间按相位插值（不再"挑最近一条"）
//   · 过渡层：Inertializer，任何换层/换速度/启停都走惯性化，而不是 0.2 s 淡入淡出
//   · 表演层：骨骼遮罩，上半身换成"看手机 / 煮面 / 吃面"，下半身照常走，切换不重做走路
//
// 与 C（MM）的关系：MM 负责"从大库里挑对的那一段"，D 负责"挑不到时怎么融合"。
// 实际交付里两者可以叠（MM 给下层，遮罩给上层），lab 里先分开测，避免互相干扰。
import * as THREE from 'three';
import { Pose, fk, rotateWorld } from './mathpose.js';
import { solveLeg } from './ik.js';
import { Inertializer, SpeedBlendspace, boneMask, blendMasked } from './layers.js';
import { approach, sampleClip, loopDuration, timeAtPhase } from './anim.js';

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

/** 上层"表演动作"：程序化叠加（相对 idle 基准），名字与时长都是给演出用的。 */
const ACTIONS = {
  none: { dur: 0, build: null },
  phone: {
    dur: 4.0,
    build: (ctx) => {
      const { t } = ctx;
      const s = Math.sin(t * Math.PI * 2 / 4.0);
      const a = ctx.apply;
      a('foreArmR', X, -95 + 4 * s);        // 前臂抬起看手机
      a('armR', X, -18 + 2 * s);
      a('armR', Z, -10);
      a('handR', X, -8);
      a('neck', X, 14 + 1.5 * s);
      a('head', X, 10 + 1.0 * s);
      a('armL', X, -12);                    // 左手自然垂着
    },
  },
  stir: {
    dur: 2.6,
    build: (ctx) => {
      const { t } = ctx;
      const w = t * Math.PI * 2 / 2.6;
      const a = ctx.apply;
      a('armR', X, -42 + 6 * Math.sin(w));
      a('foreArmR', X, -58 + 10 * Math.cos(w));
      a('armR', Z, -6 + 4 * Math.cos(w));
      a('handR', X, -10);
      a('spine1', X, 4);
      a('neck', X, 8);
    },
  },
  eat: {
    dur: 3.2,
    build: (ctx) => {
      const { t } = ctx;
      const u = (t % 1.6) / 1.6;                 // 抬到嘴 → 放下
      const lift = Math.sin(Math.PI * Math.min(1, Math.max(0, u)));
      const a = ctx.apply;
      a('armR', X, -30 - 30 * lift);
      a('foreArmR', X, -40 - 55 * lift);
      a('head', X, 6 + 8 * lift);
      a('neck', X, 4 + 5 * lift);
    },
  },
};

export class LayeredCandidate {
  constructor(rt) {
    this.id = 'D';
    this.label = 'D 多层融合（blendspace+遮罩+惯性）';
    this.note = '移动层 blendspace / 上层遮罩（看手机·煮面·吃面）/ 惯性化过渡';
    this.rt = rt;
    this.info = rt.info;
    this.mask = boneMask(rt.info);
    this.bs = new SpeedBlendspace(rt);
    this.poseA = new Pose(this.info);
    this.poseB = new Pose(this.info);
    this.lower = new Pose(this.info);
    this.upper = new Pose(this.info);
    this.base = new Pose(this.info);
    this.out = new Pose(this.info);
    this.prevOut = new Pose(this.info);
    this.world = { pos: null, quat: null, mat: null };
    this.inert = new Inertializer(this.info, 0.13);
    this.actionWeight = 0;
    this.actionName = 'none';
    this.actionCache = {};              // 动作名 → Pose 帧表（30 fps），避免每帧重算 IK/旋转
    // ── 每个 NPC 的"走姿风格"（同一套 clip，参数不同就走得像不同人）───────────
    // strideBias: >1 = 步幅更大/步频更慢；<1 = 小碎步。lean: 躯干前倾(度)。
    // armSwingAmp: 手臂摆幅倍率。sway: 骨盆左右摆(度)。headDown: 低头(度)。toeOut: 外八(度)。
    this.profile = {
      strideBias: 1.0, lean: 0, armSwingAmp: 1.0, sway: 0,
      headDown: 0, toeOut: 0, bobAmp: 1.0,
    };
    // ── 过渡时长（秒）：都能单独调，方便演出时拧───────────────
    this.timing = { actionIn: 0.3, actionOut: 0.36, gait: 0.2, speedAccel: 2.0, stop: 0.45, stopDecel: 5.0, stopMax: 0.9 };
    // ── 步频/步幅解耦参数（可选）：两者都给了就按它们走，速度 = 步频/60 × 步幅 ──
    //    cadence: 步/分（null=跟随速度自动推断）；stride: 米/步（null=同上）。
    //    物理上 速度 = 步频 × 步幅，所以给定二者速度就定了；反过来只给速度时两者按人默认比例分。
    this.gait = { cadence: null, stride: null };
    // 停步片段（库里 kind='stop'）：停步时播它，比程序化"站定"更像人
    this.stopClips = (rt.library || []).filter((l) => l.kind === 'stop' && l.clip && l.clip.frames.length > 6)
      .map((l) => l.clip).sort((a, b) => (b.naturalSpeed || 0) - (a.naturalSpeed || 0));
    // act1：不预热上层动作（rt.preheatActions=false；代码保留，需要动作时仍可 buildActionCache）
    if (rt.preheatActions !== false) for (const nm of Object.keys(ACTIONS)) { if (nm !== 'none') this.buildActionCache(nm); }
    this.reset();
  }

  reset() {
    this.rootPos = new THREE.Vector3();
    this.rootYaw = 0;
    this.speed = 0;
    this.phase = 0;
    this.actionWeight = 0;
    this.actionTarget = 0;
    this.actionT = 0;
    this.actionName = 'none';
    if (this.rt.base) this.base.copyFrom(this.rt.base);
    this.bs.sample(0.01, 0, this.poseA, this.poseB, this.lower);
    this.out.copyFrom(this.lower);
    this.prevOut.copyFrom(this.lower);
    this.contactL = true; this.contactR = true;
    this.lock = { L: { on: false, target: new THREE.Vector3(), t: 0 }, R: { on: false, target: new THREE.Vector3(), t: 0 } };
    this.lastAction = 'none';
    this.pendingAction = null;
    this.inert.active = false;
    this.dbg = { blends: null };
    // ── 移动状态机 / 停步过渡 ─────────────────────────────
    this.mode = 'idle';                    // idle | move | stop
    this.stopClip = null;
    this.stopV0 = 1;
    this.stopT = 0;
    this.stopPose = new Pose(this.info);   // 停步瞬间冻结的姿势
    this.idleT = 0;                        // idle 呼吸时间
    this.stopFeet = { L: new THREE.Vector3(), R: new THREE.Vector3() };
    this.idlePose = new Pose(this.info);
    // 段间交叉淡入：库里相邻两档切换时（pair 变了）姿势并不连续，硬切会看到手臂 40° 跳
    this.switchFrom = new Pose(this.info);
    this.lowerPrev = new Pose(this.info);
    this.blendTmp = new Pose(this.info);
    this.blendKey = '';
    this.switchT = 1;
    this.switchDur = 0.18;
    this.cycRateSmooth = 1.1;
  }

  /** 预生成上层动作帧表（每次构造只算一次；每帧只做插值，避免每帧 20+ 次 FK）。 */
  buildActionCache(name) {
    if (this.actionCache[name]) return this.actionCache[name];
    const def = ACTIONS[name];
    if (!def || !def.build) { this.actionCache[name] = null; return null; }
    const fps = 30, n = Math.max(2, Math.round(def.dur * fps));
    const frames = [];
    for (let i = 0; i < n; i++) {
      const p = new Pose(this.info);
      p.copyFrom(this.base);
      fk(this.info, p, this.world);
      const fz = this.info.fwdZ || -1;   // 模型前方 z 符号（Xbot=+1）：绕 X 的前后摆动要乘它
    const apply = (bone, axis, deg) => rotateWorld(this.info, p, this.world, bone, axis, deg * fz);
      def.build({ t: i / fps, apply });
      fk(this.info, p, this.world);
      frames.push(p);
    }
    this.actionCache[name] = { frames, fps };
    return this.actionCache[name];
  }

  /** 上层动作叠加：在 idle 基准上做程序化姿态，返回 Pose。 */
  buildUpper(name, t, out) {
    out.copyFrom(this.base);
    const def = ACTIONS[name];
    if (!def || !def.build) return out;
    fk(this.info, out, this.world);
    const apply = (bone, axis, deg) => rotateWorld(this.info, out, this.world, bone, axis, deg);
    def.build({ t, apply });
    fk(this.info, out, this.world);
    return out;
  }

  update(dt, cmd) {
    const { info, world, bs } = this;
    const S = info.sem;
    const Yax = new THREE.Vector3(0, 1, 0);
    const wantSpeed = Math.max(0, cmd.speed ?? 0);

    // ── ① 状态机：idle / move / stop ────────────────────────────────────
    //   stop 是**显式状态**：进入时把两只脚的当前世界位置钉住，身体在它们上方减速站定，
    //   姿势从"停步瞬间的走路姿势"在 timing.stop 内收敛到 idle。这是"逐渐站定"的做法。
    if (this.mode !== 'stop' && wantSpeed < 0.15 && this.speed > 0.25) {
      this.mode = 'stop';
      this.stopT = 0;
      this.stopPose.copyFrom(this.out);
      fk(info, this.out, world);
      const rigYaw0 = this.rootYaw + (this.rt.modelFlip || 0);
      for (const side of ['L', 'R']) {
        const fi = side === 'L' ? S.footL : S.footR;
        const wpos = world.pos[fi].clone().applyAxisAngle(Yax, rigYaw0).add(this.rootPos);
        this.stopFeet[side].copy(wpos);
        this.lock[side].on = true;
        this.lock[side].target.copy(wpos);
        this.lock[side].t = 0;
      }
      this.inert.active = false;
      // 挑停步片段：优先"自然速度 ≥ 当前速度"里最慢的一条（这样是把它**放慢**播，
      // 而不是拿一条快的片段硬减速）；否则取最快的。再算一个播放速率让片段步幅对上当前速度。
      this.stopClip = null;
      this.stopRate = 1;
      this.stopDur = 0.45;
      if (this.stopClips && this.stopClips.length) {
        const v = Math.max(0.35, this.speed);
        const sorted = [...this.stopClips].sort((a, b) => (a.naturalSpeed || 1) - (b.naturalSpeed || 1));
        let pick = sorted[sorted.length - 1];
        for (const c of sorted) { if ((c.naturalSpeed || 1) >= v * 0.95) { pick = c; break; } }
        this.stopClip = pick;
        // 速率：当前速度 / 片段自然速度，限幅 [0.5, 1.15]；慢速停下时会把片段放慢，脚不会大滑
        this.stopRate = Math.max(0.5, Math.min(1.15, v / Math.max(0.4, pick.naturalSpeed || 1)));
        // 时长上限：慢速时把停步片段**截短**播（不然会变成 1.6 s 慢动作），时长由进入速度决定
        const stopMax = this.timing.stopMax || 0.9;
        this.stopDur = Math.min(loopDuration(pick) / this.stopRate, stopMax);
      }
      this.stopV0 = Math.max(0.35, this.speed);
      this.needInert = true;   // 走姿 → 停步片段是一次换层，必须惯性化，否则第一帧会跳
    }
    if (this.mode !== 'move' && wantSpeed >= 0.15) { this.mode = 'move'; this.startT = 0; this.phase = 0; }
    if (this.mode === 'stop' && wantSpeed > 0.25) {
      // 停到一半又要走：惯性化过渡 + 释放旧锁定点（否则脚被钉在停步位置，一起步就拖）
      this.mode = 'move';
      this.needInert = true;
      this.lock.L.on = false; this.lock.R.on = false;
      this.lock.L.w = 0; this.lock.R.w = 0;
    }
    if (this.mode !== 'stop' && wantSpeed >= 0.15) this.mode = 'move';

    // ── ② 根运动：速度跟步态的隐含速度（move），或减速到 0（stop / idle）──
    //   步频/步幅解耦模式（gait.cadence + gait.stride 都给）：速度 = 步频/60 × 步幅。
    const gaitMode = !!(this.gait && this.gait.cadence > 0 && this.gait.stride > 0);
    let targetSpeed = 0;
    if (this.mode === 'move') {
      targetSpeed = gaitMode ? (this.gait.cadence / 60) * this.gait.stride : bs.plan(Math.max(0.2, wantSpeed)).speed;
    }
    if (this.mode === 'stop' && this.stopClip) {
      const dur = Math.max(0.1, this.stopDur || loopDuration(this.stopClip));
      // 片段隐含速度（含放慢后的 rate）与进入速度取小，再线性降到 0 —— 与片段动作同步
      targetSpeed = Math.max(0, this.stopV0 * (1 - Math.min(1, this.stopT / dur)));
    }
    const accel = this.mode === 'stop'
      ? (this.timing.stopDecel || 5.0)
      : (this.timing.speedAccel || 2.0);
    this.speed = approach(this.speed, targetSpeed, accel * dt);
    const targetYaw = (cmd.heading ?? 0) * Math.PI / 180;
    const maxTurn = (cmd.turnRate ?? 120) * Math.PI / 180 * dt;
    let dy = targetYaw - this.rootYaw;
    while (dy > Math.PI) dy -= 2 * Math.PI;
    while (dy < -Math.PI) dy += 2 * Math.PI;
    this.rootYaw += Math.max(-maxTurn, Math.min(maxTurn, dy));
    this.rootPos.addScaledVector(new THREE.Vector3(-Math.sin(this.rootYaw), 0, -Math.cos(this.rootYaw)), this.speed * dt);

    // ── ③ 姿势：move = blendspace（或步频·步幅解耦）；stop = 停步片段/站定过渡；idle = 呼吸 ──
    let hit = null;
    const stopDur = Math.max(0.05, this.timing.stop || 0.45);
    if (this.mode === 'stop') {
      this.stopT += dt;
      const w = Math.min(1, this.stopT / stopDur);
      this.idleT += dt;
      if (bs.idle) sampleClip(bs.idle, this.idleT % loopDuration(bs.idle), this.idlePose);
      else this.idlePose.copyFrom(this.base);
      if (this.stopClip) {
        // 停步片段模式：按 stopRate 放慢/放快播放（让片段步幅对上进入速度），
        // 播完 0.2 s 接到 idle。慢速停下时不再"大滑步"，因为 rate 会把片段放慢。
        const dur = Math.max(0.1, this.stopDur || loopDuration(this.stopClip));
        const rate = this.stopRate || 1;
        const clipT = Math.min(loopDuration(this.stopClip), this.stopT * rate);
        sampleClip(this.stopClip, clipT, this.lower);
        const tail = Math.max(0, Math.min(1, (this.stopT - dur) / 0.2));
        if (tail > 0) {
          // 尾部：把片段末姿势与 idle 混合（sampleClip 已写进 lower，用临时姿势插值）
          this.stopPose.copyFrom(this.lower);
          this.lower.blend(this.stopPose, this.idlePose, tail);
        }
        if (this.stopT >= dur + 0.2 && this.speed < 0.05) { this.mode = 'idle'; this.stopT = 0; this.needInert = true; }
        this.dbg.blends = { cat: 'stopclip', a: this.stopClip.name, b: tail > 0 ? 'idle' : null, t: +tail.toFixed(2), rate: +rate.toFixed(2), speed: this.speed };
      } else {
        this.lower.blend(this.stopPose, this.idlePose, w);
        if (w >= 1 && this.speed < 0.05) { this.mode = 'idle'; this.stopT = 0; this.needInert = true; }
        this.dbg.blends = { cat: 'stop', a: 'stopPose', b: 'idle', t: w, speed: this.speed };
      }
    } else if (this.mode === 'idle') {
      this.idleT += dt;
      if (bs.idle) sampleClip(bs.idle, this.idleT % loopDuration(bs.idle), this.lower);
      else this.lower.copyFrom(this.base);
      this.dbg.blends = { cat: 'idle', a: 'idle', b: 'idle', t: 0, speed: 0 };
      for (const side of ['L', 'R']) this.lock[side].on = false;
    } else if (gaitMode) {
      // 步频/步幅解耦（连续版）：按目标步幅在类别内找**相邻两档**插值，
      // 再用目标步频定速率。这样步幅分辨率从"片段级"变成连续。
      const cat = this.speed >= 1.83 ? bs.run : bs.walk;
      const lists = cat.length ? cat : [...bs.walk, ...bs.run];
      const strideOf = (c) => (c.naturalSpeed || 0) / Math.max(1, (c.cadence || 110) / 60);
      const sorted = [...lists].sort((a, b) => strideOf(a) - strideOf(b));
      let i0 = 0, i1 = 0, ts = 0;
      if (sorted.length > 1) {
        if (this.gait.stride <= strideOf(sorted[0])) { i0 = i1 = 0; }
        else if (this.gait.stride >= strideOf(sorted[sorted.length - 1])) { i0 = i1 = sorted.length - 1; }
        else {
          for (let i = 0; i < sorted.length - 1; i++) {
            const s0 = strideOf(sorted[i]), s1 = strideOf(sorted[i + 1]);
            if (this.gait.stride >= s0 && this.gait.stride <= s1) {
              i0 = i; i1 = i + 1; ts = (this.gait.stride - s0) / Math.max(1e-6, s1 - s0); break;
            }
          }
        }
      }
      const ca = sorted[i0], cb = sorted[i1];
      sampleClip(ca, timeAtPhase(ca, this.phase), this.poseA);
      if (i1 === i0) this.lower.copyFrom(this.poseA);
      else { sampleClip(cb, timeAtPhase(cb, this.phase), this.poseB); this.lower.blend(this.poseA, this.poseB, ts); }
      const cadBlend = ((ca.cadence || 110) + ((cb.cadence || ca.cadence || 110) - (ca.cadence || 110)) * ts);
      const rate = Math.max(0.4, Math.min(2.2, this.gait.cadence / Math.max(30, cadBlend)));
      const loopBlend = loopDuration(ca) + (loopDuration(cb) - loopDuration(ca)) * ts;
      this.phase = (this.phase + dt * (1 / loopBlend) * rate) % 1;
      hit = {
        cat: 'gait', a: ca.name, b: cb.name, t: +ts.toFixed(2), rate,
        cadence: cadBlend * rate, speed: this.speed,
        stride: strideOf(ca) + (strideOf(cb) - strideOf(ca)) * ts,
      };
      this.dbg.blends = hit;
      applyGaitStyle(this.lower, this.info, this.profile, this.phase);
    } else {
      hit = bs.sample(Math.max(0.2, this.speed), this.phase, this.poseA, this.poseB, this.lower);
      this.dbg.blends = hit;
      // 起步淡入：从 idle 站姿平滑过渡到步态（相位已归 0 = 左脚触地），避免第一步"抽"一下
      this.startT = (this.startT || 0) + dt;
      if (this.startT < 0.25) {
        const w = Math.min(1, this.startT / 0.25);
        const s = w * w * (3 - 2 * w);
        const startBase = this.poseB;
        if (bs.idle) sampleClip(bs.idle, this.idleT % loopDuration(bs.idle), startBase);
        else startBase.copyFrom(this.base);
        this.lower.blend(startBase, this.lower, 0.25 + 0.75 * s);
      }
      // 相位推进要和**实际速度**一致：加速/减速过程中根速度滞后于片段隐含速度，
      // 相位若仍按片段速率推进会"人慢脚快"→ 滑步（实测起步 740 mm/s）
      const speedRatio = Math.max(0.35, Math.min(1.15, this.speed / Math.max(0.2, hit.speed || this.speed)));
      const cycRate = ((hit.cycleRate || 1.1) / Math.max(0.5, this.profile.strideBias)) * speedRatio;
      this.phase = (this.phase + dt * cycRate) % 1;
      applyGaitStyle(this.lower, this.info, this.profile, this.phase);
    }
    // 段间交叉淡入 + 相位速率低通：这是"慢慢改速度/单独调步频步幅时卡顿"的根因
    //  —— blendspace 的相邻档组合（pair）一变，姿势（尤其手臂相位）并不连续。
    {
      const b = this.dbg.blends;
      const key = b ? `${b.cat || ''}|${b.a || ''}|${b.b || ''}` : '';
      if (this.blendKey && key !== this.blendKey && this.mode === 'move') {
        this.switchT = 0;
        this.switchFrom.copyFrom(this.lowerPrev);
      }
      this.blendKey = key;
      this.switchT = Math.min(this.switchT + dt, 10);
      if (this.switchT < this.switchDur) {
        const u = this.switchT / this.switchDur;
        const s = u * u * (3 - 2 * u);
        this.blendTmp.blend(this.switchFrom, this.lower, s);
        this.lower.copyFrom(this.blendTmp);
      }
      this.lowerPrev.copyFrom(this.lower);
    }
    if (this.mode !== 'idle' && this.mode !== 'stop') applyGaitStyle(this.lower, this.info, this.profile, this.phase);

    // ③ 上层表演层：先淡出旧动作，再淡入新动作（不在权重 1 时硬切，否则那 1–2 帧必 pop）
    const wantAction = cmd.action || 'none';
    if (wantAction !== this.actionName && wantAction !== this.pendingAction) {
      this.pendingAction = wantAction;      // 先记下，等当前层淡到 0 再换
    }
    if (this.pendingAction != null && this.actionWeight <= 0.02) {
      this.actionName = this.pendingAction;
      this.pendingAction = null;
      this.actionT = 0;
      this.actionTarget = this.actionName === 'none' ? 0 : 1;
    }
    if (this.pendingAction != null) this.actionTarget = 0;   // 淡出中
    this.actionT += dt;
    // 层权重用 **smoothstep** 而不是线性逼近：线性在起止两端速度最快，
    // 手臂放下那一下会"啪"（实测峰值 ×3.5 走路基线）。smoothstep 两端导数为 0，峰值降一半以上。
    if (this.actionTarget !== this._wTarget) {
      this._wTarget = this.actionTarget;
      this._wFrom = this.actionWeight;
      this._wT = 0;
      this._wDur = Math.max(0.05, this.actionTarget > this._wFrom ? this.timing.actionIn : this.timing.actionOut);
    }
    this._wT = Math.min(this._wDur, this._wT + dt);
    {
      const u = this._wDur > 0 ? this._wT / this._wDur : 1;
      const s = u * u * (3 - 2 * u);           // smoothstep
      this.actionWeight = this._wFrom + (this._wTarget - this._wFrom) * s;
      if (u >= 1) this.actionWeight = this._wTarget;
    }

    if (this.actionWeight > 1e-3 && ACTIONS[this.actionName] && ACTIONS[this.actionName].build) {
      const cache = this.buildActionCache(this.actionName);
      if (cache) {
        const x = ((this.actionT * cache.fps) % cache.frames.length + cache.frames.length) % cache.frames.length;
        const i0 = Math.floor(x), i1 = (i0 + 1) % cache.frames.length;
        this.upper.blend(cache.frames[i0], cache.frames[i1], x - i0);
      } else {
        this.buildUpper(this.actionName, this.actionT, this.upper);
      }
      blendMasked(this.lower, this.upper, this.mask, this.actionWeight, this.out);
    } else {
      this.out.copyFrom(this.lower);
    }

    // ④ 惯性化过渡：任何换层/换速/换步态类别造成的姿势跳变都用偏移衰减吃掉
    //  · 起步（idle→move）
    //  · walk↔run 类别切换（两条 clip 的接触事件不同源，硬切会看到手臂/T-pose 闪一下）
    if (this.wasIdle && this.speed > 0.25) this.startBlend = true;
    const catNow = this.dbg.blends ? this.dbg.blends.cat : this.lastCat;
    if (catNow && this.lastCat && catNow !== this.lastCat && this.mode === 'move') this.startBlend = true;
    if (catNow) this.lastCat = catNow;
    if (this.startBlend || this.needInert) { this.inert.transition(this.prevOut, this.out); this.startBlend = false; this.needInert = false; }
    this.wasIdle = this.speed <= 0.2;
    this.inert.apply(this.out, dt);

    // ⑤ 脚锁：move = 按接触相锁单脚；stop = 双脚钉在停步点；idle = 不锁
    fk(info, this.out, world);
    const rigYaw = this.rootYaw + (this.rt.modelFlip || 0);
    if (this.mode === 'move' || (this.mode === 'stop' && this.stopClip)) {
      // 停步片段模式也要锁脚：片段自己的接触相决定哪只脚在地上，锁住水平位置才不滑
      for (const side of ['L', 'R']) {
        const fi = side === 'L' ? S.footL : S.footR;
        const grounded = this.contactOf(side);
        const L = this.lock[side];
        if (grounded && !L.on) {
          L.on = true; L.t = 0; L.w = 0;
          L.target.copy(world.pos[fi]).applyAxisAngle(Yax, rigYaw).add(this.rootPos);
        }
        // 锁定权重渐变：接触开始时从"跟随片段"淡入到"钉住"，接触结束时淡出——
        // 硬进硬出会在触地/离地那一帧让腿"啪"一下（实测单帧可达 30–40°）
        // 只在**接地时**做淡入（避免触地那一帧弹）；离地立刻停止解算，否则会把脚往回拽（滑步）
        if (grounded) L.w = approach(L.w || 0, 1, dt / 0.08);
        else { L.w = 0; L.on = false; }
        if (L.on) {
          L.t += dt;
          if (L.t > 0.75 && !grounded) { L.on = false; continue; }
          const lo = L.target.clone().sub(this.rootPos).applyAxisAngle(Yax, -rigYaw);
          const tgt = new THREE.Vector3(lo.x, world.pos[fi].y, lo.z);
          if (L.w < 0.999) tgt.lerp(world.pos[fi], 1 - L.w);
          // maxReach 收到 0.96：腿保持微屈，避免伸到极限时膝盖"啪"一下弹直（单帧 30–40°）
          let over = solveLeg(info, this.out, world, side, tgt, 0, 0.96, null);
          if (over > 0.004) {
            // 够不到：把锁定点朝身体收一点（而不是让膝盖弹直），下一帧起就在可达范围内
            const back = L.target.clone().sub(this.rootPos);
            const len = back.length();
            if (len > 1e-3) {
              back.multiplyScalar(Math.max(0.2, (len - over * 1.05) / len));
              L.target.copy(this.rootPos).add(back);
            }
            const lo2 = L.target.clone().sub(this.rootPos).applyAxisAngle(Yax, -rigYaw);
            const tgt2 = new THREE.Vector3(lo2.x, world.pos[fi].y, lo2.z);
            over = solveLeg(info, this.out, world, side, tgt2, 0, 0.96, null);
          }
        }
      }
    } else if (this.mode === 'stop' && !this.stopClip) {
      // 双脚钉住：身体在它们上方减速，脚不滑，姿势收敛到站姿
      for (const side of ['L', 'R']) {
        const fi = side === 'L' ? S.footL : S.footR;
        if (this.speed < 0.03 && this.stopT > (this.timing.stop || 0.45)) continue;
        const lo = this.stopFeet[side].clone().sub(this.rootPos).applyAxisAngle(Yax, -rigYaw);
        const tgt = new THREE.Vector3(lo.x, world.pos[fi].y, lo.z);
        solveLeg(info, this.out, world, side, tgt, 0, 0.985, null);
      }
    }
    fk(info, this.out, world);
    // 腿骨限幅：把 IK 偶发的 20–40° 单帧跳变压成 ≤14°/帧
    clampLegJump(info, this.out, this.prevOut, 14);
    fk(info, this.out, world);
    this.prevOut.copyFrom(this.out);

    const stateMotion = this.mode === 'stop' ? 'stopping' : this.mode === 'idle' ? 'idle'
      : (Math.abs(this.speed) < 1.7 ? 'walk' : 'run');
    return {
      pose: this.out, rootPos: this.rootPos, rootYaw: this.rootYaw,
      contactL: this.contactOf('L'),
      contactR: this.contactOf('R'),
      state: stateMotion + (this.actionName !== 'none' ? '+' + this.actionName : ''),
      extra: {
        mode: this.mode, action: this.actionName, actionWeight: +this.actionWeight.toFixed(2),
        blend: this.dbg.blends ? [this.dbg.blends.a, this.dbg.blends.b, +this.dbg.blends.t.toFixed(2)] : null,
        cat: this.dbg.blends ? this.dbg.blends.cat : null,
        cadence: this.dbg.blends && this.dbg.blends.cadence ? Math.round(this.dbg.blends.cadence) : null,
        speed: +this.speed.toFixed(2),
        inertActive: this.inert.active,
      },
    };
  }

  /** 接触相：用 blendspace 命中帧的接触数组（按相位取最近帧） */
  contactOf(side) {
    // 停步片段模式：用停步片段自己的接触相
    if (this.mode === 'stop' && this.stopClip) {
      const arr0 = side === 'L' ? this.stopClip.contactL : this.stopClip.contactR;
      if (!arr0) return false;
      const t = Math.min(loopDuration(this.stopClip), this.stopT * (this.stopRate || 1));
      const i = Math.max(0, Math.min(arr0.length - 1, Math.round(t * this.stopClip.fps)));
      return !!arr0[i];
    }
    const hit = this.dbg.blends;
    if (!hit) return false;
    const clip = this.bs.clips.find((c) => c.name === hit.a) || this.bs.clips[0];
    if (!clip || !clip.contactL) return false;
    const arr = side === 'L' ? clip.contactL : clip.contactR;
    const i = Math.max(0, Math.min(arr.length - 1, Math.round(timeAtPhase(clip, this.phase) * clip.fps)));
    return !!arr[i];
  }
}




const _tmpQ = new THREE.Quaternion();
/** 走姿风格：在已混合好的姿态上做**局部**微调（不进 IK、不改脚底位置）。
 *  同一套 clip 配不同参数，就是"不同的人"：老人小碎步、赶路人前倾大摆臂、服务员外八。
 *  profile 字段：strideBias(步幅倍率) / lean(躯干前倾°) / armSwingAmp(摆臂倍率) /
 *  sway(骨盆左右摆°) / headDown(低头°) / toeOut(外八°) / bobAmp(骨盆起伏倍率) */
export function applyGaitStyle(pose, info, prof, phase) {
  if (!prof) return pose;
  const S = info.sem;
  const fz = info.fwdZ || -1;
  const w = phase * Math.PI * 2;
  const add = (idx, axis, deg) => {
    if (idx == null || idx < 0 || !deg) return;
    _tmpQ.setFromAxisAngle(axis, deg * Math.PI / 180);
    pose.getQ(idx, _q1);
    pose.setQ(idx, _q1.multiply(_tmpQ));
  };
  if (prof.lean) { add(S.spine, X, prof.lean * fz); add(S.chest, X, prof.lean * 0.5 * fz); }
  if (prof.headDown) { add(S.neck, X, prof.headDown * 0.5 * fz); add(S.head, X, prof.headDown * 0.5 * fz); }
  if (prof.sway) add(S.hips, Y, prof.sway * Math.sin(w) * 0.5);
  if (prof.armSwingAmp !== 1) add(S.armL, X, (prof.armSwingAmp - 1) * 18 * Math.sin(w) * fz);
  if (prof.armSwingAmp !== 1) add(S.armR, X, -(prof.armSwingAmp - 1) * 18 * Math.sin(w) * fz);
  if (prof.toeOut) { add(S.footL, Y, prof.toeOut); add(S.footR, Y, -prof.toeOut); }
  if (prof.bobAmp !== 1) pose.hipsPos.y += (prof.bobAmp - 1) * 0.012 * Math.sin(2 * w);
  return pose;
}























const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
/** 腿骨单帧角度限幅：脚锁 IK 在某些帧会解出 20–40° 的瞬跳（够不到/极点退化），
 *  人眼看就是"膝盖抽一下"。这里只对腿骨做限幅（14°/帧 ≈ 820°/s，跑步也不会被削），
 *  其他骨骼不动 —— 比通篇平滑更不容易糊掉动作。 */
export function clampLegJump(info, out, prev, maxDeg = 14) {
  const S = info.sem;
  // 分档限幅：腿（IK 解的）14°，臂/前臂 18°，手 22°——极端骨骼要保住快动作，
  // 只掐"单帧瞬跳"这种毛刺（修前 handR 在跑速换段处会单帧跳 22°）。
  const groups = [
    [[S.upLegL, S.upLegR, S.legL, S.legR, S.footL, S.footR], maxDeg],
    [[S.armL, S.armR, S.foreArmL, S.foreArmR], 18],
    [[S.handL, S.handR], 22],
  ];
  for (const [list, lim] of groups) clampGroup(out, prev, list.filter((i) => i != null && i >= 0), lim);
}

function clampGroup(out, prev, idx, maxDeg) {
  const maxRad = maxDeg * Math.PI / 180;
  for (const bi of idx) {
    const o = bi * 4;
    _qa.set(out.q[o], out.q[o + 1], out.q[o + 2], out.q[o + 3]);
    _qb.set(prev.q[o], prev.q[o + 1], prev.q[o + 2], prev.q[o + 3]);
    const dot = Math.min(1, Math.abs(_qa.x * _qb.x + _qa.y * _qb.y + _qa.z * _qb.z + _qa.w * _qb.w));
    const ang = 2 * Math.acos(dot);
    if (ang > maxRad) {
      const t = maxRad / ang;
      _qb.slerp(_qa, t);
      out.setQ(bi, _qb);
    }
  }
}



