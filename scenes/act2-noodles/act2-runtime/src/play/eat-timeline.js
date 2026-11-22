// 一口面的时间轴（纯函数，node 直接可测：test/eat-timeline.test.mjs）。
//
// 为什么单独一个文件：三口的嗦面音效长度**不一样**（3.000 / 8.272 / 4.981 s），
// 而"什么时候低头到位、什么时候起声、什么时候回正、什么时候放开手"必须按同一套规则推出来。
// 如果继续像以前那样在 eatSteps() 里写一串 `wait: CONFIG.eat.end - CONFIG.eat.swap`，
// 改一个数就会整体错位一格 —— 而且错了不会报错，只会"听着不对"。
//
// 规则（导演 2026-11-21 定稿）：
//   ① **音效等镜头到位才起**：lean 从 0 走到 1 的那一刻（CONFIG.eat.in）才算"到了碗边"，
//      在那之前出声就是错位（"我还没低头呢怎么就嗦上了"）；
//   ② **粒子消失的总时长 = 素材里"嗦面"那一段**。三口统一按 3 s 缩放（导演口径：
//      "都按照 3s 的嗦面时间来放缩我们的粒子消失速度"），不随音效长短变 ——
//      第 2、3 口音效后面那截是咀嚼/吧唧，不该让料继续消失；
//   ③ **嗦完就开始回正**：回正的 1.3 s 正好盖住咀嚼/吧唧的第一段；
//   ④ **声音锁压到 max(回正结束, 最后一段声音结束)**，再由调用方松 0.6 s。
//      第 2 口音效（8.27 s）比回正长得多，所以"压着"的尾巴由音效决定，不是由镜头决定。
//
// 所有返回值都是**从点击那一刻算起的秒数**，单位 s。

const num = (v, d) => (Number.isFinite(+v) ? +v : d);

/**
 * @param {object} cfg   CONFIG.eat（in / swap / end / out / particleSec）
 * @param {object|null} take  这一口的音效：{ src, from, dur, gain, fadeIn, fadeOut }
 * @returns {{arriveAt:number, swapAt:number, doneAt:number, outStart:number, freeAt:number,
 *            duckUntil:number, slurpSec:number, audio:{start:number,end:number}|null}}
 */
export function eatSchedule(cfg = {}, take = null) {
  const inSec = num(cfg.in, 0.6);        // 低头到位
  const swapAt = num(cfg.swap, 2.4);     // 碗里面条换一拍
  const doneAt = num(cfg.end, 3.6);      // "咬完"（旧节拍，保留：电量/事件还在这个点上）
  const slurpSec = num(cfg.particleSec, 3.0);   // 粒子消失总时长 = 嗦面那一段
  const outSec = num(cfg.out, 1.3);      // 回正

  const arriveAt = inSec;                       // ★ 到位的时刻 = 音效起点
  const dur = take ? num(take.dur, 0) : 0;
  const audio = dur > 0 ? { start: arriveAt, end: arriveAt + dur } : null;

  // 回正不能早于"咬完"那一拍（旧的 mood/亮度节拍还在它上面），也不早于嗦完
  const outStart = Math.max(doneAt, arriveAt + slurpSec);
  const freeAt = outStart + outSec;
  const duckUntil = Math.max(freeAt, audio ? audio.end : 0);

  return { arriveAt, swapAt, doneAt, outStart, freeAt, duckUntil, slurpSec, audio };
}

/** 第 n 口（1 起）该用哪条音效；表不够长时夹到最后一条（不会没声） */
export function eatTakeFor(takes, n) {
  const list = Array.isArray(takes) ? takes : [];
  if (!list.length) return null;
  const i = Math.max(0, Math.min(list.length - 1, (n | 0) - 1));
  return list[i];
}
