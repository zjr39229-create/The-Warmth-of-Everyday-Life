// 结构门禁 ①：单一裁决点（纯 node 动态 stub 注入，无浏览器）
//
// 背景（U39 事故，recon 02 §4.2 / §7-1）：旧 PhoneInteraction 在 `keysEnabled=false` 时
// early-return，把「每帧必须收敛的量」（stairsMix / phoneIn / 光标平滑）冻在原地，
// 导致 trip 时 keysEnabled=false → 平地也举不起手机。
//
// 契约（ACT1-REWRITE-CONTRACTS §0-3 / §5）：每帧必须收敛的量在任何 early-return 之前更新，
// 与输入是否启用无关；phoneIn 是 (pitch, stairsMix) 的纯函数；seek() 能确定性重建同一快照。
//
// 本门禁用 stub player/input/world/phone/messages 构造 PhoneControl（不碰 DOM/THREE）：
//   B. keysEnabled=false + 在楼梯上 → stairsMix 收敛到 >0.9；下楼梯 → 收敛回 <0.1（核心）
//   C. keysEnabled=false 下 pitch 改变 → phoneIn 立刻跟随（纯函数、不冻结）
//   D. camShareY 保底 0.50（平地）/ ≥0.69（楼梯）（U36b/U37b）
//   E. NaN 输入不产生 NaN 快照
//   F. seek() 确定性重建（同一输入两次 seek 快照逐字段相等）
//
// 输出：##RESULT##{name,kind,pass,status,checks,numbers,notes}
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resultFromChecks, emitResult, SCENE_ROOT } from '../../_browser.mjs';

const NAME = 'struct-single-decision';
const CONTROL = path.join(SCENE_ROOT, 'src', 'phone', 'control.js');
const DEG = Math.PI / 180;

