// 走路：程序化步态 + 两骨 IK 锁脚 + **脚掌滚动** + **落地缓冲** + **零延迟骨盆曲线**。
//
// 为什么脚一定不会滑：
//   相位不是按时间推的，是按**位移**推的（phase += 速度·dt / 步幅）。
//   支撑期的接触点在模型空间里以恒定速度从"前"走到"后"，而身体以同样的速度往前走，
//   两者相消 ⇒ 接触点在世界里是钉住的。不需要接触检测、不需要惯性化、不需要脚锁状态机。
//
// ★ 2026-11-19 第一版（换精细化建模时）：以前钉的是**踝**，而脚掌还绕着踝转 ——
//   脚跟落地→前掌蹬地这一段里踝走直线、脚在转，接触点其实一直在滑。
//   现在改成三段式滚动，每一段的**支点**钉死在地上，踝的位置由支点反解：
//
//       θ < 0（脚尖上翘，跟着地）：ankle = heel  − R(θ)·(0, +heelBack, −ankleZ)
//       θ = 0（全掌）：            ankle 沿直线从"前"走到"后"
//       θ > 0（脚尖下压，前掌蹬地）：ankle = ball  − R(θ)·(0, −ballFwd,  −ankleZ)
//
//   两端 θ 恰好都是 0，所以滚动段和直线段**严丝合缝**（不是近似拼的）。
//
// ★ 2026-11-19 第二版（"走一步跺一次脚"）：几何全对，硬的是**动态**。四处：
//   ① 摆动脚的竖直轨迹是 sin(πu)：落地那一刻还有 0.47 m/s 的向下速度，下一帧变 0
//      —— 这不叫落地，这叫砸地。      → 改 sin²(πu)：两端导数为 0。
//   ② 摆动脚的水平轨迹是 smoothstep：落地那一刻脚相对地面还有 v 的前进速度，
//      然后瞬间钉死 —— "滑进去再粘住"。  → 改三次 Hermite，两端斜率 = v ⇒ 世界速度 0。
//   ③ 骨盆高度用的是"几何上限 + 一阶滞后 + 硬截断"：滞后让它落后 1/3 帧、截断在谷底
//      一刀切，髋高成了锯齿（下快、上慢、底一刀），整个人每秒被砸两下。
//      → 去掉滞后。但光去滞后还不够：那个上限本身在相位上是**几乎分段的直线**
//        （腿伸展时 sqrt 很平，到顶又被站立高度削平），拐点处曲率是几十 m/s²，
//        真人这里接近正弦。所以改成"整圈算好 + 环形低通 + 整体下压"：
//        相位是确定量 ⇒ 可以非因果滤波 ⇒ 零延迟、可周期化、每帧只查表。
//   ④ 左右两步不一样深（实测两次触地髋高 0.798 / 0.837）—— 不是参数问题，是这副骨架
//      的 bind pose 扭着：两髋前后差 9.2 cm。用同一条站线，前伸的那条腿永远多够 4 cm。
//      → 每只脚走**自己髋关节正下方**那条线（见 enter()）。实测残差 0.1 mm。
//
// 引用：关键帧（contact / down / passing / up）与"落地要缓冲"见 Richard Williams
// 《The Animator's Survival Kit》；脚掌两段 pitch 滚动（交接时刻其中一个必须为 0）
// 见 Disney "Interactive Design of Stylized Walking Gaits"；"先定脚印世界位置、再定
// 骨盆轨迹、最后两骨 IK"这个顺序见 footprintjs/storyreel 的 walk.mjs —— 它的参数就叫
// dip / settle / anticipate / lift，本文件的 settle / settleLag 与之同义。
//
// 坐标系（模型空间）：x=右, y=后, z=上。前进 = −y。
import * as THREE from 'three';
import { solveLeg } from '../ik.js';

