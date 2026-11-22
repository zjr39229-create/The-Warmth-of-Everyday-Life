// 手机交互唯一模型 · 单元测试（纯 node，无浏览器）
//
// Round4（2026-11-18）用户反馈 2/3/4：
//   ② 滚轮触发手机升降（WheelEvent 归一化 / 小 delta 累计 / 楼梯 ×1.7 / 抬起后保持 / pitch 不再驱动）；
//   ③ 消息到达改为"小幅向下停顿（-6.5°,0.65s）+ 未读未看期间缓慢下压（1°/s，上限 -14°，可抵抗，7s 停）"；
// Round5（2026-11-18）用户反馈 6 —— 手头配合：
//   ⑥ 滚轮 raise 量同步叠加额外低头增量（满抬 -8°），写 `player.extraPitch`；平滑（λ=10）、恢复归零、
//      不写 targetPitch/不锁输入（鼠标视角不受影响）、与消息注意力（targetPitch）互不冲突；
// 另保留契约：camShare（看手机时光标优先）/ 光标 clamp / 清晰度 / 姿态输出 / body.phone-handheld
//   唯一写者 / DOM 事件桥 / 鼠标拆分 / NaN 容错 / seek 确定性 / 热路径零分配。
import { test, check, eq, near, ok, between, report } from './_lib.mjs';
import {
  PhoneControl, PHONE, WHEEL, ATTENTION, DEG,
  wheelDeltaPx, wheelFullAmount, wheelTargetAmount, wheelHeadPitchRad,
  attentionNudgeDeg, attentionDriftDeg, attentionTargetPitchRad, attentionPulseOffsetRad,
  camShareAt, cursorLiftAt, cursorClamp, stillnessAt,
} from '../../src/phone/control.js';

const SENS = 0.0021;      // 与 src/player.js 的鼠标灵敏度一致
const DT = 1 / 60;
const RECT = { x: 100, y: 50, w: 300, h: 600 };
const deg = (d) => d * DEG;
const rad2deg = (r) => (r * 180) / Math.PI;

// ---------------------------------------------------------------------------
// 测试装置：stub player/input/world/messages/phone（与契约 §2/§5 同构）
// ---------------------------------------------------------------------------
function makeRig({ pitchDeg = -10, onStairs = false, rect = RECT, dom = null, subscribed = true } = {}) {
  const player = {
    pitch: pitchDeg * DEG,
    targetPitch: pitchDeg * DEG,
    pos: { x: 0, y: 0, z: 0 },
    feet: 0,
    vel: { x: 0, z: 0 },
    lookOverride: null,
    phoneIn: 0,
    speedScale: 1,
  };
  const input = {
    locked: true,
    enabled: true,
    keysEnabled: true,
    mouseDX: 0,
    mouseDY: 0,
    consumeMouse() {
      const d = { x: this.mouseDX, y: this.mouseDY };
      this.mouseDX = 0;
      this.mouseDY = 0;
      return d;
    },
  };
  const world = { on: onStairs, isOnStairs: () => world.on };
  const subs = new Set();
  let ctl = null;                              // Messages.push 用：把 stub t 对齐 control.time（模拟同一帧）
  const msgs = {
    unread: 0,
    seq: 0,
    t: 0,
    rebuilds: 1,
    lastPush: null,
    openGroup: null,
    subscribe(cb) { subs.add(cb); return () => subs.delete(cb); },
    /** 模拟 director 推一条消息：seq+1 / 设置 unread/lastPush 并通知订阅者 */
    push(kind, n = 1, groupId = 'g1') {
      this.seq += 1;
      this.t = ctl ? ctl.time : this.t;
      this.lastPush = { groupId, kind, text: 'x', from: 'A', id: groupId + '-m' + this.seq, ackable: kind === 'task' };
      this.unread = n;
      for (const cb of subs) cb();
    },
    ackAll() { this.unread = 0; for (const cb of subs) cb(); },
    ackOne() { if (this.unread > 0) this.unread -= 1; for (const cb of subs) cb(); },
  };
  const poseLog = [];
  const phone = {
    focusDistance: 0.17,
    setControlPose(p) { poseLog.push({ phoneIn: p.phoneIn, stairsSideAngle: p.stairsSideAngle }); },
  };
  const domCtx = dom || {};
  ctl = new PhoneControl({
    player, input, phone, messages: subscribed ? msgs : null, world,
    win: domCtx.win || null,
    doc: domCtx.doc || null,
  });
  if (rect) ctl.setScreenRect(rect);
  return { ctl, player, input, world, phone, msgs, poseLog, subs, dom: domCtx };
}

/** 与 app 每帧顺序一致：preUpdate → player.update（鼠标视角阻尼）→ postUpdate */
function step(rig, { dt = DT, dx = 0, dy = 0 } = {}) {
  rig.input.mouseDX += dx;
  rig.input.mouseDY += dy;
  rig.ctl.preUpdate(dt);
  const m = rig.input.consumeMouse();
  rig.player.targetPitch -= m.y * SENS;
  rig.player.targetPitch = Math.max(-1.5533, Math.min(1.5533, rig.player.targetPitch));
  const d = Math.min(dt, 0.05);
  const rate = 13.5 + (21 - 13.5) * Math.min(1, Math.abs(rig.player.targetPitch - rig.player.pitch) / 0.25);
  rig.player.pitch += (rig.player.targetPitch - rig.player.pitch) * (1 - Math.exp(-rate * d));
  rig.ctl.postUpdate(dt, rig.player);
}
function settle(rig, n = 60, dt = DT) { for (let i = 0; i < n; i++) step(rig, { dt }); }
/** 滚轮：向下（抬起）喂正累计量；px 为"抬起量"（正=下滚） */
function wheel(rig, px) { return rig.ctl.onWheelDelta(px); }
function setPitch(rig, degVal) { rig.player.pitch = deg(degVal); rig.player.targetPitch = deg(degVal); }
function snapshot(rig) { return rig.ctl.snapshot(); }
function nearby(a, b, label, eps = 1e-9) { return near(a, b, eps, label); }

