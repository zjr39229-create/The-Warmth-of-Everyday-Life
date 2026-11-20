// 视角限制 · 纯逻辑测试（不启浏览器、不需要 three）
//
// 这里锁的是三件"在画面上极难发现"的事：
//   1. **输入永远 1:1** —— 同一个鼠标位移，在软边界内外必须给出同样的角度增量。
//   2. **线性弹簧没有天花板** —— 手快一倍，平衡点就必须远一倍（不是"再多推也没用"）。
//   3. **解析推进** —— 帧率无关、不过冲、不粘住（欧拉步进会造出这两种毛病）。
//
// 跑法： node test/look-limit.test.mjs
import {
  DEG, RAD, EXCESS_CAP, wrapDeg, pullRate, equilibriumDeg, relaxAxis,
  excessSigned, excessWindow,
} from '../src/scene/look-limit.js';
import { LookController } from '../src/scene/look.js';

let pass = 0, fail = 0;
const ok = (cond, msg) => {
  if (cond) { pass++; return; }
  fail++;
  console.error('  ✗ ' + msg);
};
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

// --- 1. 角度归一 ---
console.log('\n[1] wrapDeg');
{
  ok(near(wrapDeg(0), 0), 'wrapDeg(0)=0');
  ok(near(wrapDeg(190), -170), 'wrapDeg(190)=−170');
  ok(near(wrapDeg(-190), 170), 'wrapDeg(−190)=170');
  ok(near(wrapDeg(765), 45), 'wrapDeg(765)=45');
  ok(near(excessWindow(20 * RAD, 30), 0), '窗口内没有越界量');
  ok(near(excessWindow(300 * RAD, 30), 270), '不 wrap：300° 就是越界 270°（和施加力的那本账同一坐标）');
  ok(near(excessWindow(400 * RAD, 30), 370), '超过整圈继续累加（400 → 越界 370）');
  ok(near(excessWindow(90 * RAD, 360), 0), 'softDeg ≥ 360 = 不设窗口');
}

// --- 2. 回拽力：线性 ---
console.log('\n[2] pullRate（r × 越界量）');
{
  ok(pullRate(10, 0) === 0, 'r=0 = 关闭');
  ok(pullRate(0, 10) === 0, '不越界 = 0');
  ok(pullRate(-5, 10) === 0, '负数越界 = 0（防御）');
  ok(near(pullRate(10, 1.4), 14), '第一幕原值：10° × 1.4 = 14°/s');
  ok(near(pullRate(30, 1.4), 42), '30° × 1.4 = 42°/s');
  ok(near(pullRate(20, 10) / pullRate(10, 10), 2), '线性：越界翻倍，力也翻倍');
  ok(pullRate(1e6, 10) <= 10 * EXCESS_CAP + 1e-9, '极端越界有数值上限（不 Infinity）');
}

// --- 3. 平衡点：线性 / 没有天花板 ---
console.log('\n[3] equilibriumDeg（ω/r）');
{
  ok(equilibriumDeg(0, 10) === 0, '不推 = 0');
  ok(equilibriumDeg(120, 0) === Infinity, 'r=0（不设阻力）→ Infinity');
  ok(near(equilibriumDeg(60, 10), 6), '60°/s ÷ 10 = 6°');
  ok(near(equilibriumDeg(400, 10), 40), '400°/s ÷ 10 = 40°');
  // 关键：线性 ⇒ 手快 N 倍，远 N 倍（不是"再多推也没用"）
  for (const w of [30, 60, 120, 400, 1200]) {
    ok(near(equilibriumDeg(w * 3, 10) / equilibriumDeg(w, 10), 3, 1e-9), `ω×3 → 平衡点也 ×3（ω=${w}）`);
  }
  ok(equilibriumDeg(400, 10) / equilibriumDeg(60, 10) > 6,
    `快甩/慢推 = ${(equilibriumDeg(400, 10) / equilibriumDeg(60, 10)).toFixed(2)}×（线性，不是平台）`);
}

