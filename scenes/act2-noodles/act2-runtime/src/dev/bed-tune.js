// 背景音（bed）调参台（?tune=bed）—— 纯数据 schema，面板本体是 dev/tuner.js。
//
// 调的是 audio.json 的 `quality` 段（引擎里是同一个对象，改一下下一帧就生效）：
//   lowpass  截止频率   —— 闷 / 隔一层墙。S0 建议 700~1200 Hz，S3 开到 18 kHz。
//   crush    位深+干湿  —— 量化噪点 / 颗粒感。S0 建议 8~9 bit、干湿 0.35~0.55。
//   flutter  深度       —— 极慢的音量抖动（0.19 Hz ≈ 5 s 一次），S0 建议 0.08~0.16。
// 三条都是**播放侧**节点参数，音频文件一个字节都不动（同嗦面那套 high-shelf）。
//
// 两个 URL 开关在面板外：
//   ?bedFx=0     整条质感链旁路（听原声，A/B 用）
//   ?bedXfade=0  循环接缝不交叉淡化（听接缝本身，A/B 用）
//
// 注意：这里改了 clarity 只是**预览**（直接写引擎）。情节层下次换档会把它盖回去，
// 那是正常的 —— 面板是给"素材刚到手、先把 S0 调对"用的。
import { openTuner } from './tuner.js';

/** S0 / S1 / S2 / S3 的 clarity（和 core/story-data.js 的 states[].audio.clarity 一致） */
const CLARITY = [0.05, 0.40, 0.72, 1.00];
const NAMES = ['S0', 'S1', 'S2', 'S3'];

/** schema 里的两个端点：数组下标 0 = clarity 0、1 = clarity 1（不是 S0/S3，是插值两端） */
const p = (base, i) => `${base}.${i}`;

export function makeBedSchema(audio) {
  const groups = [
    {
      name: '说明',
      items: [
        { type: 'note',
          text: '这一页改的是 audio.json 的 quality 段（播放侧质感链），文件不动。\n'
              + '每个滑条的 [0] / [1] 是**插值两端**：clarity 0 → 1。S0 实际是 0.05，S3 是 1.00，\n'
              + '所以 S0 听到的值比 [0] 端再开一点点（频率是等比插值，约高 17%，听不出来）。' },
      ],
    },
    {
      name: '闷 · 低通（模糊的主旋钮）',
      items: [
        { type: 'note',
          text: '低通现在串 **2 级**（24 dB/oct）。一级 935 Hz 只把这段素材的重心从 665 Hz 压到 315 Hz，\n'
              + '听感只是"闷一点"；两级才是"隔一堵墙"。级数在 audio.json 的 quality.lowpass.stages。' },
        { path: p('quality.lowpass.freq', 0), label: '截止 · S0', min: 200, max: 8000, step: 50, fmt: 0, unit: 'Hz',
          hint: 'S0 时高频全被砍掉 = 听不清。500~700 是"隔两堵墙"，900~1200 还能听出是街。' },
        { path: p('quality.lowpass.freq', 1), label: '截止 · 全开', min: 4000, max: 20000, step: 100, fmt: 0, unit: 'Hz',
          hint: 'S3 的值。16000 以上人耳基本听不出差别，18k 等于透明。' },
        { path: 'quality.lowpass.q', label: 'Q（共振）', min: 0.3, max: 3, step: 0.05, fmt: 2,
          hint: '0.707 = 最平（Butterworth）。1.2~1.6 会在截止点附近鼓一点，像"手捂耳朵"，但会哼。' },
      ],
    },
    {
      name: '噪点 · 量化（颗粒的主旋钮）',
      items: [
        { path: p('quality.crush.bits', 0), label: '位深 · S0', min: 3, max: 16, step: 0.5, fmt: 1, unit: 'bit',
          hint: '8.5 bit（缺省）≈ 加进去的噪声比 bed 低 19 dB：听得见"沙沙"的颗粒。7 bit 就很"坏"了，10 bit 只剩毛边。' },
        { path: p('quality.crush.bits', 1), label: '位深 · 全开', min: 8, max: 16, step: 0.5, fmt: 1, unit: 'bit',
          hint: '16 = 满幅 32768 级，等于原样。' },
        { path: p('quality.crush.mix', 0), label: '干湿 · S0', min: 0, max: 1, step: 0.01, fmt: 2,
          hint: '0 = 完全不量化。0.45（缺省）颗粒明显但底子还在；0.7 以上开始像收音机。' },
        { path: p('quality.crush.mix', 1), label: '干湿 · 全开', min: 0, max: 1, step: 0.01, fmt: 2,
          hint: 'S3 应该是 0（干净）。' },
      ],
    },
    {
      name: '晃 · 慢速音量抖动（眩晕，很轻）',
      items: [
        { path: 'quality.flutter.rate', label: '速率', min: 0.02, max: 2, step: 0.01, fmt: 2, unit: 'Hz',
          hint: '0.19 Hz ≈ 5 s 一次。太快会变成"震音"，很怪；0.1~0.3 才是"世界在轻轻晃"。' },
        { path: p('quality.flutter.depth', 0), label: '深度 · S0', min: 0, max: 0.5, step: 0.01, fmt: 2,
          hint: '±12% 就是音量在 0.88~1.12 之间摆。只想要闷+噪点、不想晃就给 0。' },
        { path: p('quality.flutter.depth', 1), label: '深度 · 全开', min: 0, max: 0.3, step: 0.01, fmt: 2 },
      ],
    },
    {
      name: '换档',
      items: [
        { path: 'quality.fade', label: '截止频率爬坡', min: 0, max: 6, step: 0.1, fmt: 1, unit: 's',
          hint: '吃一口之后，闷→通的过渡时长。和 bed 自己的 fade（1.2 s）对齐最自然。' },
      ],
    },
  ];

  // 每条 bed 的增益：分层出来的先后由 from 决定，这里只调"这条多响"
  const beds = (audio.manifest && audio.manifest.beds) || [];
  if (beds.length) {
    groups.push({
      name: '每条 bed 的音量',
      items: beds.map((b, i) => ({
        path: `beds.${i}.gain`, label: `${b.id} · from ${b.from}`, min: 0, max: 1, step: 0.01, fmt: 2,
        hint: `循环 ${b.loopXfade ? b.loopXfade + ' s 交叉' : '硬接'}；混音总闸在 master。`,
      })),
    });
  }
  return { groups };
}

