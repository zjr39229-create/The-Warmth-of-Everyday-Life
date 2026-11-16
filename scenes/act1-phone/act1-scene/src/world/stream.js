import * as THREE from 'three';
import { CFG } from '../config.js';
import { buildChunk, chunkKey } from './generator.js';
import { ROOF, isStairColumn, forceColumnKind, chunkType } from './layout.js';
import { setWallOverlap } from './kit.js';
import { guideState } from './guideState.js';
import { env } from '../env.js';

/**
 * Streams the single endless building row (cz = 0) along X.
 *
 * 楼层窗口（B · 无限向下）：玩家所在层 ± 窗口内加载，f 可以为负（没有"一楼"这个
 * 硬边界），上面到 ROOF 截止。窗口给 4 层上方，保证从楼梯井往上看能看到楼体而不是
 * 天空开洞；下面给 2 层，保证"下一层一定已经在了"。
 */
const FLOOR_ABOVE = 4;
const FLOOR_BELOW = 2;

export class World {
  constructor(scene) {
    this.scene = scene;
    this.chunks = new Map();
    this.queue = [];
    this.queued = new Set();
    this.stats = { built: 0, genMs: 0, lastBuilt: 0, totalGenMs: 0 };
    this.pcx = 1e9; this.pcz = 1e9; this.pf = 1e9;
    this.dirtyDesired = true;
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
    // 新 chunk 的灯材质默认是纯白（kit.js 新建 MeshBasicMaterial），不初始化就会在
    // 远处闪一整块白灯。这里先按"传感器关闭"的 6% 基础亮度落色；引导/传感器随后接管。
    data.lampGlow = 0.06;
    data.guide = undefined;
    data.sensorClock = 0;
    if (data.lampMaterial) {
      data.lampMaterial.color.copy(env.state.lampColor).multiplyScalar(0.06);
    }
    this.chunks.set(key, data);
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
      if (Math.abs(cx - this.pcx) > R || f < keepLow || f > keepHigh) {
        this.dispose(rec);
        this.chunks.delete(key);
      }
    }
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

  updateSensors() {
    // 只维护 sensor 状态，不再写 lampMaterial.color —— 颜色统一由 world/guide.js
    // 每帧平滑写入（两套写色互相覆盖是"灯闪"的另一半原因）。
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
   * 即时查询：该位置是否属于楼梯段（act1-phone 的"楼梯上"交互动画判定用）。
   * 判据 = 所在 chunk 类型为 stair：落地平台 / flight A/B / 井道都在 stair chunk 内，
   * chunk 类型是"脚下地形是不是梯段"的可靠判据；不依赖 floor 变化历史。
   * chunk 还没加载时用纯函数 layout.chunkType 兜底，仍然即时回答。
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
    // C：引导系统的空气墙（guide.js 每帧写共享状态；只作为兜底，封非路线方向）
    if (guideState.active && guideState.airWalls.length) {
      for (const w of guideState.airWalls) {
        if (w.maxX < px - 1.2 || w.minX > px + 1.2) continue;
        if (w.maxZ < pz - 1.2 || w.minZ > pz + 1.2) continue;
        if (w.maxY < py - 2.4 || w.minY > py + 1.2) continue;
        list.push({ ...w, solid: true, walk: false });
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
