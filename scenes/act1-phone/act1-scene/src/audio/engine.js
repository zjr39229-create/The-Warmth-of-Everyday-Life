// 第一幕 · 音频总入口（双后端统一接口）
//
// 契约（docs/ACT1-REWRITE-CONTRACTS.md §9）：
//   inShell()                        —— 唯一被外壳认可的判据：window.parent !== window
//   new AudioEngine({ embedded })    —— embedded = inShell()
//   audio.unlock()                   —— standalone 首次用户手势；embedded no-op
//   audio.update(dt, {clock, player, world, orb, phone})
//   audio.cue(name, opts)            —— 'notify' | 'impact' | 'trip' | 'lowbatt-20/10/5/1' | ...
//   audio.setMuted(bool)
//   audio.snapshot()
//
// 两种后端的分派：
//   · embedded  → 只发 {v:1,type:'audio',act:'act1',seq,payload}，0 个自建 AudioContext，
//                 素材缺的 cue 静默（计入 skipped），window.__act1AudioMessages 供 e2e 断言；
//   · standalone→ 自建程序化 WebAudio（standalone.js），unlock 前不建 ctx（?preload=1 安全）。
//
// 本文件只做"分派 + 状态记账 + 自动脚步"，不直接碰 WebAudio 节点：
// 因此 node 单测可以用 FakeAudioContext 工厂覆盖 standalone 合成路径。
//
// 自动脚步：update() 里按玩家水平位移计步（0.62–1.05m/步），材质由 world.isOnStairs /
// world.isInRoom 判定；不需要各 WS 自己数步。要自己控制时传 autoFootsteps:false 再 cue('footstep')。
//
// 失败隔离：本模块任何异常只记账（errors/lastError），绝不向 rAF 抛。

import { EmbeddedBackend } from './embedded.js';
import { StandaloneBackend } from './standalone.js';
import { resolveCue, AUDIO_CUES, REQUIRED_CUES, embedSpecFor } from './cues.js';

const SHOW_DURATION = 120;

const clamp = (v, lo, hi) => (Number.isFinite(v) ? (v < lo ? lo : v > hi ? hi : v) : lo);
const num = (v, dflt) => (Number.isFinite(+v) ? +v : dflt);

/** 唯一被外壳认可的"是否在 iframe 里"判据（recon 05 §8.3） */
export function inShell(win = typeof window !== 'undefined' ? window : null) {
  try {
    return !!(win && win.parent && win.parent !== win);
  } catch (e) {
    return false; // 跨源/受限环境：宁可走 standalone，也不要假设外壳存在
  }
}

export class AudioEngine {
  /**
   * @param {object} [opts]
   * @param {boolean} [opts.embedded] 默认 inShell()；测试可强制
   * @param {object|null} [opts.window] window 替身（node 测试）
   * @param {Function|null} [opts.createAudioContext] standalone 的 ctx 工厂（测试注入）
   * @param {boolean} [opts.autoFootsteps=true]
   * @param {boolean} [opts.listenVisibility=true]
   */
  constructor(opts = {}) {
    this.win = opts.window || (typeof window !== 'undefined' ? window : null);
    this.embedded = opts.embedded === undefined ? inShell(this.win) : !!opts.embedded;
    this.autoFootsteps = opts.autoFootsteps !== false;

    this.backend = this.embedded
      ? new EmbeddedBackend({ win: this.win })
      : new StandaloneBackend({
          win: this.win,
          createAudioContext: opts.createAudioContext || null,
          listenVisibility: opts.listenVisibility !== false,
        });

    this.muted = false;
    this.unlocked = false;
    this.cueCount = 0;
    this.triggered = Object.create(null); // cue → 次数
    this.unknown = [];                    // 未知 cue 名（去重，最多 32）
    this.skipped = Object.create(null);   // cue → 原因计数 {muted, no-asset, failed}
    this.errorCount = 0;
    this.lastError = null;

    // 每帧复用的 frame（热路径不 new 对象）
    this._frame = { t: 0, progress: 0, battery: 21, speed: 0 };
    this.t = 0;
    this.progress = 0;
    this.battery = 21;

    // 自动脚步状态
    this._lastX = null;
    this._lastZ = null;
    this._stepAcc = 0;
    this._lastHeel = null;
    this._stepIndex = 0;
    this._speedSmooth = 0;
    this.footstepCount = 0;
    this.footstepMaterials = { corridor: 0, carpet: 0, stairs: 0 };

    this._disposed = false;
  }

  /** 'embedded' | 'standalone' */
  get kind() {
    return this.backend.kind;
  }

  /** 首次用户手势（#enterBtn click）调用；embedded 为 no-op（外壳自己 unlock） */
  unlock() {
    try {
      const ok = this.backend.unlock();
      // ctx 已建即视为"已解锁"（Chrome 里 resume 可能是异步的；running 状态看 snapshot.ctxState）
      this.unlocked = !!(ok || (this.backend && this.backend.unlocked));
      return !!ok;
    } catch (e) {
      this._fail(e);
      return false;
    }
  }

