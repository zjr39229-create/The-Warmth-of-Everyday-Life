// 第二幕 · 事件契约（EVENT_CONTRACT）+ 极简总线
//
// 为什么把"契约"和"总线"放在一个文件里：
//   总线只管"送信"，契约管"信长什么样"。两者分开写必然会漂 —— 一边加了事件、另一边
//   忘了登记，症状是"某个声音/字幕/转场永远是哑的"，而且不会报错。放在一起，
//   加一个事件 = 加一条表项，同一处就完成了「声明 + 文档 + 音频接线」。
//
// 三层用户（他们都不该读 StoryLayer 的内部字段）：
//   ① 音频（src/audio/）：表里写了 cue 的事件，引擎自动挂上一次性音效。
//      加一条声音 = 契约里写 cue + audio.json 里加条目（文件没到就标 pending）。
//   ② 外壳 / 第三幕：直接 on('state:enter', …) 或听 window 的 'act2-…' 事件（见 docs/EVENTS.md）。
//   ③ 调试/验收：?events=log 把全部事件打到控制台；?events=strict 额外校验载荷字段。
//
// 约定：payload 一律是**扁平对象**（不传数组/字符串），键名小写驼峰，
// 时间统一叫 `at`（本层时钟，秒）。没有信息的载荷给 `{}` 而不是省略。
const handlers = new Map();

export function on(name, fn) {
  if (!handlers.has(name)) handlers.set(name, new Set());
  handlers.get(name).add(fn);
  return () => handlers.get(name).delete(fn);   // 返回取消订阅
}

/** 取消订阅（on 的返回值等价写法，给不方便接返回值的调用方） */
export function off(name, fn) {
  const set = handlers.get(name);
  if (set) set.delete(fn);
}

// ---------------------------------------------------------------- 契约表
/**
 * 一条事件 = 一个键。字段含义：
 *   keys   必填载荷字段（[] = 无载荷）。严格模式下缺字段会 warn，验收脚本也照它断言。
 *   scope  'out' = 对外契约（外壳 / 音频 / 第三幕可以订阅）；'in' = 场景内部节拍。
 *   cue    audio.json 里 cues 的 key（null = 不需要声音）。引擎按这张表自动接线。
 *   once   每幕只应发一次（严格模式下发第二次会 warn）。
 *   doc    一句话说明，给不读代码的人看（docs/EVENTS.md 就是这张表渲染出来的）。
 */
