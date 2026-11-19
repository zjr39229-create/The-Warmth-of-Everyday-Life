# 第一幕重构 · 架构与模块契约 v2

> 本文件是**新第一幕的唯一架构契约**。所有参与者（Lead / 队友）只按这里的接口协作；
> 改接口必须先改本文件并通知 Lead。
> 目标：消除长期补丁导致的"多真相源 / 状态泄漏 / 等待无超时"三类结构性问题，
> 同时保留现有被用户认可的视觉资产（白模教学楼、K100 手机 DOM 屏、后期管线、光球 sprite 观感）。

---

## 0. 四条不变量（任何实现都必须满足）

1. **时间是唯一剧情控制器**：一切剧情事件/画面曲线都是 `core/clock.js` 的纯函数；
   `ShowClock.seek(t)` 之后整个画面可确定性地重建。禁止用"玩家位置"作为剧情推进条件
   （唯一例外：t≥120s 且玩家开始下楼梯 → 摔倒）。
2. **单一真相源 + 单一裁决点**：可见性/开关/状态类量每帧只有一个写入口；
   入口模块只改数据，不改最终状态。跨模块禁止直接改别人的内部字段。
3. **每帧必须收敛的量，必须在任何 early-return 之前更新**（平滑量、看门狗、计时器、stairsMix）。
4. **没有等待无超时**：任何"等条件"必须有超时/降级路径；任何状态必须可从任意帧恢复，
   `seek()` 必须能重建任一时刻的状态。

---

## 1. 目录与所有权（写作用域）

```
src/
  core/            [Lead]      math.js clock.js rng.js events.js
  app/             [Lead]      app.js quality.js（quality 与 render-visual 共同约定，见 §7）
  show/            [Lead]      scenario.js director.js camera.js
  input.js player.js env.js config.js ui.js props/clock.js   [Lead]
  world/
    topo.js layout.js generator.js stream.js kit.js corridor.js rooms.js
    stair.js special.js props.js corridor_props.js           [world-guidance]
    guidance.js lampRig.js                                   [world-guidance]
    orb.js orbRoute.js orbLogic.js orbGuide.js               [orb]
  render/
    engine.js post.js fog.js sky.js particles.js profiler.js [render-visual]
    postfx/*.js                                              [render-visual]
    orbOverlay.js（新增：光球后置绘制，不被 DOF 糊）          [orb]
  phone/
    device.js（原 PhoneLayer） screen.js（原 ScreenOverlay）  [phone-visual]
    GlassGlare.js ScreenCursor.js page.html phone/ui/**      [phone-visual]
    control.js（新：交互唯一模型） messages.js               [phone-logic]
    phone/ui/content.js（文案）                              [phone-visual]
    outro.js                                                 [trip-cinematic]
  actors/
    pedestrians.js（原 shadows） index.js                    [actors-show]
    impact.js（新：撞人镜头/手机/字幕编排）                    [actors-show]
    subtitles.js（新：#subs 层） ui/lines.js shadowTex.js luma.js  [actors-show]
    trip.js                                                  [trip-cinematic]
  audio/            [audio]    engine.js sfx.js ambience.js music.js
  assets/k100.glb  [只读资产]
test/
  unit/**   各模块作者（每个文件归作者）
  e2e/**, perf/**, _browser.mjs, lib  [qa-perf]
docs/       本文件 + ACT1-DESIGN-v2.md（Lead） + PERF.md（qa-perf）
```

构建产物 `index.html` **只有 Lead 构建**；队友用 `.tmp/build-preview.mjs --out=.tmp/<名字>.html` 构建自己的预览。

---

## 2. 一帧的顺序（app.js 唯一 rAF）

```
dt = clamp((now-last)/1000, 0, 0.1)
clock.update(now)                       // 纯推进；seek 由测试调用
phoneControl.preUpdate(dt)              // 由 pitch/光标/上下文算 camShare（给 player）
player.update(dt, input, camShare)      // 物理 + 视角（player 不再自己吞鼠标）
phoneControl.postUpdate(dt, player)     // pitch → phoneIn / 姿态 / 清晰度 / DOF 参数
world.update(player.pos)                // 流式加载（预算内）
director.update(dt)                     // 时间轴：消息 / 过场 / env+post 参数 / 摔倒判定
orb.update(dt, { player, clock, seen })
guidance.update(dt, { player, path: orb.path })
pedestrians.update(dt, ctx)             // 行人模拟 + 碰撞检测 → impact 事件
camera.update(dt)                       // 手持/呼吸叠加由 player 负责；这里是撞人抖动 + 绊倒接管
trip.update(dt)                         // 若 trip.active：完全接管相机
subtitles.update(dt)                    // 用本帧最终相机投影
audio.update(dt, ctx)
engine.syncLighting(...) / lamps / sky / dust
post.render(scene, camera, dt, engine)  // 内含 quality tier 参数
phone.render(); screen.update()
quality.update(dt, stats)               // 帧时间监测 → tier 调整
```

约束：
- `player.update` 只做玩家物理与基础视角；**镜头演出偏移（撞人/绊倒）由 camera/trip 在之后叠加**。
- `director.update` 之后，本帧所有"剧情状态"已确定；其他模块只读不写。
- 任何模块抛异常不得中断 rAF：app 层 try/catch 隔离并记录 `errorCount`。

---

## 3. ShowClock（core/clock.js）

```js
new ShowClock({ duration: 120 })
clock.start(now?) / clock.pause() / clock.resume()
clock.seek(tSeconds)          // ★ 测试/调试：跳到 t，后续按真实时间继续
clock.update(now)             // 每帧调用；到 120 钉住
clock.t / clock.progress / clock.battery / clock.sunT / clock.clockText
clock.drained                 // t>=120
```
纯函数导出：`batteryAt(t)`, `sunTAt(t)`, `clockTextAt(t)`, `cutsceneIndexAt(t)`, `progressAt(t)`, `isDrained(t)`。

**判据**：`batteryAt(0)=21`、`batteryAt(60)=11`、`batteryAt(120)=1`、`batteryAt(200)=1`；
`sunTAt(0)=0.30`、`sunTAt(120)=0.17`；`clockTextAt(0)='18:30'`、`clockTextAt(120)='20:30'`。

---

## 4. Scenario / Director（show/）

`show/scenario.js` 是**纯数据**（无 import 副作用）：时间轴、三段过场内容、消息计划、
撞人台词池、光球/音效 cue 时刻。文案仍以 `phone/ui/content.js` 为唯一中文来源，scenario 只引用 id。

```js
// scenario.js
export const SCENARIO = {
  cutscenes: [
    { at: 10, group: 'f1', lines: ['f1-1', 'f1-2'], cue: { orb: 'appear', audio: 'notify' } },
    { at: 45, group: 'f1', lines: ['f1-3'],             cue: { audio: 'notify' } },
    { at: 85, group: 'f1', lines: ['f1-4', 'f1-5', 'f1-6'], cue: { audio: 'notify' } },
  ],
  noiseEvery: [ [0, 30, 22], [30, 90, 16], [90, 120, 12] ], // [t0,t1,间隔秒]
  maxMessages: 13,
};
```

```js
// director.js —— 叙事/演出的唯一裁决点（无 THREE 依赖，可 node 测试）
new Director({ clock, scenario, parts: {
  messages, phone, orb, guidance, env, post, player, input, camera, subtitles, audio, world, trip,
} })
director.begin()                  // 点「进入」后调用（clock.start）
director.update(dt)               // 见 §2 顺序
director.seek(t)                  // 调试：clock.seek + 消息/过场状态确定性重建 + 通知各 part
director.phase                    // 'intro' | 'run' | 'trip' | 'end'
director.beatIndex               // -1 / 0 / 1 / 2（已过过的过场段数-1）
director.snapshot()               // 可序列化状态（测试断言用）
```
Director 负责：①消息调度（过场剧情消息 + 噪声消息，去重/上限）；②三段过场 cue；
③把 clock 派生成 env/post/focus/audio 参数；④t≥120 时检测"玩家正在下楼梯"→ `trip.begin()`；
⑤把 orb/guidance 接线（orb 是引路者，guidance 用 orb 的 route 点灯）。
**不再有**：fixed BEATS 坐标、`_atBeacon`、"等玩家走到光球"、电量驱动的自动快走/自动摔倒。

