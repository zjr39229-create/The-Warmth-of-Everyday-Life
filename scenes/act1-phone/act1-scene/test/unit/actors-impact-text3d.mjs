// 第一幕 · 撞击 3D 白色毛玻璃文字（impactText3d.js）纯 node 单测 —— 不开浏览器
//
// Round7-B 覆盖：
//   · 发射：目标 = 当前相机前方 3–6m 的**视野内点**（NDC |x|<0.6、|y|<0.5）；
//     anchor 合法 → 从 anchor 朝目标飞；anchor 非法/身后/太远 → 直接在目标点附近生成 + 一次发射初速。
//   · 到达：发射后必达视野（软吸引）；相机转 ±30°/±55° 后，粒子经**视野软约束（速度拉回，绝不瞬移）**
//     仍在 NDC 边界内；无 rescue/teleport 路径（静态断言）。
//   · 生命/淡出：life 1.4–1.8s；最后 0.5s alpha 单调降、模糊单调升。
//   · 风格：白色字 + 毛玻璃（3 层）+ 模糊淡出参数（不暗芯亮边）。
//   · 上限/池化/确定性；impact.js 不静态 import 本模块。
//
//   node test/unit/actors-impact-text3d.mjs
import { test, eq, near, ok, report } from './_lib.mjs';
import { readFileSync } from 'node:fs';
import {
  IMPACT_TEXT3D, pickSpawn, stepParticle, alphaAt, blurAt, makeLife, pickSlot, intensity01,
  cameraForwardOf, cameraBasis, inViewPoint, projectToNdc, applyViewConstraint, fovParams,
} from '../../src/actors/impactText3d.js';

const CAMPOS = { x: 12, y: 17.0, z: 12 };
const FOV = fovParams(58, 16 / 9);

function det(seed = 12345) {
  let s = seed >>> 0;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}
const n3 = (v) => Math.hypot(v.x, v.y, v.z);
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;

function camBasis(yaw = 0, pitch = 0) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const fwd = { x: -sy * cp, y: sp, z: -cy * cp };
  const right = { x: cy, y: 0, z: -sy };
  const up = {
    x: right.y * fwd.z - right.z * fwd.y,
    y: right.z * fwd.x - right.x * fwd.z,
    z: right.x * fwd.y - right.y * fwd.x,
  };
  return { fwd, right, up };
}
const camState = (yaw = 0, pitch = 0, pos = CAMPOS) => {
  const b = camBasis(yaw, pitch);
  return { pos, fwd: b.fwd, up: b.up, right: b.right, tanHalfFovX: FOV.tanHalfFovX, tanHalfFovY: FOV.tanHalfFovY };
};
const ndcOf = (pos, cam) => projectToNdc({
  pos, camPos: cam.pos, camForward: cam.fwd, camUp: cam.up, camRight: cam.right,
  tanHalfFovX: cam.tanHalfFovX, tanHalfFovY: cam.tanHalfFovY,
});

// ------------------------------------------------------------------ 发射
test('发射目标：当前相机前方 3–6m 的视野内点（NDC |x|≤0.6、|y|≤0.5）', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const cam = camState(0, 0, CAMPOS);
    const p = pickSpawn({ anchor: null, camPos: CAMPOS, camForward: cam.fwd, camUp: cam.up, camRight: cam.right, tanHalfFovX: cam.tanHalfFovX, tanHalfFovY: cam.tanHalfFovY, intensity: 1, rng: det(seed) });
    const ndc = ndcOf(p.target, cam);
    eq(ndc.behind, false, `seed=${seed} 目标不在身后`);
    ok(Math.abs(ndc.x) <= IMPACT_TEXT3D.SPAWN_NDC_X + 1e-6, `target ndc.x=${ndc.x.toFixed(2)} ≤0.6`);
    ok(Math.abs(ndc.y) <= IMPACT_TEXT3D.SPAWN_NDC_Y + 1e-6, `target ndc.y=${ndc.y.toFixed(2)} ≤0.5`);
    ok(p.dist >= IMPACT_TEXT3D.SPAWN_DIST_MIN - 1e-6 && p.dist <= IMPACT_TEXT3D.SPAWN_DIST_MAX + 1e-6, `target 距离 ${p.dist.toFixed(2)}m ∈ [3,6]`);
  }
});

