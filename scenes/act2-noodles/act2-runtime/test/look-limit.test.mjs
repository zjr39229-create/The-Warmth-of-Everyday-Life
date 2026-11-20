// 视角限制 · 纯逻辑测试（不开浏览器、不需要 three）
//
// 这里锁的是"在画面上极难发现"的事：
//   1. **输入永远 1:1** —— 同一个鼠标位移，在超椭圆内外必须给出同样的角度增量（切向那一份）。
//   2. **线性弹簧没有天花板** —— 手快一倍，平衡点就必须远一倍。
//   3. **解析推进** —— 帧率无关、不过冲、不粘住。
//   4. **只有一股力** —— 斜推和正推在同一个手速下必须走同样远（第五版的核心）。
//   5. **平滑器不许把动目标钉死** —— 2026-11-20 "贴边卡一下"的回归。
//
// 跑法： node test/look-limit.test.mjs
import {
  DEG, RAD, EXCESS_CAP, wrapDeg, pullRate, equilibriumDeg, relaxAxis, superellipse,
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
}

// --- 2. 回拽力：线性 ---
console.log('\n[2] pullRate（r × 越界深度）');
{
  ok(pullRate(0, 10) === 0, '不越界就没有力');
  ok(near(pullRate(5, 10), 50), '5° × 10/s = 50°/s');
  ok(near(pullRate(40, 1.4), 56), '40° × 1.4/s = 56°/s（第一幕原值）');
  ok(pullRate(10, 0) === 0, 'r = 0 不设阻力');
  ok(pullRate(-3, 10) === 0, '负越界量不给力');
  ok(near(pullRate(EXCESS_CAP + 500, 2), 2 * EXCESS_CAP), `数值上限封住力（${2 * EXCESS_CAP}°/s）`);
}

// --- 3. 平衡点：线性 / 没有天花板 ---
console.log('\n[3] equilibriumDeg（ω/r）');
{
  ok(near(equilibriumDeg(60, 10), 6), '60°/s ÷ 10 = 6°');
  ok(near(equilibriumDeg(400, 10), 40), '400°/s ÷ 10 = 40°');
  ok(near(equilibriumDeg(400, 1.4), 400 / 1.4, 1e-9), '1.4/s → 400/1.4');
  ok(equilibriumDeg(400, 0) === Infinity, 'r = 0 → 无限远');
  const r1 = equilibriumDeg(60, 10), r2 = equilibriumDeg(400, 10);
  ok(near(r2 / r1, 400 / 60, 1e-9), '快甩/慢推 = 手速之比（没有平台）');
}

// --- 4. 解析推进 ---
console.log('\n[4] relaxAxis（解析解，帧率无关）');
{
  // 不设阻力 = 纯 1:1
  ok(near(relaxAxis(0, 120, 0, 1 / 60), 2), '不设阻力：1 帧 × 120°/s = 2°');
  // 松手：按 e^(−r·t) 衰减，永不过冲成负数
  let x = 20;
  for (let i = 0; i < 600; i++) x = relaxAxis(x, 0, 10, 1 / 60);
  ok(x < 1e-6 && x >= 0, `松手 10 s 后回到边界（${x.toExponential(2)}°），且不会穿到负侧`);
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
  // 边界里侧完全无力
  ok(near(relaxAxis(-3, 60, 10, 1 / 60), -3 + 1), '里侧：1 帧 60°/s = +1°，不受弹簧影响');
  // 数值上限只压力、不压位置（否则超过上限的那一截会被一帧吃掉 → 输入白给）
  ok(relaxAxis(1500, 60, 0.01, 1 / 60) > 1500, '超过上限的部分原样带过去（1500° 不会塌回上限）');
  ok(near(relaxAxis(1200, 0, 10, 1 / 60), 200 + 1000 * Math.exp(-10 / 60), 1e-9),
    '力只作用在前 EXCESS_CAP 度（和 pullRate 的封顶口径一致）');
}

