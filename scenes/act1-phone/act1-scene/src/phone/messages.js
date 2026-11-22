// 第一幕 · QQ 消息 store（纯数据 + 订阅）—— 不锁输入、不碰手机姿态
//
// 职责
//   QQ 消息数据的**唯一真相源**：群/私聊列表、消息队列、未读计数、任务确认(ack)、删除、
//   新消息横幅数据、确定性 seek 重建、window.__QQ 的数据面（buildQQCompat）。
// 不负责
//   消息**调度**（属于 show/scenario.js 的确定性时间表 + show/director.js 每帧 push）；
//   UI 渲染/动画（phone/ui/**，只订阅 store）；手机姿态（phone/control.js）。
//   用户 U5 硬要求：消息到达绝不锁定输入、不切镜头、不碰手机姿态。
//
// 接口（docs/ACT1-REWRITE-CONTRACTS.md §15.3）
//   new Messages({ content = QQ_CONTENT })
//   push(groupId, line) → msg        // line={from,text,kind:'task'|'noise'|'story',me?,time?}
//   ack(msgId) → bool                // 「收到」：只有 ackable（task 或显式 ackable seed）可确认
//   remove(msgId) → bool             // 删除一条已确认任务消息（C 的「删除」动作）
//   unread / all / groups            // getter：未确认任务数 / 全量消息 / 会话列表（含 unread/last/time）
//   listOf(id) / unreadOf(id) / lastOf(id) / lastTime(id)
//   open(id) / close() / openNoise(id) / openGroup
//   subscribe(cb) → unsubscribe
//   update(dt, { t })                // 仅推进 UI 过渡/横幅自动消失计时，**不调度剧情**
//   seek(t, plan)                    // 按 director 的确定性时间表重建消息日志（同一 t 永远同一状态）
//   snapshot() / buildQQCompat()
//
// 不变量
//   1. push/ack/remove/seek 都不产生剧情副作用（不扣电、不减速、不加 debuff）—— 那些由调用方/UI 决定；
//   2. 无 DOM 依赖，纯 node 可测；
//   3. seek(t, plan) 后，同一 plan + 同一 t → 同一消息序列（id 也一致）；
//   4. `ackable` 是**数据面声明**：kind==='task' 恒 true，其余 kind 只有显式 `ackable:true` 的 seed
//      才是 true（R14【5】：g3 助教 seed 消息要能左滑「收到」）。ackable 才可 ack/删除；
//      unread / 视野 debuff 仍只统计 kind==='task' 的未确认消息 —— seed ackable(noise) 不增加 unread。
//      story/noise 默认 ackable=false（林小雨静默消息天然不可"已阅"）。
//
// 调试开关：无（确定性数据；调试用 snapshot()）。

import { QQ_CONTENT as DEFAULT_CONTENT } from './ui/content.js';

/** 横幅数据保留时长（秒）：UI 只做 0.6s 位移动画；7s 后 store 自动清掉横幅数据 */
const BANNER_HOLD_SEC = 7;

const fin = (v, fb) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);

export class Messages {
  /**
   * @param {object} [opts]
   * @param {object} [opts.content] QQ_CONTENT（唯一中文来源，只读引用）
   */
  constructor({ content = DEFAULT_CONTENT } = {}) {
    this.content = content || DEFAULT_CONTENT;
    this.groupMeta = Array.isArray(this.content.groups) ? this.content.groups : [];
    this._groupMap = new Map();
    for (const g of this.groupMeta) this._groupMap.set(g.id, g);

    this._subs = new Set();
    this._reset();
  }

  // ---------------------------------------------------------------- 内部
  _reset() {
    // 重建代数：构造/seek 每次 +1。订阅者（phone/control 的消息到达检测）用它区分
    // "真正新增一条消息" 与 "seek 重建/批量回放"（后者不触发 ripple/低头事件）。
    this.rebuilds = (this.rebuilds || 0) + 1;
    this.channels = {};
    this.seq = 0;
    this.t = 0;
    this.lastPush = null;
    this.banner = null;
    this.openGroup = null;
    this._seed();
  }

  /** 历史噪音消息（content.chats）：开局列表里本来就有的内容，确定性顺序 */
  _seed() {
    const chats = this.content.chats || {};
    for (const groupId of Object.keys(chats)) {
      const list = chats[groupId];
      if (!Array.isArray(list)) continue;
      for (const line of list) this._append(groupId, { ...line, kind: line.kind || 'noise' });
    }
  }