export const EVENT_CONTRACT = {
  // ——— 生命周期 ———
  'ready': {
    keys: [], scope: 'out', cue: null, once: true,
    doc: '场景与资产全部就位、主循环即将开始。外壳收到它才该撤掉 load 层。',
  },
  'phase:enter': {
    keys: ['phase', 'prev'], scope: 'out', cue: null,
    doc: '演出阶段切换（eat → steam → ending）。和 state:enter（心力四态）是两条不同的轴。',
  },
  'state:enter': {
    keys: ['state', 'index', 'prev', 'prevIndex', 'reason', 'bites', 'at'], scope: 'out', cue: 'state:enter',
    doc: '进入第 N 个情节状态（s0..s3）。reason = start | advance | jump。四态各自的视角/景深/暗角从这里起。',
  },
  'battery:change': {
    keys: ['battery', 'prev', 'delta', 'reason', 'at'], scope: 'out', cue: null,
    doc: '电量（心力）跨过 1% 整数线时发一次。reason = bite | saucer | tissue | listen | charge'
      + '（多来源同帧时看 causes）。故意不挂音效：它每几秒一条，要声音请自己订阅后节流。',
  },
  'transition:unlock': {
    keys: ['at', 'battery', 'steam', 'gate', 'interactId', 'impl', 'label'], scope: 'out', cue: 'transition:unlock', once: true,
    doc: '转场交互【解锁】：电量到 60% 那一刻（2026-11-22 起只看电量，蒸汽不再参与判定）。'
      + ' 解锁 ≠ 转场：玩家点了才走，转场本身不归本幕。'
      + ' impl / label / interactId 直接来自 STORY.actTransition，转场负责人只换数据。',
  },

  // ——— 交互 ———
  'focus:enter': {
    keys: ['id', 'label'], scope: 'out', cue: 'focus:enter',
    doc: '准星落在一件可交互物上（白 outline 同时亮）。silent 的物件不发。',
  },
  'focus:exit': {
    keys: ['id', 'label'], scope: 'out', cue: 'focus:exit',
    doc: '准星离开上一件可交互物。',
  },
  'interact:lock': {
    keys: ['id', 'leftMs', 'lockMs', 'perItemMs'], scope: 'out', cue: null,
    doc: '时间锁挡掉了一次点击（手太快）。外壳想让准星抖一下/轻响一声就挂这里。',
  },
  'interact:ready': {
    keys: ['id'], scope: 'out', cue: null,
    doc: '时间锁到期，可以再点了。',
  },

  // ——— 情节 ———
  'bite': {
    keys: ['index', 'total'], scope: 'out', cue: 'bite',
    doc: '吃完第 index 口（1 起）。',
  },
  'clarity': {
    keys: ['value'], scope: 'out', cue: 'clarity',
    doc: '世界清晰度（音频/画面的"打开度"）换了一档，value 0..1。',
  },
  'steam:full': {
    keys: ['value'], scope: 'out', cue: 'steam:full', once: true,
    doc: '蒸汽升到满（画面"准备好了"），转场的第二个条件。',
  },
  'listen:start': {
    keys: ['slot', 'npc', 'dur'], scope: 'out', cue: null,
    doc: '开始聆听某一槽（npc 是数组，成组的槽会有两个人）。dur = 这一段**预计**多长（秒），'
      + '＝音频窗口长度；剧情/音频之外的系统（比如"谁听完了该出场"）用它排时刻，不要自己再猜。',
  },
  'listen:end': {
    keys: ['slot'], scope: 'out', cue: null,
    doc: '这一槽听完（第二轮冷却从这里起算）。',
  },
  'listen:all': {
    keys: [], scope: 'out', cue: null, once: true,
    doc: '全部聆听槽都听完了。',
  },
  'ending:begin': {
    keys: [], scope: 'out', cue: 'ending:begin', once: true,
    doc: '凝视转场开始（推镜 + 泛白）。阶段同时切到 ending。',
  },
  'ending:done': {
    keys: [], scope: 'out', cue: 'ending:done', once: true,
    doc: '结尾推镜结束，可以请求第三幕了（外壳的 act2-transition-request 由 main 发）。',
  },

  // ——— 场景内部节拍（scope:'in'：不是对外承诺，但音频也可能想用） ———
  'eat:arrive': {
    keys: [], scope: 'in', cue: null,
    doc: '镜头**低头到位**（lean 走到 1，CONFIG.eat.in 那一刻）：嗦面音效从这里起，'
      + '碗里的料也从这里开始消失。导演口径"运镜得运到位、到达碗边了才播吃面的音效"，'
      + '所以它比【吃面】点击晚 0.6 s，两者不要混用。',
  },
  'eat:swap': { keys: [], scope: 'in', cue: null, doc: '吃面时间轴的中点：碗里面的状态换一拍（道具不在乎咬数，走这条）。' },
  'eat:done': { keys: [], scope: 'in', cue: null, doc: '这一口已经吃进嘴里（咬数 +1 的时刻，仍在镜头前倾里）。' },
  'eat:free': { keys: [], scope: 'in', cue: null, doc: '这一口的镜头回正、可以咬下一口；情节状态机在这里推进。' },
  'clip:end': { keys: ['id'], scope: 'in', cue: null, doc: '某个多帧 clip 播完（props.json 的 clips，loop:false）。' },
  'dof:focus': { keys: ['id', 'at'], scope: 'in', cue: null, doc: '景深焦点锁到某个世界点（可以只发事件、不调函数）。' },
  'dof:release': { keys: ['id'], scope: 'in', cue: null, doc: '解掉某一把焦点锁。' },
};

for (const [name, d] of Object.entries(EVENT_CONTRACT)) {
  d.id = name;
  Object.freeze(d);
}
Object.freeze(EVENT_CONTRACT);