---

## 5. PhoneControl（phone/control.js）—— 交互唯一模型

纯函数部分（node 可测）：
```js
export const PHONE = {
  // round2（2026-11-17 必修 2）：不对称曲线。open 曲线：低头灵敏起；hold 安全带：抬起后保持满。
  flat:   { start: deg(-8), full: deg(-30), hold: deg(-12), release: deg(0), camFloor: 0.50 },
  stairs: { start: deg(-46), full: deg(-68), hold: deg(-50), release: deg(-38), camFloor: 0.70 },
  stairsShift: deg(-38),   // 楼梯窗口 = 平地整体下移
};
export function phoneInAt(pitch, stairsMix)       // 打开曲线（低头起步，纯函数）
export function phoneInHoldAt(pitch, stairsMix)   // 安全带/释放曲线（抬起后保持到 hold）
export function camShareAt(phoneIn, stairsMix, cursorLift) // {x,y}；**y = max(1-phoneIn, cursorLift)，无 floor**
export function cursorClamp(cursor, rect)
export function gazePullPitchAt(stairsMix)        // flat -35° / stairs -73°（raise≥0.9）
export function gazePullTarget(holdSec, stairsMix) // 总时长 1.2–1.8s，冷却 1.2s
```
类接口：
```js
new PhoneControl({ player, input, phone, messages, world, win, doc })
control.preUpdate(dt)            // → control.camShare {x,y}（player.update 用）+ 唯一鼠标拆分点
control.postUpdate(dt, player)   // → phoneIn 唯一裁决点（状态化不对称）/ pose / clarity / DOF / 光标
control.applySnapshot(phone)     // 把 phoneIn 等写给手机视觉层（唯一写入口）
control.seek(t)                  // 调试：清空平滑状态（phoneIn 用确定性瞬时解）
control.snapshot()               // {phoneIn, camShare, cursorMode, stairsMix, raised, handheld, pullTargetPitch, …}
```
规则（第二轮更新，用户必修 1/2/4）：
- 打开曲线：平地 `pitch<=-8°` 起手机渐显、`-30°` 完全居中；楼梯整体下移（start/full = -46/-68）；
- **不对称操作安全带**：完全抬起后 `pitch<=hold`（flat -12°/stairs -50°）保持 `phoneIn=1`；`hold→release`（0°/-38°）平滑关闭；越过 release 后快速放下（τ≈0.085s，不拖沓）。开 τ≈0.125s / 安全带内回落 τ≈0.22s；
- **垂直鼠标份额光标优先**：手机抬起期间 `camShareY = max(1-phoneIn, cursorLift)`（去掉 0.5/0.7 floor）→ 移动虚拟光标操作屏幕（含顶半屏）几乎不改变 pitch；"抬头放下手机"的路径 = 光标推到屏幕顶部（cursorLift→1，相机拿全份额）→ 继续上推；
- 光标在屏幕顶部区域继续上推 → 抬头；其他区域移动不改变 pitch（<1°）；
- 新消息 → 1.2–1.8s 阻尼拉回（attack 0.22s → plateau → release，目标 flat -35°/stairs -73° = raise≥0.9；冷却 1.2s、不锁输入、鼠标可抵抗）；
- 楼梯上手机右偏 22°（大小契约；**视觉朝向由 device 映射为"朝画面中心"，见 §15.4**），抬头低头不构成升降动画；清晰度由"是否静止"决定；
- 全程 pointer lock + 自绘 1px 圆环 + DOM 事件桥（合成 pointer/click、吞真实 pointer）；
  **`body.phone-handheld` 唯一写者 = 本模块**（bridge active = locked && cursorMode==='screen' && cursorAlpha>0.2；锁丢失/dispose 立即移除）——page.html 靠它打开 `.so-ui{pointer-events:auto}`，否则点击全废（必修 1 根因）；
- **删除**：Q/E、liftAcc/armed/CTX_TABLE/hardLock/lookOverride 泄漏看门狗、legacy 路径。
- 所有平滑量容错：NaN/Infinity 归零；`seek()` 必须重建同样的快照。

---

## 6. Orb / Guidance

```js
// world/orb.js（[orb]）
new Orb({ scene, world, player, camera })
orb.spawnAhead(player) / orb.hide() / orb.reseatTo(player) / orb.hold(dur,'hold'|'sink')
orb.update(dt, { player, clock, camera, seen })
orb.path            // [{cx,f,x,y,z,...}] 当前程序化路线（每帧只读）
orb.pos             // THREE.Vector3（只读派生；外部写入被忽略）
orb.state           // 'WAIT_SEEN'|'FLY'|'IDLE_WAIT'|'LOOK_BACK'|'PATIENT'|'RETURN'|'HIDDEN'
orb.walkPath        // ≤1.2m 采样且可走（WALK e2e 导航用；与物理 pos 允差 ≤0.8m）
orb.snapshot()      // 测试断言用（occlusion/motion/presence/segments/route/...）
orb.setOcclusionEnabled(bool)   // 调试 A/B：视线遮挡 probe 开关
```
- 路径 = `topo.walkNodes` 从玩家节点向前 + 遇楼梯下行，**持续生成、无终点**；
- round2（优化 6）**物理漂浮**：ghost=corner-safe 路线点，pos=速度/加速度积分体（加速度限幅 6m/s²、速度上限 4.6m/s、转角减速、软切线、单帧硬上限 0.45m）+ 等待态 Lissajous 微浮；方向变化连续圆滑（旧"直角拐弯/一走一停"已消除）；
- AI：等待/`LOOK_BACK`/`PATIENT`（升高 15cm、亮度 ×0.75）保持；round2 新增 **`RETURN`**：PATIENT 3s 或掉头 dir-flip → 沿历史链物理飞回玩家前方 ~5m → `WAIT_SEEN`（会等、会回来找、被看见飞走、掉队回飞）；
- 不穿墙（沿走廊中心线/楼梯节点，路线离墙 ≥0.8m），无瞬移（单帧位移上限），无 A→B→A 横跳；
- 是场景**唯一实时投影光源**：SpotLight（castShadow）+ sprite 辉光 + 光斑贴图；
- round2（必修 5）**遮挡**：`render/orbOverlay.js` 深度遮挡 `uOcclude=0`（旧 0.12 隔墙微光已按用户要求废除）+ Orb 侧 `world.segmentBlocked` 5 点视线 probe（中心或 ≥2 偏移被挡 → group+SpotLight+overlay 整颗隐藏，0.08s 去抖）；被墙挡时视觉不可见（像素判据证据见 `verify/round2/ws-c/`）。

