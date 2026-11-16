// 走廊门禁（纯逻辑，无 three / 无 DOM）—— 灰影生成 / 移动 / 撞人判定的唯一真相
//
// 用户 bug（2026-11-13）："原地站在楼梯间都会被撞到"、"没看见人影也被撞"。
// 根因类：撞人判定只看水平距离 + 一个很松的 feet 差，没有约束"双方都在走廊地面"，
// 也没有视线遮挡判定；生成侧也没有把"玩家在楼梯间"排除掉。
//
// 本文件只做纯函数判定，便于在 node 里单测（test/actors-logic.mjs 的"纯逻辑门禁"段）。
//
// 世界坐标约定（见 world/corridor.js / stair.js）：
//   走廊中线   z = 12（chunk cz=0 的中心）
//   走廊净宽   z ∈ [10.45, 13.55]（±1.55）
//   楼梯间/平台 z ≥ 13.8（北墙以外），梯段上 feet 会高于本层地面
export const CORRIDOR_Z = 12;
export const CORRIDOR_HALF = 1.55;     // 走廊可行走半径
export const CORRIDOR_SAFE = 0.95;     // 灰影横向车道（两侧各留 0.6m 给墙/门）
export const STAIR_Z_MIN = 13.1;       // U7：走廊口喉道也算楼梯区（原 13.4 会漏 z 13.1~13.4）
export const STAIR_MOUTH_DZ = CORRIDOR_SAFE + 0.2;   // 玩家偏离走廊中线超过它 → 楼梯口喉道
export const FLOOR_H = 4.2;
export const FEET_TOL = 0.35;          // 站在本层地面上的高度容差；> 即视为踩在梯段/台阶上
export const PED_FEET_TOL = 0.3;
export const IMPACT_RADIUS = 0.61;     // 玩家半径 0.33 + 灰影 0.22 + 余量
// U12：撞人必须由**玩家主动移动**产生
export const PLAYER_MIN_ACTUAL_SPEED = 0.8;   // 玩家"实际位移速度"（不是按键速度；顶着墙不算）
export const MIN_CLOSING_SPEED = 1.5;         // 玩家↔灰影相对接近速度（灰影自己走过来撞人 → 不算）

export function floorYOf(y) {
  return Math.round(y / FLOOR_H) * FLOOR_H;
}
export function floorIndexOf(y) {
  return Math.round(y / FLOOR_H);
}
export function inCorridorZ(z) {
  return Math.abs(z - CORRIDOR_Z) < CORRIDOR_HALF;
}

/** 玩家是否站在走廊地面（z 在走廊带内，且脚踩本层地面） */
export function playerOnCorridorGround(p) {
  if (!p || !p.pos) return false;
  const f = floorYOf(p.pos.y);
  return inCorridorZ(p.pos.z) && Math.abs(p.feet - f) < FEET_TOL;
}

/** 玩家是否在楼梯间 / 平台 / 梯段 / 墙外 —— 此时任何灰影都不该产生 impact */
export function playerInStairZone(p) {
  if (!p || !p.pos) return true;
  const f = floorYOf(p.pos.y);
  if (p.pos.z >= STAIR_Z_MIN) return true;                   // 楼梯间/平台（走廊北墙以外）
  if (p.pos.z <= CORRIDOR_Z - CORRIDOR_HALF) return true;    // 南侧墙外/窗台
  if (Math.abs(p.feet - f) > FEET_TOL) return true;          // 正踩在梯段/台阶上
  return false;
}

/** 灰影是否在走廊车道上（它们只能沿走廊 ±X 走，不能进楼梯间） */
export function pedOnCorridorGround(ped) {
  if (!ped) return false;
  if (!Number.isFinite(ped.z)) return false;
  return Math.abs(ped.z - CORRIDOR_Z) <= CORRIDOR_SAFE + 0.15;
}

/**
 * 撞人门禁（纯函数）。
 * @param {object} o
 *  player      {pos:{x,y,z}, feet}
 *  ped         {x, z, feetY}
 *  dist        水平距离（玩家与灰影）
 *  blocked     玩家↔灰影之间是否被 solid collider 阻挡（视线判定）
 *  playerSpeed 玩家水平速度（按键意图，可能顶着墙还在加速）
 *  playerActualSpeed 玩家实际位移速度（U12：顶着墙时为 0；静止时为 0）
 *  closingSpeed 玩家与灰影的相对接近速度（U12：灰影单方面走过来 ≈ 灰影速度 ≈1.2 < 1.5）
 * @returns {{ok:boolean, reason:string}}
 */
export function canImpact({
  player, ped, dist = Infinity, blocked = false, playerSpeed = 0,
  playerActualSpeed = null, closingSpeed = null,
} = {}) {
  if (!player || !player.pos || !ped) return { ok: false, reason: 'missing' };
  if (playerInStairZone(player)) return { ok: false, reason: 'player-in-stair' };
  // U7 残留：走廊口喉道。玩家只要明显偏离走廊中线，就按楼梯口处理（不管速度）。
  if (Math.abs(player.pos.z - CORRIDOR_Z) > STAIR_MOUTH_DZ) return { ok: false, reason: 'player-at-stair-mouth' };
  if (!playerOnCorridorGround(player)) return { ok: false, reason: 'player-not-corridor' };
  if (!pedOnCorridorGround(ped)) return { ok: false, reason: 'ped-not-corridor' };
  if (Math.abs(player.feet - ped.feetY) >= 0.5) return { ok: false, reason: 'different-floor' };
  if (dist >= IMPACT_RADIUS) return { ok: false, reason: 'too-far' };
  // 视线优先：被墙/门/柱子挡住 → 不管双方速度如何都不算撞（原因也是确定的）
  if (blocked) return { ok: false, reason: 'line-of-sight-blocked' };
  if (playerSpeed <= 0.35) return { ok: false, reason: 'player-idle' };
  // U12：站着不动 / 顶着墙原地用力 → 都不算玩家主动撞
  const actual = playerActualSpeed == null ? playerSpeed : playerActualSpeed;
  if (actual <= PLAYER_MIN_ACTUAL_SPEED) return { ok: false, reason: 'player-not-moving' };
  // U12：灰影自己走过来撞上玩家（相对接近速度 ≈ 灰影速度）→ 只算擦肩，不产生 impact
  const closing = closingSpeed == null ? playerSpeed + (ped.speed || 0) : closingSpeed;
  if (closing <= MIN_CLOSING_SPEED) return { ok: false, reason: 'closing-too-slow' };
  return { ok: true, reason: 'ok' };
}
