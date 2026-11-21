// 街道让行 + 进场排点（src/rig/traffic.js / src/rig/walk-in.js）的回归测试。
//
// 为什么要有这份：这套数的"正确"只体现在**具体时刻**上（walker 0.31 m/s 走到交叉点要 7.4 s、
// 两个 walker 每个 36 s 周期各占一段），肉眼看不出错没错 —— 而它一旦错了，表现是
// "人从别人身上穿过去"，出图时根本看不出来。所以把 docs/NPC-GRANDMA-PLAN.md 里
// 实测出来的那几个数**钉死**成断言。
//
// ⚠ 速度是 0.31 m/s（0.55 那次会压出 204 步/分，2026-11-21 改 autoSpeed）；这个值一改，两段禁区整体前移
// 约 3.2 s：tHer = 2.29 m / 0.31 = 7.4 s（以前 4.2 s）。禁区不是"越早越安全"，
// 是**横穿**两条走廊，所以走慢了反而更早就撞上 —— 改速度必须同时重跑这份测试。
//
// 同时守一条扩展性：**加一具新 walkNPC 不用改代码**（只要它在 props 里带 path{cycle,win}）。
//
// 跑：node test/walk-in.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  groundFrame, occupantsFromLayout, walkerSpec, planWalkIn, barriersFor, isCorridorNpc,
} from '../src/rig/traffic.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const PROPS = JSON.parse(fs.readFileSync(path.join(ROOT, 'props.json'), 'utf8'));

// 场景的 UP（Y 轴向下，所以不是 (0,1,0)）
const UP = [0.006258409919355812, -0.9921369857137043, -0.12500013553675077];
const byId = (id) => PROPS.props.find((p) => p.id === id);

/** 和 scene/layout.js 的 basisFromYaw 同一个公式（那边 import 了 three，这里手写） */
function fwdFromYaw(yawDeg, up) {
  const a = yawDeg * Math.PI / 180;
  let f = [Math.sin(a), 0, Math.cos(a)];
  const d = f[0] * up[0] + f[1] * up[1] + f[2] * up[2];
  f = [f[0] - up[0] * d, f[1] - up[1] * d, f[2] - up[2] * d];
  const l = Math.hypot(...f) || 1;
  return f.map((x) => x / l);
}

/** 把 props 的一条变成一个"够用的" RigInstance 替身（traffic 只读 baseOrigin / fwd / path / pr） */
function fakeInst(pr, { time = 0 } = {}) {
  const path6 = (pr.motion && pr.motion.path) || null;
  return {
    pr,
    baseOrigin: { x: pr.at[0], y: pr.at[1], z: pr.at[2] },
    fwd: fwdFromYaw(pr.yaw || 0, UP),
    path: path6,
    time,
    travel: 0,
    walkInAt: null,
  };
}
const fakeLayout = (insts) => ({ items: insts.map((inst) => ({ isRig: true, instance: inst, pr: inst.pr })) });

const near = (a, b, eps = 0.02) => Math.abs(a - b) <= eps;
let pass = 0, fail = 0;
function ok(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
}

const leqian = fakeInst(byId('npc_leqian_01'));
const blackblue = fakeInst(byId('npc_blackblue_01'));
// ⚠ 场上现在**没有**"听完就走过来"的 NPC 了：奶奶 2026-11-21 改成**一直坐在**孩子旁边
//   （用户：「把之前奶奶的所有走路全部取消」），props 里已经没有 walkDist / walkSpeed。
//   这套排点逻辑仍然留着（以后要加一个"从街口走过来"的人，props 写一条 motion.cue 就能用），
//   所以用一具**合成的** walker 守着它 —— 起点/朝向/路程/速度就是奶奶原来那组数，一个没改。
const WALKER_PROPS = {
  id: 'walker_test_01',
  at: [9.9526, 1.3329, -1.1255],            // 街口
  yaw: 262,                                  // 朝凳子那个方向
  motion: { name: 'gait', params: { walkDist: 4.93, walkSpeed: 0.31 } },
};
const walker = fakeInst(WALKER_PROPS);
const scene2 = fakeLayout([leqian, blackblue, walker]);

// ---------------------------------------------------------------- 1. 地面二维基
console.log('\n[1] groundFrame：任意一组 ⊥UP 的正交基，长度不变');
{
  const F = groundFrame(UP);
  const v = walker.fwd;                       // 水平单位向量
  const [dx, dz] = F.dir2(v);
  ok('水平方向的二维长度 = 1', near(Math.hypot(dx, dz), 1, 1e-6), `→ ${Math.hypot(dx, dz)}`);
  const L = [5.070 - 9.9526, 0, -1.815 + 1.1255];   // A→B 的世界位移（含一点点 UP 分量）
  // 先投到地面（减掉 UP 分量）再比：二维基只保证"⊥UP 的向量"长度不变
  const dU = L[0] * UP[0] + L[1] * UP[1] + L[2] * UP[2];
  const flat = L.map((x, i) => x - UP[i] * dU);
  const [ex, ez] = F.dir2(flat);
  ok('两点距离在二维里一致', near(Math.hypot(ex, ez), Math.hypot(...flat), 1e-6));
  const up = F.to2(UP);
  ok('UP 投到地面 = 原点（正交）', near(up[0], 0, 1e-9) && near(up[1], 0, 1e-9));
}

