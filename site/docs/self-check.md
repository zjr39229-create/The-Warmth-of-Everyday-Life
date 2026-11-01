# 自检报告

测试环境：Windows 11 · Microsoft Edge 155（Chromium 内核，WebGL2 / ANGLE D3D11）· NVIDIA RTX 5090 Laptop 24 GB · 1920×1080 · `pnpm preview` 生产构建。
开发环境：Vite 7.3.7；所有检查均通过 `site/scripts/audit.mjs`、`responsive.mjs`、`qa.mjs`、`transition.mjs` 自动执行并截图。

## 一、验收清单

| # | 验收项 | 结果 | 证据 / 说明 |
| ---: | --- | :---: | --- |
| 1 | docx 已成功转换并用于内容策划 | ✅ | `docs/source/handbook.docx` → `docs/handbook.txt`；`docs/handbook.md` 列出逐项落实的赛事约束。手册本身是比赛规则，不含“市井烟火”主题；主题来自任务书，已如实区分。 |
| 2 | 多个国内市井地点，每个有主图、其他角度图、主题文字 | ✅ | 5 个地点 × 4 主题 × 3 张其他角度图；数据在 `src/data/locations.js`，图片在 `public/assets/gallery/`。 |
| 3 | 主图采用道路正对相机、居中构图 | ✅ | 5 张主图均为街道/巷道居中、消失点收敛；见 `docs/assets.md` 与 `screens/01/04/05/06`。 |
| 4 | 每张主图按说明用本地 SHARP 单图高斯泼溅 | ✅ | `conda activate sharp` + `sharp predict -i … -o … -c C:\DevTools\sharp\sharp_2572gikvuh.pt --no-render`；5 个 PLY，每个 1,179,648 高斯 / 66,061,086 B；`docs/pipeline.md` 第 4 节。 |
| 5 | 网页以像素粒子点阵渲染，非半透明高斯椭圆 | ✅ | `ParticleField.js` 使用硬方点（`vLocal` 外直接 discard）、1.7–5 px 尺寸、无平滑高斯衰减；正视截图可见像素块。 |
| 6 | 特定位置 2D 原图、一定角度 3D、大角度带原图色彩放射失真 | ✅ | 正视 `screens/01`；偏轴 `screens/02`；深处 `screens/03`。径向拉伸 + 8 tap 径向后处理模糊，颜色全部来自原点云。正视是“粒子显影”的近似，不是照片级逐像素还原（见限制）。 |
| 7 | 鼠标拖拽与键盘执行同一组动作 | ✅ | 两者都调用 `trigger(action)`；`audit.mjs` 实测 `KeyA/D/W/S` 与拖拽左均进入对应 shot。拖拽期间镜头先随鼠标偏转，松手后继续到同一 shot。 |
| 8 | 固定机位曲线运镜，非自由视角 | ✅ | `CameraRig` 5 个主题机位 + 三次贝塞尔 + 看向点/roll/FOV；拖拽只有最大约 6°/4° 的受限视线偏转，松手必须回到机位，不是自由轨道。 |
| 9 | 运镜时 FOV 改变、粒子流动/扭曲 | ✅ | FOV 44→46/45/56/38；`uTravel` 小幅流动、A/B 交叠、偏轴径向拉伸；audit 记录 fov 变化。 |
| 10 | 向模型深处运镜触发粒子重组并进入下一地点 | ✅ | 在 `light` 状态再次 W / 上拖 / 点击“继续向深处”：2.55 s 持续前进，A 淡出、B 从景深接近，末帧坐标重置不可见；`newqa` 实测 `current=0→1`。 |
| 11 | 按键后到有美感的粒子区域，并显示主题与其他角度图 | ✅ | 四个 shot 均对应专门构图；面板含主题大图 + 3 张缩略图 + 票根/印章。 |
| 12 | 空白处展示资产与文字，不遮挡核心视觉 | ✅ | 左侧/右侧/下侧四种面板位置与相机负空间配合；印章、票根、技术标签、品牌章。 |
| 13 | 全屏无框 3D 相机、温暖人文、新拟物、水墨/像素粒子 | ✅ | 全屏 canvas、取景框角标、景深/FOV 读数、自绘纸张面板；无传统网页导航栏。 |
| 14 | 网站可运行、交互流畅、无阻塞错误 | ✅ | 生产构建 39.32 MB；audit：0 console error、0 pageerror、0 4xx；常规 142–144 fps、转场 97–100 fps（未锁帧）。 |
| 15 | 运行说明、资源说明、自检报告 | ✅ | `README.md`、`docs/pipeline.md`、`docs/assets.md`、本文件。 |
| 16 | 响应式 / 性能降级 | ✅ | 1920/1440/1280/390 四个尺寸无横向溢出；移动端底部抽屉；<39 fps 自动降粒子与分辨率。 |
| 17 | 依赖与库声明 | ✅ | `README.md` 第三节；无预设样式库，Three.js 仅功能性使用。 |
| 18 | 所有转场可被打断，无硬切/白闪 | ✅ | 方向键/主题 = 明确“还原”，地点导航 = 明确“继续前进”：B 不可见时直接换载荷，已可见时落地后接下一段，不再先还原再扩散；还原淡出期间的新飞行先排队 650 ms；按住方向键的 `e.repeat` 被忽略。纸面淡出→换位/换文→淡入；白闪/扫光代码已移除。 |
| 21 | 新场景先纵深拉伸、靠近回归标准 | ✅ | B 顶点 z 先乘 `uDepthStretch`（最大 ≈2.6）并加深度散布，随 `ease→1` 衰减回 1；末帧与正视投影完全一致，无初始大漩涡、无闪烁。截图 `screens/12-stretch.jpg`。 |
| 19 | 鼠标位置驱动的粒子与 UI 透视微动 | ✅ | 相机叠加厘米级平移 + 微旋转；品牌/坐标/地点/拨盘/纸面用独立 `translate` 以 2–6 px 不同深度跟随；每帧先复位机位再叠视差，无累积。 |
| 20 | 拖拽指示明显但不抢眼，视角随拖拽转动 | ✅ | SVG 虚线路径 + 起点实心圆/终点空心环 + 方向签；相机实时偏转；截图 `screens/10-drag.jpg`。 |

