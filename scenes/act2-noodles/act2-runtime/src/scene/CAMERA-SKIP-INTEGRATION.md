# 第二幕 · 相机手感与「点击跳过」集成说明

> 本文件是两个新模块的**唯一使用说明书**：
> `src/scene/camera-physics.js`（手持物理相机）与 `src/scene/skip.js`（跳过等待注册表）。
>
> 状态：**模块已写 + 自检通过；main.js 尚未接线**（按约定由 Lead 做集成）。
> 自检命令：`node test/camera-skip.test.mjs`（纯 Node，不开浏览器；当前 93 pass / 0 fail）。
>
> 行号说明：所有行号按**当前工作区**的 `src/main.js`（2054 行；`94c195d` 之后已有同事陆续改过）。
> 行号一定会漂移，**请以「锚点文本 + 函数名」为准**，行号只用来快速定位。

---

## 0. 一句话方案

| 需求 | 做法 |
| --- | --- |
| 相机"有质量" | 把 main.js 已经算好的 `view.eye` 当**理想眼位**喂给 `HandheldCamera`，它输出带身体弹簧 / 两段臂滞后 / 转身滚转 / 手持噪声 / 数字防抖的**实际眼位与朝向偏移**；物理层不重算姿态、不改 lean/FOV |
| 点击跳过 | 每种等待在开始时 `skip.register(name, { fastForward })`，结束时 `handle.close()`；capture 阶段的 click 只在"真的有得跳"时吞掉事件并调对应回调；右下角提示由 `SkipHint` 自动显隐 |
| 不改 main.js 的既有逻辑 | 相机只做"替换最后一步写回"，跳过只做"旁路监听 + 注册"，不碰 director / story / camera / entry 内部 |

---

## 1. `src/scene/camera-physics.js`

### 1.1 接口

```js
import { HandheldCamera, PARAMS, IMPULSES, smoothNoise } from './scene/camera-physics.js';

const cam = new HandheldCamera();                 // 可选覆盖：new HandheldCamera({ body: { omega: 4.2 } })

const out = cam.update(dt, {
  eyeTarget: view.eye,     // 必须：本帧"理想眼位"（THREE.Vector3 或 {x,y,z} 都行）
  yaw: view.yaw,           // 可选：用于推导 yawRate（转身滚转）
  pitch: view.pitch,       // 可选：目前只做一致性/调试读数
  yawRate: 0,              // 可选：显式偏航角速度（rad/s，优先于 yaw 差分）
  lean: l,                 // 0..1：前倾量（吃面/看碗；直接传 channels.lean）
  leanRate: 0,             // 可选：前倾速率（1/s）；不给就用 lean 差分
  breathing: 1,            // 0..1：呼吸强度（1 = 正常，0 = 屏息/相机页）
  impulse: camImpulses,    // 可选：本帧冲量事件数组，**读完会被清空**（调用方复用同一个数组）
  boot: true,              // 可选：false = 尚未入位（原样透传、不做物理）
  enabled: true,           // 可选：false = 整体旁路（相机页/出图/ending）
  frozen: false,           // 可选：true = 冻结手持噪声与冲量（画面定住但不跳）
});
```

`out` 是**复用对象**（热路径零分配），字段：

| 字段 | 单位 | 含义 / 怎么用 |
| --- | --- | --- |
| `out.eye` | 世界坐标 | 最终眼位。`view.eye.copy(out.eye)` 即可（THREE.Vector3.copy 接受 {x,y,z}） |
| `out.roll` | rad | 滚转偏移（≈±1°）。**注意：第二幕渲染层目前没有消费 roll 的通道**，见 §4.4 |
| `out.pitchOffset` | rad | 俯仰附加量（+ = 抬头），`view.pitch += out.pitchOffset` |
| `out.yawOffset` | rad | 偏航附加量（+ 与 view.yaw 同号），`view.yaw += out.yawOffset` |
| `out.bobOffset` | m | 呼吸/前倾的低频体动（诊断；已含在 eye 里） |
| `out.shakeOffset` | m | 手持噪声（诊断；已含在 eye 里） |
| `out.bodyOffset` | m | 竖直身体弹簧当前偏移（诊断；一口气下沉约 −11 mm） |
| `out.armLag` | m | 两段臂滞后量（诊断；急停时峰值 ≈4–8 mm） |
| `out.valid` | bool | 本帧是否走了物理（false = 旁路透传） |

