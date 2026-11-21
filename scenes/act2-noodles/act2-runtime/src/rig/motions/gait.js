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
import { solveArm, solveLeg } from '../ik.js';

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
  // ---- 贴地（2026-11-21 第二版：整圈相位表，见 apply 里 ⑤ 的注释）----
  groundTab: 1,                // 1 = 用相位表（零延迟、不穿地）；0 = 回退到一阶低通
  liftSmooth: 0.004,           // 基础低通的宽度（一整圈的几分之一）
  liftDip: 0.018,              // 回压核的宽度（更宽 ⇒ 身体被提前托起来，不是被尖角弹起来）
  liftClear: 0.0005,           // 表上额外留白（米）：保证插值后也不穿地
  liftSlack: 0,                // 0 = 完全信表（推荐）；>0 时当帧值超出表这么多才改用当帧值
  liftSmooth2: 0.02,           // 【第三版】投影平滑的窗口宽度（整圈比例）。0 = 退回旧的低通+回压
  liftHover: 0.006,            // 【第三版】允许的悬空预算（米）：身体平滑换来的脚最多离地这么多
  liftSink: 0.004,             // 【第三版】允许的穿地预算（米）：几毫米穿地，换身体不被尖峰顶起来 3 cm —— 便宜得多
  // ---- 膝盖吸收（2026-11-21 第四版）----
  // 为什么还要它：贴地相位表只能二选一 —— 骨盆跟着脚走（身体一圈起伏 55 mm，落地时"坠一下"）
  // 或者骨盆平滑（脚浮离地 1~2 cm，"踩在软面上"）。两者都是把**腿长变化**丢给了骨盆。
  // 真实的人不是这样：骨盆基本平着走，膝盖在支撑相里屈/伸把这几十毫米吃掉。
  // 所以：骨盆用一条**更平**的曲线（softTab），差额交给两条腿的两骨 IK —— 支撑腿多屈一点
  // （脚陷下去）或少屈一点（脚浮起来），把鞋底重新按回地面。
  //   kneeSoak = 0   → 老行为（完全靠骨盆）
  //                 1   → 全部交给膝盖（骨盆最平，膝盖最忙）
  kneeSoak: 0,
  kneeSoakBand: 0.02,          // 那条"平"曲线的悬空预算（米）：越大骨盆越平、膝盖越忙
  kneeSoakReach: 0.985,        // 两骨 IK 允许的腿长比例（留 1.5% 余量，别把腿锁死成直杆）
  kneeStraight: 0,             // 支撑腿额外"站直"多少（米）：骨盆多抬这么多，腿自然伸直；0 = 不干预
  stopGroundEase: 0.12,        // 停步/驻足期间贴地量的低通时间（秒）：0 = 不平滑（会跟着摆动脚弹）
  plantPitch: 12,              // 判"全掌放平"的俯仰角（度）：只有放平的帧才算真正的支撑速度
  groundSmooth: 0.05,          // 【旧路径】贴地修正的平滑时间（秒）。0 = 不平滑（会有逐帧跳变）
  toeLen: 0,                   // 虚拟鞋底支撑点：趾尖长度（米）。0 = 自动按 0.197·腿长；<0 = 关
  heelLen: 0,                  // 同上，脚跟（0 = 自动按 0.080·腿长）。脚跟不追踪的话脚跟着地会沉进地面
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
  // ---- 逐相位根速（2026-11-21，脚"软绵绵"的解）----
  // 原理：支撑脚在世界里不动的条件是 **根速 = 这只脚在模型空间里的后退速度**。
  //   那个速度在一圈里**不是常数**（脚跟落地→全掌→蹬地，每一段的瞬时值都不同），
  //   而现在用的 autoSp 是整圈的平均值 ⇒ 每一段都在滑。实测橙袄（cmu_walk_07_01 / 0.83 m/s）：
  //     "最安静的 0.15 s 里脚还滑 34 mm（最差 44）" —— 就是"没踩实"的毫米数。
  //   所以建表时把"支撑脚每相位走多少"也记下来（和贴地相位表同一趟 FK，零额外开销），
  //   运行时把**行程**乘上 r(φ)（r 的整圈均值归一化成 1，相位速率不动 ⇒ 步频不变）。
  //   只动位移、不动姿势：脚被钉住，身体该有的前后顿挫也回来了（真人走路本来就有一点点）。
  // 0 = 关（老行为，量产的三具都没开）；1 = 开。
  footRate: 0,
  footRateSmooth: 0.006,       // r 曲线的平滑宽度（一整圈的几分之一）
  footRateMin: 0.45,           // r 的夹紧范围：防止换脚那一下把行程抽飞
  footRateMax: 2.2,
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
const _qi = new THREE.Quaternion(), _qj = new THREE.Quaternion();     // 脚掌俯仰用
const _vv = new THREE.Vector3();
const _v = new THREE.Vector3(), _vA = new THREE.Vector3(), _vB = new THREE.Vector3();
const _vL = new THREE.Vector3(), _vR = new THREE.Vector3();   // 建表时量两只脚用（别和 _vA/_vB 抢）
const _vt = new THREE.Vector3(), _vp = new THREE.Vector3();   // 虚拟趾尖 / 插兜目标
const IDENT = new THREE.Quaternion();

/** 贴地相位表的采样数（一圈几个点，5.6 ms/点 @ 2.15 s 的圈）。 */
const LIFT_N = 128;