```js
// world/guidance.js（[world-guidance]）
new Guidance({ world, player, env, rig })
guidance.update(dt, { player, orb, path })   // round2：方向以 orb 为准（数据面）
guidance.setOrb(orb) / bind({ orb })
guidance.setUrgency(0..1)
guidance.snapshot()                     // {route, airWalls, path, lamps, orbDir, seals}
guideState = { active, orbDirX/Z, orbMode, seals:[{x,y,z,r,density}], airWalls, ... } // 只读共享
```
- 原则"想让你去哪，那里的灯就全亮"：round2 改为 **光球飞行方向**为窗口：orb 前视 8m 方向 ±窗口内 fixtures target 1.0→2.2（跨层 1.7×），**反方向 ≤0.1（不亮）**，按 0.3s 平滑转向（app 传 `ctx.orb`）；
- `render/engine.js` 灯池（10 盏 PointLight）读 `guideState.orbDirX/Z` 做方向偏置：反方向 ×0.1 / 正前 ×1.2（`orbDirOk=false` 自动回落 1）；
- 兜底：**体积云封**（round2：非引导方向 6 团 `{x,y,z,r,density}`，由 `render/fog.js` 体积步进渲染成浓重云块/软空气墙）+ 空气墙（只封身后/侧向，绝不贴脸、绝不挡楼梯口；楼梯井内云封清空保台阶可见）；
- 颜色平滑按真实 dt；`seek()` 后可直接重建目标（无历史依赖）。

---

## 7. Render / Quality

- `render/post.js`：保留五段后期（GI / fog / composite / FXAA / autoExposure / DOF / bloom / final）。
  视觉目标：暖白黄昏 → 入夜；低电量起 **降饱和 + 4 档量化 + 视野椭圆收窄 + 暗角/颗粒**；
  镜头语言：轻微桶形畸变/色散、胶片颗粒、bloom 柔光、DOF 跟焦。
  round2 新增：
  ```js
  post.setFinale({ p: 0..1, black: 0..1|bool })  // 终局张力：径向变焦拉丝/色差/暗角收拢/黑幕向心
  post.resetFinale() / post.finaleSnapshot()      // black=1 时像素级全黑；FOV 自适应（dolly zoom 安全）
  post.setOrbOverlay(overlay)                     // orb 后置绘制钩子（DOF 之后、final 之前）
  ```
- `render/fog.js`（round2）：**体积云块**——读 `guideState.seals`（≤6 团 `{x,y,z,r,density}`）做 ray-sphere 裁剪 + 体积步进（tier 10/7/4 步）+ 3D fbm 软边/自阴影/前向散射/夜间灰阶；`?clouds=0` 可关；
- `render/engine.js`（round2）：灯池方向偏置（见 §6）+ 唯一阴影视图与灯池刷新不变；
- `render/quality.js`：性能预算监控 + 自适应质量（唯一裁决点）：
  ```js
  new Quality({ post, engine, phone, renderer })
  quality.update(dt, stats)
  quality.tier           // 0=低 1=中 2=高
  quality.auto           // 默认 true；?quality=N 强制档位
  quality.snapshot()     // {tier, avgMs, p95Ms, fps, gpuMs}
  ```
  阈值：滚动 120 帧平均 > 17.5ms 连续 1.2s → 降档；< 13ms 连续 3s → 升档（带 dwell 防振荡）。
- 目标：1280×720，dGPU，≥55fps（画面中位数 60fps），p99 帧 < 33ms。

---

## 8. Actors / Subtitles / Trip

```js
// actors/pedestrians.js（[actors-show]）
new Pedestrians({ scene, world, player, camera })
pedestrians.update(dt, ctx)          // → 本帧撞击事件 [{ped, anchor, intensity}]
pedestrians.setSpawnEnabled(bool)    // t>66s（电量<10%）后不再生成
pedestrians.fadeAll(sec)
pedestrians.snapshot()               // {count, impacts, nearest}
```
- 灰色模糊人影（adult 高度、低对比、软边），沿走廊两侧对向行走；
- 玩家**移动**且接近速度 >1.5m/s → 撞人；站立不动 60s → 0 撞人（绕行）；
- 撞人不惩罚：只镜头倾斜+弹性抖动+手机晃+重新对焦+大字幕（黑体、快、模糊淡出、z-index 在手机之下）；
- 不再生成：t>66s 起逐步淡出（时间驱动）。

```js
// actors/subtitles.js（[actors-show]）—— 必须继承 shared/subtitle-core.js（只读 import）
// 根节点 id 必须是 '#act-subs'（外壳 verify-subtitles 直接 query），沿用 .act-sub-hei / .act-sub-song 行类名。
new Subtitles({ camera })        // 内部 new SubtitleLayer({rootId:'act-subs', zIndex:3, camera})
subtitles.emit({ text, anchor }) // anchor = 世界坐标 {x,y,z}（人影头部）
subtitles.update(dt)
subtitles.clear()
window.__ACTORS = { subtitles } // 外壳 verify-subtitles 依赖
```
- 世界锚点（人影头部）→ 屏幕投影；风格参数取 `shared/subtitle-core.js` 的 `STYLES.hei`（不得自研曲线/类名）；
- 层序：`#view(0) < #act-subs(3) < #phone(5) < .screen-overlay(6) < #act1-ring(7) < .so-glass(8) < .so-dust(10)`；
- **不得**向外壳发 `subtitle` 消息（外壳层 z=20 会盖住手机，违反层序硬约束）。

```js
// actors/trip.js（[actors-show]）
new Trip({ camera, player, post, phone, device, outro, world, subtitles, camfx, screenUI, params })
trip.begin({ stairInfo })   // 由 director 在 1% + 下楼梯时调用（或 __TEST.narrative.triggerTrip）
trip.update(dt)             // 接管相机：失衡 0.42s → 直坠 2.52s（总 3.46s）→ 硬切黑 → 黑场保持
trip.active / trip.phase（'stagger'|'fall'|'black'）/ trip.snapshot()
```
round2（优化 8）终局口径：
- 总时长 **3.46s**（∈3.2–4.0；旧 1.78s）、落差 **15m**、末速约 15m/s；
- **dolly zoom**：`camera.fov 58°→100°`（与相机下落/井道前冲反向，stagger 结束值续起、**全程单调非降**）+ yaw/roll 加速；
- 冲击帧（cut=3.28s）：`post.setFinale({p:1,black:1})` **像素级全黑** + `finale.hardCut()`（`device.setScreenFade(1)`+`setSelfEmission(0)`+`setHardHidden(true)`）**同一帧**；
- **坠落全程手机可见、不淡出**（screenFade≡0 / selfEmission≡1），硬切瞬间消失；黑场保持到 outro transition；
- 结束调 `outro.start(url, {fast:true})`：iframe 内 `postMessage transition`，standalone 跳 URL / 全黑停留；
- 异常兜底/看门狗 4.8s。

round2（优化 9）相机反馈（`show/camera.js` 的 CameraFX）：
```js
camera.bump(kind, intensity, normal)   // kind:'wall'|'ledge'|'stepUp'|'stepDown'|'land'|'scrape'
camera.contact({ amp })                 // 持续贴墙低频 contact rumble（1.35Hz）
camera.bumpShake(intensity) → {amp,dur} // 供 app 转给 phone.shake
```
- 撞墙/撞边单次方向性冲击（roll/pitch/眼高/DOF 拉焦），落地有重量下沉（眼高 -5.1cm 量级）；trip 期间 bump 全拒绝。
- 事件源：`player.takeBumps()`（`{kind,intensity,normal{x,z},t}`，同类冷却 ≥0.13s；只产事件、不改碰撞结果/可走性）；app 每帧派发到 camfx.bump/contact + `phone.shake` + audio cue。

---

## 9. Audio（audio/）—— 双后端，禁止双份环境声

