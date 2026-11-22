# 第三幕 · 市井烟火（act3-splat）运行时

**当前版本（2026-11-21 深夜 2）**　四道拱是竖直柱＋真半圆顶（16:9 开口高 5.34 m、1:1.5），斗拱顶部横段已删，三级线系在同一消失点交接；圆撑在左肩给右上落款留余量。**所有白色元素保持硬边干净白**：线条是硬边半透明白 + 约 1 px 冷/暖色散边（drop-shadow，不是 blur）；标题是**单层半透明毛玻璃字**：字形轮廓内对背景做磨砂（backdrop-filter blur 22px + 亮度 1.24），白字以 `rgba(255,252,240,.72)` 半透明叠在上面；遮罩是字形硬边（不羽化），磨砂层在全部字形出现动画结束后才淡入（书写期间只有一层白字）；`?frost=0` 回到不透明白字。树叶吃鼠标划过处的**平缓窄带波浪**（约 2.4 s 回位）。观众发出的照片与回复收在右下角。现行分镜与验收数据见[梧桐道终章](docs/梧桐道终章.md)。以下保留早期原型记录。

点云街景 + 真模型手机（GLB，独立 `#phone` three 上下文）+ 屏内 QQ UI + 真键盘回复 + 抬头标题收尾。
街景/后期是**裸 WebGL2**；three 只服务于手机机身，且已 **vendor 进本幕** `vendor/three/`
（r187，MIT，见 `vendor/three/VENDOR.md`）—— 不再跨目录引 act1 的 `node_modules`，`viewer.html`
也没有 importmap。升级 three：`node tools/vendor-three.mjs`（校验 `--check`）。
入口：`viewer.html`（外壳 `shell.js` 的 act3 URL 指向它，不需要改外壳 URL）。

状态（2026-11-12 晚）：**最小可跑版本已完成**——C1 机位、淡暖分级、大气散射、丁达尔光柱、
手机点云 + DOM 屏幕、朋友气泡、真键盘输入/IME、抬头、标题、小视差、`end` 消息全部接通；
1280×720 60 fps；`test/shell-e2e.mjs` 在外壳里跑通全流程（真键盘 → Enter → 点击 → orb → 标题 → end）。

---

## 当前试玩方式

双击本目录的 **viewer.html**，在「本地试玩」里选择旁边的 **points.bin**。浏览器不允许 file 页面自行读取邻近二进制文件，这一步只在离线打开时需要。通过 HTTP 或外壳进入则自动加载同一份点云；网络出错或传输中断时也可手动选择文件，不会无限显示加载。没有 WebGL2 的浏览器不能运行此幕。

网页开发直接修改 src 模块；**改 JS 后执行 node tools/build-local.mjs** 同步离线入口 viewer-local.js。它只打包代码，共用原始点云，不需要网络、第三份模型或跨域启动参数。

## 跑起来（HTTP）

```powershell
# 仓库根
python -m http.server 8123 --bind 127.0.0.1
# 独立看（自动开始演出）：
#   http://127.0.0.1:8123/scenes/act3-splat/viewer.html
# 定帧截图（快进到某个时间点后停住）：
#   ...viewer.html?shot=typing
# 外壳里联调：
#   http://127.0.0.1:8123/shell/index.html?dev=1   （dev 面板/控制台 Shell.activate('act3')）
```

浏览器验证一律走全局串行锁（真 GPU D3D11，chrome 钉 6 核）：

```powershell
pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act3 `
     -Command "cd 'E:\Integration\scenes\act3-splat'; node test/shots.mjs 1280x720"
