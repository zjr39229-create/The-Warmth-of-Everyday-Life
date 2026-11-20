// 第一幕 · standalone 后端 —— 纯程序化 WebAudio 合成（无版权素材，file:// 也能响）
//
// 为什么存在：file:// 直开没有外壳总线，静音不可接受（recon 05 §4.6/§8.3）。
// 只在 unlock()（首次用户手势，#enterBtn click）里创建 AudioContext；?preload=1 不建。
//
// 信号链（峰值预算 ≤ -3 dBFS）：
//   单个 voice ─┬─→ bus(bgm/ambient/ui/sfx) ─→ compressor(≈-12dB, 2.5:1)
//               │                                └→ limiter(-3dB, 20:1) → master(-3dB) → destination
//               └─→ send → convolver(程序化 IR, 楼梯间/走廊空响) → compressor
//   总线增益 ≤ 0.9，voice 峰值 ≤ 0.45，master = 10^(-3/20) ≈ 0.708 → 最坏也低于 -3 dBFS。
//
// 声景（docs/ACT1-DESIGN-v2.md §9）：
//   · 灯管嗡鸣（随 progress 变低变暗 + 偶发闪烁）、走廊空响、窗缝风、远处城市低频；
//   · 三种脚步（走廊硬地 / 教室地毯 / 楼梯金属，随速度）、手机震动+QQ 提示、低电量提示 20/10/5/1%；
//   · 光球嗡鸣（随距离/状态）、撞人闷响（软）、绊倒金属+风+落地、黑场 stinger、85–120s 极简和声垫。
//
// 失败静默降级：任何一次合成/参数异常只记账（errors/lastError），不抛、不阻塞 rAF。
// 页面隐藏时 suspend，回到前台 resume（避免后台空转）。
//
// 调试：engine.snapshot() 暴露 nodesCreated/activeVoices/ctxState/masterGain；单测注入
//       createAudioContext 工厂即可在 node 里断言节点创建与增益范围。

const MASTER_DB = -3;
const MASTER_GAIN = Math.pow(10, MASTER_DB / 20); // ≈0.7079
const LIMITER_DB = -3;
const COMP_DB = -12;
const MAX_VOICES = 24;
const BUS_GAIN = Object.freeze({ bgm: 0.9, ambient: 0.9, ui: 0.7, sfx: 0.9 });
const TAU = Math.PI * 2;

const clamp01 = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return n < 0 ? 0 : n > 1 ? 1 : n;
};
const clamp = (v, lo, hi) => (Number.isFinite(v) ? (v < lo ? lo : v > hi ? hi : v) : lo);
const num = (v, dflt) => (Number.isFinite(+v) ? +v : dflt);
const lerp = (a, b, t) => a + (b - a) * t;

function defaultWindow() {
  return typeof window !== 'undefined' ? window : null;
}

export class StandaloneBackend {
  /**
   * @param {object} [opts]
   * @param {object|null} [opts.win] window 替身
   * @param {Function|null} [opts.createAudioContext] 工厂（测试注入 FakeAudioContext）
   * @param {boolean} [opts.listenVisibility=true] 是否接管 visibilitychange（默认 true）
   */
  constructor({ win = defaultWindow(), createAudioContext = null, listenVisibility = true } = {}) {
    this.kind = 'standalone';
    this.win = win || null;
    this._ctxFactory = typeof createAudioContext === 'function' ? createAudioContext : null;
    this.ctx = null;
    this.unlocked = false;
    this.muted = false;
    this.audioContextCount = 0;

    this.buses = {};       // {bgm,ambient,ui,sfx} GainNode
    this.master = null;
    this.limiter = null;
    this.compressor = null;
    this.reverb = null;
    this.reverbSend = null;
    this._nodes = {};      // 长音/床节点引用（update 每帧改参数）

    this._live = [];       // 活跃 voice 链（{parts, stopAt, priority}）
    this.nodesCreated = 0;
    this.voicesStarted = 0;
    this.throttled = 0;
    this.notifyThrottled = 0;
    this.errors = 0;
    this.lastError = null;

    this._t = 0;
    this._p = 0;
    this._battery = 21;
    this._speed = 0;
    this._frames = 0;
    this._flickerMul = 1;
    this._flickerAt = 0;
    this._tensionBoost = 0;
    this._notifyEnergy = 0;
    this._notifyAt = 0;
    this._rng = 0x9e3779b9;
    this._noiseCache = null;
    this._irCache = null;
    this._orbCache = { gain: 0, freq: 215 }; // 复用：update 每帧不 new 对象
    this._hidden = false;
    this._wasRunning = false;
    this._visHandler = null;
    this._listenVisibility = !!listenVisibility;

    if (this._listenVisibility && this.win && this.win.document) this._installVisibility();
  }

  // ============================================================== 生命周期
  /** 首次用户手势调用：建 ctx + 总线 + 床。可重复调用（suspended 时 resume）。 */
  unlock() {
    try {
      if (!this.ctx) {
        // createAudioContext 是**工厂**（测试注入）；生产环境走 window.AudioContext 构造器
        if (this._ctxFactory) {
          this.ctx = this._ctxFactory({ latencyHint: 'interactive' });
        } else {
          const Ctx = this.win && (this.win.AudioContext || this.win.webkitAudioContext);
          if (!Ctx) {
            this._fail('无 AudioContext（静默降级）');
            return false;
          }
          this.ctx = new Ctx({ latencyHint: 'interactive' });
        }
        if (!this.ctx) {
          this._fail('AudioContext 工厂返回空（静默降级）');
          return false;
        }
        this.audioContextCount = 1;
        this._buildGraph();
        this._startBeds();
        this.unlocked = true;
      }
      if (this.ctx.state === 'suspended') {
        const r = this.ctx.resume();
        if (r && typeof r.catch === 'function') r.catch(() => {});
      }
      this.unlocked = true;
      return this.ctx.state !== 'suspended';
    } catch (e) {
      this._fail(e);
      return false;
    }
  }

