# 第二幕 · 相机页转场（第三批第一项）· 时序/职责设计 v1.1

> 状态：**主链路已实现**（取景 RT + 屏幕 quad + 拿起/翻转 + 快门/白闪/存图）；鸟群/压黑/泛白待下一步。
> 实现：`src/scene/camera.js`（状态机）、`gfx/stage.js`（取景 render pass）、`gfx/post.js`（白闪）、`main.js`（接线）。
> 验证：`?camera=1` / `?camera=1&cameraShot=1`，截图在 `shots/camera/`。
> 边界（Lead 已定）：
> - 场景只负责 **3D 手机 + 翻转露屏 + 白闪 + 粒子鸟群 + 泛白**；2D 取景页 UI 归外壳（光标环/字幕层都在外壳）。
> - **不允许程序化假画面**：背景必须是真实 3D 场景（失焦 + 泛光），手机屏幕里显示的是"取景结果"（同场景的第二次渲染）。
> - 出口事件 `act2-camera-exit` 交给外壳做跨幕（外壳已有 `transition({to:'white', next:'act3'})`）。
> - 镜头/白场动画不能用 director（单序列），走独立时间线（同 C 的 ChargeTimeline）。
> - 全景亮度恒定规则只约束**游玩段**；相机转场是刻意的视觉变化（仍不改 exposure，只改 DOF/bloom/白场）。

## 0. 已实现（v0.1 主链路）

- 取景 RT：**480×1039**（≈0.4618，按手机屏幕物理 **72.73×157.49 mm**，取自 GLB 屏幕面，**不是 16:9**）；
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
- E 键在 iframe 内由 act2 自己接（外壳不转发 E）；外壳点快门按钮 dispatch `act2-shutter`；
- 手机屏幕 quad 已经能显示真实取景（同一场景第二次渲染），拿起/翻转有 0.9s 过渡；白闪 160ms 衰减；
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
  ③ 背景失焦：sceneRT 的 1/2 分辨率模糊，按深度/固定焦距混合回 sceneRT（廉价 DOF；下一步实现）
  ④ 把手机（点云 + 屏幕 quad，屏幕采样 phoneRT）以"清晰层"画到 sceneRT
  ⑤ bloom（取景时 bloom 拉高）→ 合成 → 画布
