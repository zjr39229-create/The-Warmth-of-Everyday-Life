// 第一幕 · 玩家（第一人称物理 + 基础视角 + 手持相机 + 质量感）
//
// 职责（契约 §2/§5 + 第二轮用户需求 9）：
//   · 玩家物理与**基础**视角：鼠标 → 有惯性的转头（梯形角速度剖面）、WASD 移动、碰撞、
//     重力/台阶吸附、有重量的步态（落脚沉降+滚转冲量）、上下台阶/落地沉降、转身滚转；
//   · 镜头演出偏移（撞人/绊倒）由 camera/trip 在 player.update **之后**叠加 —— 本文件不写；
//   · 撞墙/撞边/台阶/落地产出**确定性事件**（见 BUMP），由 App 转给 camfx.bump / phone.shake；
//   · **不改变碰撞结果与可走性**（WALK e2e 必须照旧走完）。
//
// 接口：
//   new Player(camera, world)
//   player.update(dt, input, share?)     share 只作只读诊断（鼠标拆分已在 control.preUpdate 完成）
//   player.takeBumps() → [event]         本帧碰撞事件（App 每帧取走；kind/intensity/normal/t）
//   player.onBump = (ev) => {}           可选同步回调（默认 null；队列与回调二选一，App 用队列）
//   player.setPose(x,y,z,yaw,pitch)
//   player.snapshotFeel()                手感调参/门禁用只读快照
//   player.pos / feet / yaw / pitch / targetYaw / targetPitch / vel / lookOverride
//
// 质量感模型（用户原话："画面应全力避免鼠标直接控制的轻快与迅捷，而应该更带有质量"）：
//   1) 转头 = **梯形速度剖面**（最大角速度 + 加速度/减速度受限）：鼠标推 target，视觉滞后但跟得上；
//      松手后按 decel 刹车，**到位精确、无过冲**（不抖），小角度仍 ~0.1s 级、大角度 <0.35s；
//   2) 转身时相机滚转 ∝ 角速度（有重量）；停止时自然回正；
//   3) 步态：8 字 bob + **落脚瞬间沉降冲量 + 滚转冲量**（脚跟着地"咚"一下），弹簧欠阻尼回弹；
//   4) 落地/上台阶：按冲击速度/台阶高给下沉冲量（弹簧回弹），从高空落下更重；
//   5) 撞墙/撞边/贴墙：速度够大时给 bump 事件（带法线、≥120ms 冷却），可驱动镜头/手机/音效。
//
// 不变量：
//   · 鼠标份额由 phone/control.js 唯一拆分（control.preUpdate 把相机份额写回 input.mouseDX/DY），
//     这里不再乘 camShare（乘第二次 = 份额平方，历史事故）；
//   · 已删除 Shift 疾跑（SP-09；?sprint=1 仅调试）；
//   · 热路径零分配（bump 事件对象只在事件发生时创建，且有冷却闸门）；
//   · 撞墙只发事件：移动/碰撞结果与旧实现逐字节同逻辑。
//
// 调试开关：?camcurves=0 回退旧"直接指数趋近"手感（A/B 对照）；?sprint=1 调试疾跑。

import * as THREE from 'three';
import { CFG } from './config.js';

const _v = new THREE.Vector3();
// U13（用户 2026-11-13）：删除"抬头不能超过 ~-3°/90°"的软锁，clamp 放宽到 ±89°。
const PITCH_LIMIT = 1.5533;

// ============================================================================
// 手感常量（质量感调参唯一入口；改这里就能整体变重/变轻）
// ============================================================================

/**
 * 转头（yaw/pitch 各一条轴，梯形速度剖面）：
 *   · maxSpeed：最大角速度（rad/s）—— 手动甩 60° 不会瞬间到；
 *   · accel/decel：角加速度/角减速度（rad/s²）—— 出手有惯性、收手会"刹"；
 *   · eps/velEps：到位阈值（rad / rad·s⁻¹）—— 静止收敛、不抖；
 *   · roll*：转身滚转（第二轮偏大偏硬 → R3 降 40% 并两级低通平滑，保留"重"但不"抖"）。
 * 实测目标（1280×720）：5° 到位 ~80–140ms；60° 到位 ~300–360ms；无可见过冲。
 */
export const TURN = Object.freeze({
  // yaw: 5° t90≈83ms / 60° t90≈333ms（旧实现 60° ≤220ms → 更重，但 R3 比第二轮 350-375 略收敛）
  yaw: Object.freeze({ maxSpeed: 5.0, accel: 26, decel: 18, eps: 0.0011, velEps: 0.010 }),
  // pitch: 竖直转头更重（颈部肌肉）：60° t90≈360ms
  pitch: Object.freeze({ maxSpeed: 3.6, accel: 22, decel: 14, eps: 0.0011, velEps: 0.010 }),
  rollGain: 0.0038,     // 相机滚转 = -yawVel × gain（R3：0.0065 → 0.0038，-42%）
  rollMax: 0.018,       // ≈1.0°（R3：1.7° → 1.0°）
  rollTurnSmooth: 5.0,  // 转身滚转低通（1/s；越小小越柔，0.2s 时间常数）
  rollSmooth: 7.0,      // 总滚转收敛速率（1/s；R3：9 → 7 更柔）
  // R3b：滚转变化率的硬上限（rad/s）。防止任何冲量/事件在单帧把 roll 台阶式甩出
  // （用户对"生硬"的核心判据：正常游玩单帧 roll 变化 ≤0.3°）。17°/s × 16.7ms ≈ 0.28°。
  rollRateMax: 17 * Math.PI / 180,
  legacyRateSlow: 13.5, // ?camcurves=0 旧手感（A/B 用；新实现不用）
  legacyRateFast: 21,
});

/**
 * 步态/脚步重量：8 字 bob + 落脚沉降 + 滚转冲量 + 落地弹簧
 * R3 降抖：整体幅度/冲量降 35–50%，曲线更柔（dip 弹簧加大阻尼、不过冲）。
 * 目标：camera bob 竖直峰峰 ~8–10mm；落地 eye dip 峰值 ≤12mm 且 0.5s 内收敛。
 */
