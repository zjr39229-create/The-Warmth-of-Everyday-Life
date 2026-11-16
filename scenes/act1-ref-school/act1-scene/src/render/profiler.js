import * as THREE from 'three';

/**
 * Tiny GPU profiler using EXT_disjoint_timer_query_webgl2.
 * Wraps passes with begin()/end(); results are collected a few frames later.
 * When the extension is unavailable everything is a no-op.
 */
export class GPUProfiler {
  constructor(renderer) {
    this.renderer = renderer;
    const gl = renderer.getContext();
    this.gl = gl;
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.enabled = !!this.ext;
    this.pending = [];
    this.active = new Map();
    this.stats = {};
    this.frame = 0;
    this._acc = new Map();
  }

  begin(name) {
    if (!this.enabled) return;
    const gl = this.gl;
    const q = gl.createQuery();
    gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.active.set(name, q);
  }

  end(name) {
    if (!this.enabled) return;
    const gl = this.gl;
    const q = this.active.get(name);
    if (!q) return;
    gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.active.delete(name);
    this.pending.push({ name, q, frame: this.frame });
  }

  poll() {
    if (!this.enabled) return this.stats;
    this.frame++;
    // Sampling the async queries is cheap but not free; do it 2x/second.
    if ((this.frame % 30) !== 0) return this.stats;
    const gl = this.gl;
    const disjoint = gl.getParameter(this.ext.GPU_DISJOINT_EXT);
    const still = [];
    for (const p of this.pending) {
      const available = gl.getQueryParameter(p.q, gl.QUERY_RESULT_AVAILABLE);
      if (available) {
        if (!disjoint) {
          const ns = gl.getQueryParameter(p.q, gl.QUERY_RESULT);
          const ms = ns / 1e6;
          const acc = this._acc.get(p.name) || { sum: 0, n: 0, min: 1e9, max: 0 };
          acc.sum += ms; acc.n++; acc.min = Math.min(acc.min, ms); acc.max = Math.max(acc.max, ms);
          if (acc.n > 60) { acc.sum *= 0.995; acc.n *= 0.995; }
          this._acc.set(p.name, acc);
          this.stats[p.name] = { ms: acc.sum / Math.max(1, acc.n), min: acc.min, max: acc.max, n: Math.round(acc.n) };
        }
        gl.deleteQuery(p.q);
      } else {
        still.push(p);
      }
    }
    this.pending = still.filter((p) => this.frame - p.frame < 8);
    return this.stats;
  }
}
