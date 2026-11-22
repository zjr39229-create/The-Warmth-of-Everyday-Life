// 第一幕 · 手机交互唯一模型（PhoneControl）—— 单一真相源 / 单一裁决点
//
// 职责
//   把「滚轮累计量 + 楼梯上下文 + 虚拟光标位置 + 新消息注意力」翻译成每帧唯一一组输出：
//   phoneIn / 控制权份额(camShare) / 手机姿态角 / 光标 / 不透明度 / 清晰度 / DOF 参数。
//   全程 pointer lock + 自绘虚拟光标 + DOM 事件桥（合成 pointer/click、吞真实 pointer）。
//   不负责：消息调度（director/scenario）、手机 3D 渲染（phone/device）、DOM 屏幕贴合（phone/screen）。
//
// Round4（2026-11-18）用户反馈 2/3/4（本模块负责）：
//   2) 手机抬起/放下改为**滚轮触发**（触控板兼容）：WheelEvent 在 window 上、本模块是唯一写者；
//      deltaMode 归一化 0=px / 1=行×16 / 2=页×100；滚轮下=抬起、上=放下；触控板小 delta 只需累计
//      （<0.5px 视为噪声丢弃；累计量本身是连续的）；忽略 deltaX；始终 preventDefault（禁页面滚动/缩放）。
//      楼梯上下文"低头保护保持"=同样抬起需要更多滚轮量（×1.7，全抬量 260px→442px），抬起后保持，
//      不自动回落（除非滚轮向下）。**pitch 不再驱动 phoneIn**（相机视角自由）；phoneIn 仍是连续 0..1
//      （开 λ=8 / 关 λ=10 平滑），清晰度/光标/姿态/DOF 契约不变。
//   3) 新 task/story 消息到达：不再完全低头抬起手机；改为"小幅向下停顿 + 未读未看期间的缓慢下压"：
//      停顿 6.5°/0.65s 平滑；之后持续 ~1.0°/s 向下速度，总俯角上限 -14°，可被鼠标抵抗；
//      手机完全抬起（phoneIn≥0.9）/ 未读清零 / 进入该会话 / 7s 后停止；绝不锁输入。
//   4) 林小雨消息普通化由 scenario.js 落到 kind='noise'（本模块只按 task/story 触发注意力，noise 静默）。
//
// Round5（2026-11-18）用户反馈 6 —— 滚轮与低头配合（手和头一起动）：
//   · 滚轮抬起量 wheelAmount 同时驱动一个**额外低头 pitch 增量**：满抬 -8°（-6°~-10° 区间），
//     线性随 raise 量、再经 HEAD_RATE(λ=10) 平滑；写入 `player.extraPitch`（rad，负=低头），
//     由 core-integration 在相机 pitch 合成处叠加（`this.pitch + extraPitch + …`）。
//   · 滚轮向上恢复 → 增量平滑回 0（手机放下时 extraPitch=0）；只叠加、不写 targetPitch、不锁输入，
//     鼠标普通低头/转视角完全不受影响；与消息注意力（写 targetPitch 的缓慢下压）互不冲突。
//   · snapshot().wheel 暴露 `headPitchDeg` / `headPitchTargetDeg`。
//
// Round14（2026-11-22）用户反馈：
//   5) 计组群 g3 助教 seed 消息可左滑「收到」由 messages store 的 `ackable` 数据面负责
//      （content.js 声明 ackable:true；本模块不参与）。
//   7) **任意**新消息（task/story/noise）到达都触发一次轻量提示：轻微低头（task 保持原 -6.5° 注意力；
//      story/noise 用更弱的 -2.5°/0.5s 回弹脉冲）+ 一个只读 ripple 事件 `lastMessagePulse`
//      （预分配对象，id 单调递增；app/post 每帧比对该 id 即触发一次 ripple，不新增 DOM/订阅）。
//      手机已完全抬起（phoneIn≥0.9）时只记录 pulse、不低头（不打扰正在看手机的人）。
//
// 接口
//   纯函数（node 可测、无 DOM、无状态）：
//     wheelDeltaPx(deltaY, deltaMode)   归一化到 CSS px（0=px/1=行×16/2=页×100）
//     wheelFullAmount(stairsMix)        完全抬起所需累计 px（平地 260 / 楼梯 ×1.7）
//     wheelTargetAmount(amount)         累计量 → 目标 phoneIn（0..1 线性）
//     wheelHeadPitchRad(amount)         累计量 → 额外低头 pitch（rad；满抬 -8°）
//     attentionNudgeDeg(sinceSec)       消息到达停顿权重 0..1（0.65s 平滑）
//     attentionDriftDeg(sinceSec)       停顿之后的持续下压角（deg，≥0）
//     attentionTargetPitchRad(p0, sec)  注意力目标 pitch（只向下、不高于起始、不低于 -14°）
//     attentionPulseOffsetRad(sinceSec) 任意消息的弱脉冲低头增量（rad，0.5s 内平滑下压并回弹）
//     cursorLiftAt / camShareAt / cursorClamp / stillnessAt  （沿用 Round3 契约）
//     camShareAt: y = clamp(max(1-phoneIn, cursorLift))，x = clamp(max(1-phoneIn, 0.10))
//   类：
//     new PhoneControl({ player, input, phone, messages, world, win, doc })
//     control.preUpdate(dt)              // 顶部收敛 + 算 camShare + 唯一鼠标拆分点
//     control.postUpdate(dt, player)     // 光标 / phoneIn 唯一裁决点 / 注意力 / 输出 / 唯一写入口
//     control.pullAttention({hold})      // director 过场 cue → 同一条"小幅向下停顿"（幂等+冷却；不锁输入）
//     control.lastMessagePulse           // 只读：{id,at,kind,groupId,strength}；id 每次新消息 +1（app/post 触发 ripple）
//     control.onWheelDelta(deltaPx, raw) // WheelEvent 入口（_installBridge 调；deltaPx 已归一化）
//     control.seek(t) / snapshot() / applySnapshot(phone) / setScreenRect(rect) / dispose()
//
// 不变量
//   1. 每帧必须收敛的量（stairsMix / 静止度 / 光标 / phoneIn / 注意力计时）在固定路径更新，
//      **任何 early-return 之前**；keysEnabled=false（trip 期）时 phoneIn/光标仍推进，绝不冻结。
//   2. phoneIn 唯一裁决点 = postUpdate 的 `_updatePhoneIn`，输入 = 滚轮累计量 wheelAmount；
//      pitch 不再参与 phoneIn（seek 后 wheel 清零，确定性重建）。
//   3. 滚轮是**唯一**写 wheelAmount 的入口（window WheelEvent + 测试 API），其它模块只读 snapshot.wheel。
//   4. 鼠标拆分只有一个裁决点（preUpdate）：相机份回写 input.mouseDX/DY，光标份留在本模块；
//      player.update 只做 `consumeMouse()*sens`，不得再乘 camShare。
//   5. 可见状态只有一个写入口：postUpdate → pose → applySnapshot(phone)；device/screen 只读。
//   6. `body.phone-handheld` 只有一个写者（本模块）；锁丢失/dispose 必须移除。
//   7. 所有输出容错：NaN/Infinity 回到安全值；热路径零分配（pose/camShare/cursor 预分配）。
//
// 调试开关：无 URL 回退开关（禁止双实现/回退分支）；调试只经 window.__TEST.phoneControl + snapshot()。

import { clamp, clamp01, smoothstep, lerp, damp, finite } from '../core/math.js';

export const DEG = Math.PI / 180;

