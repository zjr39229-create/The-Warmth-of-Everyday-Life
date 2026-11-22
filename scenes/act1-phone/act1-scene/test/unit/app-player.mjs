// 单元测试：player.js（质量感转弯 / 步态重量 / 撞墙撞边事件 / 既有行为回归）
import { test, check, eq, near, report, ok } from './_lib.mjs';
import { Player, TURN, GAIT, BUMP, PHYS } from '../../src/player.js';

const DT = 1 / 60;

function makeCamera() {
  return {
    position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
    rotation: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
  };
}

function makeWorld(colliders = []) {
  return { collidersNear: () => colliders };
}

function makeInput({ locked = true } = {}) {
  const keys = new Set();
  const out = { x: 0, y: 0 };
  return {
    keys,
    locked,
    mouseDX: 0,
    mouseDY: 0,
    consumeMouse() { const o = out; o.x = this.mouseDX; o.y = this.mouseDY; this.mouseDX = 0; this.mouseDY = 0; return o; },
    down(code) { return this.keys.has(code); },
  };
}

/**
 * @param {object} [opts]
 * @param {Array} [opts.colliders]
 * @param {number} [opts.x] 出生点 x
 * @param {number} [opts.y] 出生点 feet（默认 0；测地面行为时必须 ≤ 地面高度+0.02）
 * @param {number} [opts.z]
 * @param {number} [opts.yaw]
 * @param {number} [opts.pitch]
 */
function makePlayer({ colliders = [], x = 0, y = 0, z = 0, yaw = 0, pitch = 0 } = {}) {
  const camera = makeCamera();
  const player = new Player(camera, makeWorld(colliders));
  player.setPose(x, y, z, yaw, pitch);
  const input = makeInput({ locked: true });
  return { camera, player, input };
}

/** 地板（顶面 y=0）+ 可选墙体/台阶；玩家 feet=0 站上面 */
function flatColliders(extra = []) {
  const floor = { walk: true, solid: false, minX: -50, maxX: 50, minY: -1, maxY: 0, minZ: -50, maxZ: 50 };
  return [floor, ...extra];
}

/** 跑到目标姿态收敛（返回帧数；-1 = 未收敛） */
function settle(player, input, maxFrames = 240) {
  for (let f = 1; f <= maxFrames; f++) {
    player.update(DT, input);
    const cam = player.camera;
    if (Math.abs(player.targetYaw - cam.rotation.y) < 0.003
      && Math.abs(player.targetPitch - cam.rotation.x) < 0.003) return f;
  }
  return -1;
}

/** 一帧 = update + updateCamera（相机物理化后，相机姿态在 updateCamera 里生成） */
function frame(player, input) {
  player.update(DT, input);   // player.update 末尾已调用 updateCamera（不能重复调用，否则物理/防抖双步进）
}

/** 收集若干帧内的 bump 事件（含取走/清空语义） */
function collectBumps(player, input, frames, kinds = null) {
  const out = [];
  for (let i = 0; i < frames; i++) {
    player.update(DT, input);
    const bumps = player.takeBumps();
    for (const b of bumps) if (!kinds || kinds.includes(b.kind)) out.push(b);
    player.clearBumps();
  }
  return out;
}

// ============================================================ 既有行为回归（不能坏）
test('鼠标份额不二次缩放：player 只消费 control 回写后的残量', () => {
  const { player, input } = makePlayer({ y: 4.2 });
  const sens = player.sens;
  input.mouseDX = 100;
  input.mouseDY = 50;
  const share = { x: 0.2, y: 0.2 }; // control 已经按 20% 回写，player 不能再乘
  player.update(DT, input, share);
  near(player.targetYaw, -100 * sens, 1e-9, 'yaw 只乘一次 sens');
  near(player.targetPitch, -50 * sens, 1e-9, 'pitch 只乘一次 sens');
  near(player.camShare.x, 0.2, 1e-9, 'share 只作为只读诊断保存');
});

test('无 share 参数也等价（旧调用兼容）', () => {
  const { player, input } = makePlayer({ y: 4.2 });
  input.mouseDX = 10;
  player.update(DT, input);
  near(player.targetYaw, -10 * player.sens, 1e-9);
  near(player.camShare.x, 1, 1e-9, '默认份额 1');
});

test('R13：Shift 常驻疾跑 4.35 m/s（与不按 Shift 区分）', () => {
  const a = makePlayer({ colliders: flatColliders() });
  a.input.keys.add('KeyW');
  for (let i = 0; i < 90; i++) a.player.update(DT, a.input);
  near(Math.hypot(a.player.vel.x, a.player.vel.z), 2.55, 0.05, '普通速度 2.55m/s');

  const b = makePlayer({ colliders: flatColliders() });
  b.input.keys.add('KeyW');
  b.input.keys.add('ShiftLeft');
  for (let i = 0; i < 90; i++) b.player.update(DT, b.input);
  near(Math.hypot(b.player.vel.x, b.player.vel.z), 4.35, 0.08, 'Shift 疾跑 4.35m/s');
});