  get running() {
    return !!(this.ctx && this.ctx.state !== 'suspended');
  }

  _buildGraph() {
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : MASTER_GAIN;

    this.limiter = ctx.createDynamicsCompressor();
    setCompressor(this.limiter, LIMITER_DB, 0, 20, 0.002, 0.18);

    this.compressor = ctx.createDynamicsCompressor();
    setCompressor(this.compressor, COMP_DB, 8, 2.5, 0.01, 0.25);

    this.compressor.connect(this.limiter);
    this.limiter.connect(this.master);
    this.master.connect(ctx.destination);

    for (const b of Object.keys(BUS_GAIN)) {
      const g = ctx.createGain();
      g.gain.value = BUS_GAIN[b];
      g.connect(this.compressor);
      this.buses[b] = g;
    }

    // 程序化混响（走廊/楼梯空响）：IR 用衰减噪声合成，避免外链素材
    try {
      this.reverb = ctx.createConvolver();
      this.reverb.buffer = this._makeIR(2.6);
      this.reverbSend = ctx.createGain();
      this.reverbSend.gain.value = 0.9;
      this.reverbSend.connect(this.reverb);
      this.reverb.connect(this.compressor);
    } catch (e) {
      // 无 ConvolverNode 的环境：干声也能跑，记一笔不阻塞
      this._fail(`混响不可用（干声继续）: ${errText(e)}`);
      this.reverb = null;
      this.reverbSend = null;
    }
  }

  /** 环境床：灯管 / 走廊 / 风 / 城市低频 / 张力 / 和声垫 / 光球嗡鸣 */
  _startBeds() {
    const ctx = this.ctx;

    // --- 灯管嗡鸣（基频 118Hz + 泛音；低通随 progress 下移 = 变低变暗）
    const lampFilter = ctx.createBiquadFilter();
    lampFilter.type = 'lowpass';
    lampFilter.frequency.value = 900;
    lampFilter.Q.value = 0.8;
    const lampGain = ctx.createGain();
    lampGain.gain.value = 0.0;
    const lamp1 = ctx.createOscillator();
    lamp1.type = 'sine';
    lamp1.frequency.value = 118;
    const lamp2 = ctx.createOscillator();
    lamp2.type = 'triangle';
    lamp2.frequency.value = 236;
    const lamp2g = ctx.createGain();
    lamp2g.gain.value = 0.22;
    lamp1.connect(lampFilter);
    lamp2.connect(lamp2g);
    lamp2g.connect(lampFilter);
    lampFilter.connect(lampGain);
    lampGain.connect(this.buses.ambient);
    const lampSend = this._send(lampGain, 0.25);
    lamp1.start();
    lamp2.start();
    this._nodes.lamp = { osc1: lamp1, osc2: lamp2, filter: lampFilter, gain: lampGain, send: lampSend };

    // --- 走廊空响：带通噪声，轻微起伏
    const corr = this._noiseLoop(4);
    const corrBp = ctx.createBiquadFilter();
    corrBp.type = 'bandpass';
    corrBp.frequency.value = 620;
    corrBp.Q.value = 0.7;
    const corrGain = ctx.createGain();
    corrGain.gain.value = 0;
    corr.connect(corrBp);
    corrBp.connect(corrGain);
    corrGain.connect(this.buses.ambient);
    this._send(corrGain, 0.45);
    corr.start();
    this._nodes.corridor = { src: corr, filter: corrBp, gain: corrGain };

    // --- 窗外风：低通噪声 + 缓慢摆动的截止频率
    const wind = this._noiseLoop(5);
    const windLp = ctx.createBiquadFilter();
    windLp.type = 'lowpass';
    windLp.frequency.value = 420;
    windLp.Q.value = 0.5;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    wind.connect(windLp);
    windLp.connect(windGain);
    windGain.connect(this.buses.ambient);
    this._send(windGain, 0.3);
    wind.start();
    this._nodes.wind = { src: wind, filter: windLp, gain: windGain };

    // --- 远处城市低频（两个近频正弦的缓慢拍频）
    const cityGain = ctx.createGain();
    cityGain.gain.value = 0;
    const cityLp = ctx.createBiquadFilter();
    cityLp.type = 'lowpass';
    cityLp.frequency.value = 120;
    const c1 = ctx.createOscillator();
    c1.type = 'sine';
    c1.frequency.value = 46;
    const c2 = ctx.createOscillator();
    c2.type = 'sine';
    c2.frequency.value = 54.5;
    c1.connect(cityLp);
    c2.connect(cityLp);
    cityLp.connect(cityGain);
    cityGain.connect(this.buses.ambient);
    c1.start();
    c2.start();
    this._nodes.city = { osc1: c1, osc2: c2, filter: cityLp, gain: cityGain };

    // --- 张力低频（随电量上升 / tension-peak 短暂上扬；不与外壳 act1_tension 重叠——只在 standalone）
    const tension = this._noiseLoop(3);
    const tLp = ctx.createBiquadFilter();
    tLp.type = 'lowpass';
    tLp.frequency.value = 130;
    const tGain = ctx.createGain();
    tGain.gain.value = 0;
    const tSub = ctx.createOscillator();
    tSub.type = 'sine';
    tSub.frequency.value = 39;
    tension.connect(tLp);
    tSub.connect(tLp);
    tLp.connect(tGain);
    tGain.connect(this.buses.ambient);
    tension.start();
    tSub.start();
    this._nodes.tension = { src: tension, sub: tSub, filter: tLp, gain: tGain };

    // --- 极简和声垫（85–120s 才起伏；低频持续音 + 缓慢滤波变化）
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 620;
    padFilter.Q.value = 0.6;
    const padGain = ctx.createGain();
    padGain.gain.value = 0;
    const freqs = [55, 82.5, 110];
    const padOscs = [];
    for (let i = 0; i < freqs.length; i++) {
      const o = ctx.createOscillator();
      o.type = i === 2 ? 'triangle' : 'sine';
      o.frequency.value = freqs[i];
      const g = ctx.createGain();
      g.gain.value = i === 0 ? 0.5 : 0.26;
      o.connect(g);
      g.connect(padFilter);
      o.start();
      padOscs.push(o);
    }
    padFilter.connect(padGain);
    padGain.connect(this.buses.bgm);
    this._nodes.pad = { oscs: padOscs, filter: padFilter, gain: padGain };

    // --- 光球嗡鸣（近距离才可闻；PATIENT 更低更慢）
    const orbBp = ctx.createBiquadFilter();
    orbBp.type = 'bandpass';
    orbBp.frequency.value = 420;
    orbBp.Q.value = 1.1;
    const orbGain = ctx.createGain();
    orbGain.gain.value = 0;
    const o1 = ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.value = 215;
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = 322.5;
    const o2g = ctx.createGain();
    o2g.gain.value = 0.4;
    o1.connect(orbBp);
    o2.connect(o2g);
    o2g.connect(orbBp);
    orbBp.connect(orbGain);
    orbGain.connect(this.buses.ambient);
    this._send(orbGain, 0.5);
    o1.start();
    o2.start();
    this._nodes.orb = { osc1: o1, osc2: o2, filter: orbBp, gain: orbGain };
  }

