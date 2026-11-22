// 第二幕 · 手持物理相机 + 跳过注册表 —— 纯 Node 自检（不开浏览器、不依赖 three）
//
// 跑法： node test/camera-skip.test.mjs
//
// 这里锁的是"在画面上极难发现、但一旦坏了整套手感/流程就错位"的事：
//   相机：1) 旁路必须恒等（没入位/关掉时 eye 就是目标，不许有残留偏移）
//         2) 弹簧收敛（120 Hz 子步在 60/30 Hz 帧率下都不炸、不过冲、2 s 内贴回目标）
//         3) 冲量有重量但不失控（吃一口下沉 ≥5 mm、1.5 s 内回正、不 NaN）
//         4) 转身滚转的**单帧变化率**被硬上限管住（第一幕"生硬"事故的回归）
//         5) 确定性：同一段 dt/输入序列，两台相机逐位相同（没有随机、没有墙钟）
//         6) reset/follow 不产生过渡（重进第二幕不会从旧机位弹过去）
//   跳过：7) 挑选顺序 = priority → 嵌套更深 → 注册更早
//         8) 一次性 / 非一次性 / 不可跳 / canSkip=false 的语义
//         9) fastForward 契约：ctx 带剩余时长、返回 false = 否决且条目保留、抛错不清条目
//        10) unlock（无时间轴的闸门）走单独分支；status()/clear()/重复注册不误删
//        11) 提示 DOM 在 node 下必须空操作（不能抛、不能碰 document）
import assert from 'node:assert';
import {
  HandheldCamera, PARAMS, IMPULSES, smoothNoise, createParams,
} from '../src/scene/camera-physics.js';
import {
  SkipRegistry, SkipHint, installSkipInput, drainTimeline, skip as skipSingleton,
} from '../src/scene/skip.js';

let pass = 0, fail = 0;
const ok = (cond, msg) => {
  if (cond) { pass++; return; }
  fail++;
  console.error('  ✗ ' + msg);
};
const near = (a, b, eps = 1e-6) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= eps;
const finite = (v) => Number.isFinite(v);

// 测试专用参数：把噪声/呼吸关掉，留下纯弹簧（要测噪声时再单独开）
const CALM = {
  noise: { x: 0, y: 0, pitch: 0, yaw: 0, roll: 0 },
  breath: { y: 0, x: 0, pitch: 0 },
};
const fresh = (over = {}) => new HandheldCamera({ ...CALM, ...over });
const stepTo = (cam, target, frames, extra = {}) => {
  for (let i = 0; i < frames; i++) cam.update(1 / 60, { eyeTarget: target, breathing: 0, ...extra });
  return cam.out;
};

// ============================================================ 相机 · 1 旁路
console.log('\n[1] 相机 · 旁路恒等');
{
  const cam = new HandheldCamera();
  const t = { x: 1.25, y: 1.4, z: -0.5 };
  let o = cam.update(1 / 60, { eyeTarget: t, boot: false });
  ok(o.valid === false, 'boot=false → valid=false');
  ok(near(o.eye.x, t.x) && near(o.eye.y, t.y) && near(o.eye.z, t.z), 'boot=false → eye 原样透传');
  ok(o.roll === 0 && o.pitchOffset === 0 && o.yawOffset === 0, 'boot=false → 偏移全 0');
  o = cam.update(1 / 60, { eyeTarget: t, enabled: false });
  ok(o.valid === false && near(o.eye.y, t.y), 'enabled=false → 同样透传');
  // 关掉再打开：必须重新入位，不许从旧状态弹一下（用无噪声参数，验证是"零过渡"而不是"噪声小"）
  const cam2 = fresh();
  cam2.update(1 / 60, { eyeTarget: { x: 9, y: 9, z: 9 }, enabled: false });
  const t2 = { x: 0.1, y: 1.4, z: 0.2 };
  o = cam2.update(1 / 60, { eyeTarget: t2, breathing: 0 });
  ok(o.valid === true, '重新打开 → valid=true');
  ok(near(o.eye.x, t2.x, 1e-9) && near(o.eye.y, t2.y, 1e-9), '重新打开首帧贴到新目标（无过渡）');
  // 旁路时冲量队列要被清掉（否则相机页/出图期间攒的事件会在恢复第一帧一起炸出来）
  const q = [{ kind: 'shot' }];
  cam2.update(1 / 60, { eyeTarget: t2, enabled: false, impulse: q });
  ok(q.length === 0, 'enabled=false 时冲量队列被清空');
}