// ---------------------------------------------------------------------------
// 滚轮交互参数（唯一真相）
// ---------------------------------------------------------------------------
export const WHEEL = Object.freeze({
  /** deltaMode 归一化：1 = 行 ×16px；2 = 页 ×100px（与常见浏览器一致） */
  LINE_PX: 16,
  PAGE_PX: 100,
  /** 单次归一化 delta 小于该值视为触控板噪声，不累计（更小的抖动丢弃） */
  MIN_DELTA: 0.5,
  /** 平地"完全抬起"所需累计滚轮量（px） */
  FULL_FLAT_PX: 260,
  /** 楼梯上下文完整抬起所需量的倍率（1.6–1.8 取 1.7）：低头保护 "保持" 更省力、抬起更费 */
  STAIRS_MULT: 1.7,
  /** phoneIn 平滑速率（1/s）：抬 λ=8（τ≈0.125s）/ 放 λ=10（τ≈0.1s，响应滚轮不拖沓） */
  RAISE_RATE: 8.0,
  LOWER_RATE: 10.0,
  /** 收敛到目标 1e-4 内直接吸附 */
  SNAP: 1e-4,
  /**
   * Round5【6】手头配合：滚轮抬起时叠加的额外低头 pitch（满抬角度，负=低头）。
   * -6°~-10° 区间取 -8°；按 wheel raise 量线性、再经 HEAD_RATE 平滑，写入 player.extraPitch
   * （core-integration 在相机 pitch 合成处叠加；只是叠加，不锁输入/不改 targetPitch）。
   */
  HEAD_PITCH_DEG: -8,
  /** extraPitch 平滑速率（1/s，τ≈0.1s）：滚轮恢复时平滑回 0，不突变 */
  HEAD_RATE: 10.0,
});

// ---------------------------------------------------------------------------
// 消息注意力参数（唯一真相；只施加"小幅向下停顿 + 缓慢下压"，不锁输入）
// ---------------------------------------------------------------------------
export const ATTENTION = Object.freeze({
  /** 到达停顿的向下角度（-5~-8° 取 -6.5°） */
  NUDGE_DEG: -6.5,
  /** 停顿平滑时长（0.5–0.8s 取 0.65s） */
  NUDGE_SEC: 0.65,
  /** 未读未看期间持续向下速度（0.8–1.2°/s 取 1.0°/s） */
  DRIFT_DEG_PER_SEC: 1.0,
  /** 总俯角上限（不得低于 -14°） */
  CAP_DEG: -14,
  /** 持续时长上限（6–8s 取 7s） */
  MAX_SEC: 7,
  /** 连发消息冷却（不叠加） */
  COOLDOWN_SEC: 1.2,
  /** 向目标阻尼的速率（1/s）：0.65s 内实际压低 ~6.5°，同时玩家鼠标轻松可抵抗 */
  RATE: 6.0,
  // ---- Round14【7】：任意消息（含 story/noise）的弱脉冲低头 + ripple 事件 ----
  /** 弱脉冲低头幅度（story/noise；比 task 的 -6.5° 更轻，弱、不打扰） */
  PULSE_DEG: -2.5,
  /** 弱脉冲时长：0.5s 内平滑下压并回弹（不进入持续漂移） */
  PULSE_SEC: 0.5,
  /** ripple 事件强度（0..1；task=1，其它=该值；render/post 可再乘自身增益） */
  PULSE_WEAK_STRENGTH: 0.55,
});

export const PHONE = Object.freeze({
  /** 楼梯上手机向右偏的角度（规格 B：约 20–25° 向右；符号/语义是契约字段，不要在交互层改） */
  stairsSide: 22 * DEG,
  /** 水平方向：看手机时也至少留给相机 10% 的份额（滑聊天几乎全给光标） */
  camXMin: 0.10,
  /** 看手机时走路自然放慢：speedScale = 1 - speedDrop*phoneIn */
  speedDrop: 0.45,
});

export const CURSOR = Object.freeze({
  /** 光标在屏幕顶部 10% 以内时，垂直控制权连续交还相机（1=全给相机） */
  topZone: 0.10,
  /** 初始/回拉结束后把光标放在屏幕 60% 高度 */
  restX: 0.50,
  restY: 0.60,
  /** 光标可见性曲线：phoneIn 0.05 → 0，0.50 → 1 */
  alphaStart: 0.05,
  alphaSpan: 0.45,
  /** 触发屏内拖动所需的实际屏幕位移。 */
  dragPx: 6,
});

export const CLARITY = Object.freeze({
  /** 速度低于该值算"站立不动"（楼梯上由静止决定手机/背景谁清晰） */
  stillSpeed: 0.35,
  /** 判定窗口半宽：0.25–0.45 m/s 之间平滑过渡 */
  stillBand: 0.10,
  /** 静止度/其它平滑量的指数趋近速率 */
  rate: 8.0,
});

export const RATES = Object.freeze({
  /** stairsMix 指数趋近速率（~0.35s 收敛） */
  stairsMix: 10,
  /** 离开楼梯后最迟多久强制归零（结构性防卡死） */
  stairsOffResetSec: 0.42,
  /** 静止度平滑 */
  stillness: 8,
});

export const BRIDGE = Object.freeze({
  /** 合成事件的命中根：光标必须落在 DOM 屏幕层内才桥接 */
  root: '.so-ui',
  /** 合成 click 的命中目标（真实元素或最近可点击祖先；绝不回退到 .so-ui 根节点） */
  actionable: 'button, .qq-item, .qq-swipe-act, [data-clickable], .qq-search, .qq-topbar',
  /** 合成事件私有标记（真实 pointer 事件吞掉时不吞自己） */
  marker: '__act1Synthetic',
});

// ---------------------------------------------------------------------------
// 纯函数
// ---------------------------------------------------------------------------

/** 滚轮 delta 归一化到 CSS px：0=像素 / 1=行×16 / 2=页×100；非数字回 0 */
export function wheelDeltaPx(deltaY, deltaMode) {
  const d = finite(deltaY, 0);
  const mode = finite(deltaMode, 0);
  if (mode === 1) return d * WHEEL.LINE_PX;
  if (mode === 2) return d * WHEEL.PAGE_PX;
  return d;
}

/** 完全抬起所需累计滚轮量：平地 FULL_FLAT_PX；楼梯 ×(1 + 0.7*stairsMix)（≈1.7×） */
export function wheelFullAmount(stairsMix) {
  const sm = clamp01(finite(stairsMix, 0));
  return WHEEL.FULL_FLAT_PX * (1 + (WHEEL.STAIRS_MULT - 1) * sm);
}

/** 累计滚轮量 → 目标 phoneIn（0..1 线性；抬起后保持 = 累计量保持） */
export function wheelTargetAmount(amount) {
  return clamp01(finite(amount, 0));
}

/**
 * 累计滚轮量 → 额外低头 pitch（rad，负=低头）：满抬 = HEAD_PITCH_DEG（-8°），随 raise 量线性。
 * 这是"手和头配合"的头部增量，由 control 平滑后写入 player.extraPitch（相机 pitch 合成处叠加）。
 */
export function wheelHeadPitchRad(amount) {
  return WHEEL.HEAD_PITCH_DEG * DEG * clamp01(finite(amount, 0));
}

/** 消息到达停顿权重 0..1：0→1 在 nudgeSec 内平滑完成 */
export function attentionNudgeDeg(sinceSec, nudgeSec = ATTENTION.NUDGE_SEC) {
  const el = Math.max(0, finite(sinceSec, 0));
  const dur = Math.max(1e-3, finite(nudgeSec, ATTENTION.NUDGE_SEC));
  return smoothstep(0, dur, Math.min(el, dur));
}

