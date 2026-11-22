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
import { cloneCharacter } from './mocap/lab/rig.js';
import { initLabFull, createNPCAnimator, stepNPCAnimator } from './mocap/labRuntime.js';
import { clamp, clamp01, damp } from '../core/math.js';
import { mulberry32 } from '../core/rng.js';
import {
  CORRIDOR_Z, CORRIDOR_HALF, CORRIDOR_SAFE, FLOOR_H, STAIR_Z_MIN, floorYOf,
} from './corridorGate.js';

// ---------------------------------------------------------------- 参数（唯一来源）
export const PED = Object.freeze({
  MAX: 6,                       // 同屏上限
  // ---- R11：弃用粒子，改为 lab SkinnedMesh 静态剪影拖影 ----
  AFTER_MIN: 0.10,              // 影子间隔下限（秒）
  AFTER_MAX: 0.30,              // 影子间隔上限（秒）
  AFTER_LIFE_MIN: 1.5,          // 单个影子淡出时长下限（秒）
  AFTER_LIFE_MAX: 3.0,          // 上限
  GHOSTS_PER_NPC: 6,            // 每 NPC 影子池（6–10）
  GHOST_TOTAL_MAX: 30,          // 全场景影子上限（≤24–32）
  GHOST_OPACITY: 0.90,          // 影子初始不透明度（受光剪影；渐隐到 0）
  SILHOUETTE: '#0a0b0f',        // 深色剪影材质（仍受 engine 灯光/雾/曝光/DOF）
  BLUR_COPIES: 3,               // R12：每影子沿运动方向的模糊子副本数（含主副本）
  BLUR_OFFSET: 0.04,           // 模糊初始后向偏移（米）
  BLUR_GROW: 0.10,              // 消散过程中后向拉长增量（米；随 age/life 增长）
  BLUR_ALPHA: Object.freeze([1.0, 0.30, 0.18]),  // 子副本相对 alpha
  FLICKER_MIN_HZ: 15,           // R12：每影子独立随机闪烁频率（Hz）
  FLICKER_MAX_HZ: 21,
  FLICKER_AMP_MIN: 0.05,        // 幅度 ±5–15%
  FLICKER_AMP_MAX: 0.15,
  LAB_HEIGHT: 1.832,            // soldier 绑定身高（米；运行时以 rt.height 为准）
  // ---- 行为参数（与 R6 相同，别动）----
  RADIUS: 0.22,                 // 灰影碰撞半径
  PLAYER_RADIUS: 0.33,          // 玩家碰撞半径
  IMPACT_DIST: 0.61,            // 0.33 + 0.22 + 余量（走廊门禁的第三道）
  LANE_MAX: CORRIDOR_SAFE,      // 横向车道 ±0.95（走廊净宽 ±1.55，两侧留 0.6m 给墙/门）
  WALK_MIN: 1.0,                // 行走速度下限（< MIN_CLOSING_SPEED，保证"灰影自己走过来"撞不了人）
  WALK_MAX: 1.35,
  TARGET_POP_MIN: 4,            // R10：目标人口（地图均匀分布）
  TARGET_POP_MAX: 5,
  SPAWN_MIN: 14,                // R11：生成距离（≥14m 且视野外才刷新）
  SPAWN_MAX: 30,
  SPAWN_GAP_MIN: 0.35,          // 低于目标人口时快速补齐
  SPAWN_GAP_MAX: 0.9,
  SPAWN_SPACING: 5.5,           // 同车道同方向最小纵向间距（米）
  SPAWN_VIEW_DIST: 26,          // 视野内生成拒绝距离（避免 pop-in，优先视野外）
  DESPAWN_MIN: 13,              // 消失距离下限（≥12–15m）
  DESPAWN_UNSEEN: 0.8,          // 连续未被看到时长（0.6–1.0s）
  DESPAWN_DIST: 42,             // 走远淡出（视野外）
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
  LAB_HEIGHT: 1.809,            // xbot 绑定身高（米）——粒子点云/骨架同一空间
});

export const SEED = 0x51a7;     // 旧实现同一个种子，保证"同 seed 同结果"