// ---------------------------------------------------------------- 2. 走廊自动登记
console.log('\n[2] occupantsFromLayout：谁带 path{cycle,win} 谁就是一条走廊（不写名单）');
{
  const occ = occupantsFromLayout(scene2, { up: UP });
  ok('两具有路径的 + 合成的 walker 没有路径 → 2 条', occ.length === 2, `→ ${occ.length}`);
  const sp = Object.fromEntries(occ.map((o) => [o.id, o.lane.length / ((o.win[1] - o.win[0]) || 1)]));
  ok('乐谦按"窗口内走完全程"推速 = 0.709', near(sp.npc_leqian_01, 0.7093, 0.002), `→ ${sp.npc_leqian_01}`);
  ok('蓝袄 = 0.769', near(sp.npc_blackblue_01, 0.7687, 0.002), `→ ${sp.npc_blackblue_01}`);
  ok('路径长度原样带出', near(occ[0].lane.length, 9.9299, 1e-3) && near(occ[1].lane.length, 10.761, 1e-3));
  ok('walker 自己不算走廊（没有 cycle）', !isCorridorNpc(walker));
}

// ---------------------------------------------------------------- 3. 进场者自己的那条线
console.log('\n[3] walkerSpec：路程/速度都从这一具自己的 props 推');
{
  const spec = walkerSpec(walker, { up: UP });
  ok('路程 = walkDist 4.93', near(spec.length, 4.93, 1e-6), `→ ${spec.length}`);
  // 2026-11-21：她的走姿改成 autoSpeed（gait 用实测支撑脚速度 0.31 m/s，构造上零滑步），
  // props 里的 walkSpeed 只是给这里排点用的名义值，必须与实测一致。
  ok('速度 = walkSpeed 0.31', near(spec.speed, 0.31, 1e-6), `→ ${spec.speed}`);
  // 二维基是任意的（只用来做数学），所以不能断言某个分量 —— 断言**关系**：
  // 她的朝向必须等于「街口 → 凳子」那条向量（这才是"一条直线走过去"的含义）。
  const F = groundFrame(UP);
  const A = [9.9526, 0, -1.1255], B = [5.070, 0, -1.815];
  const ab = [B[0] - A[0], 0, B[2] - A[2]];
  const n = Math.hypot(ab[0], ab[2]);
  const [ex, ez] = F.dir2([ab[0] / n, 0, ab[2] / n]);
  const [dx, dz] = F.dir2(walker.fwd);
  ok('朝向 = 街口→凳子（点积 ≈ 1）', near(ex * dx + ez * dz, 1, 1e-3), `→ ${(ex * dx + ez * dz).toFixed(5)}`);
  ok('路程 = 两点距离（4.931）', near(spec.length, n, 0.002), `→ ${spec.length} vs ${n.toFixed(3)}`);
}

// ---------------------------------------------------------------- 4. 禁区 = 模块算出来的那两个数
console.log('\n[4] 禁区：每个 36 s 周期里只有两段不能走（其余 ~72% 随时可走）');
{
  const { bars } = barriersFor(walker, { layout: scene2, up: UP, from: 0, until: 36 });
  const inCycle = bars.filter((b) => b.b > 0 && b.a < 36);
  ok('两段禁区', inCycle.length === 2, `→ ${inCycle.length}：${inCycle.map((b) => `[${b.a.toFixed(2)},${b.b.toFixed(2)}]`).join(' ')}`);
  ok('乐谦那段 = [2.91, 7.91]', near(inCycle[0].a, 2.91, 0.05) && near(inCycle[0].b, 7.91, 0.05),
    `→ [${inCycle[0]?.a.toFixed(2)}, ${inCycle[0]?.b.toFixed(2)}]`);
  ok('蓝袄那段 = [10.16, 15.16]', near(inCycle[1].a, 10.16, 0.05) && near(inCycle[1].b, 15.16, 0.05),
    `→ [${inCycle[1]?.a.toFixed(2)}, ${inCycle[1]?.b.toFixed(2)}]`);
  const blocked = inCycle.reduce((s, b) => s + (b.b - b.a), 0);
  ok('被占 ~10 s / 36 s（≈28%）', near(blocked, 10.0, 0.1), `→ ${blocked.toFixed(2)} s`);
}

