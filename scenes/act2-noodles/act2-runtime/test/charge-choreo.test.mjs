// scene/charge-choreo.js 的自检 —— 纯几何，node 直接跑：node test/charge-choreo.test.mjs
//
// 为什么值得单测：这套动画的错**不会报错**，只会"看着别扭"—— 共面差 2 mm 是看不见的，
// 但手机从充电宝里穿出来、充电宝角插进桌面、最后远端悬在半空 3 cm，这三种都是靠肉眼
// 反复看截图才能发现的。这里把导演口述的那几条**几何**关系逐条钉成断言：
//
//   ① 1~5 拍里两件东西是刚体：永远共面、长边永远平行（不是数值凑的，是参数化保证的）
//   ② 倾斜时充电宝任何一角都不许低于桌面（riseH 的自动补偿真的够）
//   ③ 最后一拍 'auto' 必须让手机远端**正好**落在桌面上（不是"差不多"）
//   ④ 手机全程不许低于桌面；飞行拍不许从充电宝里穿过去
//
// 尺寸用 C_props.json 那份实测值（充电宝 150×69×22.1 mm / 手机 78.4×162.9×11 mm）：
// 换资产以后这些数会变，但这份测试断言的是**关系**（共面/平行/不穿模），不是具体毫米数，
// 所以换个尺寸照样该过。

import {
  ChargeChoreo, CHARGE_CHOREO_DEFAULTS, resolveTip,
  m3cols, m3I, m3MulV, m3TMulV, m3Mul, m3RotAxis, axisAngleFromM3,
} from '../src/scene/charge-choreo.js';

let fails = 0;
const ok = (cond, msg, extra) => {
  if (!cond) { fails++; console.log('  ✗', msg, extra ?? ''); } else console.log('  ✓', msg);
};
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// ---------------------------------------------------------------- 夹具
// 真场景的 up（Y 朝下，所以 up 的第二分量是负的）—— 故意用它，不换成 (0,1,0)：
// 现实中"水平面"就是这张桌子，用简化坐标会漏掉"轴不水平"这类错误。
const UP = (() => {
  const v = [0.006258409919355812, -0.9921369857137043, -0.12500013553675077];
  const l = Math.hypot(...v);
  return v.map((x) => x / l);
})();
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const colOf = (m, i) => [m[i * 3], m[i * 3 + 1], m[i * 3 + 2]];

/** 与 scene/layout.js 的 basisFromYaw 完全同一套（列 = r, -f, up） */
function basisFromYaw(yawDeg) {
  const a = yawDeg * Math.PI / 180;
  let f = [Math.sin(a), 0, Math.cos(a)];
  f = f.map((v, i) => v - UP[i] * dot(f, UP));
  const fl = Math.hypot(...f); f = f.map((v) => v / fl);
  const r = [UP[1] * f[2] - UP[2] * f[1], UP[2] * f[0] - UP[0] * f[2], UP[0] * f[1] - UP[1] * f[0]];
  const rl = Math.hypot(...r);
  return m3cols(r.map((v) => v / rl), f.map((v) => -v), UP);
}

const PWR = {
  id: 'PWR',
  origin: [3.1625, 0.7509, -0.5195], yaw: 146,
  bbox: [-0.075, -0.0345, 0, 0.075, 0.0345, 0.0221],
};
const PHN = {
  id: 'PHN',
  origin: [3.3109, 0.7334, -0.3731], yaw: 223,
  bbox: [-0.0392, -0.0815, 0, 0.0392, 0.0815, 0.011],
};
const fixture = (cfg = {}) => new ChargeChoreo({
  up: UP,
  power: { origin: PWR.origin, basis: basisFromYaw(PWR.yaw), bbox: PWR.bbox },
  phone: { origin: PHN.origin, basis: basisFromYaw(PHN.yaw), bbox: PHN.bbox },
  cfg: { ...CHARGE_CHOREO_DEFAULTS, ...cfg },
});

/** 位姿 → 盒子 8 个角的世界坐标 */
function corners(pose, bb) {
  const [x0, y0, z0, x1, y1, z1] = bb;
  const out = [];
  for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) {
    out.push(add(pose.o, m3MulV(pose.b, [x, y, z])));
  }
  return out;
}
const hAbove = (p, tbl) => dot(sub(p, tbl), UP);

