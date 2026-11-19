// 第一幕 · 消息协议（外壳 ⇄ 场景）—— 纯逻辑，无 DOM/THREE 依赖，可直接 node 测试
//
// 职责：
//   · 解析/过滤外壳发来的消息（契约 §11.2：只认 {v:1, type:string}；外壳从不发 resume/mute/seek，
//     收到已实现为幂等 no-op）；
//   · 生成发给外壳的信封（契约 §11.4/§11.5：{v:1,act:'act1',seq,type,payload}，seq 单调整数）；
//   · 提供 cursor / transition 两个当前唯一在用的出口（其余出口由 audio/outro 各自用 PostPort）。
//
// 不变量：
//   1. 信封只有一种形状；seq 只增不减；永远带 act:'act1'（recon 05 §1.3 建议补 act，零风险）；
//   2. 上行消息 targetOrigin 恒 '*'（外壳只读，targetOrigin 无法收窄到 file://）；
//   3. 下行消息只处理本幕的（data.act 缺省 = 兼容外壳现状，接受；data.act 是他幕 → 丢弃）；
//   4. 未知 type 静默忽略（与 shell/shell.js:1359 的 default:break 同语义），不抛错、不写日志。
//
// 调试开关：?debug=1 时 post() 会写 window.__ACT1_OUTBOX 最近 32 条（只读诊断，不是第二真相源）。

export const ACT = 'act1';
export const PROTOCOL_VERSION = 1;

/** 外壳实际会发给 act1 的类型（recon 05 §1.2 + 契约 §11.2）；其余未知 type 静默丢弃 */
const INBOUND_TYPES = new Set([
  'preload', 'activate', 'pause',
  // 外壳当前从不发送，但契约要求实现为幂等 no-op（避免未来接入时崩）：
  'resume', 'mute', 'seek',
  // 外壳发给 act3 的类型；act1 收到时忽略（防御性：避免同页多幕广播）
  'photo', 'orb:attach',
]);

/** 只在本幕处理的消息 */
export function isForThisAct(data) {
  return !!data && (data.act === undefined || data.act === null || data.act === ACT);
}

/** 是否是外壳信封（与 shell/shell.js:1245 的接收判据一致） */
export function isShellEnvelope(data) {
  return !!data && typeof data === 'object' && data.v === PROTOCOL_VERSION && typeof data.type === 'string';
}

/**
 * 解析下行消息 → { type, payload } | null（null = 丢弃，不报错）。
 * @param {any} data postMessage 的 data
 */
export function parseInbound(data) {
  if (!isShellEnvelope(data)) return null;
  if (!isForThisAct(data)) return null;
  if (!INBOUND_TYPES.has(data.type)) return null;
  const payload = data.payload && typeof data.payload === 'object' ? data.payload : {};
  return { type: data.type, payload };
}

/** 构造上行信封（seq 由调用方持有；测试可直接调用做形状断言） */
export function makeEnvelope(type, payload, seq, act = ACT) {
  return {
    v: PROTOCOL_VERSION,
    act,
    seq,
    type,
    payload: payload === undefined ? {} : payload,
  };
}

/**
 * 上行端口：唯一 seq 持有者。
 * 只被 App / 各子系统通过 ctx.port 使用（不要各自 new，否则 seq 会打架）。
 */
export class PostPort {
  constructor({ target = null, act = ACT, debug = false } = {}) {
    this.target = target;   // 通常 = window.parent；standalone 为 null
    this.act = act;
    this.seq = 0;
    this.sent = 0;
    this.debug = !!debug;
    this.lastError = null;
    this._outbox = debug ? [] : null;
  }

  /** 解析 window.parent（standalone/file:// 下为 null） */
  static resolveTarget(win) {
    try {
      if (win && win.parent && win.parent !== win && win.parent.postMessage) return win.parent;
    } catch (e) { /* 跨域安全异常：当作 standalone */ }
    return null;
  }

  get embedded() { return !!this.target; }

  /** 构造并投递一条上行消息；返回是否真的投递（standalone 下 false，调用方可走本地兜底） */
  post(type, payload) {
    const env = makeEnvelope(type, payload, ++this.seq, this.act);
    if (this._outbox) {
      this._outbox.push(env);
      if (this._outbox.length > 32) this._outbox.shift();
    }
    const t = this.target;
    if (!t || typeof t.postMessage !== 'function') return false;
    try {
      t.postMessage(env, '*');
      this.sent++;
      return true;
    } catch (e) {
      this.lastError = String(e);
      return false;
    }
  }

  /** 圆环光标显隐（契约 §11.5：指针锁/玩手机时隐藏外壳环） */
  cursor(visible) { return this.post('cursor', { visible: !!visible }); }

  /** act1 → 外壳黑场转场（契约 §11.4：duration 秒 / hold 毫秒，数字不许改） */
  transition({ to = 'black', duration = 1.8, hold = 1200, next = 'act2' } = {}) {
    return this.post('transition', { to, duration, hold, next });
  }

  snapshot() {
    return { embedded: this.embedded, seq: this.seq, sent: this.sent, lastError: this.lastError };
  }
}

/**
 * 外壳消息路由器：把 preload/activate/pause 三个语义事件转成回调。
 * 回调缺失/抛错不影响其它回调（每个 try/catch 隔离）。
 */
export class ShellMessageRouter {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.received = 0;
    this.lastType = null;
    this._detach = null;
    this.log = [];
  }

  /** @returns {string|null} 识别到的 type（未识别 = null） */
  dispatch(data, source = null) {
    const msg = parseInbound(data);
    if (!msg) return null;
    this.received++;
    this.lastType = msg.type;
    if (this.log.length > 32) this.log.shift();
    const type = msg.type;
    // resume/mute/seek：外壳从不发；收到也只做幂等 no-op（契约 §11.2）
    if (type === 'resume') { this._call('onResume', msg.payload, 'shell'); return type; }
    if (type === 'mute') { this._call('onMute', msg.payload, 'shell'); return type; }
    if (type === 'seek') { this._call('onSeek', msg.payload, 'shell'); return type; }
    if (type === 'preload') { this._call('onPreload', msg.payload, 'shell'); return type; }
    if (type === 'activate') { this._call('onActivate', msg.payload, 'shell'); return type; }
    if (type === 'pause') { this._call('onPause', msg.payload, 'shell'); return type; }
    return type; // photo/orb:attach：本幕不处理，返回 type 便于诊断
  }

  _call(name, ...args) {
    const fn = this.handlers[name];
    if (typeof fn !== 'function') return false;
    try { fn(...args); return true; } catch (e) { (this.errors || (this.errors = [])).push(String(e)); return false; }
  }

  /**
   * 挂载到 window；只接受来自 (window | window.parent | 无 source) 的消息。
   * @returns 解绑函数
   */
  attach(win) {
    if (!win || typeof win.addEventListener !== 'function') return () => {};
    const onMessage = (ev) => {
      const src = ev && ev.source;
      // 允许：自己（测试注入）、父窗口（外壳）、无 source（部分合成事件）
      const okSource = !src || src === win || (win.parent && src === win.parent);
      if (!okSource) return;
      this.dispatch(ev.data, src);
    };
    win.addEventListener('message', onMessage);
    this._detach = () => { try { win.removeEventListener('message', onMessage); } catch (e) { /* noop */ } this._detach = null; };
    return this._detach;
  }

  detach() { if (this._detach) this._detach(); }

  snapshot() {
    return { received: this.received, lastType: this.lastType, errors: (this.errors || []).length };
  }
}
