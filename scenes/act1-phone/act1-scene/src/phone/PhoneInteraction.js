// 手机交互 —— 连续曲线版（用户 2026-11-13 第三批反馈 U14 / U13 / U11）
//
// ★ 核心：**取消分段状态机**。只有一个连续变量 phoneIn（0 = 完全看路，1 = 完全看手机）：
//
//     phoneIn = smoothstep( pitch: -8° → -45° )      （45° 才完全"吞掉"转头鼠标）
//     wInteract = smoothstep(0.30 → 0.70, phoneIn)   （0.3 以下看路、0.7 以上操作手机，
//                                                     中间是连续过渡带，不切状态）
//
// 手机**始终在画面正中央**（不再上下移动），可交互性 / 景深 / 虚化 / 透明度 / 光标模式
// 全部由 phoneIn 连续派生；没有任何 handheld/phone_down/pull_back/stairs 状态。
//
// 鼠标分配（全程 pointer lock）：
//   · 摄像机份额 = 1 - wInteract（水平/垂直都按这个权重交给 player 的鼠标视角）
//   · 手机光标份额 = wInteract：位移累积到虚拟光标；光标撞到屏幕矩形边界后，
//     **溢出部分连续地还给摄像机** —— "低头看手机 → 继续往上推 → 无缝抬头"，
//     没有"鼠标被吞掉后抬不起头"的死锁，也没有阈值切换。
//
// U13：不设任何 pitchLimit / lookOverride，抬头低头交给 player 自己（clamp 放宽到 ±89°）。
//
// 调试：window.__PHONE_IX；测试见 test/verify-phone-continuous.mjs。

import { messages } from './messages.js';
import { setLookOverride } from './overrideLog.js';

const deg = (d) => (d * Math.PI) / 180;
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const smooth01 = (t) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };
const lerp = (a, b, t) => a + (b - a) * t;

// ---- 曲线参数（集中在这里，方便调手感）----
const PITCH_FULL_LOOK = deg(-8);    // phoneIn = 0（完全看路）
const PITCH_FULL_PHONE = deg(-45);  // phoneIn = 1（完全看手机；用户指定 45°，可更低）
const PHONEIN_RATE = 7.0;           // phoneIn 指数趋近速率（1/s）—— 有缓动，不瞬跳
const INTERACT_LO = 0.70;           // wInteract = 0 的 phoneIn（0.7 以下完全自由转头）
const INTERACT_HI = 0.92;           // wInteract = 1 的 phoneIn（约 -45° 才完全吞掉转头）
const INTERACT_RATE = 10.0;         // wInteract 平滑速率
const PITCH_ROAD = deg(-8);          // 完全看路
const SHARE_STEP_MAX = 0.06;        // share 每帧最大变化（防"啪"地解锁）
const CAM_SHARE_Y_MIN = 0.35;       // 垂直：非"看手机"状态下最低也至少 35% 给相机
const CAM_SHARE_X_MIN = 0.05;       // 水平：手机里 5% 给相机（几乎全给光标，滑聊天）
// ★ 不对称曲线（用户 2026-11-13）：看手机时垂直方向先"几乎不接管"（UI 稳定），
//   向上推累计超过阈值才"脱扣"（lift），回程用更小阈值，避免刚回手机又立刻脱扣。
const UI_CAM_SHARE_Y = 0.04;        // 未脱扣时垂直只给相机 4%（光标在屏幕内移动几乎不倾）
const ARMED_CAM_SHARE_Y = 0.85;     // 脱扣后垂直 85% 给相机（0.5s 内可抬到 -25°）
const LIFT_THRESHOLD = 200;         // 旧阈值（保留兼容）
// ★ 光标位置与脱扣耦合（用户 2026-11-14）：只有光标进入屏幕顶部区域并继续上推才脱扣。
const TOP_ZONE = 0.18;              // 屏幕顶部 18% 内才算"任务栏/标题栏区"
const TOP_EDGE = 0.06;              // 绝对上沿 6%：即使不推也缓慢累积（防止顶边抬不起头）
const LIFT_THRESHOLD_TOP = 120;     // 进入顶部区后再上推 120px 脱扣
const TOP_SELF_RATE = 480;          // 绝对上沿的缓慢自增速率（px/s）
const CAM_SHARE_STEP = 0.05;        // camShareY 每帧最大变化（跨边界不跳变）
// ★ 纯函数模型（用户 2026-11-14 重设计）：手机的一切都是 pitch 的纯函数。
//   没有累积器、没有 armed/hardLock、没有上下文阈值表 —— 同一帧同一个 pitch 永远同一结果，
//   所以"回不到低头状态"在数学上不可能发生。
const P_NONE = deg(-20);            // 平地：高于此完全看路（兼容旧调试字段）
const P_FULL = deg(-40);            // 平地：低于此手机完全升起
// ★ 楼梯：整个阈值窗口向下深移（不是压幅度）——楼梯上要低头到 -48° 才开始露手机
const P_NONE_FLAT = deg(-12);
const P_FULL_FLAT = deg(-38);
const P_NONE_STAIRS = deg(-48);
const P_FULL_STAIRS = deg(-78);
const STAIRS_MIX_RATE = 10;         // stairsMix 平滑速率（0.5s 内基本到位）
const STAIRS_OFF_RESET_SEC = 0.42;  // 离开楼梯 ~0.42s 强制归零（保证 0.5s 内回到 0，防残留卡死）
const CURSOR_LIFT_ZONE = 0.10;      // 光标在手机屏顶部 10% 内才给相机"抬头权"
const AIM_STAIRS_MAX = 0.45;        // 楼梯上 phoneIn 上限（1-0.55）
const AIM_CAM_FLOOR_BASE = 0.50;    // 平地相机垂直保底
const AIM_CAM_FLOOR_STAIRS = 0.70;  // 楼梯相机垂直保底
const AIM_CAM_X_BASE = 0.10;        // 水平在手机里主要给光标
const AIM_SM_STEP = 0.04;           // stairsMix 每帧最大变化（≈0.35s 收敛）
// 以下为旧版（?phoneAim=old）保留
// ★ 上下文阈值（用户 2026-11-14：平地/走路/楼梯分开；进入/退出不对称；楼梯永不硬控）
const CTX_RATE = 8;                 // 上下文参数平滑（~0.4s）
const CTX_TABLE = {
  idle:   { enter: deg(-44.5), exit: deg(-37.5), maxHard: 1.00, camFloor: 0.04, opacityCap: 1.00 },
  walk:   { enter: deg(-60), exit: deg(-52), maxHard: 0.85, camFloor: 0.60, opacityCap: 0.35 },
  stairs: { enter: deg(-95), exit: deg(-88), maxHard: 0.70, camFloor: 0.35, opacityCap: 1.00 },
};
const DROP_THRESHOLD = 120;         // 回程向下推多少 px 解除脱扣
const LIFT_DECAY = 0.6;             // 累积量松手衰减（1/s）
const ARM_TWEEN_SEC = 0.15;         // 脱扣过渡时间（smoothstep 120–180ms）
const DROP_COOL_MS = 300;           // 解除脱扣后的冷却，防止立刻再次脱扣
const STUCK_WINDOW_SEC = 1.5;       // 卡死自检窗口
const STUCK_UP_PX = 200;            // 窗口内净上推 px
const STUCK_PITCH_DEG = 3;          // 但 pitch 变化 < 3° → 判定卡死并强制脱扣
const PULL_COOL_MS = 1200;          // 新消息轻拉冷却
const PULL_STRENGTH = -0.5;         // 新消息给 player.gazeImpulse 的冲量（rad/s，向下）