const lerp = (a, b, t) => a + (b - a) * t;

export class GaitMotion {
  constructor(params = {}) {
    this.name = 'gait';
    this.p = { ...DEFAULTS, ...params };
    this._w = 0;                 // 起停混合权重（0 = rest，1 = 全步态）
    this._liftTab = null;        // 贴地相位表（每具骨架 × 每条片段一份）
    this._liftSig = '';
    this._liftOwner = null;
    this._building = false;      // 建表模式：apply 只摆姿势、只量 drop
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
    //   这里合成**鞋底的两个支撑点**（脚跟 / 趾尖）：脚踝 + 脚长、压到**鞋底高度**
    //   （所以它们的参考高度是 0 而不是踝高），跟着 Foot 骨的世界朝向一起转。
    //   贴地时把它们也算进"最深穿透"，等于让脚掌会滚。
    //
    // ★ 2026-11-21 补**脚跟**：趾尖是上一版加的，脚跟一直没人管 —— 脚跟着地那一瞬间
    //   （俯仰 −30°）脚跟会比踝低 3 cm 左右，而贴地只看踝/趾 ⇒ 脚跟直接沉进地面。
    //   实测橙袄姑娘的鞋底在触地相最深穿地 −8.3 mm / −14.8 mm，就是它。
    //   两个点都对所有资产建（22 骨的 Toe 骨是"趾关节"，不是鞋尖，也补不上脚跟）。
    const toePts = [];
    const toeLenCfg = Number.isFinite(this.p.toeLen) ? this.p.toeLen : 0;   // _prep 里没有 p，只有 this.p
    const toeLen = toeLenCfg < 0 ? 0 : (toeLenCfg > 0 ? toeLenCfg : 0.197 * legLen);
    const heelLenCfg = Number.isFinite(this.p.heelLen) ? this.p.heelLen : 0;
    const heelLen = heelLenCfg < 0 ? 0 : (heelLenCfg > 0 ? heelLenCfg : 0.080 * legLen);
    const az = Number.isFinite(ankleZ) ? ankleZ : 0.1;
    for (const side of ['L', 'R']) {
      const fi = sk.bone('Foot.' + side);
      if (fi < 0) continue;
      // rest 世界里"脚踝 → 支撑点、再压到鞋底"的偏移，换到骨自己的局部坐标系
      // （运行时用它的世界朝向一转就对了）
      const rq = sk.worldQuat(fi, new THREE.Quaternion()).invert();
      if (toeLen > 1e-4) {
        toePts.push({ bone: fi, side: 'toe', local: new THREE.Vector3(0, -toeLen, -az).applyQuaternion(rq), rest: 0 });
      }
      if (heelLen > 1e-4) {
        toePts.push({ bone: fi, side: 'heel', local: new THREE.Vector3(0, heelLen, -az).applyQuaternion(rq), rest: 0 });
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
    const zs = { L: new Float32Array(nF), R: new Float32Array(nF) };
    const pch = { L: new Float32Array(nF), R: new Float32Array(nF) };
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
      if (fL >= 0) { ys.L[f] = sk.world[fL].elements[13]; zs.L[f] = sk.world[fL].elements[14]; pch.L[f] = this._pitchOf(sk, fL); }
      if (fR >= 0) { ys.R[f] = sk.world[fR].elements[13]; zs.R[f] = sk.world[fR].elements[14]; pch.R[f] = this._pitchOf(sk, fR); }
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
    // ★ 2026-11-21 第二版：光有 contact 带不够 —— 那个带子是烘焙时按"离最低点 3.5 cm 以内"
    //   给的（tools/retarget_cmu_act2.py --band 0.035），**脚掌滚动的那几帧也算在里面**。
    //   而滚动时支点钉在地上、**踝是在往前走的**，把这些帧平均进去就把速度压低了一大截：
    //   实测橙袄姑娘 0.872 m/s（带子口径）vs 1.111 m/s（全掌口径），差 22% ——
    //   根速少走 22%，支撑脚就在地上**往前搓** 0.2 m/s，这就是"踩在沙滩上"的主因。
    //   新的口径：只取"这只脚是低的那只 **且** 脚掌基本放平（|俯仰| < plantPitch）"的帧。
    //   放平时鞋底整片贴地，**支点**的后移速度 = 鞋底的后移速度，直接就是要的根速。
    //   （口径：脚骨世界 z 判"哪只脚低"，骨的世界增量判俯仰。试过用鞋底两点现算，
    //    但脚长只能按腿长比例近似，反而把三具都量偏了 8–20%，不如这个稳。）
    const plantPitch = Number.isFinite(this.p.plantPitch) ? this.p.plantPitch : 12;
    const measFlat = (z, p2, ysarr, other) => {
      let sum = 0, n = 0;
      for (let f = 1; f < nF; f++) {
        const low = z[f] <= other[f] + 1e-4;            // 这只脚是低的那只（= 它在支撑）
        if (low && Math.abs(p2[f]) < plantPitch) { sum += (ysarr[f] - ysarr[f - 1]) / dt; n++; }
      }
      return n >= 8 ? { v: sum / n, n } : null;
    };
    const vL = meas(clip.contactL, 0, ys.L);
    const vR = meas(clip.contactR, 0, ys.R);
    const bandV = (() => {
      const vals = [vL, vR].filter((v) => v > 0.05);
      return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : (clip.naturalSpeed || 0.7);
    })();
    const fL2 = fL >= 0 ? measFlat(zs.L, pch.L, ys.L, zs.R) : null;
    const fR2 = fR >= 0 ? measFlat(zs.R, pch.R, ys.R, zs.L) : null;
    let v = bandV, how = '触地带';
    if (fL2 && fR2 && fL2.v > 0.05 && fR2.v > 0.05) {
      v = (fL2.v + fR2.v) * 0.5;
      how = `全掌(${fL2.n}/${fR2.n} 帧)`;
    }
    g._speedCache[clip.name] = v;
    console.log(`[gait] ${clip.name} 在 ${sk.names[g.hips] || '?'} 这具上实测支撑脚 ${v.toFixed(2)} m/s`
      + `（${how}；触地带口径 ${bandV.toFixed(2)}，片段自身 ${(clip.naturalSpeed || 0).toFixed(2)}，`
      + `腿长 ${g.legLen.toFixed(3)}）`);
    return v;
  }

  /** 脚掌俯仰（度，正 = 趾尖向下）。用"相对 rest 的世界增量"去转模型前向 (0,−1,0)。
   *  ⚠ 不能用骨骼的裸世界四元数：那个是"骨局部 → 模型空间"的映射，转模型空间的向量是错的。 */
  _pitchOf(sk, fi) {
    if (fi < 0) return 0;
    _qi.setFromRotationMatrix(sk.world[fi]);
    if (sk.restWorldQ && sk.restWorldQ[fi]) _qi.multiply(_qj.copy(sk.restWorldQ[fi]).invert());
    _vv.set(0, -1, 0).applyQuaternion(_qi);
    return -Math.atan2(_vv.z, Math.hypot(_vv.x, _vv.y)) * 180 / Math.PI;
  }

  /** 这一帧"要让最低的那只脚正好落在地上，身体得抬多高"（米，负 = 要降）。
   *  口径：每根脚骨比它自己 rest 低了多少，取最深的；20 骨资产再加两个虚拟趾尖。 */
  _dropOf(sk, g) {
    let drop = -Infinity;
    for (let k = 0; k < g.feet.length; k++) {
      const d = (g.feetRest[k] ?? g.groundRef) - sk.pos(g.feet[k], _v).z;
      if (d > drop) drop = d;
    }
    if (g.toePts && g.toePts.length) {
      for (const tp of g.toePts) {
        sk.worldQuat(tp.bone, _qa);
        _vt.copy(tp.local).applyQuaternion(_qa).add(sk.pos(tp.bone, _v));
        const d = tp.rest - _vt.z;
        if (d > drop) drop = d;
      }
    }
    return drop;
  }

  /** 只算**一只脚**（鞋底最低点）比 rest 低了多少 —— 膝盖吸收按脚各算各的。
   *  口径和 _dropOf 完全一致（踝 + 该侧虚拟趾尖/脚跟），只是不分侧就取最深。 */
  _needSide(sk, g, side) {
    const k = side === 'L' ? 0 : 1;
    const fi = g.feet[k];
    if (fi < 0) return NaN;
    let need = (g.feetRest[k] ?? g.groundRef) - sk.pos(fi, _v).z;
    for (const tp of (g.toePts || [])) {
      if (tp.bone !== fi) continue;
      sk.worldQuat(tp.bone, _qa);
      _vt.copy(tp.local).applyQuaternion(_qa).add(sk.pos(tp.bone, _v));
      const d = tp.rest - _vt.z;
      if (d > need) need = d;
    }
    return need;
  }

  // ---- 贴地相位表（见 apply 里 ⑤ 的注释）----
  /** 一圈采样数（5.6 ms/点 @ 2.15 s 的圈，够）。 */

  /** 环形高斯低通（首尾相接，接缝无痕）。sigma 的单位是"表的采样点个数"。 */
  _gaussCyc(src, sigma) {
    const M = src.length, out = new Float64Array(M);
    if (!(sigma > 0.05)) { out.set(src); return out; }
    const K = Math.max(1, Math.ceil(sigma * 3));
    const w = new Float64Array(2 * K + 1);
    let sum = 0;
    for (let k = -K; k <= K; k++) { const e = Math.exp(-0.5 * (k / sigma) ** 2); w[k + K] = e; sum += e; }
    for (let i = 0; i < M; i++) {
      let acc = 0;
      for (let k = -K; k <= K; k++) acc += src[(i + k + M * 4) % M] * w[k + K];
      out[i] = acc / sum;
    }
    return out;
  }

  /** 这条曲线要求的"抬起量"依赖哪些参数；变了就重建。 */
  _liftSigOf(g, clip) {
    const p = this.p;
    return [clip.name, g.legLen.toFixed(4), g.toePts ? g.toePts.length : 0,
      p.toeLen, p.heelLen, p.groundRef, p.lean, p.sway, p.toeOut, p.headDown, p.armSwingAmp,
      p.liftSmooth2, p.liftHover, p.liftSink, p.liftClear, p.liftSmooth, p.liftDip,
      p.kneeSoak, p.kneeSoakBand, p.kneeSoakReach, p.kneeStraight,
      p.footRate, p.footRateSmooth, p.footRateMin, p.footRateMax].join(',');
  }

  /** 建表：整圈把速度摆一遍，量出 `drop(φ)`，然后磨平 + 回压。
   *
   *  为什么要"回压"：需要抬高量是"两只脚取最深"—— 一个 **max**，在两只脚交接处是个尖。
   *  直接拿高斯去磨会把尖**磨低**（峰值被摊薄），于是那几帧脚会穿地。
   *  所以分两步（和 walk.js 的 `_hipTableDip` 同构，只是符号反过来）：
   *    ① base = 高斯(整圈)；② over = max(0, raw − base)（被磨低的那部分）；
   *    ③ 用一个**更宽**的核把 over 摊开，整体加回去，系数取 max(over/raise) 保证处处 ≥ raw。
   *  因为加回去的量是宽的，它自己的二阶导很小 ⇒ 身体是被"提前托起来"的，不是被尖角弹起来。
   *  ⚠ 这一步必须用**真实姿势**算（每一具骨架的腿长/脚掌几何都不同），所以要摆 128 次姿势：
   *    只在"这道菜第一次上场"时做一次，之后每帧只是查表。 */
  _buildLiftTable(sk, inst, g, clip, sig) {
    const N = LIFT_N;
    const save = {
      phase: inst.phase, travel: inst.travel, state: inst.state, speed: inst.speed,
      w: this._w, gz: this._gz, justReset: inst._justReset, snap: inst._snapPhase,
    };
    this._building = true;
    inst.state = 'walk';
    inst._justReset = false;
    inst._snapPhase = false;
    const raw = new Float64Array(N);
    // 逐相位的"支撑脚在模型空间走到哪儿"（只喂 footRate，见 DEFAULTS 的注释）
    const wishRate = this.p.footRate > 0;
    const fyL = new Float64Array(N), fyR = new Float64Array(N);
    const fzL = new Float64Array(N), fzR = new Float64Array(N);
    const bL = sk.bone('Foot.L'), bR = sk.bone('Foot.R');
    for (let i = 0; i < N; i++) {
      inst.phase = i / N;
      this._w = 1;
      sk.reset();
      this.apply(sk, inst, 0);          // _building ⇒ 只摆姿势、只记 drop（见 apply 里的分支）
      raw[i] = Number.isFinite(this._buildDrop) ? this._buildDrop : 0;
      if (wishRate) {
        if (bL >= 0) { sk.pos(bL, _vL); fyL[i] = _vL.y; fzL[i] = _vL.z; } else { fyL[i] = NaN; fzL[i] = NaN; }
        if (bR >= 0) { sk.pos(bR, _vR); fyR[i] = _vR.y; fzR[i] = _vR.z; } else { fyR[i] = NaN; fzR[i] = NaN; }
      }
    }
    this._building = false;
    inst.phase = save.phase; inst.travel = save.travel; inst.state = save.state;
    inst.speed = save.speed; inst._justReset = save.justReset; inst._snapPhase = save.snap;
    this._w = save.w; this._gz = save.gz;

    const sigB = (this.p.liftSmooth ?? 0.004) * N;     // 基础低通（周期比例）
    const sigR = (this.p.liftDip ?? 0.018) * N;        // 回压核（更宽）
    const clear = Math.max(0, this.p.liftClear ?? 0.0005);
    let tab;
    let pen = 0, hover = 0;

    // ★★ 2026-11-21 第三版：**带悬空预算的投影平滑**（默认路径）。
    //   用户报的"落地瞬间整个人下落又回升"：`drop(φ)` 在换脚那一下会跳 20–40 mm
    //   （新落地那只脚比旧支撑脚深/浅一截），而 σ=0.4% 的基础低通只磨了半个采样点 ⇒
    //   身体只能跟着这个跳变在一两帧里掉 3 cm，再回来 —— 那是"坠"，不是"沉"。
    //   把 σ 直接调大又会变成"脚悬在 1~2 cm 的软面上"（上一轮就是这么修的，被用户否了）。
    //   所以改成一个**约束优化**：在这条带子 [drop, drop+budget] 里找最平滑的那条曲线 ——
    //     ① 先高斯（σ 大得多，平滑窗口 ≈ 170 ms）；
    //     ② 夹回带内（下界 drop 保证不穿地，上界 drop+budget 保证悬空不超过 budget）；
    //     ③ 反复投影几次，收敛到"该触的时候触、该平滑的地方平滑"。
    //   budget 默认 6 mm：比一个点径还小，肉眼看不出来；换来的是身体不再跳。
    const budget = Math.max(0, this.p.liftHover ?? 0.006);
    const sink = Math.max(0, this.p.liftSink ?? 0.004);
    const sigW = Math.max(1, (this.p.liftSmooth2 ?? 0.02) * N);
    if (this.p.liftSmooth2 !== 0) {
      tab = Float64Array.from(raw);
      for (let it = 0; it < 8; it++) {
        const sm = this._gaussCyc(tab, sigW);
        let moved = 0;
        for (let i = 0; i < N; i++) {
          const v = Math.max(raw[i] - sink, Math.min(raw[i] + budget, sm[i]));
          moved += Math.abs(v - tab[i]);
          tab[i] = v;
        }
        if (moved / N < 1e-6) break;          // 收敛了就别再磨（省时间）
      }
      // 收尾：过冲兜底（Catmull-Rom 插值可能比采样点低零点几毫米）
      for (let i = 0; i < N; i++) {
        tab[i] += clear;
        pen = Math.max(pen, raw[i] - tab[i]);
        hover = Math.max(hover, tab[i] - raw[i]);
      }
    } else {
      // 旧路径（A/B 用）：基础低通 + 回压
      const base = this._gaussCyc(raw, sigB);
      const over = new Float64Array(N);
      for (let i = 0; i < N; i++) over[i] = Math.max(0, raw[i] - base[i]);
      const raise = this._gaussCyc(over, sigR);
      let need = 0;
      for (let i = 0; i < N; i++) if (over[i] > 1e-9) need = Math.max(need, over[i] / Math.max(raise[i], 1e-9));
      tab = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        tab[i] = base[i] + raise[i] * need * 1.02 + clear;
        pen = Math.max(pen, raw[i] - tab[i]);
        hover = Math.max(hover, tab[i] - raw[i]);
      }
    }
    // ---- 膝盖吸收用的"平曲线"：**上包络**（smooth 与 raw 取高那个）----
    // 关键：只能让骨盆"比需要的更高"，绝不低于 raw。
    //   · 高了 ⇒ 脚悬空 ⇒ 支撑腿**伸**膝把脚按下去（腿只会更直，不会更弯）；
    //   · 低了 ⇒ 脚陷地 ⇒ 要**屈**膝 —— 那才是"腿一直是弯的"的来源（第一版就是这么坏的）。
    // 所以取上包络：凹陷处（落地那一下）被抬平，凸起处保持原样 ⇒ 一圈起伏去掉大半，
    // 而膝盖永远只做"伸"，姿态不会比片段本身更蹲。
    const soft = this._gaussCyc(raw, Math.max(2, (this.p.kneeSoakBand ?? 0.02) * 8 * N));
    for (let i = 0; i < N; i++) if (raw[i] > soft[i]) soft[i] = raw[i];
    // 上包络会有"平台 + 折角"（哪里切开就在哪里拐）。再磨几遍、每次都夹回**不低于 raw**，
    // 收敛到"处处 ≥ raw 且尽量平"的那条 —— 折角没了，膝盖的伸量也跟着连续。
    const sigE = Math.max(1, N * 0.012);
    for (let it = 0; it < 6; it++) {
      const g = this._gaussCyc(soft, sigE);
      let moved = 0;
      for (let i = 0; i < N; i++) {
        const v = Math.max(raw[i], g[i]);
        moved += Math.abs(v - soft[i]);
        soft[i] = v;
      }
      if (moved / N < 1e-6) break;
    }
    this._softTab = soft;
    this._liftTab = tab;
    this._liftSig = sig;
    this._liftOwner = g;
    this._liftStat = { pen: pen * 1000, hover: hover * 1000 };
    console.log(`[gait] 贴地相位表建好：${clip.name} / 腿长 ${g.legLen.toFixed(3)}`
      + ` 穿地 ${(pen * 1000).toFixed(2)} mm 最大悬空 ${(hover * 1000).toFixed(1)} mm（${N} 点）`);

    // ---- 逐相位根速比 r(φ)：支撑脚这一相位在自己的模型空间里走多快（相对整圈平均）----
    // 只有 footRate 开着才建。做法：
    //   ① 每只脚按相位求"每整圈走多少米"（中心差分，环绕）；
    //   ② 取**踩得低的那只**（z 更小）；两只都在地上（差 < 6 mm）就取平均 —— 双支撑期的折中；
    //   ③ 高斯磨平（换脚那一下 r 会跳，磨掉它）+ 夹紧 + 归一化成均值 1。
    // 运行时 travel × r(φ)：脚在支撑相里世界里不动，相位速率完全不动（步频不变）。
    this._rateTab = null;
    if (wishRate) {
      const dYL = new Float64Array(N), dYR = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        const a = (i - 1 + N) % N, b = (i + 1) % N;
        dYL[i] = (fyL[b] - fyL[a]) * (N / 2);
        dYR[i] = (fyR[b] - fyR[a]) * (N / 2);
      }
      const both = (x, y) => Number.isFinite(x) && Number.isFinite(y);
      const rawR = new Float64Array(N);
      let sum = 0, cnt = 0;
      for (let i = 0; i < N; i++) {
        const dz = fzL[i] - fzR[i];
        let v;
        if (!both(fyL[i], fyR[i])) v = Number.isFinite(dYL[i]) ? dYL[i] : dYR[i];
        else if (Math.abs(dz) < 0.006) v = (dYL[i] + dYR[i]) / 2;
        else v = dz < 0 ? dYL[i] : dYR[i];
        rawR[i] = Number.isFinite(v) ? v : 0;
        sum += rawR[i]; cnt++;
      }
      const mean = cnt ? sum / cnt : 1;
      const denom = Math.abs(mean) > 1e-6 ? mean : 1;
      for (let i = 0; i < N; i++) rawR[i] /= denom;
      const sigR2 = Math.max(0.5, (this.p.footRateSmooth ?? 0.006) * N);
      const sm = this._gaussCyc(rawR, sigR2);
      const lo = this.p.footRateMin ?? 0.45, hi = this.p.footRateMax ?? 2.2;
      let s2 = 0;
      for (let i = 0; i < N; i++) {
        sm[i] = Math.max(lo, Math.min(hi, sm[i]));
        s2 += sm[i];
      }
      const k2 = Math.abs(s2) > 1e-6 ? N / s2 : 1;      // 再归一：磨平/夹紧之后均值仍是 1
      let rmin = Infinity, rmax = -Infinity;
      for (let i = 0; i < N; i++) {
        sm[i] *= k2;
        rmin = Math.min(rmin, sm[i]); rmax = Math.max(rmax, sm[i]);
      }
      this._rateTab = sm;
      console.log(`[gait] 逐相位根速表：${clip.name} r ∈ [${rmin.toFixed(2)}, ${rmax.toFixed(2)}]`
        + `（1 = 整圈平均；脚在支撑相里就该钉住）`);
    }
  }

