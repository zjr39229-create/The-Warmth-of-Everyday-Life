// 走路（真人片段版）：`motion.name = "gait"`。
//
// 与 walk.js（正弦步态）的关系：**并存**，由 props 里的 name 决定用哪个；
// `?gait=old` 可以把所有 NPC 强制切回旧实现做 A/B。旧的那个一个字节都没改。
//
// 数据流向（和 zzh-lab 的候选 B 同构，但换成我们的 22 骨 / 模型空间）：
//   片段包（data/clips）里存的是**相对各自 rest 的模型空间旋转增量** Δ 和归一化髋位移；
//   这里每帧做三件事：
//     ① 按相位采样 Δ（帧间 slerp）→ w_target = Δ · w_rest → 局部 = w_parent⁻¹ · w_target
//     ② 髋的水平位移按**本具骨架的腿长**缩放（所以矮的人步幅自动小、频率不变）
//     ③ **逐帧贴地**：把"当前最低的脚（踝/趾）"压回它在 rest 里的高度 —— 竖直方向不抄片段的曲线，
//        而是由支撑腿的膝盖角反推。这样骨盆起伏是"骨头算出来的"，不是另一条正弦。
//
// 为什么不直接用 walk.js 的 40 个参数：正弦步态在机制上到不了人的关节幅度
// （摆臂 7–12° vs 人 25–40°、髋肩 3–4° vs 6–12°、膝范围 28° vs 55–70°），
// 调参调不出来；这里全部来自 mocap（见 README §步态与真人片段）。
import * as THREE from 'three';
import { gaitPack, pickClip } from '../gaitdb.js';
import { FootLock } from '../footlock.js';
import { solveArm } from '../ik.js';

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

const DEFAULTS = {
  clip: 'cmu_slowwalk_16_33',  // 慢走 0.69 m/s / 87 步/分（最接近我们的 0.74）
  speed: 0.74,                 // m/s，沿 path 推的速度
  rate: null,                  // 播放倍率；null = speed / 片段自然速度
  strideBias: 1.0,             // >1 步幅更大/步频更慢
  lean: 0,                     // 上身前倾（度）
  armSwingAmp: 1.0,            // 摆臂倍率（1 = 片段原样）
  sway: 0,                     // 骨盆左右摆（度）
  headDown: 0,                 // 低头（度）
  toeOut: 0,                   // 外八（度）
  groundRef: 1,                // 1 = 逐帧贴地（关掉就完全信片段的竖直曲线）
  groundSmooth: 0.05,          // 贴地修正的平滑时间（秒）。0 = 不平滑（会有逐帧跳变）
  toeLen: 0,                   // 虚拟趾尖长度（米）。0 = 自动按 0.185·腿长；<0 = 关
  // 走路时把手插兜（0 = 关）。和 loiter 的同名参数同义，可以直接把那边的一组抄过来。
  pocketW: 0, pocketFwd: 0.075, pocketUp: -0.255, pocketSide: 0.1, pocketBend: 6,
  groundMaxStep: 0.003,       // 贴地修正每帧最多变多少米（兜底，避免残留台阶）
  blend: 0.3,                  // 起步/淡入时从 rest 混到步态的时长（秒）
  // ---- 脚锁（见 rig/footlock.js）----
  // ★ 2026-11-21 **默认关**。开了之后每只脚触地的瞬间身体会"顿一下"（用户当场发现），
  //   量出来是根速度在 −0.5 … +2.9 m/s 之间来回抽（标称 0.98），原因见 footlock.js 头注释：
  //   一维的根位移**没法同时满足两只脚**，换脚那一刻的修正是跳变的。想再试就把它打开，
  //   但先读那段注释 —— 正确做法是速度级（把根速度平滑地拉到支撑脚速度），不是位置级。
  footLock: 0,
  lockEase: 0.08,              // 进出接触相的权重过渡时长（秒）
  // ---- 三态（idle ↔ move ↔ stop，2026-11-21）----
  // 库里现成有两条停步片段（cmu_stop_16_34 0.86 m/s、cmu_stop_16_08 1.09 m/s，一次性、不循环），
  // 它们就是"走路 → 站定"的完整过渡。停步阶段把姿态源从步态片段**交叉淡化**到停步片段，
  // 同时根速度按 smoothstep 收到 0（速度与相位依然同源，所以停的过程脚不打滑）。
  stopClip: '',                // 空 = 自动按当前速度挑最接近的停步片段
  // 停步**时长**不在这里：它属于路径（`path.stop`），因为 instance 要提前按它算"提前多久开始停"。
  // 不写 path.stop 时默认 = 停步片段自己的长度（约 2.2 s），见 stopDuration()。
  stopBlend: 0.25,             // 步态 → 停步片段的交叉淡化时长（秒）
  // ---- 回环接缝（2026-11-21）----
  // 库里每条片段的首尾差（index.json 的 seamDeg）在 6°–20° 之间，播到相位 1→0 会跳一下：
  // 奶奶的左脚踝实测**单帧抬高 97 mm**（每 2 s 一次）。开着就把这点误差按相位摊到整个循环上
  // （见 _seamCorr 的注释），接缝两侧同值 → 不跳。false = 回退到"按数据原样播"。
  seamFix: true,
};

