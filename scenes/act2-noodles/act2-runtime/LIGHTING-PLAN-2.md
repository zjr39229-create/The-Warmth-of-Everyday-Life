# 第二幕光照还原 · 方案 v2（以实测 rig 为准，待审）

> 作者：npc-assets（光照专项）｜2026-11-14｜状态：**只读核对完成，运行时代码一行未改**
> 输入：`_work/ref-act2-scene/act2-scene/assets/light_rig.json`（实测反解）+
> `docs/METHOD.md` + `tools/embed_model.py` + `index.html` 里真实的 demo shader
> 输出：`shots/light/rig-diff.json`（逐项差值，可复跑 `tools/rig_diff.py`）

---

## 0. 先更正一处转录误差

| | 你消息里写 | 文件里实际 |
|---|---:|---:|
| `key.intensity` | 1.0 | **1.6** |

其余（ambient / key.colour / key.direction / sign.* / tone_curve / ground）与文件一致。
**现在烘焙用的是 1.55**，所以 key 强度其实已经基本对（−3%），真正的差异在**方向**。

---

## 1. 差异表（实测 rig vs 现在实际用的）

### 1.1 运行时（`src/gfx/materials.js` 点云着色器）

| 项 | 实测 rig / 参考 demo | 现在的运行时 | 差 |
|---|---|---|---|
| ambient | `[0.098,0.076,0.064]` | **无** | 运行时根本没有环境项 |
| key | 色 `[0.665,0.570,0.546]` × **1.6**，dir `[-0.7727,0.0745,-0.6304]` | **无** | 没有主光 |
| sign | 色 `[0.92,0.96,1.0]` × 1.4，dir `[-0.351,0.921,-0.170]` | **无** | 没有补光 |
| 距离衰减 | demo 无 | `exp(-0.02·(z−1.5))` | 多一个轻雾 |
| 曝光/暗角 | demo 无曝光 | exposure 1.05 + vignette 0.17 | 多一层艺术曝光 |
| 阴影 | 场景点沿光做 **ray-OBB**，`col*=mix(1,0.22,hit·pen·uShadow)` | **无**（仅桌面上的碗阴影是烘焙期烘的） | 无运行时阴影 |
| 反射 | 仅外部模型：`reflect(-V,N)` 查 envmap + Fresnel，`mix(c, c*0.55+env*1.9, fres·uRefl·valid)` | **无** | 无反射 |
| 色调曲线 | `tone_curve` 7 百分位 | S 曲线 0.45 + rolloff 0.9 | 不同一套 |
| 地面平面 | `n=[-0.0063,0.9921,0.125], d=-1.1194`（沿 UP 高 = 1.1194） | **无**（我上轮从 scene.bin 反解是 1.12 ✓ 与实测一致） | 无 |

> 运行时之所以"没有光照"是因为点云颜色是抓取时烘死的（16 B 无 normal/albedo），
> 所以 rig 在运行时只能作用于**新算出来的东西**：阴影、反射、新几何。

### 1.2 烘焙（`bake_props_lit.py` / `embed_model_v2.py`）

| 项 | 实测 rig | 现在用的 | 差 |
|---|---|---|---|
| ambient | `[0.098,0.076,0.064]` | 同 | ✅ 一致 |
| key.colour | `[0.665,0.570,0.546]` | 同 | ✅ |
| **key.direction** | `[-0.7727, 0.0745, -0.6304]` | `[-0.546, 0.761, -0.349]` | ❌ **相差 45.7°**（现在这版是"下倾 50° 的主光"） |
| key.intensity | **1.6** | 1.55 | ⚠️ −3% |
| sign.colour / dir / intensity | 同 | 同 | ✅ |
| rim | METHOD 文档有（0.35×signCol），demo 实现**没有** | 有 | ⚠️ 文档与实现不一致 |
| 色调曲线 | 7 百分位（gamma 1.0） | 无（linear→sRGB + exposure） | ❌ 没套 |
| 环境图 | `envmap.png`（equirect，477 KB） | 在道具位置从 scene.bin 现场投的 equirect | ⚠️ 产物不同源，但同为 equirect |
| 阴影 | ray-OBB（demo）/ 中心投影（METHOD） | 圆柱投影（烘焙）+ `shadow.js` | ⚠️ 实现不同 |

### 1.3 两个决定性的物理发现（这是"照用实测"会踩到的坑）

**(a) `dot(key.dir, up) = 0.000000` —— 主光与地面严格平行（掠射）**