## 二、自动化检查结果

### 2.1 生产构建

```
dist/index.html                   8.91 kB
dist/assets/index-*.css          27.53 kB
dist/assets/index-*.js          524.74 kB
dist 总资源（含 public）         39.32 MB / 38 files
```

### 2.2 交互与性能（`audit.mjs`，生产 URL）

| 检查 | 结果 |
| --- | --- |
| 首屏到“可进入” | ≈0.45–0.7 s（本地热缓存，实测 394–660 ms；冷启动约 1–2 s） |
| 控制台错误 / 页面异常 / 4xx | 0 / 0 / 0 |
| 初始状态 | `current=0, shot=front, fov=44, points=300000, quality=1` |
| `A` | `shot=flavor, fov≈46.16, storyOpen=true` |
| `D` | `shot=sound, fov≈45.16` |
| `W` | `shot=light, fov≈56.13` |
| 再按 `W` | `current=1, shot=front, fov=44`（完成重组） |
| `S` | `shot=lane, fov≈37.94` |
| `0` | 回到 `front` |
| 鼠标从右向左拖拽 | `shot=flavor`，与 `A` 相同 |
| 面板内点击“光”tab | `shot=light` |
| 点击 01–05 第 4 项 | `current=3, shot=front` |
| `prefers-reduced-motion: reduce` | 直接进入正视（`fov=44`），提示保留，无异常；关闭指针视差 |
| 实测常规 FPS | 142–144（多次 3 s 平均：142.3 / 143.4 / 144.1；未锁帧） |
| 实测转场 FPS | 97–100（A/B 两层 600k 实例；两次 99.9 / 97.0） |
| 转场中按 `A` | 停留当前地点（`current` 不变），`shot=flavor`，`crossA=1/crossB=0`（B 平滑淡出） |
| 转场中拖拽 | `transitioning=false` 后镜头随拖拽偏转，松手进入 flavor |
| 转场早期点击地点 3 | B 不可见时直接换载荷：`flightTo=3`，随后 `current=3`；crossA 单调下降，无“回到 1 再散开” |
| 转场后期点击地点 0 | 当前飞行先落地（`current=4`），420 ms 后接下一段前进飞行（`current=0`）；全程没有还原态回切 |
| 转场中连按 A→D | `shot=sound`，随后 10 次采样 `crossA=1/crossB=0` 恒定，无来回横跳 |
| 还原淡出中再点地点 3 | 先稳定在 `current=0, crossA=1/crossB=0, pendingJump=3`；650 ms 后才 `flightTo=3`，A/B 不再同时反向 |
| 按住 A 并注入 repeat 事件 | 六次 `repeat=true` 的 keydown 均被忽略，保持 `shot=flavor, crossA=1/crossB=0` |
| 开场中按 `Esc` | 从当前姿态曲线回正视，最终 `fov=44` |
| 渲染器 | `ANGLE (NVIDIA, NVIDIA Geforce RTX 5090 Laptop GPU, D3D11)` |

> `renderer.info` 在最终后处理 pass 读取到 1 call / 2 triangles 是正常的：场景 pass 已结束，读数来自全屏后处理三角形；粒子实例数由 `state.points = 300000` 单独验证。

### 2.3 四个视口

