import * as THREE from 'three';
import { CFG } from '../config.js';
import { buildChunk, chunkKey } from './generator.js';
import { ROOF, isStairColumn, forceColumnKind, clearColumnKind, chunkType } from './layout.js';
import { setWallOverlap } from './kit.js';

/**
 * Streams the single endless building row (cz = 0) along X.
 *
 * 楼层窗口（B · 无限向下）：玩家所在层 ± 窗口内加载，f 可以为负（没有"一楼"这个
 * 硬边界），上面到 ROOF 截止。窗口给 4 层上方，保证从楼梯井往上看能看到楼体而不是
 * 天空开洞；下面给 2 层，保证"下一层一定已经在了"。
 */
const FLOOR_ABOVE = 4;
const FLOOR_BELOW = 2;
// R4 8.5：坠落井道预载每帧最多生成 1 个 chunk（单 chunk 生成成本可能 > genBudgetMs，
// 与普通流式一致：预算只在"开始下一个 chunk 前"检查；cap=1 避免单帧多块造成卡顿）。
const FALL_PRELOAD_PER_FRAME = 1;

export class World {
  constructor(scene) {
    this.scene = scene;
    this.chunks = new Map();
    this.geometryRevision = 0;
    this.queue = [];
    this.queued = new Set();
    this.stats = { built: 0, genMs: 0, lastBuilt: 0, totalGenMs: 0 };
    this.pcx = 1e9; this.pcz = 1e9; this.pf = 1e9;
    this.dirtyDesired = true;
    // R4 8.5：坠落点（fallColumn）+ 长井道分帧预载状态（trip/director 只读）
    this.fall = null;
    this.stats.fallBuilt = 0;
    this.stats.fallLastBuilt = 0;
    this.stats.fallLastMs = 0;
  }


  key(cx, cz, f) { return chunkKey(cx, cz, f); }

  /** 当前楼层窗口（含两端）：[pf - FLOOR_BELOW, min(ROOF, pf + FLOOR_ABOVE)] */
  floorRange(pf = this.pf) {
    return [pf - FLOOR_BELOW, Math.min(ROOF, pf + FLOOR_ABOVE)];
  }

  rebuildDesired(pcx, pcz, pf) {
    this.pcx = pcx; this.pcz = pcz; this.pf = pf;
    this.desired = new Set();
    const R = CFG.loadRadiusXZ;
    const [fLow, fHigh] = this.floorRange(pf);
    for (let cx = pcx - R; cx <= pcx + R; cx++) {
      for (let f = fLow; f <= fHigh; f++) {
        this.desired.add(this.key(cx, 0, f));
      }
    }
    this.dirtyDesired = false;
    this.refreshQueue();
  }

  chunkCenterDist(key) {
    const [cx, cz, f] = key.split(',').map(Number);
    const dx = (cx + 0.5) * CFG.chunk - this.px;
    const dy = (f + 0.5) * CFG.floorH - this.py;
    return Math.sqrt(dx * dx + dy * dy * 2.2);
  }

  refreshQueue() {
    const wanted = [];
    for (const key of this.desired) {
      if (!this.chunks.has(key)) wanted.push(key);
    }
    wanted.sort((a, b) => this.chunkCenterDist(a) - this.chunkCenterDist(b));
    this.queue = wanted;
    this.queued = new Set(wanted);
  }

  update(px, py, pz) {
    this.px = px; this.py = py; this.pz = pz;
    const pcx = Math.floor(px / CFG.chunk);
    const pcz = Math.floor(pz / CFG.chunk);
    const pf = Math.floor((py + 0.4) / CFG.floorH);
    if (pcx !== this.pcx || pf !== this.pf || this.dirtyDesired) {
      this.rebuildDesired(pcx, pcz, pf);
      this.unloadFar();
    }
    const t0 = performance.now();
    let built = 0;
    while (this.queue.length && built < CFG.chunksPerFrame && performance.now() - t0 < CFG.genBudgetMs) {
      const key = this.queue.shift();
      this.queued.delete(key);
      if (this.chunks.has(key)) continue;
      if (!this.desired.has(key)) continue;
      this.load(key);
      built++;
    }
    this.stats.lastBuilt = built;
    // R4 8.5：坠落井道分帧预载（独立小预算；非阻塞，不占普通 desired 队列）
    if (this.fall && this.fall.pending && this.fall.pending.length) {
      this.preloadStep(this.fall.budgetMs);
    } else if (this.fall) {
      this.stats.fallLastBuilt = 0;
      this.stats.fallLastMs = 0;
    }
    if ((this._frame = (this._frame || 0) + 1) % 6 === 0) this.updateSensors();
  }

