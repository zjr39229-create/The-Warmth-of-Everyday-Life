// 第二幕 · 情节交互层（StoryLayer）
//
// 只在 `?tune=interaction`（或将来把默认打开）时创建；不创建 = 现有行为一字不变。
// 它读的是 core/story-data.js 那张纯数据表，自己不含任何写死的剧情数值。
//
// 职责六件事：
//   ① 电量（心力）：充电按秒累计 + 吃面/加料/聆听按事件缓慢加，夹 0..100
//   ② 状态机：吃满一口 → s(n+1)，四组参数在 [点击吃面, eat:free+0.5s] 窗口里渐变
//   ③ 参数下发：视角限制 / 景深 / 暗角（含脉冲）/ 音频清晰度
//   ④ 亮度：电量的一次函数 × 吃满系数（导演口径：两个锚点算斜率）
//   ⑤ 闸门：谁能点、什么时候；锁定时连白框都不亮
//   ⑥ 蒸汽三档 + 聆听（多轮、锁镜头、缓慢拉近/拉回）
//
// 不碰的东西：相机页、2→3 幕转场、PBR 手机、NPC 骨骼动作、面条四态（仍由 eat:swap 驱动）。
//
// 设计约束（C4 不写死）：本文件里**没有任何 if (id === 'xxx')**；
// 所有数值/条件/槽位都从 STORY 读。加一段聆听、加一个状态、换一种闸门条件 = 只改数据表。

import { STORY } from './story-data.js';
import { pulse01, pulseEnv, pulseTiming } from './pulse.js';
import { listenStatus, listenTable, pendingListenPairs, LISTEN_REASONS } from './listen-rules.js';
import { EVENTS } from './bus.js';
import { npcAimDy, NPC_FALLBACK_DY, NPC_AIM_ABOVE_HEAD } from './npc-aim.js';

const DEG = Math.PI / 180;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (p) => p * p * (3 - 2 * p);

/** 电量涨幅的来源优先级（同一批里混了几种时，报最"有戏"的那个）。
 *  充电是背景底噪、聆听和吃面是玩家主动做的，所以主动的排前面。 */
const BATTERY_REASONS = ['bite', 'saucer', 'tissue', 'listen', 'charge'];

/** 一次函数：把电量 B 映射成 { bright, warmth, lift }（斜率由两个锚点现算） */
function mapBattery(map, b) {
  const [A, B] = map.anchors;
  const t = b - A.at;
  const k = B.at - A.at;
  const out = {};
  for (const ch of ['bright', 'warmth', 'lift']) out[ch] = A[ch] + ((B[ch] - A[ch]) / k) * t;
  return out;
}

/**
 * 吃面前后的**明暗包络**（2026-11-21）：返回 { bright, warmth, lift } 三个**增量**。
 *
 * 时间轴（t = 从点击【吃面】起的秒数；一点面都没吃时 t<0）：
 *     0 ──pre.sec──▶ pre（压暗）──peak.sec──▶ peak（冲高）
 *        ──保持到 eat:free──▶ 再用 settle.sec 落到 settle
 *
 * 为什么是加性增量而不是乘一个系数：乘法 6% 在画面上等于没有（0.9→0.954），
 * 而"再亮一点/再暗一点"这种判断，导演说的就是绝对量。加性还能和电量那条线各管各的。
 *
 * @param {object} B 数据表里的 battery.biteLight
 * @param {number} t       从"点击吃面"起的秒数（负数 = 还没吃）
 * @param {number|null} releaseT  eat:free 那一刻（同样是"从点击起"的秒）；null = 还没到
 * @returns {{bright:number,warmth:number,lift:number,phase:string}}
 */
export function biteLightAt(B, t, releaseT) {
  const zero = { bright: 0, warmth: 0, lift: 0, phase: 'idle' };
  if (!B || !(t >= 0)) return zero;
  const pre = B.pre || { sec: 0.6 };
  const peak = B.peak || { sec: 2.2 };
  const settle = B.settle || { sec: 1.3 };
  const ch = ['bright', 'warmth', 'lift'];
  const at = (k, w) => {
    const o = { phase: '' };
    for (const c of ch) o[c] = (k[c] || 0) * w;
    return o;
  };
  const preSec = Math.max(1e-3, pre.sec ?? 0.6);
  const peakSec = Math.max(1e-3, peak.sec ?? 2.2);
  const setSec = Math.max(1e-3, settle.sec ?? 1.3);
  if (t < preSec) {                       // ① 往下压
    const o = at(pre, smooth(t / preSec));
    o.phase = 'pre';
    return o;
  }
  if (t < preSec + peakSec) {              // ② 从"压暗"冲到"最亮"
    const k = smooth((t - preSec) / peakSec);
    const o = { phase: 'peak' };
    for (const c of ch) o[c] = (pre[c] || 0) + ((peak[c] || 0) - (pre[c] || 0)) * k;
    return o;
  }
  const holdStart = preSec + peakSec;
  if (releaseT == null || t < releaseT) {  // ③ 保持
    const o = at(peak, 1, 'hold');
    o.phase = 'hold';
    return o;
  }
  // ⚠ 这个 smooth 是**不带夹的**多项式：p>1 会变成负数，于是 k<0、增量反过来往外推
  //   （实测：落回结束后 env 从 0 又爬到 0.24，比峰值还高）。所以每段都要先 clamp01。
  const k = smooth(clamp01((t - releaseT) / setSec));   // ④ 落回 settle
  const o = { phase: 'settle' };
  for (const c of ch) o[c] = (peak[c] || 0) + ((settle[c] || 0) - (peak[c] || 0)) * k;
  return o;
}


/**
 * 每状态的视角参数 → CONFIG.look 的映射表（单位一律在这里换算）。
 *
 * 加一个新旋钮只改这张表 + 数据表 + 面板 schema 各一行，不需要动 apply()。
 * 只列**每个状态都一定有**的字段：可选字段会造成"上一态写了、这一态没写，
 * 于是 CONFIG 里留着旧值"的半覆盖状态，那种 bug 在画面上极难定位。
 *
 * 第五版（2026-11-20）起，视角边界是**一个以"该阶段该看的东西"为圆心的超椭圆**：
 * 四条半径 + 一个形状指数 + 一个回拽速率。圆心不在这张表里（它是一个"看哪件东西"
 * 的引用，见 CENTER_REFS），因为它是场景几何，不是能拖的滑条。
 */
const LOOK_FIELDS = [
  // 圆心：由 centerRef 解析成两个角度，参与渐变（否则状态切换时圆心会瞬移一下）
  { key: 'centerYawDeg', config: 'centerYaw', unit: 'deg' },
  { key: 'centerPitchDeg', config: 'centerPitch', unit: 'deg' },
  { key: 'upDeg', config: 'pitchUp', unit: 'deg' },          // 抬头半径
  { key: 'downDeg', config: 'pitchDown', unit: 'deg' },      // 低头半径
  { key: 'yawLeftDeg', config: 'yawLeft', unit: 'deg' },      // 左偏半径
  { key: 'yawRightDeg', config: 'yawRight', unit: 'deg' },     // 右偏半径
  { key: 'pullR', config: 'pullR', unit: 'raw' },            // 唯一回拽速率（1/s）
  { key: 'shapeP', config: 'shapeP', unit: 'raw' },          // 2=椭圆 / 4=圆角矩形 / ≥64=矩形
  // 平滑 / 快档也按状态走：以前这四项是全局的，导演要求"三个情节层各自调"。
  { key: 'smoothTimeFast', config: 'smoothTimeFast', unit: 'raw' },
  { key: 'fastSpeed', config: 'fastSpeed', unit: 'raw' },
  { key: 'fastRange', config: 'fastRange', unit: 'raw' },
  { key: 'maxStep', config: 'maxStep', unit: 'raw' },
];

/**
 * 每状态的**景深**参数 → CONFIG.dof 的映射表（2026-11-21 起按段）。
 *
 * 和 LOOK_FIELDS 同一个套路：加一个旋钮 = 这里一行 + 数据表一行 + 面板一行，不动 apply()。
 * 每一段没写的字段回落到 boot 时的全局值（`_baseDof`），所以 `?dof=0` / `?dofMax=` 这类
 * URL 覆盖仍然一票有效，不会被数据表悄悄盖掉。
 *
 * 焦点距离不在这张表里：它由 gfx/stage.js 每帧按俯仰/锁目标算（mode='auto'）。
 */
const DOF_FIELDS = [
  // ⚠ `on` 不在表里：数据表的 on 只表示"这一段想不想开"，**不能覆盖 URL 的一票否决**
  //   （?dof=0 关的是整条管线）。两者的合并见 apply()。
  // pin / pinDist：显式"钉死"权重（0..1）与目标距离。0 = 跟俯仰走，1 = 完全钉死。
  //   加进这张表才能被状态渐变插值（以前用 nearDist=farDist 当暗号，松开时会穿过 0）。
  { key: 'pin', config: 'pin' },
  { key: 'pinDist', config: 'pinDist' },
  { key: 'maxCoc', config: 'maxCoc' },        // 虚化上限（900p 像素）
  { key: 'nearDist', config: 'nearDist' },    // auto：低头最近对到多远（0 = 用实时碗距）
  { key: 'farDist', config: 'farDist' },      // auto：抬头对到多远
  { key: 'pitchNear', config: 'pitchNear' },  // 开始往近处收焦点的俯角
  { key: 'pitchFar', config: 'pitchFar' },    // 完全收到近处的俯角
  { key: 'nearK', config: 'nearK' },          // 近侧曲线
  { key: 'farK', config: 'farK' },            // 远侧曲线
  { key: 'smooth', config: 'smooth' },        // 焦点跟随时间常数（秒）
  // base / pulseAmp 不在这张表里：它们要和脉冲配方相乘，见 apply()
];