另有：`cam.reset()`（重进第二幕/入场前调，下一帧直接贴位、不从旧机位弹）、`cam.follow(eyeTarget)`（硬贴位）、
`cam.snapshot()`（QA 只读读数）、`cam.applyTo(view)`（便利方法：写 eye / 叠加 pitch+yaw / 写 `view.roll`；不处理 roll 的视觉消费）。

### 1.2 参数（`PARAMS`，全部可外部覆盖）

`PARAMS` 是普通对象（**非 frozen**，可直接改字段做现场调参）；`new HandheldCamera(overrides)` 做一次性深覆盖，不污染全局。
所有常量都带中文注释说明来由，这里只列**默认值与第一幕对应关系**：

| 参数 | 默认 | 第一幕对应 | 为什么这么定（第二幕语境） |
| --- | --- | --- | --- |
| `body.omega / zeta` | 5.0 / 1.35 | `PHYS.bodyK=25, bodyC=13.5` | 完全照抄。重摆、过阻尼、≈1.3 s 收敛；一口面 4.9 s，必须在下一口开始前安静下来 |
| `arm1.omega / zeta` | 8.0 / 1.10 | `PHYS.arm1K=90, arm1C=22`（ωn≈9.5） | 坐着时肩膀几乎不动，段 1 更松 |
| `arm2.omega / zeta` | 5.2 / 1.15 | `PHYS.arm2K=36, arm2C=14`（ωn=6.0） | 手臂滞后更明显 → "手拿着相机"的重量 |
| `arm.inertia / accelRate / maxLag / shoulderCarry / maxStep` | 0.18 / 18 / 0.10 / 0.40 / 1/240 | 同名 | 照抄。`maxLag` 是"手断了"的硬上限 |
| `rot.omega / zeta / max` | 5.3 / 1.70 / 0.035 rad（2°） | `PHYS.rotK=28, rotC=18, rotMax=0.05` | 冲量转角的二阶弹簧；过阻尼 → 给一下、回正、不晃 |
| `roll.gain / max` | 0.0038 / 0.018 rad（1.0°） | `TURN.rollGain / rollMax`（R3 实测） | 转身滚转；第二幕只有聆听拉近/拉回会触发，幅度保守 |
| `roll.turnSmooth / smooth / rateMax` | 5.0 / 7.0 / 17°/s | 同名 | `rateMax` 是"生硬"事故的回归锁：正常游玩单帧 ≤0.28° |
| `roll.leanRateRoll` | 0.004 | 无（新增） | 前倾速率 → 一点侧倾：身体往前压时肩膀带歪 |
| `lean.pitch / roll` | 0.010 / 0.004 rad | 无（新增） | `lean=1` 时略低头 0.57°、略侧倾 0.23°（眼位本身已由 postureEye 移动，这里只补"头"的姿态） |
| `breath.hz / y / x / pitch / inhale / exhale` | 1/5.5 Hz / 4 mm / 2.6 mm / 0.09° / 1.35 / 0.85 | 第一幕 `updateCamera` 呼吸段 | 吸气快呼气慢的不对称曲线；坐着胸腔起伏比走路时小 |
| `noise.x / y / pitch / yaw / roll` | 1.9 / 1.6 mm / 0.043° / 0.032° / 0.023° | `smoothNoise` 那一组（0.0034/0.0028） | 比第一幕小约 45%：坐着没有走路传导的抖动 |
| `noise.leanGain / breathGain` | 0.60 / 0.25 | 无（新增） | 前倾/呼吸越重，手持越不稳（"重"的来源之一） |
| `stab.hz / rotResidual / posResidual` | 4.5 / 0.08 / 0.80 | `PHYS.stabHz / stabRotResidual / stabPosResidual` | 照抄。位置别过度平滑（坐着时平移本来就小且慢，平滑过头会变"画面漂"） |
| `dt.max / sub` | 0.05 / 1/120 | 同名 | 掉帧夹紧 + 身体弹簧 120 Hz 子步；30/60 Hz 下都已测 |

