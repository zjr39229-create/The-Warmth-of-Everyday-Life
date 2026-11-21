# 第二幕 · 事件契约（EVENTS）

> 2026-11-21 · 唯一真源：`src/core/bus.js` 的 `EVENT_CONTRACT`
> 第 2 节那张表**不是手写的**：`node test/accept-act2.mjs --events-md --write-doc` 直接写回来。
> 改事件 = 改契约，然后跑一次这条命令 —— 代码、文档、音频接线、验收断言四处一起变。

---

## 1. 三条缝，各管一段

| 谁要用 | 从哪儿拿 | 能不能指望它不变 |
|---|---|---|
| 本幕自己的模块（`src/` 里） | `import { on, EVENTS } from './core/bus.js'` | 契约里的都稳定；`scope:'in'` 随时可动 |
| 外壳 / 第三幕（同一个 window） | `iframe.contentWindow.addEventListener('act2-event', e => e.detail)` | 只转发 `scope:'out'`；`?forward=0` 可关 |
| 外壳（跨 window） | `window.parent.postMessage({v:1,type:'event',act:'act2',name,payload})` | 同上（和 `act2-transition-request` 一个套路） |
| 控制台 / 验收 | `__act2.events.table() / .counts() / .log()` · `?events=log` · `?events=strict` | 调试面，不承诺 |

现有的 `act2-focus` / `act2-phase` / `act2-transition-request` 三个 window 事件**保留不动**（外壳已经在用）。
新东西一律走 `act2-event`，`detail = { type, payload }`。

订阅（外壳侧，零依赖）：

```js
const frame = document.getElementById('act2');
frame.addEventListener('load', () => {
  const win = frame.contentWindow;
  win.addEventListener('act2-event', (e) => {
    const { type, payload } = e.detail;
    if (type === 'state:enter')     subtitle('进入 ' + payload.state);
    if (type === 'battery:change')  batteryBar(payload.battery);
    if (type === 'transition:unlock') enableGazeHint(payload.label);
  });
});
```

---

## 2. 完整表

<!-- 表开始（由 test/accept-act2.mjs --events-md --write-doc 生成，别手改） -->
### 对外契约（外壳 / 音频 / 第三幕可以订阅）
| 事件 | 载荷字段 | 范围 | 音效 | 说明 |
|---|---|---|---|---|
| `ready` | — | 对外 | — ·一次 | 场景与资产全部就位、主循环即将开始。外壳收到它才该撤掉 load 层。 |
| `phase:enter` | `phase`, `prev` | 对外 | — | 演出阶段切换（eat → steam → ending）。和 state:enter（心力四态）是两条不同的轴。 |
| `state:enter` | `state`, `index`, `prev`, `prevIndex`, `reason`, `bites`, `at` | 对外 | `state:enter` | 进入第 N 个情节状态（s0..s3）。reason = start \| advance \| jump。四态各自的视角/景深/暗角从这里起。 |
| `battery:change` | `battery`, `prev`, `delta`, `reason`, `at` | 对外 | — | 电量（心力）跨过 1% 整数线时发一次。reason = bite \| saucer \| tissue \| listen \| charge（多来源同帧时看 causes）。故意不挂音效：它每几秒一条，要声音请自己订阅后节流。 |
| `transition:unlock` | `at`, `battery`, `steam`, `gate`, `interactId`, `impl`, `label` | 对外 | `transition:unlock` ·一次 | 转场交互【解锁】：电量到 60% 那一刻（2026-11-22 起只看电量，蒸汽不再参与判定）。 解锁 ≠ 转场：玩家点了才走，转场本身不归本幕。 impl / label / interactId 直接来自 STORY.actTransition，转场负责人只换数据。 |
| `focus:enter` | `id`, `label` | 对外 | `focus:enter` | 准星落在一件可交互物上（白 outline 同时亮）。silent 的物件不发。 |
| `focus:exit` | `id`, `label` | 对外 | `focus:exit` | 准星离开上一件可交互物。 |
| `interact:lock` | `id`, `leftMs`, `lockMs`, `perItemMs` | 对外 | — | 时间锁挡掉了一次点击（手太快）。外壳想让准星抖一下/轻响一声就挂这里。 |
| `interact:ready` | `id` | 对外 | — | 时间锁到期，可以再点了。 |
| `bite` | `index`, `total` | 对外 | `bite` | 吃完第 index 口（1 起）。 |
| `clarity` | `value` | 对外 | `clarity` | 世界清晰度（音频/画面的"打开度"）换了一档，value 0..1。 |
| `steam:full` | `value` | 对外 | `steam:full` ·一次 | 蒸汽升到满（画面"准备好了"），转场的第二个条件。 |
| `listen:start` | `slot`, `npc`, `dur` | 对外 | — | 开始聆听某一槽（npc 是数组，成组的槽会有两个人）。dur = 这一段**预计**多长（秒），＝音频窗口长度；剧情/音频之外的系统（比如"谁听完了该出场"）用它排时刻，不要自己再猜。 |
| `listen:end` | `slot` | 对外 | — | 这一槽听完（第二轮冷却从这里起算）。 |
| `listen:all` | — | 对外 | — ·一次 | 全部聆听槽都听完了。 |
| `ending:begin` | — | 对外 | `ending:begin` ·一次 | 凝视转场开始（推镜 + 泛白）。阶段同时切到 ending。 |
| `ending:done` | — | 对外 | `ending:done` ·一次 | 结尾推镜结束，可以请求第三幕了（外壳的 act2-transition-request 由 main 发）。 |