/**
 * 圆心引用表：状态里写 `centerRef: 'charge'`，这里把它解析成"玩家的眼睛看向那件东西"的方位。
 *
 * 为什么要走引用而不是把方位角写死在数据表里：
 *   · 方位是**场景几何**推出来的，桌椅挪一点、眼位改一点，写死的数字就悄悄错了；
 *   · 这里全是懒加载 + 缓存 —— 只在第一次用到时算一次，之后固定不变
 *     （充电宝在充电动画里会向右滑几厘米；边界跟着滑会变成一个"会自己走的墙"）。
 * 加一个新的圆心：在这张表里加一行即可，数据表和面板都不用改。
 */
const CENTER_REFS = {
  /** 充电宝（S0：刚跌坐下来，注意力在桌面那块充电宝上） */
  charge: (ctx) => {
    const c = ctx.charge && ctx.charge.centers ? ctx.charge.centers() : null;
    return c && c.power ? c.power : null;
  },
  /** 面碗（S1 起：注意力在自己的面上） */
  noodles: (ctx) => {
    const b = ctx.config && ctx.config.refs && ctx.config.refs.bowl;
    return b ? ctx.V3(b) : null;                 // ctx.V3 = 数组 → Vector3（main 注入的工厂，不是类）
  },
};

export class StoryLayer {
  /**
   * @param {object} ctx 依赖注入（不在本模块里 import 场景/渲染，避免循环依赖）
   *   story       STORY 数据表
   *   state       main 的 state（读 busy/ending、写 busy）
   *   channels    main 的 channels（写 bright/warmth/lift/steam）
   *   view        View（读 eye/fov/yaw，写 yaw）
   *   look        LookController（写 smoothTime；读完 base 值）
   *   config      CONFIG（写 look/dof，供 look.js 与 stage 读）
   *   stage       Stage（setDofParams / setVignette）
   *   interact    交互注册表
   *   layout      Layout（拿 rec.pts / instance.origin）
   *   charge      ChargeTimeline（读 active）
   *   audio       audio engine（setClarity）
   *   up          UP 单位向量（[x,y,z]）
   *   V3          数组 → THREE.Vector3（由 main 注入，本模块不 import three）
   *   dofOn/dofOff 景深焦点锁
   *   getSaucerUses  () => 已加料次数（读 window.__saucerUses）
   *   introActive () => 入场是否还在播
   */
  constructor(ctx) {
    this.ctx = ctx;
    // 圆心缓存：centerRef → { yaw, pitch }（弧度）。懒加载，第一次用到时按当时的场景算一次。
    // ⚠ 必须在 `this.cur = this.snapshotState(0)` **之前**建好：snapshotState 会解析 centerRef。
    this._centerCache = {};
    this.S = ctx.story || STORY;
    this.active = true;

    this.clock = 0;            // 本层自己的时钟（吃 dt，含 ?speed= 倍率）
    this.battery = this.S.battery.start ?? 0;
    // ?storyState=N / ?battery=N：调试直达（四段出图、自动走查用）。默认 0 / 表里的起点。
    const wantState = Math.max(0, Math.min(this.S.states.length - 1, Math.round(ctx.startState ?? 0)));
    this.bitesDone = wantState;
    this.stateIndex = wantState;
    if (Number.isFinite(ctx.startBattery)) this.battery = Math.max(0, Math.min(100, ctx.startBattery));

    // 入场计时（闸门 sinceEntrySec 用）
    this.entryAt = null;

    // 电量累加缓冲
    this.biteRamp = null;      // {amount, dur, t0}
    this.pendingGains = [];    // 加料等一次性增益，按 dur 铺开
    this.chargeStarted = false;

    // 吃面明暗包络（2026-11-21）：起点在"点击吃面"，落点由 eat:free 定
    this.biteLightT0 = -1;
    this.biteReleaseAt = null;
    this.biteEnv = { bright: 0, warmth: 0, lift: 0, phase: 'idle' };
    this.biteLightOn = !(ctx.biteLightOff === true);   // ?biteLight=0 → 关（A/B）

    // 状态渐变
    this.blend = null;         // {from, to, t0, dur}
    this.cur = this.snapshotState(0);   // 当前（插值后）参数

    // 对外契约事件（见 core/bus.js 的 EVENT_CONTRACT / docs/EVENTS.md）
    this._announcedIndex = null;   // 已经喊过 state:enter 的那个下标（null = 还没喊过）
    this._battCauses = new Set();  // 距上一条 battery:change 以来，电量是被什么加起来的
    this._battSentAt = null;       // 上一条 battery:change 时的电量（算 delta 用）
    this._transitionUnlocked = false;   // transition:unlock 只发一次
    this._duckActive = false;           // 声音锁是否正压着（任一来源在压）
    this._duckHolds = new Map();        // 来源 key → { at（到这一刻自动松）, profile }
    this._duckProfile = null;           // 这次压着用的是哪套参数（松开时用它算时长）
    this._duckEnabled = ctx.duckEnabled !== false;   // ?duck=0 关掉（A/B）

    // 蒸汽
    this.steamNow = 0;
    this.steamRamp = null;     // {from, to, t0, dur}
    this.steamRampDone = false;

    // 聆听
    this.listenItems = [];     // [{itemId, slot, npcId}]
    this.listenDone = {};      // slotId → true
    this.listenEndAt = {};     // slotId → 听完那一刻（秒）：第二轮的冷却从这里起算
    this.listenSeg = {};       // npcId → 此刻动作段名（只有 requireSeg 的槽用）
    // ?listenDbg=1：聆听开关变化时在控制台喊一声（理由码一起打）
    this._dbgListen = ctx.listenDbg === true;
    this.listen = null;        // {slot, t0, dur, phase:'in'|'play'|'out', …}
    // listenOnly（2026-11-21）：**没有情节层的模式**（?tune=<子系统> / ?tune=nointeraction）
    // 也要能用【聆 听】。这时本层只做"注册 + 判定 + 播放 + 声音锁 + 推镜"，
    // 一行都不碰电量 / 状态 / 蒸汽 / 亮度 / 视角限制 —— 判定也只留"有人在、音频在"
    // （见 _listenCtx 的 listenOnly 分支）。正片（STORY_MODE）仍然走原来的完整规则。
    this.listenOnly = ctx.listenOnly === true;
    // listenFree = 不做"第几口面 / 第几轮 / 听了几次 / 在哪一段"这些**叙事**判定，
    // 只留"一次听一个""主角别正忙"。
    //   · listenOnly（没有情节层的模式）自动 = true；
    //   · 正片里 `?listen=always` 也能单独打开（调试：不用先充电吃面就能听，其余照常）。
    this.listenFree = this.listenOnly || ctx.listenAlways === true;
    this.biteEndAt = {};       // 第 n 口结束的时刻（闸门 sinceBiteEndSec 用）
    this._baseSens = ctx.config ? ctx.config.look.sens : 0.002;
    // 景深的"全局默认值"快照：每一段没写的字段回落到这里（先加不删，旧配置也能跑）
    this._baseDof = ctx.config ? { ...ctx.config.dof } : {};
    this.lastSaucer = ctx.getSaucerUses ? ctx.getSaucerUses() : 0;
    this.lastTissue = ctx.getTissueUses ? ctx.getTissueUses() : 0;
    // 脉冲：相位自己累加（`phase += dt / period`），这样改"清晰/模糊时长"时画面不会跳
    this._pulsePhase = 0;      // 0..1（一圈 = 一个"清晰 + 模糊"）
    this._pulseTiming = null;  // 本帧的节奏 { u, clearSec, blurSec, periodSec, duty }
    this._biteSec = (this.S.stateBlend && this.S.stateBlend.biteSec) || 5.2;
    this.pulseDof = null;
    this.pulseVig = null;
    // 调节奏"预览这一段"用：非 null 时表现层按这一段出，但剧情/闸门仍按真实进度
    this.previewIndex = null;
    this._registerListenItems();
    this._disableTalkItems();
  }

  // ---------------------------------------------------------------- 初始化
  /** 把所有聆听槽注册成可交互项（每具 NPC 一个；成组的两具各注册一个，指向同一槽）
   *  注册只是为了"能聚焦/能点亮"，**能不能点**每帧由 _applyGates 按 listen-rules 重算。 */
  _registerListenItems(quiet = true) { this._syncListenItems({ quiet }); }

  /** 把**缺的**聆听项补上（每帧都会调，代价 = 槽数 × NPC 数，可忽略）。
   *
   *  ⚠ 2026-11-21 的事故（"有时候小孩子的【聆听】不出现"，复现方式：把 child_01 的 bin 打成 404）：
   *    这里原来只在开机扫一次，而且 `!rec.pts` 直接 continue 掉。
   *    可 `layout.load()` 是**允许单件失败**的（网络抖一下 / 有人正在重烘那个 bin → 404，
   *    它会留一条 pts=null 的占位记录继续建别的）—— 失败的那一具就永远没有【聆听】了，
   *    而界面上**没有任何提示**：`listenInfo()` 还会说"可听"（它只看规则，不看有没有交互项）。
   *    现在：谁到齐了给谁补登记（晚一秒到也能补上），缺谁就喊一声（每个槽只喊一次）。 */
  _syncListenItems({ quiet = false } = {}) {
    const { interact, layout, V3 } = this.ctx;
    if (!interact || !layout) return 0;
    const L = this.S.listen;
    const have = new Set(this.listenItems.map((li) => li.itemId));
    const has = (id) => have.has(id) || !!interact.get(id);
    let added = 0;
    for (const { slot, npcId, itemId } of pendingListenPairs(L.slots, has)) {
      const rec = layout.getRec(npcId);
      if (!rec || !rec.pts) { this._warnMissingItem(slot, npcId); continue; }
      const a = this._npcAnchor(npcId) || [0, 0, 0];
      const item = interact.register({
        id: itemId,
        points: rec.pts,
        // Interactables 要的是 THREE.Vector3（内部会 clone），不能直接给数组
        anchor: V3(a),
        angle: 12,
        label: L.label ?? '聆 听',
        enabled: false,
        onActivate: () => this._startListen(slot),
      });
      this.listenItems.push({ itemId, slot, npcId, item });
      added++;
      if (!quiet) console.log(`[listen] 补登记 ${itemId}（${npcId} 这时才进场景）`);
    }
    return added;
  }