export const GAIT = Object.freeze({
  bobH: 0.0074,
  bobX: 0.0036,
  bobRoll: 0.0046,
  stepHz: 1.05,        // 步频基准（Hz）：R5 1.9→1.05（~1.05Hz 慢重步子，bob≈1.0-1.1Hz）
  walkRampIn: 4.5,     // 起步振幅缓入（1/s）：R5 更慢进入（重量感）
  walkRampOut: 7,      // 停止振幅缓出（1/s）：R5 慢收（"难停下"）
  heelDip: 0.17,
  // 脚跟着地的滚转冲量（rad/s；R3：0.40 → 0.18 → **0.05**）。0.18 会在单步产生 ~0.16rad 的
  // rollTarget 台阶，按 rollSmooth=7 在 60fps 下单帧滚转 ~0.8°（QA round3-phone-stability 实测），
  // 用户读作"生硬"。0.05 时单帧 ≤0.26°，保留轻微落脚质感但不再有台阶。
  heelRollKick: 0.038,
  heelPulseDur: 0.16,  // R5：落脚冲量包络宽度（s）——慢而宽，消除单帧高频抖
  // R5：竖直身体弹簧参数迁到 PHYS（bodyK/bodyC，低频高阻尼）
  dipLandScale: 0.80,  // 落地强度 → 下沉速度冲量（m/s；1.2m 落 ≈ -7.6mm，2m 落 ≈ -8.9mm）
  dipLandMax: 0.85,    // R3：落地冲量硬上限（保证峰值 ≤12mm）
  dipStepScale: 0.50,  // 上台阶高度(m) → 下沉速度冲量（m/s per m）
  dipStepMax: 0.25,    // 上台阶冲量上限
  maxDip: 0.030,       // 最大下沉显示（m；R3：85mm → 30mm 兜底）
  landRollKick: 0.05,  // 落地滚转冲量（R3：0.10 → 0.05）
});

/**
 * 相机物理化（R4 用户反馈 12）：虚拟身体 + 肩→肘→手两段阻尼臂 + 数字防抖（半量）。
 * 重量感来自"迟缓的碰撞"：身体有质量，撞墙后阻尼减速（≥0.25s 才停），不是瞬时 vel=0；
 * 脚步/台阶/落地的垂直冲击进入身体弹簧，相机是挂在身体上的手持相机（被动滞后）。
 * 数字防抖只抵消高频的一部分（旋转残余 45%），低延迟（一阶低通 9.5Hz），无拖动感。
 */
export const PHYS = Object.freeze({
  wallDecel: 3.2,                // 1/s：R5 5.5→3.2（2.55→0.1m/s ≈1.0s，"难停下"的沉重碰撞）
  bodyK: 25, bodyC: 13.5,        // R5 竖直身体弹簧：ωn=5.0，ζ=1.35（重摆、≈1.3s 收敛）
  landImpulse: 0.20, landImpulseMax: 0.22,   // R5 落地冲量略增（幅度大而慢）
  stepImpulse: 0.05, stepImpulseMax: 0.07,
  maxBodyOffset: 0.12,
  arm1K: 90, arm1C: 22,          // R5 段1：肩→肘 ωn≈9.5，ζ≈1.16（慢而沉）
  arm2K: 36, arm2C: 14,          // R5 段2：肘→手 ωn=6.0，ζ≈1.17（大滞后、难停）
  armMaxLag: 0.10,
  arm1Inertia: 0.18,
  arm2Inertia: 0.18,
  armAccelRate: 18,
  armMaxStep: 1 / 240,
  shoulderCarry: 0.4,
  verticalSwayGain: 0.90,
  neckK: 156, neckC: 26, neckInertia: 0.12,
  eyeLever: 0.032,
  rotK: 28, rotC: 18, rotMax: 0.05,   // R5 旋转臂：ωn≈5.3，ζ≈1.70，摆幅≈2.9°
  stabHz: 4.5,                   // R5：4.5Hz 低通（20° 跟随 t90≈80ms，低延迟）
  lookResponse: 0.0165,
  stabRotResidual: 0.08,         // R5：旋转高频残余 8%（30Hz 残余≈22%，≥60Hz≈15%；不再读作"颤抖"）
  stabPosResidual: 0.80,         // 位移高频残余 80%（位置不抖，慢摆全保留）
});


/** 撞墙/撞边/贴墙事件（确定性：冷却按模拟时间 this.time 计，≥120ms） */
export const BUMP = Object.freeze({
  cooldown: 0.13,        // 同类事件最小间隔（s）→ 130ms > 120ms 契约
  minSpeed: 0.30,        // 低于该水平速度不算撞（m/s）
  wallScale: 1 / 2.55,   // 速度 → 强度归一化（步行速度 ≈1）
  landMinFall: 1.05,     // 起跳/跌落判定：竖直速度阈值（m/s）
  stepDownMax: 0.42,     // 下落高度 < 该值 → stepDown（轻），否则 land（重）
});

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

function stepArm(arm, target, acceleration, inertia, stiffness, damping, dt) {
  const inv = 1 / (1 + damping * dt);
  arm.vx = (arm.vx + (stiffness * (target.x - arm.x) + damping * target.vx - inertia * acceleration.x) * dt) * inv;
  arm.vy = (arm.vy + (stiffness * (target.y - arm.y) + damping * target.vy) * dt) * inv;
  arm.vz = (arm.vz + (stiffness * (target.z - arm.z) + damping * target.vz - inertia * acceleration.z) * dt) * inv;
  arm.x += arm.vx * dt;
  arm.y += arm.vy * dt;
  arm.z += arm.vz * dt;
}

function smoothNoise(t, seed = 0) {
  return (
    Math.sin(t * 0.73 + seed) * 0.5 +
    Math.sin(t * 1.31 + seed * 2.1 + 1.7) * 0.3 +
    Math.sin(t * 2.07 + seed * 0.7 + 4.2) * 0.14 +
    Math.sin(t * 4.31 + seed * 1.3 + 0.6) * 0.06
  );
}

/**
 * 单轴梯形速度步进（内联到两个字段上；不分配对象）：
 *   在"最大角速度 / 加速度 / 减速度"约束下把 cur 推向 target，返回写入 _TURN_OUT。
 */
const _TURN_OUT = { pos: 0, vel: 0 };
function turnStep(cur, target, vel, cfg, dt) {
  const delta = target - cur;
  const absDelta = Math.abs(delta);
  if (absDelta < cfg.eps && Math.abs(vel) < cfg.velEps) {
    _TURN_OUT.pos = target;
    _TURN_OUT.vel = 0;
    return _TURN_OUT;
  }
  const dir = delta >= 0 ? 1 : -1;
  // 刹车距离对应速度：v = sqrt(2·decel·|Δ|)；接近目标时只允许这个速度（精确到达、不过冲）
  const stopV = Math.sqrt(2 * cfg.decel * absDelta);
  const wantV = dir * Math.min(cfg.maxSpeed, stopV);
  // 速度向 wantV 靠拢：加速用 accel；减速/反向用 decel（重量感来自这一步）
  const speeding = Math.abs(vel) > Math.abs(wantV) && (vel >= 0) === (wantV >= 0);
  const maxDv = (speeding ? cfg.decel : cfg.accel) * dt;
  const dv = wantV - vel;
  if (dv > maxDv) vel += maxDv;
  else if (dv < -maxDv) vel -= maxDv;
  else vel = wantV;
  let pos = cur + vel * dt;
  // 越过目标 = 数值抖动：吸附并留一点点反向"回弹"余震（视觉上不可见，只用于避免死区振动）
  if ((dir > 0 && pos > target) || (dir < 0 && pos < target)) {
    pos = target;
    vel = -vel * 0.06;
  }
  _TURN_OUT.pos = pos;
  _TURN_OUT.vel = vel;
  return _TURN_OUT;
}

