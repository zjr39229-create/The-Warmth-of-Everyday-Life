# human_tee_v001 · A

只包含短袖 T 恤、牛仔裤、运动鞋，以及 idle / walk。身高 1.700000 m；Z-up、−Y 朝前；原点为脚底地面中心。T-pose 为骨架静止姿态。

| clip | 时长 | 抽帧数 | frameSec | 采样时间 |
|---|---:|---:|---:|---|
| idle | 3.0 s | 12 | 0.25 | 0, 0.25, …, 2.75 |
| walk | 1.0 s | 10 | 0.10 | 0, 0.10, …, 0.90 |

末帧仅做闭环校验，不放入 bins[]。两条 clip 的 0 / duration 蒙皮顶点经项目 glb_pose 比较逐字节相同。Root 无位移。坐姿不属于本次交付，臀部高度不适用。

## 制作与来源

MakeHuman 官方 CC0 hm08 网格，asian-male-young 与 average-muscle/average-weight targets。作者 MakeHuman Team（Data Collection AB、Joel Palmius、Jonas Hauquier；原始 target 署名 Manuel Bastioni），源提交 a8bc2d54ff0ac92e78ff71431b1023eda42bf482。
来源：https://github.com/makehumancommunity/makehuman/tree/a8bc2d54ff0ac92e78ff71431b1023eda42bf482
资产许可：https://github.com/makehumancommunity/makehuman/blob/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/LICENSE.md
修改详见 source.json；仅使用官方图形资产，不分发 MakeHuman 应用代码。

骨架直接 Append capsule_rig_v001，静止矩阵逐项完全相同。权重从其 CapsuleMesh 用 Data Transfer / 最近面插值转移，限制 4 个影响并归一化；鞋底刚性归 Foot。未使用自动绑定。

衣服由拟合体表向外偏移 7 mm；覆盖的皮肤表面省略，袖口、领口、下摆及裤腰采用焊接边界，避免重叠双壳采样。只存五区纯色 Col，无贴图、AO、高光或灯光对象。GLB 导出产生的约 1e-7 单位缩放浮点噪声已归一到精确 1。

## 自检及已知限制

19802 tris；1 mesh / primitive / material；20 joints；COLOR_0 均值 0.455190、亮度峰值 0.662856。完整实测见 asset_check.json。极限姿态图分别为双臂从 T-pose 向上 60°、左腿前抬 45°；侧面图各包含三个时刻。

用户已确认保持 18 mm、接受实测点数，替代旧版 8k–14k 下限。7 mm 衣服外扩后 idle 每帧 5695–5743 点，walk 5703–5793 点。

项目原 bake_npc + asset_lint 已按修订抽完 22 帧。npc_stand_01 的 idle 为 12/12 PASS；npc_walk_01 的 walk 为 0/10 PASS，失败项是场景 local-ratio（资产中位亮度 / 邻居中位亮度），不是原始 Col 超标。现有 walk 放置还使世界脚底约低于场地基准 6 mm；模型本地脚底接近 0。原脚本 foot 门限 35 mm，与任务书的本地 5 mm 不同，报告分别记录，不混用。未修改 props.json、光照参数、运行时代码，也未应用测试 bins 到场景。

注意现有 asset_lint 未加 --strict 时即使打印 FAIL 也可能返回 0；本报告按 JSON verdict 判断，不按进程退出码误报通过。此版本资产合同检查通过，但路人场景光照集成仍待处理，不能称整条场景验收全过。