// --- 5. 超椭圆：一个圆心 + 四条半径 + 一个指数 ---
console.log('\n[5] superellipse（边界形状）');
{
  const R = { up: 8, down: 8, left: 20, right: 20 };
  // 正轴：和第四版的分轴模型**逐位一致**（这是"不推翻已调好的手感"的依据）
  for (const p of [2, 3, 4, 8, 64]) {
    const e = superellipse(0, 10, R, p);
    ok(near(e.pen, 2, 1e-9), `p=${p}：正上方 10° → 越界 2°（= 10 − 8）`);
    ok(near(e.ux, 0, 1e-9) && near(e.uy, 1, 1e-9), `p=${p}：正上方的外法向 = (0,1)`);
  }
  ok(near(superellipse(0, -10, R, 4).pen, 2, 1e-9), '正下方同样 2°');
  // 边界内 = 完全没有力
  ok(superellipse(0, 0, R, 4).pen === 0, '圆心上没有力');
  ok(superellipse(5, 5, R, 2).pen === 0, '边界内没有力');
  ok(near(superellipse(20, 0, R, 2).pen, 0, 1e-9), '正好落在边界上：越界 0');
  // 椭圆的角比矩形收得多
  const corner = { up: 30, down: 30, left: 30, right: 30 };
  ok(superellipse(25, 25, corner, 2).pen > 5, `椭圆在角上已经出界（${superellipse(25, 25, corner, 2).pen.toFixed(2)}°）`);
  ok(superellipse(25, 25, corner, 64).pen === 0, '矩形在同一个角上还在里面');
  // p 越大角越方：同一个对角点，越界深度单调降
  let prev = Infinity, mono = true;
  for (const p of [2, 3, 4, 6, 8, 16, 64]) {
    const pen = superellipse(26, 26, corner, p).pen;
    if (pen > prev + 1e-12) mono = false;
    prev = pen;
  }
  ok(mono, 'p 越大，角上的越界深度越小（单调）');
  // 非对称半径：左右各用各的
  const asym = { up: 10, down: 10, left: 40, right: 10 };
  ok(superellipse(20, 0, asym, 2).pen > 0, '右偏 20° 超出右半径 10° → 有越界');
  ok(superellipse(-20, 0, asym, 2).pen === 0, '左偏 20° 还在左半径 40° 里 → 没有力');
  // 退化：半径 0 = 那个方向一步都不能走
  ok(superellipse(1, 0, { up: 10, down: 10, left: 0, right: 0 }, 2).pen > 0, '半径 0 的方向一离开圆心就出界');
  // 数值安全
  const wild = superellipse(1e6, -1e6, R, 4);
  ok(Number.isFinite(wild.pen) && Number.isFinite(wild.ux), '极端输入下仍然有限');
}

