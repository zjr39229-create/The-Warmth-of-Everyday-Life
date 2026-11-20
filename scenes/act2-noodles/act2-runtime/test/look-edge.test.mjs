// 越界阻尼 · 纯逻辑测试（不启浏览器、不需要 three）
//
// 这里锁的是"手感公式"和"没有墙"这两件事。它们坏了在画面上极难发现：
//   · a 写错一个数 → 只是"有点沉/有点滑"，对比不出对错；
//   · 某轴漏了软边界 → 静默退回硬夹，正常视角下和"有阻尼"一样；
//   · 输出被夹 → 表现为"反推半屏画面才动"，但很容易被当成"鼠标没对准"。
// 所以公式级 + 控制器级各测一遍。
//
// 跑法： node test/look-edge.test.mjs
import {
  DEG, RAD, wrapDeg, edgeT, sensMul, inertiaAdd, barrierAdvance, barrierGap,
  excessSigned, excessWindow, sagStep, slewToward,
} from '../src/scene/look-edge.js';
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
  ok(near(wrapDeg(90), 90), 'wrapDeg(90)=90');
  ok(near(wrapDeg(190), -170), 'wrapDeg(190)=−170');
  ok(near(wrapDeg(-190), 170), 'wrapDeg(−190)=170');
  ok(near(wrapDeg(360), 0), 'wrapDeg(360)=0');
  ok(near(wrapDeg(720 + 45), 45), 'wrapDeg(765)=45');
  ok(near(wrapDeg(-720 - 45), -45), 'wrapDeg(−765)=−45');
  // 关键性质：绕一圈之后越界量必须一样（旧代码在 360° 那段会把基准清掉）
  ok(near(excessWindow(300 * RAD, 30), excessWindow(-60 * RAD, 30)), '绕一圈的窗口越界量一致');
}

// --- 2. 指数核 ---
console.log('\n[2] edgeT（e 的 −a·x 次方）');
{
  ok(near(edgeT(0, 0.28), 1), '不越界 = 1');
  ok(near(edgeT(10, 0), 1), 'a=0 = 关闭');
  ok(near(edgeT(-5, 0.28), 1), '负数越界量 = 1（防御）');
  ok(near(edgeT(5, 0.28), Math.exp(-1.4)), 'a=0.28 超 5° = e^−1.4');
  ok(near(edgeT(5, 0.28), 0.2466, 1e-3), 'a=0.28 超 5° ≈ 0.247');
  ok(near(edgeT(10, 0.28), 0.0608, 1e-3), 'a=0.28 超 10° ≈ 0.061');
  ok(near(edgeT(20, 0.28), 0.00370, 1e-4), 'a=0.28 超 20° ≈ 0.0037');
  let mono = true, prev = 2;
  for (let x = 0; x <= 60; x += 0.5) { const t = edgeT(x, 0.2); if (t > prev + 1e-12) mono = false; prev = t; }
  ok(mono, 't 随越界量单调不增');
  ok(edgeT(10000, 0.6) > 0, '极深越界也不会算出 0（防下游 −0 / NaN）');
  // 三个 a 的对比：a 越大越"陡"
  ok(edgeT(8, 0.30) < edgeT(8, 0.16) && edgeT(8, 0.16) < edgeT(8, 0.10), 'a 越大阻力越陡');
}

// --- 3. 两个旋钮 ---
console.log('\n[3] sensMul / inertiaAdd');
{
  ok(near(sensMul(0.25, 1), 0.25), 'wSens=1 时灵敏度倍数 = t（= 旧 edgeK 行为）');
  ok(near(sensMul(0.25, 0), 1), 'wSens=0 时完全不衰减灵敏度');
  ok(near(sensMul(0.25, 0.5), 0.625), 'wSens=0.5 取中');
  ok(near(sensMul(1, 1), 1), '无越界时倍数 = 1');
  ok(sensMul(0.2, 5) <= 0.2 + 1e-9, 'wSens 超界被夹到 1');
  ok(sensMul(0.2, -3) === 1, 'wSens 负值被夹到 0');
  ok(near(inertiaAdd(1, 0.2), 0), '无越界时不加惯性');
  ok(near(inertiaAdd(0.25, 0.2), 0.15), 't=0.25、dSmooth=0.2 → +0.15 s');
  ok(near(inertiaAdd(0, 0.2), 0.2), 't→0 时惯性增量收敛到 dSmooth（有上限，不会爆炸）');
}

