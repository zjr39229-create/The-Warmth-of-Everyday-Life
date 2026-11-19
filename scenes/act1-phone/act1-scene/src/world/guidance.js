// 光球路线与感应灯引导。
import { CFG } from '../config.js';
import { sensorBrightness, sensorBaseline } from './lampLogic.js';
import { LampRig } from './lampRig.js';
import { guideState } from './guideState.js';

const CHUNK = CFG.chunk;
const FLOOR_H = CFG.floorH;
const HALF_CHUNK = CHUNK / 2;

/** 引导常量（验收判据的数字都在这里，测试直接引用，避免 magic number 散落）。 */
export const GUIDE = {
  NEAR: 8,            // 脚下/玩家块：d ∈ [-2, 8) → 1.0
  FAR: 34,            // 前方 8–34m 线性渐亮到 GAIN
  GAIN: 2.2,          // 光球方向 / 路线前方目标亮度
  STAIR_GAIN: 1.7,    // 跨层 / 楼梯段
  NORMAL: 1.0,        // 玩家所在块正常亮度
  OFF: 0.06,          // 非路线 / 身后熄灭
  DECOR: 0.35,        // 引导期间 chunk 级装饰发光（与旧 look-dev 一致）
  STAIR_DECOR: 1.0,   // 楼梯 chunk 的装饰发光绝不压暗（U37：台阶可见度）
  BEHIND_D: -1.0,     // 路线模式：d 小于它算"身后"
  SENSOR_BASE: 0.06,  // 引导关闭时 = sensor 模式
  URGENCY_FAR_CUT: 10,// urgency=1 时渐亮终点提前 10m（灯流更急）
  MAX_NODES: 256,     // 单帧消费 path 节点的上限（orb 一屏最多 ~180）
  // ---- 7-a 光球方向灯 ----
  ORB_DIR_TAU: 0.3,   // 方向平滑时间常数（s）：转向时灯流/云团连续过渡（0.25–0.4 区间）
  ORB_LOOKAHEAD: 8,   // 从 orb.pos 沿 path 前视 8m 求"下一段飞行方向"
  ORB_WINDOW_BACK: -2,// 沿光球方向投影 d < -2m = 反方向/身后 → 暗
  OFF_CAP: 0.1,       // 反方向回落上限（sensor 基线封顶 ≤0.1）
  ORB_MIN_DIR: 0.75,  // 水平方向向量最短长度（米），太短说明在原地/垂直，退回兜底

};

const EMPTY_SET = new Set();
const _num = (v, fb) => (Number.isFinite(v) ? +v : fb);

/** 帧间隔消毒：NaN/负数 → 0；上限 0.1s（与主循环一致）；不用累加 dt 做动画。 */
export function sanitizeDt(dt) {
  const v = +dt;
  if (!Number.isFinite(v) || v <= 0) return 0;
  return v > 0.1 ? 0.1 : v;
}

/**
 * 路线距离 → 目标亮度（纯函数，验收判据的数字都在这里）：
 *   d < BEHIND_D(=-1)      → 0.06   （身后熄灭）
 *   -1 <= d < NEAR(8)      → 1.0    （脚下/玩家块正常）
 *   8 <= d < FAR(34)       → 1.0 → 2.2 线性渐亮
 *   d >= FAR               → 2.2    （路线全亮）
 */
export function routeBandTarget(d, near = GUIDE.NEAR, far = GUIDE.FAR, gain = GUIDE.GAIN) {
  const dd = Number.isFinite(d) ? d : 0;
  if (dd < GUIDE.BEHIND_D) return GUIDE.OFF;
  if (dd < near) return GUIDE.NORMAL;
  if (dd < far) return GUIDE.NORMAL + (gain - GUIDE.NORMAL) * ((dd - near) / (far - near));
  return gain;
}

/** 单盏 fixture 的目标亮度（纯函数，决策顺序 = 楼梯/跨层 > 玩家块 > 非路线 > 距离带）。 */
export function fixtureTarget({ onRoute = false, isPlayerChunk = false, isStair = false, crossFloor = false, dist = 0, near = GUIDE.NEAR, far = GUIDE.FAR } = {}) {
  if (onRoute && (isStair || crossFloor)) return GUIDE.STAIR_GAIN;
  if (!onRoute) return isPlayerChunk ? (isStair ? GUIDE.STAIR_GAIN : GUIDE.NORMAL) : GUIDE.OFF;
  if (isPlayerChunk) return GUIDE.NORMAL;
  return routeBandTarget(dist, near, far);
}