export const WALK_DEFAULTS = {
  stride: 1.05,        // 一个循环（两步）走多远，米
  speed: 1.05,         // 米/秒（默认 = stride / 1.0 s）
  duty: 0.62,          // 支撑期占比（0.5~0.7 之间最像人走）
  stepH: 0.06,         // 摆动期抬脚高度
  ankleZ: 0.1074,      // 踝关节离地高度（= 烘焙时的绑定值）
  kneeOut: 0,         // 膝盖外张 0..1（0 = 纯膝朝前）；站/走姿一般留 0
  heelStrike: -12,     // 脚跟着地时的脚掌角（度，负 = 脚尖上翘）
  toeOff: 18,          // 脚尖蹬地时的脚掌角（度，正 = 脚尖下压）
  heelBack: 0.07,      // 脚跟支点在踝后方多远（米）
  ballFwd: 0.13,       // 前掌支点在踝前方多远（米）
  flatIn: 0.18,        // 支撑期内"落到全掌"的进度（0..1）
  flatOut: 0.62,       // 支撑期内"开始抬跟"的进度（0..1）
  landSoft: 1.0,       // 落地软化：1 = sin²(πu)（触地瞬间竖直速度≈0），0 = 旧的 sin(πu)
  toeTrail: 1.0,       // 水平拖尾：1 = 与支撑期的后移速度连续（触地世界速度 = 0），0 = 旧版
  swingDorsi: 10,      // 摆动期脚尖上抬（度）：净空 + 落地前"预备"
  hipBlend: 350,       // 骨盆高度的软最小值刚度（1/m）：越大越接近硬约束
  hipSmooth: 3.5,      // 骨盆曲线的低通宽度（表上一圈 64 个采样点）：0 = 不滤
  // ---- 骨盆曲线的"权威"（2026-11-19 第三版）----
  // 几何上限这条曲线在双支撑处是一个**尖**（两条腿的可达距离在下包络上相交），
  // 而它是"必须 ≤"的硬边界。贴着它走 ⇒ 骨盆谷底必然是 V 形，二阶导 30+ m/s²，
  // 每秒被砸两下 = "跺脚"。真人的做法是让骨盆**主动沉到上限以下**，靠屈膝把这段吃掉。
  // 所以：先用高斯把上限抹成一条平滑基底（这一步会把谷底抬高 ~15 mm），
  // 再用一个**更宽**的核把"越限量"抹开、整体下压回去。
  // 旧版用的是 σ=1.2 的窄核迭代，下压形状完全跟着越限量走 ⇒ 尖角原样保留。
  hipDip: 6,           // 回压核宽度（表采样点数，64 点 = 一圈）：越大越柔，0 = 回退旧算法
  hipClear: 0.002,     // 额外留白（米）：保证处处落在上限之下，钳制永不触发
  // ---- 落地缓冲（weight acceptance / 动画里的 "down" 姿态）----
  // 纯几何解的最低点正好在**触地那一帧**，而且那一刻腿是伸直的 —— 读起来像"踩高跷"。
  // 真人是在触地**之后**才把骨盆压到最低、用屈膝把冲击吃掉（contact → down → passing）。
  // ⚠ 灵敏度很高：靠近伸直时"腿短 5 mm ⇔ 膝弯 9°"，所以给 3~6 mm，别给 2 cm。
  settle: 0.005,       // 落地缓冲深度（米，0 = 纯几何解）
  settleLag: 0.10,     // 脉冲峰值相对触地的相位延迟（0..1），真人约 0.08~0.15
  pelvisSway: 0.018,   // 骨盆左右摆
  pelvisYaw: 4.5,      // 骨盆扭转（度）
  pelvisRoll: 1.5,     // 骨盆侧倾（度）
  // 静态侧倾（度，正 = 抬高左髋）。**不是审美参数，是补腿长差**：
  // 这副骨架左腿骨总长 0.7708 m、右腿 0.7643 m，差 6.5 mm。骨盆上限取短的那条
  // （见 enter 里 legLen 取 min），于是长的那条永远多 6.5 mm 余量 ——
  // 两骨 IK 在接近伸直处 1 mm ≈ 2°，左膝因此常年比右膝多弯 ~15°
  // （绑定时左膝 15.6°、右膝 3.2°，正是这个差）。真人遇到腿长差也是抬一侧髋代偿。
  // 经验值 ≈ atan(6.5 mm / 0.19 m 髋宽) ≈ 2°；按左右膝角实测扫一遍再定。
  pelvisTilt: 2,
  // 上半身分段延迟（一个周期的比例）：骨盆是主动件，胸腔/颈/头依次慢半拍。
  // 这是"人味"里最便宜的一条 —— 手 K 的走路之所以活，一半靠这个 overlap。
  bodyLag: 0.045,
  shoulderCounter: 0.55, // 脊柱反向扭转系数（肩与髋反向）
  armSwing: 14,        // 手臂前后摆幅（度，绕模型 X 轴 = 真正的"前后"）
  armOut: 0,           // 手臂自然外张（度）
  elbow: 0,            // 肘部常弯（度）
  elbowSwing: 12,      // 自由手的前臂随摆（度）：前摆时肘弯得更多
  steadySwing: 0.3,    // 持物手摆幅相对系数（撑伞那只手不该跟着甩）
  lean: 3.0,           // 躯干前倾（度）
  chestBob: 1.2,       // 胸腔随步频的小起伏（度）
  headBob: 1.0,        // 头部反向小起伏（度）
  headStab: 0.6,       // 头部稳定系数（0=跟着躯干晃，1=完全稳定）
  reach: 0.995,        // 腿长使用比例（0.995 = 几乎伸直，只留 0.5% 防 IK 锁死）
  // 插兜：'L' / 'R' / null。插兜的那只手臂不参与摆动
  pocket: null,
  pocketIn: 14,        // 上臂内收（度，绕 Y 轴）
  pocketBack: 8,       // 上臂后摆（度，绕 Y 轴）
  pocketElbow: -62,    // 前臂内折（度）
  // 持物手（例如撑伞的右手）：摆臂时用手腕反向补回来，让手里的东西别跟着甩
  steadyHand: null,    // 'L' / 'R' / null
  steadyK: 0.65,       // 补偿比例（0 = 不补，1 = 完全抵消）
};