const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
const _qw = new THREE.Quaternion(), _lq = new THREE.Quaternion();
const _qdA = new THREE.Quaternion(), _qdB = new THREE.Quaternion();   // 两条片段的采样（交叉淡化用）
const _qdC = new THREE.Quaternion();                                  // 回环接缝修正用
const _v = new THREE.Vector3(), _vA = new THREE.Vector3(), _vB = new THREE.Vector3();
const _vt = new THREE.Vector3(), _vp = new THREE.Vector3();   // 虚拟趾尖 / 插兜目标
const IDENT = new THREE.Quaternion();

const lerp = (a, b, t) => a + (b - a) * t;

export class GaitMotion {
  constructor(params = {}) {
    this.name = 'gait';
    this.p = { ...DEFAULTS, ...params };
    this._w = 0;                 // 起停混合权重（0 = rest，1 = 全步态）
  }

  enter(sk, inst) {
    this._prep(sk);
    inst.phase = 0;
    inst.speed = this.p.speed;
    this._w = 0;
  }

  /** 每具骨架一份缓存：骨名→片段骨号、rest 世界朝向、腿长、脚底基准高度。 */
  _prep(sk) {
    const pack = gaitPack();
    if (!pack) return null;
    if (sk.__gait && sk.__gait.pack === pack) return sk.__gait;
    const names = pack.boneNames;
    const map = new Int16Array(sk.n).fill(-1);
    for (let i = 0; i < sk.n; i++) {
      const b = names.indexOf(sk.names[i]);
      if (b >= 0) map[i] = b;
    }
    const restW = [];
    for (let i = 0; i < sk.n; i++) restW.push(sk.restWorldQ[i] ? sk.restWorldQ[i].clone() : new THREE.Quaternion());
    const hips = sk.bone('Hips');
    const ankleZ = sk.rig && Number.isFinite(sk.rig.ankleZ) ? sk.rig.ankleZ : 0.1;
    const hipsZ = hips >= 0 ? sk.pos(hips, new THREE.Vector3()).z : 1;
    const legLen = Math.max(0.3, hipsZ - ankleZ);
    // 脚底基准：rest 里"最低的那个脚骨"的高度。
    // ★ 2026-11-21：另外记下**每根脚骨各自的 rest 高度**（feetRest）。贴地不能用
    //   `min(原始 z) - 单一 groundRef` —— 那个 min 几乎永远落在**趾关节**上，而趾关节是
    //   "踝高 − 0.14·sin(足部俯仰)"，俯仰一摆它就快速上下，于是身体被逼着跟着抽。
    //   正确的量是"每根骨比自己 rest 低了多少"，取最深的那一根（= 最深穿透）。
    const feet = ['Foot.L', 'Foot.R', 'Toe.L', 'Toe.R'].map((n) => sk.bone(n)).filter((i) => i >= 0);
    let groundRef = 0;
    let feetRest = [];
    if (feet.length) {
      let mn = Infinity;
      for (const i of feet) mn = Math.min(mn, sk.pos(i, new THREE.Vector3()).z);
      groundRef = mn;
      feetRest = feet.map((i) => sk.pos(i, new THREE.Vector3()).z);
    }
    // ★ 2026-11-21：20 骨资产（橙袄姑娘那一类）**没有 Toe**，脚掌滚不起来，贴地只能按踝高钉
    //   —— 离地那一刻脚趾会插进地面（脚长 0.13 m、俯仰 25° 时约 4–6 cm）。
    //   这里合成一个"虚拟趾尖"：脚踝 + 脚长、压到**鞋底高度**（所以它的参考高度是 0 而不是踝高），
    //   跟着 Foot 骨的世界朝向一起转。贴地时把它也算进"最深穿透"，等于让脚掌会滚。
    //   只在真的没有 Toe 骨时才建，22 骨的资产一个字节都不受影响。
    const toePts = [];
    const hasToe = ['Toe.L', 'Toe.R'].some((n) => sk.bone(n) >= 0);
    const toeLenCfg = Number.isFinite(this.p.toeLen) ? this.p.toeLen : 0;   // _prep 里没有 p，只有 this.p
    const toeLen = toeLenCfg < 0 ? 0 : (toeLenCfg > 0 ? toeLenCfg : 0.185 * legLen);
    if (!hasToe && toeLen > 1e-4) {
      for (const side of ['L', 'R']) {
        const fi = sk.bone('Foot.' + side);
        if (fi < 0) continue;
        // rest 世界里"脚踝 → 趾尖、再压到鞋底"的偏移：(0, −toeLen, −ankleZ)
        // 换到这根骨自己的局部坐标系（运行时用它的世界朝向一转就对了）
        const rq = sk.worldQuat(fi, new THREE.Quaternion()).invert();
        const off = new THREE.Vector3(0, -toeLen, -(Number.isFinite(ankleZ) ? ankleZ : 0.1)).applyQuaternion(rq);
        toePts.push({ bone: fi, local: off, rest: 0 });
      }
    }
    // 手臂段用"方向"驱动（见 tools/retarget_cmu_act2.py 里 ARMS 的注释）：
    // 目标骨架的 rest 上臂方向和片段的 rest 差 60° 以上，四元数增量会把手转飞。
    const dirBones = pack.clips && Object.values(pack.clips)[0]
      ? (Object.values(pack.clips)[0].dirBones || []) : [];
    const arm = new Int16Array(sk.n).fill(-1);
    const restDir = [], restLocal = [];
    for (let i = 0; i < sk.n; i++) {
      restDir.push(new THREE.Vector3(0, 0, -1));
      restLocal.push(new THREE.Quaternion());
      const pi = sk.parent[i];
      if (pi >= 0) restLocal[i].copy(restW[pi]).invert().multiply(restW[i]);
    }
    for (let k = 0; k < dirBones.length; k++) {
      const i = sk.bone(dirBones[k]);
      if (i < 0) continue;
      arm[i] = k;
      // rest 方向 = 指向子骨（上臂→前臂、前臂→手）
      const childName = dirBones[k].startsWith('UpperArm')
        ? dirBones[k].replace('UpperArm', 'LowerArm') : dirBones[k].replace('LowerArm', 'Hand');
      const c = sk.bone(childName);
      if (c >= 0) restDir[i].copy(sk.pos(c, new THREE.Vector3())).sub(sk.pos(i, new THREE.Vector3())).normalize();
    }
    // 手：不在方向表里也不该用增量（T-pose 的手朝向是"顺着小臂"，我们的手也差不多），
    // 直接继承父骨的局部 rest，避免又转飞一次。
    const inherit = new Uint8Array(sk.n);
    for (const n of ['Hand.L', 'Hand.R']) { const i = sk.bone(n); if (i >= 0) inherit[i] = 1; }
    sk.__gait = { pack, map, restW, hips, legLen, groundRef, feet, feetRest, toePts, arm, restDir, restLocal, inherit, B: names.length };
    return sk.__gait;
  }