// ---------------------------------------------------------------------------
// 假 DOM（body class / 事件桥 / wheel 监听用；不依赖浏览器）
// ---------------------------------------------------------------------------
function makeFakeDom({ element = null } = {}) {
  const listeners = [];
  const docListeners = [];
  const classes = new Set();
  class FakePointerEvent {
    constructor(type, init) { this.type = type; this.init = init; this.clientX = init.clientX; this.clientY = init.clientY; }
  }
  const win = {
    innerWidth: 1280, innerHeight: 720, parent: null, PointerEvent: FakePointerEvent,
    addEventListener(type, fn, opts) { listeners.push({ type, fn, opts }); },
    removeEventListener() {},
  };
  const body = {
    classList: {
      toggle(name, on) { if (on) classes.add(name); else classes.delete(name); return !!on; },
      contains(name) { return classes.has(name); },
    },
  };
  const doc = {
    body,
    addEventListener(type, fn) { docListeners.push({ type, fn }); },
    removeEventListener() {},
    elementFromPoint() { return element; },
  };
  const find = (type, capture) => listeners.find((l) => l.type === type && (capture === undefined ? true : l.opts === true));
  const findDoc = (type) => docListeners.find((l) => l.type === type);
  return { win, doc, classes, listeners, docListeners, find, findDoc };
}

// ===========================================================================
// 一、滚轮纯函数
// ===========================================================================
test('wheelDeltaPx：deltaMode 归一化（0=px / 1=行×16 / 2=页×100）+ NaN 安全', () => {
  eq(wheelDeltaPx(-120, 0), -120, 'mode0：像素原值');
  eq(wheelDeltaPx(-3, 1), -48, 'mode1：3 行 → 48px');
  eq(wheelDeltaPx(1, 2), 100, 'mode2：1 页 → 100px');
  eq(wheelDeltaPx(NaN, 0), 0, 'NaN deltaY → 0');
  eq(wheelDeltaPx(10, NaN), 10, '未知 deltaMode 按像素');
  ok(WHEEL.LINE_PX === 16 && WHEEL.PAGE_PX === 100, '归一化常量=16/100');
});

test('wheelFullAmount / wheelTargetAmount：平地 260、楼梯 ×1.7，目标线性', () => {
  near(wheelFullAmount(0), WHEEL.FULL_FLAT_PX, 1e-9, '平地完全抬起量 = 260px');
  near(wheelFullAmount(1), WHEEL.FULL_FLAT_PX * WHEEL.STAIRS_MULT, 1e-9, '楼梯 = 260×1.7=442px');
  between(WHEEL.STAIRS_MULT, 1.6, 1.8, '楼梯倍率在 1.6–1.8');
  near(wheelFullAmount(0.5), 260 * (1 + 0.7 * 0.5), 1e-9, 'stairsMix 插值');
  eq(wheelTargetAmount(0), 0, 'amount 0 → 0');
  eq(wheelTargetAmount(1), 1, 'amount 1 → 1');
  eq(wheelTargetAmount(0.42), 0.42, 'amount 线性映射');
  eq(wheelTargetAmount(NaN), 0, 'NaN → 0');
  // Round5【6】手头配合：滚轮量 → 额外低头 pitch（满抬 -8°，落在 -6~-10 区间）
  eq(wheelHeadPitchRad(0), 0, 'amount=0 → 低头增量 0');
  near(rad2deg(wheelHeadPitchRad(1)), WHEEL.HEAD_PITCH_DEG, 1e-9, '满抬 → HEAD_PITCH_DEG');
  between(WHEEL.HEAD_PITCH_DEG, -10, -6, '满抬低头增量在 -6°~-10° 区间');
  near(rad2deg(wheelHeadPitchRad(0.5)), WHEEL.HEAD_PITCH_DEG / 2, 1e-9, '半量 → 一半角度（线性）');
  ok(wheelHeadPitchRad(0.2) > wheelHeadPitchRad(0.8), '数量越大越低头（单调，负值更小）');
  eq(wheelHeadPitchRad(NaN), 0, 'NaN → 0');
  ok(wheelHeadPitchRad(5) === wheelHeadPitchRad(1), '超量 clamp 到满抬');
});

// ===========================================================================
// 二、滚轮驱动 phoneIn（class）
// ===========================================================================
test('滚轮上=抬起（小 delta 累计）：10px×26 次 → 平地完全抬起', () => {
  const rig = makeRig({ pitchDeg: -30 });   // pitch 故意低，证明不再由 pitch 驱动
  eq(rig.ctl.phoneIn, 0, '初始 phoneIn=0（不看 pitch）');
  for (let i = 0; i < 26; i++) {
    ok(wheel(rig, 10), `第 ${i + 1} 次小滚轮被累计`);
    settle(rig, 2);
  }
  settle(rig, 40);
  ok(rig.ctl.phoneIn > 0.99, `累计 260px → phoneIn=${rig.ctl.phoneIn.toFixed(3)}（完全抬起）`);
  const w = snapshot(rig).wheel;
  near(w.amount, 1, 1e-9, 'snapshot.wheel.amount=1');
  near(w.fullCurrent, 260, 1e-9, 'snapshot.wheel.fullCurrent=260（平地）');
  near(w.target, 1, 1e-9, 'snapshot.wheel.target=1');
  ok(w.events >= 26 && w.dir > 0, 'snapshot.wheel 暴露事件数/方向');
});

