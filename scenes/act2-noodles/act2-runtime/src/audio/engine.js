// 音频引擎：与后端无关。后端只需要实现 5 个方法（见 web-audio.js / null-backend.js）。
// 这样以后换实现（WebAudio / <audio> / 视频轨）不用改业务代码。
import { bedTargetGain, approach, normalizeManifest } from './logic.js';
import { QUALITY_DEFAULTS, qualityAt, mergeQuality } from './bed-quality.js';

export class AudioEngine {
  constructor(backend, { log = console.log, fx = true, xfade = true, mix = null } = {}) {
    this.backend = backend;
    this.log = log;
    // 总控（CONFIG.mix 的引用）：master 乘在最外层 master 上，duck 乘"压低量"，fade 乘所有淡入淡出。
    // 传的是同一个对象 —— MIX 台改它，引擎下一次取值就生效。
    this.mix = mix || { master: 1, duck: 1, fade: 1 };
    this.baseMaster = 0.8;
    this.manifest = { master: 0.8, beds: [], cues: {}, quality: null };
    this.beds = new Map();      // id → { bed, gain, handle, buf, muted, quality }
    this.cues = {};             // name → [{ buf, gain }]
    this.master = 0.8;
    this.clarity = 0;
    this.unlocked = false;
    this._duck = 1;      // 声音锁目标值（1 = 不压）；实际爬坡在 backend.duckBus 上
    this.missing = [];
    this.fx = fx;         // ?bedFx=0 关掉背景音的质感链（A/B 用）
    this.xfade = xfade;   // ?bedXfade=0 关掉循环接缝的交叉淡化
    this.quality = QUALITY_DEFAULTS;
    // 已登记、文件还没到的 cue（audio.json 里写 "pending": true）。
    // 有它就不会去请求一个还不存在的 ogg（控制台少一条 404），文件到了把 pending 删掉即可。
    this.pending = [];
  }

  async load(url) {
    let raw = null;
    try {
      const r = await fetch(url, { cache: 'no-store' });
      if (!r.ok) throw new Error(`${url} ${r.status}`);
      raw = await r.json();
    } catch (e) {
      this.log('[audio] manifest 未加载：', e.message);
      return this;
    }
    this.manifest = normalizeManifest(raw);
    // 最外层 master = 素材清单的 master（0.8）× 总控的 master（CONFIG.mix.master，1 = 现状）
    this.baseMaster = this.manifest.master;
    this.applyMix();
    // 质感链：manifest 里没写就用兜底（S0 闷 + 颗粒），写了以 manifest 为准
    this.quality = this.manifest.quality || {
      ...QUALITY_DEFAULTS,
      lowpass: { ...QUALITY_DEFAULTS.lowpass },
      crush: { ...QUALITY_DEFAULTS.crush },
      flutter: { ...QUALITY_DEFAULTS.flutter },
    };
    this.manifest.quality = this.quality;   // 调参台的 root 就是 manifest，兜底也要能写

    let pcm = 0;
    for (const bed of this.manifest.beds) {
      const buf = bed.pending ? null : await this._loadBuffer(bed.src);
      this.beds.set(bed.id, { bed, gain: 0, handle: null, buf, quality: null });
      if (buf && Number.isFinite(buf.duration)) {
        pcm += buf.length * buf.numberOfChannels * 4;
        this.log(`[audio] bed ${bed.id} 就绪：${buf.duration.toFixed(1)} s / ${buf.numberOfChannels} ch`);
      }
    }
    if (pcm > 0) this.log(`[audio] 背景音解码后占 ${(pcm / 1048576).toFixed(0)} MB`);
    for (const [name, list] of Object.entries(this.manifest.cues)) {
      this.cues[name] = [];
      for (const c of list) {
        if (c.pending) { this.pending.push({ cue: name, src: c.src }); continue; }
        const buf = await this._loadBuffer(c.src);
        if (buf) this.cues[name].push({ buf, gain: c.gain ?? 1, fadeOut: c.fadeOut ?? 0 });
      }
    }
    this.log(`[audio] 就绪：${this.beds.size} 层 / ${Object.keys(this.cues).length} 个事件`
      + (this.pending.length ? `（待补 ${this.pending.length} 个）` : '')
      + (this.missing.length ? `（缺失 ${this.missing.length} 个文件）` : ''));
    return this;
  }

  async _loadBuffer(src) {
    try {
      return await this.backend.loadBuffer(src);
    } catch (e) {
      this.missing.push(src);
      return null;
    }
  }

  /** 必须在用户手势里调用一次（浏览器自动播放策略） */
  async unlock() {
    if (this.unlocked) return;
    this.unlocked = true;
    try { await this.backend.unlock?.(); } catch (e) { this.log('[audio] unlock 失败', e.message); }
    // 手势后把已经有增益的层接上
    for (const [id, st] of this.beds) {
      if (st.buf && !st.handle && bedTargetGain(st.bed, this.clarity) > 0) {
        st.handle = this._startBed(st);
      }
    }
  }

