# 第三幕 · 「市井烟火」施工方案 v2（待确认）

> 范围：`scenes/act3-splat/**`。入口仍是 `viewer.html`（外壳 `shell.js` 的 act3 URL 指向它，不改外壳）。
> 对齐：`docs/剧本与幕说明书.md` v0.3 §6/§2/§3；`docs/缝合契约-v0.1.md` §2–§6；
> 以及 lead 转达的 4 条新要求（2026-11-12 17:44）：左右修正、前移机位、淡梦幻+大气散射+丁达尔、音频事件点。
> 本轮**没有大改**任何页面；新增的都是只读探针/离线预览脚本（见 §10 文件清单）。

---

## 0. 本轮结论（先看）

1. **左右镜像已定位：viewer 的手性错，不是数据。**
   - `points.bin` 与参考实现 `assets/points.bin` **MD5 相同**（`07A00D06…43BB`）→ 导出没翻 X。
   - 参考实现用 homography 分解给的显式基向量（`right=[0.973,0.003,-0.233]`，`right×up=-fwd` 是右手基）；
     当前 `viewer.html:171-172` 用 `right=norm(cross(UP,fwd))`，同一 fwd 下 `cross(UP,fwd)=-cross(fwd,UP)`
     → 画面左右镜像（`right×up=+fwd`，左手基）。截图对照见 `_work/notes/viewer-before-*.png`
     与 `shell/screenshots/10-act3.png`：当前 viewer 的"阳光大道在右、暗人行道在左"，视频帧与离线渲染都相反。
   - **修法**：`right=norm(cross(fwd,UP)); up=cross(right,fwd);`（天空 pass 共用这组基）。WASD 的 `rt=cross(f,UP)` 不动。
2. **机位**：`meta.start_cam` 在点云边缘（bbox zmax=2.49，相机 z=2.79），左右两侧基本没有点 → 这就是"诡异天空盒"的来源。
   沿 fwd 前移 **2 m** 后四周覆盖从 `L=0.8%/R=2.2%/TR=15.5%` 提升到 `L=81%/R=82%/TR=98%`（640×360 命中率，含点径）。
   推荐 **N=2 m + yaw +4°**（构图最接近视频），备选 N=3/+8°。
3. **fov**：16:9 下 `fov_v=45°`（横向 ~72°）与 `36.9°`（横向 ~61°）各出一版候选；**推荐 45°**（近景道具/树冠更有包围感），
   36.9° 作为"更接近视频镜头"的备选。
4. **调色/光**：给三组候选（`candidates_sheet.png`）：**C1 淡暖梦幻（推荐）** / C2 黄昏琥珀 / C3 晴日清透；
   大气散射与丁达尔光柱都做成可开关参数（`?fog=0/1`、`?rays=0/1` + 强度）。
5. **音频**：本幕不接音频；在打字/气泡/发送/放下手机/标题/光球 6 个时点留 `emit('audio:xxx')` 调用点。
6. **技术选型不变：裸 WebGL2**，不引 three（理由见 §1）。基线实测：RTX 5060 Laptop / D3D11 / WebGL2，
   half-float RT 与深度纹理都支持，当前裸 viewer 137 万点 **640×360 与 1280×720 都是 60.1 fps**（rAF 封顶，余量待加后期后复测）。

---

## 1. 技术选型：裸 WebGL2（不引 three）

| 维度 | 裸 WebGL2（选它） | 引 act2 的 vendor/three r187 |
| --- | --- | --- |
| 现有代码 | 点云渲染已跑通 137 万点 60 fps，只补后期 | 点云着色器/点径规则要整套搬进 ShaderMaterial |
| 体积/启动 | 0 额外依赖；22 MB 点云是唯一大件，解析零拷贝 | +2.2 MB vendor；预载窗口多一次模块解析 |
| 后期 | 6 个全屏 pass 自己管，尺寸/降级/精度可控 | act2 PostFX 可照抄，但仍是自定义 shader |
| 需要的几何 | 只有"点"和"全屏三角"，场景图/材质/光照都用不上 | 无优势 |
| 60 fps | 与现在同一绘制路径 + 全屏后期（实测 half-float/深度纹理均支持） | 多一层状态管理的不确定项 |