test('滚轮下=放下；抬起后保持（3s 不自动回落，pitch 自由变化）', () => {
  const rig = makeRig({ pitchDeg: -20 });
  wheel(rig, 260);
  settle(rig, 60);
  ok(rig.ctl.phoneIn > 0.99, '先抬满');
  // 抬起后保持：pitch 任意变化 / 时间流逝都不回落
  for (const p of [-60, -5, 20, -80]) { setPitch(rig, p); settle(rig, 30); }
  settle(rig, 120);
  ok(rig.ctl.phoneIn > 0.99, '抬起后保持：3s + 任意 pitch 变化 phoneIn 仍 >0.99（pitch 不驱动）');
  // 滚轮向下 → 放下
  wheel(rig, -130);
  settle(rig, 60);
  between(rig.ctl.phoneIn, 0.35, 0.65, `上滚 130px → phoneIn=${rig.ctl.phoneIn.toFixed(3)}（半放）`);
  wheel(rig, -200);
  settle(rig, 60);
  ok(rig.ctl.phoneIn < 0.01, '继续上滚 → 完全放下');
  ok(snapshot(rig).wheel.amount <= 0, 'snapshot.wheel.amount 被 clamp 到 0');
});

test('小 delta 噪声丢弃（<0.5px）+ 抬满前后 clamp', () => {
  const rig = makeRig({});
  eq(rig.ctl.onWheelDelta(0.3), false, '0.3px 噪声丢弃');
  eq(rig.ctl.onWheelDelta(-0.2), false, '-0.2px 噪声丢弃');
  eq(rig.ctl.onWheelDelta(0.5), true, '0.5px 计为有效（阈值边界）');
  rig.ctl.onWheelDelta(100000);
  eq(rig.ctl.wheelAmount, 1, '累计量上限 clamp 到 1（多滚不溢出）');
  settle(rig, 60);
  ok(rig.ctl.phoneIn > 0.99, '超量滚动 → 完全抬起');
});

// ===========================================================================
test('Round5【6】手头配合：滚轮抬起叠加低头增量 player.extraPitch（满抬 -8°，平滑/可恢复/不动 targetPitch）', () => {
  const rig = makeRig({ pitchDeg: -20 });
  settle(rig, 5);
  eq(rig.player.extraPitch, 0, '初始 extraPitch=0（control 每帧写，未滚轮时不低头）');
  // 半程：130px = 一半 raise 量 → 约 -4°
  wheel(rig, 130);
  settle(rig, 60);
  const half = rad2deg(rig.player.extraPitch);
  between(half, -5, -3, `半量 → extraPitch=${half.toFixed(2)}°（≈ -4°）`);
  ok(Number.isFinite(rig.player.targetPitch), 'targetPitch 仍有限');
  const sHalf = snapshot(rig).wheel;
  near(sHalf.headPitchDeg, half, 1e-9, 'snapshot.wheel.headPitchDeg = player.extraPitch');
  near(sHalf.headPitchTargetDeg, WHEEL.HEAD_PITCH_DEG / 2, 0.2, 'snapshot.wheel.headPitchTargetDeg 半量目标');
  // 满抬：约 -8°，且在 -6~-10 区间
  wheel(rig, 130);
  settle(rig, 90);
  const full = rad2deg(rig.player.extraPitch);
  between(full, -10, -6, `满抬 → extraPitch=${full.toFixed(2)}° ∈ [-10,-6]`);
  ok(full < half, '滚轮量越大 → 低头越多（单调）');
  ok(rig.ctl.phoneIn > 0.99, '同时 phoneIn 已满抬起');
  // 平滑：新 rig 一次滚到满，单帧不应突跳到满角度
  const rig2 = makeRig({ pitchDeg: -20 });
  wheel(rig2, 260);
  step(rig2);
  const firstFrame = Math.abs(rig2.player.extraPitch);
  ok(firstFrame > 0 && firstFrame < Math.abs(WHEEL.HEAD_PITCH_DEG) * DEG * 0.35,
    `平滑无突变：首帧 only ${rad2deg(rig2.player.extraPitch).toFixed(2)}°（< 35% 满量）`);
  settle(rig2, 60);
  ok(Math.abs(Math.abs(rig2.player.extraPitch) - Math.abs(WHEEL.HEAD_PITCH_DEG) * DEG) < 0.2 * DEG,
    '平滑收敛到满量 -8°');
  // 不改 targetPitch（只叠加，不锁输入）：滚轮前后 targetPitch 不变
  const rig3 = makeRig({ pitchDeg: -20 });
  settle(rig3, 5);
  const tp0 = rig3.player.targetPitch;
  wheel(rig3, 260);
  settle(rig3, 60);
  near(rig3.player.targetPitch, tp0, 1e-12, '滚轮不写 targetPitch（普通鼠标视角不受影响）');
  // 不锁输入：普通鼠标低头（手机放下时）照常生效；抬满时鼠标垂直给光标是 camShare 契约，非 extraPitch 锁
  const rig4 = makeRig({ pitchDeg: -20 });
  settle(rig4, 5);
  const tp4 = rig4.player.targetPitch;
  step(rig4, { dy: 120 });                    // 手机放下 → 普通鼠标低头
  ok(rig4.player.targetPitch < tp4 - 0.1, '普通鼠标低头照常生效（手机放下时，targetPitch 变小）');
  eq(rig4.player.extraPitch, 0, '未滚轮时 extraPitch 不干扰视角');
  wheel(rig4, 260);
  settle(rig4, 60);
  eq(rig4.player.lookOverride, null, '滚轮抬起后仍不锁输入（lookOverride=null）');
  eq(rig4.input.locked, true, 'pointer lock 不变');
  // 滚轮向下恢复 → 增量平滑归零，手机放下
  wheel(rig3, -260);
  settle(rig3, 90);
  ok(rig3.ctl.phoneIn < 0.01, '滚轮恢复 → 手机放下');
  near(rig3.player.extraPitch, 0, 1e-4, '滚轮恢复 → extraPitch 平滑回 0');
  near(snapshot(rig3).wheel.headPitchDeg, 0, 1e-6, 'snapshot.wheel.headPitchDeg 回 0');
  // seek / dispose 也清零（唯一写者收尾）
  wheel(rig3, 260);
  settle(rig3, 60);
  rig3.ctl.seek(3);
  eq(rig3.player.extraPitch, 0, 'seek 后 extraPitch=0（确定性）');
  wheel(rig3, 260);
  settle(rig3, 60);
  rig3.ctl.dispose();
  eq(rig3.player.extraPitch, 0, 'dispose 后 extraPitch=0（不留旧低头增量）');
});