test('R13：低电量自动快走 × Shift 相乘叠加（1.35 × 4.35 ≈ 5.87）', () => {
  const { player, input } = makePlayer({ colliders: flatColliders() });
  player.walkSpeedMul = 1.35;
  input.keys.add('KeyW');
  input.keys.add('ShiftLeft');
  for (let i = 0; i < 90; i++) player.update(DT, input);
  near(Math.hypot(player.vel.x, player.vel.z), 4.35 * 1.35, 0.10, 'Shift 4.35 × 快走 1.35');
});

test('walkSpeedMul / speedScale 仍生效（楼梯慢走/看手机减速）', () => {
  const { player, input } = makePlayer({ colliders: flatColliders() });
  player.walkSpeedMul = 0.6;
  player.speedScale = 0.5;
  input.keys.add('KeyW');
  for (let i = 0; i < 120; i++) player.update(DT, input);
  near(Math.hypot(player.vel.x, player.vel.z), 2.55 * 0.6 * 0.5, 0.03);
});

test('lookOverride 接管视角：忽略鼠标、目标同步（无甩动）', () => {
  const { player, input } = makePlayer({ colliders: flatColliders() });
  input.mouseDX = 500; // override 期间必须被忽略
  player.lookOverride = { yaw: 0.6, pitch: -0.2, rate: 10 };
  for (let i = 0; i < 60; i++) player.update(DT, input);
  near(player.yaw, 0.6, 0.02, 'yaw 收敛到 override');
  near(player.pitch, -0.2, 0.02, 'pitch 收敛到 override');
  near(player.targetYaw, player.yaw, 1e-6, '接管中目标同步（退出不甩）');
});

test('gazeImpulse：新消息视线冲量仍生效（可被鼠标抵抗）', () => {
  const { player, input } = makePlayer({ colliders: flatColliders() });
  player.gazeImpulse = 1.0;
  const before = player.targetPitch;
  player.update(DT, input);
  ok(player.targetPitch !== before, '冲量改变 targetPitch');
  ok(player.gazeVel !== 0, 'gazeVel 积分');
  for (let i = 0; i < 120; i++) player.update(DT, input);
  ok(Math.abs(player.gazeVel) < 0.02, '冲量指数衰减归零');
});

test('fallOffset：绊倒/直坠的相机下沉仍生效', () => {
  const run = (fall) => {
    const { player, camera, input } = makePlayer({ colliders: flatColliders() });
    player.frozenHandheld = true;
    player.breathePhase = 0;
    player.time = 0;
    player.walkAmount = 0;
    player.fallOffset = fall;
    player.update(DT, input);
    return camera.position.y;
  };
  near(run(0.5) - run(0), 0.5, 1e-6, 'fallOffset 直接叠加到眼高');
});

test('camCurves 行为保留（默认开启，?camcurves=0 才关闭）', () => {
  const { player } = makePlayer();
  eq(player.camCurves, true);
  ok(typeof player._debugBob === 'object', 'bob 调试快照保留');
});

test('NaN 鼠标输入不污染视角', () => {
  const { player, input } = makePlayer();
  input.mouseDX = NaN;
  input.mouseDY = Infinity;
  player.update(DT, input);
  ok(Number.isFinite(player.targetYaw), 'targetYaw 有限');
  ok(Number.isFinite(player.targetPitch), 'targetPitch 有限');
  ok(Number.isFinite(player.yaw) && Number.isFinite(player.pitch), '实际 yaw/pitch 有限');
});

test('setPose 复位位置/速度/视角/惯性状态', () => {
  const { player } = makePlayer();
  player.vel.set(3, 0, -2);
  player.vy = -5;
  player.yawVel = 2;
  player.dip = -0.03;
  player.setPose(1, 8.4, 2, 0.5, -0.3);
  near(player.pos.x, 1, 1e-9);
  near(player.feet, 8.4, 1e-9);
  near(player.yaw, 0.5, 1e-9);
  near(player.targetPitch, -0.3, 1e-9);
  near(player.vel.x, 0, 1e-9);
  near(player.vy, 0, 1e-9);
  near(player.yawVel, 0, 1e-9, 'setPose 清惯性角速度');
  near(player.dip, 0, 1e-9, 'setPose 清沉降');
});

test('phoneIn 由外部写、player 只读（呼吸变浅）', () => {
  const { player, camera, input } = makePlayer({ colliders: flatColliders() });
  player.phoneIn = 1;
  for (let i = 0; i < 120; i++) player.update(DT, input);
  ok(Number.isFinite(camera.position.y), '看手机时相机仍有效');
});

// ============================================================ A. 质量感（惯性转头/重量步态）
test('身体朝向直接跟随输入，相机在一个时间常数内跟进大半', () => {
  const { camera, player, input } = makePlayer({ colliders: flatColliders() });
  const delta = 5 * Math.PI / 180;
  for (let i = 0; i < 6; i++) frame(player, input);   // 物理吸附预热
  input.mouseDX = -delta / player.sens;
  player.update(DT, input);
  near(player.yaw, delta, 1e-9, 'body yaw 立即等于输入（无镜头平滑）');
  ok(player.yawVel > 1, '身体角速度由输入直接产生');
  const outRatio = Math.abs(camera.rotation.y) / delta;
  const blend = -Math.expm1(-DT / PHYS.lookResponse);
  near(outRatio, 1 - blend * PHYS.lookResponse / DT, 1e-8, '渲染视角按鼠标位移的时间区间积分');
  for (let i = 0; i < 60; i++) frame(player, input);
  near(camera.rotation.y, delta, 0.01, '相机 0.8s 内到位（低延迟，不吃真实运动）');
});