  /** 一条 bed 在**此刻**的质感参数（?bedFx=0 时返回 null = 完全旁路） */
  _qualityFor(bed) {
    if (!this.fx) return null;
    const base = bed.quality ? mergeQuality(this.quality, bed.quality) : this.quality;
    return base ? qualityAt(base, this.clarity) : null;
  }

  _startBed(st) {
    st.quality = this._qualityFor(st.bed);
    return this.backend.playLoop(st.buf, st.gain, {
      xfade: this.xfade ? (st.bed.loopXfade ?? 0) : 0,
      quality: st.quality,
      offset: st.bed.offset ?? 0,
      dur: st.bed.dur ?? 0,
    });
  }

  /** 世界打开度变化 → 每层目标增益变化 + 质感链换参数 */
  setClarity(c) {
    this.clarity = Math.max(0, Math.min(1, c));
    if (!this.unlocked) return;
    this._syncBeds(true);
    this.applyQuality();
  }

  /** 把当前 clarity 对应的质感参数推到所有正在播的 bed 上（调参台也直接调它） */
  applyQuality() {
    for (const [id, st] of this.beds) {
      if (!st.handle) continue;
      st.quality = this._qualityFor(st.bed);
      this.backend.setLoopQuality?.(st.handle, st.quality);
    }
  }

  _syncBeds(startMissing) {
    for (const [id, st] of this.beds) {
      if (!st.buf) continue;
      const target = bedTargetGain(st.bed, this.clarity);
      if (!st.handle && target > 0 && (this.unlocked || startMissing)) {
        st.handle = this._startBed(st);
        st.gain = 0;
      }
      if (st.handle && target <= 0 && st.gain <= 0.001) {
        this.backend.stop(st.handle); st.handle = null;
      }
    }
  }

  /** 每帧调用：把增益平滑到目标 + 补排交叉淡化的下一段 */
  tick(dt) {
    if (!this.unlocked) return;
    const fadeK = Number.isFinite(+this.mix.fade) ? Math.max(0.05, +this.mix.fade) : 1;
    for (const [id, st] of this.beds) {
      const target = bedTargetGain(st.bed, this.clarity);
      // 总控的"软化"也乘在 bed 的 gain 斜坡上（1 = 数据表原值）
      st.gain = approach(st.gain, target, dt, (st.bed.fade ?? 1.2) * fadeK);
      if (st.handle) {
        this.backend.setGain(st.handle, st.gain);
        this.backend.tickLoop?.(st.handle);
      }
    }
    this._syncBeds(false);
  }

  /** 一次性事件音效 */
  play(name, { gain = 1 } = {}) {
    const list = this.cues[name];
    if (!list || !list.length || !this.unlocked) return false;
    const pick = list[(Math.random() * list.length) | 0];   // 多个样本随机取，避免机械
    this.backend.playOnce(pick.buf, pick.gain * gain);
    return true;
  }

  /**
   * 一次性播放**一段窗口**（聆听用）：从原文件的 `from` 秒起播 `dur` 秒；`dur=null` = 播到结尾。
   *
   * 这是"只播原音频的一段、但一个字节都不处理"的唯一干净做法 —— 窗口是播放参数，
   * 不是把文件裁开；而且走 WebAudio 的 `start(offset, duration)`，**不依赖服务器发 Range**
   * （`dev_serve.py` / `python -m http.server` 都不发 206，`<audio>` + `currentTime` 会被忽略）。
   *
   * 解码结果按 src 缓存：同一段反复听不会重复下载/解码。
   * @returns {Promise<handle|null>} null = 没后端 / 文件缺失 / 解码失败 → 调用方走静默占位
   */
  async playWindow({ src, from = 0, dur = null, gain = 1, fadeIn = 0, fadeOut = 0.04, fadeShape = 'linear', tame = null, filter = null, exempt = false, onEnded = null } = {}) {
    if (!src) return null;
    const buf = await this._winBuffer(src);
    if (!buf) return null;
    try { await this.backend.unlock?.(); } catch (e) { /* 没解锁就静默播不出来，不阻塞流程 */ }
    try {
      return this.backend.playWindow(buf, { from, dur, gain, fadeIn, fadeOut, fadeShape, tame, filter, exempt, onEnded }) || null;
    } catch (e) {
      this.log('[audio] playWindow 失败', e.message);
      return null;
    }
  }

