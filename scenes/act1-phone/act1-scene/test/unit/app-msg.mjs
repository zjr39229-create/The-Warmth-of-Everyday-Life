// 单元测试：app/msg.js（外壳消息协议 —— preload/activate/pause 语义与信封形状）
import { test, check, eq, near, report, ok } from './_lib.mjs';
import {
  ACT, PROTOCOL_VERSION, isShellEnvelope, parseInbound, makeEnvelope,
  PostPort, ShellMessageRouter,
} from '../../src/app/msg.js';

function fakeTarget() {
  const got = [];
  return { got, postMessage(env, origin) { got.push({ env, origin }); } };
}

test('信封形状：{v:1,act:"act1",seq递增,type,payload}', () => {
  const port = new PostPort({ target: fakeTarget() });
  port.post('cursor', { visible: false });
  port.post('transition', { to: 'black', duration: 1.8, hold: 1200, next: 'act2' });
  const got = port.target.got;
  eq(got.length, 2);
  const [a, b] = got.map((g) => g.env);
  eq(a.v, PROTOCOL_VERSION, 'v=1');
  eq(a.act, ACT, 'act=act1');
  eq(a.seq, 1, 'seq 从 1 开始');
  eq(b.seq, 2, 'seq 单调 +1');
  eq(a.type, 'cursor');
  eq(a.payload.visible, false);
  eq(b.payload.duration, 1.8, 'duration 秒');
  eq(b.payload.hold, 1200, 'hold 毫秒');
  eq(b.payload.next, 'act2');
  eq(got[0].origin, '*', 'targetOrigin=*');
});

test('PostPort：standalone（无 parent）时不投递但计数安全', () => {
  const port = new PostPort({ target: null });
  eq(port.embedded, false);
  eq(port.post('audio', {}), false, '无 target 返回 false');
  eq(port.seq, 1, 'seq 仍然递增（形状一致）');
  eq(PostPort.resolveTarget({ parent: null }), null);
  const self = { postMessage() {} };
  self.parent = self;
  eq(PostPort.resolveTarget(self), null, 'parent===self 视为 standalone');
  const parent = { postMessage() {} };
  eq(PostPort.resolveTarget({ parent }), parent, 'parent 存在时返回 parent');
});

test('parseInbound：只认 {v:1,type:string}，未知/他幕/坏数据静默丢弃', () => {
  const ok = { v: 1, type: 'activate', payload: { x: 1 } };
  eq(parseInbound(ok).type, 'activate');
  eq(parseInbound(ok).payload.x, 1);
  eq(parseInbound({ v: 2, type: 'activate' }), null, 'v!=1 丢弃');
  eq(parseInbound({ type: 'activate' }), null, '无 v 丢弃');
  eq(parseInbound({ v: 1, type: 123 }), null, 'type 非字符串丢弃');
  eq(parseInbound(null), null);
  eq(parseInbound('activate'), null);
  eq(parseInbound({ v: 1, type: 'nope' }), null, '未知 type 丢弃');
  eq(parseInbound({ v: 1, type: 'activate', act: 'act2' }), null, '他幕消息丢弃');
  eq(parseInbound({ v: 1, type: 'activate', act: 'act1' }).type, 'activate');
  eq(parseInbound({ v: 1, type: 'preload' }).payload.constructor, Object, 'payload 缺省补空对象');
});

test('Router：preload/activate/pause 三个语义事件按顺序分发（外壳真实顺序）', () => {
  const calls = [];
  const r = new ShellMessageRouter({
    onPreload: () => calls.push('preload'),
    onActivate: () => calls.push('activate'),
    onPause: () => calls.push('pause'),
  });
  r.dispatch({ v: 1, type: 'preload' });
  r.dispatch({ v: 1, type: 'activate' });
  r.dispatch({ v: 1, type: 'pause' });
  eq(calls.join(','), 'preload,activate,pause');
  eq(r.received, 3);
  eq(r.lastType, 'pause');
});

test('Router：resume/mute/seek 是幂等 no-op（外壳从不发，但发了不能崩）', () => {
  const seen = [];
  const r = new ShellMessageRouter({
    onResume: () => seen.push('resume'),
    onMute: () => seen.push('mute'),
    onSeek: () => seen.push('seek'),
  });
  r.dispatch({ v: 1, type: 'resume' });
  r.dispatch({ v: 1, type: 'mute' });
  r.dispatch({ v: 1, type: 'seek' });
  eq(seen.join(','), 'resume,mute,seek');
  eq(r.dispatch({ v: 1, type: 'photo' }), 'photo', 'photo 被识别但不处理');
  eq(r.dispatch({ v: 1, type: 'unknown' }), null, '未知 type 返回 null');
});

test('Router：单个回调抛错不影响后续/其它回调', () => {
  let after = 0;
  const r = new ShellMessageRouter({
    onPreload: () => { throw new Error('boom'); },
    onActivate: () => { after++; },
    onPause: () => { after++; },
  });
  r.dispatch({ v: 1, type: 'preload' });
  r.dispatch({ v: 1, type: 'activate' });
  r.dispatch({ v: 1, type: 'pause' });
  eq(after, 2, '坏回调被隔离');
  eq(r.errors.length, 1, '错误被记录');
});

test('Router.attach：只接受本窗口/父窗口来源（fragment 注入/测试注入安全）', () => {
  const handlers = { onActivate: () => (handlers.n = (handlers.n || 0) + 1) };
  const r = new ShellMessageRouter(handlers);
  const listeners = [];
  const win = {
    parent: null,
    addEventListener: (t, fn) => { if (t === 'message') listeners.push(fn); },
    removeEventListener: () => {},
  };
  const detach = r.attach(win);
  eq(listeners.length, 1, '挂了 message 监听');
  const ev = (data, source) => ({ data, source });
  listeners[0](ev({ v: 1, type: 'activate' }, win));         // 自己（测试注入）
  eq(handlers.n, 1);
  listeners[0](ev({ v: 1, type: 'activate' }, null));        // 无 source（合成事件）
  eq(handlers.n, 2);
  listeners[0](ev({ v: 1, type: 'activate' }, {}));          // 陌生 source → 丢弃
  eq(handlers.n, 2);
  detach();
});

test('makeEnvelope / isShellEnvelope 边界', () => {
  const e = makeEnvelope('pause', undefined, 7);
  eq(e.v, 1);
  eq(e.act, 'act1');
  eq(e.seq, 7);
  eq(Object.keys(e.payload).length, 0, 'payload 缺省 {}');
  eq(isShellEnvelope(e), true);
  eq(isShellEnvelope({ v: 1 }), false);
  eq(isShellEnvelope({ v: 1, type: 'x', act: 'act2' }), true, 'isShellEnvelope 不看 act');
});

test('cursor/transition 语义（契约 §11.4/§11.5 数字不能改）', () => {
  const port = new PostPort({ target: fakeTarget() });
  port.cursor(true);
  port.transition({ next: 'act2' });
  const got = port.target.got.map((g) => g.env);
  eq(got[0].type, 'cursor');
  eq(got[0].payload.visible, true);
  eq(got[1].type, 'transition');
  eq(got[1].payload.to, 'black');
  eq(got[1].payload.duration, 1.8);
  eq(got[1].payload.hold, 1200);
  eq(got[1].payload.next, 'act2');
  eq(typeof got[1].payload.duration, 'number', 'duration 必须是数字');
  near(got[1].payload.duration * 1000, 1800, 1e-9, '归一化后 1800ms');
});

report();