```

- 手机屏幕 quad 是 `sampler2D phoneRT` 的材质贴在手机平面：**显示的就是真实场景的取景结果**，
  不是贴图、不是假画面；
- 背景失焦用「1/2 分辨率高斯 + 深度权重」近似（不做真 bokeh，成本可控）；**v0.1 还没接**；
- 手机（含屏幕）在模糊之后画，保证"背景虚、手机屏锐"；v0.1 顺序已按此留好；
- ②③④⑤ 都在 PostFX 里加一个 `cameraMode` 分支；不在游玩段启用，零常态开销。

## 2. 状态机（独立时间线 `scene/camera.js`）

`idle → picking(0.9s) → camera(玩家操作) → shutter(0.35s) → birds(1.2s) → dark(0.4s) → whiteout(1.0s) → exit`

| 状态 | 触发 | 场景侧 | 外壳侧 |
|---|---|---|---|
| `idle` | C ready + 看手机 `E 拿 起 手 机` | 发 `act2-phone-pickup`（已有） | — |
| `picking` | pickup | 手机从桌面抬到眼前（位置/朝向 lerp）、**翻转到屏幕朝上**、DOF 0→1、bloom 0.25→0.45、启用取景 RT | 收到 `act2-camera-enter` 后显示取景页 UI |
| `camera` | picking 结束 | 手机相机跟随鼠标（yaw/pitch），屏幕实时显示取景；主视角仍可见手机+背景 | 画取景框（对齐 `screenRect`）、网格、快门按钮、宋体提示；收到点击/E → 发 `act2-shutter` |
| `shutter` | 外壳 `act2-shutter` | 冻结时间（drift/蒸汽/面条停），白闪 0.12s，把 phoneRT 拷成 `photoTex` 在屏幕上短暂停留；发 `act2-shot` | 快门瞬间可播放 UI 反馈（可选） |
| `birds` | shutter 结束 | 从取景区域抽出 2k–4k 个亮点作为"鸟群"，向外四散 + 噪声（2s），其余场景保持冻结 | 收到 `act2-shot` 后隐藏取景 UI，等白场 |
| `dark` | birds 结束 | 整个场景压到黑（0.4s，鸟群仍亮） | — |
| `whiteout` | dark 结束 | 白色 + bloom 从中心吞没（1.0s），发 `act2-whiteout` | 收到后开始预载第三幕 |
| `exit` | whiteout 完成 | 发 `act2-camera-exit` `{next:'act3', cut:'hard'}` | 执行 `transition({to:'white', next:'act3'})`，**无渐变** |

## 3. 时序图（T 从"拿起手机"开始，单位秒）

```
T+0.0   [scene] pickup 开始：手机抬起 + 翻转，DOF 0→1，bloom 0.25→0.45
T+0.9   [scene] → act2-camera-enter {screenRect, aspect}
T+0.9   [shell] 显示取景页（框/网格/快门/提示），光标环可点
T+0.9~  [player] 移动鼠标取景；[scene] phoneRT 每帧更新
T+?     [shell] 点击/E → act2-shutter（contentWindow 事件）
T+?+0.0 [scene] 冻结 + 白闪 0.12s + photoTex 停留；→ act2-shot {t}
T+?+0.35[scene] birds 开始（1.2s，粒子四散）
T+?+1.55[scene] dark 开始（0.4s，场景压黑）
T+?+1.95[scene] whiteout 开始（1.0s，白+bloom 吞没）；→ act2-whiteout
T+?+1.95[shell] 预载第三幕
T+?+2.95[scene] → act2-camera-exit {next:'act3', cut:'hard'}
T+?+3.0 [shell] 硬切第三幕（无渐变），解绑 act2 iframe
```

## 4. 事件/接口契约

场景 → 外壳（`contentWindow` 上的 CustomEvent）：
- `act2-camera-enter`：`{ screenRect:{x,y,w,h}, aspect }`（手机屏幕在 CSS px 的矩形，外壳据此对齐取景框）
- `act2-shot`：`{ t, frozen:true }`（快门已按、画面已冻结）
- `act2-whiteout`：`{}`（开始变白，外壳可预载第三幕）
- `act2-camera-exit`：`{ next:'act3', cut:'hard' }`（场景侧结束，外壳接管跨幕）

外壳 → 场景：
- `act2-shutter`：玩家点击快门/E（`contentWindow.dispatchEvent(new CustomEvent('act2-shutter'))`）
- 也可直调 `__act2.camera.shutter()`（同源兜底）

调试参数（场景侧提供，出图/联调用）：
- `?camera=1`：直接进入 camera 状态（跳过 C，手机已抬起）——出图用
- `?cameraShot=1`：自动在 N 秒后按快门（拍转场关键帧用）
- `?cameraSec=<n>`：各段时长缩放（不必真等）
- `?cameraFreeze=1`：冻结在 camera 状态，便于对取景框位置

## 5. 渲染职责边界（必须和外壳对齐）

| 项目 | 场景 | 外壳 |
|---|---|---|
| 3D 手机 / 翻转 / 屏幕内容 | ✅ | — |
| 背景真实场景 + 失焦 + 泛光 | ✅ | — |
| 白闪 / 粒子鸟群 / 压黑 / 泛白 | ✅ | — |
| 取景框、网格、快门按钮、提示文案（宋体） | — | ✅ |
| 光标白环 | — | ✅（已有） |
| 淡入淡出/跨幕硬切 | — | ✅ |
| 第三幕预载 | — | ✅（收到 `act2-whiteout` 开始） |

**不做假画面**：手机上看到的取景 = `phoneRT`（真实场景第二次渲染，480×1002），外壳不得在取景框里画静态图/视频。

## 6. 性能与风险

- 第二遍全场景渲染（135 万点）是主要成本：点在屏幕上更小，仍受顶点/带宽限制。预案：
  1. phoneRT 用 480×1002，必要时降到 30Hz 更新（v0.1 先每帧）；
  2. 取景渲染时只画"取景框内的点"：用 GPU 侧点云 + 视锥/距离 LOD（第三批一起做）；
  3. 实测预算：v0.1 已实测可跑（RTX 5060），后续接 DOF 时再量；超 11ms 就启用 30Hz 更新。
- DOF 用半分辨率模糊 + 深度权重，不做真 bokeh。
- 白闪/泛白不改 exposure，只动 bloom 与白场叠加，避免把 A2 的恒定亮度约定搞乱。
- 鸟群抽取少量点（2k–4k），避免"整团 135 万点同时飞"的爆炸感；具体取哪些点（招牌高亮/手机取景框附近）实现时定。
- 外壳侧：`act2-camera-exit` 之后不要再等 act2 的消息；iframe 可保留到第三幕首帧再销毁。

## 7. 已与 shell-orchestrator 确认（v1.1）

1. `screenRect` CSS px、原点左上、与 anchors 同坐标系 —— ✅ 确认。
2. 快门：外壳点按钮 dispatch `act2-shutter`；玩家在 iframe 内按 E 由 act2 自己接（外壳不转发 E）；**两个入口幂等**（`state!=='camera'` 时 `shutter()` 返回 false）—— ✅ 确认。
3. 白场顺序：`鸟群 → 压黑 → 白吞没`（Lead 拍板）—— ✅。
4. 压黑/泛白由**场景侧**画，泛白接近满屏；外壳只在 `act2-camera-exit` 时补最后一层纯白并硬切（避免两套白叠加色差）—— ✅ 确认。
5. 手机翻转后主视角仍看得到手机（取景框叠在屏幕上），不做全屏取景 —— ✅ 确认。
6. 取景框对齐 `screenRect` 精确、不外扩；`act2-camera-enter` 额外给 `cornerRadius`（实测 ~14.4 px，手机屏幕圆角 ~4 mm）—— ✅ shell 会按此画圆角。
7. `act2-shot` 里附 `photo`（JPEG dataURL）跨幕传给第三幕显示"玩家刚拍的那张"—— Lead 已同步 shell/act3；外壳转发给第三幕即可。
8. `act2-whiteout` 时外壳强制预载 act3（不立刻切），`act2-camera-exit` 时 `Shell.go('act3',{to:'white',...})` 硬切 —— ✅ 确认。