/**
 * Heavy handheld camera walking sim rig.
 * 视角是"有质量的"：加速度/角速度受限、停止有刹车、脚步与落地有沉降。
 */
export class Player {
  constructor(camera, world) {
    this.camera = camera;
    this.world = world;
    const s = CFG.spawn;
    this.pos = new THREE.Vector3(
      (s.cx + 0.5) * CFG.chunk,
      s.f * CFG.floorH,
      (s.cz + 0.5) * CFG.chunk
    );
    this.feet = this.pos.y;
    this.vel = new THREE.Vector3();
    this.vy = 0;
    this.yaw = s.yaw;
    this.pitch = s.pitch;
    this.targetYaw = s.yaw;
    this.targetPitch = s.pitch;
    // 惯性转头状态（rad/s）：由 turnStep 驱动
    this.yawVel = 0;
    this.pitchVel = 0;
    this.roll = 0;
    this.bobPhase = 0;
    this.breathePhase = Math.random() * 10;
    this.stepImpulse = 0;      // 兼容旧字段（旧实现未使用；保留）
    this.stepImpulseVel = 0;
    this.lastStepSign = 0;
    this.stepStrikes = 0;      // 脚跟着地次数（验收用）
    this.walkAmount = 0;
    this.time = 0;
    this.viewFeet = this.feet;
    this.viewFeetVel = 0;
    this.frozenHandheld = false;
    // 沉降弹簧（负值 = 相机下沉）：脚步/落地/上台阶共用
    this.dip = 0;
    this.dipVel = 0;
    this.stepRollKick = 0;
    this.turnRoll = 0;   // 转身滚转低通状态（R3：两段平滑，柔化起停）
    // ---- R4 相机物理化状态：虚拟身体（水平）+ 竖直身体弹簧 + 两段阻尼臂 + 数字防抖 ----
    this._prevVelX = 0; this._prevVelZ = 0;
    this._armImpX = 0; this._armImpZ = 0;
    this.arm1 = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
    this.arm2 = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
    this.armRot = { yaw: 0, pitch: 0, roll: 0, vyaw: 0, vpitch: 0, vroll: 0 };
    this.stab = { yaw: 0, pitch: 0, roll: 0, px: 0, py: 0, pz: 0, init: false };
    this._armLag = 0;
    this._shoulder = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
    this._neck = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
    this.cinematicMotion = typeof location === 'undefined'
      || new URLSearchParams(location.search).get('motion') !== 'legacy';
    this.bodyMotion = this.cinematicMotion ? {
      origin: new THREE.Vector3(), eyeShift: new THREE.Vector3(), wristSway: new THREE.Vector3(),
      torsoYaw: s.yaw, headYaw: s.yaw, headPitch: s.pitch, roll: 0, revision: 0,
    } : null;
    this._bodyAcc = { x: 0, z: 0 };
    this._physValid = false;
    this.heelPulse = 0;            // R5：落脚冲量包络剩余时间（s）
    // R5【6 头部配合】：phone-control 按滚轮抬起量写入（负=低头）；只叠加在相机 pitch 合成处，
    // 不改 targetPitch/鼠标手感；滚轮回退 → 写回 0 → 抬头恢复。
    this.extraPitch = 0;
    this._colliders = [];
    this._colliderTick = 0;
    this.eyeHeight = CFG.eyeHeight;
    this.sens = 0.0021;
    this.dead = false;
    this.walkSpeedMul = 1;
    this.fallOffset = 0;
    // D 抬头力反馈：gazeImpulse（rad/s 冲量，由 control 写）/ gazeVel（内部积分）
    this.gazeImpulse = 0;
    this.gazeVel = 0;
    // G1 旧手感 A/B 开关（?camcurves=0 = 旧"直接指数趋近"；默认新质量感模型）
    this.camCurves = (typeof location === 'undefined') ? true
      : new URLSearchParams(location.search).get('camcurves') !== '0';
    // SP-09：无 Shift 疾跑。?sprint=1 只为调试保留（不进设计口径）。
    this.sprintDebug = (typeof location === 'undefined') ? false
      : new URLSearchParams(location.search).get('sprint') === '1';
    this.camShare = { x: 1, y: 1 };   // 只读诊断：本帧由 control.preUpdate 给的相机份额
    this.phoneIn = 0;          // 0=看路, 1=看手机（呼吸变浅变慢用；由 control 每帧写）
    this._debugBob = { x: 0, y: 0, roll: 0, breatheY: 0, breatheX: 0, step: 0, walk: 0 };

    // ---- 碰撞事件（队列 + 可选回调；冷却）----
    this.onBump = null;
    this._bumps = [];                 // 本帧事件（App 取走即清空）
    this._bumpLast = { wall: -1e9, ledge: -1e9, stepUp: -1e9, land: -1e9, stepDown: -1e9, scrape: -1e9 };
    this._bumpCounts = { wall: 0, ledge: 0, stepUp: 0, land: 0, stepDown: 0, scrape: 0 };
    this.lastBump = null;
    this._moveFlags = { blockedX: 0, blockedZ: 0, intoX: 0, intoZ: 0, ledge: 0 };
    this._grounded = true;
    this._airStartFeet = this.feet;
    this._vyBefore = 0;
    // 期望速度分量（撞墙判定用：碰撞会把实际速度清零，但"推墙的意图"仍存在）
    this._wantX = 0;
    this._wantZ = 0;
  }

  setPose(x, y, z, yaw, pitch) {
    this.pos.set(x, y, z);
    this.feet = y;
    this.viewFeet = y;
    this.viewFeetVel = 0;
    this.yaw = this.targetYaw = yaw;
    this.pitch = this.targetPitch = pitch;
    this.yawVel = 0;
    this.pitchVel = 0;
    this.roll = 0;
    this.vel.set(0, 0, 0);
    this._moveFlags.blockedX = this._moveFlags.blockedZ = this._moveFlags.ledge = 0;
    this.vy = 0;
    this.dip = 0;
    this.dipVel = 0;
    this.stepRollKick = 0;
    this.turnRoll = 0;
    this.armRot = { yaw: 0, pitch: 0, roll: 0, vyaw: 0, vpitch: 0, vroll: 0 };
    this.stab = { yaw: 0, pitch: 0, roll: 0, px: 0, py: 0, pz: 0, init: false };
    this._armImpX = 0; this._armImpZ = 0;
    this._armLag = 0;
    this._prevVelX = 0; this._prevVelZ = 0;
    this._bodyAcc = { x: 0, z: 0 };
    this._physValid = false;
    if (this.bodyMotion) this.bodyMotion.revision++;
    this.heelPulse = 0;
    this.extraPitch = 0;
    this.walkAmount = 0;
    this._grounded = true;
    this._airStartFeet = y;
    this._bumps.length = 0;
  }

