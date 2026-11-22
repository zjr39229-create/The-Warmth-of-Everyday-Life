// 走路让行：给"要横穿别人走廊"的 NPC 算一个安全出发时刻。
//
// 为什么单独一个模块：
//   街上那两具走路 NPC（leqian / blackblue）共用一条走廊、定时分窗（path.cycle + path.win）。
//   奶奶从街口斜穿过去找小孩，**必然横穿这两条走廊**，而她的出发时刻由剧情触发
//   （用户和小孩子交互那一刻），不能写死成固定秒数。
//
// ★ 取值口径（用户 2026-11-21 明确）：
//     锚点是**交互结束**那一刻，约束是**晚于交互开始**即可 —— 也就是
//       depart ≥ interactionStart  且 |depart − interactionEnd| 最小
//     所以她可以在交互**还没结束**时就出发（只要那一刻是安全的），
//     只有"最近的安全时刻在结束之后"才真的等。别写成"从结束开始往后找"。
//
// 设计约定（为了以后加人 / 改数据不用改代码）：
//   * 纯函数、零依赖、只吃 2D（地面 xz）—— 能离线单测，也不把 three.js 拉进来；
//   * 占用方速度**不写死**：优先它自己声明的 speed，没有就按 `length / 窗口时长` 推
//     （现在的两个 walker 正好"窗口内走完全程"，一算就对得上）；
//   * 交叉点**不写死**：两段线求交，交点不在任一段内就当不冲突；
//   * 冲突判据是"**到达交叉点的时间差**"，不是"同时出发"—— 两边速度不同、路径长度不同，
//     只比出发时刻会算错；
//   * 加一具新 NPC 只是 occupants 里多一条 lane，这个文件一行都不用改。

/** 一条走廊：起点 + 地面方向（[dx,dz]，内部归一化）+ 长度；占用方再带 cycle / 窗口 / 速度。 */
export function makeLane({ x, z, dx, dz, length, speed = null, cycle = 0, win = null }) {
  const n = Math.hypot(dx, dz) || 1;
  return {
    x, z, dx: dx / n, dz: dz / n, length: Math.max(0, length || 0),
    speed, cycle: Math.max(0, cycle || 0),
    win: Array.isArray(win) && win.length >= 2 ? [win[0], win[1]] : null,
  };
}

/** 占用方在路上的实际速度（m/s）。没有显式 speed 就按"窗口内走完全程"推。 */
export function laneSpeed(lane) {
  if (Number.isFinite(lane.speed) && lane.speed > 0) return lane.speed;
  const w = lane.win ? lane.win[1] - lane.win[0] : 0;
  if (lane.cycle > 0 && w > 0.1) return lane.length / w;
  return 1.0;                                   // 兜底：只在数据缺项时用
}

/** 两条地面线段的交点参数 `{s, t}`（沿 a / 沿 b 的距离）；平行 / 落段外 → null。 */
export function crossing(a, b) {
  const den = a.dx * b.dz - a.dz * b.dx;
  if (Math.abs(den) < 1e-9) return null;
  const ax = b.x - a.x, az = b.z - a.z;
  const s = (ax * b.dz - az * b.dx) / den;
  const t = (ax * a.dz - az * a.dx) / den;
  if (s < -1e-6 || s > a.length + 1e-6) return null;
  if (t < -1e-6 || t > b.length + 1e-6) return null;
  return { s, t };
}

/**
 * 出发时刻的禁区（闭区间，含 label），覆盖 [from − cycle, until + cycle]。
 * `T + s/v` 是她的到达时刻；占用方每个 cycle 的窗口里有一个到达时刻，前后各让 `margin` 秒。
 *
 * @param {object} o
 * @param {object} o.her          她的 lane（只用 length）
 * @param {number} o.herSpeed     她的速度（m/s）
 * @param {Array}  o.occupants    [{ lane, label }]
 * @param {number} [o.margin=2.5] 到达时刻的余量（秒）
 * @param {number} [o.from=0]     关注的出发时刻下界
 * @param {number} [o.until=90]   关注的出发时刻上界
 */
