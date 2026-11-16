# 第二幕资产准入闸门（M0）

> 工具：[`tools/asset_lint.py`](../tools/asset_lint.py)
> 配套：[`tools/bake_asset.py`](../tools/bake_asset.py)
> 基准：[`light_rig_v2.json`](../light_rig_v2.json)

**没有 `asset_lint` 的 PASS，不进 `props.json`。**

---

## 1. 用法

依赖：Python 3.9+、`numpy`、`Pillow`（`measure_look` 画色卡用）。先确认：

```powershell
python -c "import numpy, PIL; print(numpy.__version__, PIL.__version__)"
```

```powershell
# props.json 里已有的资产
python tools/asset_lint.py --id npc_sit_01 --role npc
python tools/asset_lint.py --id VEH --role vehicle
python tools/asset_lint.py --id T01 --role table
python tools/asset_lint.py --id B01 --role bowl

# 新资产（bake_asset 会自动跑）
python tools/asset_lint.py --bin .tmp/m0/NPC_boss.bin --role npc `
  --at 6.0,1.0,1.5 --yaw 180 --spacing 0.006 --strict
```

输出：`reports/lint-<id>.json`；`--strict` 时 FAIL 返回 1。

---

## 2. 角色阈值

| 角色 | 高度（UP 向） | 脚底/地面 | p50 | p50/邻居 p50 | clip>0.95 |
|---|---:|---:|---:|---:|---:|
| `npc` | 0.90–1.95 m | ≤ 3.5 cm | 0.10–0.78 | 0.70–1.35 | ≤ 12% |
| `vehicle` | 0.80–2.25 m | ≤ 6 cm | 0.05–0.50 | 0.70–1.40 | ≤ 5% |
| `table` | 0.25–0.95 m | — | 0.35–0.78 | 0.45–4.50 | ≤ 10% |
| `bowl` | 0.04–0.30 m | — | 0.15–0.65 | 0.25–1.20 | ≤ 5% |
| `prop` | 0.02–2.20 m | — | 0.03–0.85 | 0.70–1.40 | ≤ 8% |
| `emissive` | — | — | 0.05–1.00 | — | ≤ 98% |

说明：

- `table` 是白色主桌，本来就比暗地面亮；所以 ratio 放宽到 0.45–4.50，**不要**拿 NPC 的 0.75–1.35 去卡它。
- `npc` 的白衬衫/皮肤在夜灯下允许少量高光；12% 是“不过曝成纸片”的上限。
- 邻居 = 资产中心 0.6–2.5 m、地面以上、亮度 <0.85 的场景点；少于 200 点时 ratio 只给警告。
- `clip95` 不是“越少越好”，而是“不要把衣服/脸烧成纯白”。

---

## 3. 采样/几何

| 检查 | 阈值 |
|---|---|
| 点数 | ≥ 100 |
| 近景覆盖 `median_size / spacing`² | ≥ 0.85（bake_asset 传 `--spacing` 时） |
| OBJ 三角数 | < 20,000 |
| OBJ 材质槽 | ≤ 5 |
| 点径上限 | 脸/手 4–6 px，身体 8–9 px，背景 9–12 px |

采样间距按最近观看距离给：`spacing ≤ 0.0078 · z`。1.5 m 看 NPC 约 12 mm 是下限，近桌 0.8 m 用 6 mm，脸 1.5–2 mm。

---

## 4. 基线结果（2026-11-14）

| 资产 | 结果 | 关键读数 | 处理 |
|---|---|---|---|
| `npc_sit_01` | PASS | n=39,308, h=1.255, p50=0.265, ratio=0.772 | 保留 |
| `VEH` | PASS | n=10,688, h=1.519, p50=0.171, 邻居太少只警告 | 保留；M1 换 Blender 模型 |
| `T01` | PASS | n=180,827, h=0.460, p50=0.585, ratio=4.24（白桌正常） | 保留 |
| `B01` | **FAIL** | n=3,932, h=0.085, p50=0.057 < 0.15 | **M1 重烘/提亮，不要直接交** |

`bake_asset` 烟测：用 `npc_sit.obj` 重烘到 `.tmp/m0/NPC_sit_v2.bin`，PASS（p50=0.255, ratio=0.742, clip=11.24%）。它是**管线验证**，不是最终观感；Astra 的老板 look-dev 还要走同一套。

---

## 5. 失败处理

- **p50 太低**：检查局部环境是否取到（灯箱/摊位的点），再调 `--env-diffuse`/`--base-scale`；不要直接抬 exposure。
- **ratio 太高/发白**：先降 `--refl-gain` / `--env-spec`，再用 `--highlight-knee` 压高光；不要整体压暗。
- **脚底悬空**：检查 OBJ 原点是否在两脚中点地面；不要用 `at` 的 y 去补。
- **ratio 邻居太少**：把资产挪到可见场景附近再测；或接受“邻居不足”的警告，但要有 A/B 截图。

---

## 6. ⚠️ 实机亮度 ≠ lint 亮度（2026-11-16 补）

`asset_lint` 量的是**烘完、未进场景**的 bin。运行时还有一层 **`props.json` 的 `darken`**：

```
实机 p50 ≈ lint p50 × darken
```

- 2026-11-16 之前 NPC 统一 `darken 0.82`（早期为了让占位胶囊"退进环境"），
  所以 lint 报 ratio 0.685 看着正常、实机却明显偏暗。
- 用户反馈后统一改成 **`darken 0.90`**（2026-11-16，`npc_stand_01` / `npc_walk_01` /
  `npc_sit_01` / `npc_phone_01` 四个实例）。
- **以后验收写报告时**，如果要给"观众看到的亮度"，用 `lint p50 × darken`；
  如果只写 lint 值，必须注明"未含运行时 darken"。

老板不用 `darken`，他的压暗在烘焙参数里（`base-scale 0.76`），lint 已经反映。