```js
export function inShell() // window.parent !== window（唯一被外壳认可的判据）
new AudioEngine({ embedded })   // embedded = inShell()
audio.unlock()                  // standalone：首次用户手势 unlock（shell 内是 no-op）
audio.update(dt, { clock, player, world, orb, phone })
audio.cue(name, opts)           // 'notify' 'impact' 'trip' 'lowbatt' 'orb-ping' 'door' 'unlock' ...
audio.setMuted(bool)
audio.snapshot()
```
- **嵌入外壳时：0 个自建 AudioContext**（外壳持唯一总线，且已自动放 `act1_roomtone/outside/tension` 三层真实床）。
  只发 `{v:1,type:'audio',act:'act1',seq,payload:{bus:'sfx',id,action:'play',gain,fade}}`；
  可用素材：`act1_footsteps` / `act1_bump` / `act1_phone_unlock`（其余素材缺失 → 静默，不报错）。
  `act1_tension` 的自动爬升（150s 0.05→0.43）由外壳负责，**不要**发 gain 覆盖它（除非有意接管并记录）。
- **standalone（file://）**：自建程序化 WebAudio 引擎（无版权素材）：灯管嗡鸣、脚步、风声、
  手机提示/震动、低电量提示、光球嗡鸣、撞击、摔倒金属声 + 极简和声垫；遵守峰值 ≤-3 dBFS。
- 任何音频失败必须静默降级（不崩、不阻塞 rAF）。

---

## 10. 测试钩子（window.__TEST）—— 必须保留**兼容别名**（只读门禁脚本直接调）

```js
__TEST = {
  ready, frames, pageErrors, contextLost,
  clock, director, phone, phoneControl, orb, guidance, pedestrians, trip, post, engine, quality,
  seek(t),                     // clock.seek + director.seek + control.seek（确定性重建）
  waitFrames(n), waitFor(fn, timeoutMs),
  setPose(x,y,z,yaw,pitch), teleport(...), gotoType(type),
  forceImpact(), setSpawn(bool), hideUI(), showUI(), skipFade(),
  getPerf(), setQuality(n|'auto'), snapshot(),
  // round2 新增（取证/验收用；不改变旧别名语义）
  forceBump(kind,intensity,nx,nz), recentBumps(n), clearBumps(), bumpLog,
  cameraFX（CameraFX 实例：bump/contact/bumps 计数）, feel（玩家手感快照）, trip（Trip 实例）,
  // ---- 只读门禁兼容别名（壳外测试 fullflow / standalone / pointerlock / subtitles 直接读）----
  story:    clock 兼容壳   // { started, elapsed, battery(getter+setter=seek 对应时间), paused }
  narrative: director 兼容壳 // { state: 0 SEARCH/1 CUTSCENE/2 FINAL/3 TRIP, beat, currentBeat, targetPos, triggerTrip(reason), maybeStart }
  beacon:   orb 兼容壳      // { pos{x,y,z}, walkPath[{x,y,z}], _route.points, st.state('sunk'|...), reseatTo(player), hide() }
  world, input, player, post, engine, phone, env, messages, ui
}
CFG.chunk===24 && CFG.floorH===4.2（fullflow 写死）; input.keys(Set)/keysEnabled/enabled/locked/consumeMouse;
player.pos{x,y,z}/feet/yaw/targetYaw/pitch/targetPitch/vel{x,z}/lookOverride; post.fade/fadeLock。
```
兼容别名只做转发，不产生第二真相源：`narrative.state` 由 director 的 phase 映射
（`SEARCH=0 / CUTSCENE=1 / FINAL=2（t≥120 待摔）/ TRIP=3`），`story.battery=1` = `director.seek(120)`。

---

## 11. 外壳兼容红线（来自 recon 05，**违反=只读门禁红/全片 E2E 挂**）

1. **DOM**：必须保留 `#view`、`#phone`、`#start`（就绪时含 `.show`）、`#boot`（最终不可见）、
   `#enterBtn`（永不 `disabled`，程序化 `.click()` 一次即开播）、`#act-subs`、`#act1-ring`。
   **不要用 `display:none` 隐藏 canvas/iframe 内容**（会丢 WebGL 上下文）。
2. **启动/生命周期**：不得从 DOM 样式推断"是否开始"；必须监听
   `{v:1,type:'preload'}`（reset 到第 0 帧待机）与 `{v:1,type:'activate'}`（首次开播；重入不重置）；
   `{type:'pause'}` 停时间推进但不销毁 WebGL。外壳**从不发** `resume/mute/seek`（实现为幂等 no-op 即可）。
3. **`#enterBtn` 单次点击**：外壳 `activate` 只 `click()` 一次且不重试；按钮禁用/不存在=全场停住。
4. **转场消息**（唯一离场方式，幂等只发一次）：
   `{v:1,act:'act1',type:'transition',payload:{to:'black',duration:1.8,hold:1200,next:'act2'}}`
   —— `verify-story` 硬断言归一化 **1800ms / 1200ms**，`duration` 保持"秒"写法（1.8），`hold` 毫秒。
5. **`cursor` 消息**：`{v:1,act:'act1',type:'cursor',payload:{visible:bool}}`（带 act/seq 更好）；HANDHELD 时 false。
6. **不发** `subtitle` / `orb:project` / `orb:spawn`（会与场景内 3D 光球/外壳字幕层冲突）。
7. **字幕**：场景内 `#act-subs` + `shared/subtitle-core.js`；`window.__ACTORS = { subtitles }`。
8. **音频**：嵌入时 0 个自建 AudioContext（见 §9）。
9. **E2E 依赖的兼容别名**：见 §10；`beacon.walkPath` 必须提供（WALK 变体导航用）。
10. **上下文**：`contextLoss.total===0`；`?preload=1` 不启动 rAF 演出、不 new 第二套渲染器。
11. **构建指纹**：`index.html` 由 Lead 原地构建（路径/文件名不变，fullflow 按 `/act1-scene/` 匹配 iframe URL）。

---

## 12. 验收与测试协议（补充 recon 结论）

- **既有 35 个可信门禁保留**（纯 node 世界/几何组、手机交互组、叙事时间、演出组、shader 组等），
  9 个"假绿/必红"脚本废弃（清单见 `_work/act1-rework/recon/02-history-and-feedback.md` §6.3）；
  新增 `test/run-all.mjs`（先跑纯 node <10s，再串行浏览器组，输出 `results.json` + U-ID 映射）。
- **必须新增的静态/结构门禁**：
  ① 单一裁决点：`keysEnabled=false` 时 `stairsMix/phoneIn/平滑量` 仍推进（用 stub 喂）；
  ② 唯一写者：`beacon.pos`/`raiseTarget` 全局只有一个赋值点（grep 级断言）；
  ③ 构建指纹：报告带 canonical md5/size/mtime，且 mtime 晚于所有 src；
  ④ rAF 看门狗：连续 3 次采样帧数不增长即 FAIL（不只 pageerror=0）；
  ⑤ 真实指针锁门禁：真实点启动页→点画面→断言 `pointerLockElement` + pitch 变化（不得写死 locked=true）。
- **量化判据移植**：光球不穿墙（墙面 ≥0.8m、与玩家路线重合 ≥80%）、楼梯井下部亮度中位 ≥0.10、
  `isOnStairs` 几何 bbox（12240 采样反向覆盖）、`walkPath` 采样 ≤1.2m。
- **禁止双实现回退开关**（`?phoneAim=old` 这类是 S1 的成因）；回退只允许整包回滚（baseline tag）。

---

## 13. 构建 / 测试协议（所有人必须遵守）

- 构建预览：`cd scenes/act1-phone/act1-scene && node .tmp/build-preview.mjs --out=.tmp/<你的名字>.html`
  （TEMP/TMP 已在脚本内指到 `.tmp`）；**禁止覆盖 canonical `index.html`**（只有 Lead 构建）。
- 纯逻辑测试：`node test/unit/xxx.mjs`，不需要浏览器，可随时跑。
- 浏览器测试（唯一正确跑法，全局串行锁）：
  `pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name <name> -Command "node scenes/act1-phone/act1-scene/test/e2e/xxx.mjs"`
  URL 用 `.tmp/<你的名字>.html?dpr=1`；结果 JSON+截图落 `_work/act1-rework/verify/`。
