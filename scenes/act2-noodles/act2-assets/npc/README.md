# 第二幕 NPC 占位人形资产（npc-assets 线）

> ## ⚠️ LEGACY · 2026-11-16 起冻结（占位链路）
>
> 这个目录是**第一版占位链路**。场景**已不再实例化**这 5 个姿势——
> `props.json` 现在只保留 3 个 NPC：`npc_stand_01` / `npc_walk_01`（`human_tee_v001`）
> 和 `npc_boss`（`boss_v002`），资产都在 `m1_npc_vehicle/npc/`。
>
> - **新资产请放 `m1_npc_vehicle/npc/`，不要放这里。**
> - 这 5 个 OBJ / GLB / blend 文件**全部保留**，等变体 B/C 到货前可以随时回退。
> - `data/npc_bake.json` 里 5 个占位实例的条目也保留，但 id 已不在 `props.json`，
>   所以 `bake_npc.py --apply` 会对它们打印 `SKIP`，不会重烘。
> - 下面的**尺度基准（§四）与坐标约定**仍然有效，继续参考。

早期版本：夜市"看起来够忙碌"用的低模人形占位资产。最终形态是**点云**（16 B/点），
所以这里只保证剪影可读、尺度正确、颜色成块；不追求高模/PBR/UV。

**状态：五个姿势 + 五个点云 bin 已交付**（stand / sit / phone / walkA / walkB）。

## 一、模型（GLB / OBJ / Blender 源）

| 资产 | 姿势 | 高度 | 三角数 | 说明 |
|---|---|---:|---:|---|
| `npc_stand` | 站立、双手自然下垂 | **1.700** | 5 200 | 摊主/路人 |
| `npc_sit` | 坐 0.45 凳、上身前倾、手在 0.46 桌面上方 | **1.256** | 5 200 | 吃面 |
| `npc_phone` | 坐 0.45 凳、低头 30°、双手捧手机 | **1.314** | 5 320 | 玩手机（含一块"屏"的小薄片） |
| `npc_walkA` | 走路第 1 帧（+X 侧腿在前） | **1.699** | 5 200 | 与 B 帧交替播放 |
| `npc_walkB` | 走路第 2 帧（−X 侧腿在前） | **1.699** | 5 200 | 与 A 帧同一骨架/原点，只有四肢角度不同 |

- **统一身体比例**：`build_npc.py` 先用 `npc_stand` 标定 `body_scale = 1.70 / 原始高`
  （本批 0.99386），五个姿势都用这同一个缩放。所以五个人体量一致，
  身高差异只来自姿势本身（走路两帧高度差 **0.4 mm**，仅布料噪声）。
- 原点 = **两踝中点正下方的地面**（z=0），X 右、Y 后、**面朝 −Y**、Z 上；
  坐姿原点同样在地面（不是臀部）。
- 每人 5 个材质槽（skin / hair / shirt / pants / shoes），无骨骼/动画/UV/贴图。
- 文件：`npc_*.glb`（Y-up，glTF 标准）、`obj/*.obj+.mtl`（**Z-up**，给点云采样器）、
  `assets_src/blender/npc/*.blend`、`npc_manifest.json`（尺寸/三角数/bin 信息）、
  `verify_report.json`（GLB/OBJ 回读复核）。

## 二、点云 bin（已放进运行时 data/，可直接 props.json 引用）

采样工具：项目自己的 `scenes/act2-noodles/act2-scene/tools/embed_model_v2.py`
（与 `C_powerbank.bin` 同一套 16 B 格式与光照）。

| bin | 点数 | 大小 | 点距 | 本地 bbox（min → max） |
|---|---:|---:|---:|---|
| `data/NPC_stand.bin` | 16 934 | 0.27 MB | 12 mm | (-0.293,-0.178,0.001) → (0.293,0.193,1.699) |
| `data/NPC_sit.bin` | 39 308 | 0.63 MB | 8 mm | (-0.277,-0.584,0.000) → (0.278,0.136,1.256) |
| `data/NPC_phone.bin` | 39 492 | 0.63 MB | 8 mm | (-0.332,-0.584,0.000) → (0.331,0.136,1.314) |
| `data/NPC_walkA.bin` | 25 029 | 0.40 MB | 10 mm | (-0.299,-0.368,0.001) → (0.299,0.239,1.699) |
| `data/NPC_walkB.bin` | 25 097 | 0.40 MB | 10 mm | (-0.300,-0.368,0.000) → (0.300,0.238,1.699) |

