# 第二幕资产交付

当前版本：2026-11-11，v2.2。**本轮已完成 T01 绿桌 460 mm、S02 米凳 300 mm、S02 叠三只 520 mm。**

造型以 `素材/图片素材/桌椅/` 的实拍照片为最高依据；照片与数值冲突先请用户裁决。本轮高度已由用户明确。具体修改、边界和证据见 [DELIVERY_v2.md](DELIVERY_v2.md)。

| 资产 | 包围盒尺寸（m） | 三角面 | 脚本 |
|---|---|---:|---|
| T01_FoldingTable | 1.200 × .600 × .460 | 672 | make_table_folding.py |
| S02_BeigeStool | .310 × .310 × .300（座面直径 .280） | 1152 | make_stool_beige.py |
| S02_BeigeStool_Stack3 | .310 × .310 × .520（座面直径 .280） | 3456 | make_stool_beige_stack3.py |

绿桌台面厚度 30 mm 不变；支架所有顶点 Z 按精确 460/720 缩放。横撑中心 57.5 / 306.7 mm。台面 sRGB 色参数为 `[.165,.231,.04125]`，即原值乘 .55。米凳已按用户纠正改为连续圆台，省略中部凸圈，采用亮面非金属塑料；带中心孔、向下开口的薄壳，叠放间隔 110 mm，已检查孔洞、空腔与套叠穿插。

## 文件

- `spec.json`：当前尺寸、颜色和采样策略。
- `scripts/`：生成器及独立导出检查工具。
- `blend/`、`obj/`、`glb/`：每件独立三种格式，OBJ 随附 MTL。
- `preview/v2_furniture_review.png`：三件模型四视图总览。
- `preview/*_front.png`、`*_side.png`、`*_45.png`：平视物体中心；`*_detail.png`：另加俯视观察孔洞与台面。
- `report/<资产>.txt/.json`：新规格自检，含 spec 快照与 SHA256。
- `report/export_audit.json`：读取实际 OBJ/GLB 顶点后的包围盒检查。
- `report/T01_height_scaling.json`：逐构件高度和 30 mm 台面证据。
- `report/S02_shell_and_stack.json`：薄壳开口、贯通孔和套叠验证。
- `archive/`：旧版检查点与已过时采样产物；不用于当前验收。

## 重跑

依赖 Blender 5.0.1；生成器使用 bpy/bmesh。文件审计使用 Python + Pillow。

```powershell
$blenderExe = 'D:\Program Files\Blender Foundation\Blender 5.0\blender.exe'
Set-Location 'E:\Grade2\竞赛\零杯\act2-assets'
& $blenderExe -b --factory-startup --python-exit-code 1 -P scripts/make_table_folding.py
& $blenderExe -b --factory-startup --python-exit-code 1 -P scripts/make_stool_beige.py
& $blenderExe -b --factory-startup --python-exit-code 1 -P scripts/make_stool_beige_stack3.py
& $blenderExe -b --factory-startup --python-exit-code 1 -P scripts/validate_stool_shells.py
python scripts/audit_delivery.py
```

生成器在独立后台进程中运行，不会清空用户实时场景；覆盖自己的同名产物。修改尺寸后需重新运行对应生成器和审计，不能复用旧报告。

## 坐标、颜色与采样交接

米制、Z-up、-Y front、底面中心原点、位移旋转归零、缩放为 1。GLB 按项目要求关闭 +Y Up 转换，接入层只转一次。叠凳由三份完整壳体组成，但合为单模型对象。

spec 颜色为 sRGB；Principled / GLB / MTL 数值为转换后的线性值，无贴图。主角桌 3 mm、碗 3.5 mm、近凳 6 mm、背景桌凳 12 mm、筷勺 2 mm；这些已写入 spec，最终可见面采样、BIN、shader 和街景效果由集成环节负责。

本轮没有重新生成点云，不把旧 720 mm 桌子的点数或预览当作新版本证据。旧 `sample_qa.py` 已适配新参数但仅是全表面本地 QA，不能替代固定机位遮挡剔除。

S01 粉凳与 B01 碗的上一批资产仍保留，尺寸未改。旧 `BUILD_NOTES.md` 是历史学习记录；当前状态以本 README 和 DELIVERY_v2 为准。用户本轮明确选择先完成绿桌和米凳两个版本，其余资产与晚间版新任务未在本轮执行。