搬 act2 `post.js` 与 act1 `postfx/dof.js` 的 **GLSL 与参数模型**（不加依赖），配 ~300 行 `gfx/gl.js` 即可。

---

## 2. 渲染方案

### 2.1 Pass 管线（每帧）

```
① 天空   → RT.scene          程序化暮色天空 + 太阳盘 + 地平线雾（全屏三角）
② 场景点 → RT.scene + depth  137 万点（沿用现有 VS + 距离雾/分级）
③ 手机点 → RT.scene + depth  程序化手机点云（~2.5 万点，uModel=挂载矩阵）
④ DOF    → RT.dof（1/2）     12 tap 黄金角 gather，CoC 由深度反推；入场对焦手机（~0.24 m），抬头拉到 ~8.5 m
⑤ 亮部   → RT.half（1/2）    软膝阈值
⑥ bloom  → half↔halfB / q↔qB 两级高斯
⑦ 合成   → 画布             DOF + bloom + 分级 + 大气雾 + 颗粒 + 暗角 + 曝光
```

- 降级：无 `EXT_color_buffer_float` → 8 bit RT + 降 bloom（实测本机支持 half-float）。
- **先做"标准像素粒子 + 分级"确认基底**，再开 DOF（照 lead/用户要求）。所有后期项都有 URL 开关，A/B 用。

### 2.2 点云与朝向

- 场景点云原样（不重采样）；VS 加：**距离雾**（按 z 混向雾色，把扫描边界融进暮霭）+ 暖色预乘。
- **相机基**：`right=cross(fwd,UP)`（修正镜像）；天空 pass 与点 pass 共用；WASD 的 `rt=cross(f,UP)` 不变。
- **入场机位（推荐）**：`eye = meta.start_cam.pos + fwd_h * 2.0`，`yaw = 176.9° + 4°`，`pitch = 0.9°`，`fov_v=45°`。
  URL：`?cam=forward:2&dyaw=4&pitch=0.9&fov=45`（`?cam=forward:N` 可扫 0–7 m；候选指标见 §8）。
- **抬头机位**：同一位置，pitch 0.9°（或 +4°），fov 不变；收尾视差 yaw ±1.4°/pitch ±1.0°。
- 入场低头：pitch −15°（手机在画面下半、屏幕投影宽 ~280 px @720p）。

### 2.3 大气散射（新，`?fog=1` 默认开）

点 fragment/合成阶段按视距混雾色：**远 → 变淡、变亮、偏冷**；近处保留扫描原色。
实现两处：① 点 shader 里按 `z` 先混一步（便宜、参与 DOF/bloom）；② 合成 pass 再做一次随屏幕的柔和空气感。
参数：`?fogAmt=0.8&fogDist=26&fogTint=0.03`（默认值待出图定）。

### 2.4 丁达尔光柱（新，`?rays=1` 默认开）

- 世界空间 **带状 billboard**（若干条），方向与太阳一致（`SUN_DIR≈(-0.62,0.35,-0.70)`），
  落地接地面已有光斑；叠加方式：加色、低强度、随距离/深度淡出，**避开近景树叶（按场景深度做遮挡衰减）**。
- 与光斑对齐：从扫描里的亮斑（地面高光区）反推 3–5 条光柱的落点，人工校准一次写进配置。
- 参数：`?rays=0/1`、`?rayAmt=1.0`、条数/角度/宽度在 `scene/lightshafts.js` 配置表里。

### 2.5 调色（三候选，`?grade=pale|paledusk|dusk|day`）

