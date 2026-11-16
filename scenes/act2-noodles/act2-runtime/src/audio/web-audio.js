// WebAudio 后端。只实现引擎要的 5 个方法，其余都在 engine 里。
export class WebAudioBackend {
  constructor() {
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = AC ? new AC() : null;
    this.master = null;
    if (this.ctx) {
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.8;
      this.master.connect(this.ctx.destination);
    }
  }

  get available() { return !!this.ctx; }

  async unlock() { if (this.ctx && this.ctx.state !== 'running') await this.ctx.resume(); }

  async loadBuffer(src) {
    if (!this.ctx) throw new Error('no AudioContext');
    const r = await fetch(src);
    if (!r.ok) throw new Error(String(r.status));
    const ab = await r.arrayBuffer();
    return await this.ctx.decodeAudioData(ab);
  }

  playLoop(buf, gain) {
    const src = this.ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const g = this.ctx.createGain(); g.gain.value = gain;
    src.connect(g).connect(this.master);
    src.start();
    return { src, g };
  }

  setGain(handle, v) {
    // setTargetAtTime 比直接赋值平滑，避免 zipper noise
    handle.g.gain.setTargetAtTime(v, this.ctx.currentTime, 0.08);
  }

  stop(handle) {
    try { handle.src.stop(); } catch {}
    try { handle.src.disconnect(); handle.g.disconnect(); } catch {}
  }

  playOnce(buf, gain) {
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain(); g.gain.value = gain;
    src.connect(g).connect(this.master);
    src.start();
    src.onended = () => { try { src.disconnect(); g.disconnect(); } catch {} };
    return { src, g };
  }

  setMaster(v) { if (this.master) this.master.gain.value = v; }

  dispose() { try { this.ctx?.close(); } catch {} }
}

// 没有音频 / 不支持时的空实现：所有调用都安全返回
export class NullBackend {
  get available() { return false; }
  async unlock() {}
  async loadBuffer() { throw new Error('audio disabled'); }
  playLoop() { return null; }
  setGain() {}
  stop() {}
  playOnce() {}
  setMaster() {}
  dispose() {}
}
