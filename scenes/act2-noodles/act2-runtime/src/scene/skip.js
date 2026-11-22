// 第二幕 · 「跳过当前等待」注册表（纯逻辑 + 可选极简 DOM 提示）
//
// ── 要解决的问题 ────────────────────────────────────────────────────────────
// 第二幕的"等待"不是一种东西，而是**五套独立时基**：
//   1) director 的 dt 累积（吃面序列：低头 0.6 s → 起声 → 嗦完 → 回正；`src/play/director.js`）
//   2) story clock（聆听 9.6–22.6 s 的拉近/拉回、状态渐变；`src/core/story.js` 的 `clock`）
//   3) camera 的 `performance.now()`（picking 900 ms；快门 → 鸟 → 压黑 → 泛白 → exit 共 2030 ms；
//      `src/scene/camera.js`）
//   4) charge 的 `performance.now()`（充电宝/手机动画；`src/scene/charge-choreo.js`）
//   5) entry 的**帧间隔累加**（入场 5.6 s；`src/scene/entry.js`，刻意不用墙钟，防卡顿甩镜头）
//
// 所以"跳过"不能是一个全局倍速开关：每种等待得自己说清"我怎么被快进"。
// 本模块只做三件事：
//   · **注册**：某种等待开始时 `register(name, {...})`，结束时 `handle.close()`；
//   · **触发**：一次点击（或按键/外壳事件）→ `trigger()` → 挑一个最该跳的 → 调它自己的快进回调；
//   · **提示**：存在可跳等待时右下角显示"点击跳过"，没有就消失（不改变任何画面）。
//
// ── API ────────────────────────────────────────────────────────────────────
//   import { SkipRegistry, SkipHint, installSkipInput, skip } from './scene/skip.js';
//
//   const reg = new SkipRegistry();          // 或者直接用单例 `skip`（推荐：整幕共享一份）
//   const h = reg.register('eat', {          // name 必须唯一（重复注册会先关旧的）
//     skipMs: 4900,                          // 名义剩余时长（只用于提示/读数，不参与判定）
//     remaining: () => 4900 - (now - t0),    // 可选：实时剩余（优先于 skipMs）
//     priority: 10,                          // 可选：越大越优先（默认 0）
//     canSkip: () => state.busy,             // 可选：此刻能不能跳（默认恒 true）
//     fastForward: (ctx) => { ... },         // 必须：把剩余时间轴按 p=1 真跑完、事件按序补发
//     once: true,                            // 可选：触发后自动注销（默认 true）
//     parent: 'eat:outer',                   // 可选：嵌套（父等待；子等待优先被跳）
//     tags: ['timeline'],                    // 可选：给外壳/验收筛选用
//   });
//   h.close();                               // 等待自然结束 → 注销（必须调，否则提示会一直亮）
//   h.update({ skipMs, canSkip });           // 可选：等待中途改参数
//
//   reg.trigger();          // → { ok, name, kind:'timeline'|'unlock'|'none', result, reason }
//   reg.status();           // → { count, skippable:[...], nonSkippable:[...], blocked:[...], ... }
//   reg.clear();            // 清空（转场/重进第二幕时调）
//
// ── 挑选顺序（trigger 的判定，写死别改）──────────────────────────────────────
//   1) `priority` 高的优先（同一时刻有多件事能跳时，用打点决定谁先跳，而不是靠注册顺序）；
//   2) priority 相同 → **嵌套更深的优先**（先跳"里面那一段"，外面的时间轴随之内含地走完）；
//   3) 再相同 → 注册更早的优先（= 时间轴上更早的那段等待）。
//   `nonSkippable` 与 `canSkip() === false` 的条目不参与挑选，但会出现在 status 里（给 UI 说明"为什么点不动"）。
//
// ── fastForward 契约（最重要的一条）─────────────────────────────────────────
//   跳过 ≠ 把时钟拨快就完事：所有**副作用事件**必须按原顺序补发，否则音频/画面/Story 会错位。
//   所以 fastForward 拿到的 ctx 是：
//     { entry, name, skipMs, remainingMs, reason, now, registry }
//   并且必须做到：
//     · 同步执行完（不要返回 Promise）；
//     · 在回调内部把对应时间轴推到终点，并**按顺序**补发它沿途会发的事件
//       （例如相机页：act2-shot → act2-whiteout → act2-camera-exit，一条都不能少、顺序不能反）；
//     · 返回值 `false` = **否决**（条件不满足，这次不跳，条目保留）；返回其它值 = 跳过成功。
//   无时间轴的门（比如"电量不够所以碗一直不可用"）不要用 fastForward，用 `unlock(ctx)`：
//   它是**语义解锁**（写 `story.battery` / 直接推进状态），同样返回 false 可否决。
//
// ── 提示 DOM（可选，内联样式，不依赖任何 CSS 文件）──────────────────────────
//   const hint = new SkipHint({ registry: reg });      // 自管显隐；node 环境下是空操作
//   hint.dispose();
//   样式全写在元素 style 上：右下角、12 px、半透明、pointer-events:none（点击穿过它落到 canvas）。
//   要改用 CSS 文件也可以：`new SkipHint({ className: 'skip-hint' })` + 自己写样式。
//
// ── 输入绑定（可选）────────────────────────────────────────────────────────
//   const off = installSkipInput({ registry: reg });   // capture 阶段吞掉 click，只在"有得跳"时才吞
//   off();
//   默认绑 click（capture）+ 不绑键盘（Escape 会被浏览器抢去解指针锁，所以默认不挂）。
//
// ── 约定 ───────────────────────────────────────────────────────────────────
//   · 纯逻辑零依赖、可在 Node 里跑（DOM 相关全部有 `typeof document` 守卫）。
//   · 注册名重复 → 自动关旧的再登记新的（现场重开同一段等待不会留下悬空条目）。
//   · 触发失败/回调抛错都不清条目：允许用户再点一次，错误记在 status().lastError。
//   · 历史只保留最近 50 条（验收/调试用，不参与逻辑）。

