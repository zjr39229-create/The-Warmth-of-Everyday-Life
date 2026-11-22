// 第一幕 · 剧本数据（纯数据 + 纯函数，无副作用、无三/ DOM 依赖）
//
// 这是第一幕"演什么"的唯一数据源：
//   · 三段过场（6/28/53s）的台词与 cue；
//   · 噪声消息的确定性时间表（同一 t 永远同一批消息 —— seek 可重建）；
//   · 低电量提示点、行人停生成点、音频 cue 名称。
//
// 文案来源：
//   · 过场台词 = 仓库既有内容（原 narrative.js 的 BEATS 台词，用户提供的真实聊天语境）；迁移到这里作为剧本数据，
//     不再散落在逻辑代码里；QQ 群任务池/UI 文案仍在 src/phone/ui/content.js。
//   · 不新增剧情设定（四楼/三楼/一楼只是台词字面，不是空间约束）。

import { QQ_CONTENT } from '../phone/ui/content.js';
import { SHOW } from '../core/clock.js';

/** 三段过场：时间点、会话 id、台词（与普通消息同队列） */
// Round4（用户反馈 4）：林小雨的消息改为普通静默消息 kind='noise'（与普通消息几乎完全一致：
// 横幅 + 会话列表预览 + 聊天内容都出现；无 story 特殊处理、不触发剧情事件、天然不可"已阅"）；
// 时间点/文案不变；director 的过场 cue（orb/audio）是时间驱动，保持不动。
export const CUTSCENES = Object.freeze([
  {
    at: 6,
    group: 'f1',
    lines: [
      { from: '我', me: true, kind: 'story', text: '你充电宝借我用下呗，手机快没电了' },
      { from: '林小雨', kind: 'noise', text: '我在四楼自习室，你来四楼吧' },
    ],
    cue: { orb: 'spawn', audio: 'notify', gazePull: true, hold: 0.9 },
  },
  {
    at: 28,
    group: 'f1',
    lines: [{ from: '林小雨', kind: 'noise', text: '我去上个厕所，你来三楼找我吧' }],
    cue: { orb: 'hold', audio: 'notify', gazePull: true, hold: 1.2 },
  },
  {
    at: 53,
    group: 'f1',
    lines: [
      { from: '林小雨', kind: 'noise', text: '我刚上完厕所，我在教学楼一楼大门口' },
      { from: '我', me: true, kind: 'story', text: '你能不能别再动了，手机真要没电了' },
      { from: '林小雨', kind: 'noise', text: '好的好的' },
    ],
    cue: { orb: 'sink', audio: 'notify', gazePull: true, hold: 0.8 },
  },
]);

/** 噪声/任务消息的调度阶段：[结束时间, 间隔秒]；与 content.js 的 scheduler 语义一致 */
const MESSAGE_PHASES = Object.freeze([
  [19, 14],   // R13：75s 重排（原 30/22）
  [56, 10],   // 原 90/16
  [9999, 7],  // 原 9999/11
]);
const FIRST_NOISE_AT = 2;      // R13：75s 时间轴下开局 2s 先来一条，让玩家有事可做
const MAX_TASKS = 10;          // 整幕任务消息上限（R13：13→10，75s 内别刷屏）
const CUTSCENE_CLEAR_WINDOW = 1.6; // R13：过场前后 1.6s 不插噪声消息（防止 UI 抢戏）

/**
 * 确定性消息时间表：返回按 at 升序的 [{ at, group, line }]。
 * 同一份代码永远生成同一份计划（无 Math.random），所以 director.seek(t) 可以精确重建。
 */
export function buildMessagePlan() {
  const plan = [];
  const pool = QQ_CONTENT.taskPool || [];
  if (!pool.length) return plan;

  // 1) 过场台词消息（放在最前，按时间排序时自然就位；Round4：不再带 story 特殊标记，
  //    林小雨的台词已在 CUTSCENES 里是 kind='noise'，走普通消息路径）
  for (const c of CUTSCENES) {
    c.lines.forEach((line, i) => {
      plan.push({ at: c.at + i * 0.35, group: c.group, line: { ...line, time: '' } });
    });
  }

  // 2) 任务消息：按阶段间隔排点，避开过场窗口
  const cutTimes = CUTSCENES.map((c) => c.at);
  const nearCut = (t) => cutTimes.some((ct) => Math.abs(t - ct) < CUTSCENE_CLEAR_WINDOW);
  let t = FIRST_NOISE_AT;
  let phase = 0;
  let idx = 0;
  const tasks = [];
  while (idx < MAX_TASKS && t < SHOW.duration) {
    while (phase < MESSAGE_PHASES.length - 1 && t >= MESSAGE_PHASES[phase][0]) phase++;
    if (!nearCut(t)) {
      const item = pool[idx % pool.length];
      tasks.push({
        at: Math.round(t * 1000) / 1000,
        group: item.group || 'g1',
        line: { from: item.from, kind: 'task', text: item.text, time: '' },
      });
      idx++;
      // 下一条时间以"计划点"推进（避开窗口时不额外补偿，保持简单可预测）
      t += MESSAGE_PHASES[phase][1];
    } else {
      t += 1; // 落入过场窗口：顺延 1s 再判断
    }
  }
  for (const m of tasks) plan.push(m);

  plan.sort((a, b) => a.at - b.at);
  return plan;
}

/** 低电量提示点（百分比阈值 → 只触发一次的音效 cue） */
export const BATTERY_CUES = Object.freeze([
  { pct: 20, cue: 'lowbatt-20' },
  { pct: 10, cue: 'lowbatt-10' },
  { pct: 5, cue: 'lowbatt-5' },
  { pct: 1, cue: 'lowbatt-1' },
]);

/** 行人停止生成的时间点：电量 <10%（R13 自动公式：21%→1% over 75s → t≈41.25s） */
export const NO_PEDESTRIAN_T = SHOW.duration * (SHOW.batteryStart - SHOW.noPedestrianBattery) /
  (SHOW.batteryStart - SHOW.batteryEnd); // ≈41.25s（75s 重定时）

/** 场景/演出参数（集中管理，便于调节奏） */
export const SHOW_TUNING = Object.freeze({
  // 过场后光球停多久（"像在等你的反应"）
  cutsceneHoldSec: 0.9,
  // 新消息视线拉扯
  gazePullCooldownSec: 1.2,
  // 开场：多久后允许点击进入（加载完成由 ui/boot 控制，这里只给兜底）
  introMaxWaitSec: 9,
  // 摔倒判定：电量耗尽 + 任意楼梯
  tripRequiresDrained: true,
});

export const SCENARIO = Object.freeze({
  cutscenes: CUTSCENES,
  batteryCues: BATTERY_CUES,
  noPedestrianT: NO_PEDESTRIAN_T,
  tuning: SHOW_TUNING,
  messagePlan: buildMessagePlan(),
});
