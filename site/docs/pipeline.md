# 实现管线：从一张照片到像素粒子相机

本文记录实际执行的命令、模型、坐标约定、压缩格式与渲染决策，便于复现与答辩说明。

## 1. 环境

| 项 | 值 |
| --- | --- |
| GPU | NVIDIA GeForce RTX 5090 Laptop GPU，24 GB |
| SHARP | 本地 conda 环境 `sharp`，checkpoint `C:\DevTools\sharp\sharp_2572gikvuh.pt`（2.81 GB） |
| ComfyUI | 本地 ComfyUI Desktop，`http://127.0.0.1:8188` |
| 生成模型 | Qwen-Image 2.1：`qwen_image_2.1_int8_convrot.safetensors`（6.76 GB） |
| 文本编码器 | `qwen3vl_8b_int8_convrot.safetensors`（8.71 GB） |
| VAE | `qwen_image_2.1_vae_bf16.safetensors`（0.63 GB） |
| 浏览器 | Microsoft Edge 155（Chromium），WebGL2 / ANGLE D3D11 |

## 2. docx → 文本

```powershell
python pipeline/read_docx.py
```

使用 python-docx 1.2.0 读取段落与表格，输出 `docs/handbook.txt`。手册中的校徽/二维码插图另行导出检查，未进入作品。由于原文件名含全角引号，脚本用 `glob` 定位，避免 PowerShell 截断路径。整理后的约束见 `docs/handbook.md`。

## 3. 图像生成（本地 ComfyUI / Qwen-Image 2.1）

ComfyUI 桌面模板 `image_qwen_image_2_1_t2i.json` 的主体是一个 subgraph（`c291ceec-…`），不能直接作为 API prompt 提交。按其内部节点重建为扁平 API 图：

```
UNETLoader(qwen_image_2.1_int8_convrot, weight_dtype=default)
CLIPLoader(qwen3vl_8b_int8_convrot, type=qwen_image)
VAELoader(qwen_image_2.1_vae_bf16)
TextEncodeQwenImage21(clip, prompt, negative="", resolution=1024)
EmptyLatentImage(1280×864)
KSampler(euler, simple, cfg=1, steps=26, denoise=1)
VAEDecode
SaveImage
```

- 主图脚本：`pipeline/generate_main.py`，5 张 1280×864，seeds：
  `20261020 / 810234 / 520131 / 194910 / 720618`
- 细节图脚本：`pipeline/generate_gallery.py`，15 张 1024×1024，seed = `100000 + i×7717`，
  覆盖 food / people / place 三个角度。
- 生成结果先落到 ComfyUI 的 `output`，脚本再复制、压缩为 JPG 到 `public/assets/images` 与 `public/assets/gallery`。
- 另对 `image_qwen_image_2_1_image_edit.json` 的 subgraph 做过重建测试（LoadImage → TextEncodeQwenImage21.images.image_1 → KSampler），用于验证图像编辑调用方式；最终细节图采用独立的文生图提示，以获得更明确的不同角度，而不是近似原图的变体。

提示词全文、seed 与文件映射见 `docs/assets.md`，或在 `pipeline/generate_main.py` / `generate_gallery.py` 中直接读取。

## 4. SHARP 单图高斯泼溅（实际执行）

严格按 `docs/source/How-to-use-SHARP.txt` 的四步：打开 Anaconda Prompt → `conda activate sharp` → `sharp predict -i <in> -o <out> -c <model>` → `sharp -help` 查帮助。

实际命令（逐张执行）：

```powershell
conda run -n sharp sharp predict `
  -i C:\DSH\design\build\raw\chongqing_shancheng.png `
  -o C:\DSH\design\build\sharp\chongqing_shancheng `
  -c C:\DevTools\sharp\sharp_2572gikvuh.pt --no-render
