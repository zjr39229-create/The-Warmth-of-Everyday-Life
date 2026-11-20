// 充电动画：两件刚体在一个竖直平面里的**编排**（纯几何，不 import three，node 可直接跑）。
//
// 为什么单独一个文件：
//   ① 它是纯几何 —— 没有 uniform、没有状态机、没有 performance.now()，所以能单测
//      （test/charge-choreo.test.mjs 把"共面 / 边平行 / 不穿桌面 / 远端刚好落地"逐条钉死）；
//   ② 导演的编排是按**节拍**讲的，代码也按节拍写：加删一个节拍只改 _phaseAt()；
//   ③ 所有数字都在 CONFIG.charge.choreo 里，调参台拖一下下一帧就变（见 _sig()）。
//
// ---------------------------------------------------------------- 坐标系（读其余部分前先看这段）
//   up    = 桌面法向（世界单位向量；注意本场景 Y 朝下，up 不是 (0,1,0)）
//   axis  = 共享边（导演说的"虚拟水平轴"）的方向：⊥ up，所以它是水平的
//   d     = cross(up, axis)，也在水平面内 —— 它从**充电宝指向手机那一侧**
//   (d, up) 张成"倾斜所在的那个竖直平面"，axis 是该平面的法向。
//   平面内一点记作 (u, h)：u 沿 d、h 沿 up。绕 axis 转 φ 就是平面内的旋转
//       (u, h) → (u cosφ − h sinφ, u sinφ + h cosφ)
//   于是"手机远端落没落地""充电宝会不会穿桌面""最后要转多少度"全在这个二维表示里解，
//   一次三角函数都不用迭代（见 _tipAngle()）。三维那边只留三次矩阵乘。
//
// ---------------------------------------------------------------- 节拍（导演原话 → 代码）
//   0 idle   两件东西按 props.json 摆在桌上
//   1 rise   点击后**同时**：两者一起升起 riseH；手机额外飞过去，落到"充电宝上表面
//            与手机平面共面、边界线平行"的位置（gap 可调）  ← "手机去找充电宝"
//   2 tilt   绕共享边那条虚拟水平轴一起转到 tiltDeg（+ = 抬手机那一侧）
//   3 seat   手机沿（已倾斜的）平面朝充电宝里挪 seatIn："手机下部与充电宝上部接触"
//   4 untilt 绕同一条轴**反向**转回去
//   5 land   一起缓缓落到桌面（充电宝底面着桌）
//   6 tip    手机比桌面还高一点点；以"接触处"那条线为轴轻轻下转，让远端落到桌面上
//            角度默认 'auto' = 正好落地所需的角度（不是拍脑袋的常数）
//
// 全程只有**两个**自由度在动：锚点 A（共享边中点的世界位置）与转角 θ；手机在"座"里
// 再叠一个平面内位移 glue。所以两件东西在 1~5 拍里是**刚体**，永远共面、边永远平行 ——
// 这不是靠数值凑出来的，是靠参数化保证的。

/** 默认配方（CONFIG.charge.choreo 的出厂值）。单位：米 / 度 / 秒。 */
export const CHARGE_CHOREO_DEFAULTS = {
  align: 'parallel',   // 'parallel' = 手机长边贴充电宝长边；'perpendicular' = 贴短边
  gap: 0.002,          // 手机边 → 充电宝边（米）。0 会让两片点云在接缝处打架
  along: 0,            // 沿共享边再错开多少（米，正 = 往 +axis）
  hover: 0.0008,       // 手机底面离充电宝上表面（米）：躲开共面 z-fighting
  riseH: 0.012,        // 一起升起多高（米）。不够时会被"升起预算"顶上去
  maxRiseH: 0.026,     // 升起**预算**（米）：倾斜角要更高就得抬得更高，超预算就收小角度
  clearMargin: 0.003,  // 升起高度至少留这么多余量（米），防止倾斜时充电宝角穿桌面
  flyArc: 0.02,        // 手机飞行途中的额外抬升（米，抛物线顶点）
  riseSec: 0.9,
  tiltSec: 0.7, tiltDeg: 15,
  seatSec: 0.6, seatIn: 0.008,
  untiltSec: 0.7,
  landSec: 1.1,
  tipSec: 0.9, tipAuto: true, tipDeg: 15,   // tipAuto = 解到"远端正好落地"；关掉才用 tipDeg
  ease: 'smooth',                // 'smooth' | 'in' | 'out' | 'linear'
};

