// 亮度 / 温暖程度调参台的 schema（?mood=1）。
//
// 三个通道一起调（bright / warmth / lift）：只加暖不抬暗部会变成"发黄"，
// 只提亮不加暖会显得冷，所以面板把三条并排放在同一个关键帧下面。
//
// 时间轴只认 CONFIG.mood.keys 里的 id；这里的 path 就是那些字段的真实路径，
// 所以拖滑块 = 直接改 config（下一次播放立刻生效），导出的 JSON 与 CONFIG 同形。
import { CONFIG } from '../core/config.js';
import { resolveMood } from '../gfx/stage.js';

const FMT = 3;
const CH = [
  ['bright', '亮度', 0.60, 1.60, 0.005],
  ['warmth', '温暖', 0.00, 1.00, 0.005],
  ['lift',   '暗部', 0.00, 1.00, 0.005],
];

/** 一个关键帧 → 三条滑块 */
function keyItems(id, label) {
  return CH.map(([ch, chLabel, min, max, step]) => ({
    path: `mood.keys.${id}.${ch}`,
    label: `${label}·${chLabel}`,
    min, max, step, fmt: FMT,
  }));
}

const BITE_LABEL = { 1: '一口', 2: '二口', 3: '三口' };

/** 生成 schema。live 是"实时接管"用的独立对象（不写回 config，所以不参与导出）。 */
export function makeMoodSchema(live) {
  const groups = [];
  for (let n = 1; n <= CONFIG.eat.bites; n++) {
    groups.push({
      name: `第${BITE_LABEL[n] || n + '口'}`,
      items: [
        ...keyItems(`b${n}pre`, '前'),
        ...keyItems(`b${n}mid`, '中'),
        ...keyItems(`b${n}post`, '后'),
      ],
    });
  }
  groups.push({
    name: '烟雾转场',
    items: [...keyItems('steamIn', '起'), ...keyItems('steamEnd', '终')],
  });
  groups.push({
    name: '过渡 / 实时接管',
    items: [
      { path: 'mood.preSec', label: '口间回落', min: 0, max: 2, step: 0.05, fmt: 2, unit: 's',
        hint: '口与口之间收到"下一口之前"的时长；0 = 不做回落' },
      { type: 'note',
        text: '进 0.6 s / 出 1.3 s 由 CONFIG.eat 管，蒸汽转场 5.5 s 由 CONFIG.ending 管，这里不动。\n下面的"实时接管"只影响当前画面，不写回 config。' },
      { path: 'on', root: live, label: '实时接管', type: 'check',
        hint: '打开后三条接管值直接压过时间轴（时间轴还在跑，只是被盖住）' },
      { path: 'bright', root: live, label: '接管·亮度', min: 0.60, max: 1.60, step: 0.005, fmt: FMT },
      { path: 'warmth', root: live, label: '接管·温暖', min: 0.00, max: 1.00, step: 0.005, fmt: FMT },
      { path: 'lift',   root: live, label: '接管·暗部', min: 0.00, max: 1.00, step: 0.005, fmt: FMT },
    ],
  });
  return { groups };
}

/** 实时接管对象：面板上的那三条滑块绑它，applyLive 再决定要不要真的覆盖。 */
export function makeLiveState(channels) {
  const m = resolveMood(channels);
  return { on: false, bright: +m.bright.toFixed(3), warmth: +m.warmth.toFixed(3), lift: +m.lift.toFixed(3) };
}

/** 把 live 的开关/数值同步到 channels 的 *Override 上 */
export function applyLive(channels, live) {
  channels.brightOverride = live.on ? live.bright : null;
  channels.warmthOverride = live.on ? live.warmth : null;
  channels.liftOverride = live.on ? live.lift : null;
}

/** 关键帧预览：把某个 key 抄进接管值并打开接管 —— 不用真的吃一口就能看到那一帧的观感。
 *  全部 11 个关键帧各一个按钮，由 main 挂在面板最底部（footerButtons）。 */
export function makePreviewButtons(channels, live, tunerRef) {
  const jump = (id) => {
    const k = CONFIG.mood.keys[id];
    if (!k) return;
    live.on = true;
    live.bright = k.bright;
    live.warmth = k.warmth;
    live.lift = k.lift;
    applyLive(channels, live);
    if (tunerRef.current) tunerRef.current.sync();
  };
  const label = (id) => {
    const m = /^b(\d)(pre|mid|post)$/.exec(id);
    if (m) return `${['', '一', '二', '三'][+m[1]] || m[1]}口${{ pre: '前', mid: '中', post: '后' }[m[2]]}`;
    return { steamIn: '转场起', steamEnd: '转场终' }[id] || id;
  };
  const order = [];
  for (let n = 1; n <= CONFIG.eat.bites; n++) order.push(`b${n}pre`, `b${n}mid`, `b${n}post`);
  order.push('steamIn', 'steamEnd');
  return order.map((id) => ({ label: '预览·' + label(id), fn: () => jump(id) }));
}

const f3 = (v) => (Number.isFinite(v) ? v.toFixed(3) : '–');

/** 顶部状态行：实时显示"现在画面上的"亮度/温暖，以及时间轴正在指向的值 */
export function makeMoodStatus(channels, live) {
  return () => {
    const now = resolveMood(channels);
    const over = live.on ? ' <span class="warn">（接管中）</span>' : '';
    return [
      `实时 bright <b>${f3(now.bright)}</b>  warmth <b>${f3(now.warmth)}</b>  lift <b>${f3(now.lift)}</b>${over}`,
      `时间轴 bright ${f3(channels.bright)}  warmth ${f3(channels.warmth)}  lift ${f3(channels.lift)}`,
    ].join('\n');
  };
}