/** 停顿之后的持续下压角（deg，≥0，随时间线性增加） */
export function attentionDriftDeg(sinceSec) {
  const el = Math.max(0, finite(sinceSec, 0) - ATTENTION.NUDGE_SEC);
  return ATTENTION.DRIFT_DEG_PER_SEC * el;
}

/**
 * 注意力目标 pitch（rad，纯函数）：只向下压、不高于起始 pitch、且不低于 CAP_DEG(-14°)。
 * 起始 pitch 已经比 -14° 更低时不做任何上抬（min 保护）。
 */
export function attentionTargetPitchRad(pitch0Rad, sinceSec) {
  const p0 = finite(pitch0Rad, 0);
  const nudge = ATTENTION.NUDGE_DEG * attentionNudgeDeg(sinceSec);            // 负值 0→-6.5
  const drift = -attentionDriftDeg(sinceSec);                                 // 负值，持续下压
  const p0Deg = p0 / DEG;
  const targetDeg = Math.max(ATTENTION.CAP_DEG, p0Deg + nudge + drift);
  return Math.min(p0, targetDeg * DEG);
}

/**
 * 任意消息（story/noise）的弱脉冲低头增量（rad，≤0）：0.5s 内平滑下压到 PULSE_DEG 再回弹到 0。
 * 只叠加在 player.extraPitch 上（不写 targetPitch），玩家鼠标一动即撤销（_splitMouse）。
 */
export function attentionPulseOffsetRad(sinceSec) {
  const el = Math.max(0, finite(sinceSec, 0));
  const dur = ATTENTION.PULSE_SEC;
  if (el >= dur) return 0;
  const attack = dur * 0.35;
  const k = el < attack ? smoothstep(0, attack, el) : 1 - smoothstep(attack, dur, el);
  return ATTENTION.PULSE_DEG * DEG * clamp01(k);
}

/**
 * 光标位置（屏幕归一化 y，0=屏幕顶部）→ 光标抬头权 0..1。
 * 光标在顶部 10% 内：1（垂直鼠标全给相机，继续上推=抬头）；离开该区：0。
 */
export function cursorLiftAt(cursorCy, topZone = CURSOR.topZone) {
  const zone = Math.max(1e-3, finite(topZone, CURSOR.topZone));
  const cy = clamp01(finite(cursorCy, 1));
  return clamp01(1 - smoothstep(0, zone, cy));
}

/**
 * 控制权份额（**看手机时光标优先**）：
 *   y = clamp(max(1-phoneIn, cursorLift), 0, 1)   // 无相机保底 floor
 *   x = clamp(max(1-phoneIn, 0.10), 0, 1)         // 水平契约不变
 * 手机举满且光标在屏内非顶部区时，垂直鼠标 100% 给光标（不带动抬头）；
 * 光标推到屏幕顶部时 cursorLift→1，垂直控制权连续交还相机；手机放下自然回到 1。
 * @param {object} [out] 预分配输出对象（热路径零分配）
 */
export function camShareAt(phoneIn, stairsMix, cursorLift, out) {
  const pi = clamp01(finite(phoneIn, 0));
  const lift = clamp01(finite(cursorLift, 0));
  const y = clamp01(Math.max(1 - pi, lift));
  const x = clamp01(Math.max(1 - pi, PHONE.camXMin));
  if (out) {
    out.x = x;
    out.y = y;
    return out;
  }
  return { x, y };
}

/** 光标钳制到手机屏幕矩形内；非法矩形/NaN 一律保持上个有限值。原地写 out（默认 cursor）。 */
export function cursorClamp(cursor, rect, out) {
  const o = out || cursor || { x: 0, y: 0 };
  const cx = finite(o.x, 0);
  const cy = finite(o.y, 0);
  if (!rect) { o.x = cx; o.y = cy; return o; }
  const x = finite(rect.x, 0), y = finite(rect.y, 0);
  const w = finite(rect.w, 0), h = finite(rect.h, 0);
  if (!(w > 1e-3 && h > 1e-3)) { o.x = cx; o.y = cy; return o; }
  o.x = clamp(cx, x, x + w);
  o.y = clamp(cy, y, y + h);
  return o;
}

/** 速度 → 静止度 0..1（0.25 m/s 以下=1，0.45 以上=0，中间平滑） */
export function stillnessAt(speed) {
  const v = Math.max(0, finite(speed, 0));
  const lo = CLARITY.stillSpeed - CLARITY.stillBand;
  const hi = CLARITY.stillSpeed + CLARITY.stillBand;
  return clamp01(1 - smoothstep(lo, hi, v));
}

// ---------------------------------------------------------------------------
// 模块级预分配（热路径零分配）
// ---------------------------------------------------------------------------
const _NO_MOUSE = Object.freeze({ x: 0, y: 0 });

// ---------------------------------------------------------------------------
// PhoneControl
// ---------------------------------------------------------------------------
export class PhoneControl {
  /**
   * @param {object} opts
   * @param {object} [opts.player]   玩家（只读 pitch/pos/feet/vel；写 targetPitch/phoneIn/speedScale 仅手感派生）
   * @param {object} [opts.input]    输入（需要 locked / enabled / consumeMouse() / mouseDX / mouseDY）
   * @param {object} [opts.phone]    手机视觉层（可选，需实现 setControlPose(pose) 或每帧读 control.pose）
   * @param {object} [opts.messages] 消息 store（订阅新消息 → 注意力；不调度剧情）
   * @param {object} [opts.world]    世界（只用 isOnStairs(x,z,feet) —— 楼梯上下文唯一来源）
   * @param {object} [opts.win] / [opts.doc]  测试注入（默认全局 window/document）
   */
  constructor(opts = {}) {
    this.player = opts.player || null;
    this.input = opts.input || null;
    this.phone = opts.phone || null;
    this.messages = opts.messages || null;
    this.world = opts.world || null;
    this._win = opts.win || (typeof window !== 'undefined' ? window : null);
    this._doc = opts.doc || (typeof document !== 'undefined' ? document : null);
    this.embedded = !!(this._win && this._win.parent && this._win.parent !== this._win);

    // ---- 输出（预分配，device/screen 只读）----
    this.camShare = { x: 1, y: 1 };
    this.cursor = { x: 0, y: 0 };
    this.pose = {
      phoneIn: 0,
      camShareX: 1,
      camShareY: 1,
      stairsMix: 0,
      stairsSideAngle: 0,
      cursorMode: 'hidden',
      cursor: this.cursor,
      cursorAlpha: 0,
      edgeHint: 0,
      phoneOpacity: 0.15,
      clarityPhone: 0,
      clarityBg: 1,
      dofFocus: null,
      dofStrength: 0.005,
      onStairs: false,
      context: 'flat',
    };

    // ---- 状态 ----
    this.time = 0;              // 演出内计时（帧 dt 累加；seek 可重建；墙钟等待归 director）
    this.phoneIn = 0;
    this.stairsMix = 0;
    this.onStairs = false;
    this.cursorMode = 'hidden';
    this.cursorAlpha = 0;
    this.phoneOpacity = 0.15;
    this.clarityPhone = 0;
    this.clarityBg = 1;
    this.stairsSideAngle = 0;
    this.dofFocus = null;
    this.dofStrength = 0.005;
    this.context = 'flat';
    /** 手机是否已完全抬起（wheelAmount=1；兼容旧快照字段） */
    this._raised = false;
    /** 外壳 PostPort（App 注入；cursor 显隐走 port 保 seq 唯一） */
    this.port = null;
    /** body.phone-handheld 当前状态缓存（唯一写者：_syncHandheldClass） */
    this._handheld = null;
    /** 光标顶到屏幕上沿的提示强度 0..1（device/screen 的 edge hint 用） */
    this.edgeHint = 0;

    // ---- 滚轮（唯一输入源；手机抬起/放下）----
    this.wheelAmount = 0;       // 累计抬起量 0..1（滚轮下 +、上 -，clamp）
    this._raiseVelocity = 0;
    this._wheelLastPx = 0;      // 最近一次归一化 delta（调试）
    this._wheelEvents = 0;      // 收到的有效滚轮事件数（调试）
    this._wheelDir = 0;         // 最近方向：+1 抬 / -1 放 / 0
    this._headPitch = 0;        // Round5：额外低头增量（rad，负=低头），平滑跟随 wheelAmount

    // ---- 消息注意力（小幅向下停顿 + 缓慢下压；不锁输入）----
    this._attnActive = false;
    this._attnAt = -Infinity;
    this._attnPitch0 = 0;
    this._attnGroup = null;
    this._attnCoolUntil = -Infinity;
    this._attnEvents = 0;
    /** 当前注意力类型：'task'（原强提示）/'story'/'noise'（弱脉冲） */
    this._attnKind = '';
    /** 消息到达检测：messages.seq 单调递增（ack/open/remove/banner 更新都不会改它） */
    this._lastSeq = this.messages ? finite(this.messages.seq, -1) : -1;
    /** messages 重建代数（构造/seek 会 +1）：变了就是重建，不当作"消息到达" */
    this._lastRebuilds = this.messages ? finite(this.messages.rebuilds, 0) : 0;
    /**
     * Round14【7】只读 ripple 事件（预分配，原地更新；app/post 每帧比对该 id 即可触发一次 ripple）。
     * id 每次新消息（task/story/noise）+1；strength 0..1（task=1，其它=ATTENTION.PULSE_WEAK_STRENGTH）。
     */
    this._pulse = { id: 0, at: -Infinity, kind: '', groupId: '', strength: 0 };

    this._pitch = 0;            // 只读调试（pitch 不再驱动 phoneIn）
    this._speed = 0;
    this._stillness = 1;
    this._cursorLift = 0;
    this._rect = null;
    this._rectValid = false;
    this._cursorInit = false;
    this._cursorDX = 0;
    this._cursorDY = 0;
    this._mx = 0;
    this._my = 0;
    this._raw = {
      x: this._win ? finite(this._win.innerWidth, 1280) * 0.5 : 0,
      y: this._win ? finite(this._win.innerHeight, 720) * 0.5 : 0,
    };
    this._offStairsT = 0;

    // 外壳光标显隐（只在模式变化时发消息，避免每帧 postMessage）
    this._shellCursorHidden = null;

    // DOM 事件桥
    this._press = null;
    this._handlers = null;
    this._unsubMessages = null;

    this._install();
  }