export class PhoneInteraction {
  constructor(phone) {
    this.phone = phone;
    this.legacy = new URLSearchParams(location.search).get('phoneUse') === 'e';
    // ?phoneClick=old：回退到"点击目标回退 .so-ui 根节点"的旧行为（只用于 A/B 验证 U29b）
    this._clickLegacy = new URLSearchParams(location.search).get('phoneClick') === 'old';
    this.embedded = (() => {
      try { return window.parent && window.parent !== window; } catch (e) { return false; }
    })();

    this.state = 'continuous'; // 仅统计用途；不再决定输入
    this.targetRaise = 1;      // 手机始终举起
    this.targetUse = 1;        // 手机始终居中（USE 姿态）
    this.phoneIn = 0;          // 0..1（带缓动）
    this.phoneInTarget = 0;
    this.wInteract = 0;        // 0..1：交互权重（仅用于光标/桥接显示）
    this.share = 0;            // 0=完全看手机, 1=完全看路（限制每帧变化）
    // 上下文（平地静止 / 平地行走 / 楼梯）
    // 纯函数模型
    this.aimOld = (typeof location === 'undefined') ? false
      : new URLSearchParams(location.search).get('phoneAim') === 'old';
    this.stairsMix = 0;        // 楼梯平滑系数（0..1，~0.3s）
    this._overrideLeakT = 0;   // lookOverride 泄漏计时（看门狗）
    this._offStairsT = 0;      // 离开楼梯的持续时间（>0.5s 强制 stairsMix=0）
    this.ctx = 0;              // 0 idle, 1 walk, 2 stairs（目标值）
    this.hardLock = false;     // 是否已进入硬控（带 enter/exit 滞回）
    this.enterPitch = CTX_TABLE.idle.enter;
    this.exitPitch = CTX_TABLE.idle.exit;
    this.maxHard = CTX_TABLE.idle.maxHard;
    this.camFloor = CTX_TABLE.idle.camFloor;
    this.opacityCap = CTX_TABLE.idle.opacityCap;
    this.camShareX = CAM_SHARE_X_MIN;
    this.camShareY = CAM_SHARE_Y_MIN;
    this._camSharePrev = CAM_SHARE_Y_MIN;
    this.cursorShareX = 1 - CAM_SHARE_X_MIN;
    this.cursorShareY = 1 - CAM_SHARE_Y_MIN;
    this._vcInit = false;
    // 阻力段 / 脱扣
    this.liftAcc = 0;          // 向上推累积量（px，带指数回落）
    this.dropAcc = 0;          // 回程向下累积量
    this.armed = false;        // 是否已脱扣（抬头接管）
    this.armT = -1e9;
    this._dropCoolUntil = 0;
    this._mouseDY = 0;
    this.edgeHint = 0;         // 光标靠近屏幕上沿的提示强度 0..1
    this.sink = 0;             // 脱扣瞬间的"手机轻微下沉"脉冲 0..1
    this._stuckT = 0;
    this._stuckUp = 0;
    this._stuckPitch0 = 0;
    if (typeof window !== "undefined") {
      window.__IX_STUCK = window.__IX_STUCK || [];
      window.__IX_TRACE = window.__IX_TRACE || [];
    }
    this.cursorMode = 'hidden';
    this.cursor = { x: 0, y: 0 };
    this.cursorAlpha = 0;
    this.phoneOpacity = 0;
    this.clarityPhone = 0;
    this.clarityBg = 1;
    this.dofFocus = null;
    this.dofStrength = null;

    this._rect = null;
    this._vc = { x: 0, y: 0 };
    this._raw = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    this._shellCursorHidden = null;
    this._pullCool = 0;
    this._lastUnread = messages.unread;
    this._started = false;

    this._onMove = (e) => { this._raw.x = e.clientX; this._raw.y = e.clientY; };
    window.addEventListener('mousemove', this._onMove, { passive: true });
    this._unsub = messages.subscribe(() => {
      const n = messages.unread;
      if (n > this._lastUnread && this.phoneIn < 0.55 && this._started) {
        const now = performance.now();
        if (now > this._pullCool) {
          this._pullCool = now + PULL_COOL_MS;
          // 走 player 已有的 gazeImpulse 通道：向下的角速度（阻尼~1s，可抵抗）
          if (this.phone._player) this.phone._player.gazeImpulse = PULL_STRENGTH;
        }
      }
      this._lastUnread = n;
    });
    this._installBridge();
    if (typeof window !== 'undefined') window.__PHONE_IX = this;
  }

