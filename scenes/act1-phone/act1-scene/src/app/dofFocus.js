// 第一幕 · 自动对焦距离源（纯数学，可 node 直接测试；不依赖 THREE/DOM）
//
// render-visual R15：DOF 从“固定 5m + 手机平面混合”升级为真实距离对焦：
//   · 看路 = 相机沿视线中心到前方**场景实际表面**的距离（world.segmentBlocked 步进 + 二分细化）；
//   · 无命中 → 合理 fallback（默认 9m，范围 8–10m）；
//   · 看手机（phoneK 高）= 手机屏幕真实距离（device.focusDistance），由 render 按 phoneK 平滑过渡。
//
// 本模块只算数：world 只要求有 { segmentBlocked(ax,ay,az,bx,by,bz) }；camera 只用 position/matrixWorld。

export const DOF_PROBE = Object.freeze({
  min: 0.5,        // m：最近探测
  max: 20,         // m：最远探测
  step: 0.75,      // m：粗步长（低成本）
  fallback: 9,     // m：全程无命中
  refine: 6,       // 二分细化迭代次数
  hz: 12,          // 10–15Hz 节流
});

const finite = (v, d) => (Number.isFinite(v) ? v : d);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** 从 camera 取世界视线方向：相机朝自身 -Z；用 matrixWorld 的第三列（纯数学，不依赖 THREE） */
export function cameraForward(camera) {
  if (!camera) return null;
  const m = camera.matrixWorld;
  if (m && m.elements && m.elements.length >= 16) {
    const e = m.elements;
    const x = -e[8], y = -e[9], z = -e[10];
    const len = Math.hypot(x, y, z);
    if (len > 1e-9 && Number.isFinite(len)) return { x: x / len, y: y / len, z: z / len };
  }
  // 兼容测试替身：{dir:{x,y,z}} 直接给方向
  if (camera.dir && Number.isFinite(camera.dir.x)) {
    const len = Math.hypot(camera.dir.x, camera.dir.y, camera.dir.z) || 1;
    return { x: camera.dir.x / len, y: camera.dir.y / len, z: camera.dir.z / len };
  }
  return null;
}

/**
 * 沿视线从 min→max 步进找第一个被场景挡住的距离（命中后二分细化）。
 * @returns {number} 有限距离（[min,max]），无命中/参数非法 → fallback
 */
export function lookMetersAlongRay(world, camera, opts = {}) {
  const C = { ...DOF_PROBE, ...(opts || {}) };
  const fallback = clamp(finite(C.fallback, DOF_PROBE.fallback), C.min, C.max);
  if (!world || typeof world.segmentBlocked !== 'function') return fallback;
  const pos = camera && camera.position;
  const dir = cameraForward(camera);
  if (!pos || !dir) return fallback;
  const ox = finite(pos.x, 0), oy = finite(pos.y, 0), oz = finite(pos.z, 0);
  if (!Number.isFinite(ox) || !Number.isFinite(oy) || !Number.isFinite(oz)) return fallback;
  const blocked = (d) => {
    const x = ox + dir.x * d, y = oy + dir.y * d, z = oz + dir.z * d;
    try { return !!world.segmentBlocked(ox, oy, oz, x, y, z); } catch (e) { return false; }
  };
  const min = clamp(finite(C.min, DOF_PROBE.min), 0.05, 100);
  const max = clamp(finite(C.max, DOF_PROBE.max), min, 200);
  const step = clamp(finite(C.step, DOF_PROBE.step), 0.1, 5);
  const refine = Math.max(0, Math.min(12, Math.round(finite(C.refine, DOF_PROBE.refine))));
  let prev = min;
  for (let d = min; d <= max + 1e-9; d += step) {
    if (blocked(d)) {
      let lo = prev, hi = d;
      for (let i = 0; i < refine; i++) {
        const mid = (lo + hi) * 0.5;
        if (blocked(mid)) hi = mid; else lo = mid;
      }
      const hit = clamp((lo + hi) * 0.5, min, max);
      return Number.isFinite(hit) ? hit : fallback;
    }
    prev = d;
  }
  return fallback;
}

/** 旧接口 setDofBaseline 的兼容焦点：看路=真实距离，看手机=手机距离，按 phoneK 平滑混合 */
export function blendedFocusMeters(lookMeters, phoneMeters, phoneK, fallback = DOF_PROBE.fallback) {
  const look = clamp(finite(lookMeters, fallback), DOF_PROBE.min, DOF_PROBE.max);
  const k = clamp(finite(phoneK, 0), 0, 1);
  const phone = finite(phoneMeters, null);
  if (k <= 0 || phone === null || phone <= 0) return look;
  const mixed = look * (1 - k) + phone * k;
  return clamp(Number.isFinite(mixed) ? mixed : look, 0.05, 200);
}

/** 节流采样器：10–15Hz；phoneK 高（看手机）时跳过重算，保持上次值 */
export class LookMeter {
  constructor(opts = {}) {
    const hz = clamp(finite(opts.hz, DOF_PROBE.hz), 1, 30);
    this.hz = hz;
    this.interval = 1 / hz;
    this.value = clamp(finite(opts.fallback, DOF_PROBE.fallback), DOF_PROBE.min, DOF_PROBE.max);
    this.hasHit = false;
    this.samples = 0;
    this._acc = this.interval;   // 第一次调用立刻算
    this.lastReason = 'init';
  }

  reset(value = DOF_PROBE.fallback) {
    this.value = clamp(finite(value, DOF_PROBE.fallback), DOF_PROBE.min, DOF_PROBE.max);
    this.hasHit = false;
    this.samples = 0;
    this._acc = this.interval;
    this.lastReason = 'reset';
    return this.value;
  }

  /** @returns {{value:number, fresh:boolean, reason:string}} */
  update(dt, world, camera, opts = {}) {
    const d = Math.max(0, Math.min(0.5, finite(dt, 0)));
    this._acc += d;
    const phoneK = clamp(finite(opts.phoneK, 0), 0, 1);
    if (phoneK > 0.85) {                // 看手机为主：不必强算前方场景（保留上次值）
      this.lastReason = 'phone';
      return { value: this.value, fresh: false, reason: 'phone' };
    }
    if (this._acc < this.interval) return { value: this.value, fresh: false, reason: 'throttle' };
    this._acc = 0;
    const v = lookMetersAlongRay(world, camera, opts);
    this.value = clamp(finite(v, DOF_PROBE.fallback), DOF_PROBE.min, DOF_PROBE.max);
    this.hasHit = this.value !== clamp(finite(opts.fallback, DOF_PROBE.fallback), DOF_PROBE.min, DOF_PROBE.max);
    this.samples++;
    this.lastReason = 'probe';
    return { value: this.value, fresh: true, reason: 'probe' };
  }
}