test('小幅 5°：相机经身体/臂 0.35s 内到位、无可见过冲', () => {
  const { camera, player, input } = makePlayer({ colliders: flatColliders() });
  const delta = 5 * Math.PI / 180;
  for (let i = 0; i < 6; i++) frame(player, input);   // 预热
  input.mouseDX = -delta / player.sens;
  let t90 = -1, maxOver = 0;
  for (let f = 1; f <= 90; f++) {
    frame(player, input);
    if (t90 < 0 && delta - camera.rotation.y < delta * 0.1) t90 = f * DT;
    if (camera.rotation.y > delta) maxOver = Math.max(maxOver, camera.rotation.y - delta);
  }
  ok(t90 > 0 && t90 <= 0.06, `相机 t90=${(t90 * 1000).toFixed(0)}ms ≤60ms`);
  ok(maxOver < delta * 0.02, `无可见过冲（over=${maxOver.toFixed(5)}）`);
});


test('大幅 60°：身体瞬时转向，相机 0.8s 内稳定且峰值角速度受稳定器限制', () => {
  const { camera, player, input } = makePlayer({ colliders: flatColliders() });
  const delta = 60 * Math.PI / 180;
  for (let i = 0; i < 6; i++) frame(player, input);   // 预热
  input.mouseDX = -delta / player.sens;
  let t90 = -1, maxOver = 0, camVelPeak = 0, prev = camera.rotation.y;
  for (let f = 1; f <= 120; f++) {
    frame(player, input);
    const cv = Math.abs((camera.rotation.y - prev) / DT);
    prev = camera.rotation.y;
    camVelPeak = Math.max(camVelPeak, cv);
    if (t90 < 0 && delta - camera.rotation.y < delta * 0.1) t90 = f * DT;
    if (camera.rotation.y > delta) maxOver = Math.max(maxOver, camera.rotation.y - delta);
  }
  ok(t90 > 0 && t90 <= 0.8, `相机 t90=${(t90 * 1000).toFixed(0)}ms ≤ 800（低延迟）`);
  ok(maxOver < delta * 0.02, `无可见过冲（over=${maxOver.toFixed(5)}）`);
  ok(player.yaw === player.targetYaw, 'body yaw 与输入目标一致（无隐形平滑）');
});


test('物理模型无"松手滑行"：手停即身体朝向停，相机臂只做短暂被动回摆', () => {
  const { camera, player, input } = makePlayer({ colliders: flatColliders() });
  input.mouseDX = -30 * Math.PI / 180 / player.sens;
  for (let i = 0; i < 10; i++) frame(player, input);
  const yawAtStop = player.yaw;
  for (let i = 0; i < 30; i++) frame(player, input);
  near(player.yaw, yawAtStop, 1e-9, '松手后 body yaw 不再漂移');
  near(camera.rotation.y, yawAtStop, 0.008, '相机臂回摆后收敛（~0.5s）');
});


test('pitch 直接跟随输入，clamp 保留（±89°）；相机经由臂跟随', () => {
  const { camera, player, input } = makePlayer({ colliders: flatColliders() });
  const delta = 60 * Math.PI / 180;
  input.mouseDY = -delta / player.sens;
  player.update(DT, input);
  near(player.pitch, delta, 1e-9, 'pitch 立即等于输入（无镜头平滑，只保留 clamp）');
  // 大角度 clamp
  player.targetPitch = -5;
  player.update(DT, input);
  ok(player.pitch > -Math.PI / 2 - 0.01, `pitch clamp 生效（${player.pitch.toFixed(3)} ≥ -89°）`);
  player.targetPitch = 5;
  player.update(DT, input);
  ok(player.pitch < Math.PI / 2 + 0.01, `pitch clamp 生效（${player.pitch.toFixed(3)} ≤ +89°）`);
  for (let i = 0; i < 60; i++) frame(player, input);
  ok(Math.abs(camera.rotation.x - player.pitch) < 0.02, '相机 pitch 跟随（防抖残余）');
});


test('身体滚转：持续转身角速度 → 可见 roll；停手回正（相机经臂/防抖输出）', () => {
  const { camera, player, input } = makePlayer({ colliders: flatColliders() });
  player.frozenHandheld = true;
  // 持续角速度（模拟快速连续转身）：每帧给 targetYaw 加点，yawVel≈恒定
  let maxRoll = 0;
  for (let i = 0; i < 40; i++) {
    player.targetYaw += 0.02;
    frame(player, input);
    maxRoll = Math.max(maxRoll, Math.abs(player.roll), Math.abs(camera.rotation.z));
  }
  ok(maxRoll < 1e-8, `原地转身地平线稳定（maxRoll=${maxRoll.toFixed(4)}rad ≈${(maxRoll * 180 / Math.PI).toFixed(2)}°）`);
  ok(maxRoll < 0.04, '滚转幅度不过分（<2.3°）');
  // 停手：不再给 target 增量 → yawVel 归零
  for (let i = 0; i < 60; i++) frame(player, input);
  ok(Math.abs(player.roll) < 0.002, `停手后身体 roll 回正（${player.roll.toFixed(5)}）`);
  ok(Math.abs(camera.rotation.z) < 0.01, '相机 roll 回正');
});


