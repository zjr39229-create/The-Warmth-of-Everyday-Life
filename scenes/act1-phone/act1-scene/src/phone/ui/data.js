// 手机 UI 的数据适配层（phone-visual 作用域内的薄胶水）。
//
// 为什么需要它：UI 组件（PhoneOS/QQApp）不直接 import 具体 store 实现，而是拿"归一化"的
// 最小接口。这样 phone-control 重写 messages.js（类 + 单例 / 纯类）或 Lead 用 ShowClock
// 替换 story.js 时，UI 不需要跟着改 import；也方便 mount 时显式注入（新 App 走这条路）。
//
// 归一化的 messages 面（与旧 messages.js 行为兼容，见契约 §15.3）：
//   unread / unreadOf(id) / listOf(id) / lastOf(id) / lastTime(id)
//   push(groupId, msg) / ack(id) / remove(id) / openNoise(id) / subscribe(cb) / lastPush
//
// 归一化的 clock 面（旧 story.js 或新 ShowClock 都可）：
//   snapshot {battery, clock, dead} / subscribe(cb) / setUnread(n) / spendMessage(kind)
//   onLowBattery / onDead（回调属性，可选）
//
// 依赖注入优先级：mount 时传入 > 模块默认导出（旧单例/新类） > window.__TEST（只读降级）。

import * as messagesNS from '../messages.js';
import { QQ_CONTENT } from './content.js';

const noop = () => {};
const isFn = (f) => typeof f === 'function';

// ---------------------------------------------------------------------------
// messages
// ---------------------------------------------------------------------------
function pickMessages() {
  const ns = messagesNS || {};
  if (ns.messages && typeof ns.messages === 'object') return sv(ns.messages); // 旧单例 / 新单例
  if (ns.default && typeof ns.default === 'object') return sv(ns.default);
  if (isFn(ns.Messages)) {
    try { return sv(new ns.Messages({ content: QQ_CONTENT })); } catch (e) { /* 缺参再试一次 */ }
    try { return sv(new ns.Messages()); } catch (e) { /* 放弃 */ }
  }
  return null;
}

/** 兜底 store：只读（没有推送/确认），保证 UI 永远能挂载、不崩 */
function fallbackMessages() {
  const channels = {};
  for (const [id, list] of Object.entries(QQ_CONTENT.chats || {})) {
    channels[id] = list.map((m, i) => ({ ...m, id: `${id}-seed${i}`, acked: m.kind !== 'task', opened: false }));
  }
  const self = {
    channels,
    lastPush: null,
    get unread() {
      let n = 0;
      for (const l of Object.values(channels)) for (const m of l) if (m.kind === 'task' && !m.acked) n++;
      return n;
    },
    unreadOf: (id) => (channels[id] || []).filter((m) => m.kind === 'task' && !m.acked).length,
    listOf: (id) => channels[id] || [],
    lastOf(id) {
      const l = channels[id] || [];
      const m = l[l.length - 1];
      return m ? (m.me ? '我：' : m.from + '：') + m.text : '';
    },
    lastTime(id) {
      const l = channels[id] || [];
      const m = l[l.length - 1];
      return (m && m.time) || '';
    },
    push(groupId, msg) {
      const list = channels[groupId] || (channels[groupId] = []);
      const item = { ...msg, id: `${groupId}-f${list.length}`, acked: msg.kind !== 'task', opened: false };
      list.push(item);
      this.lastPush = { groupId, text: item.text, kind: item.kind };
      return item;
    },
    ack() { return false; },
    remove() { return false; },
    openNoise: () => 0,
    subscribe: () => noop,
  };
  return self;
}