  /** 某一槽的 NPC 此刻不在场景里 → 每个 (槽, npc) 只喊一次，并把 `layout.failed` 一起打出来
   *  （那里面就是"为什么不在"的直接答案）。 */
  _warnMissingItem(slot, npcId) {
    if (!this._missingWarned) this._missingWarned = new Set();
    const key = `${slot.id}|${npcId}`;
    if (this._missingWarned.has(key)) return;
    this._missingWarned.add(key);
    const failed = (this.ctx.layout && this.ctx.layout.failed) || [];
    console.warn(`[listen] 槽 ${slot.id} 没有交互项：${npcId} 不在场景里`
      + `（layout 失败：${failed.map((f) => f.id).join('、') || '无'}）`
      + ' —— 这一槽不会有【聆 听】；若是资产没到，刷新一次多半就好，反复出现就查那个 bin');
  }

  /** 每帧把"这一具此刻在动作序列的哪一段"读进来（seat 动作才有 seg；别的给 null）。
   *  只有写了 requireSeg 的槽会用到它，所以纯读、代价可忽略。 */
  _pollListenSeg() {
    const { layout } = this.ctx;
    if (!layout) return;
    const seen = new Set();
    for (const slot of this.S.listen.slots) {
      if (!slot.requireSeg) continue;
      const npcs = Array.isArray(slot.npc) ? slot.npc : [slot.npc];
      for (const npcId of npcs) {
        if (seen.has(npcId)) continue;
        seen.add(npcId);
        const rec = layout.getRec(npcId);
        const m = rec && rec.instance && rec.instance.motion;
        this.listenSeg[npcId] = (m && m.seg) ? m.seg : null;
      }
    }
  }

  /** 聆听现场（喂给 listen-rules 的 ctx）：纯数据，测试也能照着造 */
  _listenCtx(slot) {
    // 这一槽有没有交互项（没登记上 = 那一具还没进场景）。规则层据此直接给 noitem，
    // 而不是"可听但点不到"—— 后者是最误导的一种读数（2026-11-21 的事故就是这样）。
    const withItem = new Set(this.listenItems.map((li) => li.slot.id));
    const noItem = {};
    if (slot && !withItem.has(slot.id)) noItem[slot.id] = true;
    if (this.listenFree) {
      // 没有情节层就没有"第几口面 / 第几轮 / 听了几次"，这些条件全部不成立 ——
      // 只保留"一次只能听一个"和"主角正忙"（吃面/相机/出场）这两条**手速级**的约束。
      // requireSeg 也放行：那一段是剧情安排（谁在什么时候讨论），普通模式里没有剧情。
      const seg = {};
      if (slot && slot.requireSeg) {
        const npcs = Array.isArray(slot.npc) ? slot.npc : [slot.npc];
        for (const n of npcs) seg[n] = slot.requireSeg;
      }
      return {
        clock: this.clock,
        stateIndex: (this.S.states || []).length,   // 永远"已经到最后一段"
        stateIds: (this.S.states || []).map((s) => s.id),
        done: {},                                    // 听过的槽照样能再听（普通模式是调试/预览）
        prevDone: true,
        // 第二轮槽的 gapSec 是"离上一轮听完多久"，普通模式没有上一轮 ——
        // 给一个足够久远的时刻，等价于"冷却早就过了"（写 null 会被当成"刚听完，还差 gapSec 秒"）。
        prevEndAt: -1e6,
        seg,
        noItem,
        listening: !!this.listen,
        busy: !!(this.ctx.state && this.ctx.state.busy),
      };
    }
    const states = this.S.states || [];
    const done = this.listenDone;
    let prevDone = true, prevEndAt = null;
    if ((slot.round || 1) >= 2) {
      const prev = (this.S.listen.slots || []).find(
        (s) => (s.entity || s.id) === (slot.entity || slot.id) && (s.round || 1) === 1);
      prevDone = prev ? !!done[prev.id] : true;
      prevEndAt = prev ? (this.listenEndAt[prev.id] ?? null) : null;
    }
    return {
      clock: this.clock,
      stateIndex: this.stateIndex,
      stateIds: states.map((s) => s.id),
      done,
      prevDone,
      prevEndAt,
      seg: this.listenSeg,
      noItem,
      listening: !!this.listen,
      busy: !!(this.ctx.state && this.ctx.state.busy),
    };
  }

  /** 某一槽现在能不能点 / 为什么不能 */
  listenStatusOf(slot) { return listenStatus(slot, this._listenCtx(slot)); }

  /** 全部槽的读数（调试面板 / 自动验收 / __act2.story.listenInfo()） */
  listenInfo() {
    const slots = this.S.listen.slots || [];
    const withItem = new Set(this.listenItems.map((li) => li.slot.id));
    const rows = slots.map((slot) => ({
      id: slot.id,
      entity: slot.entity || null,
      round: slot.round || 1,
      reqSeg: slot.requireSeg || null,
      hasItem: withItem.has(slot.id),
      ...this.listenStatusOf(slot),
    }));
    for (const r of rows) r.reasonText = LISTEN_REASONS[r.reason] || r.reason;
    return {
      rows,
      // 没有交互项的槽（那一具不在场景里）—— 验收/排查直接看这个，别只看 rows[].can
      missing: rows.filter((r) => !r.hasItem).map((r) => r.id),
      done: Object.keys(this.listenDone),
      endAt: { ...this.listenEndAt },
      seg: { ...this.listenSeg },
      listening: this.listen ? this.listen.slot.id : null,
    };
  }

  /** 故事层接管 NPC 之后，"点一下出字幕"的旧交互让位（聆听是音频，不是字幕） */
  _disableTalkItems() {
    const { interact, layout } = this.ctx;
    if (!interact || !layout) return;
    for (const rec of layout.items) {
      if (!rec || !rec.isRig || !rec.pr || !rec.pr.id) continue;
      const it = interact.get(rec.pr.id);
      if (it) it.enabled = false;
    }
  }

  /** NPC 的瞄准点（世界坐标）。**高度按人算**：读骨架里的头骨，再往上抬 `above`。
   *  为什么不用常数：这一场的人高矮差太多（阿姨 1.47 m / 孩子 0.71 m），
   *  常数会让孩子的判定圈飘在他头顶上方 —— 详见 core/npc-aim.js 的文件头。
   *  **拿不到就返回 null**，别返回 [0,0,0]：
   *  锚点掉到世界原点会让白框/提示跑到街心，比"没有"更误导。
   *  ⚠ 两种都可能缺：只有 props（实例还没建）/ 载入失败（实例和 at 都没有）。
   *  @param {number} [above] 在头骨之上再抬多少（默认 = 瞄准用的 0.07 m；台词用 NPC_LABEL_ABOVE_HEAD）
   */
  _npcAnchor(npcId, above = NPC_AIM_ABOVE_HEAD) {
    const { layout, up } = this.ctx;
    const rec = layout && layout.getRec(npcId);
    if (!rec) return null;
    const o = rec.instance && rec.instance.origin;
    const a = o ? [o.x, o.y, o.z]
      : (Array.isArray(rec.pr && rec.pr.at) ? rec.pr.at.slice(0, 3) : null);
    if (!a || !a.every((v) => Number.isFinite(v))) return null;
    const dy = npcAimDy(rec, NPC_FALLBACK_DY, above);
    return [a[0] + up[0] * dy, a[1] + up[1] * dy, a[2] + up[2] * dy];
  }

  // ---------------------------------------------------------------- 事件入口
  /** 点击【吃面】那一刻（main.startEat 里调）：开始"吃满系数"、明暗包络和状态渐变
   *  @param {number} dur 这一口**到手的总时长**（秒，含低头与回正）——2026-11-21 起三口不一样长，
   *         由 main 用 play/eat-timeline.js 算好传进来；不传就按旧口径 5.2 s 兜底。 */
  onBiteStart(dur = 5.2) {
    const B = this.S.battery;
    const sec = Math.max(0.5, Number.isFinite(dur) ? dur : 5.2);
    this._biteSec = sec;   // 状态渐变 / 脉冲收尾都按这一口的真实时长走（三口不一样长）
    this.biteRamp = { amount: (B.gains.bite && B.gains.bite.amount) || 0, dur: sec, t0: this.clock };
    // 明暗过渡的起点（每一口都从 0 重新走一遍包络，不会累积）
    this.biteLightT0 = this.clock;
    this.biteReleaseAt = null;
    const next = clamp(this.stateIndex + 1, 0, this.S.states.length - 1);
    this.blend = {
      from: { ...this.cur },
      to: this.snapshotState(next),
      t0: this.clock,
      dur: sec + (this.S.stateBlend.endAfter.sec ?? 0.5),
    };
  }