const MAX_HISTORY = 50;

function nowMs() {
  return (typeof performance !== 'undefined' && performance && typeof performance.now === 'function')
    ? performance.now()
    : Date.now();
}
function finiteNum(v, fallback = 0) { return Number.isFinite(v) ? v : fallback; }
function hasDom() { return typeof document !== 'undefined' && document && typeof document.createElement === 'function'; }
function safeCall(fn, fallback, onError) {
  try { return fn(); } catch (e) { if (onError) onError(e); return fallback; }
}

/** 跳过条目的句柄（register 的返回值）。 */
class SkipHandle {
  constructor(registry, entry) {
    this.registry = registry;
    this.entry = entry;
    this.closed = false;
  }
  /** 等待自然结束（或被替换）→ 注销。幂等；同名被重注册后旧句柄不会误删新条目。 */
  close() {
    if (this.closed) return false;
    this.closed = true;
    return this.registry._removeEntry(this.entry);
  }
  /** 等待中途改参数（只认白名单字段，避免把整条替换掉）。 */
  update(patch = {}) {
    if (this.closed || this.registry._entries.get(this.entry.name) !== this.entry) return false;
    const e = this.entry;
    if (patch.skipMs !== undefined) e.skipMs = finiteNum(patch.skipMs, e.skipMs);
    if (typeof patch.remaining === 'function') e.remaining = patch.remaining;
    if (typeof patch.canSkip === 'function') e.canSkip = patch.canSkip;
    if (typeof patch.fastForward === 'function') e.fastForward = patch.fastForward;
    if (typeof patch.unlock === 'function') e.unlock = patch.unlock;
    if (patch.priority !== undefined) e.priority = finiteNum(patch.priority, e.priority);
    if (patch.note !== undefined) e.note = String(patch.note);
    this.registry._emit();
    return true;
  }
  /** 以子等待身份挂到本条下面（等价于 register 时传 parent: this.entry.name）。 */
  child(name, opts = {}) {
    return this.registry.register(name, { ...opts, parent: this.entry.name });
  }
}

