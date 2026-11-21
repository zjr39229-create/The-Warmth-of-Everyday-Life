// "听完这一段，就有人走过来" —— 把**聆听事件**换成一次进场时刻。
//
// 为什么单独一层（而不是写进某具 NPC 的 motion 里）：
//   · 进场时刻取决于**当时街上还有谁**，motion 看不到别的实例；这里能；
//   · 触发源以后会变（不一定是聆听：可能是吃完第三口、可能是玩家走近某个点），
//     换触发源时只改这一层，走路的人完全不知道自己在被谁叫出来。
//
// ★ 用法（props.json 里那一具自己的数据，不写死任何人）：
//     "motion": { "name": "grandma", "params": {…}, "cue": { "onListen": "child-1" } }
//   `onListen` = 聆听槽 id（story-data.js 里 listen.slots[].id）。
//   可选 `lead`（秒，提前多少出发，默认 0）。
//   可选 `when`：
//     'plan'（默认）= 要**走路**过来的：出发时刻交给让行排点（下面那段口径）；
//     'end'          = **原地**做个动作的（现在的奶奶：一直坐在凳子上）：什么都不排，
//                      听完那一刻直接把 `inst.walkInAt` 写成当前时间。
//     → 两者的区别只有"时刻从哪来"，motion 侧读的都是同一个 `inst.walkInAt`，
//       所以以后想让一个坐着的人"听到就转头"、或者让一个走路的人"听到就出发"，都不用改 motion。
//
// 口径（'plan'，用户 2026-11-21 定稿）：出发 ≥ **交互开始**，并尽量贴近**交互结束**；
//   所以开始时先按"音频多长"估一个结束时刻排一次点；真的听完那一刻如果她还没走，
//   就用"现在"当锚点重排一次（planDeparture 是纯函数，随便重算）。
import { planWalkIn, barriersFor } from './traffic.js';

/**
 * @param {object} o
 * @param {object} o.layout   场景（用来扫走廊占用方）
 * @param {Array}  o.up       世界"上"方向
 * @param {Function} [o.on]   总线订阅器（bus.on）；给了就自己挂 listen:start / listen:end
 * @param {Function} [o.log]  日志（默认 console.log；传 null 静音）
 * @returns {{cues:Array, scan:Function, start:Function, end:Function, info:Function, dispose:Function}}
 */