  /** 一口吃完（eat:free）：推进状态、起蒸汽台阶、让明暗包络开始落回 */
  onBiteEnd() {
    this.bitesDone = Math.min(this.S.advance.max, this.bitesDone + 1);
    this.stateIndex = clamp(this.bitesDone, 0, this.S.states.length - 1);
    this.biteEndAt[this.bitesDone] = this.clock;
    this.biteRamp = null;
    if (this.biteLightT0 >= 0) this.biteReleaseAt = this.clock;
    const S = this.S.steam;
    const step = (S.steps || []).find((s) => s.afterBite === this.bitesDone);
    if (step) this._rampSteam(step.to, step.sec);
    else if (this.bitesDone >= this.S.advance.max) {
      this._rampSteam(S.afterLastBite.to, S.afterLastBite.sec);
    }
  }

  _rampSteam(to, dur) {
    this.steamRamp = { from: this.steamNow, to, t0: this.clock, dur: Math.max(0.01, dur) };
  }

  // ---------------------------------------------------------------- 每帧
  update(dt) {
    if (!this.active) return;
    this.clock += dt;
    this._duckExpire();
    // listenOnly：时钟 + 正在播的那一段，别的什么都不推进（没有电量/状态/蒸汽可推）。
    if (this.listenOnly) { if (this.listen) this._tickListen(dt); return; }
    const S = this.S;

    // 入场结束的判定：不依赖具体事件名，入场没在播就算"已经入场"
    if (this.entryAt === null && !this._introActive()) this.entryAt = this.clock;

    // 这一帧开始时的电量（跨 1% 整数线的判定要用"加上去之前"的值）
    const battPrev = this.battery;

    // ① 充电
    const c = this.ctx.charge;
    if (!this.chargeStarted && c && c.active) {
      this.chargeStarted = true;
      this.chargeAt = this.clock;
    }
    if (this.chargeStarted) {
      this.battery += (S.battery.charge.ratePerSec || 0) * dt;
      this._battCauses.add('charge');
    }

    // ② 吃面（整口匀速 +4）
    if (this.biteRamp) {
      const r = this.biteRamp;
      const el = this.clock - r.t0;
      if (el <= r.dur) { this.battery += (r.amount * dt) / r.dur; this._battCauses.add('bite'); }
      else this.biteRamp = null;
    }

    // ③ 加料 / 抽纸（读"已用次数"，按各自 spread 秒铺开）——
    //    两者是同一套机制（用一次 → 一小笔增益摊几秒），只是来源不同，所以走同一个 helper。
    this._absorbUses('saucer', this.ctx.getSaucerUses);
    this._absorbUses('tissue', this.ctx.getTissueUses);
    for (let i = this.pendingGains.length - 1; i >= 0; i--) {
      const g = this.pendingGains[i];
      const el = this.clock - g.t0;
      if (el <= g.dur) { this.battery += (g.amount * dt) / g.dur; this._battCauses.add(g.reason); }
      else { this.battery += Math.max(0, g.amount * (1 - el / g.dur)); this.pendingGains.splice(i, 1); }
    }

    // ④ 聆听：播放中按音频时长匀速加
    if (this.listen) this._tickListen(dt);

    this.battery = clamp(this.battery, 0, S.battery.max ?? 100);
    // 电量跨过 1% 整数线 → 对外事件（每几秒一条，不是每帧）
    this._emitBattery(battPrev);

    // ⑦ 脉冲相位（景深 / 暗角共用）：按"这一刻的清晰+模糊总长"推进。
    //    用累加器而不是 t/T —— 改时长时相位连续，画面不会突然跳一下。
    const PDOF = this.S.pulse && this.S.pulse.dof;
    if (PDOF) {
      const tm = pulseTiming(PDOF, this.battery);
      this._pulseTiming = tm;
      if (tm.periodSec > 0) this._pulsePhase = (this._pulsePhase + dt / tm.periodSec) % 1;
    }

    // ⑤ 状态渐变
    if (this.blend) {
      const p = clamp((this.clock - this.blend.t0) / this.blend.dur, 0, 1);
      this.cur = lerpParams(this.blend.from, this.blend.to, smooth(p));
      if (p >= 1) this.blend = null;
    }

    // ⑥ 蒸汽
    if (this.steamRamp) {
      const r = this.steamRamp;
      const p = clamp((this.clock - r.t0) / r.dur, 0, 1);
      this.steamNow = r.from + (r.to - r.from) * smooth(p);
      if (p >= 1) {
        this.steamNow = r.to;
        if (r.to >= 1 && !this.steamRampDone) {
          this.steamRampDone = true;
          this._emit('steam:full', { value: this.steamNow });
        }
        this.steamRamp = null;
      }
    }

    // ⑧ 对外契约事件（state:enter / transition:unlock）
    //    放在最后：这一帧的电量、蒸汽、状态都已经落定，载荷读到的就是"此刻"。
    this._announceState();
    this._checkTransition();
  }

  // ---------------------------------------------------------------- 对外契约事件
  /**
   * 电量跨过 1% 整数线 → `battery:change`。
   *
   * 为什么按整数线而不是每帧：每帧 60 条会把总线变成噪声，订阅方还得自己节流；
   * 按 1% 走，全程约 40~60 条，频率正好够 HUD 跳动、又不至于刷屏。
   * `delta` 是**距上一条**的电量差（吃一口面通常一次 +4），不是帧内增量。
   */
  _emitBattery(prev) {
    const now = this.battery;
    if (Math.floor(now) === Math.floor(prev)) return;
    const causes = [...this._battCauses];
    const reason = BATTERY_REASONS.find((r) => causes.includes(r)) || 'charge';
    const from = this._battSentAt ?? 0;
    this._battSentAt = now;
    this._battCauses.clear();
    this._emit(EVENTS.BATTERY_CHANGE, {
      battery: +now.toFixed(1),
      prev: +from.toFixed(1),
      delta: +(now - from).toFixed(2),
      reason,
      causes,
      at: +this.clock.toFixed(2),
    });
  }

  /** 状态下标一变就喊一次 `state:enter`（首帧喊 s0，reason='start'）。
   *  用"记账 + 每帧对账"而不是在每个推进点手写 emit：以后加新的推进路径（调试跳转、
   *  第二幕重播）不用再去补 emit 语句。 */
  _announceState() {
    if (this._announcedIndex === this.stateIndex) return;
    const prevIndex = this._announcedIndex;
    this._announcedIndex = this.stateIndex;
    const sid = (i) => (this.S.states[i] ? this.S.states[i].id : null);
    this._emit(EVENTS.STATE_ENTER, {
      state: sid(this.stateIndex),
      index: this.stateIndex,
      prev: prevIndex == null ? null : sid(prevIndex),
      prevIndex: prevIndex == null ? -1 : prevIndex,
      reason: prevIndex == null ? 'start' : (this.stateIndex > prevIndex ? 'advance' : 'jump'),
      bites: this.bitesDone,
      at: +this.clock.toFixed(2),
    });
  }

  /** 转场交互解锁的那一刻 → `transition:unlock`（每幕一次）。
   *  载荷把 STORY.actTransition 里那几个字段原样带出去：转场负责人改数据就能换实现，
   *  订阅方不需要认识本幕的内部结构。 */
  _checkTransition() {
    if (this._transitionUnlocked || !this._transitionReady()) return;
    this._transitionUnlocked = true;
    const T = this.S.actTransition || {};
    const g = this.S.gates.find((x) => x.id === 'transition');
    this._emit(EVENTS.TRANSITION_UNLOCK, {
      at: +this.clock.toFixed(1),
      battery: +this.battery.toFixed(1),
      steam: +this.steamNow.toFixed(3),
      gate: g ? g.id : null,
      interactId: T.interactId ?? null,
      impl: T.impl ?? null,
      onTrigger: T.onTrigger ?? null,
      label: T.label ?? '',
    });
  }

  /** 把"某件东西用到第几次"换算成一批按 dur 铺开的增益（加料 / 抽纸共用）。
   *  key = 'saucer' | 'tissue'：读 STORY.battery.gains[key]，记在自己的 last* 计数上。
   *  次数上限（maxUses）由**交互那一侧**保证（scene/interactions.js），这里只负责记账。 */
  _absorbUses(key, getUses) {
    const g = this.S.battery.gains[key];
    if (!g || typeof getUses !== 'function') return;
    const uses = +getUses() || 0;
    const lastKey = key === 'saucer' ? 'lastSaucer' : 'lastTissue';
    const last = this[lastKey] ?? 0;
    if (uses <= last) return;
    this[lastKey] = uses;
    const amount = (g.amount || 0) * (uses - last);
    if (!(amount > 0)) return;
    this.pendingGains.push({ amount, dur: g.sec || 1, t0: this.clock, reason: key });
  }

  /**
   * 圆心的方位（弧度）：玩家眼睛看向 `centerRef` 那件东西的方向。
   *
   * 懒加载 + 缓存：只在第一次用到时算一次，之后固定。
   * 不每帧重算的理由是"边界不许自己走"—— 充电宝在充电动画里会向右滑几厘米，
   * 跟着滑就会变成一堵会移动的墙。场景真的变了，用面板的[圆心=当前朝向]重钉一次。
   *
   * @returns {{yaw:number, pitch:number}|null} 解析不出来返回 null（调用方保持上一个值）
   */
  _centerFor(ref) {
    const prev = this._centerCache[ref];
    if (prev && prev.locked) return prev;
    const ctx = this.ctx;
    // 构造函数里会调一次 snapshotState，那时机位和道具还没就绪（eye 还是零向量），
    // 那时候算出来的方位是错的。等第一帧（loop 跑起来）之后再解析。
    if (!(this.clock > 0)) return null;
    const pick = CENTER_REFS[ref];
    const pos = pick ? pick(ctx) : null;
    if (!pos || !ctx.view || !ctx.view.bearingTo) {
      console.warn(`[look] 圆心引用「${ref}」解析不出来（缺少场景对象？），沿用上一个圆心`);
      return null;
    }
    // 兜底 1：要看的那个东西不可能贴在眼睛上。距离太小 = 道具坐标还没就绪。
    const dist = pos.distanceTo ? pos.distanceTo(ctx.view.eye) : 1;
    if (!(dist > 0.2)) return null;
    const b = ctx.view.bearingTo(pos);
    if (!Number.isFinite(b.yaw) || !Number.isFinite(b.pitch)) return null;
    // 兜底 2：道具坐标是异步加载的，加载前后方位会跳一次。**连续两次算出来一致才锁定**，
    // 免得把"加载中的半成品位置"永久记住（这一条实测坑过：圆心跑到 0° 附近，
    // 边界直接把镜头从座位上拽走）。
    if (prev && Math.abs(prev.yaw - b.yaw) < 1e-3 && Math.abs(prev.pitch - b.pitch) < 1e-3) {
      prev.locked = true;
      return prev;
    }
    this._centerCache[ref] = { yaw: b.yaw, pitch: b.pitch, locked: false };
    return this._centerCache[ref];
  }