  /**
   * @param {number} dt 帧间隔（秒）
   * @param {Input} input  输入（鼠标残量已由 control.preUpdate 按份额回写）
   * @param {{x:number,y:number}|null} [share] 只读诊断（不做二次缩放）
   */
  update(dt, input, share = null) {
    const dtRaw = dt; // 脚本镜头用真实时间，不受物理步长 clamp 影响
    dt = Math.min(dt, 0.05);
    this.time += dt;
    if (share && Number.isFinite(share.x) && Number.isFinite(share.y)) {
      this.camShare.x = share.x;
      this.camShare.y = share.y;
    }
    const mouse = input.consumeMouse();
    const mx = Number.isFinite(mouse.x) ? mouse.x : 0;
    const my = Number.isFinite(mouse.y) ? mouse.y : 0;
    if (this.lookOverride) {
      // 台词/交互接管视角：按固定速率缓慢过渡到目标，期间完全忽略鼠标。
      // 注意用 dtRaw：低帧率下如果用 clamp 过的 dt，镜头会慢好几倍。
      const o = this.lookOverride;
      const k = 1 - Math.exp(-(o.rate ?? 3) * Math.min(dtRaw, 0.12));
      this.yaw += (o.yaw - this.yaw) * k;
      this.pitch += (o.pitch - this.pitch) * k;
      // 目标同步到当前值：接管结束、鼠标重新接管时不会甩一下
      this.targetYaw = this.yaw;
      this.targetPitch = this.pitch;
      this.yawVel = 0;
      this.pitchVel = 0;
    } else if (input.locked) {
      this.targetYaw -= mx * this.sens;
      // U13（用户 2026-11-13）：删除抬头软锁/阻力，抬头低头完全自由；clamp 放宽到 ±89°。
      this.targetPitch -= my * this.sens;
      this.targetPitch = THREE.MathUtils.clamp(this.targetPitch, -PITCH_LIMIT, PITCH_LIMIT);
      // 鼠标输入只改 target；实际 yaw/pitch 由下面的惯性模型跟进（这就是"质量"）。
    }

    // 新消息的"抬头力反馈"（D）：给视线一个朝向手机的角速度冲量，
    // 之后指数衰减 —— 玩家仍然可以用鼠标抵抗/覆盖它。
    if (!this.lookOverride) {
      if (this.gazeImpulse) {
        this.gazeVel = (this.gazeVel || 0) + this.gazeImpulse;
        this.gazeImpulse = 0;
      }
      if (this.gazeVel) {
        this.targetPitch += this.gazeVel * dt;
        this.gazeVel *= Math.exp(-6 * dt);
        if (Math.abs(this.gazeVel) < 0.02) this.gazeVel = 0;
        this.targetPitch = THREE.MathUtils.clamp(this.targetPitch, -PITCH_LIMIT, PITCH_LIMIT);
      }
    }

    // movement input（SP-09：无 Shift 疾跑；?sprint=1 仅调试）
    let fwd = 0, side = 0;
    if (input.down('KeyW') || input.down('ArrowUp')) fwd += 1;
    if (input.down('KeyS') || input.down('ArrowDown')) fwd -= 1;
    if (input.down('KeyA') || input.down('ArrowLeft')) side -= 1;
    if (input.down('KeyD') || input.down('ArrowRight')) side += 1;
    const run = this.sprintDebug && (input.down('ShiftLeft') || input.down('ShiftRight'));
    // 低头看手机时 speedScale < 1，走路会自然放慢；低电量快走用 walkSpeedMul 乘上去（外部写）
    const speed = (run ? 4.35 : 2.55) * (this.speedScale ?? 1) * (this.walkSpeedMul ?? 1);
    const len = Math.hypot(fwd, side);
    if (len > 0) { fwd /= len; side /= len; }
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    // forward is -Z at yaw 0
    const wx = (-sy * fwd + cy * side) * speed;
    const wz = (-cy * fwd - sy * side) * speed;
    this._wantX = wx; this._wantZ = wz;   // 撞墙判定用（不参与运动积分）
    const accel = len > 0 ? 9.0 : 9.0;
    // R4：撞墙/撞边后身体速度不瞬时清零，按 PHYS.wallDecel 指数阻尼慢慢停（迟缓的碰撞）；
    // 被挡轴不再把速度加回墙里。
    const flags = this._moveFlags;
    const releaseX = (flags.blockedX && flags.intoX * wx < 0) || (flags.ledge && this.vel.x * wx < 0);
    const releaseZ = (flags.blockedZ && flags.intoZ * wz < 0) || (flags.ledge && this.vel.z * wz < 0);
    if (releaseX) this.vel.x = 0;
    if (releaseZ) this.vel.z = 0;
    const blockedX = !releaseX && (flags.blockedX || flags.ledge);
    const blockedZ = !releaseZ && (flags.blockedZ || flags.ledge);
    if (blockedX) this.vel.x *= Math.exp(-PHYS.wallDecel * dt);
    else this.vel.x += (wx - this.vel.x) * Math.min(1, accel * dt);
    if (blockedZ) this.vel.z *= Math.exp(-PHYS.wallDecel * dt);
    else this.vel.z += (wz - this.vel.z) * Math.min(1, accel * dt);
    if (Math.abs(this.vel.x) < 0.002) this.vel.x = 0;
    if (Math.abs(this.vel.z) < 0.002) this.vel.z = 0;
    this._pressing = len > 0;

    // yaw/pitch damping (handheld weight)
    // 抬头超界后缓慢回漂：松手 1~2 秒会自己滑回舒适区（"不鼓励抬头"）
    const plim = this.pitchLimit;
    if (!this.lookOverride && plim && Number.isFinite(plim.max) && this.targetPitch > plim.max) {
      this.targetPitch -= (this.targetPitch - plim.max) * Math.min(1, 1.4 * dt);
      this.targetPitch = Math.min(this.targetPitch, plim.max + 0.85);
    }

    if (this.camCurves) {
      // R4 相机物理化：删去镜头自带简单平滑 —— 身体朝向直接等于输入目标（原始取景），
      // 重量感由"虚拟身体 + 两段阻尼臂"物理 + 数字防抖承担（见 updateCamera）。
      // 只保留 pitch 的 clamp（输入处已 clamp）。yawVel/pitchVel 仅 QA/派生读数。
      const prevYaw = this.yaw, prevPitch = this.pitch;
      this.yaw = this.targetYaw;
      this.pitch = this.targetPitch;
      if (dt > 1e-6) {
        this.yawVel = (this.yaw - prevYaw) / dt;
        this.pitchVel = (this.pitch - prevPitch) / dt;
      }
    } else {
      // 旧手感（A/B 对照）：直接指数趋近
      const rotLerp = 1 - Math.exp(-14 * dt);
      this.yaw += (this.targetYaw - this.yaw) * rotLerp;
      this.pitch += (this.targetPitch - this.pitch) * rotLerp;
      this.yawVel = 0; this.pitchVel = 0;
    }

    this._moveFlags.blockedX = 0;
    this._moveFlags.blockedZ = 0;
    this._moveFlags.ledge = 0;
    this.moveWithCollision(dt);

    // ground / gravity（含 stepUp / 落地事件）
    this._vyBefore = this.vy;
    const floorY = this.findFloor();
    if (floorY !== null) {
      if (this.feet < floorY - 0.01 && floorY - this.feet < 0.62) {
        // stepped up（上台阶：轻微下压 + 滚转冲量，不是"飘"上去）
        const stepH = floorY - this.feet;
        this.feet = floorY;
        this.vy = 0;
        // R3：上台阶只留很轻的"提一下"，冲量有硬上限（不再顿挫）
        // R4：上台阶 = 身体竖直弹簧吃一个小冲量（自然起伏）
        this.dipVel -= Math.min(PHYS.stepImpulseMax, Math.min(0.50, stepH) * PHYS.stepImpulse * 1.2);
        this._emitBump('stepUp', clamp(stepH / 0.42, 0.1, 1), 0, 0);
      } else if (this.feet <= floorY + 0.02) {
        this.feet = floorY;
        this.vy = 0;
      }
    }
    this.vy -= 9.8 * dt;
    this.feet += this.vy * dt;
    if (floorY !== null && this.feet < floorY) {
      this.feet = floorY;
      this.vy = 0;
    }
    this.pos.y = this.feet;

    // 落地/下台阶检测（确定性：用竖直速度与下落高度；不影响物理结果）
    const groundedNow = floorY !== null && this.feet <= floorY + 0.021;
    if (groundedNow) {
      if (!this._grounded) {
        const fall = Math.max(0, this._airStartFeet - this.feet);
        const impact = Math.max(0, -this._vyBefore);
        if (impact > BUMP.landMinFall || fall > 0.30) {
          const heavy = fall > BUMP.stepDownMax;
          const intensity = clamp(Math.max(impact / 6, fall / 1.4), 0.12, 1);
          // R3：落地下沉峰值 ≤12mm（冲量硬上限）+ 过阻尼弹簧 0.5s 内收敛、不过冲
          // R4：落地 = 身体竖直冲量（相机经两段臂被动跟随，不叠加相机大加速度）
          const landImpulse = Math.min(PHYS.landImpulseMax, intensity * PHYS.landImpulse);
          this.dipVel -= landImpulse;
          this.armRot.vpitch -= landImpulse * 1.6;
          this.stepRollKick += (this.bobPhase % 1 > 0.5 ? 1 : -1) * GAIT.landRollKick * intensity;
          this._emitBump(heavy ? 'land' : 'stepDown', intensity, 0, 0);
        }
      }
      this._grounded = true;
    } else {
      if (this._grounded) this._airStartFeet = this.feet;
      this._grounded = false;
    }

    // Stair smoothing: physics snaps to each 17.5 cm tread; the eye follows on a
    // critically damped spring so staircases feel like gliding instead of juddering.
    const diff = this.feet - this.viewFeet;
    if (Math.abs(diff) > 0.7) {
      // teleport / floor change — no catch-up animation
      this.viewFeet = this.feet;
      this.viewFeetVel = 0;
    } else {
      this.viewFeetVel += (diff * 140 - this.viewFeetVel * 23.8) * dt;
      this.viewFeet += this.viewFeetVel * dt;
    }

    this.updateCamera(dt, dtRaw, input.locked && !this.lookOverride ? mx : 0, input.locked && !this.lookOverride ? my : 0);
  }