- **C1 淡暖梦幻（推荐）**：低对比、提亮暗部、低饱和、暖白高光 + 轻微空气感。对应 `?grade=paledusk`。
- **C2 黄昏琥珀**：用户已确认的黄昏方向，收敛曝光/饱和度后的暖橙（`?grade=dusk`）。
- **C3 晴日清透**：接近视频原始阳光，作为对照（`?grade=day`）。
- 分级放在**线性空间**做，最后胶片 S 曲线 + 颗粒 1.5–2% + 暗角 0.25；所有值走 `params.js` 一张表。

### 2.6 手机：点云本体 + DOM 屏幕

- 本体：程序化点云（圆角机身/中框/摄像头岛/听筒），~2.5 万点，暖灰+黑边，"稀疏带颗粒"；挂在世界坐标挂载矩阵上。
- 屏幕：DOM（照片 + 极简相册 UI），每帧四角投影 → 3×3 单应 → `matrix3d`（复刻第一幕数学，含"相机后方隐藏"保护）。
  屏幕永远锐利；照片先放占位图（第二幕出图裁切），后续接口见 §6.4。
- 入场：手机在眼前 ~0.22 m，屏幕投影宽 ~280 px @720p；持机微晃 ≤1.5 px。
- 放下手机：下坠 0.18 m + 前倾 22° + 粒子 dissolve（1.2 s），屏幕熄灭淡出。

---

## 3. 分镜时间轴（秒级）

> t=0 为收到 `activate`。★ = 等玩家操作，不自动推进（说明书 §6「不做兜底」）。数字都在 `play/act3.js` 数据表里。
> 每个 ★/节拍点同时 `emit('audio:xxx')`（见 §4.5）。

| t (s) | 段 | 画面 | 交互 / 音频事件 |
| --- | --- | --- | --- |
| 0.00 | **P0 直切进入** | 已是低头机位：手机在画面下半、屏幕亮起第二幕照片；背景景深虚化；无淡入（外壳白幕直接揭开） | `audio:enter` |
| 0.00–0.45 | | 屏幕亮度 0.65→1.0、DOF 落定、持机微晃 | |
| 0.90 | **P1 消息①** | 气泡「晚上吃夜宵来不来？」从手机右上弹出（弹簧 260 ms、轻微漂移） | `audio:bubble` |
| 2.40 | **P2 消息②** | 手机轻震（画面 2 px/150 ms）；气泡「怎么那么久没反应？」弹出（230 ms） | `audio:buzz` + `audio:bubble` |
| 3.00 | **P3 输入** | 悬浮输入条淡入 + 提示「直接打字 · 回车发送」；尝试 auto-focus | ★ 键盘打字，每键 `audio:typing`（节流 30 ms） |
| Enter | **P4 发送** | 我方气泡升空（350 ms）→ 输入条收起；+0.25 s「正在输入…」三点；+1.45 s 朋友气泡③（文案待定，建议「行，老地方等你」）并轻震；+1.75 s 提示「点击放下手机」 | ★ 点击任意处；`audio:send` `audio:buzz` `audio:bubble` |
| click+0.00 | **P5 放下手机/抬头** | 屏幕熄、手机下坠/前倾、粒子 dissolve（1.2 s）、气泡淡出 | `audio:phoneDown` |
| click+0.20 | | pitch −15°→+0.9°（2.0 s）；DOF focus 0.24→8.5 m；曝光 1.0→1.06 | |
| click+1.50 | **P6 光球** | `orb:spawn` 画面右下 → 每帧 `orb:project` 沿世界贝塞尔弧线穿过街面（2.6 s） | `audio:orb`（可后置） |
| click+2.00 | **P7 标题** | 「市井烟火」淡入：opacity 0→1（2.2 s）、blur 6→0、字距 0.55→0.28em、上浮 14 px；下方 1 px 横线展开 | `audio:title` |
| click+4.30 | | `orb:hide`；标题全清晰 | |
| click+4.30–9.0 | **P8 收尾** | 只剩鼠标视差（±1.4°/±1.0°，阻尼 3.5/s）+ 颗粒/暗角呼吸 | |
| click+9.00 | **P9 结束** | `end {}` → 外壳黑场 1.6 s | |