```

---

## 演出时间轴（`src/core/params.js` 的 TIME / `src/play/act3.js` 的文案）

| t（activate 起，秒） | 内容 |
| --- | --- |
| 0.00 | 直切进入：低头（pitch −15°）看手机，屏幕显示第二幕照片占位图，背景景深虚化 |
| 0.9 | 朋友气泡①「晚上吃夜宵来不来？」弹出 |
| 2.4 | 手机轻震 + 气泡②「怎么那么久没反应？」 |
| 3.0 | 悬浮输入条出现（**真键盘输入，回车发送**；IME 用 composition 守卫） |
| Enter | 我方气泡升空 → 1.45 s 后朋友③「行，老地方等你」→ 1.75 s 后「点击放下手机」 |
| 点击 | 手机下坠 + 粒子溶解 + 屏幕熄灭；相机抬头 2.0 s；DOF 从手机对焦拉到街景 |
| +1.5 s | 外壳光球：`orb:spawn` → 每帧 `orb:project` 沿世界贝塞尔穿过街面（2.6 s） |
| +2.0 s | 标题以世界竖面四角透视投影写出「市井烟火」（手绘笔顺遮罩），光球飞出画面 |
| +4.3 s 起 | 不可操作，只剩视差（±1.4° / ±1.0°）与鼠标划过处的平缓窄带波浪（约 2.4 s 回位） |
| 之后 | 无限停留，不再发 `end`（外壳不会据此切黑） |

---

## URL 参数（调机位/调色用）

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `?cam=forward:N` | 2.0 | 起始机位沿 fwd 前移（米）——N=0 是 meta 原始机位，左右会露天空盒 |
| `?dyaw=` / `?pitch=` | +4 / 0.9 | 机位 yaw 偏移（度）/ 抬头后的 pitch |
| `?entryPitch=` | −15 | 低头看手机的 pitch |
| `?fov=` | 45 | 垂直 fov（16:9 下横向约 72°） |
| `?grade=` | pale | `pale` / `paledusk` / `dusk` / `day` |
| `?fog=0/1` `?fogDist=` `?fogMax=` | 1 / 118 / 0.26 | 大气散射：远处变淡/变亮/偏冷 |
| `?rays=0/1` `?rayAmt=` | 1 / 1.6 | 丁达尔光柱 |
| `?frost=0` | 开 | 关掉标题毛玻璃：白字回到不透明 `#fffdf5`，不磨砂背景 |
| `?post=0` | 1 | 关掉整条后期（对照"标准像素粒子"用） |
| `?dof=0/1` `?dofStrength=` `?dofMaxCoc=` `?focusEntry=` `?focusStreet=` | 1 / 0.052 / 0.0145 / 0.26 / 8.5 | 景深 |
| `?bloom=0/1` `?bloomStrength=` `?bloomThr=` | 1 / 0.24 / 0.84 | bloom |
| `?archAspect=N` | 0 | 圆拱开口高宽比：0=按画幅（16:9 用 1.5，竖屏取能容纳四拱顶的最大值）；N=指定比例（2 = 字面 1:2，四拱顶全出画） |
| `?exposure=` `?lift=` `?contrast=` `?sat=` `?curve=` `?grain=` `?vig=` `?nearContrast=` `?shoulder=` | 见 `params.js` | 分级 + 高光 shoulder（默认 0.84） |
| `?phoneDist=` `?phoneLow=` `?phoneTilt=` | 0.265 / −0.02 / 0.32 | 手机在手里的距离/高度/倾角（A/B 屏占比用） |
| `?phoneStyle=` `?phoneDim=` `?phoneDensity=` | structured / 0.85 / 1.0 | 机身点云风格（`structured` 新 / `noise` 旧对照）、整体明度、密度 |
| `?shot=enter\|msg1\|msg2\|typing\|sent\|reply\|tap\|raise\|title\|end` | — | 快进到固定时间点并停 rAF（截图/回归） |
| `?t=N&freeze=1` | — | 快进到 N 秒 |
| `?bench=1` | — | 跳到标题阶段并保持主循环（帧率基准） |
| `?preload=1` | — | 只加载不启动（外壳预载队列用；仍上报 ready） |
| `?autoplay=1` | — | 独立打开时自动开始（默认独立打开也自动开始） |
| `?hud=1` | — | 调试 HUD |

---

## 外壳消息协议（契约 v0.1 §4）