  setRect(rect) { this._rect = rect; }
  get active() { return !this.legacy; }

  _setShellCursorHidden(hidden) {
    if (this._shellCursorHidden === hidden) return;
    this._shellCursorHidden = hidden;
    if (this.embedded) {
      try { window.parent.postMessage({ v: 1, type: 'cursor', payload: { visible: !hidden } }, '*'); } catch (e) { /* 忽略 */ }
    }
  }

  _takeMouse(input) {
    if (!input) return { x: 0, y: 0 };
    if (typeof input.consumeMouse === 'function') return input.consumeMouse();
    const d = { x: input.mouseDX || 0, y: input.mouseDY || 0 };
    input.mouseDX = 0; input.mouseDY = 0;
    return d;
  }

  _checkResidue(input) {
    const resX = Math.abs(input.mouseDX || 0);
    const resY = Math.abs(input.mouseDY || 0);
    if (resX + resY > 0.5) {
      // 只警告，不改变行为（player.update 会消费掉）
      console.warn('[IX-WARN] mouse residue', +resX.toFixed(1), +resY.toFixed(1));
    }
  }

  _checkStuck(dt, player, input, nowMs) {
    // 兜底：锁定 + 看手机 + 1.5s 内净上推 >200px 但 pitch 几乎没变 → 强制脱扣
    if (input.locked && this.phoneIn > 0.6) {
      if (this._mouseDY < -1) this._stuckUp += -this._mouseDY;
      this._stuckT += dt;
      if (this._stuckT > STUCK_WINDOW_SEC) {
        const dp = Math.abs(player.pitch - this._stuckPitch0) * 180 / Math.PI;
        if (this._stuckUp > STUCK_UP_PX && dp < STUCK_PITCH_DEG && !this.armed) {
          this.armed = true;
          this.armT = nowMs;
          this.liftAcc = 0;
          this.dropAcc = 0;
          this.sink = 1;
          if (typeof window !== 'undefined') {
            (window.__IX_STUCK = window.__IX_STUCK || []).push({
              t: Math.round(nowMs), pitch: +(player.pitch * 180 / Math.PI).toFixed(1),
              share: +this.share.toFixed(2), locked: true, up: Math.round(this._stuckUp), dp: +dp.toFixed(1),
            });
            console.warn('[IX-STUCK] 强制脱扣', window.__IX_STUCK[window.__IX_STUCK.length - 1]);
          }
        }
        this._stuckT = 0;
        this._stuckUp = 0;
        this._stuckPitch0 = player.pitch;
      }
    } else {
      this._stuckT = 0;
      this._stuckUp = 0;
      this._stuckPitch0 = player.pitch;
    }
  }

  _trace(player) {
    if (typeof window === 'undefined') return;
    const arr = window.__IX_TRACE = window.__IX_TRACE || [];
    arr.push({
      t: Math.round(performance.now()),
      locked: !!(this.phone.input && this.phone.input.locked),
      pitch: player ? +(player.pitch * 180 / Math.PI).toFixed(1) : null,
      phoneIn: +this.phoneIn.toFixed(2), share: +this.share.toFixed(2),
      camShareY: +this.camShareY.toFixed(2), dy: +this._mouseDY.toFixed(1),
      armed: this.armed, liftAcc: +this.liftAcc.toFixed(0),
    });
    if (arr.length > 240) arr.splice(0, arr.length - 240);
  }

