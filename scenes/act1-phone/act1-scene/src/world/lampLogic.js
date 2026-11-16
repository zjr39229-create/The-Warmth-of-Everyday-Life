// 灯池 / 灯引导的纯逻辑（不依赖 THREE / WebGL / DOM）。
// engine.js 与 guide.js 只做"读场景状态 → 调这里 → 写 THREE 对象"，
// 这样 test/lamp-logic.mjs 可以纯 node 跑，不启动浏览器就能守住 A2 的三条回归：
//   ① 可见灯位不瞬移（换绑只允许发生在强度 < DIM 的熄灭过渡里）
//   ② 灯材质颜色无硬跳（单帧变化上限 = COLOR_SLEW * dt）
//   ③ 新 chunk 初始亮度 = 0.06 × 环境灯色（不是纯白）

export const LAMP_DIM = 0.45;      // 低于此强度视为"看不见"，允许换绑
export const LAMP_KEEP = 44;       // 超过此距离的归属直接释放
export const SENSOR_BASE = 0.06;   // 传感器关闭时的基础亮度
export const COLOR_SLEW = 40;      // 颜色最大变化速度（units / s）

export function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

/** 单帧指数平滑（rate 单位 1/s） */
export function smoothTo(cur, target, rate, dt) {
  return cur + (target - cur) * (1 - Math.exp(-rate * dt));
}

/** sensor 状态 → 基础亮度倍率 */
export function sensorBrightness(sensor) {
  return SENSOR_BASE + (1 - SENSOR_BASE) * clamp01(sensor || 0);
}

/** 某盏灯（fixture）在槽位里的目标强度 */
export function lampTargetIntensity(c, lampPower, lampScale) {
  const fade = Math.max(0, Math.min(1, 1 - (c.d - 16) / 18));
  const base = (c.fx.kind === 'panel' ? 95.0 : 26.0);
  return base * Math.max(0.05, c.chunk.sensor || 0) * fade * lampPower * lampScale;
}

/**
 * 槽位粘性分配（原地更新 slots；不碰 THREE 对象）。
 * @param {Array<{fx:object|null, ti:number, inten:number}>} slots
 * @param {Array<{fx:object, d:number, chunk:object}>} cand 已按距离升序
 * @param {{dim?:number, keep?:number, targetOf?:(c:object)=>number}} opts
 * @returns {{changed:number[]}} 发生换绑的槽位下标（调用方负责把灯 position 移过去）
 */
export function assignLampSlots(slots, cand, opts = {}) {
  const dim = opts.dim ?? LAMP_DIM;
  const keep = opts.keep ?? LAMP_KEEP;
  const targetOf = opts.targetOf || (() => 0);
  const byFx = new Map();
  for (const c of cand) byFx.set(c.fx, c);
  // 1) 仍可见的 fixture 保持归属；离开视野/超距的释放（强度自然衰减）
  for (const slot of slots) {
    if (!slot.fx) continue;
    const c = byFx.get(slot.fx);
    if (c && c.d < keep) slot.ti = targetOf(c);
    else { slot.fx = null; slot.ti = 0; }
  }
  // 2) 只在"已经暗到看不见"的槽上补新 fixture（换绑瞬间不可见）
  const assigned = new Set();
  for (const slot of slots) if (slot.fx) assigned.add(slot.fx);
  const changed = [];
  for (const c of cand) {
    if (assigned.has(c.fx)) continue;
    let idx = -1;
    for (let i = 0; i < slots.length; i++) {
      if (slots[i].inten < dim) { idx = i; break; }
    }
    if (idx < 0) break;
    const slot = slots[idx];
    slot.fx = c.fx;
    slot.ti = targetOf(c);
    slot.inten = Math.min(slot.inten, dim);
    assigned.add(c.fx);
    changed.push(idx);
  }
  return { changed };
}

/**
 * 引导：某个 24m 区块的目标亮度倍率（旧 applyLampGuide 的观感，保持兼容）。
 * @param {{cx:number, playerX:number, dir:number, half:number, gain?:number}} o
 */
export function guideChunkTarget({ cx, playerX, dir, half, gain = 2.5 }) {
  const dNear = (cx - half - playerX) * dir;
  const dFar = (cx + half - playerX) * dir;
  if (dFar < 0) return Math.max(0, 1 + dFar / 12);          // 整块在身后：12m 内渐灭
  if (dNear <= 0) return 1;                                  // 玩家正在这块：正常亮度
  return 1 + (gain - 1) * Math.min(1, dNear / 30);           // 前方渐亮
}

/**
 * 引导是否生效：SEARCH(0) / FINAL(2)；C 阶段起**跨层也生效**（路径会经楼梯下楼），
 * 不再要求玩家与目标同层。TRIP(3)/CUTSCENE(1) 自动不生效。
 */
export function guideIsActive(state, beatFloor) {
  return (state === 0 || state === 2) && beatFloor !== null && beatFloor !== undefined;
}

/** 颜色单帧允许变化量（给测试/断言用） */
export function colorStepAllowance(dt) {
  return COLOR_SLEW * dt;
}
