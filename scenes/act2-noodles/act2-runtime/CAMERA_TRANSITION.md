# 第二幕 · 相机页转场（第三批第一项）· 时序/职责设计 v1.3（按代码校准）

> 状态：**全链路已实现**（取景 RT + 屏幕 quad + 拿起/翻转 + 快门/白闪/存图 + 粒子鸟群 + 压黑 + 泛白 + 四个事件）。
> **节奏与时长还没定稿 —— 用户 2026-11-22 已决定"结尾转场以后专门设计"，本轮不改**（待办见 §8）。
> 本文档 v1.3 起以**代码现状**为准（2026-11-22 逐项核对过 `src/scene/camera.js`、`gfx/stage.js`、`gfx/post.js`、`main.js`）。
> 旧版里 `birds 1.2 s / dark 0.4 s / 总 2.95 s`、"bloom 0.25→0.45"、"`?cameraSec` / `?cameraFreeze`"、"E 键由 act2 接"
> 这些是**设计稿或从未实现的写法**，已删除/改正，别再照着用。
>
> 实现：`src/scene/camera.js`（状态机）、`gfx/stage.js`（取景 render pass + 相机页 fx）、`gfx/post.js`（白闪/压黑/相机页背景失焦）、`main.js`（接线）。
> 验证：`?camera=1` / `?camera=1&cameraShot=1`，截图在 `shots/camera/`。
> 边界（Lead 已定）：
> - 场景只负责 **3D 手机 + 翻转露屏 + 白闪 + 粒子鸟群 + 压黑 + 泛白**；2D 取景页 UI 归外壳（光标环/字幕层都在外壳）。
> - **不允许程序化假画面**：背景必须是真实 3D 场景（失焦 + 泛光），手机屏幕里显示的是"取景结果"（同场景的第二次渲染）。
> - 出口事件 `act2-camera-exit` 交给外壳做跨幕（外壳已有 `transition({to:'white', next:'act3'})`）。
> - 镜头/白场动画不能用 director（单序列），走独立时间线（同 C 的 ChargeTimeline）。
> - 全景亮度恒定规则只约束**游玩段**；相机转场是刻意的视觉变化（仍不改 exposure，只改 DOF/bloom/白场）。

## 0. 已实现

- 取景 RT：**480×1039**（≈0.4618，按手机屏幕物理 **72.73×157.49 mm**，取自 GLB 屏幕面，**不是 16:9**；
  代码 `RT_H = Math.round(480 × 157.49 / 72.73) ≈ 1039`）；
- **取景渲染用自己的投影参数**：`applyUniforms(view, …, {w:RT_W,h:RT_H})`，focal 用 RT 高度、W/H 用 RT 尺寸；
  （之前复用主视口参数导致画面纵向拉伸的 bug 已修——判据：取景里的圆形物体不畸变）
- 手机在眼前 **0.34 m、略偏右下、屏幕略转向一侧**（整机完整在画内、留边距；相机页里看得到白机身）；
- 屏幕取景相机 **FOV 88°**（比主视角 50° 宽，屏幕画面和背景明显不同），屏幕 quad 再加 **×1.27 + 0.015**（对比 ×1.02）的轻微提亮；
- `act2-camera-enter` 实际派发参数：`{ screenRect:{x,y,w,h}, aspect:0.4618, rt:[480,1039], cornerRadius:9.1 }`
  （A1 1280×720：screenRect ≈ (581,273,165,366)；640×360 ≈ (290,137,82.7,183)）；
- `act2-shot` 实际派发：`{ t, frozen:true, photo:<JPEG dataURL ≈110–121KB>, rt:[480,1039], aspect:0.4618 }`；
- 可交互手机 **48,194 点**，与桌面同一套 **env 烘焙光照**（env SH + 环境反射 + AO，见 `make_props_c.py:env_bake`），
  `phone-close` 实测背板中位 **(227,221,220)**（目标 225,222,216，暖白）；相机页 `cam-realflow.png` 手机完整在画内；
