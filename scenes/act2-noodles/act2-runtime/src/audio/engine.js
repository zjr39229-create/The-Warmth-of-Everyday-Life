// 音频引擎：与后端无关。后端只需要实现 5 个方法（见 web-audio.js / null-backend.js）。
// 这样以后换实现（WebAudio / <audio> / 视频轨）不用改业务代码。
import { bedTargetGain, approach, normalizeManifest } from './logic.js';

export class AudioEngine {
  constructor(backend, { log = console.log } = {}) {
    this.backend = backend;
    this.log = log;
    this.manifest = { master: 0.8, beds: [], cues: {} };
    this.beds = new Map();      // id → { bed, gain, handle, buf, muted }
    this.cues = {};             // name → [{ buf, gain }]
    this.master = 0.8;
    this.clarity = 0;
    this.unlocked = false;
    this.missing = [];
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
    this.master = this.manifest.master;
    this.backend.setMaster?.(this.master);

    for (const bed of this.manifest.beds) {
      const buf = bed.pending ? null : await this._loadBuffer(bed.src);
      this.beds.set(bed.id, { bed, gain: 0, handle: null, buf });
    }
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
        st.handle = this.backend.playLoop(st.buf, st.gain);
      }
    }
  }

  /** 世界打开度变化 → 每层目标增益变化 */
  setClarity(c) {
    this.clarity = Math.max(0, Math.min(1, c));
    if (this.unlocked) this._syncBeds(true);
  }

  _syncBeds(startMissing) {
    for (const [id, st] of this.beds) {
      if (!st.buf) continue;
      const target = bedTargetGain(st.bed, this.clarity);
      if (!st.handle && target > 0 && (this.unlocked || startMissing)) {
        st.handle = this.backend.playLoop(st.buf, st.gain);
        st.gain = 0;
      }
      if (st.handle && target <= 0 && st.gain <= 0.001) {
        this.backend.stop(st.handle); st.handle = null;
      }
    }
  }

  /** 每帧调用：把增益平滑到目标 */
  tick(dt) {
    if (!this.unlocked) return;
    for (const [id, st] of this.beds) {
      const target = bedTargetGain(st.bed, this.clarity);
      st.gain = approach(st.gain, target, dt, st.bed.fade);
      if (st.handle) this.backend.setGain(st.handle, st.gain);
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

  setMaster(v) {
    this.master = v;
    this.backend.setMaster?.(v);
  }

  dispose() { this.backend.dispose?.(); this.beds.clear(); }
}
