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
  // 交互时间锁（见 scene/interact.js）：{ id, leftMs, lockMs, perItemMs }
  // 用途：外壳想给"手太快了"一点反馈（抖一下准星白环 / 播一声轻响）时挂在这里；
  // 不挂也没有任何副作用 —— 锁本身是"看不见的门"，只影响能不能聚焦/触发。
  INTERACT_LOCK: 'interact:lock',
  INTERACT_READY: 'interact:ready',
};
