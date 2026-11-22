# 市井烟火 · 百味人间（The Warmth of Everyday Life）

三幕叙事 Web 交互作品：**一个被屏幕抽干注意力的人，在灰白的教学楼里追着"要没电了"跑，跌进一层楼的夜市烟火里坐了一会儿，再抬头时太阳照在真实的街道上。**

一次性单向推进的沉浸式网页，不是游戏。三幕由不同人独立开发，本仓库是**集成、缝合与打磨**的结果。

---

## 快速开始

### 完整流程（推荐）

```powershell
# 仓库根目录；一条命令起静态服务并打开外壳（端口自动避让 8123/9876）
.\shell\serve.ps1
```

外壳把三幕按顺序串起来：第一幕 → 黑场 → 第二幕 → 白场 → 第三幕 → 黑场结束。
需要 `python`（3.7+）。**必须走 http**，直接双击 `shell/index.html` 不行（iframe 同源探针需要 http）。

调试：

| 参数 | 作用 |
| --- | --- |
| `?dev=1` | 开发控制台（切幕 / 黑白场 / 光球 demo / 状态读数） |
| `?auto=0` | 关闭"剧情驱动"，只用手动/dev 推进（调试用） |
| `?glass=0` `?phone=green` `?clock=0` `?hud=0` | 场景侧 A/B 开关，外壳会自动透传 |

### 单独跑某一幕

| 幕 | 怎么跑 |
| --- | --- |
| 第一幕 | 双击 `scenes/act1-phone/act1-scene/index.html`（单文件，file:// 可直接跑） |
| 第二幕 | `python tools/dev_serve.py --port 8123`（仓库根）→ `http://127.0.0.1:8123/scenes/act2-noodles/act2-runtime/` |
| 第三幕 | 同一服务 → `http://127.0.0.1:8123/scenes/act3-splat/viewer.html` |

> **别用 `python -m http.server` 验收画面**：它只发 `Last-Modified`、不发 `Cache-Control`，
> 浏览器会按"启发式新鲜度"把 .js / .json 直接吃磁盘缓存几分钟 —— 改完代码刷新却"没变"，
> 会被误判成渲染问题。`tools/dev_serve.py` 一律发 `Cache-Control: no-store`。
> 点云 bin 那层另有 Cache API 兜底（`src/core/assetcache.js`，no-cache + 尺寸台账自证）。

---

## 目录

```
shell/                 外壳：iframe 生命周期、黑/白转场、光球、圆环光标、音频总线、预载
shared/                跨幕共享：subtitle-core.js（两套字幕风格，一份曲线）
scenes/
  act1-phone/          第一幕：教学楼白模 + 手持 K100 + QQ 界面 + 数码管钟 + 行人/绊倒
  act2-noodles/        第二幕：夜市点云 + 充电宝时间线 + 蒸汽 + 相机页转场
  act3-splat/          第三幕：梧桐大道高斯泼溅 + 打字 + 标题
  act1-ref-school/     第一幕白模场景的更早参考实现（不参与流程）
site/                 早期 Vite+TS 流程骨架（已被 shell 取代，留作参考）
docs/                 设计、契约、清单、审计、参考图
assets_src/           Blender 源文件（钟、NPC）
asset/                音频资源（ogg）
```

---

## 文档索引

| 文档 | 内容 |
| --- | --- |
| [docs/剧本与幕说明书.md](docs/剧本与幕说明书.md) | **权威设计**：三幕结构、每幕分镜级要求、验收点 |
| [docs/缝合契约-v0.1.md](docs/缝合契约-v0.1.md) | 外壳/场景/光球/转场协议（postMessage 消息表） |
| [docs/音频清单-v0.1.md](docs/音频清单-v0.1.md) | 30 项音频需求（文件名/格式/响度/优先级） |
| [docs/三幕联调验收清单-v0.1.md](docs/三幕联调验收清单-v0.1.md) | A 组脚本断言 + H 组人工审片 + 已知风险 |
| [docs/手机跨幕一致性.md](docs/手机跨幕一致性.md) | 同一部手机在三幕里的尺寸/颜色基准与判定 |
| [docs/BRANCH-MAP.md](docs/BRANCH-MAP.md) | 七个远程分支的来源与取舍 |
| [docs/现状与缝合方案.md](docs/现状与缝合方案.md) | 接手时的盘点与架构选型（历史存档） |

---

## 架构（一句话版）

**外壳持唯一 rAF / 唯一光球 / 唯一光标 / 唯一音频总线；每一幕是一个独立 iframe（各自的 WebGL 上下文），幕间只通过 postMessage 传 JSON。**