  /** 追加一条消息（不 emit；由调用方统一通知） */
  _append(groupId, line) {
    const gid = typeof groupId === 'string' && groupId ? groupId : 'g1';
    const src = line || {};
    const kind = src.kind === 'task' || src.kind === 'story' ? src.kind : 'noise';
    // ackable = 数据面声明：task 恒可确认；其它 kind 只有显式 ackable:true 的 seed 可确认
    // （unread 仍只看 kind==='task'，所以 ackable seed 不会制造未读/debuff）。
    const ackable = kind === 'task' || src.ackable === true;
    const list = this.channels[gid] || (this.channels[gid] = []);
    const msg = {
      id: `${gid}-m${++this.seq}`,
      groupId: gid,
      from: typeof src.from === 'string' ? src.from : '',
      text: typeof src.text === 'string' ? src.text : '',
      kind,
      me: !!src.me,
      time: typeof src.time === 'string' ? src.time : '',
      // ackable 才需要「收到」并可删除；其余天生已读
      acked: !ackable,
      ackable,
      opened: false,
      at: fin(src.at, this.t),
    };
    list.push(msg);
    return msg;
  }

  _emit() {
    for (const cb of this._subs) {
      try { cb(); } catch (e) { /* 订阅者异常不得影响其它订阅者/rAF */ }
    }
  }

  // ---------------------------------------------------------------- 写操作
  /**
   * 推入一条消息（剧情消息与普通消息同一条路径 —— 用户 U5 硬要求）。
   * @param {string} groupId 会话 id（content.groups 中的 id）
   * @param {object} line    {from,text,kind,me?,time?}
   * @returns {object} 消息对象（id/acked/openGroup 等字段）
   */
  push(groupId, line) {
    const msg = this._append(groupId, line);
    this.lastPush = { groupId: msg.groupId, text: msg.text, from: msg.from, kind: msg.kind, id: msg.id, ackable: msg.ackable };
    this.banner = {
      groupId: msg.groupId,
      title: this._groupName(msg.groupId),
      body: msg.text,
      from: msg.from,
      kind: msg.kind,
      ackable: msg.ackable,
      msgId: msg.id,
      age: 0,
      duration: 0.6,   // 入场位移动画时长（UI 用；只位移+透明度，无弹跳）
    };
    this._emit();
    return msg;
  }

  /** 「收到」：只有 ackable 且未确认的消息返回 true（幂等；重复 ack 返回 false） */
  ack(msgId) {
    const m = this._find(msgId);
    if (!m || !m.ackable || m.acked) return false;
    m.acked = true;
    if (this.banner && this.banner.msgId === m.id) this.banner = null;
    this._emit();
    return true;
  }

  /** 删除一条已 ackable 的消息（非 ackable 的剧情/静默记录不允许删） */
  remove(msgId) {
    for (const gid of Object.keys(this.channels)) {
      const list = this.channels[gid];
      const i = list.findIndex((x) => x.id === msgId);
      if (i >= 0) {
        if (!list[i].ackable) return false;
        list.splice(i, 1);
        if (this.banner && this.banner.msgId === msgId) this.banner = null;
        this._emit();
        return true;
      }
    }
    return false;
  }

  /** 打开会话：结算该会话的噪音消息（返回新浏览条数） */
  openNoise(groupId) {
    const list = this.channels[groupId] || [];
    let fresh = 0;
    for (const m of list) {
      if (m.kind === 'noise' && !m.opened) { m.opened = true; fresh++; }
    }
    return fresh;
  }

  /** UI 层打开会话（数据面）：记录 openGroup + 结算噪音 + 清横幅 */
  open(groupId) {
    const gid = typeof groupId === 'string' ? groupId : 'g1';
    const fresh = this.openNoise(gid);
    this.openGroup = gid;
    this.banner = null;
    this._emit();
    return fresh;
  }

  /** UI 层关闭会话（数据面） */
  close() {
    this.openGroup = null;
    this.banner = null;
    this._emit();
  }

  // ---------------------------------------------------------------- 读操作
  /** 未确认任务消息数（= 视野椭圆收窄的唯一输入） */
  get unread() {
    let n = 0;
    for (const gid of Object.keys(this.channels)) {
      for (const m of this.channels[gid]) if (m.kind === 'task' && !m.acked) n++;
    }
    return n;
  }

  /** 全量消息（扁平数组，含 groupId；UI 渲染用，非热路径） */
  get all() {
    const out = [];
    for (const gid of Object.keys(this.channels)) {
      for (const m of this.channels[gid]) out.push(m);
    }
    return out;
  }

  /** 会话列表（content.groups 顺序 + 实时 unread/last/time；UI 首页渲染用） */
  get groups() {
    return this.groupMeta.map((g) => {
      const list = this.channels[g.id] || [];
      const last = list[list.length - 1];
      let unread = 0;
      for (const m of list) if (m.kind === 'task' && !m.acked) unread++;
      return {
        ...g,
        unread,
        count: list.length,
        last: last ? (last.me ? '我：' : (last.from ? last.from + '：' : '')) + last.text : '',
        time: last ? last.time : '',
      };
    });
  }