因为 `key.dir = −forward`，而 forward 按定义垂直于 up。后果：

1. 主光对**水平面**（桌面/地面）的贡献 ≈ 0（`n·(−key) = 0.0005`）→ 桌面/地面几乎全靠 **sign 补光**；
2. **METHOD §3.2 的中心投影公式会除以 `dot(keyDir, up) ≈ 0`** → 不能用（会飞出屏幕/无穷远）；
3. 参考 demo 的真实实现用的是 **ray-OBB**（对每个点沿光方向求交），掠射也成立，但掠射光**不会在地面上留影子**（物理正确）；
4. → **地面接触阴影应该用 sign 方向**（`dot(sign, up) = −0.894`，近垂直向下），它才是"从上往下"的那盏灯。

**(b) 按实测 rig 预测的照度，和现在烘焙的差得很远**

| 表面 | 实测 rig 预测 | 现在烘焙实现预测 | 现在 / rig |
|---|---|---|---|
| **水平面**（桌面、地面，n=up） | lum **1.275**，**R/B 0.95（中性偏冷）** | lum 1.927，R/B 1.03 | **1.50×，更亮更暖** |
| **竖直面**（NPC 正面，n=+Z） | lum **0.901**，R/B 1.16（暖） | lum 0.625，R/B 1.13 | **0.69×，暗 31%** |

→ 一句话：**主光方向错了 45.7°，导致"该亮的竖面被压暗、该暗的桌面被灌亮"**。
这正是"桌面像一块发白的板、NPC 像贴上去"的根因，不是材质问题。

---

## 2. 实施计划（先正确，再削性能）

### P1 · 把 rig 变成工程里唯一的光照数据源（正确性核心）

1. **新建 `src/gfx/lightrig.js`**：内联 `light_rig.json` 全字段，导出
   `{ AMB, KEY_C, KEY_D, KEY_I, SGN_C, SGN_D, SGN_I, UP, GROUND, TONE }` 与
   `shade(normal, albedo, viewDir)`；`?rig=old` 可回退到旧参数做 A/B。
2. **`tools/bake_props_lit.py` 换成实测方向**：`KEY_D → [-0.7727,0.0745,-0.6304]`、`KEY_I → 1.6`；
   sign/ambient 不动（本来就一致）；rim 保留（METHOD 要求，demo 只是省了）。
3. **烘焙后做 tone_curve 校验**（不是盲套）：把道具最终色的**亮度 7 百分位**与
   rig 的 `[0.0166,0.0287,0.0734,0.1619,0.3674,0.7284,0.9985]` 对比，
   任一档差 >15% 才插 LUT（保持 chroma、只改 luminance）。这一步是"正确性可量"。
4. **A/B 先做 1 件**：桌面（最能看出方向差）或 `npc_sit`（最能看出竖面变亮）。
   通过后全量：`T01_table_lit_white`、`B01_bowl`、`C_powerbank`、`C_k100_phone`、5 个 NPC bin。
   *注：这会替换 `act2-runtime/data/` 里 act2-visual 已接入的 bin，先 A/B 再全量。*

### P2 · 地面接触阴影（用 sign 方向，加载时 CPU 一次）

复用 `src/scene/shadow.js` 的范式（静态物 → 烘一次），但测试改成参考 demo 的 **ray-OBB**：

```
对 scene.bin 的地面点（|h − (−1.1194)| < 6 cm，≈ 37.5 万点），逐件物体（桌子 OBB 1.25×1.24×0.46、
碗 OBB、5 个 NPC 的 0.6×0.4×1.7 OBB、凳子）沿 sign 方向做 slab 求交 →
col *= mix(1.0, 0.35, hit·penumbra·strength)
```
- 先按物体地面投影的包围圆预筛（每件只测 5–8 万点）→ 全部 <50 ms，只在加载时跑一次；
- 强度/半影用 `smoothstep(0,0.18, tf−tn)`（demo 同款）；
- **不碰 NPC 的 A/B 换帧**（位置不变，阴影不用重算）。

### P3 · 地面反射（`envmap.png` + 竖直拉伸）