/** 节点归一化：接受 orb.path 的多种形状（{cx,f,x,y,z,kind} / {node:{...}} / 只有 cx,f）。
 *
 * 关键：orb.path（orbRoute.buildRoute）的点 y = **设计地面高度 + ORB_H(1.4)**，且楼梯中间平台/
 * 梯段点的 f 可能被填成**小数**（如 2.5）。直接拿这个小数当 chunk 楼层会让路线在楼梯段
 * 匹配不到任何 chunk（灯不亮/楼梯段变黑）。所以：只要有 y，就以
 * `floor(y / floorH)` 反推**物理所在 chunk 楼层**（-ORB_H 不影响 floor：1.4 < 4.2），
 * 只有完全没有 y 时才信调用方给的 f。
 */
function normalizeNode(raw, out) {
  if (!raw || typeof raw !== 'object') return false;
  const inner = raw.node && typeof raw.node === 'object' ? raw.node : raw;
  let cx = Number.isFinite(inner.cx) ? inner.cx : NaN;
  let f = Number.isFinite(inner.f) ? inner.f : NaN;
  let x = Number.isFinite(inner.x) ? +inner.x : NaN;
  let y = Number.isFinite(inner.y) ? +inner.y : NaN;
  let z = Number.isFinite(inner.z) ? +inner.z : NaN;
  if (!Number.isFinite(cx) && Number.isFinite(x)) cx = Math.floor(x / CHUNK);
  if (!Number.isFinite(cx)) return false;
  if (Number.isFinite(y)) f = Math.floor(y / FLOOR_H);       // 物理 chunk 楼层（容忍 f 为小数）
  else if (!Number.isFinite(f)) f = 0;
  else f = Math.floor(f);
  if (!Number.isFinite(x)) x = (cx + 0.5) * CHUNK;
  if (!Number.isFinite(y)) y = f * FLOOR_H;
  if (!Number.isFinite(z)) z = HALF_CHUNK;
  out.cx = cx; out.f = f; out.x = x; out.y = y; out.z = z;
  out.kind = typeof inner.kind === 'string' ? inner.kind : (typeof raw.kind === 'string' ? raw.kind : '');
  return true;
}

export class Guidance {
  constructor({ world = null, player = null, env = null, rig = null, orb = null } = {}) {
    this.world = world;
    this.player = player;
    this.env = env;
    this.rig = rig instanceof LampRig ? rig : new LampRig(rig || {});
    this.active = false;
    this.paused = false;
    this.urgency = 0;
    this.path = [];
    this.lampMode = 'fixture';       // 兼容旧调试面：只保留 fixture 一种实现（无 block 回退）
    this.goal = null;
    this.directions = [];            // 兼容旧调试面（新实现不需要方向表，路径本身就是方向）
    this.stairTarget = null;
    this._frame = 0;
    this._seekT = 0;
    this._snapPending = false;
    // 7-a：光球方向（orb 只读；方向来自 orb.pos + orb.path 前视切线，平滑旋转）
    this._orb = orb || null;
    this._hasOrbDir = false;
    this._orbDirX = 1;               // 平滑后的世界水平方向（单位向量）
    this._orbDirZ = 0;
    this._orbDirTx = 1;              // 本帧观测到的目标方向（未平滑，调试/snapshot 用）
    this._orbDirTz = 0;
    this._orbDirSource = 'none';     // 'path' | 'pos' | 'none'
    this._orbDirSnap = true;         // seek/resume 后第一帧直接对齐（确定性重建）
    this._orbMode = false;           // 本帧是否用光球方向灯（false = 回退路线模式）
    this._worldDirX = 1;             // 实际用于灯/云的方向（orb 方向或路线 dirSign）
    this._worldDirZ = 0;
    // 路线模型（全部复用缓冲，热路径零分配）
    this._nodes = [];
    for (let i = 0; i < GUIDE.MAX_NODES; i++) this._nodes.push({ cx: 0, f: 0, x: 0, y: 0, z: 0, kind: '' });
    this._sBuf = new Float64Array(GUIDE.MAX_NODES);
    this._nCount = 0;
    this._chunkMap = new Map();
    this._chunkPool = [];
    this._pathCompact = [];
    this._routeSet = new Set();
    this._sP = 0;
    this._projIndex = 0;
    this._dirSign = 1;
    this._pcx = 0;
    this._pf = 0;
    this._px = 0; this._pz = HALF_CHUNK; this._feet = 0;
    this._airWalls = [];
    this._seals = [];
  }