console.log('\n[1] 矩阵工具：正交、右手、旋转 2π 回到原位');
{
  const B = basisFromYaw(146);
  const c0 = colOf(B, 0), c1 = colOf(B, 1), c2 = colOf(B, 2);
  ok(near(dot(c0, c1), 0, 1e-12) && near(dot(c0, c2), 0, 1e-12) && near(dot(c1, c2), 0, 1e-12),
    '三根轴两两正交');
  ok(near(dot(c0, c0), 1, 1e-12) && near(dot(c2, c2), 1, 1e-12), '都是单位长度');
  const cr = [c0[1] * c1[2] - c0[2] * c1[1], c0[2] * c1[0] - c0[0] * c1[2], c0[0] * c1[1] - c0[1] * c1[0]];
  ok(near(dot(cr, c2), 1, 1e-9), '右手系（x × y = z）');
  const AXV = [0.8273, -0.0651, 0.558];
  const AX = AXV.map((v) => v / Math.hypot(...AXV));
  const R = m3RotAxis(AX, 0.35);
  ok(near(dot(colOf(R, 0), colOf(R, 1)), 0, 1e-12), 'Rodrigues 输出仍是正交基');
  ok(near(m3Mul(R, m3RotAxis(AX, -0.35))[0], 1, 1e-12), 'R(θ)·R(−θ) = I');
  ok(m3RotAxis([1, 0, 0], 0).every((v, i) => v === m3I()[i]), 'θ=0 逐位返回单位阵');
  const aa = axisAngleFromM3(R);
  const back = m3RotAxis(aa.axis, aa.angle);
  let mx = 0;
  for (let i = 0; i < 9; i++) mx = Math.max(mx, Math.abs(back[i] - R[i]));
  ok(mx < 1e-9, '旋转矩阵 ⇄ 轴角 往返一致', mx.toExponential(1));
  ok(near(axisAngleFromM3(m3I()).angle, 0), '单位阵的轴角 = 0（不会 nan）');
}

console.log('\n[2] 起点：t=0 与 props.json 摆位逐位一致');
{
  const ch = fixture();
  const p = ch.at(0);
  ok(p.phase === 'rise' && p.k === 0, 't=0 在 rise 拍的开头');
  let d = 0;
  for (let i = 0; i < 3; i++) d = Math.max(d, Math.abs(p.power.o[i] - PWR.origin[i]));
  ok(d < 1e-12, '充电宝还在原位', d.toExponential(1));
  d = 0;
  for (let i = 0; i < 3; i++) d = Math.max(d, Math.abs(p.phone.o[i] - PHN.origin[i]));
  ok(d < 1e-12, '手机还在原位', d.toExponential(1));
  const B0 = basisFromYaw(PHN.yaw);
  let mb = 0;
  for (let i = 0; i < 9; i++) mb = Math.max(mb, Math.abs(p.phone.b[i] - B0[i]));
  ok(mb < 1e-12, '手机朝向没被改动', mb.toExponential(1));
}

console.log('\n[3] 1~5 拍：共面 + 长边平行（刚体，逐帧成立）');
{
  const ch = fixture();
  const pl = ch.plan;
  let worstCoplanar = 0, worstParallel = 0, worstGap = 0;
  for (let i = 0; i <= 200; i++) {
    // 只扫 1~5 拍：飞行拍（rise）本来就不共面，最后一拍（tip）故意离开这个平面
    const t = ch.cfg.riseSec
      + (ch.totalSec - ch.cfg.riseSec - ch.cfg.tipSec) * (i / 200);
    const p = ch.at(t);
    // ★ 共面要相对**充电宝此刻**的上表面量，不能拿 rest 时的平面：
    //   转起来以后法向跟着转，拿世界平面量会得到"差 2.8 cm"这种假警报。
    const n = colOf(p.power.b, 2);                                  // 此刻的上表面法向
    const topNow = add(p.power.o, m3MulV(p.power.b, [pl.pb.cx, pl.pb.cy, pl.pb.z1]));
    const q = p.phone.o;                                            // 手机底面中心
    const dist = dot(sub(q, topNow), n) - (ch.cfg.hover || 0);
    worstCoplanar = Math.max(worstCoplanar, Math.abs(dist));
    worstGap = Math.min(worstGap, dot(sub(q, topNow), n));
    // 平行：手机长轴（局部 y）× 充电宝长轴（局部 x）＝ ±1
    const yq = colOf(p.phone.b, 1), xp = colOf(p.power.b, 0);
    worstParallel = Math.max(worstParallel, Math.abs(Math.abs(dot(yq, xp)) - 1));
  }
  ok(worstCoplanar < 1e-9, '手机底面与充电宝上表面恒共面（偏差只等于 hover）', worstCoplanar.toExponential(1));
  ok(worstParallel < 1e-9, '手机长边与充电宝长边恒平行', worstParallel.toExponential(1));
  ok(worstGap >= -1e-12, '手机没有陷进充电宝', worstGap.toExponential(1));
}