**发**：`ready {assetBytes}`（点云加载完 + 首帧画好后）、`progress {p}`（流式下载，~每 5%）、
`input {locked:false}`（activate 时一次）、`orb:spawn {x,y,space:'screen'}` / `orb:project {x,y}`（每帧）/
`orb:flyTo`（兜底飞出画面）、`orb:hide {}`（**需外壳新增 case**，见下）、`end {}`。
**收**：`preload`、`activate`、`pause`、`resume`、`photo {dataURL|url|blobUrl}`、`mute`、`seek {t}`。

照片接口：第二幕相机页 → 外壳 → 第三幕 `photo` 消息；第三幕 `handleMessage('photo')` 直接
`phoneScreen.setPhoto(url)`，换掉占位图。也可调试 `window.__act3.setPhoto(url)`。
`setPhoto` 是**先解码、onload 后才替换**（不会闪旧占位图），`onerror` 保留当前图不变白；
支持 `dataURL / url / blobUrl`（外壳完整信封 `{v,type,act,from,seq,payload}` 已实测）。
`test/photo-test.mjs` 覆盖：正常解码替换 / 坏图回退占位 / `photo` 消息路径（PASS）。

### 手机跨幕一致性（act1 审计，2026-11-12）
- 机身 `73.6×152×8.0 mm`，屏幕 **`68.7×148.8`**（单侧边框 **2.45 mm**，机身/屏宽 = 1.0715，对齐 act1）。
- 屏幕 DOM quad 与 `SCREEN` 常量同源，四角单应每帧重解 → 与机身内框自动对齐。
- 中框/边框粒子线性色 `[0.86,0.83,0.78]`（≈sRGB 227，act1 白机观感），玻璃盖板保持深色。
- 机身点云 = 外圈金属虚线 + 内圈暗边 + 屏幕倒角环 + 2 圈窄边框 + 右侧侧键；**不铺背板/背面轮廓/摄像头岛**
  （透视会把背面点甩到轮廓外形成"白噪带"，这是旧版"噪点框"的根因）。

### 点云道具清晰度（与 act2 统一，2026-11-13）
| 规则 | 第三幕取值 |
| --- | --- |
| 点径 = 屏幕投影间距 × 倍数（`uDotRatio`，`clamp(3s, 1.1s, ratio×s)`） | **`uDotRatio = 1.35`**，点距 0.8 mm |
| 兰伯特烘焙 | **`0.58 + 0.50·lambert + 0.18·top`**（top = 朝上的法线分量） |
| 剪影点加权（法线与视线接近垂直） | 亮度 **×1.18**；尺寸不放大（×1.0，避免"毛边"探出形状） |
| 入场 DOF | 对焦 0.265 m / 强度 0.020 —— 背景虚化但手机本体不被糊成灰团 |
| 手机俯角 | `phoneTilt = 0.14`（≈8°，避免侧壁投影成"第二条粗边框"） |
| **道具漂移** | **`drift = 0`**（场景点云有 1 cm 振幅的"呼吸"漂移，道具吃这个漂移会散成晕） |

实现：机身按固定步长网格采样（正面边框 + 侧壁 3 层 + 屏幕倒角 + 侧键，~4973 点），法线解析可得、
明暗与尺寸烘进 16B 记录；`?phoneStyle=shaded|structured|noise` 可 A/B。

### U18 自查（"粒子散"）——根因：道具吃了场景的全局漂移
- 场景点云顶点着色器有 `p += uDrift * 0.010 * 呼吸波`；手机在 0.26 m 处，1 cm 漂移 = **±33 px** →
  机身点被抖成"散点晕"、点之间出现缝隙。**道具必须 `drift = 0`**（第三幕手机已改，场景保持呼吸）。
- 自查数据（1280×720 入场机位）：
  - 轮廓外散点：程序检查 `pointsOutside1mm = 0`，最外点只到侧键 **0.35 mm**；像素抠图 bbox 322×560 → **257×510**，
    连通域 1084 → **16**，落在整体 bbox 外的组件 **0**。
  - 点径一致性：全部 4973 点 `size/间距 = 1.331`（改前 rim×1.45 时侧壁 1.75–2.0）。
