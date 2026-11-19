// 第一幕 · 灰影行人系统（重写版 2026-11-17，替代旧 shadows.js 的职责）
//
// 职责
//   · 走廊里迎面走来的**灰色模糊影子**（低对比、软边、3 层错位剪影 = 1 个 draw call）；
//   · 只在走廊生成、沿 ±X 对向行走；玩家站定会被绕开，玩家移动才可能撞上；
//   · 撞人只产出**事件**（不惩罚：不扣电/不减速/不摔倒/不触发 trip），编排交给 impact.js；
//   · t≥66s（电量 <10%）不再生成（导演会调 setSpawnEnabled(false)，本模块按 ctx.t 兜底）。
//
// 接口（契约 §8）
//   new Pedestrians({ scene, world, player, camera, seed?, enabled? })
//   update(dt, ctx)            → 本帧撞击事件数组 [{ anchor:{x,y,z}, intensity, pedId, ped }]
//                                无撞击时返回**共享空数组**（热路径零分配，请勿跨帧保留返回值）
//                                ctx = { t?, tripActive?, phase?, paused? }（可选，缺省用内部模拟时间）
//   setSpawnEnabled(bool)      → 时间轴开关；false 时停止生成 + 现有行人淡出（DRAIN_FADE 秒）
//   setEnabled(bool)           → 调试/`?actors=0` 总开关（同样淡出，不再判定）
//   fadeAll(sec)               → 手动淡出所有（阻挡/过场/摔倒用）
//   snapshot()                 → { count, impacts, nearest, spawns, spawnEnabled, enabled, t }
//   forceSpawn({dx,lane,dir,speed,height}) → 测试/取证用固定行人；dispose()
//
// 不变量
//   1. 撞人**绝不**触发 trip / 剧情：本文件不 import trip/director/narrative，也不写任何剧情状态；
//   2. 楼梯段 / 井道 / 平台：不生成、不判定（世界 isOnStairs + 走廊几何双门禁）；
//   3. 撞人判据唯一：`impactGate()`（纯函数导出，node 可测），同层 + 走廊 + 视线不遮挡 + 相对接近 >1.5m/s；
//   4. **玩家站定 60s → 0 撞**：实际位移速度低通 < 0.5m/s 时门禁直接拒绝（U12）；
//   5. 确定性：所有随机走 `mulberry32(seed)`；同一个 seed + 同一串输入 → 同一个结果（可 seek 复现）；
//   6. 热路径（无撞击帧）零分配：行人对象在构造时预分配；事件数组复用；判据用整数码不用对象。
//
// 调试开关：`?actors=0` 关闭整体（由 App 传 enabled:false，本模块只认构造参数）。
import * as THREE from 'three';
import { MEDIUM } from '../render/fog.js';
import { clamp, clamp01, damp } from '../core/math.js';
import { mulberry32 } from '../core/rng.js';
import {
  CORRIDOR_Z, CORRIDOR_HALF, CORRIDOR_SAFE, FLOOR_H, STAIR_Z_MIN, floorYOf,
} from './corridorGate.js';

// ---------------------------------------------------------------- 参数（唯一来源）
export const PED = Object.freeze({
  MAX: 6,                       // 同屏上限
  PARTICLES: 1536,
  INK_PER_SAMPLE: 84,
  TRAIL_SEGS: 18,               // 残影曲线采样点（沿脊柱/历史位置）
  TRAIL_DT: 0.073,
  TRAIL_LIFE: 1.30,
  POINT_MIN: 0.037,
  POINT_MAX: 0.168,
  RADIUS: 0.22,                 // 灰影碰撞半径
  PLAYER_RADIUS: 0.33,          // 玩家碰撞半径
  IMPACT_DIST: 0.61,            // 0.33 + 0.22 + 余量（走廊门禁的第三道）
  LANE_MAX: CORRIDOR_SAFE,      // 横向车道 ±0.95（走廊净宽 ±1.55，两侧留 0.6m 给墙/门）
  WALK_MIN: 1.0,                // 行走速度下限（< MIN_CLOSING_SPEED，保证"灰影自己走过来"撞不了人）
  WALK_MAX: 1.35,
  SPAWN_MIN: 16,                // 生成距离（玩家前方/后方沿走廊）
  SPAWN_MAX: 30,
  SPAWN_GAP_MIN: 1.5,           // 两次生成间隔
  SPAWN_GAP_MAX: 3.5,
  DESPAWN_DIST: 44,             // 走远淡出
  HEIGHT_MIN: 1.65,             // 成人体型
  HEIGHT_MAX: 1.85,
  HEAD_RATIO: 0.92,             // 头部锚点 = feetY + height * 0.92（PD-07）
  FEET_TOL: 0.35,               // 站在本层地面上的高度容差（> 即视为踩在梯段上）
  SAME_FLOOR_TOL: 0.5,          // 同层判定
  PLAYER_MOVE_SPEED: 0.5,       // 玩家实际位移速度阈值（U12：站定/顶墙不算移动）
  MIN_CLOSING_SPEED: 1.5,       // 相对接近速度阈值（契约：>1.5 m/s 才撞）
  PED_IMPACT_CD: 2.0,           // 同一行人 2s 内不重复出事件（impact.js 再兜一层）
  DRAIN_T: 66,                  // t≥66s（电量≈10%）停生成（director 是真相，这里兜底）
  DRAIN_FADE: 3.0,              // 停生成后已有行人的淡出时长
  STAIR_FADE: 0.5,              // 玩家进楼梯区时整体淡出
  AVOID_RADIUS: 5.5,            // 玩家静止时开始让道的纵向距离
  AVOID_LANE: 0.78,             // 让道横向偏移（"绕开"的观感）
  NEAR_FADE_IN: 0.50,           // 离相机 <0.50m 开始淡出（避免贴脸时整屏被剪影糊住）
  NEAR_FADE_FULL: 1.40,         // 到 1.40m 完全可见
});

export const SEED = 0x51a7;     // 旧实现同一个种子，保证"同 seed 同结果"

// Round5 用户 2：每个粒子锚定到**人体骨架局部坐标**（不是世界坐标散点）。
// body local 坐标：X = 前进方向（世界 ±X × ped.dir）、Y = 身高归一化 0..1、Z = 侧向；
// 单位统一为"身高归一化"（乘 ped.height 得米）。骨骼端点每帧由步态相位纯函数求出。
const J = Object.freeze({
  HIP_C: 0, CHEST: 1, NECK: 2, HEAD: 3,
  HIP_L: 4, KNEE_L: 5, ANKLE_L: 6,
  HIP_R: 7, KNEE_R: 8, ANKLE_R: 9,
  SHO_L: 10, ELB_L: 11, HAND_L: 12,
  SHO_R: 13, ELB_R: 14, HAND_R: 15,
});
const JOINT_N = 16;
const JOINT_BUF_LEN = JOINT_N * 3;
// 骨骼段（粒子按 t∈[0,1] 在 A→B 段上分布）
const BONES = Object.freeze([
  [J.HIP_C, J.CHEST], [J.CHEST, J.NECK], [J.NECK, J.HEAD],
  [J.HIP_L, J.KNEE_L], [J.KNEE_L, J.ANKLE_L],
  [J.HIP_R, J.KNEE_R], [J.KNEE_R, J.ANKLE_R],
  [J.SHO_L, J.ELB_L], [J.ELB_L, J.HAND_L],
  [J.SHO_R, J.ELB_R], [J.ELB_R, J.HAND_R],
]);
// 骨骼段注册表（供单测/调试读取）
export const BODY_BONES = Object.freeze(BONES.map((b) => Object.freeze([b[0], b[1]])));
export const BODY_JOINTS = Object.freeze({ ...J });