  load(key) {
    const [cx, cz, f] = key.split(',').map(Number);
    const data = buildChunk(cx, cz, f);
    if (data.group) this.scene.add(data.group);
    data.sensor = 0;
    data.sensorTarget = 0;
    data.wx = (cx + 0.5) * CFG.chunk;
    data.wz = (cz + 0.5) * CFG.chunk;
    data.wy = (f + 0.5) * CFG.floorH;
    // 灯色不在这里初始化：颜色只有 lampRig 一个写入口（首个 update 会对新 chunk 直接 snap
    // 到目标亮度，不会整块白灯闪一帧）。这里只保证亮度状态是全新的。
    data.lampState = null;
    data.sensorClock = 0;
    this.chunks.set(key, data);
    this.geometryRevision++;
    this.stats.built++;
    this.stats.genMs = data.genMs;
    this.stats.totalGenMs += data.genMs;
  }

  unloadFar() {
    const R = CFG.keepRadiusXZ;
    // 楼层也参与卸载（无限向下后，旧楼层会永远留在 chunks 里）
    const keepLow = this.pf - FLOOR_BELOW - 1;
    const keepHigh = Math.min(ROOF, this.pf + FLOOR_ABOVE + 1);
    for (const [key, rec] of this.chunks) {
      const [cx, cz, f] = key.split(',').map(Number);
      // R4 8.5：坠落井道保护 —— fall 激活期间该列 [topFloor-floors, topFloor] 不卸载
      // （玩家坠落会改变 pf/floor 窗口，若不保护，井道会在下落到一半时被卸掉）
      if (this._isFallKey(key)) continue;
      if (Math.abs(cx - this.pcx) > R || f < keepLow || f > keepHigh) {
        this.dispose(rec);
        this.chunks.delete(key);
        this.geometryRevision++;
      }
    }
  }

  /** fall 激活期间，该 key 是否属于受保护的坠落井道（列 + topFloor 向下 floors 层）。 */
  _isFallKey(key) {
    const F = this.fall;
    if (!F || !Number.isFinite(F.column) || !(F.floors > 0)) return false;
    const parts = key.split(',');
    const cx = Number(parts[0]), f = Number(parts[2]);
    return cx === F.column && f <= F.floor && f >= F.floor - F.floors;
  }

  /**
   * 电量将尽兜底（act1-phone 在 <3% 时调用）：保证玩家朝 dir 前进 1~2 个 chunk 列内
   * 有可下楼梯。纯函数式：不读 narrative 状态，调用时机由调用方决定；返回楼梯落点
   * 世界坐标供"引导 + 绊倒"定位使用。
   *
   * 规律：layout 的 stair 列每 3 列一个（cx%6 ∈ {1,4}），所以从任意非楼梯列出发，
   * 前进 1~2 列内必有楼梯；玩家正站在楼梯列上时当前列即可用。正常情况不会走
   * "强制覆盖"分支；万一布局被改过，会覆盖最近的列并同步重建该列已生成的 chunk。
   */
  ensureStairAhead({ x = 0, z = 0, feet = 0, dirX = 1, dirZ = 0, maxCols = 2 } = {}) {
    const CH = CFG.chunk, FH = CFG.floorH;
    const pcx = Math.floor(x / CH);
    const pf = Math.floor((feet + 0.4) / FH);
    const dir = Math.sign(dirX) || Math.sign(dirZ) || 1;
    const n = Math.max(1, Math.min(2, maxCols | 0) || 2);

    let col = null;
    for (let k = 0; k <= n; k++) {
      const cx = pcx + dir * k;
      if (isStairColumn(cx)) { col = cx; break; }
    }
    let forced = false;
    if (col === null) {
      col = pcx + dir * n;
      forceColumnKind(col, 'stair');
      this.rebuildColumn(col);
      forced = true;
    }
    const targets = [];
    for (let k = 0; k < 3; k++) {
      const f = pf - k;   // B 之后负楼层也是真实可下楼层，不再截断
      targets.push({ x: (col + 0.5) * CH, z: CH / 2 + 2.68, f, kind: 'stair' });
    }
    return { ok: targets.length > 0, forced, column: col, targets };
  }