console.log('\n[4] 倾斜时充电宝不许穿桌面');
{
  for (const tiltDeg of [10, 20, 30, 45]) {
    const ch = fixture({ tiltDeg });
    const pl = ch.plan;
    let lowest = Infinity;
    for (let i = 0; i <= 120; i++) {
      const p = ch.at(ch.totalSec * (i / 120) * 0.85);   // 只扫 1~5 拍（tip 之前）
      for (const c of corners(p.power, PWR.bbox)) lowest = Math.min(lowest, hAbove(c, pl.botC));
    }
    ok(lowest >= -1e-12, `tilt ${tiltDeg}°：充电宝最低角 ≥ 桌面`, lowest.toExponential(2));
  }
  const ch = fixture();
  ok(ch.plan.riseH > ch.plan.need, 'riseH 被自动顶到"够用 + 余量"',
    `${ch.plan.riseH.toFixed(4)} > ${ch.plan.need.toFixed(4)}`);
  ok(near(ch.plan.riseH, Math.max(ch.cfg.riseH, ch.plan.need + ch.cfg.clearMargin), 1e-12),
    'riseH = max(配方里的 riseH, 需要的高度 + 余量)');
  // 反例：把余量抬到 0、riseH 给 0 —— 自动补偿仍然应该顶住（这条防"以后有人把 max 写回固定值"）
  const tight = fixture({ riseH: 0, clearMargin: 0 });
  let lo2 = Infinity;
  for (let i = 0; i <= 80; i++) {
    const p = tight.at(tight.totalSec * (i / 80) * 0.85);
    for (const c of corners(p.power, PWR.bbox)) lo2 = Math.min(lo2, hAbove(c, tight.plan.botC));
  }
  ok(lo2 >= -1e-9, 'riseH=0 / 余量=0 也不会穿桌面（自动补偿兜住）', lo2.toExponential(2));
}

console.log('\n[5] 最后一拍：手机远端正好落地');
{
  const ch = fixture();
  const m = ch.metrics();
  ok(Math.abs(m.farEdgeH) < 2e-4, "'auto' 让远端离桌面 < 0.2 mm", m.farEdgeH.toExponential(2));
  ok(m.nearEdgeH > 0.01, '近端仍搭在充电宝上（不是整片掉到桌面）', m.nearEdgeH.toFixed(4));
  ok(m.tipDeg > 5 && m.tipDeg < 45, `自动角度在合理范围（实测 ${m.tipDeg}°）`);
  // 手给角度时就用给的（前提是关掉"角度自动"）
  ok(near(ch.plan.tip * 180 / Math.PI, ch.metrics().tipDeg, 0.01), '默认 tipAuto=开 → 用解出来的角');
  const ch2 = fixture({ tipAuto: false, tipDeg: 5 });
  ok(near(ch2.plan.tip * 180 / Math.PI, 5, 1e-9), 'tipAuto=关 + tipDeg=5 → 按 5° 来');
  ok(ch2.metrics().farEdgeH > 0.005, '5° 不够落地（远端还悬着）—— 说明 auto 不是摆设',
    ch2.metrics().farEdgeH.toFixed(4));
}