const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (u) => u * u * (3 - 2 * u);
// 五次平滑：两端的一阶、二阶导数都是 0（脚的加减速因此没有"起棱"）
const smooth5 = (u) => u * u * u * (u * (u * 6 - 15) + 10);
/** 平滑最小值：恒 ≤ 硬 min，且处处 C∞。
 *  骨盆高度必须"腿够得着"，但直接取 min 会在两条腿交接的那一帧留下一个 V 形尖角。
 *  这里只用它把"哪条腿在卡"这个交接磨圆；整条曲线的平滑交给相位表（见 _ensureHipTable）。 */
function softMin(a, b, k) {
  const d = (a - b) * k;
  if (d > 40) return b;                 // exp 溢出区，直接退化成硬 min
  if (d < -40) return a;
  return a - Math.log1p(Math.exp(d)) / k;
}

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const _hipP = new THREE.Vector3();
const RAD = Math.PI / 180;
/** 环形高斯低通：把一圈相位上的量平滑，首尾相接（步态是周期的，接缝必须无痕）。
 *  sigma 的单位是"表的采样点个数"。 */
function gaussCyclic(src, sigma) {
  const N = src.length;
  const out = new Float64Array(N);
  if (!(sigma > 0.05)) { out.set(src); return out; }
  const K = Math.max(1, Math.ceil(sigma * 3));
  const wts = new Float64Array(2 * K + 1);
  let sum = 0;
  for (let k = -K; k <= K; k++) { const v = Math.exp(-0.5 * (k / sigma) ** 2); wts[k + K] = v; sum += v; }
  for (let i = 0; i < N; i++) {
    let acc = 0;
    for (let k = -K; k <= K; k++) acc += src[(i + k + N * 4) % N] * wts[k + K];
    out[i] = acc / sum;
  }
  return out;
}
/** 骨盆高度相位表的采样数（一圈几个点）。64 点 = 5.6°，配合 Catmull-Rom 插值足够。 */
const HIP_TABLE_N = 64;

export class WalkMotion {
  constructor(params = {}) {
    this.p = { ...WALK_DEFAULTS, ...params };
    this.name = 'walk';
    this._tl = new THREE.Vector3();
    this._tr = new THREE.Vector3();
    this._hipZ = 0;
    this._footX = null;
    this._footY = null;
    this._hipTab = null;          // 相位表（Float64Array，长度 HIP_TABLE_N）
    this._hipSig = '';            // 建表时的参数签名：变了就重建
    this._aimBuf = { L: {}, R: {} };
    this._tmpA = {}; this._tmpB = {};
  }