// ============================================================ 相机 · 2 收敛
console.log('\n[2] 相机 · 弹簧收敛（60 Hz / 30 Hz）');
for (const hz of [60, 30]) {
  const cam = fresh();
  const A = { x: 0, y: 1.40, z: 0 };
  stepTo(cam, A, Math.round(hz * 1.5), { frozen: true });
  const B = { x: 0.18, y: 1.31, z: -0.22 };   // 前倾吃面：眼位沿桌面前移下沉
  let peakLag = 0, maxBody = 0;
  const dt = 1 / hz;
  for (let i = 0; i < hz * 2.5; i++) {
    const o = cam.update(dt, { eyeTarget: B, breathing: 0 });
    peakLag = Math.max(peakLag, o.armLag);
    maxBody = Math.max(maxBody, Math.abs(o.bodyOffset));
  }
  const o = cam.out;
  ok(peakLag > 1e-4, `${hz}Hz：臂有滞后（peakLag=${(peakLag * 1000).toFixed(2)}mm）`);
  ok(peakLag <= PARAMS.arm.maxLag * 1.2, `${hz}Hz：滞后不超上限（${(peakLag * 1000).toFixed(1)}mm ≤ ${(PARAMS.arm.maxLag * 1000).toFixed(0)}mm）`);
  ok(near(o.eye.x, B.x, 0.0015) && near(o.eye.y, B.y, 0.0015) && near(o.eye.z, B.z, 0.0015),
    `${hz}Hz：2.5 s 后贴回目标（误差 ${(Math.abs(o.eye.y - B.y) * 1000).toFixed(2)}mm）`);
  ok(o.armLag < 0.0015, `${hz}Hz：臂滞后收敛（${(o.armLag * 1000).toFixed(2)}mm）`);
  ok(finite(o.eye.x) && finite(o.eye.y) && finite(o.eye.z), `${hz}Hz：无 NaN`);
  ok(Math.abs(o.roll) < 0.002, `${hz}Hz：无转向时滚转≈0`);
}

// ============================================================ 相机 · 3 冲量
console.log('\n[3] 相机 · 冲量重量与回正');
{
  const cam = fresh();
  const t = { x: 0, y: 1.4, z: 0 };
  stepTo(cam, t, 90, { frozen: true });
  cam.update(1 / 60, { eyeTarget: t, breathing: 0, impulse: [{ kind: 'eat', amount: 1 }] });
  let minBody = 0, maxAbsPitch = 0;
  for (let i = 0; i < 120; i++) {
    const o = cam.update(1 / 60, { eyeTarget: t, breathing: 0 });
    minBody = Math.min(minBody, o.bodyOffset);
    maxAbsPitch = Math.max(maxAbsPitch, Math.abs(o.pitchOffset));
  }
  ok(minBody <= -0.005, `吃面冲量让身体下沉（min=${(minBody * 1000).toFixed(1)}mm）`);
  ok(minBody >= -PARAMS.body.maxOffset, '下沉不超过 maxOffset');
  ok(maxAbsPitch > 0.002 && maxAbsPitch <= PARAMS.rot.max + 0.002, `俯仰冲量有量但被夹住（${(maxAbsPitch * 180 / Math.PI).toFixed(2)}°）`);
  const o = cam.out;
  ok(Math.abs(o.bodyOffset) < 0.0015, `1.5 s 内身体回正（${(o.bodyOffset * 1000).toFixed(2)}mm）`);
  ok(Math.abs(o.pitchOffset) < 0.0015, `俯仰回正（${(o.pitchOffset * 180 / Math.PI).toFixed(3)}°）`);

  // 未知 kind 走 generic，不应抛
  const before = cam.out.bodyOffset;
  ok((() => { cam.update(1 / 60, { eyeTarget: t, breathing: 0, impulse: [{ kind: 'nope' }] }); return true; })(), '未知冲量 kind 不抛');
  ok(finite(cam.out.bodyOffset) && cam.out.bodyOffset !== before, '未知 kind 走 generic 分支');
}