/** 把任意 messages 实现包成 UI 期望的接口（缺的方法给安全兜底） */
function sv(store) {
  const channelsOf = () => store.channels || store.all || {};
  const listOf = (id) => {
    if (isFn(store.listOf)) return store.listOf(id) || [];
    const c = channelsOf();
    return c[id] || [];
  };
  const unreadOf = (id) => {
    if (isFn(store.unreadOf)) return store.unreadOf(id) || 0;
    return listOf(id).filter((m) => m.kind === 'task' && !m.acked).length;
  };
  const lastOf = (id) => {
    if (isFn(store.lastOf)) return store.lastOf(id) || '';
    const l = listOf(id);
    const m = l[l.length - 1];
    return m ? (m.me ? '我：' : m.from + '：') + m.text : '';
  };
  const lastTime = (id) => {
    if (isFn(store.lastTime)) return store.lastTime(id) || '';
    const l = listOf(id);
    const m = l[l.length - 1];
    return (m && m.time) || '';
  };
  const out = {
    raw: store,
    channels: store.channels || {},
    get unread() {
      if (typeof store.unread === 'number') return store.unread;
      let n = 0;
      for (const id of Object.keys(channelsOf())) n += unreadOf(id);
      return n;
    },
    get lastPush() { return store.lastPush || null; },
    unreadOf,
    listOf,
    lastOf,
    lastTime,
    push: isFn(store.push) ? (g, m) => store.push(g, m) : () => null,
    ack: isFn(store.ack) ? (id) => store.ack(id) : () => false,
    remove: isFn(store.remove) ? (id) => store.remove(id) : () => false,
    openNoise: isFn(store.openNoise) ? (id) => store.openNoise(id) || 0 : () => 0,
    subscribe: isFn(store.subscribe) ? (cb) => { const u = store.subscribe(cb); return isFn(u) ? u : noop; } : () => noop,
    ackCount: () => {
      let n = 0;
      for (const id of Object.keys(channelsOf())) for (const m of listOf(id)) if (m.kind === 'task' && !m.acked) n++;
      return n;
    },
  };
  return out;
}

// ---------------------------------------------------------------------------
// clock（旧 story.js 单例 或 新 ShowClock）
// ---------------------------------------------------------------------------
const pad = (n) => String(n).padStart(2, '0');

/** 从 window.__TEST.clock 里安全读一帧（新 App 的 __TEST 兼容面；没有就静止在起始值） */
function readTestClock() {
  try {
    const T = typeof window !== 'undefined' ? window.__TEST : null;
    const c = T && T.clock;
    if (!c) return { battery: 21, clock: '18:30', dead: false };
    const b = typeof c.battery === 'number' ? c.battery : 21;
    const text = typeof c.clockText === 'string' ? c.clockText : null;
    let clockText = text;
    if (!clockText) {
      // 退化：用 t 反推 18:30 + 120min（与 SHOW.clockStartMin/Span 同口径）
      const t = Number.isFinite(c.t) ? c.t : (typeof c.elapsed === 'number' ? c.elapsed : 0);
      const m = Math.round(18 * 60 + 30 + 120 * Math.max(0, Math.min(1, t / 120)));
      clockText = `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
    }
    // round4：drained（t≥120）**不再**是"UI 全黑开关"——低电量只走 screen.js 亮度曲线变暗，
    // 黑场只由 trip 的 finale.hardCut() 负责。这里恒为 false，避免任何 UI 层再整层隐藏。
    return { battery: Math.round(b), clock: clockText, dead: false };
  } catch (e) {
    return { battery: 21, clock: '18:30', dead: false };
  }
}

function pickClock() {
  // 新架构：clock 的唯一真相源是 App 的 __TEST.clock（契约 §10）→ 只读轮询 250ms
  // （状态栏文本/电量图标不需要每帧；真正每帧的是画面曲线，走 post/device，不归 UI）。
  // 旧 story.js 单例在切换日会被删除，所以这里不再静态 import 它（避免构建期耦合）。
  const listeners = new Set();
  let timer = null;
  const pickSnap = () => readTestClock();
  const adapter = {
    onLowBattery: null,
    onDead: null,
    _warned: false,
    get snapshot() { return pickSnap(); },
    subscribe(cb) {
      listeners.add(cb);
      cb(this.snapshot);
      if (timer == null && typeof setInterval === 'function') {
        timer = setInterval(() => {
          const s = this.snapshot;
          // 低电量提醒（一次）+ 关机事件
          if (!this._warned && s.battery <= 20) {
            this._warned = true;
            if (isFn(this.onLowBattery)) this.onLowBattery(s.battery);
          }
          if (s.dead && isFn(this.onDead)) this.onDead();
          for (const l of listeners) { try { l(s); } catch (e) { /* 单订阅失败不影响其它 */ } }
        }, 250);
      }
      return () => {
        listeners.delete(cb);
        if (listeners.size === 0 && timer != null) { clearInterval(timer); timer = null; }
      };
    },
    setUnread: noop,
    spendMessage: noop,
    get visionRadius() { return 1; },
  };
  return adapter;
}

// ---------------------------------------------------------------------------
// 单例解析（mount 时可被显式注入覆盖）
// ---------------------------------------------------------------------------
let _messages = null;
let _clock = null;

export function resolveMessages(injected) {
  if (injected) return sv(injected);
  if (!_messages) _messages = pickMessages() || sv(fallbackMessages());
  return _messages;
}

export function resolveClock(injected) {
  if (injected) return injected;
  if (!_clock) _clock = pickClock();
  return _clock;
}
