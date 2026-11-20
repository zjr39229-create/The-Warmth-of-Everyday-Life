// 动画融合的三个基本件（游戏引擎里都是标配，我们之前一个都没有）：
//   ① Inertializer —— 惯性化过渡：换动作时不起"淡入淡出"，而是把旧姿势与新姿势的差
//      当成一个会衰减的偏移，指数收敛掉。这是消灭"切换瞬间出戏/弹跳"的关键（UE 的
//      Inertialization、Unity 的 Kinematica 都用这套）。
//   ② SpeedBlendspace —— 一维速度混合：相邻两档按相位同步采样后插值。
//      它解决"离散档位之间没有过渡"，也顺带解决"档位稀疏导致速度差变脚滑"。
//   ③ BoneMask —— 骨骼遮罩：下半身（髋/腿/脚）用走路，上半身（脊柱上段/颈/头/肩/臂/手）
//      换成"看手机/煮面"这类动作，且切换时不重做走路。
import * as THREE from 'three';
import { sampleClip, loopDuration, timeAtPhase } from '../anim.js';

const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qi = new THREE.Quaternion();

/** 惯性化过渡。用法：transition(旧姿势, 目标姿势) → 每帧 apply(目标姿势, dt) 后取偏移混合结果。 */
export class Inertializer {
  constructor(info, tau = 0.13) {
    this.info = info;
    this.n = info.n;
    this.tau = tau;                       // 收敛时间常数（人眼舒服区 0.1–0.2 s）
    this.active = false;
    this.off = new Float32Array(this.n * 4);   // 局部四元数偏移
    this.t = 0;
  }

  /** 以此刻的输出姿势为"旧姿势"，向 newPose 起一次惯性过渡。 */
  transition(prevPose, newPose) {
    const n = this.n;
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      _q1.set(prevPose.q[o], prevPose.q[o + 1], prevPose.q[o + 2], prevPose.q[o + 3]);   // 旧
      _q2.set(newPose.q[o], newPose.q[o + 1], newPose.q[o + 2], newPose.q[o + 3]);      // 新
      _qi.copy(_q2).invert().multiply(_q1);                                             // 偏移 = 旧 * 新⁻¹
      this.off[o] = _qi.x; this.off[o + 1] = _qi.y; this.off[o + 2] = _qi.z; this.off[o + 3] = _qi.w;
    }
    this.active = true;
    this.t = 0;
  }

  /** 把偏移衰减一步，并写进 target（就地修改）。返回是否还在过渡中。 */
  apply(target, dt) {
    if (!this.active) return false;
    this.t += dt;
    const k = Math.exp(-dt / this.tau);       // 每帧保留比例
    let maxAng = 0;
    for (let i = 0; i < this.n; i++) {
      const o = i * 4;
      _q1.set(this.off[o], this.off[o + 1], this.off[o + 2], this.off[o + 3]);
      if (Math.abs(_q1.w) < 0.99999) {
        _qi.identity();
        _q1.slerp(_qi, 1 - k);
        maxAng = Math.max(maxAng, 2 * Math.acos(Math.min(1, Math.abs(_q1.w))) * 180 / Math.PI);
      }
      this.off[o] = _q1.x; this.off[o + 1] = _q1.y; this.off[o + 2] = _q1.z; this.off[o + 3] = _q1.w;
      // 输出 = 偏移 * 目标
      _q2.set(target.q[o], target.q[o + 1], target.q[o + 2], target.q[o + 3]);
      _q1.multiply(_q2);
      target.setQ(i, _q1);
    }
    if (maxAng < 0.3 || this.t > 1.0) this.active = false;
    return this.active;
  }
}

/** 一维速度 blendspace（按步态类别分区，不跨类别混合）。
 *
 *  设计要点（都是踩过坑换来的）：
 *  ① **walk / run 分两个区**：跨类别在同相位线性混合会出现"T-pose 闪现"（两条 clip 的
 *     接触事件与相位不同源），所以只在各自类别内插值，类别切换交给惯性化过渡。
 *  ② **速率（rate）承担速度差**：同一类别内挑"最接近的档"，再用 rate ∈ [0.8, 1.2] 微调，
 *     根速度 = 档位自然速度 × rate。这样低/高速端不会因为"没有对应档"而滑步。
 *  ③ 相位查表：`clip.phaseTable`（240 格）由 anim.js 预生成，避免运行期线性扫描与 NaN。
 */
export class SpeedBlendspace {
  constructor(rt) {
    const ent = (rt.library || []).filter((l) => (l.kind === 'walk' || l.kind === 'run') && (l.clip.naturalSpeed || 0) > 0.2);
    const all = ent.map((l) => l.clip);
    const fallback = rt.clips.walk ? [rt.clips.walk] : [];
    const src = all.length ? all : fallback;
    const kindOf = new Map(ent.map((l) => [l.clip, l.kind]));
    this.walk = src.filter((c) => (kindOf.get(c) || 'walk') === 'walk').sort((a, b) => a.naturalSpeed - b.naturalSpeed);
    this.run = src.filter((c) => kindOf.get(c) === 'run').sort((a, b) => a.naturalSpeed - b.naturalSpeed);
    if (!this.run.length) this.run = this.walk.slice(-1);            // 没跑片段就用最快走
    if (!this.walk.length) this.walk = [src[0]];
    this.idle = rt.clips.idle || null;
    this.hit = null;
  }
  get clips() { return [...this.walk, ...this.run]; }
  get empty() { return !this.walk.length; }