// ============================================================ 相机 · 4 滚转速率上限
console.log('\n[4] 相机 · 转身滚转（幅度上限 + 单帧速率上限）');
{
  const cam = fresh();
  const t = { x: 0, y: 1.4, z: 0 };
  stepTo(cam, t, 60, { frozen: true });
  let prev = cam.out.roll;
  let maxStep = 0, maxRoll = 0;
  const dt = 1 / 60;
  // 猛甩 3 rad/s（远超第二幕实际，用来压上限）
  for (let i = 0; i < 120; i++) {
    const o = cam.update(dt, { eyeTarget: t, yawRate: 3.0, breathing: 0 });
    maxStep = Math.max(maxStep, Math.abs(o.roll - prev));
    maxRoll = Math.max(maxRoll, Math.abs(o.roll));
    prev = o.roll;
  }
  ok(maxStep <= PARAMS.roll.rateMax * dt + 1e-6, `单帧滚转 ≤ ${(PARAMS.roll.rateMax * dt * 180 / Math.PI).toFixed(3)}°（实测 ${(maxStep * 180 / Math.PI).toFixed(3)}°）`);
  ok(maxRoll <= PARAMS.roll.max + 1e-6, `滚转幅度 ≤ ${(PARAMS.roll.max * 180 / Math.PI).toFixed(2)}°`);
  ok(maxRoll > 0.002, `甩头确实产生了滚转（${(maxRoll * 180 / Math.PI).toFixed(2)}°）`);
  // 停手 → 回正
  for (let i = 0; i < 120; i++) cam.update(dt, { eyeTarget: t, yawRate: 0, breathing: 0 });
  ok(Math.abs(cam.out.roll) < 0.0008, `停手 2 s 滚转回正（${(cam.out.roll * 180 / Math.PI).toFixed(3)}°）`);
}

// ============================================================ 相机 · 5 确定性
console.log('\n[5] 相机 · 确定性（同输入 → 逐位相同）');
{
  const run = () => {
    const cam = new HandheldCamera();      // 默认噪声/呼吸全开
    const out = [];
    for (let i = 0; i < 240; i++) {
      const lean = i < 120 ? i / 120 : (240 - i) / 120;
      const o = cam.update(1 / 60, {
        eyeTarget: { x: lean * 0.2, y: 1.4 - lean * 0.1, z: 0 },
        yaw: Math.sin(i / 30) * 0.2, pitch: 0, lean, breathing: 0.8,
        impulse: i === 60 ? [{ kind: 'shot' }] : undefined,
      });
      out.push([o.eye.x, o.eye.y, o.eye.z, o.roll, o.pitchOffset, o.yawOffset]);
    }
    return out;
  };
  const a = run();
  const b = run();
  let same = true;
  for (let i = 0; i < a.length; i++) for (let k = 0; k < a[i].length; k++) if (a[i][k] !== b[i][k]) same = false;
  ok(same, '两次独立运行逐位相同（无随机/墙钟）');
  ok(a.every((row) => row.every(finite)), '全程无 NaN');
}