test('楼梯上下文：同样抬起需要更多滚轮量（×1.7）；抬起后保持不回落', () => {
  const flat = makeRig({ onStairs: false });
  flat.ctl.onWheelDelta(260);
  settle(flat, 60);
  ok(flat.ctl.phoneIn > 0.99, '平地 260px → 完全抬起');
  const stair = makeRig({ onStairs: true });
  settle(stair, 60);                          // stairsMix→1
  near(stair.ctl.wheelAmount, 0, 1e-9, '初始累计量 0');
  stair.ctl.onWheelDelta(260);
  settle(stair, 60);
  between(stair.ctl.phoneIn, 0.55, 0.62, `楼梯 260px → phoneIn≈0.588（1.7× 才满）`);
  near(snapshot(stair).wheel.fullCurrent, 442, 0.5, '楼梯完全抬起量≈442px');
  stair.ctl.onWheelDelta(182);               // 补到 ≈442
  settle(stair, 60);
  ok(stair.ctl.phoneIn > 0.99, '楼梯补足 442px → 完全抬起');
  // 从平地抬满后走上楼梯：累计量保持 → 手机保持抬起（不自动回落）
  const walk = makeRig({ onStairs: false });
  walk.ctl.onWheelDelta(260);
  settle(walk, 60);
  walk.world.on = true;
  settle(walk, 120);
  ok(walk.ctl.stairsMix > 0.99, '已进入楼梯上下文');
  ok(walk.ctl.phoneIn > 0.99, '抬起后保持：上楼梯不自动回落（需要滚轮向下才放）');
  ok(snapshot(walk).raised === true, 'snapshot.raised=true');
});

test('WheelEvent 桥：window 监听、preventDefault、deltaMode 归一、ctrlKey 捏合忽略', () => {
  const dom = makeFakeDom();
  const rig = makeRig({ dom });
  const onWheel = dom.find('wheel');
  ok(!!onWheel && onWheel.opts && onWheel.opts.passive === false, 'window 上注册 wheel（passive:false 才能 preventDefault）');
  let prevented = 0;
  const ev = (patch) => ({
    deltaY: 100, deltaMode: 0, ctrlKey: false,
    preventDefault() { prevented++; },
    ...patch,
  });
  onWheel.fn(ev({}));
  eq(prevented, 1, '滚轮 preventDefault（禁页面滚动）');
  near(rig.ctl.wheelAmount, 100 / 260, 1e-9, 'mode0 +100px 计入 100/260');
  onWheel.fn(ev({ deltaY: 3, deltaMode: 1 }));
  near(rig.ctl.wheelAmount, (100 + 48) / 260, 1e-9, 'mode1 3 行 = 48px');
  const beforePinch = rig.ctl.wheelAmount;
  onWheel.fn(ev({ deltaY: 100, deltaMode: 0, ctrlKey: true }));
  eq(rig.ctl.wheelAmount, beforePinch, 'ctrlKey（触控板捏合缩放）不升降手机');
  eq(prevented, 3, '捏合仍 preventDefault（禁浏览器缩放）');
  // 开局前（input.enabled=false）不响应升降
  rig.input.enabled = false;
  const beforeGated = rig.ctl.wheelAmount;
  onWheel.fn(ev({ deltaY: 100 }));
  eq(rig.ctl.wheelAmount, beforeGated, '启动层阶段不响应滚轮升降');
});

// ===========================================================================
// 三、camShare / 光标 / 输出契约（沿用 Round3）
// ===========================================================================
test('camShareAt：看手机时光标优先（无相机 floor）+ 顶部区交还相机', () => {
  eq(camShareAt(1, 0, 0).y, 0, '举满 + 光标中部 → camShareY=0（垂直鼠标全给光标）');
  near(camShareAt(1, 0, 1).y, 1, 1e-12, '光标顶部 → camShareY=1');
  eq(camShareAt(0, 0, 0).y, 1, '手机放下 → camShareY=1（正常视角）');
  near(camShareAt(0.5, 0, 0).y, 0.5, 1e-12, '半抬 → 0.5');
  near(camShareAt(1, 0, 0).x, 0.10, 1e-12, '水平份额下限 0.10');
  const bad = camShareAt(NaN, NaN, NaN);
  ok(Number.isFinite(bad.x) && Number.isFinite(bad.y), 'NaN 输入有限');
  const out = { x: 0, y: 0 };
  ok(camShareAt(0.5, 0, 0, out) === out, '支持预分配 out');
});

