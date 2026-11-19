// 把 React 手机 UI 挂进屏幕贴合层（.so-ui 容器）。
//
// 新组合根推荐显式注入数据面（不传也可以：ui/data.js 会回落到模块默认实现）：
//   const unmount = mountPhoneUI(screen.uiEl, { messages, clock });
// 返回 unmount()（App.dispose 用；重复调用安全）。
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { PhoneOS } from './PhoneOS.jsx';

export function mountPhoneUI(container, opts = {}) {
  if (!container) throw new Error('[phone-ui] mountPhoneUI: container missing');
  const root = createRoot(container);
  root.render(createElement(PhoneOS, {
    messages: opts.messages || null,
    clock: opts.clock || null,
  }));
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    try { root.unmount(); } catch (e) { /* 卸载失败不阻塞 App.dispose */ }
  };
}