  /** 7-a 防御性接线：app 未升级 ctx 时也能把 orb 绑进来。 */
  setOrb(orb) {
    this._orb = orb || null;
    if (!orb) {
      this._hasOrbDir = false;
      this._orbDirSource = 'none';
      this._orbMode = false;
    }
    return this;
  }

  /** 7-a 防御性接线：bind({ orb, player, world, env })，字段缺省不改。 */
  bind(opts = {}) {
    if (Object.prototype.hasOwnProperty.call(opts, 'orb')) this.setOrb(opts.orb);
    if (opts.player) this.player = opts.player;
    if (opts.world) this.world = opts.world;
    if (opts.env) this.env = opts.env;
    return this;
  }

  /** 难度/紧迫度 0..1（0 满电、1 没电）：NaN/越界钳制；幂等。 */
  setUrgency(v) {
    const n = +v;
    this.urgency = Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
    guideState.urgency = this.urgency;
    return this.urgency;
  }

  /** 暂停引导（trip / 过场）：立即清空气墙与雾封；幂等。灯回落到 sensor 基线。 */
  pause() {
    if (this.paused) return this;
    this.paused = true;
    this.active = false;
    guideState.active = false;
    return this;
  }

  /** 恢复引导：幂等；下一帧从当前 path/区域重建（不要求调用方补历史）。 */
  resume() {
    if (!this.paused) return this;
    this.paused = false;
    this._orbDirSnap = true;      // 方向重建（确定性）
    return this;
  }

  /** 调试/测试：跳到 t 后确定性重建（清历史平滑，下一帧直接把目标/方向写成最终值）。 */
  seek(t) {
    const n = +t;
    this._seekT = Number.isFinite(n) ? n : 0;
    this._snapPending = true;
    this._orbDirSnap = true;
    return this;
  }

  /**
   * 每帧：光球方向 → 目标亮度（数据）→ 云块/空气墙 → lampRig 收敛写色。
   * @param {number} dt 真实帧间隔
   * @param {{player?:object, orb?:object, path?:Array}} ctx
   *        orb = 光球实例（只读 .pos/.path/.state；缺省时用 setOrb() 绑定的实例）
   *        path = orb.path 快照（节点序列，含跨层）
   */
  update(dt, ctx = {}) {
    const world = this.world;
    const dtc = sanitizeDt(dt);
    this._frame++;
    const p = ctx.player || this.player;
    let path = this.path;
    if (ctx && Object.prototype.hasOwnProperty.call(ctx, 'path')) path = Array.isArray(ctx.path) ? ctx.path : [];
    this.path = path;
    // ---- 光球（防御性：ctx.orb 优先；app 尚未接 ctx.orb 时退回 setOrb 绑定） ----
    let orb = ctx.orb || ctx.orbLike || null;
    if (orb) this._orb = orb;
    else orb = this._orb;
    // ---- 玩家位置（NaN/Infinity 一律归零，绝不让坏输入污染灯色） ----
    let px = 0, py = 0, pz = HALF_CHUNK, feet = 0, hasPlayer = false;
    if (p) {
      const pos = p.pos || p;
      px = _num(pos.x, 0); py = _num(pos.y, 0); pz = _num(pos.z, HALF_CHUNK);
      feet = Number.isFinite(+p.feet) ? +p.feet : py;
      hasPlayer = true;
    }
    // ---- 7-a：推导光球下一段飞行方向（每帧都更新，即使 paused 也要保持收敛） ----
    const orbDirOk = hasPlayer && this._updateOrbDir(orb, px, py, pz, dtc, !this.paused);
    const active = !!world && hasPlayer && !this.paused && (path.length > 0 || orbDirOk);
    this.active = active;
    this._px = px; this._pz = pz; this._feet = feet;
    this._pcx = Math.floor(px / CHUNK);
    this._pf = Math.floor((feet + 0.4) / FLOOR_H);
    // 1) 路线模型（orb.path 可能原地更新 → 每帧重建；纯数值、零分配）
    if (path.length) this._rebuildRoute(px, py, pz);
    else this._resetRoute();
    // 实际用于灯/云的世界方向：有光球方向用光球方向，否则回退到路线左右
    if (orbDirOk) { this._worldDirX = this._orbDirX; this._worldDirZ = this._orbDirZ; }
    else { this._worldDirX = this._dirSign; this._worldDirZ = 0; }
    // 2) 目标亮度（只写数据，不碰颜色；orbDirOk → 光球方向灯）
    if (world) this._writeTargets(active, orbDirOk);
    // 4) 收敛 + 写色（lampRig 是唯一写入口；永远执行，放在所有分支之前）
    if (world) {
      const envColor = this.env && this.env.state ? this.env.state.lampColor : null;
      if (this._snapPending) { this.rig.snap(world, envColor); this._snapPending = false; }
      else this.rig.step(dtc, world, envColor);
    }
    // 5) 发布共享只读状态（fog.js / stream.js / 旧门禁读取）
    this._publish(active);
    return this;
  }