```

五张主图均执行过；批量脚本见 `pipeline/sharp_batch.ps1`。

| 主图 | 输出 PLY | 高斯数 | 文件大小 | 推理耗时（RTX 5090 Laptop） |
| --- | --- | ---: | ---: | ---: |
| 重庆 · 山城巷 | `build/sharp/chongqing_shancheng/chongqing_shancheng.ply` | 1,179,648 | 66,061,086 B | 35.3 s（含模型加载） |
| 成都 · 玉林西路 | `build/sharp/chengdu_yulin/chengdu_yulin.ply` | 1,179,648 | 66,061,086 B | ≈23 s |
| 长沙 · 太平老街 | `build/sharp/changsha_taiping/changsha_taiping.ply` | 1,179,648 | 66,061,086 B | ≈18 s |
| 西安 · 回民街 | `build/sharp/xian_huimin/xian_huimin.ply` | 1,179,648 | 66,061,086 B | ≈18 s |
| 广州 · 恩宁路 | `build/sharp/guangzhou_enning/guangzhou_enning.ply` | 1,179,648 | 66,061,086 B | ≈18 s |

PLY 头：

```
element vertex 1179648
property float x, y, z
property float f_dc_0, f_dc_1, f_dc_2
property float opacity
property float scale_0, scale_1, scale_2
property float rot_0, rot_1, rot_2, rot_3
element extrinsic 16   (identity)
element intrinsic 9    (fx=fy=1070.786865, cx=640, cy=432)
element image_size 2   (1280, 864)
```

### 坐标与颜色

- SHARP 输出在 **OpenCV 相机坐标**：x 向右、y 向下、z 向前；`extrinsic` 为单位矩阵，`intrinsic` 与 1280×864 对应。
- 网页世界坐标取 `(x, -y, -z)`，相机初始位于原点、朝 -Z，因此正视机位可逐像素还原原图。
- 高斯四元数同样做 180° 绕 X 的共轭：`(w, x, -y, -z)`。
- 颜色：`rgb = clamp(0.5 + 0.28209479177387814 * f_dc, 0, 1)`；不透明度 `sigmoid(opacity)`；尺度 `exp(scale)`。

## 5. PLY → 网页点云二进制

脚本：`pipeline/prepare_scene.py`。

1. 过滤 `z > 0.2` 且 `sigmoid(opacity) > 0.30`。
2. 用内参投影到像素坐标；同一像素格只保留不透明度最高的高斯，避免正视时同像素互相打架。
3. 从覆盖到的约 79 万个像素中随机抽 **300,000** 个（固定 seed，可复现），按原始 z **从远到近排序**（painter's order）。
4. 打包为 24 字节/点的小端二进制：

| 偏移 | 类型 | 字段 |
| ---: | --- | --- |
| 0–11 | `float32 ×3` | 世界坐标 x, y, z |
| 12–14 | `uint8 ×3` | sRGB 颜色 |
| 15–17 | `uint8 ×3` | log 尺度，映射 `[-8.0, 0.6] → [0,255]` |
| 18–21 | `int8 ×4` | 四元数 (w,x,y,z) ×127 |
| 22 | `uint8` | 不透明度 |
| 23 | `uint8` | 每点随机种子（抖动/流动） |

每场景 7,200,000 字节，五个共 36 MB。元数据（内参、FOV、bounds）另存为 JSON。

## 6. 网页渲染

### 6.1 为什么不是“半透明高斯椭圆”

需求明确要求像素/水墨粒子感。直接做 3DGS 的 alpha 合成会得到柔滑的椭圆光斑，且 300k 点的排序/透明度开销大。最终采用：

- **硬方点**：片元只在 `[-1,1]²` 内输出，无平滑高斯衰减；方点尺寸由高斯世界尺度和深度投影得到，并硬限制在 **1.7–5 px**，保证“点阵”，不膨胀成椭圆。两层共用同一份几何，只以 `uLayer` 选择 A/B 属性。
- **硬方点 + 深度测试**：常态下 A 层写入深度，正视时相邻点构成干净的像素马赛克；转场时 A/B 两层改为透明混合并有明确绘制顺序。B 层额外做 z 方向拉伸与深度散布，先以纵深拉长的状态出现，再收回标准透视；偏轴时方点沿屏幕径向拉伸 `1 + uAngle×2.6`，用 Bayer/hash 抖动打散成水墨喷雾。
- **后处理径向失真**：以投影后的光轴为中心做 8 tap 径向采样（`src/core/PostFX.js`），角度越大采样越长，颜色完全来自原图；这比让每个高斯无限拉长更可控，也更接近参考图里“带原图色彩的放射状失真”。
- **暖调/纸感**：局部对比、暗部暖色抬升、纸纤维噪声、暗角、轻 Bloom、屏幕空间色差。

### 6.2 相机与拖拽

`src/core/CameraRig.js` 定义 5 个固定主题机位（front / flavor / sound / light / lane）和开场 `arrive`。运镜不是自由轨道，而是：

- 起点 → 三次贝塞尔曲线 → 终点；曲线系数已调小（0.18–0.55），并以 `easeInOutSine` 起步/收尾；
- 看向点用 `easeOut` 插值、roll 用当前 roll 而非旧机位 roll，避免打断时滚转跳变；
- FOV 曲线变化 + 很小的 `sin(πt)` 呼吸；静止时仅有 0.02 单位级别的“手持呼吸”（front 除外）；
- 每一帧在设定机位/动画姿态之后，再叠加鼠标视差：`x ±0.115`、`y ±0.075` 单位平移，`yaw 0.0075/px`、`pitch 0.0045/px` 旋转。视差是叠加量，不会逐帧累积。

拖拽时 `beginDrag()` 停止当前动画、记录当前位姿；`dragTo()` 以 `dx/640`、`dy/520` 为归一化量，偏转最多约 6° / 4°，并加 0.3 / 0.2 单位的平移和最多 1.6° 的 FOV 变化。松手后 `animateTo()` 从当前（已被拖拽偏转的）姿态继续，不会回到旧姿态再起跳。

按键/拖拽映射：

- 左 / A：左上曲线 → `flavor`；右 / D：右上 → `sound`；
- 上 / W：向点云内部俯冲 → `light`；在 `light` 再按一次 → 连续前进到下一地点；
- 下 / S：后退、收窄 FOV → `lane`；
- 0 / Esc：回 `front`，可打断开场、镜头动画或转场。

### 6.3 连续前进式地点转场

不再使用“下潜 → 闪白 → 换场 → 落位”的切点方案。转场是一条持续向前的飞行：

1. **准备**：当前场景 A 留在原坐标；下一场景 B 写入第二套实例属性，B 网格显示，A/B 都改为无深度写入的透明层（B 先画，A 后画）。
2. **前进（2.55 s）**：相机沿缓和曲线从当前机位飞向 `(0, 0, -14)`，FOV 从当前值 → 44°，中途有 `sin(πt)` 的小幅扩张。B 的 z 偏移每帧由 **实时相机 z** 决定：
   `zOffset = camera.z - extra`，`extra = 90 × (1 - easeInOut(t))²`。
   在不考虑下一步 z 拉伸时，B 相对相机的深度是 `原深度 - extra`，单调接近、不会先变大再缩小；叠加拉伸后仍随 `ease` 单调收回，末帧精确落到 `原深度`。
3. **交叠与纵深拉伸**：A 透明度 `1 - smoothstep(0.06, 0.95, t)`，B 透明度 `smoothstep(0.28, 0.90, t)`；同时 `uTravel` 只做小幅流动，不做漩涡旋转。B 的顶点在 z 方向先被拉伸：
   `pos.z *= uDepthStretch`，`uDepthStretch = 1 + 1.6 × (1 - ease)¹·²`，
   再加 `(seed-0.5) × (uDepthStretch-1) × 3.0` 的深度散布。新场景因此先以“纵深被拉长”的体积出现，靠近时 `uDepthStretch → 1`，自然收回标准透视。调色（曝光/Bloom/阈值）也在旧/新地点之间线性插值。
4. **落位**：末帧 B 已经处在与正视完全等价的位置。此时在同一帧内把 B 复制为 A、隐藏 B、相机重置到 `(0,0,0)`。相机与所有粒子同时平移 `+14`，相对几何不变，所以这次“重置”在画面上不可见。没有白闪、没有切点、没有 settle 抖动。
5. **卡片**：新地点名、坐标、场景号在 300 ms 内先淡出再淡入；若故事面板打开，则整张纸面先淡出，在不可见时换位/换内容，再淡入。

**可打断**：

- 方向键 / 滚轮：`abortFlight(action)` 立即冻结当前相机姿态，B 层在 460 ms 内淡出、A 层淡入，然后从当前姿态平滑飞到所选主题；当前地点不变。
- 拖拽：第一次超过 6 px 的移动就调用 `abortFlight({drag:true})`，随后 `beginDrag()` 直接接管视线；松手后再按方向执行。
- 地点导航：转场中点击其他地点**不会回到还原态**。B 还不可见（t<0.28）时直接替换 B 的载荷；B 已可见（t≥0.28）时记录 `flight.after`，当前前进飞行落地后 420 ms 再从正视开始下一段前进飞行。两种情况下都只走“扩散/前进”一个方向。
- 还原态新飞行的隔离：如果上一次中断还在 `fadeBack`（A 淡入、B 淡出）的 460 ms 内，新的地点请求会先排队 650 ms，等还原完成后再出发，避免 A/B 在同一时刻一进一出造成“还原/散开横跳”。
- 方向键按住：`keydown` 的 `e.repeat` 被忽略；一次按下只接管一次，不会因 OS 重复触发而在多个状态间来回。
- 开场：任意方向/0/Esc 可取消 `arrive → front` 的开场动画，从当前姿态继续。
- 所有相机动画都被新的 `animateTo()` 从当前位姿接管；`currentRoll` 跟随实际 roll，避免滚转跳变。

相关代码：`src/main.js` 的 `transitionTo / finishFlight / abortFlight / retargetFlight / scheduleJump`；`src/core/ParticleField.js` 的 `beginFlight / endFlight / setNext / commitNext / setCrossfade / setBOffset / setDepthStretch`。

### 6.4 鼠标视差与拖拽指示

- 粒子：相机在固定机位/动画姿态之后叠加厘米级平移与微旋转；返回正视时仍每帧复位，不会累积位移。
- UI：`#app` 上的 `--mx/--my` 由渲染循环写入；品牌、坐标、地点块、拨盘、纸面分别以 2–6 px 的不同深度使用独立 `translate` 属性跟随。独立 `translate` 不会覆盖原有的 `transform`（面板滑入、拨盘位移等），点击区域偏移很小。
- 拖拽指示：一条 SVG 二次曲线从按下点连到当前点，起点是小实心圆、终点是空心环；旁边是小型方向签（如「左上 · 食味 / A · FLAVOR · 曲线左移」）。线宽 1.1 px、虚线、带轻微投影，可见但不抢画面。相机同时按拖拽量偏转。