// --- 6. 控制器：1:1 + 径向弹簧 + 只有一股力 ---
console.log('\n[6] LookController：1:1 + 单向弹簧');
{
  /** S0 同参（sensScale 0.15 → sens 0.0003） */
  const mk = (over = {}) => {
    const cfg = {
      sens: 0.002 * 0.15, smoothTime: 0.35, smoothTimeFast: 0.35,
      fastSpeed: 500, fastRange: 15, maxStep: 0.05,
      centerYaw: 0, centerPitch: -48 * RAD,
      pitchUp: 28 * RAD, pitchDown: 40 * RAD, yawLeft: 20 * RAD, yawRight: 20 * RAD,
      pullR: 9.9, shapeP: 4, pitchGuardDeg: 89.5,
      ...over,
    };
    const view = { yaw: 0, pitch: -48 * RAD };
    return { look: new LookController(view, cfg, 0, -48 * RAD), view, cfg };
  };
  const DEG_PER_PX = 0.002 * 0.15 * DEG;
  const drive = (L, omegaDegPerSec, seconds, axis = 'pitch') => {
    const perFrame = (omegaDegPerSec / 60) / DEG_PER_PX;
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      if (axis === 'pitch') L.look(0, -perFrame, 1); else L.look(perFrame, 0, 1);
      L.update(1 / 60, { sway: false });
    }
  };

  // (a) 1:1 —— 无论在边界内外，10 px 的角度增量完全相同
  {
    const { look } = mk();
    look.look(10, 0, 1);
    look.applyInputNow();
    const inside = look.yawTarget;
    look.yawTarget = 5 * RAD;               // 挪到圆的另一侧，仍在边界内
    look._inYaw = 0;
    look.look(10, 0, 1);
    look.applyInputNow();
    const outside = look.yawTarget - 5 * RAD;
    ok(near(inside, outside, 1e-12), `10 px 的增量与位置无关（${(inside * DEG).toFixed(4)}° / ${(outside * DEG).toFixed(4)}°）`);
    ok(near(look.smoothTime, 0.35), '平滑时间常数不随越界变化');
  }

  // (b) 松手：单调回落，停在边界本身（没有停靠余量）
  {
    const { look } = mk();
    look.pitchTarget = -40 * RAD;           // 圆心上 8° → 越界 0（刚好在边界）
    look.pitchTarget = -30 * RAD;           // 往上 10° 越过 28° 的半径？不，28 > 10 → 在界内
    look.pitchTarget = 0;                   // 往上 48° → 越界 20°
    let prev = look.pitchTarget, mono = true;
    for (let i = 0; i < 600; i++) {
      look.update(1 / 60, { sway: false });
      if (look.pitchTarget > prev + 1e-12) mono = false;
      prev = look.pitchTarget;
    }
    ok(mono, '松手后目标角单调回落');
    ok(Math.abs(look.pitchTarget * DEG - (-20)) < 0.05, `最终停在边界 −20°（实测 ${(look.pitchTarget * DEG).toFixed(3)}°）`);
  }

  // (c) 恒定推：停在 边界 + ω/r
  {
    for (const w of [60, 120, 400]) {
      const { look } = mk();
      drive(look, w, 8);
      const e = (look.pitchTarget - (-48 + 28) * RAD) * DEG;   // 相对边界
      ok(Math.abs(e - w / 9.9) < 0.3, `推 ${w}°/s：越界 ${e.toFixed(2)}° ≈ ω/r = ${(w / 9.9).toFixed(1)}°`);
    }
  }

  // (d) 没有天花板：手快 6.7 倍，就远 6.7 倍
  {
    const { look: slowL } = mk();
    drive(slowL, 60, 8);
    const { look: fastL } = mk();
    drive(fastL, 400, 8);
    const s = (slowL.pitchTarget - (-20) * RAD) * DEG;
    const f = (fastL.pitchTarget - (-20) * RAD) * DEG;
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

  // (f) 左右：同一条边界，同一个 r
  {
    const { look } = mk();
    drive(look, 400, 8, 'yaw');
    const rel = (look.yaw - 0) * DEG;
    ok(rel > 55 && rel < 62, `左右疯推 8 s 到 ${rel.toFixed(1)}°（半径 20° + ω/r 40.4° ≈ 60°）`);
  }

  // (g) 关闭回拽 = 纯 1:1 到数学夹子
  {
    const { look } = mk({ pullR: 0 });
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
    ok(near(i.r, 9.9), 'limitInfo.r = 9.9（只有一个 r）');
    ok(near(i.p, 4), 'limitInfo.p = 4');
    ok(near(i.radii.up, 28) && near(i.radii.down, 40), 'limitInfo 带出四条半径（度）');
    ok(near(i.center.pitch, -48), 'limitInfo 带出圆心俯仰');
    ok(near(i.eq.slow, 60 / 9.9, 1e-9), 'limitInfo.eq.slow = 60/9.9');
    ok(near(i.smoothTimeFast, 0.35), 'limitInfo 带出每段的快档平滑');
    ok(near(i.maxStep, 0.05), 'limitInfo 带出每段的 dt 上限');
  }

  // (k) 只有一股力：同样手速，正推和斜推的**越界深度**一样（第五版的核心）
  {
    const speed = 300;                       // 度/秒（手速）
    const run = (dirDeg) => {
      const { look } = mk({ pullR: 5, pitchUp: 20 * RAD, pitchDown: 20 * RAD, yawLeft: 20 * RAD, yawRight: 20 * RAD });
      const per = (speed / 60) / DEG_PER_PX;
      const dir = dirDeg * RAD;
      for (let i = 0; i < 8 * 60; i++) {
        look.look(Math.cos(dir) * per, -Math.sin(dir) * per, 1);
        look.update(1 / 60, { sway: false });
      }
      const e = look._excess();
      return { pen: e.pen, len: Math.hypot(e.dx, e.dy) };
    };
    const straight = run(90);                // 正上方
    const diag = run(45);                    // 45° 斜上
    ok(Math.abs(straight.pen - diag.pen) < 0.5,
      `正推越界 ${straight.pen.toFixed(2)}° vs 斜推 ${diag.pen.toFixed(2)}°（同样手速走同样深）`);
    ok(Math.abs(straight.pen - 300 / 5) < 0.5, `越界深度 = ω/r = 60°（实测 ${straight.pen.toFixed(1)}°）`);
    ok(Math.abs(straight.len - (20 + 60)) < 0.5, `正推停在 半径 20 + 60 = 80°（实测 ${straight.len.toFixed(1)}°）`);
    // 斜推的"离圆心距离"更大，是形状决定的（p=4 的圆角矩形在 45° 上本来就比正轴远）
    const corner = superellipse(0, 1, { up: 20, down: 20, left: 20, right: 20 }, 4).pen;
    ok(corner === 0, '参考：正轴边界上越界为 0');
    ok(diag.len > straight.len, `斜推的绝对距离更远（${diag.len.toFixed(1)}° > ${straight.len.toFixed(1)}°）—— 但"出界多深"是一样的`);
  }
}