// --- 4. 解析推进 ---
console.log('\n[4] relaxAxis（解析解，帧率无关）');
{
  // 不设阻力 = 纯 1:1
  ok(near(relaxAxis(0, 120, 0, 1 / 60), 2), '不设阻力：1 帧 × 120°/s = 2°');
  // 松手：按 e^(−r·t) 衰减，永不过冲成负数
  let x = 20;
  for (let i = 0; i < 600; i++) x = relaxAxis(x, 0, 10, 1 / 60);
  ok(x < 1e-6 && x >= 0, `松手 10 s 后回到软边界（${x.toExponential(2)}°），且不会穿到负侧`);
  ok(near(relaxAxis(20, 0, 10, 0.1), 20 * Math.exp(-1), 1e-9), '0.1 s 后 = 20·e^(−10·0.1)');
  // 恒定推 → 收敛到 ω/r
  for (const w of [60, 120, 400, 1200]) {
    let y = 0;
    for (let i = 0; i < 600; i++) y = relaxAxis(y, w, 10, 1 / 60);
    ok(near(y, w / 10, 1e-4), `推 ${w}°/s → ${y.toFixed(3)}° ≈ ω/r = ${(w / 10).toFixed(1)}°`);
  }
  // 帧率无关
  let a = 20, b = 20;
  for (let i = 0; i < 10; i++) a = relaxAxis(a, 0, 10, 1 / 30);
  for (let i = 0; i < 40; i++) b = relaxAxis(b, 0, 10, 1 / 120);
  ok(Math.abs(a - b) < 1e-9, `帧率无关（30fps ${a.toFixed(9)} vs 120fps ${b.toFixed(9)}）`);
  // 往回推不受阻力
  const back = relaxAxis(10, -6000, 10, 1 / 60);
  ok(back < 10 - 1, `往回推是原速（10° → ${back.toFixed(2)}°）`);
  // 软边界里侧完全无力
  ok(near(relaxAxis(-3, 60, 10, 1 / 60), -3 + 1), '里侧：1 帧 60°/s = +1°，不受弹簧影响');
  // 数值上限只压力、不压位置（否则超过上限的那一截会被一帧吃掉 → 输入白给）
  ok(relaxAxis(1500, 60, 0.01, 1 / 60) > 1500, `超过上限的部分原样带过去（1500° 不会塌回上限）`);
  ok(near(relaxAxis(1200, 0, 10, 1 / 60), 200 + 1000 * Math.exp(-10 / 60), 1e-9), '力只作用在前 EXCESS_CAP 度（和 pullRate 的封顶口径一致）');
}

