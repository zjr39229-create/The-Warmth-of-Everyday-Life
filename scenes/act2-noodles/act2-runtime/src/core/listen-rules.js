// 聆听的触发规则（纯函数，不 import 任何场景/渲染 —— node 直接可测）。
//
// 为什么单独一个文件：规则本身是"四种条件与"，而它会**每帧被问一次**（闸门重算），
// 出错的形态又都是"看起来没反应"（白框不亮 / 点不动），靠肉眼很难定位。
// 抽成纯函数以后 test/listen-rules.test.mjs 可以把每一条单独钉死，还能把"为什么不能点"
// 的**原因**直接吐给调试面板。
//
// 规则（导演 2026-11-21 定稿）：
//   ① 三种实体（阿姨 / 黄袄+蓝袄这一组 / 小孩）在 **S2（吃完第二口）** 只能触发**第一次**；
//   ② **S3（吃完第三口）起**，有第二轮的实体（阿姨、黄袄+蓝袄）才允许触发第二次；
//      但第二次要求**第一次已经听完**，且离第一次**结束**至少 gapSec 秒
//      （"如果第一次是在此阶段完成的，仍然有时间锁的限制"）；
//   ③ 第一次**任何时候都能补**（S3 里补听第一次是允许的）；
//   ④ 黄袄姑娘 + 蓝袄小伙那组的聆听**只能在"讨论"那一段（gaze）被触发**；
//      触发之后就与段无关了 —— 进聆听之后他们去玩手机也照样听完
//      （所以这条只写在触发判定里，不参与 _tickListen）。
//
// 与 scene/interact.js 的"交互时间锁"不是一回事，两者并存：
//   · interact 的 lockSec/perItemSec 管**手速**（0.9 / 1.6 s，从"触发"起算）；
//   · 这里的 gapSec 管**叙事节奏**（10 s，从上一轮"听完"起算）。
//   前者挡不住"连着听两段"：聆听本身就要好几秒，锁在聆听还没结束时就过期了，
//   而且每个槽是不同的 item id，单体冷却不会从第 1 段继承到第 2 段。

/** 原因码 → 人话（调参台/日志直接用） */
export const LISTEN_REASONS = {
  ok: '可听',
  listening: '正在听（一次只能听一个）',
  done: '这一槽已经听过了',
  stage: '状态还没到',
  round1: '第一次还没听（第二次要求先听完第一次）',
  gap: '刚听完上一轮，还在冷却',
  seg: '他们此刻不在"讨论"那一段',
  busy: '主角正忙（吃面/相机/出场）',
  noitem: '这一具还没进场景（交互项没登记上）',
};

/** 交互项 id：单具 = `listen:<槽>`；成组 = `listen:<槽>:<npcId>`。
 *  抽出来是因为「开机注册」和「后来补注册」必须是**同一个 id** —— 两边各拼一次迟早会拼歪。 */
export function listenItemId(slot, npcId, npcCount) {
  const n = Number.isFinite(npcCount) ? npcCount
    : (Array.isArray(slot.npc) ? slot.npc.length : 1);
  return `listen:${slot.id}${n > 1 ? ':' + npcId : ''}`;
}

/** 槽表里还有哪些 (槽, NPC) 组合**没有**交互项（`hasItem(id)` 由调用方给）。
 *
 *  为什么需要它：交互项原来只在开机扫一次，而 `layout.load()` 是**允许单件失败**的
 *  （网络抖一下、或有人正在重烘那个 bin → 404，它会留一条 pts=null 的占位记录继续建别的）。
 *  那一刻不在场景里的 NPC，它的【聆听】就永远不会被注册 —— 界面上也没有任何提示，
 *  表现是"有时候某一具的聆听不出现"。所以这层要能**每帧重扫、缺谁补谁**。 */
