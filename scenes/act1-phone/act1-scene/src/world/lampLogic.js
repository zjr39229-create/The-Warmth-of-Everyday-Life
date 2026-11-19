// 灯池 / 灯引导的纯逻辑（不依赖 THREE / WebGL / DOM）。
//
// 分工（2026-11-17 重构后，单一写入口）：
//   · stream.updateSensors      → 只维护 rec.sensor 数值（不让任何模块写灯色）；
//   · guidance.js               → 只把目标亮度写进 rec.lampState.targets（数据）；
//   · lampRig.js                → 唯一把亮度写进顶点色/材质色的地方（颜色 SLA + 平滑都在这）；
//   · engine.updateLampPool     → 只读 sensor/kind 算 PointLight 强度（属于自己的通道）。
// 本文件保留灯池需要的纯函数，供 engine 与 node 门禁共用（test/lamp-logic.mjs）。
//
// A2 的三条回归（值不能改）：
//   ① 可见灯位不瞬移（换绑只允许发生在强度 < DIM 的熄灭过渡里）
//   ② 灯颜色无硬跳（单帧变化上限 = COLOR_SLEW * dt）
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

/**
 * 反方向/身后的回落亮度：sensor 基线但**封顶** cap（默认 0.1，见 guidance GUIDE.OFF_CAP）。
 * 第二轮 7-a 用户要求"反方向不亮"：不跟随 sensor 亮到 1.0。
 */
export function sensorBaseline(sensor, cap = 0.1) {
  const b = sensorBrightness(sensor);
  return b < cap ? b : cap;
}

/** 某盏灯（fixture）在槽位里的目标强度（engine 的 PointLight 通道，只读 sensor/kind） */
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

/** 颜色单帧允许变化量（给测试/断言用） */
export function colorStepAllowance(dt) {
  return COLOR_SLEW * dt;
}