  // ------------------------------------------------------------------ 生命周期
  _install() {
    if (this.messages && typeof this.messages.subscribe === 'function') {
      this._unsubMessages = this.messages.subscribe(() => this._onMessages());
    }
    this._installBridge();
  }

  dispose() {
    this._cancelPress();
    if (this._unsubMessages) { try { this._unsubMessages(); } catch (e) { /* 忽略 */ } this._unsubMessages = null; }
    // body.phone-handheld 的唯一写者：dispose 必须移除（否则 #view pointer-events:none 卡死点击）
    this._syncHandheldClass(true);
    // Round5【6】：唯一写者收尾 —— 清掉额外的低头增量，避免相机一直带着旧 extraPitch
    if (this.player) this.player.extraPitch = 0;
    if (this._handlers && this._win) {
      const h = this._handlers;
      const win = this._win;
      try {
        win.removeEventListener('pointerdown', h.swallow, true);
        win.removeEventListener('pointermove', h.swallow, true);
        win.removeEventListener('pointerup', h.swallow, true);
        win.removeEventListener('pointercancel', h.swallow, true);
        win.removeEventListener('mousemove', h.rawMove, { passive: true });
        win.removeEventListener('mousedown', h.onDown, true);
        win.removeEventListener('mouseup', h.onUp, true);
        win.removeEventListener('wheel', h.onWheel, { passive: false });
      } catch (e) { /* 忽略 */ }
      this._handlers = null;
    }
    if (this._doc && this._lockChangeHandler) {
      try { this._doc.removeEventListener('pointerlockchange', this._lockChangeHandler); } catch (e) { /* 忽略 */ }
      this._lockChangeHandler = null;
    }
  }

  /** 由 phone/screen 每帧提供手机屏幕在 CSS px 中的包围盒 {x,y,w,h} */
  setScreenRect(rect) {
    if (!rect) { this._rectValid = false; return; }
    const x = finite(rect.x, NaN), y = finite(rect.y, NaN);
    const w = finite(rect.w, NaN), h = finite(rect.h, NaN);
    if (!(Number.isFinite(x) && Number.isFinite(y) && w > 1e-3 && h > 1e-3)) {
      this._rectValid = false;
      return;
    }
    if (!this._rect) this._rect = { x: 0, y: 0, w: 0, h: 0 };
    this._rect.x = x; this._rect.y = y; this._rect.w = w; this._rect.h = h;
    this._rectValid = true;
    if (!this._cursorInit) this._resetCursorRest();
  }

  /** 兼容旧名（旧 PhoneInteraction/ScreenOverlay 用 setRect） */
  setRect(rect) { this.setScreenRect(rect); }

  /** 视觉层可稍后注入（例如 device 异步加载完成） */
  setPhone(phone) { this.phone = phone || null; }

  // ------------------------------------------------------------------ 滚轮输入（唯一写者）
  /**
   * 滚轮事件入口（_installBridge 的 wheel 监听调用；也供测试直接注入）。
   * @param {number} deltaPx 已归一化到 CSS px 的 deltaY（向上滚为负）
   * @returns {boolean} 是否计数（被 gating/噪声过滤时为 false）
   */
  onWheelDelta(deltaPx) {
    const px = finite(deltaPx, 0);
    if (!(Math.abs(px) >= WHEEL.MIN_DELTA)) return false;
    // 进入开播前（启动层）不响应升降：允许页面默认行为（页面本身无滚动）
    if (this.input && this.input.enabled === false) return false;
    const sm = clamp01(finite(this.stairsMix, 0));
    const full = wheelFullAmount(sm);            // 楼梯上 full 更大 → 同样滚动量抬得更少
    const unit = px / full;                      // 滚轮下（px>0）→ amount 增加
    this.wheelAmount = clamp(this.wheelAmount + unit, 0, 1);
    this._wheelLastPx = px;
    this._wheelDir = unit > 0 ? 1 : unit < 0 ? -1 : 0;
    this._wheelEvents++;
    if (this.wheelAmount >= 1) this._raised = true;
    if (this.wheelAmount <= 0) this._raised = false;
    return true;
  }

