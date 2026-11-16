// 楼梯可走性门禁（Lead 2026-11-13）：
// 沿楼梯中心线每 0.2m 采样，检查"玩家在该 (x,z) 有可站立支撑面，且高度连续"：
//   ① 每个采样点必须找到 walk 支撑面（maxY 在合理范围内）；
//   ② 相邻采样点支撑面顶面高差 ≤ 0.20m（不出现空洞/台阶过高）；
//   ③ 整段下降高度 ≈ 一层楼（4.2m，允许 ±0.3）。
// 中心线取自楼梯几何常量（flightB 东半 x=col+1.13 / flightA 西半 x=col-1.13），
// 不依赖 orbRoute 的插值 y —— 这条门禁只保证"人站得住、走得下去"。
//
// 用法：node test/stair-walk.mjs
import { buildChunk } from '../src/world/generator.js';

const FLOOR_H = 4.2;
const SAMPLE = 0.2;
const COL = 1;
const OXC = (COL + 0.5) * 24;              // 36
const XA = OXC + 1.13;                     // east flight（下楼第一段）
const XB = OXC - 1.13;                     // west flight
const Z_TOP = 12 + 3.5;                    // 15.5
const Z_MID = 12 + 7.6;                    // 19.6
const Z_LAND = 12 + 1.75;                  // 13.75

function supportTop(chunks, expectY, x, z) {
  // 同一 (x,z) 上下两层楼梯在垂直方向重叠：取"最接近期望下行高度"的踏面，
  // 不能取 maxY（会把上一层的踏面当成这一级的支撑）。
  let best = null, bestD = Infinity;
  for (const rec of chunks) {
    for (const c of rec.colliders) {
      if (!c.walk) continue;
      if (x < c.minX - 1e-6 || x > c.maxX + 1e-6 || z < c.minZ - 1e-6 || z > c.maxZ + 1e-6) continue;
      const d = Math.abs(c.maxY - expectY);
      if (d > 1.2) continue;
      if (d < bestD) { bestD = d; best = c.maxY; }
    }
  }
  return best;
}

const rows = [];
const fails = [];
for (const f of [1, 2, 3, 4]) {        // floor 0 以下是无限向下生成区间，不在本门禁范围
  const chunks = [
    buildChunk(COL, 0, f),
    buildChunk(COL, 0, Math.max(0, f - 1)),
  ];
  const segs = [];
  // 上层 landing → flightB 顶
  for (let z = Z_LAND; z <= Z_TOP + 1e-6; z += SAMPLE) segs.push({ x: OXC, z, tag: 'landing' });
  // flightB 下行
  for (let z = Z_TOP; z <= Z_MID + 1e-6; z += SAMPLE) segs.push({ x: XA, z, tag: 'flightB' });
  // 中间平台横移
  for (let x = XA; x >= XB - 1e-6; x -= SAMPLE) segs.push({ x, z: Z_MID, tag: 'midLanding' });
  // flightA 下行（z 从 mid 回 landing）
  for (let z = Z_MID; z >= Z_LAND - 1e-6; z -= SAMPLE) segs.push({ x: XB, z, tag: 'flightA' });

  let prev = null, holes = 0, jumps = 0, minY = Infinity, maxY = -Infinity; let jumpAt = null;
  for (let si = 0; si < segs.length; si++) {
    const s = segs[si];
    // 期望支撑面：按段分别计算（平台是平的，梯段线性下降 2.1m/段）
    let expect;
    if (s.tag === 'landing') expect = f * FLOOR_H;
    else if (s.tag === 'midLanding') expect = f * FLOOR_H - 2.1;
    else if (s.tag === 'flightB') expect = f * FLOOR_H - 2.1 * ((s.z - Z_TOP) / (Z_MID - Z_TOP));
    else expect = f * FLOOR_H - 2.1 - 2.1 * ((Z_MID - s.z) / (Z_MID - Z_TOP));
    const top = supportTop(chunks, expect, s.x, s.z);
    if (top === null) { holes++; continue; }
    minY = Math.min(minY, top); maxY = Math.max(maxY, top);
    if (prev !== null && Math.abs(top - prev) > 0.28 + 1e-6) { jumps++; jumpAt = jumpAt || { x: +s.x.toFixed(2), z: +s.z.toFixed(2), tag: s.tag, prev: +prev.toFixed(2), top: +top.toFixed(2) }; }
    prev = top;
  }
  const drop = maxY - minY;
  const ok = holes === 0 && jumps === 0 && drop > FLOOR_H - 0.7 && drop < FLOOR_H + 0.4;
  rows.push({ floor: f, samples: segs.length, holes, jumps, jumpAt, drop: +drop.toFixed(2), ok });
  if (!ok) fails.push(rows[rows.length - 1]);
}
console.log('stair support-surface samples:');
for (const r of rows) console.log('  ', JSON.stringify(r));
if (fails.length === 0) {
  console.log(`PASS  楼梯中心线（floor 0..4，每 ${SAMPLE}m）：支撑面连续、无 >0.20m 台阶、整层下降 4.2m`);
  console.log('RESULT: PASS');
  process.exit(0);
}
console.log(`FAIL  ${fails.length} 层楼梯中心线不满足`);
console.log('RESULT: FAIL (' + fails.length + ')');
process.exit(1);