test('光标 clamp / 清晰度 / 姿态输出 / snapshot 字段', () => {
  near(cursorLiftAt(0), 1, 1e-9, '顶部 lift=1');
  near(cursorLiftAt(0.2), 0, 1e-9, '中部 lift=0');
  const c = { x: 9999, y: -9999 };
  cursorClamp(c, RECT, c);
  ok(c.x === 400 && c.y === 50, '光标 clamp 到屏幕矩形');
  near(stillnessAt(0), 1, 1e-9, '静止度 1');
  near(stillnessAt(2), 0, 1e-9, '静止度 0');

  const rig = makeRig({ pitchDeg: -40 });
  wheel(rig, 260);
  settle(rig, 60);
  const s = snapshot(rig);
  ok(s.phoneIn > 0.99, 'phoneIn 由滚轮抬满');
  ok(s.clarityPhone > 0.99 && s.clarityBg < 0.01, '平地清晰度由 phoneIn 决定');
  near(s.phoneOpacity, 1, 0.02, '不透明度≈1');
  eq(s.cursorMode, 'screen', '光标可见');
  ok(s.cursorAlpha > 0.98, 'cursorAlpha≈1');
  const required = ['phoneIn', 'camShareX', 'camShareY', 'stairsMix', 'stairsSideAngle', 'cursorMode',
    'cursor', 'cursorAlpha', 'phoneOpacity', 'clarityPhone', 'clarityBg', 'dofFocus', 'dofStrength',
    'onStairs', 'context', 'wheel', 'attention', 'raised', 'handheld'];
  eq(required.filter((k) => !(k in s)).length, 0, 'snapshot 含全部契约字段（含 wheel/attention）');
  eq(JSON.stringify(JSON.parse(JSON.stringify(s))), JSON.stringify(s), 'snapshot 可 JSON 往返');
  near(s.stairsMix, 0, 1e-9, '平地 stairsMix=0');
  near(rad2deg(s.stairsSideAngle), 0, 1e-9, '平地右偏 0');
  // 楼梯右偏字段语义不变（+22°*stairsMix）
  rig.world.on = true;
  settle(rig, 120);
  nearby(rad2deg(rig.ctl.stairsSideAngle), 22, '楼梯 stairsSideAngle=+22°（契约字段）', 0.5);
});

test('鼠标拆分：相机份写回 input / 光标份留在 control（举满时垂直全给光标）', () => {
  const rig = makeRig({ pitchDeg: -20 });
  wheel(rig, 260);
  settle(rig, 100);                            // 收敛到精确 1（1e-4 吸附）
  const cursor0 = { x: rig.ctl.cursor.x, y: rig.ctl.cursor.y };
  rig.input.mouseDX = 10;
  rig.input.mouseDY = -20;
  const returned = rig.ctl.preUpdate(DT);
  ok(returned === rig.ctl.camShare, 'preUpdate 返回 camShare');
  const camX = rig.ctl.camShare.x, camY = rig.ctl.camShare.y;
  near(rig.input.mouseDX, 10 * camX, 1e-9, '相机份 DX 回写 input');
  near(rig.input.mouseDY, -20 * camY, 1e-9, '相机份 DY 回写 input（举满时 camY=0）');
  ok(camY === 0, '举满中部 camShareY=0');
  rig.ctl.postUpdate(DT, rig.player);
  near(Math.abs(rig.ctl.cursor.y - cursor0.y), 20, 1e-9, '垂直鼠标全给光标（移动 20px）');
});

// ===========================================================================
// 四、消息注意力（Round4 用户反馈 3）
// ===========================================================================
test('注意力纯函数：停顿 -6.5°/0.65s，之后 1°/s 下压，上限 -14°', () => {
  eq(attentionNudgeDeg(0), 0, '起始停顿权重 0');
  near(attentionNudgeDeg(ATTENTION.NUDGE_SEC), 1, 1e-9, '0.65s 停顿权重到 1');
  near(attentionNudgeDeg(1), 1, 1e-9, '停顿之后保持 1（已完成的位移）');
  near(attentionDriftDeg(0), 0, 1e-9, '停顿期间无持续下压');
  near(attentionDriftDeg(1.65), 1.0, 1e-6, '停顿后 1s → 1°');
  near(ATTENTION.NUDGE_DEG, -6.5, 1e-9, '停顿角度 -6.5°（-5~-8 区间）');
  between(ATTENTION.NUDGE_SEC, 0.5, 0.8, '停顿时长 0.5–0.8s');
  between(ATTENTION.DRIFT_DEG_PER_SEC, 0.8, 1.2, '缓慢下压 0.8–1.2°/s');
  between(ATTENTION.CAP_DEG, -14.5, -13.5, '总俯角上限约 -14°');
  // 目标：只向下、不高于起始、不低于 -14°
  const p0 = deg(-5);
  near(rad2deg(attentionTargetPitchRad(p0, 0)), -5, 1e-6, 't=0 不下压');
  const after = rad2deg(attentionTargetPitchRad(p0, ATTENTION.NUDGE_SEC));
  near(after, -11.5, 0.1, '停顿完成 → 起始 -5° 再下压 6.5°');
  const late = rad2deg(attentionTargetPitchRad(p0, 4));
  ok(late <= -14 + 1e-9 && late >= -14.5, `长时间 → 压到上限 -14°（实际 ${late.toFixed(2)}）`);
  const deep = rad2deg(attentionTargetPitchRad(deg(-20), 3));
  eq(deep, -20, '起始已经比 -14° 更低 → 不上抬（保持 -20°）');
  ok(attentionTargetPitchRad(deg(-5), 6) <= attentionTargetPitchRad(deg(-5), 2), '随时间单调向下');
  // Round14【7】：任意消息弱脉冲（-2.5°，0.5s 下压并回弹）
  eq(attentionPulseOffsetRad(0), 0, '弱脉冲 t=0 不下压');
  const pulseMid = rad2deg(attentionPulseOffsetRad(ATTENTION.PULSE_SEC * 0.35));
  between(pulseMid, -3.0, -2.0, `弱脉冲峰值 ${pulseMid.toFixed(2)}° ∈ [-3,-2]（比 task -6.5° 轻）`);
  eq(rad2deg(attentionPulseOffsetRad(ATTENTION.PULSE_SEC)), 0, '弱脉冲结束回到 0');
  ok(attentionPulseOffsetRad(0.8) === 0, '超时无残留');
  between(ATTENTION.PULSE_SEC, 0.3, 0.8, '弱脉冲时长 0.3–0.8s');
  between(ATTENTION.PULSE_WEAK_STRENGTH, 0.3, 0.8, '非 task ripple 强度较弱（0.3–0.8）');
});