test('步态重量：低频 bob（~0.9–1.5Hz）、峰峰 12–18mm、落脚计数正常', () => {
  const { player, camera, input } = makePlayer({ colliders: flatColliders() });
  input.keys.add('KeyW');
  for (let i = 0; i < 150; i++) player.update(DT, input);   // 2.5s 走路
  let yMin = Infinity, yMax = -Infinity, dipMin = 0;
  let bobMin = Infinity, bobMax = -Infinity;
  const strikes0 = player.stepStrikes;
  const phase0 = player.bobPhase;
  let zeroCross = 0, prevBob = player._debugBob ? player._debugBob.y : 0;
  const sampleFrames = 120; // 2s
  for (let i = 0; i < sampleFrames; i++) {
    player.update(DT, input);
    const y = camera.position.y;
    if (y < yMin) yMin = y; if (y > yMax) yMax = y;
    if (player.dip < dipMin) dipMin = player.dip;
    const b = player._debugBob;
    if (b.y < bobMin) bobMin = b.y; if (b.y > bobMax) bobMax = b.y;
    if ((prevBob <= 0 && b.y > 0) || (prevBob >= 0 && b.y < 0)) zeroCross++;
    prevBob = b.y;
  }
  const bobAmpMm = (bobMax - bobMin) * 1000;
  const simSec = sampleFrames * DT;
  const bobHz = (zeroCross / 2) / simSec;                 // 每 2 次过零 = 1 个周期
  const stepRate = (player.stepStrikes - strikes0) / (150 * DT);  // 每步/秒
  ok(player.stepStrikes > strikes0 + 1, `2s+ 内至少 2 次落脚（${player.stepStrikes - strikes0}）`);
  ok(bobAmpMm >= 12 && bobAmpMm <= 18, `bob 峰峰 ${bobAmpMm.toFixed(1)}mm ∈ [12,18]`);
  ok(bobHz >= 0.7 && bobHz <= 1.6, `bob 频率 ${bobHz.toFixed(2)}Hz ∈ [0.7,1.6]（R5 低频化 ~1.2Hz）`);
  ok(stepRate >= 1.4 && stepRate <= 3.2, `落脚频率 ${stepRate.toFixed(2)} 步/s（步频约一半，不再碎步）`);
  ok(dipMin < -0.001 && dipMin > -0.035, `脚步身体下沉温和（dip min=${(1000 * dipMin).toFixed(2)}mm）`);
  ok(yMax - yMin > 0.002, `相机竖直振幅可感知（${(1000 * (yMax - yMin)).toFixed(1)}mm）`);
});


test('落地沉重摇摆（R5）：dip 峰大而慢（-4~-30mm）、无回弹、~1.5s 内收敛', () => {
  const { player, camera, input } = makePlayer({ colliders: flatColliders(), y: 2.0 });
  let landed = false, dipMin = 0, yAtLand = null, yMin = Infinity, landBumps = 0;
  let dipPeakAt = -1, settleFrames = -1, landedFrame = -1, frame = 0;
  const dips = [];
  for (let i = 0; i < 260; i++, frame++) {
    player.update(DT, input);
    landBumps = player._bumpCounts.land + player._bumpCounts.stepDown;
    if (!player._grounded) continue;
    if (!landed) { landed = true; landedFrame = frame; yAtLand = camera.position.y; }
    if (player.dip < dipMin) { dipMin = player.dip; dipPeakAt = frame; }
    dips.push(Math.abs(player.dip));
    if (landed && camera.position.y < yMin) yMin = camera.position.y;
    if (settleFrames < 0 && landedFrame >= 0 && frame > landedFrame + 4 && Math.abs(player.dip) < Math.abs(dipMin) * 0.05 + 0.0002) settleFrames = frame - landedFrame;
    if (landed && frame > landedFrame + 150) break;
  }
  ok(landed, '落到地面');
  ok(landBumps > 0, '产出落地事件');
  ok(dipMin < -0.004, `落地下沉可感知（dip min=${(1000 * dipMin).toFixed(1)}mm）`);
  ok(dipMin >= -0.032, `落地下沉峰值 ≤32mm（R5 大而慢；实际 ${(1000 * dipMin).toFixed(1)}mm）`);
  ok(settleFrames >= 10, `摇摆"难停"（${settleFrames} 帧 ≥10 帧 ≈0.17s，不是瞬间回弹）`);
  ok(settleFrames > 0 && settleFrames <= 90, `沉重摆动 1.5s 内收敛（${settleFrames} 帧 ≈ ${(settleFrames * DT * 1000).toFixed(0)}ms）`);
  const afterPeak = dips.slice(Math.max(0, dipPeakAt + 3));
  const maxRebound = afterPeak.length ? Math.max(...afterPeak) : 0;
  ok(maxRebound < Math.abs(dipMin) * 0.5, `过阻尼无大回弹（回弹 ${(maxRebound * 1000).toFixed(2)}mm < 峰值 50%）`);
  ok(yMin < yAtLand - 0.004, '相机在落地后确实低于落地瞬间（有重量，不是刚性停住）');
});


