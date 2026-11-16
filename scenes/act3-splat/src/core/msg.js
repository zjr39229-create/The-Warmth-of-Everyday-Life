// 外壳消息协议（契约 v0.1 §4）：信封 {v,type,act,seq,payload}
// 只在 iframe 里且父窗口同源时发送；独立打开时全部降级为本地日志。
import { DEBUG } from './params.js';

const ACT = 'act3';
let seq = 0;
const log = [];

export function inShell() {
  try {
    return window.parent && window.parent !== window;
  } catch (e) {
    return false;
  }
}

export function post(type, payload = {}) {
  const msg = { v: 1, type, act: ACT, seq: ++seq, payload };
  log.push({ t: performance.now(), type, payload });
  if (log.length > 120) log.shift();
  if (!inShell()) {
    if (DEBUG.hud) console.log('[msg:local]', type, payload);
    return false;
  }
  try {
    window.parent.postMessage(msg, '*');
    return true;
  } catch (e) {
    console.warn('[msg] postMessage 失败', e);
    return false;
  }
}

export const sendReady = (assetBytes) => post('ready', { assetBytes });
export const sendProgress = (p) => post('progress', { p: Math.max(0, Math.min(1, p)) });
export const sendInput = (locked) => post('input', { locked: !!locked });
export const sendEnd = () => post('end', {});
export const sendOrbSpawn = (x, y, extra = {}) => post('orb:spawn', { x, y, space: 'screen', scale: 1, ...extra });
export const sendOrbProject = (x, y) => post('orb:project', { x, y });
export const sendOrbHide = () => post('orb:hide', {});
export const sendOrbFlyTo = (x, y, duration, extra = {}) => post('orb:flyTo', { x, y, duration, ...extra });

export function onMessage(fn) {
  window.addEventListener('message', (ev) => {
    const d = ev.data;
    if (!d || d.v !== 1 || typeof d.type !== 'string') return;
    fn(d.type, d.payload || {});
  });
}

export function messages() {
  return log.slice();
}

/** 调试：把消息历史挂到 window（shell-e2e 断言用） */
export function installDebug() {
  window.__act3Messages = messages;
}