  enter(sk, inst) {
    inst.phase = 0;
    inst.laps = 0;
    inst.travel = 0;
    // 回绑定姿势再取脚位：直接从**当前姿势**读，从坐姿切走路的角色会拿到坐姿的踝位
    if (sk.reset) sk.reset();
    sk.update();
    // 左右脚的固有横向位置（模型空间的踝位，不是相对小腿的局部偏移 ——
    // 后者在新模型上恒等于 0，会让双脚挤到中线上）
    const l = sk.bone('Foot.L'), r = sk.bone('Foot.R');
    this._footX = {
      L: l >= 0 ? sk.pos(l).x : 0.105,
      R: r >= 0 ? sk.pos(r).x : -0.105,
    };
    // ★ 每只脚的"站线"要落在**自己那条腿的髋关节正下方**，不能用同一条中线。
    //   这副骨架的 bind pose 是扭着的：左髋在骨盆中心**后** 4.2 cm、右髋在**前** 5.0 cm
    //   （肩线同样偏 ~26°）。两侧用同一条 y 中线的话，前伸那一侧的腿永远比另一侧多够
    //   9.2 cm ⇒ "腿够得着"的骨盆上限在左右两步上差 4 cm ⇒ 走起来一瘸一拐
    //   （2026-11-19 实测：两次触地的髋高 0.798 / 0.837，改成各自中线后残差 0.1 mm）。
    //   代价只是两只脚的前后错开 9 cm —— 那本来就是这副骨架站着的形状。
    const hl = sk.bone('UpperLeg.L'), hr = sk.bone('UpperLeg.R');
    this._footY = {
      L: hl >= 0 ? sk.pos(hl).y : 0,
      R: hr >= 0 ? sk.pos(hr).y : 0,
    };
    sk.update();
    // 两条腿的长度取**短的**那条：左右腿不等长时（AI 模型常见），
    // 用长的那条反解会让另一条永远差一点点够不着。
    let legLen = Infinity;
    for (const side of ['L', 'R']) {
      const hb = sk.bone(`UpperLeg.${side}`), kb = sk.bone(`LowerLeg.${side}`), fb = sk.bone(`Foot.${side}`);
      if (hb < 0 || kb < 0 || fb < 0) continue;
      const L1 = sk.pos(hb, new THREE.Vector3()).distanceTo(sk.pos(kb, new THREE.Vector3()));
      const L2 = sk.pos(kb, new THREE.Vector3()).distanceTo(sk.pos(fb, new THREE.Vector3()));
      legLen = Math.min(legLen, (L1 + L2) * this.p.reach);
    }
    this._legLen = Number.isFinite(legLen) ? legLen : 0.77;
    this._hipRest = sk.bone('Hips') >= 0 ? sk.restP[sk.bone('Hips')].z : 0.88;
    this._hipZ = NaN;                     // 第一帧直接就位
    this._hipTab = null;                  // 骨架换了 ⇒ 表作废
    this._hipSig = '';
  }

  /** 支撑期第 u 段（0..1）：返回踝目标 y/z 与脚掌角（度）。
   *  三段：脚跟滚动 / 全掌直线 / 前掌滚动，支点钉在地面上。
   *  y0 = 这只脚的站线中线（= 它自己髋关节的 y，见 enter()）。 */
  _stance(u, out, y0 = 0) {
    const p = this.p;
    const A = p.stride * p.duty * 0.5;              // 支撑期踝在模型空间走过的半幅
    const yLine = y0 - A + 2 * A * u;
    const az = p.ankleZ, hb = p.heelBack, bf = p.ballFwd;
    if (u < p.flatIn) {
      // 绕脚跟：θ 从 heelStrike（负）回到 0。
      // 支点必须跟着身体往后走（模型空间里 u 每增加 1 就退 2A），这样它在**世界里**才是钉住的；
      // 写成常数的话支点会钉在模型空间，脚跟照样滑。
      const th = p.heelStrike * (1 - smooth(u / Math.max(p.flatIn, 1e-4))) * RAD;
      const c = Math.cos(th), s = Math.sin(th);
      const heelY = yLine + hb;
      const vy = hb, vz = -az;                      // 踝 → 脚跟（模型空间）
      out.y = heelY - (vy * c - vz * s);
      out.z = -(vy * s + vz * c);
      out.pitch = th / RAD;
      out.contact = heelY;
      return out;
    }
    if (u > p.flatOut) {
      const th = p.toeOff * smooth((u - p.flatOut) / Math.max(1 - p.flatOut, 1e-4)) * RAD;
      const c = Math.cos(th), s = Math.sin(th);
      const ballY = yLine - bf;
      const vy = -bf, vz = -az;
      out.y = ballY - (vy * c - vz * s);
      out.z = -(vy * s + vz * c);
      out.pitch = th / RAD;
      out.contact = ballY;
      return out;
    }
    out.y = yLine; out.z = az; out.pitch = 0; out.contact = yLine - bf;
    return out;
  }