固定段：4.2 s 到可打字 + 3.2 s 到可点击 + 9.0 s = **≈16.4 s + 打字时间**（目标全段 18–22 s）。

---

## 4. 交互与音频事件点

- **打字**：悬浮 `<input>`（可见、可聚焦、IME 原生）；`compositionstart/end` 与 `isComposing` 守卫 Enter；
  空输入不发送；限 40 字；auto-focus 失败时改为「点一下画面 → 打字」；点击任意处聚焦。
- **气泡**：世界锚点 → 每帧投影 → `translate3d + scale`（billboard，不旋转），白玻璃底 + 深色字（清晰优先）。
- **放下手机**：场景任意处 `pointerdown`（不是点气泡）。
- **收尾**：鼠标归一化 → 目标偏移，指数阻尼；不 pointerlock、不做可点提示；`end` 只发一次。
- **音频事件（只留调用点，不接文件）**：

| 事件 | 时机 | payload |
| --- | --- | --- |
| `audio:enter` | activate 后入场落定 | `{t:0}` |
| `audio:bubble` | 每条朋友气泡弹出 | `{index:1..3}` |
| `audio:buzz` | 手机轻震 | `{}` |
| `audio:typing` | 每键入（30 ms 节流） | `{count}` |
| `audio:send` | 回车发送 | `{}` |
| `audio:phoneDown` | 点击放下手机 | `{}` |
| `audio:title` | 标题开始淡入 | `{}` |
| `audio:orb` | 光球飞过（可选） | `{}` |

实现：`core/bus.js` 上 `emit('audio:*')`；等外壳音频总线（契约 §8）落地后，在 `core/msg.js` 里加一层转发即可，本幕其余代码不动。

---

## 5. 文件结构

保持 `viewer.html` 唯一入口，内部拆模块：

```
scenes/act3-splat/
├─ viewer.html              入口：canvas + DOM 层（气泡/输入/标题/载入遮罩/#pick）
├─ styles.css               以上 UI 样式
├─ src/
│  ├─ main.js               启动、阶段状态机、主循环、URL 参数、外壳消息接线
│  ├─ core/{bus,msg,camera,params,tween}.js
│  ├─ gfx/{gl,points,sky,post,screen}.js
│  ├─ scene/{phone,lightshafts}.js
│  ├─ play/{director,act3}.js
│  └─ ui/{bubbles,input,title,hud}.js
├─ media/photo-placeholder.jpg   第二幕照片占位（出图裁切）
├─ test/{perf-probe,shots,shots-final,shell-e2e}.mjs
├─ tools/{probe_scene,cam_search,cam_scan2,pose_check,flip_check,look_preview}.py
└─ README.md                操作/参数/结构
```

---

## 6. 接口清单

### 6.1 场景 → 外壳

| type | payload | 时机 | 外壳现状 |
| --- | --- | --- | --- |
| `ready` | `{assetBytes}` | 点云加载完 + 首帧已渲染 + `#pick` 隐藏后 | ✅ |
| `progress` | `{p}` | `points.bin` 流式下载中（每 ~5%） | ✅ |
| `input` | `{locked:false}` | activate 时一次 | ✅ |
| `orb:spawn` | `{x,y,space:'screen',scale}` | 抬头到位前 0.5 s | ✅ |
| `orb:project` | `{x,y}` | 光球飞行期间每帧（2.6 s） | ✅（`moveTo` 会清 flight） |
| `orb:hide` | `{}` | 标题淡入 40% 时 | ❌ **需外壳加 case** |
| `end` | `{}` | 标题停 4 s 后 | ✅ |
| `photo`（收） | 见 6.3 | 第二幕白屏前 | ❌ 契约新增 |

### 6.2 外壳 → 场景

| type | 处理 |
| --- | --- |
| `preload` | 已加载则忽略（不启动、不跑 rAF）；`?preload=1` 同义 |
| `activate` | 启动演出；**外壳应 `iframe.focus()`**（键盘输入要进本幕） |
| `pause` / `resume` | 停/续 rAF 与时间轴 |
| `mute` / `seek` | 忽略（seek 用 URL `?t=`） |