  listOf(groupId) { return this.channels[groupId] || []; }

  unreadOf(groupId) {
    const list = this.channels[groupId] || [];
    let n = 0;
    for (const m of list) if (m.kind === 'task' && !m.acked) n++;
    return n;
  }

  lastOf(groupId) {
    const list = this.channels[groupId] || [];
    const m = list[list.length - 1];
    if (!m) return '';
    return (m.me ? '我：' : (m.from ? m.from + '：' : '')) + m.text;
  }

  lastTime(groupId) {
    const list = this.channels[groupId] || [];
    const m = list[list.length - 1];
    return m ? (m.time || '') : '';
  }

  _find(msgId) {
    for (const gid of Object.keys(this.channels)) {
      const m = this.channels[gid].find((x) => x.id === msgId);
      if (m) return m;
    }
    return null;
  }

  _groupName(groupId) {
    const g = this._groupMap.get(groupId);
    return g ? g.name : 'QQ';
  }

  // ---------------------------------------------------------------- 订阅 / 计时
  subscribe(cb) {
    if (typeof cb !== 'function') return () => {};
    this._subs.add(cb);
    return () => { this._subs.delete(cb); };
  }

  /**
   * 仅用于 UI 过渡/横幅自动消失计时（**不调度剧情**）。
   * @param {number} dt 秒
   * @param {{t?:number}} [opts] 传入剧情时间则同步 t（确定性）
   */
  update(dt, opts) {
    if (opts && opts.paused === true) return;   // 暂停：UI 过渡计时也停（与时钟一致）
    const d = fin(dt, 0);
    if (d > 0) {
      if (opts && Number.isFinite(opts.t)) this.t = opts.t;
      else this.t += d;
      if (this.banner) {
        this.banner.age += d;
        if (this.banner.age > BANNER_HOLD_SEC) {
          this.banner = null;
          this._emit();
        }
      }
    } else if (opts && Number.isFinite(opts.t)) {
      this.t = opts.t;
    }
  }

  // ---------------------------------------------------------------- 确定性重建
  /**
   * 按 director 的确定性时间表重建消息日志（seek 可重建同一状态）。
   * @param {number} t 剧情时间（秒）
   * @param {Array<{at:number, group:string, line:object}>} [plan] scenario.messagePlan（按 at 升序）
   * @returns {object} snapshot()
   */
  seek(t, plan) {
    this._reset();
    const tt = fin(t, 0);
    const list = Array.isArray(plan) ? plan : [];
    for (const item of list) {
      if (!item) continue;
      const at = fin(item.at, Infinity);
      if (at > tt) break;              // plan 按 at 升序
      this._append(item.group || item.groupId || 'g1', item.line || item);
    }
    this.t = tt;
    const all = this.all;
    const last = all[all.length - 1];
    this.lastPush = last
      ? { groupId: last.groupId, text: last.text, from: last.from, kind: last.kind, id: last.id, ackable: last.ackable }
      : null;
    this.banner = null;                // 重建不重放横幅
    this.openGroup = null;
    this._emit();
    return this.snapshot();
  }

  /** 可序列化快照（测试/回归用；非热路径） */
  snapshot() {
    const groups = [];
    for (const gid of Object.keys(this.channels)) {
      const list = this.channels[gid];
      let unread = 0;
      for (const m of list) if (m.kind === 'task' && !m.acked) unread++;
      groups.push({ id: gid, count: list.length, unread, ids: list.map((m) => m.id) });
    }
    return {
      t: this.t,
      seq: this.seq,
      unread: this.unread,
      openGroup: this.openGroup,
      banner: this.banner ? { msgId: this.banner.msgId, groupId: this.banner.groupId } : null,
      lastPush: this.lastPush ? { ...this.lastPush } : null,
      groups,
    };
  }

  // ---------------------------------------------------------------- window.__QQ 数据面
  /**
   * 旧 window.__QQ 的数据面（UI 层 spread 进自己的对象，并补 view/groupId/reveal/story 副作用）。
   * 旧行为：{messages, push, ack, del, open, close}；数据面不扣电、不改姿态。
   */
  buildQQCompat() {
    const store = this;
    return {
      messages: store,
      push: (groupId, msg) => store.push(groupId, msg),
      ack: (msgId) => store.ack(msgId),
      del: (msgId) => store.remove(msgId),
      open: (groupId) => store.open(groupId),
      close: () => store.close(),
      snapshot: () => store.snapshot(),
      get lastPush() { return store.lastPush; },
      get unread() { return store.unread; },
    };
  }
}

// 兼容面：旧模块（PhoneInteraction/PhoneLayer/narrative/UI）在集成期仍按单例 import。
// 新组合根应 `new Messages({ content: QQ_CONTENT })` 自己持有实例；旧文件删除后此单例可移除。
export const messages = new Messages();