const checks = [];
const check = (ok, label, detail = '') => { checks.push({ ok: !!ok, label, detail }); console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? '  (' + detail + ')' : ''}`); };
const numbers = {};
const notes = [];
let pending = null;

function makeStubs() {
  const stubs = {
    onStairs: false,
    player: {
      pos: { x: 0, y: 0, z: 0 },
      feet: 0,
      floor: 0,
      yaw: 0,
      targetYaw: 0,
      pitch: 0,
      targetPitch: 0,
      eyeHeight: 1.6,
      vel: { x: 0, z: 0 },
      lookOverride: null,
    },
    input: {
      keys: new Set(),
      keysEnabled: false,
      enabled: false,
      locked: false,
      mouseDX: 0,
      mouseDY: 0,
      consumeMouse() { return { x: 0, y: 0 }; },
    },
    phone: { pose: null, setControlPose(p) { this.pose = p; } },
    messages: {
      unread: 0, all: [], groups: [], openGroup: null,
      subscribe() { return () => {}; },
      snapshot() { return { unread: 0 }; },
    },
    world: { isOnStairs: () => stubs.onStairs },
  };
  stubs.opts = { player: stubs.player, input: stubs.input, phone: stubs.phone, messages: stubs.messages, world: stubs.world, win: null, doc: null };
  return stubs;
}

const snap = (ctl) => ctl.snapshot();
const finiteIn = (v, lo = 0, hi = 1) => Number.isFinite(Number(v)) && Number(v) >= lo && Number(v) <= hi;

function drive(ctl, frames, dt = 1 / 60) {
  for (let i = 0; i < frames; i++) { ctl.preUpdate(dt); ctl.postUpdate(dt); }
  return snap(ctl);
}

function setPitch(stubs, deg) { stubs.player.pitch = deg * DEG; stubs.player.targetPitch = deg * DEG; }

if (!fs.existsSync(CONTROL)) {
  pending = 'src/phone/control.js 尚未落地（WS2 phone-control 进行中）';
  check(false, 'PhoneControl 模块存在', 'src/phone/control.js missing');
} else {
  try {
    const mod = await import(pathToFileURL(CONTROL).href);
    const PhoneControl = mod.PhoneControl || mod.default || mod.Control;
    numbers.controlApi = Object.keys(mod);
    check(!!PhoneControl, '导出 PhoneControl 类');
    if (!PhoneControl) throw new Error('没有 PhoneControl 导出（期望 PhoneControl 或 default）');

    // ---- B（核心）：keysEnabled=false 下 stairsMix 仍每帧收敛（U39 回归）
    {
      const stubs = makeStubs();
      const ctl = new PhoneControl(stubs.opts);
      stubs.player.pitch = -0.9; // 低头看手机，但不因此跳过收敛
      drive(ctl, 60);
      const flat = snap(ctl);
      numbers.flatStairsMix = flat.stairsMix;
      check(finiteIn(flat.stairsMix) && flat.stairsMix <= 0.01, 'B1. 平地 stairsMix=0', String(flat.stairsMix));
      check(finiteIn(flat.camShareY) && flat.camShareY >= 0.5 - 1e-3, 'B2. 平地 camShareY ≥0.50（永远抬得起头）', String(flat.camShareY));

      stubs.onStairs = true; // 走上楼梯（world.isOnStairs → true）
      const early = drive(ctl, 12);
      const late = drive(ctl, 120);
      numbers.stairsEarly = early.stairsMix;
      numbers.stairsLate = late.stairsMix;
      check(finiteIn(late.stairsMix) && late.stairsMix > 0.9, 'B3. keysEnabled=false + 在楼梯上 → stairsMix 收敛 >0.9（不冻结）', `12帧=${early.stairsMix?.toFixed(3)} 132帧=${late.stairsMix?.toFixed(3)}`);
      check(finiteIn(late.camShareY) && late.camShareY >= 0.69, 'B4. 楼梯 camShareY ≥0.69（U37b floor 0.70）', String(late.camShareY));
      check(late.context === 'stairs' || late.onStairs === true, 'B5. 上下文标记为 stairs', `context=${late.context} onStairs=${late.onStairs}`);

      stubs.onStairs = false;
      const down = drive(ctl, 120);
      numbers.stairsBack = down.stairsMix;
      check(finiteIn(down.stairsMix) && down.stairsMix < 0.1, 'B6. 下楼梯后 stairsMix 收敛回 <0.1（可恢复）', String(down.stairsMix));
    }

    // ---- C：Round4 滚轮 → phoneIn 唯一裁决（pitch 不再驱动 phoneIn） ----
    // 契约（task-25）：WheelEvent 归一化 px 累计 → wheelAmount(0..1) → phoneIn 平滑；楼梯满抬需要 ×~1.7 滚轮量。
    {
      const stubs = makeStubs();
      const ctl = new PhoneControl(stubs.opts);
      stubs.input.enabled = true; // 开播后滚轮才响应（Round4 契约）
      // C0：无滚轮时低头看手机不应再抬起（Round4 关键回归：pitch 与 phoneIn 解耦）
      setPitch(stubs, -60);
      const noWheel = drive(ctl, 40);
      numbers.noWheel = { phoneIn: noWheel.phoneIn, wheel: noWheel.wheel && noWheel.wheel.amount };
      check(finiteIn(noWheel.phoneIn) && noWheel.phoneIn < 0.05, 'C0. pitch 不再驱动 phoneIn（无滚轮即使低头 -60° 也不抬起）', String(noWheel.phoneIn));

      // C1：滚轮向上累计到满量 → phoneIn 抬起到 >0.9
      const full = (noWheel.wheel && Number(noWheel.wheel.fullCurrent)) || 260;
      const w1 = ctl.onWheelDelta(-full * 1.2); // 向上滚=负=抬起
      const down = drive(ctl, 60);
      numbers.phoneInDown = down.phoneIn;
      numbers.wheelDown = down.wheel && down.wheel.amount;
      check(w1 !== false && finiteIn(down.phoneIn) && down.phoneIn > 0.9, 'C1. 滚轮上滚到满量 → phoneIn >0.9（手机居中）', JSON.stringify({ phoneIn: down.phoneIn, amount: numbers.wheelDown }));

      // C2：滚轮向下 → phoneIn <0.1
      ctl.onWheelDelta(full * 1.2); // 向下滚=正=放下
      const up = drive(ctl, 60);
      numbers.phoneInUp = up.phoneIn;
      numbers.wheelUp = up.wheel && up.wheel.amount;
      check(finiteIn(up.phoneIn) && up.phoneIn < 0.1, 'C2. 滚轮下滚回 0 → phoneIn <0.1', JSON.stringify({ phoneIn: up.phoneIn, amount: numbers.wheelUp }));

      // C3：半量滚轮 → phoneIn 单调中值（0.05..0.95，且贴近目标 0.5）
      ctl.onWheelDelta(-full * 0.5); // 半量上滚
      const mid = drive(ctl, 60);
      numbers.phoneInMid = mid.phoneIn;
      numbers.wheelMid = mid.wheel && mid.wheel.amount;
      check(finiteIn(mid.phoneIn) && mid.phoneIn > 0.05 && mid.phoneIn < 0.95, 'C3. 半量滚轮 → phoneIn 单调中值', JSON.stringify({ phoneIn: mid.phoneIn, amount: numbers.wheelMid }));

      // C4：楼梯上下文满抬需要更多滚轮量（低头保护保持）
      stubs.onStairs = true;
      const stubsS = makeStubs();
      stubsS.onStairs = true;
      const ctlS = new PhoneControl(stubsS.opts);
      stubsS.input.enabled = true;
      drive(ctlS, 120); // 先让 stairsMix 收敛到 1（wheelFullAmount 用当前 stairsMix）
      ctlS.onWheelDelta(-full * 1.2); // 平地满量在楼梯上不足（×1.7）
      const stairsPart = drive(ctlS, 60);
      numbers.stairsWheelPart = { phoneIn: stairsPart.phoneIn, amount: stairsPart.wheel && stairsPart.wheel.amount, fullCurrent: stairsPart.wheel && stairsPart.wheel.fullCurrent };
      check(finiteIn(stairsPart.phoneIn) && stairsPart.phoneIn < 0.95, 'C4. 楼梯上下文同样滚轮量抬得更少（低头保护）', JSON.stringify(numbers.stairsWheelPart));
      ctlS.onWheelDelta(-full * 1.2); // 补足楼梯满量
      const stairsFull = drive(ctlS, 60);
      numbers.stairsWheelFull = stairsFull.phoneIn;
      check(finiteIn(stairsFull.phoneIn) && stairsFull.phoneIn > 0.9, 'C5. 楼梯上下文补足滚轮量 → 仍能完全抬起（不卡死）', String(stairsFull.phoneIn));
    }
    // ---- D：NaN 容错
    {
      const stubs = makeStubs();
      const ctl = new PhoneControl(stubs.opts);
      stubs.player.pitch = NaN;
      stubs.player.targetPitch = NaN;
      let ok = true; let s = null;
      try { s = drive(ctl, 30); } catch (e) { ok = false; numbers.nanError = String(e).slice(0, 300); }
      numbers.nanSnapshot = s ? { phoneIn: s.phoneIn, stairsMix: s.stairsMix, camShareY: s.camShareY, cursorAlpha: s.cursorAlpha } : null;
      check(ok && s && finiteIn(s.phoneIn) && finiteIn(s.stairsMix) && finiteIn(s.camShareY) && finiteIn(s.cursorAlpha),
        'D. NaN pitch 不抛异常、输出全部有限', JSON.stringify(numbers.nanSnapshot));
    }

    // ---- E：seek() 确定性重建（同一输入两次 seek 快照逐字段相等）
    {
      const stubs = makeStubs();
      const ctl = new PhoneControl(stubs.opts);
      stubs.onStairs = true;
      setPitch(stubs, -55);
      drive(ctl, 140);
      const a = ctl.seek(5); // 清平滑状态后按当前输入重建
      drive(ctl, 3);
      const b = ctl.seek(5);
      const fields = ['phoneIn', 'stairsMix', 'camShareX', 'camShareY', 'cursorAlpha', 'phoneOpacity', 'clarityPhone'];
      const diffs = fields.map((f) => Math.abs(Number(a[f]) - Number(b[f])));
      numbers.seek = { a: Object.fromEntries(fields.map((f) => [f, a[f]])), maxDiff: Math.max(...diffs) };
      check(Math.max(...diffs) <= 1e-6, 'E. seek(5) 两次结果逐字段相等（确定性重建）', `maxDiff=${numbers.seek.maxDiff}`);

      // seek 后的快照应等于"新实例 + 同输入 + seek"（无历史残差）
      const stubs2 = makeStubs();
      stubs2.onStairs = true;
      setPitch(stubs2, -55);
      const ctl2 = new PhoneControl(stubs2.opts);
      const c = ctl2.seek(5);
      const diffs2 = fields.map((f) => Math.abs(Number(a[f]) - Number(c[f])));
      numbers.seekFresh = { maxDiff: Math.max(...diffs2) };
      check(Math.max(...diffs2) <= 1e-6, 'E2. seek 后快照与新实例一致（无历史依赖）', `maxDiff=${numbers.seekFresh.maxDiff}`);
    }
  } catch (e) {
    check(false, 'PhoneControl 可构造并驱动', String(e).slice(0, 300));
    numbers.error = String((e && e.stack) || e).slice(0, 1500);
  }
}

const result = resultFromChecks({ name: NAME, kind: 'node', checks, numbers, evidence: [], notes, pending });
emitResult(result);
process.exit(result.pass ? 0 : 1);