export function pendingListenPairs(slots, hasItem) {
  const out = [];
  for (const slot of slots || []) {
    const npcs = Array.isArray(slot.npc) ? slot.npc : [slot.npc];
    for (const npcId of npcs) {
      if (!npcId) continue;
      const itemId = listenItemId(slot, npcId, npcs.length);
      if (!hasItem(itemId)) out.push({ slot, npcId, itemId });
    }
  }
  return out;
}

/**
 * 某一只聆听槽现在能不能点。
 *
 * @param {object} slot 数据表里的槽
 *   id / entity / round / minState / gapSec / requireSeg / npc（字符串或数组）
 * @param {object} c 现场
 *   clock      本层时钟（秒）
 *   stateIndex 当前状态序号（s0=0 … s3=3）
 *   stateIds   ['s0','s1','s2','s3']
 *   done       { [slotId]: true } 已听完的槽
 *   prevDone   同一实体上一轮是否听完（round=1 时忽略）
 *   prevEndAt  同一实体上一轮的**结束时刻**（秒；没听过给 null）
 *   seg        { [npcId]: 'gaze'|'phone'|… } 每一具此刻在哪一段
 *   listening  是否正在聆听
 *   busy       主角是否正忙（state.busy）
 *   noItem     { [slotId]: true } 这一槽**根本没有交互项**（那一具还没进场景）
 * @returns {{can:boolean, reason:string, leftSec?:number}}
 */
export function listenStatus(slot, c) {
  if (!slot) return { can: false, reason: 'stage' };
  // 没登记上交互项 = 连东西都没有（"可听但点不到"最误导），所以这一条排在最前面
  if (c.noItem && c.noItem[slot.id]) return { can: false, reason: 'noitem' };
  if (c.listening) return { can: false, reason: 'listening' };
  if (c.done && c.done[slot.id]) return { can: false, reason: 'done' };
  if (c.busy) return { can: false, reason: 'busy' };

  // ① 状态：minState 没写 = 跟闸门走（S2 起）
  if (slot.minState) {
    const need = (c.stateIds || []).indexOf(slot.minState);
    if (need < 0 || (c.stateIndex ?? 0) < need) {
      return { can: false, reason: 'stage', needState: slot.minState };
    }
  }

  // ② 第几轮：第二次要求第一次听完 + 冷却
  if ((slot.round || 1) >= 2) {
    if (!c.prevDone) return { can: false, reason: 'round1' };
    const gap = Math.max(0, Number(slot.gapSec) || 0);
    const left = (c.prevEndAt == null) ? gap : (c.prevEndAt + gap - c.clock);
    if (left > 1e-6) return { can: false, reason: 'gap', leftSec: +left.toFixed(2) };
  }

  // ③ 动作段：只卡"触发"，不卡"进行中"
  if (slot.requireSeg) {
    const npcs = Array.isArray(slot.npc) ? slot.npc : [slot.npc];
    // 成组的要**两个人都**在讨论那一段（他们本来是同步的，等价；但写"都"更贴合"他们"）
    const bad = npcs.filter((n) => (c.seg && c.seg[n] ? c.seg[n] : null) !== slot.requireSeg);
    if (bad.length) {
      return { can: false, reason: 'seg', segWanted: slot.requireSeg, segMissing: bad };
    }
  }
  return { can: true, reason: 'ok' };
}

/** 把一整个 listen 表跑一遍（调试读数 / 自动验收用） */
export function listenTable(slots, c) {
  const byEntity = {};
  for (const s of slots) {
    if ((s.round || 1) === 1) byEntity[s.entity || s.id] = s;
  }
  return slots.map((slot) => {
    const prev = (slot.round || 1) >= 2 ? byEntity[slot.entity || slot.id] : null;
    const st = listenStatus(slot, {
      ...c,
      prevDone: prev ? !!(c.done && c.done[prev.id]) : true,
      prevEndAt: prev ? (c.endAt ? (c.endAt[prev.id] ?? null) : null) : null,
    });
    return { id: slot.id, entity: slot.entity || null, round: slot.round || 1, ...st };
  });
}
