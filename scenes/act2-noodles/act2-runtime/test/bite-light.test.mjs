// core/story.js 里"吃面明暗包络"的自检 —— 纯函数，node 直接跑：
//   node test/bite-light.test.mjs
//
// 为什么值得单测：这段的效果是"暗一下、亮起来、再落回去"，错了不会报错，
// 只会**看起来没变化**（老版那个 ×1.06 就是这样混过去的）。这里把四件事钉死：
//   ① t<0（还没吃）必须**严格为 0** —— 否则世界亮度会在吃之前就漂
//   ② 三段的分界时刻值连续（不跳变），且 t=0 从 0 出发
//   ③ 峰值真的到了 peak（不是"大概"），保持段一直是 peak
//   ④ 落回段在 release + settle.sec 之后**精确等于 settle**
//   ⑤ 三个通道各自独立（appliesTo 之外的不许被改）
import { biteLightAt } from '../src/core/story.js';
import { STORY } from '../src/core/story-data.js';

let fails = 0;
const ok = (cond, msg, extra) => {
  if (!cond) { fails++; console.log('  ✗', msg, extra ?? ''); } else console.log('  ✓', msg);
};
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

const B = {
  pre: { sec: 0.6, bright: -0.10, warmth: -0.02, lift: -0.05 },
  peak: { sec: 2.2, bright: +0.12, warmth: +0.06, lift: +0.05 },
  settle: { sec: 1.3, bright: 0, warmth: 0, lift: 0 },
  appliesTo: ['bright', 'warmth', 'lift'],
};
const HOLD = 5.2;          // eat:free（与 CONFIG.eat 那一口的总长对齐）

console.log('\n[1] 还没吃：必须严格 0');
{
  ok(biteLightAt(B, -1, null).bright === 0, 't<0 时 bright 是 0');
  ok(biteLightAt(B, -0.0001, null).phase === 'idle', 't<0 的 phase = idle');
  ok(biteLightAt(null, 1, null).bright === 0, '没给配方也不炸（返回 0）');
  ok(biteLightAt(B, 0, null).bright === 0, 't=0 从 0 出发（不跳）');
}

console.log('\n[2] 三段的分界连续');
{
  const eps = 1e-6;
  const at = (t) => biteLightAt(B, t, HOLD);
  // ① pre 结束 → ② 起点
  ok(near(at(0.6 - eps).bright, at(0.6 + eps).bright, 1e-4), 'pre→peak 分界不跳（bright）');
  // ② 结束 → ③ 保持
  ok(near(at(2.8 - eps).bright, at(2.8 + eps).bright, 1e-4), 'peak→hold 分界不跳（bright）');
  ok(near(at(2.8).bright, 0.12, 1e-6), '峰值正好等于 peak.bright（+0.12）', at(2.8).bright);
  // ③ 保持到 eat:free 都是峰值
  for (const t of [2.8, 3.5, 4.4, 5.19]) {
    ok(near(at(t).bright, 0.12, 1e-9), `t=${t} 保持段仍是峰值`);
  }
  ok(at(4.0).phase === 'hold', '保持段的 phase = hold');
  // ④ 落回：release + settle.sec 之后精确等于 settle（这里 settle=0）
  ok(near(at(HOLD + 1.3).bright, 0, 1e-9), `t=${HOLD + 1.3} 落回 0（= settle）`);
  ok(at(HOLD + 1.4).phase === 'settle', '落回段的 phase = settle');
  ok(near(at(HOLD + 0.65).bright, 0.06, 2e-3), '落回中点约在一半（smoothstep）', at(HOLD + 0.65).bright);
  // ★ 回归：落回结束之后**不许再往回弹**。smooth(p) 不带夹，p>1 会变负 → 增量反向外推，
  //   实测曾经从 0 爬到 0.24（比峰值 0.12 还高）。这一条钉住 clamp01。
  for (const t of [HOLD + 1.31, HOLD + 2, HOLD + 5, HOLD + 30]) {
    ok(near(at(t).bright, 0, 1e-12), `t=${t} 落回之后一直是 0（不回弹）`, at(t).bright);
  }
  let maxAfter = -Infinity;
  for (let i = 0; i <= 200; i++) {
    const t = HOLD + (5 * i) / 200;
    maxAfter = Math.max(maxAfter, at(t).bright);
  }
  ok(maxAfter <= 0.12 + 1e-9, `落回段全程不超过峰值（max ${maxAfter}）`);
}

console.log('\n[3] 明暗方向：先暗、后亮');
{
  const pre = biteLightAt(B, 0.6, HOLD).bright;
  const peak = biteLightAt(B, 2.8, HOLD).bright;
  ok(pre < -0.09, '前倾段是**负**的（压暗）', pre.toFixed(3));
  ok(peak > 0.11, '吃进去段是**正**的（提亮）', peak.toFixed(3));
  ok(peak - pre > 0.2, '明暗落差够大（>0.2，不然画面上看不出来）', (peak - pre).toFixed(3));
  // 单调：pre 段一路往下
  let mono = true;
  let last = 0;
  for (let i = 0; i <= 20; i++) {
    const v = biteLightAt(B, (0.6 * i) / 20, HOLD).bright;
    if (v > last + 1e-12) mono = false;
    last = v;
  }
  ok(mono, 'pre 段单调下降（不会抖）');
}

console.log('\n[4] 三个通道各走各的');
{
  const v = biteLightAt(B, 0.6, HOLD);
  ok(near(v.warmth, -0.02, 1e-9) && near(v.lift, -0.05, 1e-9), 'warmth / lift 用自己的幅度');
  const B2 = { ...B, pre: { sec: 0.6, bright: -0.1 }, peak: { sec: 2.2, bright: 0.12 } };
  const v2 = biteLightAt(B2, 2.8, HOLD);
  ok(near(v2.warmth, 0, 1e-12) && near(v2.lift, 0, 1e-12), '没写的通道就是 0（不会变成 NaN）');
}

console.log('\n[5] 边界：release 还没到 / 已经在 release 之后');
{
  // releaseT 为 null（还在吃）= 一直保持
  ok(near(biteLightAt(B, 30, null).bright, 0.12, 1e-9), 'releaseT=null 时一直保持在峰值');
  // release 早于峰值段结束（理论上不会发生，但要能正常跑）
  const v = biteLightAt(B, 3.0, 1.0);
  ok(Number.isFinite(v.bright), 'release 早于峰值也不出 NaN', String(v.bright));
}

console.log('\n[6] 数据表里的真实配方也能跑');
{
  const BL = STORY.battery.biteLight;
  ok(!!BL, 'STORY.battery.biteLight 存在');
  const peak = biteLightAt(BL, BL.pre.sec + BL.peak.sec, 5.2);
  ok(Math.abs(peak.bright - BL.peak.bright) < 1e-9, '真实配方的峰值 = 数据表里的 peak.bright', peak.bright);
  ok(peak.bright > 0.1, '真实配方的峰值够亮（>0.1）', peak.bright);
  ok(BL.pre.bright < 0, '真实配方的 pre 是压暗的');
}

console.log(fails ? `\n✗ ${fails} 项没过\n` : '\n✓ 全部通过\n');
process.exit(fails ? 1 : 0);
