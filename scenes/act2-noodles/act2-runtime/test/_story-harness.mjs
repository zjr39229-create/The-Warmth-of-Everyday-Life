// test/_story-harness.mjs —— 无头剧情台：把**真的** StoryLayer + **真的** Interactables
// 接在一个假场景上，纯 node 里把整幕剧情走一遍（不启动浏览器、不加载点云）。
//
// 为什么需要它：
//   · 浏览器验收（test/shot-*.mjs）要 1.5 GB 内存、跑一次几十秒，不能每次改代码都跑；
//   · 数据自检（story-states.test.mjs）只查表，不动状态机 —— "闸门开了没"、"聆听扣没扣分"、
//     "转场解没解锁"这些只有真跑一遍才知道；
//   · 于是这里把 three 相关的部分（相机 / 点云 / 景深后端）全换成记账用的替身，
//     留下的都是**真类**：StoryLayer 的状态机、listen-rules 的判定、Interactables 的
//     焦点与时间锁。它们本来就不认识 three（interact.js 连 import 都去掉了）。
//
// 替身只做三件事：记调用（stage/audio）、给坐标（Vec3/View/layout）、可脚本化推进（tick）。
// 用法（见 test/accept-act2.mjs）：
//   const H = makeHarness();
//   H.chargeOn(); H.run(12); H.aim('bowl'); H.activate('bowl'); H.bite(); …
import { StoryLayer } from '../src/core/story.js';
import { Interactables } from '../src/scene/interact.js';
import { STORY } from '../src/core/story-data.js';
import { EAT } from '../src/core/eat-config.js';
import { eatSchedule, eatTakeFor } from '../src/play/eat-timeline.js';
import { on, emit, resetEventStats, EVENT_CONTRACT } from '../src/core/bus.js';

// ---------------------------------------------------------------- 最小向量
// 只实现 StoryLayer / Interactables / View 真用到的那几个方法（多一个都不加，
// 免得替身悄悄"更聪明"于真实现）。用法和 THREE.Vector3 一致。
export class Vec3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  static of(a) { return new Vec3(a[0], a[1], a[2]); }
  clone() { return new Vec3(this.x, this.y, this.z); }
  copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
  sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
  addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; }
  dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
  cross(v) {
    const { x, y, z } = this;
    return new Vec3(y * v.z - z * v.y, z * v.x - x * v.z, x * v.y - y * v.x);
  }
  lengthSq() { return this.dot(this); }
  length() { return Math.sqrt(this.lengthSq()); }
  normalize() { const l = this.length() || 1; this.x /= l; this.y /= l; this.z /= l; return this; }
  distanceTo(v) { return this.clone().sub(v).length(); }
  toArray() { return [this.x, this.y, this.z]; }
}

const DEG = Math.PI / 180;

/** 和 gfx/stage.js 的 View **同一套公式**（那边有 three 依赖，node 里 import 不了）。
 *  改了其中一个记得同步另一个；`test/event-contract.test.mjs` 里有一条公式对照断言。 */
export class View {
  constructor(up, eye0, yaw0 = 0) {
    this.up = up.clone().normalize();
    this.eyeBase = eye0.clone();
    this.eye = eye0.clone();
    this.yaw = yaw0;
    this.pitch = 0;
    this.fov = 50;
  }

  setPose(eye, yaw, pitch, fov) {
    this.eye.copy(eye); this.yaw = yaw; this.pitch = pitch;
    if (fov !== undefined) this.fov = fov;
  }

  basis() {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const fwd = new Vec3(sy * cp, -sp, cy * cp).normalize();
    const right = fwd.cross(this.up).normalize();
    const up = right.cross(fwd).normalize();
    return { fwd, right, up };
  }

  bearingTo(p) {
    const d = p.clone().sub(this.eye);
    const upc = d.dot(this.up);
    const horiz = Math.sqrt(Math.max(1e-6, d.lengthSq() - upc * upc));
    return { yaw: Math.atan2(d.x, d.z), pitch: -Math.atan2(-upc, horiz) };
  }