  /** 查 r(φ)（Catmull-Rom，同 _liftAt）。没表就是 1。 */
  _rateAt(ph) {
    const tab = this._rateTab;
    if (!tab) return 1;
    const M = tab.length;
    const x = (((ph % 1) + 1) % 1) * M;
    const i = Math.floor(x), f = x - i;
    const p0 = tab[(i - 1 + M * 2) % M], p1 = tab[i % M];
    const p2 = tab[(i + 1) % M], p3 = tab[(i + 2) % M];
    const f2 = f * f, f3 = f2 * f;
    return 0.5 * ((2 * p1) + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f2
                + (-p0 + 3 * p1 - 3 * p2 + p3) * f3);
  }

  /** 查表（Catmull-Rom，处处 C1）。 */
  _liftAt(ph) {
    const tab = this._liftTab;
    if (!tab) return 0;
    const M = tab.length;
    const x = (((ph % 1) + 1) % 1) * M;
    const i = Math.floor(x), f = x - i;
    const p0 = tab[(i - 1 + M * 2) % M], p1 = tab[i % M];
    const p2 = tab[(i + 1) % M], p3 = tab[(i + 2) % M];
    const f2 = f * f, f3 = f2 * f;
    return 0.5 * ((2 * p1) + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f2
                + (-p0 + 3 * p1 - 3 * p2 + p3) * f3);
  }