- 每次浏览器验证前记录负载（qa-perf 的 perf-monitor 会采样）；报告注明 `contended`。
- 改完源码：grep 关键常量确认落盘 → 重建预览 → 跑测试。中间态不允许把工作区弄坏（import 必须可解析）。

---

## 14. Definition of Done（每个模块）

1. 单元测试覆盖核心不变量（≥ 8 条断言，含边界/NaN/seek 重建）；
2. `README` 段落（模块头注释：职责/接口/不变量/调试开关）；
3. 浏览器验证截图或数字（由 qa-perf 汇总）；
4. 无新增 `pageerror`；无每帧 new 的对象/数组（热路径）；
5. 性能：不使 1280×720 帧时间超出预算（qa-perf 出数字）；
6. `snapshot()` 可序列化、`seek()` 后状态一致。

---

## 15. 接口补遗（跨 WS 精确签名，2026-11-17 15:20 冻结）

### 15.1 show/director.js（Lead 写）
```js
new Director({
  clock, scenario,
  parts: {
    player, input, world, orb, guidance, pedestrians, camera, trip, subtitles, audio,
    phone: { control, messages, device, screen },
    env, post,
  },
})
director.begin()                 // 点「进入」：clock.start()；幂等
director.update(dt)              // 时间轴唯一裁决点（见 §2）：消息/过场 cue/env/post 曲线/drained/trip 判定
director.seek(t)                 // clock.seek + 重建消息与 cue 状态；不触碰其它 part 内部状态
director.phase                   // 'idle'|'intro'|'run'|'trip'|'end'
director.beatIndex               // -1/0/1/2（已触发的过场数-1）
director.drained                 // t>=120 且未 trip
director.snapshot()
```
- `director.update` 只调用各 part 的**窄接口**（下表），不直接改内部字段；
- trip 判定：`clock.drained && world.isOnStairs(...) && player.vy < -0.05 && Math.hypot(player.vel.x, player.vel.z) >= 0.12` → `trip.begin(...)`；站定、沿平台平移或上楼都不算主动下行；
- env/post 曲线：本帧**唯一写入口**（`env.setT`、`post.applyStory(progress, unread, drained)`）。

### 15.2 show/camera.js（Lead 写）—— 撞人镜头包络（不含 trip）
```js
new CameraShow({ player, camera, post })
camera.impact({ intensity = 1, anchor = null })   // 启动弹性包络（roll/pitch/eyeDrop/dolly + 回焦）
camera.update(dt)                                   // 叠加到 player 相机（在 player.update 之后、trip.update 之前）
camera.setTripActive(bool)                          // trip 接管时暂停叠加
camera.reset() / camera.snapshot()
```

### 15.3 phone/messages.js（phone-control 写）—— 纯队列/通知，不碰手机姿态
```js
new Messages({ content })                 // content = ui/content.js 的 QQ_CONTENT
messages.push(groupId, line) → msg        // line={from,text,kind:'task'|'noise'|'story',me?,time?}
messages.ack(msgId) → bool                // 「收到」
messages.update(dt, { t })                // 仅用于 UI 过渡/自动消失计时，不调度剧情
messages.unread / messages.all / messages.groups / messages.openGroup
messages.subscribe(cb) → unsubscribe      // UI/DOM 订阅
messages.seek(t, plan)                    // 按 director 给的时间计划重建消息日志（确定性）
messages.snapshot()
```

### 15.4 phone/device.js + phone/screen.js（phone-visual 写）
```js
new PhoneDevice({ camera, input })        // 内部 THREE 渲染器 + GLB（mm→0.001）
device.ready / device.error / device.screenArea
device.update(dt, { player, control, clock })   // 姿态/抖动/低电暗屏；唯一姿态写入口
device.render() / device.resize()
device.shake(amp, dur)                          // round2：单次推挤衰减（位移+旋转；amp 0..2，dur 默认 0.45s）
device.impluse? → 见 shake；impact.js 旧调用签名不变
device.setScreenFade(v)                         // 0 正常 → 1 全黑（outro/trip 驱动，唯一屏幕遮盖写入口）
device.setSelfEmission(v)                       // 1 正常 → 0 剪影
device.setHardHidden(on)                        // round2：立即停渲染 + 隐藏 phone canvas/overlay/玻璃/灰尘/环（无淡出；screen.update 短路）
device.setTripHold(on)                          // trip 期保持手机在画面内（phoneIn≥0.9、收敛 bob）
device.setQualityTier(tier)                     // 手机材质/DPR 降档（quality 调）
device.screenQuad()                             // round2：屏幕四角/中心/法线/倾斜（QA 楼梯朝向判据）
device.snapshot()                               // round2 含 rigLag{posMm,deg,camRateDeg,settled}/bob/hardHidden/screenRect
new ScreenView({ phone, mount })          // DOM 单应层 + 玻璃反光 + 灰尘 + 1px 环
view.update(dt)
view.setScreenBrightness(v)               // 低电量变暗曲线（DOM filter，不改变场景曝光）
view.setOverlayOpacity(v)                 // 由 device.setScreenFade 联动（不要第二写者）
view.snapshot()
```
round2 楼梯朝向（必修 3）：`stairsSideAngle` 仍由 control 给 `+22°·stairsMix`（大小契约），device 在视空间把它映射为**朝画面中心**的 yaw（向内 10°）+ 微 roll（向内 3°）+ 右移 0.012m；实测 `screenQuad().normalHorizontalDeg -15.16°`（旧 +16.84°）、normal.z 0.964、leftRightRatio 0.891。
`applyPhoneFinale(device, screenUI)` 返回值新增 `hardCut()`：瞬时 `setScreenFade(1)+setSelfEmission(0)+setHardHidden(true)`，幂等；trip 冲击帧调用一次（之前不得再逐帧淡出）。

### 15.5 render/quality.js（render-visual 写）
```js
new Quality({ post, engine, phone, renderer })
quality.update(dt, stats)     // 唯一降级裁决点（滚动窗口 + 滞回 + dwell）
quality.tier                  // 0/1/2；?quality=N 强制；quality.auto
quality.snapshot()            // {tier, avgMs, p95Ms, fps, drawCalls, tris, gpuMs}
post.applyStory(progress, unread, drained)  // 色彩/黑白/量化/视野曲线唯一入口（120s 后冻结）
```

### 15.6 app/app.js + main.js（core-integration 写）
```js
export class App {
  constructor({ canvas, params })
  start()                       // 装配所有模块 + 开 rAF（预载模式只渲染待机帧）
  tick(now)                     // §2 顺序；异常隔离
  resize()
  onMessage(ev)                 // preload/activate/pause（§11）
  testApi()                     // window.__TEST（含 §10 兼容别名）
  snapshot() / dispose()
}
// src/main.js: import { boot } from './app/app.js'; boot();
```
- App 是唯一组合根：new 出所有模块，按 §2 顺序调用；**不得**在其它文件 new 主子系统；
- `#start`/`#boot`/`#enterBtn`/`#view`/`#phone`/`#act-subs`/`#act1-ring` 的 DOM 契约见 §11；
- `?preload=1`：只加载 + 渲染 t=0 待机帧（rAF 照跑渲染，但 clock 不推进、演出不开始）。

---

## 16. 第二轮（2026-11-17）用户必修/优化 —— 变更与验收记录

用户第二轮反馈（5 必修 + 4 优化），实施后契约变更集中在本节（正文 §5/§6/§7/§8/§10/§15.4 已同步）：