test('有效 anchor：从 NPC 头朝视野目标飞（速度方向≈朝目标，5–9m/s×intensity）', () => {
  const cam = camState(0, 0, CAMPOS);
  const anchor = { x: CAMPOS.x + 0.5, y: CAMPOS.y + 0.2, z: CAMPOS.z - 2.2 };  // NPC 站在玩家前 2.2m
  const p = pickSpawn({ anchor, camPos: CAMPOS, camForward: cam.fwd, camUp: cam.up, camRight: cam.right, tanHalfFovX: cam.tanHalfFovX, tanHalfFovY: cam.tanHalfFovY, intensity: 1.2, rng: det(7) });
  eq(p.fallback, false);
  eq(JSON.stringify(p.pos), JSON.stringify(anchor), '从 anchor 生成');
  const dir = { x: p.target.x - p.pos.x, y: p.target.y - p.pos.y, z: p.target.z - p.pos.z };
  const dn = n3(dir);
  const vn = n3(p.velocity);
  ok(dot({ x: p.velocity.x / vn, y: p.velocity.y / vn, z: p.velocity.z / vn }, { x: dir.x / dn, y: dir.y / dn, z: dir.z / dn }) > 0.999, '初速精确朝目标');
  near(vn, p.speed, 1e-6, '速度=标量 speed');
  ok(p.speed >= IMPACT_TEXT3D.SPEED_MIN - 1e-9 && p.speed <= IMPACT_TEXT3D.SPEED_MAX + 1e-9, `speed=${p.speed.toFixed(2)} ∈[5,9]`);
  eq(intensity01(0.25), 0, '强度下限');
  eq(intensity01(2), 1, '强度上限');
});

test('anchor 非法（身后/太远/太近/缺失/NaN）→ 直接在视野内点生成 + 一次发射初速（fallback）', () => {
  const cases = [
    ['身后', { x: CAMPOS.x, y: CAMPOS.y, z: CAMPOS.z + 3 }],
    ['太远', { x: CAMPOS.x, y: CAMPOS.y, z: CAMPOS.z - 40 }],
    ['太近', { x: CAMPOS.x + 0.1, y: CAMPOS.y, z: CAMPOS.z - 0.1 }],
    ['缺失', null],
    ['NaN', { x: NaN, y: 1, z: -3 }],
  ];
  for (const [label, anchor] of cases) {
    const cam = camState(0, 0, CAMPOS);
    const p = pickSpawn({ anchor, camPos: CAMPOS, camForward: cam.fwd, camUp: cam.up, camRight: cam.right, tanHalfFovX: cam.tanHalfFovX, tanHalfFovY: cam.tanHalfFovY, intensity: 1, rng: det(3) });
    eq(p.fallback, true, `${label} → fallback`);
    const ndc = ndcOf(p.pos, cam);
    eq(ndc.behind, false, `${label} 生成点在相机前方`);
    ok(Math.abs(ndc.x) <= 0.72 && Math.abs(ndc.y) <= 0.62, `${label} 生成点立即在视野内 ndc=(${ndc.x.toFixed(2)}, ${ndc.y.toFixed(2)})`);
    ok(n3(p.velocity) > 1, `${label} 给了一次发射初速（|v|=${n3(p.velocity).toFixed(2)}）`);
  }
});

test('确定性：同 rng 序列 → 同发射参数；不同 → 不同', () => {
  const mk = (seed) => {
    const cam = camState(0.4, 0.1);
    return pickSpawn({ anchor: null, camPos: CAMPOS, camForward: cam.fwd, camUp: cam.up, camRight: cam.right, tanHalfFovX: FOV.tanHalfFovX, tanHalfFovY: FOV.tanHalfFovY, intensity: 1, rng: det(seed) });
  };
  eq(JSON.stringify(mk(42)), JSON.stringify(mk(42)), '同 seed 完全相同');
  ok(JSON.stringify(mk(42)) !== JSON.stringify(mk(43)), '不同 seed 不同');
});