1. `envmap.png` → 采样器（equirect）；`src/gfx/post.js` 加 1 个 pass（全屏，在 bloom 之前）：
   - 由 `sceneRT.depthTexture` 重建世界坐标 → 判地面（到平面 `n·p + d = 0` 距离 < 4 cm）；
   - `R = reflect(V, groundN)` → 按 equirect 查 envmap 取低频反射色（远场灯箱/招牌）；
   - **竖直拉伸**：沿屏幕竖直方向 6–8 tap 拖尾（权重随距离衰减），把高亮灯带拉成"湿地面竖条"；
   - 湿度掩码（低频噪声）+ 距离衰减（5 m 内、8 m 外消失）+ 强度上限 **0.22**；
   - `out = mix(base, base*0.55 + envRefl*1.9, fres·mask·0.22)`（Fresnel 用 demo 同款 `0.08+0.92·pow(1−N·V,4)`）。
2. 不做 SSR（点云无 normal、代价高）；不做灯具 sprite 辉光（已有 bloom，用户没点名）。

### P4 · 暗部色温（判据②）——实测与判据冲突，用分级解决

实测 `ambient = [0.098,0.076,0.064]` 是**暖**的 → 纯阴影（只有 ambient）R/B = **1.53**，
和"阴影 R/B ≤0.95（偏冷）"直接冲突。两条路：
- (a) 把 ambient 改冷 → 偏离实测，不推荐；
- (b) **保留实测光照，在合成阶段做 split-tone**（高光暖 / 暗部推冷），A/B 可切。
推荐 (b)：不动实测数据，画面判据由分级满足。

### P5 · 验收（`tools/light-audit.mjs`）

同机位 1280×720、`?light=0` 全关做 A/B，输出 5 条数字 + before/after + 亮度/R-B 热图：
① 亮暗差 ≥25%｜② 暖区 R/B ≥1.25、阴影区 R/B ≤0.95｜③ 桌/碗下方暗 ≥12%
④ 灯下地面竖向亮带长宽比 ≥2.0｜⑤ FPS ≥50（1.5 s raf ×3 取中）｜⑥ 对比图

---

## 3. 性能预算（1280×720，基线 61 fps = 16.4 ms）

| 项 | 估计 | 备注 |
|---|---|---|
| P2 阴影 | **+0 ms 运行** | 加载时一次性 CPU |
| P3 反射 pass | +1.3 ms | 全屏 8 tap，只在地面 mask 内 |
| P3 深度重建 | +0.2 ms | 复用现有 depth |
| P4 split-tone | +0 ms | 并进合成 |
| P1 烘焙 | 离线 | 不影响 FPS |
| **合计** | **+1.5 ms ≈ 55–58 fps** | 仍 ≥50 |

---

## 4. 需要你拍板的 3 件事

1. **主光方向照用实测（掠射水平）吗？**
   照用 → 桌面/地面会**暗 35%、偏冷（R/B 1.03→0.95）**，竖面（NPC/招牌板）**亮 45%**，
   画面会比现在"有方向性"很多。这是"还原"的正确答案，但和现在的暖亮桌面观感差别大。
   （备选：只给 key 加 8–15° 下倾，保留实测色/强度，只修方向。）
2. **地面阴影用 sign 方向**（因为 key 与地面平行、投影除零）。同意吗？
3. **判据②的冷阴影**：实测 ambient 是暖的，与"阴影 R/B≤0.95"冲突 →
   用 P4 的 split-tone（保留实测光照），还是改 ambient（偏离实测）？

---

## 5. 参考实现核对结论（"远程分支示范"已找到并用上）

- `demo_fused` 的真实 shader（在 `index.html` 里，679 KB）已逐行核对：
  - 外部模型着色 = `amb + keyCol·max(0,n·(−keyDir))·keyI + signCol·max(0,n·(−signDir))·signI`（**无 rim、无 tone curve**）；
  - 阴影 = 场景点沿光方向对 OBB 做 **slab 求交**，`col *= mix(1, 0.22, hit·pen)`;
  - 反射 = **仅外部模型**：`reflect(-V,N)` 查 envmap + Fresnel `0.08+0.92·pow(1−N·V,4)`。
- → 文档（METHOD）与 demo 实现有 2 处不一致（rim、tone curve），方案里已按"文档保留 rim、tone curve 当校验目标"处理。

## 6. 本轮新增文件（全部只读分析 / 工具，未改运行时）

```
tools/rig_diff.py              rig vs 现状逐项差值 → shots/light/rig-diff.json（新增）
tools/light_fit.py、light_fit2.py   上一版"自己拟合"的数据（保留作对照，不再作为依据）
tools/light_audit_base.py      基线截图量测
test/light-baseline.mjs        基线截图 + FPS（shots/light/before-*.png，61 fps）
```