test('注意力 class：新 task 消息 → 小幅下压（-5~-8°，0.65s），不锁输入', () => {
  const rig = makeRig({ pitchDeg: -2, subscribed: true });
  settle(rig, 10);
  const p0 = rad2deg(rig.player.pitch);
  rig.msgs.push('task', 1, 'g1');
  ok(rig.ctl.snapshot().attention.active === true, '新 task 消息触发注意力');
  settle(rig, 45);                            // 0.75s（停顿完成 + 少量漂移）
  const p1 = rad2deg(rig.player.pitch + rig.player.extraPitch);
  const drop = p0 - p1;
  ok(drop >= 5 && drop <= 12, `到达停顿后下压 ${drop.toFixed(1)}° ∈ [5,12]（-6.5° + 少量持续下压）`);
  eq(rig.player.lookOverride, null, '不锁输入（lookOverride=null）');
  eq(rig.input.locked, true, 'pointer lock 不变');
  near(rig.player.targetPitch, -2 * DEG, 1e-10, '提示不能改写玩家的瞄准角度');
  step(rig, { dy: -4 });
  const manual = rig.player.targetPitch;
  settle(rig, 30);
  eq(rig.ctl.snapshot().attention.active, false, '轻微转头也立即交还控制权');
  near(rig.player.targetPitch, manual, 1e-10, '停止鼠标输入后不会被拉回提示角');
  for (let i = 0; i < 20; i++) step(rig, { dy: 2 });
  ok(rig.player.targetPitch < manual - 0.02, '放下手机状态下的小幅向下输入仍全部累计');
});

test('注意力 class：缓慢下压不破 -14° 上限；7s 后停止；手机抬起即停止', () => {
  const rig = makeRig({ pitchDeg: -2, subscribed: true });
  settle(rig, 5);
  rig.msgs.push('task', 1, 'g1');
  settle(rig, 60 * 7 + 30);                   // 7.5s
  ok(rad2deg(rig.player.pitch) >= ATTENTION.CAP_DEG - 0.5, `7.5s 内 pitch=${rad2deg(rig.player.pitch).toFixed(1)}° 不低于 -14.5°`);
  eq(rig.ctl.snapshot().attention.active, false, '7s 后注意力停止');

  const rig2 = makeRig({ pitchDeg: -2, subscribed: true });
  settle(rig2, 5);
  rig2.msgs.push('task', 1, 'g1');
  settle(rig2, 20);
  ok(rig2.ctl.snapshot().attention.active === true, '注意力进行中');
  wheel(rig2, 260);                           // 玩家滚轮抬起手机
  settle(rig2, 60);
  ok(rig2.ctl.phoneIn > 0.99, '手机已抬起');
  eq(rig2.ctl.snapshot().attention.active, false, '手机完全抬起 → 注意力停止');
  eq(rig2.ctl.snapshot().pullActive, false, '兼容字段 pullActive 同步');

  // 未读清零/进入会话 → 停止
  const rig3 = makeRig({ pitchDeg: -2, subscribed: true });
  settle(rig3, 5);
  rig3.msgs.push('task', 1, 'g1');
  settle(rig3, 10);
  rig3.msgs.ackAll();
  settle(rig3, 5);
  eq(rig3.ctl.snapshot().attention.active, false, '未读清零 → 注意力停止');
});