### 6.3 需要外壳 / 第二幕配合（共 5 处，都很小）

1. `orb:hide` 消息（`shell.js` switch 加 3 行）。
2. 切进第三幕用"直切"：`go('act3',{to:'white',duration:900,hold:150,outDuration:0..150})`（现在是 900 ms 渐变）。
3. `activate` 后 `entry.iframe.focus()`。
4. 预载：v2 队列对 act3 用 `?preload=1` 隐藏加载、白幕里 `activate`。
5. 照片：act2 相机页面快门后把照片（dataURL）发给外壳，外壳在 `activate('act3')` 时转发
   `{type:'photo', payload:{dataURL, aspect}}`；契约 `docs/缝合契约-v0.1.md` 新增此类型（lead 统一改）。
   真实照片接上前，第三幕用 `media/photo-placeholder.jpg`。

### 6.4 音频

本幕只 `emit('audio:*')`（§4 表）；文件名/素材由 lead 按 `docs/音频清单-v0.1.md` 接，当前不接线。

---

## 7. 验证与验收

一律走全局串行锁（不要直接起 Chrome）：

```powershell
pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act3 -Command "cd 'E:\Integration\scenes\act3-splat'; node test/xxx.mjs"
```

| 项 | 工具 | 标准 |
| --- | --- | --- |
| 帧率 | `test/perf-probe.mjs`（后续加后期版） | 1280×720 稳态 ≥58 fps、p99 帧 ≤25 ms（基线 60.1 fps） |
| 画面 | `test/shots.mjs`（640×360）/ `shots-final.mjs`（1280×720） | 低头/气泡/输入/抬头/光球/标题各 1 张，逐张目检 |
| 交互 | `test/shell-e2e.mjs` + `page.keyboard` | 真键盘输入 → Enter → 我方气泡 → 回复 → 点击 → 标题 → 收到 `end` |
| 协议 | `shell-e2e.mjs` | `ready`/`orb:spawn`/`orb:project`/`orb:hide`/`end` 齐全 |
| 预载 | `?preload=1` | 加载完但不演出、不跑 rAF；收 `activate` 才动 |
| 无报错 | 全部脚本挂 `pageerror` | 0 未捕获异常 |

---

## 8. 机位扫描数据（本机离线，640×360 命中率 %）

以 `meta.start_cam` 为基准沿 fwd 前移 N 米、yaw 偏移、pitch 0.9°：

| N | TL | TR | L | R | 全画面 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | 37.5 | **15.5** | **0.8** | **2.2** | 55.5 | 现状：左右两侧空（"天空盒"） |
| 1 | 80.4 | 46.6 | 65.6 | 5.0 | 83.4 | 右边缘仍空 |
| **2** | **97.9** | **87.0** | **88.9** | **38.3** | **93.7** | 推荐基准（再 yaw+4° → L 81/R 82/TR 98） |
| 3 | 99.8 | 84.6 | 86.2 | 42.0 | 92.1 | 备选 |
| 4 | 90.8 | 85.6 | 75.7 | 57.9 | 91.1 | 更深、构图偏"树里" |
| 5 | 98.3 | 83.4 | 92.5 | 69.1 | 90.1 | 边界更好，但开始贴树 |
| 7 | 93.7 | 95.0 | 76.1 | 76.2 | 80.2 | 最近点 0.06 m（有贴脸风险） |

→ 候选：**A = N2/yaw+4/p0.9**（推荐）、B = N3/yaw+8/p4、C = N4/yaw+4/p4。

---

## 9. 待确认

1. **候选组**（`_work/notes/looks/candidates_sheet.png`）：C1 淡暖梦幻（推荐）/ C2 黄昏琥珀 / C3 晴日清透——选哪组？
2. **机位**：A（N2/+4°，推荐）/ B（N3/+8°）/ C（N4/+4°）——选哪个？fov 45°（推荐）还是 36.9°？
3. **标题字体/位置**：系统宋体（STSong/SimSun）、画面中央偏上 1/3、字距收敛 + 下方 1 px 横线；需要别的字体文件请给。
4. **朋友第三条文案**：建议「行，老地方等你」；有别的文案更好。
5. 光球驱动：每帧 `orb:project` 贴世界轨迹 + 结束时 `orb:hide`（需外壳加 hide）。

