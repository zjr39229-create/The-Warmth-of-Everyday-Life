// 第一幕的故事时钟：电量是唯一的时间压力，同时驱动昼夜。
//
// 设计要点：
//   · 电量和时间绑定在同一条曲线上（battery 掉 = 天变黑），
//     否则玩家会觉得两个系统各演各的。
//   · 处理一条 QQ 消息扣 1.5%，并且直接推进时间。
//   · 只在"显示值真的变了"的时候通知订阅者，避免每帧触发 React 重渲染。

const START_BATTERY = 21;
const DRAIN_BASE = 0.05; // %/s，站着不动的基础掉电
const MULT_USING = 1.75; // 举着手机看界面时乘这个
const MULT_WALKING = 1.15; // 走动时再乘这个（和上面相乘）
const MSG_COST = 0.8; // %，确认一条任务消息
const LOW_WARN = 20; // 低电量提醒阈值（%）
const SUN_START = 0.3;
// 只从黄昏走到入夜，不到全黑：0.30 → 0.17（太阳高度角 9° → 约 -2°）
// 原来 0.24 会一直掉到 -13°，天全黑了压得人喘不过气
const SUN_SWING = 0.13;
const CLOCK_START_MIN = 18 * 60 + 30; // 18:30
const CLOCK_SPAN_MIN = 120; // 到 20:30

const pad = (n) => String(n).padStart(2, '0');

class Story {
  constructor() {
    this.battery = START_BATTERY;
    this.dead = false;
    this.unread = 0; // 未确认的任务消息数
    this.floor = 0; // 当前段的电量下限（0 = 无保险）
    this._final = null;
    this.onDead = null;
    this.onLowBattery = null;
    this._listeners = new Set();
    this._shown = { battery: -1, minute: -1 };
    this._warned = false;
  }

  get storyTime() {
    return Math.max(0, Math.min(1, 1 - this.battery / START_BATTERY));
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

  /** dt 秒；using = 正在看手机，walking = 在走动 */
  update(dt, { using = false, walking = false } = {}) {
    if (this.dead) return;

    // 最后一段：电量在指定时间内强制归零，和剧情严格同步
    if (this._final) {
      // 用真实时间，低帧率下也准时归零
      const left = Math.max(0, (this._final.until - performance.now()) / 1000);
      this.battery = Math.max(0, this._final.from * (left / this._final.total));
      if (this.battery <= 0) {
        this.battery = 0;
        this.dead = true;
        this._emit();
        if (this.onDead) this.onDead();
        return;
      }
      this._emit();
      return;
    }

    const mult = (using ? MULT_USING : 1) * (walking ? MULT_WALKING : 1);
    let rate = DRAIN_BASE * mult;
    // 保险：本段剧情没走完之前，电量到下限后就几乎不再掉（不是冻结，避免看起来像卡死）
    if (this.battery <= this.floor + 0.02 && this.floor > 0) rate *= 0.15;
    this.battery -= rate * dt;

    if (this.battery <= 0) {
      this.battery = 0;
      this.dead = true;
      this._emit();
      if (this.onDead) this.onDead();
      return;
    }
    if (this.battery < this.floor) this.battery = this.floor;
    if (!this._warned && this.battery <= LOW_WARN) {
      this._warned = true;
      if (this.onLowBattery) this.onLowBattery(Math.round(this.battery));
    }
    this._emit();
  }

  /** 最后一段：sec 秒内把电放干 */
  startFinalCountdown(sec) {
    this._final = { until: performance.now() + sec * 1000, total: sec, from: this.battery };
  }

  /** 未读任务数 → 视野与速度的 debuff */
  setUnread(n) {
    this.unread = Math.max(0, n | 0);
  }

  get visionRadius() {
    return Math.max(0.55, 1 - 0.05 * this.unread);
  }

  /**
   * 速度 debuff 已取消：未确认消息再多，也不该妨碍玩家赶去抢充电宝。
   * 保留 getter 是为了外部调用不报错，恒返回 1。
   */
  get speedScale() {
    return 1;
  }

  /** 处理一条消息：按类型扣电。task 0.8 / story 1.0 / noise 0.2 */
  spendMessage(type = 'task') {
    if (this.dead) return;
    const cost = type === 'story' ? 1.0 : type === 'noise' ? 0.2 : MSG_COST;
    this.battery = Math.max(0, this.battery - cost);
    if (this.battery < this.floor) this.battery = this.floor;
    if (this.battery <= 0) {
      this.dead = true;
      this._emit();
      if (this.onDead) this.onDead();
      return;
    }
    this._emit();
  }

  _emit() {
    const b = Math.round(this.battery);
    const m = Math.floor((CLOCK_START_MIN + CLOCK_SPAN_MIN * this.storyTime) % 60);
    if (b === this._shown.battery && m === this._shown.minute && !this.dead) return;
    this._shown = { battery: b, minute: m };
    const s = this.snapshot;
    for (const cb of this._listeners) cb(s);
  }
}

export const story = new Story();