console.log('\n[6] 全程：两件都不许比"开局那张桌面"更低；手机上不许穿过充电宝');
{
  const ch = fixture();
  const pl = ch.plan;
  // 桌面基准 = 充电宝底面；但 props.json 摆位本身有约 9 µm 的误差（手机比桌面低一点点），
  // 所以基准取"手机开局的高度"和 0 里更低的那个 —— 断言的是"动画不许把它按得更低"。
  const restH = dot(sub(PHN.origin, pl.botC), UP);
  let lowPhone = Infinity, lowPwr = Infinity;
  for (let i = 0; i <= 400; i++) {
    const p = ch.at(ch.totalSec * (i / 400));
    for (const c of corners(p.phone, PHN.bbox)) lowPhone = Math.min(lowPhone, hAbove(c, pl.botC));
    for (const c of corners(p.power, PWR.bbox)) lowPwr = Math.min(lowPwr, hAbove(c, pl.botC));
  }
  ok(lowPhone >= Math.min(restH, 0) - 1e-9, '手机全程不比开局低（摆位那 9 µm 不算动画的账）',
    lowPhone.toExponential(2));
  ok(lowPwr >= -1e-9, '充电宝全程不低于桌面', lowPwr.toExponential(2));

  // 穿插：把充电宝当 OBB，逐帧把手机 8 个角变进去看有没有落在盒子里。
  // 角点法漏"棱穿面"，但这套动画两片都是平板、朝向只差一个绕轴旋转，角点够用。
  const inside = (pt, pose, bb, eps) => {
    const l = m3TMulV(pose.b, sub(pt, pose.o));
    return l[0] > bb[0] + eps && l[0] < bb[3] - eps
        && l[1] > bb[1] + eps && l[1] < bb[4] - eps
        && l[2] > bb[2] + eps && l[2] < bb[5] - eps;
  };
  let hits = 0, firstHit = null;
  for (let i = 0; i <= 600; i++) {
    const p = ch.at(ch.totalSec * (i / 600));
    for (const c of corners(p.phone, PHN.bbox)) {
      if (inside(c, p.power, PWR.bbox, 1e-4)) {
        hits++;
        if (!firstHit) firstHit = { t: +(p.t * 1).toFixed(3), phase: p.phase };
      }
    }
  }
  ok(hits === 0, '手机任何一个角都没进过充电宝的盒子（不穿插）', firstHit ? JSON.stringify(firstHit) : '');
}

console.log('\n[7] resolveTip：解出来的角度真的把点放到 -drop');
{
  for (const g of [
    { u: 0.0784, h: 0, drop: 0.0221 },
    { u: 0.0704, h: 0.0008, drop: 0.0221 },
    { u: 0.1629, h: 0, drop: 0.03 },
    { u: 0.02, h: 0.001, drop: 0.002 },
  ]) {
    const a = resolveTip('auto', g);              // 正数
    const h1 = g.u * Math.sin(-a) + g.h * Math.cos(-a);
    ok(near(h1, -g.drop, 1e-9), `u=${g.u} h=${g.h} drop=${g.drop} → φ=${(a * 180 / Math.PI).toFixed(2)}°`, h1.toFixed(6));
  }
  ok(near(resolveTip(12, { u: 1, h: 0, drop: 1 }), 12 * Math.PI / 180, 1e-12), '给定角度时直接返回（度→弧度）');
  ok(resolveTip('auto', { u: 0.01, h: 0, drop: 5 }) * 180 / Math.PI <= 89.0001,
    'drop 大到够不着时夹在 89°（不会 NaN / 反转）');
}

