// 视角限制 · 纯逻辑测试（不启浏览器、不需要 three）
//
// 这里锁的是两件"在画面上极难发现"的事：
//   1. **输入永远 1:1** —— 同一个鼠标位移，在软边界内外必须给出同样的角度增量。
//      这条一坏，体感就是"鼠标坏了"，而且看上去很像"阻尼没调好"。
//   2. **回拽力把越界量收敛到解析平衡点** —— 快甩不能突破、松手能回到软边界。
//
// 跑法： node test/look-limit.test.mjs
import {
  DEG, RAD, PULL_CAP, wrapDeg, pullRate, equilibriumDeg, relaxAxis,
  excessSigned, excessWindow, samplePullCurve,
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
  ok(near(excessWindow(300 * RAD, 30), excessWindow(-60 * RAD, 30)), '绕一圈后窗口越界量一致');
}

// --- 2. 回拽力 ---
console.log('\n[2] pullRate（r0·(e^(k·e)−1)）');
{
  ok(pullRate(10, 0, 0.4) === 0, '0 强度 = 0（关闭）');
  ok(pullRate(10, 3.5, 0) === 0, '0 陡度 = 0（关闭）');
  ok(pullRate(0, 3.5, 0.4) === 0, '不越界 = 0');
  ok(pullRate(1, 3.5, 0.4, 1) === 0, '恰好在死区边缘 = 0');
  ok(pullRate(0.5, 3.5, 0.4, 1) === 0, '死区之内 = 0');
  ok(near(pullRate(10, 3.5, 0.4), 3.5 * (Math.exp(4) - 1), 1e-6), '死区 0：e=10 → r0(e^4−1)');
  // 小越界时斜率 → r0·k（这就是"第一幕 1.4/s"对应的量）
  const h = 1e-4;
  const slope = pullRate(h, 3.5, 0.4, 0) / h;
  ok(near(slope, 3.5 * 0.4, 1e-3), `小越界斜率 = r0·k = 1.4（实测 ${slope.toFixed(4)}）`);
  const curve = samplePullCurve(3.5, 0.4, 0, 40, 80);
  let mono = true, prev = -1;
  for (const c of curve) { if (c.v < prev - 1e-9) mono = false; prev = c.v; }
  ok(mono, '回拽速度随越界量单调不减');
  ok(pullRate(1000, 3.5, 0.4) <= PULL_CAP, '极端越界被数值上限夹住（不 Infinity）');
  ok(Number.isFinite(pullRate(1e6, 3.5, 0.4)), '超大输入仍然有限');
}

// --- 3. 平衡点 ---
console.log('\n[3] equilibriumDeg');
{
  ok(equilibriumDeg(0, 3.5, 0.4) === 0, '不推 = 0');
  ok(equilibriumDeg(120, 0, 0.4) === 0, '关闭时无平衡点');
  // 反函数：把 e* 代回 pullRate 应该等于 ω
  for (const w of [30, 120, 500, 1500, 3000]) {
    const e = equilibriumDeg(w, 3.5, 0.4, 1);
    const back = pullRate(e, 3.5, 0.4, 1);
    ok(near(back, Math.min(w, PULL_CAP), w * 1e-6), `ω=${w} → e*=${e.toFixed(2)}° → 回拽 ${back.toFixed(1)}°/s`);
  }
  // 关键性质：k 越大，"同样快 12.5 倍"换来的度数越少 = 越"防快甩"
  // （注意：快甩/慢推 的**倍数**只由 r0 决定，k 只缩放绝对值 —— 所以这里
  //   比的是绝对度数差，不是比值。）
  const slow = equilibriumDeg(120, 3.5, 0.4, 1), flick = equilibriumDeg(1500, 3.5, 0.4, 1);
  ok(flick > slow, '快甩比慢推远');
  ok(flick - slow < 8, `k=0.4：快甩只比慢推多 ${(flick - slow).toFixed(1)}°`);
  const slowLoose = equilibriumDeg(120, 3.5, 0.1), flickLoose = equilibriumDeg(1500, 3.5, 0.1);
  ok((flickLoose - slowLoose) > (flick - slow) * 3,
    `k=0.1 时同样 12.5 倍速度要多 ${(flickLoose - slowLoose).toFixed(1)}°（k 越大越防快甩）`);
  ok(near(flick, 16.16, 0.05) && near(slow, 9.91, 0.05),
    `S0 抬头（停靠余量 1°）：慢推 ${slow.toFixed(2)}° / 快甩 ${flick.toFixed(2)}°`);
}