// ------------------------------------------------------------------ 到达 / 视野软约束（不瞬移）
test('发射必达视野：从 2.2m 外 NPC anchor 飞 ~0.6s 后到达目标附近', () => {
  const cam = camState(0, 0, CAMPOS);
  const plan = pickSpawn({
    anchor: { x: CAMPOS.x + 0.5, y: CAMPOS.y + 0.2, z: CAMPOS.z - 2.2 },
    camPos: CAMPOS, camForward: cam.fwd, camUp: cam.up, camRight: cam.right,
    tanHalfFovX: cam.tanHalfFovX, tanHalfFovY: cam.tanHalfFovY, intensity: 1, rng: det(11),
  });
  const p = { alive: true, age: 0, life: 1.6, seed: 0.3, pos: { ...plan.pos }, vel: { ...plan.velocity }, target: { ...plan.target }, roll: 0, rollSpeed: 0.2 };
  let minDistToTarget = Infinity;
  for (let f = 0; f < 48; f++) {
    stepParticle(p, 1 / 60);
    minDistToTarget = Math.min(minDistToTarget, Math.hypot(p.pos.x - p.target.x, p.pos.y - p.target.y, p.pos.z - p.target.z));
  }
  ok(minDistToTarget < 0.9, `飞行到达目标附近（最近 ${minDistToTarget.toFixed(2)}m <0.9）`);
  const ndc = ndcOf(p.pos, cam);
  ok(!ndc.behind && Math.abs(ndc.x) < 0.8 && Math.abs(ndc.y) < 0.7, `到达后仍在视野内 ndc=(${ndc.x.toFixed(2)}, ${ndc.y.toFixed(2)})`);
  for (let f = 0; f < 200 && p.alive; f++) stepParticle(p, 1 / 60);
  eq(p.alive, false, 'life 后失活');
});

test('相机转 ±30°/±55°：软约束速度拉回，仍在视野内，且无瞬移（逐帧位移有界）', () => {
  for (const [yawDeg, pitch] of [[30, 0], [-30, 0.08], [55, 0.05], [-55, -0.06]]) {
    const cam0 = camState(0, 0);
    const plan = pickSpawn({ anchor: null, camPos: CAMPOS, camForward: cam0.fwd, camUp: cam0.up, camRight: cam0.right, tanHalfFovX: FOV.tanHalfFovX, tanHalfFovY: FOV.tanHalfFovY, intensity: 1, rng: det(17) });
    const p = { alive: true, age: 0, life: 1.6, seed: 0.4, pos: { ...plan.pos }, vel: { ...plan.velocity }, target: { ...plan.target }, roll: 0, rollSpeed: 0.2 };
    // 先飞 0.35s（到达视野附近）
    for (let f = 0; f < 21; f++) stepParticle(p, 1 / 60);
    const cam = camState(yawDeg * Math.PI / 180, pitch);
    // 转镜后首帧是否已出画：只有出画才必须触发软约束（在视野内则允许 0 次）
    const ndcAfterTurn = ndcOf(p.pos, cam);
    const wasOut = ndcAfterTurn.behind || Math.abs(ndcAfterTurn.x) > IMPACT_TEXT3D.VIEW_NDC_X || Math.abs(ndcAfterTurn.y) > IMPACT_TEXT3D.VIEW_NDC_Y;
    let maxStep = 0, pulled = 0, last = { ...p.pos };
    for (let f = 0; f < 55; f++) {
      stepParticle(p, 1 / 60);
      const vc = applyViewConstraint(p, cam, 1 / 60);
      if (vc.pulled) pulled++;
      const stepLen = Math.hypot(p.pos.x - last.x, p.pos.y - last.y, p.pos.z - last.z);
      maxStep = Math.max(maxStep, stepLen);
      last = { ...p.pos };
    }
    const ndc = ndcOf(p.pos, cam);
    if (wasOut) ok(pulled > 0, `yaw=${yawDeg} 出画后触发软约束（${pulled} 帧）`);
    ok(!ndc.behind && Math.abs(ndc.x) <= IMPACT_TEXT3D.VIEW_NDC_X + 0.10 && Math.abs(ndc.y) <= IMPACT_TEXT3D.VIEW_NDC_Y + 0.10,
      `yaw=${yawDeg} 转后仍在视野内 ndc=(${ndc.x.toFixed(2)}, ${ndc.y.toFixed(2)})`);
    // 无瞬移：逐帧位置只经速度积分（上限 VIEW_PULL_MAX_SPEED≈8m/s → 0.14m/帧，放宽到 0.2m）
    ok(maxStep <= 0.20, `yaw=${yawDeg} 无瞬移：单帧位移 ${maxStep.toFixed(3)}m ≤0.20m`);
  }
});

