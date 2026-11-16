# 第二幕 M0 签收（act2-look-v2）

> 日期：2026-11-14
> 范围：冻结 look rig、颜色契约、资产烘焙/准入管线、现有资产基线
> 状态：**工程侧 PASS**；B01 基线 FAIL（M1 修）；Astra 老板 look-dev 待交付

---

## 1. 冻结基准

| 项 | 值 |
|---|---|
| rig 版本 | `act2-look-v2` |
| rig 文件 | [`light_rig_v2.json`](../light_rig_v2.json) |
| rig SHA-256 | `c818b232c8b2e3279ec66240c567fff53e3572c10825a6677e79ad776062c872` |
| 颜色空间 | display-referred sRGB（场景为参考） |
| Python 入口 | [`tools/act2_rig.py`](../tools/act2_rig.py) |
| 一致性门禁 | [`tools/rig_diff.py`](../tools/rig_diff.py) → `reports/rig-diff.json` |

新增 `practical`：灶台暖光 `[1.0, 0.72, 0.45]`，位置 `[6.081, -0.157, 2.505]`，强度 `0.25`，falloff `4 m`。只补脸/桌沿，不做第二主光。

---

## 2. 工程验收

| 检查 | 结果 | 证据 |
|---|---|---|
| JSON ↔ Python ↔ JS 三端一致 | **PASS** | `reports/rig-diff.json` |
| 无旧 key `[-0.546, 0.761, -0.349]` 残留 | **PASS** | `rig_diff` `no-legacy-key` |
| 无 `E:\Integration` / `_work` 硬编码（src/tools/test/data/index） | **PASS** | `rig_diff` `no-hardcoded-paths` |
| PBR 手机环境图不再依赖 `_work` | **PASS** | `assets/env_phone.png` 已生成；`main.js` 改为 `./assets/env_phone.png` |
| 颜色契约文档 | 完成 | [`M0-LIGHT-CONTRACT.md`](M0-LIGHT-CONTRACT.md) |
| 资产闸门 | 完成 | [`ASSET-LINT.md`](ASSET-LINT.md) + [`tools/asset_lint.py`](../tools/asset_lint.py) |
| 统一烘焙命令 | 完成 | [`tools/bake_asset.py`](../tools/bake_asset.py) |
| 色卡/参考 patch | 完成 | [`data/look_targets.json`](../data/look_targets.json) + [`reports/lookdev-chart.png`](../reports/lookdev-chart.png) |

---

## 3. 现有资产基线（2026-11-14）

| 资产 | 角色 | 结果 | n | h | p50 | ratio | clip95 | 处理 |
|---|---|---|---:|---:|---:|---:|---:|---|
| `npc_sit_01` | npc | **PASS** | 39,308 | 1.255 | 0.265 | 0.772 | 7.96% | 保留 |
| `VEH` | vehicle | **PASS** | 10,688 | 1.519 | 0.171 | —（邻居少） | 0.00% | 保留，M1 换 Blender 模型 |
| `T01` | table | **PASS** | 180,827 | 0.460 | 0.585 | 4.24（白桌正常） | 4.95% | 保留 |
| `B01` | bowl | **FAIL** | 3,932 | 0.085 | **0.057** | 0.411 | 0.00% | **M1 重烘/提亮，不要直接交** |

`B01` 的 p50 低于 0.15 的下限；这是唯一已知的“资产本身太暗”问题，不是 rig 的问题。桌/车/NPC 的读数在阈值内。

---

## 4. 烘焙管线烟测

```powershell
python tools/bake_asset.py --role npc `
  --obj ../act2-assets/npc/obj/npc_sit.obj `
  --at 3.712,0.858,2.326 --yaw 150 --spacing 0.008 `
  --out .tmp/m0/NPC_sit_v2.bin
```

结果：**PASS**（`reports/lint-NPC_sit_v2.json`）

| 指标 | 值 |
|---|---:|
| 点数 | 39,308 |
| p50 | 0.255 |
| p50/邻居 p50 | 0.742 |
| clip>0.95 | 11.24% |
| 覆盖 | 0.982 |

说明：这是**管线验证**，不是最终观感。它的 p50 与旧 `NPC_sit.bin`（0.265）对齐，但 clip 已到 12% 上限；Astra 老板正式资产要重新看 A/B。

---

## 5. 色卡基线

`reports/lookdev-chart.png` 六个 patch：

| patch | n | p50 | R/B | clip95 |
|---|---:|---:|---:|---:|
| ground_near | 7,445 | 0.060 | 1.36 | 0.00% |
| ground_mid | 31,932 | 0.121 | 1.41 | 0.00% |
| warm_lamp | 35,811 | 0.714 | 1.28 | 7.70% |
| dark_wall | 26,445 | 0.053 | 2.11 | 0.00% |
| table_top | 36,166 | 0.597 | 1.22 | 0.06% |
| npc_torso | 23,585 | 0.348 | 1.02 | 10.61% |

用途：以后新资产不是“凭感觉调亮”，而是和相邻 patch 比 p50/R-B；具体阈值见 `ASSET-LINT.md`。

---

## 6. 明确未完成 / 下一步

1. **Astra 老板 look-dev 未交付**：需要 `npc_boss.glb/obj/blend` + idle/cook/wipe 三姿态；先用 blockout 过比例，再走 `bake_asset`。M0 已把闸门和命令准备好。
2. **B01 重烘**：当前 p50 0.057；M1 要重采/提亮到 0.15–0.65，并重跑 lint。
3. **1280×720 实机 A/B 未跑**：M0 是 Python 工具链，不改观感；浏览器验证放 M1。
4. **EDL/雨/反射/车辆新模型**不在 M0；M0 只冻结基准，避免和特效混在一起。
5. **NPC clip 11.24% 接近上限**：Astra 资产如果白衬衫更大，可能需要把 `--highlight-knee` 降到 0.80 或把 `practical` 降到 0.20。

---

## 7. 复现命令

```powershell
cd <repo>/scenes/act2-noodles/act2-runtime

python tools/rig_diff.py
python tools/measure_look.py

python tools/asset_lint.py --id npc_sit_01 --role npc
python tools/asset_lint.py --id VEH --role vehicle
python tools/asset_lint.py --id T01 --role table
python tools/asset_lint.py --id B01 --role bowl --strict   # 预期 FAIL，M1 修

python tools/bake_asset.py --role npc `
  --obj ../act2-assets/npc/obj/npc_sit.obj `
  --at 3.712,0.858,2.326 --yaw 150 --spacing 0.008 `
  --out .tmp/m0/NPC_sit_v2.bin
```

如果 `playwright-core` 没装，浏览器测试会给出明确提示；测试脚本不再依赖 `E:/Integration`，统一走 [`test/_playwright.mjs`](../test/_playwright.mjs)。