// ---------------------------------------------------------------- 撞人判据（纯函数，唯一裁决点）
export const GATE = Object.freeze({
  OK: 0,
  MISSING: 1,
  ON_STAIRS: 2,
  PLAYER_NOT_CORRIDOR: 3,
  PED_NOT_CORRIDOR: 4,
  DIFFERENT_FLOOR: 5,
  TOO_FAR: 6,
  LOS_BLOCKED: 7,
  PLAYER_IDLE: 8,
  CLOSING_TOO_SLOW: 9,
});
export const GATE_REASONS = Object.freeze([
  'ok', 'missing', 'on-stairs', 'player-not-corridor', 'ped-not-corridor',
  'different-floor', 'too-far', 'line-of-sight-blocked', 'player-idle', 'closing-too-slow',
]);

export function inCorridorZ(z) {
  return Number.isFinite(z) && Math.abs(z - CORRIDOR_Z) < CORRIDOR_HALF;
}

/** 玩家是否站在走廊地面（z 在走廊带内，且脚踩本层地面） */
export function playerOnCorridorGround(player) {
  if (!player || !player.pos) return false;
  const feet = Number.isFinite(player.feet) ? player.feet : player.pos.y;
  return inCorridorZ(player.pos.z) && Math.abs(feet - floorYOf(player.pos.y)) < PED.FEET_TOL;
}

/** 玩家是否在楼梯间 / 平台 / 梯段 / 墙外 —— 此时任何灰影都不该产生 impact */
export function playerInStairZone(player) {
  if (!player || !player.pos) return true;
  const feet = Number.isFinite(player.feet) ? player.feet : player.pos.y;
  if (player.pos.z >= STAIR_Z_MIN) return true;                    // 楼梯间/平台（走廊北墙以外）
  if (player.pos.z <= CORRIDOR_Z - CORRIDOR_HALF) return true;     // 南侧墙外/窗台
  if (Math.abs(feet - floorYOf(player.pos.y)) > PED.FEET_TOL) return true;  // 正踩在梯段/台阶上
  return false;
}

/** 灰影是否在走廊车道上（它们只能沿走廊 ±X 走，不能进楼梯间） */
export function pedOnCorridorGround(ped) {
  return !!ped && Number.isFinite(ped.z) && Math.abs(ped.z - CORRIDOR_Z) <= PED.LANE_MAX + 0.15;
}

/** 头部锚点高度（PD-07：feetY + height * 0.92） */
export function headAnchorY(feetY, height) {
  const h = Number.isFinite(height) ? height : 1.7;
  return (Number.isFinite(feetY) ? feetY : 0) + h * PED.HEAD_RATIO;
}

/** 头部锚点（世界坐标；只在撞击/调试路径分配，不在每帧热路径） */
export function headAnchor(ped) {
  return { x: ped.x, y: headAnchorY(ped.feetY, ped.height), z: ped.z };
}

/** 写入已有向量（零分配版） */
export function writeHeadAnchor(out, ped) {
  out.x = ped.x;
  out.y = headAnchorY(ped.feetY, ped.height);
  out.z = ped.z;
  return out;
}

/**
 * 撞人门禁（纯函数，整数码；位置参数避免热路径分配）。
 * @param {object} player {pos:{x,y,z}, feet}
 * @param {object} ped    {x,z,feetY}
 * @param {number} dist   水平距离
 * @param {number} playerActualSpeed 玩家**实际位移**速度（低通；U12：顶着墙不算）
 * @param {number} closingSpeed      相对接近速度（(灰影速度 - 玩家速度)·(灰影→玩家)）
 * @param {boolean} blocked          玩家↔灰影之间是否有 solid collider 阻挡
 * @param {boolean} onStairs         世界 isOnStairs 判定（双方任一为真即拒绝）
 * @returns {number} GATE 码
 */
export function impactGate(player, ped, dist, playerActualSpeed, closingSpeed, blocked, onStairs) {
  if (!player || !player.pos || !ped) return GATE.MISSING;
  // 楼梯段/井道优先：不生成、也绝不判定（用户 U7）
  if (onStairs || playerInStairZone(player)) return GATE.ON_STAIRS;
  if (!playerOnCorridorGround(player)) return GATE.PLAYER_NOT_CORRIDOR;
  if (!pedOnCorridorGround(ped)) return GATE.PED_NOT_CORRIDOR;
  if (Math.abs((player.feet ?? player.pos.y) - ped.feetY) >= PED.SAME_FLOOR_TOL) return GATE.DIFFERENT_FLOOR;
  if (!(dist < PED.IMPACT_DIST)) return GATE.TOO_FAR;
  // 视线优先：被墙/门/柱子挡住 → 不管速度如何都不算撞（"没看见人影也被撞"的修复）
  if (blocked) return GATE.LOS_BLOCKED;
  // U12：站定 / 顶着墙原地用力 → 都不算玩家主动撞
  if (!(playerActualSpeed > PED.PLAYER_MOVE_SPEED)) return GATE.PLAYER_IDLE;
  // 契约：相对接近速度 >1.5m/s（灰影自己走过来只算擦肩；灰影速度上限 1.35 < 1.5）
  if (!(closingSpeed > PED.MIN_CLOSING_SPEED)) return GATE.CLOSING_TOO_SLOW;
  return GATE.OK;
}

const EMPTY_EVENTS = Object.freeze([]);

// ---------------------------------------------------------------- 行人对象（构造时预分配）
function mkPed(id) {
  return {
    id, active: false,
    x: 0, z: 0, feetY: 0, floor: 0, dir: 1, speed: 1.1,
    lane: 0, baseLane: 0, laneTarget: 0, height: 1.7,
    alpha: 0, fading: false, fadeFrom: 0, fadeT: 0, fadeDur: 0.3,
    stride: 0, seed: 0.5, age: 0, turnCd: 0, hitCd: 0,
    // 曲线残影：环形缓冲 [x,z,feetY,height,t] × TRAIL_SEGS（构造时一次性分配）
    trail: new Float32Array(PED.TRAIL_SEGS * 5),
    trailHead: 0, trailCount: 0, trailTimer: 0,
  };
}