- 快门双入口幂等：`state!=='camera'` 时 `shutter()` 直接返回 false（事件/直调同帧只生效一次）；
  ⚠ **没有键盘入口**（没有 E 键实现，见 §4）；
- 手机屏幕 quad 显示真实取景（同一场景第二次渲染），拿起/翻转有 **0.9 s** 过渡；白闪 **160 ms** 衰减；
- **相机页背景失焦已实现**（`post.js` 合成里的 `uDof`）：在**手机屏幕矩形之外**做 5 tap 十字模糊
  （半径 = `uDofTexel × (1 + 3.9 × uDof)`），屏幕矩形内保持清晰 → "背景虚、手机屏锐"。
  它不是世界那套 CoC 景深：相机页激活时 `stage.js` 会 **关掉世界景深**（`setDofEnabled(false)`），避免糊两层；
- **鸟群 / 压黑 / 泛白都已实现**（状态机一路走到 `exit`，`act2-whiteout` 与 `act2-camera-exit` 都会发）；
- **取景基是右手系 `right = fwd × up`**（2026-11-22 修"拿起手机后世界左右颠倒"）：
  手机 `uBasis` 的第 0 列是手机自身的局部 +x，屏幕朝观众时指向观众**左侧**，直接当 `uRight` 会让
  phoneRT 里的照片左右镜像（连带 `act2-shot` 交给第三幕的 JPEG 也是反的）。判据收在
  `src/scene/viewfinder-basis.js`，quad 的 `uFlipX` 按姿态现算，`test/viewfinder-basis.test.mjs` 钉死；
  排障：`__act2.camera.viewfinderInfo(__act2.view).handedness` 必须是 **+1**；
- 真实流程截图：`shots/camera/cam-realflow.png`（C ready → activate phone → camera）；
  外壳取景框对齐模拟图：`shots/camera/cam-realflow-ui-sim.png`（frame = screenRect）。

## 1. 渲染管线（关键：两次真实渲染，不做假画面）

```
[每帧]
  ① 手机取景相机 → phoneRT（480×1039，清晰、无后期；相机用 RT 自己的 focal/aspect）
        ↑ 同一个 scene、同一批点云，只是相机在手机位置/朝向
  ② 主相机 → sceneRT（不画手机本身）→ 深度 texture
  ③ 世界景深：相机页激活时**关掉**（setDofEnabled(false)）—— 相机页的模糊不走这条
  ④ 把手机（点云 + 屏幕 quad，屏幕采样 phoneRT）以"清晰层"画到 sceneRT
  ⑤ bloom（白场段 bloomMul 抬到最多 ×2.7）→ 合成：
     · uDof（相机页 0..1）在**屏幕矩形外**做 5 tap 十字模糊；
     · uDark 压黑；uFlash 白闪；
  ⑥ 鸟群覆盖层（合成之后加法叠到画布，所以压黑段里鸟仍然亮）
```

- 手机屏幕 quad 是 `sampler2D phoneRT` 的材质贴在手机平面：**显示的就是真实场景的取景结果**，不是贴图、不是假画面；
- 相机页背景失焦用的是"屏幕矩形外均匀 5 tap 模糊"这一版（简单、可预测）；
  早期设想的"1/2 分辨率高斯 + 深度权重"**没有采用**，本轮也不打算改（见 §8）；
- ②③④⑤ 都在 PostFX 里按 `cameraFx` 分支；不在游玩段启用，零常态开销。

## 2. 状态机（独立时间线 `scene/camera.js`，用 `performance.now()` 绝对时间）

`idle → picking(900ms) → camera(玩家操作，不限时) → shutter(350ms) → birds(500ms) → dark(180ms) → whiteout(1000ms) → exit`

**时长全部写死在代码里（没有 URL 缩放开关）**，下表是 `camera.js` 里的真实数值：