// ============================================================ 相机 · 6 reset/follow/applyTo
console.log('\n[6] 相机 · reset / follow / applyTo');
{
  const cam = fresh();
  stepTo(cam, { x: 0, y: 1.4, z: 0 }, 60);
  cam.reset();
  const t = { x: 0.3, y: 1.2, z: 0.4 };
  const o = cam.update(1 / 60, { eyeTarget: t, breathing: 0 });
  ok(near(o.eye.x, t.x, 1e-9) && near(o.eye.y, t.y, 1e-9), 'reset 后首帧贴位（无旧状态）');

  const view = { eye: { set(x, y, z) { this.x = x; this.y = y; this.z = z; } }, yaw: 0.5, pitch: 0.1 };
  const beforePitch = view.pitch, beforeYaw = view.yaw;
  ok(cam.applyTo(view) === true, 'applyTo 返回 true');
  ok(near(view.eye.x, o.eye.x) && near(view.eye.y, o.eye.y), 'applyTo 写入 eye');
  ok(near(view.pitch, beforePitch + o.pitchOffset), 'applyTo 叠加 pitchOffset');
  ok(near(view.yaw, beforeYaw + o.yawOffset), 'applyTo 叠加 yawOffset');

  const snap = cam.snapshot();
  ok(typeof snap === 'string' || (finite(snap.eye.y) && finite(snap.bodyOffset)), 'snapshot 可读');
}

// ============================================================ 相机 · 7 参数/噪声工具
console.log('\n[7] 相机 · 参数与噪声');
{
  ok(typeof smoothNoise(1.7, 3.3) === 'number' && Math.abs(smoothNoise(1.7, 3.3)) <= 1.2, 'smoothNoise 输出有界');
  const p = createParams({ body: { omega: 4.0 } });
  ok(p.body.omega === 4.0 && p.body.zeta === PARAMS.body.zeta, 'createParams 深覆盖只改目标字段');
  ok(PARAMS.body.omega === 5.0, 'createParams 不污染全局 PARAMS');
  // 噪声随 lean 放大：同一段时间，lean=1 的摇晃幅度应大于 lean=0
  const shake = (lean) => {
    const cam = new HandheldCamera();
    let sum = 0;
    for (let i = 0; i < 300; i++) {
      const o = cam.update(1 / 60, { eyeTarget: { x: 0, y: 1.4, z: 0 }, lean, breathing: 0, frozen: false });
      sum += Math.abs(o.shakeOffset.x) + Math.abs(o.shakeOffset.y);
    }
    return sum;
  };
  ok(shake(1) > shake(0) * 1.15, '前倾时手持噪声更大（lean 调制生效）');
  // frozen 时必须完全无噪声
  const cam = new HandheldCamera();
  for (let i = 0; i < 20; i++) cam.update(1 / 60, { eyeTarget: { x: 0, y: 1.4, z: 0 }, frozen: true });
  ok(cam.out.shakeOffset.x === 0 && cam.out.shakeOffset.y === 0, 'frozen=true → 无手持噪声');
}

// ============================================================ 跳过 · 8 挑选顺序
console.log('\n[8] 跳过 · 挑选顺序（priority → 嵌套更深 → 更早注册）');
{
  const reg = new SkipRegistry();
  const fired = [];
  reg.register('a', { priority: 0, skipMs: 1000, fastForward: () => { fired.push('a'); } });
  reg.register('b', { priority: 5, skipMs: 1000, fastForward: () => { fired.push('b'); } });
  let r = reg.trigger();
  ok(r.ok && r.name === 'b', 'priority 高的先跳');
  ok(fired.join() === 'b', '只调了 b 的回调');
  r = reg.trigger();                       // b 是一次性，已注销
  ok(r.ok && r.name === 'a', 'b 注销后跳 a');

  const reg2 = new SkipRegistry();
  const order = [];
  reg2.register('outer', { fastForward: () => order.push('outer') });
  reg2.register('inner', { parent: 'outer', fastForward: () => order.push('inner') });
  reg2.trigger();
  ok(order.join() === 'inner', '同 priority 时嵌套更深的先跳');
  ok(reg2.has('outer'), '子等待跳完，父条目还在（一次点击 = 一段等待，可再点跳父）');
  reg2.trigger();
  ok(order.join() === 'inner,outer', '再点一次跳到父条目');
  ok(!reg2.has('outer'), '父条目跳完注销');

  const reg3 = new SkipRegistry();
  const seq = [];
  reg3.register('first', { fastForward: () => seq.push('first') });
  reg3.register('second', { fastForward: () => seq.push('second') });
  reg3.trigger();
  ok(seq.join() === 'first', '同优先级按注册顺序（时间轴上更早的）');

  // 不可跳 / canSkip=false
  const reg4 = new SkipRegistry();
  let n4 = 0;
  reg4.register('gate', { nonSkippable: true, fastForward: () => { n4++; } });
  reg4.register('locked', { canSkip: () => false, fastForward: () => { n4++; } });
  ok(reg4.hasSkippable() === false, 'nonSkippable / canSkip=false 不进候选');
  r = reg4.trigger();
  ok(r.ok === false && r.reason === 'nothing-skippable', '没得跳时 ok=false');
  ok(n4 === 0, '不可跳条目回调没被调');
  const st4 = reg4.status();
  ok(st4.nonSkippable.length === 1 && st4.blocked.length === 1, 'status 分类正确');
}

