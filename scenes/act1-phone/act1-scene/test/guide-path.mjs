// C（引导寻路）纯 node 门禁：
//   ① 从任意 (cx,f) 到任意目标都能出路径，且每一步合法（水平 ±1 / 仅楼梯列可上下）
//   ② 走廊"只有左右之分"：水平净位移 = 目标列 - 起始列；方向序列合法
//   ③ 路线集合包含起点与终点；跨层路径必须经过楼梯列
//   ④ 空气墙只封非路线方向：不压在玩家身上、不封路线楼梯列、会封旁边的错楼梯
//   ⑤ 雾封数量 ≤3（fog shader 数组上限）
//   ⑥ 点灯目标：路线亮、当前块正常、路线外熄灭
// 用法：node test/guide-path.mjs
import {
  planPath, directions, routeSet, netWalk, stairColumnOf, computeGuards,
  routeLampTarget, nodeKey, nodeOfPlayer, goalNodeOf, CHUNK, FLOOR_H,
} from '../src/world/guidePath.js';
import { isStairColumn, ROOF } from '../src/world/layout.js';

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

// ---- ③ 路线集合 & 点灯目标 ----
{
  const res = planPath({ cx: 2, f: 3 }, { cx: 2, f: 0 });
  const route = routeSet(res.path);
  const hasStart = route.has(nodeKey(2, 3)) && route.has(nodeKey(2, 0));
  const inside = routeLampTarget({ onRoute: true, isCurrent: false, active: true }) === 2.2
    && routeLampTarget({ onRoute: true, isCurrent: true, active: true }) === 1.0
    && routeLampTarget({ onRoute: false, isCurrent: false, active: true }) === 0.06
    && routeLampTarget({ onRoute: false, isCurrent: false, active: false, sensor: 1 }) === 1.0;
  check('③ 路线集合含起终点；点灯目标 = 路线2.2/当前1.0/路线外0.06', hasStart && inside,
    `hasStart=${hasStart} inside=${inside}`);
}

// ---- ④ 空气墙 / 雾封 ----
{
  // 起点 cx=2：最近的可用楼梯列是 1（4 是中庭列，不是 stair）
  const path = planPath({ cx: 2, f: 2 }, { cx: 4, f: 1 }).path;
  const player = { pos: { x: (2 + 0.5) * CHUNK, y: 2 * FLOOR_H, z: CHUNK / 2 } };
  const g = computeGuards({ player, path, goal: { cx: 4, f: 1 }, backCx: 0, aheadCx: 6 });
  const routeCol = stairColumnOf(path);
  // 走廊两端的挡墙（z≈chunk 中心）：锚定列 0 与 6 → 距玩家 (cx=2) 2 / 4 列
  const capWalls = g.airWalls.filter((w) => Math.abs((w.minZ + w.maxZ) / 2 - CHUNK / 2) < 0.5);
  const capsFar = capWalls.length >= 2
    && capWalls.every((w) => {
      const cx = Math.floor(((w.minX + w.maxX) / 2) / CHUNK);
      return cx === 0 || cx === 6;
    });
  // U6：不再给楼梯口放空气墙（隐形挡板会让玩家"无征兆被拦住"），只保留走廊两端胶囊墙
  const stairWalls = g.airWalls.filter((w) => Math.abs((w.minZ + w.maxZ) / 2 - CHUNK / 2) >= 0.5);
  check('④ 空气墙不压玩家、只封前后方向（楼梯口不再放墙）；雾封 <=3',
    capWalls.length >= 2 && capsFar && stairWalls.length === 0 && g.seals.length <= 3 && g.seals.every((s) => s.r > 0),
    `walls=${g.airWalls.length} caps=${capWalls.length} capsFar=${capsFar} stairWalls=${stairWalls.length} routeCol=${routeCol} seals=${g.seals.length}`);
}

// ---- ⑤ 起点就在目标块 ----
{
  const res = planPath({ cx: 5, f: 2 }, { cx: 5, f: 2 });
  const g = computeGuards({ player: { pos: { x: 5.5 * CHUNK, y: 2 * FLOOR_H, z: CHUNK / 2 } }, path: res.path, goal: { cx: 5, f: 2 } });
  check('⑤ 已在目标块：空路径、不生成墙/雾', res.found && res.path.length === 1 && g.airWalls.length === 0 && g.seals.length === 0,
    `len=${res.path.length} walls=${g.airWalls.length}`);
}

console.log('\n===== guide-path (pure node) =====');
for (const l of lines) console.log(l);
if (fails.length) { console.log(`\nRESULT: FAIL (${fails.length})`); process.exit(1); }
console.log('\nRESULT: PASS');
