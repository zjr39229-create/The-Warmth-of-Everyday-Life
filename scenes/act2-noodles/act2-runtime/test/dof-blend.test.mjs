// 吃面时的景深不跳水（2026-11-22 的回归）
//
// 背景（导演在实机上看出来的）：
//   S1 曾经用 `nearDist === farDist = 1.15` 当"焦点钉死"的暗号。而 S2 的 nearDist 是 0
//   （= 用"眼→碗"的实时距离）。所以第 2 口的 5.4 s 状态渐变里，nearDist 从 1.15 线性插到 0，
//   中途撞上 stage.js 里 `Math.max(0.2, nearDist)` 的夹子：
//     · 焦点先一路**跌到 0.20 m**（碗在 0.43，整碗糊掉约 2 s）；
//     · 等 nearDist 真正到 0，`nearDist > 0` 那一判断翻面，焦点**一帧从 0.20 跳到 0.43（+112%）**。
//   现在改成显式权重 pin / pinDist（对数空间交叉淡化），两条都是合法焦点距离，不会穿过 0。
//
// 这个文件守的就是"别再让它穿过 0"：把 stage.js 的 auto + pin 公式抄一份，
// 逐帧跑三口的渐变，断言 ①没有单帧 >10% 的跳变 ②焦点不越出两端点的 ±10%。
//
// ⚠ fd() 必须和 gfx/stage.js 的 auto 分支保持一致（改了那边记得同步这里）。
import { makeHarness } from './_story-harness.mjs';
import { STORY } from '../src/core/story-data.js';
import { EAT } from '../src/core/eat-config.js';
import { eatSchedule, eatTakeFor } from '../src/play/eat-timeline.js';

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('  ✗', m); } else console.log('  ✓', m); };

const DT = 1 / 60;
const EAT_SEC = eatSchedule(EAT, eatTakeFor(EAT.audio.takes, 1)).freeAt;
const BLEND_EXTRA = (STORY.stateBlend && STORY.stateBlend.endAfter && STORY.stateBlend.endAfter.sec) || 0.5;
// 吃面姿态（lean=1）下"眼→碗"的距离：nearDist=0 时代表 dTarget。
// 实测（浏览器读 channels.dofTarget）：lean=0 → 0.617 m，lean=1 → 0.504 m。
const DTARGET_B = 0.504;

/** stage.js 的焦点公式（auto 分支 + pin 权重） */
function fdOf(d, s = 1) {
  const near = Math.max(0.2, (d.nearDist > 0 ? d.nearDist : DTARGET_B) || 0.6);
  const far = Math.max(near, d.farDist ?? 10);
  let fd = Math.exp(Math.log(near) * s + Math.log(far) * (1 - s));
  const pin = Math.min(1, Math.max(0, d.pin ?? 0));
  if (pin > 0) fd = Math.exp(Math.log(fd) * (1 - pin) + Math.log(Math.max(0.2, d.pinDist ?? 1.15)) * pin);
  return fd;
}

console.log('\n[1] 三口的焦点轨迹');
for (const start of [0, 1, 2]) {
  const H = makeHarness({ startState: start, startBattery: 30 });
  H.story.blend = null;
  H.run(0.2);
  H.story.onBiteStart(EAT_SEC);
  const N = Math.round((EAT_SEC + BLEND_EXTRA) / DT);
  const trace = [];
  let prev = null, biteDone = false, worst = 0, worstAt = 0;
  for (let i = 0; i < N; i++) {
    H.tick(DT);
    if (!biteDone && (i + 1) * DT >= EAT_SEC) { H.story.onBiteEnd(); H.state.bites++; biteDone = true; }
    const fd = fdOf(H.config.dof, 1);
    if (prev != null) {
      const jump = Math.abs(fd - prev) / prev;
      if (jump > worst) { worst = jump; worstAt = (i + 1) * DT; }
    }
    prev = fd; trace.push(fd);
  }
  const from = trace[0], to = trace[trace.length - 1];
  const lo = Math.min(from, to), hi = Math.max(from, to);
  const min = Math.min(...trace), max = Math.max(...trace);
  ok(worst <= 0.10, `第 ${start + 1} 口：单帧最大跳变 ${(worst * 100).toFixed(1)}%（@${worstAt.toFixed(2)}s，应 ≤10%）`);
  ok(min >= lo * 0.9 - 1e-6 && max <= hi * 1.1 + 1e-6,
    `第 ${start + 1} 口：焦点 ${min.toFixed(2)}–${max.toFixed(2)} m 在两端点 ${lo.toFixed(2)}–${hi.toFixed(2)} 之内`);
  H.dispose();
}

console.log('\n[2] "钉死"的语义');
{
  // pin=1 时焦点必须与俯仰无关（低头 / 平视同一个值）
  const s1 = STORY.states[1].dof;
  ok(s1.pin === 1, `S1 pin = ${s1.pin}`);
  ok(Math.abs(fdOf(s1, 1) - fdOf(s1, 0)) < 1e-9,
    `pin=1 时低头/平视同焦点（${fdOf(s1, 1).toFixed(3)} m）`);
  // "松开 pin"（1 → 0）的那一对，nearDist 必须相同 —— 否则 pin 一松，auto 分量会跟着
  // 从 1.15 掉到 0（穿过 0.2 夹子），又是这次那个坑。
  // （pin 从 0 升到 1 的那一对不要求相同：pin 在变大、把 auto 分量压下去，实测不会跳。）
  for (let i = 1; i < STORY.states.length; i++) {
    const a = STORY.states[i - 1].dof, b = STORY.states[i].dof;
    if ((a.pin ?? 0) > (b.pin ?? 0)) {
      ok(a.nearDist === b.nearDist,
        `s${i - 1}→s${i} 在松开 pin，nearDist 必须一致（${a.nearDist} / ${b.nearDist}）`);
    }
  }
  // pin 只能从 1 松开到 0 一次（多段反复钉死/松开就得重新做轨迹回归）
  const pins = STORY.states.map((s) => s.dof.pin ?? 0);
  ok(pins.join(',') === '0,1,0,0', `四段的 pin 序列 = ${pins.join(',')}`);
}

console.log('\n[3] FOV 慢半拍');
{
  // fovLagSec 属于 CONFIG.posture（config.js 为了算姿态 import 了 three，node 读不了），
  // 这里只守"别把它塞进 STORY 造成两处真相"。
  ok(!('fovLagSec' in (STORY.posture || {})), 'fovLagSec 不在 STORY 里（归 CONFIG.posture）');
}

console.log(fails === 0 ? '\n全部通过' : `\n${fails} 项失败`);
process.exit(fails ? 1 : 0);