// --- 4. 单帧解析推进 ---
console.log('\n[4] relaxAxis（解析流场）');
{
  // 关闭阻力 = 纯 1:1
  ok(near(relaxAxis(0, 120, 0, 0, 0, 1 / 60), 2), '不设阻力：1 帧 × 120°/s = 2°');
  // 不推时朝软边界衰减，且永不过冲成负数
  // （1.4/s 的时间常数 → 20° 回到 1° 要 3~4 s，所以这里跑 6 s）
  let x = 20;
  for (let i = 0; i < 360; i++) x = relaxAxis(x, 0, 3.5, 0.4, 1, 1 / 60);
  ok(x >= 0.99 && x < 1.05, `松手后停在停靠余量 1°（实测 ${x.toFixed(3)}°）`);
  // 头 0.1 s 内应该已经弹回一大半（弹性手感：先快后慢，不是匀速滑）
  const fast = relaxAxis(16, 0, 3.5, 0.4, 1, 0.1);
  ok(fast < 16 * 0.6, `松手 0.1 s 就弹掉 40% 以上（16° → ${fast.toFixed(2)}°）`);
  let mono = true, prev = 20;
  x = 20;
  for (let i = 0; i < 60; i++) {
    x = relaxAxis(x, 0, 3.5, 0.4, 1, 1 / 60);
    if (x > prev + 1e-12) mono = false;
    prev = x;
  }
  ok(mono, '衰减单调（没有过冲）');
  // 恒定推 → 收敛到解析平衡点
  for (const w of [120, 600, 1500, 3000]) {
    let y = 0;
    for (let i = 0; i < 360; i++) y = relaxAxis(y, w, 3.5, 0.4, 1, 1 / 60);
    const want = equilibriumDeg(w, 3.5, 0.4, 1);
    ok(Math.abs(y - want) < want * 0.02 + 0.05, `推 ${w}°/s：${y.toFixed(2)}° ≈ 解析 ${want.toFixed(2)}°`);
  }
  // 帧长无关：1/30 与 1/120 同一段时间后应当几乎一致
  let a = 20, b = 20;
  for (let i = 0; i < 10; i++) a = relaxAxis(a, 0, 3.5, 0.4, 1, 1 / 30);
  for (let i = 0; i < 40; i++) b = relaxAxis(b, 0, 3.5, 0.4, 1, 1 / 120);
  ok(Math.abs(a - b) < 1e-6, `帧率无关（30fps ${a.toFixed(6)} vs 120fps ${b.toFixed(6)}）`);
  // 往回推不受阻力
  const back = relaxAxis(10, -6000, 3.5, 0.4, 1, 1 / 60);
  ok(back < 10 - 1, `往回推是原速（10° → ${back.toFixed(2)}°，一帧 −100°）`);
}