- 复现：`test/u18-probe.mjs`（出 flat 抠图 + 统计）→ `python tools/u18_report.py`（出对照图 + JSON）。
  图：`_work/shots/u18_silhouette_before_after.png`、`u18_scene_before_after.png`、`u18_rim_size_ab.png`。

### 手机屏照片的"相机成像"处理（2026-11-13）
默认开启（`?photoGrade=0` 关）：轻微对比/饱和提升 + 高光晕（模糊副本 screen 叠加）+ 暗角 + 胶片颗粒
+ 暖/冷分离色调，让屏幕内容读起来像"用手机拍的照片"而不是渲染帧截图。
处理层全是 CSS（`#screen.graded ...`），**对 `photo` 消息送来的真实照片自动生效**。

**需要外壳改的 2 件小事**
1. `orb:hide` 消息（`shell.js` switch 加 3 行）——没有它时第三幕会自动把光球 `orb:flyTo` 飞出画面兜底；
2. activate 后 `iframe.focus()`，否则玩家要先点一下画面键盘才进得来（本幕已有"点一下画面即聚焦"兜底）。

---

## 音频事件点（本幕不接音频，只 emit）

`core/bus.js` 的 `AUDIO`：`audio:enter`（入场）、`audio:bubble`（每条气泡）、`audio:buzz`（手机震）、
`audio:typing`（键入，30 ms 节流）、`audio:send`（回车发送）、`audio:phoneDown`（点击放下手机）、
`audio:title`（标题淡入）、`audio:orb`（光球出现）。文件名/素材由 lead 按 `docs/音频清单-v0.1.md` 接。

---

## 结构

```
viewer.html              入口（canvas + #ui DOM 层 + #pick 就绪探针）
styles.css               气泡 / 输入条 / 标题 / 提示 / 载入
src/main.js              启动、阶段机、主循环、外壳消息、调试接口 window.__act3
src/core/{params,camera,bus,msg,tween}.js
src/gfx/{gl,points,sky,post,screen,frost-layer}.js     GL 工具 / 点云 / 天空 / 后期 / 手机屏单应
src/scene/{phone,lightshafts}.js           手机点云 / 丁达尔光柱
src/play/act3.js         文案 + 世界锚点 + 光球轨迹
src/ui/{bubbles,input,title,hud}.js
media/photo-placeholder.jpg               手机屏占位照片（第二幕真照片接上后替换）
test/                     perf-probe / shots / bench / shell-e2e / debug
tools/                    离线探针（机位扫描 / 朝向导 / 调色 mock / 占位图生成）
```

后期管线：天空 → 场景点云 → 手机点云（都写 RT + 深度纹理）→ DOF(1/2) → bloom(1/2+1/4) →
合成（全分辨率细节 + 按 CoC 混 DOF + 玻璃 + 分级/颗粒/暗角/光柱）。

---

## 测试

| 脚本 | 用途 |
| --- | --- |
| `node test/shots.mjs 1280x720 enter,msg2,typing,sent,tap,title` | 分镜截图到 `_work/shots/` |
| `node test/shots.mjs 1280x720 title +rays=0` / `+rays=1` | 光柱前/后对照（文件名带 tag） |
| `node test/shots.mjs 1280x720 title +post=0 +fog=0` | 标准像素粒子基底 |
| `node test/bench.mjs 1280x720` | 帧率基准（Radeon 890M / D3D11：**60.1 fps**，worst 21.9 ms；需先起 `tools/dev_serve.py --port 8123`） |
| `node test/avenue-stills.mjs` | **整页门禁**：拱廊几何/线系层级、标题可读性、晶雾边界、漏天、照片与全流程（PASS） |
| `node test/frost-type.mjs` | 标题毛玻璃自查：硬边（不羽化）、字形内背景磨砂、亮度不脏不暗、frost-off 干净白（PASS） |
| `node test/poke.mjs` | 鼠标扰动：仅标题阶段 / 平缓窄带波浪 / 2.4 s 全衰减 / 真实指针路径（PASS） |
| `node test/shell-e2e.mjs` | 外壳联调全流程（真键盘 → Enter → 点击 → orb → 标题 → end，PASS） |
| `node test/photo-test.mjs` | 照片接收端：解码后替换 / 坏图回退 / photo 消息路径（PASS） |
| `node tools/pointcloud-selftest/probe.mjs …` + `python tools/pointcloud-selftest/report.py --dir …` | **通用点云道具自查**（bbox/连通域/越界组件/点径一致性 → PASS/FAIL；判据见 `docs/验收台账.md`） |
| `node test/debug.mjs` | 打开页面打印 console/pageerror 与就绪状态 |
| `python tools/cam_search.py` / `cam_scan2.py` | 机位命中率扫描（前移 N 米 × yaw/pitch） |
| `python tools/look_preview.py` | 调色/光柱方向离线 mock（挑方向用，非运行时） |

