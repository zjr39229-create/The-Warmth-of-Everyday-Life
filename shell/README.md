# 外壳（shell）v0.1 —— 三幕连排 + 光球 + 转场

契约：[`docs/缝合契约-v0.1.md`](../docs/缝合契约-v0.1.md)（接口以它为准）。
本目录**第一轮**实现：外壳生命周期、wash 转场、光球（含 demo）、圆环光标、开发控制台、启动脚本。
**预载队列（契约 §5）本轮只出设计**，见文末「预载设计」。

---

## 怎么跑

```powershell
# 仓库根目录；一条命令起静态服务并打开外壳（端口自动避开 8123 / 9876）
.\shell\serve.ps1
# 开发控制台（切幕 / 黑场 / 白场 / 光球 demo / 圆环开关）
.\shell\serve.ps1 -Dev
```

- 需要 `python`（3.7+，用 `python -m http.server --directory`）。
- **必须走 http**：三幕的 iframe 与外壳同源，外壳才能做就绪探针与圆环注入。直接双击 `shell/index.html`（file://）不行。
- 端口默认 `8134`，被占用时自动 +1 往后找；`-Port` 可指定，`-NoOpen` 不自动开浏览器。
- **浏览器自动验证请用测试专用 Node 服务**（更稳，见下）：

```powershell
# 验证/多线串行时用（Node static，no-store + 流式 + clientError 兜底）
pwsh -File E:\Integration\_work\tools\serve-tests.ps1 -Port 8134
pwsh -File E:\Integration\_work\tools\serve-tests.ps1 -Port 8134 -Dev -NoOpen
```

> 用户日常启动用 `shell/serve.ps1`（python，无需 node）；`_work/tools/serve-tests.ps1` 只给验证用。
> 原因：python `http.server` 在多轮重负载、连接被强杀之后出现过「端口在监听但请求不回包」（`ERR_EMPTY_RESPONSE`），
> Node static server 不会。

URL 参数：