**调参 A/B 入口**（建议 Lead 留一个 URL 开关，方便导演现场对比）：
`?camphys=0` 直接跳过（旁路恒等，等价于现状）；`?camphysStiff=1` 把 `body.omega`/`arm*.omega` 乘 1.3 做"更硬"对照。
两行即可：

```js
const CAMPHYS = QS.get('camphys') !== '0';
const camPhys = new HandheldCamera(QS.get('camphysStiff') === '1'
  ? { body: { omega: 6.5 }, arm1: { omega: 10.4 }, arm2: { omega: 6.8 } } : undefined);
```

### 1.3 冲量表（`IMPULSES`，单位是**速度冲量**，不是位移）

| kind | body (m/s) | pitch (rad/s) | roll (rad/s) | lateral (m/s) | 挂点 |
| --- | --- | --- | --- | --- | --- |
| `eat` | −0.16 | −0.30 | 0.05 | 0.02 | `eat:arrive`（低头压到碗边） |
| `eatDone` | +0.10 | +0.16 | −0.03 | 0 | `eat:free`（回弹） |
| `shot` | −0.07 | +0.22 | 0.04 | 0 | `act2-shot`（快门） |
| `whiteout` | +0.09 | −0.12 | 0.06 | 0 | `act2-whiteout` |
| `title` | −0.12 | +0.26 | 0 | 0 | `act2-camera-exit` / 标题出现 |
| `sit` | −0.20 | −0.10 | 0.03 | 0 | `act2-entry-done`（入场结束/坐下） |
| `generic` | −0.10 | +0.12 | 0.03 | 0.01 | 未知 kind 兜底（不允许抛） |

实测峰值：`eat` 竖直下沉约 **−11 mm**、俯仰约 **1.7°**（被 `rot.max` 2° 夹住），1.5 s 内回正到 <1.5 mm。
数值要更"重"就整体乘 1.2–1.4；要更轻就乘 0.7。**不要只改 body 不改 pitch**：身体和头要一起动，否则读起来像"画面在抖"而不是"人在低头"。

---

## 2. `src/scene/skip.js`

### 2.1 API

```js
import { SkipRegistry, SkipHint, installSkipInput, drainTimeline, skip } from './scene/skip.js';

const h = skip.register('名字', {
  skipMs: 4900,                     // 名义剩余时长（只用于提示/读数）
  remaining: () => 4900 - (performance.now() - t0),  // 可选：实时剩余（优先于 skipMs）
  priority: 10,                     // 可选：越大越优先（默认 0）
  canSkip: () => state.busy,        // 可选：此刻能不能跳（默认恒 true）
  fastForward: (ctx) => { ... },    // 时间轴类：把剩余时间轴按 p=1 跑完、事件按序补发
  unlock: (ctx) => { ... },         // 闸门类：语义解锁（写 battery / 推状态）
  once: true,                       // 触发后自动注销（默认 true）
  parent: 'eat:outer',              // 嵌套：父等待名（子等待优先被跳）
  nonSkippable: false,              // true = 永不参与点击挑选（但仍出现在 status() 里）
  tags: ['timeline'],               // 给外壳/验收筛选用
  note: '吃一口',                    // 提示/面板文案
});
h.close();                          // 等待自然结束 → 注销（**必须调**，否则提示常亮）
h.child('eat:sub', {...});          // 等价于 register 时传 parent
h.update({ skipMs, canSkip });      // 中途改参数

skip.trigger();                              // 挑最该跳的 → { ok, name, kind, result, reason }
skip.trigger({ name: 'camera:exit' });       // 点名跳
skip.trigger({ name: 'story:gate', force: true });  // 外壳/验收显式解锁闸门（点击路径永不 force）
skip.status();    // { count, skippable[], nonSkippable[], blocked[], next, lastError, history[] }
skip.hasSkippable();
skip.clear();     // 转场/重进第二幕
skip.clearTag('shutter');
```

**`fastForward(ctx)` 契约（最重要）**

- 同步执行、不返回 Promise；
- 在回调**内部**把对应时间轴推到终点，并**按原顺序补发沿途所有事件**；
- 返回 `false` = 明确否决（这次不跳，条目保留、可再点）；返回其它值 = 成功；
- 抛错：`ok=false / reason='callback-threw'`，条目保留，原因记在 `status().lastError`。

