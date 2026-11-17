# 第二幕 M0 光照/颜色契约（act2-look-v2）

> 状态：M0 冻结稿 · 2026-11-14
> 唯一数据源：[`light_rig_v2.json`](../light_rig_v2.json)
> Python 入口：[`tools/act2_rig.py`](../tools/act2_rig.py)
> 一致性门禁：[`tools/rig_diff.py`](../tools/rig_diff.py) → `reports/rig-diff.json`

---

## 1. 为什么不能“重新给场景打光”

`scene.bin` 的 RGB 是 212 帧视频中值合成的 **display-referred** 颜色，已经带光；没有 albedo/normal/lighting 分离。它不能像常规 3D 场景那样重新布光，否则会破坏扫描本身的明暗关系。

所以“统一光线”在第二幕的定义是：

1. **场景是参考**：不重打 135 万场景点；
2. **新资产向场景匹配**：用同一套 rig + 物体自身位置的局部环境烘焙；
3. **输出只有一次变换**：全幕一个 exposure / 一个 tone curve；
4. **用门禁锁死**：`rig_diff` + `asset_lint`，不靠肉眼“差不多”。

固定坐姿、只能转头是第二幕的最大优势：眼位固定，一盏座位环境探针就能代表整幕；物体各自用局部环境烘，不需要实时 GI。

---

## 2. 光照基准 `act2-look-v2`

| 光 | 作用 | 关键值 |
|---|---|---|
| `ambient` | 暖暗部 | `[0.0980, 0.0758, 0.0644]` |
| `key` | 掠射主光；负责脸/竖直面/长影 | `dir [-0.7727, 0.0745, -0.6304]`，强度 `1.6` |
| `sign` | 近垂直 LED 顶光；负责桌面/碗/头顶 | `dir [-0.3512, 0.9207, -0.1701]`，强度 `1.4` |
| `practical` | 灶台暖光补脸/桌沿 | pos `[6.081, -0.157, 2.505]`，色 `[1.0, 0.72, 0.45]`，强度 `0.25`，falloff `4 m` |

**不要改 key 的方向。** 实测 key 与地面近乎平行（掠射），水平面几乎全靠 sign；把 key 改成“下倾 50°”会让桌面和脸的明暗关系全部变掉。

`practical` 是 M0 新加的，只做漫反射、强度很低；目标是让 NPC 和桌沿“接上”场景，不是当第二主光。如果它把画面压平，先降强度，不要改 key/sign。

### dry / wet

`wetness.dry = 0.55`，`wetness.wet = 0.85`。M2 的雨/反射直接读这两个值，不再临时写常数。

---

## 3. 颜色契约

| 来源 | 空间 | 规则 |
|---|---|---|
| `scene.bin` | display-referred sRGB u8 | **参考基准**；不转 linear、不改全局色 |
| MTL `Kd` | linear | 只在烘焙入口 `linear → sRGB` 一次；之后不再转 |
| `env_ground.png` / `env_phone.png` | sRGB | 点云烘焙按 0–1 读；PBR 用 `SRGBColorSpace` 交给 PMREM |
| PBR 手机 | linear 内部 | three 输出 sRGB；不要手动再 gamma |
| 后期 | display-referred sRGB | **只有这里做一次 tone curve**；材质不做 tone mapping |
| 报告/截图 | sRGB 8-bit | 所有指标在显示空间测量 |

三条硬规则：

1. **一次转换**：linear → sRGB 只能发生一次；禁止“烘焙转一次、shader 又转一次”。
2. **一个 tone curve**：只在最终 composite 做；PBR 手机、点云、蒸汽都走同一条。
3. **一个 exposure**：全幕固定 `1.05`；不要用局部 exposure 修“贴上去”的问题。

M0 **不切 ACES/linear 全流程**：场景是 display-referred 的扫描结果，切 linear 等于要求先 de-lighting、再重调所有资产和后期，风险极高。ACES/AgX 只作为后续 A/B。

### 3.1 布料轻 AO 例外（2026-11-17 用户批准）

原则不变：**顶点色表示反照率，不带 AO/阴影/高光**。但第二幕没有运行时 AO，
布料的褶皱凹陷如果不带暗，点云上就是平的。经用户批准，开一个**有边界的例外**：

| 项 | 规定 |
|---|---|
| 范围 | **只用于衣物布料**；皮肤、脸、手、鞋一律不许 |
| 幅度 | 压暗 **8–15%**（乘 0.85–0.92），上限 15% |
| 分布 | 褶皱内侧、腋下、衣摆内面、裤脚内侧、口袋内侧 |
| 禁止 | 全身均匀压暗；给高亮白布加 AO；用它模拟投影 |
| 验收 | 烘完后 `asset_lint` 的 p50 仍在 0.10–0.78、clip95 ≤ 0.02；同件衣服 AO 区与亮面差 ≤ 20% |

**为什么限幅**：顶点色里的 AO 在 `bake_local_lit` 时会被当作反照率、再乘一次环境光
（二次压暗）。15% 以内可控，超过就会死黑——这正是当初禁止 AO 的原因。
这条例外只覆盖"布料褶皱"，不适用于任何其它资产。

---

## 4. 资产烘焙管线

所有新资产只走一条命令：

```powershell
python tools/bake_asset.py --role npc `
  --obj ../act2-assets/npc/obj/npc_boss.obj `
  --at 6.0,1.0,1.5 --yaw 180 --spacing 0.006 `
  --out .tmp/m0/NPC_boss.bin
```

它做：

1. `bake_local_lit.py`：读 v2 rig；按物体位置从 `scene.bin` 投 equirect + SH9；烘 ambient/key/sign/practical + 环境镜面；输出 16B bin + report。
2. `asset_lint.py`：几何/采样/亮度/邻居匹配/PASS-FAIL；PASS 才允许进 `data/` 和 `props.json`。
3. 失败输出留在 `.tmp/m0/`，不覆盖正式资产。

**不要**在脚本里再写 `KEY_D = [...]`；`rig_diff.py` 会扫描并失败。

---

## 5. 验收

```powershell
python tools/rig_diff.py
python tools/measure_look.py
python tools/asset_lint.py --id npc_sit_01 --role npc
python tools/bake_asset.py --role npc --obj ... --at ... --yaw ...
```

- `rig_diff`：JSON ↔ Python ↔ JS 零差异；无旧 key；无 `E:\Integration` / `_work` 路径。
- `asset_lint`：角色阈值见 [`ASSET-LINT.md`](ASSET-LINT.md)。
- `measure_look`：生成 `data/look_targets.json` + `reports/lookdev-chart.png`。
- 最终还要 1280×720 实机 A/B；M0 只冻结基准与工具，不改观感。

---

## 6. 变更规则

- 任何 rig 改动：先改 `light_rig_v2.json`，再跑 `rig_diff`；全量重烘受影响资产；重新签收。
- 不允许在资产脚本里局部调 exposure/gamma；要调就调 rig 或后期曲线，并版本号 +1。
- `?rig=old` 只保留在 `lightrig.js` 做 A/B，不作为生产路径。