| 参数 | 作用 |
| --- | --- |
| `?dev=1` | 打开开发控制台（也可点左下角 `DEV` / 按 `` ` ``） |
| `?autostart=1` | 跳过外壳起始页（自动化截图用；act1 的“开始”由外壳 `autoStartAct1()` 统一触发，仍是一次真实点击） |
| `?glass=0` / `?phone=0` / `?screen=0` | **场景参数透传**：自动拼到 act1 iframe URL（白名单见下） |
| `?debug=1` / `?hud=0` / `?preload=1` | 同上，透传给各幕（act1 `?debug=1`、act2 `?hud=0` 是场景现成开关） |

**场景参数透传白名单**（`shell.js` 的 `FORWARD_KEYS`）：
`glass` · `phone` · `screen` · `debug` · `preload` · `hud` · `prompt` · `sun` · `camera` · `chargeSec` · `chargeAuto` · `highlight` · `demo`
—— 外壳 URL 上带这些参数，`load()` 时会自动拼到对应 iframe 的 src 上（预载幕再追加 `preload=1`）；
`Shell.snapshot().sceneUrls` 可以确认实际加载的 URL。A/B 不用改代码。
act2 的 `?prompt=0` 用于「外壳接管字幕/提示时关掉场景兜底 prompt」，接入字幕时再默认打开。

---

## 文件

| 文件 | 职责 |
| --- | --- |
| `index.html` | 覆盖层 DOM 与全部样式（layer 顺序、起始页、dev 面板、圆环、字幕） |
| `shell.js` | 主控：iframe 生命周期、就绪探针、转场编排、消息协议、唯一 rAF、dev 控制台、`window.Shell` |
| `wash.js` | 满屏黑/白遮罩：`transition({to,duration,hold,next,outDuration,stay})`，由 rAF 驱动 |
| `orb.js` | 2D canvas 光球：核心 + 辉光 + 拖尾 + 地面亮斑贴图；`show/flyTo/attachTo/pulse/hide/setLightPatch`；自带 demo |
| `cursor.js` | 白色 1px 圆环：锁定居中 / 未锁跟随；向同源 iframe 注入 mousemove / pointerlockchange |
| `audio.js` | 唯一 AudioContext + `bgm/ambient/ui/sfx` 四总线；程序化占位声；`sceneEnter/sceneExit`、消息接口 |
| `interact.js` | 第二幕交互桥：轮询 `window.__interact`、缓存 anchors、highlight 成对、`act2-focus`/相机事件转发 |
| `camera.js` | 第二幕相机页 UI：取景框/网格/快门/闪白；屏幕矩形随 `__act2.camera.screenRect` 2Hz 跟随 |
| `dev.html` | 转发到 `index.html?dev=1`（方便记地址） |
| `dev.html` / `serve.ps1` | 开发入口与一条命令启动 |

---

## 生命周期（契约 §2）

```js
window.Shell.load('act2')        // 建隐藏 iframe、等就绪（探针 / 消息 + 超时兜底）
window.Shell.activate('act2')    // 显示、pointer-events 打开、发 activate、暂停其它幕
window.Shell.deactivate('act1')  // 隐藏、发 pause
window.Shell.destroy('act1')     // 移除 iframe，释放 WebGL 上下文
window.Shell.go('act2', {to:'black', duration:900, hold:150})  // = wash 盖住 → 加载+激活 → 揭开 → 销毁上一幕
window.Shell.flash('white')      // 只闪遮罩不切幕
window.Shell.endShow()           // 黑场结束并停住
```

**就绪探针**（三幕还没接 `postMessage` 时的 v1 兜底；只在**外壳侧**读同源 iframe DOM，不改 `scenes/**`）：

| 幕 | 就绪判据 | 超时 |
| --- | --- | --- |
| act1 | `#start.show` **且** `#boot` 已淡出（`.gone` + opacity≈0） | 60 s（软渲染首帧实测 ~34 s） |
| act2 | `#load` 的 `display:none`（点云/面条加载完） | 45 s |
| act3 | `#pick` 的 `display:none`（`points.bin` 拉取完） | 45 s |

未就绪时 wash 会保持全实（`next` 返回 Promise，纯色自动延长），**绝不露出加载条**；超时后走兜底揭示并在 dev 面板打日志。

**为什么先探针**：契约 §5 要求后台预载，但三幕还没有 `?preload=1` / `ready` 消息。
v1 用「转场时加载 + 纯色兜底」，行为等价（黑/白幕可拉长），但**不是真预载**——第一幕→第二幕的加载时间仍然发生在黑幕里（本地 <5 s）。

### iframe 隐藏方式（避免 WebGL 上下文丢失）

**不要用 `display:none` 隐藏承载场景的 iframe。** 实测在 D3D11 + 显卡模式切换（Eco/独显离线）时，
`display:none` 的 iframe 切回 `display:block` 的瞬间会丢 WebGL 上下文，表现为
`THREE.WebGLProgram: Shader Error … VALIDATE_STATUS false`（Material Name 为空、Program Info Log 为空）
+ `useProgram: program not valid` + `CONTEXT_LOST_WEBGL`。

v1 统一用 `setFrameVisible()`：`opacity:0 + pointer-events:none + z-index:0`（`visibility` 保持 visible），
iframe 全程参与合成、不重建上下文；`destroy()` 时直接 `remove()`。加载期和 activate 都是同一套样式切换。

外壳在每幕注入 `webglcontextlost/restored` 计数（捕获监听，只记录、不 `preventDefault`），验收标准：
**加载 → activate 期间 `total = 0`**。读数在 `Shell.snapshot().contextLoss`，也会写进 `verify-report.json`。

---

## 转场（`wash.js`）

```js
await Shell.wash.transition({
  to: 'black',        // 'black' | 'white' | 任意 CSS 色
  duration: 900,      // 盖住时长
  hold: 150,          // 全实额外停留
  next: async () => { await Shell.activate('act2'); },  // 全实时调用；返回 Promise 会保持全实并自动延长
  outDuration: 900,   // 揭开时长，默认 = duration
  stay: false,        // true = 不揭开（黑场结束）
});
```

- 由外壳**唯一 rAF** 驱动（`wash.update(now)`），不用 CSS transition，保证和光球/圆环同一时钟。
- 转场期间 `body.is-transitioning` → `#stage iframe{pointer-events:none!important}`（契约 §2）。
- 层序（下→上）：`iframe < 字幕 < wash < orb < cursor < 起始页 < dev`。
  把 **orb 放在 wash 上面**是有意的：转场盖住场景时，光球还能穿过黑/白保持连续（验收 2）。

### 启动层唯一（2026-11-13 用户报“启动键点不到”修复）
- 外壳 `#startcard`：`z-index:60`、`pointer-events:auto`；**只有「进入」按钮可点**，标题/副标题/状态等装饰全部 `pointer-events:none`；
  `#startStatus` 不接指针；`#devpanel`(70)/`#devbtn`(71) 只在 `?dev=1` 出现，正常用户不可见。
- 第一幕 iframe 自带 `#start`「点击进入」：外壳在 `activate('act1')` 时调用 `autoStartAct1()`，
  向 act1 文档注入 `#start{display:none!important;pointer-events:none!important}` 并程序化触发其“开始”。
  → **用户只点一次外壳「进入」**，不再出现「三幕连排 UI + 第一幕 UI」两层叠在同一位置/需要第二次点击。
- 冷启动断言（`verify-devconsole`）：`document.elementFromPoint(进入按钮中心)` 必须是 `#enterBtn`；
  orb/wash/cursor/subtitle 全部 `pointer-events:none`；一次点击后 `#startcard=display:none` 且 act1 `#start=display:none`。
- 副作用说明：auto-start 后 act1 可能立即进入 pointer lock（正常游戏行为）；`?dev=1` 下要先按 Esc/`exitPointerLock` 才能点 dev 面板，这不是用户路径。

---

## 光球（`orb.js`，契约 §3）

```js
Shell.orb.show({ pos:[x,y], space:'screen' })   // world 需先 setProjector(fn)
Shell.orb.flyTo([x,y], { duration, ease, arc })  // 实际时长=duration×1.7；arc 默认 0（±0.04 内）
Shell.orb.attachTo('anchorId') / detach()
Shell.orb.pulse(1.5)                             // 兼容 no-op：不再缩放/脉冲
Shell.orb.setLightPatch(radius, '#ffe6c0')
Shell.orb.hide() / setAlpha(0.2) / moveTo(x,y) / registerAnchor(id,[x,y])
Shell.orb.demo()                                 // 自带动画：沿路径飞 + 两次吸附，不需要三幕配合
Shell.orbAcrossDemo()                            // 验收用：act1 飞向黑场 → 黑里换幕 → act2 从黑里亮起 → 吸附
```

- 2D canvas 覆盖层，预渲染三张贴图：辉光（256）、核心（128）、地面亮斑（256）；`lighter` 加法混合；
  拖尾、脉冲、吸附闪光环都在 canvas 内完成，**不做真实光照**（契约 §3 的「只照亮 + 亮斑贴图」）。
- **用户美术指令后的动效（严肃主题，去游戏味）**：
  - `flyTo` 实际时长 = 请求 × **1.7**（默认 1600→2.7s），曲线 `inOutCubic`，`arc` 夹在 ±0.04（默认 0），**无回弹/overshoot**；
  - 淡入淡出平滑系数从 11 降到 **3.2**（200ms 后 alpha≈0.4/0.5，明显变慢）；
  - `pulse()` 保留 API 但**不再改变视觉**（`pulseEnergy` 恒 0、`scale` 恒定），去掉吸附闪光环/呼吸环；
  - 验收：`shell/tools/verify-orb.mjs` **6/6**（飞行 1000→1795ms、无 overshoot、淡入/淡出变慢、pulse 无效化），截图 `25-orb-slow.png`。
- `space:'world'` 需要场景给投影函数，或场景通过 `orb:project` 每帧回报屏幕坐标（`moveTo`）；v1 demo 全用屏幕坐标。
- `Shell.orbAcrossDemo()` 是**演示脚本**，不是正式剧情：它证明覆盖层光球可以跨幕连续，anchor 是演示坐标。

---

## 圆环光标（`cursor.js`，契约 §7）

- 22px 白环、1px 描边、`pointer-events:none`、全局唯一（场景自带系统光标在 iframe 注入样式里隐藏，运行时注入，不改场景）。
- iframe 全屏后外壳收不到 `mousemove`，所以每个 iframe load 后把监听注入到它的 document（同源）。
- 指针锁定：`pointerlockchange` → 圆环钉在屏幕中心；未锁定跟随鼠标。
- dev 面板「圆环 开/关」会同时禁用注入的隐藏光标样式，恢复场景原生光标（便于排查）。
- 已知：act2 自己在锁定后画了一个准星（`#cross`），本轮不动场景文件；接契约 §7 后由场景侧删掉。

---

## 剧情驱动模式（契约 §4/§5）

**默认 `?auto=1`**：外壳完全听场景消息推进，不靠测试脚本/dev 按钮。
`?auto=0`：忽略场景的 `transition` / `end`（只记日志），保持脚本/dev 控制，方便单独调某一幕。

| 消息 | 外壳行为 |
| --- | --- |
| `transition` `{to, duration, hold, next}` | 起纯色（`to` 黑/白）→ **纯色全实期间** `load` + `activate` 目标幕 → 揭开 → 销毁上一幕 |
| `end` `{}` | 黑场收尾并停住（`wash stay`） |

- **时间单位兼容**：契约写 ms，但首幕实际发 `duration: 1.8`（秒）。外壳 `normMs()` 把 `< 50` 的值当秒（1.8 → 1800ms），`hold:1200` 保持 ms。
- **黑场等待（契约 §5）**：目标幕没 ready 时 wash 保持全实、自动延长；超过 `READY_SOFT_MS = 5s` 只记日志/dev 提示，**绝不揭开露加载条**（目标 iframe 在 activate 前 `opacity:0`，加载 UI 不可见）。
- 转场忙时收到新消息会**排队**（`pendingScene`），本轮结束后按序补执行。
- 验收读数：`Shell.snapshot().sceneStats` 记录 `transitions/ends/lastTransition`（含归一化后的 duration/hold、是否排队）；`Shell.snapshot().contextLoss` 记录上下文丢失。
- 本轮验收脚本：`shell/tools/verify-story.mjs`（**真实 act1 postMessage**，不模拟、不主动调 `Shell.go`）：
  `?auto=1&dev=0` → 真实点「进入」→ act1 真实点「点击进入」→ `__TEST.narrative.triggerTrip()` → 断言 `sceneStats.transitions=1` 且测试脚本调用 `Shell.go/flash/endShow=0`、`contextLoss=0`。

---

## 消息协议（契约 §4）实现状态

信封 `{v:1, type, act, seq, payload}` 已完整双向实现，三幕接上后外壳零改动。

| 方向 | type | 状态 |
| --- | --- | --- |
| 场景→外壳 | `transition` / `end` | ✅ **已消费**（`auto=1`；act1 已接 postMessage） |
| 场景→外壳 | `ready` `progress` `subtitle` | ✅ 已实现；三幕目前未发 |
| 场景→外壳 | `orb:spawn` `orb:flyTo` `orb:attach` `orb:hide` `orb:project` | ✅ 已实现（`orb:hide` 收起光球，第三幕结尾用） |
| 场景→外壳 | `subtitle` `photo` | ✅ 字幕走 shared core；`photo` 由 act2 相机页发、外壳中转给 act3 |
| 场景→外壳 | `input`（指针锁） → 圆环 | ✅ 已实现；三幕目前未发 |
| 场景→外壳 | `cursor {visible:bool}` | ✅ **已实现（act1 HANDHELD 用）**：`false` 隐藏全局环，`true` 恢复；切幕/销毁外壳自动恢复 `true`；dev 面板显示 ring/off |
| 外壳→场景 | `activate` `pause` `preload` `orb:attach` `photo` | ✅ 会发；`activate` 后外壳会把键盘焦点交给 iframe（第三幕打字） |
| 外壳→场景 | `resume` `mute` `seek` | 未发（等场景侧接口） |

**照片跨幕协议（契约 §4 扩展，字段由外壳定义）**

```js
// act2 相机页 → 外壳
window.parent.postMessage({
  v: 1, type: 'photo', act: 'act2', seq: 1,
  payload: {
    dataURL: 'data:image/jpeg;base64,...', // 与 url 二选一（优先 dataURL）
    url: null,                             // 可选：blob/http 地址
    mime: 'image/jpeg',
    width: 1280, height: 720,              // 原图像素尺寸（可选）
    ts: performance.now(),                 // 拍摄时间戳（可选）
  },
}, '*');

// 外壳在 activate('act3') 时转发（同 payload + from:'act2'）
{ v:1, type:'photo', act:'act3', seq:n, payload:{ ...同上, from:'act2' } }
```

演示验证协议：在 iframe 控制台执行
`parent.postMessage({v:1,type:'input',act:'act2',payload:{locked:true}},'*')` → 圆环应跳到屏幕中心。
`parent.postMessage({v:1,type:'subtitle',act:'act2',payload:{style:'song',text:'晚 上 吃 夜 宵 来 不 来 ？',life:2500}},'*')` → 字幕。

---

## 已知限制（第一轮）

1. 不是真预载：加载发生在转场纯色里；超时兜底会揭示未就绪的场景（本地不会触发）。
2. 切幕时销毁上一幕（释放 WebGL 上下文），因此回看要重新加载；`Shell.go(..., {keep:true})` 目前未暴露，预载队列会替换掉这个策略。
3. 光球世界坐标需要场景投影矩阵（契约 §2/§3），三幕未接，v1 demo 用屏幕坐标；`Shell.orbAcrossDemo()` 的吸附点是演示锚点。
4. 字幕只支持屏幕坐标；世界坐标发射器等场景提供 `worldPos` + 相机矩阵。
5. 音频清单 30 项已交付 10 项（见 `asset/ogg/`）；其余 id（msg_in/swipe/lowbatt/trip 等）仍等素材，场景发消息时走程序化兜底。
6. act1 的「点击进入」/指针锁需要在 iframe 内真实点击一次；`?autoplay=1` 要等 act1 支持。
7. **act1 就绪信号的回归注意（已修复，保留作经验）**：2026-11-12 17:25 的 act1 WIP 构建里，
   收尾块引用了未定义的 `assignLampSlots`（`ReferenceError`，模块初始化中断，act1 永远停在「正在进入」），
   且该收尾块在 `#boot` 淡出前就调用了 `ui.showStartOverlay()`，会让「只看 `#start.show`」的外部探针过早通过。
   前者已由 act1 负责人修复并重建（17:27），后者由 act1-phone 把 `showStartOverlay()` 挪到 boot 淡出之后。
   外壳侧就绪探针已固定为「`#start.show` **且** `#boot` 已隐藏」，对这类「提前 show」免疫；
   本轮 640×360 全套验收（2026-11-12 17:58）已通过，加载→activate 期间 `webglcontextlost=0`。
   以后 act1 若再改 boot/start 顺序，这里要回归。

---

## 预载（契约 §5，v1 已实现）

目标：任意转场瞬间目标幕已 `ready`，纯色只承担叙事时长，不承担网络等待。

**实现**（`shell.js` 里的 `preloadNext()` / `schedulePreload()`，v1 不单开 `preload.js`）：

```
起始页 → 只 load act1（不预载，避免首屏抢带宽）
act1 activate 后 +450ms → 后台 load act2（隐藏 iframe：opacity:0，src 带 ?preload=1，不 activate）
act2 activate 后 +450ms → 后台 load act3
任意时刻最多 2 个 iframe（当前幕 + 下一个）
转场时：目标幕已 ready = 预载命中，黑场几乎不等待；未 ready = 黑场里等（waitMs 记入报告）
```

- 命中率：`Shell.snapshot().preload = {attempts, hits, misses, transitions, hitRate, next, last, notReady}`；
  每次转场在 `go()` 里记录 `{preloadedReady, preloadAttempted, waitMs, hit}`，并写日志。
  报告字段：`verify-report.json` 的 `preloadAtAct1 / preloadAfterAct2`，`verify-story.json` 的 `preloadBefore / preload`。
- 未 ready 时**延长黑场**而不是显示加载条（wash 全实，目标幕 activate 前 `opacity:0`，场景加载 UI 不可见）。
- 预载的幕带 `?preload=1`（iframe load 后外壳还会补发 `{type:'preload'}`）；**契约 §5 硬规则**：
  预载只加载资源 + 待机帧，不启动 rAF/入场/剧情时间轴；收到 `activate` 必须从第 0 帧开始。
- **2026-11-13 预载时序审计**（真机测量）：
  - **act1**：外壳不预载首幕（load 后立即 activate）；`story` 时间从「开始」覆盖层消失才开始，当前无问题；
  - **act2**：✅ 入场已修（`?preload=1` 时 `intro.active=false`，`activate` 才 `start()`；fullflow 实测切幕瞬间 `active=true/elapsed=0.11s`，入场 5.3s 后 done）；
    ⚠️ **loop 仍在预载时跑**：实测隐藏 iframe 里 `state.time` 2s 内 0.12→2.13，`activate` 时仍是 2.78（未归零）；NPC 走帧等时间驱动内容会从第 N 秒开始。
    还需 act2 把 `requestAnimationFrame(loop)` 挡在 `?preload=1` 之外，`activate` 时 `state.time=0` 再启动/重启 loop；
  - **act3**：✅ 合规。预载时 `started=false, t=0, phase=idle`；`activate` 后才 `startShow`（实测 t=0.094 → entering）；fullflow 已有断言 `act3 预载期间不推进时间轴`。
- `shell/screenshots/fullflow/05b-act2-entry-done.png` 记录 act2 入场结束帧；fullflow 新增两条预载时序断言（act2 入场门禁、act3 预载冻结）。
- 已做到「同时最多 2 个 iframe」：切幕揭开后旧幕 `destroy()`。

**需要三幕支持的参数 / 接口（请转给各幕负责人）**：

| 幕 | 需要 | 说明 |
| --- | --- | --- |
| act1 | `?preload=1` | 只加载资源、不启动演出；仍要能收到 `ready` |
| act1 | `?autoplay=1` | 跳过「点击进入」；仍要处理指针锁的真实用户手势限制 |
| act1 | `ready` / `progress` | `postMessage` 信封见契约 §4；现在外壳靠 `#start.show` 探针 |
| act1 | `pause` / `resume` | 预载幕需要停止 rAF 与音频（现在隐藏靠 `opacity:0`，Chrome 仍会跑 rAF） |
| act1 | `transition({to:'black'})` | ✅ 已接（outro 发 `{to:'black', duration:1.8, hold:1200, next:'act2'}`，外壳已消费并兼容秒/毫秒） |
| act1 | `orb:project` | 把场景内光球的屏幕坐标每帧回报，外壳覆盖层接管绘制 |
| act2 | `?preload=1` / `?autoplay=1` / `ready` / `progress` / `pause` / `resume` | 同上；预载时不要开始音频与 director |
| act2 | `transition({to:'white'})` | 用契约消息替换现有「蒸汽推镜→白 wash」，结束点由外壳白幕接管 |
| act3 | `?preload=1` / `ready` / `progress` | 目前 `viewer.html` 自动拉 `points.bin`；预载需要「加载但不开始 rAF」 |
| act3 | `activate` 后从黑场开始 | 收到 `activate` 再做第一帧/淡入 |
| 三幕 | `input` 消息 | 指针锁状态上报，外壳据此决定圆环位置（现在靠注入的 `pointerlockchange`） |
| act1 | `cursor {visible}` 消息 | HANDHELD 玩手机时隐藏全局环（否则屏幕内 1px 环 + 窗口环双份）；PHONE_DOWN 恢复；切幕/销毁自动恢复 `true` |
| 三幕 | `end` 消息 | 本幕结束上报，外壳做最终黑场 |
| 三幕 | `audio` 消息 | 通过外壳音频总线播放（见下节），不要自己 new AudioContext |

其中 **`?preload=1`、`ready`、`pause/resume`、`activate` 是真正省资源预载的硬前提**；
`?autoplay=1` 决定进入体验，`orb:project` / `input` 决定光球与圆环能否由外壳统一把关。

---

## 音频总线（`audio.js`，契约 §8 骨架）

**外壳持有唯一的 `AudioContext` 与四条总线**：`bgm / ambient / ui / sfx` → 各自 GainNode → master。
场景不许自己 new AudioContext，只能通过消息请求播放。
**声像 pan**：每个播放实例链路 `source → gain → StereoPannerNode → bus → master → limiter`；
`play(id,{pan:-1..1})` / `setPan(id,value,ms)`（已播放中可每帧调）；无 `StereoPannerNode` 时回退为仅增益并写日志。
第二幕车流约定：车 x 12→−2 时 pan **−0.8→+0.8**（车在画面右侧 → 声音偏右，pan=+1 为右）。
**设计经验**：① 会连续变化的参数必须支持“播放中修改”（`setPan` + ramp，和 `fade` 同一思路），不能只在开始时设一次；
② 任何能力回退（如无 `StereoPannerNode`）必须打日志，静默回退是最难查的一类问题。

```js
// 场景 → 外壳
window.parent.postMessage({ v:1, type:'audio', act:'act1', payload:{
  bus:'ambient', id:'act1_roomtone', action:'play', gain:0.6, fade:1200, loop:true, pan:0,
}}, '*');
// action: 'play' | 'stop' | 'stopBus' | 'fade' | 'gain' | 'pan' | 'mute'
// payload: { bus, id, action, gain, fade, loop, pan, url?, asset? }
```

- **真实素材已接入**：`asset/ogg/` 下 10 个文件在 `unlock()` 后并行 `fetch + decodeAudioData`
  （`act1_roomtone/outside/tension`、`bgm_act3`、`particles_scatter`、`whoosh_white`、`ui_ring`、
  `act1_footsteps/bump/phone_unlock`）；播放优先真实 `AudioBuffer`，只有解码失败才退回程序化兜底（`kind:'procedural'`）。
- 每幕床（`SCENE_PLAN`）：act1 = roomtone + outside + tension 三层叠（tension 随第一幕时间/电量缓慢升，场景可用
  `audio` 消息 `action:'gain'` 覆盖）；act3 = `bgm_act3`；act2 无床（相机页 whoosh/particles 走 SFX）。
- 相机页：`act2-shot` 后 350ms 播 `particles_scatter`；`act2-whiteout` 播 `whoosh_white`；全局 pointerdown 播 `ui_ring`。
- 自动播放策略：`AudioContext` 在起始页「进入」点击时 `unlock()`；场景内点击也会兜底解锁（iframe 同源）。
- 切幕：`go()` 开始 `audio.sceneExit(旧幕)`，`activate(新幕)` 后 `audio.sceneEnter(新幕)`（等预载完再起真实床）；`endShow()` 全停。
- 读数/调试：`Shell.snapshot().audio`（running/loadedCount/loaded/assets/active.kind/duration/lastError/log）、
  dev 面板「音频」一排按钮（环境床/UI 音=ui_ring/SFX=whoosh_white/全停/静音）。
- 验收：`shell/tools/verify-audio.mjs` —— 真实点击解锁后 **10/10 素材 decode**、三张 act1 床都是 `kind:'buffer'`、
  十个 id 逐一 `kind:'buffer' duration>0`；切到第二幕后 4 层 TEMP_MAP 床 `kind:'mapped'`、吃面音映射、无程序化节点；
  **U9 响度**：master/bus 全 unity（master 1.0、bus 1.0），master 后接 limiter 防多床削顶；每个素材用
  `OfflineAudioContext` 走**当前真实 master/bus 增益**渲染，与原始 buffer RMS 比目标 **0.7–1.4**（10/10 通过）；
  **U-PAN**：单声道测试声 pan=-1 全左、0 左右等（±1dB）、+1 全右；`setPan` 动态生效（共 39/39）；
  截图 `24-audio.png`（act1）、`26-audio-act2.png`（act2 临时床）。
- **TEMP_MAP（第二幕临时映射，真素材到后逐条替换）**：`act2-runtime/audio/` 14 个文件未交付前，
  `street←act1_outside(1.15×/lp1200)`、`kitchen←act1_roomtone(0.8×/lp520)`、`voices←act1_roomtone(1.12×/lp900)`、
  `music←bgm_act3(0.72×/lp1400)`、`bite1/2/3←act1_footsteps(0.92/1.0/1.08×)`；
  **sceneEnter('act2') 自动起这 4 层床；act2 里缺失的 id 直接静音**（`act==='act2'` 不落程序化，用户嫌"电子味"）。
  场景消息 `{type:'audio', payload:{id:'street'|'kitchen'|'voices'|'music'|'bite1'|'act2_street'…}}` 也会走同一映射。
- 素材清单见 [`docs/音频清单-v0.1.md`](../docs/音频清单-v0.1.md)（30 项，已交付 10 项；其余 id 仍走兜底/等素材）。

---

## 相机页（`camera.js`）与照片跨幕

act2 相机页由**场景真渲染**（手机屏幕里就是取景结果），外壳只画 UI + 管转场/预载/照片中转：

| 事件（act2 iframe `contentWindow`） | 外壳行为 |
| --- | --- |
| `act2-camera-enter {screenRect:{x,y,w,h}, aspect, rt, cornerRadius?}` | 显示取景框（精确对齐，不外扩；1px hairline + 4 角 + 三等分网格 + 快门按钮） |
| `__act2.camera.screenRect(__act2.view)`（2Hz 轮询） | 手机呼吸 ±3px，`CameraUI.updateRect()` 重新对齐，不重置 shot；**仅 `camera.state==='camera'` 时读**（picking 过渡值会畸变） |
| `act2-shot {t, frozen, photo:<dataURL 字符串>}` | 闪白一帧、收起快门；`photo` 存进外壳（兼容协议对象形式） |
| `act2-whiteout {}` | 强制预载 act3（`load('act3', {preload:true})`） |
| `act2-camera-exit {next:'act3', cut:'hard'}` | 收 UI → `Shell.go('act3', {to:'white', duration:300, hold:0, outDuration:1})`（白场盖实后硬切） |

- 外壳→场景：快门按钮点击 → `contentWindow.dispatchEvent(new CustomEvent('act2-shutter'))`（同帧双触发由 act2 幂等处理；玩家在 iframe 内按 E 不经过外壳）。
- **照片协议**（契约 §4 扩展，外壳定字段）：
  场景→外壳 `{type:'photo', payload:{dataURL|url, mime, width, height, ts}}`；
  外壳在 `activate('act3')` 时转发同 payload + `from:'act2'`。act2 实测 `act2-shot.detail.photo` 是 dataURL 字符串，外壳已兼容。
- 相机页参数（act2-visual 实测 + 外壳真机复测）：屏幕物理尺寸 **72.73×157.49 mm（宽高比 0.4618）**、取景 RT **480×1039**、
  `cornerRadius` 约 **9.1**（投影后）。外壳**按投影后的 `screenRect` 画**（不按物理比 0.4618）。
  640×360 实测：`screenRect ≈ (290.4, 135.6, 82.7, 183.0)`、投影 aspect **0.4522**（与 act2 自己 screenRect 完全一致，
  y 随手机呼吸 ±3px 摆动）；1280×720 约 `(577,340,189,418)`。
- 编号 20 截图：`shell/screenshots/20-camera-ui.png`（模拟事件下的取景框/快门 UI）；
  编号 21：`21-camera-live.png`（**真实 act2 `?camera=1`**：白机身+屏幕取景+外壳框对齐；真实 act2-shot 照片 ≈97KB）。
- 验收：
  - `shell/tools/verify-camera.mjs`（模拟事件，验 UI 骨架/快门转发/shot 冻结/whiteout 预载/exit 硬切 act3/照片中转）；
  - `shell/tools/verify-camera-live.mjs`（真实链路：`?camera=1` → real camera-enter、取景框与 act2 screenRect 逐值对齐、呼吸稳定、快门 → 真实 act2-shot 照片）。
  - **`act2-whiteout` / `act2-camera-exit` 等 act2 下一步发**；真实退出链路接上后再补一条端到端。

---

## 第二幕交互桥（`interact.js`）

act2-visual 的 `window.__interact` 是同源对象，外壳在 `activate(act2)` 后**轮询到它出现**再接管：

| 能力 | 外壳行为 |
| --- | --- |
| `anchors()` | 2Hz 轮询，缓存 id → `screenPos`（CSS px，viewport 与外壳一致，不传参）；同时注册成光球锚点 |
| `highlight(id,on)` | `Shell.attachOrb(id)` 吸附时点亮；`Shell.detachOrb()` / 切幕 / destroy 时成对熄灭 + `clearHighlights()` 兜底 |
| `act2-focus` 事件 | 同源监听 `iframe.contentWindow`，`{id,label}` → 外壳字幕层（宋体）在锚点上方渲染；`id=null` 时旧行自然淡出 |
| `activate()` | 外壳 v1 **不接管**：玩家在 iframe 内点/E 由 act2 自己处理 |
| 场景 `#prompt` | 桥就绪后注入样式隐藏 act2 自带 `#prompt`（避免双份提示）；`?prompt=0` 也已在透传白名单 |

- 光球 API：`Shell.attachOrb('bowl')` / `Shell.detachOrb()`；dev 面板「交互」一排可手动试。
- 验收读数：`Shell.snapshot().interact = {ready,ids,focus,highlighted,anchors}`；`verify-devconsole.mjs` 会断言
  「anchors 含 bowl / screenPos 在 viewport 内 / 吸附+highlight 成对 / 解除后清除 / focus→宋体字幕 / `#prompt` 已隐藏」。
- 交互提示用 `shared/subtitle-core.js` 的 song 风格 + `overrides:{rise:[[0,0],[1,-14]], drift:0}`、`id='act2-focus-'+id` 同 id 替换；
  焦点不离开时按核心曲线"续帧"（从动画中段接上）保持常显，离开时 `remove(id)`。

---

## 字幕层（`shared/subtitle-core.js`，与第一幕同一份）

按 act1-actors 的 [`shared/SHELL-PATCH.md`](../shared/SHELL-PATCH.md) 接入，**不另写实现**：

```js
// shell.js 顶部
import { SubtitleLayer, STYLES, CORE_VERSION } from '../shared/subtitle-core.js';
// 字幕宿主 #subtitle（z=20，iframe 之上、#wash 之下；不额外叠 z-index）
const subs = new SubtitleLayer({ host: subtitleLayer, zIndex: 'auto', rootId: 'shell-subs', max: 4 });
// 外壳唯一 rAF 的 tick(now) 里
subs.update(dt);
```

- `subtitle({style,text,life,screenPos|worldPos,id,delay,tone,overrides})` 保留契约 §4 的毫秒语义（`life` 不传/0 用
  风格默认：hei 1.8s / song 3.6s）；两处旧调用点（消息协议 / dev 控制台）无需改。
- **无描边/无阴影/无缩放回弹**（用户硬指令）：核心 v1.1.0 移除 stroke/textShadow，只做位移 + 淡入淡出。
- **明度自适应**：`subs.setLumaSampler(() => state.current==='act1' ? 0.72 : 0.18)`——act1 亮底走深墨字，
  act2/3 暗底走浅字；外壳在 iframe 之上，**hei 强制 `overrides:{render:'alpha'}`**（multiply 无法跨文档混合）。
- 同 id 重发替换旧行、`subs.remove(id)` 单行移除、`clearSubtitles()` 全清；`STYLES` 的 `hei/song` 数值**不在外壳侧改**。
- 世界坐标：将来三幕给统一相机矩阵后 `subs.setProject(fn)`；现在 act2-focus 用 `screenPos` + `tone:'light'`。
- 层序保证转场纯色会吞掉字幕（`#wash z=30 > #subtitle z=20`），契约 §2。
- 验收：`shell/tools/verify-subtitles.mjs`（**14/14**）——同一画面里第一幕 hei（场景内）与外壳 song 同框，
  断言两边逐帧变化、同 id 不叠行、层序正确、**无描边/无阴影**、亮底深字（luma 0.08）/暗底浅字（act2 auto luma 0.97）；
  截图 `19-subtitles-frame.png`（暗底同框）、`19b-subtitles-bright.png`（亮底深字）、`19c-subtitles-dark.png`（act2 暗底浅字）。

---

## 外壳注入到场景的样式（运行时，不改 `scenes/**`）

三幕还没接消息协议，v1 有两处必须由外壳补：统一光标、藏掉场景调试 HUD。
做法是 iframe load 后**同源注入 `<style>`**（不修改任何场景文件）：

| 作用域 | 注入内容 | 原因 / 将来怎么撤 |
| --- | --- | --- |
| 所有幕 | `html,body,body *{cursor:none !important}` | 全局唯一白色圆环。dev 面板「圆环 开/关」会把这个 `<style>.disabled=true`，场景恢复自带光标 |
| act2 | `#hud{display:none !important}` | 藏掉 fps/点数调试 HUD（act2 自己已有 `?hud=0`，等外壳预载队列统一拼参数后改走 URL） |
| act2 | `#prompt{display:none !important}` | 交互桥就绪后接管提示（外壳字幕层渲染宋体 label）；act2 自带 prompt 仅作兜底。桥超时则不注入，保留场景兜底 |
| act3 | `#hud,#fps,#bar{display:none !important}` | 藏掉 viewer 的调试 HUD 与尺寸/散射/漂移/风滑杆；等 act3 支持 `?hidden-ui=1` 后改走 URL |
| act3 | （不加） | `#pick`（选 points.bin）不隐藏——它是 act3 的**就绪探针**，加载完场景自己会 `display:none` |

`?dev=1` 模式下**不注入** HUD 隐藏样式，方便对照场景自己的读数。
场景侧将来加 `?hidden-ui=1`（act2 可用现成的 `?hud=0`）后，外壳应删除对应注入、改为 URL 参数，保持这份清单与场景自报的一致。

---

## 验证 / 验收截图

浏览器验证必须串行 + 限核（GPU 渲染也走 wrapper，避免多条线同时开浏览器）：

```powershell
# 先起测试用 Node 静态服务（另一个窗口）
pwsh -File E:\Integration\_work\tools\serve-tests.ps1 -Port 8134

# 三幕接力 + 黑白转场 + 光球跨幕 + 圆环（全套截图）
pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name shell `
  -Command "node E:\Integration\shell\tools\verify-shell.mjs"

# 只跑 dev 控制台按钮回归（冷启动唯一启动层/切幕/黑白场/光球/圆环/字幕 + 参数透传 + ctxlost 计数）
pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name shell `
  -Command "node E:\Integration\shell\tools\verify-devconsole.mjs"

# act1 独立运行回归（双击 index.html 仍能看到「点击进入」；外壳注入不落到独立路径）
pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name shell `
  -Command "node E:\Integration\shell\tools\verify-act1-standalone.mjs"

# 剧情驱动三幕接力（真实 act1 postMessage；?auto=1&dev=0）
pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name shell `
  -Command "node E:\Integration\shell\tools\verify-story.mjs"

# 常驻门禁：auto=1 / auto=0 / 忙时排队 / end 黑场（模拟消息，不依赖 act1）
pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name shell `
  -Command "node E:\Integration\shell\tools\verify-auto.mjs"

# 两套字幕同框对比（第一幕 hei vs 外壳 song；同一张 STYLES/逐帧驱动）
pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name shell `
  -Command "node E:\Integration\shell\tools\verify-subtitles.mjs"

# 相机页外壳链路（模拟 act2 事件：取景框/快门转发/shot/whiteout/exit 硬切 act3/照片中转）
pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name shell `
  -Command "node E:\Integration\shell\tools\verify-camera.mjs"

# 相机页真实链路（act2 ?camera=1：真实 camera-enter/screenRect/快门/shot 照片）
pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name shell `
  -Command "node E:\Integration\shell\tools\verify-camera-live.mjs"

# act2 预检（10s，必须在 fullflow 之前；act2 边改边存时会立刻报“当前不可用”）
pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name shell -TimeoutSec 150 `
  -Command "node E:\Integration\shell\tools\verify-act2-preflight.mjs"

# 全片 E2E（交付前最后一道验收；真交互/真实场景事件，不模拟协议）
pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name shell -TimeoutSec 600 -MaxWaitSec 1500 `
  -Command "node E:\Integration\shell\tools\verify-fullflow.mjs"

# 真实音频素材（10 个 ogg；判据：10/10 decode + 每层 kind='buffer'）
pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name shell `
  -Command "node E:\Integration\shell\tools\verify-audio.mjs"

# 光球动效（飞行×1.7、去回弹、pulse no-op、淡入淡出变慢）
pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name shell `
  -Command "node E:\Integration\shell\tools\verify-orb.mjs"
```

**回归矩阵（交付用）**

| 脚本 | 覆盖 | 当前结果 |
| --- | --- | --- |
| `shell/tools/verify-act2-preflight.mjs` | **10s act2 预检**：pageerror=0 + `window.__act2.interact/stage` 稳定钩子；失败立刻报“act2 当前不可用（可能正在改）”，避免 fullflow 白等 | **PASS**（写 `verify-act2-preflight.json`） |
| `shell/tools/verify-fullflow.mjs` | 冷启动（单启动层/一次点击）→ act1 **时间驱动 3 段过场 + 走进任意楼梯触发 trip**（新契约 battery<=1 && isOnStairs）→ act2 入场门禁/交互 → 充电/相机页/真实快门 → act2-whiteout/camera-exit → act3 照片显示/键盘输入/标题/end → 黑场 → 重开 | **34/34 PASS**（`D7EF1988`，640×360 **53.4s**；最终版待 U30 落地后重跑） |
| `shell/tools/verify-fullflow.mjs` `SHELL_WALK=1` | **真实输入**走第一幕：不传送，`W`+虚拟转向，纯跟 `beacon.walkPath`（**1.2m** lookahead，不 side-step/不补路）；记录 player/orb 序列 | **37/37 PASS**（`D7EF1988`：trip **14.8s**、stuck **0**、path **17m**、maxBehind **0.0m**；`verify-fullflow-walk.json`） |
| `shell/tools/verify-camera-live.mjs` | `?camera=1` 真实取景框/呼吸/快门/照片 | **7/7** |
| `shell/tools/verify-camera.mjs` | 相机 UI 模拟事件兜底（whiteout/exit 硬切/照片中转） | **14/14** |
| `shell/tools/verify-pointerlock.mjs` | 外壳 iframe pointer-lock：allow 含 pointer-lock、点击后 locked、鼠标上移 pitch 变化；写 `verify-pointerlock.json` | **PASS**（deltaPitch 0.677） |
| `shell/tools/verify-devconsole.mjs` | dev 控制台 38 项（冷启动唯一启动层/切幕/黑白场/光球/字幕/音频/交互桥/cursor/**空 label 不回退 id**/**audio name→id、photo dataUrl→dataURL 兼容别名**） | **38/38** |
| `shell/tools/verify-act1-standalone.mjs` | act1 独立运行：#start 可见可点、无外壳注入、点击后剧情开始 | **5/5** |
| `shell/tools/verify-auto.mjs` | auto=1/auto=0/忙时排队/end 黑场/ctxlost 门禁 | **11/11** |
| `shell/tools/verify-subtitles.mjs` | 两套字幕同框（core 1.1.0：无描边/明度自适应/降速） | **14/14** |
| `shell/tools/verify-audio.mjs` | 10 个真实 ogg：decode/三张床/十个 id 逐一 buffer + 第二幕 TEMP_MAP 4 层床/吃面音/无程序化 + **U9 链路 RMS 0.7–1.4** + **U-PAN 左/中/右与 setPan** | **39/39** |
| `shell/tools/verify-orb.mjs` | 光球飞行×1.7/无回弹/pulse no-op/淡入淡出变慢 | **6/6** |