---

## 10. 本轮产出的离线依据（都在 `_work/notes/`，不进运行时）

| 文件 | 内容 |
| --- | --- |
| `viewer-before-startcam.png` / `-pitchm15` / `-pitchp4` | 当前 viewer 三个机位截图（证明镜像 & 边界） |
| `act3-flip-ref-fov36/50.png`、`act3-flip-mirror-*.png` | 同一参考机位：正确基 vs 镜像基 |
| `act3-pose-ref.png` / `act3-pose-meta.png` / `act3-pose-sheet.png` | 参考 START vs meta 机位 vs 视频帧 |
| `camscan/n2_fov45.png` … `n6_fov45.png`、`camscan.csv` | 前移机位原始渲染 + 指标 |
| `looks/candidates_sheet.png` | **三组候选（机位×fov×调色，rays on/off）** |
| `looks/comp_sheet.png` | 三机位 × 两 fov 构图对照 |
| `looks/look_sheet.png` | 四档调色 × rays on/off |
| `looks/compare_video.png` | 候选 C1 vs 视频第 65 帧构图对照（视频竖屏、视野更窄，只作定性） |

---

## 11. 实现进度（2026-11-12 18:50，最小可跑版已完成）

按 lead 的 5 条拍板（C1 / 机位 A / fov45 / 宋体字体栈 / 文案）与 4 条新要求落地，**已经是可跑版本**：

| 能力 | 状态 |
| --- | --- |
| 镜像修正（`right=cross(fwd,UP)`） | ✅ |
| C1 机位 A（forward 2.0 / dyaw +4 / pitch 0.9 / fov 45） | ✅ `?cam=` 可调 |
| 淡暖分级（lift/contrast/sat/S 曲线/颗粒/暗角）+ 近景对比回收 17% + 天顶轻冷 | ✅ |
| 大气散射（点 shader 按视距混雾色：远→淡/亮/偏冷） | ✅ `?fog=0/1` |
| 丁达尔光柱（屏幕空间、以世界太阳方位为准，可开关） | ✅ `?rays=0/1&rayAmt=`，默认 1.6 |
| 天空（程序化暮色 + 太阳 + 低频云） | ✅ |
| 景深（入场对手机 0.26 m → 抬头 8.5 m；全分辨率细节按 CoC 混 1/2 DOF） | ✅ `?dof=0/1` |
| 手机点云本体（~3 万点程序化）+ DOM 屏幕单应贴合 | ✅ |
| 手机屏照片（占位图）+ `photo` 消息接收入口 | ✅ 占位；真照片接消息即可 |
| 悬浮气泡 ×3（世界锚点 → 每帧投影，弹簧弹出） | ✅ |
| 真键盘输入 + IME 守卫 + Enter 发送 + 我方气泡 | ✅ 外壳内 e2e 通过 |
| 点击放下手机 → 粒子溶解 → 抬头 | ✅ |
| 光球 `orb:spawn` / 每帧 `orb:project` / 飞出画面 + `orb:hide` | ✅ |
| 标题「市井烟火」（宋体字体栈）+ 小视差 | ✅ |
| `end` 消息 | ✅ 外壳 e2e 里收到 |
| 音频事件点（8 个 `emit('audio:*')`） | ✅ 只留调用点 |
| `?preload=1` / `ready` / `progress` / `pause` / `resume` | ✅ |

**实测**：1280×720 稳态 **60.1 fps**（RTX 5060 Laptop / D3D11，后期全开），`test/shell-e2e.mjs` PASS
（真键盘「好」→ Enter → 点击 → title → end；ready/progress 46 次/orb:spawn 1/orb:project 81/orb:hide 1/end 1，0 报错）。