const POINT_VERT = /* glsl */`
  attribute vec4 aBinding, aInk;
  uniform vec4 uOrigin[6], uJoint[96];
  uniform float uTime, uViewScale;
  ${MEDIUM}
  varying float vAlpha, vAngle, vWidth;
  void main() {
    int slot=int(aBinding.x);
    vec4 body=uOrigin[slot];
    if (body.w <= .001) {
      gl_Position=vec4(2.,2.,2.,1.);
      gl_PointSize=1.;
      return;
    }
    int index=slot*16;
    vec4 root=uJoint[index];
    vec3 frame=uJoint[index+int(aBinding.y)].xyz;
    vec3 local=mix(frame,uJoint[index+int(aBinding.z)].xyz,aBinding.w)+position;
    float phase=aInk.y;
    float time=uTime*(.9+fract(phase*.83));
    local += vec3(sin(time+phase),cos(1.3*time+phase*1.8),sin(time*.83+phase*.65))*.027;
    local *= abs(root.w);
    vec3 center=body.xyz+vec3(local.x*sign(root.w),local.y,local.z);
    vec4 view=modelViewMatrix*vec4(center,1.);
    gl_Position=projectionMatrix*view;
    float size=aInk.x*uViewScale/max(.35,-view.z);
    gl_PointSize=clamp(size,1.3,64.);
    vAlpha=body.w*aInk.z*smoothstep(.16,1.2,size);
    vAlpha *= pathTransmission(cameraPosition,center);
    vAngle=phase;
    vWidth=mix(.55,1.,aInk.w);
  }
`;

const INK_VERT = /* glsl */`
  attribute vec4 aStroke;
  uniform vec4 uTrail[108];
  uniform float uOpacity[6];
  uniform float uViewScale;
  ${MEDIUM}
  varying float vAlpha, vAngle, vWidth;
  void main() {
    vec4 source=uTrail[int(aStroke.x)];
    float age=source.w;
    if (age >= 1.) {
      gl_Position=vec4(2.,2.,2.,1.);
      gl_PointSize=1.;
      return;
    }
    float phase=aStroke.y;
    vec3 motion=vec3(sin(phase+age*3.1),cos(phase*1.4+age),sin(phase*2.1-age))*age;
    vec4 view=modelViewMatrix*vec4(source.xyz+position*(1.+age*.78)+motion*vec3(.33,.17,.29),1.);
    gl_Position=projectionMatrix*view;
    float size=(aStroke.z+age*.10)*uViewScale/max(.35,-view.z);
    gl_PointSize=clamp(size,1.1,58.);
    vAlpha=uOpacity[int(aStroke.x)/18]*(1.-age)*(1.-age)*aStroke.w*smoothstep(.12,1.,size);
    vAlpha *= pathTransmission(cameraPosition,source.xyz);
    vAngle=phase*.22+age*.24-.33;
    vWidth=mix(.16,.38,age);
  }
`;

const SPLAT_FRAG = /* glsl */`
  precision highp float;
  uniform vec3 uColor;
  uniform sampler2D tSceneDepth;
  varying float vAlpha, vAngle, vWidth;
  void main() {
    vec2 p=gl_PointCoord-.5;
    float co=cos(vAngle), si=sin(vAngle);
    p=mat2(co,-si,si,co)*p;
    float edge=length(vec2(p.x,p.y/vWidth));
    float feather=1.-smoothstep(.06,.49,edge);
    float fibers=.82+.18*sin(p.y*27.+p.x*9.+vAngle);
    float alpha=feather*feather*fibers*vAlpha;
    if (alpha < .002) discard;
    if (gl_FragCoord.z > texelFetch(tSceneDepth,ivec2(gl_FragCoord.xy),0).r) discard;
    gl_FragColor=vec4(uColor,alpha);
  }
`;

export class Pedestrians {
  /**
   * @param {object} deps
   *  scene/camera/world/player  行人与世界；scene 为空 → 无渲染（纯逻辑 / node 测试）
   *  seed   确定性随机种子（默认 SEED）
   *  enabled 总开关（?actors=0）
   *  onImpact 可选同步回调（旧接线兼容；新接线用 update 返回值）
   */
  constructor({
    scene = null, camera = null, world = null, player = null,
    seed = SEED, enabled = true, onImpact = null, allowHeadless = false,
  } = {}) {
    this.scene = scene;
    this.camera = camera;
    this.world = world;
    this.player = player;
    this.onImpact = typeof onImpact === 'function' ? onImpact : null;

    this.seed = seed >>> 0;
    this.enabled = enabled !== false;
    this.spawnEnabled = true;
    this.autoSpawn = true;

    this.peds = new Array(PED.MAX);
    for (let i = 0; i < PED.MAX; i++) this.peds[i] = mkPed(i);

    this._rng = mulberry32(this.seed);
    this._spawnT = 1.2;
    this._t = 0;                       // 内部模拟时间（不推进剧情，只服务本模块计时/兜底）
    this._actualSpeed = 0;
    this._prevPX = null;
    this._prevPZ = null;
    this._playerOnStairs = false;
    this._playerCorridor = false;
    this._camPos = new THREE.Vector3();
    this._writeVec = { x: 0, y: 0, z: 0 };

    // 复用的事件数组（热路径零分配；契约：返回值只在**本帧**有效）
    this._frameEvents = [];
    // 复用的"被拒绝"调试对象（不逐帧分配）
    this.lastBlocked = { code: -1, reason: 'none', ped: -1, dist: 0, closing: 0, actual: 0 };

    this.stats = { spawns: 0, impacts: 0, peds: 0 };
    this.lastImpact = null;
    // 渲染资源（节点/单测环境可为空：scene=null 或 THREE 不可用）
    this._mesh = null;
    this._points = null;
    this._trailMesh = null;
    this._pointMat = null;
    this._trailMat = null;
    this._pbase = [];
    this._ptype = [];
    this._pphase = [];
    this._pdens = [];
    this._pbind = [];              // 每粒子骨骼绑定：{boneA,boneB,t,jit,phase,size,dens,reg}
    this._jointBuf = new Float32Array(JOINT_BUF_LEN);   // 每帧复用（零分配）
    this._viewportH = 720;
    this._inkSample = { x: 0, z: 0, feet: 0, h: 1.7, t: 0 };

    this._canBuild = this.scene && typeof THREE !== 'undefined';
    if (this._canBuild && (typeof document !== 'undefined' || allowHeadless)) this._buildMesh();
  }