  /** 风格微调：给某根骨在**模型空间**里再叠一个旋转。
   *  ⚠ 必须**沿骨链累加**：这里的 w_target 是"世界朝向"，给 Spine 转了 6°，Chest/Neck/Head
   *  也得跟着转，否则只是把 Chest 的局部角度抵掉、上身一点没动。
   *  默认值全 0 / 1 → 这条路径完全空转，姿势就是 mocap 原样。 */
  _styleInto(sk, phase) {
    const p = this.p;
    const st = this._st || (this._st = []);
    for (let i = 0; i < sk.n; i++) st[i] = null;
    const w = phase * Math.PI * 2;
    const put = (name, axis, deg) => {
      const i = sk.bone(name);
      if (i < 0 || !deg) return;
      const q = new THREE.Quaternion().setFromAxisAngle(axis, deg * Math.PI / 180);
      st[i] = st[i] ? st[i].multiply(q) : q;
    };
    if (p.lean) put('Spine', X, p.lean);
    if (p.headDown) put('Neck', X, p.headDown * 0.55);
    if (p.sway) put('Hips', Z, p.sway * Math.sin(w) * 0.5);
    if (p.toeOut) { put('Foot.L', Z, p.toeOut); put('Foot.R', Z, -p.toeOut); }
    if (p.armSwingAmp !== 1) {
      const a = (p.armSwingAmp - 1) * 18 * Math.sin(w);
      put('UpperArm.L', X, a);
      put('UpperArm.R', X, -a);
    }
    return st;
  }