**对照图**（`_work/shots/`，1280×720）：
- `title_post_0_fog_0_1280x720.png` —— 标准像素粒子基底（无后期、无雾）
- `title_rays_0_1280x720.png` —— 分级 + 大气散射 + 景深 + bloom，**无光柱**
- `title_rays_1_1280x720.png` —— 同上 **+ 丁达尔光柱**
- 分镜：`enter_*` / `msg2_*` / `typing_*` / `sent_*` / `tap_*` / `title_*`

**还需外壳配合（2 件小事）**：
1. `orb:hide` 消息（`shell.js` 的 switch 里加 3 行；当前第三幕用 `orb:flyTo` 飞出画面兜底，不会留在画面上）；
2. `activate` 后 `iframe.focus()`（否则玩家要先点一下画面键盘才进得来；本幕已有"点一下画面即聚焦"的兜底）。

**照片接口**：`{type:'photo', payload:{dataURL|url|blobUrl}}` → 第三幕直接换手机屏 `img.src`（也留了 `window.__act3.setPhoto(url)`）。

**18:56 按 lead 反馈的微调**：
- 光柱：条数 7→4、边缘半宽加大（更柔）、低频噪声减弱"镜头拉丝"感；**默认开启，强度参数未动**（`?rayAmt=1.6`）。
- 中景偏白：bloom 阈值 0.92→0.97、强度 0.19→0.15、曝光 0.99→0.98，并在合成里加 **高光 shoulder**（膝点 0.84，`?shoulder=`）——
  亮部仍然很亮但保留层次，树干之间的白不再是死白。
- 第一印象（低头看手机）：入场 DOF 略收（0.052/0.0145），手机拉近到 0.265 m（屏更大），占位照片提亮 13%，屏幕亮度 1.10。
- 气泡位置 / 标题字号 / 屏占比 / 浓淡都可继续调：`src/core/params.js` 一张表 + URL 参数实时 A/B。

**19:00 act1 跨幕一致性审计 + 照片协议**：
- 屏幕 `63.6×138` → **`68.7×148.8`**（机身不变，单侧边框 2.45mm，机身/屏宽 1.0715）；DOM screen quad 与
  `SCREEN` 常量同源，homography 四角每帧重解，自动对齐。
- 机身粒子重做：外圈金属虚线 + 内圈暗边 + 屏幕倒角环 + 2 圈窄边框 + 右侧侧键；**删掉背板/背面轮廓/摄像头岛**
  （透视会把背面点甩到轮廓外 → 旧版"白噪带/噪点框"的根因）；点数 ~3 万 → ~2 千，单点更大。
- 中框/边框粒子线性色 `[0.86,0.83,0.78]`（≈sRGB 227，act1 白机观感），玻璃盖板保持深色。
- 对照图：`_work/shots/compare_phone_audit_before_FF4172AC_vs_after.png`
  （旧图备份 `enter_before_audit_FF4172AC.png` md5 FF4172AC…，新图 `enter_1280x720.png` md5 E007524F…）。
- 照片接收端：`setPhoto` 先解码后替换、解码失败保留占位图，支持 `dataURL/url/blobUrl`；
  `test/photo-test.mjs` PASS（正常替换 / 坏图回退 / photo 消息路径）。
- 外壳 `orb:hide` 与 `activate` 后 `iframe.focus()` 已由外壳实现（scene 侧兜底保留）。

**00:40 点云道具清晰度（与 act2 统一）+ 照片成像感**（用户："手机散成一坨""拍照不像照片"）：
- 点径规则统一：`uDotRatio = 1.35`，`size = clamp(3s, 1.1s, 1.35·s)`（s = 该点世界尺寸的屏幕投影），不再用固定像素上限。
- 法线兰伯特烘焙：`k = 0.58 + 0.50·lambert + 0.18·top`；剪影点（真实 n·V 接近 0）尺寸 ×1.45、亮度 ×1.06。
- 机身重建：正面边框 + 侧壁 3 层 + 屏幕倒角 + 侧键，按 1.1mm 网格采样（~2500 点，点距 1.25mm），轮廓外无散点。
- 关键修复：**入场 DOF 之前把手机也糊成了灰团**（对焦 0.26 / 强度 0.052 时手机前后 0.24–0.30m 的 CoC 有 4–5px）。
  现在对焦 0.265 / 强度 0.020：背景仍虚化，手机本体保持锐利颗粒。
