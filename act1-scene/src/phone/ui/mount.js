// 把 React 挂进屏幕贴合层。
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { PhoneOS } from './PhoneOS.jsx';

export function mountPhoneUI(container) {
  const root = createRoot(container);
  root.render(createElement(PhoneOS));
  return () => root.unmount();
}