test('Round14【7】任意新消息（task/story/noise）都触发 ripple 事件 lastMessagePulse', () => {
  const rig = makeRig({ pitchDeg: -2, subscribed: true });
  settle(rig, 5);
  eq(snapshot(rig).lastMessagePulse, null, '无消息时 lastMessagePulse=null');
  eq(rig.ctl.lastMessagePulse.id, 0, 'id 初始 0');

  rig.msgs.push('task', 1, 'g1');
  let p = snapshot(rig).lastMessagePulse;
  ok(!!p && p.id === 1, '第 1 条 task → pulse id=1');
  eq(p.kind, 'task', 'kind=task');
  near(p.strength, 1, 1e-9, 'task ripple strength=1');
  eq(rig.ctl.lastMessagePulse.id, 1, '只读 getter 同步（预分配对象）');

  settle(rig, 10);
  rig.msgs.ackAll();                            // ack 不是到达：不产生新 pulse
  eq(snapshot(rig).lastMessagePulse.id, 1, 'ack 不触发新 pulse');
  rig.msgs.ackOne();

  rig.msgs.push('story', 1, 'f1');              // story（"我"的台词/过场）
  p = snapshot(rig).lastMessagePulse;
  ok(p.id === 2 && p.kind === 'story', 'story 消息也触发 pulse（id=2）');
  between(p.strength, 0.3, 0.8, 'story ripple 强度弱（<1）');

  rig.msgs.push('noise', 0, 'f1');              // noise（林小雨静默消息）
  p = snapshot(rig).lastMessagePulse;
  ok(p.id === 3 && p.kind === 'noise', 'noise 消息也触发 pulse（id=3）');
  eq(rig.msgs.unread, 0, 'noise 不增加 unread（debuff 语义不变）');
  near(p.strength, ATTENTION.PULSE_WEAK_STRENGTH, 1e-9, 'noise ripple 用弱强度');
});

test('注意力 class：noise/story 弱脉冲轻微低头（-2~-3°），0.5s 内恢复且不动 targetPitch', () => {
  const rig = makeRig({ pitchDeg: -2, subscribed: true });
  settle(rig, 5);
  const pitch0 = rig.player.targetPitch;
  const extra0 = rig.player.extraPitch;
  rig.msgs.push('noise', 0, 'f1');
  ok(rig.ctl.snapshot().attention.active === true, 'noise 触发注意力（弱脉冲）');
  eq(rig.ctl.snapshot().attention.weak, true, 'attention.weak=true（非 task 强提示）');
  // 0.25s 左右到峰值
  settle(rig, 15);
  const drop = rad2deg((pitch0 + extra0) - (rig.player.pitch + rig.player.extraPitch));
  between(drop, 0.6, 3.2, `弱脉冲低头 ${drop.toFixed(2)}°（-2.5° 量级，不打扰）`);
  near(rig.player.targetPitch, pitch0, 1e-10, '弱脉冲不改写玩家的瞄准角度 targetPitch');
  eq(rig.player.lookOverride, null, '不锁输入');
  // 0.5s 后恢复并结束
  settle(rig, 40);
  eq(rig.ctl.snapshot().attention.active, false, '弱脉冲 0.5s 后自动结束');
  near(rig.player.extraPitch, 0, 0.02, 'extraPitch 回落到 0（无残留低头）');
  eq(rig.ctl.snapshot().lastMessagePulse.kind, 'noise', 'ripple 事件保留可读');
});

// ===========================================================================
// 五、Bug1 点击前提 + 鲁棒性
test('seek/重建不触发消息到达事件（seq 对齐），seek 后新消息仍触发', () => {
  const rig = makeRig({ pitchDeg: -2, subscribed: true });
  settle(rig, 5);
  rig.msgs.push('noise', 0, 'f1');
  eq(rig.ctl.snapshot().lastMessagePulse.id, 1, '先来一条 noise → pulse id=1');
  // 模拟 messages.seek 重建：rebuild 代数 +1、seq 跳变，notify 一次
  rig.msgs.rebuilds += 1;
  rig.msgs.seq = 3;
  rig.msgs.t = 10;
  rig.msgs.lastPush = { groupId: 'g1', kind: 'task', text: 'r', from: 'A', id: 'g1-m3', ackable: true };
  for (const cb of rig.subs) cb();
  rig.ctl.seek(10);
  eq(rig.ctl.snapshot().lastMessagePulse.id, 1, 'seek/重建不产生新 ripple');
  eq(rig.ctl.snapshot().attention.active, false, 'seek 清空注意力');
  // seek 后新消息照常触发
  rig.msgs.push('task', 1, 'g1');
  ok(rig.ctl.snapshot().lastMessagePulse.id === 2, 'seek 后新消息 pulse 正常 +1');
});

test('snapshot 暴露 lastMessagePulse/attention（app/post 只读接口）', () => {
  const rig = makeRig({ pitchDeg: -2, subscribed: true });
  settle(rig, 5);
  rig.msgs.push('task', 1, 'g1');
  const s = snapshot(rig);
  ok(s.lastMessagePulse && s.lastMessagePulse.id === 1, 'snapshot.lastMessagePulse 可读');
  ok(Number.isFinite(s.lastMessagePulse.at) && typeof s.lastMessagePulse.kind === 'string', 'pulse 字段有限/可序列化');
  // render-visual R14 定稿契约：post.setMessagePulse 直接消费这些字段（app 每帧原样转发）
  const pulseKeys = ['id', 'at', 'kind', 'groupId', 'strength'];
  eq(pulseKeys.filter((k) => !(k in s.lastMessagePulse)).length, 0,
    'lastMessagePulse 字段满足 render 契约 {id,at,kind,groupId,strength}');
  ok(rig.ctl.lastMessagePulse && rig.ctl.lastMessagePulse.id === 1 && typeof rig.ctl.lastMessagePulse.strength === 'number',
    'getter 供 app 逐帧读取（id/strength 可用）');
  ok(s.attention && s.attention.active === true && s.attention.kind === 'task' && s.attention.weak === false,
    'snapshot.attention 反映当前提示（task 强提示）');
  eq(JSON.stringify(JSON.parse(JSON.stringify(s))), JSON.stringify(s), 'snapshot（含 pulse）可 JSON 往返');
});