**挑选顺序（写死）**：`priority` 高者 → 嵌套更深者 → 注册更早者。
`nonSkippable` / `canSkip()===false` / 无回调的条目不参与挑选，但会出现在 `status().blocked`，方便 UI 解释"为什么点不动"。

### 2.2 提示 DOM（可选，内联样式，不依赖 CSS 文件）

```js
const skipHint = new SkipHint({ registry: skip, label: '点击跳过', showCount: true });
// 右下角 12 px、半透明、pointer-events:none；有可跳条目时 opacity 1，否则 0（220 ms 过渡）
skipHint.setLabel('轻点继续');
skipHint.dispose();
```

想改用 CSS 文件（不在本交付里新建）：`new SkipHint({ className: 'skip-hint' })`，自己写样式即可，代码零改动。

### 2.3 输入绑定

```js
const offSkip = installSkipInput({ registry: skip });   // capture 阶段监听 click
offSkip();
```

- 只在 `skip.hasSkippable()` 为真时 `preventDefault + stopPropagation`，其余时候**完全透明**（不影响指针锁定、交互、快门）；
- 默认不绑键盘：`Escape` 会被浏览器抢去解指针锁；需要时 `installSkipInput({ keys: ['Escape'] })`。
- 也可以完全不装：外壳自己发 `window.dispatchEvent(new CustomEvent('act2-skip'))`，监听里 `skip.trigger()` 即可（见 §3-G）。

---

## 3. 集成步骤（main.js，全部片段都不改既有逻辑）

> 最小可用 = **A + B + C + D**（约 20 行）。E–H 按需。行号是当前工作区的，锚点文本更可靠。

### A. import（文件头 import 区，`src/main.js:45` 之后）

```js
import { HandheldCamera } from './scene/camera-physics.js';
import { skip, SkipHint, installSkipInput, drainTimeline } from './scene/skip.js';
```

### B. 初始化（`const look = new LookController(...)` 之后，`src/main.js:783` 附近）

```js
const CAMPHYS = QS.get('camphys') !== '0';          // ?camphys=0 一键回退现状（A/B 用）
const camPhys = new HandheldCamera();
const camImpulses = [];                               // 事件冲量队列（camera-physics 读完自动清空）
const kickCam = (kind) => { if (CAMPHYS) camImpulses.push({ kind }); };
const skipHint = new SkipHint({ registry: skip, label: '点击跳过' });
const offSkip = installSkipInput({ registry: skip });   // 卸载：offSkip()
```

### C. 相机物理接入 loop（**唯一插入点**：`story.postLook()` 之后、`if (EYE_OVERRIDE && ...)` 之前）

位置：`src/main.js:1921`（`if (story) story.postLook(); else if (listenHost) listenHost.postLook();`）的下一行。
为什么要在这个位置：`view.eye` 到这里才**全部**算完（姿态 lerp + 聆听 dolly），后面没有别的代码再写 eye；
`look.update` 已经处理过平滑，物理层只叠加"手"的滞后与冲量，不重复平滑。

```js
// 手持物理相机：把"算好的理想眼位"变成"人拿着相机跟过去的眼位"。
// 放在 postLook 之后：聆听拉近 0.35 m 的起点也在里面，物理层才会给出"被拽过去"的惯性。
if (CAMPHYS && !state.ending) {
  const phys = camPhys.update(dt, {
    eyeTarget: view.eye, yaw: view.yaw, lean: l,
    breathing: state.busy ? 0.45 : 1,     // 吃面/聆听时呼吸变浅
    impulse: camImpulses,
    enabled: !FREEZE && !(camera && camera.active),
  });
  view.eye.copy(phys.eye);
  view.pitch += phys.pitchOffset;
  view.yaw += phys.yawOffset;
  // view.roll：见 §4.4，渲染层消费之前先不写
}
```

注意：`enabled: !FREEZE && !(camera && camera.active)` —— 相机页/出图时旁路；`camera.frozen` 的早退分支（`src/main.js:1874`）
在物理接入点**之前**就 return 了，所以 frozen 期间不会进这里，不需要额外判断。