  // ------------------------------------------------------------------ 消息 → 注意力 / ripple
  /**
   * 消息订阅回调（messages.subscribe：push/ack/remove/open/close 都会触发）。
   * 只有**真正新增一条消息**才算"到达"：用 messages.seq 判断（ack/open/remove/banner 不改 seq）。
   * seek 重建（seq 回退/批量跳变，或 messages.t 与本地 time 脱节）不触发。
   * 任意 kind（task/story/noise）→ 记录一次只读 ripple 事件 + 轻量低头（弱脉冲/任务强提示）。
   */
  _onMessages() {
    const m = this.messages;
    if (!m) return;
    // 重建代数变化（构造/seek）= 历史回放，不是"新消息到达"：只对齐游标，不触发事件。
    const rebuilds = finite(m.rebuilds, 0);
    const seq = finite(m.seq, -1);
    if (rebuilds !== this._lastRebuilds) {
      this._lastRebuilds = rebuilds;
      this._lastSeq = seq;
      return;
    }
    const prev = this._lastSeq;
    const jump = seq - prev;
    this._lastSeq = seq;
    const lp = m.lastPush;
    // 只有"单条新增"才算到达；ack/open/remove/banner 不改 seq，批量/异常跳变忽略
    if (!lp || jump <= 0 || jump > 1) return;

    // 任意消息到达：ripple 事件（id 单调递增；app/post 每帧比对该 id 触发一次 ripple）
    const kind = lp.kind === 'task' || lp.kind === 'story' ? lp.kind : 'noise';
    const pulse = this._pulse;
    pulse.id += 1;
    pulse.at = this.time;
    pulse.kind = kind;
    pulse.groupId = lp.groupId || '';
    pulse.strength = kind === 'task' ? 1 : ATTENTION.PULSE_WEAK_STRENGTH;

    // 轻微低头：已经在看手机时不打扰（只记录 pulse）
    if (this.phoneIn >= 0.9) return;
    this.pullAttention({ from: 'message', kind });
  }

  /** 只读 ripple 事件（预分配对象：{id,at,kind,groupId,strength}；id 每次新消息 +1，勿修改） */
  get lastMessagePulse() { return this._pulse; }

  /**
   * 消息注意力（新消息 / director 过场 cue 共用；冷却 1.2s 防叠加）。
   * - task：原来的 -6.5°/0.65s 停顿 + 未读期间缓慢下压（强提示，仍不锁输入）；
   * - story/noise（以及无 kind 的 director cue 退化）：-2.5°/0.5s 弱脉冲，只叠加在 player.extraPitch。
   * @param {{hold?:number,kind?:string,from?:string}} [opts]
   * @returns {boolean} 本次是否接受（冷却中返回 false）
   */
  pullAttention(opts = {}) {
    const o = opts || {};
    const lp = this.messages && this.messages.lastPush;
    const raw = o.kind || (lp && lp.kind) || 'story';
    const kind = raw === 'task' ? 'task' : (raw === 'story' ? 'story' : 'noise');
    if (this.time < this._attnCoolUntil) return false;
    this._attnActive = true;
    this._attnAt = this.time;
    this._attnKind = kind;
    this._attnPitch0 = this.player ? finite(this.player.pitch, 0) : 0;
    this._attnGroup = lp && lp.groupId ? lp.groupId : null;
    this._attnCoolUntil = this.time + ATTENTION.COOLDOWN_SEC;
    this._attnEvents++;
    return true;
  }

  // ------------------------------------------------------------------ 每帧：顶部收敛 + 份额
  /**
   * 帧首（player.update 之前）：① 无条件收敛所有平滑量 ② 算 camShare ③ 唯一鼠标拆分点。
   * 任何 early-return 都不允许出现在这里 —— keysEnabled=false / 过场 / 无 player 时同样收敛。
   */
  preUpdate(dt) {
    const d = clamp(finite(dt, 0), 0, 0.1);
    this.time += d;

    // ① stairsMix：每帧无条件收敛（离开楼梯 0.42s 内硬归零，结构性防卡死）
    this.onStairs = this._readOnStairs();
    const smTarget = this.onStairs ? 1 : 0;
    this.stairsMix = damp(this.stairsMix, smTarget, RATES.stairsMix, d);
    if (Math.abs(this.stairsMix - smTarget) < 1e-4) this.stairsMix = smTarget;
    if (!this.onStairs) {
      this._offStairsT += d;
      if (this._offStairsT > RATES.stairsOffResetSec) this.stairsMix = 0;
    } else {
      this._offStairsT = 0;
    }
    this.stairsMix = clamp01(finite(this.stairsMix, 0));

    // ② 静止度（楼梯上"手机清晰还是背景清晰"的判据；平滑量 → 顶部收敛）
    this._speed = this._readSpeed();
    this._stillness = damp(this._stillness, stillnessAt(this._speed), RATES.stillness, d);
    this._stillness = clamp01(finite(this._stillness, 0));

    // ③ 上一帧 pitch（调试）+ 控制权份额（给 player.update 用；phoneIn 的唯一裁决点在 postUpdate）
    this._pitch = this.player ? finite(this.player.pitch, this._pitch) : this._pitch;
    this._cursorLift = this._readCursorLift();
    this._syncCamShare();

    // ④ 鼠标份额拆分：唯一裁决点（相机份写回 input，光标份留在本模块）
    this._splitMouse();
    return this.camShare;
  }

  /** 帧内（player.update 之后）：光标 / phoneIn / 注意力 / 派生输出 / 唯一写入口 */
  postUpdate(dt, player) {
    const d = clamp(finite(dt, 0), 0, 0.1);
    if (player) this.player = player;

    // ① 光标推进（鼠标份额已在 preUpdate 记下）并在屏幕矩形内 clamp
    this._advanceCursor();

    // ② pitch 仅调试；phoneIn 唯一裁决点（输入 = 滚轮累计量，与视角解耦）
    this._pitch = this.player ? finite(this.player.pitch, this._pitch) : this._pitch;
    this._updatePhoneIn(d);

    // ②b Round5【6】手头配合：滚轮 raise 量 → 额外低头增量（写入 player.extraPitch，只叠加不锁输入）
    this._updateHeadPitch(d);

    // ④ 派生输出（phoneIn / stairsMix / 静止度 决定）
    this._computeOutputs();
    this._stepPress();

    // ⑤ 唯一写入口：pose → 视觉层
    this.applySnapshot(this.phone);

    // ⑥ 玩家侧手感派生（只写数据，不改这一帧的最终视角）
    const p = this.player;
    if (p) {
      p.phoneIn = this.phoneIn;
      p.speedScale = 1 - PHONE.speedDrop * this.phoneIn;
      if (!Number.isFinite(p.speedScale)) p.speedScale = 1;
      // Round5【6】手头配合的低头增量（由 _updateHeadPitch 平滑后写入 player.extraPitch）
    }
  }

  // ------------------------------------------------------------------ 消息注意力（轻微下压）
  _attentionOffset() {
    if (!this._attnActive) return 0;
    const p = this.player;
    const elapsed = this.time - this._attnAt;
    // Round14【7】：story/noise（以及 director cue 的退化）用弱脉冲：0.5s 内下压 -2.5° 并回弹，
    // 不依赖 unread（静默消息天然无未读）；同样不锁输入、鼠标一动即撤销。
    if (this._attnKind !== 'task') {
      if (elapsed >= ATTENTION.PULSE_SEC
        || this.phoneIn >= 0.9
        || !p
        || p.lookOverride
        || (this.input && this.input.keysEnabled === false)) {
        this._attnActive = false;
        return 0;
      }
      return attentionPulseOffsetRad(elapsed);
    }
    const m = this.messages;
    const unread = m ? finite(m.unread, 0) : 0;
    const opened = !!(m && m.openGroup && this._attnGroup && m.openGroup === this._attnGroup);
    if (elapsed >= ATTENTION.MAX_SEC
      || this.phoneIn >= 0.9            // 手机已完全抬起：注意力结束
      || !p
      || opened                          // 已打开该会话（看过）
      || unread <= 0                     // 没有未读
      || p.lookOverride                 // 过场/摔倒接管视角
      || (this.input && this.input.keysEnabled === false)) {
      this._attnActive = false;
      return 0;
    }
    const base = Math.min(finite(p.targetPitch, 0), this._attnPitch0);
    return Math.min(0, attentionTargetPitchRad(this._attnPitch0, elapsed) - base);
  }