export class SkipRegistry {
  /** @param {{now?:()=>number, onChange?:Function, history?:number}} [opts] */
  constructor(opts = {}) {
    this._now = typeof opts.now === 'function' ? opts.now : nowMs;
    this._entries = new Map();
    this._seq = 0;
    this._history = [];
    this._subs = new Set();
    this._lastError = null;
    if (typeof opts.onChange === 'function') this._subs.add(opts.onChange);
    this._maxHistory = Math.max(10, finiteNum(opts.history, MAX_HISTORY));
  }

  /**
   * 登记一次"等待"。
   * @param {string} name 唯一名（建议 '模块:段落'，如 'eat:bite1'、'camera:exit'）
   * @param {object} opts 见文件头；fastForward / unlock 至少给一个（都不给 = 只做提示、不可跳）
   * @returns {SkipHandle}
   */
  register(name, opts = {}) {
    if (!name || typeof name !== 'string') throw new TypeError('[skip] register(name) 需要非空字符串');
    const key = name;
    if (this._entries.has(key)) this._remove(key);   // 同名重注册：先关旧的，不留悬空
    const parent = typeof opts.parent === 'string' && opts.parent ? opts.parent : null;
    const entry = {
      name: key,
      seq: ++this._seq,
      parent,
      priority: finiteNum(opts.priority, 0),
      skipMs: Number.isFinite(opts.skipMs) ? opts.skipMs : null,
      remaining: typeof opts.remaining === 'function' ? opts.remaining : null,
      canSkip: typeof opts.canSkip === 'function' ? opts.canSkip : (() => true),
      fastForward: typeof opts.fastForward === 'function' ? opts.fastForward : null,
      unlock: typeof opts.unlock === 'function' ? opts.unlock : null,
      once: opts.once !== false,
      nonSkippable: opts.nonSkippable === true,
      tags: Array.isArray(opts.tags) ? opts.tags.slice() : [],
      note: typeof opts.note === 'string' ? opts.note : '',
      createdAt: this._now(),
    };
    this._entries.set(key, entry);
    this._emit();
    return new SkipHandle(this, entry);
  }

  /** 注销（句柄没了也能用；幂等）。 */
  unregister(name) { return this._remove(name); }

  /** 只有"当前表里还是这条"才删（同名被重注册后，旧句柄的 close 不该误删新条目）。 */
  _removeEntry(entry) {
    if (!entry || this._entries.get(entry.name) !== entry) return false;
    return this._remove(entry.name);
  }

  _remove(name) {
    const had = this._entries.delete(name);
    // 父条目的删除把孤儿子条目一起清掉（父时间轴没了，子等待也不存在了）
    if (had) {
      let changed = true;
      while (changed) {
        changed = false;
        for (const [k, e] of this._entries) {
          if (e.parent && !this._entries.has(e.parent)) { this._entries.delete(k); changed = true; }
        }
      }
      this._emit();
    }
    return had;
  }

  has(name) { return this._entries.has(name); }

  /** 有没有"此刻能跳"的条目（输入层用它决定要不要吞掉这次点击）。 */
  hasSkippable() {
    for (const e of this._entries.values()) {
      if (e.nonSkippable) continue;
      if (!e.fastForward && !e.unlock) continue;
      const ok = safeCall(e.canSkip, false, (err) => { this._lastError = String(err && err.message || err); });
      if (ok) return true;
    }
    return false;
  }