- 默认 **640×360 + 真 GPU**（`--use-angle=d3d11 --enable-gpu --disable-gpu-sandbox`）；
  无独显机器可 `GPU=swiftshader` 回退（CPU 会打满，必须走 wrapper 限核）。
- 两个脚本都会在页面里自检 `WEBGL_debug_renderer_info`：d3d11 模式下 renderer 不含 `NVIDIA` 会打印警告并写进报告，防静默回退集显。
- 依赖 `playwright-core` 装在仓库外，解析顺序见 `tools/_playwright.mjs` 头注释。
- `verify-shell.mjs` 产出 `shell/screenshots/00..13` + `shell/verify-report.json`；
  `verify-devconsole.mjs` 产出 `14-devconsole.png` + `shell/verify-devconsole.json`；
  `verify-auto.mjs` 产出 `15-auto-end-black.png` + `shell/verify-auto.json`；
  `verify-story.mjs` 产出 `16-story-act1.png / 17-story-black.png / 18-story-act2.png` + `shell/verify-story.json`（含 act1 build md5、sceneStats、testCalls）。
- 两个报告都带 **`contextLoss`**（加载→activate 期间必须 `total=0`）、**`sceneUrls`**（确认 `?glass=0` 等透传生效）、
  **`audio`**（总线状态/活动节点）与 **`preload`**（命中率 `hitRate`、每次转场 `last={hit,waitMs}`）；
  `verify-devconsole` 还会断言「act1 URL 含 glass=0、act2 URL 含 hud=0」以及音频总线「环境床 / UI 音 / 全停」。