export function forbiddenDepartures({ her, herSpeed, occupants, margin = 2.5, from = 0, until = 90 }) {
  const out = [];
  // until 可能是 Infinity（maxWait 不限）—— 这里必须有上限，否则禁区数组会无限长
  const span = Number.isFinite(until) ? until : from + 600;
  const hz = Math.max(span, from) + 60;
  for (const { lane, label } of occupants) {
    if (!(lane.cycle > 0 && lane.win)) continue;            // 没窗口 = 一直在走，交给调用方决定
    const hit = crossing(her, lane);
    if (!hit) continue;
    const tHer = hit.s / Math.max(herSpeed, 1e-6);
    const tThem = hit.t / Math.max(laneSpeed(lane), 1e-6);
    for (let k = -2; k * lane.cycle < hz && k < 4000; k++) {
      const at = k * lane.cycle + lane.win[0] + tThem;      // 他到达交叉点的时刻
      out.push({ a: at - tHer - margin, b: at - tHer + margin, label, at });
    }
  }
  out.sort((p, q) => p.a - q.a);
  return out;
}

const blockedBy = (bars, t) => bars.find((b) => t >= b.a - 1e-9 && t <= b.b + 1e-9) || null;

/**
 * 排出发时刻：`depart ≥ from` 且 |depart − anchor| 最小。
 *
 * @param {object} o
 * @param {number} o.from    最早允许出发（= 交互开始那一刻）
 * @param {number} [o.anchor] 想贴近的时刻（= 交互结束那一刻）；缺省 = from（退化成"最近的安全时刻"）
 * @param {number} [o.maxWait] 等太久就放弃（返回 safe:false + 最早的安全时刻），Infinity = 一直等
 * @param {number} [o.maxEarly=Infinity] 允许提前多少（默认不限：早于 anchor 也可以）
 * @returns {{depart:number, wait:number, offset:number, safe:boolean, blockedBy:string|null, bars:Array}}
 *          wait = depart − from；offset = depart − anchor（负 = 比交互结束更早出发）
 */
export function planDeparture({ from = 0, anchor = null, her, herSpeed, occupants,
  margin = 2.5, maxWait = Infinity, maxEarly = Infinity }) {
  const target = Number.isFinite(anchor) ? anchor : from;
  const bars = forbiddenDepartures({ her, herSpeed, occupants, margin, from, until: Math.max(from, target) + maxWait + 60 });
  const floor = Math.max(from, target - maxEarly);

  // 候选：目标本身 + 每条禁区的左右边界（禁区是闭区间，边界外 1 mm 才算安全）
  const cand = [Math.max(target, floor)];
  for (const b of bars) { cand.push(b.a - 1e-3); cand.push(b.b + 1e-3); }

  let best = null;
  for (const t of cand) {
    if (t < floor - 1e-9) continue;
    const hit = blockedBy(bars, t);
    if (hit) continue;
    const d = Math.abs(t - target);
    if (!best || d < best.d - 1e-9) best = { t, d };
  }
  // 目标之前一条安全时刻都没有（例如 anchor 就在一段长禁区里）→ 取禁区右边界链走到安全
  if (!best) {
    let t = Math.max(target, floor), guard = 0;
    let hit = blockedBy(bars, t);
    while (hit && guard++ < 64) { t = hit.b + 1e-3; hit = blockedBy(bars, t); }
    best = { t, d: Math.abs(t - target), hit };
  }
  const wait = best.t - from;
  const safe = Number.isFinite(maxWait) ? (best.t - Math.max(from, target)) <= maxWait : true;
  return {
    depart: best.t, wait, offset: best.t - target, safe,
    blockedBy: blockedBy(bars, Math.max(target, floor))?.label || null,
    bars,
  };
}

/** 调试用：把禁区打成一行字。 */
export function describeBars(bars, limit = 8) {
  return bars.slice(0, limit).map((b) => `[${b.a.toFixed(2)}, ${b.b.toFixed(2)}] ${b.label}`).join('   ');
}
