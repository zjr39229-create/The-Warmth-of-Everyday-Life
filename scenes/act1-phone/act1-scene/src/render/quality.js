// 第一幕 · 画质自适应（Quality）—— 性能预算的唯一裁决点
//
// 职责（契约 §7 / §15.5）：
//   · 滚动窗口统计帧时间（120 帧平均 + p95），带滞回 + dwell 防振荡；
//   · 唯一降/升档决策点：tier 0（低）/ 1（中）/ 2（高）；
//   · 决策后只通过各模块的**公开入口**执行：post.setQualityTier / dust.setQuality /
//     engine.setShadowQuality（若 Lead 未提供该接口，则用 engine 既有字段的兼容写法并在
//     snapshot 里标记 shadowFallback）/ phone.setQualityTier（可选）。
//   · `?quality=0|1|2` 强制档位；`?quality=auto`（默认）自适应；`__TEST.setQuality(n|'auto')`。
//
// 不变量：
//   · 只有本模块改 tier；tier 变化之间至少隔 MIN_DWELL 秒；
//   · 降档需要 1.2s 持续高帧时间，升档需要 3s 持续低帧时间（且 p95 达标），永不振荡；
//   · 帧时间 NaN/Infinity/0 被忽略；窗口固定长度、零分配（ring + 预分配排序缓冲）；
//   · 首帧/首 30 帧不决策（避免加载尖峰把档位打到最低）；
//   · 冻结/暂停期间（dt=0）不累计 dwell，也不改变档位。
//
// 公开面：
//   new Quality({ post, engine, phone, renderer, dust, params, auto, tier })
//   quality.update(dt, stats?)      // 每帧末尾调用（stats.frameMs 可选，缺省用真实帧间隔）
//   quality.tier / quality.auto / quality.forced
//   quality.setQuality(n | 'auto')  // __TEST / 调试
//   quality.setForced(tier) / quality.setAuto()
//   quality.reset()                 // seek/场景重建后清窗口（保留当前 tier）
//   quality.snapshot()              // {tier, avgMs, p95Ms, fps, calls, drawCalls, tris, triangles, gpuMs, ...}

const WINDOW = 120;          // 滚动窗口帧数（契约）
const METRICS_EVERY = 10;    // 每 10 帧重算 avg/p95（6Hz，够用且不在热路径排序）
const WARMUP_FRAMES = 30;    // 前 30 帧不决策
const DOWN_AVG_MS = 17.5;    // 平均帧时间阈值 → 降档
const DOWN_P95_MS = 26.0;    // p95 保护 → 降档（抖动）
const UP_AVG_MS = 13.0;      // 平均帧时间阈值 → 升档
const UP_P95_MS = 18.0;      // 升档的 p95 条件（更严，防抖动）
const DOWN_HOLD_SEC = 1.2;   // 降档条件需持续
const UP_HOLD_SEC = 3.0;     // 升档条件需持续
const MIN_DWELL_SEC = 1.5;   // 两次换档最小间隔（降）
const MIN_DWELL_UP_SEC = 3.0;// 升档最小间隔
const MAX_FRAME_MS = 500;

const TIER_SETTINGS = Object.freeze({
  0: { resScale: 0.72, shadowMap: 1024, dust: 380, label: 'low' },
  1: { resScale: 0.86, shadowMap: 2048, dust: 700, label: 'mid' },
  2: { resScale: 1.0, shadowMap: 4096, dust: 1100, label: 'high' },
});

const clampTier = (t) => (t >= 2 ? 2 : t <= 0 ? 0 : 1);

export class Quality {
  constructor({
    post = null, engine = null, phone = null, renderer = null, dust = null,
    params = null, auto = true, tier = null,
  } = {}) {
    this.post = post;
    this.engine = engine;
    this.phone = phone;
    this.renderer = renderer;
    this.dust = dust;

    this.auto = true;
    this.forced = false;
    this.tier = 2;
    this.software = false;
    this.shadowFallback = false;
    this.changes = 0;

    // 滚动窗口（固定长度，零分配）
    this._ring = new Float32Array(WINDOW);
    this._head = 0;
    this._count = 0;
    this._sorted = new Float32Array(WINDOW);
    this.avgMs = 0;
    this.p95Ms = 0;
    this.fps = 0;
    this._frames = 0;
    this._metricsAt = 0;
    this._clock = 0;          // 由 dt 累计的"模拟秒"（dwell 判定用，可测试）
    this._sinceChange = 0;
    this._downFor = 0;
    this._upFor = 0;
    this._lastNow = 0;        // 真实帧间隔测量基准（performance.now）
    this._measuredMs = 0;

    // --- 参数 / 初始档位 ------------------------------------------------
    const p = params || (typeof location !== 'undefined' && location.search
      ? new URLSearchParams(location.search) : null);
    const q = p ? p.get('quality') : null;
    const initial = tier != null ? clampTier(tier | 0) : this._detectInitialTier(renderer);
    this.tier = initial;
    this._apply(initial, true);

    if (q === '0' || q === '1' || q === '2') {
      this._forceInternal(Number(q));
    } else if (q === 'auto' || q === null || q === '') {
      this.auto = auto !== false && !this.software;
    } else {
      this.auto = auto !== false && !this.software;
    }
    if (auto === false) this.auto = false;
  }