- `verify-story.mjs` 的报告额外写：`build`（act1 产物 size/mtime/md5）、`sceneStats`（含归一化后的 duration/hold）、
  `testCalls`（测试脚本调 `Shell.go/flash/endShow` 的次数，必须为 0）、`preloadBefore/preload`（预载命中）、`audio`（切幕后的 act）。
- 外壳 iframe 里是**真实三幕**，一次截图等于同时跑 act1 WebGL + act2 点云，所以只截静态帧、不录帧，结束必 `close()`。

`shell/screenshots/`（最近一轮：**640×360**、Chrome headless + ANGLE/D3D11、renderer 自检 NVIDIA RTX 5060；
**报告规矩**：每份验收报告必须带 `build.md5`，同一轮验收尽量同 build；默认/WALK 分文件：
`verify-fullflow.json` / `verify-fullflow-walk.json`，pointerlock 写 `verify-pointerlock.json`，devconsole 写 `verify-devconsole.json`。
**冒烟规矩**：只断言 `pageerror 0` 不够——必须同时验证引擎在跑（`__TEST.frames` 在 1.5s 内增长 >20）；
本项目的坏版本曾出现「每帧抛错但页面无 pageerror、rAF 已死」的静默失败。
**画面规矩**：截图验收必须扫描画面里有没有调试文本（对象名/id/坐标/帧率）；`a || b` 兜底要问「b 能不能给用户看」——
act2 focus 字幕只显示 `label`，空 label 不弹字幕，**禁止回退到 `id`**（曾把 `npc_walk_01` 画上屏）。
**`a || b` 兜底速查**：写之前先问「b 能不能给用户看」——