test('inViewPoint/投影：NDC 反算世界点可精确投回原 NDC', () => {
  const cam = camState(-0.4, 0.12);
  for (const [nx, ny, d] of [[0.3, -0.2, 4], [-0.5, 0.4, 5.5], [0, 0, 3]]) {
    const pos = inViewPoint({ camPos: CAMPOS, camForward: cam.fwd, camUp: cam.up, camRight: cam.right, dist: d, ndcX: nx, ndcY: ny, tanHalfFovX: cam.tanHalfFovX, tanHalfFovY: cam.tanHalfFovY });
    const ndc = ndcOf(pos, cam);
    near(ndc.x, nx, 0.02, `ndc.x 往返 ${nx}`);
    near(ndc.y, ny, 0.02, `ndc.y 往返 ${ny}`);
    near(ndc.depth, d, 0.02, `深度 ${d}m`);
  }
});

// ------------------------------------------------------------------ 生命 / 淡出 / 模糊
test('life 1.4–1.8s；alpha 与 blur 末段 0.5s 单调（模糊淡出）', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const L = makeLife(1, det(seed));
    ok(L >= IMPACT_TEXT3D.LIFE_MIN - 1e-9 && L <= IMPACT_TEXT3D.LIFE_MAX + 1e-9, `life=${L.toFixed(3)} ∈[1.4,1.8]`);
  }
  eq(alphaAt(0, 1.6), 1);
  eq(alphaAt(1.6 - IMPACT_TEXT3D.FADE - 0.01, 1.6), 1, '淡出前全亮');
  eq(alphaAt(1.6, 1.6), 0, '结束 alpha=0');
  ok(blurAt(1.6 - IMPACT_TEXT3D.BLUR_FADE - 0.01, 1.6) === 0, '淡出前不模糊');
  near(blurAt(1.6, 1.6), 1, 1e-9, '结束 blur=1');
  let prevA = 1.01, prevB = -0.01, monoA = true, monoB = true;
  for (let a = 0; a <= 1.61; a += 0.02) {
    const A = alphaAt(a, 1.6), B = blurAt(a, 1.6);
    if (A > prevA + 1e-9) monoA = false;
    if (B < prevB - 1e-9) monoB = false;
    prevA = A; prevB = B;
  }
  ok(monoA, 'alpha 单调不增');
  ok(monoB, 'blur 单调不减');
  ok(blurAt(1.6 - 0.25, 1.6) > 0.3, '末段模糊明显增强');
});

// ------------------------------------------------------------------ 池化 / 风格 / 静态不变量
test('池化：上限 8；优先空闲槽；满了复用最旧', () => {
  eq(IMPACT_TEXT3D.MAX_ACTIVE, 8);
  eq(pickSlot([], 8).index, -1);
  const parts = [{ active: true, age: 0.2, life: 1.6 }, { active: false }, { active: true, age: 1.0, life: 1.6 }];
  eq(pickSlot(parts, 8).index, 1, '优先空闲');
  const full = [{ active: true, age: 0.2, life: 1.6 }, { active: true, age: 1.2, life: 1.6 }, { active: true, age: 0.5, life: 1.6 }];
  const r = pickSlot(full, 3);
  eq(r.index, 1, '复用最旧'); eq(r.recycle, true);
});