// ---------------------------------------------------------------- 小向量 / 矩阵工具
// 一律用 length-3 数组 + **列主序** 9 元组（与 THREE.Matrix3.elements 同序），
// 这样 charge.js 那边一句 elements.set() 就能写进 uniform，不用转置。
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const col = (m, i) => [m[i * 3], m[i * 3 + 1], m[i * 3 + 2]];

/** 列向量组装成 3×3（列主序） */
export const m3cols = (c0, c1, c2) => [
  c0[0], c0[1], c0[2],
  c1[0], c1[1], c1[2],
  c2[0], c2[1], c2[2],
];
/** 单位矩阵 */
export const m3I = () => [1, 0, 0, 0, 1, 0, 0, 0, 1];
/** m · v */
export function m3MulV(m, v) {
  return [
    m[0] * v[0] + m[3] * v[1] + m[6] * v[2],
    m[1] * v[0] + m[4] * v[1] + m[7] * v[2],
    m[2] * v[0] + m[5] * v[1] + m[8] * v[2],
  ];
}
/** mᵀ · v（正交基下就是"世界方向 → 局部方向"） */
export function m3TMulV(m, v) {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}
/** a · b（列主序 3×3） */
export function m3Mul(a, b) {
  const o = new Array(9);
  for (let c = 0; c < 3; c++) {
    const x = b[c * 3], y = b[c * 3 + 1], z = b[c * 3 + 2];
    o[c * 3] = a[0] * x + a[3] * y + a[6] * z;
    o[c * 3 + 1] = a[1] * x + a[4] * y + a[7] * z;
    o[c * 3 + 2] = a[2] * x + a[5] * y + a[8] * z;
  }
  return o;
}
/** 绕**单位轴** k 转 rad（Rodrigues，列主序）。θ=0 时**逐位**返回单位阵。 */
export function m3RotAxis(k, rad) {
  if (!rad) return m3I();
  const c = Math.cos(rad), s = Math.sin(rad), t = 1 - c;
  const [x, y, z] = k;
  return [
    t * x * x + c,     t * x * y + s * z, t * x * z - s * y,
    t * x * y - s * z, t * y * y + c,     t * y * z + s * x,
    t * x * z + s * y, t * y * z - s * x, t * z * z + c,
  ];
}
/** 旋转矩阵 → {axis, angle}（最短弧）。用于"手机从原朝向摆到目标朝向"的插值。
 *  轴取自反对称部分 (R − Rᵀ)/2sinθ；θ→π 时退化，改用对称部分（见下）。 */
