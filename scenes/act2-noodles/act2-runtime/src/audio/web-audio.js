// WebAudio 后端。只实现引擎要的 5 个方法，其余都在 engine 里。
import { buildWindowCurve, windowMono } from './envelope.js';

export class WebAudioBackend {
  constructor() {
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = AC ? new AC() : null;
    this.master = null;
    this.duckBus = null;
    if (this.ctx) {
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.8;
      this.master.connect(this.ctx.destination);
      // 环境总线（"声音锁"的执行点）：bed / 事件音 / 车辆音效都接到这条上，
      // 聆听时整体压低；聆听对白的窗口用 playWindow({exempt:true}) 直连 master 绕开它。
      // 放在**节点**上做，bed 的每帧增益算式一行都不用改 —— 少一处重复相乘。
      this.duckBus = this.ctx.createGain();
      this.duckBus.gain.value = 1;
      this.duckBus.connect(this.master);
    }
  }

  /** 环境总线增益：v=1 原样，v=0.3 = 压到 30%（≈ −10.5 dB），sec 秒线性过去 */
  setDuck(v, sec = 0.3) {
    if (!this.ctx || !this.duckBus) return;
    const g = this.duckBus.gain;
    const now = this.ctx.currentTime;
    const to = Math.max(0.0001, Math.min(1, Number.isFinite(v) ? v : 1));
    const t = Math.max(0.01, Number.isFinite(sec) ? sec : 0.3);
    try {
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(to, now + t);
    } catch (e) { g.value = to; }
  }

  getDuck() { return this.duckBus ? this.duckBus.gain.value : 1; }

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
    src.connect(g).connect(this.duckBus || this.master);   // 环境层：受声音锁控制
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
    src.connect(g).connect(this.duckBus || this.master);   // 事件音：受声音锁控制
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
   * @param {{from?:number, dur?:number|null, gain?:number, fadeIn?:number, fadeOut?:number,
   *          fadeShape?:'linear'|'cos', tame?:{thresholdDb:number, ratio:number}, onEnded?:Function}} o
   *        fadeIn / fadeOut：进/出各淡多少秒（**给 0 = 不淡出**）。
   *        fadeShape：'linear'（旧行为）或 'cos'（余弦，起收没有折角，听感更柔）。
   *        tame：**只看播放的软压缩**（阈值以上按 ratio 压，安静段落不动）——
   *              用来把"太炸"的素材按平，音频字节一个都不改。
   *        filter：**播放侧的频率整形**（BiquadFilter），用来"压一点高频"。
   *              同一句话：文件不动，只是这条播放线路上串一个滤波器。
   *              例：{ type:'highshelf', freq:4000, gainDb:-6 } = 4 kHz 以上整体降 6 dB。
   *        有 fadeShape:'cos' / tame / filter 时走**一条曲线 + 一级滤波**，否则走原来的两条线性斜坡。
   * @returns {{src:AudioBufferSourceNode, g:GainNode, filter:BiquadFilterNode|null}|null}
   */
  playWindow(buf, { from = 0, dur = null, gain = 1, fadeIn = 0, fadeOut = 0.04, fadeShape = 'linear', tame = null, filter = null, exempt = false, onEnded = null } = {}) {
    if (!this.ctx || !buf) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    // filter：串在 source 和 gain 之间（只有播放侧，不碰文件）
    let bq = null;
    if (filter && filter.type) {
      bq = this.ctx.createBiquadFilter();
      bq.type = filter.type === 'lowpass' || filter.type === 'lowshelf' ? filter.type : 'highshelf';
      if (Number.isFinite(filter.freq)) bq.frequency.value = filter.freq;
      if (Number.isFinite(filter.q)) bq.Q.value = filter.q;
      bq.gain.value = Number.isFinite(filter.gainDb) ? filter.gainDb : 0;
      src.connect(bq);
      bq.connect(g);
    } else {
      src.connect(g);
    }
    // exempt = 这是"主体音"（聆听对白），不参与声音锁；其余（车辆等环境音）接到 duck 总线
    g.connect(exempt ? this.master : (this.duckBus || this.master));
    const offset = Math.max(0, Math.min(from, Math.max(0, buf.duration - 0.01)));
    const left = Math.max(0, buf.duration - offset);
    const end = dur == null ? left : Math.max(0, Math.min(dur, left));
    // 进出各一条斜坡；两者加起来不许超过窗口长度
    const t0 = this.ctx.currentTime;
    const fin = Math.min(Math.max(0, fadeIn), end * 0.5);
    const fout = Math.min(Math.max(0, fadeOut), Math.max(0, end - fin));
    const useCurve = fadeShape === 'cos' || tame != null || !!bq;
    if (useCurve && end > 0) {
      // 曲线里已经乘过 gain / 淡入淡出 / 峰值压制，所以这里不再设 g.gain.value
      const mono = windowMono(buf, offset, end);
      const curve = buildWindowCurve({
        mono, sr: buf.sampleRate, dur: end, gain, fadeIn: fin, fadeOut: fout, fadeShape, tame,
      });
      try { g.gain.setValueCurveAtTime(curve, t0, end); } catch (e) { g.gain.setValueAtTime(gain, t0); }
    } else if (fin > 0) {
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(gain, t0 + fin);
    } else {
      g.gain.setValueAtTime(gain, t0);
    }
    if (!useCurve && fout > 0) {
      g.gain.setValueAtTime(gain, t0 + Math.max(fin, end - fout));
      g.gain.linearRampToValueAtTime(0.0001, t0 + end);
    }
    // onended 只触发一次（自然播完 / stop() 都算），调用方要自己做重入保护
    src.onended = () => {
      try { src.disconnect(); g.disconnect(); } catch {}
      try { if (bq) bq.disconnect(); } catch {}
      if (onEnded) { try { onEnded(); } catch (e) { /* 回调异常不影响音频线程 */ } }
    };
    try { src.start(0, offset, end); } catch (e) { return null; }
    return { src, g, filter: bq };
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
  setDuck() {}
  getDuck() { return 1; }
  stop() {}
  playOnce() {}
  playWindow() { return null; }   // 静音时"窗口播放"也静默（时长由调用方按数据表兜底）
  setMaster() {}
  dispose() {}
}