  // ============================================================== 每帧
  /**
   * @param {number} dt 帧间隔（秒，app 已 clamp）
   * @param {{t:number, progress:number, battery:number, speed:number}} frame 引擎算好的标量
   * @param {object} ctx 场景上下文 {clock, player, world, orb, phone}
   */
  update(dt, frame, ctx) {
    this._frames++;
    const f = frame || EMPTY_FRAME;
    const safeDt = clamp(num(dt, 0), 0, 0.25);
    const t = num(f.t, this._t);
    this._t = t;
    this._battery = num(f.battery, this._battery);
    this._speed = num(f.speed, this._speed);
    const p = clamp01(num(f.progress, t / 120));
    this._p += (p - this._p) * Math.min(1, safeDt * 1.4);

    // 每帧必须收敛的量放在 early-return 之前（契约 §0.3）
    const now = this._now();
    this._flickerMul = 1 - (1 - this._flickerMul) * Math.exp(-safeDt * 16);
    this._tensionBoost *= Math.exp(-safeDt * 0.9);
    this._notifyEnergy *= Math.exp(-safeDt / 1.2);

    if (!this.ctx || !this.unlocked) return;

    try {
      const n = this._nodes;
      const q = this._p;

      // 灯管：越低越沉越暗
      if (n.lamp) {
        const lampBase = lerp(0.085, 0.055, q);
        if (now >= this._flickerAt) {
          this._flickerAt = now + 5 + this._rand() * 10;
          this._flickerMul = 0.45 + this._rand() * 0.3;
          this._crackle();
        }
        this._target(n.lamp.osc1.frequency, lerp(118, 72, q), 0.8);
        this._target(n.lamp.osc2.frequency, lerp(236, 144, q), 0.8);
        this._target(n.lamp.filter.frequency, lerp(900, 320, q), 1.0);
        this._target(n.lamp.gain.gain, lampBase * this._flickerMul, 0.12);
      }
      // 走廊空响
      if (n.corridor) {
        const wob = 0.8 + 0.2 * Math.sin(now * 0.37);
        this._target(n.corridor.gain.gain, lerp(0.052, 0.034, q) * wob, 0.5);
        this._target(n.corridor.filter.frequency, lerp(620, 470, q), 1.2);
      }
      // 窗外风
      if (n.wind) {
        const gust = 0.72 + 0.28 * Math.sin(now * 0.21 + 1.7);
        this._target(n.wind.gain.gain, lerp(0.030, 0.022, q) * gust, 0.6);
        this._target(n.wind.filter.frequency, lerp(430, 300, q) + 120 * Math.sin(now * 0.13), 1.5);
      }
      // 远处城市低频
      if (n.city) this._target(n.city.gain.gain, lerp(0.020, 0.014, q), 1.5);
      // 张力：电量越低越明显 + tension-peak 的短暂上扬
      if (n.tension) this._target(n.tension.gain.gain, 0.012 + 0.055 * q * q + this._tensionBoost, 0.8);
      // 和声垫：只在 85–120s 段轻微起伏，黑场前收
      if (n.pad) {
        let padTarget = 0;
        if (t >= 85) padTarget = 0.052 * Math.min(1, (t - 85) / 3.5);
        if (t >= 117) padTarget *= Math.max(0.15, 1 - (t - 117) / 12);
        const wobble = 1 + 0.25 * Math.sin(now * TAU * 0.07);
        this._target(n.pad.gain.gain, padTarget * wobble, 0.6);
        this._target(n.pad.filter.frequency, 520 + 180 * Math.sin(now * TAU * 0.05 + 0.6), 0.8);
      }
      // 光球嗡鸣：距离 + PATIENT 状态
      if (n.orb) {
        const o = this._orbParams(ctx);
        this._target(n.orb.gain.gain, o.gain, 0.25);
        this._target(n.orb.osc1.frequency, o.freq, 0.5);
        this._target(n.orb.osc2.frequency, o.freq * 1.5, 0.5);
        this._target(n.orb.filter.frequency, o.freq * 2, 0.5);
      }
      this._purge();
    } catch (e) {
      this._fail(e);
    }
  }