// ============================================================ 跳过 · 9 fastForward 契约
console.log('\n[9] 跳过 · fastForward 契约');
{
  const reg = new SkipRegistry();
  let seen = null;
  reg.register('eat', {
    skipMs: 4900,
    remaining: () => 3200,
    fastForward: (ctx) => { seen = ctx; return 'ok'; },
  });
  const r = reg.trigger({ reason: 'click' });
  ok(r.ok && r.kind === 'timeline', '时间轴等待走 timeline 分支');
  ok(seen && seen.skipMs === 4900, 'ctx 带名义时长');
  ok(seen && seen.remainingMs === 3200, 'ctx 带实时剩余（remaining() 优先）');
  ok(seen && seen.reason === 'click', 'ctx 带触发来源');
  ok(seen && seen.entry && seen.entry.name === 'eat', 'ctx 带条目');
  ok(r.result === 'ok', '回调返回值透传');

  // 返回 false = 否决，条目保留
  const reg2 = new SkipRegistry();
  reg2.register('veto', { fastForward: () => false });
  let r2 = reg2.trigger();
  ok(r2.ok === false && r2.reason === 'vetoed', '返回 false → 否决');
  ok(reg2.has('veto'), '否决后条目保留（可再试）');

  // 抛错：不清条目、记录 lastError
  const reg3 = new SkipRegistry();
  reg3.register('boom', { fastForward: () => { throw new Error('x'); } });
  const r3 = reg3.trigger();
  ok(r3.ok === false && r3.reason === 'callback-threw', '抛错 → ok=false');
  ok(reg3.has('boom'), '抛错后条目保留');
  ok(reg3.status().lastError === 'x', 'lastError 记录原因');

  // unlock（无时间轴闸门）
  const reg4 = new SkipRegistry();
  let unlockArgs = null;
  reg4.register('battery-gate', { unlock: (ctx) => { unlockArgs = ctx; return true; } });
  const r4 = reg4.trigger();
  ok(r4.ok && r4.kind === 'unlock', 'unlock 走 unlock 分支');
  ok(unlockArgs && unlockArgs.name === 'battery-gate', 'unlock 也拿到 ctx');

  // once:false 保留
  const reg5 = new SkipRegistry();
  let c5 = 0;
  reg5.register('again', { once: false, fastForward: () => { c5++; } });
  reg5.trigger(); reg5.trigger();
  ok(c5 === 2 && reg5.has('again'), 'once=false 可反复跳');

  // force：外壳/验收显式点名，可越过 nonSkippable（点击路径永远不带 force）
  const reg6 = new SkipRegistry();
  let gateHits = 0;
  reg6.register('gate', { nonSkippable: true, unlock: () => { gateHits++; return true; } });
  ok(reg6.trigger({ name: 'gate' }).ok === false, 'nonSkippable 名字触发也拒绝');
  const rf = reg6.trigger({ name: 'gate', force: true });
  ok(rf.ok === true && gateHits === 1, 'force 可显式解锁无时间轴闸门');
}

