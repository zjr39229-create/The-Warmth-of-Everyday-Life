# Walking Lab · 实时骨骼行走方案实验台

一个**可复跑**的对比实验台，用来回答一个问题：

> 面向第二幕（点云夜市）的骨骼人物，**哪种实时行走方案最真实、且性能可控**？

不是 demo，是**评测台**：同一角色、同一台机器、同一套指标，把一个方案放进同一个跑道里比。
**交接先看 [docs/50-交接.md](docs/50-交接.md)**（怎么跑、怎么接第二幕、API、已知限制）。
结论写在 [docs/20-DECISION-技术选型.md](docs/20-DECISION-技术选型.md)，
数据来源与许可写在 [docs/42-数据源与许可.md](docs/42-数据源与许可.md)，
口径与阈值在 [docs/30-METRICS.md](docs/30-METRICS.md)。

## 快速开始

```powershell
cd E:\11-20-walking
node tools/serve.mjs            # 起静态服务（默认 8311，no-store）
# 浏览器打开 http://127.0.0.1:8311/lab/index.html?assets=/assets/dist
```

页面里能做的：
- 四个候选并排（`模式=compare`）或单独看（`solo`）：**A 程序化+IK / A2 调优程序化 / B 状态机+脚锁 / C Motion Matching**
- 拉"速度""朝向"滑轨，看谁在变速 / 转向时先穿帮
- `渲染=点云` 切换成**带骨权重的点云蒙皮**（第二幕真正要用的通路）
- `脚印` 开着看脚是否钉在地上（滑步一目了然）、`轨迹` 看是否走直线
- 顶栏是实时指标（状态/速度/动画耗时/滑步/步频/双支撑）

## 一键评测

```powershell
node tools/eval.mjs --page "/lab/index.html?assets=/assets/dist&eval=1"
node tools/report.mjs --out out        # → out/SUMMARY.md + 每场景 json + 截图
```

## 目录

```
docs/
  00-RECON-原项目现状.md      第二幕现在的骨骼/点云到底怎么做的（只读盘点，含证据行号）
  10-RESEARCH-方案全景.md       A–J 十族方案 + 选型矩阵（真实感/成本/人日/许可）
  20-DECISION-技术选型.md       ★ 结论、实测证据、迁移步骤、风险
  30-METRICS.md                21 项指标的定义/公式/人参考区间/阈值
  31-评测工具说明.md            评测器怎么跑、GPU 探测、帧率坑
  41-资产管线.md                角色/mocap/点云的完整流水线与坑
  42-数据源与许可.md            每个下载源的实测状态与许可（含 LAFAN1 是 NC-ND 这类雷）
  99-暂停交接.md                阶段性交接（历史）
lab/
  index.html  CONTRACT.md       实验台 + 接口契约（含 API 与指标口径）
  src/                          rig / mathpose / ik / anim / metrics / 三个候选实现
assets/dist/                    角色 glb + 25k 点带权重点云 + CMU 步态参考（6.85 MB，可复现）
tools/                          serve / eval / report / fetch_assets / bake_points / verify_assets
out/  shots/                    评测结果与截图
```

## 这台机器上的实测锚点

- 四候选同时跑：**60–120 fps**，纯动画耗时 **0.1–0.4 ms**；890M 核显与 RTX 5060 都测过。
- 点云蒙皮：25 000 点 × 40 B = 1.0 MB/NPC，每帧只上传 30 个 mat4（1.9 KB）。
- WebGL 页 rAF 会在 2–4 s 后从 60 掉到 30 Hz（最小 three 场景也复现）→ **性能结论只看 `animMs/cpuMs`**。

## 三条别踩的坑（都已经踩过并写进代码注释）

1. **骨架单位**：Mixamo glTF 的骨长是**厘米**、0.01 缩放挂在 armature 节点上；FK 不走节点缩放会整体差 100 倍。
2. **模型朝向**：Xbot 是 **+Z**、Soldier 是 **−Z**；硬编码"前方 = −Z"会让人**倒着走**，IK 也会变成"往前踢"。
3. **脚锁别锁高度**：只锁水平、高度交给 clip；连高度一起锁会把脚钉在 13 cm 悬空。

## 鸣谢 / 引用

- 步态参考：CMU Graphics Lab Motion Capture Database（`mocap.cs.cmu.edu`，NSF EIA-0196217）。
  > The data used in this project was obtained from mocap.cs.cmu.edu.
  > The database was created with funding from NSF EIA-0196217.
- 角色模型：three.js 官方示例模型（Xbot / Soldier）。