  _orbParams(ctx) {
    const orb = ctx && ctx.orb;
    if (!orb || !orb.pos) return ZERO_ORB;
    const pp = ctx.player && ctx.player.pos;
    if (!pp) return ZERO_ORB;
    const dx = num(orb.pos.x, 0) - num(pp.x, 0);
    const dy = num(orb.pos.y, 0) - num(pp.y, 0);
    const dz = num(orb.pos.z, 0) - num(pp.z, 0);
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (!Number.isFinite(dist) || dist > 12) return ZERO_ORB;
    const patient = orb.state === 'PATIENT' || orb.st === 'PATIENT';
    const near = clamp01(1 - dist / 12);
    this._orbCache.gain = 0.034 * near * near * (patient ? 0.7 : 1);
    this._orbCache.freq = patient ? 168 : 215;
    return this._orbCache;
  }

  // ============================================================== cue 合成
  /**
   * @param {string} key cues.js 的规范名
   * @param {object} opts {gain, speed, material, level, pan}
   */
  play(key, opts = {}, spec = null) {
    if (!this.ctx || !this.unlocked) return false;
    if (this.muted) return false;
    const now = this._now();
    try {
      switch (key) {
        case 'footstep': this._footstep(opts, now); return true;
        case 'notify': this._notify(now, opts); return true;
        case 'impact': this._impact(opts, now); return true;
        case 'trip': this._trip(now); return true;
        case 'lowbatt': this._lowbatt(num(opts.level, 10), now); return true;
        case 'tensionPeak': this._tensionPeak(now); return true;
        case 'orbPing': this._orbPing(now); return true;
        case 'door': this._door(now); return true;
        case 'unlock': this._unlockSfx(now); return true;
        case 'ui': this._ui(now); return true;
        case 'touch': this._touch(now); return true;
        case 'swipe': this._swipe(now); return true;
        case 'stinger': this._stinger(now); return true;
        default:
          this._fail(`未实现的 standalone cue: ${key}`);
          return false;
      }
    } catch (e) {
      this._fail(e);
      return false;
    }
  }

  // ---- 手机 ---------------------------------------------------------------
  _notify(now, opts) {
    // 高频连发不刺耳：能量累积 → 自动降增益（刷屏段不会削顶）
    this._notifyEnergy = this._notifyEnergy * Math.exp(-(now - this._notifyAt) / 1.2) + 1;
    this._notifyAt = now;
    const scale = 1 / Math.max(1, this._notifyEnergy * 0.55);
    if (scale < 0.97) this.notifyThrottled++;
    const g = 0.115 * scale * clamp(num(opts.gain, 1), 0.2, 1);
    // QQ 提示：两声清脆铃音（E6 → A6），带一个泛音
    this._tone({ f0: 1318.5, dur: 0.11, gain: g, type: 'sine', when: 0, attack: 0.004, bus: 'sfx', send: 0.15 });
    this._tone({ f0: 1318.5 * 2, dur: 0.06, gain: g * 0.22, type: 'sine', when: 0, attack: 0.003, bus: 'sfx' });
    this._tone({ f0: 1760, dur: 0.14, gain: g * 0.85, type: 'sine', when: 0.105, attack: 0.004, bus: 'sfx', send: 0.15 });
    // 震动：短促两下（低频）
    this._tone({ f0: 86, f1: 72, dur: 0.055, gain: 0.075 * scale, type: 'sine', when: 0, attack: 0.004, bus: 'sfx' });
    this._tone({ f0: 86, f1: 72, dur: 0.055, gain: 0.075 * scale, type: 'sine', when: 0.085, attack: 0.004, bus: 'sfx' });
  }

  _unlockSfx(now) {
    // 摩擦（带通噪声）+ 解锁轻"嗒"
    this._noise({ dur: 0.24, gain: 0.075, type: 'bandpass', f0: 1600, f1: 900, Q: 0.7, when: 0, bus: 'sfx', send: 0.1 });
    this._tone({ f0: 2400, dur: 0.025, gain: 0.05, type: 'square', when: 0.01, attack: 0.002, bus: 'sfx' });
    this._tone({ f0: 880, f1: 1320, dur: 0.10, gain: 0.035, type: 'sine', when: 0.02, attack: 0.004, bus: 'sfx' });
  }