| # | 用户要求 | 落地 | 关键实测 |
|---|---|---|---|
| B1 | 手机点击全部失效 | `body.phone-handheld` 唯一写者（control）、锁丢失/dispose 移除 | 真实 pointer lock 点击 → DOM click 命中 `.qq-item`；首页→聊天→返回 |
| B2 | 看手机上半屏碰不到；要不对称曲线 | 状态化不对称 phoneIn（open -8/-30，hold -12，release 0；楼梯下移 -38）；**camShareY=max(1-phoneIn,cursorLift)**（光标优先，去 floor） | -20° 安全带 phoneIn=1，光标移动期间 pitch 不变（-20°），顶半屏 item 真实点击成功；越顶后 1.5s 内放下 |
| B3 | 下楼梯看手机歪向外侧 | device 内部把 +22°·stairsMix 映射为朝画面中心（向内 yaw 10°/roll 3°/右移 0.012） | normalHorizontalDeg -15.16°（旧 +16.84°）、normal.z 0.964、leftRightRatio 0.891 |
| B4 | 消息到达只低头一点 | 拉力目标按 stairsMix 反解 raise≥0.9（flat -35°/stairs -73°），attack→plateau→release 1.2–1.8s | 平地峰值 1.0@~200ms（pitch -35°）、楼梯峰值 0.996@~700ms（pitch -73°） |
| B5 | 光球墙后可见 | overlay `uOcclude=0` + segmentBlocked 5 点 probe 整颗隐藏（0.08s 去抖） | 墙后像素 A≈B（噪声地板内）、无成片亮斑；注入旧 0.12 时亮斑 +0.083 |
| O6 | 直角拐弯/一走一停；要 AI 等待/回找/被看见飞走/回飞 | OrbCore 物理积分体 + pure pursuit 圆角 + Lissajous 微浮；新增 RETURN 历史链回飞 | 单帧位移 max 0.19m、|Δv|/帧 ≤6m/s²·dt、转向 4.46rad/s 连续；PATIENT@8s→RETURN@11.02s→到达@11.98s |
| O7 | 引导弱：方向灯/反方向不亮/浓云阻挡 | 方向灯=orb 前视 8m 窗口（反方向≤0.1）+ engine 灯池 ×0.1/×1.2 偏置；seals 6 团 `{x,y,z,r,density}` 体积云 | 前向 target 1.32–2.20、反向 0.06–0.10；云覆盖 42–54% 像素、中心亮度 +0.24；p50 8.3ms |
| O8 | 转场更久/硬切黑/手机不淡出/希区柯克变焦 | trip 3.46s、15m 落差、FOV 58→100 单调、hitcut 同帧全黑+手机硬切 | 硬切帧 maxLuma=0、+300ms 仍 0；pre-cut 195 帧 screenFade≡0/selfEmission≡1；payload 1800/1200/act2 只一次 |
| O9 | 撞墙/撞边相机反馈、手机摇晃、质量感 | player 梯形转头/脚步沉降/land dip + bump 事件；cameraFX bump/contact；device.shake（单次推挤）；手机 rigLag 惯性/bob | 60° 转头 t90 343–375ms（旧 160–205）；撞墙 |Δroll| 0.018、contact std 0.0049；手机 rigLag 2 帧 6.48°→1.2s<0.8°、shake 峰值 3.79mm |

结构不变量保持：唯一时间裁决（director）、唯一 rAF（App）、唯一写者（control/device/screen/guidance/lampRig/orb pos/render post finale）、无 URL 回退双实现（`?camcurves=0`/`?clouds=0` 仅调试对照）。`post.setFinale` 在 trip 存在时**只有 trip 写**（App 不再转发，跨 WS 修复记录见 `verify/round2/ws-f/`）。

---

## 17. 第三轮（2026-11-17）用户反馈 —— 抖动柔化/手机姿态稳定 + 体积云世界固定

用户原话要点：①"重量感的抖动实现过狠且过生硬……引入的抖动导致手机原本稳定的抬起/放下机制偶尔异常（比如异常变大靠近屏幕）……手机运动必须约束在合理范围内"；②"体积云坐标有问题，随玩家/光球运动变化……需保证云作为遮挡/空气墙不生成在错误位置……建议分浓淡两种，淡的允许更多出现，浓的仅出现在需要引导玩家的走廊方向"。

### 17.1 手机姿态稳定（device.js）

- **根因修复**：`_syncRig()` 旋转滞后限幅公式写反（`t=max/angle` → 剩余滞后 = angle−max），快速转身把滞后推到 **54.4°** → 投影面积单帧跳变 36.8×（"异常变大靠近屏幕"）。改为 `t=max(spring, 1−maxLag/angle)`（剩余压到上限）+ 大跳变（>60°/>0.3m）snap。
- **收紧**：`RIG_ROT_MAX 14°→6°`、`RIG_POS_MAX 60→25mm`、rates↑；`lagScale=(1-phoneIn)^1.5`（看手机时零惯性摆动；伸手/放下过渡平滑衰减）。
- **姿态硬约束**：pivot 位置/旋转相对目标在包络内（z∈[-0.44,-0.14]、posDist≤0.04m、rot≤0.25rad），NaN 兜底，`snapshot().boundsViolations` 可观测。
- **运动连续性硬约束**：`render()` 按真实投影复查，单帧面积变化 >14% 沿上一帧二分回退（`motion.areaClamps`），卡顿大 dt 也不会瞬移放大。
- **抖动降幅**：手机 bob/step/sway 降 35–50%，shake 限幅 1.2cm/3°，落脚脉冲 smoothstep 钟形。
- 实测：maxRigLagDeg **54.4°→5.93°**（phoneIn>0.9 时 0.02°）、maxAreaOverMedian **36.6→1.001**、面积单帧跳变 **36.8×→13%**。

### 17.2 相机手感降抖（player.js / show/camera.js）

- GAIT：bobH 14.5→4.6mm、heelDip 0.62→0.22、heelRollKick 0.40→0.18、maxDip 85→30mm；**dip 弹簧过阻尼 + 1/120s 子步积分**（修掉低帧率显式欧拉发散导致的乱抖/长尾）。
- TURN：60° t90 保持 335ms；rollGain −42%、rollMax 1.7°→1.0°、两段低通（起停不硬甩）。
- 实测：走路 bob 29.0→9.2mm、相机竖直 34.7→12.8mm、脚跟 dip −13.7→−3.1mm、走路 roll RMS 3.71→1.52°、落地 dip −7.7mm/400ms 收敛；不写 pitch/targetPitch/phoneIn（交互不冲突）。
- **R3b（QA final matrix 抓到后 Lead 最小修复）**：`heelRollKick 0.18→0.05`（落脚 rollTarget 台阶从 ~0.16rad 降到 ~0.04rad）+ 新增 `TURN.rollRateMax=17°/s` 对 `this.roll` 变化率做硬上限（任何冲量/事件都不再在单帧台阶式甩 roll）→ 正常游玩单帧 roll 变化 ≤0.3°（QA `round3-phone-stability` 判据），保留转身滚转 ~1° 与步态质感。
- 撞墙/贴墙反馈：wall roll 1.67→0.92°、pitch −58%、contact 1.35→0.9Hz 幅度减半+起停渐变。

### 17.3 体积云世界固定 + 浓淡分层（guidance.js / guideState.js / fog.js）