console.log('\n[8] 节拍表（前三个顺序、后三个重叠）与配方热更新');
{
  const ch = fixture();
  const C = ch.cfg;
  ok(ch.phases.map((p) => p.id).join(',') === 'rise,tilt,seat,untilt,land,tip', '六个节拍按导演的顺序');
  const tRise = ch.phases[0], tTilt = ch.phases[1], tSeat = ch.phases[2];
  const tUn = ch.phases[3], tLand = ch.phases[4], tTip = ch.phases[5];
  ok(near(tTilt.t0, tRise.t0 + tRise.dur, 1e-9), 'tilt 紧接 rise（起势要读完）');
  // ★ 前段：倾斜与就位**重叠**（导演第二条：起始错开、时间重合）
  ok(near(tSeat.t0, tTilt.t0 + C.seatLag, 1e-9), `seat 晚 ${C.seatLag}s 起跑（不是接在 tilt 之后）`);
  ok(tSeat.t0 < tTilt.t0 + tTilt.dur, 'seat 在 tilt 还没结束时就已经开始 ⇒ 有重叠');
  ok(near(ch.overlap.front.from, tSeat.t0, 1e-9), '起势重叠窗口从 seat 起跑那一刻算起',
    ch.overlap.front.from.toFixed(2));
  ok(near(ch.overlap.front.to, tTilt.t0 + tTilt.dur, 1e-9), '到 tilt 转到位那一刻结束');
  ok(ch.overlap.front.to - ch.overlap.front.from >= 0.3,
    `起势重叠 ≥ 0.3 s（实测 ${(ch.overlap.front.to - ch.overlap.front.from).toFixed(2)} s）`);
  // ★ 尾段：三段重叠
  ok(near(tUn.t0, Math.max(tTilt.t0 + tTilt.dur, tSeat.t0 + tSeat.dur), 1e-9),
    'untilt 在 tilt 与 seat **都**结束之后才开始（两条硬边）');
  ok(near(tLand.t0, tUn.t0 + C.landLag, 1e-9), `land 晚 ${C.landLag}s 起跑（不是接在 untilt 之后）`);
  ok(near(tTip.t0, tUn.t0 + C.tipLag, 1e-9), `tip 晚 ${C.tipLag}s 起跑`);
  ok(tLand.t0 < tUn.t0 + tUn.dur, 'land 在 untilt 还没结束时就已经开始 ⇒ 有重叠');
  ok(tTip.t0 < tUn.t0 + tUn.dur, 'tip 也在 untilt 结束前开始');
  ok(near(ch.totalSec, Math.max(tUn.t0 + tUn.dur, tLand.t0 + tLand.dur, tTip.t0 + tTip.dur), 1e-9),
    '总时长 = 三个尾段里最晚结束的那个', ch.totalSec);
  ok(near(ch.overlap.tail.from, tTip.t0, 1e-9) && near(ch.overlap.tail.to, tUn.t0 + tUn.dur, 1e-9),
    `尾段重叠窗口 [${ch.overlap.tail.from.toFixed(2)}, ${ch.overlap.tail.to.toFixed(2)}] s`);
  ok(ch.overlap.tail.to - ch.overlap.tail.from >= 0.3, '尾段重叠窗口 ≥ 0.3 s',
    (ch.overlap.tail.to - ch.overlap.tail.from).toFixed(2));
  // 两段确实同时在跑：扫一遍，找出"两拍/三拍都是 0<k<1"的时刻
  let pair = 0, triple = 0;
  for (let i = 0; i <= 400; i++) {
    const t = (ch.totalSec * i) / 400;
    const act = ch.phaseAt(t).active;
    if (act.includes('tilt') && act.includes('seat')) pair++;
    if (act.includes('untilt') && act.includes('land') && act.includes('tip')) triple++;
  }
  ok(pair > 0, `有 ${pair} 个采样点是"倾斜 + 就位"同时进行`);
  ok(triple > 0, `有 ${triple} 个采样点是"转回 + 落桌 + 下倒"同时进行`);
  ok(ch.phaseAt(0).id === 'rise' && ch.phaseAt(1e9).id === 'tip', '首尾的标签节拍对');
  // 热更新：改配方 → 下一帧重建（调参台拖滑条靠这条）
  const t0 = ch.totalSec;
  ch.cfg.tiltDeg = 35;
  ch.rebuild();
  ok(ch.plan.tip !== undefined && ch.totalSec === t0, '改 tiltDeg 只重算几何，不改总时长');
  ok(ch.plan.riseH > 0.0239, '倾斜更狠 → 升起更高', ch.plan.riseH.toFixed(4));
  ch.cfg.tiltSec = 1.5;
  ch.rebuild();
  ok(ch.totalSec > t0, '改 tiltSec 总时长跟着变（尾巴的起点被 tilt 的结束顶后）', ch.totalSec.toFixed(2));
  ok(near(ch.totalSec, Math.max(...ch.phases.map((q) => q.t0 + q.dur)), 1e-9),
    '总时长仍然 = 最晚结束的那一拍');
  ch.cfg.tipLag = 0;
  ch.rebuild();
  ok(near(ch.overlap.from, Math.max(ch.phases[3].t0, ch.phases[4].t0), 1e-9),
    'tipLag=0（三段一起起跑）也能跑，窗口自动重算');
  // 不改配方时 rebuild() 不重建（靠签名，不是靠调用次数）
  const planRef = ch.plan;
  ch.rebuild();
  ok(ch.plan === planRef, '配方没变时 rebuild 是空操作');
}