### D. 冲量挂点（可放在 B 之后，或紧挨现有 `on('eat:arrive')` / `on('eat:free')`）

```js
addEventListener('act2-entry-done', () => kickCam('sit'));
addEventListener('act2-shot', () => kickCam('shot'));
addEventListener('act2-whiteout', () => kickCam('whiteout'));
addEventListener('act2-camera-exit', () => kickCam('title'));
on('eat:arrive', () => kickCam('eat'));        // 内部事件总线（main.js:694 已有同名 handler）
on('eat:free', () => kickCam('eatDone'));      // main.js:725
```

### E. 入场 5.6 s（3 个 `intro.start()` 调用点都要挂）

调用点：`src/main.js:1399`（boot）、`1653`（`__act2.startIntro`）、`1743`（重进第二幕）。
把每个 `intro.start()` 换成 `armEntrySkip(); intro.start();`，并加这个函数（放在 `startIntro` 附近即可）：

```js
function armEntrySkip() {
  skip.register('entry', {
    skipMs: 5600,
    canSkip: () => !!(intro && intro.active),
    // 入场钟是"帧间隔累加"（entry.js:112-121）：只要把 time 拨到终点，下一帧自然走完并补发 act2-entry-done。
    fastForward: () => { intro.time = 5.6; intro.last = performance.now(); },
  });
  addEventListener('act2-entry-done', () => skip.unregister('entry'), { once: true });
}
```

> 为什么不直接 `intro.active = false`：会跳过 `act2-entry-done` 事件（story.entryAt / 闸门 `sinceEntrySec` 都靠它）。
> 拨 `time` 是唯一"事件照发"的走法。

### F. 吃一口（`startEat()`，`src/main.js:862`；`director.play(eatSteps())` 在 `883`）

```js
// 接在 director.play(eatSteps()) 之后
skip.register('eat', {
  skipMs: Math.round(sch.freeAt * 1000),
  canSkip: () => state.busy,
  // 用真实 director 把剩余步骤跑完：eat:arrive / eat:swap / eat:done / eat:free 会按原顺序自然补发。
  fastForward: () => { drainTimeline((d) => { director.update(d); return director.running; }); },
});
```

结束注销：在既有 `on('eat:free')` handler（`src/main.js:725`）里加一行 `skip.unregister('eat');`。
（跳过时 `fastForward` 内部会跑到 `eat:free`，所以自动注销；自然吃完时靠这一行。）

### G. 聆听 9.6–22.6 s（story clock；用 main.js 已经能收到的 window 事件）

story 通过 `_emit` 把所有事件转发成 window 事件（`core/story.js:1225-1229`），所以**不用改 story.js** 也能挂：

```js
addEventListener('act2-listen:start', (e) => {
  const dur = (e.detail && e.detail.dur) || 3;
  skip.register('listen', {
    skipMs: Math.round((dur + 1.2 + 1.4) * 1000),        // 拉近 1.2 + 音频 dur + 拉回 1.4
    canSkip: () => !!(story && story.listen),
    fastForward: () => fastForwardListen(),
  });
});
addEventListener('act2-listen:end', () => skip.unregister('listen'));  // 注意：这是"拉回开始"，不是结束
```

`fastForwardListen` 两种实现（推荐 A，需 Lead 在 `core/story.js` 加一个 8 行的公开方法；B 是纯 main.js 摸内部字段）：

```js
// A（推荐）：给 StoryLayer 加 public skipListen()
skipListen() {
  const l = this.listen;
  if (!l) return false;
  if (l.phase !== 'out') this._endListen(l);           // 结清电量 + 起拉回（会补发 listen:end）
  this.clock += (this.S.listen.camera.returnSec || 1.4) + 0.02;
  this._tickListen(0);                                 // 走完拉回：listen=null、duckOff
  return true;
}
// main.js 里：const fastForwardListen = () => (story ? story.skipListen() : false);

// B（不推荐，纯 main.js）：直接摸内部字段，story.js 重构就会炸
function fastForwardListen() {
  const L = story && story.listen;
  if (!L) return false;
  if (L.phase !== 'out') story._endListen(L);
  story.clock += ((CONFIG.story?.data?.listen?.camera?.returnSec) || 1.4) + 0.02;
  story._tickListen(0);
  return true;
}
```