  // =========================================================================
  // R4 8.5：电量清零 → 必生成可下楼梯 + 坠落点长井道预加载
  // =========================================================================

  /** 初始化/覆盖 fall 状态（内部；ensureFallStair / preloadShaft / forceStairNearPlayer 共用）。 */
  _initFall(column, floor, target, forced = false) {
    const CH = CFG.chunk;
    this.fall = {
      column,
      floor,
      floors: 0,
      target: target || { x: (column + 0.5) * CH, y: floor * CFG.floorH, z: CH / 2 + 2.68 },
      keys: null,
      ready: new Set(),
      pending: [],
      budgetMs: 4,
      done: false,
      forced: !!forced,
      overrideColumn: null,   // forceStairNearPlayer 强改过的列（clearFallState 时恢复布局）
    };
    return this.fall;
  }

  /**
   * R4 8.5：确保玩家前方 1~2 chunk 内有可下楼梯，并标记为**坠落点 fallColumn**。
   * 复用 ensureStairAhead 的布局规律（stair 列每 3 列），必要时 forceColumnKind+rebuildColumn
   * （forced=true，正常不应发生）；玩家已在楼梯列则直接用当前列。任意列/任意朝向都成立。
   * @returns {{ok:boolean,column:number,cx:number,floor:number,target:{x:number,y:number,z:number},forced:boolean}}
   */
  ensureFallStair({ x = 0, z = 0, feet = 0, dirX = 1, dirZ = 0, maxCols = 2 } = {}) {
    const FH = CFG.floorH;
    const base = this.ensureStairAhead({ x, z, feet, dirX, dirZ, maxCols });
    const column = base.column;
    const floor = Math.floor((feet + 0.4) / FH);
    const prev = this.fall;
    if (!prev || prev.column !== column || prev.floor !== floor) {
      this._initFall(column, floor, null, base.forced);
    } else {
      prev.forced = !!base.forced;
    }
    const F = this.fall;
    return { ok: true, column, cx: column, floor, target: F.target, forced: !!base.forced };
  }