// ---------------------------------------------------------------- 5. 排点口径
console.log('\n[5] planWalkIn：出发 ≥ 交互开始，且尽量贴近交互结束');
{
  // 拿第 4 节算出来的那两段禁区当基准（不写死"哪一秒安全"，只写"口径对不对"）
  const bars = barriersFor(walker, { layout: scene2, up: UP, from: 0, until: 40 }).bars;
  const free = (t) => !bars.some((b) => t >= b.a - 1e-9 && t <= b.b + 1e-9);
  // 她 0.31 m/s 走 2.29 m 到交叉点 = 7.4 s，所以两段禁区整体前移（0.55 m/s 时是 4.2 s）
  const r1 = planWalkIn({ walker, layout: scene2, up: UP, from: 9, anchor: 12 });
  ok('9→12：安全就贴着结束走（落在禁区内 = 不合格）', free(r1.depart) && r1.depart >= 9 - 1e-9, `→ ${r1.depart.toFixed(2)}`);
  ok('9→12：比"结束"更早出发（交互还没完）', r1.offset < 0, `→ ${r1.offset.toFixed(2)} s`);
  const r2 = planWalkIn({ walker, layout: scene2, up: UP, from: 14, anchor: 14.5 });
  ok('14→14.5：最近的安全点在结束之后 → 等（offset > 0）', r2.offset > 0 && free(r2.depart), `→ ${r2.offset.toFixed(2)} s`);
  const r3 = planWalkIn({ walker, layout: scene2, up: UP, from: 24, anchor: 28 });
  ok('24→28：那段全空 → 正好 28 出发', near(r3.depart, 28, 0.02), `→ ${r3.depart.toFixed(2)}`);
  const r4 = planWalkIn({ walker, layout: scene2, up: UP, from: 6, anchor: 8 });
  ok('开口就在禁区里 → 出发不会早于 from', r4.depart >= 6 - 1e-9 && free(r4.depart), `→ ${r4.depart.toFixed(2)}`);
  ok('返回体带走廊名单（给日志用）', r1.occupants.length === 2 && r1.occupants.includes('npc_leqian_01'));
}

// ---------------------------------------------------------------- 6. 扩展性：加人不改代码
console.log('\n[6] 加第三具 walkNPC：只往场景里放，代码零改动');
{
  // 一具虚构的 NPC，横穿她的那条路（沿 x 走，z 卡在她路径中间）
  const third = {
    id: 'npc_future_01',
    at: [3, 1.3, -1.5],
    yaw: 90,
    motion: { name: 'gait', path: { length: 6, cycle: 20, win: [4, 10] } },
  };
  const inst = fakeInst(third);
  const scene3 = fakeLayout([leqian, blackblue, inst, walker]);
  const occ3 = occupantsFromLayout(scene3, { up: UP });
  ok('自动变成第 3 条走廊', occ3.length === 3 && occ3.some((o) => o.id === 'npc_future_01'));
  ok('它自己的周期/窗口原样保留', occ3.find((o) => o.id === 'npc_future_01').lane.cycle === 20);
  const b2 = barriersFor(walker, { layout: scene2, up: UP, from: 0, until: 36 }).bars.length;
  const b3 = barriersFor(walker, { layout: scene3, up: UP, from: 0, until: 36 }).bars.length;
  ok('禁区随走廊数量增加（真的算进去了）', b3 > b2, `→ ${b2} → ${b3}`);
  const p3 = planWalkIn({ walker, layout: scene3, up: UP, from: 24, anchor: 28 });
  ok('排点结果仍然 ≥ from', p3.depart >= 24 - 1e-9, `→ ${p3.depart.toFixed(2)}`);
}

// ---------------------------------------------------------------- 7. 缺数据不炸
console.log('\n[7] 缺项/怪数据：宁可退回"立刻走"，不能抛');
{
  const bare = { id: 'x', pr: { id: 'x' }, baseOrigin: { x: 0, y: 0, z: 0 }, fwd: [0, 0, 1], path: null, time: 0 };
  const spec = walkerSpec(bare, { up: UP });
  ok('没有任何路程/速度字段也有兜底值', spec.length > 0 && spec.speed > 0, `→ ${spec.length} / ${spec.speed}`);
  const r = planWalkIn({ walker: bare, layout: { items: [] }, up: UP, from: 5, anchor: 5 });
  ok('没有走廊 → 就地出发', near(r.depart, 5, 1e-6) && r.occupants.length === 0);
  const r2 = planWalkIn({ walker: bare, layout: null, up: UP, from: 1.5, anchor: 1.5 });
  ok('layout 为 null 也不抛', near(r2.depart, 1.5, 1e-6));
}

console.log(`\n${fail ? '✗' : '✓'} 共 ${pass + fail} 项：通过 ${pass}　失败 ${fail}`);
process.exit(fail ? 1 : 0);
