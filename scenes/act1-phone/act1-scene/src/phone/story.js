// 第一幕的故事时钟 —— 严格时间曲线（用户 2026-11-12 指令，最高优先级）
//
// 设计要求：
//   · 第一幕开始（点「进入」）→ 120 秒 → 电量 21% 线性降到 1% → 之后恒定 1%
//   · 画面效果（昼夜/太阳/曝光/位深/黑白化/时钟）全部由 storyTime 驱动；
//     电量恰好也是 storyTime 的函数，所以"120 秒后画面不再变化"自动成立
//   · **不再有任何扣电入口**：确认消息、剧情推进都不改电量（spendMessage 保留为
//     no-op 以兼容旧调用点）
//   · 电量到 1% **不再自动摔倒**：摔倒只由 act1-world 在"玩家按光球引导走进楼梯间"
//     时调用 narrative.triggerTrip() 触发（story 只负责时间与画面）
//   · 任何自动掉电/倒计时（旧 <3% 倒计时、<10% 快走）全部移除
//
// 调试/测试：
//   story.setTime(60)     跳到第 60 秒（会立即 emit）
//   story.battery = 5     等价于跳到 5% 对应的时间点（保持"电量=时间"的一致性）

const START_BATTERY = 21;
const END_BATTERY = 1;
const DURATION = 120; // 秒：从第一幕开始到 1% 的总时长
const LOW_WARN = 20; // 低电量提醒阈值（%）——只用于触发一次提示，不影响曲线
const SUN_START = 0.3;
const SUN_SWING = 0.13; // 只从黄昏走到入夜：0.30 → 0.17
const CLOCK_START_MIN = 18 * 60 + 30; // 18:30
const CLOCK_SPAN_MIN = 120; // 到 20:30

const pad = (n) => String(n).padStart(2, '0');
const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const clamp01 = (v) => Math.max(0, Math.min(1, v));

class Story {
  constructor() {
    this.duration = DURATION;
    this.t = 0; // 秒，0..duration
    this.started = false;
    this._t0 = 0; // 起始 performance.now()
    this.dead = false; // 兼容旧字段：时间曲线下永远 false
    this.unread = 0; // 未确认的任务消息数（仍然影响视野 debuff）
    this.floor = 0; // 兼容旧字段（main.js 会赋段下限）；时间曲线下不使用
    this.onDead = null; // 兼容；时间曲线下不会调用
    this.onLowBattery = null;
    this._listeners = new Set();
    this._shown = { battery: -1, minute: -1 };
    this._warned = false;
  }

  /** 0..1：第一幕进度（= 电量下降比例；画面效果全用它） */
  get storyTime() {
    return clamp01(this.t / this.duration);
  }

  /** 第一幕已进行的秒数（0..120，之后钉住；过场时间点用它） */
  get elapsed() {
    return this.t;
  }

  /** 电量（%）：21 → 1 线性 */
  get battery() {
    return START_BATTERY + (END_BATTERY - START_BATTERY) * this.storyTime;
  }

  /** 赋值 = 跳到对应时间点（测试/调试用，保持"电量=时间"的一致性） */
  set battery(v) {
    const p = (START_BATTERY - v) / (START_BATTERY - END_BATTERY);
    this.setTime(clamp01(p) * this.duration);
  }

  get sunT() {
    return SUN_START - SUN_SWING * this.storyTime;
  }

  get clock() {
    const m = Math.round(CLOCK_START_MIN + CLOCK_SPAN_MIN * this.storyTime);
    return `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
  }

  get snapshot() {
    return { battery: Math.round(this.battery), clock: this.clock, dead: this.dead };
  }

  subscribe(cb) {
    this._listeners.add(cb);
    cb(this.snapshot);
    return () => this._listeners.delete(cb);
  }

  /** 开始计时（点「进入」后由 update 自动调用一次；也可显式调用） */
  start() {
    if (this.started) return;
    this.started = true;
    this._t0 = nowMs();
    this._emit();
  }

  /** 跳到第 sec 秒（0..duration） */
  setTime(sec) {
    this.started = true;
    this.t = Math.max(0, Math.min(this.duration, sec));
    this._t0 = nowMs() - this.t * 1000;
    this._emit();
  }

  /** 每帧：只推进时间；没有任何"事件触发" */
  update(dt) {
    if (!this.started) {
      // 开场 overlay 消失（点过「进入」）→ 第一幕开始计时。
      // 测试/调试直接 hideUI 时 display:none 也算开始。
      const el = typeof document !== 'undefined' ? document.getElementById('start') : null;
      if (!el || el.classList.contains('gone') || el.style.display === 'none') this.start();
      else return;
    }
    this.t = Math.min(this.duration, (nowMs() - this._t0) / 1000);

    if (!this._warned && this.battery <= LOW_WARN) {
      this._warned = true;
      if (this.onLowBattery) this.onLowBattery(Math.round(this.battery));
    }
    this._emit();
  }

  /** 兼容旧接口：不再有倒计时（摔倒改由 act1-world 触发） */
  startFinalCountdown() { /* no-op：用户要求取消自动掉电/自动摔倒 */ }

  /** 未读任务数 → 视野 debuff（保留；不再影响电量） */
  setUnread(n) {
    this.unread = Math.max(0, n | 0);
  }

  get visionRadius() {
    return Math.max(0.55, 1 - 0.05 * this.unread);
  }

  /** 速度 debuff 已取消，恒 1 */
  get speedScale() {
    return 1;
  }

  /** 兼容旧接口：严格时间曲线下确认消息不再扣电（保留调用点，避免大面积改 UI） */
  spendMessage() { /* no-op：电量只由时间决定 */ }

  _emit() {
    const b = Math.round(this.battery);
    const m = Math.floor((CLOCK_START_MIN + CLOCK_SPAN_MIN * this.storyTime) % 60);
    if (b === this._shown.battery && m === this._shown.minute) return;
    this._shown = { battery: b, minute: m };
    const s = this.snapshot;
    for (const cb of this._listeners) cb(s);
  }
}

export const story = new Story();
