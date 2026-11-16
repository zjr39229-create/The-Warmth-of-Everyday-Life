// 极简事件总线：音频事件点（audio:*）与内部事件都走这里。
const handlers = new Map();

export function on(name, fn) {
  if (!handlers.has(name)) handlers.set(name, new Set());
  handlers.get(name).add(fn);
  return () => off(name, fn);
}

export function off(name, fn) {
  const set = handlers.get(name);
  if (set) set.delete(fn);
}

export function emit(name, payload) {
  const set = handlers.get(name);
  if (!set) return;
  for (const fn of set) {
    try {
      fn(payload);
    } catch (e) {
      console.error('[bus]', name, e);
    }
  }
}

// 音频事件集中登记（lead 按 docs/音频清单-v0.1.md 接线；本幕只 emit 不播放）
export const AUDIO = {
  ENTER: 'audio:enter',
  BUBBLE: 'audio:bubble',
  BUZZ: 'audio:buzz',
  TYPING: 'audio:typing',
  SEND: 'audio:send',
  PHONE_DOWN: 'audio:phoneDown',
  TITLE: 'audio:title',
  ORB: 'audio:orb',
};