  /** 两条腿在这一相位的踝目标（支撑期滚动，摆动期抬起弧线）。
   *  返回的是**内部复用**的缓冲，只读、别存引用。 */
  _aim(ph) {
    const p = this.p;
    const out = this._aimBuf;
    const yL = this._footY ? this._footY.L : 0;
    const yR = this._footY ? this._footY.R : 0;
    // 摆动期的水平拖尾量：m = v·swingT ⇒ 摆动期两端在模型空间的速度 = 支撑期的速度，
    // 也就是**世界速度连续**（离地不弹、触地不滑）。两端共用同一个 m，即三次 Hermite。
    const swingT = (p.stride / Math.max(1e-4, p.speed)) * (1 - p.duty);
    const m = p.toeTrail * p.speed * swingT;
    for (const side of ['L', 'R']) {
      const y0 = side === 'L' ? yL : yR;
      const lp = this._legPhase(ph, side);
      const t = side === 'L' ? out.L : out.R;
      if (lp < p.duty) {
        this._stance(lp / p.duty, t, y0);
      } else {
        const u = (lp - p.duty) / (1 - p.duty);
        const e = smooth5(u);
        const aS = this._stance(0, this._tmpA, y0);
        const bS = this._stance(1, this._tmpB, y0);
        // 水平：三次 Hermite（两端位置对、两端斜率都是 m）
        t.y = (bS.y * (2 * u * u * u - 3 * u * u + 1)
             + aS.y * (3 * u * u - 2 * u * u * u)
             + m * (u * u * u - 2 * u * u + u)
             + m * (u * u * u - u * u));
        // 竖直：sin² → 两端导数为 0（触地竖直速度 ≈ 0 ⇒ 放下脚，不是砸下去）。
        //   底下的 lerp 用五次平滑，所以"从蹬地高度收回踝高"这一项也不带初速。
        const bell = Math.sin(Math.PI * u);
        const lift = lerp(bell, bell * bell, p.landSoft);
        t.z = lerp(bS.z, aS.z, e) + p.stepH * lift;
        // 脚掌角：蹬地角 → 着地角，中段再上抬一点（净空 + 落地前的"预备"）
        t.pitch = lerp(p.toeOff, p.heelStrike, e) - p.swingDorsi * bell;
      }
    }
    return out;
  }

  /** 把骨盆摆到"站立高度"、只做骨盆自己的摆/扭，然后量出两条髋关节的真实位置。
   *  返回这个相位上骨盆允许的最高高度（几何上限 + 落地缓冲）。 */
  _hipLimitAt(sk, ph) {
    const p = this.p;
    const aim = this._aim(ph);
    const hips = sk.bone('Hips');
    if (sk.reset) sk.reset();
    if (hips >= 0) sk.p[hips].set(p.pelvisSway * Math.sin(2 * Math.PI * ph), 0, this._hipRest);
    const w = 2 * Math.PI * ph;
    sk.rotateWorld('Hips', Z, p.pelvisYaw * Math.sin(w));
    sk.rotateWorld('Hips', Y, p.pelvisRoll * Math.cos(w) - (p.pelvisTilt || 0));
    sk.update();
    let hz = this._hipRest;
    for (const side of ['L', 'R']) {
      const t = aim[side];
      const hb = sk.bone(`UpperLeg.${side}`);
      const hp = hb >= 0 ? sk.pos(hb, _hipP) : _hipP.set(this._footX[side], 0, this._hipRest);
      const dy = t.y - hp.y, dx = this._footX[side] - hp.x;
      const reach = Math.sqrt(Math.max(0.01, this._legLen * this._legLen - dy * dy - dx * dx));
      hz = softMin(hz, t.z + reach, p.hipBlend);
    }
    // 落地缓冲：在几何上限之下再减一个小脉冲（触地后 settleLag 个周期到峰）。
    // 只能往下减 —— 越低越"够得着"，所以不会破坏锁脚；膝关节因此有一次屈伸，
    // 读起来才是"把重量压到脚上"，而不是"踩高跷"。
    if (p.settle > 0) {
      const bump = 0.5 + 0.5 * Math.cos(2 * Math.PI * 2 * (ph - p.settleLag));
      hz -= p.settle * bump * bump;              // 平方 → 零交叉处导数也是 0（不留棱）
    }
    return hz;
  }