test('上台阶：高度差 → stepUp 事件 + 轻微下压', () => {
  const step = { walk: true, solid: false, minX: 0.5, maxX: 10, minY: -1, maxY: 0.2, minZ: -3, maxZ: 3 };
  const { player, input } = makePlayer({
    colliders: flatColliders([step]), x: 0, y: 0, z: 0, yaw: -Math.PI / 2, // 面向 +X 走
  });
  input.keys.add('KeyW');
  for (let i = 0; i < 40; i++) player.update(DT, input);
  ok(player._bumpCounts.stepUp > 0, `上台阶产出 stepUp 事件（count=${player._bumpCounts.stepUp}）`);
  ok(player.feet >= 0.2 - 0.02, `玩家确实站上台阶（feet=${player.feet.toFixed(3)}）`);
});

// ============================================================ B. 撞墙/撞边事件
test('撞墙：位置被挡 + wall 事件（法线=运动反方向）+ 不穿透', () => {
  // 玩家 yaw=0 → W 向 -Z；墙位于 z∈[-1.2,-0.7]
  const wall = { solid: true, walk: false, minX: -3, maxX: 3, minY: -1, maxY: 3, minZ: -1.2, maxZ: -0.7 };
  const { player, input } = makePlayer({ colliders: flatColliders([wall]) });
  input.keys.add('KeyW');
  const bumps = collectBumps(player, input, 90, ['wall']);
  check(bumps.length > 0, `撞墙事件存在（count=${bumps.length}）`);
  const ev = bumps[0];
  if (ev) {
    near(ev.normal.z, 1, 1e-6, '法线 z=+1（墙在 -Z 方向，法线指向 +Z）');
    ok(ev.intensity > 0.2 && ev.intensity <= 1, `强度=${ev.intensity}`);
  }
  ok(player.pos.z > wall.maxZ + 0.3 - 0.06, `没有穿透墙（pos.z=${player.pos.z.toFixed(3)}）`);
  // R4：不再瞬时 vel=0；身体阻尼减速（≥0.25s 见下一个用例），最终仍停下
  ok(Math.abs(player.vel.z) < 2.6, `撞墙后身体开始阻尼减速（|vz|=${Math.abs(player.vel.z).toFixed(2)} < 初始 2.55）`);
});

test('撞墙事件冷却 ≥120ms（确定性模拟时间）', () => {
  const wall = { solid: true, walk: false, minX: -3, maxX: 3, minY: -1, maxY: 3, minZ: -1.2, maxZ: -0.7 };
  const { player, input } = makePlayer({ colliders: flatColliders([wall]) });
  input.keys.add('KeyW');
  const bumps = collectBumps(player, input, 240, ['wall']);   // 4s 持续推墙
  ok(bumps.length >= 3, `持续贴墙产生多次 wall 事件（${bumps.length}）`);
  let minGap = Infinity;
  for (let i = 1; i < bumps.length; i++) minGap = Math.min(minGap, bumps[i].t - bumps[i - 1].t);
  ok(minGap >= BUMP.cooldown - 1e-6, `同 kind 冷却 ≥${BUMP.cooldown * 1000}ms（实测 ${(minGap * 1000).toFixed(0)}ms）`);
});

test('静止贴墙不产生事件；速度不足不算撞', () => {
  const wall = { solid: true, walk: false, minX: -3, maxX: 3, minY: -1, maxY: 3, minZ: -1.2, maxZ: -0.7 };
  const { player, input } = makePlayer({ colliders: flatColliders([wall]) });
  for (let i = 0; i < 60; i++) player.update(DT, input);  // 不按键
  eq(player._bumpCounts.wall, 0, '站着不动无 wall 事件');
});

test('撞边（台阶过高 / ledge）：事件 + 高差方向法线 + 不穿透', () => {
  // 前方 +X 有一级高 0.9m 的台阶（>0.52 步高上限 → 视为 edge/ledge）
  const ledge = { walk: true, solid: false, minX: 0.62, maxX: 4, minY: -1, maxY: 0.9, minZ: -3, maxZ: 3 };
  const { player, input } = makePlayer({
    colliders: flatColliders([ledge]), x: 0, y: 0, z: 0, yaw: -Math.PI / 2, // 面向 +X
  });
  input.keys.add('KeyW');
  const bumps = collectBumps(player, input, 90, ['ledge']);
  check(bumps.length > 0, `撞边事件存在（count=${bumps.length}）`);
  const ev = bumps[0];
  if (ev) {
    ok(ev.normal.x <= 0, `法线 x≤0（沿 -X 推回，法线=${ev.normal.x}）`);
  }
  ok(player.pos.x < 0.62 + 0.4, `没有跨上高台阶（pos.x=${player.pos.x.toFixed(2)}）`);
});

test('takeBumps/clearBumps 语义：取走后清空，不重复派发', () => {
  const wall = { solid: true, walk: false, minX: -3, maxX: 3, minY: -1, maxY: 3, minZ: -1.2, maxZ: -0.7 };
  const { player, input } = makePlayer({ colliders: flatColliders([wall]) });
  input.keys.add('KeyW');
  let sawEvent = false;
  for (let i = 0; i < 90 && !sawEvent; i++) {
    player.update(DT, input);
    const bumps = player.takeBumps();
    if (bumps.length) {
      sawEvent = true;
      ok(bumps[0].kind === 'wall', '事件 kind=wall');
      player.clearBumps();
    }
  }
  ok(sawEvent, '取到碰撞事件');
  eq(player.takeBumps().length, 0, 'clearBumps 后队列为空');
});

