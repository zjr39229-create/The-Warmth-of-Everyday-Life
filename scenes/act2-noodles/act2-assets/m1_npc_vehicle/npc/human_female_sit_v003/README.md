# human_female_sit_v003 — v3 第一件待场景验收

用于 npc_sit_01 的年轻亚洲女性。female / young / minmuscle / averageweight；独立版本，不覆盖已有 A/B/C。另两名男性按任务书 §9 等这一件烘焙反馈后制作。

身高 1.700000 m，运行时建议 scale=0.953，缩放后约 1.62 m。原 capsule 20 骨直接 Append，静止矩阵逐项相同。Z-up、面朝 −Y、脚底地面原点。1 mesh / 1 primitive / 1 material，0 images / textures。

## 改造

女性 targets 替换原男性 targets；腰肩与头颈按女性源关节重新映射到固定骨架，短发实体轮廓。衬衫/裤装使用 4 mm Solidify；覆盖的原皮肤删去。领子、贴袋、袖口和 16 mm 纽扣均为实体结构。贴袋设计 120×102 mm；腰部、膝部和裤脚使用峰值 11 mm、波长 35 mm 的局部几何褶皱。四根并拢手指加拇指，手指设计宽 18 mm，末端经过体素融合与简化。脸沿用女性源网格的眼窝、鼻、唇、下巴结构；没有眼球、牙齿或细纹。

衣物结构颜色约深 20%；脸和手小幅分区。没有 AO 或光照写入 Col。人物单一材质仅显示顶点色。权重来自 CapsuleMesh 的 POLYINTERP_NEAREST Data Transfer，限 4 并归一化；鞋底归 Foot；未用自动绑定。肩部仅修网格，不改骨骼静止矩阵。

## 动作和凳子

只有 sit，3 秒、24 fps 曲线。抽 12 帧：0, 0.25, …, 2.75 秒；frameSec=0.25。3 秒终点仅闭环校验，不放 bins。t=0 与 t=3 的项目 glb_pose 蒙皮数组逐字节一致。

源姿态臀部接触面约 0.314795 m；乘 0.953 后为 0.30 m。脚底仍在地面。请配合约定 scale 使用，不要把未缩放的人直接放到 0.30 m 凳面上。组合源文件 preview_seated_S02.blend 已放入项目原 S02 米色凳，人物缩放 0.953，凳子位置为 (0, 0.3812, 0) m。凳子仅在预览里，人物 GLB 不包含凳子。

## 自检实测

42440 tris；COLOR_0 亮度均值 0.468747、峰值 0.651365；最大 RGB 通道 0.669993。零权重顶点 0，最多 4 骨影响，权重和最大浮点误差 1.28e-07。GLB 还原静止骨位置最大误差 9.31e-08 m。详见 asset_check.json。

已重新打开源 blend 验证。预览为独立形体查看图，其明暗没有写入资产颜色。人物正/侧/背面图以源尺寸显示；preview_seated_S02.png 为运行时尺寸和米凳组合。sit 连图从左至右为 0、1、2 秒。

## 已知限制与下一步

这是待烘焙审阅的第一件：脸部和关节保留低模简化，褶皱使用局部几何波形而非布料模拟；头部、手部的最终观感请以 10 mm 点云为准。衣物 4 mm 厚度经过肩部拟合和蒙皮后会有变化，非全帧厚度测量保证。未运行全场景 bake_npc 或 asset_lint，不宣称通过场景验收；未改 props.json、灯光配置或运行时代码。

## 来源

MakeHuman Team，CC0 图形资产，https://github.com/makehumancommunity/makehuman ，commit a8bc2d54ff0ac92e78ff71431b1023eda42bf482。
主要 targets：asian-female-young.target 与 universal-female-young-minmuscle-averageweight.target。完整文件与修改见 source.json，CC0 文本随包。未下载新素材。capsule 骨架与 S02 凳来自项目原文件，原权利不变。