> 为什么必须"人工把拉回段走完"：`act2-listen:end` 在**拉回开始**时发（`story.js:1095`），画面还要 1.4 s 才回到原位；
> 只发事件不推时间轴 = 镜头永远停在拉近状态。

### H. 相机页（picking 0.9 s ↔ 快门→白场 2030 ms）

事件天然够用：`interactions.js:287-293` 在 `cam.enter()` **之前**先发 `act2-phone-pickup`；快门事件由 `camera.js:374` 发。

```js
addEventListener('act2-phone-pickup', () => {
  skip.register('camera:picking', {
    skipMs: 900,                                   // camera.js:262 拾取插值 900 ms
    canSkip: () => !!(camera && camera.active && camera.state === 'picking'),
    // picking 由 stage.frame 里的 camera.update 按 performance.now() 插值：
    // 把 t0 往前提 900 ms，下一帧 s>=1 直接落到 'camera'（事件无副作用）。
    fastForward: () => { camera.t0 -= 900; },
  });
});

addEventListener('act2-shot', () => {
  skip.unregister('camera:picking');               // 快门之后拾取那条已经没意义
  skip.register('camera:exit', {
    skipMs: 2030,                                  // 350 鸟 + 500 压黑 + 180 泛白 + 1000 exit
    canSkip: () => !!(camera && camera.active && camera.state !== 'exit'),
    // 关键：不要自己 dispatch 事件；用递增的 now 连调 updatePost，让状态机自己按序发
    // act2-whiteout → act2-camera-exit（act2-shot 已在快门瞬间发过）。
    fastForward: () => {
      let t = performance.now();
      for (let i = 0; i < 8 && camera.state !== 'exit'; i++) { t += 800; camera.updatePost(t, view); }
      return camera.state === 'exit';
    },
  });
});
addEventListener('act2-camera-exit', () => skip.unregister('camera:exit'));
```

> 每次 `updatePost(now)` 只推进**一个**状态（shutter→birds→dark→whiteout→exit），
> `this.t0` 会被改写成传入的 now，所以"递增 now"就是"连续快进"，事件顺序由状态机自己保证。
> 800 ms 步长下：350/500/180 的阈值一次就跨过，whiteout 的 1000 ms 需要两步 → 循环 8 次足够且不会死循环。

### H+. 无时间轴的闸门（电量等）—— `nonSkippable` + `unlock`

电量闸门（`story-data.js:329-345`：碗 1%/10%/40%、手机 60%）**没有时间轴**，只能写 `story.battery`。
正确姿势：登记为 `nonSkippable`（**提示不亮、点击不生效**），保留 `unlock` 给外壳/验收显式调用：

```js
// story 建好之后（src/main.js:1637 window.__act2 之前）注册一次即可
skip.register('story:gate', {
  nonSkippable: true,
  note: '电量闸门：等电量到门槛（无时间轴，不可点击跳过）',
  unlock: () => { story.battery = Math.min(100, Math.max(story.battery, story.battery + 5)); return true; },
});

// 外壳/自动化想"直接推进"时（点击路径永远不会 force）：
skip.trigger({ name: 'story:gate', force: true });
```

**不要**把闸门登记成可跳条目：它会在整幕大部分时间都"可跳"，提示会一直亮，等于把"跳过"降级成"作弊按钮"。

### I. 收尾（可选）

- 重进第二幕/切幕：`skip.clear(); camPhys.reset();`（`src/main.js:1743` 那段重进逻辑里加两行）；
- 卸载输入：`offSkip()`（单幕常驻不需要）。

---

## 4. 覆盖清单（哪种等待、在哪、怎么跳）

