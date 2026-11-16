# 第三轮：汤面、12 段面条、桌角与标签

请优先打开 `00_第三轮预览` 中的文件。本批取代前两轮同名模型；历史压缩包仍是旧版快照。

## 汤面

用户确认的 S0/S1/S2 高度为 0.052/0.045/0.030 m。S3 是四块不规则小残汤，统一在 0.0128 m，高于内碗底 0.012 m，中央至少 10 mm 半径不铺汤。

S0 半径取 0.080 m，避免在降低汤面后穿出碗壁；S1/S2 精确为 0.075/0.060 m。S3 的 brothRadius 是四块残汤顶点的最大径向距离，并不表示圆盘。

汤是独立的、朝上的三角形表面，无透明、贴图或底面。点云采样直接读取这些面即可，不应再自动补齐圆盘。

`states.json` 保留 strands、brothDrop，新增 brothRadius 和 coverage，并提供 brothHeight。brothDrop 改以新 S0 高度 0.052 m 为基准。coverage 是实测的 XY 朝上投影面积百分比，统一除以半径 0.084 m 的参考碗口面积。因半径要求固定，S1 实测约 79.7%，S2 约 51.0%；不将 S2 的示意“约60%”写成虚假的实测值。S3 远低于 45%，以露底为主。

## 面条与动画

半径仍为 1.15 mm，四态 30/22/14/5 根，截面由 6 段增为 12 段，路径和长度方向 48 段不变。生成时逐环核对旧模型中心线，误差记录在 report/round3.json。六个动画同步提高面束截面细分，时间与运动路径不变，仍为 3.6 秒。

spec.json 中旧 initial_broth_z / broth_drop 仅是冻结的面条及配料布局锚点；新汤面明确使用 broth_surface_z。不要用新汤面高度整体下移面条。

## 桌角与水瓶

仅修复桌角高亮 Col，颜色取相邻绿色顶点，不修改桌面结构或其余斑块。水瓶瓶身改为 sRGB [0.80,0.80,0.80]，标签为 [0.24,0.48,0.70]；几何不变。OBJ 含顶点 RGB，GLB 含 COLOR_0；需要读取顶点色才能看到修复。

## 复现与检查

本轮入口：Blender 后台执行 scripts/build_round3.py，随后 python scripts/audit_round3.py。不要单独执行旧 configure_food.py 或 build_accepted_next.py 覆盖第三轮参数。

预览及源文件位于 blend，OBJ 位于 obj，GLB 位于 glb。数值自检见 report/round3_export_audit.json。所有物体继续使用米、Z-up，食物原点与碗底一致。
