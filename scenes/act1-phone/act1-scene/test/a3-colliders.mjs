// A3 穿模修复的纯 node 门禁：
//   ① wallRun 洞口并集：avenue 北立面"窗带+门洞"重叠处不再把窗台板横在门口
//   ② 走廊可走体积内胸高实体都有 collider（glitch 的悬浮地板/半空墙）
//   ③ 楼梯 landing 椅子有碰撞盒
//   ④ 洞口两侧墙仍然封闭（没有为了开门把墙开漏）
// 用法：node test/a3-colliders.mjs
import { buildChunk } from '../src/world/generator.js';
import { chunkType } from '../src/world/layout.js';
import { CFG } from '../src/config.js';

const F = 2, FH = CFG.floorH, OY = F * FH, CH = CFG.chunk;
const fails = [];
const lines = [];
function check(name, ok, detail = '') {
  lines.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
  if (!ok) fails.push(name);
}
function findCx(type) {
  for (let cx = -60; cx <= 60; cx++) if (chunkType(cx, 0, F) === type) return cx;
  return null;
}
const overlap = (a, b) => a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY && a.minZ < b.maxZ && a.maxZ > b.minZ;
function build(type) {
  const cx = findCx(type);
  const rec = buildChunk(cx, 0, F);
  return { cx, ox: (cx + 0.5) * CH, rec };
}
function solidsIn(rec, box) { return rec.colliders.filter((c) => c.solid && overlap(c, box)); }
const box = (x, y, z, w, h, d) => ({ minX: x - w / 2, maxX: x + w / 2, minY: y - h / 2, maxY: y + h / 2, minZ: z - d / 2, maxZ: z + d / 2 });

