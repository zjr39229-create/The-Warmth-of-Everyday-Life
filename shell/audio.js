// shell/audio.js —— 外壳唯一 AudioContext + 四条总线（契约 §8）
//
// 真实素材（asset/ogg/，见 docs/音频清单-v0.1.md）：
//   act1_roomtone / act1_outside / act1_tension   → 第一幕 ambient 床（可叠层；tension 音量随时间/电量升）
//   bgm_act3                                      → 第三幕 bgm
//   particles_scatter / whoosh_white              → 第二幕相机页鸟群 / 白场吞没
//   ui_ring                                       → 全局 UI 点击
//   act1_footsteps / act1_bump / act1_phone_unlock→ act1 事件（由场景发 audio 消息或外壳预留接口）
//
// 设计：
//   · 整个作品只有一个 AudioContext、一个 master，四条总线 bgm / ambient / ui / sfx；
//   · 场景通过 postMessage 请求：{type:'audio', payload:{bus,id,action:'play'|'stop'|'fade'|'gain',gain,fade,loop}}
//   · 素材在 unlock 后并行 fetch + decodeAudioData；播放优先真实 buffer，解码失败才退回程序化占位；
//   · 浏览器自动播放策略：AudioContext 只能由用户手势创建/resume（起始页「进入」点击时 unlock）。
//
// 公共接口：
//   await audio.unlock() / await audio.preloadAll()
//   audio.play({bus,id,gain,fade,loop}) / stop(id,fade) / stopBus(bus,fade) / fadeBus(bus,gain,ms)
//   audio.sceneEnter(actId,{fade}) / sceneExit(actId,{fade}) / tick(nowMs)
//   audio.handle({bus,id,action,gain,fade,loop}) / stopAll(fade) / mute(on) / state()

const BUSES = ['bgm', 'ambient', 'ui', 'sfx'];
// U9：总线默认 unity（素材本身已按 -18 LUFS 交付，不能再叠 0.42/0.6 的 bus 衰减）
const BUS_DEFAULT_GAIN = { bgm: 1, ambient: 1, ui: 1, sfx: 1 };
const ASSET_DIR = '/asset/ogg/';

// 音频清单 v0.1 里已交付的 10 个素材（文件名=清单 id）
const ASSET_IDS = [
  'act1_roomtone', 'act1_outside', 'act1_footsteps', 'act1_bump', 'act1_phone_unlock', 'act1_tension',
  'bgm_act3', 'particles_scatter', 'whoosh_white', 'ui_ring',
];

// 每一幕的床（可叠层）：{id,bus,gain,fade}
const SCENE_PLAN = {
  act1: [
    { id: 'act1_roomtone', bus: 'ambient', gain: 0.9, fade: 2200 },
    { id: 'act1_outside', bus: 'ambient', gain: 0.6, fade: 2600 },
    { id: 'act1_tension', bus: 'ambient', gain: 0.22, fade: 3000 },
  ],
  // 第二幕真实素材（act2-runtime/audio/ 14 个文件）还没交付：
  // 用户要求"先不是静音"，用现有 10 个素材做临时映射（见 TEMP_MAP），真素材到后逐条替换。
  act2: [
    { id: 'street', bus: 'ambient', gain: 0.85, fade: 2800 },
    { id: 'kitchen', bus: 'ambient', gain: 0.8, fade: 2800 },
    { id: 'voices', bus: 'ambient', gain: 0.55, fade: 3000 },
    { id: 'music', bus: 'bgm', gain: 0.45, fade: 3200 },
  ],
  act3: [{ id: 'bgm_act3', bus: 'bgm', gain: 0.8, fade: 2800 }],
};