export function createWalkInCues({ layout, up, on, log } = {}) {
  const say = log === null ? () => {} : (log || ((...a) => console.log('[walkIn]', ...a)));
  let cues = [];
  const pending = new Map();     // slotId → { cue, plan }
  const history = [];            // 最近几次决策（调试面板 / 出图后复盘）
  let offS = null, offE = null;

  /** 扫场景：谁写了 motion.cue 就是"会被叫出来的人"。props 异步加载后再扫一次即可。 */
  function scan() {
    cues = [];
    for (const rec of (layout && layout.items) || []) {
      if (!rec || !rec.isRig || !rec.instance) continue;
      const pr = rec.pr || {};
      const M = pr.motion || {};
      const cue = M.cue;
      if (!cue || !cue.onListen) continue;
      cues.push({
        id: pr.id || (rec.instance.pr && rec.instance.pr.id) || '',
        inst: rec.instance,
        onListen: cue.onListen,
        lead: Number.isFinite(cue.lead) ? cue.lead : 0,
        when: cue.when === 'end' ? 'end' : 'plan',
      });
    }
    if (cues.length) say(`登记 ${cues.length} 具：${cues.map((c) => `${c.id}←${c.onListen}`).join('  ')}`);
    return cues.length;
  }

  function _apply(cue, depart, note) {
    cue.inst.walkInAt = depart;
    return depart;
  }

  /** 开始聆听：'plan' 的先按"音频多长"估一个结束时刻排一次点；'end' 的只登记，听完才算。 */
  function start(payload) {
    const slotId = payload && payload.slot;
    if (!slotId) return null;
    const hit = cues.filter((c) => c.onListen === slotId);
    if (!hit.length) return null;
    const dur = Number.isFinite(payload.dur) && payload.dur > 0 ? payload.dur : 3;
    const recs = pending.get(slotId) || [];
    let last = null;
    for (const cue of hit) {
      const t0 = cue.inst.time;
      const from = t0 + cue.lead;
      const anchor = t0 + dur + cue.lead;
      if (cue.when === 'end') {
        // 原地动作：此刻什么都不定，等 listen:end（见 end()）
        recs.push({ cue, plan: null, t0, anchor });
        const row = {
          slot: slotId, walker: cue.id, note: 'start(end)', when: 'end',
          from: +from.toFixed(2), anchor: +anchor.toFixed(2),
        };
        history.push(row); if (history.length > 12) history.shift();
        say(`${cue.id} 等听完：交互 ${from.toFixed(2)}→${anchor.toFixed(2)}s（原地动作，不排点）`);
        continue;
      }
      const plan = planWalkIn({ walker: cue.inst, layout, up, from, anchor });
      _apply(cue, plan.depart);
      recs.push({ cue, plan, t0, anchor });
      const row = {
        slot: slotId, walker: cue.id, note: 'start',
        from: +from.toFixed(2), anchor: +anchor.toFixed(2),
        depart: +plan.depart.toFixed(3), offset: +plan.offset.toFixed(2),
        occupants: plan.occupants.length, bars: plan.barsText,
      };
      history.push(row); if (history.length > 12) history.shift();
      say(`${cue.id} 排点：交互 ${(from).toFixed(2)}→${(anchor).toFixed(2)}s，`
        + `出发 ${plan.depart.toFixed(2)}（相对结束 ${plan.offset >= 0 ? '+' : ''}${plan.offset.toFixed(2)}s，`
        + `${plan.occupants.length} 条走廊）`);
      last = plan;
    }
    if (recs.length) pending.set(slotId, recs);
    return last;
  }

  /** 听完：'end' 的把时刻定在"现在"；'plan' 的还没走就按"现在"重排一次。 */
  function end(payload) {
    const slotId = payload && payload.slot;
    if (!slotId) return null;
    const recs = pending.get(slotId);
    if (!recs) return null;
    pending.delete(slotId);
    let last = null;
    for (const rec of recs) {
      const { cue } = rec;
      const now = cue.inst.time;
      if (cue.when === 'end') {
        _apply(cue, now);
        const row = {
          slot: slotId, walker: cue.id, note: 'end(now)', when: 'end',
          from: +now.toFixed(2), anchor: +now.toFixed(2), depart: +now.toFixed(3), offset: 0,
        };
        history.push(row); if (history.length > 12) history.shift();
        say(`${cue.id} 听完：${now.toFixed(2)}s 起做那套一次性动作`);
        continue;                                   // 一次动作不产生 plan
      }
      if (cue.inst.walkInAt != null && now >= cue.inst.walkInAt - 1e-6) {
        say(`${cue.id} 已经在走（${cue.inst.walkInAt.toFixed(2)}s 出发），不动`);
        continue;
      }
      const plan = planWalkIn({ walker: cue.inst, layout, up, from: now, anchor: now });
      _apply(cue, plan.depart);
      const row = {
        slot: slotId, walker: cue.id, note: 'end',
        from: +now.toFixed(2), anchor: +now.toFixed(2),
        depart: +plan.depart.toFixed(3), offset: +plan.offset.toFixed(2),
        occupants: plan.occupants.length, bars: plan.barsText,
      };
      history.push(row); if (history.length > 12) history.shift();
      say(`${cue.id} 听完重排：现在 ${now.toFixed(2)}s → 出发 ${plan.depart.toFixed(2)}`
        + `（+${Math.max(0, plan.depart - now).toFixed(2)}s）`);
      last = plan;
    }
    return last;
  }

  /** 调试读数：谁还没走 / 最近几次决策 / 各自的时间轴 */
  function info() {
    return {
      cues: cues.map((c) => ({
        id: c.id, onListen: c.onListen, lead: c.lead, when: c.when,
        time: +c.inst.time.toFixed(2),
        walkInAt: c.inst.walkInAt == null ? null : +c.inst.walkInAt.toFixed(2),
        left: c.inst.walkInAt == null ? null : +(c.inst.walkInAt - c.inst.time).toFixed(2),
        travel: +(+c.inst.travel || 0).toFixed(2),
      })),
      pending: [...pending.keys()],
      history: history.slice(-6),
    };
  }

  /** 某具现在如果被叫出来，禁区在哪（出图/调试：不问就不算） */
  function barriers(id, opts = {}) {
    const cue = cues.find((c) => c.id === id);
    if (!cue) return null;
    return barriersFor(cue.inst, { layout, up, ...opts });
  }

  function dispose() { if (offS) offS(); if (offE) offE(); offS = offE = null; }

  scan();
  if (typeof on === 'function') {
    offS = on('listen:start', start);
    offE = on('listen:end', end);
  }
  return { cues, scan, start, end, info, barriers, dispose };
}