  /** 丢掉圆心缓存（场景/机位改过之后想重新取一次，调参台的[圆心=当前朝向]也会顺手清） */
  resetCenters() { this._centerCache = {}; }

  /** 每帧把参数下发到各子系统（在 director.update 之后、渲染之前调） */
  apply() {
    if (!this.active) return;
    const { channels, stage, config, audio, interact, state } = this.ctx;
    // listenOnly：只做"聆听项的开关 + 锚点跟随"，不写亮度/视角/景深/暗角/蒸汽。
    if (this.listenOnly) {
      this._applyGates(interact);
      this._followListenAnchors();
      return;
    }
    const S = this.S;

    // 没在过渡时每帧重新采样当前状态：数据表 / 调参台的改动**下一帧就生效**
    // （过渡中保留插值出来的中间值，否则拖滑条会让渐变跳一下）
    // previewIndex：调参台的"预览这一段"——只改视角参数用哪一段，不推进剧情/闸门。
    if (!this.blend) this.cur = this.snapshotState(this.previewIndex ?? this.stateIndex);

    // —— 亮度 / 暖度 / 暗部：电量一次函数 **+** 吃面明暗包络 ——
    // ending 之后交给结尾推镜的 mood 关键帧，本层不再写，否则会把泛白那一下按平。
    if (!state.ending) {
      const m = mapBattery(S.battery.map, this.battery);
      // 吃面明暗过渡：加性增量（见 biteLightAt 的注释）。?biteLight=0 可整段关掉做 A/B。
      const BL = S.battery.biteLight;
      const tBite = this.biteLightT0 >= 0 ? this.clock - this.biteLightT0 : -1;
      const relT = this.biteReleaseAt == null ? null : this.biteReleaseAt - this.biteLightT0;
      const env = this.biteLightOn && BL ? biteLightAt(BL, tBite, relT)
        : { bright: 0, warmth: 0, lift: 0, phase: 'off' };
      const use = (c) => !BL || !BL.appliesTo || BL.appliesTo.includes(c);
      this.biteEnv = env;
      channels.bright = Math.max(0, m.bright + (use('bright') ? env.bright : 0));
      channels.warmth = clamp(m.warmth + (use('warmth') ? env.warmth : 0), 0, 1);
      channels.lift = clamp(m.lift + (use('lift') ? env.lift : 0), 0, 1);
    }

    // —— 视角限制（写进 CONFIG.look，LookController 每帧读同一个对象） ——
    // 参数来自 states[i].look，改数据表/调参台的滑条**下一帧就生效**（见上面的 live 重采样）。
    //
    // 表驱动：加一个新旋钮 = 在 LOOK_FIELDS 里加一行（数据表字段 → CONFIG.look 字段 → 单位），
    // 不要在这里堆 if。单位一律在数据表里用**度**，到这里才换成弧度 —— 调参台不用做换算。
    const L = this.cur.look;
    for (const f of LOOK_FIELDS) {
      const v = L[f.key];
      if (v === undefined || v === null) continue;
      if (f.config) config.look[f.config] = f.unit === 'deg' ? v * DEG : v;
    }
    config.look.sens = this._baseSens * (L.sensScale ?? 1);
    config.look.smoothTime = L.smoothTime ?? config.look.smoothTime;
    if (this.ctx.look) this.ctx.look.smoothTime = config.look.smoothTime;

    // —— 景深（2026-11-21 起按段）——
    // 表驱动：加旋钮只改 DOF_FIELDS + 数据表 + 面板，不在这里堆 if。
    // 每一段没写的字段回落到 boot 快照，所以 URL 覆盖（?dof=0 / ?dofMax=…）仍然有效。
    const D = this.cur.dof || {};
    const BD = this._baseDof || {};
    const pick = (k) => (D[k] === undefined || D[k] === null ? BD[k] : D[k]);
    for (const f of DOF_FIELDS) config.dof[f.config] = pick(f.key);

    // 脉冲（S0）：配方是全局的 STORY.pulse.dof，这一段只决定吃多少（dof.pulseAmp）。
    // base = **对焦点上**的残留虚化 —— 0 是镜头锐利，0.6 是"眼睛蒙了一层"。
    // 清晰 / 模糊两段的时长随电量变长（pulseTiming），相位由 update() 累加。
    const P = (this.S.pulse && this.S.pulse.dof) || null;
    let amp = D.pulseAmp ?? 0;
    // 一口面之内把脉冲收掉（不是等 5.7 s 的参数渐变尾巴）：吃完那一刻正好 0
    if (this.blend && this._biteSec > 0) {
      const el = Math.max(0, this.clock - this.blend.t0);
      const a0 = this.blend.from.dof.pulseAmp ?? 0;
      const a1 = this.blend.to.dof.pulseAmp ?? 0;
      const k = Math.min(1, el / this._biteSec);
      amp = a0 + (a1 - a0) * (k * k * (3 - 2 * k));
    }
    let dofBase = pick('base') ?? 0;
    this.pulseDof = null;
    if (P && amp > 0.001) {
      const e = pulseEnv(this._pulsePhase, P, this.battery);
      const b0 = P.clearBase ?? 0;
      const b1 = P.blurBase ?? b0;
      const pulsed = b0 + (b1 - b0) * e.k;
      dofBase = dofBase * (1 - amp) + pulsed * amp;
      this.pulseDof = {
        k: +e.k.toFixed(3), duty: +e.duty.toFixed(3), amp: +amp.toFixed(2),
        base: +dofBase.toFixed(3),
        clearSec: +e.clearSec.toFixed(2), blurSec: +e.blurSec.toFixed(2), u: +e.u.toFixed(2),
      };
    }
    config.dof.base = dofBase;

    if (stage && stage.post && stage.post.setDofParams) {
      // on = "这一段想开" 且 "全局没被关"（?dof=0 一票否决）。
      // 注意不要写回 config.dof.enabled —— 那是 URL 的开关，写回会被数据表盖掉。
      const wantOn = pick('on') !== false && BD.enabled !== false;
      stage.post.setDofParams({
        on: wantOn,
        maxCoc: config.dof.maxCoc,
        nearK: config.dof.nearK,
        farK: config.dof.farK,
        base: dofBase,
        bloom: !!config.dof.bloom,
      });
      stage.post.setDofSmooth(config.dof.smooth);
    }

    // —— 暗角（含呼吸：只压边缘，中心不动） ——
    // 和景深共用 core/pulse.js 的**同一个相位累加器**，靠 STORY.pulse.vig.offset 错开：
    //   默认 offset 0.5 = 错开半拍 —— 景深最清楚的那一刻，暗角吸到最暗（对着呼吸）。
    // 形状默认 'breathe'（余弦，和旧暗角公式逐位一致）；想跟景深一样一明一暗就改 'blink'。
    if (stage && stage.post && stage.post.setVignette) {
      const VP = (this.S.pulse && this.S.pulse.vig) || {};
      // 压多黑：电量 0% → spanBattery 线性，超过就夹在终点（和脉冲时长同一套逻辑）
      const span = Math.max(1e-3, this.cur.vig.spanBattery ?? 5);
      const uB = clamp(this.battery / span, 0, 1);
      const sFrom = this.cur.vig.strengthFrom ?? 0;
      const sTo = this.cur.vig.strengthTo ?? sFrom;
      const base = clamp(sFrom + (sTo - sFrom) * uB, 0, 2);   // 允许 > 1：边缘直接压到纯黑
      const amp = clamp(this.cur.vig.pulseAmp ?? 0, 0, 1);
      let vigEff = base;
      this.pulseVig = null;
      if (amp > 0.001) {
        const blink = VP.mode === 'blink';
        const tm = this._pulseTiming;              // 由 update() 每帧算好（含电量映射）
        const period = tm ? tm.periodSec : 2.6;
        const off = Number.isFinite(VP.offset) ? VP.offset : 0.5;
        const k = pulse01((this._pulsePhase + off) * period, {
          periodSec: period,
          shape: blink ? 'blink' : 'breathe',
          duty: tm ? tm.duty : 0.5,
          edge: VP.edge ?? (P && P.edge) ?? 0.12,
        });
        // ★ 呼吸是**从最黑往下**走：k=1 = 吸到最黑（= base），k=0 = 松到 base×(1−amp)。
        //   这样 base 可以给到 1 以上、amp 给到 1 也不会被削平（以前是往上加，撞顶就没了）。
        vigEff = base * (1 - amp * (1 - k));
        this.pulseVig = {
          k: +k.toFixed(3), amp: +amp.toFixed(2), offset: off,
          period: +period.toFixed(2), total: +vigEff.toFixed(3),
          low: +(base * (1 - amp)).toFixed(3), high: +base.toFixed(3),
        };
      }
      stage.post.setVignette({
        on: true,
        strength: clamp(vigEff, 0, 2),
        inner: clamp(this.cur.vig.inner ?? config.vig.inner, 0, 2), outer: config.vig.outer,
        centerX: 0.5, centerY: 0.5, tint: config.vig.tint,
      });
      this.vigState = { from: +sFrom.toFixed(3), to: +sTo.toFixed(3), u: +uB.toFixed(2), base: +base.toFixed(3) };
    }

    // —— 音频清晰度 ——
    // 换档时同时发 'clarity'：音频引擎已经按 setClarity 做分层淡入淡出了，
    // 这条事件是给"换档那一刻要一个点缀"（外壳字幕/一声轻响）用的，不是控制通路的替代。
    if (audio && audio.setClarity && this._lastClarity !== this.cur.audio.clarity) {
      const prevClarity = this._lastClarity;
      this._lastClarity = this.cur.audio.clarity;
      audio.setClarity(this._lastClarity);
      this._emit(EVENTS.CLARITY, { value: this._lastClarity, prev: prevClarity ?? null });
    }

    // —— 蒸汽 ——
    if (!state.ending) channels.steam = this.steamNow;

    // —— 闸门 ——
    this._applyGates(interact);

    // —— 聆听项锚点跟随（走路 NPC 也能听） ——
    this._followListenAnchors();
  }