  // ---------------------------------------------------------------- 渲染资源
  _buildMesh() {
    // ---- ① 人形粒子云（确定性分布：同 seed 同形态，不依赖生成顺序）
    this._pbase = [];
    this._ptype = [];
    this._pphase = [];
    this._pdens = [];
    for (let i = 0; i < PED.MAX; i++) {
      const rng = mulberry32((this.seed ^ ((i + 1) * 0x9e3779b9)) >>> 0);
      const base = new Float32Array(PED.PARTICLES * 4);   // 静止局部位置(debug/确定性) + size
      const type = new Uint8Array(PED.PARTICLES);
      const phase = new Float32Array(PED.PARTICLES);
      const dens = new Float32Array(PED.PARTICLES);
      const boneA = new Uint8Array(PED.PARTICLES);
      const boneB = new Uint8Array(PED.PARTICLES);
      const tArr = new Float32Array(PED.PARTICLES);
      const jit = new Float32Array(PED.PARTICLES * 3);   // 骨骼段径向抖动（body local）
      const sizes = new Float32Array(PED.PARTICLES);      // 每粒子世界尺寸（独立数组，避免 strided subarray 陷阱）
      for (let k = 0; k < PED.PARTICLES; k++) {
        const r = rng();
        const o = k * 4;
        let bone = 0, t = 0, reg = 1, jx = 0, jy = 0, jz = 0, size;
        if (r < 0.12) {                                   // 头（颈→头 段 + 球形抖动）
          bone = 2; t = 0.15 + rng() * 0.85; reg = 0;
          const th = rng() * Math.PI * 2;
          const ph = Math.acos(2 * rng() - 1);
          const rr = Math.cbrt(rng()) * 0.052;
          jx = Math.sin(ph) * Math.cos(th) * rr * 0.95;
          jy = Math.cos(ph) * rr * 0.9;
          jz = Math.sin(ph) * Math.sin(th) * rr * 0.85;
          size = (PED.POINT_MIN + rng() * (PED.POINT_MAX - PED.POINT_MIN)) * 1.18;
        } else if (r < 0.58) {                            // 躯干（髋→胸→颈；椭球抖动）
          bone = rng() < 0.55 ? 0 : 1;
          t = rng(); reg = 1;
          const th = rng() * Math.PI * 2;
          const ph = Math.acos(2 * rng() - 1);
          const rr = Math.cbrt(rng());
          jx = Math.sin(ph) * Math.cos(th) * 0.075 * rr;
          jy = Math.cos(ph) * 0.02 * rr;
          jz = Math.sin(ph) * Math.sin(th) * 0.058 * rr;
          size = PED.POINT_MIN + rng() * (PED.POINT_MAX - PED.POINT_MIN);
        } else if (r < 0.88) {                            // 腿（大腿/小腿段，左右各半）
          const left = rng() < 0.5;
          const thigh = rng() < 0.55;
          bone = left ? (thigh ? 3 : 4) : (thigh ? 5 : 6);
          t = 0.08 + rng() * 0.84; reg = 2;
          jx = (rng() - 0.5) * 0.030;
          jy = (rng() - 0.5) * 0.020;
          jz = (rng() - 0.5) * 0.042;
          size = (PED.POINT_MIN + rng() * (PED.POINT_MAX - PED.POINT_MIN)) * 0.84;
        } else {                                          // 臂（上臂/前臂段）
          const left = rng() < 0.5;
          const upper = rng() < 0.55;
          bone = left ? (upper ? 7 : 8) : (upper ? 9 : 10);
          t = 0.10 + rng() * 0.80; reg = 3;
          jx = (rng() - 0.5) * 0.022;
          jy = (rng() - 0.5) * 0.016;
          jz = (rng() - 0.5) * 0.030;
          size = (PED.POINT_MIN + rng() * (PED.POINT_MAX - PED.POINT_MIN)) * 0.72;
        }
        const seg = BONES[bone];
        boneA[k] = seg[0];
        boneB[k] = seg[1];
        tArr[k] = t;
        const jo = k * 3;
        jit[jo] = jx; jit[jo + 1] = jy; jit[jo + 2] = jz;
        // 静止局部位置（≈骨段中点 + 抖动；确定性、供 debug/旧断言）
        base[o] = jx + (rng() - 0.5) * 0.02;
        base[o + 1] = 0.05 + 0.9 * rng();
        base[o + 2] = jz + (rng() - 0.5) * 0.02;
        base[o + 3] = size;
        sizes[k] = size;
        type[k] = reg === 0 ? 0 : (reg === 1 ? 1 : (reg === 2 ? 2 : 3));
        phase[k] = rng() * Math.PI * 2;
        dens[k] = 0.72 + 0.28 * rng();
      }
      this._pbase.push(base);
      this._ptype.push(type);
      this._pphase.push(phase);
      this._pdens.push(dens);
      this._pbind.push({ boneA, boneB, t: tArr, jit, phase, size: sizes, dens });
    }

    const maxPts = PED.MAX * PED.PARTICLES;
    const geometry = new THREE.BufferGeometry();
    const offset = new Float32Array(maxPts*3);
    const binding = new Float32Array(maxPts*4);
    const ink = new Float32Array(maxPts*4);
    for (let slot = 0; slot < PED.MAX; slot++) {
      const bind = this._pbind[slot];
      offset.set(bind.jit, slot * PED.PARTICLES * 3);
      for (let part = 0; part < PED.PARTICLES; part++) {
        const index = (slot * PED.PARTICLES + part) * 4;
        binding.set([slot, bind.boneA[part], bind.boneB[part], bind.t[part]], index);
        ink.set([bind.size[part], bind.phase[part], .21 * bind.dens[part], bind.dens[part]], index);
      }
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(offset,3));
    geometry.setAttribute('aBinding', new THREE.BufferAttribute(binding,4));
    geometry.setAttribute('aInk', new THREE.BufferAttribute(ink,4));
    this._pointMat = new THREE.ShaderMaterial({
      vertexShader: POINT_VERT, fragmentShader: SPLAT_FRAG,
      uniforms: {
        uMedium: { value: new THREE.Vector3() },
        tSceneDepth: { value: null },
        uColor: { value: new THREE.Color('#30303a') },
        uOrigin: { value: Array.from({ length: PED.MAX }, () => new THREE.Vector4()) },
        uJoint: { value: Array.from({ length: PED.MAX * JOINT_N }, () => new THREE.Vector4()) },
        uTime: { value: 0 }, uViewScale: { value: 1 },
      },
      transparent: true, depthWrite: false, depthTest: true, toneMapped: false,
    });
    this._points = new THREE.Points(geometry, this._pointMat);
    this._points.frustumCulled = false;
    this._points.renderOrder = 2;
    this.scene.add(this._points);

    const samples = PED.MAX * PED.TRAIL_SEGS;
    const strokes = samples * PED.INK_PER_SAMPLE;
    const trail = new THREE.BufferGeometry();
    const offsets = new Float32Array(strokes*3), brush = new Float32Array(strokes*4);
    const rng = mulberry32(this.seed ^ 0xd2b12037);
    for (let i = 0; i < strokes; i++) {
      const angle = rng() * 6.2831853, radial = Math.sqrt(rng());
      offsets.set([Math.cos(angle)*radial*.28, (rng()-.5)*1.15, Math.sin(angle)*radial*.25],i*3);
      brush.set([Math.floor(i / PED.INK_PER_SAMPLE),angle,.14+.35*rng(),.10+.14*rng()],i*4);
    }
    trail.setAttribute('position',new THREE.BufferAttribute(offsets,3));
    trail.setAttribute('aStroke',new THREE.BufferAttribute(brush,4));
    this._trailMat = new THREE.ShaderMaterial({
      vertexShader: INK_VERT, fragmentShader: SPLAT_FRAG,
      uniforms: {
        uMedium: { value: new THREE.Vector3() },
        tSceneDepth: { value: null },
        uColor: { value: new THREE.Color('#3f3940') },
        uTrail: { value: Array.from({ length: samples }, () => new THREE.Vector4(0,0,0,1)) },
        uOpacity: { value: new Float32Array(PED.MAX) },
        uViewScale: { value: 1 },
      },
      transparent: true, depthWrite: false, depthTest: true, toneMapped: false,
    });
    this._trailMesh = new THREE.Points(trail, this._trailMat);
    this._trailMesh.frustumCulled = false;
    this._trailMesh.renderOrder = 1;
    this.scene.add(this._trailMesh);
    this._mesh = this._points;
  }

  get mesh() { return this._points; }
  get trailMesh() { return this._trailMesh; }