  // -------------------------------------------------------------------------
  // 7-a：光球下一段飞行方向
  // -------------------------------------------------------------------------
  /**
   * 从 orb.pos + orb.path 推导"光球将要飞向的方向"（世界水平单位向量）：
   *   · path 优先：找离 orb.pos 最近的 path 点，沿折线**向前前视 ORB_LOOKAHEAD(8m)**，
   *     方向 = 前视点 − orb.pos 的水平归一化（楼梯段 z 分量自然出现，转向/下楼同样成立）；
   *   · path 缺失（刚 reseat / 隐藏）时退化：player→orb.pos 水平方向（orb 在前方 → 灯往前）；
   *   · 两者都不可用 → 返回 false（上层回退路线模式）。
   * 方向按 ORB_DIR_TAU 做角度平滑（最短弧），转向时灯流/云团连续过渡、不跳变。
   * @returns {boolean} 本帧是否拿到了有效方向
   */
  _updateOrbDir(orb, px, py, pz, dt, enabled) {
    if (!enabled || !orb) {
      this._hasOrbDir = false;
      this._orbMode = false;
      this._orbDirSource = 'none';
      return false;
    }
    const state = orb.state;
    const pts = Array.isArray(orb.path) ? orb.path : null;
    const hasPath = !!(pts && pts.length > 1);
    if (state === 'HIDDEN' && !hasPath) {    // 未生成/隐藏且无路线：不猜方向（回退路线模式）
      this._hasOrbDir = false;
      this._orbMode = false;
      this._orbDirSource = 'none';
      return false;
    }
    const pos = orb.pos;
    const ox = pos && Number.isFinite(pos.x) ? +pos.x : NaN;
    const oy = pos && Number.isFinite(pos.y) ? +pos.y : NaN;
    const oz = pos && Number.isFinite(pos.z) ? +pos.z : NaN;
    let tx = 0, tz = 0, ok = false, src = 'none';
    if (hasPath) {
      // 最近 path 点（没有 orb.pos 时从 path[0] 开始）
      let i0 = 0, bd = Infinity;
      const refX = Number.isFinite(ox) ? ox : NaN;
      const refZ = Number.isFinite(oz) ? oz : NaN;
      for (let i = 0; i < pts.length; i++) {
        const q = pts[i];
        if (!q || !Number.isFinite(+q.x) || !Number.isFinite(+q.z)) continue;
        const d = (Number.isFinite(refX) && Number.isFinite(refZ))
          ? (q.x - refX) * (q.x - refX) + (q.z - refZ) * (q.z - refZ)
          : (i === 0 ? 0 : Infinity);
        if (d < bd) { bd = d; i0 = i; }
      }
      // 起点：orb.pos（有）否则最近的 path 点
      let ax = Number.isFinite(ox) ? ox : +pts[i0].x;
      let az = Number.isFinite(oz) ? oz : +pts[i0].z;
      const sx = ax, sz = az;
      let acc = 0, j = i0;
      while (j < pts.length - 1 && acc < GUIDE.ORB_LOOKAHEAD) {
        const b = pts[j + 1];
        if (!b || !Number.isFinite(+b.x) || !Number.isFinite(+b.z)) { j++; continue; }
        const bx = +b.x, bz = +b.z;
        const seg = Math.hypot(bx - ax, bz - az);
        if (seg > 1e-6) { acc += seg; ax = bx; az = bz; }
        j++;
      }
      let dx = ax - sx, dz = az - sz;
      let L = Math.hypot(dx, dz);
      if (L < GUIDE.ORB_MIN_DIR) {
        // 前视点太近（原地悬停/垂直段）：沿最近 path 段的水平方向兜底
        const a = pts[i0], b = pts[Math.min(pts.length - 1, i0 + 1)];
        if (a && b && Number.isFinite(+a.x) && Number.isFinite(+a.z) && Number.isFinite(+b.x) && Number.isFinite(+b.z)) {
          dx = +b.x - +a.x; dz = +b.z - +a.z; L = Math.hypot(dx, dz);
        }
      }
      if (L >= GUIDE.ORB_MIN_DIR) { tx = dx / L; tz = dz / L; ok = true; src = 'path'; }
      void oy; void py;
    }
    if (!ok && Number.isFinite(ox) && Number.isFinite(oz)) {
      const dx = ox - px, dz = oz - pz;
      const L = Math.hypot(dx, dz);
      if (L > 2.0) { tx = dx / L; tz = dz / L; ok = true; src = 'pos'; }
    }
    if (!ok) {
      this._hasOrbDir = false;
      this._orbMode = false;
      this._orbDirSource = 'none';
      return false;
    }
    this._orbDirTx = tx; this._orbDirTz = tz;
    if (this._orbDirSnap || !this._hasOrbDir) {
      this._orbDirX = tx; this._orbDirZ = tz;
    } else {
      // 最短弧角度平滑（处理 ±180° 掉头，不经过零向量）
      const a0 = Math.atan2(this._orbDirZ, this._orbDirX);
      const a1 = Math.atan2(tz, tx);
      let da = a1 - a0;
      da = ((da + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      const k = 1 - Math.exp(-Math.max(0, dt) / GUIDE.ORB_DIR_TAU);
      const a = a0 + da * k;
      this._orbDirX = Math.cos(a);
      this._orbDirZ = Math.sin(a);
    }
    this._orbDirSnap = false;
    this._hasOrbDir = true;
    this._orbMode = true;
    this._orbDirSource = src;
    return true;
  }

  // -------------------------------------------------------------------------
  // 路线模型
  // -------------------------------------------------------------------------
  _rebuildRoute(px, py, pz) {
    const path = this.path;
    const maxN = Math.min(path.length, GUIDE.MAX_NODES);
    let n = 0;
    let s = 0;
    let prevX = 0, prevY = 0, prevZ = 0;
    for (let i = 0; i < maxN; i++) {
      const nd = this._nodes[n];
      if (!normalizeNode(path[i], nd)) continue;
      if (n > 0) {
        const pn = this._nodes[n - 1];
        if (pn.cx === nd.cx && pn.f === nd.f
          && Math.abs(pn.x - nd.x) < 1e-4 && Math.abs(pn.y - nd.y) < 1e-4 && Math.abs(pn.z - nd.z) < 1e-4) continue;
        s += Math.hypot(nd.x - prevX, nd.y - prevY, nd.z - prevZ);
      }
      this._sBuf[n] = s;
      prevX = nd.x; prevY = nd.y; prevZ = nd.z;
      n++;
    }
    this._nCount = n;
    // chunk 级信息：同一 (cx,f) 只取路径上第一次出现（离玩家最近的那段）
    this._chunkMap.clear();
    let ci = 0;
    for (let i = 0; i < n; i++) {
      const nd = this._nodes[i];
      const key = nd.cx + ',' + nd.f;
      if (this._chunkMap.has(key)) continue;
      let info = this._chunkPool[ci];
      if (!info) info = this._chunkPool[ci] = { key: '', cx: 0, f: 0, s: 0, x: 0, dir: 1, nodeIndex: 0, isStair: false };
      ci++;
      info.key = key; info.cx = nd.cx; info.f = nd.f;
      info.s = this._sBuf[i]; info.x = nd.x; info.nodeIndex = i;
      info.isStair = nd.kind === 'landing' || nd.kind === 'flight' || nd.kind === 'mid' || nd.kind === 'lowerLanding';
      this._chunkMap.set(key, info);
    }
    for (let j = 0; j < ci; j++) this._chunkPool[j].dir = this._dirAt(this._chunkPool[j].nodeIndex);
    this._routeSet.clear();
    for (const key of this._chunkMap.keys()) this._routeSet.add(key);
    // 紧凑节点表（旧调试面 guideState.path）
    const arr = this._pathCompact;
    while (arr.length < n) arr.push({ cx: 0, f: 0 });
    arr.length = n;
    for (let i = 0; i < n; i++) { arr[i].cx = this._nodes[i].cx; arr[i].f = this._nodes[i].f; }
    // 玩家在路线上的弧长投影 + 该处的路线方向
    this._sP = this._projectOnPath(px, py, pz);
    const pInfo = this._chunkMap.get(this._pcx + ',' + this._pf);
    this._dirSign = pInfo ? pInfo.dir : this._dirAt(this._projIndex);
    this.goal = arr.length ? arr[arr.length - 1] : null;
  }

  _resetRoute() {
    this._nCount = 0;
    this._chunkMap.clear();
    this._routeSet.clear();
    this._pathCompact.length = 0;
    this._sP = 0;
    this._projIndex = 0;
    this.goal = null;
  }

  /** 路线在节点 i 附近的 x 方向（走廊只有左右；跨层段沿用前后的水平趋势）。 */
  _dirAt(i) {
    const n = this._nCount;
    if (n < 2) return 1;
    const ii = Math.max(0, Math.min(n - 1, i | 0));
    const nd = this._nodes[ii];
    for (let j = ii + 1; j < n; j++) {
      const d = this._nodes[j].x - nd.x;
      if (Math.abs(d) > 6) return Math.sign(d) || 1;
    }
    for (let j = ii - 1; j >= 0; j--) {
      const d = nd.x - this._nodes[j].x;
      if (Math.abs(d) > 6) return Math.sign(d) || 1;
    }
    return Math.sign(this._nodes[n - 1].x - this._nodes[0].x) || 1;
  }

  /**
   * 玩家位置投影到路线折线：返回带符号弧长 s（玩家在路线起点之前时 s<0）。
   * 关键：orb.path 常常**从玩家前方 8m 开始**——如果只在 [0,total] 上 clamp，
   * 起点那一块的灯会被算成"身后"而熄灭。这里对首/尾线段做线性外推，保留这段距离。
   * 内部记录最近线段下标（用于方向）。
   */
  _projectOnPath(px, py, pz) {
    const n = this._nCount;
    if (n <= 1) { this._projIndex = 0; return 0; }
    let bestD = Infinity, bestS = 0, bestI = 0;
    for (let i = 0; i < n - 1; i++) {
      const a = this._nodes[i], b = this._nodes[i + 1];
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const len2 = dx * dx + dy * dy + dz * dz;
      let t = len2 > 1e-9 ? ((px - a.x) * dx + (py - a.y) * dy + (pz - a.z) * dz) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = a.x + dx * t, qy = a.y + dy * t, qz = a.z + dz * t;
      const d2 = (px - qx) * (px - qx) + (py - qy) * (py - qy) + (pz - qz) * (pz - qz);
      if (d2 < bestD) {
        bestD = d2; bestI = i;
        bestS = this._sBuf[i] + (this._sBuf[i + 1] - this._sBuf[i]) * t;
      }
    }
    this._projIndex = bestI;
    // 首段外推：玩家在路线起点之前 → 负弧长（路线起点距玩家越远越负）
    if (bestI === 0 && bestS <= 1e-9) {
      const a = this._nodes[0], b = this._nodes[1];
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const len2 = dx * dx + dy * dy + dz * dz;
      if (len2 > 1e-9) {
        const proj = ((px - a.x) * dx + (py - a.y) * dy + (pz - a.z) * dz) / len2;
        if (proj < 0) return proj * Math.sqrt(len2);
      }
    }
    // 尾段外推：玩家已越过路线终点 → 正弧长
    if (bestI === n - 2 && Math.abs(bestS - this._sBuf[n - 1]) < 1e-9) {
      const a = this._nodes[n - 2], b = this._nodes[n - 1];
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const len2 = dx * dx + dy * dy + dz * dz;
      if (len2 > 1e-9) {
        const proj = ((px - a.x) * dx + (py - a.y) * dy + (pz - a.z) * dz) / len2;
        if (proj > 1) return this._sBuf[n - 1] + (proj - 1) * Math.sqrt(len2);
      }
    }
    return bestS;
  }

  // -------------------------------------------------------------------------
  // 目标亮度（数据）
  // -------------------------------------------------------------------------
  /**
   * 写每盏灯的目标亮度。
   * @param {boolean} active
   * @param {boolean} orbMode true = 7-a 光球方向灯（方向窗口）；false = 回退路线模式
   */
  _writeTargets(active, orbMode) {
    const world = this.world;
    const far = GUIDE.FAR - GUIDE.URGENCY_FAR_CUT * this.urgency;
    const near = GUIDE.NEAR;
    const pcx = this._pcx, pf = this._pf;
    const dirX = this._worldDirX, dirZ = this._worldDirZ;
    const px = this._px || 0, pz = this._pz || HALF_CHUNK;
    for (const rec of world.chunks.values()) {
      if (!rec.hasLamp || !rec.lampColorAttr || !rec.lampColorBase) continue;
      const st = this.rig.attach(rec);
      if (!st.nFx && !st.nV) continue;
      const sensorGain = sensorBrightness(rec.sensor || 0);
      const sensorBack = sensorBaseline(rec.sensor || 0, GUIDE.OFF_CAP);
      const isStair = rec.type === 'stair' || rec.type === 'roof_stair';
      const isPlayerChunk = rec.cx === pcx && rec.f === pf;
      if (!active) {
        st.decorTarget = sensorGain;
        for (let i = 0; i < st.nFx; i++) st.targets[i] = sensorGain;
        continue;
      }
      st.decorTarget = isStair ? GUIDE.STAIR_DECOR : GUIDE.DECOR;
      const info = this._chunkMap.get(rec.cx + ',' + rec.f);
      const onRoute = !!info;
      const crossFloor = !!info && info.f !== pf;
      const playerGain = isStair ? GUIDE.STAIR_GAIN : GUIDE.NORMAL;
      if (!orbMode) {
        // -------- 回退：第一轮路线模式（orb 不可用时保证不黑屏） --------
        if (!onRoute) {
          const t = isPlayerChunk ? playerGain : GUIDE.OFF;
          for (let i = 0; i < st.nFx; i++) st.targets[i] = t;
          continue;
        }
        const fixturesR = rec.fixtures || [];
        for (let i = 0; i < st.nFx; i++) {
          const fx = fixturesR[i];
          if (!fx || crossFloor || isStair) { st.targets[i] = GUIDE.STAIR_GAIN; continue; }
          if (isPlayerChunk) { st.targets[i] = GUIDE.NORMAL; continue; }
          const d = info.s - this._sP + (fx.x - info.x) * info.dir;
          st.targets[i] = routeBandTarget(d, near, far);
        }
        this._fixStairFloor(rec, st, isStair);
        continue;
      }
      // -------- 7-a：光球方向灯 --------
      // 玩家所在块保持正常（脚下不黑；楼梯块 1.7 保 U37 台阶可见度）；
      // 其余灯具：沿光球方向的水平投影 d 决定亮度，反方向 ≤ OFF_CAP。
      if (isPlayerChunk) {
        for (let i = 0; i < st.nFx; i++) st.targets[i] = playerGain;
        continue;
      }
      const fixtures = rec.fixtures || [];
      for (let i = 0; i < st.nFx; i++) {
        const fx = fixtures[i];
        if (!fx || !Number.isFinite(fx.x) || !Number.isFinite(fx.z)) { st.targets[i] = sensorBack; continue; }
        const d = (fx.x - px) * dirX + (fx.z - pz) * dirZ;
        if (d < GUIDE.ORB_WINDOW_BACK) { st.targets[i] = sensorBack; continue; }
        let t = routeBandTarget(d, near, far);
        if ((isStair || (crossFloor && onRoute)) && t < GUIDE.STAIR_GAIN) t = GUIDE.STAIR_GAIN;
        st.targets[i] = t;
      }
    }
  }

  /** 楼梯 chunk 的 fixture 亮度不得低于玩家块正常值（U37：台阶/踏面前缘可读）。 */
  _fixStairFloor(rec, st, isStair) {
    if (!isStair) return;
    for (let i = 0; i < st.nFx; i++) if (st.targets[i] < GUIDE.STAIR_GAIN) st.targets[i] = GUIDE.STAIR_GAIN;
  }

  // -------------------------------------------------------------------------
  _publish(active) {
    if (!active) {
      guideState.active = false;
      guideState.path = this._pathCompact;
      guideState.route = EMPTY_SET;
      guideState.goal = null;
      guideState.playerNode = null;
      guideState.stairTarget = null;
      guideState.urgency = this.urgency;
      guideState.orbMode = false;
      guideState.orbDirOk = false;
      guideState.cloudRegionX = null;
      guideState.cloudRegionF = null;
      guideState.cloudRegionDir = 0;
      guideState.cloudFadePhase = 'steady';
      guideState.sealCountDense = 0;
      guideState.sealCountLight = 0;
      return;
    }
    guideState.active = true;
    guideState.path = this._pathCompact;
    guideState.route = this._routeSet;
    guideState.goal = this.goal;
    guideState.playerNode = { cx: this._pcx, f: this._pf };
    guideState.stairTarget = this.stairTarget;
    guideState.urgency = this.urgency;
    guideState.orbMode = this._orbMode;
    guideState.orbDirOk = this._hasOrbDir;
    guideState.orbDirX = this._hasOrbDir ? +this._worldDirX.toFixed(4) : 0;
    guideState.orbDirZ = this._hasOrbDir ? +this._worldDirZ.toFixed(4) : 0;
    guideState.updatedAt = this._frame;
  }

  /** 可序列化快照（测试/调试）。{route, airWalls, path, seals, lamps} 是契约字段。 */
  snapshot() {
    const lamps = this.rig.snapshot(this.world);
    return {
      active: this.active,
      paused: this.paused,
      urgency: this.urgency,
      mode: this._orbMode ? 'orb' : 'route',
      orbMode: this._orbMode,
      orbDir: {
        x: +this._worldDirX.toFixed(4),
        z: +this._worldDirZ.toFixed(4),
        smoothed: [+this._orbDirX.toFixed(4), +this._orbDirZ.toFixed(4)],
        target: [+this._orbDirTx.toFixed(4), +this._orbDirTz.toFixed(4)],
        source: this._orbDirSource,
      },
      path: this._pathCompact.map((n) => ({ cx: n.cx, f: n.f })),
      route: Array.from(this._routeSet),
      airWalls: [],
      seals: [],
      playerNode: { cx: this._pcx, f: this._pf },
      playerPos: { x: +this._px.toFixed(3), y: +this._feet.toFixed(3), z: +this._pz.toFixed(3) },
      goal: this.goal ? { cx: this.goal.cx, f: this.goal.f } : null,
      sPlayer: +this._sP.toFixed(3),
      dirSign: this._dirSign,
      seekT: this._seekT,
      frames: this._frame,
      lamps,
    };
  }
}

/**
 * 工厂：创建 + 挂旧调试面（window.__GUIDE / __GUIDE_STATE，不新增其它全局）。
 * App 接线用这个；纯 node 测试直接 new Guidance()。
 */
export function createGuidance(deps = {}) {
  const g = new Guidance(deps);
  if (typeof window !== 'undefined') {
    window.__GUIDE = g;
    window.__GUIDE_STATE = guideState;
  }
  return g;
}