// --- 4. ±90° 兜底 ---
console.log('\n[4] barrierAdvance / barrierGap（渐近，不是墙）');
{
  const S = 80, G = 89.5;
  // 起点之下严格恒等
  for (const p of [0, 10, 40, 60, 79.4]) {
    ok(near(barrierAdvance(p * RAD, 0.5 * RAD, S, G), (p + 0.5) * RAD), `${p}° 之下是纯线性`);
  }
  // 一阶连续：起点附近增量和裸角度基本相等（二阶项 E²/2L，0.5° 时只有 0.013°）
  const step = barrierAdvance(79.9 * RAD, 0.5 * RAD, S, G) - 79.9 * RAD;
  ok(near(step, 0.5 * RAD, 0.02 * RAD), `跨过起点连续（增量 ${(step * DEG).toFixed(3)}° ≈ 0.5°）`);
  // 单调、永不达到 guard —— 连甩 1000 次也一样
  let p = 0, mono = true, prevP = -Infinity;
  for (let i = 0; i < 1000; i++) {
    p = barrierAdvance(p, 3 * RAD, S, G);
    if (p * DEG >= prevP - 1e-12) prevP = p * DEG; else mono = false;
  }
  ok(mono, '持续外推时位置单调上升');
  ok(p * DEG < G, `推 1000 × 3° 也到不了 ${G}°（${(p * DEG).toFixed(6)}°）`);
  ok(p * DEG > G - 0.01, '但确实贴得很近（说明是渐近，不是提前停住）');
  // 单帧巨大增量也不会跳过窗口
  const huge = barrierAdvance(0, 89 * RAD, S, G);
  ok(huge * DEG > S && huge * DEG < G, `单帧 89° 的猛甩仍落在 (${S}, ${G}) 内（${(huge * DEG).toFixed(3)}°）`);
  // 往回走必须是原速（不能变成"上去了就下不来"的棘轮）
  const back = barrierAdvance(p, -2 * RAD, S, G);
  ok(back < p && near((p - back) * DEG, 2, 1e-6), `往回是原速（${(p * DEG).toFixed(2)}° − 2° = ${(back * DEG).toFixed(2)}°）`);
  // gap 读数
  ok(near(barrierGap(40 * RAD, S, G), 1), 'gap：起点之下 = 1');
  ok(barrierGap(85 * RAD, S, G) < 0.6 && barrierGap(85 * RAD, S, G) > 0.4, 'gap：85° 剩一半左右');
  ok(barrierGap(89.4 * RAD, S, G) < 0.05, 'gap：贴边时接近 0');
}

// --- 5. 越界量 ---
console.log('\n[5] excessSigned / excessWindow');
{
  ok(near(excessSigned(10 * RAD, 4 * RAD, +1), 6), '抬头：10° 越过 4° = 6');
  ok(near(excessSigned(0 * RAD, 4 * RAD, +1), 0), '软边界之内 = 0');
  ok(near(excessSigned(-60 * RAD, -50 * RAD, -1), 10), '低头：−60 越过 −50 = 10');
  ok(near(excessSigned(50 * RAD, Infinity, +1), 0), '没设软边界 = 0');
  ok(near(excessSigned(-50 * RAD, -Infinity, -1), 0), '向下没设软边界 = 0');
  ok(near(excessWindow(25 * RAD, 30), 0), '窗口内 = 0');
  ok(near(excessWindow(40 * RAD, 30), 10), '窗口外 10°');
  ok(near(excessWindow(-40 * RAD, 30), 10), '左右对称');
  ok(near(excessWindow(360 * RAD, 360), 0), 'soft=360 = 不限');
  ok(near(excessWindow(10 * RAD, 0), 0), 'soft=0 视为不限（避免"锁死"的意外）');
  ok(near(excessWindow(400 * RAD, 30), 10), '超过 360° 的朝向按 wrap 算（400 → 40 → 越界 10）');
}