  /** 集成方可选：告诉粒子真实视口高度（默认 720），只影响点精灵像素尺寸 */
  setViewportHeight(h) {
    if (Number.isFinite(h) && h > 0) this._viewportH = h;
  }

  // ---------------------------------------------------------------- 世界查询（全部容错降级）
  _worldIsStairs(x, z, feet) {
    const w = this.world;
    if (!w || typeof w.isOnStairs !== 'function') return false;
    try { return !!w.isOnStairs(x, z, feet); } catch (e) { return false; }
  }

  _collidersNear(x, y, z) {
    const w = this.world;
    if (!w || typeof w.collidersNear !== 'function') return null;
    try { return w.collidersNear(x, y, z); } catch (e) { return null; }
  }

  /** 走廊 z 处是否有可站立的地板（只允许在走廊 chunk 生成） */
  _corridorWalkableAt(x, feet) {
    const near = this._collidersNear(x, feet + 0.3, CORRIDOR_Z);
    if (!near) return true;   // 世界接口缺失 → 不阻塞生成（node/单测环境）
    for (let i = 0; i < near.length; i++) {
      const c = near[i];
      if (c && c.walk && Math.abs(c.maxY - feet) < 0.25) return true;
    }
    return false;
  }

  /** 前方是否有墙 / 脚下是否断桥（决定掉头） */
  _blockedAhead(x, z, feet, dir) {
    const near = this._collidersNear(x + dir * 0.95, feet + 1.0, z);
    if (near) {
      for (let i = 0; i < near.length; i++) {
        const c = near[i];
        if (!c || !c.solid) continue;
        if (c.maxY < feet + 0.45) continue;
        if (c.minY > feet + 1.85) continue;
        if (c.maxZ < z - 0.35 || c.minZ > z + 0.35) continue;
        return true;
      }
    }
    const under = this._collidersNear(x + dir * 1.2, feet + 0.2, z);
    if (!under) return false;
    for (let i = 0; i < under.length; i++) {
      const c = under[i];
      if (c && c.walk && Math.abs(c.maxY - feet) < 0.25) return false;
    }
    return true;
  }

  /** 玩家↔灰影之间是否有 solid collider 阻挡（视线门禁） */
  _losBlocked(p, ped) {
    const w = this.world;
    if (!w || typeof w.segmentBlocked !== 'function') return false;
    const eyeY = (Number.isFinite(p.feet) ? p.feet : p.pos.y) + 1.15;
    try {
      return !!w.segmentBlocked(p.pos.x, eyeY, p.pos.z, ped.x, ped.feetY + 1.05, ped.z);
    } catch (e) { return false; }
  }

  // ---------------------------------------------------------------- 玩家速度（U12 核心）
  _updateActualSpeed(p, d) {
    if (!p || !p.pos) {
      this._actualSpeed = 0;
      this._prevPX = null;
      this._prevPZ = null;
      return;
    }
    if (this._prevPX === null || !(d > 0)) {
      this._prevPX = p.pos.x;
      this._prevPZ = p.pos.z;
      this._actualSpeed = 0;
      return;
    }
    const inst = Math.hypot(p.pos.x - this._prevPX, p.pos.z - this._prevPZ) / d;
    this._actualSpeed = damp(this._actualSpeed, Number.isFinite(inst) ? inst : 0, 8, d);
    this._prevPX = p.pos.x;
    this._prevPZ = p.pos.z;
  }

  // ---------------------------------------------------------------- 生成
  _freePed() {
    for (let i = 0; i < PED.MAX; i++) {
      if (!this.peds[i].active) return this.peds[i];
    }
    return null;
  }

  _countActive() {
    let n = 0;
    for (let i = 0; i < PED.MAX; i++) if (this.peds[i].active) n++;
    return n;
  }

  _spawnOne() {
    const p = this.player;
    if (!p || !p.pos) return false;
    const feet = floorYOf(p.pos.y);
    if (Math.abs(p.feet - feet) > PED.FEET_TOL) return false;   // 玩家不在地面（梯段上）不生成
    const ped = this._freePed();
    if (!ped) return false;

    const side = this._rng() < 0.5 ? -1 : 1;
    const dist = PED.SPAWN_MIN + this._rng() * (PED.SPAWN_MAX - PED.SPAWN_MIN);
    const x = p.pos.x + side * dist;
    const lane = (this._rng() * 2 - 1) * PED.LANE_MAX;
    const z = CORRIDOR_Z + lane;
    const facingPlayer = this._rng() < 0.7;
    const dir = facingPlayer ? -side : side;      // 朝玩家走 = 往玩家方向

    // 只在走廊：脚下有地板 + 不是楼梯 chunk（平台/梯段/井道都算）+ 前方可走
    if (!this._corridorWalkableAt(x, feet)) return false;
    if (this._worldIsStairs(x, z, feet)) return false;
    if (this._blockedAhead(x, z, feet, dir)) return false;

    ped.active = true;
    ped.x = x;
    ped.z = z;
    ped.feetY = feet;
    ped.floor = Math.round(feet / FLOOR_H);
    ped.dir = dir;
    ped.baseLane = lane;
    ped.lane = lane;
    ped.laneTarget = lane;
    ped.speed = PED.WALK_MIN + this._rng() * (PED.WALK_MAX - PED.WALK_MIN);
    ped.height = PED.HEIGHT_MIN + this._rng() * (PED.HEIGHT_MAX - PED.HEIGHT_MIN);
    ped.stride = this._rng();
    ped.seed = this._rng();
    ped.age = 0;
    ped.alpha = 0;
    ped.fading = false;
    ped.fadeFrom = 0;
    ped.fadeT = 0;
    ped.fadeDur = 0.3;
    ped.turnCd = 0;
    ped.hitCd = 0;
    this._resetTrail(ped);
    this.stats.spawns++;
    return true;
  }

  _trySpawn(d) {
    this._spawnT -= d;
    if (this._spawnT > 0) return;
    if (this._countActive() >= PED.MAX) { this._spawnT = 0.5; return; }
    if (this._spawnOne()) {
      this._spawnT = PED.SPAWN_GAP_MIN + this._rng() * (PED.SPAWN_GAP_MAX - PED.SPAWN_GAP_MIN);
    } else {
      this._spawnT = 0.5;   // 生成失败（墙/楼梯）稍后再试
    }
  }

  // ---------------------------------------------------------------- 开关
  /** 时间轴开关（director 在 t≥66s 调 false）：停止生成 + 已有行人淡出（走出画面） */
  setSpawnEnabled(v) {
    const on = !!v;
    if (this.spawnEnabled === on) return;
    this.spawnEnabled = on;
    this._spawnT = Math.min(this._spawnT, 0.5);
    if (!on) this.fadeAll(PED.DRAIN_FADE);
  }

  /** 总开关（?actors=0 / 调试）：关掉后不再生成/判定，已有淡出 */
  setEnabled(v) {
    const on = !!v;
    if (this.enabled === on) return;
    this.enabled = on;
    if (!on) this.fadeAll(PED.STAIR_FADE);
  }