  // ============================================================ 碰撞（只加事件，不改结果）
  moveWithCollision(dt) {
    const r = 0.33;
    if ((this._colliderTick++ & 1) === 0) {
      this._colliders = this.world.collidersNear(this.pos.x, this.feet + 1.0, this.pos.z);
    }
    const solids = this._colliders;
    const yLow = this.feet + 0.30, yHigh = this.feet + 1.55;
    const flags = this._moveFlags;

    const obstructed = (x, z, axis) => {
      const feet = this.feet;
      for (let i = 0; i < solids.length; i++) {
        const c = solids[i];
        if (!c.solid) continue;
        if (c.maxY < feet + (c.maxY - c.minY < 0.35 ? 0.02 : 0.3) ) continue;
        if (c.minY > yHigh) continue;
        // skip low obstacles that can be stepped over
        const topAbove = c.maxY - feet;
        if (topAbove <= 0.36 && c.maxY - c.minY < 0.8) continue;
        if (x + r <= c.minX || x - r >= c.maxX) continue;
        if (z + r <= c.minZ || z - r >= c.maxZ) continue;
        const lower = axis === 'x' ? c.minX - r : c.minZ - r;
        const upper = axis === 'x' ? c.maxX + r : c.maxZ + r;
        const from = this.pos[axis];
        const to = axis === 'x' ? x : z;
        if (from > lower && from < upper
          && Math.min(to - lower, upper - to) < Math.min(from - lower, upper - from)) continue;
        return true;
      }
      return false;
    };

    const vx0 = this.vel.x, vz0 = this.vel.z;
    // 接触速度：碰撞会把实际速度清零，但"推墙的意图"仍在 → 用期望速度的 55% 兜底，
    // 否则第一下之后速度被清 0，持续贴墙就再也够不到阈值（这是"手感断掉"的常见根因）。
    const cx = Math.max(Math.abs(vx0), Math.abs(this._wantX) * 0.55);
    const cz = Math.max(Math.abs(vz0), Math.abs(this._wantZ) * 0.55);
    const dirX = Math.sign(vx0 !== 0 ? vx0 : this._wantX) || 1;
    const dirZ = Math.sign(vz0 !== 0 ? vz0 : this._wantZ) || 1;
    let nx = this.pos.x + this.vel.x * dt;
    if (nx !== this.pos.x && obstructed(nx, this.pos.z, 'x')) {
      // try smaller step
      nx = this.pos.x;
      flags.blockedX = 1;   // 位置被挡；速度交给身体阻尼
      flags.intoX = dirX;
      // 撞墙事件：法线 = 运动反方向；强度 = 撞击时的水平速度（不达标不出事件）
      if (cx >= BUMP.minSpeed) this._emitBump('wall', clamp(cx * BUMP.wallScale, 0.15, 1), -dirX, 0);
    }
    let nz = this.pos.z + this.vel.z * dt;
    if (nz !== this.pos.z && obstructed(nx, nz, 'z')) {
      nz = this.pos.z;
      flags.blockedZ = 1;   // 位置被挡；速度交给身体阻尼
      flags.intoZ = dirZ;
      if (cz >= BUMP.minSpeed) this._emitBump('wall', clamp(cz * BUMP.wallScale, 0.15, 1), 0, -dirZ);
    }
    // also prevent moving into a floor that is too tall to step onto
    const aheadFloor = this.findFloorAt(nx, nz, this.feet + 0.4);
    if (aheadFloor !== null && aheadFloor > this.feet + 0.52) {
      // blocked by a high floor edge (stair riser too tall / ledge)
      const sp = Math.max(Math.hypot(vx0, vz0), 0.55 * Math.hypot(this._wantX, this._wantZ));
      const inv = sp > 1e-4 ? 1 / sp : 0;
      const mvx = vx0 !== 0 ? vx0 : this._wantX;
      const mvz = vz0 !== 0 ? vz0 : this._wantZ;
      nx = this.pos.x; nz = this.pos.z;
      this.vel.x *= 0.5; this.vel.z *= 0.5;   // 身体阻尼衰减
      flags.ledge = 1;
      if (sp >= BUMP.minSpeed) this._emitBump('ledge', clamp(sp * BUMP.wallScale, 0.15, 1), -mvx * inv, -mvz * inv);
    }
    this.pos.x = nx;
    this.pos.z = nz;

    // 持续贴墙（推着墙走）：低频接触震动事件（同一冷却闸门，强度很轻）
    if ((flags.blockedX || flags.blockedZ) && this._pressing) {
      this._emitBump('scrape', 0.10 + clamp(cx * 0.12 + cz * 0.05, 0, 0.22),
        flags.blockedX ? -dirX : 0, flags.blockedZ ? -dirZ : 0);
    }
  }