  update(dt, player) {
    if (this.legacy) return;
    if (!player) return;
    dt = Math.min(0.1, dt || 0);
    // ★ stairsMix 每帧无条件更新（不受 keysEnabled/过场/任何分支影响，避免卡在 1）
    this._updateStairsMix(dt, player);
    this._guardLookOverride(dt, player);
    if (this.aimOld) return this._updateStateful(dt, player);
    this._updatePure(dt, player);
  }

  /** 楼梯混合系数：时间常数平滑 + 离开 0.5s 硬归零（结构性防卡死） */
  _updateStairsMix(dt, player) {
    const world = this.phone.world;
    let on = false;
    try {
      on = !!(world && typeof world.isOnStairs === 'function'
        && world.isOnStairs(player.pos.x, player.pos.z, player.feet));
    } catch (e) { on = false; }
    this.onStairsNow = on;
    const target = on ? 1 : 0;
    const k = 1 - Math.exp(-STAIRS_MIX_RATE * dt);
    this.stairsMix += (target - this.stairsMix) * k;
    if (!on) {
      this._offStairsT += dt;
      if (this._offStairsT > STAIRS_OFF_RESET_SEC) this.stairsMix = 0;
    } else {
      this._offStairsT = 0;
    }
    this.stairsMix = clamp(this.stairsMix, 0, 1);
  }

  /** lookOverride 泄漏看门狗：没有过场在跑却还挂着 → 2s 后强制清除并记日志（纯防御，不改交互） */
  _guardLookOverride(dt, player) {
    // gazeVel 衰减兜底（正常路径 player.js 已清零；防御异常残留把 pitch 持续往一个方向推）
    if (player.gazeVel && Math.abs(player.gazeVel) < 0.02) player.gazeVel = 0;
    const nar = this.phone && this.phone.narrative;
    const tripIdle = !!(typeof window !== 'undefined' && window.__ACTORS
      && window.__ACTORS.trip && window.__ACTORS.trip.state === 'idle');
    // 过场/摔倒"活跃"期间允许 lookOverride；trip 已 idle 但 state 还留在 TRIP → 只给 0.5s
    const inCutscene = !!(nar && (nar.state === 1
      || (nar.state === 3 && !tripIdle)
      || nar.isStuckPosing));
    const leakLimit = (nar && nar.state === 3 && tripIdle) ? 0.5 : 2;
    if (player.lookOverride && !inCutscene) {
      this._overrideLeakT = (this._overrideLeakT || 0) + dt;
      if (this._overrideLeakT > leakLimit) {
        console.warn('[IX] lookOverride leaked, force clear', player.lookOverride);
        setLookOverride(player, 'ix-watchdog-clear', null);
        player.targetYaw = player.yaw;
        player.targetPitch = player.pitch;
        if (typeof window !== 'undefined') window.__IX_LEAK = (window.__IX_LEAK || 0) + 1;
        this._overrideLeakT = 0;
      }
    } else {
      this._overrideLeakT = 0;
    }
  }