/**
 * 常用事件名的常量（写代码时防拼错）。**它不是白名单** —— 契约才是。
 * 只收"代码里真的要引用它"的那些；别的（eat:* / clip:end / dof:*）直接写字面量，
 * 漂移由 test/event-contract.test.mjs 守着（字面量必须出现在契约里）。
 */
export const EVENTS = {
  FOCUS_ENTER: 'focus:enter',
  FOCUS_EXIT: 'focus:exit',
  BITE: 'bite',
  CLARITY: 'clarity',
  STATE_ENTER: 'state:enter',
  BATTERY_CHANGE: 'battery:change',
  TRANSITION_UNLOCK: 'transition:unlock',
  ENDING_BEGIN: 'ending:begin',
  ENDING_DONE: 'ending:done',
  READY: 'ready',
  // 交互时间锁（见 scene/interact.js）：{ id, leftMs, lockMs, perItemMs }
  // 用途：外壳想给"手太快了"一点反馈（抖一下准星白环 / 播一声轻响）时挂在这里；
  // 不挂也没有任何副作用 —— 锁本身是"看不见的门"，只影响能不能聚焦/触发。
  INTERACT_LOCK: 'interact:lock',
  INTERACT_READY: 'interact:ready',
};

/** 契约表条目（未知事件返回 null） */
export function contractOf(name) {
  return EVENT_CONTRACT[name] || null;
}

/** 缺了哪些必填字段（未知事件返回 null；没缺返回 []） */
export function missingKeys(name, payload) {
  const d = EVENT_CONTRACT[name];
  if (!d) return null;
  if (!d.keys.length) return [];
  const p = payload || {};
  return d.keys.filter((k) => !(k in p));
}

/** 给面板/文档/验收用的扁平表：加一个事件自动出现在这里 */
export function contractTable() {
  return Object.entries(EVENT_CONTRACT).map(([name, d]) => ({
    event: name, keys: d.keys.slice(), scope: d.scope, cue: d.cue,
    once: !!d.once, doc: d.doc,
  }));
}

/** 契约里挂了 cue 的事件（audio/index.js 直接消费这张表） */
export function cueTable() {
  return Object.entries(EVENT_CONTRACT)
    .filter(([, d]) => d.cue)
    .map(([name, d]) => ({ event: name, cue: d.cue }));
}

// ---------------------------------------------------------------- 调试开关
// 由 main.js 按 ?events=log|strict 打开。计数**一直**在记（一次 Map 自增，开销可忽略）：
// 于是 `__act2.events.counts()` 在任何时候都能回答"这条事件到底发过没有"，
// 不用为了查一件事先打开满屏日志。
let _logging = false;
let _strict = false;
const _count = new Map();

export function setEventLogging(v) { _logging = !!v; return _logging; }
export function setEventStrict(v) { _strict = !!v; return _strict; }
export function eventLogState() { return { logging: _logging, strict: _strict, counts: Object.fromEntries(_count) }; }
/** 清掉计数（验收脚本每段之前调，once 的判定就不受上一段影响） */
export function resetEventStats() { _count.clear(); }
/** 某条事件至今发过几次（不订阅也能数） */
export function eventCount(name) { return _count.get(name) || 0; }

export function emit(name, payload) {
  const n = (_count.get(name) || 0) + 1;
  _count.set(name, n);
  if (_logging || _strict) _debug(name, payload, n);
  const set = handlers.get(name);
  if (!set) return;
  for (const fn of [...set]) {
    try { fn(payload); } catch (e) { console.error('[bus]', name, e); }
  }
}

function _debug(name, payload, n) {
  const d = EVENT_CONTRACT[name];
  if (_logging) {
    console.log(`[event] ${name}`, payload === undefined ? '' : payload);
  }
  if (!_strict) return;
  if (!d) { console.warn(`[event:strict] 未登记的事件名「${name}」—— 请先写进 core/bus.js 的 EVENT_CONTRACT`); return; }
  const miss = missingKeys(name, payload);
  if (miss && miss.length) {
    console.warn(`[event:strict] ${name} 缺字段：${miss.join(', ')}（载荷 ${JSON.stringify(payload)}）`);
  }
  if (d.once && n > 1) console.warn(`[event:strict] ${name} 声明了 once，却已发 ${n} 次`);
}
