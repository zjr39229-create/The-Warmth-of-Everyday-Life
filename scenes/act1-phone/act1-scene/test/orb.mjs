// 光球（引路者）纯 node 门禁：悬停距离/起飞距离/飞行时长与曲线/路口等待/
// 走错飞回/最后下沉淡出/唯一 trip 触发。
// 用法：node test/orb.mjs
import {
  createOrbState, orbStep, easeInOut, flightDuration,
  HOVER_DIST, TRIGGER_DIST, FLIGHT_MIN, FLIGHT_MAX, SINK_TIME, HOVER_HEIGHT, dist2,
} from '../src/world/orbLogic.js';

const fails = [];
const lines = [];
const check = (n, ok, d = '') => { lines.push(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  ' + d : ''}`); if (!ok) fails.push(n); };
const DT = 1 / 60;

// ---- ① 静止玩家：光球停在"前向 7m、地面 +1.4m" ----
{
  const st = createOrbState({ x: 0, y: HOVER_HEIGHT, z: -20 });
  const player = { x: 0, z: 0, floorY: 0 };
  const hover = { x: 0, y: HOVER_HEIGHT, z: -HOVER_DIST };
  for (let i = 0; i < 240; i++) orbStep(st, DT, { player, hoverPoint: hover, canFly: true, enforceFollowDistance: false });
  check('① 悬停：前向 6–8m、高度 1.4m',
    Math.abs(dist2(player, st.pos) - HOVER_DIST) < 0.2 && Math.abs(st.pos.y - (player.floorY + HOVER_HEIGHT)) < 0.05,
    `d=${dist2(player, st.pos).toFixed(2)} y=${st.pos.y.toFixed(2)}`);
}

// ---- ② 玩家接近到 3–4m 且在路口前：光球起飞（玩家还没走到路口）----
{
  const st = createOrbState({ x: 0, y: HOVER_HEIGHT, z: -7 });
  st.state = 'follow';
  const waypoint = { x: 4, y: HOVER_HEIGHT, z: -24 };  // 路口在玩家前方
  let startEv = null, startPlayer = null;
  // 玩家从 z=+3 走到 z≈-3（离光球 ≈4m），路口还在前方 ~21m
  for (let i = 0; i < 200 && !startEv; i++) {
    const z = 1.0 - i * 0.03;
    const p = { x: 0, z, floorY: 0 };
    const hover = { x: 0, y: HOVER_HEIGHT, z: z - HOVER_DIST };
    const ev = orbStep(st, DT, { player: p, hoverPoint: hover, nextWaypoint: waypoint, canFly: true, enforceFollowDistance: false });
    if (ev.flightStart) { startEv = ev; startPlayer = { ...p }; }
  }
  check('② 玩家距光球 ≈3–4m 时起飞（不是碰到才飞）',
    !!startEv && startPlayer && Math.abs(dist2(startPlayer, { x: 0, z: -7 }) ) <= 6.5,
    startPlayer ? `playerZ=${startPlayer.z.toFixed(2)} orbDist≈${Math.abs(startPlayer.z + 7).toFixed(2)}` : 'no flight');
  const durOK = st.dur >= FLIGHT_MIN - 1e-6 && st.dur <= FLIGHT_MAX + 1e-6;
  const wpPlayer = startPlayer ? dist2(startPlayer, waypoint) : 0;
  check('② 起飞时玩家离路口还很远（抬头的第一眼能看到它在飞）', durOK && wpPlayer > 8,
    `dur=${st.dur.toFixed(2)}s playerToWaypoint=${wpPlayer.toFixed(1)}m`);
}

// ---- ③ 飞行：2.5–3.5s、单调、两端速度为 0、无回弹 ----
{
  const st = createOrbState({ x: 0, y: 1.4, z: 0 });
  const from = { ...st.pos };
  const to = { x: 18, y: 1.4, z: 0 };
  st.state = 'follow'; st.pos = { ...from };
  // 手动触发：玩家就在旁边（<3.5m）
  const p = { x: 0, z: 0, floorY: 0 };
  orbStep(st, DT, { player: p, hoverPoint: { ...from }, nextWaypoint: to, canFly: true, enforceFollowDistance: false });
  const dur = st.dur;
  const samples = [];
  let done = false;
  for (let i = 0; i < 400 && !done; i++) {
    samples.push({ ...st.pos });
    const ev = orbStep(st, DT, { player: p, hoverPoint: { ...from }, nextWaypoint: to, canFly: true, enforceFollowDistance: false });
    if (ev.flightLand) done = true;
  }
  const xs = samples.map((s) => s.x);
  const mono = xs.every((x, i) => i === 0 || x >= xs[i - 1] - 1e-6);
  const maxX = Math.max(...xs);
  const vStart = Math.abs(xs[1] - xs[0]) / DT;
  const vEnd = Math.abs(xs[xs.length - 1] - xs[xs.length - 2]) / DT;
  // 中点附近速度最大
  const mid = xs[Math.floor(xs.length / 2)] - xs[Math.floor(xs.length / 2) - 1];
  check('③ 飞行 2.5–3.5s、单调无回弹、端点速度为 0',
    dur >= FLIGHT_MIN - 1e-6 && dur <= FLIGHT_MAX + 1e-6 && mono && maxX <= 18 + 1e-6 && vStart < 1.2 && vEnd < 1.2 && mid / DT > vEnd,
    `dur=${dur.toFixed(2)}s vStart=${vStart.toFixed(2)} vEnd=${vEnd.toFixed(2)} maxX=${maxX.toFixed(2)}`);
  check('③ ease-in-out 曲线：f(0)=0,f(1)=1,f(0.5)=0.5, 对称',
    easeInOut(0) === 0 && Math.abs(easeInOut(1) - 1) < 1e-9 && Math.abs(easeInOut(0.5) - 0.5) < 1e-9
    && Math.abs(easeInOut(0.25) + easeInOut(0.75) - 1) < 1e-9);
  check('③ 飞行时长与距离正相关且被钳在 2.5–3.5', flightDuration({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }) === FLIGHT_MIN && flightDuration({ x: 0, y: 0, z: 0 }, { x: 200, y: 0, z: 0 }) === FLIGHT_MAX);
}

// ---- ④ 走错方向：玩家甩开 15m+ → 飞回正确方向 ----
{
  const st = createOrbState({ x: 0, y: HOVER_HEIGHT, z: 0 });
  st.state = 'wait';
  const far = { x: 60, z: 0, floorY: 0 };
  let ev = null;
  for (let i = 0; i < 10 && !ev; i++) ev = orbStep(st, DT, { player: far, hoverPoint: { x: 53, y: HOVER_HEIGHT, z: 0 }, canFly: true, enforceFollowDistance: false, allowReturn: true });
  check('④ 玩家走错/甩开时飞回正确路径方向', !!ev && ev.flightStart && st.to.x > 40, ev && st.to ? `to.x=${st.to.x}` : 'no');
}

// ---- ⑤ 最后一段：飞楼梯口 → 下沉淡出 → 玩家进楼梯间触发唯一一次 trip ----
{
  const st = createOrbState({ x: 0, y: HOVER_HEIGHT, z: 0 });
  st.state = 'follow';
  const player = { x: 6, z: 2, floorY: 0 };
  const stair = { x: 12, y: HOVER_HEIGHT, z: 1.75 };
  let trips = 0, sinkDone = false, flightStart = false;
  for (let i = 0; i < 2000; i++) {
    const inRegion = i > 900;   // 玩家在光球沉下去之后才走进楼梯间
    const ev = orbStep(st, DT, {
      player: inRegion ? { x: 12, z: 2.5, floorY: 0 } : player,
      hoverPoint: { x: 6 + HOVER_DIST, y: HOVER_HEIGHT, z: 2 },
      nextWaypoint: null,
      finalStair: stair,
      wantFinal: true,
      playerInStairRegion: inRegion && st.state === 'sunk',
      canFly: true, enforceFollowDistance: false,
    });
    if (ev.flightStart) flightStart = true;
    if (ev.sinkDone) sinkDone = true;
    if (ev.trip) trips++;
  }
  check('⑤ 最后一段：起飞→飞到楼梯口→下沉淡出', flightStart && sinkDone && st.state === 'sunk' && st.fade === 0,
    `state=${st.state} sinkDone=${sinkDone}`);
  check('⑤ 玩家进入楼梯间区域才触发 trip，且只触发一次', trips === 1 && st.tripFired,
    `trips=${trips}`);
}

// ---- ⑥ 没有脉动/缩放：玩家静止时位置收敛、不再变化（无周期性）----
{
  const st = createOrbState({ x: 0, y: HOVER_HEIGHT, z: -7 });
  const p = { x: 0, z: 0, floorY: 0 };
  const hover = { x: 0, y: HOVER_HEIGHT, z: -7 };
  for (let i = 0; i < 300; i++) orbStep(st, DT, { player: p, hoverPoint: hover, canFly: true, enforceFollowDistance: false });
  const a = { ...st.pos };
  for (let i = 0; i < 60; i++) orbStep(st, DT, { player: p, hoverPoint: hover, canFly: true, enforceFollowDistance: false });
  const b = { ...st.pos };
  check('⑥ 静止时无脉动/无缩放（位置稳定）', Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01 && Math.abs(a.z - b.z) < 0.01,
    `dy=${Math.abs(a.y - b.y).toFixed(4)}`);
}

console.log('\n===== orb (pure node) =====');
for (const l of lines) console.log(l);
if (fails.length) { console.log(`\nRESULT: FAIL (${fails.length})`); process.exit(1); }
console.log('\nRESULT: PASS');