  /**
   * R13-B / R14-W：二级/硬保底 —— 实时确保楼梯列（墙边开口），**不传送玩家**。
   *   · 当前列已是 stair → 直接复用（不重建）；
   *   · `preferCurrent=true`（R14 硬保底默认用法）：**强制把玩家当前列**（墙边）rebuild 成
   *     stair —— 允许顶掉该列已有结构（走廊/窗/房间），生成北墙楼梯口；玩家自己走进去坠落；
   *   · `preferCurrent=false`（旧行为）：当前列非 stair 时取 pcx+dir（正前方 1 列内）。
   * 强制时会 `forceColumnKind + rebuildColumn`（一次性 ~8–30ms，**不要每帧调用**）。
   * 初始化/复用 fall 状态与 target（=楼梯口世界坐标，硬保底直接传给 trip），并自动登记
   * 24 层井道预载（preloadShaft，分帧生成、非阻塞）。多次调用幂等（同列/层不重建、不重载）。
   * 约束：只在走廊可站立位置调用（z 需在走廊带内）；楼梯生成器已有北墙开口，重建后即可用。
   * @param {{x?:number,z?:number,feet?:number,dirX?:number,dirZ?:number,preferCurrent?:boolean,
   *          floors?:number,budgetMsPerFrame?:number}} [o]
   * @returns {{ok:boolean,mode:'current'|'forward',column:number,cx:number,floor:number,
   *            target:{x:number,y:number,z:number},forced:boolean,rebuilt:boolean,rebuildMs:number,
   *            preload:object,reason?:string}}
   */
  forceStairNearPlayer({ x = 0, z = 0, feet = 0, dirX = 1, dirZ = 0, preferCurrent = false, floors = 24, budgetMsPerFrame = 4 } = {}) {
    const CH = CFG.chunk, FH = CFG.floorH;
    const num = (v, d) => (Number.isFinite(+v) ? +v : d);
    const px = num(x, 0), pz = num(z, CH / 2), py = num(feet, 0);
    // 只在走廊地面/可站立位置触发（防误调用把布局改坏；core 只在走廊地面调用）
    if (Math.abs(pz - CH / 2) > 6) {
      return { ok: false, mode: preferCurrent ? 'current' : 'forward', column: null, cx: null, floor: null, target: null, forced: false, rebuilt: false, rebuildMs: 0, preload: null, reason: 'not-corridor' };
    }
    const pcx = Math.floor(px / CH);
    const floor = Math.floor((py + 0.4) / FH);
    const dir = Math.sign(dirX) || Math.sign(dirZ) || 1;
    const mode = preferCurrent ? 'current' : 'forward';
    let column = pcx;
    let forced = false, rebuilt = false, rebuildMs = 0;
    if (preferCurrent) {
      // R14-W：当前列（墙边）优先 —— 允许顶掉已有结构，重建为 stair；不传送玩家
      if (!isStairColumn(pcx)) {
        forceColumnKind(pcx, 'stair');
        const t0 = performance.now();
        rebuilt = this.rebuildColumn(pcx) > 0;
        rebuildMs = performance.now() - t0;
        forced = true;
      }
    } else if (!isStairColumn(pcx)) {
      column = pcx + dir;          // 当前列非楼梯 → 正前方 1 列
      if (!isStairColumn(column)) {
        forceColumnKind(column, 'stair');
        const t0 = performance.now();
        rebuilt = this.rebuildColumn(column) > 0;
        rebuildMs = performance.now() - t0;
        forced = true;
      }
    }
    const prev = this.fall;
    if (!prev || prev.column !== column || prev.floor !== floor) {
      this._initFall(column, floor, null, forced);
      if (forced) this.fall.overrideColumn = column;
    } else {
      prev.forced = prev.forced || forced;
      if (forced && prev.overrideColumn == null) prev.overrideColumn = column;
    }
    const F = this.fall;
    // 预载 24 层（复用 preloadShaft；幂等：已加载层计入 ready，不重建）
    const preload = this.preloadShaft({ cx: column, floors, budgetMsPerFrame });
    return { ok: true, mode, column, cx: column, floor, target: F.target, forced, rebuilt, rebuildMs: +rebuildMs.toFixed(2), preload };
  }

  /**
   * R4 8.5：沿坠落列向下预生成 chunks（topFloor-1 .. topFloor-floors），**非阻塞**：
   * 只登记/继续队列，真正构建在每帧 update() 末尾按 budgetMsPerFrame 分帧推进。
   * 幂等：重复调用不重复建层，只继续未完成部分；已存在 chunk 直接计 ready。
   * @returns {{ok:boolean,column:number|null,topFloor:number|null,floors:number,ready:number,pending:number,done:boolean}}
   */
  preloadShaft({ cx, floors = 24, budgetMsPerFrame = 4 } = {}) {
    const FH = CFG.floorH;
    const F0 = this.fall;
    const column = Number.isInteger(cx) ? cx : (F0 ? F0.column : null);
    if (!Number.isInteger(column)) {
      return { ok: false, column: null, topFloor: null, floors: 0, ready: 0, pending: 0, done: false };
    }
    if (!F0 && !Number.isFinite(this.pf)) {
      // 尚未 update 过：没有玩家楼层可推断，需先 ensureFallStair 或 update
      return { ok: false, column, topFloor: null, floors: 0, ready: 0, pending: 0, done: false };
    }
    const floor = F0 && F0.column === column ? F0.floor : Math.floor((this.py + 0.4) / FH);
    const n = Math.max(1, Math.min(64, Math.floor(Number(floors) || 24)));
    const budget = Math.max(0.5, Math.min(12, Number(budgetMsPerFrame) || 4));
    let F = (F0 && F0.column === column && Number.isFinite(F0.floor)) ? F0 : this._initFall(column, floor, null, true);
    F.floor = floor;
    F.floors = n;
    F.budgetMs = budget;
    // 该列必须是楼梯列（正常 ensureFallStair 已保证；直调 cx 时兜底）
    if (!isStairColumn(column)) { forceColumnKind(column, 'stair'); this.rebuildColumn(column); }
    F.keys = [];
    F.ready = new Set();
    F.pending = [];
    for (let k = 1; k <= n; k++) {
      const key = this.key(column, 0, floor - k);
      F.keys.push(key);
      if (this.chunks.has(key)) F.ready.add(key);
      else F.pending.push(key);
    }
    // 楼梯口所在层也必须在（正常情况下正常流式已加载；缺失则优先补，别让 trip 踩空进未生成层）
    const topKey = this.key(column, 0, floor);
    if (!this.chunks.has(topKey)) F.pending.unshift(topKey);
    F.done = F.pending.length === 0;
    return { ok: true, column, topFloor: floor, floors: n, ready: F.ready.size, pending: F.pending.length, done: F.done };
  }

