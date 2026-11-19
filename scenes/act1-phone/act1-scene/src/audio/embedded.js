// 第一幕 · 嵌入后端（外壳 iframe 内）—— 只发消息，绝不建 AudioContext
//
// 硬约束（违反=全片双份环境声 / 只读门禁红）：
//   1. 嵌入外壳时** 0 个自建 AudioContext**：外壳持唯一总线并已自动起 act1 三层真实床
//      （recon 05 §4.6、ACT1-REWRITE-CONTRACTS §11.8）；
//   2. 只发 {v:1,type:'audio',act:'act1',seq,payload:{bus,id,action,gain,fade}}；
//   3. 只用已交付素材 act1_footsteps / act1_bump / act1_phone_unlock；其余素材缺失 → 静默；
//   4. **禁止**发 act1_tension 的 gain 覆盖（会关掉外壳 150s 自动爬升，audio.js:488/529-541）。
//
// 调试面：所有发出去的消息按序记录在 window.__act1AudioMessages（e2e 直接断言），
//         由本模块创建并复用同一数组引用；环形封顶 400 条（dropped 计数不丢）。
//
// 注意：本文件不 import 任何 WebAudio 类型，也不读 window.AudioContext —— 有单测用
//       "访问即抛"的 getter 守卫这一点。

import { AUDIO_PROTOCOL, EMBED_PROTECTED_IDS } from './cues.js';

export const MAX_MESSAGES = 400;
const VALID_ACTIONS = new Set(['play', 'stop', 'stopBus', 'fade', 'gain', 'pan', 'mute']);

/** 安全取 window（node 测试可注入假 window） */
function defaultWindow() {
  return typeof window !== 'undefined' ? window : null;
}

export class EmbeddedBackend {
  /**
   * @param {object} [opts]
   * @param {object|null} [opts.win]  window 替身（测试注入）
   * @param {string} [opts.act='act1']
   * @param {Function|null} [opts.post] 自定义投递（默认 win.parent.postMessage）
   */
  constructor({ win = defaultWindow(), act = AUDIO_PROTOCOL.act, post = null } = {}) {
    this.kind = 'embedded';
    this.win = win || null;
    this.act = act || AUDIO_PROTOCOL.act;
    this._post = typeof post === 'function' ? post : null;

    this.seq = 0;
    this.messageCount = 0;
    this.droppedMessages = 0;
    this.errorCount = 0;
    this.lastError = null;
    this.unlocked = false;
    this.muted = false;
    this.audioContextCount = 0; // 恒为 0：本后端从不创建

    // 记录数组：优先挂到 window.__act1AudioMessages（e2e 断言面）
    const existing = this.win && Array.isArray(this.win.__act1AudioMessages) ? this.win.__act1AudioMessages : null;
    this.messages = existing || [];
    if (this.win && !existing) {
      try {
        this.win.__act1AudioMessages = this.messages;
      } catch (e) {
        /* 只读 window 的极端环境：退化为内部数组，不崩 */
      }
    }

    // 最近一条消息（快照用）
    this.lastMessage = null;
  }

  /** 外壳里 AudioContext 由外壳解锁；场景侧 no-op，仅记录状态 */
  unlock() {
    this.unlocked = true;
    return true;
  }

  /** 嵌入模式没有本地节点需要推进（脚步/状态消息由引擎按帧判定后走 cue） */
  update() {}

  setMuted(m) {
    this.muted = !!m;
  }

  /**
   * 发一条外壳音频消息。
   * @returns {boolean} 是否真的发出（被守卫/静默/非法 → false）
   */
  send(payload) {
    if (!payload || typeof payload !== 'object') return false;
    if (this.muted) return false;
    const action = payload.action || 'play';
    if (!VALID_ACTIONS.has(action)) {
      this._fail(`未知 action: ${action}`);
      return false;
    }
    const id = payload.id == null ? '' : String(payload.id);
    // 红线：不覆盖外壳自管层的增益
    if (action === 'gain' && EMBED_PROTECTED_IDS.includes(id)) {
      this._fail(`拒绝覆盖外壳自管层增益: ${id}`);
      return false;
    }
    // 数值清洗：NaN/Infinity 一律回落到安全值（不把坏数发给外壳）
    const bus = ['bgm', 'ambient', 'ui', 'sfx'].includes(payload.bus) ? payload.bus : 'sfx';
    const msg = {
      v: AUDIO_PROTOCOL.v,
      type: AUDIO_PROTOCOL.type,
      act: this.act,
      seq: ++this.seq,
      payload: {
        bus,
        id,
        action,
        gain: clamp01(payload.gain, 1),
        fade: clampNum(payload.fade, 120, 0, 5000),
      },
    };
    if (payload.pan !== undefined) msg.payload.pan = clampNum(payload.pan, 0, -1, 1);
    if (payload.loop !== undefined) msg.payload.loop = !!payload.loop;

    if (this.messages.length >= MAX_MESSAGES) {
      this.messages.shift();
      this.droppedMessages++;
    }
    this.messages.push(msg);
    this.lastMessage = msg;
    this.messageCount++;

    try {
      if (this._post) this._post(msg);
      else if (this.win && this.win.parent && this.win.parent !== this.win) {
        this.win.parent.postMessage(msg, '*');
      }
    } catch (e) {
      this._fail(`postMessage 失败: ${e && e.message ? e.message : e}`);
    }
    return true;
  }

  /** 播放一个 cue 的嵌入映射（spec 来自 cues.js；null = 该 cue 在嵌入模式静默） */
  play(spec, opts = {}) {
    if (!spec) return false;
    const gain = clamp01((spec.gain == null ? 1 : spec.gain) * clamp01(opts.gain, 1), 1);
    const fade = clampNum(spec.fade, 60, 0, 5000);
    return this.send({ bus: spec.bus || 'sfx', id: spec.id, action: 'play', gain, fade, pan: opts.pan });
  }

  _fail(msg) {
    this.errorCount++;
    this.lastError = String(msg);
    if (typeof console !== 'undefined' && console.warn) console.warn('[audio:embedded]', msg);
  }

  snapshot() {
    return {
      backend: 'embedded',
      unlocked: this.unlocked,
      muted: this.muted,
      audioContextCount: 0,
      messageCount: this.messageCount,
      droppedMessages: this.droppedMessages,
      seq: this.seq,
      lastMessage: this.lastMessage,
      errors: this.errorCount,
      lastError: this.lastError,
    };
  }
}

function clamp01(v, dflt = 0) {
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

function clampNum(v, dflt, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  return n < lo ? lo : n > hi ? hi : n;
}