  /**
   * 触发一次跳过：挑最该跳的那条 → 调 fastForward / unlock。
   * @param {{name?:string, reason?:string, force?:boolean}} [opts]
   *   name  指定则只跳它（不参与挑选）；
   *   force 只给外壳/验收用：显式点名时无视 nonSkippable / canSkip（点击路径永远不会 force）。
   * @returns {{ok:boolean, name:string|null, kind:'timeline'|'unlock'|'none', result:*, reason:string}}
   */
  trigger(opts = {}) {
    const now = this._now();
    const reason = typeof opts.reason === 'string' ? opts.reason : 'manual';
    const force = opts.force === true;
    let picked = null;

    if (typeof opts.name === 'string' && opts.name) {
      const e = this._entries.get(opts.name);
      if (!e) return this._fail(null, 'none', 'not-registered', reason);
      if (e.nonSkippable && !force) return this._fail(e.name, 'none', 'non-skippable', reason);
      if (!e.fastForward && !e.unlock) return this._fail(e.name, 'none', 'no-callback', reason);
      const ok = force || safeCall(e.canSkip, false, (err) => { this._lastError = String(err && err.message || err); });
      if (!ok) return this._fail(e.name, 'none', 'can-skip=false', reason);
      picked = e;
    } else {
      const list = [];
      for (const e of this._entries.values()) {
        if (e.nonSkippable) continue;
        if (!e.fastForward && !e.unlock) continue;
        const ok = safeCall(e.canSkip, false, (err) => { this._lastError = String(err && err.message || err); });
        if (ok) list.push(e);
      }
      if (!list.length) return this._fail(null, 'none', 'nothing-skippable', reason);
      list.sort((a, b) => (b.priority - a.priority) || (this._depth(b) - this._depth(a)) || (a.seq - b.seq));
      picked = list[0];
    }

    const ctx = {
      entry: picked,
      name: picked.name,
      skipMs: picked.skipMs,
      remainingMs: this._remainingOf(picked),
      reason,
      now,
      registry: this,
    };
    const kind = picked.fastForward ? 'timeline' : 'unlock';
    const fn = picked.fastForward || picked.unlock;
    let result;
    try {
      result = fn(ctx);
    } catch (err) {
      this._lastError = String(err && err.message || err);
      this._record({ name: picked.name, kind, reason, ok: false, error: this._lastError, at: now });
      this._emit();
      return { ok: false, name: picked.name, kind, result: null, reason: 'callback-threw' };
    }
    // 回调返回 false = 明确否决：条目保留，允许再试
    if (result === false) {
      this._record({ name: picked.name, kind, reason, ok: false, veto: true, at: now });
      this._emit();
      return { ok: false, name: picked.name, kind, result: false, reason: 'vetoed' };
    }
    // once：触发即注销（父条目注销时连带清掉子等待）
    if (picked.once) this._remove(picked.name);
    this._record({ name: picked.name, kind, reason, ok: true, at: now });
    this._emit();
    return { ok: true, name: picked.name, kind, result, reason };
  }

  _fail(name, kind, why, reason) {
    this._record({ name, kind, reason, ok: false, why, at: this._now() });
    this._emit();
    return { ok: false, name, kind, result: null, reason: why };
  }

  _record(rec) {
    this._history.push(rec);
    if (this._history.length > this._maxHistory) this._history.splice(0, this._history.length - this._maxHistory);
  }

  /** 嵌套深度（用于挑选顺序；父不在也算一层）。 */
  _depth(e) {
    let d = 0;
    let cur = e;
    const seen = new Set();
    while (cur && cur.parent && !seen.has(cur.name)) {
      seen.add(cur.name);
      cur = this._entries.get(cur.parent);
      d++;
      if (d > 16) break;
    }
    return d;
  }

  _remainingOf(e) {
    if (e.remaining) {
      const v = safeCall(e.remaining, null, (err) => { this._lastError = String(err && err.message || err); });
      if (Number.isFinite(v)) return v;
    }
    return Number.isFinite(e.skipMs) ? e.skipMs : null;
  }

  /** 只读快照：给提示 DOM / 外壳 / 验收用。不改任何状态。 */
  status() {
    const now = this._now();
    const skippable = [];
    const nonSkippable = [];
    const blocked = [];
    for (const e of this._entries.values()) {
      const item = {
        name: e.name,
        priority: e.priority,
        parent: e.parent,
        skipMs: e.skipMs,
        remainingMs: this._remainingOf(e),
        tags: e.tags.slice(),
        note: e.note,
        ageMs: Math.max(0, now - e.createdAt),
      };
      if (e.nonSkippable) { nonSkippable.push({ ...item, why: 'non-skippable' }); continue; }
      if (!e.fastForward && !e.unlock) { blocked.push({ ...item, why: 'no-callback' }); continue; }
      const ok = safeCall(e.canSkip, false, (err) => { this._lastError = String(err && err.message || err); });
      if (!ok) { blocked.push({ ...item, why: 'can-skip=false' }); continue; }
      skippable.push(item);
    }
    // 与 trigger 同一套排序，UI/验收看到的就是"点下去会跳谁"
    skippable.sort((a, b) => (b.priority - a.priority) || (a.ageMs - b.ageMs));
    return {
      count: this._entries.size,
      skippable,
      nonSkippable,
      blocked,
      next: skippable[0] || null,
      lastError: this._lastError,
      history: this._history.slice(-MAX_HISTORY),
    };
  }