test('风格（R8）：磨砂只在字形上（无矩形背板）+ 白色/冷白 + 模糊淡出', () => {
  eq(IMPACT_TEXT3D.STYLE, 'white-blur');
  ok(IMPACT_TEXT3D.TEXT_FILL.includes('255,255,255'), `白色基础色（${IMPACT_TEXT3D.TEXT_FILL}）`);
  ok(IMPACT_TEXT3D.GLASS_OPACITY > 0 && IMPACT_TEXT3D.GLASS_OPACITY < 0.5, '毛玻璃层半透明');
  eq(IMPACT_TEXT3D.BLUR_FADE, 0.5, '模糊淡出 0.5s');
  // 字形磨砂：半透明冷白字身 + 字形轮廓暗柔边 + 内部噪声 + 2–3 层同字形厚度
  const parseRgba = (str) => {
    const m = /rgba\((\d+),(\d+),(\d+),([\d.]+)\)/.exec(str || '');
    return m ? { r: +m[1], g: +m[2], b: +m[3], a: +m[4] } : null;
  };
  const fill = parseRgba(IMPACT_TEXT3D.FROST_FILL);
  ok(!!fill, `磨砂字身颜色可解析（${IMPACT_TEXT3D.FROST_FILL}）`);
  if (fill) {
    ok(fill.r >= 235 && fill.g >= 235 && fill.b >= 235, `冷白/近白字身（rgb=${fill.r},${fill.g},${fill.b}）`);
    ok(fill.a >= 0.70 && fill.a <= 1.0, `字身半透明白 alpha=${fill.a} ∈[0.70,1.0]`);
  }
  const edge = parseRgba(IMPACT_TEXT3D.FROST_EDGE);
  ok(!!edge, `字形柔影可解析（${IMPACT_TEXT3D.FROST_EDGE}）`);
  if (edge) {
    const lum = (0.2126 * edge.r + 0.7152 * edge.g + 0.0722 * edge.b) / 255;
    ok(edge.a >= 0.40, `字形暗柔边 alpha=${edge.a} ≥0.40（亮白走廊可读）`);
    ok(lum < 0.25, `字形柔影是暗色（lum=${lum.toFixed(2)} <0.25）`);
  }
  ok(IMPACT_TEXT3D.FROST_EDGE_BLUR > 0, '字形柔边 blur 存在');
  ok(IMPACT_TEXT3D.FROST_LAYERS >= 2 && IMPACT_TEXT3D.FROST_LAYERS <= 3, `同字形厚度层=${IMPACT_TEXT3D.FROST_LAYERS} ∈[2,3]`);
  ok(IMPACT_TEXT3D.FROST_NOISE > 0, '字形内部噪声/雾斑参数存在');
  ok(IMPACT_TEXT3D.FONT_SIZE >= 180, `字号略增（${IMPACT_TEXT3D.FONT_SIZE} ≥180）`);
  ok(IMPACT_TEXT3D.FADE === IMPACT_TEXT3D.BLUR_FADE, 'alpha 与模糊同步淡出');
  const src = readFileSync(new URL('../../src/actors/impactText3d.js', import.meta.url), 'utf8');
  ok(!/RESCUE_DIST|rescue|teleport/i.test(src), '无 rescue/瞬移路径');
  // ★ R8：无矩形背板/衬底（PLATE_*、board mesh、矩形几何都不存在）
  ok(!/PLATE_FILL|PLATE_CORE|PLATE_PAD|PLATE_RADIUS/.test(src), '无矩形衬底参数（PLATE_*）');
  ok(!/boardGeo|const board\b|s\.board\b|g\.add\(board\)/.test(src), '无矩形背板 Mesh 节点');
  const noNeg = src.replace(/不是暗芯亮边|不要暗芯亮边|无暗芯亮边|不是暗芯/g, '');
  ok(!/暗芯亮边/.test(noNeg), '实现风格不是暗芯亮边');
});

test('静态：impact.js 不静态 import impactText3d（保持 node 单测无 DOM/THREE 依赖）', () => {
  const src = readFileSync(new URL('../../src/actors/impact.js', import.meta.url), 'utf8');
  ok(!/from\s+['"][^'"]*impactText3d/.test(src), 'impact.js 无静态 import');
  ok(/text3d\s*=\s*null/.test(src), '可选 text3d 注入');
});

report();