- 转场都经过满屏纯色（黑/白），所以不需要跨幕共享 WebGL 帧；
- **光球住在外壳覆盖层**，因此能跨幕连续飞行（第一幕飞向黑场 → 黑里亮起 → 第二幕吸附可交互物）；
- 字幕：第一幕用场景内层（压在手机之下，会被手机边缘裁掉），第二/三幕用外壳层，两套共用 `shared/subtitle-core.js` 的 `STYLES` 与逐帧曲线；
- 预载：第一幕播放中后台加载第二幕，第二幕中加载第三幕；未就绪时延长纯色遮罩，**不出现加载条**。

---

## 验收与回归

三幕各自有一套可复现的门禁（都走统一的浏览器锁 + CPU 亲和性 wrapper，避免多线并行把机器烤了）：

```powershell
pwsh -File _work\tools\run-browser-test.ps1 -Name <yourname> -Command "<命令>"
```

| 层 | 命令 | 现状 |
| --- | --- | --- |
| 第一幕 纯 node | `node test/lamp-logic.mjs`、`infinite-down.mjs`、`a3-colliders.mjs`、`guide-path.mjs` | 全 PASS |
| 第一幕 浏览器 | `node test/guide.mjs`、`test/lamp-stream.mjs`、`test/verify-all.mjs` | 7/7、4/4、全绿 |
| 第二幕 浏览器 | `node test/accept-act2.mjs`（纯 node 6 段 ~230 项）、`node test/accept-act2.mjs --browser`（+ 真浏览器第 7 段）、`test/shot-a3.mjs` + `python tools/regress_metrics.py` | 全 PASS（2026-11-22 实测 229/229） |
| 第三幕 浏览器 | `node test/avenue-stills.mjs`、`shell-e2e.mjs`、`photo-test.mjs`、`poke.mjs`、`bench.mjs` | 门禁 PASS / 60fps |
| 外壳 | `node tools/verify-shell.mjs`、`verify-auto.mjs`、`verify-camera.mjs`、`verify-devconsole.mjs`、`verify-subtitles.mjs` | 14/14、11/11、14/14、29/29、8/8 |
| **全片** | `node _work/tools/verify-fullflow.mjs` | **32/32 PASS（35.9s，真交互）** |

全片 E2E 一行命令（真交互，不模拟任何协议事件）：

```powershell
pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name shell -TimeoutSec 600 -MaxWaitSec 1500 `
  -Command "node E:\Integration\_work\tools\verify-fullflow.mjs"
```

它验证的东西：三次转场**全部由场景 postMessage/事件触发**（测试脚本调 `Shell.go` 次数为 0）、预载命中率 1.0、
第二幕照片跨幕到第三幕手机屏（字节数一致）、全程 `contextLoss=0`、`shellErrors=0`、无加载条、结束可重开。
报告在 `shell/verify-fullflow.json`，逐步截图在 `shell/screenshots/fullflow/`。

---

## 当前状态

| 幕 | 完成 | 待办 |
| --- | --- | --- |
| 第一幕 | 世界（灯闪烁/无限向下/穿模/漏光/逐灯引导）· 手机（白机身/PBR/反射/灰尘/QQ 排版/滑动/力反馈）· 演出（灰影/撞人/字幕/三套绊倒运镜）· 红色数码管钟 | 实机确认灰影暗度、灰尘强度 |
| 第二幕 | 情节层已转正（四态 / 电量闸门 / 聆听 + 吃面时间轴）· 后期与观感集中层（物理光圈 DOF / 颗粒色散分级）· 蒸汽 / 白 outline / 接触阴影 · 充电宝时间线 · 相机页全链路（取景 RT → 快门存图 → 鸟群 → 压黑 → 泛白 → 照片跨幕）· 10 具蒙皮 NPC 与步态 | 结尾转场节奏重做（用户已定：以后专门设计）· 相机页鸟群取点策略 · 音频素材到位 · 电量 UI 仍只有 HUD 文本 |
| 第三幕 | 全流程（照片→气泡→打字→放下→抬头→标题→视差→无限停留）· 竖直柱+半圆拱（开口 1:1.5）与三级线系 · 标题回到单层干净白字（硬边、不透明，无玻璃/副本/晶体层）· 鼠标平缓波浪 · 光柱/散射/调色 | 等第二幕真照片接上（独立试玩为占位图） |
| 外壳 | 剧情驱动三幕接力 · 字幕跨幕统一 · 音频总线 · 预载 · 相机页 UI · 照片跨幕 | 端到端真实跑一遍 |
| 音频 | 清单已交付（30 项） | 等真实素材；当前为程序化占位 |

---

## 已知限制

- **移动端未适配**：桌面优先；移动端要另开专项（省略 WASD、改播片 + 保留点击、UI 重排），30fps 是底线。
- **音频**：环境床是程序化占位；真实音频待交付（清单见 docs）。
- **NPC**：目前是程序化占位人形，等真人模型替换（采样管线通用）。
- **第三幕**：点云覆盖约等于拍摄路径 ±3–5m，只能小角度转头；竖直方向偏压缩（单目视频重建固有）。
- **第二幕左灯箱**：原始采样已过曝，后处理无法恢复内容。