  // ---------------------------------------------------------------------------
  // 纯函数版：phoneIn / camShare / 光标全部由 pitch 直接算出，无任何记忆状态
  // ---------------------------------------------------------------------------
  _updatePure(dt, player) {
    dt = Math.min(0.1, dt || 0);
    const input = this.phone.input;
    if (!input || !input.keysEnabled) {
      this.targetRaise = 0; this.targetUse = 0;
      if (this.phone) { this.phone.raiseTarget = 0; this.phone._useTarget = 0; }
      return;
    }
    this._checkResidue(input);
    const rect = this._rect;
    const nowMs = performance.now();
    if (!Number.isFinite(this.phoneIn)) this.phoneIn = 0;

    // ① stairsMix 已由 update() 每帧无条件更新（含离开 0.5s 硬归零）
    const sm = this.stairsMix;
    this.ctx = this.onStairsNow ? 2 : 0;

    // ② phoneIn：阈值窗口随 stairsMix 整体下移（不压幅度！）
    //    平地 -12°→-38°；楼梯 -48°→-78°（低头看台阶时手机几乎不出现）
    const pitch = player.pitch;
    const pNone = P_NONE_FLAT + (P_NONE_STAIRS - P_NONE_FLAT) * sm;
    const pFull = P_FULL_FLAT + (P_FULL_STAIRS - P_FULL_FLAT) * sm;
    const pi = smooth01((pitch - pNone) / (pFull - pNone));
    this.phoneInTarget = pi;
    this.phoneIn = pi;
    if (!Number.isFinite(this.phoneIn)) this.phoneIn = 0;
    this.pNone = pNone; this.pFull = pFull;

    // ③ 控制权：相机份额与光标位置解耦（手机全升时光标在中下部 → 画面完全不动）
    //    cursorLift 是"光标顶到手机屏幕上沿"的抬头权；它是光标位置的纯函数，不是累积器。
    const cyPhone = rect ? clamp((this._vc.y - rect.y) / rect.h, 0, 1) : 1;
    const cursorLift = rect ? (1 - smooth01(cyPhone / CURSOR_LIFT_ZONE)) : 0;
    this.cursorLift = cursorLift;
    let camY = Math.max(1 - pi, cursorLift);
    camY = Math.max(camY, 0.70 * sm); // 楼梯保底 0.70
    this.camShareY = clamp(camY, 0, 1);
    this.camShareX = clamp(Math.max(1 - pi, AIM_CAM_X_BASE), 0, 1);
    this.cursorShareX = 1 - this.camShareX;
    this.cursorShareY = 1 - this.camShareY;
    // 兼容旧测试/调试字段
    this.share = 1 - pi;
    this.maxHard = 1 - 0.55 * sm;
    this.camFloor = 0.70 * sm;
    this.hardLock = false;
    this.armed = false;
    this.liftAcc = 0;

    // ④ 鼠标分配（相机份额永远生效，不依赖"顶到屏幕边"）
    const W = window.innerWidth || 1280;
    const H = window.innerHeight || 720;
    if (input.locked) {
      const m = this._takeMouse(input);
      this._mouseDY = m.y;
      input.mouseDX = (input.mouseDX || 0) + m.x * this.camShareX;
      input.mouseDY = (input.mouseDY || 0) + m.y * this.camShareY;
      if (rect) {
        if (!this._vcInit) {
          this._vc.x = rect.x + rect.w * 0.5;
          this._vc.y = rect.y + rect.h * 0.6;
          this._vcInit = true;
        }
        this._vc.x = clamp(this._vc.x + m.x * this.cursorShareX, rect.x, rect.x + rect.w);
        this._vc.y = clamp(this._vc.y + m.y * this.cursorShareY, rect.y, rect.y + rect.h);
      }
    } else {
      this._takeMouse(input);
      this._mouseDY = 0;
      if (rect) {
        this._vc.x = clamp(this._raw.x, rect.x, rect.x + rect.w);
        this._vc.y = clamp(this._raw.y, rect.y, rect.y + rect.h);
      }
    }
    this.cursor = rect ? { x: this._vc.x, y: this._vc.y } : { x: W / 2, y: H / 2 };
    if (this._downHit) this._dispatchPointer('pointermove', this._downHit, 1);

    // ⑤ 派生输出（全部由 phoneIn 直接决定）
    this.wInteract = smooth01((this.phoneIn - 0.20) / 0.20);
    this.cursorAlpha = smooth01((this.phoneIn - 0.05) / 0.45);
    this.cursorMode = this.cursorAlpha > 0.02 ? 'screen' : 'hidden';
    this.edgeHint = 0;
    this.sink = 0;
    this._setShellCursorHidden(this.cursorMode === 'screen');
    try { document.body.classList.toggle('phone-handheld', this.cursorAlpha > 0.05); } catch (e) { /* 无 body */ }

    this.clarityPhone = clamp(this.phoneIn, 0, 1);
    this.clarityBg = 1 - this.clarityPhone;
    this.phoneOpacity = clamp(0.15 + 0.85 * this.phoneIn, 0, 1);
    this.dofFocus = null;
    this.dofStrength = 0.006 + 0.016 * this.phoneIn;

    this.targetRaise = 1;
    this.targetUse = this.phoneIn;
    this.phone.raiseTarget = 1;
    this.phone._useTarget = this.phoneIn;
    player.phoneIn = this.phoneIn;

    this._checkStuck(dt, player, input, nowMs);
    this._trace(player);
  }