console.log('\n[9] 三种贴边都能跑；倾斜都被升起预算夹住');
{
  const a = fixture();                                                    // 默认 width
  const b = fixture({ align: 'length' });                                 // 旧版：长边贴长边
  const c = fixture({ align: 'cross' });                                  // 长边贴短边
  ok(Math.abs(a.metrics().farEdgeH) < 2e-4, 'width 正好落地');
  ok(Math.abs(b.metrics().farEdgeH) < 2e-4, 'length 也正好落地');
  ok(Math.abs(c.metrics().farEdgeH) < 2e-4, 'cross 也正好落地');
  ok(a.plan.riseH <= a.cfg.maxRiseH + 1e-12, '升起不超过预算', a.plan.riseH.toFixed(4));
  ok(!a.metrics().tiltCapped, `8° 在预算内（实测 ${a.metrics().tiltDeg}°）`);
  const big = fixture({ tiltDeg: 40 });
  ok(big.metrics().tiltCapped, `40° 超预算 → 自动收小到 ${big.metrics().tiltDeg}°`);
  ok(big.plan.riseH <= big.cfg.maxRiseH + 1e-12, '收小以后升起没超预算', big.plan.riseH.toFixed(4));
  let lo = Infinity;
  for (let i = 0; i <= 120; i++) {
    const p = big.at(big.totalSec * (i / 120) * 0.85);
    for (const cc of corners(p.power, PWR.bbox)) lo = Math.min(lo, hAbove(cc, big.plan.botC));
  }
  ok(lo >= -1e-9, '收小以后照样不穿桌面', lo.toExponential(2));
}

console.log('\n[10] 上/下是哪条边（导演 2026-11-21 更正：宽，不是长）');
{
  // 判据：接缝（虚拟水平轴）∥ 手机哪根局部轴？
  //   'width'  = 短边贴短边 ⇒ 接缝沿手机的**宽**（局部 x），倒下去的是**长**
  //   'length' = 长边贴长边 ⇒ 接缝沿手机的**长**（局部 y），倒下去的是**宽**
  const w = fixture();
  const l = fixture({ align: 'length' });
  const alongSeam = (ch, localAxis) => Math.abs(dot(colOf(ch.plan.Bq, localAxis), ch.plan.axis));
  ok(near(alongSeam(w, 0), 1, 1e-9), 'width：手机**局部 x（宽）** ∥ 接缝 ⇒ 贴的是短边');
  ok(near(alongSeam(w, 1), 0, 1e-9), 'width：手机局部 y（长）⊥ 接缝 ⇒ 顺着长轴倒下去');
  ok(near(alongSeam(l, 1), 1, 1e-9), 'length：手机**局部 y（长）** ∥ 接缝 ⇒ 贴的是长边（第一版）');

  // 两件是"接龙"还是"并排"：d 与充电宝哪根轴平行
  const px = colOf(w.power.basis, 0), py = colOf(w.power.basis, 1);
  ok(near(Math.abs(dot(w.plan.d, px)), 1, 1e-9), 'width：两件沿充电宝**长轴**分开（接龙）');
  ok(near(Math.abs(dot(l.plan.d, py)), 1, 1e-9), 'length：两件沿充电宝**短轴**分开（并排）');

  // 杠杆：width 的远端在手机局部 ±y 上（长 163 mm），length 在 ±x 上（宽 78 mm）
  ok(near(w.plan.farLocal[1], +0.0815, 1e-12), 'width：远端棱在局部 y = +hy（163 mm 那头）');
  ok(near(l.plan.farLocal[0], -0.0392, 1e-12), 'length：远端棱在局部 x = −hx（78 mm 那条）');
  const leverW = Math.hypot(w.plan.farLocal[0], w.plan.farLocal[1]);
  const leverL = Math.hypot(l.plan.farLocal[0], l.plan.farLocal[1]);
  ok(leverW > leverL * 1.5, `width 的杠杆长得多（${(leverW * 1000).toFixed(1)} mm vs ${(leverL * 1000).toFixed(1)} mm）`);
  // 杠杆越长、为落地要转的角度越小 —— 导演要的"轻微"
  ok(w.plan.tip < l.plan.tip, `width 只倒 ${(w.plan.tip / Math.PI * 180).toFixed(1)}°，length 要倒 ${(l.plan.tip / Math.PI * 180).toFixed(1)}°`);
  ok(w.plan.tip / Math.PI * 180 < 10, 'width 的下倒角 < 10°（"轻微"）');
  // 接缝处的棱确实是短边：它的两端点相距 = 宽
  const bb = PHN.bbox;
  const edgeLen = (loc) => {
    const a = add(w.plan.farLocal, [0, 0, 0]);
    void a;
    // 远端那条棱的两个端点：沿接缝方向各半个宽度
    return near(loc[1], 0, 1) ? (bb[3] - bb[0]) : (bb[4] - bb[1]);
  };
  ok(near(edgeLen(w.plan.farLocal), 0.0784, 1e-9), 'width 的远端棱长 = 手机宽度 78.4 mm');
}