  /** 淡出所有行人；dur 秒后全部消失（已在淡出的不重置计时） */
  fadeAll(dur = 0.3) {
    const d = Math.max(0.05, Number.isFinite(dur) ? dur : 0.3);
    for (let i = 0; i < PED.MAX; i++) {
      const ped = this.peds[i];
      if (!ped.active || ped.fading) continue;
      ped.fading = true;
      ped.fadeFrom = ped.alpha;
      ped.fadeT = 0;
      ped.fadeDur = d;
    }
  }

  // ---------------------------------------------------------------- 每帧
  /**
   * @param {number} dt 帧间隔（秒）
   * @param {object} [ctx] { t, tripActive, phase, paused }（可选；t 只用于 66s 停生成兜底）
   * @returns {Array} 本帧撞击事件（共享数组，请勿跨帧保留）
   */
  update(dt, ctx) {
    const d = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    this._t += d;
    const events = this._frameEvents;
    events.length = 0;
    const p = this.player;

    // ---- ① 收敛量（必须在任何 early return 之前更新）----
    this._updateActualSpeed(p, d);
    // t≥66s 停生成：真相是 director 时间驱动（会直接 setSpawnEnabled(false)）；
    // 这里只在拿到 ctx.t 时兜底；没有 ctx.t 时用内部模拟时间做看门狗（**不推进剧情时间**）
    const ctxT = (ctx && Number.isFinite(ctx.t)) ? ctx.t : this._t;
    if (this.spawnEnabled && ctxT >= PED.DRAIN_T) this.setSpawnEnabled(false);
    const paused = !!(ctx && ctx.paused);
    const tripping = !!(ctx && (ctx.tripActive || ctx.trip || ctx.phase === 'trip'));

    if (!p || !p.pos) {          // 没有玩家：只推进淡出，不生成不判定
      this._advanceOnly(d, events);
      return events.length ? events : EMPTY_EVENTS;
    }

    // ---- ② 玩家走廊/楼梯状态（每帧一次世界查询；异常降级为"不在楼梯"）----
    const feet = floorYOf(p.pos.y);
    this._playerOnStairs = this._worldIsStairs(p.pos.x, p.pos.z, Number.isFinite(p.feet) ? p.feet : p.pos.y);
    this._playerCorridor = playerOnCorridorGround(p);
    const inStairZone = this._playerOnStairs || playerInStairZone(p);

    // ---- ③ 抑制：摔倒/暂停/关总开关/离开走廊地面/玩家在楼梯区 → 只淡出 ----
    const suppress = !this.enabled || !this.spawnEnabled || paused || tripping || inStairZone || !this._playerCorridor;
    if (tripping || paused || !this.enabled) this.fadeAll(tripping ? 0.25 : PED.STAIR_FADE);
    else if (inStairZone) this.fadeAll(PED.STAIR_FADE);

    if (!suppress && this.autoSpawn) this._trySpawn(d);
    else if (this._spawnT < 0) this._spawnT = 0.5;

    // ---- ④ 相机世界位置（billboard/距离需要）----
    const cam = this._camPos;
    if (this.camera && typeof this.camera.getWorldPosition === 'function') {
      this.camera.getWorldPosition(cam);
    } else {
      cam.set(p.pos.x, p.pos.y + 1.6, p.pos.z);
    }

    // ---- ⑤ 行人推进（淡入淡出 → 走位 → 撞人 → 掉头 → 走远）----
    let activeCount = 0;
    const walk = !tripping && !paused;
    for (let i = 0; i < PED.MAX; i++) {
      const ped = this.peds[i];
      if (!ped.active) continue;
      activeCount++;

      // 淡入 / 淡出
      if (ped.fading) {
        ped.fadeT += d;
        ped.alpha = ped.fadeFrom * (1 - clamp01(ped.fadeT / (ped.fadeDur || 0.3)));
        if (ped.alpha <= 0.002) {
          ped.active = false;
          ped.alpha = 0;
          ped.fading = false;
          continue;
        }
      } else {
        ped.alpha = damp(ped.alpha, 1, 2.2, d);
      }
      ped.hitCd = Math.max(0, ped.hitCd - d);

      if (!walk) continue;      // 摔倒/暂停：位置冻结，只淡出

      // 走位
      ped.age += d;
      ped.stride = (ped.stride + d * ped.speed * 0.62) % 1;
      ped.x += ped.dir * ped.speed * d;

      // 让道：玩家站定时从旁边绕（U12；车道强制夹在走廊内，绝不进楼梯间）
      const pdx = p.pos.x - ped.x;
      const pdz = p.pos.z - ped.z;
      const playerIdle = this._actualSpeed < 0.35;
      let wantLane = ped.baseLane;
      if (playerIdle && Math.abs(pdx) < PED.AVOID_RADIUS && Math.abs(pdz) < 1.9) {
        const away = ped.z >= p.pos.z ? 1 : -1;
        wantLane = clamp(p.pos.z + away * PED.AVOID_LANE - CORRIDOR_Z, -PED.LANE_MAX, PED.LANE_MAX);
      }
      ped.laneTarget = clamp(wantLane, -PED.LANE_MAX, PED.LANE_MAX);
      ped.lane = damp(ped.lane, ped.laneTarget, 2.2, d);
      ped.z = CORRIDOR_Z + clamp(ped.lane, -PED.LANE_MAX, PED.LANE_MAX);
      // Round4：残影采样（沿过去位置，等间隔进环形缓冲）
      if (ped.trailCount < 2) this._resetTrail(ped);
      this._pushTrail(ped, d);

      // 撞人判定（同层 + 走廊 + 视线 + 相对接近速度；唯一纯函数裁决）
      if (!suppress && ped.hitCd <= 0) this._checkImpact(p, ped, i, events);

      // 掉头：墙 / 断桥（0.6s 冷却，避免抖动）
      ped.turnCd = Math.max(0, ped.turnCd - d);
      if (ped.turnCd <= 0 && this._blockedAhead(ped.x, ped.z, ped.feetY, ped.dir)) {
        ped.dir *= -1;
        ped.turnCd = 0.6;
      }
      // 换层 / 走远 → 淡出
      if (Math.abs(ped.x - p.pos.x) > PED.DESPAWN_DIST ||
          Math.abs(ped.feetY - feet) > 1.0 ||
          Math.abs(ped.z - p.pos.z) > 12) {
        if (!ped.fading) {
          ped.fading = true;
          ped.fadeFrom = ped.alpha;
          ped.fadeT = 0;
          ped.fadeDur = 0.6;
        }
      }
    }
    this.stats.peds = activeCount;

    // ---- ⑥ 写渲染帧（粒子云 + 曲线残影；热路径零分配）----
    this._writeFrame(cam);
    return events.length ? events : EMPTY_EVENTS;
  }

  /** 无玩家时的最小推进（只跑淡出，保证状态不冻结） */
  _advanceOnly(d, events) {
    let activeCount = 0;
    for (let i = 0; i < PED.MAX; i++) {
      const ped = this.peds[i];
      if (!ped.active) continue;
      activeCount++;
      if (!ped.fading) {
        ped.fading = true;
        ped.fadeFrom = ped.alpha;
        ped.fadeT = 0;
        ped.fadeDur = 0.3;
      }
      ped.fadeT += d;
      ped.alpha = ped.fadeFrom * (1 - clamp01(ped.fadeT / (ped.fadeDur || 0.3)));
      if (ped.alpha <= 0.002) { ped.active = false; ped.alpha = 0; ped.fading = false; }
    }
    this.stats.peds = activeCount;
    this._writeFrame(null);
    return events;
  }