// --- 5. 控制器级 ---
console.log('\n[5] LookController：1:1 + 线性弹簧');
{
  /** S0 同参（sensScale 0.45 → sens 0.0009） */
  const mk = (over = {}) => {
    const cfg = {
      sens: 0.002 * 0.45, smoothTime: 0.22, smoothTimeFast: 0.14,
      fastSpeed: 800, fastRange: 15, maxStep: 0.05,
      pitchComfort: 4 * RAD, pitchDownComfort: -50 * RAD, yawComfort: 30 * RAD,
      pullUpR: 10, pullDownR: 0, pullYawR: 8,
      pitchGuardDeg: 89.5,
      ...over,
    };
    const view = { yaw: 0, pitch: 0 };
    return { look: new LookController(view, cfg, 0, 0), view, cfg };
  };
  const DEG_PER_PX = 0.002 * 0.45 * DEG;
  /** 每帧喂固定像素、跑 N 帧（和 main.js 同序：先 look 再 update） */
  const drive = (L, omegaDegPerSec, seconds, axis = 'pitch') => {
    const perFrame = (omegaDegPerSec / 60) / DEG_PER_PX;
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      if (axis === 'pitch') L.look(0, -perFrame, 1); else L.look(perFrame, 0, 1);
      L.update(1 / 60, { sway: false });
    }
  };

  // (a) 1:1 —— 无论在软边界内外，10 px 的角度增量完全相同
  {
    const { look } = mk();
    look.look(10, 0, 1);
    look.applyInputNow();
    const inside = look.yawTarget;
    look.yawTarget = 40 * RAD;
    look._inYaw = 0;
    look.look(10, 0, 1);
    look.applyInputNow();
    const outside = look.yawTarget - 40 * RAD;
    ok(near(inside, outside, 1e-12), `10 px 在边界内外给的角度一致（${(inside * DEG).toFixed(4)}° / ${(outside * DEG).toFixed(4)}°）`);
    ok(near(look.smoothTime, 0.22), '平滑时间常数不随越界变化');
  }

  // (b) 松手：单调回落，停在软边界本身（没有停靠余量）
  {
    const { look } = mk();
    look.pitchTarget = 20 * RAD;
    let prev = look.pitchTarget, mono = true;
    for (let i = 0; i < 600; i++) {
      look.update(1 / 60, { sway: false });
      if (look.pitchTarget > prev + 1e-12) mono = false;
      prev = look.pitchTarget;
    }
    ok(mono, '松手后目标角单调回落');
    ok(Math.abs(look.pitchTarget * DEG - 4) < 0.05, `最终停在软边界 4°（实测 ${(look.pitchTarget * DEG).toFixed(3)}°）`);
  }

  // (c) 恒定推：停在 ω/r（和解析式一致）
  {
    for (const w of [60, 120, 400]) {
      const { look } = mk();
      drive(look, w, 8);
      const e = (look.pitchTarget - 4 * RAD) * DEG;
      ok(Math.abs(e - w / 10) < 0.3, `推 ${w}°/s：越界 ${e.toFixed(2)}° ≈ ω/r = ${(w / 10).toFixed(1)}°`);
    }
  }

  // (d) 没有天花板：手快 6.7 倍，就远 6.7 倍（不是"再多推也就那样"）
  {
    const { look: slowL } = mk();
    drive(slowL, 60, 8);
    const { look: fastL } = mk();
    drive(fastL, 400, 8);
    const s = (slowL.pitchTarget - 4 * RAD) * DEG;
    const f = (fastL.pitchTarget - 4 * RAD) * DEG;
    ok(f / s > 6 && f / s < 7, `快甩 400°/s 是慢推 60°/s 的 ${(f / s).toFixed(2)}×（线性，无平台）`);
  }

  // (e) 逐帧不抖（解析解的必要条件）
  {
    const { look } = mk();
    drive(look, 400, 6);
    let maxStep = 0, prev = look.pitchTarget;
    for (let i = 0; i < 120; i++) {
      look.look(0, -(400 / 60) / DEG_PER_PX, 1);
      look.update(1 / 60, { sway: false });
      maxStep = Math.max(maxStep, Math.abs((look.pitchTarget - prev) * DEG));
      prev = look.pitchTarget;
    }
    ok(maxStep < 0.35, `稳定后逐帧位移 ≤ ${maxStep.toFixed(3)}°（无锯齿）`);
  }

  // (f) 左右：窗口 + 线性弹簧
  {
    const { look } = mk();
    drive(look, 400, 8, 'yaw');
    const abs = look.yaw * DEG;
    ok(abs > 70 && abs < 90, `左右疯推 8 s 到 ${abs.toFixed(1)}°（窗口 30°，ω/r = 50° → 80°）`);
  }

  // (g) 关闭回拽 = 纯 1:1 到数学夹子
  {
    const { look } = mk({ pullUpR: 0, pullDownR: 0, pullYawR: 0 });
    drive(look, 400, 3);
    ok(look.pitch * DEG > 80, `不设回拽时能一直推到接近 89.5°（${(look.pitch * DEG).toFixed(1)}°）`);
    ok(look.pitch * DEG <= 89.5 + 1e-9, '数学安全线仍然有效');
  }

  // (h) 脚本镜头（set）不被回拽拽走
  {
    const { look } = mk();
    look.set(0, 40 * RAD);
    for (let i = 0; i < 120; i++) look.update(1 / 60, { sway: false });
    ok(near(look.pitchTarget, 40 * RAD, 1e-9), 'set() 之后 2 s 内没有被拽走');
    look.look(0, -10, 1);
    for (let i = 0; i < 60; i++) look.update(1 / 60, { sway: false });
    ok(look.pitchTarget < 40 * RAD - 1e-6, '玩家一动鼠标，回拽立刻恢复');
  }

  // (i) 数值安全
  {
    const { look, view } = mk();
    for (let i = 0; i < 500; i++) { look.look(1e6, -1e6, 1); look.update(0.05, { sway: false }); }
    ok(Number.isFinite(view.yaw) && Number.isFinite(view.pitch), '极端输入后 yaw/pitch 仍有限');
    ok(Math.abs(view.pitch) <= 89.5 * RAD + 1e-9, 'pitch 仍在 ±89.5° 内');
  }

  // (j) limitInfo 口径
  {
    const { look } = mk();
    const i = look.limitInfo();
    ok(near(i.up.r, 10), 'limitInfo.up.r = 10');
    ok(near(i.up.eqSlow, 6), 'limitInfo.up.eqSlow = 60/10 = 6°');
    ok(near(i.smoothTimeFast, 0.14), 'limitInfo 带出每段的快档平滑时间常数');
    ok(near(i.maxStep, 0.05), 'limitInfo 带出每段的 dt 上限');
    ok(i.down.r === 0 && i.down.eqSlow === Infinity, '低头不设阻力 → Infinity');
  }
}