  // ------------------------------------------------------------------ phoneIn 唯一裁决点（滚轮驱动）
  /**
   * 每帧唯一 phoneIn 裁决点：目标 = 滚轮累计量（抬起后保持，不自动回落）；
   * 平滑：抬 λ=8（τ≈0.125s）/ 放 λ=10（跟手）；pitch 不参与。
   */
  _updatePhoneIn(dt) {
    const target = wheelTargetAmount(this.wheelAmount);
    const cur = clamp01(finite(this.phoneIn, 0));
    const rate = target > cur ? WHEEL.RAISE_RATE : WHEEL.LOWER_RATE;
    let next;
    if (this.player?.cinematicMotion) {
      const omega = 21;
      const offset = cur - target;
      const carry = this._raiseVelocity + omega * offset;
      const decay = Math.exp(-omega * dt);
      next = target + (offset + carry * dt) * decay;
      this._raiseVelocity = (this._raiseVelocity - omega * carry * dt) * decay;
      if (next < 0 || next > 1 || (Math.abs(next - target) < WHEEL.SNAP && Math.abs(this._raiseVelocity) < 0.004)) {
        next = clamp01(next < 0 || next > 1 ? next : target);
        this._raiseVelocity = 0;
      }
    } else {
      next = damp(cur, target, rate, dt);
      if (Math.abs(next - target) < WHEEL.SNAP) next = target;
    }
    if (!Number.isFinite(next)) next = target;
    next = clamp01(next);
    if (next >= 1 - 1e-9) next = 1;
    if (next <= 1e-9) next = 0;
    this.phoneIn = next;
    this._raised = this.wheelAmount >= 1;
  }

  /** seek/重建：滚轮累计量清零（用户输入不可重建），phoneIn 立即归零（确定性） */
  _updatePhoneInInstant() {
    this.wheelAmount = 0;
    this._raiseVelocity = 0;
    this.phoneIn = 0;
    this._raised = false;
    this._headPitch = 0;
    this._attentionPitch = 0;
    this._attnKind = '';
    if (this.player) this.player.extraPitch = 0;
  }

  /**
   * Round5【6】手头配合：滚轮抬起量 → 额外低头 pitch 增量（player.extraPitch，负=低头）。
   * 目标 = wheelHeadPitchRad(wheelAmount)（满抬 -8°，线性随 raise 量），经 HEAD_RATE 平滑（τ≈0.1s）。
   * 只写 player.extraPitch（相机 pitch 合成处叠加），**不写 targetPitch / 不锁输入**，鼠标视角完全不受影响；
   * 消息提示也在同一层叠加；玩家转头即撤销提示，不写 targetPitch。
   */
  _updateHeadPitch(dt) {
    const target = this._headPitchTarget();
    let next = damp(this._headPitch, target, WHEEL.HEAD_RATE, dt);
    if (!Number.isFinite(next)) next = target;
    if (Math.abs(next - target) < WHEEL.SNAP) next = target;
    // 只允许向下（负值）与 0：防止异常输入把视角上抬
    next = clamp(next, WHEEL.HEAD_PITCH_DEG * DEG, 0);
    this._headPitch = next;
    this._attentionPitch = damp(this._attentionPitch || 0, this._attentionOffset(), 14, dt);
    if (Math.abs(this._attentionPitch) < 1e-4) this._attentionPitch = 0;
    if (this.player) this.player.extraPitch = next + this._attentionPitch;
  }

  _headPitchTarget() {
    return wheelHeadPitchRad(this.player?.cinematicMotion ? smoothstep(0.30, 0.93, this.phoneIn) : this.wheelAmount);
  }

  // ------------------------------------------------------------------ 纯函数派生
  _computeOutputs() {
    const pi = clamp01(finite(this.phoneIn, 0));
    const sm = clamp01(finite(this.stairsMix, 0));
    this.phoneIn = pi;
    this.stairsMix = sm;

    // 控制权份额（postUpdate 用最新 phoneIn/光标位置重算，pose 与 player 下一步一致）
    this._cursorLift = this._readCursorLift();
    this._syncCamShare();

    // 光标：alpha 由 phoneIn 连续决定；没有屏幕矩形时不显示
    this.cursorAlpha = clamp01(smoothstep(CURSOR.alphaStart, CURSOR.alphaStart + CURSOR.alphaSpan, pi));
    this.cursorMode = (this.cursorAlpha > 0.02 && this._rectValid) ? 'screen' : 'hidden';
    if (this.cursorMode === 'hidden') this._cursorInit = false;
    this.edgeHint = this._cursorLift;
    this._setShellCursorHidden(this.cursorMode === 'screen');
    // Bug1：body.phone-handheld 的唯一写者（页面靠它打开 .so-ui 的 pointer-events）
    this._syncHandheldClass();

    // 手机不透明度：0.15（放平可见下半）→ 1（完全抬起）
    this.phoneOpacity = clamp01(finite(0.15 + 0.85 * pi, 0.15));

    // 清晰度：平地由 phoneIn 决定；楼梯上由"是否站立不动"决定（Spec B）
    this.clarityPhone = clamp01(finite(pi * lerp(1, 0.30 + 0.70 * this._stillness, sm), 0));
    this.clarityBg = clamp01(1 - this.clarityPhone);

    // 楼梯上向右偏 22°（0..22° 随 stairsMix 平滑出现/消失）
    this.stairsSideAngle = PHONE.stairsSide * sm;

    // DOF：strength 随"对焦手机程度"；focus 距离若视觉层提供则用米制（否则 null=渲染层按手机平面处理）
    const reading = this.player?.cinematicMotion ? smoothstep(0.45, 0.94, pi) : 1;
    this.dofStrength = 0.005 + 0.016 * this.clarityPhone * reading;
    const fd = this.phone ? finite(this.phone.focusDistance, NaN) : NaN;
    this.dofFocus = Number.isFinite(fd) && fd > 0 ? fd : null;

    this.onStairs = this._readOnStairs();
    this.context = this.onStairs ? 'stairs' : 'flat';

    // 预分配 pose（device/screen 只读）
    const pose = this.pose;
    pose.phoneIn = pi;
    pose.camShareX = this.camShare.x;
    pose.camShareY = this.camShare.y;
    pose.stairsMix = sm;
    pose.stairsSideAngle = this.stairsSideAngle;
    pose.cursorMode = this.cursorMode;
    pose.cursor = this.cursor;
    pose.cursorAlpha = this.cursorAlpha;
    pose.edgeHint = this.edgeHint;
    pose.phoneOpacity = this.phoneOpacity;
    pose.clarityPhone = this.clarityPhone;
    pose.clarityBg = this.clarityBg;
    pose.dofFocus = this.dofFocus;
    pose.dofStrength = this.dofStrength;
    pose.onStairs = this.onStairs;
    pose.context = this.context;
  }

  _syncCamShare() {
    // 无有效屏幕矩形（device/screen 未就绪）时没有"光标"可用：垂直份额给满，
    // 结构性避免"手机举满 + 无光标 → 抬不起头"的死锁（正常帧恒走 camShareAt）。
    const lift = this._rectValid ? this._cursorLift : 1;
    camShareAt(this.phoneIn, this.stairsMix, lift, this.camShare);
    this.camShare.x = clamp01(finite(this.camShare.x, 1));
    this.camShare.y = clamp01(finite(this.camShare.y, 1));
  }

  _readCursorLift() {
    if (!this._rectValid) return 0;
    const rect = this._rect;
    const cy = (finite(this.cursor.y, rect.y) - rect.y) / rect.h;
    return cursorLiftAt(cy);
  }

  _readOnStairs() {
    const world = this.world;
    const p = this.player;
    if (!world || typeof world.isOnStairs !== 'function' || !p || !p.pos) return false;
    try {
      return !!world.isOnStairs(
        finite(p.pos.x, 0),
        finite(p.pos.z, 0),
        finite(p.feet, finite(p.pos.y, 0)),
      );
    } catch (e) {
      return false;
    }
  }