  angleTo(p) {
    const d = p.clone().sub(this.eye).normalize();
    return Math.acos(Math.max(-1, Math.min(1, d.dot(this.basis().fwd)))) * 180 / Math.PI;
  }

  /** 把视线对准一个世界点（测试脚本代替"玩家转过去看"） */
  lookAt(p) {
    const b = this.bearingTo(p);
    this.yaw = b.yaw; this.pitch = b.pitch;
    return this;
  }
}

// ---------------------------------------------------------------- 无头剧情台
/**
 * @param {object} [opts]
 *   startState    起始状态下标（?storyState=N 的等价物）
 *   startBattery  起始电量（?battery=N 的等价物）
 *   state         main 的 state 对象（busy/ending）；不传就自建
 *   dt            每 tick 的秒数，默认 1/60
 */
export function makeHarness(opts = {}) {
  const DT = opts.dt ?? 1 / 60;
  // 眼位：桌面正上方（俯视碗），方向朝 -y。数值不参与剧情判定，只要"看得见"。
  const view = new View(new Vec3(0.0063, -0.9921, -0.1250), new Vec3(0, 1.15, 0));
  view.pitch = 1.2;

  const channels = { bright: 0, warmth: 0, lift: 0, steam: 0, lean: 0, drift: 0, driftAmp: 0 };
  const state = opts.state || { bites: 0, busy: false, ending: false, focus: null, phase: 'eat', time: 0 };
  const config = {
    look: { sens: 0.002, smoothTime: 0.05 },
    dof: { enabled: true, maxCoc: 4, nearK: 1, farK: 1.2, base: 0, smooth: 0.2, bloom: false },
    vig: { inner: 0.85, outer: 1, tint: [0, 0, 0] },
    refs: { bowl: [0, 0.8, -0.4] },
  };
  const postCalls = [];       // stage.post.* 的调用记录（断言"参数真下发了"）
  const stage = {
    post: {
      dof: { focusCur: 0.62 },
      setDofParams(p) { postCalls.push(['dof', p]); },
      setDofSmooth(v) { postCalls.push(['smooth', v]); },
      setVignette(p) { postCalls.push(['vig', p]); },
    },
  };
  const audioCalls = [];      // audio.setClarity 的调用记录
  const audio = { setClarity(v) { audioCalls.push(v); } };

  // ---- 场景替身：四个 NPC + 桌子
  const NPC_IDS = ['npc_noodle_cook', 'npc_blue_hoodie', 'npc_yellow_jacket', 'child_01'];
  const recs = new Map();
  const mkRec = (id, pos) => ({
    id,
    pts: { visible: true },
    pr: { id, at: pos.toArray() },
    instance: { origin: pos.clone(), motion: { seg: null } },
  });
  NPC_IDS.forEach((id, i) => recs.set(id, mkRec(id, new Vec3(0.9 + i * 0.5, 0.5, 2.2))));
  const layout = {
    items: [],
    hidden: [],
    getRec(id) { return recs.get(id) || null; },
  };

  // ---- 充电时间线替身（story 只读 .active / 用 .centers() 解析圆心）
  const charge = {
    active: false,
    centers() {
      return { power: new Vec3(0.35, 1.0, -0.30), phone: new Vec3(0.42, 1.0, -0.30) };
    },
  };

  // ---- 交互表：**真的** Interactables（焦点 / 时间锁 / outline 都按真逻辑走）
  const interact = new Interactables({ lockSec: 0.9, perItemSec: 1.6 });
  const activated = [];       // 触发记录（谁被点了）
  // phone / powerbank 也要登记：它们现在都在 STORY.gates 里（powerbank 是 s0 唯一能点的，
  // phone 是 60% 的转场出口），闸门只会给"登记过"的对象赋值。
  // 次数上限跟数据表走（scene/interactions.js 的 SAUCER_MAX / TISSUE_MAX 也读同一处）
  const SAUCER_MAX = STORY.battery.gains.saucer?.maxUses ?? 2;
  const TISSUE_MAX = STORY.battery.gains.tissue?.maxUses ?? 5;
  ['bowl', 'saucer', 'tissue', 'steam', 'phone', 'powerbank'].forEach((id, i) => {
    interact.register({
      id,
      anchor: new Vec3(0.2 + i * 0.3, 0.9, -0.4),
      angle: 10,
      label: id,
      enabled: false,
      onActivate: () => {
        activated.push(id);
        if (id === 'bowl') startEat();
        // 加料 / 抽纸都有次数上限 —— 到顶就 exhaust（和 scene/interactions.js 一样）：
        // 不封顶的话无头跑会"无限加料"，把电量算高；不 exhaust 的话闸门会把它重新点亮。
        if (id === 'saucer') { if (saucerUses < SAUCER_MAX) saucerUses++; if (saucerUses >= SAUCER_MAX) interact.exhaust(id); }
        if (id === 'tissue') { if (tissueUses < TISSUE_MAX) tissueUses++; if (tissueUses >= TISSUE_MAX) interact.exhaust(id); }
      },
    });
  });

  // ---- 事件记录：走真总线（于是契约表、?events=strict 的校验都真的生效）
  const events = [];
  const taps = [];
  for (const name of Object.keys(EVENT_CONTRACT)) {
    taps.push(on(name, (payload) => events.push({ name, payload })));
  }

  let saucerUses = 0;
  let tissueUses = 0;
  let nowMs = 0;
  let eatFreeAt = null;       // 这一口的 eat:free 时刻（ms）—— 替身版的"吃面时间轴"
  const EAT_SEC = eatSchedule(EAT, eatTakeFor(EAT.audio.takes, 1)).freeAt;   // 2026-11-21：4.9 s（不再是写死的 5.2）

  const story = new StoryLayer({
    story: STORY,
    state, channels, view, look: { smoothTime: 0.05 }, config, stage, interact, layout, charge, audio,
    up: new Vec3(0.0063, -0.9921, -0.1250).normalize().toArray(),
    V3: (a) => Vec3.of(a),
    startState: opts.startState ?? 0,
    startBattery: opts.startBattery ?? NaN,
    biteLightOff: opts.biteLightOff === true,
    listenDbg: false,
    dofOn: (id, at) => { postCalls.push(['dofOn', id]); },
    dofOff: (id) => { postCalls.push(['dofOff', id]); },
    getSaucerUses: () => saucerUses,
    getTissueUses: () => tissueUses,
    introActive: () => false,
    emit: (name, payload) => emit(name, payload),
  });

  /** main.startEat 的替身：点击那一刻 → story.onBiteStart(真实时长)，EAT_SEC 后 eat:free → onBiteEnd。
   *  和 main 一样受 state.busy 与"最多 CONFIG.eat.bites 口"限制。
   *  ⚠ EAT_SEC 由 core/eat-config.js + play/eat-timeline.js 现算（音效窗口变了就跟着变）。 */
  function startEat() {
    if (state.busy || state.bites >= (STORY.advance.max || 3)) return false;
    state.busy = true;
    story.onBiteStart(EAT_SEC);
    eatFreeAt = nowMs + EAT_SEC * 1000;
    return true;
  }

  const H = {
    story, interact, view, channels, state, config, charge, layout, audio,
    events, postCalls, audioCalls, activated, DT,
    get nowMs() { return nowMs; },

    /** 推进一帧：和 main 的每帧顺序一致（吃面时间轴 → story.update → apply → 交互 → postLook） */
    tick(dt = DT) {
      nowMs += dt * 1000;
      state.time += dt;
      // 吃面时间轴先走（main 里 eat:free 是 director 在这一帧发的，先于 story.update）
      if (eatFreeAt !== null && nowMs >= eatFreeAt) {
        eatFreeAt = null;
        state.busy = false;
        state.bites++;
        story.onBiteEnd();
      }
      story.update(dt);
      story.apply();
      interact.update(view, { w: 1280, h: 720 }, nowMs);
      story.postLook();
      return H;
    },

    /** 跑 sec 秒（按 DT 切片） */
    run(sec, dt = DT) {
      const n = Math.max(1, Math.round(sec / dt));
      for (let i = 0; i < n; i++) H.tick(dt);
      return H;
    },

    /** 跑到 pred() 为真或超时（返回是否等到） */
    until(pred, limitSec = 60, dt = DT) {
      const n = Math.max(1, Math.round(limitSec / dt));
      for (let i = 0; i < n; i++) {
        if (pred()) return true;
        H.tick(dt);
      }
      return !!pred();
    },

    /** 视线对准某个交互项的锚点（代替玩家转头）。
     *  顺手算一次焦点（不动剧情时钟）—— 于是 aim() 之后 H.focus 就是玩家此刻看到的东西。 */
    aim(id) {
      const it = interact.get(id);
      if (it) view.lookAt(it.anchor);
      interact.update(view, { w: 1280, h: 720 }, nowMs);
      return H;
    },

    /** 点一下（走真实入口：enabled + 时间锁 + 入场门禁全生效） */
    activate(id) { return interact.activateById(id); },

    /** 当前焦点（null = 没有） */
    get focus() { return interact.focus ? interact.focus.id : null; },

    /** 充电开始（= 玩家插上充电宝） */
    chargeOn() { charge.active = true; return H; },

    /** 加一次料 */
    /** 加一次料（受数据表上限约束） */
    saucer() { if (saucerUses < SAUCER_MAX) saucerUses++; return H; },
    /** 抽一张纸（受数据表上限约束） */
    tissue() { if (tissueUses < TISSUE_MAX) tissueUses++; return H; },
    get saucerUses() { return saucerUses; },
    get tissueUses() { return tissueUses; },

    /** 设置某具 NPC 此刻的动作段（'gaze' 之类；不是 rig 就忽略） */
    setSeg(npcId, seg) {
      const r = recs.get(npcId);
      if (r) r.instance.motion.seg = seg;
      return H;
    },

    /** 吃完一整口 = 点碗 + 等满 5.2 s（走的是 main.startEat 那条路，不是直接调 onBiteEnd） */
    bite(sec = EAT_SEC) {
      if (!startEat()) return H;
      H.run(sec + 2 * DT);
      return H;
    },

    /** 听完一槽（真聆听：拉近 → 静默占位 fallbackSec → 拉回）。
     *  node 里没有 Audio 构造函数，story 会走 fallbackSec 静默占位这条分支。 */
    listen(itemId, limitSec = 20) {
      const item = interact.get(itemId);
      if (!item) return { ok: false, why: 'no item ' + itemId };
      if (!item.enabled) return { ok: false, why: 'not enabled' };
      H.aim(itemId);
      const before = story.battery;
      if (!H.activate(itemId)) return { ok: false, why: 'activate refused (lock?)' };
      if (!story.listen) return { ok: false, why: 'not started' };
      const slotId = story.listen.slot.id;
      H.until(() => !story.listen, limitSec);
      return { ok: true, slot: slotId, add: +(story.battery - before).toFixed(3) };
    },

    info() { return story.info(); },
    listenInfo() { return story.listenInfo(); },
    /** 某个事件发过几次 / 最后一次载荷 */
    count(name) { return events.filter((e) => e.name === name).length; },
    last(name) { const l = events.filter((e) => e.name === name); return l.length ? l[l.length - 1].payload : null; },
    /** 从第 i 条起的事件名序列（查"顺序对不对"） */
    names(from = 0) { return events.slice(from).map((e) => e.name); },
    resetEvents() { events.length = 0; resetEventStats(); return H; },
    dispose() { for (const un of taps.splice(0)) un(); },
  };
  return H;
}