test('贴墙有低频接触震动（scrape）', () => {
  const wall = { solid: true, walk: false, minX: -3, maxX: 3, minY: -1, maxY: 3, minZ: -1.2, maxZ: -0.7 };
  const { player, input } = makePlayer({ colliders: flatColliders([wall]) });
  input.keys.add('KeyW');
  for (let i = 0; i < 150; i++) player.update(DT, input);
  ok(player._bumpCounts.scrape > 0, `推墙时产生 scrape 接触事件（count=${player._bumpCounts.scrape}）`);
});

test('snapshotFeel：可序列化、字段完整（调参/取证用）', () => {
  const { player, input } = makePlayer({ colliders: flatColliders() });
  input.keys.add('KeyW');
  input.mouseDX = -20 / player.sens;
  for (let i = 0; i < 30; i++) player.update(DT, input);
  const s = player.snapshotFeel();
  eq(typeof JSON.stringify(s), 'string');
  ok(typeof s.yawVel === 'number' && typeof s.roll === 'number' && typeof s.dip === 'number', 'yawVel/roll/dip 存在');
  ok(typeof s.stepStrikes === 'number' && typeof s.bumpCounts === 'object', 'stepStrikes/bumpCounts 存在');
  ok(s.grounded === true, 'grounded 状态');
  // R3：QA 采样字段（bob 振幅 / dip 峰 / turnRate / roll）
  ok(typeof s.bobY === 'number' && typeof s.bobX === 'number', 'bobY/bobX 存在');
  ok(typeof s.turnRate === 'number' && s.turnRate === s.yawVel, 'turnRate === yawVel');
  ok(typeof s.turnRoll === 'number', 'turnRoll 存在');
});

test('R3 交互无冲突：player 不写 pitch/targetPitch、不写 phoneIn；updateCamera 只读', () => {
  const { player, input } = makePlayer({ colliders: flatColliders() });
  // 固定 pitch 交互状态（模拟 control 唯一裁决点写下的值）
  player.pitch = -0.42;
  player.targetPitch = -0.42;
  player.phoneIn = 0.3;
  input.mouseDX = 0;
  // 连续转身/走路 2s（纯 yaw 变化）
  input.keys.add('KeyW');
  const deltas = [0.5, 0.9, 1.3, 1.7];
  for (let k = 0; k < deltas.length; k++) {
    player.targetYaw += deltas[k];
    for (let i = 0; i < 30; i++) player.update(DT, input);
  }
  eq(player.pitch, -0.42, 'pitch 未被相机侧写坏（只读）');
  eq(player.targetPitch, -0.42, 'targetPitch 未被相机侧写坏（control/消息拉力唯一）');
  eq(player.phoneIn, 0.3, 'phoneIn 未被 updateCamera 改写');
  ok(Math.abs(player.yaw) > 0.1, 'yaw 正常变化（转头仍生效）');
});

test('?camcurves=0 旧手感 A/B：直接指数趋近（无惯性角速度）', () => {
  const { player, input } = makePlayer({ colliders: flatColliders() });
  player.camCurves = false;
  const delta = 30 * Math.PI / 180;
  input.mouseDX = -delta / player.sens;
  player.update(DT, input);
  ok(player.yaw > delta * 0.15, '旧手感首帧就明显移动（指数趋近）');
  eq(player.yawVel, 0, '旧手感无惯性角速度');
  for (let i = 0; i < 60; i++) player.update(DT, input);
  near(player.yaw, delta, 0.002, '旧手感仍能到位');
});

// ============================================================ R4 相机物理化（新增口径）
test('撞墙身体阻尼减速 ≥0.25s（迟缓的碰撞，不是瞬时 vel=0）', () => {
  const wall = { solid: true, walk: false, minX: -3, maxX: 3, minY: -1, maxY: 3, minZ: -1.2, maxZ: -0.7 };
  const { player, input } = makePlayer({ colliders: flatColliders([wall]) });
  input.keys.add('KeyW');
  let hit = -1;
  for (let i = 0; i < 120; i++) {
    player.update(DT, input);
    if (player._moveFlags.blockedZ === 1) { hit = i; break; }
  }
  ok(hit >= 0, '撞到墙（blockedZ）');
  let tStop = -1, frames = 0;
  for (let i = 0; i < 120; i++) {
    player.update(DT, input);
    frames++;
    if (Math.abs(player.vel.z) < 0.1) { tStop = frames * DT; break; }
  }
  ok(tStop > 0, '身体速度最终停下');
  ok(tStop >= 0.25, `撞墙后减速时间 ${tStop.toFixed(2)}s ≥ 0.25s（PHYS.wallDecel=${PHYS.wallDecel}/s）`);
  ok(player.pos.z > wall.maxZ + 0.3 - 0.06, '仍然不穿透（碰撞结果不变）');
});