### 场景内部节拍（scope: in —— 不是对外承诺，但音频也可以挂）
| 事件 | 载荷字段 | 范围 | 音效 | 说明 |
|---|---|---|---|---|
| `eat:arrive` | — | 内部 | — | 镜头**低头到位**（lean 走到 1，CONFIG.eat.in 那一刻）：嗦面音效从这里起，碗里的料也从这里开始消失。导演口径"运镜得运到位、到达碗边了才播吃面的音效"，所以它比【吃面】点击晚 0.6 s，两者不要混用。 |
| `eat:swap` | — | 内部 | — | 吃面时间轴的中点：碗里面的状态换一拍（道具不在乎咬数，走这条）。 |
| `eat:done` | — | 内部 | — | 这一口已经吃进嘴里（咬数 +1 的时刻，仍在镜头前倾里）。 |
| `eat:free` | — | 内部 | — | 这一口的镜头回正、可以咬下一口；情节状态机在这里推进。 |
| `clip:end` | `id` | 内部 | — | 某个多帧 clip 播完（props.json 的 clips，loop:false）。 |
| `dof:focus` | `id`, `at` | 内部 | — | 景深焦点锁到某个世界点（可以只发事件、不调函数）。 |
| `dof:release` | `id` | 内部 | — | 解掉某一把焦点锁。 |
<!-- 表结束 -->

---

## 3. 音频怎么插进来（三步，不用改代码）

1. **契约里挂 cue**：`core/bus.js` 的 `EVENT_CONTRACT` 里，那一条写 `cue: 'xxx'`。
   现有的 `focus:enter` / `bite` / `clarity` / `ending:begin` / `ending:done` / `state:enter` /
   `transition:unlock` / `steam:full` 都是这么接的（`src/audio/index.js` 只有 5 行，就是读这张表）。
2. **清单里加一条**：`audio.json` 的 `cues` 里加 `"xxx": [{ "src": "./audio/xxx.ogg", "gain": 0.5 }]`。
3. **文件还没做好就先标 `"pending": true`**：引擎不会去请求它（控制台不多刷一条 404），
   音频放进 `./audio/` 之后把 `pending` 删掉就通了。验收脚本会检查"标了 pending 但文件已经存在"，
   提醒你删。

想**一条 cue 播多个样本**（随机的三声咬面）：数组里放多条，引擎每次随机取一条。

不适合挂 cue 的事件：`battery:change`（每几秒一条，会刷屏）。需要声音就自己订阅 + 节流：

```js
import { on, EVENTS } from './core/bus.js';
let last = 0;
on(EVENTS.BATTERY_CHANGE, ({ battery }) => {
  if (battery - last < 10 || performance.now() - lastAt < 4000) return;   // 每 10% / 至少隔 4 s
  audio.play('battery-tick'); last = battery; lastAt = performance.now();
});
```

**聆听**（NPC 说话）不走 cue：每一个槽自带 `audio` 字段（`STORY.listen.slots[].audio`），
播放、等待 `ended`、没文件时按 `fallbackSec` 静默占位，都在 `StoryLayer._startListen` 里。
换一段录音 = 换 `story-data.js` 里那个路径。

---

## 4. 调试与自查

| 想干什么 | 怎么做 |
|---|---|
| 看"这一刻到底发了什么" | `?events=log`（每条一行）；`?events=off` 关掉 |
| 抓出"发了但载荷不对" | `?events=strict`：未登记的事件名、缺字段、`once` 发了两次都会 warn |
| 查"某条到底发过没有" | `__act2.events.counts()`（计数一直开着，不需要先开日志） |
| 看全部事件和载荷要求 | `__act2.events.table()`（和本文第 2 节同源） |
| 跑一遍全流程看事件顺序 | `node test/accept-act2.mjs`（第 5 段会断言电量事件的单调性/来源） |

新增一条事件的流程（四步都很快）：

1. `core/bus.js` 的 `EVENT_CONTRACT` 里加一条（`keys` / `scope` / `cue` / `doc`）；
2. 该发的地方 `emit(...)`（本幕内部）或 `this._emit(...)`（`StoryLayer` 里）；
3. 需要音效就在 `audio.json` 里加 cue；
4. `node test/accept-act2.mjs` —— 第 1 段会检查"源码里发的事件名都在契约里"，
   漂了会直接告诉你文件与行号。

---

## 5. 两条规矩

1. **载荷只用扁平对象**。键名小写驼峰，时间统一叫 `at`（秒，本层时钟）。
   不要传 Vector3 / 函数 / DOM 节点 —— 它要能 `postMessage` 过去。
2. **不要为了一个订阅方把内部状态塞进载荷**。需要更多信息就加事件，别把 `StoryLayer` 整个传出去。