  /** 相位签名：这些参数一变，骨盆高度表就要重建。 */
  _hipSigOf() {
    const p = this.p;
    return [p.stride, p.duty, p.ankleZ, p.heelBack, p.ballFwd, p.heelStrike, p.toeOff,
      p.flatIn, p.flatOut, p.stepH, p.landSoft, p.toeTrail, p.swingDorsi,
      p.pelvisSway, p.pelvisYaw, p.pelvisRoll, p.pelvisTilt, p.settle, p.settleLag,
      p.hipBlend, p.hipSmooth, p.hipDip, p.hipClear, p.reach].join(',');
  }

  /** 骨盆高度的相位表入口：整圈量几何上限，再按 hipDip 选择建表算法。
   *
   *  为什么要预计算：相位是确定量，所以可以**非因果**滤波（零相位延迟）。
   *  因果滤波（一阶滞后）会落后 1/3 帧，再配硬截断就是锯齿 —— 第二版正是这么回事。 */
  _ensureHipTable(sk) {
    const sig = this._hipSigOf();
    if (this._hipTab && sig === this._hipSig) return;
    const N = HIP_TABLE_N;
    const raw = new Float64Array(N);
    for (let i = 0; i < N; i++) raw[i] = this._hipLimitAt(sk, i / N);
    this._hipTab = this.p.hipDip > 0.5 ? this._hipTableDip(raw) : this._hipTableLegacy(raw);
    this._hipSig = sig;
    this._hipStat = this._measureTab();
    if (sk.reset) sk.reset();          // 建表把姿势摆花了，交还给 apply 的正常流程
  }

  /** 建表后顺手量一下这条曲线的"品质"：峰峰值、峰速度、**峰加速度**。
   *  峰加速度是"跺脚"的量化定义 —— 真人约 4 m/s²，旧的 V 形谷底是 36。
   *  只在重建时算一次（64 点表 → 128 点采样），拖滑条时能实时看到数字。 */
  _measureTab() {
    const M = 128;
    const dt = (this.p.stride / Math.max(1e-4, this.p.speed)) / M;
    const hs = new Float64Array(M);
    for (let i = 0; i < M; i++) hs[i] = this._hipAt(i / M);
    let vmax = 0, amax = 0, hi = -Infinity, lo = Infinity;
    for (let i = 0; i < M; i++) {
      const im = (i - 1 + M) % M, ip = (i + 1) % M;
      const v = (hs[ip] - hs[im]) / (2 * dt);
      const a = (hs[ip] - 2 * hs[i] + hs[im]) / (dt * dt);
      if (Math.abs(v) > vmax) vmax = Math.abs(v);
      if (Math.abs(a) > amax) amax = Math.abs(a);
      hi = Math.max(hi, hs[i]); lo = Math.min(lo, hs[i]);
    }
    return { bob: hi - lo, vmax, amax };
  }

  /** ★ 现行算法：平滑基底 + **宽核**下压。
   *
   *  第一步 base = gauss(raw, hipSmooth)：把下包络的那个 V 尖抹成一条 C∞ 曲线。
   *  但高斯的性质决定了它在尖角处**抬高**（≈ σ·m·0.8，本 rig 约 15 mm），
   *  所以 base 会局部越过 raw —— 必须压回去，否则腿够不着。
   *
   *  第二步是关键：把越限量 over 用**更宽的核**（hipDip，默认 6/64 圈 ≈ 0.09 周期）
   *  抹开，再整体减去。因为下压项现在是宽的，它自己的二阶导很小；
   *  而旧版用 σ=1.2 的窄核迭代，下压形状完全复制越限量 ⇒ 尖角原样保留
   *  （实测 a_max 36.6 → 6.4 m/s²，bob 与膝角几乎不变）。
   *
   *  第三步 need 系数：高斯会把窄脉冲的**峰值摊薄**，所以抹开后的 dip 峰值低于 over，
   *  直接减还不够。取 max(over/dip) 把所有采样点一起放大，保证处处真的压到下面。 */
  _hipTableDip(raw) {
    const N = raw.length;
    const base = gaussCyclic(raw, Math.max(0, this.p.hipSmooth));
    const over = new Float64Array(N);
    for (let i = 0; i < N; i++) over[i] = Math.max(0, base[i] - raw[i]);
    const dip = gaussCyclic(over, Math.max(0.6, this.p.hipDip));
    let need = 0;
    for (let i = 0; i < N; i++) {
      if (over[i] > 1e-9) need = Math.max(need, over[i] / Math.max(dip[i], 1e-9));
    }
    const k = need * 1.02;                       // 2% 富余：Catmull-Rom 在采样点间会过冲
    const eps = Math.max(0, this.p.hipClear);
    const hz = new Float64Array(N);
    for (let i = 0; i < N; i++) hz[i] = base[i] - dip[i] * k - eps;
    return hz;
  }