  /** R4 8.5：手动花一次构建预算推进井道预载（update() 每帧自动调用；trip 期间可手动补）。 */
  preloadStep(budgetMs) {
    const F = this.fall;
    if (!F || !F.keys || !F.pending) return { built: 0, readyFloors: 0, done: true };
    const budget = Math.max(0.5, Number(budgetMs) || F.budgetMs || 4);
    const t0 = performance.now();
    let built = 0;
    while (F.pending.length && built < FALL_PRELOAD_PER_FRAME && performance.now() - t0 < budget) {
      const key = F.pending.shift();
      if (this.chunks.has(key)) { F.ready.add(key); continue; }
      this.load(key);
      F.ready.add(key);
      built++;
    }
    F.done = F.pending.length === 0;
    this.stats.fallBuilt += built;
    this.stats.fallLastBuilt = built;
    this.stats.fallLastMs = performance.now() - t0;
    return { built, readyFloors: this.shaftReady(), done: F.done };
  }

  /** 从 topFloor-1 向下**连续**就绪的楼层数（0..floors）。 */
  shaftReady({ cx, floors } = {}) {
    const F = this.fall;
    if (!F || !F.keys) return 0;
    const column = Number.isInteger(cx) ? cx : F.column;
    if (column !== F.column) return 0;
    const n = Number.isInteger(floors) ? floors : F.floors;
    let c = 0;
    for (let k = 1; k <= n; k++) {
      if (this.chunks.has(this.key(F.column, 0, F.floor - k))) c++;
      else break;
    }
    return c;
  }

  /**
   * R4 8.5：trip/director 只读快照。
   * readyFloors=number（向下连续就绪层数）；readyTo=floor-readyFloors（已就绪到的最低层）。
   * @returns {{active:boolean,column:number|null,floor:number|null,floors:number,readyFloors:number,readyTo:number|null,target:object|null,done:boolean,forced:boolean}}
   */
  fallInfo() {
    const F = this.fall;
    if (!F) {
      return { active: false, column: null, floor: null, floors: 0, readyFloors: 0, readyTo: null, target: null, done: true, forced: false };
    }
    const ready = this.shaftReady();
    return {
      active: true,
      column: F.column,
      floor: F.floor,
      floors: F.floors,
      readyFloors: ready,
      readyTo: F.floor - ready,
      target: F.target,
      done: !!(F.done && ready >= F.floors),
      forced: !!F.forced,
    };
  }

  /**
   * R4 8.5 / R13-B：清空 fallColumn/预载状态（seek 到早于预热时间/重开时调用，保证确定性）。
   * 若 fall 由 forceStairNearPlayer 强改过布局列：恢复该列原始 columnKind 并重建，
   * 使 seek/重开后的世界布局与首次进入一致（不留下永久 override）。
   */
  clearFallState() {
    const F = this.fall;
    if (F && Number.isInteger(F.overrideColumn)) {
      clearColumnKind(F.overrideColumn);
      // 恢复布局后同步重建可见 chunk（一次性成本，仅 seek/重开时发生）
      this.rebuildColumn(F.overrideColumn);
    }
    this.fall = null;
    this.stats.fallLastBuilt = 0;
    this.stats.fallLastMs = 0;
    return true;
  }

