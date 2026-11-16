# human_vest_v001 · 变体 C

亚洲成年男性底模，背心、膝上短裤和薄底凉拖，供远景站立与原地步行 NPC 使用。只包含 idle / walk。

## 接入

使用 human_vest_v001.glb。Blender 源文件保留 T-pose 静止骨架，打开时显示 idle 第 0 帧；Armature 切换 Rest Position 可查看 T-pose。20 根骨直接 Append capsule_rig_v001，骨名、父级和静止矩阵逐项一致；没有 IK 或额外骨。

| clip | 时长 | bins 数 | frameSec | 采样时间 |
|---|---:|---:|---:|---|
| idle | 3.0 s | 12 | 0.25 | 0, 0.25, …, 2.75 |
| walk | 1.0 s | 10 | 0.10 | 0, 0.10, …, 0.90 |

闭环终点只用于校验，不加入 bins。完整时间表在 clips.json。GLB 动作保留 24 fps 关键帧；离线抽帧按上述秒数，与关键帧数无关。

## 实测

- T-pose 高 1.700000 m，脚底 0.000000006 m；Z-up，面朝 −Y，地面双脚中点原点。
- 18,594 tris；Blender 9,299 顶点，GLB 10,063 顶点（颜色分区边界产生拆点）。1 mesh / 1 primitive / 1 material，images/textures 均为 0。
- 肩部外轮廓 0.4492 m：idle 第 0 帧、Z=1.30–1.43 m 带的完整 X 范围，含上臂根部。
- COLOR_0 亮度均值 0.4627、峰值 0.5669，最大 RGB 通道 0.6600。均为纯色反照率；PNG 预览的明暗仅用于看形体，未写入 Col。
- ≤4 骨影响，零权重顶点 0。权重和最大浮点误差 1.19e-07。所有骨骼 scale=1。
- 两条 clip 的首末蒙皮位置逐字节一致；已用项目 glb_pose 再核对。Root 无位移。
- idle 最大顶点运动 38.47 mm；walk 接触地面最低误差 -0.269 mm。
- Blender 静止矩阵与原件严格相同；GLB 转换后的静止骨头世界坐标最大误差 7.8e-08 m。

## 网格与权重

采用已缓存的 MakeHuman CC0 人体图形数据拟合体型。绑定使用 CapsuleMesh 的 Data Transfer / POLYINTERP_NEAREST，限 4 并归一化，没有自动绑定。脚底区域收敛到对应 Foot 骨以保持薄底接地。肩部只修网格，原骨架静止姿态不变。

背心、短裤为身体外表面沿法线外扩 7 mm 的单层几何；覆盖的皮肤不保留，边界共享顶点。裤口名义高度 0.55 m，比膝关节高 70 mm。凉拖宽带与简化脚部整合，脚趾为整块，无双壳。

## 预览与检查范围

preview_idle / preview_idle_side 从左到右为 0、0.75、1.50 s；preview_walk / preview_walk_side 为 0、0.30、0.60 s。stress_arms_60 为双臂由水平再抬 60°；stress_leg_45 为单腿抬 45°。抽查图未见肩髋撕裂或衣物穿出。关节仍为低模线性蒙皮，不用于近景肢体特写。

asset_check.json 记录结构检查、骨架对照、接地、循环、颜色及 18/28 mm 采样实测点数。检查未改采样器，也未生成运行时 bins、全场景烘光或修改 props.json。场景内的最终视觉验收留给项目方。

## 来源和许可

MakeHuman Team，https://github.com/makehumancommunity/makehuman ，提交 a8bc2d54ff0ac92e78ff71431b1023eda42bf482。使用 base.obj、亚洲男性/平均体型 target 和原始权重数据作静止体型拟合参考，最终骨架与权重来源为项目 capsule。MakeHuman 图形素材许可 CC0-1.0，随包附 LICENSE.MakeHuman.CC0.md；未随包分发 MakeHuman 程序。完整修改说明与来源文件列表见 source.json。项目 capsule 原有权利不变。