| 段 | 时长 | 依据（代码） |
|---|---:|---|
| `picking` | **900 ms** | `clamp01((now - t0) / 900)` |
| `camera` | 玩家操作，不限时 | 等 `act2-shutter` / 画布点击 / 直调 |
| `shutter` | **350 ms** | 白闪 `1 - dt/160` 衰减；`dt > 350` 转 `birds` |
| `birds` | **500 ms** | `now - t0 > 500` 转 `dark` |
| `dark` | **180 ms** | `clamp01((now - t0) / 180)` |
| `whiteout` | **1000 ms** | `clamp01((now - t0) / 1000)`；同时 `bloomMul = 1 + 1.7 × white` |

- **shutter 起算到 `exit` 共 2030 ms**（350 + 500 + 180 + 1000）；
- 从"拿起手机"算起，全程 ≈ **2930 ms**（900 + 2030），不含玩家在取景页停留的时间；
- 世界 bloom 底值是 **0.30**（`main.js`），白场段乘 `bloomMul` 最高 → ≈ 0.81；
  **`picking` 段不改 bloom**（旧文档写的"bloom 0.25→0.45"从未实现）；该段变的是相机页 `uDof` 0→1（背景渐渐虚掉）；
- 世界 DOF 在相机页是关的；白场/压黑不改 exposure。

| 状态 | 触发 | 场景侧 | 外壳侧 |
|---|---|---|---|
| `idle` | C ready + 看手机（外壳标签「拿 起 手 机」） | 准备取景 RT | — |
| `picking` | 外壳激活 `phone` 交互 | 手机从桌面抬到眼前（位置/朝向 lerp）、**翻转到屏幕朝上**、相机页 `uDof` 0→1、启用取景 RT；900 ms 到点发 `act2-camera-enter` | 收到 `act2-camera-enter` 后显示取景页 UI |
| `camera` | picking 结束 | 手机相机跟随鼠标（yaw/pitch），屏幕实时显示取景；主视角仍可见手机+背景 | 画取景框（对齐 `screenRect`）、网格、快门按钮、宋体提示；点击 → 发 `act2-shutter` |
| `shutter` | 外壳 `act2-shutter` / 画布左键 | 冻结（`camera.frozen`）+ 白闪 160 ms 衰减 + 把 phoneRT 读回成 JPEG；发 `act2-shot`；350 ms 后转 birds | 快门瞬间可播放 UI 反馈（可选） |
| `birds` | shutter 结束 | 从取景区域抽点作为"鸟群"四散 + 噪声（500 ms），其余场景保持冻结 | 收到 `act2-shot` 后隐藏取景 UI，等白场 |
| `dark` | birds 结束 | 整个场景压到黑（180 ms，鸟群仍然亮） | — |
| `whiteout` | dark 结束 | 白色 + bloom 从中心吞没（1000 ms），发 `act2-whiteout`；完成后鸟群熄灭 | 收到后开始预载第三幕 |
| `exit` | whiteout 完成 | 手机/quad 隐藏，发 `act2-camera-exit` `{next:'act3', cut:'hard'}` | 执行 `transition({to:'white', next:'act3'})`，**无渐变** |

## 3. 时序图（T 从"拿起手机"开始，单位秒；数值 = 代码现状）

```
T+0.0    [scene] pickup 开始：手机抬起 + 翻转，相机页 uDof 0→1
T+0.9    [scene] → act2-camera-enter {screenRect, aspect, rt, cornerRadius}
T+0.9    [shell] 显示取景页（框/网格/快门/提示），光标环可点
T+0.9~   [player] 移动鼠标取景；[scene] phoneRT 每帧更新（state='camera'，不限时）
T+?      [shell] 点击 → act2-shutter（contentWindow 事件）；或 iframe 内点画布 / __act2.camera.shutter()
T+?+0.0  [scene] 冻结 + 白闪 160 ms + 读回 JPEG；→ act2-shot {t, frozen, photo, rt, aspect}
T+?+0.35 [scene] birds 开始（0.50 s，粒子四散）
T+?+0.85 [scene] dark 开始（0.18 s，场景压黑）
T+?+1.03 [scene] whiteout 开始（1.00 s，白 + bloom 吞没）；→ act2-whiteout
T+?+1.03 [shell] 预载第三幕
T+?+2.03 [scene] → act2-camera-exit {next:'act3', cut:'hard'}
T+?+2.03 [shell] 硬切第三幕（无渐变），解绑 act2 iframe
```