  /** 按当前列覆盖类型同步重建一列已生成的 chunk（仅 ensureStairAhead 兜底用） */
  rebuildColumn(cx) {
    const keys = [];
    for (const key of this.chunks.keys()) {
      if (Number(key.split(',')[0]) === cx) keys.push(key);
    }
    let n = 0;
    for (const key of keys) {
      const rec = this.chunks.get(key);
      if (!rec) continue;
      this.dispose(rec);
      this.chunks.delete(key);
      this.geometryRevision++;
      this.queued.delete(key);
      n++;
    }
    for (const key of keys) {
      if (!this.chunks.has(key)) this.load(key);
    }
    if (n && Number.isFinite(this.pcx) && Math.abs(this.pcx) < 1e6) {
      // 队列里可能还有指向这些 key 的旧条目；重建 desired 保证后续一致
      this.rebuildDesired(this.pcx, this.pcz, this.pf);
    }
    return n;
  }

  dispose(rec) {
    if (rec.group) this.scene.remove(rec.group);
    for (const m of rec.meshes) m.geometry.dispose();
    if (rec.lampMaterial) rec.lampMaterial.dispose();
  }

  /**
   * A1 复测开关：墙/板共面偏移（把 wallRun 的墙条上下各埋 2cm 进楼板）。
   * 只应在调试/验收时调用，会重建当前已加载的列（一次性 ~10~30ms/列）。
   */
  setCoplanarFix(on) { setWallOverlap(on ? 0.02 : 0); this.rebuildAll(); return true; }

  /** 重建当前所有已加载列（保持 key 集合不变，只换几何） */
  rebuildAll() {
    const cols = new Set();
    for (const key of this.chunks.keys()) cols.add(Number(key.split(',')[0]));
    let n = 0;
    for (const cx of cols) n += this.rebuildColumn(cx);
    return n;
  }

  /**
   * 只维护"人靠近灯亮"的 sensor 数值（26/40m 迟滞）。**不写任何颜色**：
   * 灯色由 lampRig 依据 guidance 的目标亮度统一写入（单一写入口，S-14 的三写者问题已删）。
   */
  updateSensors() {
    const px = this.px, py = this.py, pz = this.pz;
    const now = performance.now();
    for (const rec of this.chunks.values()) {
      if (!rec.hasLamp) continue;
      // dt 化：旧版用固定 rate*0.033，实际只和"每 6 帧"绑定，帧率不同亮度曲线就不同。
      const dt = Math.min(0.25, Math.max(0.001, (now - (rec.sensorClock || now)) / 1000));
      rec.sensorClock = now;
      const dx = rec.wx - px, dz = rec.wz - pz;
      const dy = rec.wy - py;
      const dist = Math.sqrt(dx * dx + dz * dz) + Math.abs(dy) * 1.6;
      // 迟滞：亮起来要 26 米内，熄灭要走到 40 米外。
      // 只有一个阈值时，玩家在边界附近走动会让 target 每帧翻转，灯就会一直闪。
      const wasOn = rec.sensorTarget > 0.5;
      const target = wasOn ? (dist < 40 ? 1 : 0) : (dist < 26 ? 1 : 0);
      rec.sensorTarget = target;
      if (rec.sensor !== target) {
        const rate = target > rec.sensor ? 9.0 : 1.2;
        rec.sensor += (target - rec.sensor) * (1 - Math.exp(-rate * dt));
        if (Math.abs(rec.sensor - target) < 0.002) rec.sensor = target;
      }
    }
  }