  // ------------------------------------------------------------------ 对外

  /** 每帧末尾调用。stats 可选：{ frameMs, calls, triangles }（缺省用真实帧间隔）。 */
  update(dt, stats) {
    const d = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0;
    this._clock += d;
    this._sinceChange += d;
    if (d <= 0) return this; // 暂停/冻结帧：不采样也不决策

    let frameMs;
    if (stats && 'frameMs' in stats) {
      frameMs = stats.frameMs;
      // 显式提供的坏帧时间（NaN/Infinity/≤0）直接忽略，不退回真实测量
      if (!Number.isFinite(frameMs) || frameMs <= 0) return this;
    } else {
      frameMs = this._measureFrameMs(d);
      if (!(frameMs > 0) || !Number.isFinite(frameMs)) return this;
    }
    frameMs = Math.min(MAX_FRAME_MS, Math.max(0.1, frameMs));

    this._ring[this._head] = frameMs;
    this._head = (this._head + 1) % WINDOW;
    if (this._count < WINDOW) this._count++;
    this._frames++;

    if (this._frames % METRICS_EVERY === 0 || this._count < METRICS_EVERY) this._computeMetrics();
    this._decide(d);
    return this;
  }

  /** 手动指定档位（数字）或恢复自适应（'auto'）。__TEST.setQuality 的落点。 */
  setQuality(v) {
    if (v === 'auto' || v === null || v === undefined) return this.setAuto();
    return this._forceInternal(clampTier(Number(v) | 0));
  }

  setForced(tier) { return this._forceInternal(clampTier(Number(tier) | 0)); }

  setAuto() {
    this.auto = !this.software;
    this.forced = false;
    this.reset();
    return this.tier;
  }

  /** seek/重建后清空窗口与 dwell（档位保留）。 */
  reset() {
    this._head = 0;
    this._count = 0;
    this._frames = 0;
    this._metricsAt = 0;
    this._downFor = 0;
    this._upFor = 0;
    this._sinceChange = 0;
    this._clock = 0;
    this._lastNow = 0;
    this.avgMs = 0;
    this.p95Ms = 0;
    this.fps = 0;
    return this;
  }

  /** 窗口/画布尺寸变化后由 App 调用：把当前档位重新写到 post/engine/dust（幂等）。 */
  onResize() {
    this._apply(this.tier, true);
    return this.tier;
  }

  dispose() {
    this.post = null;
    this.engine = null;
    this.phone = null;
    this.renderer = null;
    this.dust = null;
  }

  snapshot() {
    const post = this.post;
    const stats = post && post.stats ? post.stats : null;
    const info = this.renderer && this.renderer.info ? this.renderer.info : null;
    const calls = (stats && stats.calls) || (info && info.render && info.render.calls) || 0;
    const tris = (stats && stats.triangles) || (info && info.render && info.render.triangles) || 0;
    let gpuMs = 0;
    if (post && post.profiler && post.profiler.enabled) {
      const passes = post.profiler.stats || {};
      for (const k in passes) {
        const ms = passes[k] && passes[k].ms;
        if (Number.isFinite(ms)) gpuMs += ms;
      }
    }
    return {
      tier: this.tier,
      tierLabel: TIER_SETTINGS[this.tier].label,
      auto: this.auto,
      forced: this.forced,
      software: this.software,
      avgMs: Math.round(this.avgMs * 100) / 100,
      p95Ms: Math.round(this.p95Ms * 100) / 100,
      fps: Math.round(this.fps * 10) / 10,
      calls,
      drawCalls: calls,
      tris,
      triangles: tris,
      gpuMs: Math.round(gpuMs * 100) / 100,
      resScale: this.post && Number.isFinite(this.post.resScale) ? this.post.resScale : TIER_SETTINGS[this.tier].resScale,
      internal: this.post ? [this.post.width, this.post.height] : null,
      base: this.post ? [this.post.baseWidth, this.post.baseHeight] : null,
      samples: this._count,
      frames: this._frames,
      changes: this.changes,
      shadowMap: TIER_SETTINGS[this.tier].shadowMap,
      shadowFallback: this.shadowFallback,
      dust: TIER_SETTINGS[this.tier].dust,
    };
  }

  // ------------------------------------------------------------------ 内部

  _forceInternal(t) {
    this.auto = false;
    this.forced = true;
    this._apply(clampTier(t));
    this.reset();
    return this.tier;
  }