// --- 6. 回漂 ---
console.log('\n[6] sagStep / slewToward');
{
  ok(near(sagStep(10, 1, 0.016), 0.16, 1e-9), '1/s、16 ms → 每帧还 1.6%');
  ok(near(sagStep(10, 0, 0.016), 0), 'rate=0 不回漂');
  ok(near(sagStep(0, 1, 0.016), 0), '不越界不回漂');
  ok(near(sagStep(10, 100, 0.016), 10), 'rate·dt > 1 时一帧还清（不会过冲成负数）');
  ok(near(slewToward(0, 0.3, 2, 0.016), 0.032, 1e-9), '限速 2/s：一帧最多走 0.032');
  ok(near(slewToward(0.29, 0.3, 2, 0.016), 0.3), '接近时直接到位（不抖）');
  ok(near(slewToward(0.3, 0.1, 2, 0.016), 0.268, 1e-9), '下落同样限速');
  ok(near(slewToward(0, 0.3, 0, 0.016), 0.3), 'rate=0 = 不限速');
}

// --- 7. 控制器级：没有墙 ---
console.log('\n[7] LookController：越界只减速、永不停住');
{
  /** 造一个和 S0 同参的控制器（view 是鸭子类型的 {yaw,pitch}，不需要 three） */
  const mk = (over = {}) => {
    const cfg = {
      sens: 0.002, smoothTime: 0.22, smoothTimeFast: 0.22,
      fastSpeed: 800, fastRange: 15, maxStep: 0.05,
      pitchComfort: 4 * RAD, pitchDownComfort: -50 * RAD, yawComfort: 30 * RAD,
      edgeAUp: 0.28, edgeADown: 0.28, edgeAYaw: 0.28,
      edgeWSens: 1, edgeDSmooth: 0.14, edgeSmoothCap: 0.35, edgeStSlew: 2,
      pitchReturn: 0, edgeReturnDown: 0, edgeReturnYaw: 0,
      edgeBarrierStartDeg: 80, edgeGuardDeg: 89.5,
      ...over,
    };
    const view = { yaw: 0, pitch: 0 };
    return { look: new LookController(view, cfg, 0, 0), view, cfg };
  };
  const pushYaw = (L, view, px, frames) => {
    for (let i = 0; i < frames; i++) { L.look(px, 0, 1); L.update(1 / 60, { sway: false }); }
  };

  // (a) 越界之后还能继续转（旧行为：到 30° 就死住，且目标偷偷涨）
  {
    const { look, view } = mk();
    pushYaw(look, view, 40, 120);        // 1 s、每帧 40 px → 越过 30° 软边界
    const atBoundary = view.yaw * DEG;
    ok(atBoundary > 30, `越过软边界后画面真的动了（${atBoundary.toFixed(1)}° > 30°）`);
    pushYaw(look, view, 40, 120);
    const more = view.yaw * DEG;
    ok(more > atBoundary + 0.1, `继续推还在往里走（${atBoundary.toFixed(1)}° → ${more.toFixed(1)}°）`);
    ok(more < 80, `但被强烈拖住（${more.toFixed(1)}° 远小于原始输入 2 s × 40 px 的 82°）`);
  }

  // (b) 死区 = 0：反推 1 px，下一帧画面必须动（旧 code：要还清偷攒的角度，S0 达 582 px）
  {
    const { look, view } = mk();
    pushYaw(look, view, 160, 120);       // 死命往右推 2 s
    for (let i = 0; i < 120; i++) look.update(1 / 60, { sway: false });  // 等平滑追上目标
    const before = view.yaw;
    look.look(-1, 0, 1);
    look.update(1 / 60, { sway: false });
    ok(view.yaw < before, `反推 1 px 下一帧画面立刻反悔（${(before * DEG).toFixed(3)}° → ${(view.yaw * DEG).toFixed(3)}°）`);
  }

  // (c) 往回拉永远全速：同样 10 px，从越界处往回走的角速度 > 继续往外走的
  {
    const { look, view } = mk();
    pushYaw(look, view, 160, 120);
    look.update(1 / 60, { sway: false });
    const t0 = look.yawTarget;
    look.look(10, 0, 1);
    const outStep = Math.abs(look.yawTarget - t0);
    const t1 = look.yawTarget;
    look.look(-10, 0, 1);
    const inStep = Math.abs(look.yawTarget - t1);
    ok(inStep > outStep * 5, `回拉是全速、外推被衰减（回 ${(inStep * DEG).toFixed(3)}° vs 外 ${(outStep * DEG).toFixed(3)}°）`);
  }

  // (d) 抬头撞不到 ±90°（不是墙，是渐近）
  {
    const { look, view } = mk({ pitchComfort: 40 * RAD, edgeAUp: 0.05 });
    for (let i = 0; i < 60 * 120; i++) { look.look(0, -200, 1); look.update(1 / 60, { sway: false }); }
    const p = look.pitchTarget * DEG;
    ok(Number.isFinite(p) && p < 89.5, `连推 120 s 也到不了 90°（${p.toFixed(2)}°）`);
    ok(p > 45, `但确实推到了很高的位置（${p.toFixed(2)}°，说明不是被墙挡住）`);
    ok(!Number.isNaN(view.pitch), 'view.pitch 没有 NaN');
  }

  // (e) 惯性：外推时变重，回拉时立刻恢复；永远不会超过上限
  {
    const { look } = mk();
    ok(near(look._stEff, 0.22, 1e-9), '初始惯性 = 基准 smoothTime');
    for (let i = 0; i < 60; i++) { look.look(0, -120, 1); look.update(1 / 60, { sway: false }); }
    const heavy = look._stEff;
    ok(heavy > 0.22 + 0.02, `越界外推时惯性上去了（${heavy.toFixed(3)} s）`);
    ok(heavy <= 0.35 + 1e-9, `惯性不超过上限（${heavy.toFixed(3)} ≤ 0.35）`);
    for (let i = 0; i < 5; i++) { look.look(0, 120, 1); look.update(1 / 60, { sway: false }); }
    ok(look._stEff < heavy, `回拉后惯性回落（${look._stEff.toFixed(3)} s）`);
  }

  // (f) 没有软边界配置时 = 老行为（不衰减、不夹）
  {
    const { look, view } = mk({ pitchComfort: Infinity, yawComfort: Infinity, edgeAUp: 0, edgeAYaw: 0 });
    pushYaw(look, view, 100, 60);
    const expected = 100 * 60 * 0.002 * DEG;
    ok(near(look.yawTarget * DEG, expected, 1e-6), `没配软边界时 yaw 目标角是纯线性（${(look.yawTarget * DEG).toFixed(1)}°）`);
  }

  // (g) 数值安全：极端输入不出 NaN / Infinity
  {
    const { look, view } = mk();
    for (let i = 0; i < 500; i++) { look.look(1e6, -1e6, 1); look.update(0.05, { sway: false }); }
    ok(Number.isFinite(view.yaw) && Number.isFinite(view.pitch), '极端输入后 yaw/pitch 仍有限');
    ok(Number.isFinite(look.smoothTime), 'smoothTime 有限');
  }

  // (h) 回漂：推得久也不该比推得短跑得远（平衡点与时长无关）
  {
    const run = (seconds) => {
      const { look } = mk({ pitchReturn: 1.0, edgeAUp: 0.28, pitchComfort: 4 * RAD });
      for (let i = 0; i < 60 * seconds; i++) { look.look(0, -160, 1); look.update(1 / 60, { sway: false }); }
      return look.pitchTarget * DEG;
    };
    const p10 = run(10), p60 = run(60);
    ok(Math.abs(p60 - p10) < 1.5, `回漂给出真正的平衡点（10 s ${p10.toFixed(2)}° vs 60 s ${p60.toFixed(2)}°）`);
  }
}

console.log(`\n${fail === 0 ? '✅' : '❌'} look-edge：${pass} 通过 / ${fail} 失败`);
process.exit(fail === 0 ? 0 : 1);