  /**
   * 撞击检查：距离近才调用（每帧最多"贴脸"的那几个行人）。
   * 产出事件（不惩罚、不阻挡、不触发 trip）；同一行人 2s 冷却。
   */
  _checkImpact(p, ped, index, events) {
    const dx = p.pos.x - ped.x;
    const dz = p.pos.z - ped.z;
    const dist = Math.hypot(dx, dz);
    if (dist >= PED.IMPACT_DIST) return;

    // 相对接近速度 = (灰影速度 - 玩家速度) 在"灰影→玩家"方向上的投影
    const ux = dist > 1e-4 ? dx / dist : 1;
    const uz = dist > 1e-4 ? dz / dist : 0;
    const pvx = p.vel && Number.isFinite(p.vel.x) ? p.vel.x : 0;
    const pvz = p.vel && Number.isFinite(p.vel.z) ? p.vel.z : 0;
    const closing = ped.dir * ped.speed * ux - (pvx * ux + pvz * uz);
    const blocked = this._losBlocked(p, ped);

    const code = impactGate(p, ped, dist, this._actualSpeed, closing, blocked, this._playerOnStairs);
    if (code !== GATE.OK) {
      // 复用对象，避免"贴脸站着"时每帧 new（调试面）
      const lb = this.lastBlocked;
      lb.code = code;
      lb.reason = GATE_REASONS[code] || 'unknown';
      lb.ped = index;
      lb.dist = +dist.toFixed(2);
      lb.closing = +closing.toFixed(2);
      lb.actual = +this._actualSpeed.toFixed(2);
      return;
    }

    ped.hitCd = PED.PED_IMPACT_CD;
    this.stats.impacts++;
    const anchor = headAnchor(ped);          // 只在撞击路径分配
    const event = { anchor, intensity: 1, pedId: index, ped };
    events.push(event);
    this.lastImpact = { at: +this._t.toFixed(3), pedId: index, anchor };
    if (this.onImpact) {
      try { this.onImpact(event); } catch (e) { /* 回调异常不影响模拟 */ }
    }
  }

  // ---------------------------------------------------------------- 残影轨迹（环形缓冲）
  /** 用当前位置填满环形缓冲（新生成/重显时避免从原点拉出一条长残影） */
  _resetTrail(ped) {
    const seg = PED.TRAIL_SEGS;
    const T = ped.trail;
    const h = Number.isFinite(ped.height) ? ped.height : 1.7;
    for (let i = 0; i < seg; i++) {
      const o = i * 5;
      T[o] = ped.x; T[o + 1] = ped.z; T[o + 2] = ped.feetY; T[o + 3] = h; T[o + 4] = this._t;
    }
    ped.trailHead = 0;
    ped.trailCount = seg;
    ped.trailTimer = 0;
  }

  /** 按 TRAIL_DT 等间隔采样当前脊柱位置（写进环形缓冲；无分配） */
  _pushTrail(ped, d) {
    if (!Number.isFinite(ped.x)) return;
    ped.trailTimer += d;
    const seg = PED.TRAIL_SEGS;
    const T = ped.trail;
    let guard = 0;
    while (ped.trailTimer >= PED.TRAIL_DT && guard++ < 4) {
      ped.trailTimer -= PED.TRAIL_DT;
      const o = ped.trailHead * 5;
      T[o] = ped.x; T[o + 1] = ped.z; T[o + 2] = ped.feetY;
      T[o + 3] = ped.height; T[o + 4] = this._t;
      ped.trailHead = (ped.trailHead + 1) % seg;
      if (ped.trailCount < seg) ped.trailCount++;
    }
  }

  /** 读第 k 个轨迹采样（0=最旧；越界夹到端点），写入复用对象 out */
  _ringSample(ped, k, out) {
    const n = ped.trailCount;
    const seg = PED.TRAIL_SEGS;
    if (n <= 0) {
      out.x = ped.x; out.z = ped.z; out.feet = ped.feetY; out.h = ped.height; out.t = this._t;
      return out;
    }
    const kk = k < 0 ? 0 : (k >= n ? n - 1 : k);
    const idx = (ped.trailHead - n + kk + seg * 2) % seg;
    const o = idx * 5;
    out.x = ped.trail[o]; out.z = ped.trail[o + 1]; out.feet = ped.trail[o + 2];
    out.h = ped.trail[o + 3]; out.t = ped.trail[o + 4];
    return out;
  }

  // ---------------------------------------------------------------- 每帧写渲染（零分配）
  _writeFrame(cam) {
    if (!this._points || !this._trailMesh) return;
    const fov = this.camera && Number.isFinite(this.camera.fov) ? this.camera.fov : 58;
    const scale = (this._viewportH * .5) / Math.tan((fov * Math.PI) / 360);
    const body = this._pointMat.uniforms, ink = this._trailMat.uniforms;
    body.uTime.value = this._t;
    body.uViewScale.value = ink.uViewScale.value = scale;
    let visible = false;
    for (let slot = 0; slot < PED.MAX; slot++) {
      const ped = this.peds[slot];
      const dist = cam ? Math.hypot(ped.x - cam.x, ped.z - cam.z) : 10;
      const near = clamp01((dist-PED.NEAR_FADE_IN)/(PED.NEAR_FADE_FULL-PED.NEAR_FADE_IN));
      const opacity = ped.active ? ped.alpha * near * clamp01(1.15-dist/64) : 0;
      visible ||= opacity > .001;
      body.uOrigin.value[slot].set(ped.x,ped.feetY,ped.z,opacity);
      ink.uOpacity.value[slot] = opacity;
      if (opacity > .001) {
        const joints = this._computeJoints(ped);
        for (let joint=0; joint<JOINT_N; joint++) {
          const offset = joint * 3;
          body.uJoint.value[slot*JOINT_N+joint].set(joints[offset],joints[offset+1],joints[offset+2],ped.dir*ped.height);
        }
      }
      for (let seg=0; seg<PED.TRAIL_SEGS; seg++) {
        const target = ink.uTrail.value[slot*PED.TRAIL_SEGS+seg];
        if (opacity <= .001 || seg >= ped.trailCount) {
          target.w = 1;
          continue;
        }
        const sample = this._inkSample;
        this._ringSample(ped,seg,sample);
        target.set(sample.x,sample.feet+sample.h*.56,sample.z,clamp01((this._t-sample.t)/PED.TRAIL_LIFE));
      }
    }
    this._points.visible = this._trailMesh.visible = visible;
  }