  _lowbatt(level, now) {
    const lv = level >= 20 ? 20 : level >= 10 ? 10 : level >= 5 ? 5 : 1;
    const base = lv === 20 ? 880 : lv === 10 ? 784 : lv === 5 ? 659 : 523;
    const beeps = lv === 1 ? 3 : 2;
    const g = lv === 20 ? 0.075 : lv === 10 ? 0.085 : lv === 5 ? 0.095 : 0.105;
    for (let i = 0; i < beeps; i++) {
      const when = i * 0.19;
      this._tone({ f0: base, f1: base * 0.94, dur: 0.10, gain: g, type: 'sine', when, attack: 0.006, bus: 'ui', send: 0.2 });
      this._tone({ f0: base * 2, dur: 0.06, gain: g * 0.2, type: 'sine', when, attack: 0.004, bus: 'ui' });
    }
    if (lv <= 5) {
      this._tone({ f0: 55, f1: 44, dur: 0.36, gain: 0.07, type: 'sine', when: beeps * 0.19, attack: 0.02, bus: 'ui' });
    }
  }

  // ---- 世界 ---------------------------------------------------------------
  _footstep(opts, now) {
    const material = opts.material === 'stairs' ? 'stairs' : opts.material === 'carpet' || opts.material === 'classroom' ? 'carpet' : 'corridor';
    const spd = clamp(num(opts.speed, 1.6), 0.3, 6);
    const v = 0.64 + 0.49 * clamp01(spd / 3.2);
    const pan = clamp(num(opts.pan, this._stepPan || 0), -1, 1);
    this._stepPan = pan;
    if (material === 'stairs') {
      // 金属踏步：宽频噪声 + 两个高阻尼泛音 + 强混响
      this._noise({ dur: 0.10, gain: 0.10 * v, type: 'bandpass', f0: 2400, f1: 1500, Q: 1.3, when: 0, bus: 'sfx', pan, send: 0.55 });
      this._tone({ f0: 3050, f1: 2980, dur: 0.20, gain: 0.032 * v, type: 'sine', when: 0.002, attack: 0.002, bus: 'sfx', pan, send: 0.5 });
      this._tone({ f0: 4650, dur: 0.13, gain: 0.018 * v, type: 'sine', when: 0.004, attack: 0.002, bus: 'sfx', pan });
      this._tone({ f0: 92, f1: 74, dur: 0.09, gain: 0.055 * v, type: 'sine', when: 0, attack: 0.003, bus: 'sfx', pan });
    } else if (material === 'carpet') {
      // 地毯：闷、软、短
      this._noise({ dur: 0.085, gain: 0.075 * v, type: 'lowpass', f0: 420, f1: 300, Q: 0.7, when: 0, bus: 'sfx', pan, send: 0.08 });
      this._tone({ f0: 68, f1: 58, dur: 0.06, gain: 0.045 * v, type: 'sine', when: 0, attack: 0.003, bus: 'sfx', pan });
    } else {
      // 走廊硬地：清晰鞋跟 + 短混响
      this._noise({ dur: 0.095, gain: 0.095 * v, type: 'bandpass', f0: 1500, f1: 850, Q: 1.0, when: 0, bus: 'sfx', pan, send: 0.3 });
      this._tone({ f0: 130, f1: 96, dur: 0.07, gain: 0.06 * v, type: 'sine', when: 0, attack: 0.003, bus: 'sfx', pan });
      this._tone({ f0: 2100, dur: 0.03, gain: 0.02 * v, type: 'triangle', when: 0.002, attack: 0.002, bus: 'sfx', pan });
    }
  }

  _impact(opts, now) {
    const k = clamp(num(opts.intensity, 1), 0.3, 1.6);
    // 软闷响：低频 body + 低通噪声 + 一点布料摩擦（不做"打击音"）
    this._tone({ f0: 74, f1: 52, dur: 0.26, gain: 0.20 * k, type: 'sine', when: 0, attack: 0.006, bus: 'sfx', send: 0.2 });
    this._noise({ dur: 0.30, gain: 0.20 * k, type: 'lowpass', f0: 520, f1: 110, Q: 0.8, when: 0.005, bus: 'sfx', send: 0.25 });
    this._noise({ dur: 0.16, gain: 0.035 * k, type: 'bandpass', f0: 1200, f1: 700, Q: 0.6, when: 0.02, bus: 'sfx' });
  }

  _trip(now) {
    // ① 失重前：金属扶手/栏杆撞击（非谐泛音 + 长衰减）
    this._tone({ f0: 1730, f1: 1690, dur: 1.15, gain: 0.10, type: 'sine', when: 0, attack: 0.002, bus: 'sfx', send: 0.8 });
    this._tone({ f0: 2610, dur: 0.8, gain: 0.055, type: 'sine', when: 0.004, attack: 0.002, bus: 'sfx', send: 0.8 });
    this._tone({ f0: 3480, dur: 0.55, gain: 0.032, type: 'sine', when: 0.008, attack: 0.002, bus: 'sfx', send: 0.7 });
    this._noise({ dur: 0.09, gain: 0.10, type: 'bandpass', f0: 4200, f1: 2600, Q: 1.2, when: 0, bus: 'sfx', send: 0.6 });
    // ② 下坠风声（噪声低通从 300 抬到 2400 再落下）
    this._noiseSweep({ dur: 1.55, gain: 0.16, f0: 300, f1: 2400, Q: 0.6, when: 0.12, bus: 'sfx', send: 0.35, attack: 0.45 });
    // ③ 下坠低频
    this._tone({ f0: 210, f1: 52, dur: 1.35, gain: 0.055, type: 'sine', when: 0.15, attack: 0.25, bus: 'sfx' });
    // ④ 落地闷响（1.28s 后）
    this._tone({ f0: 52, f1: 38, dur: 0.55, gain: 0.26, type: 'sine', when: 1.28, attack: 0.004, bus: 'sfx', send: 0.5 });
    this._noise({ dur: 0.40, gain: 0.24, type: 'lowpass', f0: 220, f1: 70, Q: 0.7, when: 1.29, bus: 'sfx', send: 0.6 });
    // ⑤ 黑场：1.75s 起静音 0.4s（总线调度，不依赖 update）
    this._blackout(now + 1.75, 0.42);
  }