| 兜底类型 | 能不能给用户看 | 说明 |
|---|---|---|
| `label \|\| id` | ❌ | id 是内部标识（`npc_walk_01`） |
| `name \|\| '未命名'` | ⚠️ | 看情况；中文占位通常可以，英文类型名不行 |
| `value \|\| 0` | ✅ | 数值兜底通常安全 |
| `text \|\| ''` | ✅ | 空串就是“不显示” |

**跨 frame 监听规矩**：跨 iframe 的事件（如 act3 收 photo）必须在 `page.addInitScript` 里、frame 创建时就挂；
等 iframe ready 后再挂会漏掉 preload 阶段已转发的事件（曾导致 `act3Received=null` 假失败）。
2026-11-16 17:10 窗口（canonical `A0361AC7`；楼梯放松阈值下移 + stairsMix 无条件更新）：
- 默认 fullflow **35/35 PASS，49.6s**；WALK=1 **38/38 PASS，61.1s**（trip 18.5s、stuck=0、path=28m、maxBehind=0）
- 手机两 bug 修复未影响默认过场/手机点击链路；WALK 与 3B986 一致（18.5s/28m）
- 两份报告同 build `A0361AC7A4055BEADB6E0DE43BFA9CA9`，`contended=false`
2026-11-14 17:30 窗口（canonical `3B986A61`；isOnStairs 楼梯井 bbox + 手机两 bug 修复）：
- 默认 fullflow **35/35 PASS，50.3s**；WALK=1 **38/38 PASS，62.1s**（trip **18.5s**、stuck=0、path **28.7m**、maxBehind=0）
- WALK 比上一版走得更远（14.0s/17m → 18.5s/28.7m），符合“isOnStairs 收到楼梯井 bbox 后走廊不再判楼梯”的预期，仍全绿
- 两份报告同 build `3B986A61F900B2F491CE2B3C1E16CCDA`，`contended=false`
2026-11-14 16:35 窗口（canonical `550C9309`；手机判定改纯函数模型）：
- 默认 fullflow **35/35 PASS，50.3s**（34 + 新增 end 2s 仍黑）；WALK=1 **38/38 PASS，57.0s**（37 + 同一检查；trip 14.0s、stuck=0、path=17m、maxBehind=0）
- 两份报告同 build `550C9309CDAC28847F8C1C35737852AC`，`contended=false`
- act3 截图链路、字幕、结束黑场均正常；手机 UI 判定替换未影响默认过场/交互/WALK
2026-11-14 14:35 窗口（canonical `65A99DE7`；楼梯可见度 + 光球楼梯照明 + topo 只建真实楼梯）：
- 默认 fullflow **34/34 PASS，48.9s**；WALK=1 **37/37 PASS，55.8s**（trip 14.0s、stuck=0、path=17m、maxBehind=0）
- 两份报告同 build `65A99DE7E1064A7B491061958AD9F336`，`contended=false`
- 光球 SpotLight 增强 / 楼梯踏面材质 / topo 收窄均未影响默认链路与 WALK
2026-11-14 13:45 窗口（canonical `C56FD951`；光球 6s 兜底 + 手机上下文曲线，用户试玩版）：
- 默认 fullflow **34/34 PASS，49.1s**；WALK=1 **37/37 PASS，56.0s**（trip 14.0s、stuck=0、path=17m、maxBehind=0）
- 两份报告同 build `C56FD951B0B3312BCF9B79AF658144B6`，`contended=false`
- 光球选路改动未影响 WALK；手机上下文曲线未影响默认过场/交互
2026-11-14 11:15 窗口（canonical `EBCDDA04`；手机脱扣提速 + orb-presence 判据修正，最终验收版）：
- 默认 fullflow **34/34 PASS，52.3s**；WALK=1 **37/37 PASS，59.3s**（trip 14.1s、stuck=0、path=18m、maxBehind=0）
- 两份报告同 build `EBCDDA04C1BD9617873C1362B38F489E`，`contended=false` / `timingReliable=true`
- 本版只改手机 `armed` 过渡限速 + `orb-presence` 测试判据；preflight/audio/devconsole/pointerlock 沿用 D21A 全绿结果
2026-11-14 10:55 窗口（canonical `D21A7D0B`；U29/U29b/U30 最终验证）：
- act2 预检 **PASS**（act2Main `5ED6DBBE`，pageerror=0 + `__act2.interact/stage`）
- 默认 fullflow **34/34 PASS，53.2s**；WALK=1 **37/37 PASS，59.1s**（trip 14.1s、stuck=0、path=17m、maxBehind=0）
- audio **39/39**（含 pan）、devconsole **36/36**、pointerlock **PASS**（deltaPitch 0.193）
- 六份报告均绑 act1 `D21A7D0B8060934571BFFA02CB8D8799`（preflight 另记 act2Main），全部 `chrome baseline=0` / 无 CONTENDED
2026-11-14 10:20 窗口（canonical `D7EF1988`；音频 pan + 同 build 回归）：
- 默认 fullflow **34/34 PASS，53.4s**；WALK=1 **37/37 PASS，61.3s**（trip 14.8s、stuck=0、path=17m、maxBehind=0）
- `verify-audio` **39/39**（新增 U-PAN：-1/0/+1 声道 + setPan 动态），`contended=false`
- 报告：`verify-fullflow.json` / `verify-fullflow-walk.json` / `verify-audio.json` 同 build `D7EF19886950C7DE2DEFC0071853D930`
2026-11-14 09:50 窗口（canonical `F14DD658`；字幕 id 泄漏修复）：
- 默认 fullflow **34/34 PASS，52.5s**；devconsole **36/36**（新增「空 label 不回退 id」断言）
- `verify-fullflow.json` / `verify-devconsole.json` 同 build `F14DD6589B4A37BEEA646A9C0FD30515`，`contended=false`
- 人工扫描 `05b-act2-entry-done.png` / `07-act2-camera.png`：只有用户提示（锁定视角/取景/快门），无对象 id/坐标/帧率
2026-11-14 01:45 窗口（canonical `063B4305`；工作区回滚重建 + 冒烟升级）：
- 默认 fullflow **34/34 PASS，49.0s**；WALK=1 **37/37 PASS，57.2s**（trip 15.0s、stuck=0、path=17m、maxBehind=0）
- 两份报告同 build `063B4305528D89D7EC5DFCAC192E627F`，`contended=false`
2026-11-14 01:15 窗口（canonical `DF282E05`；walkPath 修复 + pointerlock json）：
- 默认 fullflow **34/34 PASS，50.9s**；WALK=1 **37/37 PASS，63.7s**（trip 15.3s、stuck=0、path=17m、maxBehind=0）
- pointerlock **PASS**（locked=true，deltaPitch=0.677）；devconsole **35/35**
- 全部 `chrome baseline=0` / `contended=false`；四份报告同 build `DF282E05DBE103FF55274F83F8E57ADF`
2026-11-13 21:50 窗口（canonical `A84732A5`；U8/U9 + 首开计时审计）：
- 默认 fullflow **34/34 PASS，51.3s**；冷首跑 act1 ready **5.0–6.8s**（3 次：5.0/6.8/5.9），热启动 1.6s；
  拆段：click→iframe **0.43s**、act1 DCL **2.16s**、`__READY` **3.50s**、first rAF **0.79s**、shell ready **4.39s**；
  world 44 chunks gen 73.6ms、ready 时 pending=0 → **topo 不在关键路径**，13s 是冷启动/多测试争用离群。