  _readSpeed() {
    const p = this.player;
    if (!p || !p.vel) return 0;
    const v = Math.hypot(finite(p.vel.x, 0), finite(p.vel.z, 0));
    return Number.isFinite(v) ? v : 0;
  }

  // ------------------------------------------------------------------ 鼠标拆分 / 光标
  /**
   * 唯一鼠标拆分点：原始 delta → 相机份写回 input.mouseDX/DY（player.update 消费），
   * 光标份累加到内部（postUpdate 推进虚拟光标）。
   */
  _splitMouse() {
    const input = this.input;
    if (!input) return;
    this._mx = 0;
    this._my = 0;
    if (typeof input.consumeMouse === 'function') {
      const m = input.consumeMouse() || _NO_MOUSE;
      this._mx = finite(m.x, 0);
      this._my = finite(m.y, 0);
    }
    if (!input.locked) {
      this._cursorDX = 0;
      this._cursorDY = 0;
      return;
    }
    const cam = this.camShare;
    if (Math.abs(this._my * cam.y) >= 1) this._attnActive = false;
    input.mouseDX = finite(input.mouseDX, 0) + this._mx * cam.x;
    input.mouseDY = finite(input.mouseDY, 0) + this._my * cam.y;
    if (!Number.isFinite(input.mouseDX)) input.mouseDX = 0;
    if (!Number.isFinite(input.mouseDY)) input.mouseDY = 0;

    this._cursorDX += this._mx * (1 - cam.x);
    this._cursorDY += this._my * (1 - cam.y);
    if (!Number.isFinite(this._cursorDX)) this._cursorDX = 0;
    if (!Number.isFinite(this._cursorDY)) this._cursorDY = 0;
  }

  _advanceCursor() {
    const input = this.input;
    if (!this._rectValid) {
      this._cursorInit = false;
      this._cursorDX = 0;
      this._cursorDY = 0;
      return;
    }
    const rect = this._rect;
    if (!this._cursorInit) this._resetCursorRest();
    if (input && input.locked) {
      this.cursor.x = finite(this.cursor.x + this._cursorDX, this.cursor.x);
      this.cursor.y = finite(this.cursor.y + this._cursorDY, this.cursor.y);
    } else {
      this.cursor.x = finite(this._raw.x, this.cursor.x);
      this.cursor.y = finite(this._raw.y, this.cursor.y);
    }
    this._cursorDX = 0;
    this._cursorDY = 0;
    cursorClamp(this.cursor, rect, this.cursor);
    if (!Number.isFinite(this.cursor.x)) this.cursor.x = rect.x + rect.w * CURSOR.restX;
    if (!Number.isFinite(this.cursor.y)) this.cursor.y = rect.y + rect.h * CURSOR.restY;
  }

  _resetCursorRest() {
    if (!this._rectValid) { this._cursorInit = false; return; }
    const rect = this._rect;
    this.cursor.x = rect.x + rect.w * CURSOR.restX;
    this.cursor.y = rect.y + rect.h * CURSOR.restY;
    this._cursorInit = true;
  }

  /**
   * 外壳光标显隐（契约 §11.5）。走 App 注入的 PostPort（唯一 seq 持有者）；只在变化时发。
   */
  _setShellCursorHidden(hidden) {
    if (this._shellCursorHidden === hidden) return;
    this._shellCursorHidden = hidden;
    if (!this.embedded) return;
    if (this.port && typeof this.port.cursor === 'function') {
      try { this.port.cursor(!hidden); } catch (e) { /* 外壳已关闭：忽略 */ }
      return;
    }
    if (!this._win || !this._win.parent) return;
    try {
      this._win.parent.postMessage(
        { v: 1, act: 'act1', type: 'cursor', payload: { visible: !hidden } },
        '*',
      );
    } catch (e) { /* 忽略：跨域/窗口已关闭 */ }
  }

  // ------------------------------------------------------------------ DOM 事件桥
  _bridgeActive() {
    return !!(this.input && this.input.locked && this.cursorMode === 'screen' && this.cursorAlpha > 0.2);
  }

  /**
   * Bug1 唯一写者：`body.phone-handheld`（页面靠它打开 .so-ui 的 pointer-events）。
   * 只在状态变化时写；force=true 用于 dispose 强制移除；锁丢失由 pointerlockchange 立即移除。
   */
  _syncHandheldClass(force = false) {
    const body = this._doc && this._doc.body;
    if (!body || !body.classList || typeof body.classList.toggle !== 'function') return;
    const active = force ? false : this._bridgeActive();
    if (this._handheld === active) return;
    this._handheld = active;
    try { body.classList.toggle('phone-handheld', active); } catch (e) { /* 忽略 */ }
  }

  _dispatchPointer(type, target, buttons, press) {
    const doc = this._doc;
    if (!doc || !target) return;
    const PE = (this._win && this._win.PointerEvent) || (typeof PointerEvent !== 'undefined' ? PointerEvent : null);
    if (!PE) return;
    try {
      const ev = new PE(type, {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        button: 0,
        buttons: buttons || 0,
        clientX: this.cursor.x,
        clientY: this.cursor.y,
      });
      ev[BRIDGE.marker] = true;
      ev.phoneX = this.cursor.x * press.scaleX;
      ev.phoneY = this.cursor.y * press.scaleY;
      target.dispatchEvent(ev);
    } catch (e) { /* PointerEvent 不可用时静默降级 */ }
  }

  _screenHit() {
    try {
      const el = this._doc.elementFromPoint(this.cursor.x, this.cursor.y);
      return el?.closest(BRIDGE.root) ? el : null;
    } catch (e) { return null; }
  }

  _cancelPress() {
    const press = this._press;
    this._press = null;
    if (press) this._dispatchPointer('pointercancel', press.target, 0, press);
  }

  _stepPress() {
    const press = this._press;
    if (!press) return;
    if (!this._bridgeActive() || press.target.isConnected === false) {
      this._cancelPress();
      return;
    }
    const dx = this.cursor.x - press.x;
    const dy = this.cursor.y - press.y;
    if (!press.mode && Math.hypot(dx, dy) >= CURSOR.dragPx) {
      press.mode = Math.abs(dy) > Math.abs(dx) * 1.15 ? 'scroll' : 'swipe';
      if (press.mode === 'scroll') this._dispatchPointer('pointercancel', press.target, 0, press);
    }
    if (press.mode === 'scroll') {
      if (press.scroller) press.scroller.scrollTop = press.scrollTop - dy * press.scaleY;
    } else if (press.mode === 'swipe' && (press.lastX !== dx || press.lastY !== dy)) {
      this._dispatchPointer('pointermove', press.target, 1, press);
      press.lastX = dx;
      press.lastY = dy;
    }
    if (!press.released) return;
    this._press = null;
    if (press.mode !== 'scroll') this._dispatchPointer('pointerup', press.target, 0, press);
    if (!press.mode && press.action && this._screenHit()?.closest(BRIDGE.actionable) === press.action) {
      press.action.click();
    }
  }