  /** 实测"这条片段在这具骨架上"的支撑脚后移速度（m/s，rate = 1）。
   *
   *  为什么必须实测：我们的骨架和 xbot 腿长比例不同，重定向只保住**关节角**，
   *  步幅会按腿长缩水（实测 leqian 的支撑脚只有 0.40 m/s，而片段自身是 0.69）。
   *  根速度若照 prop 里写的 0.74 走，差值全部变成脚往前滑 —— 这就是用户报的"静止态滑步"。
   *  做法：把整条 clip 逐帧 FK 一遍，用片段自己的 contact 相量"支撑脚在模型空间的后移"。
   *  每具骨架 × 每条片段只算一次（进 enter 时），之后每帧零成本。 */
  _stanceSpeed(sk, g, clip) {
    if (!clip) return 0.7;
    g._speedCache = g._speedCache || {};
    const hit = g._speedCache[clip.name];
    if (hit !== undefined) return hit;
    const feet = ['Foot.L', 'Foot.R'].map((n) => sk.bone(n)).filter((i) => i >= 0);
    const nF = clip.nFrames, B = g.B;
    const fL = sk.bone('Foot.L'), fR = sk.bone('Foot.R');
    const dt = 1 / (clip.fps || 30);
    const ys = { L: new Float32Array(nF), R: new Float32Array(nF) };
    const qSave = sk.q.map((q) => q.clone());
    const wqTmp = [];
    for (let i = 0; i < sk.n; i++) wqTmp[i] = new THREE.Quaternion();
    for (let f = 0; f < nF; f++) {
      const x = (f / Math.max(1, nF - 1)) * (nF - 1);
      const i0 = Math.floor(x), i1 = Math.min(nF - 1, i0 + 1), u = x - i0;
      for (let i = 0; i < sk.n; i++) {
        const b = g.map[i];
        if (b < 0) { sk.q[i].copy(sk.restQ[i]); continue; }
        const o0 = (i0 * B + b) * 4, o1 = (i1 * B + b) * 4;
        _qa.set(clip.q[o0], clip.q[o0 + 1], clip.q[o0 + 2], clip.q[o0 + 3]);
        if (i1 !== i0) {
          _qb.set(clip.q[o1], clip.q[o1 + 1], clip.q[o1 + 2], clip.q[o1 + 3]);
          _qa.slerp(_qb, u);
        }
        _qw.copy(_qa).multiply(g.restW[i]);
        const pi = sk.parent[i];
        if (pi >= 0) { _lq.copy(wqTmp[pi]).invert().multiply(_qw); sk.q[i].copy(_lq); }
        else sk.q[i].copy(_qw);
        wqTmp[i].copy(_qw);   // ⚠ 必须 copy：存引用会被下一次迭代覆盖（第一次就是这么错的）
      }
      // 髋的水平位移也算进"脚在模型空间的位置"：它是身体左右摆，脚会跟着动，
      // 漏掉这一段实测速度会偏低 ~15%（第一版就漏了，运行时才暴露成 160 mm/s 残滑）。
      if (g.hips >= 0) {
        sk.p[g.hips].set(
          sk.restP[g.hips].x + lerp(clip.hips[i0 * 3], clip.hips[i1 * 3], u) * g.legLen,
          sk.restP[g.hips].y + lerp(clip.hips[i0 * 3 + 1], clip.hips[i1 * 3 + 1], u) * g.legLen,
          sk.restP[g.hips].z,
        );
      }
      sk.update();
      if (fL >= 0) ys.L[f] = sk.world[fL].elements[13];
      if (fR >= 0) ys.R[f] = sk.world[fR].elements[13];
    }
    for (let i = 0; i < sk.n; i++) sk.q[i].copy(qSave[i]);
    sk.update();
    const meas = (arr, k, ysarr) => {
      let sum = 0, n = 0;
      for (let f = 1; f < nF; f++) {
        if (arr && arr[f] && arr[f - 1]) { sum += (ysarr[f] - ysarr[f - 1]) / dt; n++; }
      }
      return n ? sum / n : 0;
    };
    const vL = meas(clip.contactL, 0, ys.L);
    const vR = meas(clip.contactR, 0, ys.R);
    const vals = [vL, vR].filter((v) => v > 0.05);
    const v = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : (clip.naturalSpeed || 0.7);
    g._speedCache[clip.name] = v;
    console.log(`[gait] ${clip.name} 在 ${sk.names[g.hips] || '?'} 这具上实测支撑脚 ${v.toFixed(2)} m/s（片段自身 ${(clip.naturalSpeed || 0).toFixed(2)}）`);
    return v;
  }

  /** 采样第 i 根骨的**世界增量** Δ（模型空间，已乘 rest；含手臂方向分支）。
   *  x = 归一化相位（0..1）。两条片段（步态 / 停步）都用它采，然后 slerp 交叉淡化 ——
   *  能这么做的前提就是这套数据存的是"相对各自 rest 的增量"，两条片段的 Δ 在同一空间里。 */
  _deltaInto(g, clip, x, i, out) {
    const nF = clip.nFrames, B = g.B;
    const xi = Math.min(nF - 1, Math.max(0, x));
    const i0 = Math.floor(xi), i1 = Math.min(nF - 1, i0 + 1), u = xi - i0;
    const b = g.map[i], k = g.arm[i];
    if (k >= 0 && clip.dir) {
      const d0 = (i0 * 4 + k) * 3, d1 = (i1 * 4 + k) * 3;
      _vA.set(clip.dir[d0], clip.dir[d0 + 1], clip.dir[d0 + 2]);
      if (i1 !== i0) {
        _vB.set(clip.dir[d1], clip.dir[d1 + 1], clip.dir[d1 + 2]);
        _vA.lerp(_vB, u);
      }
      if (_vA.lengthSq() < 1e-8) _vA.copy(g.restDir[i]);
      _vA.normalize();
      _qa.setFromUnitVectors(g.restDir[i], _vA);
      return out.copy(_qa).multiply(g.restW[i]);
    }
    if (b < 0) return out.copy(g.restW[i]);
    const o0 = (i0 * B + b) * 4, o1 = (i1 * B + b) * 4;
    _qa.set(clip.q[o0], clip.q[o0 + 1], clip.q[o0 + 2], clip.q[o0 + 3]);
    if (i1 !== i0) {
      _qb.set(clip.q[o1], clip.q[o1 + 1], clip.q[o1 + 2], clip.q[o1 + 3]);
      _qa.slerp(_qb, u);
    }
    return out.copy(_qa).multiply(g.restW[i]);       // Δ · rest
  }