- **报告分离**：默认写 `shell/verify-fullflow.json`，`SHELL_WALK=1` 写 `shell/verify-fullflow-walk.json`（不再互相覆盖）。
- **争用标记**：`run-browser-test.ps1` 拿到锁后若 chrome>4，打印 `CONTENDED` 并设 `DSH_CHROME_COUNT`；
  fullflow 报告写 `contended/chromeBaseline/timingReliable`，计时类数字标不可信。
- `_work/tools/browser-lock.ps1` 已注明：**任何起 chrome 的测试（含各幕自己的脚本）都必须先 acquire 锁**。
2026-11-13 21:05 窗口（canonical `4C9E8E19`；U8 启动层 / U9 响度）：
默认 fullflow **34/34 PASS（48.7s）**、dev console **35/35**、音频 **34/34**；
- U8：act1 起始层在 iframe **load 事件即注入**隐藏（不再等 activate），外壳起始页直到 act1 activate 后才淡出；冷启动只看到一层，`elementFromPoint=#enterBtn`、act1 `#start=display:none`。
- U9：master/bus 全 unity（原 master 0.75 × ambient 0.42 × 床 0.42 ≈ -17.6dB），加 limiter；10 个素材链路 RMS 比 0.7–1.4。
- 同 canonical 回归：**WALK=1 37/37 PASS（56.5s；trip 14.3s、stuck=0、path=18m、maxBehind=0）**、ctxloss=0 / shellErrors=0。
2026-11-13 12:35 窗口（canonical `C7B4E4D7`；walkPath 按 0.8m 密化）：
**默认 fullflow 34/34 PASS（49.2s）**、**WALK=1 37/37 PASS（57.4s）**；WALK 关键指标：
trip 16.1s、stuckEvents=0、path=18m、maxBehind=0.0m；ctxloss=0 / shellErrors=0 / 无 loading UI。
2026-11-13 12:20 窗口（canonical `6A7B94ED`）：默认 34/34（50.9s）；WALK 红（门洞斜切，已修）。
2026-11-13 10:30 窗口（canonical `CF879589`；旧走位）：默认 34/34 PASS（49.2s）。
2026-11-13 01:40 窗口（canonical `6ADCF792`；旧走位）：dev console **35/35**、字幕 **14/14**、音频 **22/22**、光球 **6/6**、act1 独立 **5/5**、
全片 E2E **34/34 PASS × 2**（640×360 **54.4s** / 1280×720 **55.4s**），全套 0 外壳错误：

