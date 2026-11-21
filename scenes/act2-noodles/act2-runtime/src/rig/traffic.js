// 街上的"走廊占用"：谁在什么时候占着哪条线 + 要从这条街上穿过去的人能什么时候出发。
//
// 为什么和 `grandma-timing.js` 分两个文件：
//   · `grandma-timing.js` 是**纯数学**（两条线段求交、到达时刻、禁区、排点）——
//     它不认识场景、不 import 任何东西，所以能离线单测、能被别的幕复用；
//   · 这个文件负责把**场景里的实例**翻译成那套输入。
//
// ★ 扩展性（用户 2026-11-21 明确要求："不要一写就死"）：
//   · 占用方**不写名单**：任何一具 `motion.path` 带 `cycle` + `win` 的 NPC 都会自动成为一条走廊
//     （现在两具、以后四具都一样，本文件一行不用改）；
//   · 进场者**不写死奶奶**：起点/朝向/路程/速度全部从那一具自己的 props 推；
//   · 新加一具"听完这段就走进来"的人 = props.json 里写 `motion.cue`，见 `walk-in.js`。
//
// 坐标：全部在地面平面上做（⊥ UP 的二维正交基），因为走廊本来就贴地。
//   基是任意的 —— 任何两组"⊥UP 的正交单位向量"给出的长度和夹角都一样，所以这里
//   随手取一组就够，不需要和 u/v 摆位台对齐（那边是给人看的，这边是给数学用的）。
import { makeLane, planDeparture, forbiddenDepartures, laneSpeed, describeBars } from './grandma-timing.js';

const _3 = (p) => (Array.isArray(p) ? p : [p.x, p.y, p.z]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const num = (...xs) => xs.find((x) => Number.isFinite(x) && x > 0);

/**
 * 地面二维基：把世界点投到"贴着地面"的平面上。
 * @param {Array|object} up 世界"上"方向（本项目 Y 轴向下，UP 不是 (0,1,0)，所以必须传）
 * @returns {{e1:number[], e2:number[], to2:Function, dir2:Function, up:number[]}}
 *   `to2(p)` 世界点 → [x, z]；`dir2(v)` 世界方向 → 二维方向（长度保持，因为输入本来就 ⊥UP）
 */
export function groundFrame(up) {
  const u = norm(_3(up));
  // 参考轴只要和 u 不平行就行；不平行 = 叉积不退化
  const ref = Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1];
  const e1 = norm(cross(u, ref));
  const e2 = norm(cross(u, e1));
  return {
    up: u,
    e1,
    e2,
    to2: (p) => { const a = _3(p); return [dot(a, e1), dot(a, e2)]; },
    dir2: (v) => { const a = _3(v); return [dot(a, e1), dot(a, e2)]; },
  };
}

/** 这一具是不是"分时占用一条走廊"的走路 NPC（path 带 cycle + win）。 */
export function isCorridorNpc(inst) {
  const P = inst && inst.path;
  return !!(P && P.cycle > 0 && Array.isArray(P.win) && P.win.length >= 2 && P.length > 0);
}

/**
 * 场景里**所有**走廊占用方 → `[{ id, label, lane, cycle, win }]`。
 * 加一具新 walkNPC 不用改这里：它一挂上 `motion.path{cycle,win}` 就自动进名单。
 *
 * @param {object} layout  scene/layout.js 的 Layout（读 `items[].isRig / instance / pr.id`）
 * @param {object} [opts]  { up, exclude:[id] }
 */
export function occupantsFromLayout(layout, { up, exclude = [] } = {}) {
  const frame = groundFrame(up);
  const skip = new Set(exclude);
  const out = [];
  for (const rec of (layout && layout.items) || []) {
    if (!rec || !rec.isRig || !rec.instance) continue;
    const inst = rec.instance;
    const id = (rec.pr && rec.pr.id) || (inst.pr && inst.pr.id) || '';
    if (!id || skip.has(id)) continue;
    if (!isCorridorNpc(inst)) continue;
    const P = inst.path;
    const [x, z] = frame.to2(inst.baseOrigin);
    const [dx, dz] = frame.dir2(inst.fwd);
    out.push({
      id,
      label: id,
      cycle: P.cycle,
      win: [P.win[0], P.win[1]],
      lane: makeLane({
        x, z, dx, dz, length: P.length, cycle: P.cycle, win: P.win,
        // 路径上显式写了 speed 就用它；没写就让 laneSpeed 按"窗口内走完全程"推
        speed: num(P.speed) || null,
      }),
    });
  }
  return out;
}