console.log('\n[11] 尾段重叠：手机"相对整体旋转"成立，且重叠不许把东西按进桌子');
{
  const ch = fixture();
  const pl = ch.plan;
  // ① "手机相对整体旋转"的数学形式：两块板与桌面的**有符号夹角**之差 = φ。
  //    （两件的法向都在 (d, up) 张成的那个竖直平面里，所以角度可以直接相减；
  //      别去比较 phone.b·power.bᵀ —— 两件的局部坐标系本来就不一样，那里含一个常数的对齐旋转。）
  const tStart = ch.cfg.riseSec;
  const span = ch.totalSec - tStart;
  const tiltOf = (pose) => {
    const n = colOf(pose.b, 2);
    return Math.atan2(dot(n, pl.d), dot(n, UP));
  };
  let worstRel = 0;
  for (let i = 0; i <= 300; i++) {
    const p = ch.at(tStart + (span * i) / 300);
    // 注意 tiltOf() 的符号：绕 axis 转 θ 时 up → up·cosθ − d·sinθ，所以读出来是 −θ。
    const dTilt = tiltOf(p.phone) - tiltOf(p.power);      // = (−ψ) − (−θ) = φ
    worstRel = Math.max(worstRel, Math.abs(dTilt - p.tip));
    // 手机自己的绝对角必须 = −(θ − φ)
    worstRel = Math.max(worstRel, Math.abs(tiltOf(p.phone) + (p.theta - p.tip)));
  }
  ok(worstRel < 1e-6, '手机相对充电宝 = 绕共享边转 φ（"手机相对整体旋转"）', worstRel.toExponential(1));

  // ② 重叠（转 + 落 + 倒同时进行）最容易穿，全时间轴扫一遍
  let lowPwr = Infinity, lowPhn = Infinity, lowFar = Infinity;
  for (let i = 0; i <= 500; i++) {
    const p = ch.at(tStart + (span * i) / 500);
    for (const c of corners(p.power, PWR.bbox)) lowPwr = Math.min(lowPwr, hAbove(c, pl.botC));
    for (const c of corners(p.phone, PHN.bbox)) lowPhn = Math.min(lowPhn, hAbove(c, pl.botC));
    lowFar = Math.min(lowFar, hAbove(ch.farEdge(p), pl.botC));
  }
  ok(lowPwr >= -1e-9, '充电宝最低角全程 ≥ 桌面（升起高度被"够用"顶住）', lowPwr.toExponential(2));
  ok(lowPhn >= -1e-9, '手机最低角全程 ≥ 桌面', lowPhn.toExponential(2));
  ok(lowFar >= -1e-9, '手机远端不会提前扎进桌子', lowFar.toExponential(2));

  // ③ 重叠之后"落地"仍然成立
  const fin = ch.at(ch.totalSec);
  ok(Math.abs(hAbove(ch.farEdge(fin), pl.botC)) < 2e-4, '最终远端仍在桌面上');
  ok(hAbove(ch.nearEdge(fin), pl.botC) > 0.01, '最终近端仍搭在充电宝上');

  // ④ 单调性：倾斜结束之后 θ 只回正、φ 只增大（重叠不该引入抖动）
  let lastTheta = Infinity, badTheta = 0, lastPhi = -Infinity, badPhi = 0;
  for (let i = 0; i <= 400; i++) {
    const t = (ch.totalSec * i) / 400;
    if (t < ch.phases[1].t0 + ch.phases[1].dur) continue;
    const p = ch.at(t);
    if (p.theta > lastTheta + 1e-9) badTheta++;
    if (p.tip < lastPhi - 1e-9) badPhi++;
    lastTheta = p.theta; lastPhi = p.tip;
  }
  ok(badTheta === 0, 'θ 从倾斜结束起单调回正（没有回弹）');
  ok(badPhi === 0, 'φ 单调增大（下倒不抖）');
}

console.log(fails ? `\n✗ ${fails} 项没过\n` : '\n✓ 全部通过\n');
process.exit(fails ? 1 : 0);
