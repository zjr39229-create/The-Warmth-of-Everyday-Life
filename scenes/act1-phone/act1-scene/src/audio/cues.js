// 第一幕 · 音频 cue 映射表（纯数据，无 DOM / WebAudio 依赖，可 node 测试）
//
// 职责：
//   1. 给出**唯一一份** cue 名 → 两个后端行为的映射（Director / 各演出模块只认 cue 名）；
//   2. 明确"嵌入外壳时哪些素材真的存在"（其余静默，不报错、不制造假素材）；
//   3. 阻止任何"覆盖 act1_tension 自动爬升"的消息（外壳负责这层，见 recon 05 §4.6）。
//
// 契约：docs/ACT1-REWRITE-CONTRACTS.md §9；素材清单：docs/音频清单-v0.1.md。
// 修改本表 = 修改演出契约，必须与 Lead / Director 对齐后再改。
//
// cue 条目字段：
//   key        规范名（别名解析后的名字）
//   embed      外壳内要发的素材（null = 该 cue 在嵌入模式静默）；{id,gain,fade,pan}
//   standalone standalone 合成器的音型名（见 standalone.js 的 play() 分支）
//   level      低电量档位（仅 lowbatt-*）
//   priority   同时发声上限时的抢占优先级（0 最可丢，9 最不可丢）
//   desc       语义备注（给 Lead/QA 看）

/** 外壳已交付、第一幕可以合法请求的三个**真实素材**（shell/audio.js:28-31） */
export const EMBED_ASSETS = Object.freeze(['act1_footsteps', 'act1_bump', 'act1_phone_unlock']);

/**
 * 外壳里**不存在真实 buffer、但会走 procedural 兜底**的 id（shell/audio.js:386/_playProcedural）。
 * 这是"不改 shell、也让嵌入模式有声音"的唯一合法路径：
 *   · bus='ui'  → 1180→760Hz 短正弦（≈提示音）
 *   · bus='sfx' → 带通噪声下扫（≈闷响/落地）
 * 使用前提：id 不在 shell ASSET_IDS / TEMP_MAP 里，才会命中兜底分支。
 */
export const EMBED_PROCEDURAL_IDS = Object.freeze([
  'act1_msg_in', 'act1_lowbatt', 'act1_orb_ping', 'act1_door',
  'act1_trip', 'act1_stinger', 'act1_ui', 'act1_touch', 'act1_swipe',
]);

/** 外壳自管、禁止场景覆盖增益的层（audio.js:488,529-541） */
export const EMBED_PROTECTED_IDS = Object.freeze(['act1_tension']);

/** 外壳消息协议固定字段（shell/README.md、recon 05 §4.6） */
export const AUDIO_PROTOCOL = Object.freeze({ v: 1, type: 'audio', act: 'act1' });

