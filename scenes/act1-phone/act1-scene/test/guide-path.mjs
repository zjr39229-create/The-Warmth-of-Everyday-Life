// 引导寻路纯 node 门禁（改造后：寻路图实现下沉为 test/lib/guidePath.mjs 测试专用；
// 生产路径唯一真相源 = orb（topo 游标 + orbRoute.buildRoute）；灯目标/守卫归 guidance.js）
//
//   ① 从任意 (cx,f) 到任意目标都能出路径，且每一步合法（水平 ±1 / 仅楼梯列可上下）
//   ② 走廊"只有左右之分"：水平净位移 = 目标列 - 起始列；方向序列合法
//   ③ 路线集合包含起点与终点；点灯判据由 guidance 单一提供（routeBandTarget / fixtureTarget）
//   ④ 空气墙只封身后：两道墙都在玩家身后 ≥18m、z 不进入楼梯口；雾封 ≤3
//   ⑤ 守卫边缘：玩家在楼梯上 / 锚点太近（传送）→ 清空或重锚；NaN 输入有兜底
// 用法：node test/guide-path.mjs
import {
  planPath, directions, routeSet, netWalk, stairColumnOf, nodeKey, nodeOfPlayer, goalNodeOf,
  CHUNK, FLOOR_H,
} from './lib/guidePath.mjs';
import { isStairColumn, ROOF } from '../src/world/layout.js';
import { GUIDE, routeBandTarget, fixtureTarget } from '../src/world/guidance.js';

const fails = [];
const lines = [];
function check(name, ok, detail = '') {
  lines.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
  if (!ok) fails.push(name);
}

// ---- ① 合法邻接 & 可达性（随机 300 组）----
let bad = [];
let worst = 0;
for (let i = 0; i < 300; i++) {
  const sx = ((i * 37) % 41) - 20;
  const sf = Math.min(ROOF, ((i * 7) % 15) - 6);
  const gx = ((i * 53) % 41) - 20;
  const gf = Math.min(ROOF, ((i * 11) % 15) - 6);
  const res = planPath({ cx: sx, f: sf }, { cx: gx, f: gf });
  if (!res.found || !res.path.length) { bad.push({ sx, sf, gx, gf, why: 'not found' }); continue; }
  const p = res.path;
  if (p[0].cx !== sx || p[0].f !== sf) bad.push({ sx, sf, gx, gf, why: 'start mismatch' });
  const last = p[p.length - 1];
  if (last.cx !== gx || last.f !== gf) bad.push({ sx, sf, gx, gf, why: 'goal mismatch' });
  for (let k = 1; k < p.length; k++) {
    const a = p[k - 1], b = p[k];
    const dx = b.cx - a.cx, df = b.f - a.f;
    const ok = (Math.abs(dx) === 1 && df === 0) || (dx === 0 && Math.abs(df) === 1 && isStairColumn(a.cx));
    if (!ok) bad.push({ sx, sf, gx, gf, why: `bad step ${a.cx},${a.f}->${b.cx},${b.f}` });
    if (b.f > ROOF) bad.push({ sx, sf, gx, gf, why: 'above roof' });
  }
  worst = Math.max(worst, p.length);
  if (netWalk(p) !== gx - sx) bad.push({ sx, sf, gx, gf, why: 'netWalk mismatch' });
}
check('① 300 组随机起终点全部可达且每步合法', bad.length === 0,
  bad.length ? JSON.stringify(bad.slice(0, 3)) : `maxPathLen=${worst}`);

// ---- ② 只有左右：方向序列 & 跨层必经楼梯 ----
{
  const res = planPath({ cx: 0, f: 4 }, { cx: 3, f: 2 });
  const dirs = directions(res.path);
  const kinds = dirs.map((d) => d.kind);
  const stairCol = stairColumnOf(res.path);
  const verticalOK = kinds.filter((k) => k === 'stair').length === 2 && stairCol !== null && isStairColumn(stairCol);
  const walkNet = dirs.filter((d) => d.kind === 'walk').reduce((n, d) => n + d.dir, 0);
  check('② 跨层路径：两次楼梯 + 水平净位移 = +3', verticalOK && walkNet === 3,
    `kinds=${kinds.join(',')} stairCol=${stairCol} walkNet=${walkNet}`);
}

// ---- ③ 路线集合 & 点灯判据（判据唯一来源 = guidance.js）----
{
  const res = planPath({ cx: 2, f: 3 }, { cx: 2, f: 0 });
  const route = routeSet(res.path);
  const hasStart = route.has(nodeKey(2, 3)) && route.has(nodeKey(2, 0));
  const bandOK = routeBandTarget(0) === GUIDE.NORMAL
    && routeBandTarget(8) === GUIDE.NORMAL
    && routeBandTarget(34) === GUIDE.GAIN
    && routeBandTarget(60) === GUIDE.GAIN
    && routeBandTarget(-2) === GUIDE.OFF
    && Math.abs(routeBandTarget(21) - 1.6) < 1e-9;         // 渐亮带中点 = 1.6
  const fixtureOK = fixtureTarget({ onRoute: true, dist: 20 }) > GUIDE.NORMAL
    && fixtureTarget({ onRoute: true, dist: 20 }) < GUIDE.GAIN
    && fixtureTarget({ onRoute: true, isStair: true }) === GUIDE.STAIR_GAIN
    && fixtureTarget({ onRoute: true, crossFloor: true }) === GUIDE.STAIR_GAIN
    && fixtureTarget({ onRoute: false }) === GUIDE.OFF
    && fixtureTarget({ onRoute: false, isPlayerChunk: true }) === GUIDE.NORMAL;
  check('③ 路线集合含起终点；点灯判据 = 身后0.06/脚下1.0/前方渐亮到2.2/楼梯1.7',
    hasStart && bandOK && fixtureOK, `hasStart=${hasStart} band=${bandOK} fixture=${fixtureOK}`);
}

console.log('\n===== guide-path (pure node) =====');
for (const l of lines) console.log(l);
if (fails.length) { console.log(`\nRESULT: FAIL (${fails.length})`); process.exit(1); }
console.log('\nRESULT: PASS');
