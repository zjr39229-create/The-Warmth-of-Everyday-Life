# capsule_rig_v001 — 可驱动胶囊人里程碑

本批为原创程序化模型，不使用第三方扫描件、Mixamo、Rigify 或外部素材。交付正式蒙皮方案，未降级为分件木偶。

## 一条命令看它动

在本目录运行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\preview_idle.ps1
```

此命令打开 Blender，从本目录 GLB 导入并循环播放 idle，不依赖源 blend；空格暂停。默认 Blender 路径适配本机，其他机器可传 `-Blender 'C:\...\blender.exe'`。仅本次 PowerShell 进程使用 Bypass，不修改系统执行策略。

这验证的是 GLB 动画本身，不是你负责的 `GLB → 逐帧 OBJ → 点云 → 网页` 管线。没有生成 OBJ 帧序列或点云文件。

## 资产合同

- 单一网格、单一材质、20 根手建标准骨骼。5200 tris、2602 顶点。
- 静止绑定为 T-pose，总高 1.70 m，脚底 z=0；Blender Z-up、朝 -Y，L 为世界 +X。
- 骨架对象与 Root 均位于 (0,0,0)，旋转与缩放为单位变换。
- `bones.json` 的 world_position_m 定义为静止骨骼头部世界坐标，同时给出 head/tail 坐标；均为 Blender 坐标，不是 glTF Y-up 坐标。
- `Col` 为 POINT FLOAT_COLOR 颜色属性，实际输出为 GLB `COLOR_0`。皮肤/上衣/裤子三个纯色区，只有色块，没有衣物几何、贴图、AO 或烘焙照明。
- Armature 修改器保留；骨热权重归一化并限制最多 4 个影响，脚底顶点刚性绑定 Foot，防止重心运动时脚底漂移。
- glTF 使用 Actions 模式，只有 `idle` 一个 clip；+Y Up 自动转换，保留 skin、法线和顶点色。没有相机、灯光、额外空物体。

## idle 时间约定

时间区间 `[0,3]` 秒，24 fps，对应帧 0..72。这里是 **72 个时间间隔、73 个含终点采样**，不是把末帧放在第 71 帧。第 72 帧和第 0 帧的全部动画轨道值及蒙皮后顶点完全相同。

播放器循环采用 `t % 3`，或者显示帧 0..71；不要重复停留在第 72 帧。绑定静止姿势是 T-pose，idle 中手臂下垂；这不是额外的静态姿势资产。

Hips 左右各 1 cm（总行程 2 cm）；头部偏转约 ±2°；Chest 深度最多增加 3.2%、宽度增加 1.2%、纵向增加 0.6%。腿部使用已写入骨骼动作的补偿，运行时无需 IK、驱动器或 Python。任意时间／帧率由使用方重新采样。

## 自检与预览

`glb_check.json` 是直接解析最终 GLB JSON、二进制 accessor、joint、权重和动画得到的报告。`validate_glb.py` 可在带 numpy 的 Python 中复跑，例如 Blender 自带 Python。

`preview_rest.png` 和三张 `preview_idle_*.png` 由独立 GLB 蒙皮解码器生成；未使用源 blend 的姿态代替导出结果。`preview_idle_contact.png` 从左到右为帧 0、36、71，同一机位同一比例。

`preview_stress.png` 是源骨架的临时极端姿势检查，不作为第二条 clip 导出：上臂旋转 90°，肘弯 90°，单腿抬 45°、膝弯 70°。允许胶囊体块粗糙；此检查覆盖指定姿态，不代表所有未来动作都已验收。

源 blend 打开在 idle 第 0 帧；在 Armature 数据属性切换 Rest Position 可查看绑定 T-pose。

## 复现

`build_capsule.py` 在 Blender 5.x 中运行，`--outdir` 指向新目录；它创建独立场景，保留已有场景。`validate_glb.py <GLB绝对路径>` 复核合同并生成预览。

本轮未修改仓库运行时代码、props.json、light_rig_v2.json；未继续车辆、围裙或 cook 制作。