  /**
   * 即时查询：该位置是否真的站在楼梯上（director 的 trip 判定 / 手机楼梯上下文唯一判据）。
   *
   * **唯一判据 = 真实楼梯几何 bbox**（generator.stairBoxOf 从踏步 collider 反推）：
   *   x/z/feet 必须同时落在 rec.stairBox 内。chunk 类型只用来快速排除非楼梯 chunk，
   *   **不是**判据本身（早期"整格 24m 都算楼梯"导致走廊里手机沉底/误触发摔倒，见 U37/S11）。
   * chunk 尚未加载时用 layout 的楼梯井入口近似兜底（同一空间范围），仍不按整格算。
   */
  isOnStairs(x, z, feet) {
    const cx = Math.floor(x / CFG.chunk);
    const cz = Math.floor(z / CFG.chunk);
    const f = Math.floor((feet + 0.4) / CFG.floorH);
    const rec = this.chunks.get(this.key(cx, cz, f));
    const type = rec ? rec.type : chunkType(cx, cz, f);
    if (type !== 'stair' && type !== 'roof_stair') return false;
    // 空间判据：用真实楼梯几何 bbox（见 generator.stairBox），不是整格 24m。
    if (rec && rec.stairBox) {
      const b = rec.stairBox;
      return x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ
        && feet >= b.minY && feet <= b.maxY;
    }
    // chunk 尚未加载时的兜底：楼梯井入口以北 + 井宽内 + 本层高度范围
    const ox = (cx + 0.5) * CFG.chunk;
    const fy = f * CFG.floorH;
    return z >= 13.6 && Math.abs(x - ox) <= 2.5 && feet >= fy - 0.35 && feet <= fy + CFG.floorH + 0.55;
  }

  collidersNear(px, py, pz) {
    const list = [];
    const pcx = Math.floor(px / CFG.chunk);
    const pf = Math.floor((py + 0.4) / CFG.floorH);
    // B：楼层不设 0 下限（无限向下），上限仍是屋顶
    for (let cx = pcx - 1; cx <= pcx + 1; cx++) {
      for (let f = pf - 1; f <= Math.min(ROOF, pf + 1); f++) {
        const rec = this.chunks.get(this.key(cx, 0, f));
        if (!rec) continue;
        for (const c of rec.colliders) {
          if (c.maxX < px - 1.2 || c.minX > px + 1.2) continue;
          if (c.maxZ < pz - 1.2 || c.minZ > pz + 1.2) continue;
          if (c.maxY < py - 2.4 || c.minY > py + 1.2) continue;
          list.push(c);
        }
      }
    }
    return list;
  }

  nearbyFixtures(px, py, pz, maxDist = 26) {
    const out = [];
    for (const rec of this.chunks.values()) {
      if (!rec.fixtures.length) continue;
      const dx = rec.wx - px, dy = rec.wy - py, dz = rec.wz - pz;
      if (dx * dx + dz * dz > maxDist * maxDist) continue;
      for (const fx of rec.fixtures) {
        const fdx = fx.x - px, fdy = fx.y - py, fdz = fx.z - pz;
        const d = Math.sqrt(fdx * fdx + fdy * fdy + fdz * fdz) + Math.abs(fdy) * 0.5;
        if (d > maxDist) continue;
        out.push({ fx, d, sensor: rec.sensor, chunk: rec });
      }
    }
    out.sort((a, b) => a.d - b.d);
    return out;
  }

  nearbyWindows(px, py, pz, count = 4, maxDist = 42) {
    const out = [];
    for (const rec of this.chunks.values()) {
      if (!rec.windows.length) continue;
      for (const w of rec.windows) {
        const ddx = w.pos.x - px, ddy = w.pos.y - py, ddz = w.pos.z - pz;
        const d = Math.sqrt(ddx * ddx + ddy * ddy * 2.0 + ddz * ddz);
        if (d > maxDist) continue;
        out.push({ w, d });
      }
    }
    out.sort((a, b) => a.d - b.d);
    const res = [];
    for (let i = 0; i < Math.min(count, out.length); i++) res.push(out[i].w);
    return res;
  }