  _installBridge() {
    const win = this._win;
    const doc = this._doc;
    if (!win || !doc || typeof win.addEventListener !== 'function') return;

    const self = this;
    // 吞掉真实 pointer 事件：lock 下真实 clientX/Y 常是 0，会让滑动组件误判"整屏左滑"→松手删消息
    const swallow = (e) => {
      if (!e || e[BRIDGE.marker]) return;
      if (!self._bridgeActive()) return;
      try { e.stopImmediatePropagation(); } catch (err) { /* 忽略 */ }
    };
    const rawMove = (e) => {
      self._raw.x = finite(e.clientX, self._raw.x);
      self._raw.y = finite(e.clientY, self._raw.y);
    };
    const onDown = (e) => {
      if (!self._bridgeActive() || e.button !== 0) return;
      if (self._press?.released) self._stepPress();
      const el = self._screenHit();
      if (!el) return;
      const root = el.closest(BRIDGE.root);
      const scroller = el.closest('.qq-list, .qq-msgs');
      const press = self._press = {
        target: el, action: el.closest(BRIDGE.actionable), scroller,
        scrollTop: scroller?.scrollTop || 0,
        x: self.cursor.x, y: self.cursor.y,
        scaleX: root.offsetWidth / Math.max(1, self._rect.w),
        scaleY: root.offsetHeight / Math.max(1, self._rect.h),
        mode: null, released: false, lastX: 0, lastY: 0,
      };
      try { e.preventDefault(); } catch (err) { /* 忽略 */ }
      self._dispatchPointer('pointerdown', el, 1, press);
    };
    const onUp = (e) => {
      if (e.button === 0 && self._press) self._press.released = true;
    };
    // Round4：滚轮是手机升降的唯一输入源（window 上监听；pointer lock 下同样收）
    const onWheel = (e) => {
      if (!e || !self.input?.locked) return;
      try { e.preventDefault(); } catch (err) { /* 忽略 */ }   // 禁页面滚动/捏合缩放
      if (e.ctrlKey) return;                                    // 触控板捏合缩放：不升降手机
      const px = wheelDeltaPx(e.deltaY, e.deltaMode);
      self.onWheelDelta(px);
    };

    try {
      win.addEventListener('pointerdown', swallow, true);
      win.addEventListener('pointermove', swallow, true);
      win.addEventListener('pointerup', swallow, true);
      win.addEventListener('pointercancel', swallow, true);
      win.addEventListener('mousemove', rawMove, { passive: true });
      win.addEventListener('mousedown', onDown, true);
      win.addEventListener('mouseup', onUp, true);
      win.addEventListener('wheel', onWheel, { passive: false });
      // 锁丢失必须立即移除 body.phone-handheld（#view pointer-events:none 会破坏点击恢复锁）
      if (typeof doc.addEventListener === 'function') {
        this._lockChangeHandler = () => {
          if (!this.input?.locked) this._cancelPress();
          this._syncHandheldClass();
        };
        doc.addEventListener('pointerlockchange', this._lockChangeHandler);
      }
    } catch (e) {
      // DOM 不可用（无头/测试 stub）：桥接降级为不可用，不影响纯逻辑
      return;
    }
    this._handlers = { swallow, rawMove, onDown, onUp, onWheel };
  }

  // ------------------------------------------------------------------ seek / snapshot / 写出口
  /**
   * 调试/测试：清空平滑状态（含滚轮累计量与注意力），按当前 (player, world, rect) 确定性重建。
   * 同一 t + 同一输入 → 同一 snapshot；用户滚轮输入不可重建，因此 seek 后手机放下（phoneIn=0）。
   */
  seek(t) {
    this.time = finite(t, 0);
    this._offStairsT = 0;
    this._attnActive = false;
    this._attnAt = -Infinity;
    this._attnCoolUntil = this.time;
    this._cursorDX = 0;
    this._cursorDY = 0;
    this._cancelPress();

    // 上下文直接收敛到目标（不做平滑残差）；滚轮累计量清零 → phoneIn 0（确定性）
    this.onStairs = this._readOnStairs();
    this.stairsMix = this.onStairs ? 1 : 0;
    this._speed = this._readSpeed();
    this._stillness = stillnessAt(this._speed);
    this._pitch = this.player ? finite(this.player.pitch, 0) : 0;
    this._updatePhoneInInstant();

    this._cursorInit = false;
    this._resetCursorRest();
    this._cursorLift = this._readCursorLift();
    this._syncCamShare();
    this._computeOutputs();
    this.applySnapshot(this.phone);

    // seek 重建不算"消息到达"：对齐 seq/rebuild 游标（不触发 ripple/低头）
    if (this.messages) {
      this._lastSeq = finite(this.messages.seq, this._lastSeq);
      this._lastRebuilds = finite(this.messages.rebuilds, this._lastRebuilds);
    }
    return this.snapshot();
  }

  /** 唯一写入口：把 pose 写给视觉层（device 实现 setControlPose(pose)；不写就别读内部字段） */
  applySnapshot(phone) {
    if (phone) this.phone = phone;
    const target = this.phone;
    if (target && typeof target.setControlPose === 'function') {
      try { target.setControlPose(this.pose); } catch (e) { /* 视觉层异常不得中断 rAF */ }
    }
    return this.pose;
  }

  /** 可序列化快照（测试/回归/调试；非热路径，允许分配） */
  snapshot() {
    const sm = clamp01(finite(this.stairsMix, 0));
    const elapsed = this._attnActive ? Math.max(0, this.time - this._attnAt) : 0;
    return {
      // 契约要求的输出字段
      phoneIn: this.phoneIn,
      camShareX: this.camShare.x,
      camShareY: this.camShare.y,
      stairsMix: sm,
      stairsSideAngle: this.stairsSideAngle,
      cursorMode: this.cursorMode,
      cursor: { x: this.cursor.x, y: this.cursor.y },
      cursorAlpha: this.cursorAlpha,
      phoneOpacity: this.phoneOpacity,
      clarityPhone: this.clarityPhone,
      clarityBg: this.clarityBg,
      dofFocus: this.dofFocus,
      dofStrength: this.dofStrength,
      onStairs: this.onStairs,
      context: this.context,
      // Round4 调试：滚轮累计量（唯一输入源）
      wheel: {
        amount: this.wheelAmount,
        fullFlat: WHEEL.FULL_FLAT_PX,
        fullCurrent: wheelFullAmount(sm),
        stairsMult: 1 + (WHEEL.STAIRS_MULT - 1) * sm,
        lastPx: this._wheelLastPx,
        dir: this._wheelDir,
        events: this._wheelEvents,
        target: wheelTargetAmount(this.wheelAmount),
        // Round5【6】手头配合：额外低头增量（玩家当前/目标，deg，负=低头）
        headPitchDeg: this._headPitch / DEG,
        headPitchTargetDeg: this._headPitchTarget() / DEG,
      },
      // Round4 调试：消息注意力（小幅下压）
      attention: {
        active: this._attnActive,
        elapsed,
        events: this._attnEvents,
        kind: this._attnKind,
        weak: this._attnActive && this._attnKind !== 'task',
        group: this._attnGroup,
        pitch0Deg: this._attnPitch0 / DEG,
        targetDeg: attentionTargetPitchRad(this._attnPitch0, elapsed) / DEG,
        offsetDeg: this._attentionPitch / DEG,
        capDeg: ATTENTION.CAP_DEG,
        maxSec: ATTENTION.MAX_SEC,
        pulseSec: ATTENTION.PULSE_SEC,
      },
      // Round14【7】：只读 ripple 事件（app/post 比对该 id 触发一次 ripple；null=还没有新消息）
      lastMessagePulse: this._pulse.id > 0 ? {
        id: this._pulse.id,
        at: this._pulse.at,
        kind: this._pulse.kind,
        groupId: this._pulse.groupId,
        strength: this._pulse.strength,
      } : null,
      // 兼容字段
      pullActive: this._attnActive,
      raised: this.phoneIn >= 0.999,
      handheld: this._handheld === true,
      cursorLift: this._cursorLift,
      stillness: this._stillness,
      pitchDeg: this._pitch / DEG,
      time: this.time,
    };
  }
}
