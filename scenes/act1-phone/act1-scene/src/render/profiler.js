import * as THREE from 'three';

/**
 * Tiny GPU profiler using EXT_disjoint_timer_query_webgl2.
 *
 * 用法：profiler.begin(name) / profiler.end(name) 包住一次 draw；结果在几帧后异步可取。
 * 扩展不可用时全部为 no-op（enabled=false），不影响渲染。
 *
 * 不变量（修复 S-73 / R-10：GL query 泄漏）
 *   · 每个 createQuery 都有且只有一条 deleteQuery 路径：
 *     - 结果可用（QUERY_RESULT_AVAILABLE）→ 取值后 deleteQuery；
 *     - GPU_DISJOINT 或超过 MAX_AGE 帧仍未可用 → **丢弃前也 deleteQuery**（旧实现只 filter 掉，泄漏）；
 *     - dispose() 清理所有在飞 query。
 *   · begin/end/poll 热路径不新建数组（pending 用索引游标压缩，不 filter/不 map）。
 *   · 统计按 pass 名称做指数滑动平均，附带 min/max/样本数。
 *
 * 公开面
 *   profiler.stats        { [passName]: { ms, min, max, n } }
 *   profiler.begin/end/poll/dispose
 *   profiler.snapshot()   可序列化快照（调试/报告用）
 */
const MAX_AGE_FRAMES = 8;     // 超过这么多帧还没结果就判定为丢帧 query（仍要 delete）
const POLL_EVERY = 30;        // 每秒约 2 次采样（60fps）
const EMA_DECAY = 0.995;      // 旧样本权重衰减（长跑不回滚）
const WARMUP_SAMPLES = 40;    // 预热期样本不采信 min/max（首帧 shader 编译尖峰）

export class GPUProfiler {
  constructor(renderer, enabled = true) {
    this.renderer = renderer;
    const gl = typeof renderer?.getContext === 'function' ? renderer.getContext() : null;
    this.gl = gl;
    this.ext = gl && enabled ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
    this.enabled = !!this.ext;
    this.pending = [];       // [{ name, q, frame }]
    this.active = new Map(); // name -> query（每帧同 name 只会有一个在飞）
    this.stats = {};
    this.frame = 0;
    this._acc = new Map();   // name -> { sum, n, min, max }
    this._lastPoll = 0;      // 上次成功 poll 的帧号
  }

  begin(name) {
    if (!this.enabled) return;
    // 防御：同名 begin 未 end（上一帧异常）时先安全结束旧的，避免 query 悬挂
    const stale = this.active.get(name);
    if (stale) {
      try { this.gl.endQuery(this.ext.TIME_ELAPSED_EXT); } catch (e) { /* 忽略 */ }
      this.active.delete(name);
      this._delete(stale);
    }
    const q = this.gl.createQuery();
    if (!q) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.active.set(name, q);
  }

  end(name) {
    if (!this.enabled) return;
    const q = this.active.get(name);
    if (!q) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.active.delete(name);
    this.pending.push({ name, q, frame: this.frame });
  }

  _delete(q) {
    try { this.gl.deleteQuery(q); } catch (e) { /* 上下文丢失时忽略 */ }
  }

  poll() {
    if (!this.enabled) return this.stats;
    this.frame++;
    if (this.frame - this._lastPoll < POLL_EVERY) return this.stats;
    this._lastPoll = this.frame;
    const gl = this.gl;
    let disjoint = false;
    try { disjoint = !!gl.getParameter(this.ext.GPU_DISJOINT_EXT); } catch (e) { disjoint = true; }

    const pending = this.pending;
    let w = 0; // 压缩写指针：不需要 filter/map，不分配
    for (let i = 0; i < pending.length; i++) {
      const p = pending[i];
      let available = false;
      try { available = !!gl.getQueryParameter(p.q, gl.QUERY_RESULT_AVAILABLE); } catch (e) { available = false; }
      if (available && !disjoint) {
        let ns = NaN;
        try { ns = gl.getQueryParameter(p.q, gl.QUERY_RESULT); } catch (e) { ns = NaN; }
        this._delete(p.q);
        const ms = Number.isFinite(ns) ? ns / 1e6 : NaN;
        if (Number.isFinite(ms)) this._accumulate(p.name, ms);
      } else if (available || this.frame - p.frame >= MAX_AGE_FRAMES) {
        // 结果可用但 GPU_DISJOINT（数值不可信）或超龄 → 丢弃；丢弃前必须 delete（S-73）
        this._delete(p.q);
      } else {
        pending[w++] = p; // 仍在飞：保留
      }
    }
    pending.length = w;
    // 兜底：万一 pending 因异常路径累积，硬上限（同样先删再丢）
    if (pending.length > 256) {
      for (let i = 0; i < pending.length; i++) this._delete(pending[i].q);
      pending.length = 0;
    }
    return this.stats;
  }

  _accumulate(name, ms) {
    let acc = this._acc.get(name);
    if (!acc) {
      acc = { sum: 0, n: 0, min: ms, max: ms, samples: 0 };
      this._acc.set(name, acc);
    }
    acc.sum = acc.sum * EMA_DECAY + ms;
    acc.n = acc.n * EMA_DECAY + 1;
    acc.samples++;
    if (acc.samples <= WARMUP_SAMPLES) {
      // 预热期（shader 编译/首帧加载）不采信 min/max，避免 500ms 尖峰污染报告
      acc.min = ms;
      acc.max = ms;
    } else {
      const k = 1 - EMA_DECAY;
      acc.min = Math.min(ms, acc.min + (ms - acc.min) * k);
      acc.max = Math.max(ms, acc.max + (ms - acc.max) * k);
    }
    this.stats[name] = {
      ms: Math.round((acc.sum / Math.max(1, acc.n)) * 1000) / 1000,
      min: Math.round(acc.min * 1000) / 1000,
      max: Math.round(acc.max * 1000) / 1000,
      n: Math.round(acc.n),
    };
  }

  /** 可序列化快照（报告/性能门禁用） */
  snapshot() {
    const out = { enabled: this.enabled, frame: this.frame, pending: this.pending.length, passes: {} };
    for (const k in this.stats) {
      const s = this.stats[k];
      out.passes[k] = { ms: s.ms, min: s.min, max: s.max, n: s.n };
    }
    return out;
  }

  dispose() {
    if (!this.enabled) return;
    for (const p of this.pending) this._delete(p.q);
    this.pending.length = 0;
    for (const q of this.active.values()) this._delete(q);
    this.active.clear();
    this.enabled = false;
  }
}