| # | 等待 | 时长 | 时基 | 开始挂点 → 结束挂点 | 跳过方式 |
| --- | --- | --- | --- | --- | --- |
| 1 | **入场** | 5.6 s（`entry.js:13 DUR=5.6`） | entry 帧间隔累加 | `intro.start()` 三处（main.js:1399/1653/1743）→ window `act2-entry-done`（`entry.js:182-188`） | `fastForward`：`intro.time = 5.6`，下一帧自然走完并补发事件 |
| 2 | **吃一口** | ≈4.9 s（第一口；第二口因音频 8.27 s 更长，以 `eatSchedule().freeAt` 为准） | director dt | `startEat()` 里 `director.play(eatSteps())` 之后（main.js:883）→ `on('eat:free')`（main.js:725） | `fastForward`：`drainTimeline(director.update)`，事件按序自然补发 |
| 3 | **聆听** | **9.6–22.6 s** = 拉近 1.2 + 音频 7.0–20.0 + 拉回 1.4（`story-data.js:375-380`、`story.js:1042-1060`） | story clock | window `act2-listen:start`（`story.js:1039`，detail.dur）→ `act2-listen:end`（`story.js:1095`，**拉回开始**） | `fastForward`：`story.skipListen()`（推荐新增公开方法）；结清电量 + 把拉回段走完 |
| 4 | **相机页 picking** | 0.9 s（`camera.js:262`） | camera `performance.now()` | window `act2-phone-pickup`（`interactions.js:290`，先于 `camera.enter`）→ 进 `camera` 状态 | `fastForward`：`camera.t0 -= 900` |
| 5 | **快门 → 白场** | **2030 ms** = 350 鸟 + 500 压黑 + 180 泛白 + 1000 白场（`camera.js:404-432`） | camera `performance.now()` | window `act2-shot`（`camera.js:374`）→ window `act2-camera-exit`（`camera.js:431`） | `fastForward`：递增 now 连调 `camera.updatePost()`；**事件顺序 act2-shot → act2-whiteout → act2-camera-exit 由状态机保证** |
| 6 | **加料 / 抽纸** | 增益铺在 `spread` 秒里（`gains.saucer/tissue`，`story.js:541-550`） | story clock（pendingGains） | 无"等待" | **不注册**：这是非阻塞增益铺开，玩家可以同时干别的；注册了提示会乱亮。若以后做成阻塞动画，再按 timeline 类型注册 |
| 7 | **电量闸门空等** | 无时间轴（等 battery ≥ 1/10/40/60） | story battery | `story-data.js:329-345` gates | `nonSkippable: true` + `unlock`（写 `story.battery`）；外壳/验收用 `trigger({force:true})` |
| 8 | 充电宝 / 手机 seat 动画（补充） | 0.9 s + 0.9 s（`charge-choreo.js:83-87`） | charge `performance.now()` | `charge.start()`（main.js:1367 附近） | 目前**非阻塞**（可选交互），不注册；要跳需 charge 暴露 phase 直接置位 |

---

## 5. 风险与注意事项（按踩坑概率排序）

1. **`camera.frozen` 早退会吞掉一整帧的常规更新**（`src/main.js:1874`）。
   frozen 时 `state.time/director/story` 都不推进，但 `stage.frame` 仍会调 `camera.updatePost`。
   所以：相机物理必须放在 frozen 早退**之后**（§3-C 的位置天然满足，`enabled` 里再排掉相机页）；
   跳过快门链**不能**依赖主循环推进，必须直接调 `camera.updatePost(now+i·800, view)`（本文件 §3-H 的写法）。
2. **`state.busy` 点击门**（`src/main.js:843` `onClickActivate` 第 2 行 `if (state.busy || state.ending) return;`）。
   吃面/聆听时 `busy=true`，canvas 的 click 会被这里挡掉——所以**跳过必须走 window capture 阶段**（`installSkipInput` 默认如此），
   并且只在 `hasSkippable()` 为真时吞事件，否则会破坏指针锁定/交互点击。**不要**把跳过塞进 `onClickActivate`：那个函数先被 busy 挡住。
3. **相机页事件顺序**：`act2-shot` 在 `shutter()` 里同步发（已经发生），`act2-whiteout` / `act2-camera-exit` 由 `updatePost` 状态机发。
   跳过时**绝不要**手动 `dispatchEvent` 补齐——用递增 now 调 `updatePost`，否则会重复发或顺序错（外壳按这两个事件切幕）。