---

## 已知问题 / 待办

- 外壳 v1 没有 `orb:hide`（本幕用 flyTo 兜底）；预载队列 v2 尚未接（`?preload=1` 已支持）。
- 独立试玩用 `media/photo-placeholder.jpg`；外壳把第二幕照片经 `photo` 消息送入（`setPhoto` 解码后才替换）。
- 圆拱开口默认按画幅取 1:1.5（16:9 净高 5.34 m，只有最远一道拱顶在画内）；`?archAspect=2` 是字面 1:2 对照，四道拱顶全出画。竖屏按“四拱顶可见”求解（约 1:2.65）。
- 标题是单层半透明毛玻璃字：磨砂层与题签共用 matrix3d，用 1:1 纸张像素字形 PNG 遮罩（不设 mask-size，避免偏移第二层）+ backdrop-filter blur 34px/亮 1.22/白纱 .14；白字 alpha .40；透明度跟随 --ink；字内梯度 4.4 vs 街景 11.0（严格去白字/白纱实测）、硬边 1.6 px；`?frost=0` 回到不透明白字。
- 白字绝对软边下限约 1.8 px 来自题签的 3D 贴面栅格化。要 ~1 px 需重排纸面尺寸，未做。
- 线条是硬边半透明白 + 约 1 px 色散边（`avenue.css` 的 drop-shadow，0 模糊），线条边缘实测 1.02 px；要更淡改 `curb.js` 的 alpha 表。
- `viewer-local.js` 是预构建离线包：改 JS 后必须 `node tools/build-local.mjs`，否则双击打开的离线入口仍是旧代码。
- 手机机身只有一条路径：`src/gfx/phone3d.js` + `assets/k100.glb`（离线包把 GLB 内联成 data URL，双击也能拿到真机）。GLB 拉不下来是 **fail loud**（`#err` + `#pickText` 可见），不再静默回退点云；`?phone=0` 只表示不显示机身。旧的程序化点云机身保留在 `src/scene/phone.js`（已无人 import，勿再接线）。
- three 是 **vendored** 的（`vendor/three/`，结构与第二幕 `act2-runtime/vendor/three` 一致；addons 的裸 `three` 已改成相对路径，所以不需要 importmap）。两种静态服务器根（仓库根 / `scenes/act3-splat` 根）都能直接跑；`test/avenue-stills.mjs` 的第二段会断言该根下所有请求都是 200。
- 手机屏占比、输入条位置按 1280×720 调；标题是世界竖面投影，随视口重排（宽高比 ≤0.82 切两列）。
- 光柱目前是屏幕空间（以世界太阳方位为准），落点与地面光斑同向但未逐条对齐；可换世界空间带状 billboard。
- `points.bin` 左侧 yaw ≲ −30° 会露重建边界；本幕只允许 ±1.4° 视差，不会触发。

## 高光 rolloff 结论（已达标，不再加）
- 实测 entry：>240 像素 **0.69%**、p99 **238.6**；title：>240 **0.92%**、p99 **239.6** → **无硬 clip 大片**；
- 再加 rolloff 只会整体发灰，**按已达标记录**（shoulder peak 0.97 / knee 0.86）。