> 旧稿的 `T+1.55 / T+1.95 / T+2.95 / T+3.0` 是"birds 1.2 s、dark 0.4 s"那一版设计稿；
> 代码从来没有那样跑过。**要改成那个节奏 = 本轮之后的重做项**（§8）。

## 4. 事件/接口契约

场景 → 外壳（`contentWindow` 上的 CustomEvent）：

- `act2-camera-enter`：`{ screenRect:{x,y,w,h}, aspect, rt, cornerRadius }`（手机屏幕在 CSS px 的矩形，外壳据此对齐取景框）
- `act2-shot`：`{ t, frozen:true, photo:<JPEG dataURL>, rt, aspect }`（快门已按、画面已冻结、照片可直接给第三幕）
- `act2-whiteout`：`{}`（开始变白，外壳可预载第三幕）
- `act2-camera-exit`：`{ next:'act3', cut:'hard' }`（场景侧结束，外壳接管跨幕）

外壳 → 场景：

- `act2-shutter`：玩家点击快门（`contentWindow.dispatchEvent(new CustomEvent('act2-shutter'))`）
- 也可直调 `__act2.camera.shutter()`（同源兜底，幂等）
- ⚠ **没有键盘入口**：`camera.js` / `main.js` 都不监听 E（`KeyE` 只出现在 `?tune=*` 的观察镜头里）。
  场景内点画布左键也等价于按快门（`main.js` 的 `onClickActivate()`：`camera.active` 时直接 `shutter()`）。

调试参数（场景侧提供，出图/联调用）：

- `?camera=1`：直接进入 camera 状态（跳过 C，手机已抬起）——出图用
- `?cameraShot=1`：进相机 **1.6 s 后自动按快门**（配 `?camera=1&cameraShot=1`）
- ❌ `?cameraSec=<n>`（各段时长缩放）、`?cameraFreeze=1`（冻结在 camera 态）：**代码里不存在**（旧文档写法，已删）。
  "钉住取景页对框"本来就不需要它们：`?camera=1` 会**无限停在 `camera` 态**等快门，不会自己往下走。
  想把鸟群/压黑/泛白也定格，目前没有 URL 开关，只能断点或临时改 `updatePost()`（列进 §8）。
- 出图常配：`?camera=1&freeze=1`（`freeze` 只冻结时间/漂移，不冻结相机状态机；HUD 自 2026-11-22 起默认隐藏，
  需要读数时加 `?hud=1`）。

## 5. 渲染职责边界（必须和外壳对齐）

| 项目 | 场景 | 外壳 |
|---|---|---|
| 3D 手机 / 翻转 / 屏幕内容 | ✅ | — |
| 背景真实场景 + 屏幕外失焦 + 泛光 | ✅ | — |
| 白闪 / 粒子鸟群 / 压黑 / 泛白 | ✅ | — |
| 取景框、网格、快门按钮、提示文案（宋体） | — | ✅ |
| 光标白环 | — | ✅（已有） |
| 淡入淡出/跨幕硬切 | — | ✅ |
| 第三幕预载 | — | ✅（收到 `act2-whiteout` 开始） |

**不做假画面**：手机上看到的取景 = `phoneRT`（真实场景第二次渲染，**480×1039**），外壳不得在取景框里画静态图/视频。

## 6. 性能与风险