  _updateStateful(dt, player) {
    if (!player) return;
    dt = Math.min(0.1, dt || 0);
    const input = this.phone.input;
    if (!input || !input.keysEnabled) {
      // 入场动画结束前：不接管姿态（手机仍在下方），并保证字段恒为数字
      this.targetRaise = 0; this.targetUse = 0;
      if (this.phone) { this.phone.raiseTarget = 0; this.phone._useTarget = 0; }
      return;
    }
    if (!Number.isFinite(this.phoneIn)) this.phoneIn = 0;
    if (!Number.isFinite(this.wInteract)) this.wInteract = 0;
    this._started = true;
    // 帧首检查上一帧的鼠标是否被 player.update 消费干净（0 才正常）
    this._checkResidue(input);

    const rect = this._rect;
    const nowMs = performance.now();

    // ---- 0. 上下文：平地静止 / 平地行走 / 楼梯（参数 0.4s 平滑过渡）----
    const world = this.phone.world;
    const spd = Math.hypot(player.vel.x, player.vel.z);
    let onStairs = false;
    try {
      onStairs = !!(world && typeof world.isOnStairs === 'function'
        && world.isOnStairs(player.pos.x, player.pos.z, player.feet));
    } catch (e) { onStairs = false; }
    this.ctx = onStairs ? 2 : (spd > 0.6 ? 1 : 0);
    const tg = this.ctx === 2 ? CTX_TABLE.stairs : (this.ctx === 1 ? CTX_TABLE.walk : CTX_TABLE.idle);
    const kCtx = 1 - Math.exp(-CTX_RATE * dt);
    this.enterPitch += (tg.enter - this.enterPitch) * kCtx;
    this.exitPitch += (tg.exit - this.exitPitch) * kCtx;
    this.maxHard += (tg.maxHard - this.maxHard) * kCtx;
    this.camFloor += (tg.camFloor - this.camFloor) * kCtx;
    this.opacityCap += (tg.opacityCap - this.opacityCap) * kCtx;

    // 硬控滞回：进入用 enterPitch，退出用 exitPitch（浅 7–8°）；楼梯上永不硬控
    if (this.ctx === 2) {
      this.hardLock = false;
    } else if (this.hardLock) {
      if (player.pitch >= this.exitPitch) this.hardLock = false;
    } else if (player.pitch <= this.enterPitch) {
      this.hardLock = true;
    }

    // ---- 1. 连续变量：pitch → phoneIn（上下文阈值 + 上限）→ wInteract ----
    const pitch = player.pitch;
    const raw = clamp((pitch - PITCH_ROAD) / (this.enterPitch - PITCH_ROAD), 0, 1);
    this.phoneInTarget = Math.min(smooth01(raw), this.maxHard);
    this.phoneIn += (this.phoneInTarget - this.phoneIn) * (1 - Math.exp(-PHONEIN_RATE * dt));
    this.phoneIn = clamp(this.phoneIn, 0, this.maxHard);

    const wTarget = smooth01((this.phoneIn - INTERACT_LO) / (INTERACT_HI - INTERACT_LO));
    this.wInteract += (wTarget - this.wInteract) * (1 - Math.exp(-INTERACT_RATE * dt));
    this.wInteract = clamp(this.wInteract, 0, 1);

    // ---- 2. 水平 share（相机 X 份额，沿用角度连续曲线）----
    const shareTarget = clamp((pitch - PITCH_FULL_PHONE) / (PITCH_ROAD - PITCH_FULL_PHONE), 0, 1);
    const dShare = clamp(shareTarget - this.share, -SHARE_STEP_MAX, SHARE_STEP_MAX);
    this.share = clamp(this.share + dShare, 0, 1);
    this.camShareX = CAM_SHARE_X_MIN + (1 - CAM_SHARE_X_MIN) * this.share;

    // ---- 3. 垂直分配：硬控时走阻力段；其余上下文按道路曲线并保底 ----
    const W = window.innerWidth || 1280;
    const H = window.innerHeight || 720;
    let yTarget;
    if (input.locked) {
      const m = this._takeMouse(input);
      this._mouseDY = m.y;

      if (this.hardLock) {
        // 看手机（硬控）：只有光标进入顶部区后，上推才累积脱扣
        if (!this.armed && nowMs > this._dropCoolUntil) {
          const cy = rect ? clamp((this._vc.y - rect.y) / rect.h, 0, 1) : 1; // 0=屏幕顶部
          const inTopZone = cy < TOP_ZONE;
          if (inTopZone) {
            if (m.y < 0) this.liftAcc += -m.y;
            else if (m.y > 0) this.liftAcc = Math.max(0, this.liftAcc - m.y * 0.5);
            this.liftAcc *= Math.exp(-LIFT_DECAY * dt);
            if (cy < TOP_EDGE) this.liftAcc += TOP_SELF_RATE * dt;
            if (this.liftAcc > LIFT_THRESHOLD_TOP) {
              this.armed = true;
              this.armT = nowMs;
              this.liftAcc = 0;
              this.dropAcc = 0;
              this.sink = 1;
            }
          } else {
            this.liftAcc = 0;
          }
          yTarget = Math.max(UI_CAM_SHARE_Y, this.camFloor);
        } else if (this.armed) {
          yTarget = ARMED_CAM_SHARE_Y;
          if (m.y > 0) this.dropAcc += m.y;
          else this.dropAcc = Math.max(0, this.dropAcc - (-m.y) * 0.6);
          if (nowMs - this.armT > 250 && this.dropAcc > DROP_THRESHOLD) {
            this.armed = false;
            this.dropAcc = 0;
            this.liftAcc = 0;
            this._dropCoolUntil = nowMs + DROP_COOL_MS;
          }
          if (this.phoneIn < 0.5) {
            this.armed = false;
            this.liftAcc = 0;
            this._dropCoolUntil = nowMs + DROP_COOL_MS;
            yTarget = lerp(0.85, 1.0, this.share);
          }
        } else {
          yTarget = Math.max(UI_CAM_SHARE_Y, this.camFloor);
        }
        // 脱扣过程 smoothstep（120–180ms），不瞬时跳变
        if (this.armed) {
          const k = clamp((nowMs - this.armT) / (ARM_TWEEN_SEC * 1000), 0, 1);
          yTarget = lerp(Math.max(UI_CAM_SHARE_Y, this.camFloor), ARMED_CAM_SHARE_Y, smooth01(k));
        }
      } else {
        // 非硬控：正常道路曲线；不同上下文保底 camShare（走路留更大安全区 / 楼梯永不吞镜头）
        this.liftAcc = 0;
        this.dropAcc = 0;
        this.armed = false;
        let roadY;
        if (this.ctx === 2) roadY = this.camFloor + (1 - this.camFloor) * this.share * 0.5;
        else roadY = lerp(0.85, 1.0, this.share);
        yTarget = Math.max(roadY, this.camFloor);
      }

      // camShareY 平滑：未脱扣时每帧限速；脱扣过渡由 yTarget 的 smoothstep 保证
      if (this.armed) {
        this.camShareY += (yTarget - this.camShareY) * (1 - Math.exp(-18 * dt));
        this.camShareY = clamp(this.camShareY, 0.02, 1);
      } else {
        this.camShareY += (yTarget - this.camShareY) * (1 - Math.exp(-12 * dt));
        this.camShareY = clamp(this.camShareY, this._camSharePrev - CAM_SHARE_STEP, this._camSharePrev + CAM_SHARE_STEP);
        this.camShareY = clamp(this.camShareY, 0.02, 1);
      }
      this._camSharePrev = this.camShareY;

      input.mouseDX = (input.mouseDX || 0) + m.x * this.camShareX;
      input.mouseDY = (input.mouseDY || 0) + m.y * this.camShareY;
      if (rect) {
        if (!this._vcInit) {
          this._vc.x = rect.x + rect.w * 0.5;
          this._vc.y = rect.y + rect.h * 0.6;
          this._vcInit = true;
        }
        this._vc.x = clamp(this._vc.x + m.x * (1 - this.camShareX), rect.x, rect.x + rect.w);
        this._vc.y = clamp(this._vc.y + m.y * (1 - this.camShareY), rect.y, rect.y + rect.h);
      }
    } else {
      this._takeMouse(input);
      this._mouseDY = 0;
      this.camShareY += (lerp(0.85, 1.0, this.share) - this.camShareY) * (1 - Math.exp(-12 * dt));
      if (rect) {
        this._vc.x = clamp(this._raw.x, rect.x, rect.x + rect.w);
        this._vc.y = clamp(this._raw.y, rect.y, rect.y + rect.h);
      }
    }
    this.cursorShareX = 1 - this.camShareX;
    this.cursorShareY = 1 - this.camShareY;
    this.cursor = rect ? { x: this._vc.x, y: this._vc.y } : { x: W / 2, y: H / 2 };
    if (this._downHit) this._dispatchPointer('pointermove', this._downHit, 1);

    // ---- 4. 派生输出（连续）----
    const wTarget2 = smooth01((this.phoneIn - 0.45) / 0.30);
    this.wInteract += (wTarget2 - this.wInteract) * (1 - Math.exp(-INTERACT_RATE * dt));
    this.wInteract = clamp(this.wInteract, 0, 1);
    this.cursorAlpha = smooth01((this.phoneIn - 0.10) / 0.45);
    const ny = rect ? clamp((this.cursor.y - rect.y) / rect.h, 0, 1) : 1;
    this.edgeHint = this.hardLock ? smooth01((0.14 - ny) / 0.14) : 0;
    this.cursorAlpha *= 1 - 0.55 * this.edgeHint;
    this.cursorMode = this.cursorAlpha > 0.02 ? 'screen' : 'hidden';
    this._setShellCursorHidden(this.cursorMode === 'screen');
    try { document.body.classList.toggle('phone-handheld', this.cursorAlpha > 0.05); } catch (e) { /* 无 body */ }

    this.sink *= Math.exp(-4 * dt);
    this._checkStuck(dt, player, input, nowMs);

    this.clarityPhone = Math.min(1, this.phoneIn / Math.max(0.001, this.maxHard));
    this.clarityBg = 1 - this.clarityPhone;
    // 手机不透明度：硬控=1；平地行走时只做"低头瞥一眼"的淡显示（≤0.35，避免忽然硬控）；
    // 楼梯上限 0.7 但保持可读可点
    let opT;
    if (this.hardLock) opT = 1;
    else if (this.ctx === 1) opT = 0.10 + Math.min(0.25, 0.25 * smooth01(raw));
    else opT = 0.60 + 0.40 * smooth01(this.phoneIn / 0.35);
    this.phoneOpacity += (opT - this.phoneOpacity) * (1 - Math.exp(-8 * dt));
    this.phoneOpacity = clamp(this.phoneOpacity, 0, 1);
    this.dofFocus = null;
    this.dofStrength = 0.006 + 0.016 * this.phoneIn;

    // ---- 5. 姿态输出：use 从 0(放平) 连续到 1(抬到眼前) ----
    this.targetRaise = 1;
    this.targetUse = this.phoneIn;
    this.phone.raiseTarget = 1;
    this.phone._useTarget = this.phoneIn;
    player.phoneIn = this.phoneIn;

    this._trace(player);
  }