  /** 聆听项的锚点跟着 NPC 走：走路的那几具每帧都在动，写死一个落点就会"点不到人"。
   *  正片和 listenOnly 都要，所以单独拎出来。 */
  _followListenAnchors() {
    for (const li of this.listenItems) {
      if (!li.item) continue;
      const a = this._npcAnchor(li.npcId);
      // 这一帧拿不到（实例还没建/位置暂时无效）就保留上一次的锚点，别把 NaN 写进去
      if (!a) continue;
      li.item.anchor.set(a[0], a[1], a[2]);
    }
  }

  /** look.update() 之后调：聆听时的轻微拉近。
   *
   * ⚠ 2026-11-20：原来这里还有一道 `view.yaw = base ± yawRangeDeg` 的**硬夹**，已删。
   *   那道夹子有两个毛病，而且都是致命的：
   *     1. 它是"输出夹"——`yawTarget` 不夹、`view.yaw` 夹。玩家继续推，画面不动但
   *        目标一路涨；反推时得先把偷攒的那部分还清，画面才开始动（推 2 s 实测
   *        死区 397 px，约半个屏幕）。
   *     2. 它不区分"玩家推出来的"和"导演运镜给定的"——`look.set()` 的机位也会被夹。
   *   现在左右和俯仰走同一套软边界 + 回拽力（scene/look-limit.js），
   *   边界只体现为**阻力**，永远不存在"到点就不动"。
   */
  postLook() {
    if (!this.active) return;
    const { view } = this.ctx;
    if (this.listen) {
      const k = this.listen.eyeK || 0;
      const o = this.listen.eyeDir;
      if (o && k) {
        view.eye.x += o[0] * k; view.eye.y += o[1] * k; view.eye.z += o[2] * k;
      }
    }
  }

  // ---------------------------------------------------------------- 闸门
  _cond(c) {
    if ('batteryAtLeast' in c) return this.battery >= c.batteryAtLeast;
    if ('sinceEntrySec' in c) return this.entryAt !== null && this.clock - this.entryAt >= c.sinceEntrySec;
    if ('sinceBiteEndSec' in c) {
      const t = this.biteEndAt ? this.biteEndAt[c.of] : undefined;
      return t !== undefined && this.clock - t >= c.sinceBiteEndSec;
    }
    if ('stateAtLeast' in c) {
      const i = this.S.states.findIndex((s) => s.id === c.stateAtLeast);
      return i >= 0 && this.stateIndex >= i;
    }
    if ('steamAtLeast' in c) return this.steamNow >= c.steamAtLeast;
    return false;
  }

  _applyGates(interact) {
    if (!interact) return;
    // listenOnly：**只**管聆听项，碰都不碰吃面/加料/手机那几道闸门 ——
    // 那几件在普通模式里归旧的交互流程（?tune=nointeraction 的吃三口就靠它）。
    if (this.listenOnly) { this._applyListenGates(interact, true); return; }
    const open = {};
    const touched = new Set();
    for (const g of this.S.gates) {
      if (g.item === 'listen') continue;                               // 聆听按槽单独处理
      touched.add(g.item);
      if (g.bite != null && g.bite !== this.bitesDone + 1) continue;   // 只有"下一口"那道闸门生效
      if (g.when.every((c) => this._cond(c))) open[g.item] = true;
    }
    // 关键：**遍历所有被闸门管的对象并显式赋值**，不能只处理"开着"的。
    // 否则老代码里 interact.setEnabled('steam', true) 设过一次就再也关不掉了。
    for (const item of touched) {
      const it = interact.get(item);
      // exhausted = 次数上限用完了（加料 2 次 / 抽纸 5 次…）：闸门再怎么开也不能再点亮，
      // 否则会出现"白框一直亮、点了没反应"（2026-11-22 加的次数上限让它变成真问题）
      if (it) it.enabled = !!open[item] && !it.exhausted;
    }
    // 聆听：**逐槽**按 core/listen-rules.js 判定（不是"闸门一开就全亮"）。
    //   规则：S2 只给第一次 / S3 起才放第二轮 / 第二轮要求第一轮听完且隔 gapSec /
    //   黄袄+蓝袄那一组只在"讨论"(gaze)那一段可触发。理由会一起记下来给调试面板。
    const listenOpen = this.listenFree || this.S.gates
      .filter((g) => g.item === 'listen')
      .some((g) => g.when.every((c) => this._cond(c)));
    this._applyListenGates(interact, listenOpen);
  }

  /** 聆听项的开关：`open=false` 时全灭（闸门没开），`open=true` 时逐槽按 listen-rules 重算。
   *  正片和 listenOnly 共用这一段 —— 两边的差别只在 _listenCtx 给的"现场"不同。 */
  _applyListenGates(interact, open) {
    // 先补登记：哪一具这会儿才进场景（资产重试成功 / 晚一点才建出来），它的【聆听】就补上。
    // 每帧一次、只扫"缺的"，所以正常情况下这里什么都不做（见 _syncListenItems 的注释）。
    this._syncListenItems();
    this._pollListenSeg();
    this.listenGateOpen = !!open;
    for (const li of this.listenItems) {
      if (!li.item) continue;
      const st = open ? this.listenStatusOf(li.slot) : { can: false, reason: 'stage' };
      const was = li.item.enabled;
      li.item.enabled = !!st.can;
      li.status = st;
      // ?listenDbg=1：开关一变就喊一声（"为什么它不亮"不用反复开控制台查）
      if (this._dbgListen && was !== li.item.enabled) {
        const extra = st.leftSec != null ? ` 还差 ${st.leftSec}s`
          : (st.segMissing ? ` 不在「${st.segWanted}」段：${st.segMissing.join(',')}` : '');
        console.log(`[listen] ${li.itemId} ${li.item.enabled ? '亮' : '灭'}　${st.reason}${extra}`);
      }
    }
  }

  // ---------------------------------------------------------------- 聆听
  _startListen(slot) {
    const { state, dofOn } = this.ctx;
    // 直接触发和高亮共用同一套规则，调试模式可以重听。
    if (!this.listenStatusOf(slot).can) return;
    const L = this.S.listen;
    const npcs = Array.isArray(slot.npc) ? slot.npc : [slot.npc];
    const target = this._npcAnchor(npcs[0]);
    if (!target) return;
    state.busy = true;
    if (dofOn) dofOn('listen', target, { gain: L.camera.lockGain });
    // 轻微拉近的方向（从眼睛指向那个人）
    const e = this.ctx.view.eye;
    const d = [target[0] - e.x, target[1] - e.y, target[2] - e.z];
    const len = Math.hypot(d[0], d[1], d[2]) || 1;
    // 音频：旧写法是字符串（整段播），新写法是 { src, from, dur }（只播原文件的一段）。
    const win = normalizeListenAudio(slot.audio, L.fallbackSec);
    // 两处"软化"都乘在切口上：
    //   L.audio.fadeMul —— 这一组自己的（MIX 台的"切口软硬"，1.5 = 更软）
    //   this.ctx.mix.fade —— 总控的"总淡化"（CONFIG.mix.fade，作用于全部声音）
    {
      const gm = Number.isFinite(+L.audio?.fadeMul) ? Math.max(0, +L.audio.fadeMul) : 1;
      const fm = Number.isFinite(+this.ctx.mix?.fade) ? Math.max(0, +this.ctx.mix.fade) : 1;
      const k = gm * fm;
      if (k !== 1) { win.fadeIn *= k; win.fadeOut *= k; }
    }
    const listen = {
      slot, t0: this.clock,
      // 时长以**窗口**为准（没有窗口就退回 fallbackSec 的静默占位）。
      // 这个 dur 同时决定电量怎么铺开（见 _tickListen），所以 10 s 的段这里就写 10。
      dur: win.dur || (L.fallbackSec ?? 3),
      eyeDir: [d[0] / len, d[1] / len, d[2] / len],
      eyeK: 0, phase: 'in', target,
      credit: this.listenOnly || this.listenDone[slot.id] ? 0 : this._listenShare(),
      paid: 0, realAudio: false, audioEnded: false,
      handle: null, audio: null,
    };
    this.listen = listen;
    // 真音频优先走引擎的**窗口播放**（WebAudio start(offset, dur)）：
    //   · "只播原文件的 1.0–11.0 s" 是播放参数 —— 音频字节一个都不处理；
    //   · 不依赖服务器发 HTTP Range（`<audio>` + currentTime 在 dev_serve.py 上会被静默忽略）；
    //   · 顺带受 master / ?mute=1 控制（以前 new Audio() 绕过了整条音频总线）。
    // 没引擎 / 文件没到 / 解码失败 → 静默占位，按 dur 结束，流程不阻塞。
    const au = this.ctx.audio;
    if (win.src && au && typeof au.playWindow === 'function') {
      au.playWindow({
        src: win.src, from: win.from, dur: win.dur, gain: win.gain,
        fadeIn: win.fadeIn, fadeOut: win.fadeOut,   // 切口处要不要淡，由数据表决定
        filter: win.filter || undefined,             // 播放侧滤波（有的槽要切掉低频轰鸣）
        exempt: true,     // ← 主角音：不参与声音锁（环境被压低，台词原样）
        // 停止旧音频也会触发 ended，只记录这一段自己的结束。
        onEnded: () => { listen.audioEnded = true; },
      }).then((h) => {
        if (!h) return;
        // 解码比这一段还慢 / 这一段已经结束了 / 已经换成别的槽：这张不该再响
        if (this.listen !== listen || listen.phase === 'out') { au.stopWindow(h); return; }
        listen.handle = h;
        listen.realAudio = true;
      }).catch(() => { /* 静默占位 */ });
    }
    // 声音锁：环境压低，台词 exempt（见 _duckOn / playWindow 的 exempt）
    this._duckOn(win);
    this._emit('listen:start', { slot: slot.id, npc: npcs, dur: listen.dur });
  }