  /** 订阅变化（提示 DOM 用）：返回取消函数。 */
  subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    this._subs.add(fn);
    return () => this._subs.delete(fn);
  }

  _emit() {
    for (const fn of this._subs) {
      try { fn(this); } catch { /* 订阅方自己炸不影响注册表 */ }
    }
  }

  /** 清空全部条目（转场/重进第二幕；历史保留）。 */
  clear() {
    if (!this._entries.size) return false;
    this._entries.clear();
    this._lastError = null;
    this._emit();
    return true;
  }

  /** 清空指定 tag 的条目（转场时只清某一大类）。 */
  clearTag(tag) {
    let n = 0;
    for (const [k, e] of this._entries) {
      if (e.tags.includes(tag)) { this._entries.delete(k); n++; }
    }
    if (n) this._emit();
    return n;
  }

  /** 清掉历史（验收脚本每次开跑前调，免得计数跨场景）。 */
  clearHistory() { this._history.length = 0; }
}

/**
 * 通用"把剩余时间轴真跑完"的循环（fastForward 里用）。
 * 之所以给这个 helper：绝大多数等待的终点是"某条 update(dt) 时间轴走到头"，
 * 手写 while 容易忘上限或忘补事件。这里只负责**推进**，事件由 step 内部照原逻辑发。
 *
 * @param {(dt:number)=>boolean} step  推进一帧；返回 true = 还没结束（继续），false = 已结束
 * @param {{dt?:number, maxSteps?:number, onStep?:Function}} [opts]
 * @returns {{steps:number, finished:boolean, seconds:number}}
 */
export function drainTimeline(step, opts = {}) {
  const dt = Math.max(1e-4, finiteNum(opts.dt, 1 / 30));
  const maxSteps = Math.max(1, Math.floor(finiteNum(opts.maxSteps, 600)));
  let steps = 0;
  let finished = false;
  while (steps < maxSteps) {
    steps++;
    const more = step(dt);
    if (opts.onStep) safeCall(() => opts.onStep(dt, steps), undefined, () => {});
    if (!more) { finished = true; break; }
  }
  return { steps, finished, seconds: steps * dt };
}

// ---------------------------------------------------------------------------
// 极简"点击跳过"提示（内联样式；不依赖 CSS 文件；node 下自动空操作）
// ---------------------------------------------------------------------------

const HINT_STYLE = {
  position: 'fixed',
  right: '18px',
  bottom: '16px',
  zIndex: '2147483000',
  font: '12px/1.4 -apple-system, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif',
  letterSpacing: '0.08em',
  color: 'rgba(255, 255, 255, 0.62)',
  textShadow: '0 1px 3px rgba(0, 0, 0, 0.55)',
  padding: '4px 8px',
  borderRadius: '3px',
  background: 'rgba(0, 0, 0, 0.18)',
  pointerEvents: 'none',      // 点击穿过提示落到 canvas（由 installSkipInput 统一吞）
  userSelect: 'none',
  opacity: '0',
  transition: 'opacity 220ms ease',
  willChange: 'opacity',
};

