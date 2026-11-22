// 第一幕 · 演出时钟（唯一真相源）
//
// 设计（docs/第一幕-引导与流程.md）：
//   · 时间是**唯一**剧情控制器：t=0 开始，75s 内电量 21% → 1%，之后恒 1%；
//   · 三段过场（6/28/53s）纯按时间触发，不依赖玩家位置；
//   · 画面变化（昼夜/位深/黑白/视野）全部是 t 的纯函数。
//
// 因此时钟必须满足：
//   1. 可 seek(t)：任意 t 的画面/剧情状态可**确定性重建**（测试与调试的基础）；
//   2. 只由真实时间（performance.now）推进，不受帧率影响，也不受累加 dt 影响；
//   3. 到 120s 钉住，不再产生任何"剧情事件"。
//
// 纯函数（可直接 node 测试）：
//   batteryAt(t) / sunTAt(t) / clockTextAt(t) / phaseAt(t)
// 有状态类：
//   ShowClock（推进 + seek + 暂停）

export const SHOW = Object.freeze({
  duration: 75,           // 秒：0 → 75s（R13 用户拍板：总时长 75s）
  batteryStart: 21,       // %
  batteryEnd: 1,          // %（之后恒定）
  cutscenes: [6, 28, 53], // 三段过场的时间点（秒；R13：10/45/85 → 6/28/53）
  sunStart: 0.30,         // 黄昏
  sunEnd: 0.17,           // 刚过日落（不全黑）
  clockStartMin: 18 * 60 + 30, // 18:30
  clockSpanMin: 75,       // → 19:45（与 75s 总时长同比例）
  lowBatteryWarn: 20,     // 低电量提醒（只提示一次）
  noPedestrianBattery: 10,// 电量 <10%（t>66s）后不再生成行人
});

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** t → 0..1 幕内进度（t 超过 75 后钉住 1） */
export function progressAt(t) {
  return clamp01((Number(t) || 0) / SHOW.duration);
}

/** t → 电量（%，21 → 1 线性；120s 后恒 1） */
export function batteryAt(t) {
  return SHOW.batteryStart + (SHOW.batteryEnd - SHOW.batteryStart) * progressAt(t);
}

/** t → 太阳参数（0.30 → 0.17） */
export function sunTAt(t) {
  return SHOW.sunStart - (SHOW.sunStart - SHOW.sunEnd) * progressAt(t);
}

/** t → 手机时钟文本（18:30 → 20:30） */
export function clockTextAt(t) {
  const p = progressAt(t);
  const m = Math.round(SHOW.clockStartMin + SHOW.clockSpanMin * p);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
}

/** t → 已经过的过场段数（0..3；第 i 段在 cutscenes[i] 到点后播放） */
export function cutsceneIndexAt(t) {
  let n = 0;
  for (let i = 0; i < SHOW.cutscenes.length; i++) if (t >= SHOW.cutscenes[i]) n = i + 1;
  return n;
}

/** t → 是否已进入"电量耗尽"（t >= 75；此后时间不再控制任何剧情，只有楼梯摔倒） */
export function isDrained(t) {
  return t >= SHOW.duration;
}

/**
 * ShowClock：一次性单向推进的演出时钟。
 * - update(now)：按真实时间推进；到 duration 后钉住
 * - seek(t)：跳到 t（同时重设基准，后续按真实时间继续）
 * - pause()/resume()：调试/预载用
 */
export class ShowClock {
  constructor(opts = {}) {
    this.duration = opts.duration ?? SHOW.duration;
    this.t = 0;
    this.started = false;
    this.paused = false;
    this._t0 = 0;          // 真实时间基准（ms）
    this._pausedAt = 0;
    this.timeScale = 1;
    this._listeners = new Set();
  }

  /** 开始/恢复计时（首次调用记录基准） */
  start(now = nowMs()) {
    if (this.started && !this.paused) return this;
    this.started = true;
    this.paused = false;
    this._t0 = now - this.t * 1000;
    return this;
  }

  pause(now = nowMs()) {
    if (!this.started || this.paused) return this;
    this.paused = true;
    this._pausedAt = now;
    return this;
  }

  resume(now = nowMs()) {
    if (!this.paused) return this;
    this.paused = false;
    this._t0 = now - this.t * 1000;
    return this;
  }

  /** 跳到 t（0..duration），后续从该点按真实时间继续 */
  seek(t, now = nowMs()) {
    const tt = Math.max(0, Math.min(this.duration, Number(t) || 0));
    this.t = tt;
    this.started = true;
    this.paused = false;
    this._t0 = now - tt * 1000;
    this._emit();
    return tt;
  }

  update(now = nowMs(), dt = 0) {
    if (!this.started) {
      this.t = 0;
      return this.t;
    }
    // 防御：坏时间戳不推进时钟（上一帧 t 保持不变）
    const n = Number.isFinite(now) ? now : this._t0 + this.t * 1000;
    const scale = Number.isFinite(this.timeScale) ? this.timeScale : 1;
    if (!this.paused) {
      const real = (n - this._t0) / 1000 * scale;
      this.t = Math.max(0, Math.min(this.duration, real));
      if (!Number.isFinite(this.t)) this.t = 0;
    }
    return this.t;
  }

  get progress() { return progressAt(this.t); }
  get battery() { return batteryAt(this.t); }
  get sunT() { return sunTAt(this.t); }
  get clockText() { return clockTextAt(this.t); }
  get drained() { return isDrained(this.t); }
  get finished() { return this.t >= this.duration; }

  subscribe(cb) { this._listeners.add(cb); return () => this._listeners.delete(cb); }
  _emit() { for (const cb of this._listeners) { try { cb(this.t); } catch (e) { /* 单订阅失败不影响时钟 */ } } }
}

function nowMs() {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
}