  _stinger(now) {
    this._tone({ f0: 62, f1: 28, dur: 1.5, gain: 0.16, type: 'sine', when: 0, attack: 0.02, bus: 'bgm', send: 0.4 });
    this._noiseSweep({ dur: 1.2, gain: 0.07, f0: 2400, f1: 180, Q: 0.5, when: 0, bus: 'bgm', attack: 0.7 });
    this._blackout(now + 1.1, 0.5);
  }

  _tensionPeak(now) {
    this._tensionBoost = 0.055;
    this._tone({ f0: 44, f1: 36, dur: 1.8, gain: 0.09, type: 'sine', when: 0, attack: 0.6, bus: 'ambient' });
    this._noiseSweep({ dur: 1.6, gain: 0.055, f0: 140, f1: 70, Q: 0.6, when: 0.05, bus: 'ambient', attack: 0.8 });
  }

  _orbPing(now) {
    this._tone({ f0: 660, f1: 990, dur: 0.22, gain: 0.045, type: 'sine', when: 0, attack: 0.004, bus: 'ambient', send: 0.55 });
    this._tone({ f0: 1980, dur: 0.12, gain: 0.014, type: 'sine', when: 0.01, attack: 0.003, bus: 'ambient', send: 0.4 });
  }

  _door(now) {
    this._noise({ dur: 0.34, gain: 0.06, type: 'bandpass', f0: 420, f1: 700, Q: 2.0, when: 0, bus: 'sfx', send: 0.3 });
    this._tone({ f0: 82, f1: 60, dur: 0.12, gain: 0.05, type: 'sine', when: 0.02, attack: 0.003, bus: 'sfx' });
  }

  _ui(now) {
    this._tone({ f0: 1900, f1: 1500, dur: 0.03, gain: 0.035, type: 'sine', when: 0, attack: 0.002, bus: 'ui' });
  }

  _touch(now) {
    this._noise({ dur: 0.022, gain: 0.030, type: 'bandpass', f0: 2600, Q: 1.2, when: 0, bus: 'ui' });
  }

  _swipe(now) {
    this._noise({ dur: 0.075, gain: 0.036, type: 'bandpass', f0: 1900, f1: 850, Q: 0.9, when: 0, bus: 'ui' });
  }

  // ---- 混音辅助 -----------------------------------------------------------
  _blackout(at, seconds) {
    const bus = this.buses.ambient;
    if (!bus) return;
    const g = bus.gain;
    const start = Math.max(this._now(), at);
    try {
      g.cancelScheduledValues(start);
      g.setValueAtTime(Math.max(0.0001, g.value), start);
      g.linearRampToValueAtTime(0.0001, start + 0.12);
      g.setValueAtTime(0.0001, start + 0.12 + Math.max(0.05, seconds));
      g.linearRampToValueAtTime(BUS_GAIN.ambient, start + 0.12 + seconds + 0.4);
    } catch (e) {
      this._fail(e);
    }
  }

  _crackle() {
    try {
      this._noise({ dur: 0.05, gain: 0.02, type: 'bandpass', f0: 3200, Q: 1.6, when: 0, bus: 'ambient' });
    } catch (e) {
      /* 闪烁噪声失败不影响主声景 */
    }
  }