export class SkipHint {
  /**
   * @param {{registry:SkipRegistry, mount?:Element, label?:string, sublabel?:string,
   *          className?:string, styles?:object, showCount?:boolean}} opts
   */
  constructor(opts = {}) {
    this.registry = opts.registry;
    this.el = null;
    this._label = typeof opts.label === 'string' ? opts.label : '点击跳过';
    this._sublabel = typeof opts.sublabel === 'string' ? opts.sublabel : '';
    this._showCount = opts.showCount === true;
    this._unsub = null;
    if (!this.registry || !hasDom()) return;   // node：静默降级，测试里可以 new 但不碰 DOM
    const el = document.createElement('div');
    el.className = typeof opts.className === 'string' && opts.className ? opts.className : 'skip-hint';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    const style = { ...HINT_STYLE, ...(opts.styles || {}) };
    for (const k of Object.keys(style)) el.style[k] = style[k];
    const mount = opts.mount && typeof opts.mount.appendChild === 'function' ? opts.mount : document.body;
    mount.appendChild(el);
    this.el = el;
    this._unsub = this.registry.subscribe(() => this.update());
    this.update();
  }

  /** 手动刷新显隐（注册表变化会自动调；外部改文案后也可调）。 */
  update() {
    if (!this.el) return false;
    const st = this.registry.status();
    const show = st.skippable.length > 0;
    const top = st.skippable[0];
    let text = this._label;
    if (this._showCount && st.skippable.length > 1) text += ` (${st.skippable.length})`;
    const title = this._sublabel || (top && top.note ? top.note : '');
    if (this.el.textContent !== text) this.el.textContent = text;
    this.el.title = title;
    this.el.style.opacity = show ? '1' : '0';
    return show;
  }

  /** 改文案（外壳想用"轻点继续"之类）。 */
  setLabel(label, sublabel) {
    if (typeof label === 'string') this._label = label;
    if (typeof sublabel === 'string') this._sublabel = sublabel;
    this.update();
  }

  dispose() {
    if (this._unsub) { this._unsub(); this._unsub = null; }
    if (this.el && this.el.parentNode) this.el.parentNode.removeChild(this.el);
    this.el = null;
  }
}

/**
 * 安装"点击跳过"输入：capture 阶段监听 click；**只有真的有得跳时才吞事件**，
 * 其余时候完全透明（不影响指针锁定、交互点击、相机快门）。
 *
 * 为什么用 capture + stopPropagation：main.js 的 canvas click 在冒泡阶段做指针锁定/交互
 * （`src/main.js` 的 `canvas.addEventListener('click', ...)`），capture 先跑就能把它挡掉。
 *
 * @param {{registry:SkipRegistry, events?:string[], keys?:string[], target?:EventTarget, reason?:string}} opts
 * @returns {()=>void} 卸载函数
 */
export function installSkipInput(opts = {}) {
  const registry = opts.registry;
  if (!registry) return () => {};
  const win = typeof window !== 'undefined' ? window : null;
  const target = opts.target || win;
  if (!target || typeof target.addEventListener !== 'function') return () => {};
  const events = Array.isArray(opts.events) && opts.events.length ? opts.events : ['click'];
  const keys = Array.isArray(opts.keys) ? opts.keys : [];
  const reason = typeof opts.reason === 'string' ? opts.reason : 'click';

  const offs = [];
  const onEvent = (e) => {
    if (!registry.hasSkippable()) return;     // 没得跳 → 完全不干预
    if (e && e.button !== undefined && e.button !== 0) return;
    const r = registry.trigger({ reason });
    if (r.ok) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (typeof e.stopPropagation === 'function') e.stopPropagation();
      if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
    }
  };
  for (const ev of events) {
    target.addEventListener(ev, onEvent, true);
    offs.push(() => target.removeEventListener(ev, onEvent, true));
  }
  if (keys.length) {
    const onKey = (e) => {
      if (!e || !keys.includes(e.key)) return;
      if (!registry.hasSkippable()) return;
      const r = registry.trigger({ reason: 'key:' + e.key });
      if (r.ok) { e.preventDefault(); e.stopPropagation(); }
    };
    target.addEventListener('keydown', onKey, true);
    offs.push(() => target.removeEventListener('keydown', onKey, true));
  }
  return () => { for (const off of offs) { try { off(); } catch { /* 卸载时忽略 */ } } };
}

/** 整幕共享的单例（main.js 只有几行集成代码时用它最省事；测试里请自己 new 一份）。 */
export const skip = new SkipRegistry();

export default skip;