- **本地坐标**（和 `C_powerbank.bin` 完全同约定）：原点在脚底中心、Z 向上、面朝 −Y。
  摆位用 props.json 的 `space:"local"` + `at` + `yaw`（0=朝 +Z，90=朝 +X），
  runtime 的 `basisFromYaw` 会把 local z 映到场景 UP、local −Y 映到朝向。
- 复现命令（在 `act2-runtime/` 下）：
  ```bash
  python ../act2-scene/tools/embed_model_v2.py ../act2-assets/npc/obj/npc_sit.obj \
      --spacing 0.008 --out data/NPC_sit.bin
  ```
- 点距按"最近观看距离"给：坐着的人近距离 8 mm；站/走 10–12 mm（都 < 1 MB/个）。

## 三、摆位草案

`docs/npc-placements.json`：10 个 NPC（5 坐 / 3 站 / 2 走）的
`{id, pose, placement, at, yaw}` + 世界坐标说明。`at` 的地面 y 是用
`data/scene.bin` 逐点反解出来的（地面沿 UP 高度 ≈ -1.12，世界 y 随 x/z 倾斜）。
**草案不负责最终摆位**，和 act2-visual 一起核后由他们写 `props.json`（我没有改那个文件）。

## 四、尺度基准（重要，纠正一处误读）

现场桌面高度**不是** 0.73–0.75 m。第二幕世界坐标的"上"是 `UP≈(0.006,-0.992,-0.125)`，
**近似 −Y**；桌面平面 y≈0.745 是**坐标**，不是离地高度：

| 量 | 值 | 来源 |
|---|---:|---|
| 地面沿 UP 高度 | **-1.12** | `scene.bin` 沿 UP 的低分位（大多数点） |
| T01 桌面沿 UP 高度 | **-0.66** | 桌面平面 y=0.0043x−0.1292z+0.6706 在碗处的 y≈0.745 → 换算 |
| ⇒ 桌面离地 | **0.46 m** | 与 `SCENE_FACTS.md` 的 460 mm 一致 |
| 玩家眼位离地 | **1.05 m** | EYE0 沿 UP = -0.069，减地面 −1.12 |
| T01 模型自身高度 | **0.467 m** | 摆位原点 y=1.176 − 桌面 y=0.713（/0.992） |

旁证：`T01_table_lit_white.bin` 的 y 跨度只有 0.603 m，若桌面真有 0.73 m 高，
单高度就投影 0.724 m，不可能装进 0.603 m。所以 `SCENE_FACTS` 的 460 mm 是对的。

因此坐姿的手不在 0.79 m 高度（那是 0.73 m 桌面的算法），而是**手腕 0.56 m**：
0.46 桌面 + 碗沿/手的高度 ≈ 0.53–0.56，手掌离桌面 8–9 cm（像捏筷子/扶碗）。
如果之后场景里真的出现 0.75 m 的高桌（T02），把 `npc_lib.build_sit` 里的
`wrist` 改成 `(±0.19, -0.45, 0.79)` 重导出即可。

## 五、自检图

- `docs/previews/npc-lineup.png` — 五人并排；**正交 + 相机无俯仰**，画了 1.70 m 与
  1.25 m 两条参考线（站/走三人的头顶正好落在 1.70 线上，坐姿落在 1.25 线上）
- `docs/previews/npc-scale.png` — 人 + 0.46 m 桌面（T01 实测）+ 0.45 凳面 + 0–2 m 标尺
- `docs/previews/npc-pointcloud.png` — 五个 bin 的点云形态（正视 + 3/4）

## 六、文件清单

```
npc_lib.py            参数化生成库（骨架 FK + 两骨 IK + 放样 + 布料噪声 + 5 个姿势）
build_npc.py          构建/导出（统一 body_scale、GLB/OBJ/blend、manifest）
render_previews.py    自检图（lineup / scale / check）
verify_assets.py      GLB/OBJ 回读复核
pointcloud_preview.py 点云预览
gen_delivery.py       bin 信息汇总 + 摆位草案生成
```