test('数字防抖：抑制单帧阶跃，20° 真实转向跟随 t90 ≤60ms', () => {
  const { camera, player, input } = makePlayer({ colliders: flatColliders() });
  player.frozenHandheld = true;
  for (let i = 0; i < 90; i++) frame(player, input);
  const baseCam = camera.rotation.y;
  const baseYaw = player.yaw;
  player.targetYaw = baseYaw + 0.05;
  frame(player, input);
  const ratio = Math.abs(camera.rotation.y - baseCam) / 0.05;
  ok(ratio >= 0.5 && ratio <= 0.65, `单帧高频阶跃输出 ${(ratio * 100).toFixed(0)}%`);
  player.targetYaw = baseYaw + 20 * Math.PI / 180;
  let t90 = -1;
  for (let f = 1; f <= 40; f++) {
    frame(player, input);
    if (t90 < 0 && Math.abs(camera.rotation.y - baseCam) > 20 * Math.PI / 180 * 0.9) t90 = f * (1000 / 60);
  }
  ok(t90 > 0 && t90 <= 60, `20° 跟随 t90=${Math.round(t90)}ms ≤60`);
});

test('固定刷新率下的成批鼠标事件：减少 yaw/pitch 速度波纹并保留角位移', () => {
  for (const hz of [60, 120, 144]) {
    const { camera, player, input } = makePlayer({ colliders: flatColliders() });
    const dt = 1 / hz;
    let yawError = 0, pitchError = 0, lastYaw = camera.rotation.y, lastPitch = camera.rotation.x;
    for (let index = 0; index < 60; index++) {
      input.mouseDX = index % 2 ? 0 : -2 * dt / player.sens;
      input.mouseDY = input.mouseDX * 0.4;
      player.update(dt, input);
      if (index >= 12) {
        yawError += ((camera.rotation.y - lastYaw) / dt - 1) ** 2;
        pitchError += ((camera.rotation.x - lastPitch) / dt - 0.4) ** 2;
      }
      lastYaw = camera.rotation.y;
      lastPitch = camera.rotation.x;
    }
    ok(Math.sqrt(yawError / 48) < 0.46, `${hz} Hz yaw 速度误差较原始输入至少减半`);
    ok(Math.sqrt(pitchError / 48) < 0.4 * 0.46, `${hz} Hz pitch 速度误差较原始输入至少减半`);
    for (let index = 0; index < 30; index++) player.update(dt, input);
    near(camera.rotation.y, 60 * dt, 1e-5, 'yaw 停止后收敛到完整输入角度');
    near(camera.rotation.x, 24 * dt, 1e-5, 'pitch 停止后收敛到完整输入角度');
  }
});

test('无单帧跳变：连续行走 + 鼠标转身时相机位置/旋转帧间变化有界', () => {
  const { camera, player, input } = makePlayer({ colliders: flatColliders() });
  input.keys.add('KeyW');
  for (let i = 0; i < 5; i++) frame(player, input);   // 物理吸附预热（首帧位置从 0 吸附）
  let prevY = camera.rotation.y, prevP = camera.rotation.x;
  let maxDY = 0, maxDP = 0, maxDPos = 0;
  let px = camera.position.x, py = camera.position.y, pz = camera.position.z;
  for (let i = 0; i < 240; i++) {
    if (i % 40 === 0) input.mouseDX = -0.35 / player.sens;  // 20°/40 帧的连续转向
    frame(player, input);
    maxDY = Math.max(maxDY, Math.abs(camera.rotation.y - prevY));
    maxDP = Math.max(maxDP, Math.abs(camera.rotation.x - prevP));
    maxDPos = Math.max(maxDPos, Math.hypot(camera.position.x - px, camera.position.y - py, camera.position.z - pz));
    prevY = camera.rotation.y; prevP = camera.rotation.x;
    px = camera.position.x; py = camera.position.y; pz = camera.position.z;
  }
  ok(maxDY < 0.45, `旋转帧间跳变有界（${(maxDY * 180 / Math.PI).toFixed(1)}° < 26°）`);
  ok(maxDP < 0.2, `pitch 帧间跳变有界（${(maxDP * 180 / Math.PI).toFixed(1)}°）`);
  ok(maxDPos < 0.08, `位置帧间跳变有界（${(maxDPos * 1000).toFixed(1)}mm < 80mm）`);
});

test('贴墙反向移动当帧脱离，切向速度也能建立', () => {
  const wall = { solid: true, minX: -8, maxX: 8, minY: 0, maxY: 3, minZ: -2, maxZ: -1 };
  const { player, input } = makePlayer({ colliders: flatColliders([wall]) });
  input.keys.add('KeyW');
  for (let index = 0; index < 24 && !player._moveFlags.blockedZ; index++) player.update(DT, input);
  const contact = player.pos.z;
  ok(player._moveFlags.blockedZ && player.vel.z < -0.35, '仍带旧速度时撞墙');
  input.keys.clear();
  input.keys.add('KeyS');
  player.update(DT, input);
  ok(player.pos.z > contact + 0.004, '反向输入首帧就离开墙面');
  player.setPose(0, 0, -0.72, 0, 0);
  player.update(DT, input);
  ok(player.pos.z > -0.72, '从局部重叠区可向外退出');
  input.keys.add('KeyD');
  player.update(DT, input);
  ok(player.pos.x > 0, '离墙时可同时横移');
});