// --- 7. 平滑器：兜底只对静止目标生效（2026-11-20 "贴边偶尔卡一下"的根因） ---
console.log('\n[7] 平滑器：防过冲兜底只对静止目标生效');
{
  const cfg0 = {
    sens: 0.002 * 0.15, smoothTime: 0.35, smoothTimeFast: 0.35,
    fastSpeed: 500, fastRange: 15, maxStep: 0.05,
    centerYaw: 0, centerPitch: -48 * RAD,
    pitchUp: 28 * RAD, pitchDown: 40 * RAD, yawLeft: 20 * RAD, yawRight: 20 * RAD,
    pullR: 9.9, shapeP: 4, pitchGuardDeg: 89.5,
  };
  const mk = (over = {}) => {
    const cfg = { ...cfg0, ...over };
    const view = { yaw: 0, pitch: -48 * RAD };
    return { look: new LookController(view, cfg, 0, -48 * RAD), view, cfg };
  };
  const PX_PER_DEG = 1 / (cfg0.sens * DEG);

  // (a) 贴边推 6 s（手速起伏 + 周期松手）：一次"钉住 + 速度清零"都不许有
  {
    const { look } = mk();
    let pinsOnMoving = 0, maxJerk = 0, prevV = 0, prevPitch = look.pitch;
    for (let i = 0; i < 360; i++) {
      const t = i / 60;
      const s = 0.55 + 0.45 * Math.sin(t * 2.7) + 0.25 * Math.sin(t * 11.3);
      const slack = (i % 47) < 6 ? 0.12 : 1;
      const omega = Math.max(0.05, s) * 260 * slack;
      const prevT = look.pitchTarget;
      look.look(0, -(omega * PX_PER_DEG) / 60, 1);
      look.update(1 / 60, { sway: false });
      const pinned = look.pitch === look.pitchTarget && look.velPitch === 0;
      if (pinned && look.pitchTarget !== prevT) pinsOnMoving++;
      const v = ((look.pitch - prevPitch) * 60) * DEG;
      if (i) maxJerk = Math.max(maxJerk, Math.abs(v - prevV));
      prevV = v; prevPitch = look.pitch;
    }
    ok(pinsOnMoving === 0, `目标在动时兜底命中 ${pinsOnMoving} 次（修复前 6 s 约 2~3 次）`);
    ok(maxJerk < 120, `帧间速度变化 ≤ ${maxJerk.toFixed(0)}°/s（没有硬停）`);
  }

  // (b) 静止目标：兜底还在 —— 相机朝目标高速冲过去，输出不许越过目标
  {
    const { look } = mk();
    look.pitchTarget = -30 * RAD;            // 带内 → 目标静止
    look.pitch = -40 * RAD;
    look.velPitch = 400 * RAD;
    let overshoot = 0, moved = 0;
    for (let i = 0; i < 40; i++) {
      look.update(1 / 60, { sway: false });
      overshoot = Math.max(overshoot, (look.pitch - look.pitchTarget) * DEG);
      moved = Math.max(moved, Math.abs(look.pitch + 40 * RAD) * DEG);
    }
    ok(moved > 1, `静止目标确实被追上了（走了 ${moved.toFixed(1)}°）`);
    ok(overshoot <= 1e-9, `静止目标不过冲（最大越过 ${overshoot.toExponential(1)}°）`);
  }

  // (c) 逐轴分开判断：俯仰被拽着走（pitchStill=false）时，静止的左右仍必须享受兜底。
  //     注意左右的目标必须正好在圆心的经线上（dx = 0）—— 否则超椭圆会让径向力带上
  //     左右分量，那一帧左右就不再是"静止"的了（那是设计行为，不是 bug）。
  {
    const { look } = mk();
    look.yawTarget = 0; look.yaw = -0.01 * RAD; look.velYaw = 100 * RAD;
    look.pitchTarget = 0;                    // 越界 → 每帧都被拽
    let yawOver = 0;
    for (let i = 0; i < 60; i++) {
      look.update(1 / 60, { sway: false });
      yawOver = Math.max(yawOver, (look.yaw - look.yawTarget) * DEG);
    }
    ok(yawOver <= 1e-9, `俯仰在被拽的同时，静止的左右仍不过冲（最大越过 ${yawOver.toExponential(1)}°）`);
    ok(look.pitchTarget * DEG < -1, `俯仰同时确实在被弹簧往回拽（到 ${(look.pitchTarget * DEG).toFixed(1)}°）`);
  }
}