// ---- ① avenue 北立面门洞（之前被窗台板横切）----
{
  const { ox, rec } = build('avenue');
  const doorway = box(ox, OY + 1.4, 23.76, 3.2, 2.6, 0.5);
  const blockers = solidsIn(rec, doorway);
  check('① avenue 北立面门洞中段无实心遮挡（窗台板不再横在门口）', blockers.length === 0,
    blockers.length ? `blockers=${blockers.length}` : 'clear');
  // 门洞两翼也不该有 0.92m 高的窗台（旧 bug 特征：x ±(0.4..2.0) y 0.92 附近）
  const side = box(ox + 1.3, OY + 0.45, 23.76, 0.8, 0.9, 0.5);
  check('① 门洞两翼没有 0.9m 窗台残块', solidsIn(rec, side).length === 0, `blockers=${solidsIn(rec, side).length}`);
  // 门洞上方仍是墙；窗带位置仍被窗带 collider 封住；墙垛仍是实心
  const above = solidsIn(rec, box(ox, OY + 3.2, 23.76, 2.0, 0.6, 0.3));
  const windowBand = solidsIn(rec, box(ox - 8.96, OY + 1.8, 23.76, 0.6, 0.6, 0.3));
  const pier = solidsIn(rec, box(ox - 5.975, OY + 1.8, 23.76, 0.5, 0.6, 0.3));
  check('① 门洞上方/窗带/墙垛仍然封闭（没有开漏）', above.length > 0 && windowBand.length > 0 && pier.length > 0,
    `above=${above.length} window=${windowBand.length} pier=${pier.length}`);
}
// ---- ② glitch 胸高实体有 collider，且保留 ≥1.4m 通道 ----
{
  const { ox, rec } = build('glitch');
  const plate = { minX: ox - 3.9, maxX: ox + 2.3, minY: OY + 0.91, maxY: OY + 1.15, minZ: 12 + 0.27, maxZ: 12 + 2.57 };
  const wallFrag = { minX: ox - 3.7, maxX: ox + 1.9, minY: OY + 1.15, maxY: OY + 2.85, minZ: 12 + 0.59, maxZ: 12 + 0.85 };
  check('② glitch 悬浮地板有 collider', solidsIn(rec, { ...plate, minY: plate.minY + 0.02, maxY: plate.maxY - 0.02 }).length > 0);
  check('② glitch 半空墙有 collider', solidsIn(rec, { ...wallFrag, minY: wallFrag.minY + 0.1, maxY: wallFrag.maxY - 0.1 }).length > 0);
  // 沿 z=-1.4..1.4 在 x=ox-0.8 处找连续可走区间（y 取 0.3/1.0/1.7 三个高度都不被挡）
  let best = 0, run = 0;
  for (let z = -1.4; z <= 1.401; z += 0.02) {
    let free = true;
    for (const y of [0.3, 1.0, 1.7]) {
      if (rec.colliders.some((c) => c.solid && c.minY < OY + y && c.maxY > OY + y &&
        c.minX < ox - 0.8 && c.maxX > ox - 0.8 && c.minZ < 12 + z && c.maxZ > 12 + z)) { free = false; break; }
    }
    if (free) { run += 0.02; best = Math.max(best, run); } else run = 0;
  }
  check('② glitch 仍保留 >=1.4m 连续通道', best >= 1.4, `bestRun=${best.toFixed(2)}m`);
}
// ---- ③ 楼梯 landing 入口→下行路线 净空（用户 BUG：landing 椅子挡路）----
{
  const { cx, rec } = build('stair');
  const ox = (cx + 0.5) * CH;
  // 用与 player.js 完全一致的碰撞规则：半径 0.33，胸部带 feet+0.3..feet+1.55，低矮可跨过
  const r = 0.33;
  const blocksAt = (x, z, feet) => rec.colliders.some((c) => {
    if (!c.solid) return false;
    const thin = (c.maxY - c.minY) < 0.35;
    if (c.maxY < feet + (thin ? 0.02 : 0.3)) return false;
    if (c.minY > feet + 1.55) return false;
    const topAbove = c.maxY - feet;
    if (topAbove <= 0.36 && c.maxY - c.minY < 0.8) return false;
    if (c.maxX < x - r || c.minX > x + r) return false;
    if (c.maxZ < z - r || c.minZ > z + r) return false;
    return true;
  });
  // 自然走行线：入口中心 (ox, oz+1.86) → 向西让开中缝墙 → flight A 第一步 (ox-1.13, oz+3.35)
  const route = [
    [ox, 12 + 1.86], [ox - 0.30, 12 + 2.15], [ox - 0.90, 12 + 2.60],
    [ox - 1.13, 12 + 3.10], [ox - 1.13, 12 + 3.35],
  ];
  let bad = 0, sample = null;
  for (let s = 0; s < route.length - 1; s++) {
    const [x0, z0] = route[s], [x1, z1] = route[s + 1];
    for (let k = 0; k <= 10; k++) {
      const u = k / 10;
      const x = x0 + (x1 - x0) * u, z = z0 + (z1 - z0) * u;
      if (blocksAt(x, z, OY)) { bad++; if (!sample) sample = { x: +x.toFixed(2), z: +z.toFixed(2) }; }
    }
  }
  check('③ 楼梯 landing 入口→下行第一步 走行线净空（椅子已移走）', bad === 0,
    bad ? `blocked=${bad}@${JSON.stringify(sample)}` : 'clear');
  // 回归保护：原来椅子所在位置不再有实心障碍（别让椅子被加回来）
  const oldChair = box(ox + 0.95, OY + 0.5, 12 + 2.5, 0.5, 0.8, 0.5);
  check('③ 原椅子位置已清空（防回归）', solidsIn(rec, oldChair).length === 0, `hits=${solidsIn(rec, oldChair).length}`);
}
// ---- ④ classroom 门洞与墙体 ----
{
  const { ox, rec } = build('classroom');
  for (const dx of [-4, 4]) {
    const doorway = box(ox + dx, OY + 1.2, 12 + 1.69, 2.0, 2.2, 0.4);
    check(`④ classroom 门洞(x=${dx})无实心遮挡`, solidsIn(rec, doorway).length === 0, `blockers=${solidsIn(rec, doorway).length}`);
  }
  const pier = solidsIn(rec, box(ox, OY + 1.5, 12 + 1.69, 1.0, 1.0, 0.3));
  check('④ classroom 两门之间墙垛仍封闭', pier.length > 0, `hits=${pier.length}`);
}
// ---- ⑤ stair 入口洞 ----
{
  const { cx, rec } = build('stair');
  const ox = (cx + 0.5) * CH;
  const doorway = box(ox, OY + 1.3, 12 + 1.69, 3.0, 2.4, 0.4);
  check('⑤ stair 入口洞无实心遮挡', solidsIn(rec, doorway).length === 0, `blockers=${solidsIn(rec, doorway).length}`);
}

console.log('\n===== a3-colliders (pure node) =====');
for (const l of lines) console.log(l);
if (fails.length) { console.log(`\nRESULT: FAIL (${fails.length})`); process.exit(1); }
console.log('\nRESULT: PASS');