  _tone({ type = 'sine', f0 = 440, f1 = null, dur = 0.2, gain = 0.1, attack = 0.005, when = 0, bus = 'sfx', pan = 0, send = 0, filter = null }) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = this._now() + Math.max(0, when);
    const parts = [];
    const osc = ctx.createOscillator();
    osc.type = type;
    setParam(osc.frequency, Math.max(0.01, f0), t0);
    if (f1 != null) safeRamp(osc.frequency, Math.max(0.01, f1), t0 + Math.max(0.01, dur));
    const g = this._gainNode(0);
    parts.push(osc, g);
    let head = osc;
    if (filter) {
      const f = ctx.createBiquadFilter();
      f.type = filter.type || 'lowpass';
      f.frequency.value = Math.max(20, filter.freq || 1000);
      if (filter.q != null) f.Q.value = filter.q;
      osc.connect(f);
      head = f;
      parts.push(f);
    }
    head.connect(g);
    const extra = this._route(g, bus, pan, send);
    for (const e of extra) parts.push(e);
    setParam(g.gain, 0.0001, t0);
    safeRamp(g.gain, Math.max(0.0002, gain), t0 + Math.max(0.002, attack));
    expRamp(g.gain, 0.0001, t0 + Math.max(0.03, attack + dur));
    osc.start(t0);
    osc.stop(t0 + Math.max(0.05, attack + dur) + 0.05);
    this._track(parts, t0 + Math.max(0.05, attack + dur) + 0.08, 4);
  }

  _noise({ dur = 0.1, gain = 0.1, type = 'bandpass', f0 = 1000, f1 = null, Q = 1, when = 0, bus = 'sfx', pan = 0, send = 0, attack = 0.003 }) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = this._now() + Math.max(0, when);
    const parts = [];
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuf(Math.max(0.15, dur + attack + 0.1));
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = Math.max(20, f0);
    if (f1 != null) safeRamp(f.frequency, Math.max(20, f1), t0 + Math.max(0.02, dur));
    f.Q.value = Q;
    const g = this._gainNode(0);
    src.connect(f);
    f.connect(g);
    const extra = this._route(g, bus, pan, send);
    parts.push(src, f, g, ...extra);
    setParam(g.gain, 0.0001, t0);
    safeRamp(g.gain, Math.max(0.0002, gain), t0 + Math.max(0.002, attack));
    expRamp(g.gain, 0.0001, t0 + Math.max(0.02, attack + dur));
    src.start(t0);
    src.stop(t0 + Math.max(0.05, attack + dur) + 0.05);
    this._track(parts, t0 + Math.max(0.05, attack + dur) + 0.08, 3);
  }

  _noiseSweep({ dur = 1.2, gain = 0.1, f0 = 300, f1 = 2000, Q = 0.6, when = 0, bus = 'sfx', pan = 0, send = 0, attack = 0.4 }) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = this._now() + Math.max(0, when);
    const parts = [];
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuf(Math.max(1, dur + 0.2));
    src.loop = false;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = Math.max(20, f0);
    f.Q.value = Q;
    safeRamp(f.frequency, Math.max(20, f1), t0 + dur * 0.55);
    safeRamp(f.frequency, Math.max(20, f0 * 1.2), t0 + dur);
    const g = this._gainNode(0);
    src.connect(f);
    f.connect(g);
    const extra = this._route(g, bus, pan, send);
    parts.push(src, f, g, ...extra);
    setParam(g.gain, 0.0001, t0);
    safeRamp(g.gain, Math.max(0.0002, gain), t0 + Math.max(0.01, attack));
    expRamp(g.gain, 0.0001, t0 + Math.max(0.05, dur));
    src.start(t0);
    src.stop(t0 + dur + 0.1);
    this._track(parts, t0 + dur + 0.15, 5);
  }

  _route(node, bus, pan, send) {
    const out = this.buses[bus] || this.buses.sfx;
    const extras = [];
    if (out) {
      if (pan && Math.abs(pan) > 0.01 && typeof this.ctx.createStereoPanner === 'function') {
        const p = this.ctx.createStereoPanner();
        p.pan.value = clamp(pan, -1, 1);
        node.connect(p);
        p.connect(out);
        extras.push(p);
      } else {
        node.connect(out);
      }
    }
    if (send > 0 && this.reverbSend) {
      const s = this._gainNode(send);
      node.connect(s);
      s.connect(this.reverbSend);
      extras.push(s);
    }
    return extras;
  }

  _send(node, amount) {
    if (!this.reverbSend || !(amount > 0)) return null;
    try {
      const g = this._gainNode(amount);
      node.connect(g);
      g.connect(this.reverbSend);
      this.nodesCreated++;
      return g;
    } catch (e) {
      return null;
    }
  }

  _gainNode(v) {
    const g = this.ctx.createGain();
    g.gain.value = clamp01(v);
    this.nodesCreated++;
    return g;
  }

  _noiseLoop(seconds) {
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuf(seconds);
    src.loop = true;
    return src;
  }

  _noiseBuf(seconds) {
    const need = Math.max(0.2, seconds);
    if (this._noiseCache && this._noiseCache.duration >= need) return this._noiseCache;
    const ctx = this.ctx;
    const sr = num(ctx.sampleRate, 48000);
    const len = Math.max(1, Math.floor(sr * need));
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = this._rand() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      const v = (b0 + b1 + b2 + w * 0.1848) * 0.25;
      d[i] = v < -1 ? -1 : v > 1 ? 1 : v;
    }
    this._noiseCache = buf;
    return buf;
  }

  _makeIR(seconds) {
    if (this._irCache && this._irCache.duration >= seconds) return this._irCache;
    const ctx = this.ctx;
    const sr = num(ctx.sampleRate, 48000);
    const len = Math.max(1, Math.floor(sr * seconds));
    const buf = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const x = i / len;
        const env = Math.pow(1 - x, 2.6) * Math.exp(-x * 2.2);
        d[i] = (this._rand() * 2 - 1) * env;
      }
    }
    this._irCache = buf;
    return buf;
  }

  _track(parts, stopAt, priority) {
    if (this._live.length >= MAX_VOICES) {
      // 抢占最旧的 voice，保证高优先级事件（trip/stinger）一定能响
      const oldest = this._live[0];
      const idx = this._live.findIndex((v) => v.priority <= priority);
      const victim = idx >= 0 ? this._live[idx] : oldest;
      this._kill(victim);
      this.throttled++;
    }
    this._live.push({ parts, stopAt, priority: priority || 0 });
    this.voicesStarted++;
  }

  _kill(voice) {
    const i = this._live.indexOf(voice);
    if (i >= 0) this._live.splice(i, 1);
    for (const p of voice.parts) {
      try {
        if (p && typeof p.stop === 'function') p.stop(0);
      } catch (e) {
        /* 已停止 */
      }
      try {
        if (p && typeof p.disconnect === 'function') p.disconnect();
      } catch (e) {
        /* 已断开 */
      }
    }
  }

  _purge() {
    const now = this._now();
    for (let i = this._live.length - 1; i >= 0; i--) {
      const v = this._live[i];
      if (v.stopAt <= now - 0.05) {
        for (const p of v.parts) {
          try {
            if (p && typeof p.disconnect === 'function') p.disconnect();
          } catch (e) {
            /* ignore */
          }
        }
        this._live.splice(i, 1);
      }
    }
  }

  // ---- 参数工具（对 FakeAudioContext 也安全）------------------------------
  _target(param, value, tc = 0.1) {
    if (!param || !Number.isFinite(value)) return;
    try {
      if (typeof param.setTargetAtTime === 'function') param.setTargetAtTime(value, this._now(), Math.max(0.005, tc));
      else param.value = value;
    } catch (e) {
      /* ignore */
    }
  }

  _now() {
    const t = this.ctx ? this.ctx.currentTime : 0;
    return Number.isFinite(t) ? t : 0;
  }

  _rand() {
    let x = this._rng;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this._rng = x >>> 0;
    return (this._rng >>> 0) / 4294967296;
  }

  // ---- 静音 / 可见性 / 快照 ------------------------------------------------
  setMuted(m) {
    this.muted = !!m;
    if (this.master) {
      const g = this.master.gain;
      try {
        g.cancelScheduledValues(this._now());
        g.setValueAtTime(Math.max(0.0001, g.value), this._now());
        safeRamp(g, this.muted ? 0.0001 : MASTER_GAIN, this._now() + 0.15);
      } catch (e) {
        /* ignore */
      }
    }
    return this.muted;
  }

  _installVisibility() {
    const doc = this.win.document;
    this._visHandler = () => {
      try {
        const hidden = !!doc.hidden || doc.visibilityState === 'hidden';
        this._hidden = hidden;
        if (!this.ctx) return;
        if (hidden) {
          this._wasRunning = this.ctx.state === 'running';
          const r = this.ctx.suspend();
          if (r && typeof r.catch === 'function') r.catch(() => {});
        } else if (this._wasRunning && !this.muted) {
          const r = this.ctx.resume();
          if (r && typeof r.catch === 'function') r.catch(() => {});
        }
      } catch (e) {
        this._fail(e);
      }
    };
    try {
      doc.addEventListener('visibilitychange', this._visHandler);
    } catch (e) {
      this._fail(e);
    }
  }

  dispose() {
    try {
      if (this._visHandler && this.win && this.win.document) {
        this.win.document.removeEventListener('visibilitychange', this._visHandler);
      }
    } catch (e) {
      /* ignore */
    }
    this._visHandler = null;
    for (const v of this._live.slice()) this._kill(v);
    this._live.length = 0;
    try {
      if (this.ctx && typeof this.ctx.close === 'function') {
        const r = this.ctx.close();
        if (r && typeof r.catch === 'function') r.catch(() => {});
      }
    } catch (e) {
      /* ignore */
    }
    this.ctx = null;
    this.unlocked = false;
  }

  snapshot() {
    const buses = {};
    for (const k of Object.keys(BUS_GAIN)) buses[k] = this.buses[k] ? +this.buses[k].gain.value.toFixed(3) : null;
    return {
      backend: 'standalone',
      unlocked: this.unlocked,
      muted: this.muted,
      ctxState: this.ctx ? this.ctx.state || 'unknown' : 'none',
      audioContextCount: this.audioContextCount,
      masterGain: this.master ? +this.master.gain.value.toFixed(4) : 0,
      masterGainDB: this.master ? +dbOf(this.master.gain.value).toFixed(2) : -Infinity,
      buses,
      compressor: !!this.compressor,
      limiter: !!this.limiter,
      reverb: !!this.reverb,
      peakCeilingDBFS: MASTER_DB,
      voicesStarted: this.voicesStarted,
      activeVoices: this._live.length,
      nodesCreated: this.nodesCreated,
      throttled: this.throttled,
      notifyThrottled: this.notifyThrottled,
      t: +this._t.toFixed(3),
      progress: +this._p.toFixed(3),
      battery: +this._battery.toFixed(1),
      frames: this._frames,
      errors: this.errors,
      lastError: this.lastError,
    };
  }

  _fail(e) {
    this.errors++;
    this.lastError = errText(e);
    if (typeof console !== 'undefined' && console.warn) console.warn('[audio:standalone]', this.lastError);
  }
}