> act1 canonical 现为 `7,665,491 B / md5 A0361AC7A4055BEADB6E0DE43BFA9CA9`（2026-11-16 16:59；楼梯放松阈值下移 + stairsMix 修复，试玩版）；
> 报告 `build` 字段记录当次实际值；外壳行为与 act1 构建无关，Lead 下发 canonical 时以最新 md5 为准。

| 文件 | 内容 |
| --- | --- |
| `00-startcard.png` | 外壳起始页 |
| `01-act1.png` | 外壳进入第一幕（act1 自己的「点击进入」） |
| `02-act1-playing.png` | 第一幕播放（抬头 + 手机 QQ 界面） |
| `03-orb-demo-act1.png` | 光球自带动画 demo（第一幕内） |
| `04-orb-act1.png` | 跨幕 demo：光球在第一幕 |
| `05-orb-into-black.png` | 光球飞向黑场，wash 盖下来 |
| `06-black-hold-orb.png` | 黑场纯色，光球在黑暗里重新亮起 |
| `07-act2-orb-reveal.png` | 第二幕从黑里揭开，光球连续存在 |
| `08-act2.png` | 第二幕（光球已离开） |
| `09-white.png` | 白场（第二幕 → 第三幕） |
| `10-act3.png` | 第三幕 |
| `11-cursor-act2.png` | 圆环光标局部（act2） |
| `12-cursor-act3.png` | 圆环光标局部（act3） |
| `13-end-black.png` | 黑场结束 |
| `14-devconsole.png` | dev 控制台（含 act2 交互桥/音频/preload 状态）+ 光球 |
| `27-act1-standalone-start.png` / `27-act1-standalone-playing.png` | act1 独立运行：「点击进入」可见可点；点击后剧情开始（无外壳注入） |
| `15-auto-end-black.png` | auto 门禁：模拟 transition 排队 + end 后黑场收尾 |
| `16-story-act1.png` | 剧情驱动：真实 act1（未触发 trip 前） |
| `17-story-black.png` | 剧情驱动：act1 自己 postMessage 后外壳起黑场 |
| `18-story-act2.png` | 剧情驱动：黑场里加载/激活 act2 后揭开 |
| `19-subtitles-frame.png` | 两套字幕同框：场景内 hei 黑体 + 外壳层 song 宋体（同一份 core/STYLES） |
| `19b-subtitles-bright.png` | 新版字幕：亮底自动深墨字（无描边/无阴影） |
| `19c-subtitles-dark.png` | 新版字幕：act2 暗底 auto 浅色字（无描边/无阴影） |
| `20-camera-ui.png` | 相机页外壳 UI：取景框/网格/快门（模拟事件，验对齐/呼吸/快门转发） |
| `21-camera-live.png` | 相机页真实链路：act2 `?camera=1` 的白机身+屏幕取景+外壳框对齐（真实 act2-shot ≈97KB） |
| `22-camera-whiteout.png` | 全片 E2E（1280×720）：真实 `act2-camera-exit` 后外壳白场过渡（wash white） |
| `23-act3-photo.png` | 全片 E2E（1280×720）：act3 手机屏幕显示 act2 拍的照片（src=data:image/jpeg，长度一致） |
| `24-audio.png` | 真实音频：10/10 ogg 接入后的第一幕（ambient 三床真实 buffer） |
| `26-audio-act2.png` | 第二幕 TEMP_MAP：street/kitchen/voices/music 四层临时床（真实素材到后替换） |
| `25-orb-slow.png` | 光球新动效：飞行×1.7/无回弹/pulse no-op、淡入淡出变慢 |
| `fullflow/00..15` | 全片 E2E 每一步截图（act1/trip/黑场/act2/充电/相机/快门/白场/act3/打字/标题/end/重开） |

> 截图里的场景问题（act2 场景自带的 `E 吃面` 提示 / act1 场景自带的进入按钮 等）属于 `scenes/**`，外壳不修；
> act2 的桌面已由 act2-visual 换成白桌，外壳只在展示模式注入上面那张清单里的样式。