/**
 * 一具"待进场"的 NPC → 它自己那条直线（起点 + 朝向 + 要走多远 + 多快）。
 * 取值顺序（都是 props 里现成的字段，不新增必填项）：
 *   路程 walkDist → dist → path.length
 *   速度 walkSpeed → speed → path.speed → （只能按路程/时长推，推不出就 1 m/s 兜底）
 *
 * @returns {{id:string, lane:object, length:number, speed:number}}
 */
export function walkerSpec(inst, { up } = {}) {
  const frame = groundFrame(up);
  const pr = inst.pr || {};
  const M = pr.motion || {};
  const pa = M.params || {};
  const P = inst.path || {};
  // 缺项一律回落，不抛：宁可"就地立刻走"，也不要因为少写一个字段让人永远隐身。
  const length = num(pa.walkDist, pa.dist, P.length) ?? 1;
  const speed = num(pa.walkSpeed, pa.speed, P.speed) || (length / Math.max(0.5, (P.win?.[1] ?? 0) - (P.win?.[0] ?? 0))) || 1;
  const [x, z] = frame.to2(inst.baseOrigin || pr.at || [0, 0, 0]);
  const [dx, dz] = frame.dir2(inst.fwd || [0, 0, 1]);
  return {
    id: pr.id || '',
    length,
    speed,
    lane: makeLane({ x, z, dx, dz, length, speed }),
  };
}

/**
 * 排一个进场时刻（**所有参数都可选**，缺项就用场景现状）。
 *
 * 口径（用户 2026-11-21 定稿，见 grandma-timing.js 文件头）：
 *   depart ≥ from（交互开始）且 |depart − anchor|（交互结束）最小。
 *
 * @param {object} o
 * @param {object} o.walker      要进场的那具 RigInstance
 * @param {object} o.layout      场景（自动扫出所有走廊占用方）
 * @param {number} [o.from=0]    最早能出发（默认"现在"）
 * @param {number} [o.anchor]    想贴近的时刻（默认 = from）
 * @param {number} [o.margin=2.5] 交叉点的时间余量（秒）
 * @param {number} [o.maxWait=Infinity]
 * @param {string[]} [o.exclude] 额外排除的走廊 id（默认自动排除 walker 自己）
 * @returns 见 planDeparture，另加 { walker, occupants, barsText }
 */
export function planWalkIn({ walker, layout, up, from = 0, anchor = null,
  margin = 2.5, maxWait = Infinity, exclude = [] }) {
  const spec = walkerSpec(walker, { up });
  const occupants = occupantsFromLayout(layout, { up, exclude: [spec.id, ...exclude] });
  const r = planDeparture({
    from, anchor, her: spec.lane, herSpeed: spec.speed, occupants, margin, maxWait,
  });
  return {
    ...r,
    walker: { id: spec.id, length: +spec.length.toFixed(3), speed: +spec.speed.toFixed(3) },
    occupants: occupants.map((o) => o.id),
    barsText: describeBars(r.bars),
  };
}

/** 只算禁区（调试面板画"这 40 秒哪几段不能走"用）。 */
export function barriersFor(walker, { layout, up, from = 0, until = 40, margin = 2.5, exclude = [] } = {}) {
  const spec = walkerSpec(walker, { up });
  const occupants = occupantsFromLayout(layout, { up, exclude: [spec.id, ...exclude] });
  const bars = forbiddenDepartures({
    her: spec.lane, herSpeed: spec.speed, occupants, margin, from, until,
  });
  return { bars, barsText: describeBars(bars), occupants, walker: spec };
}

export { laneSpeed };