/** 每帧状态：此刻真正在播的层 + 它们的质感参数（不是滑块值，是**引擎算出来的值**） */
export function makeBedStatus(audio) {
  return () => {
    const rows = audio.bedInfo ? audio.bedInfo() : [];
    const live = rows.filter(r => r.playing);
    const lines = [`clarity <b>${audio.clarity.toFixed(2)}</b>　`
      + (live.length ? `${live.length} 层在播` : '<span class="warn">0 层在播（素材还没到，或还没解锁音频）</span>')];
    if (!audio.fx) lines.push('<span class="warn">?bedFx=0：质感链已旁路，听到的是原声</span>');
    if (!audio.xfade) lines.push('<span class="warn">?bedXfade=0：循环接缝没有交叉淡化</span>');
    for (const r of rows) {
      const q = r.playing
        ? `低通 <b>${r.lowpass}</b> Hz　量化 <b>${r.bits}</b> bit / 干湿 <b>${r.crush}</b>　抖 <b>${r.flutter}</b>`
        : '<span class="warn">未在播</span>';
      lines.push(`${r.id.padEnd(7)} 增益 <b>${r.gain}</b>　${q}`
        + (r.dur ? `　素材 ${r.dur}s${r.period ? ` × 循环 ${r.period}s` : ''}` : ''));
    }
    return lines.join('\n');
  };
}

export function mountBedTune(audio) {
  const schema = makeBedSchema(audio);
  const buttons = NAMES.map((n, i) => ({
    label: `预览 ${n}`,
    fn: () => audio.setClarity(CLARITY[i]),
  }));
  return openTuner(audio.manifest, schema, {
    title: 'BED · 背景音质感',
    key: 'bed',
    status: makeBedStatus(audio),
    // 滑块一动就推给引擎：截止频率平滑爬、量化曲线直接换
    onChange: () => audio.applyQuality(),
    // 导出的 beds 要能**整段贴回 audio.json**：补上 id/src/from/fade/loopXfade，
    // 只把 gain 换成滑条上的值（否则导出的是 [{gain}]，粘回去会把别的字段冲掉）
    decorate: (out) => {
      const beds = (audio.manifest && audio.manifest.beds) || [];
      if (Array.isArray(out.beds)) {
        out.beds = out.beds.map((b, i) => ({ ...(beds[i] || {}), gain: b.gain }));
      }
      return out;
    },
    buttons: [...buttons, {
      label: '对一下 S0',
      fn: () => audio.setClarity(CLARITY[0]),
    }],
  });
}