  /**
   * R4：把撞墙/落地转成**身体冲量**（相机不再吃独立大加速度 bump）：
   * wall/ledge → 法线方向手臂冲量 + 一点低头；land → 身体竖直冲量之外再补一点手臂前倾。
   */
  _bodyImpulse(kind, intensity, nx, nz) {
    const I = Number.isFinite(intensity) ? clamp(intensity, 0, 1) : 0;
    if (kind === 'wall' || kind === 'ledge') {
      this._armImpX += (nx || 0) * 0.55 * I;
      this._armImpZ += (nz || 0) * 0.55 * I;
      this.armRot.vpitch += 0.9 * I;
    } else if (kind === 'land') {
      this.armRot.vpitch -= 0.8 * I;
    }
  }

  /** 产出一个碰撞事件（冷却 ≥BUMP.cooldown；sim 时间口径，确定性） */
  _emitBump(kind, intensity, nx, nz) {
    const last = this._bumpLast[kind] != null ? this._bumpLast[kind] : -1e9;
    if (this.time - last < BUMP.cooldown) return false;
    this._bumpLast[kind] = this.time;
    this._bumpCounts[kind]++;
    const ev = {
      kind,
      intensity: clamp(Number.isFinite(intensity) ? intensity : 0, 0, 1),
      normal: { x: Number.isFinite(nx) ? nx : 0, z: Number.isFinite(nz) ? nz : 0 },
      t: Math.round(this.time * 1000) / 1000,
    };
    this.lastBump = ev;
    this._bumps.push(ev);
    this._bodyImpulse(kind, ev.intensity, ev.normal.x, ev.normal.z);
    if (typeof this.onBump === 'function') {
      try { this.onBump(ev); } catch (e) { /* 隔离 */ }
    }
    return true;
  }

  /** 取走本帧碰撞事件（App 每帧调用一次；返回内部数组，调用方只读遍历） */
  takeBumps() {
    return this._bumps;
  }

  /** 本帧事件已派发完：App 调用清空（避免重复派发） */
  clearBumps() {
    this._bumps.length = 0;
  }

  // ============================================================ 手感快照（调参/验收；只读，不产生第二真相源）
  /**
   * QA 只读手感快照（`__TEST.feel`）：
   *   bobY/bobX：本帧步态 offset（米，含步幅方向）；roll/dip：本帧相机滚转/沉降（rad/m）；
   *   turnRate：偏航角速度（rad/s，正=向左转）；yawVel/pitchVel 为同义旧字段；
   *   只读取值，不写 pitch/targetPitch、不碰 phoneIn/control 状态（与手机交互零冲突）。
   */
  snapshotFeel() {
    const db = this._debugBob;
    return {
      yaw: +this.yaw.toFixed(4),
      pitch: +this.pitch.toFixed(4),
      targetYaw: +this.targetYaw.toFixed(4),
      targetPitch: +this.targetPitch.toFixed(4),
      yawVel: +this.yawVel.toFixed(4),
      pitchVel: +this.pitchVel.toFixed(4),
      turnRate: +this.yawVel.toFixed(4),
      // R3 新增：QA 采样用（bob 振幅 / dip 峰 / 滚转）
      bobY: +((db && db.y) || 0).toFixed(5),
      bobX: +((db && db.x) || 0).toFixed(5),
      roll: +this.roll.toFixed(4),
      dip: +this.dip.toFixed(4),
      turnRoll: +this.turnRoll.toFixed(4),
      // R4 相机物理化（QA 只读）
      bodyOffY: +this.dip.toFixed(5),
      armLag: +this._armLag.toFixed(5),
      stabResidual: PHYS.stabRotResidual,
      extraPitch: +(this.extraPitch || 0).toFixed(4),
      rawYaw: this._phys ? +this._phys.rawYaw.toFixed(4) : null,
      outYaw: this._phys ? +this._phys.outYaw.toFixed(4) : null,
      grounded: this._grounded,
      walkAmount: +this.walkAmount.toFixed(3),
      stepStrikes: this.stepStrikes,
      bumpCounts: { ...this._bumpCounts },
    };
  }

  findFloorAt(x, z, fromY) {
    const r = 0.24;
    let best = null;
    for (let i = 0; i < this._colliders.length; i++) {
      const c = this._colliders[i];
      if (!c.walk) continue;
      if (c.maxX < x - r || c.minX > x + r) continue;
      if (c.maxZ < z - r || c.minZ > z + r) continue;
      const top = c.maxY;
      if (top > fromY + 0.61) continue;
      if (top < fromY - 3.2) continue;
      if (best === null || top > best) best = top;
    }
    return best;
  }

  findFloor() {
    return this.findFloorAt(this.pos.x, this.pos.z, this.feet + 0.05);
  }

