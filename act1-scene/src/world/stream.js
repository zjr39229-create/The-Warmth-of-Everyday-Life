import * as THREE from 'three';
import { CFG } from '../config.js';
import { buildChunk, chunkKey } from './generator.js';
import { ROOF } from './layout.js';
import { env } from '../env.js';

/**
 * Streams the single endless building row (cz = 0) along X. All floors are
 * always loaded so atrium / stair stacks can be seen in full. Chunks are
 * deterministic: unloading and revisiting yields the same world.
 */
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

  rebuildDesired(pcx, pcz, pf) {
    this.pcx = pcx; this.pcz = pcz; this.pf = pf;
    this.desired = new Set();
    const R = CFG.loadRadiusXZ;
    for (let cx = pcx - R; cx <= pcx + R; cx++) {
      for (let f = 0; f <= ROOF; f++) {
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
    this.chunks.set(key, data);
    this.stats.built++;
    this.stats.genMs = data.genMs;
    this.stats.totalGenMs += data.genMs;
  }

  unloadFar() {
    const R = CFG.keepRadiusXZ;
    for (const [key, rec] of this.chunks) {
      const [cx, cz, f] = key.split(',').map(Number);
      if (Math.abs(cx - this.pcx) > R) {
        this.dispose(rec);
        this.chunks.delete(key);
      }
    }
  }

  dispose(rec) {
    if (rec.group) this.scene.remove(rec.group);
    for (const m of rec.meshes) m.geometry.dispose();
    if (rec.lampMaterial) rec.lampMaterial.dispose();
  }

  updateSensors() {
    const px = this.px, py = this.py, pz = this.pz;
    for (const rec of this.chunks.values()) {
      if (!rec.hasLamp) continue;
      const dx = rec.wx - px, dz = rec.wz - pz;
      const dy = rec.wy - py;
      const dist = Math.sqrt(dx * dx + dz * dz) + Math.abs(dy) * 1.6;
      // 迟滞：亮起来要 26 米内，熄灭要走到 40 米外。
      // 只有一个阈值时，玩家在边界附近走动会让 target 每帧翻转，灯就会一直闪。
      const wasOn = rec.sensorTarget > 0.5;
      const target = wasOn ? (dist < 40 ? 1 : 0) : (dist < 26 ? 1 : 0);
      rec.sensorTarget = target;
      if (rec.sensor !== target) {
        const rate = target > rec.sensor ? 9.0 : 0.6;
        rec.sensor += (target - rec.sensor) * Math.min(1, rate * 0.033);
        if (Math.abs(rec.sensor - target) < 0.002) rec.sensor = target;
      }
      const g = 0.06 + 0.94 * rec.sensor;
      rec.lampMaterial.color.copy(env.state.lampColor).multiplyScalar(g);
    }
  }

  collidersNear(px, py, pz) {
    const list = [];
    const pcx = Math.floor(px / CFG.chunk);
    const pf = Math.floor((py + 0.4) / CFG.floorH);
    for (let cx = pcx - 1; cx <= pcx + 1; cx++) {
      for (let f = Math.max(0, pf - 1); f <= Math.min(ROOF, pf + 1); f++) {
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

  /** true when a solid collider blocks the segment a->b (cheap AABB slab test) */
  segmentBlocked(ax, ay, az, bx, by, bz) {
    const CH = CFG.chunk, FH = CFG.floorH;
    const c0 = Math.floor(Math.min(ax, bx) / CH), c1 = Math.floor(Math.max(ax, bx) / CH);
    const f0 = Math.max(0, Math.floor((Math.min(ay, by) - 0.6) / FH));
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