// TEMP_MAP —— 第二幕临时映射（真实素材未到，不允许程序化蜂鸣；缺的直接静音）
//   { id, asset, rate, lowpass, gain, loop }
//   street/kitchen/voices 三层街景床 = act1_outside/roomtone 变调 + 低通
//   music（摊位收音机）= bgm_act3 降速 + 低通；吃面三口 = act1_footsteps 变频
const TEMP_MAP = {
  street: { asset: 'act1_outside', rate: 1.15, lowpass: 1200, gain: 0.9, loop: true },
  kitchen: { asset: 'act1_roomtone', rate: 0.8, lowpass: 520, gain: 0.9, loop: true },
  voices: { asset: 'act1_roomtone', rate: 1.12, lowpass: 900, gain: 0.7, loop: true },
  music: { asset: 'bgm_act3', rate: 0.72, lowpass: 1400, gain: 0.6, loop: true },
  bite1: { asset: 'act1_footsteps', rate: 0.92, lowpass: 1800, gain: 0.9, loop: false },
  bite2: { asset: 'act1_footsteps', rate: 1.0, lowpass: 1800, gain: 0.9, loop: false },
  bite3: { asset: 'act1_footsteps', rate: 1.08, lowpass: 1800, gain: 0.9, loop: false },
};
function tempSpec(id) {
  if (!id) return null;
  let key = String(id);
  if (key.startsWith('act2_')) key = key.slice(5);
  if (key === 'eat' || key === 'bite') key = 'bite1';
  if (key === 'ambient_street') key = 'street';
  if (key === 'ambient_kitchen') key = 'kitchen';
  return TEMP_MAP[key] ? { key, ...TEMP_MAP[key] } : null;
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const clampPan = (v) => (v < -1 ? -1 : v > 1 ? 1 : v);

export class AudioBus {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.limiter = null;
    this.buses = {};
    this.nodes = new Map(); // id -> { bus,id,gain,sources,loop,kind,baseGain,duration }
    this.unlocked = false;
    this.muted = false;
    this.act = null;
    this.lastError = null;
    this._noise = null;
    this._eventLog = [];
    this.buffers = new Map(); // id -> AudioBuffer（真实素材）
    this.assetInfo = {}; // id -> { loaded, bytes, duration, error }
    this.preloadPromise = null;
    this._actEnteredAt = 0;
    this._tensionOverride = false;
    this._enterToken = 0;
    for (const id of ASSET_IDS) this.assetInfo[id] = { loaded: false, bytes: 0, duration: 0, error: null };
  }

  /** 用户手势里调用；可重复调用（suspended 时会 resume）；创建 ctx 后后台并行加载素材 */
  async unlock() {
    try {
      if (!this.ctx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) {
          this.lastError = 'no AudioContext';
          return false;
        }
        this.ctx = new Ctx({ latencyHint: 'interactive' });
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 1.0;
        // U9：master 不再衰减；用 limiter 防多床叠加削顶（不改变单素材响度）
        this.limiter = this.ctx.createDynamicsCompressor();
        this.limiter.threshold.value = -6;
        this.limiter.knee.value = 6;
        this.limiter.ratio.value = 4;
        this.limiter.attack.value = 0.003;
        this.limiter.release.value = 0.25;
        this.master.connect(this.limiter);
        this.limiter.connect(this.ctx.destination);
        for (const b of BUSES) {
          const g = this.ctx.createGain();
          g.gain.value = BUS_DEFAULT_GAIN[b];
          g.connect(this.master);
          this.buses[b] = g;
        }
        this.unlocked = true;
        this.preloadPromise = this.preloadAll();
      }
      if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => {});
      return this.ctx.state === 'running';
    } catch (e) {
      this.lastError = String(e);
      return false;
    }
  }

  get running() {
    return !!(this.ctx && this.ctx.state === 'running');
  }

  _log(msg) {
    this._eventLog.push({ t: Math.round(performance.now()), msg });
    if (this._eventLog.length > 80) this._eventLog.shift();
    console.log('[audio]', msg);
  }

  /** 并行加载 asset/ogg/ 下 10 个真实素材；只跑一次（unlock 里启动） */
  async preloadAll() {
    if (!this.ctx) return 0;
    const t0 = performance.now();
    await Promise.all(
      ASSET_IDS.map(async (id) => {
        try {
          const res = await fetch(ASSET_DIR + id + '.ogg', { cache: 'force-cache' });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const arr = await res.arrayBuffer();
          const buf = await this.ctx.decodeAudioData(arr);
          this.buffers.set(id, buf);
          this.assetInfo[id] = { loaded: true, bytes: arr.byteLength, duration: +buf.duration.toFixed(2), error: null };
        } catch (e) {
          this.assetInfo[id] = { loaded: false, bytes: 0, duration: 0, error: String(e) };
          this.lastError = `asset ${id}: ${e}`;
        }
      })
    );
    const loaded = ASSET_IDS.filter((id) => this.buffers.has(id)).length;
    this._log(`preloadAll: ${loaded}/${ASSET_IDS.length} 个真实素材（${Math.round(performance.now() - t0)}ms）`);
    return loaded;
  }

  async ensureAsset(id) {
    if (this.buffers.has(id)) return true;
    if (this.preloadPromise) await this.preloadPromise.catch(() => {});
    if (this.buffers.has(id)) return true;
    if (!this.ctx || !ASSET_IDS.includes(id)) return false;
    try {
      const res = await fetch(ASSET_DIR + id + '.ogg');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const arr = await res.arrayBuffer();
      const buf = await this.ctx.decodeAudioData(arr);
      this.buffers.set(id, buf);
      this.assetInfo[id] = { loaded: true, bytes: arr.byteLength, duration: +buf.duration.toFixed(2), error: null };
      return true;
    } catch (e) {
      this.assetInfo[id] = { ...(this.assetInfo[id] || {}), loaded: false, error: String(e) };
      return false;
    }
  }

  _noiseBuffer(seconds = 3) {
    if (this._noise && this._noise.duration >= seconds) return this._noise;
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.985 * b0 + 0.015 * white * 3.2;
      d[i] = b0;
    }
    this._noise = buf;
    return buf;
  }

  _envelope(gainNode, from, to, ms) {
    const now = this.ctx.currentTime;
    const g = gainNode.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(Math.max(0.0001, from), now);
    if (ms > 0) g.exponentialRampToValueAtTime(Math.max(0.0001, to), now + ms / 1000);
    else g.setValueAtTime(Math.max(0.0001, to), now);
  }

  /**
   * U-Audio：每个播放实例的 StereoPannerNode（pan -1..1，左..右）。
   * Chrome 全支持；不支持时回退为“无 pan、只调 gain”，并写日志，不静默。
   * 链路：source → gain → panner → bus → master → limiter → destination
   */
  _makePanner(pan = 0) {
    const ctx = this.ctx;
    if (!ctx || typeof ctx.createStereoPanner !== 'function') {
      if (!this._panWarned) {
        this._panWarned = true;
        this._log('StereoPannerNode 不可用：pan 回退为仅增益（声像不会移动）');
      }
      return null;
    }
    const p = ctx.createStereoPanner();
    p.pan.value = clampPan(pan);
    return p;
  }

  _connectWithPan(gain, out, pan = 0) {
    const panner = this._makePanner(pan);
    if (panner) {
      gain.connect(panner);
      panner.connect(out);
    } else {
      gain.connect(out);
    }
    return { panner, pan: clampPan(pan) };
  }

  /** 真实素材：buffer source（loop 用于 ambient/bgm，one-shot 用于 sfx/ui） */
  _playBuffer({ bus, id, gain = 1, fade = 0, loop = false, offset = 0, pan = 0 }) {
    const buf = this.buffers.get(id);
    if (!buf) return null;
    const ctx = this.ctx;
    const out = this.buses[bus];
    if (!out) return null;
    if (this.nodes.has(id)) this.stop(id, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = loop;
    const g = ctx.createGain();
    g.gain.value = 0.0001;
    const panInfo = this._connectWithPan(g, out, pan);
    src.connect(g);
    const now = ctx.currentTime;
    src.start(now, Math.min(offset, Math.max(0, buf.duration - 0.02)));
    this._envelope(g, 0, Math.max(0.0002, gain), Math.max(120, fade));
    const node = { bus, id, gain: g, panner: panInfo.panner, pan: panInfo.pan, sources: [src], loop, kind: 'buffer', baseGain: gain, duration: +buf.duration.toFixed(2) };
    this.nodes.set(id, node);
    this._log(`play(buffer) ${bus}/${id} ${node.duration}s`);
    return node;
  }

  /** 程序化兜底：只在真实素材缺失/解码失败时用（标 kind:'procedural'） */
  _playProcedural({ bus, id, gain = 1, fade = 0, loop = bus === 'bgm' || bus === 'ambient', pan = 0 }) {
    const ctx = this.ctx;
    const out = this.buses[bus];
    if (!out) return null;
    if (this.nodes.has(id)) this.stop(id, 0);
    const g = ctx.createGain();
    g.gain.value = 0.0001;
    const panInfo = this._connectWithPan(g, out, pan);
    const sources = [];
    const now = ctx.currentTime;
    if (bus === 'ui') {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1180, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.07);
      osc.connect(g);
      osc.start(now);
      osc.stop(now + 0.09);
      sources.push(osc);
      this._envelope(g, 0.7 * gain, 0.0001, 90);
    } else if (bus === 'sfx') {
      const src = ctx.createBufferSource();
      src.buffer = this._noiseBuffer(1.2);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(320, now);
      bp.frequency.exponentialRampToValueAtTime(60, now + 0.55);
      bp.Q.value = 0.9;
      src.connect(bp).connect(g);
      src.start(now);
      src.stop(now + 0.6);
      sources.push(src);
      this._envelope(g, 0.8 * gain, 0.0001, 600);
    } else {
      const src = ctx.createBufferSource();
      src.buffer = this._noiseBuffer(4);
      src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = bus === 'ambient' ? 420 : 900;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 40;
      src.connect(hp).connect(lp).connect(g);
      src.start(now);
      sources.push(src);
      this._envelope(g, 0, (bus === 'ambient' ? 0.16 : 0.3) * gain, Math.max(500, fade));
    }
    const node = { bus, id, gain: g, panner: panInfo.panner, pan: panInfo.pan, sources, loop, kind: 'procedural', baseGain: gain, duration: null };
    this.nodes.set(id, node);
    this._log(`play(procedural) ${bus}/${id}（素材缺失兜底）`);
    return node;
  }

  /** 临时映射：用现有素材 + playbackRate/低通拼第二幕（真素材到后逐条替换 TEMP_MAP） */
  _playTemp({ bus, id, spec, gain = 1, fade = 0, loop = false, pan = 0 }) {
    const buf = this.buffers.get(spec.asset);
    if (!buf) return null;
    const ctx = this.ctx;
    const out = this.buses[bus];
    if (!out) return null;
    if (this.nodes.has(id)) this.stop(id, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = !!loop;
    src.playbackRate.value = spec.rate || 1;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = spec.lowpass || 8000;
    lp.Q.value = 0.4;
    const g = ctx.createGain();
    g.gain.value = 0.0001;
    const panInfo = this._connectWithPan(g, out, pan);
    src.connect(lp).connect(g);
    const now = ctx.currentTime;
    src.start(now);
    this._envelope(g, 0, Math.max(0.0002, clamp01(gain) * (spec.gain ?? 1)), Math.max(150, fade));
    const node = {
      bus, id, gain: g, panner: panInfo.panner, pan: panInfo.pan, sources: [src], loop: !!loop, kind: 'mapped',
      baseGain: gain, duration: +(buf.duration / (spec.rate || 1)).toFixed(2),
      source: spec.asset, rate: spec.rate || 1,
    };
    this.nodes.set(id, node);
    this._log(`play(temp-map) ${bus}/${id} ← ${spec.asset} rate=${spec.rate} lp=${spec.lowpass}`);
    return node;
  }

  /** 播放：优先真实 buffer；第二幕 id 先走 TEMP_MAP；缺失素材在 act2 直接静音（不程序化蜂鸣） */
  async play({ bus = 'sfx', id, gain = 1, fade = 0, loop, offset = 0, pan = 0 } = {}) {
    if (!this.ctx) await this.unlock();
    if (!this.ctx) return null;
    if (!BUSES.includes(bus)) {
      this._log('未知 bus: ' + bus);
      return null;
    }
    const key = id || `${bus}-${Math.random().toString(36).slice(2, 7)}`;
    if (this.nodes.has(key)) this.stop(key, 0);
    const isBed = loop !== undefined ? !!loop : bus === 'ambient' || bus === 'bgm';
    const temp = tempSpec(key);
    if (temp) {
      await this.ensureAsset(temp.asset);
      if (this.buffers.has(temp.asset)) {
        return this._playTemp({ bus, id: key, spec: temp, gain: clamp01(gain), fade: Math.max(0, fade), loop: isBed || temp.loop, pan });
      }
    }
    if (ASSET_IDS.includes(key)) {
      await this.ensureAsset(key);
      if (this.buffers.has(key)) {
        return this._playBuffer({ bus, id: key, gain: clamp01(gain), fade: Math.max(0, fade), loop: isBed, offset, pan });
      }
    }
    // 第二幕：缺素材就静音（用户明确不要程序化"电子味"）
    if (this.act === 'act2') {
      this._log(`act2 静音占位：缺素材 ${key}`);
      return null;
    }
    return this._playProcedural({ bus, id: key, gain: clamp01(gain), fade: Math.max(0, fade), loop: isBed, pan });
  }

  /** 改某个已存在节点的增益（tension 随电量/时间升） */
  setNodeGain(id, target, ms = 800) {
    const node = this.nodes.get(id);
    if (!node || !this.ctx) return false;
    const now = this.ctx.currentTime;
    const v = clamp01(target) * (node.baseGain || 1);
    node.gain.gain.cancelScheduledValues(now);
    node.gain.gain.setValueAtTime(Math.max(0.0001, node.gain.gain.value), now);
    node.gain.gain.linearRampToValueAtTime(Math.max(0.0001, v), now + Math.max(0, ms) / 1000);
    return true;
  }

  /**
   * 动态声像：pan -1..1（左..右）。
   * 车流这类“已经播放中、位置每帧变”的音效用它；无 StereoPannerNode 时回退并日志。
   */
  setPan(id, target, ms = 0) {
    const node = this.nodes.get(id);
    if (!node || !this.ctx) return false;
    const v = clampPan(target);
    if (!node.panner) {
      this._log(`setPan(${id}) 回退：无 StereoPannerNode（pan=${v} 未生效）`);
      return false;
    }
    const now = this.ctx.currentTime;
    node.pan = v;
    const p = node.panner.pan;
    p.cancelScheduledValues(now);
    p.setValueAtTime(p.value, now);
    if (ms > 0) p.linearRampToValueAtTime(v, now + ms / 1000);
    else p.setValueAtTime(v, now);
    return true;
  }

  stop(id, fade = 120) {
    const node = this.nodes.get(id);
    if (!node) return false;
    try {
      const now = this.ctx.currentTime;
      const g = node.gain.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(Math.max(0.0001, g.value || 0.0001), now);
      if (fade > 0) g.exponentialRampToValueAtTime(0.0001, now + fade / 1000);
      else g.setValueAtTime(0.0001, now);
      for (const s of node.sources) {
        try {
          s.stop(now + Math.max(0.02, fade / 1000));
        } catch (e) {
          /* 已经停过 */
        }
      }
    } catch (e) {
      /* ignore */
    }
    this.nodes.delete(id);
    this._log(`stop ${node.bus}/${id}`);
    return true;
  }

  stopBus(bus, fade = 300) {
    let n = 0;
    for (const [id, node] of [...this.nodes]) {
      if (node.bus === bus) {
        this.stop(id, fade);
        n++;
      }
    }
    return n;
  }

  fadeBus(bus, gain, ms = 600) {
    const g = this.buses[bus];
    if (!g || !this.ctx) return;
    const now = this.ctx.currentTime;
    g.gain.cancelScheduledValues(now);
    g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), now);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, clamp01(gain) * BUS_DEFAULT_GAIN[bus]), now + ms / 1000);
    this._log(`fade ${bus} → ${gain}`);
  }

  stopAll(fade = 500) {
    for (const id of [...this.nodes.keys()]) this.stop(id, fade);
    this._log('stopAll');
  }

  mute(on) {
    this.muted = !!on;
    if (this.master) this.master.gain.value = this.muted ? 0 : 1.0;
    return this.muted;
  }

  /** 处理场景消息 {bus,id,name,action,gain,fade,loop,pan} */
  async handle(p = {}) {
    const action = p.action || 'play';
    const key = p.id || p.name;
    if (action === 'stop') return this.stop(key, p.fade ?? 200);
    if (action === 'stopBus') return this.stopBus(p.bus, p.fade ?? 300);
    if (action === 'fade') return this.fadeBus(p.bus, p.gain ?? 0.5, p.fade ?? 600);
    if (action === 'gain') {
      if (key === 'act1_tension') this._tensionOverride = true;
      return this.setNodeGain(key, p.gain ?? 1, p.fade ?? 800);
    }
    if (action === 'pan') return this.setPan(key, p.pan ?? p.gain ?? 0, p.fade ?? 80);
    if (action === 'mute') return this.mute(p.gain === 0 || p.on === false ? true : false);
    if (!this.ctx) await this.unlock();
    return this.play({ bus: p.bus || 'sfx', id: key, gain: p.gain ?? 1, fade: p.fade ?? 0, loop: p.loop, pan: p.pan ?? 0 });
  }

  /** 进入某一幕：停旧床，按 SCENE_PLAN 起真实素材床（等预载完成，避免开头静音） */
  async sceneEnter(actId, { fade = 1200 } = {}) {
    if (!this.ctx || !this.running) {
      this._log(`sceneEnter(${actId}) 跳过：AudioContext 未运行`);
      return;
    }
    this.act = actId;
    this._actEnteredAt = performance.now();
    this._tensionOverride = false;
    const token = ++this._enterToken;
    this.stopBus('ui', 200);
    this.stopBus('sfx', 200);
    this.stopBus('ambient', Math.min(600, fade));
    this.stopBus('bgm', Math.min(900, fade));
    if (this.preloadPromise) await this.preloadPromise.catch(() => {});
    if (token !== this._enterToken || this.act !== actId || !this.running) return;
    const plan = SCENE_PLAN[actId] || [];
    for (const bed of plan) await this.play({ bus: bed.bus, id: bed.id, gain: bed.gain, fade: bed.fade, loop: true });
    this._log(`sceneEnter(${actId}) ${plan.length} 层床`);
  }

  /** 离开某一幕：停载所有床（遮罩起来之前调用） */
  sceneExit(actId, { fade = 800 } = {}) {
    if (!this.ctx) return;
    this._enterToken++;
    this.stopBus('ambient', fade);
    this.stopBus('ui', Math.min(250, fade));
    this.stopBus('sfx', fade);
    this.stopBus('bgm', fade);
    this._log(`sceneExit(${actId})`);
  }

  /** 每帧：第一幕 tension 随时间缓慢上升（场景可用 audio 消息 action:'gain' 覆盖） */
  tick(nowMs) {
    if (!this.ctx || this.act !== 'act1' || this._tensionOverride) return;
    const node = this.nodes.get('act1_tension');
    if (!node) return;
    const t = clamp01((nowMs - this._actEnteredAt) / 150000);
    const target = 0.05 + 0.38 * t;
    try {
      node.gain.gain.setTargetAtTime(Math.max(0.0001, target * (node.baseGain || 1)), this.ctx.currentTime, 1.5);
    } catch (e) {
      /* ignore */
    }
  }

  state() {
    const loaded = ASSET_IDS.filter((id) => this.buffers.has(id));
    return {
      unlocked: this.unlocked,
      running: this.running,
      act: this.act,
      muted: this.muted,
      ctxState: this.ctx ? this.ctx.state : 'none',
      sampleRate: this.ctx ? this.ctx.sampleRate : null,
      buses: Object.fromEntries(
        BUSES.map((b) => [b, this.ctx && this.buses[b] ? +this.buses[b].gain.value.toFixed(3) : null])
      ),
      assets: ASSET_IDS.map((id) => ({ id, ...this.assetInfo[id] })),
      loadedCount: loaded.length,
      loaded,
      buffers: [...this.buffers.keys()],
      active: [...this.nodes.values()].map((n) => ({
        bus: n.bus,
        id: n.id,
        kind: n.kind,
        loop: !!n.loop,
        duration: n.duration,
        gain: n.gain && this.ctx ? +n.gain.gain.value.toFixed(3) : null,
        pan: n.pan == null ? null : +(+n.pan).toFixed(2),
        hasPanner: !!n.panner,
        source: n.source || null,
        rate: n.rate || null,
      })),
      tempMap: Object.keys(TEMP_MAP),
      tempMapNote: 'TEMP_MAP：第二幕真实素材未到，用现有 10 个 ogg 变调/低通临时映射；缺的静音',
      lastError: this.lastError,
      log: this._eventLog.slice(-12),
    };
  }
}