  updateCamera(dt, lookDt = dt, mouseX = 0, mouseY = 0) {
    const speed2 = Math.hypot(this.vel.x, this.vel.z);
    // 起步/停止的振幅缓入缓出：slow-in / fast-out。低速死区让"停下"时 bob 不拖尾巴。
    const wantWalk = this.camCurves
      ? Math.max(0, Math.min(1, (speed2 - 0.70) / 1.4))
      : Math.min(1, speed2 / 2.4);
    const kRamp = wantWalk > this.walkAmount ? GAIT.walkRampIn : GAIT.walkRampOut;
    this.walkAmount += (wantWalk - this.walkAmount) * Math.min(1, dt * kRamp);
    this.walkAmount = Math.max(0, Math.min(1, this.walkAmount));
    const w = this.walkAmount;

    let bobY, bobX, bobRoll;
    if (this.camCurves) {
      // 8 字形步态：上下 1.9Hz、左右 0.95Hz（半频、相位错开 90°）、roll 0.95Hz
      const run = speed2 > 3.2 ? 1.35 : 1.0;
      const stepHz = GAIT.stepHz * Math.max(0.6, Math.min(1.5, speed2 / 2.55)) * run;
      const phase0 = this.bobPhase;
      this.bobPhase += dt * Math.PI * 2 * stepHz * (w > 0.015 ? 1 : 0);
      // 脚跟着地检测（每个 π 一次 = 左右脚各一次）：给下沉 + 滚转冲量（"咚"的重量）
      const halfSteps0 = Math.floor(phase0 / Math.PI);
      const halfSteps1 = Math.floor(this.bobPhase / Math.PI);
      if (halfSteps1 !== halfSteps0 && w > 0.05) {
        this.stepStrikes++;
        // R5：落脚冲量改为 0.16s 宽包络，在下面按帧分摊（慢而宽，无单帧高频抖）
        this.heelPulse = GAIT.heelPulseDur;
        this.stepRollKick += GAIT.heelRollKick * (halfSteps1 % 2 === 0 ? 1 : -1) * w;
      }
      if (this.heelPulse > 0) {
        const hh = Math.min(dt, this.heelPulse);
        this.dipVel -= GAIT.heelDip * w * (hh / GAIT.heelPulseDur);
        this.heelPulse -= hh;
      }
      const amp = (run > 1 ? 1.4 : 1.0) * w;
      bobY = Math.sin(this.bobPhase) * GAIT.bobH * amp;          // 上下 ~1.45cm
      // R5：去掉左右半频（"碎抖"来源）——左右/滚转与上下同频 ~1.2Hz，慢摆
      bobX = Math.cos(this.bobPhase) * GAIT.bobX * amp;
      bobRoll = Math.sin(this.bobPhase) * GAIT.bobRoll * amp;
    } else {
      this.bobPhase += dt * (5.4 + speed2 * 0.8) * (w > 0.02 ? 1 : 0.0);
      bobY = Math.sin(this.bobPhase * 2) * 0.021 * w;
      bobX = Math.cos(this.bobPhase) * 0.016 * w;
      bobRoll = Math.sin(this.bobPhase) * 0.006 * w;
    }

    // 呼吸：吸气略快、呼气略慢（不对称），看手机时变浅变慢（振幅 ≤ 平时 50%）
    const phoneIn = Math.max(0, Math.min(1, this.phoneIn || 0));
    let breatheY, breatheX;
    if (this.camCurves) {
      const baseW = 2 * Math.PI / 5.5;              // 5.5s 一个呼吸
      const inhaling = Math.sin(this.breathePhase) > 0; // 上升段 = 吸气，走得更快
      this.breathePhase += dt * baseW * (inhaling ? 1.35 : 0.85) * (1 - 0.25 * phoneIn);
      const ampB = 0.006 * (1 - 0.55 * phoneIn);    // 看手机时 45%
      breatheY = (0.5 - 0.5 * Math.cos(this.breathePhase)) * ampB;
      breatheX = Math.sin(this.breathePhase * 0.63 + 1.1) * 0.004 * (1 - 0.45 * phoneIn);
    } else {
      this.breathePhase += dt * 0.55;
      breatheY = Math.sin(this.breathePhase) * 0.006;
      breatheX = Math.sin(this.breathePhase * 0.63 + 1.1) * 0.004;
    }

    // ① R4 身体竖直弹簧（脚步/台阶/落地冲量都在这里；ζ≈0.99 临界阻尼 → 0.5s 收敛无回弹）
    const dtc = Math.min(dt, 0.05);
    const bodyMotion = this.bodyMotion;
    if (bodyMotion) {
      if (!this._physValid) bodyMotion.torsoYaw = this.yaw;
      const turn = Math.atan2(Math.sin(this.yaw - bodyMotion.torsoYaw), Math.cos(this.yaw - bodyMotion.torsoYaw));
      bodyMotion.torsoYaw += turn * -Math.expm1(-(5 + 5 * w) * dtc);
    }
    let rem = dtc;
    const SUB = 1 / 120;
    while (rem > 1e-6) {
      const h = Math.min(SUB, rem);
      this.dipVel += (-PHYS.bodyK * this.dip - PHYS.bodyC * this.dipVel) * h;
      this.dip += this.dipVel * h;
      rem -= h;
    }
    this.dip = clamp(this.dip, -PHYS.maxBodyOffset, 0.02);
    this.stepRollKick *= Math.exp(-7 * dt);   // 落脚滚转余震衰减

    let  nX = 0, nY = 0;
    if (!this.frozenHandheld) {
      const t = this.time;
      const amp = 1 + w * 0.6;
      // R3 降抖：手持噪声整体 -40%（原 0.0021/0.0018/0.0025/0.006/0.005）
      nX = smoothNoise(t * 0.37, 7.1) * 0.0034 * amp;
      nY = smoothNoise(t * 0.29, 8.3) * 0.0028 * amp;
    }

    // 转身滚转（质量感）：∝ 偏航角速度；R3 两段低通（目标 → turnRoll 状态 → roll），
    // 幅度降到 ~1.0°，起停更柔（不再"硬甩一下"），但仍与转身同步 = 保留"重"。
    // ② 身体滚转（转身滚转 + 侧向 lean）——身体姿态，最终交给相机臂/防抖
    const torsoYaw = bodyMotion?.torsoYaw ?? this.yaw;
    const lean = THREE.MathUtils.clamp(-(this.vel.x * Math.cos(torsoYaw) - this.vel.z * Math.sin(torsoYaw)) * 0.006, -0.02, 0.02);
    const rollTarget = bobRoll + lean + this.stepRollKick;
    const rollStepMax = TURN.rollRateMax * dt;
    const nextRoll = this.roll + (rollTarget - this.roll) * (1 - Math.exp(-TURN.rollSmooth * dt));
    this.roll = clamp(nextRoll, this.roll - rollStepMax, this.roll + rollStepMax);

    // ③ 弹簧相对随身体平移的参考点积分。起停和转弯通过惯性力驱动手臂。
    const shoulder = this._shoulder;
    const shoulderSide = bobX + breatheX;
    const shoulderX = bodyMotion ? shoulderSide * Math.cos(torsoYaw) : shoulderSide;
    const shoulderZ = bodyMotion ? -shoulderSide * Math.sin(torsoYaw) : 0;
    const shoulderY = bobY + breatheY + this.dip;
    if (dtc > 1e-6) {
      const blend = -Math.expm1(-PHYS.armAccelRate * dtc);
      this._bodyAcc.x += ((this.vel.x - this._prevVelX) / dtc - this._bodyAcc.x) * blend;
      this._bodyAcc.z += ((this.vel.z - this._prevVelZ) / dtc - this._bodyAcc.z) * blend;
    }
    this._prevVelX = this.vel.x; this._prevVelZ = this.vel.z;

    // ④ 肩→肘→手：按子步推进两段弹簧，阻尼取相邻节点的相对速度。
    const arm1 = this.arm1, arm2 = this.arm2, neck = this._neck;
    if (!this._physValid) {
      shoulder.x = arm1.x = arm2.x = shoulderX;
      shoulder.y = arm1.y = arm2.y = shoulderY;
      shoulder.z = arm1.z = arm2.z = shoulderZ;
      arm1.vx = arm1.vy = arm1.vz = arm2.vx = arm2.vy = arm2.vz = 0;
      if (bodyMotion) {
        neck.x = shoulderX;
        neck.y = shoulderY;
        neck.z = shoulderZ;
        neck.vx = neck.vy = neck.vz = 0;
      }
      this.stab.yaw = this._prevAimYaw = this.yaw;
      this.stab.pitch = this._prevAimPitch = this.pitch + (this.extraPitch || 0);
      this.stab.roll = this.roll;
      this.stab.px = shoulderX + nX; this.stab.py = shoulderY + nY; this.stab.pz = shoulderZ;
      this.stab.init = true;
      this._physValid = true;
    }
    this.arm1.vx += this._armImpX * 0.5; this.arm1.vz += this._armImpZ * 0.5;
    this.arm2.vx += this._armImpX; this.arm2.vz += this._armImpZ;
    this._armImpX = 0; this._armImpZ = 0;
    if (dtc > 0) {
      const steps = Math.ceil(dtc / PHYS.armMaxStep), step = dtc / steps;
      shoulder.vx = (shoulderX - shoulder.x) / dtc;
      shoulder.vy = (shoulderY - shoulder.y) / dtc;
      shoulder.vz = (shoulderZ - shoulder.z) / dtc;
      for (let index = 0; index < steps; index++) {
        shoulder.x += shoulder.vx * step;
        shoulder.y += shoulder.vy * step;
        shoulder.z += shoulder.vz * step;
        stepArm(arm1, shoulder, this._bodyAcc, PHYS.arm1Inertia, PHYS.arm1K, PHYS.arm1C, step);
        stepArm(arm2, arm1, this._bodyAcc, PHYS.arm2Inertia, PHYS.arm2K, PHYS.arm2C, step);
        if (bodyMotion) stepArm(neck, shoulder, this._bodyAcc, PHYS.neckInertia, PHYS.neckK, PHYS.neckC, step);
      }
      shoulder.x = shoulderX;
      shoulder.y = shoulderY;
      shoulder.z = shoulderZ;
    }
    const handX = arm2.x - shoulderX, handY = arm2.y - shoulderY, handZ = arm2.z - shoulderZ;
    const lagScale = (1 - PHYS.shoulderCarry) / Math.hypot(1, Math.hypot(handX, handY, handZ) / PHYS.armMaxLag);
    const lagX = handX * lagScale, lagY = handY * lagScale, lagZ = handZ * lagScale;
    this._armLag = Math.hypot(lagX, lagY, lagZ);
    const offsetX = (bodyMotion ? neck.x : shoulderX + lagX) + nX;
    const offsetY = (bodyMotion ? neck.y : shoulderY + lagY) + nY;
    const offsetZ = bodyMotion ? neck.z : lagZ;

    // 鼠标朝向直接驱动视线。手持运动留在身体位移和步态滚转。
    const extraPitch = clamp(Number.isFinite(this.extraPitch) ? this.extraPitch : 0, -0.7, 0.7);
    const rawYaw = this.yaw;
    const rawPitch = this.pitch + extraPitch;
    const rawRoll = this.roll;

    // ⑥ 数字防抖只处理手持残差与滚转，身体平移在输出端直接合成。
    const kR = 1 - Math.exp(-2 * Math.PI * PHYS.stabHz * dtc);
    const kP = 1 - Math.exp(-2 * Math.PI * PHYS.stabHz * 0.6 * dtc);
    this.stab.roll += (rawRoll - this.stab.roll) * kR;
    this.stab.px += (offsetX - this.stab.px) * kP;
    this.stab.py += (offsetY - this.stab.py) * kP;
    this.stab.pz += (offsetZ - this.stab.pz) * kP;
    if (this.camCurves && lookDt > 0) {
      // Mouse deltas describe motion across an interval. Integrate the line
      // between aim samples so alternating short/long frames don't pump yaw.
      const blend = -Math.expm1(-lookDt / PHYS.lookResponse);
      const ramp = 1 - blend * PHYS.lookResponse / lookDt;
      this.stab.yaw += (this._prevAimYaw - this.stab.yaw) * blend + (rawYaw - this._prevAimYaw) * (mouseX ? ramp : blend);
      this.stab.pitch += (this._prevAimPitch - this.stab.pitch) * blend + (rawPitch - this._prevAimPitch) * (mouseY ? ramp : blend);
    } else {
      this.stab.yaw = rawYaw;
      this.stab.pitch = rawPitch;
    }
    this._prevAimYaw = rawYaw;
    this._prevAimPitch = rawPitch;
    const outYaw = this.stab.yaw;
    const outPitch = this.stab.pitch;
    const outRoll = this.stab.roll + PHYS.stabRotResidual * (rawRoll - this.stab.roll);
    const outX = this.pos.x + this.stab.px + PHYS.stabPosResidual * (offsetX - this.stab.px);
    const outY = this.viewFeet + this.eyeHeight + (this.fallOffset || 0) + 0.02
      + PHYS.verticalSwayGain * (this.stab.py + PHYS.stabPosResidual * (offsetY - this.stab.py));
    const outZ = this.pos.z + this.stab.pz + PHYS.stabPosResidual * (offsetZ - this.stab.pz);
    let neckX = 0, neckY = 0, neckZ = 0;
    if (bodyMotion) {
      bodyMotion.headYaw = outYaw;
      bodyMotion.headPitch = outPitch;
      bodyMotion.roll = this.roll;
      bodyMotion.origin.set(this.pos.x, this.viewFeet + this.eyeHeight + (this.fallOffset || 0) + 0.02, this.pos.z);
      bodyMotion.wristSway.set(shoulderX + lagX, shoulderY + lagY, shoulderZ + lagZ);
      const pitchCos = Math.cos(outPitch);
      neckX = PHYS.eyeLever * (Math.sin(bodyMotion.torsoYaw) - Math.sin(outYaw) * pitchCos);
      neckY = PHYS.eyeLever * Math.sin(outPitch);
      neckZ = PHYS.eyeLever * (Math.cos(bodyMotion.torsoYaw) - Math.cos(outYaw) * pitchCos);
      bodyMotion.eyeShift.set(neckX, neckY, neckZ);
    }

    this._debugBob = { x: bobX, y: bobY, roll: bobRoll, breatheY, breatheX, step: this.stepImpulse, walk: w };
    this._phys = {
      bodyOffY: this.dip, armLag: this._armLag,
      rawYaw, outYaw, rawPitch, outPitch, rawRoll, outRoll,
      stabResidual: PHYS.stabRotResidual,
      bodyVelX: this.vel.x, bodyVelZ: this.vel.z,
    };
    this.camera.position.set(outX + neckX, outY + neckY, outZ + neckZ);
    this.camera.rotation.set(outPitch, outYaw, outRoll);
  }
}