4. **滚转目前没有渲染消费通道**：`View`（`src/gfx/stage.js:26-34`）只有 eye/yaw/pitch/fov，后期合成也没有 roll uniform
   （已 grep 确认）。`out.roll` 算出来了但**不会看见**。三种落地方式（Lead 拍板，都需要动我看不到的文件）：
   - A（最小改动，**推荐**）：在 §3-C 之后把 roll 折进 `view.up`，`basis()` 由 up 决定 → 整幅画面滚转：
     ```js
     if (!window.__upBase) window.__upBase = view.up.clone();
     view.up.copy(window.__upBase).applyAxisAngle(view.basis().fwd, phys.roll).normalize();
     ```
     （`view.basis()` 每帧重算，不会累积；`bearingTo` 不用 up，不受影响）
   - B（最干净）：给 `post.js` 的合成 shader 加 `uRoll`，在 `stage.frame` 里 `post.setRoll(phys.roll)`；
   - C：先不接（roll 保持 0 也无害，其它手感项全部有效）。
5. **呼吸输入没有现成标量**：story 没有 `breathing` 通道（它的"呼吸"是暗角/景深的 pulse）。§3-C 用
   `state.busy ? 0.45 : 1` 是刻意的最简口径；要更讲究可以按 `story.info().state` 分档，但**不要**每帧读 `channels` 里
   的 pulse 相位（会把暗角节奏和手持噪声绑死，看起来像"画面在跟暗角一起喘"）。
6. **零分配约束**：`camImpulses` 复用数组，物理层读完会 `length=0`；旁路（相机页/出图）时也会清空，
   防止恢复第一帧所有攒下的事件一起炸。**不要**在别处复用同一个数组给别的系统。
7. **`view.eye.copy(phys.eye)`**：`THREE.Vector3.copy()` 接受 `{x,y,z}` 鸭子类型，不需要 `new THREE.Vector3`（热路径别新建）。
8. **重进第二幕**：`intro.start()` 会重置入场；`camPhys.reset()` 必须一起调（`main.js:1743` 那段），否则新机位会从旧状态"弹过去"。
   同理 `skip.clear()`。
9. **`?speed=` 快放**：主循环 `dt` 已经乘过 SPEED，物理层直接用 `dt` 即可；`skipMs` 是墙钟毫秒，只用于提示，不参与判定。
10. **不要给 `skip` 登记短命又高频的条目**（比如每帧一次的动画）：注册表变化会触发提示 DOM 更新（订阅回调）。现在一次性等待都是秒级，没问题。

---

## 6. 自检与验收

```bash
cd scenes/act2-noodles/act2-runtime
node test/camera-skip.test.mjs          # 93 pass / 0 fail（纯 Node，无浏览器、无 three）
```

覆盖：旁路恒等 / 30+60 Hz 收敛 / 冲量重量与回正 / 滚转幅度与单帧速率上限 / 确定性 / reset·follow·applyTo /
参数不污染全局 / 噪声随 lean 放大 / frozen 无噪声；跳过：挑选顺序（priority→嵌套→时序）/ 一次性与反复跳 /
nonSkippable 与 canSkip / fastForward 的 ctx·否决·抛错 / unlock / force / 重复注册不误删 / clear·clearTag /
drainTimeline 上限 / 订阅 / **无 DOM 环境安全降级**。

接进 main.js 之后的验收建议（不跑 Chrome 的部分先做）：
- `?camphys=0` vs 默认：同一 `?freeze=1` 机位出图应一致（旁路恒等）；
- `?camphys=1` 正常播：观察吃面到位那一下的下沉（`__act2` 里没有暴露物理读数，可在 §3-C 临时挂
  `window.__camphys = camPhys` 后读 `__camphys.snapshot()`）；
- 跳过的验收全部是"事件计数"：`__act2.events.counts()` 看 `act2-shot / act2-whiteout / act2-camera-exit` 各恰好 1 次，
  以及 story 侧 `listen:end` 是否补发、`eat:free` 是否补发。

---

## 7. 需要 Lead 拍板的三件事

1. **roll 怎么落地**：§5-4 的 A（view.up，2 行）还是 B（post uRoll）还是 C（暂不接）；
2. **聆听跳过**：给 `StoryLayer` 加 `skipListen()`（推荐，8 行）还是 main.js 直接摸 `_endListen/_tickListen`（脆弱）；
3. **提示文案/位置**：默认右下角"点击跳过"；外壳若有统一样式，传 `className` + 自己的 CSS 即可，模块不用改。
