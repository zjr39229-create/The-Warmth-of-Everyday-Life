// 极简事件总线。音频、UI、调试都挂在这里，避免各处硬改。
const handlers = new Map();

export function on(name, fn) {
  if (!handlers.has(name)) handlers.set(name, new Set());
  handlers.get(name).add(fn);
  return () => handlers.get(name).delete(fn);   // 返回取消订阅
}

export function emit(name, payload) {
  const set = handlers.get(name);
  if (!set) return;
  for (const fn of [...set]) {
    try { fn(payload); } catch (e) { console.error('[bus]', name, e); }
  }
}

export const EVENTS = {
  FOCUS_ENTER: 'focus:enter',
  FOCUS_EXIT: 'focus:exit',
  BITE: 'bite',            // {index, total}
  CLARITY: 'clarity',      // {value, step}
  ENDING_BEGIN: 'ending:begin',
  ENDING_DONE: 'ending:done',
  READY: 'ready',
};