  /** 选类别 + 档位 + 速率。返回 {cat, base, rate, speed, cadence, cycleRate} */
  plan(speed) {
    const cat = speed >= 1.83 ? 'run' : 'walk';
    const list = cat === 'run' ? this.run : this.walk;
    let base = list[0], bd = Infinity;
    for (const c of list) { const d = Math.abs((c.naturalSpeed || 0) - speed); if (d < bd) { bd = d; base = c; } }
    const nat = Math.max(0.2, base.naturalSpeed || 1.2);
    const rate = Math.max(0.8, Math.min(1.25, speed / nat));
    return {
      cat, base, rate,
      speed: nat * rate,
      cadence: (base.cadence || 110) * rate,
      cycleRate: (1 / loopDuration(base)) * rate,
    };
  }

  /** 采样：只在一个类别内部做"相邻档插值"，并把 rate 作用到相位与根速度上。 */
  sample(speed, phase, poseA, poseB, outPose) {
    const p = this.plan(speed);
    const list = p.cat === 'run' ? this.run : this.walk;
    // 类别内相邻两档（按自然速度）
    let i0 = 0, i1 = 0, t = 0;
    if (list.length > 1) {
      for (let i = 0; i < list.length - 1; i++) {
        const a = list[i].naturalSpeed || 0, b = list[i + 1].naturalSpeed || 0;
        if (speed >= a && speed <= b) {
          i0 = i; i1 = i + 1;
          t = (speed - a) / Math.max(1e-6, b - a);
          break;
        }
      }
      if (speed > (list[list.length - 1].naturalSpeed || 0)) { i0 = i1 = list.length - 1; }
    }
    const a = list[i0], b = list[i1];
    const ph = ((phase % 1) + 1) % 1;
    sampleClip(a, timeAtPhase(a, ph), poseA);
    if (i1 === i0) outPose.copyFrom(poseA);
    else { sampleClip(b, timeAtPhase(b, ph), poseB); outPose.blend(poseA, poseB, t); }
    const natA = a.naturalSpeed || 1, natB = b.naturalSpeed || natA;
    const rateA = Math.max(0.8, Math.min(1.25, speed / natA));
    const rateB = Math.max(0.8, Math.min(1.25, speed / natB));
    this.hit = {
      cat: p.cat, a: a.name, b: b.name, t,
      baseSpeed: natA + (natB - natA) * t,
      rate: rateA + (rateB - rateA) * t,
      speed: (natA + (natB - natA) * t) * (rateA + (rateB - rateA) * t),
      cadence: ((a.cadence || 110) + ((b.cadence || a.cadence || 110) - (a.cadence || 110)) * t) * (rateA + (rateB - rateA) * t),
      cycleRate: (1 / loopDuration(a) + (1 / loopDuration(b) - 1 / loopDuration(a)) * t) * (rateA + (rateB - rateA) * t),
    };
    return this.hit;
  }
}

/** 骨骼遮罩：默认"上半身"。用归一化骨名匹配，兼容 mixamorig 前缀。 */
export const UPPER_MASK = new Set([
  'spine1', 'spine2', 'neck', 'head',
  'leftshoulder', 'leftarm', 'leftforearm', 'lefthand',
  'rightshoulder', 'rightarm', 'rightforearm', 'righthand',
]);
/** 下半身 = 其余（髋/脊柱根/腿/脚/趾），动作层不许碰。 */
export function boneMask(info) {
  const mask = new Uint8Array(info.n);
  for (let i = 0; i < info.n; i++) {
    const nm = String(info.bones[i].name).toLowerCase().replace(/^mixamorig[:_]?/, '').replace(/[:_\s]/g, '');
    mask[i] = UPPER_MASK.has(nm) ? 1 : 0;
  }
  return mask;
}

/** 把上层姿势按遮罩混进下层（w = 0 全是下层，w = 1 全是上层）。 */
export function blendMasked(lower, upper, mask, w, out) {
  out.copyFrom(lower);
  if (w <= 0) return out;
  for (let i = 0; i < lower.n; i++) {
    if (!mask[i]) continue;
    const o = i * 4;
    _q1.set(lower.q[o], lower.q[o + 1], lower.q[o + 2], lower.q[o + 3]);
    _q2.set(upper.q[o], upper.q[o + 1], upper.q[o + 2], upper.q[o + 3]);
    _q1.slerp(_q2, w);
    out.setQ(i, _q1);
  }
  return out;
}


/** 相位 → clip 内帧号（clip.phase 是单调递增的相位标签，用它反查，别用"相位×时长"近似）。 */
export function frameAtPhase(clip, p) {
  const ph0 = ((p % 1) + 1) % 1;
  if (!Number.isFinite(ph0)) return 0;
  if (clip.phaseTable) {
    const key = Math.round(ph0 * 240) % 240;
    return clip.phaseTable[key];
  }
  const ph = clip.phase;
  if (!ph || !ph.length) return Math.round(((p % 1) + 1) % 1 * Math.max(0, clip.frames.length - 1));
  const loopN = Math.max(1, clip.frames.length - 1);
  // 缓存：相位量化到 1/240（步态相位不需要更细），每 clip 一份，避免每帧线性扫几百帧
  const key = Math.round((((p % 1) + 1) % 1) * 240) % 240;
  clip._phaseCache = clip._phaseCache || new Int16Array(240).fill(-1);
  if (clip._phaseCache[key] >= 0) return clip._phaseCache[key];
  let target = ((p % 1) + 1) % 1;
  // 找最近的相位（线性扫，帧数 ≤ 600，代价可忽略）
  let best = 0, bd = Infinity;
  for (let i = 0; i < loopN; i++) {
    let d = Math.abs(ph[i] - target);
    if (d > 0.5) d = 1 - d;
    if (d < bd) { bd = d; best = i; }
  }
  clip._phaseCache[key] = best;
  return best;
}