// ============================================================ 跳过 · 10 注册表维护
console.log('\n[10] 跳过 · 注册表维护（句柄 / 重复注册 / clear / drainTimeline）');
{
  const reg = new SkipRegistry();
  const h = reg.register('x', { fastForward: () => {} });
  ok(reg.status().count === 1, 'register 后 count=1');
  h.close();
  ok(reg.has('x') === false, '句柄 close 注销');
  ok(h.close() === false, 'close 幂等');

  // 同名重注册：旧句柄 close 不许误删新条目
  const h1 = reg.register('dup', { fastForward: () => {} });
  const h2 = reg.register('dup', { fastForward: () => {} });
  ok(reg.status().count === 1, '同名重注册只保留一条');
  ok(h1.close() === false, '旧句柄 close 不误删新条目');
  ok(reg.has('dup'), '新条目还在');
  h2.close();

  reg.register('t1', { tags: ['timeline'], fastForward: () => {} });
  reg.register('t2', { tags: ['gate'], unlock: () => true });
  ok(reg.clearTag('timeline') === 1 && reg.status().count === 1, 'clearTag 只清指定类');
  ok(reg.clear() === true && reg.status().count === 0, 'clear 清空');
  ok(reg.clear() === false, '空表 clear 返回 false');

  // 父不存在 → 自动清孤儿子条目
  const reg2 = new SkipRegistry();
  reg2.register('p', { fastForward: () => {} });
  reg2.register('c', { parent: 'p', fastForward: () => {} });
  reg2.unregister('p');
  ok(!reg2.has('c'), '父注销时孤儿条目一起清掉');

  // drainTimeline：把倒计时跑完
  let remain = 1.6, ticks = 0;
  const dr = drainTimeline(() => { remain -= 1 / 30; ticks++; return remain > 0; });
  ok(dr.finished === true && ticks > 40, `drainTimeline 跑完（${ticks} 步）`);
  const dr2 = drainTimeline(() => true, { maxSteps: 5 });
  ok(dr2.finished === false && dr2.steps === 5, 'drainTimeline 有步数上限（防死循环）');

  // 历史/订阅
  const reg3 = new SkipRegistry();
  let subs = 0;
  const off = reg3.subscribe(() => { subs++; });
  reg3.register('h', { fastForward: () => {} });
  ok(subs >= 1, 'subscribe 收到变化');
  reg3.clear();
  off();
  const before = subs;
  reg3.register('h2', { fastForward: () => {} });
  ok(subs === before, '取消订阅后不再收到');
  reg3.trigger();
  ok(reg3.status().history.length >= 1, 'status 带历史');
}

// ============================================================ 跳过 · 11 DOM 缺失时安全
console.log('\n[11] 跳过 · 无 DOM 环境安全降级');
{
  const reg = new SkipRegistry();
  reg.register('w', { skipMs: 900, fastForward: () => {} });
  const hint = new SkipHint({ registry: reg });
  ok(hint.el === null, '无 document 时 SkipHint 不建 DOM');
  ok(hint.update() === false, '无 DOM 时 update 返回 false');
  hint.setLabel('轻点继续');
  hint.dispose();
  const off = installSkipInput({ registry: reg });
  ok(typeof off === 'function', 'installSkipInput 返回卸载函数');
  off();
  ok(skipSingleton instanceof SkipRegistry, '单例 skip 可用');
  // hasSkippable + status.next 与 trigger 的选择一致
  const reg2 = new SkipRegistry();
  reg2.register('early', { skipMs: 100, fastForward: () => {} });
  reg2.register('hot', { priority: 9, skipMs: 200, fastForward: () => {} });
  ok(reg2.hasSkippable() === true, 'hasSkippable=true');
  ok(reg2.status().next && reg2.status().next.name === 'hot', 'status.next 就是点下去会跳的那条');
  ok(IMPULSES.eat.body < 0, '吃面冲量是下沉（body<0）');
}

// ============================================================ 汇总
console.log(`\n${fail === 0 ? '✅' : '❌'}  camera-skip: ${pass} pass / ${fail} fail`);
if (fail > 0) process.exitCode = 1;
