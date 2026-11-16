// U3 楼梯摔倒门禁（纯 node）：玩家在楼梯段/井道内必须触发 trip，
// 不能再只依赖"光球当前位置"。用法：node test/orb-trip.mjs
import { createOrbState, orbStep, inStairRegion } from '../src/world/orbLogic.js';

const fails = [];
const lines = [];
const check = (n, ok, d = '') => { lines.push(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  ' + d : ''}`); if (!ok) fails.push(n); };

const stair = { x: 36, f: 3 };           // 楼梯列中心 x=36，本层 f=3（地面 12.6）
const playerAt = (x, z, feet) => ({ pos: { x, z }, feet });

// ---- ① 判定区域必须覆盖整段下楼路径 ----
const cases = [
  ['楼梯口平台', 36, 12 + 1.9, 12.6, true],
  ['第一段梯中段', 37.1, 12 + 4.5, 11.6, true],
  ['中间平台', 36, 12 + 7.2, 10.5, true],
  ['第二段梯中段', 34.9, 12 + 4.8, 9.2, true],
  ['下层 landing', 36, 12 + 1.9, 8.4, true],
  ['走廊中心（不应触发）', 36, 12.0, 12.6, false],
  ['同层走廊远端', 36 - 4, 12.0, 12.6, false],
  ['楼梯列旁边（x 越界）', 36 - 3.5, 12 + 2.0, 12.6, false],
];
let bad = [];
for (const [name, x, z, feet, expect] of cases) {
  const got = inStairRegion(stair, playerAt(x, z, feet));
  if (got !== expect) bad.push(`${name}: got=${got}`);
}
check('① 区域覆盖 landing→两段梯→中间平台→下层 landing，且不误判走廊', bad.length === 0,
  bad.length ? bad.join('; ') : `${cases.length} 个位置`);

// ---- ② 兜底触发：光球还在飞，但玩家已在楼梯里 & FINAL 超过 5s ----
{
  const st = createOrbState({ x: 0, y: 2, z: 0 });
  st.state = 'fly'; st.tripFired = false; st.from = { ...st.pos }; st.to = { x: 0, y: 2, z: 0 }; st.dur = 3; st.t = 0; st.pathPts = null;
  const inp = {
    player: { x: 36, z: 12 + 4.5, floorY: 12.6 - 1.0 },
    hoverPoint: { x: 36, y: 1.6, z: 12 }, nextWaypoint: null, nextPath: null, finalPath: null,
    finalStair: null, wantFinal: true, playerInStairRegion: true, finalElapsed: 6.0, canFly: true,
  };
  const ev1 = orbStep(st, 1 / 60, inp);
  const ev2 = orbStep(st, 1 / 60, inp);
  check('② 光球还在飞 + FINAL 6s + 玩家在楼梯 → 立刻 trip（只一次）', ev1.trip === true && ev2.trip !== true && st.tripFired,
    `ev1=${!!ev1.trip} ev2=${!!ev2.trip} fired=${st.tripFired}`);
}

// ---- ③ FINAL 未满 5s 且光球没 sink → 不提前触发 ----
{
  const st = createOrbState({ x: 0, y: 2, z: 0 });
  st.state = 'fly'; st.tripFired = false; st.from = { ...st.pos }; st.to = { x: 0, y: 2, z: 0 }; st.dur = 3; st.t = 0; st.pathPts = null;
  const ev = orbStep(st, 1 / 60, {
    player: { x: 36, z: 12 + 4.5, floorY: 12.6 },
    hoverPoint: { x: 36, y: 1.6, z: 12 }, nextWaypoint: null, nextPath: null, finalPath: null,
    finalStair: null, wantFinal: true, playerInStairRegion: true, finalElapsed: 2.0, canFly: true,
  });
  check('③ FINAL 2s + 光球未 sink → 不触发', !ev.trip && !st.tripFired);
}

// ---- ④ 光球已 sink：玩家一进楼梯就触发 ----
{
  const st = createOrbState({ x: 36, y: 1.4, z: 13.75 });
  st.state = 'sunk'; st.tripFired = false; st.fade = 0;
  const ev = orbStep(st, 1 / 60, {
    player: { x: 36, z: 12 + 2.2, floorY: 12.6 },
    hoverPoint: { x: 36, y: 1.6, z: 12 }, nextWaypoint: null, nextPath: null, finalPath: null,
    finalStair: null, wantFinal: true, playerInStairRegion: true, finalElapsed: 0.5, canFly: true,
  });
  check('④ 光球 sink + 玩家进楼梯 → trip（不等 5s）', ev.trip === true && st.tripFired);
}

// ---- ⑤ 玩家不在楼梯里：FINAL 再久也不触发 ----
{
  const st = createOrbState({ x: 0, y: 2, z: 0 });
  st.state = 'fly'; st.tripFired = false; st.from = { ...st.pos }; st.to = { x: 0, y: 2, z: 0 }; st.dur = 3; st.t = 0; st.pathPts = null;
  const ev = orbStep(st, 1 / 60, {
    player: { x: 36, z: 12.0, floorY: 12.6 },
    hoverPoint: { x: 36, y: 1.6, z: 12 }, nextWaypoint: null, nextPath: null, finalPath: null,
    finalStair: null, wantFinal: true, playerInStairRegion: false, finalElapsed: 20, canFly: true,
  });
  check('⑤ 玩家在走廊里（FINAL 20s）→ 不误触发', !ev.trip && !st.tripFired);
}

console.log('\n===== orb-trip (pure node) =====');
for (const l of lines) console.log(l);
if (fails.length) { console.log(`\nRESULT: FAIL (${fails.length})`); process.exit(1); }
console.log('\nRESULT: PASS');