  /** 旧算法（hipDip = 0 时回退）：高斯 + σ=1.2 窄核迭代回压。
   *  留在这里是为了 A/B —— 它把尖角磨圆了但没磨平，谷底二阶导仍是 30+ m/s²。 */
  _hipTableLegacy(raw) {
    const N = raw.length;
    let hz = raw;
    const sigma = Math.max(0, this.p.hipSmooth);
    if (sigma > 0.05) {
      hz = gaussCyclic(raw, sigma);
      // 迭代：把"越过 raw"的余量平滑后减回去，直到处处 ≤ raw
      for (let it = 0; it < 6; it++) {
        let worst = 0;
        const over = new Float64Array(N);
        for (let i = 0; i < N; i++) {
          const o = hz[i] - raw[i];
          if (o > 0) { over[i] = o; if (o > worst) worst = o; }
        }
        if (worst < 1e-5) break;
        const os = gaussCyclic(over, 1.2);
        for (let i = 0; i < N; i++) hz[i] -= Math.max(os[i], over[i]) * 1.02;
      }
      // 再整体留 1 mm 余量：Catmull-Rom 在采样点之间会过冲零点几毫米，
      // 一旦过冲就会被 apply() 里那道"当帧几何上限"的保底 min 咬到 ——
      // 咬一口就把低通白做了（实测会把峰值速度从 0.35 顶回 0.70 m/s）。
      for (let i = 0; i < N; i++) hz[i] -= 0.001;
    }
    return hz;
  }

  /** 查表（Catmull-Rom）：处处 C1，帧与帧之间不会有台阶。 */
  _hipAt(ph) {
    const tab = this._hipTab;
    const N = tab.length;
    const x = (((ph % 1) + 1) % 1) * N;
    const i = Math.floor(x), f = x - i;
    const p0 = tab[(i - 1 + N * 2) % N], p1 = tab[i % N];
    const p2 = tab[(i + 1) % N], p3 = tab[(i + 2) % N];
    const f2 = f * f, f3 = f2 * f;
    return 0.5 * ((2 * p1) + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f2
                + (-p0 + 3 * p1 - 3 * p2 + p3) * f3);
  }