  /**
   * 由步态相位求**body local 骨架关节**（纯函数，无分配；写入复用 _jointBuf）。
   * 坐标：X=前进方向、Y=身高归一化 0..1、Z=侧向；Y 乘 ped.height 得米。
   */
  _computeJoints(ped) {
    const B = this._jointBuf;
    const S = ped.stride * Math.PI * 2;
    const bob = Math.sin(2 * S) * 0.010;
    const sway = Math.sin(S) * 0.012;
    const hipY = 0.50 + bob;
    const chestY = 0.665 + bob * 0.8;
    const neckY = 0.79 + bob * 0.6;
    const set = (j, x, y, z) => { const o = j * 3; B[o] = x; B[o + 1] = y; B[o + 2] = z; };
    // 躯干/头
    set(J.HIP_C, 0, hipY, sway);
    set(J.CHEST, 0.004 * Math.sin(S * 0.9), chestY, sway * 0.7);
    set(J.NECK, 0, neckY, sway * 0.5);
    set(J.HEAD, 0.006 * Math.sin(S + 1.1), 0.885 + bob * 0.45, sway * 0.4);
    // 腿：髋 → 膝 → 踝（摆腿 + 膝弯；左右反相）
    for (let side = 0; side < 2; side++) {
      const ph = side === 0 ? 0 : Math.PI;
      const sPhase = S + ph;
      const thighA = Math.sin(sPhase) * 0.52;
      const kneeBend = Math.max(0, -Math.cos(sPhase)) * 0.62;
      const shinA = thighA - kneeBend;
      const hz = side === 0 ? 0.055 : -0.055;
      const hipJ = side === 0 ? J.HIP_L : J.HIP_R;
      const kneeJ = side === 0 ? J.KNEE_L : J.KNEE_R;
      const ankleJ = side === 0 ? J.ANKLE_L : J.ANKLE_R;
      set(hipJ, 0, hipY, hz);
      const kx = Math.sin(thighA) * 0.245;
      const ky = hipY - Math.cos(thighA) * 0.245;
      set(kneeJ, kx, ky, hz);
      set(ankleJ, kx + Math.sin(shinA) * 0.235, ky - Math.cos(shinA) * 0.235, hz);
    }
    // 臂：肩 → 肘 → 手（反相摆）
    for (let side = 0; side < 2; side++) {
      const ph = side === 0 ? Math.PI : 0;
      const sPhase = S + ph;
      const armA = Math.sin(sPhase) * 0.42;
      const foreA = armA * 0.85 + 0.12;
      const sz = side === 0 ? 0.105 : -0.105;
      const shoJ = side === 0 ? J.SHO_L : J.SHO_R;
      const elbJ = side === 0 ? J.ELB_L : J.ELB_R;
      const handJ = side === 0 ? J.HAND_L : J.HAND_R;
      set(shoJ, 0, 0.785 + bob * 0.6, sz);
      const ex = Math.sin(armA) * 0.155;
      const ey = 0.785 + bob * 0.6 - Math.cos(armA) * 0.155;
      set(elbJ, ex, ey, sz * 1.02);
      set(handJ, ex + Math.sin(foreA) * 0.145, ey - Math.cos(foreA) * 0.145, sz * 1.04);
    }
    return B;
  }

  // ---------------------------------------------------------------- 调试 / 测试
  /** 在玩家附近确定位置放一个灰影（取证/单测用；不消耗 RNG） */
  forceSpawn({ dx = 4, lane = 0, dir = -1, speed = 1.2, height = 1.7 } = {}) {
    const p = this.player;
    if (!p || !p.pos) return null;
    const ped = this._freePed();
    if (!ped) return null;
    const feet = floorYOf(p.pos.y);
    const laneC = clamp(lane, -PED.LANE_MAX, PED.LANE_MAX);
    ped.active = true;
    ped.x = p.pos.x + dx;
    ped.z = CORRIDOR_Z + laneC;
    ped.feetY = feet;
    ped.floor = Math.round(feet / FLOOR_H);
    ped.dir = dir;
    ped.baseLane = laneC;
    ped.lane = laneC;
    ped.laneTarget = laneC;
    ped.speed = speed;
    ped.height = height;
    ped.stride = 0.25;
    ped.seed = 0.5;
    ped.age = 0;
    ped.alpha = 1;
    ped.fading = false;
    ped.fadeFrom = 1;
    ped.fadeT = 0;
    ped.fadeDur = 0.3;
    ped.turnCd = 0;
    ped.hitCd = 0;
    this._resetTrail(ped);
    this.stats.spawns++;
    return ped;
  }

  /** 测试辅助：清空所有行人（不计入 stats） */
  clear() {
    for (let i = 0; i < PED.MAX; i++) {
      const ped = this.peds[i];
      ped.active = false;
      ped.alpha = 0;
      ped.fading = false;
      ped.hitCd = 0;
    }
    this.stats.peds = 0;
    this._frameEvents.length = 0;
    for (let i = 0; i < PED.MAX; i++) this.peds[i].trailCount = 0;
    if (this._points) this._writeFrame(null);
  }

  snapshot() {
    const p = this.player;
    let active = 0;
    let nearest = Infinity;
    let fading = 0;
    for (let i = 0; i < PED.MAX; i++) {
      const ped = this.peds[i];
      if (!ped.active) continue;
      active++;
      if (ped.fading) fading++;
      if (p && p.pos) {
        const dd = Math.hypot(ped.x - p.pos.x, ped.z - p.pos.z);
        if (dd < nearest) nearest = dd;
      }
    }
    return {
      count: active,
      impacts: this.stats.impacts,
      nearest: Number.isFinite(nearest) ? +nearest.toFixed(2) : null,
      spawns: this.stats.spawns,
      fading,
      spawnEnabled: this.spawnEnabled,
      enabled: this.enabled,
      t: +this._t.toFixed(3),
      actualSpeed: +this._actualSpeed.toFixed(2),
      lastBlocked: this.lastBlocked.reason,
      render: {
        mode: 'gpu-skeletal-ink',
        particles: active * PED.PARTICLES,
        trailSegs: active * PED.TRAIL_SEGS,
        pointDepthWrite: !!(this._pointMat && this._pointMat.depthWrite),
        trailDepthWrite: !!(this._trailMat && this._trailMat.depthWrite),
        viewportH: this._viewportH,
        skeletonBones: BODY_BONES.length,
        bodyAnchored: true,          // 粒子按骨段 t∈[0,1] + 局部抖动/微漂
        trailParticles: active * PED.TRAIL_SEGS * PED.INK_PER_SAMPLE,
      },
    };
  }

  /** 调试快照（含每个行人；会分配，只在调试/取证用） */
  getStats() {
    const snap = this.snapshot();
    snap.peds = [];
    for (let i = 0; i < PED.MAX; i++) {
      const ped = this.peds[i];
      if (!ped.active) continue;
      snap.peds.push({
        id: ped.id,
        x: +ped.x.toFixed(2), z: +ped.z.toFixed(2), lane: +ped.lane.toFixed(2),
        feetY: +ped.feetY.toFixed(2), dir: ped.dir, alpha: +ped.alpha.toFixed(2),
        speed: +ped.speed.toFixed(2), height: +ped.height.toFixed(2),
        fading: !!ped.fading, hitCd: +ped.hitCd.toFixed(2),
      });
    }
    return snap;
  }

  dispose() {
    const sc = this.scene;
    if (this._points) {
      if (sc) sc.remove(this._points);
      this._points.geometry.dispose();
    }
    if (this._trailMesh) {
      if (sc) sc.remove(this._trailMesh);
      this._trailMesh.geometry.dispose();
    }
    if (this._pointMat) this._pointMat.dispose();
    if (this._trailMat) this._trailMat.dispose();
    this._points = null;
    this._mesh = null;
    this._trailMesh = null;
    this._pointMat = null;
    this._trailMat = null;
  }
}