  /**
   * 声音锁（ducking）：把"环境"（bed / 事件音 / 车辆音效）整体压到 target，sec 秒过去。
   *
   * 压在**总线节点**上（`backend.duckBus`），所以 bed 的每帧增益算式一行都不用改 ——
   * 只在节点上乘一次，不会出现"总线压一次、bed 再压一次"的双重衰减。
   * 聆听对白自己 `playWindow({exempt:true})`，不参与。
   *
   * @param {number} target 1 = 原样，0.3 = 压到 30%
   * @param {number} sec    渐变时长（秒）
   *
   * 总控（CONFIG.mix）在这里落一次：
   *   duck  乘**压低量**：k=0.5 → 只压一半（0.3 变成 0.65）；k=1.5 → 压得更狠（0.3 变成 −0.05 → 夹到 0）
   *   fade  乘进/出时长
   * 聆听和吃面都走这一条，所以总控一个滑条管住两边。
   */
  duck(target = 1, sec = 0.3) {
    const t0 = Math.max(0, Math.min(1, Number.isFinite(target) ? target : 1));
    const k = Number.isFinite(+this.mix.duck) ? Math.max(0, +this.mix.duck) : 1;
    const v = Math.max(0, Math.min(1, 1 - (1 - t0) * k));
    const fk = Number.isFinite(+this.mix.fade) ? Math.max(0.05, +this.mix.fade) : 1;
    const t = Math.max(0.01, (Number.isFinite(sec) ? sec : 0.3) * fk);
    this._duck = v;
    try { this.backend.setDuck?.(v, t); } catch (e) { /* 没后端（静音/无 WebAudio）就算了 */ }
    return v;
  }

  /** 当前声音锁的目标值（读数是目标，不是节点上正在爬的瞬时值） */
  get duckNow() { return this._duck ?? 1; }

  /**
   * 提前把一段音频解码进缓存 —— 车辆音效"第一趟不能晚"。
   * 实测：6 MB 的 wav 首次 fetch+decode 约 1.2 s，不预热的话第一趟车声会比
   * "车在正后方"晚 1.24 s 才响（第二趟走缓存只差 0.02 s）。失败静默。
   */
  async preloadWindow(src) {
    if (!src) return null;
    try { return await this._winBuffer(src); } catch (e) { return null; }
  }

  /** 窗口播放的解码缓存：值可能是 Promise（并发触发时只解码一次），也可能是 AudioBuffer */
  async _winBuffer(src) {
    if (!this._winBufs) this._winBufs = new Map();
    const cached = this._winBufs.get(src);
    const buf = cached instanceof Promise ? await cached : cached;
    if (buf != null) return buf;
    const p = this._loadBuffer(src);
    this._winBufs.set(src, p);
    const got = await p;
    this._winBufs.set(src, got);      // 失败也记住 null：不会每次都重试下载
    return got;
  }

  /** 停掉一段窗口播放（幂等；handle 由 playWindow 返回） */
  stopWindow(h) {
    if (!h) return;
    try { this.backend.stop(h); } catch (e) { /* 已停过 */ }
  }

  /** 调试 / 调参台用：每条 bed 此刻的真实状态（含循环周期与质感参数） */
  bedInfo() {
    return [...this.beds].map(([id, st]) => {
      const q = st.quality || this._qualityFor(st.bed) || null;
      return {
        id,
        playing: !!st.handle,
        gain: +st.gain.toFixed(3),
        from: st.bed.from ?? 0,
        xfade: st.handle && Number.isFinite(st.handle.xf) ? st.handle.xf : 0,
        period: st.handle && Number.isFinite(st.handle.period) ? +st.handle.period.toFixed(2) : null,
        off: st.handle && Number.isFinite(st.handle.off) ? +st.handle.off.toFixed(2) : null,
        win: st.handle && Number.isFinite(st.handle.win) ? +st.handle.win.toFixed(2) : null,
        dur: st.buf && Number.isFinite(st.buf.duration) ? +st.buf.duration.toFixed(2) : null,
        lowpass: q && q.lowpass ? Math.round(q.lowpass.freq) : null,
        bits: q && q.crush ? +q.crush.bits.toFixed(1) : null,
        crush: q && q.crush ? +q.crush.mix.toFixed(2) : null,
        flutter: q && q.flutter ? +q.flutter.depth.toFixed(2) : null,
      };
    });
  }

  setMaster(v) {
    this.master = v;
    this.backend.setMaster?.(v);
  }

  /** 总控（MIX 台最上面那层）：改 CONFIG.mix 后调一下这个，master 立刻生效；
   *  duck / fade 是"下次取值时"生效（bed 每帧读，事件音在开播那一刻读）—— 够实时了。 */
  applyMix() {
    const k = Number.isFinite(+this.mix.master) ? Math.max(0, +this.mix.master) : 1;
    this.setMaster((this.baseMaster ?? 0.8) * k);
    return this.mix;
  }

  dispose() { this.backend.dispose?.(); this.beds.clear(); }
}
