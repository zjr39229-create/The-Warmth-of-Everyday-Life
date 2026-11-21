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

  /**
   * 播放一个 AudioBuffer 的**窗口**：`start(0, from, dur)`。
   *
   * 为什么不用 `<audio>` + `currentTime`：那是**流**语义，要等服务器发 HTTP Range(206) 才允许跳。
   * `dev_serve.py`（SimpleHTTPRequestHandler）和 `python -m http.server` 都不发 206，
   * 实测 `seekable` 恒为 `[0,0]`，`currentTime = 1` 会被静默夹回 0 —— 于是"从第 1 秒播"变回"从 0 播"。
   * WebAudio 拿到的是**整段解码后的 PCM**，偏移与时长都是本地计算，跟服务器无关。
   *
   * 只作用于**播放**：不改文件、不重新编码。末尾 40 ms 的淡出也只是增益包络，
   * 用来避免"在波形非零处硬切"的咔哒声（本片段的切点本身在安静段，属于双保险）。
   *
   * @param {AudioBuffer} buf
   * @param {{from?:number, dur?:number|null, gain?:number, fadeIn?:number, fadeOut?:number, onEnded?:Function}} o
   *        fadeIn / fadeOut：进/出各淡多少秒（**给 0 = 不淡出**）。
   *        只作用于播放增益，不改文件 —— "切口听着像硬切"时全靠这两个数。
   * @returns {{src:AudioBufferSourceNode, g:GainNode}|null}
   */
  playWindow(buf, { from = 0, dur = null, gain = 1, fadeIn = 0, fadeOut = 0.04, onEnded = null } = {}) {
    if (!this.ctx || !buf) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    src.connect(g).connect(this.master);
    const offset = Math.max(0, Math.min(from, Math.max(0, buf.duration - 0.01)));
    const left = Math.max(0, buf.duration - offset);
    const end = dur == null ? left : Math.max(0, Math.min(dur, left));
    // 进出各一条线性斜坡；两者加起来不许超过窗口长度
    const t0 = this.ctx.currentTime;
    const fin = Math.min(Math.max(0, fadeIn), end * 0.5);
    const fout = Math.min(Math.max(0, fadeOut), Math.max(0, end - fin));
    if (fin > 0) {
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(gain, t0 + fin);
    } else {
      g.gain.setValueAtTime(gain, t0);
    }
    if (fout > 0) {
      g.gain.setValueAtTime(gain, t0 + Math.max(fin, end - fout));
      g.gain.linearRampToValueAtTime(0.0001, t0 + end);
    }
    // onended 只触发一次（自然播完 / stop() 都算），调用方要自己做重入保护
    src.onended = () => {
      try { src.disconnect(); g.disconnect(); } catch {}
      if (onEnded) { try { onEnded(); } catch (e) { /* 回调异常不影响音频线程 */ } }
    };
    try { src.start(0, offset, end); } catch (e) { return null; }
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
  playWindow() { return null; }   // 静音时"窗口播放"也静默（时长由调用方按数据表兜底）
  setMaster() {}
  dispose() {}
}