  apply(sk, inst, dt) {
    const p = this.p;
    // 速度可以被外层缩放（例如"看摊位时减速"）；相位按位移推，所以变速不会滑脚
    const sp = Math.max(1e-4, p.speed * (inst.speedScale ?? 1));
    const cycleT = p.stride / sp;

    // ① 相位按位移推进
    let ph = inst.phase + (dt > 0 ? dt / cycleT : 0);
    if (ph >= 1) { ph -= Math.floor(ph); inst.laps += 1; }
    inst.phase = ph;
    inst.speed = sp;
    inst.travel = (inst.laps + ph) * p.stride;

    // ② 骨盆高度查表（参数变了会在这里重建：64 次摆姿势，只在动滑条时发生）
    this._ensureHipTable(sk);

    // ③ 两条腿的踝目标（支撑期滚动 / 摆动期抬起弧线）
    const aim = this._aim(ph);

    // ④ 骨盆：横向摆 + 摆到站立高度，先量真实髋位（表已经算过一遍，这里是为了
    //    兜住"参数刚改完、表还没重建"的那一两帧）
    const hips = sk.bone('Hips');
    if (hips >= 0) sk.p[hips].set(p.pelvisSway * Math.sin(2 * Math.PI * ph), 0, this._hipRest);
    const w = 2 * Math.PI * ph;
    sk.rotateWorld('Hips', Z, p.pelvisYaw * Math.sin(w));
    sk.rotateWorld('Hips', Y, p.pelvisRoll * Math.cos(w) - (p.pelvisTilt || 0));
    sk.update();

    let hzGeo = this._hipRest;
    for (const side of ['L', 'R']) {
      const t = aim[side];
      const hb = sk.bone(`UpperLeg.${side}`);
      const hp = hb >= 0 ? sk.pos(hb, _hipP) : _hipP.set(this._footX[side], 0, this._hipRest);
      const dy = t.y - hp.y, dx = this._footX[side] - hp.x;
      const reach = Math.sqrt(Math.max(0.01, this._legLen * this._legLen - dy * dy - dx * dx));
      hzGeo = softMin(hzGeo, t.z + reach, p.hipBlend);
    }
    inst.hipGeo = hzGeo;
    // 表给的是"低通后的整圈高度"，它已经 ≤ 几何上限；再跟当帧上限取一次 min 只是保险。
    this._hipZ = Math.min(this._hipAt(ph), hzGeo);
    if (hips >= 0) { sk.p[hips].z = this._hipZ; sk.update(); }  // 只改高度，x/y 不动

    // ⑤ 脊柱反向、脖子再抵消一部分 —— 全部用模型空间轴。
    //    bodyLag：骨盆是主动件，胸腔 → 颈 → 头 依次慢半拍（overlap / follow-through）。
    //    腿不吃这个延迟，所以触地精度一点不受影响；错开的只有上身相位。
    const lag = Math.max(0, p.bodyLag || 0);
    const wc = 2 * Math.PI * (ph - lag * 0.35);
    const wn = 2 * Math.PI * (ph - lag * 0.65);
    const whp = 2 * Math.PI * (ph - lag);
    sk.rotateWorld('Spine', Z, -p.pelvisYaw * p.shoulderCounter * Math.sin(wc));
    sk.rotateWorld('Spine', X, p.lean);
    sk.rotateWorld('Chest', X, p.lean * 0.4 + p.chestBob * Math.cos(2 * wc));
    sk.rotateWorld('Neck', Z, -p.pelvisYaw * p.shoulderCounter * p.headStab * Math.sin(wn));
    sk.rotateWorld('Neck', X, -p.lean * 0.6 - p.chestBob * 0.5 * Math.cos(2 * wn));
    sk.rotateWorld('Head', X, -p.headBob * Math.cos(2 * whp));

    // ⑥ 手臂：前后摆（绕模型空间 X 轴），不是左右甩
    for (const side of ['L', 'R']) {
      const lp = this._legPhase(ph, side);
      const swing = Math.cos(2 * Math.PI * lp);
      if (p.pocket === side) {
        // 插兜：上臂内收 + 略后摆，前臂前折，手落在髋前；插兜的那只不摆
        sk.rotateWorld(`UpperArm.${side}`, Y, (side === 'L' ? 1 : -1) * p.pocketIn);
        sk.rotateWorld(`UpperArm.${side}`, X, p.pocketBack);
        sk.rotateWorld(`LowerArm.${side}`, X, p.pocketElbow);
        sk.rotateWorld(`Hand.${side}`, X, -8);
        continue;
      }
      // 持物手（撑伞）：摆幅压到 steadySwing 倍 —— 真撑伞的人那只胳膊几乎是端着的
      const k = p.steadyHand === side ? p.steadySwing : 1;
      sk.rotateWorld(`UpperArm.${side}`, X, p.armSwing * k * swing);
      sk.rotateWorld(`UpperArm.${side}`, Z, (side === 'L' ? 1 : -1) * p.armOut);
      // 肘：自由手随前摆弯一点（真人的肘不是一根棍）；持物手只吃常弯，免得伞跟着甩
      const elbow = p.elbow + (k < 1 ? 0 : Math.max(0, swing) * p.elbowSwing);
      sk.rotateWorld(`LowerArm.${side}`, X, -elbow);
      sk.rotateWorld(`Shoulder.${side}`, X, p.armSwing * k * swing * 0.12);
      // 持物手：手腕反向补一点，伞/手机别跟着摆臂甩
      if (p.steadyHand === side && p.steadyK > 0) {
        sk.rotateWorld(`Hand.${side}`, X, -p.steadyK * p.armSwing * p.steadySwing * swing * 1.12);
      }
    }
    sk.update();

    // ⑦ 腿：三段式脚掌滚动 + IK 钉踝（目标在 ③ 里已经算好）
    let over = 0;
    for (const side of ['L', 'R']) {
      const t = side === 'L' ? this._tl : this._tr;
      const g = aim[side];
      t.set(this._footX[side], g.y, g.z);
      over = Math.max(over, solveLeg(sk, side, t, g.pitch, p.reach, p.kneeOut));
    }
    inst.reachOver = over;
    inst.hipZ = this._hipZ;
    inst.hipStat = this._hipStat;   // { bob, vmax, amax }：调参台的状态行要用
  }

  _legPhase(ph, side) {
    let lp = ph + (side === 'R' ? 0.5 : 0);
    lp -= Math.floor(lp);
    return lp;
  }
}