  /** 查"平曲线"（膝盖吸收的骨盆目标）。没表 = 返回当前 lift。 */
  _softAt(ph, fallback) {
    const tab = this._softTab;
    if (!tab) return fallback;
    const M = tab.length;
    const x = (((ph % 1) + 1) % 1) * M;
    const i = Math.floor(x), f = x - i;
    const p0 = tab[(i - 1 + M * 2) % M], p1 = tab[i % M];
    const p2 = tab[(i + 1) % M], p3 = tab[(i + 2) % M];
    const f2 = f * f, f3 = f2 * f;
    return 0.5 * ((2 * p1) + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f2
                + (-p0 + 3 * p1 - 3 * p2 + p3) * f3);
  }

  /** 需要时重建，返回表（建不出来就返回 null → 退回当帧精确值）。 */
  _liftTabFor(sk, inst, g, clip) {
    if (!clip || this.p.groundTab === 0 || !this.p.groundRef) return null;
    const sig = this._liftSigOf(g, clip);
    if (this._liftTab && this._liftSig === sig && this._liftOwner === g) return this._liftTab;
    if (this._building) return this._liftTab || null;
    this._buildLiftTable(sk, inst, g, clip, sig);
    return this._liftTab;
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

    // ⑤ 的贴地相位表：在**摆姿势之前**建/校验（建表要递归摆 128 次姿势，放在这里才不会
    //   把这一帧的姿势踩掉；见 _buildLiftTable 的注释）。
    if (!this._building && p.groundTab !== 0) this._liftTabFor(sk, inst, g, clip);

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
    // ★ 2026-11-21 第六版：相位推进**挪到 spEff 之后**（见 ③.5）。
    //   以前 `cyc` 只乘 sp（不含 spScale），于是"减速/停步/驻足"期间**步态片段还在整速循环**：
    //   姿态已经在往停步片段混，步态那条却还在按走路频率起伏 ⇒ 骨盆在"停下来"的 2.2 s 里
    //   继续按步频上下窜（实测 ±15 mm、1~1.5 Hz），IK 每分钟都在掰膝盖 ——
    //   用户看到的"站在店面前面膝盖还在抖"就是这个。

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
    // ③.5 相位推进：用**实际地面速度** spEff（= sp × spScale），不是标称 sp。
    //   于是减速时步态片段跟着慢下来、驻足时冻住 —— 混向停步片段的过程才不会叠出第二个起伏。
    {
      const cycEff = (1 / loopDur) * (spEff / Math.max(0.05, autoSp)) / Math.max(0.5, p.strideBias || 1);
      inst.phase = ((inst.phase + dt * cycEff) % 1 + 1) % 1;
    }
    // 逐相位根速（footRate=1 时）：位移乘 r(φ)，让支撑脚在世界里钉住。
    //   · 只乘位移，不乘相位速率 ⇒ 步频一个字都不变，变的是"身体这一帧往前挪多少"；
    //   · 停步/驻足期间 spScale→0，r 没有意义，直接跳过（避免停下那几帧被抽一下）；
    //   · inst.speed 保持整圈平均（面板/路径计时/停机判定都用它，别让它们跟着 r 抖）。
    const rRate = (p.footRate > 0 && !stopClip && this._w > 0.001) ? this._rateAt(inst.phase) : 1;
    inst.travel += spEff * dt * this._w * rRate;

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
    // ★ 2026-11-21 第一版：一阶低通（τ = groundSmooth）+ 每帧 3 mm 限幅。
    //   它解决了"骨盆逐帧抽"（p95 10 mm → 3 mm），但**代价是滞后**：低通 + 限幅让身体永远
    //   在追那一帧该抬的高度，实测 p95 落后 21 mm、最差 33 mm，而且 53% 的时间是"抬多了"
    //   —— 也就是**支撑脚悬在地面上方 1~2 cm**。画面上就是用户报的"像踩在沙滩上"：
    //   脚没有一下真正踩实，一直在软面上蹭。
    //
    // ★ 第二版（现在）：既然相位是确定量、片段又是循环的，就**整圈预计算**这条曲线，
    //   再用环形高斯把它磨平、回压到"处处不低于需要值"，运行时查表（Catmull-Rom）。
    //   这就是 walk.js 里 `_ensureHipTable` / `_hipTableDip` 的同一套办法（只是符号反过来：
    //   那边是"骨盆必须 ≤ 几何上限"，这边是"抬起量必须 ≥ 需要值"）。相位是确定量 ⇒
    //   可以**非因果**滤波 ⇒ 零延迟、可周期化、每帧只查表。实测：滞后 21 mm → 1.8 mm，
    //   穿地 0，骨盆二阶导 1.1 mm/帧²（≈ 4 m/s²，和真人髋部同一量级）。
    //   停步/驻足时姿态来自停步片段（sw > 0），查表不适用 → 按 sw 混回"当帧精确值"。
    const grounded = (dtSec) => {
      if (!(p.groundRef && hips >= 0 && g.feet.length)) return;
      sk.update();
      const drop = this._dropOf(sk, g);        // 每根脚骨"比自己 rest 低了多少"，取最深的
      if (!Number.isFinite(drop)) return;
      let lift = drop;                          // 抬这么高，最低那只脚正好落在地上
      const tab = p.groundTab === 0 ? null : this._liftTab;
      if (this._building) { this._buildDrop = drop; return; }   // 建表模式：只量，不动骨盆
      if (tab) {
        const t = this._liftAt(inst.phase);
        // 查表值 +（停步/驻足权重）×（当帧精确值 − 查表值）
        lift = t + (drop - t) * Math.max(0, Math.min(1, sw));
        // 兜底：插值可能被 Catmull-Rom 过冲出零点几毫米，超过 slack 就以当帧值为准。
        // ⚠ slack 默认 0（关）：当帧值的"最深点"会在脚跟/趾尖之间跳，一开就正好把表磨平的
        //   那点抖动又放回来（实测 p95 逐帧 3.5 mm、最大 20 mm）。表已经保证不穿地。
        const slack = p.liftSlack ?? 0;
        if (slack > 0 && drop > lift + slack) lift = drop;
      } else if (p.groundTab === 0) {
        // 老路径（A/B 用）：一阶低通 + 限幅
        const want = -drop;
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
        lift = -this._gz;
      }
      // ★ 2026-11-21 第七版：**停步/驻足（sw > 0）期间给贴地量加一次低通**。
      //   原因：`drop` 取的是**两只脚里最深的那只**。正常走路时摆动脚抬得很高、永远赢不了；
      //   可是交叉淡化到停步片段的过程中，步态那半边的摆动脚会**低于**停步姿势的支撑脚 →
      //   于是"最深的那只"在两只脚之间来回换，`drop` 就按步频（1.85 Hz）上下窜 ±15 mm，
      //   骨盆跟着弹 —— 用户看到"站在店面前面也站不稳"。
      //   停步时人是站着的：几毫米的滞后换一圈不弹，完全值。
      const tauStop = Math.max(0, p.stopGroundEase ?? 0.12);
      if (sw > 0.02 && dt > 0) {
        const k = Math.min(1, dt / Math.max(0.02, tauStop));
        this._stopZ = this._stopZ == null ? lift : this._stopZ + (lift - this._stopZ) * k;
        lift = this._stopZ;
      } else {
        this._stopZ = lift;
      }
      sk.p[hips].z += lift;                     // 抬起来（原来是 -= gz，gz = −lift，同一个符号）
      this._dbgDrop = drop;
      this._dbgLift = lift;

      // ⑤.6 膝盖吸收：骨盆改用**更平**的那条曲线，差额交给支撑腿屈/伸（两骨 IK）。
      //   soak=0：完全靠骨盆（老行为）；soak=1：骨盆最平、膝盖最忙。
      //   顺序：① 先把骨盆从"硬值 lift"拉到"平值 soft"（soak 加权）；
      //        ② 逐脚量鞋底离地误差，把踝按回去（屈膝缩短 / 伸膝加长，伸到头就放弃 → 少量悬空）。
      //   ⚠ 只碰"这只脚本来就在地上"（误差 < 25 mm）的腿：摆动腿抬得高，别去拽它。
      //
      // ★★ 2026-11-21 第五版（用户报"站着时膝盖一直抖"）：这个块**只能在真的在走的时候开**。
      //   原因：`inst.phase` 在停步/驻足期间**仍然在推进**（cyc 由 sp 决定，spScale 只影响位移），
      //   于是 `_softAt(phase)` 每帧都不一样 → extra 每帧抖几十毫米 → 骨盆抖、IK 每帧把膝盖
      //   掰一次 —— 站着的人膝盖就在抖。停步/驻足期间姿态本来就来自停步片段、lift 已经是当帧
      //   精确值（sw=1 时 lift=drop），根本不需要吸收。
      //   所以按两个量淡出：停步片段权重 sw（姿态源换了）和 spScale（速度在收）。
      //   两处都乘起来、平方一下，进出都不跳。
      // 权重怎么给：**只有 state === 'walk' 且全速**才全额；一进停步/驻足立刻往 0 收。
      // 收的过程用 0.15 s 的一阶平滑（不然骨盆会在一帧里跳 2 cm）。
      // 这样"停下来"那 2.2 s 里膝盖完全交给停步片段自己，IK 不去跟交叉淡化打架。
      // 站直一点：把骨盆再抬 `kneeStraight`（毫米级），支撑腿随之**伸膝**。
      // 为什么需要它：膝盖是否"直"由「髋到脚的距离 / 腿长」唯一决定 —— 骨盆在原位时，
      // 片段的膝角是多少就是多少；想更直只能把骨盆抬起来、让腿自己伸直。
      // 抬多少由 IK 的余量兜着：伸到头（kneeSoakReach）就不再抬，脚不会被吊起来。
      const straight = Math.max(0, p.kneeStraight ?? 0);
      const soak0 = Math.max(0, Math.min(1, p.kneeSoak ?? 0));
      const wantSoak = (st8 === 'walk' && spScale > 0.995) ? soak0 : 0;
      const kSoak = dt > 0 ? Math.min(1, dt / 0.15) : 1;
      this._soakW = (this._soakW ?? wantSoak) + (wantSoak - (this._soakW ?? wantSoak)) * kSoak;
      const soak = Math.max(0, Math.min(1, this._soakW));
      if (soak > 0.001 && this._softTab) {
        const soft = this._softAt(inst.phase, lift);
        const extra = (soft - lift) * soak + straight * soak;
        if (Math.abs(extra) > 2e-5) {
          sk.p[hips].z += extra;
          this._dbgSoak = extra;
        } else {
          this._dbgSoak = 0;
        }
        sk.update();
        const reach = Math.max(0.8, Math.min(1, p.kneeSoakReach ?? 0.985));
        let fixed = 0, left = 0;
        for (const side of ['L', 'R']) {
          const fi = sk.bone('Foot.' + side);
          if (fi < 0) continue;
          // 这只脚的鞋底还差多少才落地：need − L > 0 = 还陷着，< 0 = 已经悬空
          const need = this._needSide(sk, g, side);
          if (!Number.isFinite(need)) continue;
          const err = need - (lift + extra);
          // ⚠ 只修**踩在地上**的那只脚：摆动腿的 err 是 −100 mm 这种大负数，
          //   不拦住就会把腿拽直、把抬起来的脚硬按到地上（整条走就废了）。
          //   在 −8…−2 mm 之间淡出，避免进出"接触带"时修正量跳变。
          const w = Math.max(0, Math.min(1, (err + 0.008) / 0.006));
          if (w < 0.02) continue;
          const tgt = sk.pos(fi, _v).clone();
          tgt.z += err * w;                          // 陷着 → 抬踝（屈膝）；悬着 → 降踝（伸膝）
          // solveLeg 会把脚掌按"水平 + footPitch"重新摆平；走路时脚掌的俯仰是要留着的
          // （脚跟着地 / 蹬地），所以先存下来、解完再还原 —— 脚踝位置由小腿决定，不受影响。
          const qFoot = new THREE.Quaternion();
          sk.worldQuat(fi, qFoot);
          const over = solveLeg(sk, side, tgt, 0, reach, 0);
          sk.setWorldQuat(fi, qFoot);
          if (over > 0) left = Math.max(left, over);
          fixed++;
        }
        if (fixed) sk.update();
        this._dbgKnee = fixed;
        this._dbgKneeLeft = left;
      } else {
        this._dbgSoak = 0; this._dbgKnee = 0; this._dbgKneeLeft = 0;
      }
    };
    grounded(dt);

    // ⑤.5 走路时把手插兜：腿/躯干照常走，**手臂用 IK 按到兜口**（不摆臂）。
    //   和 loiter 用的是同一套目标点算法（Chest + FWD/SIDE/UP 偏移），所以站着和走着时
    //   手落在同一个位置，切换时不会跳。pocketW 是权重（1 = 完全插兜），<1 时和走路的摆臂做 slerp。
    if (!this._building && p.pocketW > 0.001) {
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

    if (this._building) return;      // 建表模式到此为止（不插兜、不锁脚、不写调试信息）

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
      // 贴地两兄弟（探针/调参台用）：drop = 最低那只脚比 rest 低多少（= 至少要抬多高），
      // lift = 实际抬了多少（查表值）。lift − drop > 0 的那部分就是"这只脚悬空的毫米数"。
      drop: +(this._dbgDrop ?? 0).toFixed(4), lift: +(this._dbgLift ?? 0).toFixed(4),
      hipZ: hips >= 0 ? +sk.p[hips].z.toFixed(4) : 0,
      soak: +(this._dbgSoak ?? 0).toFixed(4), knee: this._dbgKnee | 0, kneeLeft: +(this._dbgKneeLeft ?? 0).toFixed(4),
    };
  }
}