| 视口 | 横向溢出 | 故事面板 | 滚动 | 错误 |
| --- | --- | --- | --- | --- |
| 1920×1080 | 无 (1920/1920) | 48,112 / 410×696 | 无需滚动 | 0 |
| 1440×900 | 无 | 48,112 / 360×693 | 无需滚动 | 0 |
| 1280×720 | 无 | 48,96 / 360×578 | 无需滚动 | 0 |
| 390×844 | 无 | 12,292 / 366×540 | 内容 572 / 视窗 538，可滚动 | 0 |

## 三、SHARP 调用核验

| 主图 | PLY | 高斯数 | 大小 |
| --- | --- | ---: | ---: |
| chongqing_shancheng | `build/sharp/chongqing_shancheng/chongqing_shancheng.ply` | 1,179,648 | 66,061,086 B |
| chengdu_yulin | `build/sharp/chengdu_yulin/chengdu_yulin.ply` | 1,179,648 | 66,061,086 B |
| changsha_taiping | `build/sharp/changsha_taiping/changsha_taiping.ply` | 1,179,648 | 66,061,086 B |
| xian_huimin | `build/sharp/xian_huimin/xian_huimin.ply` | 1,179,648 | 66,061,086 B |
| guangzhou_enning | `build/sharp/guangzhou_enning/guangzhou_enning.ply` | 1,179,648 | 66,061,086 B |

PLY 头、内参、坐标转换与二进制格式见 `docs/pipeline.md`。没有跳过模型说明臆造调用；实际调用的就是工作区 `How to use SHARP.txt` 中的 conda 环境与 checkpoint。

## 四、视觉证据

**正视：2D 原图的粒子显影（重庆 · 山城巷）**

![正视](screens/01-front-chongqing.jpg)

**偏轴：3D 结构 + 像素块 + 径向拉伸（重庆 · 山城巷）**

![偏轴](screens/02-flavor-chongqing.jpg)

**深处：粒子隧道与放射状失真（重庆 · 山城巷）**

![深处](screens/03-light-chongqing.jpg)

**连续前进转场：旧街淡出、新街从景深接近（无白闪、无切点）**

![转场](screens/07-transition-dive.jpg)

**纵深拉伸：新场景先以被拉长的体积出现，靠近时收回标准透视**

![纵深](screens/12-stretch.jpg)

**拖拽指示与实时视线偏转**

![拖拽](screens/10-drag.jpg)

**转场中按 A 被打断：回到当前地点的食味机位**

![打断](screens/11-interrupt.jpg)

**长沙 · 太平老街：红灯笼与湿石板**

![长沙](screens/04-front-changsha.jpg)

**西安 · 回民街：牌楼与炉火**

![西安](screens/05-front-xian.jpg)

**广州 · 恩宁路：清晨骑楼**

![广州](screens/06-front-guangzhou.jpg)

**1280×720 版式**

![1280](screens/08-1280-flavor.jpg)

**390×844 移动端**

![移动端](screens/09-mobile-front.jpg)

## 五、已知问题与改进方向

1. **正视不是照片级还原**：300k/1.18M 点、硬方点、5 px 上限，暗部会有纸感空隙；这是有意的像素/水墨取舍。若需要更接近原图，可提高点数到 600k 并降低方点尺寸，但载入与填充率会上升。
2. **偏轴放射失真为风格化后处理**：不是物理镜头色散；在极深机位（`light`）时局部会非常密集，已在 shader 内对近点做深度淡出并限制方点最大尺寸。
3. **移动端是降级体验**：竖屏只显示街道中段，面板为可滚动底部抽屉；未做手势缩放/双指操作。
4. **AI 图像是示意**：主图与细节图呈现地点气质，不是纪实；正式发布应替换为实拍并重跑 SHARP。
5. **首次载入 36 MB**：慢网下会有明显等待；已有进度和“显影完成”门控，但未做分块流式加载。
6. **无音频**：氛围目前只靠视觉；WebAudio 可作为下一版增强。
7. **转场边缘与拉伸**：新地点从景深接近时，点云本身的矩形边界会在中段短暂可见；z 拉伸会让中段画面偏软、偏体积化，靠近后才收成清晰图像。这是连续前进与纵深拉伸的自然结果，不是切场；极低端 GPU 降级后边界会更明显。
8. **拖拽不是自由轨道**：视线偏转上限约 6° / 4°，松手必须回到机位；鼠标视差在 `prefers-reduced-motion` 下关闭，触屏无鼠标视差。

## 六、复现自检

```powershell
cd site
pnpm install
pnpm build
pnpm preview
# 另开终端
node scripts/audit.mjs http://127.0.0.1:4173/
node scripts/responsive.mjs
```

脚本依赖 `playwright-core` 与本机 Edge 路径（`scripts/*.mjs` 顶部常量）；如换机，修改 `EDGE` 即可。自检脚本只用于开发，不进入 `dist`。