// ===========================================================================
test('Bug1 body.phone-handheld：举满时加 class、锁丢失移除、dispose 移除', () => {
  const dom = makeFakeDom();
  const rig = makeRig({ dom });
  wheel(rig, 260);
  settle(rig, 60);
  ok(dom.classes.has('phone-handheld'), '举满 → body.phone-handheld（.so-ui 可命中）');
  eq(snapshot(rig).handheld, true, 'snapshot.handheld=true');
  rig.input.locked = false;
  const lockHandler = dom.findDoc('pointerlockchange');
  ok(typeof lockHandler?.fn === 'function', '注册 pointerlockchange');
  lockHandler.fn();
  ok(!dom.classes.has('phone-handheld'), '锁丢失立即移除 class');
  rig.input.locked = true;
  settle(rig, 10);
  ok(dom.classes.has('phone-handheld'), '重新锁定 + 手机仍抬起 → class 恢复');
  rig.ctl.dispose();
  ok(!dom.classes.has('phone-handheld'), 'dispose 移除 class');
});

test('DOM 事件桥仍工作：合成 pointerdown/up + click；吞真实 pointer', () => {
  const dispatched = [];
  const el = {
    closest(sel) { return sel.split(',').some((part) => ['.so-ui', 'button'].includes(part.trim())) ? this : null; },
    click() { dispatched.push({ type: 'click' }); },
    setPointerCapture() {},
    dispatchEvent(ev) { dispatched.push({ type: 'event', kind: ev.type }); return true; },
  };
  const dom = makeFakeDom({ element: el });
  const rig = makeRig({ dom });
  wheel(rig, 260);
  settle(rig, 60);
  const down = dom.find('mousedown');
  ok(!!down && !!dom.find('mouseup'), '事件桥已安装');
  down.fn({ button: 0, preventDefault() {} });
  dom.find('mouseup').fn({ button: 0 });
  step(rig);
  eq(dispatched.filter((d) => d.type === 'event' && d.kind === 'pointerdown').length, 1, '合成 pointerdown');
  eq(dispatched.filter((d) => d.type === 'event' && d.kind === 'pointerup').length, 1, '合成 pointerup');
  eq(dispatched.filter((d) => d.type === 'click').length, 1, '合成 click 命中真实元素');
  down.fn({ button: 0, preventDefault() {} });
  dom.doc.elementFromPoint = () => ({ ...el });
  dom.find('mouseup').fn({ button: 0 });
  step(rig);
  eq(dispatched.filter((d) => d.type === 'click').length, 1, '松手落在不同按钮时不合成 click');
  let stopped = 0;
  dom.find('pointerdown').fn({ __act1Synthetic: false, stopImmediatePropagation() { stopped++; } });
  eq(stopped, 1, '吞真实 pointer');
});

test('NaN / seek：滚轮累计量确定性清零；重复 seek 同快照', () => {
  const rig = makeRig({ pitchDeg: -20 });
  wheel(rig, 200);
  settle(rig, 30);
  const s1 = rig.ctl.seek(3.5);
  const s2 = rig.ctl.seek(3.5);
  eq(JSON.stringify(s1), JSON.stringify(s2), 'seek(3.5) 两次快照逐字段一致');
  eq(rig.ctl.wheelAmount, 0, 'seek 后滚轮累计量清零（用户输入不可重建）');
  eq(rig.ctl.phoneIn, 0, 'seek 后 phoneIn=0（确定性状态）');
  eq(rig.ctl.time, 3.5, 'seek 后 time=t');
  // NaN 输入不污染输出
  rig.player.pitch = NaN;
  rig.player.targetPitch = NaN;
  rig.ctl.onWheelDelta(NaN);
  rig.input.mouseDX = NaN;
  rig.input.mouseDY = Infinity;
  for (let i = 0; i < 10; i++) step(rig, { dt: NaN });
  const s = snapshot(rig);
  let allFinite = true;
  for (const k of ['phoneIn', 'camShareX', 'camShareY', 'stairsMix', 'stairsSideAngle', 'cursorAlpha',
    'phoneOpacity', 'clarityPhone', 'clarityBg', 'dofStrength']) {
    if (!Number.isFinite(s[k])) allFinite = false;
  }
  ok(allFinite, 'NaN/Infinity 输入后输出全字段有限');
  ok(Number.isFinite(s.wheel.amount) && Number.isFinite(s.attention.elapsed), 'wheel/attention 快照有限');
});

test('电影握持：反转滚轮保留抬放速度，进入阅读范围才低头换焦', () => {
  const rig = makeRig({ pitchDeg: 0 });
  rig.player.cinematicMotion = true;
  rig.ctl.wheelAmount = 1;
  step(rig, { dt: 0.05 });
  ok(rig.ctl.phoneIn > 0.25 && rig.ctl.phoneIn < 0.35, '抬手先起动');
  near(rig.ctl.dofStrength, 0.005, 1e-10, '抬起初段仍对焦环境');
  const previous = rig.ctl.phoneIn;
  const velocity = rig.ctl._raiseVelocity;
  rig.ctl.wheelAmount = 0;
  step(rig, { dt: 0.001 });
  near((rig.ctl.phoneIn - previous) / 0.001, velocity, 0.35, '滚轮掉头时位置和速度连续');
  settle(rig, 50);
  near(rig.ctl.phoneIn, 0, 1e-3, '放下后回到休息姿态');
  rig.ctl.wheelAmount = 1;
  settle(rig, 55);
  ok(rig.ctl.dofStrength > 0.020, '稳定阅读时换近焦');
  near(rig.player.extraPitch, deg(-8), 1e-3, '读屏时低头角到位');
  near(rig.player.targetPitch, 0, 1e-9, '手头配合与鼠标视角目标独立');
});

// ===========================================================================
report();
