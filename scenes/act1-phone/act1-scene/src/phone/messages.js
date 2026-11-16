// 消息系统：调度、未读计数、确认。
// 不依赖 React —— 和 story.js 一样，UI 只订阅它。

import { QQ_CONTENT as C } from './ui/content.js';

let seq = 0;
const nextId = (g) => `${g}-m${++seq}`;

export class Messages {
  constructor() {
    this.channels = {};
    for (const [id, list] of Object.entries(C.chats)) {
      this.channels[id] = list.map((m) => ({
        ...m,
        id: nextId(id),
        acked: m.kind !== 'task', // 只有任务消息需要确认
        opened: false, // 噪音消息是否被浏览过
      }));
    }
    this.t = 0;
    this.acc = 0;
    this.taskIndex = 0;
    this._subs = new Set();
  }

  subscribe(cb) {
    this._subs.add(cb);
    return () => this._subs.delete(cb);
  }

  _emit() {
    for (const cb of this._subs) cb();
  }

  get unread() {
    let n = 0;
    for (const list of Object.values(this.channels)) {
      for (const m of list) if (m.kind === 'task' && !m.acked) n++;
    }
    return n;
  }

  unreadOf(id) {
    return (this.channels[id] || []).filter((m) => m.kind === 'task' && !m.acked).length;
  }

  listOf(id) {
    return this.channels[id] || [];
  }

  lastOf(id) {
    const list = this.channels[id] || [];
    const m = list[list.length - 1];
    if (!m) return '';
    return (m.me ? '我：' : m.from + '：') + m.text;
  }

  lastTime(id) {
    const list = this.channels[id] || [];
    const m = list[list.length - 1];
    return m ? m.time || '' : '';
  }

  push(groupId, msg) {
    const list = this.channels[groupId] || (this.channels[groupId] = []);
    const item = {
      ...msg,
      id: nextId(groupId),
      acked: msg.kind !== 'task',
      opened: false,
    };
    list.push(item);
    this.lastPush = { groupId, text: item.text, kind: item.kind };
    this._emit();
    return item;
  }

  /** 确认一条任务消息；成功返回 true */
  ack(id) {
    for (const list of Object.values(this.channels)) {
      const m = list.find((x) => x.id === id);
      if (m && m.kind === 'task' && !m.acked) {
        m.acked = true;
        this._emit();
        return true;
      }
    }
    return false;
  }

  /**
   * 删除一条消息（C 的「删除」动作）。只允许删 task：
   * story / noise 是剧情记录，删掉会打乱 narrative 的 reveal 计数。
   * 调用方应先 ack，保证未读 debuff 也清掉。
   */
  remove(id) {
    for (const list of Object.values(this.channels)) {
      const i = list.findIndex((x) => x.id === id);
      if (i >= 0 && list[i].kind === 'task') {
        list.splice(i, 1);
        this._emit();
        return true;
      }
    }
    return false;
  }

  /** 打开会话时结算噪音消息；返回新浏览的条数 */
  openNoise(groupId) {
    const list = this.channels[groupId] || [];
    const fresh = list.filter((m) => m.kind === 'noise' && !m.opened);
    for (const m of fresh) m.opened = true;
    return fresh.length;
  }

  intervalAt(t) {
    for (const p of C.scheduler.phases) if (t < p.until) return p.every;
    const last = C.scheduler.phases[C.scheduler.phases.length - 1];
    return last.every;
  }

  update(dt, { paused = false } = {}) {
    if (paused) return;
    this.t += dt;
    // 开局 3 秒先来一条，让玩家有事可做
    if (!this._booted && this.t >= 3) {
      this._booted = true;
      this._pushNextTask();
      return;
    }
    this.acc += dt;
    if (this.acc >= this.intervalAt(this.t)) {
      this.acc = 0;
      this._pushNextTask();
    }
  }

  _pushNextTask() {
    const pool = C.taskPool;
    if (!pool.length) return null;
    const max = C.scheduler.maxTasks || 12;
    if (this.taskIndex >= max) return null;
    const t = pool[this.taskIndex % pool.length];
    this.taskIndex++;
    return this.push(t.group || 'g1', {
      from: t.from,
      time: '',
      kind: 'task',
      text: t.text,
    });
  }
}

export const messages = new Messages();
