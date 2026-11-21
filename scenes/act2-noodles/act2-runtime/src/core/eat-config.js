// 吃面这一口的配置（**纯数据、不 import three**）。
//
// 为什么单独一个文件：时间轴和嗦面音效的表现，node 里的自检（test/eat-timeline.test.mjs）
// 要直接读它来钉规则。config.js 为了算姿态/眼位 import 了 three，在 node 里加载不了 ——
// 于是把这块纯数据挪出来，config.js 只是把它挂上去（`eat: EAT`），一行来源不变。
//
// 2026-11-21 导演定稿的三条规则（实现在 play/eat-timeline.js）：
//   ① 音效**等低头到位**（in）才起，不是一点就响；
//   ② 粒子消失时长 = particleSec（三口统一 3 s，不跟音效长短走）；
//   ③ 声音锁压到 max(回正结束, 声音结束)，再松 duckOutSec。

export const EAT = {
  in: 0.6,      // 前倾用时（= "低头到位"的时刻，音效就在这一刻起）
  swap: 2.4,    // 面条状态切换
  end: 3.6,     // 咬完
  hold: 3.9,    // ⚠ 2026-11-21 起不再驱动回正（回正点改由 particleSec 推，见 play/eat-timeline.js）
  out: 1.3,     // 回位用时
  bites: 3,
  promptAngle: 8,

  // 碗里的料这一口消失多久（秒）。★ 导演口径：**三口统一按"嗦面 3 s"缩放**，
  // 不按音效长短 —— 第 2、3 口音效后面那截是咀嚼/吧唧，料不该跟着继续消失。
  particleSec: 3.0,

  // 嗦面音效（2026-11-21）：三口各自一段原声窗口，走 playWindow（exempt，和聆听同一条通道）。
  // 素材字节一个都没处理，只换播放窗口。
  //   gain 按"三口出声一样响"配（等能量 −35 dB，比聆听对白略靠前）：
  //   素材等能量 −24.26 / −26.40 / −27.72 dB → 0.29 / 0.37 / 0.43。
  audio: {
    duckTo: 0.45,        // 吃面时环境压到 45%（不如聆听压得狠：它是"身体在动"，不是"在听人说话"）
    duckInSec: 0.25,
    duckOutSec: 0.60,    // 松开的时长（规则：压到 max(回正结束, 声音结束) 再松）
    shell: { ambient: 0.55, bgm: 0.70 },
    shellFadeSec: 300,
    takes: [
      // 第 1 口：原文件 3.0–6.0 s（整段都是嗦面）
      { src: './audio/eat_slurp_a.wav', from: 3.0, dur: 3.0, gain: 0.29,
        fadeIn: 0.15, fadeOut: 0.25, note: '3-6-最后_嗦面.wav 的 3–6 s' },
      // 第 2 口：6.0–14.272 s（6–9 嗦面，9 之后是咀嚼）
      { src: './audio/eat_slurp_a.wav', from: 6.0, dur: 8.272, gain: 0.37,
        fadeIn: 0.25, fadeOut: 0.30, note: '3-6-最后_嗦面.wav 的 6 s–结尾' },
      // 第 3 口：12.0–16.981 s（12–14 嗦面，14 之后是咀嚼/吧唧）
      { src: './audio/eat_slurp_b.wav', from: 12.0, dur: 4.9813, gain: 0.43,
        fadeIn: 0.20, fadeOut: 0.30, note: '12-最后嗦面biaji.wav 的 12 s–结尾' },
    ],
  },
};