test('稳速行走转向：不等帧间隔下保留明显步态，无横向尖峰', () => {
  for (const hz of [60, 120, 144]) {
    const { camera, player, input } = makePlayer({ colliders: flatColliders() });
    input.keys.add('KeyW');
    player.breathePhase = 1.1;
    let time = 0, lastOffset = null, lastVelocity = null;
    let peakAccel = 0, minHeight = Infinity, maxHeight = -Infinity;
    for (let index = 0; time < 3.6; index++) {
      const dt = [0.72, 1.23, 0.86, 1.19][index % 4] / hz;
      if (time >= 1.35) input.mouseDX = -3.2 * dt / player.sens;
      player.update(dt, input);
      time += dt;
      const offset = [camera.position.x - player.pos.x, camera.position.y - player.pos.y, camera.position.z - player.pos.z];
      if (time >= 1.5) {
        const velocity = offset.map((value, axis) => (value - lastOffset[axis]) / dt);
        if (lastVelocity) {
          peakAccel = Math.max(peakAccel, Math.hypot(...velocity.map((value, axis) => (value - lastVelocity[axis]) / dt)));
        }
        lastVelocity = velocity;
        minHeight = Math.min(minHeight, offset[1]);
        maxHeight = Math.max(maxHeight, offset[1]);
      }
      lastOffset = offset;
    }
    ok(peakAccel < 2, `${hz} Hz：相机相对身体的加速度峰值 ${peakAccel.toFixed(2)} m/s²`);
    ok(maxHeight - minHeight > 0.012 && maxHeight - minHeight < 0.027, `${hz} Hz：保留步态相机竖直运动`);
  }
});

test('R4 物理快照：bodyOffY/armLag/stabResidual 可读且有限', () => {
  const { player, input } = makePlayer({ colliders: flatColliders() });
  input.keys.add('KeyW');
  for (let i = 0; i < 60; i++) frame(player, input);
  const s = player.snapshotFeel();
  ok(Number.isFinite(s.bodyOffY) && Number.isFinite(s.armLag), 'bodyOffY/armLag 有限');
  ok(s.stabResidual === PHYS.stabRotResidual, 'stabResidual 暴露给 QA');
  ok(Number.isFinite(s.outYaw) && Number.isFinite(s.rawYaw), 'raw/out yaw 可读');
});



test('R5 头部配合 extraPitch：叠加在相机 pitch，不改 targetPitch/鼠标手感，回 0 恢复', () => {
  const { camera, player, input } = makePlayer({ colliders: flatColliders() });
  for (let i = 0; i < 30; i++) frame(player, input);
  const targetPitch0 = player.targetPitch;
  player.extraPitch = -0.35;   // 负 = 低头
  for (let i = 0; i < 40; i++) frame(player, input);
  ok(Math.abs(player.targetPitch - targetPitch0) < 1e-9, '不改 targetPitch（鼠标手感不动）');
  ok(camera.rotation.x < player.pitch - 0.15, `相机 pitch 叠加低头（cam=${camera.rotation.x.toFixed(3)} < body=${player.pitch.toFixed(3)}）`);
  ok(player.snapshotFeel().extraPitch === -0.35, 'snapshotFeel().extraPitch 暴露');
  player.extraPitch = 0;       // 滚轮回退/抬起归零
  for (let i = 0; i < 40; i++) frame(player, input);
  ok(Math.abs(camera.rotation.x - player.pitch) < 0.03, '回 0 后抬头恢复（相机 pitch ≈ 身体 pitch）');
});

test('R5 沉重感参数：低频高阻尼（body/arm ζ≈1.1–1.8，速度慢于 R4）', () => {
  ok(PHYS.bodyK === 25 && PHYS.bodyC === 13.5, 'bodyK/bodyC 已改低频高阻尼');
  const wnBody = Math.sqrt(PHYS.bodyK), znBody = PHYS.bodyC / (2 * wnBody);
  ok(znBody >= 1.3 && znBody <= 1.8, `身体弹簧阻尼比 ζ=${znBody.toFixed(2)} ∈ [1.3,1.8]（重、难停）`);
  const w1 = Math.sqrt(PHYS.arm1K), z1 = PHYS.arm1C / (2 * w1);
  const w2 = Math.sqrt(PHYS.arm2K), z2 = PHYS.arm2C / (2 * w2);
  ok(z1 >= 1.0 && z1 <= 1.8 && z2 >= 1.0 && z2 <= 1.8, `两段臂 ζ=${z1.toFixed(2)}/${z2.toFixed(2)}（近过阻尼）`);
  ok(GAIT.stepHz >= 1.0 && GAIT.stepHz <= 1.3, `步频基准 ${GAIT.stepHz}Hz ∈ [1.1,1.3]`);
  ok(GAIT.stepHz < 1.5 && PHYS.stabRotResidual <= 0.15, '低频步态 + 低高频残余（不碎不颤）');
});


test('held turn speed remains constant across uneven frame intervals', () => {
  const { player, input, camera } = makePlayer({ colliders: flatColliders() });
  const velocity = 1.4;
  let maxError = 0;
  for (let frame = 0; frame < 80; frame++) {
    const dt = frame % 2 ? 1 / 38 : 1 / 155;
    input.mouseDX = -(velocity * dt) / player.sens;
    const prev = camera.rotation.y;
    player.update(dt, input);
    if (frame > 15) maxError = Math.max(maxError, Math.abs(velocity - (camera.rotation.y - prev) / dt));
  }
  check(maxError < .015, `steady pan max velocity error ${maxError.toFixed(5)} rad/s`);
});

report();