  /** 回环接缝修正（2026-11-21）：库里的片段**首尾并不严格相接**（index.json 里每条都带
   *  `seamDeg`，奶奶用的 16_33 是 9.1°、乐谦 02_02 13.8°、黑袄 07_01 19.5°）。
   *  播到相位 1→0 那一帧姿态会跳一下 —— 实测奶奶的左脚踝**单帧抬高 97 mm**（每 2 s 一次），
   *  看着就是"走路绊了一下"。这是数据问题（重定向后首尾没对齐），不是姿势代码的问题。
   *
   *  做法：把接缝误差**摊到整个循环上**，而不是在接缝处硬掰：
   *     Q(φ) = Δ(φ) · slerp(I, C, φ),  C = Δ(1)⁻¹ · Δ(0)
   *  于是 φ=0 处不偏（= Δ(0)），φ→1 处正好补到 Δ(0) —— 接缝两侧同值，连续。
   *  代价是整段姿态被"慢慢拧"最多 seamDeg 度（每帧 0.1° 级别，看不出来），换来没有跳变。
   *
   *  为什么不在接缝处做 crossfade：那会把两侧的姿态平均，脚会"悬在中间高度"约 0.4 s；
   *  摊到全周期则是原姿势的连续变形，脚不会浮。
   *  @returns {Array<THREE.Quaternion|null>|null} 每根骨的修正（已缓存在 g 上，每具骨架一份）
   */
  _seamCorr(g, clip) {
    if (this.p.seamFix === false) return null;
    if (!(clip && clip.seamDeg > 4 && clip.loop)) return null;
    const cache = g._seam || (g._seam = {});
    if (cache[clip.name] !== undefined) return cache[clip.name];
    const corr = new Array(g.map.length).fill(null);
    for (let i = 0; i < g.map.length; i++) {
      if (g.map[i] < 0 && g.arm[i] < 0) continue;
      this._deltaInto(g, clip, 0, i, _qdA);
      this._deltaInto(g, clip, clip.nFrames - 1, i, _qdB);
      // ⚠ 必须 **new 一个**：_qdB 是模块级暂存，不 clone 的话 22 条 corr 全指向同一个对象，
      //   缓存下来的就是"最后一根骨"的修正，而且会随着后面收步混合的采样被改写
      //   （第一版就是这么错的：整具人被拧了 169°，脚跑到地面以下 0.16 m）。
      corr[i] = new THREE.Quaternion().copy(_qdB).invert().multiply(_qdA);
    }
    cache[clip.name] = corr;
    return corr;
  }

  /** 按当前速度挑一条停步片段（一次性、不循环）。挑错了也不崩：拿不到就返回 null（退回减速走）。 */
  _stopClipFor(pack, speed) {
    const want = this.p.stopClip;
    if (want && pack.clips[want]) return pack.clips[want];
    if (this._stopPick && this._stopPick.pack === pack && this._stopPick.speed === want) return this._stopPick.clip;
    const cands = Object.values(pack.clips).filter((c) => /stop/.test(c.name) && c.loop === false);
    if (!cands.length) return null;
    let best = cands[0], bd = Infinity;
    for (const c of cands) {
      const d = Math.abs((c.naturalSpeed || 0) - (speed || 0.9));
      if (d < bd) { bd = d; best = c; }
    }
    this._stopPick = { pack, speed: want, clip: best };
    return best;
  }

  /** 把步态相位对齐到最近的**触地帧**（contactL/R 的上升沿）。
   *  只在"再起步"那一帧调用 —— 那会儿姿态权重还全是站定姿势，相位跳变看不见；
   *  对齐之后第一脚从"脚刚落地的相位"迈出去，而不是从抬腿半空开始。 */
  _snapPhaseToContact(inst, clip) {
    const nF = clip.nFrames;
    if (!(nF > 2)) return;
    const L = clip.contactL, R = clip.contactR;
    if (!L && !R) return;
    let best = inst.phase, bd = 9;
    for (let f = 1; f < nF; f++) {
      const rise = (L && L[f] && !L[f - 1]) || (R && R[f] && !R[f - 1]);
      if (!rise) continue;
      const ph = f / (nF - 1);
      let d = Math.abs(ph - inst.phase);
      d = Math.min(d, 1 - d);
      if (d < bd) { bd = d; best = ph; }
    }
    inst.phase = best;
    inst.snapDebug = +best.toFixed(3);
  }

  /** 停步片段有多长（秒）。instance 用它决定"提前多久开始停"、以及停步进度怎么归一化。 */
  stopDuration(speed = 1) {
    const pack = gaitPack();
    if (!pack) return 1.0;
    const c = this._stopClipFor(pack, speed);
    return c ? c.nFrames / (c.fps || 60) : 1.0;
  }