### 6.5 分地点调色

`src/data/locations.js` 的 `grade` 字段控制曝光、Bloom、阈值：夜景（重庆/长沙）偏暖亮，成都/西安中性，广州清晨压低曝光以保留骑楼细节。进入地点时 `applyGrade()` 写入后处理 uniform；转场中则逐帧在旧/新 grade 之间插值，避免末帧的曝光跳变。

## 7. 复现步骤

```powershell
# 0) 依赖
cd site
pnpm install

# 1) 生成主图（需 ComfyUI 在线、模型就位）
python pipeline/generate_main.py

# 2) 单图高斯泼溅（需 conda env: sharp 与 checkpoint）
powershell pipeline/sharp_batch.ps1

# 3) PLY → 网页二进制
python pipeline/prepare_scene.py chongqing_shancheng build\sharp\chongqing_shancheng\chongqing_shancheng.ply build\raw\chongqing_shancheng.png public\assets\scenes
# 其余四张同理

# 4) 运行
pnpm dev
```

> `prepare_scene.py` 的预览图路径写死在当前工作区（`C:\DSH\design\build\previews`）；如换机运行，改为自己的临时目录即可，不影响 `.bin` 输出。

## 8. 验收与证据

- 截图：`docs/screens/`
- 逐项验收：`docs/self-check.md`
- 视觉参考：`docs/reference/`（原始的高斯泼溅效果图，仅研究用）
- 源手册：`docs/source/handbook.docx`、`docs/source/How-to-use-SHARP.txt`