  /**
   * 每帧调用（app tick 里放在 subtitles.update 之后、render 之前）。
   * @param {number} dt 秒
   * @param {object} ctx {clock, player, world, orb, phone}
   */
  update(dt, ctx) {
    if (this._disposed) return;
    const d = clamp(num(dt, 0), 0, 0.25);
    const c = ctx || EMPTY_CTX;
    try {
      const clock = c.clock;
      let t = this._frame.t + d;
      let progress = t / SHOW_DURATION;
      let battery = 21;
      if (clock && Number.isFinite(num(clock.t, NaN))) {
        t = num(clock.t, t);
        progress = Number.isFinite(num(clock.progress, NaN)) ? num(clock.progress, 0) : t / SHOW_DURATION;
        battery = Number.isFinite(num(clock.battery, NaN)) ? num(clock.battery, 21) : 21;
      } else {
        progress = t / SHOW_DURATION;
      }
      t = clamp(t, 0, 1e6);
      progress = clamp(progress, 0, 1);
      battery = clamp(battery, 0, 100);

      // 每帧收敛量先写（即使后面早退/异常，快照仍一致）
      const f = this._frame;
      f.t = t;
      f.progress = progress;
      f.battery = battery;
      this.t = t;
      this.progress = progress;
      this.battery = battery;

      if (this.autoFootsteps) this._updateSteps(d, c);
      f.speed = this._speedSmooth;

      this.backend.update(d, f, c);
    } catch (e) {
      this._fail(e);
    }
  }

  /**
   * 触发一个音频 cue（未知 cue 只记录不抛，永不打断演出）。
   * @param {string} name cue 名（见 cues.js）
   * @param {object} [opts] {gain, intensity, material, speed, level, pan}
   * @returns {boolean} 是否真的发声/发消息
   */
  cue(name, opts) {
    if (this._disposed) return false;
    let r = null;
    try {
      r = resolveCue(name);
    } catch (e) {
      this._fail(e);
      return false;
    }
    if (!r) {
      this._noteUnknown(name);
      return false;
    }
    const key = r.key;
    const o = opts || EMPTY_OPTS;
    this.cueCount++;
    this.triggered[key] = (this.triggered[key] || 0) + 1;

    if (this.muted) {
      this._noteSkipped(key, 'muted');
      return false;
    }
    try {
      if (this.embedded) {
        const spec = r.spec.embed;
        if (!spec) {
          // 素材未交付 → 静默（契约 §9：不报错、不造假素材）
          this._noteSkipped(key, 'no-asset');
          return false;
        }
        const ok = this.backend.play(spec, { gain: num(o.gain, 1), pan: this._panFor(key, o) });
        if (!ok) this._noteSkipped(key, 'failed');
        return ok;
      }
      const ok = this.backend.play(r.spec.standalone, {
        gain: num(o.gain, 1),
        intensity: num(o.intensity, 1),
        material: o.material,
        speed: num(o.speed, this._speedSmooth),
        level: o.level !== undefined ? o.level : r.spec.level,
        pan: this._panFor(key, o),
      });
      if (!ok) this._noteSkipped(key, 'failed');
      return ok;
    } catch (e) {
      this._fail(e);
      this._noteSkipped(key, 'failed');
      return false;
    }
  }

  /** 低层逃生口：embedded 直接发消息（守卫在 backend）；standalone 返回 false */
  send(payload) {
    if (this.embedded) return this.backend.send(payload);
    return false;
  }

  setMuted(m) {
    this.muted = !!m;
    try {
      if (typeof this.backend.setMuted === 'function') this.backend.setMuted(this.muted);
    } catch (e) {
      this._fail(e);
    }
    return this.muted;
  }