- 手机俯角 0.32→0.14（≈8°），侧壁不再投影成"第二条粗边框"。
- 照片"相机成像"：CSS 层（对比/饱和 + 高光晕 + 暗角 + 颗粒 + 暖冷分离），默认开、`?photoGrade=0` 对照，
  对 `photo` 消息送来的真实照片自动生效。
- 对照图：`_work/shots/compare_phone_clarity_before_E007524F_vs_after.png`、
  `compare_phone_clarity_zoom.png`、`compare_photo_grade_on_off.png`。
- 回归：`shell-e2e` PASS、`photo-test` PASS、bench ≥60fps（120Hz headless 下 119.8）。

---

## 12. 下一轮待做（lead 2026-11-13 通用规则：道具形状靠"明暗差 + 内部棱线"）

> 不用急；下一轮动第三幕时一起做。目标：手机内部出现"面与面"的硬棱线，不再整机一个明度。

1. **正面 ↔ 侧壁压深缝**：机身外缘 0.35mm 一圈做成暗缝色（当前 METAL × 0.45），外侧再是亮金属倒角
   （0.35–0.8mm）——形成一条"硬棱线"。
2. **屏幕 ↔ 边框之间留深色窄边**：屏幕外缘 0.6–0.8mm 加一圈近黑点（当前 0.055 太细只有 1px）；
   DOM 侧加 `.screen-edge`：`box-shadow: inset 0 0 0 2px #050505, inset 0 0 8px rgba(0,0,0,.65)`
   → 屏幕与机身读成两层结构。
3. **机身明度与背景拉开**（当前背景亮、手机中灰）：按上一轮数值把正面玻璃盖板压到 0.045 左右，
   金属倒角保持 0.5–0.6，屏幕保持亮（照片）。
4. **照片局部对比**：`#screen` 加一层"中心提亮 / 边缘压暗"的超软径向层（`mix-blend-mode: soft-light`），
   近似"主体提对比、背景压低"；另可把当前暗角从 0.68 提到 0.72。

验收（沿用上一轮）：识别"圆角矩形 + 金属边框"，屏幕与机身有明确分层；无整块均匀色块、无轮廓外散点。

## 13. U18 自查（2026-11-13 晚，"粒子散"）

**根因：手机作为道具吃了场景点云的全局漂移。** 顶点着色器里 `p += uDrift * 0.010 * 呼吸波`，场景点云用
`drift = 1` 让树林呼吸；手机在 0.26 m 处时 1 cm 漂移 = ±33 px，机身被抖成一圈散点晕、点间出现缝隙。
修复：`phone.draw` 传 `drift: 0`（场景保持呼吸）。act2 的道具若也走同一 shader，应同样检查。

自查结果（1280×720、默认入场机位）：
- 轮廓外散点：`pointsOutside1mm = 0`，最外点 = 侧键 0.35 mm；像素抠图 bbox 322×560 → **257×510**，
  连通域 1084 → **16**，bbox 外组件 **0**；
- 点径一致：全部 4973 点 `size/间距 = 1.331`（改前 rim×1.45 时侧壁 1.75–2.0，即"毛边"）；
- 同时把剪影加权改成只提亮（×1.18）、点距 0.8 mm（连续颗粒面）。
- 图：`_work/shots/u18_silhouette_before_after.png`、`u18_scene_before_after.png`、`u18_rim_size_ab.png`；
  工具：`test/u18-probe.mjs` + `tools/u18_report.py`。
- U21（色散转场）：第三幕无镜头色散，入场是直切 + 亮度渐亮，标题只 fade + 视差，不涉及。