  // ---------------------------------------------------------------------------
  // 鼠标事件桥（pointer lock 下 DOM UI 收不到鼠标事件）
  // ---------------------------------------------------------------------------
  _dispatchPointer(type, target, buttons) {
    try {
      const pe = new PointerEvent(type, {
        bubbles: true, cancelable: true, composed: true,
        pointerId: 1, pointerType: 'mouse', isPrimary: true,
        button: 0, buttons: buttons || 0,
        clientX: this.cursor.x, clientY: this.cursor.y,
      });
      pe.__ixSynthetic = true;
      target.dispatchEvent(pe);
    } catch (e) { /* 忽略 */ }
  }

  _installBridge() {
    if (typeof window === 'undefined') return;
    const active = () => this.wInteract > 0.25 && this.phone && this.phone.input && this.phone.input.locked;
    const hit = () => {
      try { return document.elementFromPoint(this.cursor.x, this.cursor.y); } catch (e) { return null; }
    };
    this._downHit = null;

    // 吞掉真实 pointer 事件（lock 下 clientX/Y 常为 0，会让滑动手势误判整屏滑动）
    const swallow = (e) => {
      if (e.__ixSynthetic) return;
      if (!active()) return;
      e.stopImmediatePropagation();
    };
    window.addEventListener('pointerdown', swallow, true);
    window.addEventListener('pointermove', swallow, true);
    window.addEventListener('pointerup', swallow, true);
    window.addEventListener('pointercancel', swallow, true);

    window.addEventListener('mousedown', (e) => {
      if (!active() || e.button !== 0) return;
      const el = hit();
      if (!el || !el.closest || !el.closest('.so-ui')) return;
      this._downHit = el;
      e.preventDefault();
      this._dispatchPointer('pointerdown', el, 1);
    }, true);
    window.addEventListener('mousemove', (e) => {
      if (!active() || !this._downHit) return;
      this._dispatchPointer('pointermove', this._downHit, e.buttons || 1);
    }, true);
    window.addEventListener('mouseup', (e) => {
      if (!active() || e.button !== 0) return;
      const el = this._downHit;
      this._downHit = null;
      if (!el) return;
      this._dispatchPointer('pointerup', el, 0);
      try {
        // 点击"光标下的真实元素"（或最近的可点击祖先）—— 不能回退到 .so-ui 根节点，
        // 否则任务栏/搜索框这类子元素自己的 click 处理器收不到（用户抱怨的上半部分点不动）。
        const actual = document.elementFromPoint(this.cursor.x, this.cursor.y) || el;
        let target;
        if (this._clickLegacy) {
          // 旧行为（U29b 复现用）：命中不到可点击元素时回退到 .so-ui 根
          const actionable = actual.closest && (actual.closest('button, .qq-item, .qq-swipe-act, [data-clickable]')
            || actual.closest('.so-ui'));
          target = actionable || actual;
        } else {
          target = (actual.closest && actual.closest('button, .qq-item, .qq-swipe-act, [data-clickable], .qq-search, .qq-topbar')) || actual;
        }
        target.click();
      } catch (err) { /* 忽略 */ }
    }, true);
  }