  apply(sk, inst, dt) {
    const pack = gaitPack();
    const g = this._prep(sk);
    if (!pack || !g) return;                       // 片段没加载：保持 rest（不动，但不崩）
    const p = this.p;
    if (inst._justReset) { inst._justReset = false; this._w = 0; this._lockReset = true; this._gz = null; }   // 每次重走都从 rest 混入
    const clip = pickClip(pack, p.clip, p.speed);
    if (!clip) return;

    const nF = clip.nFrames;
    const fps = clip.fps || pack.fps || 30;
    const loopDur = Math.max(1 / fps, (nF - 1) / fps);
    const nat = Math.max(0.2, clip.naturalSpeed || 0.9);

    // ① 相位与根位移**同源**：两个都由 sp 推。
    //    sp 默认 = **实测的支撑脚速度**（见 _stanceSpeed）—— 只有这样脚才真的钉在地上；
    //    props 里写 speed > 0 才是手动覆盖（会打滑，调参用）。
    const autoSp = this._stanceSpeed(sk, g, clip);
    const rate = Number.isFinite(p.rate) && p.rate > 0 ? p.rate : 1;
    const sp = (Number.isFinite(p.speed) && p.speed > 0 ? p.speed : autoSp) * rate * (inst.speedScale ?? 1);
    const effRate = sp / Math.max(0.05, autoSp);          // 相位率跟着根速度走
    const cyc = (1 / loopDur) * effRate / Math.max(0.5, p.strideBias || 1);
    inst.phase = ((inst.phase + dt * cyc) % 1 + 1) % 1;

    // ③ 三态（2026-11-21）：stop/idle 时姿态源切到**停步片段**，根速度按 smoothstep 收到 0。
    //    · stop 阶段：xs 从 0 走到 1（片段按自己的节奏演"走 → 站定"），交叉淡化 sw 0→1
    //    · idle：停在片段末帧（站定姿势），不再推进
    //    · 拿不到停步片段就退回"只减速"（walk 片段继续放慢直到停）—— 不会崩，也不会抽搐
    const st8 = inst.state;
    const inStop = st8 === 'stop';
    const inPause = st8 === 'pause';
    // 停过步之后，淡出（out）/ 隐身（wait）期间**保持站定姿势**，别再迈步子。
    // （第一版只判了 stop：结果 stop 一结束就切回步态片段，一个站定的人开始抡腿一边溶解。）
    const holding = !!inst.didStop && (st8 === 'out' || st8 === 'wait');
    const stopClip = (inStop || inPause || holding) ? this._stopClipFor(pack, sp) : null;
    const blend = Math.max(1e-3, p.stopBlend ?? 0.25);
    const sstep = (k) => k * k * (3 - 2 * k);
    let sw = 0, prog = 0, spScale = 1;
    if (stopClip) {
      if (inStop) {
        prog = Math.min(1, Math.max(0, inst.stopP ?? 0));
        sw = Math.min(1, (inst.stopT ?? 0) / blend);
        spScale = 1 - sstep(prog);
      } else if (holding) {
        prog = 1; sw = 1; spScale = 0;
      } else {
        // 路过停顿的三段：减速（停步片段正放完）→ 驻足（停末帧）→ 再起步（混回步态）
        const PT = inst.pauseTiming ? inst.pauseTiming() : null;
        const t = inst.pauseT || 0;
        if (!PT) { sw = 0; prog = 0; spScale = 1; }
        else {
          const D = Math.max(1e-3, PT.decel), W = Math.max(0, PT.dwell), A = Math.max(1e-3, PT.accel);
          if (t < D) { const k = t / D; prog = k; sw = k; spScale = 1 - sstep(k); }
          else if (t < D + W) { prog = 1; sw = 1; spScale = 0; }
          else { const k = Math.min(1, (t - D - W) / A); prog = 1; sw = 1 - k; spScale = sstep(k); }
        }
      }
      if (sw < 1e-4 && prog < 1e-4) { sw = 0; }        // 没在停，别白白多采一条片段
    }
    // 再起步那一帧：把步态相位对齐到最近的**触地帧**（此刻姿态还是站定姿势，看不见跳，
    // 但第一脚会从"脚刚落地的相位"开始迈，不会先飘一脚）。
    if (inst._snapPhase) {
      inst._snapPhase = false;
      this._snapPhaseToContact(inst, clip);
    }
    const xStop = prog * (stopClip ? stopClip.nFrames - 1 : 0);
    const spEff = sp * spScale;
    inst.speed = spEff;
    inst.travel += spEff * dt * this._w;

    // ② 采样：帧间 slerp（相位 = 归一化时间；我们没有跨片段同步，所以不需要相位表）
    const x = inst.phase * (nF - 1);
    // 回环接缝：把首尾的误差按相位线性摊开（见 _seamCorr 的注释），接缝两侧就同值了。
    const seamC = this._seamCorr(g, clip);
    const seamW = seamC ? inst.phase : 0;

    // ④ 世界朝向：w = Δ · w_rest（模型空间），再逐骨反解局部
    const st = this._styleInto(sk, inst.phase);
    let styled = false;
    for (let i = 0; i < sk.n; i++) if (st[i]) { styled = true; break; }
    const cum = this._cum || (this._cum = []);
    const wq = g.wq || (g.wq = []);
    for (let i = 0; i < sk.n; i++) {
      if (!wq[i]) wq[i] = new THREE.Quaternion();
      if (styled && !cum[i]) cum[i] = new THREE.Quaternion();
    }
    // 风格旋转沿骨链累加（父的累加 × 自己的）；默认全零时这条路径根本不进
    const styleOf = (i) => {
      if (!styled) return;
      const pi = sk.parent[i];
      if (pi < 0) cum[i].copy(st[i] || IDENT);
      else cum[i].copy(cum[pi]).multiply(st[i] || IDENT);
      wq[i].premultiply(cum[i]);
    };
    // 第一遍：除"手"以外的骨（手跟着小臂走，必须等小臂定下来）
    for (let i = 0; i < sk.n; i++) {
      if (g.inherit[i] && sk.parent[i] >= 0) continue;
      this._deltaInto(g, clip, x, i, _qdA);
      // 接缝修正要在"收步片段混合"之前：它只属于步态片段，不该把停步片段也拧一下
      if (seamW > 0 && seamC && seamC[i]) {
        _qdA.multiply(_qdC.copy(IDENT).slerp(seamC[i], seamW));
      }
      if (sw > 0.001) {
        this._deltaInto(g, stopClip, xStop, i, _qdB);
        _qdA.slerp(_qdB, sw);
      }
      wq[i].copy(_qdA);
      styleOf(i);
    }
    // 第二遍：手 = 父（小臂）的世界朝向 × rest 里手相对前臂的姿态
    for (let i = 0; i < sk.n; i++) {
      if (!(g.inherit[i] && sk.parent[i] >= 0)) continue;
      wq[i].copy(wq[sk.parent[i]]).multiply(g.restLocal[i]);
      styleOf(i);
    }

    // 局部 = 父⁻¹ · 自己（父一定在子前面，rig.json 的顺序就是拓扑序）
    const w = this._w;
    for (let i = 0; i < sk.n; i++) {
      const pi = sk.parent[i];
      if (pi < 0) _lq.copy(wq[i]);
      else _lq.copy(wq[pi]).invert().multiply(wq[i]);
      if (w < 0.999) {
        // 起步/淡入：从 rest 局部 slerp 过来，避免第一帧"啪"一下站直
        sk.q[i].copy(sk.restQ[i]).slerp(_lq, w);
      } else {
        sk.q[i].copy(_lq);
      }
    }
    if (w < 0.999 && dt > 0) this._w = Math.min(1, w + dt / Math.max(0.05, p.blend || 0.3));

    // ④ 髋：水平位移按本具腿长缩放；竖直交给贴地（不抄片段的曲线，避免和膝盖角打架）
    //    两条片段（步态 / 停步）的髋位移按同一个 sw 混，和姿态保持同步。
    const hips = g.hips;
    const hipLerp = (c2, xx, o) => {
      const nn = c2.nFrames;
      const xi = Math.min(nn - 1, Math.max(0, xx));
      const a = Math.floor(xi), b = Math.min(nn - 1, a + 1), t = xi - a;
      return lerp(c2.hips[a * 3 + o], c2.hips[b * 3 + o], t) * g.legLen;
    };
    if (hips >= 0) {
      let hx = hipLerp(clip, x, 0), hy = hipLerp(clip, x, 1);
      if (seamW > 0) {
        // 髋的水平位移同样按相位摊开（否则接缝处根位置也会跳一下），且在停步混合之前
        hx += (hipLerp(clip, 0, 0) - hipLerp(clip, nF - 1, 0)) * seamW;
        hy += (hipLerp(clip, 0, 1) - hipLerp(clip, nF - 1, 1)) * seamW;
      }
      if (sw > 0.001) {
        hx += (hipLerp(stopClip, xStop, 0) - hx) * sw;
        hy += (hipLerp(stopClip, xStop, 1) - hy) * sw;
      }
      sk.p[hips].set(sk.restP[hips].x + hx, sk.restP[hips].y + hy, sk.restP[hips].z);
    }

    // ⑤ 贴地：把最低的脚压回 rest 高度，多出来的量从骨盆 z 里扣（= 支撑腿的膝盖角决定起伏）
    //
    // ★ 2026-11-21：修正量必须**平滑**。原始做法是 `p.z -= (mn - groundRef)`，而 mn 是
    //   四个骨（Foot/Toe × 左右）的最小值 —— 落地/离地那一下它会突变，于是**骨盆逐帧跳**
    //   （实测 p95 10 mm、最大 24 mm；平滑的骨盆起伏一秒才 40 mm，也就是 0.7 mm/帧）。
    //   画面上就是"走路一顿一顿"：不是脚在滑，是整个身体在上下抽。
    //   这里用一阶低通（τ = groundSmooth）+ 每帧 3 mm 限幅：骨盆的起伏还在，但不会抽。
    const grounded = (dtSec) => {
      if (!(p.groundRef && hips >= 0 && g.feet.length)) return;
      sk.update();
      // 每根脚骨"比自己 rest 低了多少"，取最深的那根 —— 这就是这一帧该抬起来的量。
      let drop = -Infinity;
      for (let k = 0; k < g.feet.length; k++) {
        const d = (g.feetRest[k] ?? g.groundRef) - sk.pos(g.feet[k], _v).z;
        if (d > drop) drop = d;
      }
      // 虚拟趾尖（没有 Toe 骨的资产）：位置 = 踝 + R_foot·local，参考高度是鞋底 0
      if (g.toePts && g.toePts.length) {
        for (const tp of g.toePts) {
          sk.worldQuat(tp.bone, _qa);
          _vt.copy(tp.local).applyQuaternion(_qa).add(sk.pos(tp.bone, _v));
          const d = tp.rest - _vt.z;
          if (d > drop) drop = d;
        }
      }
      if (!Number.isFinite(drop)) return;
      const want = -drop;                                  // 负 = 要抬高（和原来的符号约定一致）
      const tau = Math.max(0, p.groundSmooth ?? 0.05);
      if (tau > 1e-4 && dtSec > 0) {
        const k = Math.min(1, dtSec / tau);
        if (this._gz == null) this._gz = want;
        const step = (want - this._gz) * k;
        const cap = Math.max(0, p.groundMaxStep ?? 0.003);
        this._gz += cap > 0 ? Math.max(-cap, Math.min(cap, step)) : step;
      } else {
        this._gz = want;
      }
      sk.p[hips].z -= this._gz;
    };
    grounded(dt);

    // ⑤.5 走路时把手插兜：腿/躯干照常走，**手臂用 IK 按到兜口**（不摆臂）。
    //   和 loiter 用的是同一套目标点算法（Chest + FWD/SIDE/UP 偏移），所以站着和走着时
    //   手落在同一个位置，切换时不会跳。pocketW 是权重（1 = 完全插兜），<1 时和走路的摆臂做 slerp。
    if (p.pocketW > 0.001) {
      const chestI = sk.bone('Chest');
      const ua = [sk.bone('UpperArm.L'), sk.bone('UpperArm.R')];
      const la = [sk.bone('LowerArm.L'), sk.bone('LowerArm.R')];
      const hd = [sk.bone('Hand.L'), sk.bone('Hand.R')];
      if (chestI >= 0 && ua[0] >= 0 && ua[1] >= 0) {
        sk.update();
        const c = sk.pos(chestI, _v);
        // 先存住"摆臂"的姿势：pocketW<1 时要和它混
        const save = [];
        for (const side of [0, 1]) {
          if (ua[side] < 0) continue;
          save.push([ua[side], sk.q[ua[side]].clone()]);
          if (la[side] >= 0) save.push([la[side], sk.q[la[side]].clone()]);
          if (hd[side] >= 0) save.push([hd[side], sk.q[hd[side]].clone()]);
        }
        for (const side of ['L', 'R']) {
          const sgn = side === 'L' ? 1 : -1;
          _vp.copy(c)
            .addScaledVector(new THREE.Vector3(0, -1, 0), p.pocketFwd ?? 0.075)
            .addScaledVector(new THREE.Vector3(1, 0, 0), sgn * (p.pocketSide ?? 0.1))
            .addScaledVector(new THREE.Vector3(0, 0, 1), p.pocketUp ?? -0.255);
          solveArm(sk, side, _vp, p.pocketBend ?? 6);
        }
        const w = Math.min(1, Math.max(0, p.pocketW));
        if (w < 0.999) {
          for (const [bi, q0] of save) sk.q[bi].copy(q0).slerp(sk.q[bi], w);
        }
        sk.update();
      }
    }

    // ⑥ 脚锁：支撑脚的水平位置钉在世界里（见 rig/footlock.js）。
    //   不是解腿 IK，而是**用行程吸收残差**：支撑脚在世界里 = −(模型空间 y) + travel，
    //   让 travel 跟着"模型空间后退量"走，脚就精确钉住了，姿势一点都不用动。
    //   放在贴地之后：这一步只动 travel（平移），和高度完全解耦。
    //   ★ 不管 footLock 开没开，contact 都要发出去 —— 指标探针（?gait=check）靠它判支撑相。
    const f0 = Math.min(nF - 1, Math.round(inst.phase * (nF - 1)));
    const contact = {
      L: !!(clip.contactL && clip.contactL[f0]),
      R: !!(clip.contactR && clip.contactR[f0]),
    };
    let lockInfo = null;
    if (!p.footLock) {
      // 关掉的时候也要把状态清掉：否则再打开时 on=true / y0 还是老的，理想行程会算出一个
      // 巨大偏差，直接把 travel 钉死（实测表现为"人原地踏步"）。
      this._lockReset = true;
    } else if (dt > 0) {
      sk.update();
      const fL = sk.bone('Foot.L'), fR = sk.bone('Foot.R');
      this._lock = this._lock || new FootLock();
      if (this._lockReset) { this._lock.reset(); this._lockReset = false; }
      const t2 = this._lock.update({
        footY: {
          L: fL >= 0 ? sk.pos(fL, _v).y : undefined,
          R: fR >= 0 ? sk.pos(fR, _v).y : undefined,
        },
        contact, travel: inst.travel, dt, ease: p.lockEase ?? 0.08,
      });
      if (t2 !== null) inst.travel = t2;
      lockInfo = {
        w: [+this._lock.L.w.toFixed(2), +this._lock.R.w.toFixed(2)],
        fix: +this._lock.applied.toFixed(4), n: this._lock.active,
      };
    }

    // 供调参台/状态行读
    inst.gaitDbg = {
      clip: clip.name, phase: +inst.phase.toFixed(3), rate: +rate.toFixed(3),
      cadence: Math.round((clip.cadence || 0) * rate), nat: +nat.toFixed(2),
      contact, lock: lockInfo,
      loco: st8, stopP: +(inst.stopP ?? 0).toFixed(3),
      stopClip: stopClip ? stopClip.name : null, stopBlend: +sw.toFixed(2),
    };
  }
}