- **根因**：旧 `_fillSeals` 每帧用玩家 `px/pz/feet` 算云 → 玩家走路云整体平移、上下楼云浮动、光球转向云挪。
- **dense 浓云（≤4，能挡视野）**：12m 网格量化 region 锚点 + 固定偏移（身后 19/43m、y=f·4.2+1.7、z=12/7/13.4）→ 同 region 内世界坐标逐帧不变；跨 region 才重锚，**0.2s 淡出→换位→0.2s 淡入**（交界帧 density=0，无满值闪帧）；最近 dense 19m 级（行走窗口 8.6–29.9m ≤30m）；只在非引导方向（θ≥35° 锥外）；楼梯列用 `z=9/r≤4.5` 几何安全版（`z+r=13.5<13.55`，不覆盖 landing）；`stair:true` 标记。
- **light 淡云（≤8，环境层）**：`(cx,f,salt)` 哈希世界锚点、头顶上方/走廊外侧低密度（density 0.20–0.30、r 9–14），允许更多出现、可在引导方向但不遮挡；40m 内 ≥5 团、前进 ±60° 锥内 ≥1 团可读。
- **契约**：`guideState.seals` 统一 ≤12（dense 前 4 / light 后 8，`{x,y,z,r,density,kind,stair?}`）；新增只读 `cloudRegionX/F/Dir/FadePhase/Reanchors`；pause/trip/楼梯井 `length=0` 语义不变。
- **渲染（fog.js）**：dense/light 分开 uniform（≤4/≤8）、dense 8/6/4 步 + 内部明暗、light 5/4/3 步 + 大软边；**云噪声去掉 uTime**（世界坐标唯一决定，视差只来自相机平移）；云开/关帧时间无可测差（tier2 p50 8.4/p95 9.2ms）。
- **验收**：同 region 0/5/10m 世界坐标逐帧不变；跨 region `out→in→steady` 0.4–0.6s、无硬跳/满值闪帧（maxΔdensity 0.081≤0.35）；前进 8m 视差 378.8px（不贴相机）；无 uTime 漂移（0.00155/0.00005）。

### 17.4 新增测试与门禁

- e2e：`round3-phone-stability`（rigLag/面积/raise-lower/pivot/bounds/roll 平滑度/bob/dip）、`round3-clouds-world`（世界固定/重锚淡入淡出/浓淡分层/dense 方向与距离/light 可读/视差）。
- unit：`test/unit/phone-rig.mjs`（限幅回归/抬起抑制/包络/NaN/常量，29 assertions）；world-guidance 188、camera-fx 133、app 444。
- 判据变更记录：手机 shake 峰值 round2 `≥3mm` → round3 **`≥2.0mm` + 0.9s 衰减**（用户降抖要求取代旧阈值）；roll 判据改为 turnRoll 峰 ≤1.0° + 走路 roll RMS ≤2.0° + 正常走路窗口单帧 roll 变化 ≤0.30°；contact 统计窗口 400ms→300–1300ms（阈值不变）。

---

## 18. 第四轮（2026-11-18）用户反馈 —— 交互动/消息/视觉/物理大改（离电 5W 模式）

> 本轮用户明确：全部改动在离电 5W 笔记本进行、时间/电量极紧、不做验收与性能测量；只要求最小检测通过后用户直接开 index 检查。因此本轮**只保留纯 node 门禁（43/43）**，浏览器 e2e/perf 整体 retired（`ACT1_R4_BROWSER=1` 可短冒烟）。

### 18.1 手机交互（control.js）
- **滚轮驱动**：window WheelEvent 唯一写者；`deltaMode` 归一（0=px / 1=行×16 / 2=页×100），`<0.5px` 丢弃；上滚抬起 / 下滚放下；平地满抬 260px，**楼梯 ×1.7≈442px（低头保护保持）**；抬起后保持、不自动回落；pitch 不再驱动 phoneIn。对外只读 `wheelDeltaPx/wheelFullAmount/wheelTargetAmount`、`snapshot().wheel`。`seek()` 清滚轮量→phoneIn=0。
- **消息到达**：task/story 消息 → 0.65s 平滑下压 6.5°，随后未读未看期间 **1.0°/s 持续缓慢下压**（上限 -14°、鼠标可抵抗、7s/手机抬起/看过后停）——"小幅停顿 + 忍不住要看"，不再完全低头。

### 18.2 消息逻辑 / UI
- 林小雨消息普通化：scenario 5 条台词 → `kind:'noise'`（无 story 标记、无剧情事件副作用），与普通消息同路径进 f1 会话（横幅/列表预览/聊天窗口一致）；messages 新增 `msg.ackable`（task=true，story/noise=false），**noise 不进 unread、ack/remove 恒 false → 不能左滑"已阅"**，是唯一区别。
- UI：所有 kind 正常渲染（根因是 `.qq-dead` 在低电/drained 时隐藏内容层 → "弹通知但聊天空"）；动作层 `.qq-swipe-actions` 默认 `visibility:hidden/opacity:0/pointer-events:none`，仅 row `.open/.committing/.dragging` 可见 + `.qq-msg-wrap` overflow/contain:paint/isolation + content 不透明满行 → 上下滚动不再露出背后已阅/删除按钮。
- 低电量：dim 只作用于 `.qq-surface`（横幅 `filter:none` 保持清晰）；亮度下限 0.35（硬下限 0.30，闪烁最低 0.30 不再闪黑）；drained 不再隐藏 UI；黑场只由 trip hardCut 负责。

### 18.3 渲染 / 后期
- **景深**：`post.setDofBaseline(focus, strength)` 由 app 每帧接 control pose（唯一基线写者）；DofPass 看手机 focus 0.20m/strength 0.046/maxCoc 0.024（背景粗糊、手机清晰），看路 5.0m/0.0048/0.010；trip/cameraFX 覆盖仍即时生效；18-tap gather。
- **噪点**：新增 `post.animTime` 驱动 grain/dither 的 uTime，剧情节拍冻结（drained）不再使噪点静止（仅 fadeLock/硬黑冻结）。
- **体积云**：噪声降频 + 软边加宽 + 步进时间 dither（云密度仍严格世界坐标、不漂移）抗摩尔纹；新增 `fog.transmittanceTexture`（.a=透射率）并经 overlay ctx 暴露，orb overlay 采样后云后平滑消失（col/mask 同乘）。
- **后处理**：bloom 0.38→0.55（tier 0.55/0.48/0.42，看手机近焦 ×0.70 防过曝）；色散增强（R/B 轻微纵向分离）；自然电影暗角；动态模糊速度驱动（位置+角速、ref 2.0m/s、max 0.95、静止收敛 0、位移上限 ±0.11）。
- **行人重写**：不再 billboard —— 人形粒子云（72 粒/人：头10/躯干52/腿30/臂8，1 draw call/6 人）+ 连续曲线残影（14 脊柱采样 + Catmull-Rom ribbon、年龄²淡出、宽度渐窄）；粒子 depthWrite=true → fog 逐像素 transmittance 正确遮挡（云前遮人、不穿透），残影 depthWrite=false。

