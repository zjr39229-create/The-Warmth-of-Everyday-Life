# human_shirt_v001 · B / S02 sit + phone

本次交付 S02 米色小凳 0.30 m 的 sit 与 phone。人物 GLB/源 blend 只含人体与原 20 骨骨架；打开 preview_seated_S02.blend 可查看 NPC 实际坐在米凳上的组合，原 S02 凳子未经缩放或重设计。C、S01 0.45 m 备选未交付。

## 实测

- T-pose 身高：1.70000004 m；Z-up、−Y 朝前。原点为双脚间地面，静止骨架未调整。
- sit 脚底最低 z：-0.0000000569 m（浮点误差量级）。
- 臀部下侧接触面 z：0.30000043–0.30000156 m；膝关节 z：0.47843507–0.47843528 m。矮凳姿态膝盖自然高于髋。
- 凳子相对人物原点：Blender 坐标 (0, 0.40, 0) m；凳面实测 0.30000001 m。运行时请用相同相对摆放关系对齐人物和独立凳子。
- 人体 19168 tris、10128 个 GLB 顶点；1 mesh / primitive / material、20 joints、0 images / textures。
- Col 原始亮度均值 0.459980；峰值 0.651365。皮肤/衬衫/西裤/皮鞋/头发分区纯色，无光照、AO、纹理。

## 动画与绑定

sit 与 phone 均为 3.0 s，源曲线 24 fps。播放抽取 12 帧，frameSec=0.25：0、0.25、…、2.75 s，不含重复终点。t=0 与 t=3.0 的蒙皮顶点和项目 glb_pose 导出的 OBJ 内容逐字节相同。

骨架直接 Append capsule_rig_v001，静止矩阵完全相同；GLB 静止骨头世界位置最大误差 0.0000000780 m。权重使用 CapsuleMesh 的 Data Transfer / POLYINTERP_NEAREST，限 4、归一化；鞋底刚性归 Foot。未用自动绑定，未加控制骨或 IK 约束；坐姿为写入关节变换的 FK 动作。

## 服装与来源

短袖衬衫下摆不扎入裤子，折领与开口直接在外表面塑形；灰西裤、低帮皮鞋。衬衫/裤装由拟合体表外扩 7 mm，覆盖皮肤省略、边界焊接；无近共面双壳。手部连指简化。

底模与形态数据为 MakeHuman Team 官方 CC0 图形资产，提交 a8bc2d54ff0ac92e78ff71431b1023eda42bf482；亚洲成年男性、平均肌肉/体重 targets。来源及修改详见 source.json，许可随附 LICENSE.MakeHuman-CC0.md。
来源：https://github.com/makehumancommunity/makehuman/tree/a8bc2d54ff0ac92e78ff71431b1023eda42bf482
未使用或分发 MakeHuman 应用代码。

## 自检与边界

已运行项目 glb_pose 属性、首末解帧逐字节比较、12 个播放时刻的脚底检查、蒙皮权重及骨架比对，并检查三个时刻的正侧面落座图；asset_check.json 为实测报告。没有运行全场景照明验收或修改 props.json / light_rig_v2.json。

“臀部贴凳面”按臀部下侧接触面测量，不能用骨盆关节高度或臀部最高点替代。凳子为独立场景物件，不包含在人物 GLB 中；预览组合 blend 用于检查摆放，不能当单网格 NPC 导入。该资产只保证本次 sit / phone 动作；其它大幅动作仍需单独检查。

## 收肩与 phone 修订

肩袖网格在权重转移和衣服偏移之前收窄，肘部改为靠近身体；原骨架静止坐标和名称完全不变。对照图 preview_shoulder_comparison.png 左旧右新；同机位 sit t=0、z=0.82–1.00 m 高度带内的肩袖外轮廓宽度由 0.6020 m 变为 0.4963 m，此数值包含袖子，不是骨骼肩距。

phone 在同一 S02 上低头约 20°，手抬至胸前，3.0 s 循环，12 帧 × 0.25 s；不含重复终帧。臀部接触面和脚底检查覆盖两个 clip。主 GLB 仍为单网格、单材质、20 骨，只有 sit / phone 两条动作。

prop_phone.glb 为独立 108 tris 手机，100% 蒙皮到 Hand.R，复用相同骨架与动作；只在 phone 播放时显示。离线时用 glb_pose 对人物及手机取同一 clip、同一时间，再合并采样（与老板长勺的 attach 方式一致）。它已在人物公共地面坐标系中，不要再叠加一次手部变换。手机尺寸 0.073 × 0.012 × 0.150 m，不透明深色反照率，无贴图、无发光。

打开 preview_phone_S02.blend 可直接查看米凳上的持机姿态。预览中凳子和手机是独立对象，不计入人物本体单网格约束。旧版本已保留于工作目录 baseline_before_shoulder_revision。