// --- 6. 平滑器：兜底只对静止目标生效（2026-11-20 "贴边偶尔卡一下"的根因） ---
console.log('\n[6] 平滑器：防过冲兜底只对静止目标生效');
{
  // S0 同参（sensScale 0.15 → sens 0.0003）
  const cfg0 = {
    sens: 0.002 * 0.15, smoothTime: 0.35, smoothTimeFast: 0.35,
    fastSpeed: 500, fastRange: 15, maxStep: 0.05,
    pitchComfort: -20 * RAD, pitchDownComfort: -50 * RAD, yawComfort: 20 * RAD,
    pullUpR: 9.9, pullDownR: 0, pullYawR: 8, pitchGuardDeg: 89.5,
  };
  const mk = (over = {}) => {
    const cfg = { ...cfg0, ...over };
    const view = { yaw: 0, pitch: -48 * RAD };
    return { look: new LookController(view, cfg, 0, -48 * RAD), view, cfg };
  };
  const PX_PER_DEG = 1 / (cfg0.sens * DEG);

  // (a) 贴边推 6 s（手速起伏 + 周期松手）：一次"钉住 + 速度清零"都不许有。
  //     夹子的指纹 = 出参精确等于目标、且内部速度精确为 0（见 smoothDamp 注释）。
  {
    const { look } = mk();
    let pinsOnMoving = 0, maxJerk = 0, prevV = 0, prevPitch = look.pitch;
    for (let i = 0; i < 360; i++) {
      const t = i / 60;
      const s = 0.55 + 0.45 * Math.sin(t * 2.7) + 0.25 * Math.sin(t * 11.3);
      const slack = (i % 47) < 6 ? 0.12 : 1;
      const omega = Math.max(0.05, s) * 260 * slack;          // 度/秒
      const prevT = look.pitchTarget;
      look.look(0, -(omega * PX_PER_DEG) / 60, 1);
      look.update(1 / 60, { sway: false });
      const pinned = look.pitch === look.pitchTarget && look.velPitch === 0;
      if (pinned && look.pitchTarget !== prevT) pinsOnMoving++;
      const v = ((look.pitch - prevPitch) * 60) * DEG;
      if (i) maxJerk = Math.max(maxJerk, Math.abs(v - prevV));
      prevV = v; prevPitch = look.pitch;
    }
    ok(pinsOnMoving === 0, `目标在动时兜底命中 ${pinsOnMoving} 次（修复前 6 s 约 2~3 次；命中 = 速度被一帧清零）`);
    ok(maxJerk < 120, `帧间速度变化 ≤ ${maxJerk.toFixed(0)}°/s（没有硬停）`);
  }

  // (b) 静止目标：兜底还在 —— 相机朝目标高速冲过去，输出不许越过目标
  {
    const { look } = mk();
    look.pitchTarget = -30 * RAD;        // 带内 → 目标静止（不会被弹簧拽走）
    look.pitch = -40 * RAD;
    look.velPitch = 400 * RAD;           // 朝目标猛冲（旧兜底的适用场景）
    let overshoot = 0, moved = 0;
    for (let i = 0; i < 40; i++) {
      look.update(1 / 60, { sway: false });
      overshoot = Math.max(overshoot, (look.pitch - look.pitchTarget) * DEG);
      moved = Math.max(moved, Math.abs(look.pitch + 40 * RAD) * DEG);
    }
    ok(moved > 1, `静止目标确实被追上了（走了 ${moved.toFixed(1)}°）`);
    ok(overshoot <= 1e-9, `静止目标不过冲（最大越过 ${overshoot.toExponential(1)}°）`);
  }

  // (c) 逐轴分开判断：俯仰被弹簧拽着走（pitchStill=false）时，
  //     静止的左右仍必须享受兜底 —— 不能一刀切、也不能串轴。
  {
    const { look } = mk();
    look.yawTarget = 5 * RAD; look.yaw = 4 * RAD; look.velYaw = 100 * RAD;  // 朝静止目标冲
    look.pitchTarget = 0;                                   // 越界 → 每帧都被拽
    let yawOver = 0;
    for (let i = 0; i < 60; i++) {
      look.update(1 / 60, { sway: false });
      yawOver = Math.max(yawOver, (look.yaw - look.yawTarget) * DEG);
    }
    ok(yawOver <= 1e-9, `俯仰在被拽的同时，静止的左右仍不过冲（最大越过 ${yawOver.toExponential(1)}°）`);
    ok(look.pitchTarget * DEG < -1, `俯仰同时确实在被弹簧往回拽（到 ${(look.pitchTarget * DEG).toFixed(1)}°）`);
  }
}