  debug() {
    return {
      state: this.state,
      phoneIn: +this.phoneIn.toFixed(3),
      phoneInTarget: +this.phoneInTarget.toFixed(3),
      wInteract: +this.wInteract.toFixed(3),
      share: +this.share.toFixed(3),
      camShareX: +this.camShareX.toFixed(3),
      camShareY: +this.camShareY.toFixed(3),
      armed: this.armed,
      liftAcc: +this.liftAcc.toFixed(0),
      cursorCy: (this._rect && this.cursor) ? +((this.cursor.y - this._rect.y) / this._rect.h).toFixed(3) : null,
      dropAcc: +this.dropAcc.toFixed(0),
      edgeHint: +this.edgeHint.toFixed(2),
      sink: +this.sink.toFixed(2),
      stuckCount: (typeof window !== 'undefined' && window.__IX_STUCK ? window.__IX_STUCK.length : 0),
      ctx: this.ctx, hardLock: this.hardLock,
      onStairsNow: !!this.onStairsNow, stairsMix: +(this.stairsMix || 0).toFixed(3),
      pNoneDeg: +((this.pNone || P_NONE_FLAT) * 180 / Math.PI).toFixed(1),
      pFullDeg: +((this.pFull || P_FULL_FLAT) * 180 / Math.PI).toFixed(1),
      enterPitchDeg: +(this.enterPitch * 180 / Math.PI).toFixed(1),
      exitPitchDeg: +(this.exitPitch * 180 / Math.PI).toFixed(1),
      maxHard: +this.maxHard.toFixed(2), camFloor: +this.camFloor.toFixed(2),
      cursorShareX: +this.cursorShareX.toFixed(3),
      cursorShareY: +this.cursorShareY.toFixed(3),
      cursorAlpha: +this.cursorAlpha.toFixed(3),
      phoneOpacity: +this.phoneOpacity.toFixed(3),
      clarityPhone: +this.clarityPhone.toFixed(3),
      clarityBg: +this.clarityBg.toFixed(3),
      cursorMode: this.cursorMode,
      cursor: { x: Math.round(this.cursor.x), y: Math.round(this.cursor.y) },
      dofStrength: this.dofStrength,
      pitch: this.phone._player ? +this.phone._player.pitch.toFixed(3) : null,
      locked: !!(this.phone.input && this.phone.input.locked),
    };
  }
}