// --- 5. 控制器级 ---
console.log('\n[5] LookController：1:1 + 回拽');
{
  /** S0 同参 */
  const mk = (over = {}) => {
    const cfg = {
      sens: 0.002, smoothTime: 0.22, smoothTimeFast: 0.22,
      fastSpeed: 800, fastRange: 15, maxStep: 0.05,
      pitchComfort: 4 * RAD, pitchDownComfort: -50 * RAD, yawComfort: 30 * RAD,
      pullUpRate: 3.5, pullUpK: 0.40,
      pullDownRate: 0, pullDownK: 0,
      pullYawRate: 3.0, pullYawK: 0.50,
      pullRestDeg: 1.0,
      pitchGuardDeg: 89.5,
      ...over,
    };
    const view = { yaw: 0, pitch: 0 };
    return { look: new LookController(view, cfg, 0, 0), view, cfg };
  };
  /** 每帧喂固定像素、跑 N 帧（和 main.js 同序：先 look 再 update）。
   *  ω 是**手的角速度**（度/秒），换算成每帧像素：1 px = sens rad。 */
  const DEG_PER_PX = 0.002 * DEG;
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
    look.yawTarget = 40 * RAD;             // 硬塞到越界 10° 的位置
    look._inYaw = 0;
    look.look(10, 0, 1);
    look.applyInputNow();
    const outside = look.yawTarget - 40 * RAD;
    ok(near(inside, outside, 1e-12), `10 px 在边界内外给的角度一致（${(inside * DEG).toFixed(4)}° / ${(outside * DEG).toFixed(4)}°）`);
    ok(near(look.smoothTime, 0.22), '平滑时间常数不随越界变化');
  }

  // (b) 松手：越界量单调回落，并且停在软边界（不会反向越过）
  {
    const { look } = mk();
    look.pitchTarget = 20 * RAD;           // 越界 16°
    let prev = look.pitchTarget;
    let mono = true;
    for (let i = 0; i < 600; i++) {
      look.update(1 / 60, { sway: false });
      if (look.pitchTarget > prev + 1e-12) mono = false;
      prev = look.pitchTarget;
    }
    ok(mono, '松手后目标角单调回落（不会自己往外走）');
    ok(near(look.pitchTarget, 5 * RAD, 2e-3), `最终停在软边界 + 停靠余量 = 5°（实测 ${(look.pitchTarget * DEG).toFixed(2)}°）`);
  }

  // (c) 死区：软边界里侧不拽
  {
    const { look } = mk();
    look.pitchTarget = 3.5 * RAD;          // 在软边界里侧 0.5°（死区 1°）
    for (let i = 0; i < 120; i++) look.update(1 / 60, { sway: false });
    ok(near(look.pitchTarget, 3.5 * RAD, 1e-9), '死区之内一动不动');
  }

  // (d) 恒定推：停在解析平衡点附近（模型和公式必须一致）
  {
    for (const w of [120, 600, 1500, 3000]) {
      const { look } = mk();
      drive(look, w, 6);
      const e = (look.pitchTarget - 4 * RAD) * DEG;
      const want = equilibriumDeg(w, 3.5, 0.40, 1.0);
      ok(Math.abs(e - want) < want * 0.12 + 0.5,
        `推 ${w}°/s 6 s：越界 ${e.toFixed(2)}° ≈ 解析值 ${want.toFixed(2)}°`);
    }
  }

  // (e) 快甩不突破：疯甩 3 s，抬头绝对角仍被压在 ~22° 以内
  {
    const { look } = mk();
    look.look(0, -4000, 1);                // 一帧甩 4000 px（远超真人）
    drive(look, 6000, 3);
    const abs = look.pitch * DEG;
    ok(abs < 26, `疯甩 3 s 之后抬头只有 ${abs.toFixed(1)}°（软边界 4°）`);
    ok(abs > 12, `但也确实推得动（${abs.toFixed(1)}° > 12°）`);
  }

  // (f) 左右同样：能看见街，但停不住
  {
    const { look } = mk();
    drive(look, 1500, 4, 'yaw');
    const abs = look.yaw * DEG;
    ok(abs > 40 && abs < 48, `左右疯推 4 s 到 ${abs.toFixed(1)}°（窗口 30°，平衡点 ≈43.4°）`);
  }

  // (g) 关闭回拽 = 纯 1:1 到数学夹子
  {
    const { look } = mk({ pullUpRate: 0, pullDownRate: 0, pullYawRate: 0 });
    drive(look, 1500, 3);
    ok(look.pitch * DEG > 80, `不设回拽时能一直推到接近 89.5°（${(look.pitch * DEG).toFixed(1)}°）`);
    ok(look.pitch * DEG <= 89.5 + 1e-9, '数学安全线仍然有效');
  }

  // (h) 脚本镜头（set）不被回拽拽走
  {
    const { look } = mk();
    look.set(0, 40 * RAD);                 // 越界 36°
    for (let i = 0; i < 120; i++) look.update(1 / 60, { sway: false });
    ok(near(look.pitchTarget, 40 * RAD, 1e-9), 'set() 之后 2 s 内没有被拽走');
    look.look(0, -10, 1);                  // 玩家一动手 → 恢复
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

  // (j) limitInfo 的口径：eqSlow/eqFlick 是"越界量"，软边界要另外加
  {
    const { look } = mk();
    const i = look.limitInfo();
    ok(near(i.soft.up, 4), 'limitInfo.soft.up = 4°');
    ok(near(i.up.eqSlow, equilibriumDeg(120, 3.5, 0.4, 1.0), 1e-6), 'limitInfo.up.eqSlow 与公式一致');
    ok(i.down.r0 === 0 && i.down.eqSlow === 0, '低头不设阻力时 eq = 0');
  }
}

console.log(`\n${fail === 0 ? '✅' : '❌'} look-limit：${pass} 通过 / ${fail} 失败`);
process.exit(fail === 0 ? 0 : 1);