// ----------------------------------------------------------------------------
const EMPTY_FRAME = Object.freeze({ t: 0, progress: 0, battery: 21, speed: 0 });
const ZERO_ORB = Object.freeze({ gain: 0, freq: 215 });

function setCompressor(node, threshold, knee, ratio, attack, release) {
  node.threshold.value = threshold;
  node.knee.value = knee;
  node.ratio.value = ratio;
  node.attack.value = attack;
  node.release.value = release;
}

function setParam(param, value, at) {
  try {
    if (typeof param.setValueAtTime === 'function' && Number.isFinite(at)) param.setValueAtTime(value, at);
    else param.value = value;
  } catch (e) {
    /* ignore */
  }
}

function safeRamp(param, value, at) {
  try {
    if (!Number.isFinite(at)) {
      param.value = value;
      return;
    }
    if (typeof param.linearRampToValueAtTime === 'function') param.linearRampToValueAtTime(value, at);
    else param.value = value;
  } catch (e) {
    /* ignore */
  }
}

function expRamp(param, value, at) {
  try {
    if (!Number.isFinite(at)) {
      param.value = value;
      return;
    }
    if (typeof param.exponentialRampToValueAtTime === 'function') {
      param.exponentialRampToValueAtTime(Math.max(0.0001, value), at);
    } else param.value = value;
  } catch (e) {
    /* ignore */
  }
}

function dbOf(gain) {
  return gain > 0 ? 20 * Math.log10(gain) : -Infinity;
}

function errText(e) {
  if (!e) return 'unknown';
  if (typeof e === 'string') return e;
  return String(e.message || e);
}