- 第二遍全场景渲染（135 万点）是主要成本：点在屏幕上更小，仍受顶点/带宽限制。预案：
  1. phoneRT 固定 480×1039，必要时降到 30 Hz 更新（现在是每帧）；
  2. 取景渲染时只画"取景框内的点"：用 GPU 侧点云 + 视锥/距离 LOD（第三批一起做，**未做**）；
  3. 实测预算：现在这版已实测可跑（RTX 5060）；超 11 ms 就启用 30 Hz 更新。
- 相机页背景失焦是 5 tap 固定采样，成本可忽略；世界景深在相机页是**关掉**的。
- 白闪/泛白不改 exposure，只动 bloom 与白场叠加，避免把 A2 的恒定亮度约定搞乱。
- 鸟群抽取少量点（2k–4k），避免"整团 135 万点同时飞"的爆炸感；**具体取哪些点仍未定稿**（§8）。
- 外壳侧：`act2-camera-exit` 之后不要再等 act2 的消息；iframe 可保留到第三幕首帧再销毁。

## 7. 已与 shell-orchestrator 确认（v1.1 起沿用）

1. `screenRect` CSS px、原点左上、与 anchors 同坐标系 —— ✅ 确认。
2. 快门：外壳点按钮 dispatch `act2-shutter`；**两个入口幂等**（`state!=='camera'` 时 `shutter()` 返回 false）—— ✅ 确认。
   （v1.1 里"玩家在 iframe 内按 E 由 act2 自己接"这句**不成立**：没有 E 键实现，见 §4。）
3. 白场顺序：`鸟群 → 压黑 → 白吞没`（Lead 拍板）—— ✅。
4. 压黑/泛白由**场景侧**画，泛白接近满屏；外壳只在 `act2-camera-exit` 时补最后一层纯白并硬切（避免两套白叠加色差）—— ✅ 确认。
5. 手机翻转后主视角仍看得到手机（取景框叠在屏幕上），不做全屏取景 —— ✅ 确认。
6. 取景框对齐 `screenRect` 精确、不外扩；`act2-camera-enter` 额外给 `cornerRadius`（按视深把手机屏幕的 ~4 mm 圆角投成 CSS px）—— ✅ shell 会按此画圆角。
7. `act2-shot` 里附 `photo`（JPEG dataURL）跨幕传给第三幕显示"玩家刚拍的那张"—— Lead 已同步 shell/act3；外壳转发给第三幕即可。
8. `act2-whiteout` 时外壳强制预载 act3（不立刻切），`act2-camera-exit` 时 `Shell.go('act3',{to:'white',...})` 硬切 —— ✅ 确认。

## 8. 下一步要重做（用户 2026-11-22 决定：本轮不改，以后专门设计）

这一节是**待办清单**，不是现状。重做时改 `camera.js` 的 `updatePost()` 常量 + 本文件对应表格即可：

1. **整体节奏/时长**：现在 `picking 0.9 / shutter 0.35 / birds 0.5 / dark 0.18 / whiteout 1.0`（共 2.03 s）
   是从调试值长出来的；要按"情绪收尾"重新排（旧设计稿想更慢的 birds/dark）。
2. **鸟群取点策略**：现在是临时实现；设计意图是"取招牌高亮 / 取景框附近 2k–4k 点"。
3. **压黑与泛白的手法**：现在是 `uDark` 整体乘 + `uFlash` 白叠 + bloom 抬升；可换成径向吞没/曝光下落。
4. **可跳过性**：转场期间玩家能不能跳过（`src/scene/skip.js` 已就绪、未接线，就是给这件事准备的）。
5. **与外壳的收尾**：`act2-camera-exit` 之后外壳补最后一层纯白再硬切，这条契约要跟着新节奏复核。
6. **调参入口**：现在时长/曲线写死、没有 URL；重做时建议给 `?cameraSec` 一类缩放 ——
   **注意：`?cameraSec` 当前不存在**，别照旧文档写。