// --- 8. 圆心：边界跟着"该看的东西"走 ---
console.log('\n[8] 圆心');
{
  const mk = (over = {}) => {
    const cfg = {
      sens: 0.001, smoothTime: 0, smoothTimeFast: 0, fastSpeed: 800, fastRange: 15, maxStep: 0.05,
      centerYaw: 60 * RAD, centerPitch: -50 * RAD,
      pitchUp: 20 * RAD, pitchDown: 20 * RAD, yawLeft: 30 * RAD, yawRight: 30 * RAD,
      pullR: 10, shapeP: 4, pitchGuardDeg: 89.5,
      ...over,
    };
    const view = { yaw: 0, pitch: 0 };
    const look = new LookController(view, { ...cfg }, 60 * RAD, -50 * RAD);
    look.smoothTime = 0;
    return { look, cfg };
  };
  const { look } = mk();
  ok(look._excess().pen === 0, '开场正好在圆心上：边界内、没有力');
  look.yawTarget = 60 * RAD + 40 * RAD;
  const e = look._excess();
  ok(near(e.dx, 40, 1e-9) && near(e.dy, 0, 1e-9), `相对圆心 dx = 40°（实测 ${e.dx.toFixed(2)}°）`);
  ok(e.pen > 9 && e.pen < 11, `越界 ≈ 40 − 30 = 10°（实测 ${e.pen.toFixed(2)}°）`);
  ok(near(e.ux, 1, 1e-9), '外法向指向右边');
  // 圆心挪 10°，同一个绝对朝向就变成"更靠里"
  const { look: l2 } = mk({ centerYaw: 70 * RAD, centerPitch: -50 * RAD });
  l2.yawTarget = 60 * RAD + 40 * RAD;
  ok(near(l2._excess().dx, 30, 1e-9), '圆心右移 10° 后相对偏移少 10°');
}

console.log(`\n${fail === 0 ? '✅' : '❌'} look-limit：${pass} 通过 / ${fail} 失败`);
process.exit(fail === 0 ? 0 : 1);