  _tickListen(dt) {
    const l = this.listen;
    const L = this.S.listen;
    const el = this.clock - l.t0;

    // 镜头：拉近 1.2 s → 保持 → 结束时拉回（returnSec）
    if (l.phase === 'in') {
      const p = clamp(el / (L.camera.dollyInSec || 1.2), 0, 1);
      l.eyeK = (L.camera.dollyInM || 0) * smooth(p);
      if (p >= 1) l.phase = 'play';
    } else if (l.phase === 'out') {
      const p = clamp((this.clock - l.outAt) / (L.camera.returnSec || 1.4), 0, 1);
      l.eyeK = l.outFrom * (1 - smooth(p));
      if (p >= 1) {
        this.listen = null;
        this._duckOff();          // 镜头回来了才放环境回来（与画面同步）
      }
      return;
    }

    // 只结算本次有效份额。进入拉回阶段后，电量已经结清。
    const dur = l.dur > 0 ? l.dur : (L.fallbackSec || 3);
    const left = l.credit - l.paid;
    if (left > 0) {
      const add = Math.min(left, (l.credit * dt) / Math.max(0.5, dur));
      this.battery += add;
      l.paid += add;
      this._battCauses.add('listen');
    }

    // 有音频等 ended，缺失时按估算时长结束，最迟 30 s 兜底。
    if (l.audioEnded || (!l.realAudio && el >= dur) || el > 30) this._endListen(l);
  }

  _endListen(l) {
    const { state, dofOff } = this.ctx;
    l.phase = 'out';
    l.outAt = this.clock;
    l.outFrom = l.eyeK;
    const remaining = l.credit - l.paid;
    if (remaining > 0) {
      this.battery += remaining;
      l.paid = l.credit;
      this._battCauses.add('listen');
    }
    const first = !this.listenDone[l.slot.id];
    this.listenDone[l.slot.id] = true;
    // 第二轮冷却的起点 = **这一轮听完的时刻**（不是"开始"）——
    // 导演口径："如果第一次聆听是在此阶段完成的，仍然有时间锁的限制"。
    this.listenEndAt[l.slot.id] = this.clock;
    state.busy = false;
    if (dofOff) dofOff('listen');
    this._stopListenAudio(l);
    this._emit('listen:end', { slot: l.slot.id });
    if (first && this._allListened()) this._emit('listen:all', {});
  }

  /** 停掉这一槽正在播的音频（窗口播放 / 旧版 <audio> 两条都管；幂等） */
  _stopListenAudio(l) {
    const h = l.handle;
    l.handle = null;
    if (h) {
      const au = this.ctx.audio;
      try { if (au && au.stopWindow) au.stopWindow(h); } catch (e) { /* 已停 */ }
    }
    try { if (l.audio) { l.audio.pause(); l.audio = null; } } catch (e) { /* ignore */ }
  }

  // ---------------------------------------------------------------- 声音锁（ducking）
  // 2026-11-21：从"聆听独占的一个布尔"改成**按来源记账**（引用计数）。
  // 为什么：现在吃面也要压环境（导演口径"吃面的音效走聆听同一条通道，吃的时候压低环境音"），
  // 两条路各有各的起止时刻，布尔一开一关会互相踩 —— 吃面松手时会把还在放的聆听对白一起放回来。
  //
  // 规则（导演 2026-11-21 定稿）：
  //   · 谁要压就 duckHold(key, sec, profile)：key 是来源（'listen' / 'eat'），sec 是"多少秒后自动松"（Infinity = 手动松）
  //   · 最后一个来源松手才真的放回环境；放回的时长用最后那个 profile 的 duckOutSec
  //   · 压到多少 / 请外壳压多少，由 profile 决定（聆听 0.30，吃面 0.45，见各数据表）

  /**
   * 压住环境。重复调用同一个 key 只是刷新它的到期时间（幂等）。
   * @param {string} key  来源：'listen' | 'eat' | …
   * @param {number} sec  多少秒后自动松开（本层的 clock 秒）；Infinity = 等 duckRelease
   * @param {object} profile { to, inSec, outSec, shell, shellFadeSec }
   */
  duckHold(key, sec = Infinity, profile = null) {
    if (this._duckEnabled === false) return;     // ?duck=0：A/B 用
    const at = Number.isFinite(sec) ? this.clock + Math.max(0, sec) : Infinity;
    this._duckHolds.set(key, { at, profile: profile || this._listenDuckProfile() });
    this._duckSync();
  }

  /** 松开某一个来源（幂等） */
  duckRelease(key) {
    if (!this._duckHolds.has(key)) return;
    this._duckHolds.delete(key);
    this._duckSync();
  }

  /** 到期的来源自动松手 + 兜底（聆听被异常清掉时不能一直压着）。每帧调一次。 */
  _duckExpire() {
    if (!this._duckHolds.size) return;
    let changed = false;
    for (const [key, h] of [...this._duckHolds]) {
      if (this.clock >= h.at) { this._duckHolds.delete(key); changed = true; }
      // 兜底：聆听状态被别的路径清掉了（重播/重置/异常），但它的账还挂着
      else if (key === 'listen' && !this.listen) { this._duckHolds.delete(key); changed = true; }
    }
    if (changed) this._duckSync();
  }

  /** 把"当前该压多少"落到总线上（只在开/关那一刻动手，不每帧写） */
  _duckSync() {
    const holds = [...this._duckHolds.values()];
    const want = holds.length > 0;
    if (want) {
      if (this._duckActive) return;                       // 已经压着：不重复打斜坡
      const P = holds[holds.length - 1].profile || {};
      this._duckActive = true;
      this._duckProfile = P;
      const au = this.ctx.audio;
      if (au && typeof au.duck === 'function') au.duck(P.to ?? 0.3, P.inSec ?? 0.25);
      this._shellDuck(P, true);
    } else {
      if (!this._duckActive) return;
      this._duckActive = false;
      const P = this._duckProfile || {};
      const au = this.ctx.audio;
      if (au && typeof au.duck === 'function') au.duck(1, P.outSec ?? 0.6);
      this._shellDuck(P, false);
      this._duckProfile = null;
    }
  }

  /** 聆听那条的 profile（现在从数据表读，和以前 _duckOn 用的同一套数）
   *  @param {object|null} w normalizeListenAudio 的返回值（槽级的 duckTo / shell 会盖掉全局值） */
  _listenDuckProfile(w) { return resolveListenDuck(this.S.listen.audio || {}, w); }

  /** 开始聆听：把环境压低（进 0.25 s）。聆听片段自己 exempt，不会被压。 */
  _duckOn(w) { this.duckHold('listen', Infinity, this._listenDuckProfile(w)); }

  /** 镜头拉回之后再放环境回来（出 0.6 s）—— 与画面同步，不是人声一停就弹回。
   *  注意：如果吃面也在压着，这里只是松开聆听这一份，环境不会弹回来（引用计数）。 */
  _duckOff() { this.duckRelease('listen'); }

  /** 串联时请**外壳**压它自己的 ambient / bgm 总线（真实环境声在外壳播，本幕压不到）。 */
  _shellDuck(A, on) {
    const S = A && A.shell;
    if (!S) return;
    try {
      if (typeof window === 'undefined') return;
      if (!window.parent || window.parent === window) return;   // 单幕：只压本幕自己的
      for (const [bus, gain] of Object.entries(S)) {
        window.parent.postMessage({
          v: 1, type: 'audio', act: 'act2',
          payload: { bus, action: 'fade', gain: on ? gain : 1, fade: A.shellFadeSec ?? 250 },
        }, '*');
      }
    } catch (e) { /* 跨域/被拒：不影响聆听本身 */ }
  }

  _listenShare() {
    const L = this.S.listen;
    const total = this.S.battery.gains.listen.total || 0;
    return L.slots.length ? total / L.slots.length : 0;
  }

  _allListened() {
    return this.S.listen.slots.every((s) => this.listenDone[s.id]);
  }

  _introActive() {
    const f = this.ctx.introActive;
    return !!(f && f());
  }