  _measureFrameMs(dtFallback) {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      const now = performance.now();
      const prev = this._lastNow;
      this._lastNow = now;
      if (prev > 0) {
        const ms = now - prev;
        // 帧间隔在一个合理区间内才采信（避免切页面/断点造成的假数据）
        if (ms > 0.1 && ms < MAX_FRAME_MS) {
          this._measuredMs = ms;
          return ms;
        }
      }
    }
    this._measuredMs = dtFallback * 1000;
    return this._measuredMs;
  }

  _computeMetrics() {
    const n = this._count;
    if (n <= 0) return;
    const src = this._ring;
    const dst = this._sorted;
    for (let i = 0; i < n; i++) dst[i] = src[i];
    dst.fill(Infinity, n, WINDOW);   // 空槽不参与统计（排序后永远在尾部）
    dst.sort();                       // TypedArray 原地排序：无分配
    let sum = 0;
    for (let i = 0; i < n; i++) sum += dst[i];
    this.avgMs = sum / n;
    const idx = Math.min(n - 1, Math.max(0, Math.ceil(n * 0.95) - 1));
    this.p95Ms = dst[idx];
    this.fps = this.avgMs > 0 ? 1000 / this.avgMs : 0;
    this._metricsAt = this._frames;
  }

  _decide(dt) {
    if (!this.auto || this.software || this._frames < WARMUP_FRAMES || this._count < Math.min(WARMUP_FRAMES, WINDOW)) return;
    const avg = this.avgMs;
    const p95 = this.p95Ms;
    const wantDown = avg > DOWN_AVG_MS || p95 > DOWN_P95_MS;
    const wantUp = avg < UP_AVG_MS && p95 < UP_P95_MS;
    this._downFor = wantDown ? this._downFor + dt : 0;
    this._upFor = wantUp ? this._upFor + dt : 0;

    if (this.tier > 0 && wantDown && this._downFor >= DOWN_HOLD_SEC && this._sinceChange >= MIN_DWELL_SEC) {
      this._change(this.tier - 1);
      return;
    }
    if (this.tier < 2 && wantUp && this._upFor >= UP_HOLD_SEC && this._sinceChange >= MIN_DWELL_UP_SEC) {
      this._change(this.tier + 1);
    }
  }

  _change(next) {
    const t = clampTier(next);
    if (t === this.tier) return;
    this._apply(t);
    this.changes++;
    this._sinceChange = 0;
    this._downFor = 0;
    this._upFor = 0;
    // 窗口与 avg/p95 保留（刚发生的卡顿仍是有效证据）；只重置 dwell。
  }

  _apply(tier, silent = false) {
    const t = clampTier(tier);
    this.tier = t;
    const s = TIER_SETTINGS[t];
    try { this.post?.setQualityTier?.(t); } catch (e) { /* 降级：单个模块失败不影响其它 */ }
    try { this.dust?.setQuality?.(t); } catch (e) { /* 同理 */ }
    try {
      if (typeof this.phone?.setQualityTier === 'function') this.phone.setQualityTier(t);
      else if (typeof this.phone?.setQuality === 'function') this.phone.setQuality(t);
    } catch (e) { /* 手机视觉层可选 */ }
    this._applyShadow(s.shadowMap);
    if (silent !== true) this._sinceChange = 0;
    return t;
  }

  /**
   * 阴影贴图尺寸：优先走 engine.setShadowQuality（Lead 若补接口则自动使用），
   * 否则用 engine 既有字段的兼容写法（改 mapSize + 置空旧 map + 标脏，只在换档瞬间执行）。
   */
  _applyShadow(size) {
    const e = this.engine;
    if (!e) return;
    if (typeof e.setShadowQuality === 'function') {
      try { e.setShadowQuality(size); return; } catch (err) { /* 落到兼容路径 */ }
    }
    try {
      const sun = e.sun;
      if (!sun || !sun.shadow || !sun.shadow.mapSize) return;
      if (sun.shadow.mapSize.x === size) return;
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
      sun.shadow.mapSize.set(size, size);
      if (e.moon && e.moon.shadow && e.moon.shadow.mapSize && e.moon.castShadow) {
        if (e.moon.shadow.map) { e.moon.shadow.map.dispose(); e.moon.shadow.map = null; }
        e.moon.shadow.mapSize.set(Math.max(512, size >> 1), Math.max(512, size >> 1));
      }
      e.shadowDirty = true;
      this.shadowFallback = true;
    } catch (err) {
      this.shadowFallback = true;
    }
  }

  _detectInitialTier(renderer) {
    try {
      if (!renderer || typeof renderer.getContext !== 'function') return 2;
      const gl = renderer.getContext();
      if (!gl) return 2;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) || '');
      if (/swiftshader|llvmpipe|software|basic render/i.test(name)) {
        this.software = true;
        return 0;
      }
    } catch (e) { /* 探测失败按正常 GPU 处理 */ }
    return 2;
  }
}

export { WINDOW as QUALITY_WINDOW, TIER_SETTINGS };
