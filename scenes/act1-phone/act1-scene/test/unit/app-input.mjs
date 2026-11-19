// 单元测试：input.js（输入门禁 / pointer lock 自愈 / 零分配 consumeMouse / 无 Q/E）
import { test, check, eq, report, ok } from './_lib.mjs';
import { Input } from '../../src/input.js';

function makeTarget() {
  const listeners = {};
  return {
    listeners,
    addEventListener(t, fn) { (listeners[t] || (listeners[t] = [])).push(fn); },
    removeEventListener() {},
    dispatch(t, ev = {}) { for (const fn of listeners[t] || []) fn(ev); return ev; },
  };
}

function makeCanvas() {
  const c = makeTarget();
  c.lockRequests = [];
  c.requestPointerLock = (opts) => { c.lockRequests.push(opts); return { catch() {} }; };
  return c;
}

function makeDoc() {
  const d = makeTarget();
  d.body = makeTarget();
  d.body.classList = { add() {}, remove() {}, toggle() {} };
  d.pointerLockElement = null;
  return d;
}

function setup() {
  const win = makeTarget();
  const doc = makeDoc();
  const canvas = makeCanvas();
  const input = new Input(canvas, { win, doc });
  return { win, doc, canvas, input };
}

test('初始状态：keys 空 / enabled=false / keysEnabled=false / locked=false', () => {
  const { input } = setup();
  ok(input.keys instanceof Set, 'keys 是 Set（fullflow/WALK 依赖）');
  eq(input.keys.size, 0);
  eq(input.enabled, false);
  eq(input.keysEnabled, false);
  eq(input.locked, false);
  eq(input.mouseDX, 0);
  eq(input.mouseDY, 0);
});

test('键盘门禁：keysEnabled=false 时按键不进入 keys（加载/过场期不可走）', () => {
  const { win, input } = setup();
  win.dispatch('keydown', { code: 'KeyW', preventDefault() {} });
  eq(input.keys.has('KeyW'), false, '未解禁不收集按键');
  input.keysEnabled = true;
  win.dispatch('keydown', { code: 'KeyW', preventDefault() {} });
  eq(input.keys.has('KeyW'), true);
  eq(input.down('KeyW'), true);
  input.keysEnabled = false;
  eq(input.down('KeyW'), false, 'down 也受 keysEnabled 门禁');
  input.keysEnabled = true;
  win.dispatch('keyup', { code: 'KeyW' });
  eq(input.keys.has('KeyW'), false, 'keyup 移除');
});

test('方向键/Space/Tab 预置 preventDefault；Escape 不收集；无 Q/E 特殊逻辑', () => {
  const { win, input } = setup();
  input.keysEnabled = true;
  const prevented = [];
  for (const code of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab', 'KeyQ', 'KeyE', 'Escape']) {
    win.dispatch('keydown', { code, preventDefault: () => prevented.push(code) });
  }
  eq(prevented.join(','), 'ArrowUp,ArrowDown,ArrowLeft,ArrowRight,Space,Tab', '只有方向键/Space/Tab 被 preventDefault');
  eq(input.keys.has('Escape'), false, 'Escape 不收集');
  eq(input.keys.has('KeyQ'), true, 'Q/E 只是普通键（本幕无特殊语义）');
  eq(input.keys.has('KeyE'), true);
});

test('blur 清空按键（切窗口不粘键）', () => {
  const { win, input } = setup();
  input.keysEnabled = true;
  win.dispatch('keydown', { code: 'KeyW', preventDefault() {} });
  win.dispatch('blur', {});
  eq(input.keys.size, 0);
});

test('鼠标：未锁定不积累；锁定后积累 movementX/Y', () => {
  const { doc, canvas, input } = setup();
  doc.dispatch('mousemove', { movementX: 10, movementY: 5 });
  eq(input.mouseDX, 0, '未锁定时不读鼠标');
  doc.pointerLockElement = canvas;
  doc.dispatch('pointerlockchange', {});
  eq(input.locked, true);
  doc.dispatch('mousemove', { movementX: 10, movementY: 5 });
  doc.dispatch('mousemove', { movementX: 2, movementY: -3 });
  eq(input.mouseDX, 12);
  eq(input.mouseDY, 2);
});

test('consumeMouse：返回复用对象（零分配）、读走清零', () => {
  const { doc, canvas, input } = setup();
  doc.pointerLockElement = canvas;
  doc.dispatch('pointerlockchange', {});
  doc.dispatch('mousemove', { movementX: 7, movementY: 9 });
  const a = input.consumeMouse();
  eq(a.x, 7);
  eq(a.y, 9);
  eq(input.mouseDX, 0);
  const b = input.consumeMouse();
  eq(a, b, '同一对象（热路径零分配）');
  eq(b.x, 0);
  doc.dispatch('mousemove', { movementX: -4, movementY: 1 });
  const c = input.consumeMouse();
  eq(c.x, -4);
  eq(c.y, 1);
});

test('pointerlockchange：locked 同步 + onFirstInteract 只一次 + onLockChange 每次', () => {
  const { doc, canvas, input } = setup();
  let first = 0, changes = [];
  input.onFirstInteract = () => first++;
  input.onLockChange = (v) => changes.push(v);
  doc.pointerLockElement = canvas;
  doc.dispatch('pointerlockchange', {});
  eq(input.locked, true);
  eq(first, 1);
  doc.dispatch('pointerlockchange', {});
  eq(first, 1, 'onFirstInteract 只一次');
  doc.pointerLockElement = null;
  doc.dispatch('pointerlockchange', {});
  eq(input.locked, false);
  eq(changes.join(','), 'true,true,false', '锁状态每次变化都通知 UI');
});

test('lock 门禁：enabled=false 不请求；enabled=true 请求（Promise 拒绝被吞）', () => {
  const { canvas, input } = setup();
  input.enabled = false;
  eq(input.lock(), false);
  eq(canvas.lockRequests.length, 0);
  input.enabled = true;
  eq(input.lock(), true);
  eq(canvas.lockRequests.length, 1);
  eq(typeof canvas.lockRequests[0], 'object', '优先 unadjustedMovement');
});

test('丢锁自愈：enabled && !locked 时点击画面重新请求（节流）', () => {
  const { doc, canvas, input } = setup();
  input.enabled = true;
  doc.dispatch('click', {});
  eq(canvas.lockRequests.length, 1, '点击自愈');
  doc.dispatch('click', {});
  eq(canvas.lockRequests.length, 1, '120ms 内节流（避免重复请求）');
  doc.pointerLockElement = canvas;
  doc.dispatch('pointerlockchange', {});
  doc.dispatch('click', {});
  eq(canvas.lockRequests.length, 1, '已锁定后点击不再请求');
});

test('snapshot 可序列化', () => {
  const { doc, canvas, input } = setup();
  input.enabled = true;
  input.keysEnabled = true;
  doc.pointerLockElement = canvas;
  doc.dispatch('pointerlockchange', {});
  doc.dispatch('mousemove', { movementX: 3, movementY: 4 });
  const s = input.snapshot();
  eq(typeof JSON.stringify(s), 'string');
  eq(s.locked, true);
  eq(s.enabled, true);
  eq(s.keysEnabled, true);
  eq(s.mouse.x, 3);
  eq(s.mouse.y, 4);
});

report();