  _emit(name, payload) {
    const f = this.ctx.emit;
    if (f) { try { f(name, payload); } catch (e) { /* ignore */ } }
    else if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('act2-' + name, { detail: payload || {} }));
    }
  }

  // ---------------------------------------------------------------- 参数快照
  /** 把某个状态的参数摊平成可插值的扁平对象 */
  snapshotState(i) {
    const s = this.S.states[clamp(i, 0, this.S.states.length - 1)];
    const look = { ...s.look };
    // 圆心：把 `centerRef`（"看哪件东西"）解析成两个角度数字。
    // 解析成数字之后它就能和其它参数一起**渐变** —— 状态切换时圆心是滑过去的，
    // 不是瞬移的（瞬移会让玩家在过渡那一瞬间被新边界拽一把）。
    if (look.centerRef) {
      const c = this._centerFor(look.centerRef);
      if (c) {
        // ⚠ 这里要的是**弧度 → 度**；本文件的 DEG 是"度 → 弧度"（见 apply() 的换算），
        //   所以是除不是乘。乘反了圆心会跑到 0° 附近，边界直接把镜头拽回车头。
        look.centerYawDeg = c.yaw / DEG;
        look.centerPitchDeg = c.pitch / DEG;
        delete look.centerRef;
      }
    }
    return {
      id: s.id,
      look,
      dof: { ...s.dof },
      vig: {
        // 压多黑：电量 0% → 5% 线性（和脉冲时长同一套映射）
        strengthFrom: s.vig.strength.from,
        strengthTo: s.vig.strength.to,
        spanBattery: s.vig.spanBattery ?? 5,
        // inner 每段一套（S0 的隧道更窄）；没写就回落到全局 CONFIG.vig.inner
        inner: s.vig.inner ?? (this.ctx.config ? this.ctx.config.vig.inner : 0.85),
        pulseAmp: s.vig.pulse?.amp || 0,
      },
      audio: { clarity: s.audio.clarity },
    };
  }

  // ---------------------------------------------------------------- 调试
  info() {
    const S = this.S;
    const m = mapBattery(S.battery.map, this.battery);
    return {
      clock: +this.clock.toFixed(1),
      battery: +this.battery.toFixed(1),
      state: this.cur.id,
      preview: this.previewIndex == null ? null : this.S.states[this.previewIndex].id,
      bites: this.bitesDone,
      bright: +m.bright.toFixed(3),
      warmth: +m.warmth.toFixed(3),
      lift: +m.lift.toFixed(3),
      // 吃面明暗过渡：这是"此刻加了多少"（加到上面三个数上的增量）
      biteLight: {
        phase: this.biteEnv ? this.biteEnv.phase : 'idle',
        bright: +(this.biteEnv ? this.biteEnv.bright : 0).toFixed(3),
        warmth: +(this.biteEnv ? this.biteEnv.warmth : 0).toFixed(3),
        lift: +(this.biteEnv ? this.biteEnv.lift : 0).toFixed(3),
        t: this.biteLightT0 >= 0 ? +(this.clock - this.biteLightT0).toFixed(2) : null,
        on: !!this.biteLightOn,
      },
      // 真正进了 channels 的值（= 电量映射 + 增量），断言"画面到底多亮"读这两个
      channels: {
        bright: +(this.ctx.channels ? this.ctx.channels.bright : 0).toFixed(3),
        warmth: +(this.ctx.channels ? this.ctx.channels.warmth : 0).toFixed(3),
        lift: +(this.ctx.channels ? this.ctx.channels.lift : 0).toFixed(3),
      },
      steam: +this.steamNow.toFixed(2),
      // 景深：这三行是"这一段到底糊不糊"的唯一读数（面板和自动断言都读它）
      dof: {
        maxCoc: +(this.ctx.config.dof.maxCoc ?? 0).toFixed(2),
        base: +(this.ctx.config.dof.base ?? 0).toFixed(3),
        farDist: +(this.ctx.config.dof.farDist ?? 0).toFixed(2),
        focus: this._dofFocus(),
        pulse: this.pulseDof,
        pulseTiming: this._pulseTiming,
      },
      vig: {
        ...(this.vigState || {}),   // { from, to, u, base }：压多黑这条线的两端 + 此刻推到哪
        inner: +(this.cur.vig.inner ?? 0).toFixed(3),     // 隧道从哪里开始压
        pulseAmp: +(this.cur.vig.pulseAmp ?? 0).toFixed(3),
        pulse: this.pulseVig,   // { k, amp, offset, period, total }；total = 真正下发给 shader 的 uVig
      },
      listenDone: Object.keys(this.listenDone),
      listening: this.listen ? this.listen.slot.id : null,
      // 聆听的逐槽读数：{ rows:[{id,can,reason,reasonText,…}], done, seg, endAt }
      listen: this.listenInfo(),
      gates: this._gateSnapshot(),
      transitionReady: this._transitionReady(),
      // 转场交互是否已经解锁（transition:unlock 已经发过）。解锁 ≠ 转场。
      transitionUnlocked: this._transitionUnlocked,
    };
  }

  /** 当前焦点距离（米）：直接读景深模块的平滑后值，读不到就 null（不编数字） */
  _dofFocus() {
    const post = this.ctx.stage && this.ctx.stage.post;
    const d = post && post.dof;
    if (!d) return null;
    const f = Number.isFinite(d.focusCur) ? d.focusCur : d.focus;
    return Number.isFinite(f) ? +f.toFixed(3) : null;
  }

  _gateSnapshot() {
    const out = {};
    for (const g of this.S.gates) {
      if (g.bite != null && g.bite !== this.bitesDone + 1) continue;
      out[g.item] = g.when.every((c) => this._cond(c));
    }
    return out;
  }

  _transitionReady() {
    const g = this.S.gates.find((x) => x.id === 'transition');
    return g ? g.when.every((c) => this._cond(c)) : false;
  }
}

/**
 * 聆听槽的 `audio` 字段兼容两种写法：
 *   `'./audio/x.ogg'`                        → 整段播（旧写法，时长交给音频自己）
 *   `{ src, from, dur, gain }`               → 只播原文件的 [from, from+dur) 这一段
 *
 * 第二种是"只接原音频、不处理文件"的做法：窗口是**播放参数**，交给
 * WebAudio 的 `start(when, offset, duration)`（见 audio/web-audio.js）。
 * `dur` 省略 = 播到结尾；`from` 省略 = 从头播。
 */
export function normalizeListenAudio(a, fallbackSec) {
  if (!a) return { src: null, from: 0, dur: null, gain: 1, fadeIn: 0, fadeOut: 0.04 };
  if (typeof a === 'string') return { src: a, from: 0, dur: null, gain: 1, fadeIn: 0, fadeOut: 0.04 };
  const num = (v, d) => (Number.isFinite(+v) ? +v : d);
  return {
    src: a.src || null,
    from: Math.max(0, num(a.from, 0)),
    dur: a.dur == null ? null : Math.max(0.1, num(a.dur, fallbackSec || 3)),
    gain: Math.max(0, num(a.gain, 1)),
    // 进出淡入淡出（秒，播放侧增益）。默认进 0、出 40 ms —— 切口落在安静处时够用；
    // 切口落在响的地方（比如从连续环境声中间剪开）就按数据给大一点。
    fadeIn: Math.max(0, num(a.fadeIn, 0)),
    fadeOut: Math.max(0, num(a.fadeOut, 0.04)),
    // 播放侧滤波（可选）。例：{ type:'highpass', freq:60, q:0.7 } = 切掉 60 Hz 以下的低频轰鸣
    // （pair-1 / auntie-2 那两段的"嗡嗡"，实测 70% 能量在 50 Hz 以下、峰在 11 Hz）。
    filter: a.filter && a.filter.type ? a.filter : null,
    // 这一段自己压得更狠一点（可选）：空档多的段（pair-1 中间 2 s + 尾巴）会把环境床的"嗡"
    // 全露出来。不写 = 沿用 listen.audio 的全局值。
    duckTo: Number.isFinite(+a.duckTo) ? Math.max(0, Math.min(1, +a.duckTo)) : null,
    shell: a.shell && typeof a.shell === 'object' ? a.shell : null,
  };
}

/** 把"全局 listen.audio"和"槽级覆盖"合成一条压低 profile（纯函数，node 可测）
 *
 *  为什么要槽级覆盖：pair-1 中间 2 s + 尾巴都是空档，环境床的"嗡"全露出来，
 *  那一段需要压得比其它四段狠；其余四段沿用全局值。
 *  ⚠ 陷阱：normalizeListenAudio 没写 duckTo 时给的是 **null**，而 `+null === 0`
 *  —— 必须先判 null，否则"没写"会被当成 duckTo 0（一进聆听环境全没）。
 */
export function resolveListenDuck(A = {}, w = null) {
  const slotDuck = w && w.duckTo != null && Number.isFinite(+w.duckTo) ? +w.duckTo : null;
  return {
    to: slotDuck != null ? slotDuck : (A.duckTo ?? 0.3),
    inSec: A.duckInSec ?? 0.25,
    outSec: A.duckOutSec ?? 0.6,
    shell: (w && w.shell) || A.shell,
    shellFadeSec: A.shellFadeSec,
  };
}

/** 两组参数按 p 线性插值（只插值数字字段，其他原样抄 to） */
function lerpParams(a, b, p) {
  const mix = (x, y) => x + (y - x) * p;
  const out = { id: b.id };
  for (const grp of ['look', 'dof', 'vig', 'audio']) {
    out[grp] = {};
    for (const k of Object.keys(b[grp])) {
      const x = a[grp][k], y = b[grp][k];
      out[grp][k] = typeof x === 'number' && typeof y === 'number' ? mix(x, y) : y;
    }
  }
  return out;
}
