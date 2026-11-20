// 行为轮播：一圈「哪一段、演到第几秒、还剩几秒」的状态机。
//
// 抽出来的原因：stand（擦柜台→发呆→看客人）和 cook（煮面→放下勺子→等面→环视）是
// **同一种节奏**，只是段名和姿势不同。两份各写一遍的话，换段插值这种行为迟早一边改了
// 另一边没改 —— 画面上就是"这个人换段会跳一下、那个人不会"。
//
// 只负责**时间**，不碰姿势：段名交给 motion，姿势和插值由 motion 自己做。
// 用法：
//   const run = new SequenceRun('idle');
//   run.setSequence([['wipe', 9], ['idle', 5]]);
//   const seg = run.step(inst.time, dt, 0.55);   // { variant, t, sec, index, changed, blend }
export class SequenceRun {
  constructor(defaultVariant = 'idle') {
    this.defaultVariant = defaultVariant;
    this.seq = null;
    this.total = 0;
    this.index = -1;
    this.blend = 1;
    this.cur = { variant: defaultVariant, t: 0, sec: 0, index: -1 };
  }

  /** 重建轮播表（调参台拖时长时实时调用，不用重启）。
   *  时长 <= 0 或名字为空的段直接丢掉 —— 面板上"0 = 跳过该段"就是靠这句。 */
  setSequence(list) {
    const clean = (Array.isArray(list) ? list : [])
      .filter((s) => Array.isArray(s) && s[0] && Number(s[1]) > 0)
      .map(([variant, sec]) => ({ variant, sec: +sec }));
    let acc = 0;
    this.seq = clean.length
      ? clean.map((o) => {
        const e = { variant: o.variant, sec: o.sec, start: acc, end: acc + o.sec };
        acc += o.sec;
        return e;
      })
      : null;
    this.total = acc;
    this.index = -1;
    this.blend = 1;
    this.cur = { variant: this.seq ? this.seq[0].variant : this.defaultVariant, t: 0, sec: 0, index: -1 };
    return this;
  }

  /** 回到"还没开始演"的状态（enter 时调；下一帧从第 0 段起、不做换段插值）。 */
  reset() {
    this.index = -1;
    this.blend = 1;
    this.cur = { variant: this.seq ? this.seq[0].variant : this.defaultVariant, t: 0, sec: 0, index: -1 };
    return this;
  }

  /** 推进一帧。t 用 inst.time（不要自己累加，会变 2 倍速）；dt 只用来推进换段插值。 */
  step(t, dt, blendSec = 0.55) {
    if (!this.seq) return null;
    const tc = t - Math.floor(t / this.total) * this.total;
    let i = 0;
    while (i < this.seq.length - 1 && tc >= this.seq[i].end) i++;
    const s = this.seq[i];
    this.cur.variant = s.variant;
    this.cur.t = tc - s.start;
    this.cur.sec = s.sec;
    this.cur.index = i;
    this.cur.changed = false;
    if (i !== this.index) {
      // 换段：blend 归零，交给 motion 用它做"从上一帧的姿势淡过去"
      if (this.index >= 0) { this.blend = 0; this.cur.changed = true; }
      else this.blend = 1;
      this.index = i;
    }
    if (dt > 0 && this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / Math.max(1e-3, blendSec));
    }
    this.cur.blend = this.blend;
    return this.cur;
  }

  /** 给调试 HUD / 调参台状态行用。 */
  state() {
    const c = this.cur;
    return {
      variant: c.variant,
      segIndex: c.index,
      segT: c.t,
      segDur: c.sec,
      blend: this.blend,
    };
  }
}

/** 平滑（smoothstep）：换段插值用它，两端都是 0 导数，看着不会"一顿"。 */
export const smoothstep = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