const CUES = [
  // ---- 叙事 / 手机 ---------------------------------------------------------
  {
    key: 'notify',
    // 外壳无真实素材 → 走 shell/audio.js 的 procedural 兜底（ui 总线短正弦）
    embed: { id: 'act1_msg_in', bus: 'ui', gain: 0.55, fade: 10 },
    standalone: 'notify',
    priority: 3,
    desc: 'QQ 消息提示：短促两下（可高频连发，自带限幅/衰减，不刺耳）',
  },
  {
    key: 'unlock',
    embed: { id: 'act1_phone_unlock', gain: 0.8, fade: 10 },
    standalone: 'unlock',
    priority: 4,
    desc: '举起手机 + 解锁的轻微摩擦',
  },
  {
    key: 'lowbatt-20',
    // 外壳无真实素材 → ui 总线 procedural 短正弦（档位用 gain 区分）
    embed: { id: 'act1_lowbatt', bus: 'ui', gain: 0.5, fade: 10 },
    standalone: 'lowbatt',
    level: 20,
    priority: 6,
    desc: '电量 20% 提示（第一次，轻）',
  },
  {
    key: 'lowbatt-10',
    embed: { id: 'act1_lowbatt', bus: 'ui', gain: 0.55, fade: 10 },
    standalone: 'lowbatt',
    level: 10,
    priority: 6,
    desc: '电量 10% 提示（开始有压迫感）',
  },
  {
    key: 'lowbatt-5',
    embed: { id: 'act1_lowbatt', bus: 'ui', gain: 0.62, fade: 10 },
    standalone: 'lowbatt',
    level: 5,
    priority: 7,
    desc: '电量 5% 提示',
  },
  {
    key: 'lowbatt-1',
    embed: { id: 'act1_lowbatt', bus: 'ui', gain: 0.7, fade: 10 },
    standalone: 'lowbatt',
    level: 1,
    priority: 8,
    desc: '电量 1% 提示（掉入楼梯前的最后提示）',
  },
  {
    key: 'tension-peak',
    embed: null, // 不覆盖 act1_tension 的 gain（外壳 150s 自动爬升）
    standalone: 'tensionPeak',
    priority: 7,
    desc: '电量耗尽瞬间的张力上扬（standalone 自建；嵌入由外壳 tension 床负责）',
  },

  // ---- 世界 / 演出 ---------------------------------------------------------
  {
    key: 'footstep',
    embed: { id: 'act1_footsteps', gain: 0.53, fade: 8 },
    standalone: 'footstep',
    priority: 1,
    desc: '脚步（走廊硬地 / 教室地毯 / 楼梯金属；随速度与材质变化）',
  },
  {
    key: 'impact',
    embed: { id: 'act1_bump', gain: 0.9, fade: 20 },
    standalone: 'impact',
    priority: 5,
    desc: '撞到行人的闷响（要"软"，非打击音）',
  },
  {
    key: 'trip',
    // 外壳无真实素材 → sfx 总线 procedural 噪声下扫（可听见的落点）
    embed: { id: 'act1_trip', bus: 'sfx', gain: 0.95, fade: 20 },
    standalone: 'trip',
    priority: 9,
    desc: '绊倒 → 楼梯间下坠 → 落地（转场前最后一个声音，带混响尾音）',
  },
  {
    key: 'orb-ping',
    embed: { id: 'act1_orb_ping', bus: 'ui', gain: 0.35, fade: 10 },
    standalone: 'orbPing',
    priority: 2,
    desc: '光球状态切换的轻微空间提示（PATIENT 时更低更慢）',
  },
  {
    key: 'door',
    embed: { id: 'act1_door', bus: 'sfx', gain: 0.4, fade: 20 },
    standalone: 'door',
    priority: 2,
    desc: '门/楼梯口的轻响（可选 cue，未接线时不发声）',
  },
  {
    key: 'stinger',
    embed: { id: 'act1_stinger', bus: 'sfx', gain: 0.9, fade: 30 },
    standalone: 'stinger',
    priority: 9,
    desc: '黑场落点音（trip 黑切时由 trip/outro 调用）',
  },

  // ---- UI（低优先级，可选）-------------------------------------------------
  {
    key: 'ui',
    embed: { id: 'act1_ui', bus: 'ui', gain: 0.22, fade: 6 },
    standalone: 'ui',
    priority: 2,
    desc: '点击/确认的极轻"嗒"',
  },
  {
    key: 'touch',
    embed: { id: 'act1_touch', bus: 'ui', gain: 0.2, fade: 6 },
    standalone: 'touch',
    priority: 2,
    desc: '手机屏幕轻触',
  },
  {
    key: 'swipe',
    embed: { id: 'act1_swipe', bus: 'ui', gain: 0.25, fade: 6 },
    standalone: 'swipe',
    priority: 2,
    desc: '滑动删除"咔哒"（跟手，可快速重复）',
  },
];

/** 规范名 → 条目（Object.freeze 深一层，避免调用方改表） */
export const AUDIO_CUES = Object.freeze(
  Object.fromEntries(CUES.map((c) => [c.key, Object.freeze({ ...c })]))
);

/** 别名：历史/口语名都解析到规范名（减少跨 WS 拼写事故） */
export const CUE_ALIASES = Object.freeze({
  message: 'notify',
  msg: 'notify',
  msg_in: 'notify',
  'msg-in': 'notify',
  bump: 'impact',
  'bump-impact': 'impact',
  fall: 'trip',
  stumble: 'trip',
  'orb': 'orb-ping',
  'orb-ping-patient': 'orb-ping',
  step: 'footstep',
  footsteps: 'footstep',
  lowbatt: 'lowbatt-10', // 契约 §9 里的泛称 → 10% 档
  'low-batt': 'lowbatt-10',
  lowbattery: 'lowbatt-10',
  tension: 'tension-peak',
  black: 'stinger',
  click: 'ui',
});

/** 必需 cue（Director / 验收清单要求必须存在于表里） */
export const REQUIRED_CUES = Object.freeze([
  'notify',
  'impact',
  'trip',
  'lowbatt-20',
  'lowbatt-10',
  'lowbatt-5',
  'lowbatt-1',
  'tension-peak',
  'footstep',
  'orb-ping',
  'door',
  'unlock',
]);

/** 去掉前后空白与大小写；非法输入返回 '' */
export function normalizeCueName(name) {
  if (typeof name !== 'string') return '';
  return name.trim().toLowerCase();
}

/**
 * 解析 cue 名。
 * @returns {{key:string, spec:object}|null} 未知 cue 返回 null（由调用方记录，不抛）
 */
export function resolveCue(name) {
  const n = normalizeCueName(name);
  if (!n) return null;
  const key = CUE_ALIASES[n] || n;
  const spec = AUDIO_CUES[key];
  return spec ? { key, spec } : null;
}

/** 是否已知 cue（测试/工具用） */
export function isKnownCue(name) {
  return resolveCue(name) !== null;
}

/** 嵌入模式：该 cue 是否有真实素材可发（无 → 静默） */
export function embedSpecFor(name) {
  const r = resolveCue(name);
  return r ? r.spec.embed : null;
}

export const CUE_NAMES = Object.freeze(CUES.map((c) => c.key));