  // ---------------------------------------------------------------- 自动脚步
  _updateSteps(dt, ctx) {
    const player = ctx.player;
    if (!player || !player.pos) return;
    const heel = player.camCurves && Number.isInteger(player.stepStrikes) ? player.stepStrikes : null;
    const struck = heel !== null && this._lastHeel !== null && heel > this._lastHeel;
    this._lastHeel = heel;
    const x = Number(player.pos.x);
    const z = Number(player.pos.z);
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    if (this._lastX === null) {
      this._lastX = x;
      this._lastZ = z;
      return;
    }
    const dx = x - this._lastX;
    const dz = z - this._lastZ;
    const dist = Math.sqrt(dx * dx + dz * dz);
    this._lastX = x;
    this._lastZ = z;
    if (!Number.isFinite(dist) || dist > 2.5) {
      // 传送/重生/卡顿大跳：重置相位，不补 footsteps
      this._stepAcc = 0;
      this._speedSmooth = 0;
      return;
    }
    const inst = dt > 1e-3 ? dist / dt : 0;
    this._speedSmooth += (clamp(inst, 0, 12) - this._speedSmooth) * Math.min(1, dt * 9);
    if (this._speedSmooth < 0.45) {
      this._stepAcc = Math.min(this._stepAcc, 0.3);
      return;
    }
    if (heel !== null) {
      if (!struck || dist < 0.001) return;
    } else {
      this._stepAcc += dist;
      const stride = 0.62 + Math.min(0.4, this._speedSmooth * 0.07);
      if (this._stepAcc < stride) return;
      this._stepAcc -= stride;
    }
    const mat = this._materialAt(ctx, x, z, player);
    this.footstepCount++;
    this.footstepMaterials[mat] = (this.footstepMaterials[mat] || 0) + 1;
    this.cue('footstep', { material: mat, speed: this._speedSmooth });
  }

  _materialAt(ctx, x, z, player) {
    const w = ctx.world;
    try {
      if (w && typeof w.isOnStairs === 'function' && w.isOnStairs(x, z, player && player.feet)) return 'stairs';
      if (w && typeof w.isInRoom === 'function' && w.isInRoom(x, z)) return 'carpet';
    } catch (e) {
      /* 判定挂掉退回走廊，不影响发声 */
    }
    return 'corridor';
  }

  // ---------------------------------------------------------------- 辅助
  _panFor(key, opts) {
    if (key === 'footstep') {
      this._stepIndex = (this._stepIndex + 1) % 2;
      const side = opts && Number.isFinite(+opts.pan) ? clamp(+opts.pan, -1, 1) : this._stepIndex ? 0.18 : -0.18;
      return side;
    }
    if (opts && Number.isFinite(+opts.pan)) return clamp(+opts.pan, -1, 1);
    if (key === 'impact') return clamp(num(opts && opts.pan, 0), -1, 1);
    return 0;
  }

  _noteUnknown(name) {
    const n = typeof name === 'string' ? name : String(name);
    if (this.unknown.length < 32 && !this.unknown.includes(n)) this.unknown.push(n);
    else if (this.unknown.length >= 32) this.unknown[31] = n;
  }

  _noteSkipped(key, reason) {
    let s = this.skipped[key];
    if (!s) s = this.skipped[key] = { 'no-asset': 0, muted: 0, failed: 0 };
    s[reason] = (s[reason] || 0) + 1;
  }

  _fail(e) {
    this.errorCount++;
    this.lastError = e && e.message ? String(e.message) : String(e);
    if (typeof console !== 'undefined' && console.warn) console.warn('[audio]', this.lastError);
  }

  dispose() {
    this._disposed = true;
    try {
      if (typeof this.backend.dispose === 'function') this.backend.dispose();
    } catch (e) {
      this._fail(e);
    }
  }

  /** 可序列化快照（测试/QA 断言面） */
  snapshot() {
    const base = this.backend.snapshot();
    const out = {
      backend: this.embedded ? 'embedded' : 'standalone',
      embedded: this.embedded,
      unlocked: this.unlocked,
      unlockCalled: this.unlocked,
      muted: this.muted,
      audioContextCount: base.audioContextCount || 0,
      messageCount: base.messageCount || 0,
      messages: this.embedded ? this.backend.messages.slice() : [],
      messageSeq: base.seq || 0,
      cueCount: this.cueCount,
      triggered: { ...this.triggered },
      unknown: this.unknown.slice(),
      skipped: { ...this.skipped },
      t: +this.t.toFixed(3),
      progress: +this.progress.toFixed(3),
      battery: +this.battery.toFixed(1),
      footstepCount: this.footstepCount,
      footstepMaterials: { ...this.footstepMaterials },
      speed: +this._speedSmooth.toFixed(2),
      peakCeilingDBFS: -3,
      errors: this.errorCount + (base.errors || 0),
      lastError: this.lastError || base.lastError || null,
    };
    if (this.embedded) return out;
    return {
      ...out,
      ctxState: base.ctxState,
      masterGain: base.masterGain,
      masterGainDB: base.masterGainDB,
      busGains: base.buses,
      compressor: base.compressor,
      limiter: base.limiter,
      reverb: base.reverb,
      activeVoices: base.activeVoices,
      voicesStarted: base.voicesStarted,
      nodesCreated: base.nodesCreated,
      notifyThrottled: base.notifyThrottled,
      throttled: base.throttled,
      backendFrames: base.frames,
    };
  }
}

const EMPTY_CTX = Object.freeze({ clock: null, player: null, world: null, orb: null, phone: null });
const EMPTY_OPTS = Object.freeze({});

export { AUDIO_CUES, REQUIRED_CUES, embedSpecFor };

export default AudioEngine;