// R7：渲染层对外可读的常量（单测/调试/快照用）
export const LAB_RENDER = Object.freeze({
  source: 'lab/motion-fusion 完整参考系统：xbot.glb 67 骨 + SkinnedMesh + 25 clip + Layered D/IK',
  mode: 'lab-silhouette-afterimage',
  afterimage: 'frozen-skinned-silhouette',
  ghostPerNpc: PED.GHOSTS_PER_NPC,
  ghostTotalMax: PED.GHOST_TOTAL_MAX,
});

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
    // R11：lab 动画 + 剪影影子池 + 视野内不消失计时
    anim: null, visual: null, unseenT: 0, afterT: 0,
  };
}

// ---------------------------------------------------------------- R7 渲染 shader：黑粒子人形（GPU 蒙皮 + 湍流）
// 数据纹理布局（与 lab rig.js 同一手法）：宽 4（mat4 的 4 个列），高 = 行数；
// 每骨 1 行 × RGBA float = 4 个 vec4 列 → mat4。行号 = uBoneBase + boneIndex。
// ---------------------------------------------------------------- R8 渲染 shader：黑色粒子人形（主场景 + 环境光照 + 粒子级拖影）
// 数据纹理布局（与 lab rig.js 同一手法）：宽 4（mat4 的 4 个列），高 = 行数；
// 每骨 1 行 × RGBA float = 4 个 vec4 列 → mat4。行号 = uBoneBase + boneIndex。
// uView.w：0 = 当前姿态（体粒子），1 = 稀疏粒子级拖影（只画 aRand<uTrailSel 的子集 + 抖动）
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
    this._populated = false;      // R10：初始/seek 后按目标人口均匀铺开
    this._targetPop = PED.TARGET_POP_MIN;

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
    // R11 剪影拖影资源（lab 数据只在需要渲染时初始化；scene=null 保持为空）
    this._mesh = null;
    this._points = null;
    this._lab = null;
    this._ghostTotal = 0;            // 全场景影子总数（≤ GHOST_TOTAL_MAX）
    this._ghostMats = [];            // 影子材质（dispose 用）
    this._dt = 0;
    this._visible = false;
    this._viewportH = 720;
    this._canBuild = this.scene && typeof THREE !== 'undefined';
    if (this._canBuild && (typeof document !== 'undefined' || allowHeadless)) this._buildMesh();
  }

  // ---------------------------------------------------------------- 渲染资源
  _buildMesh() {
    // R11：完整 lab xbot SkinnedMesh 剪影拖影（弃用 points 点云）
    this._labReady = initLabFull()
      .then((lab) => { this._lab = lab; })
      .catch((e) => { console.warn('[pedestrians] lab 完整运行时初始化失败', e && e.message); });
  }
  get mesh() { return null; }
  get trailMesh() { return null; }
  get labMeshes() { return []; }

  /** 集成方接口兼容：剪影材质走 MeshStandard + engine 灯光；env.state 由 engine 灯光/后处理消费。 */
  setLighting(state) { this._envState = state || null; }
  setViewportHeight(h) { if (Number.isFinite(h) && h > 0) this._viewportH = h; }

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

  /** 目标人口（4–5，构造/seek 后固定；确定性）。 */
  _targetPopulation() {
    if (!Number.isFinite(this._targetPop)) this._targetPop = PED.TARGET_POP_MIN;
    return this._targetPop;
  }

  /** 相机视野判定（含 fov 余量）；无相机时退化为距离+前后。 */
  _inView(x, z) {
    const p = this.player;
    if (!p || !p.pos) return false;
    const cam = this.camera;
    if (cam && typeof cam.getWorldDirection === 'function') {
      if (!this._camDir) { this._camDir = new THREE.Vector3(); this._camPosTmp = new THREE.Vector3(); }
      cam.getWorldPosition(this._camPosTmp);
      cam.getWorldDirection(this._camDir);
      const dx = x - this._camPosTmp.x, dz = z - this._camPosTmp.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 34) return false;                       // 超出感知范围
      const fwd = (dx * this._camDir.x + dz * this._camDir.z) / Math.max(1e-4, dist);
      const fovK = cam.fov ? Math.cos(Math.min(1.35, (cam.fov * Math.PI / 180) * 0.62)) : 0.4;
      return fwd > fovK;                                 // 在视野锥（含余量）内
    }
    // 无相机：用"玩家前方/身后"近似（前后 ±8m 内算可见）
    return Math.abs(x - p.pos.x) < 18 && Math.abs(z - p.pos.z) < 10;
  }

  /** 与已有 NPC 的车道/方向/纵向间距检查（避免一坨同向排队）。 */
  _spawnSpacingOk(x, z, dir, lane) {
    for (let i = 0; i < PED.MAX; i++) {
      const o = this.peds[i];
      if (!o.active) continue;
      if (Math.abs(o.z - z) > 1.3) continue;             // 不同车道允许近一点
      if (o.dir === dir) {
        if (Math.abs(o.x - x) < PED.SPAWN_SPACING) return false;
      } else if (Math.abs(o.x - x) < 2.2) return false;   // 对向也别贴脸
    }
    return true;
  }

  /** 在给定位置放一个人（公共初始化；alpha 由调用方决定）。 */
  _spawnAt(x, z, dir, lane, opts = {}) {
    const p = this.player;
    if (!p || !p.pos) return null;
    const feet = floorYOf(p.pos.y);
    if (Math.abs(p.feet - feet) > PED.FEET_TOL) return null;
    if (!this._corridorWalkableAt(x, feet)) return null;
    if (this._worldIsStairs(x, z, feet)) return null;
    if (this._blockedAhead(x, z, feet, dir)) return null;
    const ped = this._freePed();
    if (!ped) return null;
    ped.active = true;
    ped.x = x; ped.z = z; ped.feetY = feet;
    ped.floor = Math.round(feet / FLOOR_H);
    ped.dir = dir;
    ped.baseLane = lane; ped.lane = lane; ped.laneTarget = lane;
    ped.speed = PED.WALK_MIN + this._rng() * (PED.WALK_MAX - PED.WALK_MIN);
    ped.height = PED.HEIGHT_MIN + this._rng() * (PED.HEIGHT_MAX - PED.HEIGHT_MIN);
    ped.stride = this._rng();
    ped.seed = this._rng();
    ped.afterT = 0.1;
    ped.spawnDist = Math.hypot(x - p.pos.x, z - p.pos.z);
    this._initAnim(ped);
    ped.age = 0;
    ped.alpha = opts.instant ? 1 : 0;
    ped.fading = false; ped.fadeFrom = ped.alpha; ped.fadeT = 0; ped.fadeDur = 0.3;
    ped.turnCd = 0; ped.hitCd = 0;
    ped.leave = false;
    this.stats.spawns++;
    return ped;
  }

  /** 运行时补人：优先视野外/远处、满足车道/方向间距（确定性地尝试有限候选）。 */
  _spawnCandidate() {
    const p = this.player;
    if (!p || !p.pos) return false;
    const slots = [-0.85, -0.42, 0, 0.42, 0.85];
    let fallback = null;
    for (let attempt = 0; attempt < 28; attempt++) {
      const side = this._rng() < 0.5 ? -1 : 1;
      const dist = PED.SPAWN_MIN + this._rng() * (PED.SPAWN_MAX - PED.SPAWN_MIN);
      if (dist < PED.SPAWN_MIN) continue;
      const x = p.pos.x + side * dist;
      const slot = slots[Math.floor(this._rng() * slots.length)];
      const z = CORRIDOR_Z + slot;
      // 方向/车道交替：与同车道最近的人尽量反向，且不与其过近
      const dir = this._rng() < 0.5 ? -side : side;
      if (!this._spawnSpacingOk(x, z, dir, slot)) continue;
      if (!this._corridorWalkableAt(x, floorYOf(p.pos.y))) continue;
      if (this._worldIsStairs(x, z, floorYOf(p.pos.y))) continue;
      if (this._blockedAhead(x, z, floorYOf(p.pos.y), dir)) continue;
      if (this._inView(x, z)) continue;       // R11：只在视野外刷新
      const ped = this._spawnAt(x, z, dir, slot);
      if (ped) return true;
    }
    return false;
  }

  /** 初始/seek：按目标人口沿走廊均匀铺开（多列/多方向，不排队）。 */
  _initialPopulate() {
    const p = this.player;
    if (!p || !p.pos) return;
    const target = this._targetPopulation();
    const offsets = [-14, -16, -18, -20, 16, 18, 20, 22];
    const slots = [-0.85, 0.42, -0.42, 0.85, 0];
    let made = 0;
    // 两轮：第一轮固定 offsets；第二轮换 slot/方向补足人口（仍保证 ≥14m）
    for (let pass = 0; pass < 2 && made < target; pass++) {
      for (let k = 0; k < offsets.length && made < target; k++) {
        if (Math.abs(offsets[k]) < PED.SPAWN_MIN) continue;
        const x = p.pos.x + offsets[k] + (pass ? (k % 2 ? 3 : -3) : 0);
        const slot = slots[(k + pass * 2) % slots.length];
        const z = CORRIDOR_Z + slot;
        let dir = (k % 2 === 0) ? (offsets[k] > 0 ? -1 : 1) : (offsets[k] > 0 ? 1 : -1);
        if (pass) dir = -dir;
        if (!this._spawnSpacingOk(x, z, dir, slot)) continue;
        if (!this._corridorWalkableAt(x, floorYOf(p.pos.y))) continue;
        if (this._worldIsStairs(x, z, floorYOf(p.pos.y))) continue;
        if (this._blockedAhead(x, z, floorYOf(p.pos.y), dir)) {
          dir = -dir;                                  // 前方被墙挡 → 反向走
          if (this._blockedAhead(x, z, floorYOf(p.pos.y), dir)) continue;
        }
        const ped = this._spawnAt(x, z, dir, slot, { instant: true });
        if (ped) made++;
      }
    }
    this._populated = true;
  }

  _trySpawn(d) {
    const target = this._targetPopulation();
    const active = this._countActive();
    if (active >= target) { this._spawnT = 0.6; return; }
    this._spawnT -= d;
    if (this._spawnT > 0) return;
    if (this._spawnCandidate()) this._spawnT = PED.SPAWN_GAP_MIN + this._rng() * (PED.SPAWN_GAP_MAX - PED.SPAWN_GAP_MIN);
    else this._spawnT = 0.5;
  }

  // ---------------------------------------------------------------- 开关
  /** 时间轴开关（director 在 t≥66s 调 false）：停止生成 + 已有行人淡出（走出画面） */
  setSpawnEnabled(v) {
    const on = !!v;
    if (this.spawnEnabled === on) return;
    this.spawnEnabled = on;
    this._spawnT = Math.min(this._spawnT, 0.5);
    if (!on) this._requestLeave();          // R10：走远后仅在视野外淡出
    else { this._populated = false; this._spawnT = 0.15; }  // 恢复时按目标人口重新铺开
  }

  /** R10：让已有 NPC 自然走远（不原地消失）；离开视野后才开始淡出。 */
  _requestLeave() {
    for (let i = 0; i < PED.MAX; i++) {
      const ped = this.peds[i];
      if (!ped.active || ped.fading) continue;
      ped.leave = true;
    }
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
      ped.forceFade = true;       // 显式 fadeAll（阻挡/过场）不受"视野内取消"影响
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
    this._dt = d;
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
    else if (inStairZone || !this._playerCorridor) this._requestLeave();  // 自然走远、视野外淡出

    if (!suppress && this.autoSpawn) {
      if (!this._populated) this._initialPopulate();
      this._trySpawn(d);
    } else if (this._spawnT < 0) this._spawnT = 0.5;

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
      // R7：动画相位由 lab SpeedBlendspace 按速度/距离推进（见 _writeFrame）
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
      // 撞人判定（同层 + 走廊 + 视线 + 相对接近速度；唯一纯函数裁决）
      if (!suppress && ped.hitCd <= 0) this._checkImpact(p, ped, i, events);

      // 掉头：墙 / 断桥（0.6s 冷却，避免抖动）
      ped.turnCd = Math.max(0, ped.turnCd - d);
      if (ped.turnCd <= 0 && this._blockedAhead(ped.x, ped.z, ped.feetY, ped.dir)) {
        ped.dir *= -1;
        ped.turnCd = 0.6;
      }
      // R11：距离≥13m + 连续未见≥0.8s + 不在视野，才淡出；若进入视野/靠近则取消淡出
      const distP = Math.hypot(ped.x - p.pos.x, ped.z - p.pos.z);
      const inView = this._inView(ped.x, ped.z);
      ped.unseenT = inView ? 0 : (ped.unseenT || 0) + d;
      if (ped.fading) {
        if (!ped.forceFade && (inView || distP < PED.DESPAWN_MIN)) {
          ped.fading = false; ped.fadeT = 0; ped.fadeFrom = 1; ped.alpha = 1;  // 取消消失，保留它
        }
        continue;
      }
      const outOfRange = Math.abs(ped.x - p.pos.x) > PED.DESPAWN_DIST ||
        Math.abs(ped.feetY - feet) > 1.0 || Math.abs(ped.z - p.pos.z) > 12;
      const canFade = outOfRange || (!inView && distP >= PED.DESPAWN_MIN && ped.unseenT >= PED.DESPAWN_UNSEEN && (ped.leave || distP > PED.DESPAWN_MIN));
      if (canFade) {
        ped.fading = true;
        ped.fadeFrom = ped.alpha;
        ped.fadeT = 0;
        ped.fadeDur = 1.0;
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
  /** R7：给 NPC 建动画状态（lab 未解码时为空；纯逻辑环境不建） */
  /** R11：给 NPC 建 lab 动画 + 剪影影子池（透明人物模型副本，冻结姿态后渐隐）。 */
  _initAnim(ped) {
    if (!this._lab || !this._lab.rt || !this.scene) { ped.anim = null; ped.visual = null; return; }
    try {
      ped.anim = createNPCAnimator(this._lab, Number.isFinite(ped.seed) ? ped.seed : 0.5);
      this._makeVisual(ped);
    } catch (e) {
      console.warn('[pedestrians] 剪影影子创建失败', e && e.message);
      ped.anim = null; ped.visual = null;
    }
    const slot = this.peds.indexOf(ped);
    if (slot >= 0) { ped.unseenT = 0; ped.afterT = PED.AFTER_MIN + this._rng() * (PED.AFTER_MAX - PED.AFTER_MIN); }
  }

  /** 为 NPC 建影子池：主剪影 + 方向模糊子副本（各自完整 SkinnedMesh clone，独立骨骼/材质）。 */
  _makeVisual(ped) {
    const lab = this._lab;
    const room = Math.max(0, PED.GHOST_TOTAL_MAX - this._ghostTotal);
    const count = Math.min(PED.GHOSTS_PER_NPC, room);
    const visual = { ghosts: [], liveHidden: true };
    if (count < 2) { ped.visual = visual; return; }
    const matOpts = (op) => ({
      color: new THREE.Color(PED.SILHOUETTE),
      roughness: 0.95, metalness: 0.0,
      transparent: true, opacity: op, depthWrite: false, depthTest: true,
      side: THREE.FrontSide, toneMapped: true,
    });
    const makeClone = (op) => {
      const c = cloneCharacter(lab.char);
      let main = null;
      for (const m of (c.skinnedList || [])) {
        if (!main || (m.geometry && m.geometry.attributes.position.count > main.geometry.attributes.position.count)) main = m;
      }
      const mat = new THREE.MeshStandardMaterial(matOpts(op));
      for (const m of (c.skinnedList || [])) {
        if (m !== main) { m.visible = false; continue; }
        m.material = mat;
        m.frustumCulled = false;
        m.castShadow = false;
        m.receiveShadow = false;
      }
      c.scene.visible = false;
      c.scene.matrixAutoUpdate = true;
      this.scene.add(c.scene);
      return { scene: c.scene, skeleton: c.skeleton, bones: c.skeleton.bones, mat, main };
    };
    for (let i = 0; i < count; i++) {
      const main = makeClone(1);
      const blur = [];
      for (let b = 1; b < PED.BLUR_COPIES; b++) {
        const c = makeClone(PED.BLUR_ALPHA[b] || 0.25);
        blur.push({ ...c, k: b });
      }
      visual.ghosts.push({
        root: main.scene, skeleton: main.skeleton, bones: main.bones, mat: main.mat,
        blur, active: false, age: 0, life: 2, dir: 1, flickerF: 18, flickerA: 0.1, flickerP: 0, index: i, rootScale: 1,
      });
      this._ghostTotal++;
    }
    ped.visual = visual;
  }

  /** 冻结当前完整姿态/根位姿 → 主剪影 + 方向模糊子副本（都真 3D SkinnedMesh、共享姿态）。 */
  _spawnGhost(ped) {
    const vis = ped.visual;
    if (!vis || !ped.anim) return false;
    let g = null;
    for (let i = 0; i < vis.ghosts.length; i++) { if (!vis.ghosts[i].active) { g = vis.ghosts[i]; break; } }
    if (!g) return false;
    const rt = this._lab.rt;
    const fwdSign = rt.fwdSign || 1;
    const s = ped.height / (rt.height || PED.LAB_HEIGHT);
    const yaw = ped.dir * fwdSign * Math.PI / 2;
    const liveBones = ped.anim.skeleton.bones;
    const copyPose = (bones) => {
      for (let b = 0; b < liveBones.length && b < bones.length; b++) {
        bones[b].position.copy(liveBones[b].position);
        bones[b].quaternion.copy(liveBones[b].quaternion);
        bones[b].scale.copy(liveBones[b].scale);
      }
    };
    const place = (scene) => {
      scene.position.set(ped.x, ped.feetY, ped.z);
      scene.rotation.set(0, yaw, 0);
      scene.scale.setScalar(s);
      scene.visible = true;
    };
    copyPose(g.bones);
    place(g.root);
    g.root.updateMatrixWorld(true);
    g.skeleton.update();
    // 模糊子副本：沿世界运动反方向偏移（消散过程中偏移持续增加）
    for (const b of g.blur) {
      copyPose(b.bones);
      place(b.scene);
      b.scene.position.x = ped.x - ped.dir * PED.BLUR_OFFSET * b.k;
      b.scene.updateMatrixWorld(true);
      b.skeleton.update();
      b.mat.opacity = PED.GHOST_OPACITY * (PED.BLUR_ALPHA[b.k] || 0.25);
    }
    g.active = true;
    g.age = 0;
    g.dir = ped.dir;
    g.rootScale = s;
    g.life = PED.AFTER_LIFE_MIN + this._rng() * (PED.AFTER_LIFE_MAX - PED.AFTER_LIFE_MIN);
    g.flickerF = PED.FLICKER_MIN_HZ + this._rng() * (PED.FLICKER_MAX_HZ - PED.FLICKER_MIN_HZ);
    g.flickerA = PED.FLICKER_AMP_MIN + this._rng() * (PED.FLICKER_AMP_MAX - PED.FLICKER_AMP_MIN);
    g.flickerP = this._rng() * Math.PI * 2;
    g.mat.opacity = PED.GHOST_OPACITY;
    return true;
  }

  /** R12 渲染帧：lab Layered D/IK → 每 0.1–0.3s 冻结静态剪影 → 方向模糊拉长 + 18Hz 低强度闪烁 + 1.5–3s 渐隐。 */
  _writeFrame(cam) {
    const lab = this._lab;
    if (!lab) return;
    const dt = this._dt || 0;
    let anyVisible = false;
    for (let slot = 0; slot < PED.MAX; slot++) {
      const ped = this.peds[slot];
      if (!ped.active) {
        if (ped.visual) for (const g of ped.visual.ghosts) {
          if (!g.active) continue;
          g.age += dt;
          if (g.age >= g.life) { g.active = false; g.root.visible = false; for (const b of g.blur) b.scene.visible = false; }
        }
        continue;
      }
      if (!ped.anim) this._initAnim(ped);
      if (!ped.anim) continue;
      stepNPCAnimator(ped.anim, dt, ped.speed, ped.dir, ped.seed);
      ped.afterT = (ped.afterT === undefined ? 0 : ped.afterT) - dt;
      if (ped.afterT <= 0) {
        this._spawnGhost(ped);
        ped.afterT = PED.AFTER_MIN + this._rng() * (PED.AFTER_MAX - PED.AFTER_MIN);
      }
      const vis = ped.visual;
      if (vis) {
        for (const g of vis.ghosts) {
          if (!g.active) continue;
          g.age += dt;
          if (g.age >= g.life) {
            g.active = false; g.root.visible = false;
            for (const b of g.blur) b.scene.visible = false;
            continue;
          }
          const t = g.age / g.life;
          const base = PED.GHOST_OPACITY * (1 - t) * clamp01(ped.alpha);
          const flick = 1 + (g.flickerA || 0) * Math.sin(Math.PI * 2 * (g.flickerF || 18) * this._t + (g.flickerP || 0));
          g.mat.opacity = clamp01(base * flick);
          // 方向模糊：子副本沿运动反方向，随消散持续拉长
          for (const b of g.blur) {
            const d = PED.BLUR_OFFSET * b.k + PED.BLUR_GROW * t * b.k;
            b.scene.position.x = g.root.position.x - g.dir * d;
            b.mat.opacity = clamp01(base * (PED.BLUR_ALPHA[b.k] || 0.25) * flick);
          }
          anyVisible = true;
        }
      }
    }
    this._visible = anyVisible;
  }

  /** clear() 用：清掉动画状态与影子池（场景对象保留复用，不重建）。 */
  _resetAnim(ped) {
    ped.anim = null;
    if (ped.visual) {
      for (const g of ped.visual.ghosts) {
        g.active = false; g.root.visible = false;
        for (const b of g.blur) b.scene.visible = false;
      }
    }
  }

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
    this._initAnim(ped);
    ped.age = 0;
    ped.alpha = 1;
    ped.fading = false;
    ped.fadeFrom = 1;
    ped.fadeT = 0;
    ped.fadeDur = 0.3;
    ped.turnCd = 0;
    ped.hitCd = 0;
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
    for (let i = 0; i < PED.MAX; i++) this._resetAnim(this.peds[i]);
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
        mode: LAB_RENDER.mode,
        afterimage: LAB_RENDER.afterimage,
        liveVisible: false,                   // 当前身体不可见；可见=静态剪影影子
        ghosts: this._ghostStats ? this._ghostStats() : { total: this._ghostTotal, active: 0 },
        afterimageCfg: {
          intervalMin: PED.AFTER_MIN, intervalMax: PED.AFTER_MAX,
          lifeMin: PED.AFTER_LIFE_MIN, lifeMax: PED.AFTER_LIFE_MAX, opacity: PED.GHOST_OPACITY,
          blurCopies: PED.BLUR_COPIES, blurGrow: PED.BLUR_GROW,
          flickerHz: [PED.FLICKER_MIN_HZ, PED.FLICKER_MAX_HZ], flickerAmp: [PED.FLICKER_AMP_MIN, PED.FLICKER_AMP_MAX],
        },
        spawn: { target: this._targetPopulation(), minDist: PED.SPAWN_MIN, spacing: PED.SPAWN_SPACING, viewDist: PED.SPAWN_VIEW_DIST, despawnMin: PED.DESPAWN_MIN, despawnUnseen: PED.DESPAWN_UNSEEN, outOfViewOnly: true },
        pointParticles: false,
        particles: 0,
        drawCalls: 0,
        jointCount: this._lab && this._lab.rt ? this._lab.rt.info.n : 67,
        skeletonBones: this._lab && this._lab.rt ? this._lab.rt.info.n : 67,
        anim: 'lab-cmu-walk',
        animClips: this._lab && this._lab.rt ? this._lab.rt.char.db.order.length : 32,
        viewportH: this._viewportH,
      },
    };
  }

  /** 调试快照（含每个行人；会分配，只在调试/取证用） */
  _ghostStats() {
    let active = 0;
    for (let i = 0; i < PED.MAX; i++) {
      const v = this.peds[i].visual;
      if (!v) continue;
      for (const g of v.ghosts) if (g.active) active++;
    }
    return { total: this._ghostTotal, active };
  }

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
        fading: !!ped.fading, hitCd: +ped.hitCd.toFixed(2), spawnDist: +(ped.spawnDist || 0).toFixed(2),
      });
    }
    return snap;
  }

  dispose() {
    const sc = this.scene;
    for (let i = 0; i < PED.MAX; i++) {
      const v = this.peds[i].visual;
      if (!v) continue;
      for (const g of v.ghosts) {
        if (sc) sc.remove(g.root);
        if (g.mat) g.mat.dispose();
        for (const bl of (g.blur || [])) {
          if (sc) sc.remove(bl.scene);
          if (bl.mat) bl.mat.dispose();
        }
      }
      v.ghosts.length = 0;
      this.peds[i].visual = null;
    }
    this._ghostTotal = 0;
    this._ghostMats.length = 0;
    this._lab = null;
    this._mesh = null;
    this._points = null;
  }
}