// --- 7. 左右：±180° 不是断点（2026-11-20 第二个 bug） ---
console.log('\n[7] 左右 360°：越界量和方向必须出自同一个坐标');
{
  const cfgY = {
    sens: 0.002 * 0.4, smoothTime: 0.26, smoothTimeFast: 0.26,
    fastSpeed: 550, fastRange: 20, maxStep: 0.05,
    pitchComfort: 10 * RAD, pitchDownComfort: -60 * RAD, yawComfort: 35 * RAD,
    pullUpR: 3, pullDownR: 0, pullYawR: 2, pitchGuardDeg: 89.5,
  };
  const mkY = (over = {}) => {
    const cfg = { ...cfgY, ...over };
    const view = { yaw: 0, pitch: 0 };
    const look = new LookController(view, cfg, 0, 0);
    look.smoothTime = 0;          // 只看目标角本身
    return { look, view, cfg };
  };
  const PX = 1 / (cfgY.sens * DEG);
  const push = (look) => { look.look((380 * PX) / 60, 0, 1); look.update(1 / 60, { sway: false }); };

  // (a) 相对 250°：拉力还在、而且真的在往回拽。
  //     旧实现把越界量算成 −(250+35) → 负数 → 静默失效（面板却显示 201°/s）。
  {
    const { look } = mkY();
    look.yawTarget = 250 * RAD;
    const before = look.yawTarget;
    look.update(1 / 60, { sway: false });
    const moved = (look.yawTarget - before) * DEG;
    ok(look._pullYaw > 200, `相对 250° 时回拽 ${look._pullYaw.toFixed(0)}°/s（≈ r·215，旧实现是 0）`);
    ok(moved < -1, `并且真的在往回拽：一帧 ${moved.toFixed(2)}°（旧实现恒为 0）`);
  }

  // (b) 弱阻力下一路推过整圈：单调、无跳变、圈数保留。
  //     这条锁的是"别用重建绝对位置的办法修 bug"（那样会丢圈数 / 跳 360°）。
  {
    const { look } = mkY({ pullYawR: 0.05 });
    let mono = true, maxStep = 0, prev = look.yawTarget, steps = [];
    for (let i = 0; i < 200; i++) {                 // 380°/s × 200 帧 ≈ 800°
      push(look);
      const d = (look.yawTarget - prev) * DEG;
      steps.push(d);
      if (d < -1e-9) mono = false;
      maxStep = Math.max(maxStep, Math.abs(d));
      prev = look.yawTarget;
    }
    const total = look.yawTarget * DEG;
    ok(mono && steps.every((d) => d > 0), '过 360° 全程单调（没有一帧倒退）');
    ok(maxStep < 8, `单帧最大位移 ${maxStep.toFixed(2)}°（没有 360° 跳变）`);
    ok(total > 360, `累计圈数保留（yawTarget = ${total.toFixed(0)}°，没有被重建清零）`);
  }

  // (c) 强阻力：停在 soft + ω/r = 35 + 190 = 225° 并稳住（旧实现过了 180° 就没阻力，
  //     会一路转到整圈再开始逐帧来回震荡）
  {
    const { look } = mkY({ pullYawR: 2 });
    for (let i = 0; i < 300; i++) push(look);
    const rel = look.yawTarget * DEG;
    ok(rel > 200 && rel < 250, `停在 ${rel.toFixed(0)}°（窗 35° + ω/r 190° = 225°）`);
    let prev = look.yawTarget, mono = true, maxStep = 0;
    for (let i = 0; i < 90; i++) {                  // 松手 1.5 s
      look.update(1 / 60, { sway: false });
      const d = (look.yawTarget - prev) * DEG;
      if (d > 1e-9) mono = false;
      maxStep = Math.max(maxStep, Math.abs(d));
      prev = look.yawTarget;
    }
    ok(mono, '松手后单调回落到窗口（没有逐帧来回震荡）');
    ok(maxStep < 8, `回落时单帧最大位移 ${maxStep.toFixed(2)}°`);
  }
}

console.log(`\n${fail === 0 ? '✅' : '❌'} look-limit：${pass} 通过 / ${fail} 失败`);
process.exit(fail === 0 ? 0 : 1);