  sweepOrb(ax, ay, az, bx, by, bz, radius, hit) {
    const firstChunk = Math.floor((Math.min(ax, bx) - radius) / CFG.chunk);
    const lastChunk = Math.floor((Math.max(ax, bx) + radius) / CFG.chunk);
    const firstFloor = Math.floor((Math.min(ay, by) - radius) / CFG.floorH) - 1;
    const lastFloor = Math.min(ROOF, Math.floor((Math.max(ay, by) + radius) / CFG.floorH) + 1);
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    hit.fraction = 1;
    hit.axis = '';
    for (let chunk = firstChunk; chunk <= lastChunk; chunk++) {
      for (let floor = firstFloor; floor <= lastFloor; floor++) {
        const rec = this.chunks.get(this.key(chunk, 0, floor));
        if (!rec) continue;
        for (const box of rec.colliders) {
          if (!box.solid && !box.walk) continue;
          const minX = box.minX - radius, maxX = box.maxX + radius;
          const minY = box.minY - radius, maxY = box.maxY + radius;
          const minZ = box.minZ - radius, maxZ = box.maxZ + radius;
          if ((dx === 0 && (ax <= minX || ax >= maxX)) || (dy === 0 && (ay <= minY || ay >= maxY))
            || (dz === 0 && (az <= minZ || az >= maxZ))) continue;
          const enterX = dx ? ((dx > 0 ? minX : maxX) - ax) / dx : -Infinity;
          const enterY = dy ? ((dy > 0 ? minY : maxY) - ay) / dy : -Infinity;
          const enterZ = dz ? ((dz > 0 ? minZ : maxZ) - az) / dz : -Infinity;
          const enter = Math.max(enterX, enterY, enterZ);
          const exit = Math.min(dx ? ((dx > 0 ? maxX : minX) - ax) / dx : Infinity,
            dy ? ((dy > 0 ? maxY : minY) - ay) / dy : Infinity,
            dz ? ((dz > 0 ? maxZ : minZ) - az) / dz : Infinity);
          if (enter < -1e-5 || exit <= 0 || exit < enter || enter >= hit.fraction) continue;
          hit.fraction = Math.max(0, enter - 0.001 / Math.max(0.001, Math.hypot(dx, dy, dz)));
          hit.axis = enter === enterX ? 'x' : enter === enterY ? 'y' : 'z';
        }
      }
    }
    return !!hit.axis;
  }

  /** true when a solid collider blocks the segment a->b (cheap AABB slab test) */
  segmentBlocked(ax, ay, az, bx, by, bz) {
    const CH = CFG.chunk, FH = CFG.floorH;
    const c0 = Math.floor(Math.min(ax, bx) / CH), c1 = Math.floor(Math.max(ax, bx) / CH);
    // B：负楼层也参与遮挡判断（不再把下限 clamp 到 0）
    const f0 = Math.floor((Math.min(ay, by) - 0.6) / FH);
    const f1 = Math.min(ROOF, Math.floor((Math.max(ay, by) + 0.6) / FH));
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    for (let cx = c0; cx <= c1; cx++) {
      for (let f = f0; f <= f1; f++) {
        const rec = this.chunks.get(this.key(cx, 0, f));
        if (!rec) continue;
        for (const c of rec.colliders) {
          if (!c.solid) continue;
          if (c.maxY - c.minY < 0.06) continue;
          let t0 = 0, t1 = 1, ok = true;
          // x
          if (Math.abs(dx) < 1e-7) { if (ax < c.minX || ax > c.maxX) ok = false; }
          else { let ta = (c.minX - ax) / dx, tb = (c.maxX - ax) / dx; if (ta > tb) { const t = ta; ta = tb; tb = t; } if (ta > t0) t0 = ta; if (tb < t1) t1 = tb; if (t0 > t1) ok = false; }
          // y
          if (ok) {
            if (Math.abs(dy) < 1e-7) { if (ay < c.minY || ay > c.maxY) ok = false; }
            else { let ta = (c.minY - ay) / dy, tb = (c.maxY - ay) / dy; if (ta > tb) { const t = ta; ta = tb; tb = t; } if (ta > t0) t0 = ta; if (tb < t1) t1 = tb; if (t0 > t1) ok = false; }
          }
          // z
          if (ok) {
            if (Math.abs(dz) < 1e-7) { if (az < c.minZ || az > c.maxZ) ok = false; }
            else { let ta = (c.minZ - az) / dz, tb = (c.maxZ - az) / dz; if (ta > tb) { const t = ta; ta = tb; tb = t; } if (ta > t0) t0 = ta; if (tb < t1) t1 = tb; if (t0 > t1) ok = false; }
          }
          if (ok) return true;
        }
      }
    }
    return false;
  }

  numChunks() { return this.chunks.size; }
  pending() { return this.queue.length; }
}