export function axisAngleFromM3(m) {
  const tr = m[0] + m[4] + m[8];
  let ang = Math.acos(Math.max(-1, Math.min(1, (tr - 1) / 2)));
  if (!Number.isFinite(ang)) ang = 0;
  if (ang < 1e-6) return { axis: [0, 1, 0], angle: 0 };
  // 角度接近 π 时 (m − mᵀ) → 0，改用对称部分求轴（避免除以 sin≈0）
  if (Math.PI - ang < 1e-4) {
    const ax = Math.sqrt(Math.max(0, (m[0] + 1) / 2));
    const ay = Math.sqrt(Math.max(0, (m[4] + 1) / 2));
    const az = Math.sqrt(Math.max(0, (m[8] + 1) / 2));
    const sg = (v) => (v < 0 ? -1 : 1);
    return {
      axis: norm([ax * sg(m[7] - m[5]), ay * sg(m[2] - m[6]), az]),
      angle: ang,
    };
  }
  // 列主序：m[5] = R21、m[7] = R12、m[6] = R02、m[2] = R20、m[1] = R10、m[3] = R01
  const s = 2 * Math.sin(ang);
  return {
    axis: norm([(m[5] - m[7]) / s, (m[6] - m[2]) / s, (m[1] - m[3]) / s]),
    angle: ang,
  };
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const DEG = Math.PI / 180;

/** 缓动：全部返回 0..1 → 0..1 的单调曲线 */
export function ease01(k, kind = 'smooth') {
  const t = clamp(k, 0, 1);
  if (kind === 'linear') return t;
  if (kind === 'in') return t * t;
  if (kind === 'out') return 1 - (1 - t) * (1 - t);
  return t * t * (3 - 2 * t);            // smoothstep
}

/** 包围盒（局部坐标）→ {hx, hy, z0, z1, cx, cy} */
function boxInfo(bb) {
  const [x0, y0, z0, x1, y1, z1] = bb;
  return { hx: (x1 - x0) / 2, hy: (y1 - y0) / 2, z0, z1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

/**
 * 编排器。
 *
 * @param {object} o
 *   up      [x,y,z] 桌面法向（单位向量）
 *   power   { origin:[x,y,z], basis:9, bbox:[x0,y0,z0,x1,y1,z1] }  充电宝（局部盒 → 世界）
 *   phone   同上，手机
 *   cfg     CHARGE_CHOREO_DEFAULTS 那样的配方对象（**引用**，每帧按签名检测改动）
 */
export class ChargeChoreo {
  constructor({ up, power, phone, cfg }) {
    this.up = norm(up);
    this.power = power;
    this.phone = phone;
    this.cfg = cfg || CHARGE_CHOREO_DEFAULTS;
    this._sig = null;
    this.plan = null;     // 由 _build() 填
    this.phases = [];     // [{ id, t0, dur }]
    this.totalSec = 0;
    this._out = null;     // at() 的复用缓冲（避免每帧 new 一堆数组）
    this.rebuild(true);
  }

  /** 配方改了没：把所有数字拍成一个签名，变了就重建（调参台拖滑条下一帧生效） */
  _sigOf() {
    const c = this.cfg;
    let s = String(c.align) + '|' + String(c.tipDeg);
    const keys = ['gap', 'along', 'hover', 'riseH', 'maxRiseH', 'clearMargin', 'flyArc',
      'riseSec', 'tiltSec', 'tiltDeg', 'seatSec', 'seatIn', 'untiltSec', 'landSec', 'tipSec'];
    for (const k of keys) s += '|' + (Number(c[k]) || 0);
    return s;
  }

  /** 强制/按需重建。force=true 用于几何变了（重烘资产、搬道具）之后。 */
  rebuild(force = false) {
    const sig = this._sigOf();
    if (!force && sig === this._sig) return this;
    this._sig = sig;
    this._build();
    return this;
  }

  // ---------------------------------------------------------------- 几何：把"共面 + 边平行"解出来
  _build() {
    const cfg = this.cfg;
    const up = this.up;
    const P = this.power, Q = this.phone;
    const pb = boxInfo(P.bbox), qb = boxInfo(Q.bbox);

    // ① 共享边的方向：平行 = 充电宝长边（局部 x 轴），垂直 = 短边（局部 y 轴）
    const axis0 = cfg.align === 'perpendicular' ? col(P.basis, 1) : col(P.basis, 0);

    // ② 充电宝上表面中心（世界）—— 后面所有 "共面" 都以这个平面为基准；
    //    再算一个"桌面平面"上的中心（= 盒子底面中心），所有高度都相对它量 ——
    //    这样资产将来若把原点挪到几何中心（z0 < 0），这里一行动，别处不用改。
    const topC = add(P.origin, m3MulV(P.basis, [pb.cx, pb.cy, pb.z1]));
    const botC = add(P.origin, m3MulV(P.basis, [pb.cx, pb.cy, pb.z0]));
    const drop = dot(sub(topC, botC), up);      // 上表面离桌面多高（米）

    // ③ axis 的**符号**有两个候选（手机落在充电宝两侧），取"手机行程更短"的那个。
    //    这不是审美选择：符号反了手机会横穿充电宝飞过去，而且会绕 180° 转一圈。
    const qRestY = col(Q.basis, 1);      // 手机自己的长轴（世界）
    let best = null;
    for (const a of [1, -1]) {
      const axis = mul(norm(axis0), a);
      const d = norm(cross(up, axis));
      // 充电宝上表面沿 ±d 的半宽（用盒子的两条边投影，任意朝向都对）
      const dp = Math.abs(dot(d, col(P.basis, 0))) * pb.hx
               + Math.abs(dot(d, col(P.basis, 1))) * pb.hy;
      const travel = cfg.along || 0;
      const target = add(add(topC, mul(d, dp + cfg.gap + qb.hx)), mul(axis, travel));
      // 分数：行程为主；朝向差 180° 再加一点（同样的行程下宁可别转半圈）
      const score = len(sub(target, Q.origin)) + 0.02 * (1 - dot(axis, qRestY));
      if (!best || score < best.score) {
        best = { axis, d, dp, target, score, a };
      }
    }
    const { axis, d, dp } = best;
    const qTarget = best.target;

    // ④ 共享边中点（= 虚拟水平轴所在的那条线）与"手机在座里的固定偏移"
    const seam0 = add(topC, mul(d, dp + cfg.gap));
    const glue0 = add(sub(qTarget, seam0), mul(up, cfg.hover));

    // ⑤ 手机目标朝向：局部 y ∥ axis（长边贴边），局部 z = up，
    //    局部 x = y × up —— 右手系自动给出"朝充电宝"的那一侧，不用试。
    const yq = axis;
    const xq = cross(yq, up);
    const Bq = m3cols(norm(xq), norm(yq), up);

    // ⑥ 手机从原朝向 → 目标朝向的旋转（轴角形式，插值时按角度线性走，是测地线）
    const rel = m3Mul(Bq, transpose(Q.basis));
    const relRot = axisAngleFromM3(rel);

    // ⑦ 升起高度：必须够高，否则倾斜时充电宝的"远侧下角"会插进桌面。
    //    绕共享边（在充电宝上表面靠近手机那条棱上）转 θ 后，离轴最远的下角是
    //    u = −2dp（整个进深都在轴的一侧！）、h = −drop：
    //        高度 = riseH + drop(1−cosθ) − 2dp·sinθ
    //    令它 ≥ 0 得 riseH ≥ (2dp+gap)·sinθ − drop(1−cosθ)。
    //    ⚠ 是 (2dp+gap) 不是 2dp：锚点在**手机那条棱**上，比充电宝远侧底棱还多一个 gap，
    //      那 2 mm 也是力臂（实测漏掉它会穿桌面 0.68 mm）。
    //
    //    ★ 但导演要的是"升起**较小**的高度"。这一条是硬约束：升起预算 maxRiseH 一给，
    //      倾斜角就得让路 —— 想抬得更斜，先接受抬得更高。所以 maxRiseH 是主参数，
    //      超了就把 tiltDeg **自动收小**（并在 metrics.tiltCapped 里如实报出来），
    //      而不是偷偷把整对抬到 4 cm 高。
    const farU = 2 * dp + (cfg.gap || 0);
    const wantDeg = Math.abs(cfg.tiltDeg || 0);
    const budget = Math.max(0, (cfg.maxRiseH ?? 0.022) - (cfg.clearMargin || 0));
    const riseNeedOf = (deg) => {
      const th = deg * DEG;
      return Math.max(0, farU * Math.sin(th) - drop * (1 - Math.cos(th)));
    };
    let usedDeg = wantDeg;
    if (riseNeedOf(wantDeg) > budget) {
      // 单调递增 → 二分（40 次足够把角度收到 1e-9°）
      let lo = 0, hi = wantDeg;
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (riseNeedOf(mid) > budget) hi = mid; else lo = mid;
      }
      usedDeg = lo;
    }
    const need = riseNeedOf(usedDeg);
    const riseH = Math.max(cfg.riseH || 0, need + (cfg.clearMargin || 0));

    // ⑧ 最后一拍的角度：'auto' = 让手机远端正好落到桌面。
    //    平面内：绕 (0,0) 转 φ 后，远端 (u0, h0) 的高度是 u0 sinφ + h0 cosφ，
    //    要求它等于 −drop（桌面在锚点下方 drop 处）。解一次 asin 即可。
    const tip = resolveTip(cfg.tipAuto === false ? cfg.tipDeg : 'auto', {
      u: 2 * qb.hx - (cfg.seatIn || 0),    // 远端到共享边的平面内距离（含 seatIn 的挪动）
      h: cfg.hover || 0,                    // 远端相对锚点的高度（锚点在充电宝上表面）
      drop,                                 // 锚点离桌面多高
    });

    this.plan = {
      pb, qb, axis, d, dp, topC, botC, drop, seam0, glue0, qTarget, Bq, relRot, riseH, tip, need,
      tiltDegUsed: usedDeg, tiltDegWant: wantDeg, side: best.a,
    };

    // ⑨ 节拍表（时间单位：秒）。id 同时是 at() 的返回值，调参台状态栏也读它。
    const seq = [
      ['rise', Math.max(0.01, cfg.riseSec)],
      ['tilt', Math.max(0.001, cfg.tiltSec)],
      ['seat', Math.max(0.001, cfg.seatSec)],
      ['untilt', Math.max(0.001, cfg.untiltSec)],
      ['land', Math.max(0.01, cfg.landSec)],
      ['tip', Math.max(0.01, cfg.tipSec)],
    ];
    let t = 0;
    this.phases = seq.map(([id, dur]) => { const p = { id, t0: t, dur }; t += dur; return p; });
    this.totalSec = t;
  }

  /** 节拍（id / 本拍进度 0..1 / 全局秒数） */
  phaseAt(t) {
    this.rebuild();
    const T = clamp(t, 0, this.totalSec);
    for (const p of this.phases) {
      if (T < p.t0 + p.dur || p === this.phases[this.phases.length - 1]) {
        return { id: p.id, k: clamp((T - p.t0) / p.dur, 0, 1), t: T };
      }
    }
    return { id: 'done', k: 1, t: T };
  }

  /** 最终静止位姿（充上电之后一直停在这里；也用于"充满"那一帧的读数） */
  finalPose(out) { return this.at(this.totalSec, out); }

  /**
   * 取 t 秒时的位姿。
   * @param {number} t
   * @param {object} [out] 可选复用缓冲；**不要在两次调用之间持有它的引用**
   * @returns {{phase:string, k:number, theta:number, tip:number,
   *            power:{o:number[],b:number[]}, phone:{o:number[],b:number[]},
   *            seam:number[]}}
   */
  at(t, out) {
    this.rebuild();
    const o = out || (this._out || (this._out = {
      phase: 'idle', k: 0, theta: 0, tip: 0,
      power: { o: [0, 0, 0], b: new Array(9) },
      phone: { o: [0, 0, 0], b: new Array(9) },
      seam: [0, 0, 0],
    }));
    const cfg = this.cfg, up = this.up;
    const E = (k, kind) => ease01(k, kind || cfg.ease);

    // 先问"现在在第几拍"（phaseAt 内部也会 rebuild，所以 plan 必须在它之后再取）
    const ph = this.phaseAt(t);
    const pl = this.plan;
    const id = ph.id, k = ph.k;

    // 每拍结束时的固定值（下面按拍覆盖）
    let A = pl.seam0;              // 锚点（共享边中点的世界位置）
    let theta = 0;                 // 整对的转角
    let glueK = 0;                 // seatIn 的比例（0..1）
    let riseK = 0;                 // 离地高度比例
    let tipK = 0;                  // 最后一拍的比例

    switch (id) {
      case 'rise':   riseK = E(k); break;
      case 'tilt':   riseK = 1; theta = pl.tiltDegUsed * DEG * E(k); break;
      case 'seat':   riseK = 1; theta = pl.tiltDegUsed * DEG; glueK = E(k); break;
      case 'untilt': riseK = 1; theta = pl.tiltDegUsed * DEG * (1 - E(k)); glueK = 1; break;
      case 'land':   theta = 0; glueK = 1; riseK = 1 - E(k); break;
      case 'tip':    glueK = 1; tipK = E(k); break;
      default:       glueK = 1; tipK = 1; break;      // done / 超出总时长
    }

    // ① 整对的刚体变换：绕共享边那条线转 θ
    const R = m3RotAxis(pl.axis, theta);
    A = add(pl.seam0, mul(up, pl.riseH * riseK));

    o.theta = theta;
    o.tip = pl.tip * tipK;
    o.k = k;
    o.phase = id;

    // 充电宝：不是"另外算一个位置"，而是**同一个刚体**的一部分
    writePose(o.power, add(A, m3MulV(R, sub(this.power.origin, pl.seam0))), m3Mul(R, this.power.basis));

    // ② 手机：先按"坐在座里"算（飞行拍另行插值），再叠最后一拍的原地旋转
    const glue = mul(pl.d, -((cfg.seatIn || 0) * glueK));
    const phoneAnchor = add(A, m3MulV(R, add(pl.glue0, glue)));
    const phoneBasis = m3Mul(R, pl.Bq);

    if (id === 'rise') {
      // 飞行拍：位置从"原来的桌上位置" lerp 到"座里"，朝向按轴角从原朝向转到目标朝向。
      // 抬一个抛物线弧（flyArc）—— 直线插值会让手机贴着桌面滑过去，像被拖把推着。
      const s = E(k);
      const qt = sub(Q0pos(this), pl.seam0);        // 起点 → 锚点（不含升起）
      const from = add(pl.seam0, qt);
      let p = [
        from[0] + (phoneAnchor[0] - from[0]) * s,
        from[1] + (phoneAnchor[1] - from[1]) * s,
        from[2] + (phoneAnchor[2] - from[2]) * s,
      ];
      p = add(p, mul(up, (cfg.flyArc || 0) * Math.sin(Math.PI * s)));
      const rr = pl.relRot;
      const spin = rr.angle * s;
      writePose(o.phone, p, m3Mul(m3RotAxis(rr.axis, spin), this.phone.basis));
    } else {
      writePose(o.phone, phoneAnchor, phoneBasis);
    }

    // ③ 最后一拍：以共享边为轴，把手机**原地**往下转（远端落到桌面上）
    if (tipK > 0) {
      const Rt = m3RotAxis(pl.axis, -pl.tip * tipK);   // 负 = 手机那一侧往下
      const p = add(A, m3MulV(Rt, sub(o.phone.o, A)));
      writePose(o.phone, p, m3Mul(Rt, o.phone.b));
    } else {
      // 跳过充电宝的"防穿插"：手机从桌子另一头飞过来时会**横跨**充电宝的头顶。
      // 光靠一条抛物线弧猜高度不保险（尺寸一改就穿），所以这里按几何算：
      // 只要有任何一个角落在充电宝的足迹里、且低于它的上表面，就整片抬到刚好越过。
      // 抬多高由两块盒子的实际尺寸决定，没有魔法数字。
      this._liftOverPower(o.phone, o.power);
    }

    // 共享边中点（调试/调参台画点用）
    o.seam = add(A, [0, 0, 0]);
    return o;
  }

  /** 把手机抬到"刚好不插进充电宝"的高度（沿 up，改动 dst.o） */
  _liftOverPower(dst, pwrPose) {
    const [px0, py0, , px1, py1, pz1] = this.power.bbox;
    const [qx0, qy0, qz0, qx1, qy1, qz1] = this.phone.bbox;
    let lift = 0;
    for (const x of [qx0, qx1]) {
      for (const y of [qy0, qy1]) {
        for (const z of [qz0, qz1]) {
          const w = add(dst.o, m3MulV(dst.b, [x, y, z]));
          const l = m3TMulV(pwrPose.b, sub(w, pwrPose.o));
          if (l[0] > px0 && l[0] < px1 && l[1] > py0 && l[1] < py1 && l[2] < pz1) {
            lift = Math.max(lift, pz1 + 1e-4 - l[2]);
          }
        }
      }
    }
    if (lift > 0) {
      for (let i = 0; i < 3; i++) dst.o[i] += this.up[i] * lift;
    }
    return lift;
  }

  /** 给状态栏/自动化验收读的几何体检（都是米/度） */
  metrics() {
    this.rebuild();
    const pl = this.plan, cfg = this.cfg;
    // ⚠ 用**独立的**缓冲：at() 默认往 this._out 里写，而 ChargeTimeline.pose 就指着它 ——
    //   拿它算体检会把"当前位姿"覆盖成"最终位姿"（状态栏于是永远显示最后一拍）。
    const final = this.at(this.totalSec, {
      phase: 'x', k: 0, theta: 0, tip: 0,
      power: { o: [0, 0, 0], b: new Array(9) },
      phone: { o: [0, 0, 0], b: new Array(9) },
      seam: [0, 0, 0],
    });
    // 远端底边中点的世界高度（相对桌面）：>0 = 停在半空，≈0 = 正好落地
    const far = this.farEdge(final);
    const near = this.nearEdge(final);
    const hAboveTable = (p) => dot(sub(p, pl.botC), this.up);
    return {
      totalSec: +this.totalSec.toFixed(2),
      align: cfg.align,
      axis: pl.axis.map((v) => +v.toFixed(4)),
      d: pl.d.map((v) => +v.toFixed(4)),
      edgeGap: +cfg.gap.toFixed(4),
      depthAlongD: +pl.dp.toFixed(4),
      topH: +pl.drop.toFixed(4),                  // 充电宝上表面离桌面多高（= 厚度，沿 up）
      riseH: +pl.riseH.toFixed(4),
      riseNeed: +pl.need.toFixed(4),
      riseBudget: +(cfg.maxRiseH ?? 0.022).toFixed(4),
      tiltDeg: +pl.tiltDegUsed.toFixed(2),        // **实际用的**角度（可能被升起预算收小）
      tiltDegWant: +pl.tiltDegWant.toFixed(2),
      tiltCapped: pl.tiltDegUsed < pl.tiltDegWant - 1e-6,
      seatIn: +(cfg.seatIn || 0).toFixed(4),
      tipDeg: +(pl.tip / DEG).toFixed(2),
      tipAuto: cfg.tipAuto !== false,
      phoneTravel: +len(sub(pl.qTarget, this.phone.origin)).toFixed(4),
      farEdgeH: +hAboveTable(far).toFixed(4),    // 最终：手机远端离桌面的高度（应 ≈ 0）
      nearEdgeH: +hAboveTable(near).toFixed(4),  // 最终：手机近端（贴充电宝那头）离桌面
      side: pl.side,
    };
  }

  /** 手机"远端"底边中点（离充电宝远的那条边），世界坐标 */
  farEdge(pose) {
    const p = pose || this.at(this.totalSec, null);
    const qb = this.plan.qb;
    // 局部 x = -hx 是远端（局部 x = +hx 是贴充电宝的近端）
    return add(p.phone.o, m3MulV(p.phone.b, [-qb.hx, 0, qb.z0]));
  }
  /** 手机"近端"底边中点（贴着充电宝那条边），世界坐标 */
  nearEdge(pose) {
    const p = pose || this.at(this.totalSec, null);
    const qb = this.plan.qb;
    return add(p.phone.o, m3MulV(p.phone.b, [qb.hx, 0, qb.z0]));
  }
}

// ---------------------------------------------------------------- 内部工具
/** 3×3 转置（正交基下 = 逆） */
function transpose(m) {
  return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
}

/** 把 {o,b} 写进（可能复用的）姿势对象 */
function writePose(dst, p, m) {
  dst.o[0] = p[0]; dst.o[1] = p[1]; dst.o[2] = p[2];
  for (let i = 0; i < 9; i++) dst.b[i] = m[i];
}

/** 手机的原始桌面位置（飞行起点） */
function Q0pos(ch) { return ch.phone.origin; }

/**
 * 最后一拍的角度。
 * @param {number|'auto'} want  'auto' = 解出来；数字 = 直接用（度）
 * @param {{u:number,h:number,drop:number}} g  远端在平面内的位置 + 锚点离桌面多高
 * @returns {number} 弧度（正数；调用时取负 = 往下转）
 */
export function resolveTip(want, g) {
  if (typeof want === 'number' && Number.isFinite(want)) return Math.abs(want) * DEG;
  const R = Math.hypot(g.u, g.h) || 1e-6;
  const H = clamp(g.drop / R, 0, 1);            // 远端要降 drop 才落地
  const psi = Math.atan2(g.h, g.u);
  // u sinφ + h cosφ = −drop  ⇔  R sin(φ + ψ) = −drop
  const phi = Math.asin(-H) - psi;
  return clamp(Math.abs(phi), 0, 89 * DEG);
}