### 18.4 演出 / 世界 / 物理
- **终局超长坠落**：trip v1 fall 3.20s / cut 3.96s / total 4.14s；**落差 96m ≈22.86 层**（g≈18.75、末速≈60m/s）；dolly zoom FOV 58→100、硬切黑、手机 hardCut、payload 1800/1200/act2 不变；坠落起点 latch `world.fallInfo().readyFloors`：≥20 全 96m、1–19 截短 `max(15, ready×4.2)`、0/接口缺失 15m 安全兜底。
- **世界同步（8.5）**：`world.ensureFallStair({...})` 任意列/朝向确保楼梯列并标记 fallColumn；`world.preloadShaft({cx,floors:24,budgetMsPerFrame})` 分帧预载 24 层（实测 ensure 1.46ms、登记 0.66ms、24 层≈22 帧 0.37s）；`preloadStep/shaftReady/fallInfo/clearFallState`；fall 期该列 chunk 不被卸载。app：每帧防御 preloadShaft，t∈[100,110] 或 drained 调 ensureFallStair，seek/重开 clearFallState。
- **相机物理（12）**：虚拟身体 + 两段阻尼臂（肩→肘→手）驱动相机；撞墙不再瞬时 vel=0，被挡轴指数阻尼（2.55→0.1m/s 实测 0.60s）；竖直身体弹簧 bodyK=110/bodyC=22（临界阻尼、0.36–0.45s 收敛）；脚步/台阶/落地冲击进身体弹簧；删去 target→yaw 梯形/指数平滑（默认直接 target，pitch clamp 保留）；数字防抖：旋转 3Hz 低通 + 残余 25%（单帧高频阶跃输出 60%）、位移 1.8Hz/残余 70%、20° 跟随 t90=67ms；camfx.bump 减弱为 22%/35% 小包络（身体冲量为主）。
- **光球双目标（13）**：primary=route 当前点（ghost，只做趋势/推进；walkPath/引导仍用）；secondary=主目标周围 attractor（等待 8 字 Lissajous / 飞行绕圈，7s 周期 72% 自由 + 28% smoothstep 回中心，自身 12/s 低通）；纯加速度积分 `a=2.2Δpri+3.2Δv_pri+9.0Δsec−2.4(v−v_pri)`、|a|≤6、|v|≤4.6、单帧≤0.45m；不穿墙=切线软约束+tube 拉回；`snapshot().motion` 可读。
- **测试**：node 门禁 **43/43 PASS**（unit 24 含 world-fall-stair 301、phone-rig 29 等；struct 3/3 含 build-fingerprint；legacy 16/16）；e2e 18 个 + perf 默认 retired（5W）。canonical md5 `F0C2218951D29B61925037BA3E6DBABC`。

---

## 19. 第五轮（2026-11-18）用户反馈 —— 沉重感/交互配合/视觉修正（继续 5W 离电模式）

> 用户验收基本通过后的继续轮；仍不跑浏览器 e2e/perf 矩阵，交付前唯一门禁为 `--only=node`（43/43）。

### 19.1 沉重感与相机（1）
- 脚步：`stepHz 1.9→1.05`（bob 实测 **1.10Hz**、峰峰 10.8mm）、删左右半频双频碎抖、walkRamp 起步/停止更慢（4.5/7）、脚跟冲量 0.22→0.12 + **0.16s 宽包络**（不再单帧"砸"）。
- 身体/两段臂：`bodyK 25/C13.5`（ωn=5.0，**ζ=1.35**）、`arm1 K90/C22`、`arm2 K36/C14`、`armMaxLag 100mm`、旋转臂 `K28/C18`（ζ1.70，摆幅 2.86°）；撞墙 `wallDecel 3.2/s`（2.55→0.1m/s **1.02s**，迟缓难停）；落地 dip 峰 -10.65mm / **1333ms** 收敛（大而慢的重摆，无回弹）。
- 稳定器：`stabRotResidual 0.25→0.08`、`stabHz 4.5`（单帧高频输出 42.6%、30Hz 残余≈22%、≥60Hz≈15%），20° 跟随 t90=83ms（不拖、但去颤抖）。

### 19.2 手机刚性跟随 / 放下姿态 / 整屏 dim / 环境着色（1/4/6/7/8）
- **刚性跟随 + 只做高频防抖**：删除 device 全部 RIG 速率/角度限幅/慢弹簧（`RIGID=true`）；改一阶高通 `rig = cam − 0.9·(cam − LP(cam))`（τ=0.05≈3Hz）：低/中频（1.2Hz 走路）跟随 **≈93%**（大动作同步、不飘），20Hz 颤抖压到 **≈26%**；FLAT↔USE 弹簧 11→28/s 快速到位；`phoneOpacity` **恒 1**（不再淡出）。
- **放下姿态 = 向下滑**：FLAT `pos(0.04,−0.22,−0.42) rot(−0.70,−0.12,0.04)`——投影顶 ≈580px、下半滑出下边缘、可见 **51%**（状态栏+顶部群聊/通知位可见），USE 不变。
- **整屏变暗（7）**：低电 dim 作用于整个 `.so-ui`（含顶部状态栏与横幅），不再只压 `.qq-surface`；下限保持 b=1%→0.35、闪烁硬下限 0.30、b≥10%→1.0。
- **环境着色（8）**：render-visual `post.phoneGrade()`（`{exposureMul,satMul,darkK,nearBlack,drained,progress,sceneExposure}`）；phone-visual 每帧应用（toneMappingExposure/灯光/envMapIntensity + `#phone` canvas CSS brightness/saturate，屏幕 DOM 不压）；近黑 `{0.72,0.18,darkK:0}` → 机身融入黑场无亮边、看手机屏仍可读。装配显式 `device.attachPost(post)`（assemble）。
- **滚轮+低头配合（6）**：wheel raise 量写 `player.extraPitch`（满抬 -8°、λ=10 平滑；滚轮恢复即归零）；player 在相机 pitch 合成处叠加（不改 targetPitch/鼠标手感）；`snapshot().wheel.headPitchDeg`。

### 19.3 视觉（2/3/5/9 + 1.5）
- **行人（2）**：粒子锚定人体骨架局部坐标（头/躯干/腿/臂 + 相位微漂，随步态运动，不再世界固定散点）；沿运动路径用历史脊柱采样 + Catmull-Rom 连续轨迹带（连续平滑渐隐）；粒子写深度被 fog transmittance 正确遮挡。
- **低电环境（3）**：`envLiftK=min(1,.55·smoothstep(.70,.92,p)+.45·drained)`；曝光 ×(1+0.16·envLiftK)、故事分支 lift +0.015·envLiftK；t≈104 曝光 0.4763→**0.5177（+8.7%）**、drained +8.8% → 地面/建筑轮廓可辨但保持暗调。
- **DOF（5）**：根因 `applyQualityTier` 的 `dofEnabled=t>=1`（5W 机器长期 tier0 → 无景深）；改**恒开**，tier0 仅降 taps（18/14/10，新增 `uSamples`）；手机映射 `strength=clamp(sb*3.4-0.012,.004,.095)`、`maxCoc=.010+.016·phoneK`（tier0 phoneK=1 → focus .20/strength .0594/maxCoc .026，背景 lapEnergy -21%）；app 每帧 `setDofBaseline` + trip/cameraFX 覆盖仍生效。
- **鱼眼/黑边（9）**：final pass `barrelK 0.040` + 四阶 `fishK 0.045`（轻微鱼眼，终局加强）；圆角 rect SDF + 低频 wobble 遮罩 → 边缘不均匀黑边（外圈黑像素 8.2%），只作用主 canvas，DOM 字幕/手机不受影响。
- **光球（1.5）**：attractor 空间包络 `_spaceLimits()`：名义自由半径 2.6m、沿路 2.80m、垂直 0.50m、走廊横向 1.15m（3.1m 净宽物理上限）、楼梯井保持窄；次目标实测半径 max **1.76m**（R4 1.29→+36%）、8 字 peak-to-peak 横 2.28/沿路 3.05/垂直 0.99m、每周期回中心 0.007m、7s 同相位差 0；单帧≤0.45m/|a|≤6/|v|≤4.6 不变。

### 19.4 测试与白名单变更
- node 门禁 **43/43 PASS**（unit 24/24：app-player 115、phone-control 169、phone-rig 25、render-curves 162、actors-pedestrians 188、orb-path 73 等；struct 3/3 含 build-fingerprint；legacy 16/16）。canonical md5 `50902E0C365B0F1B6A3ED3102C4D82C4`。
- **unique-writer 白名单新增**：`player.extraPitch` 的运行时唯一写者 = `phone/control.js`（`player.js` 仅初始化与只读合成，不计违规）；`post.setDofBaseline` 基线唯一写者 = `app.js`。
- 测试门禁完整性修复：`test/unit/_lib.mjs::check()` 历史参数序误用会导致布尔条件恒真（假绿），已兼容两种参数序；修复后仅暴露 1 条假绿（render-curves `tier0 关 DOF`，正是本轮修复点）并已更新。
