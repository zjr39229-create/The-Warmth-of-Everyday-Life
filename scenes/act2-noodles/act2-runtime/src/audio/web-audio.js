// WebAudio 后端。只实现引擎要的 5 个方法，其余都在 engine 里。
import { buildWindowCurve, windowMono } from './envelope.js';
import { crushCurve, fadeCurves, loopPlan } from './bed-quality.js';

// 交叉淡化的曲线数组只算一次（每段都会用）
const FADE = fadeCurves(33);

export class WebAudioBackend {
  /** @param {AudioContext} [ctx] 传进来就用它（OfflineAudioContext 离线渲染自检用）；不传就自己建一个 */
  constructor(ctx = null) {
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = ctx || (AC ? new AC() : null);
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

  /**
   * 背景层（bed）：循环播放 + 可选的"质感链"。
   *
   * 信号链（从上到下）：
   *
   *   段0 ─┐
   *        ├─ mix ─ [lowpass] ─ [量化] ─ [抖动] ─ g(音量) ─ duckBus
   *   段1 ─┘
   *
   * * **段**：`xfade > 0` 时不用 `src.loop = true`，而是每段各起一个 BufferSource，
   *   下一段比上一段早 `xfade` 秒开始，两头用等功率曲线交叉 —— 于是 1~2 分钟的素材
   *   可以无限接下去，接缝处不"咔"也不掉音量。代价：周期 = dur − xfade。
   *   `xfade = 0` 时退回老行为（一条 source、`loop = true`）。
   * * **质感链**：节点在这里一次建好，之后只改参数（`setLoopQuality`）。换档时不重连，
   *   所以不会因为"拆节点"产生咔哒声。
   * * 全部是播放侧：解码后的 PCM 原样流过，没有任何写回文件的动作。
   *
   * @param {AudioBuffer} buf
   * @param {number} gain
   * @param {{xfade?:number, quality?:object|null, offset?:number, dur?:number}} o
   *        offset / dur：只循环文件的 [offset, offset+dur) 这一段（dur=0 = 播到结尾）。
   *        为什么要窗口：素材尾巴上可能带着一段导出残留（换气、一声爆点、静音垫），
   *        整段硬循环会把那一段也一起循环进去。窗口是**播放参数**，文件不动。
   *        quality 见 audio/bed-quality.js
   */
  playLoop(buf, gain, { xfade = 0, quality = null, offset = 0, dur = 0 } = {}) {
    if (!this.ctx || !buf) return null;
    const mix = this.ctx.createGain();          // 各段先混到这里，再统一过质感链
    let node = mix;
    let lp = null, ws = null, flut = null, lfo = null, lfoGain = null;

    const off = Math.max(0, Math.min(Number(offset) || 0, Math.max(0, buf.duration - 0.05)));
    const win = dur > 0 ? Math.min(dur, buf.duration - off) : (buf.duration - off);

    if (quality && quality.lowpass) {
      // 级数可调：1 级 12 dB/oct，2 级 24 dB/oct（"隔一堵墙"）。
      // 素材本身可能已经很暗，一级不够狠，所以要能串两级。
      const n = Math.max(1, Math.min(4, Math.round(quality.lowpass.stages || 1)));
      lp = [];
      for (let i = 0; i < n; i++) {
        const bq = this.ctx.createBiquadFilter();
        bq.type = 'lowpass';
        bq.frequency.value = Math.min(quality.lowpass.freq, this.ctx.sampleRate * 0.45);
        bq.Q.value = quality.lowpass.q ?? 0.8;
        node.connect(bq); node = bq;
        lp.push(bq);
      }
    }
    if (quality && quality.crush) {
      ws = this.ctx.createWaveShaper();
      ws.oversample = 'none';                   // 不加抗混叠平滑，颗粒才是颗粒
      ws.curve = crushCurve(quality.crush.bits, quality.crush.mix);
      node.connect(ws); node = ws;
    }
    if (quality && quality.flutter) {
      flut = this.ctx.createGain();             // 基准 1，LFO 加在上面（±depth）
      flut.gain.value = 1;
      lfo = this.ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = quality.flutter.rate;
      lfoGain = this.ctx.createGain();
      lfoGain.gain.value = quality.flutter.depth;
      lfo.connect(lfoGain).connect(flut.gain);
      lfo.start();
      node.connect(flut); node = flut;
    }

    const g = this.ctx.createGain();
    g.gain.value = gain;
    node.connect(g).connect(this.duckBus || this.master);   // 环境层：受声音锁控制

    const plan = loopPlan(win, xfade);
    const h = {
      buf, g, mix, lp, ws, flut, lfo, lfoGain,
      off, win,
      xf: plan.xf, period: plan.period, segs: [], nextAt: 0,
      curveKey: quality && quality.crush ? `${quality.crush.bits}|${quality.crush.mix}` : '',
      quality,
    };

    if (h.xf <= 0) {
      // 老行为：一条 source 循环（窗口用 loopStart / loopEnd 表达）
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.loopStart = off;
      src.loopEnd = off + win;
      src.connect(mix);
      src.start(0, off);
      h.segs.push({ src, g: null, endAt: Infinity });
    } else {
      h.nextAt = this.ctx.currentTime + 0.05;
      this._pump(h);
    }
    return h;
  }

  /** 补排未来段：任何时刻只留两段（当前 + 下一段），所以后台标签页里漏几帧也接得上。 */
  _pump(h, want = 2) {
    const now = this.ctx.currentTime;
    while (h.segs.length < want) {
      const when = Math.max(h.nextAt, now + 0.03);
      this._seg(h, when);
      h.nextAt = when + h.period;
    }
  }

  _seg(h, when) {
    const dur = h.win;                       // 窗口长度（不是文件长度）
    const src = this.ctx.createBufferSource();
    src.buffer = h.buf;
    const seg = this.ctx.createGain();
    src.connect(seg).connect(h.mix);
    // 等功率交叉：进 sin、出 cos，中点 sin²+cos²=1
    seg.gain.setValueCurveAtTime(FADE.fin, when, h.xf);
    seg.gain.setValueCurveAtTime(FADE.fout, when + dur - h.xf, h.xf);
    src.start(when, h.off, dur);             // 只播窗口这一段
    src.stop(when + dur);
    const rec = { src, g: seg, endAt: when + dur };
    src.onended = () => {
      try { src.disconnect(); seg.disconnect(); } catch {}
      const i = h.segs.indexOf(rec);
      if (i >= 0) h.segs.splice(i, 1);
    };
    h.segs.push(rec);
  }

  /** 每帧：把没排上的下一段补上（交叉淡化循环的排期器） */
  tickLoop(h) {
    if (!h || !(h.xf > 0)) return;
    this._pump(h);
  }

  /** 换档：把质感链的节点参数推到新值（截止频率带斜坡，量化曲线直接换） */
  setLoopQuality(h, q) {
    if (!h || !q) return;
    const now = this.ctx.currentTime;
    // lp 是一串（stage 可能 2 级），逐级推同样的值
    if (h.lp && h.lp.length && q.lowpass) {
      const f = Math.max(20, Math.min(q.lowpass.freq, this.ctx.sampleRate * 0.45));
      const ramp = Math.max(0.01, Number.isFinite(q.fade) ? q.fade : 1.2);
      for (const bq of h.lp) {
        bq.frequency.cancelScheduledValues(now);
        bq.frequency.setValueAtTime(bq.frequency.value, now);
        bq.frequency.exponentialRampToValueAtTime(f, now + ramp);
        bq.Q.setTargetAtTime(q.lowpass.q ?? 0.8, now, 0.1);
      }
    }
    if (h.ws && q.crush) {
      const key = `${q.crush.bits}|${q.crush.mix}`;
      if (key !== h.curveKey) {
        h.curveKey = key;
        h.ws.curve = crushCurve(q.crush.bits, q.crush.mix);
      }
    }
    if (h.flut && q.flutter) {
      h.lfo.frequency.setTargetAtTime(q.flutter.rate, now, 0.2);
      h.lfoGain.gain.setTargetAtTime(q.flutter.depth, now, 0.2);
    }
  }

  setGain(handle, v) {
    // setTargetAtTime 比直接赋值平滑，避免 zipper noise
    handle.g.gain.setTargetAtTime(v, this.ctx.currentTime, 0.08);
  }

  stop(handle) {
    if (!handle) return;
    if (handle.segs) {                       // 背景层（可能有多段）
      for (const s of handle.segs) {
        try { s.src.stop(); } catch {}
        try { s.src.disconnect(); s.g && s.g.disconnect(); } catch {}
      }
      handle.segs.length = 0;
      try { handle.lfo && handle.lfo.stop(); } catch {}
      const nodes = [...(handle.lp || []), handle.ws, handle.flut, handle.lfoGain, handle.mix];
      for (const n of nodes) {
        try { n && n.disconnect(); } catch {}
      }
      try { handle.g.disconnect(); } catch {}
      return;
    }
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
   *        filter：**播放侧的频率整形**（BiquadFilter），用来"压一点高频"或"切掉低频轰鸣"。
   *              同一句话：文件不动，只是这条播放线路上串一个滤波器。
   *              例：{ type:'highshelf', freq:4000, gainDb:-6 } = 4 kHz 以上整体降 6 dB。
   *                  { type:'highpass', freq:60, q:0.7 }    = 60 Hz 以下切掉（聆听那条的"嗡嗡"）。
   *        有 fadeShape:'cos' / tame / filter 时走**一条曲线 + 一级滤波**，否则走原来的两条线性斜坡。
   * @returns {{src:AudioBufferSourceNode, g:GainNode, filter:BiquadFilterNode|null}|null}
   */
  playWindow(buf, { from = 0, dur = null, gain = 1, fadeIn = 0, fadeOut = 0.04, fadeShape = 'linear', tame = null, filter = null, exempt = false, onEnded = null } = {}) {
    if (!this.ctx || !buf) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    // filter：串在 source 和 gain 之间（只有播放侧，不碰文件）
    //   支持 highpass / lowpass / highshelf / lowshelf（highpass 没有 gainDb，只有 freq/Q）。
    let bq = null;
    if (filter && filter.type) {
      bq = this.ctx.createBiquadFilter();
      const TYPES = ['highpass', 'lowpass', 'highshelf', 'lowshelf', 'bandpass', 'peaking'];
      bq.type = TYPES.includes(filter.type) ? filter.type : 'highshelf';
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
  tickLoop() {}
  setLoopQuality() {}
  setGain() {}
  setDuck() {}
  getDuck() { return 1; }
  stop() {}
  playOnce() {}
  playWindow() { return null; }   // 静音时"窗口播放"也静默（时长由调用方按数据表兜底）
  setMaster() {}
  dispose() {}
}
