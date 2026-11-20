# 30 · 指标口径与参考区间（CONTRACT §3/§6 配套）

> 状态：v1（2026-11-20）· 作者：gauger · 对应 `lab/CONTRACT.md` §3（指标）、§4（trace）、§6（判定）
> 本文回答四件事：**每个指标怎么算（公式/量纲）→ 人正常行走的参考区间从哪来 → 判定阈值怎么定 → lab 里从 `getTrace()` 的哪个字段采**。
> **数值冲突时以 `lab/CONTRACT.md` 为准**，本文只做展开与出处标注。

## 0. 约定与出处标记

| 标记 | 含义 |
|---|---|
| `[文献]` | 公开步态/生物力学文献（Perry、Winter、Kadaba、Bohannon 等，见 §5 引用表）。区间取"健康成年人、平地、舒适速度"的常见报告范围。 |
| `[契约]` | 由 `CONTRACT.md` §3 注释或 §6 直接规定，项目内以此为准。 |
| `[实测]` | 本项目自己对动作数据的测量，注明批次与样本。**样本少者仅供参考，不当作普适区间。** |
| `[工程阈值]` | 本文为"优秀/合格/不合格"划的判定线，**不是文献结论**，后续可用 CMU/100STYLE 重算的 `gait_ref.json` 校准。 |

**单位约定**：长度米（m）、时间秒（s）、角度度（°）、速度 m/s、角速度 °/s、脚滑 mm/s、耗时 ms。
**坐标系**：lab 世界坐标 Y 向上、米制；角色朝向 = `rootYaw`（度）。lab 内部约定"前方 = −Z"，指标按 `rootYaw` 转到局部系后计算，因此轨迹整体平移/转向不影响指标。

**⚠️ 作废声明**：`assets/dist/ref/gait_ref.json` 是调试中途产物（`cadence=0 / stanceRatio=0 / strideLen=null`，见 `docs/99-暂停交接.md` §5.5），**已作废，任何文档、报表、代码不得引用其数值**。assets 用修正后的 `tools/bvh2stats.py` 重算、复核通过后，再替换本文的 `[实测]` 区间并更新 `tools/report.mjs`（需显式 `--ref` 传入，不再自动读取）。

**采样窗口**：lab 同时提供两种窗口——`getMetrics()` 覆盖最近一次 `startTrace()→stopTrace()` 的**整段** trace；`metricsSince(sec)` 只取 `t >= sec` 的**稳态窗口**。**评测统一用 `metricsSince(3)`**（跳过 0–3 s 入场过渡），性能字段（fps/cpuMs/gpuMs/animMs/memMB）仍取 `getMetrics()`；HUD 上是最近 8 s 滑窗。跨候选比较时必须同一场景、同一窗口、同一起算点。

---

## 1. 总表（速查）

行=指标；"区间"为健康成人平地舒适速度行走的常见报告范围；"优秀/合格/不合格"为判定线。

| # | 指标 | 量纲 | 人参考区间 | 出处 | 优秀 | 合格 | 不合格 | trace 字段 |
|---|---|---|---|---|---|---|---|---|
| 1 | `footSlideMmPerSec` | mm/s | < 30（优秀）；支撑相应≈0 | `[契约]` | < 30 | 30–60 | > 60 | `contactL/R` + `joints.footL/R` |
| 2 | `contactRatio`（双支撑） | 比例 0–1 | 0.20–0.25 | `[文献]` Perry/Winter | 0.20–0.25 | 0.18–0.28 | < 0.15 或 > 0.35 | `contactL/R` |
| 3 | `cadence` | 步/分 | 100–120 | `[文献]` Perry/Winter | 105–118 | 100–120 | < 90 或 > 130 | `contactL/R` 上升沿 + `t` |
| 4 | `strideLen` | m/步 | 0.70–0.85 @1.4 m/s | `[文献]`+`[契约]` 推算 | 0.72–0.82 | 0.65–0.90 | < 0.55 或 > 1.0 | `rootPos` 水平位移 + 步数 |
| 5 | `footClearance` | m | 0.010–0.030 | `[文献]` Winter 1992 | 0.010–0.025 | 0.005–0.040 | < 0.003（蹭地）或 > 0.050（高抬） | `joints.footL/R[1]`（摆动相） |
| 6 | `pelvisBob` | m（峰峰） | 0.04–0.06 | `[文献]` Perry/Winter | 0.040–0.060 | 0.030–0.070 | < 0.020 或 > 0.090 | `joints.hips[1]` |
| 7 | `pelvisSway` | m（峰峰） | 0.02–0.04 | `[文献]` Perry | 0.020–0.040 | 0.015–0.050 | < 0.008 或 > 0.070 | `joints.hips − rootPos` 侧向 |
| 8 | `hipShoulderYaw` | °（峰峰） | 6–12 | `[文献]` Perry | 6–12 | 4–15 | < 2 或 > 20 | `joints.hipL/R` + `shoulderL/R` |
| 9 | `armSwingRange` | ° | 25–40 | `[文献]` Perry | 25–40 | 20–45 | < 10 或 > 55 | `joints.handL/R` + `hips` + `rootYaw` |
| 10 | `kneeFlexAtContact` | ° | 5–10 | `[文献]` Kadaba/Winter | 5–10 | 3–15 | < 0 或 > 22 | `angles.kneeL/R`（接触上升沿） |
| 11 | `maxKneeFlexSwing` | ° | 55–70 | `[文献]` Kadaba/Winter | 55–70 | 50–75 | < 40 或 > 90 | `angles.kneeL/R`（非接触帧） |
| 12 | `ankleAtToeOff` | °（跖屈为正） | 15–25 | `[文献]` Kadaba/Winter | 15–25 | 12–30 | < 5 或 > 40 | `angles.ankleL/R`（接触下降沿） |
| 13 | `jerkRMS` | log10(deg/s³) | 无公认区间；平滑步态约 3.5–4.5 | `[文献]` 概念（最小 jerk 模型）+ `[工程阈值]` | ≤ 4.0 | ≤ 4.8 | > 4.8 | `angles.*` 三阶差分 |
| 14 | `popMax` | deg/s² | 无公认区间；正常步行为 ~1e3 量级 | `[工程阈值]` | ≤ 2000 | ≤ 4000 | > 4000 | `angles.*` 二阶差分 |
| 15 | `latToTarget` | ms | 无固定值；S3（90°/90°/s）理论下限 944 ms | `[契约]` 算法 + `[工程阈值]` | ≤ 1100 | ≤ 1400 | > 1800 | `cmd.heading` + `rootYaw`（指令变化后） |
| 16 | `speedErr` | m/s（带符号） | 稳态应≈0 | `[工程阈值]` | \|e\| ≤ 0.05 | \|e\| ≤ 0.15 | \|e\| > 0.30 | `cmd.speed` + `rootPos` 差分 |
| 17 | `fps` | 帧/秒 | 目标 60 | `[契约]` §6 | ≥ 58 | ≥ 50 | < 45（不可信） | 页面自测，不入 trace |
| 18 | `cpuMs` | ms/帧 | 60fps 预算 16.6 | `[工程阈值]` | ≤ 2 | ≤ 4 | > 8 | 页面自测，不入 trace |
| 19 | `gpuMs` | ms/帧 | 尽力值（可 null） | `[契约]` | ≤ 8 | ≤ 12 | > 16.6 | 页面自测（`EXT_disjoint_timer_query_webgl2`） |
| 20 | `animMs` | ms/帧 | **硬门槛 ≤ 1.0** | `[契约]` §6 | ≤ 0.6 | ≤ 1.0 | > 1.0（判定不通过） | 页面自测，不入 trace |
| 21 | `memMB` | MB | 无区间 | `[工程阈值]` | ≤ 150 | ≤ 300 | > 500 | 页面自测，不入 trace |

> `strideLen` 在 CONTRACT §3 未直给区间，本表 0.70–0.85 由 `1.4 m/s ÷ (100–120 步/分 ÷ 60)` 推得，属于 `[契约]` 隐含区间；`[实测]` 交叉验证见 §2.4。

---

## 2. 逐指标详解

每个指标给：①定义/公式 ②量纲 ③人参考区间与出处 ④判定阈值 ⑤lab 的采样路径（`getTrace()` 字段）。

### 2.1 `footSlideMmPerSec` · 支撑脚滑移

- **定义/公式**：候选自报"脚接触地面"的帧，取支撑脚世界水平位移速度的 **RMS**：

  $$v_i = \frac{\lVert \text{foot}_{i,(x,z)}-\text{foot}_{i-1,(x,z)}\rVert}{\Delta t}\cdot 1000\ \ [\mathrm{mm/s}],\qquad \text{footSlide}= \sqrt{\tfrac1N\sum v_i^2}$$

  仅统计"本帧与上一帧同一只脚都 `contact=true`"的样本。理想支撑相脚在世界系不动 → 0；越大越像"踩在传送带上滑"。
- **量纲**：mm/s。
- **参考区间**：`[契约]` "<30 mm/s 视为优秀"；人正常行走支撑脚相对地面基本固定（滑动来自测量/蒙皮误差，通常 <30 mm/s）。无文献普适阈值，按契约。
- **判定阈值**：优秀 <30；合格 30–60；不合格 >60。
- **lab 采样**：`trace.frames[i].contactL/contactR`（契约 §4）与 `trace.frames[i].joints.footL/footR`。
  - 注意：`lab/src/metrics.js` 目前用的是**算术平均**而非 RMS，且 `footSlideMaxMm` 是附加字段；**契约要求 RMS**，建议后续统一（差异通常 <10%，但跨候选比较必须同口径）。

### 2.2 `contactRatio` · 双支撑期占比

- **定义/公式**：**双脚同时接触地面的帧数占比**

  $$\text{contactRatio}=\frac{\#\{i:\ \text{contactL}_i\land \text{contactR}_i\}}{N}$$

  正常步行总是"至少一只脚着地"，双支撑只占小部分；跑步时双支撑=0（有腾空相）。
- **量纲**：无量纲比例（0–1）。
- **参考区间**：`[文献]` 舒适速度步行双支撑约 **20–25%**（Perry 2010；Winter 2009 常引 0.24）；随速度升高而下降。
- **判定阈值**：优秀 0.20–0.25；合格 0.18–0.28；不合格 <0.15（跑/跳）或 >0.35（拖步）。
- **lab 采样**：`trace.frames[].contactL` / `contactR`。
  - ⚠️ **口径坑（待 lead 修）**：`lab/src/metrics.js` 里 `contactRatio=(nL+nR)/(2N)` 实际是"单脚平均接触比例"（≈0.6），**真正的双支撑放在 `doubleSupport` 字段**。`getMetrics()` 直接把 `contactRatio` 暴露出去 → 会与契约/参考区间对不上。建议：`getMetrics().contactRatio = m.doubleSupport`，并另留 `singleSupportRatio`。

### 2.3 `cadence` · 步频

- **定义/公式**：单位时间内的步数（左右各算一步）：

  $$\text{cadence}=\frac{60}{\overline{\Delta t_\text{步}}},\qquad \overline{\Delta t_\text{步}} = \frac{t_{\text{末步}}-t_{\text{首步}}}{\#\text{steps}-1}$$

  步事件 = 单脚 `contact` 由 false→true 的上升沿（脚跟着地/触地）。
- **量纲**：步/分钟（steps/min）。
- **参考区间**：`[文献]` 100–120 步/分（Perry 2010；Bohannon 1997 舒适速度约 1.2–1.4 m/s 时通常落在此区间）。`[实测]` 项目 CMU walk clip（30 帧 @30 fps，一个周期 1 s）→ 约 120 步/分，见 §2.4。
- **判定阈值**：优秀 105–118；合格 100–120；不合格 <90 或 >130。
- **lab 采样**：`trace.frames[i].contactL/R` 上升沿 + `trace.frames[i].t`。
  - 注意：接触判据的阈值（脚离地判定带宽）直接决定步频；`docs/99` 记录 lab 曾因判据过松虚报 310 步/分，修接触相后需重测。

### 2.4 `strideLen` · 步幅（m/步）★上次缺失项

- **定义/公式**：**每步**的平均前进距离（不是完整步态周期的 stride length）：

  $$\text{strideLen}=\frac{\sum_i \lVert \text{rootPos}_{i,(x,z)}-\text{rootPos}_{i-1,(x,z)}\rVert}{\#\text{steps}}$$

  lab 的实现取 `rootPath / max(1, steps-1)`（`lab/src/metrics.js:164`）——**这是 lab 的已知 off-by-one**：分母应该是步数 `steps`，不是"步间隔数"，3 s 窗口只有 5 步时会高估约 25%（见 §4.13）。**注意术语**：英文 literature 里 *step length*（一步、左右交替）/ *stride length*（一个完整周期=两步）；CONTRACT §3 写的是"步幅（m/步）"，即 **step length**。本文与契约一致：**m/步**。
- **量纲**：m/步。
- **参考区间**：
  - `[契约]` 未直给；由 `v = speed / (cadence/60)` 推得：1.4 m/s、100–120 步/分 → **0.70–0.84 m/步**。
  - `[文献]` 舒适速度步长通常 ≈0.7–0.8 m，且通常报道为步长/身高 ≈0.4–0.45（身高 1.7 m → 0.68–0.77 m）。
  - `[实测]` 本项目 lab `walk` clip：自然速度 **1.162 m/s**、步幅 **≈0.78 m**、髋高 0.934 m、库内 30 帧 @30 fps（见 `docs/99` §2；该样本来自 Mixamo 走路片段，非 CMU 统计）。→ 0.78 落在 0.70–0.85，作为交叉验证。
- **判定阈值**：优秀 0.72–0.82（@1.4 m/s）；合格 0.65–0.90；不合格 <0.55（碎步）或 >1.0（大步/滑步）。
- **lab 采样**：`trace.frames[].rootPos`（世界 x/z 位移累加）与步事件数（`contactL/R` 上升沿）。
  - 注意：① 场景含停止/变速（S2/S4）时"总距离/步数"会被非匀速段稀释，**只在 S1 匀速段比较**；② lab 的 `stridePerHeight = strideLen / height` 是更可比的归一化量，若最终报告需要跨体型比较，用它。

### 2.5 `footClearance` · 摆动相最小离地

- **定义/公式**：摆动相（该脚 `contact=false`）内脚部关键点距地面的**最小**竖直高度；lab 取"触地前 0.15 s 窗口内最低点"，近似最小趾/踝离地：

  $$\text{footClearance}=\min_{i\in\text{swing}(i_0-9\ldots i_0-1)} y(\text{foot})_i$$

- **量纲**：m。
- **参考区间**：`[文献]` 最小趾离地（minimum toe clearance）约 **1–2 cm**，均值 ~1.3 cm，个体差异大（Winter 1992；通常引 1.1–1.7 cm）。契约把踝/足离地写作 0.01–0.03 m，取略宽范围。**不要**用摆动相最高点（0.05–0.10 m）当此指标。
- **判定阈值**：优秀 0.010–0.025；合格 0.005–0.040；不合格 <0.003（有蹭地风险）或 >0.050（高抬腿）。
- **lab 采样**：`trace.frames[].joints.footL/R[1]`（世界 y）在 `contactL/R=false` 帧内取最小值；需减去地面高度（lab 地面 y=0）。
  - 注意：若页面用"脚尖"或"脚掌"做 foot 关键点，数值会差 1–2 cm，跨实现比较前要确认关键点语义。

### 2.6 `pelvisBob` · 骨盆竖直起伏（峰峰值）

- **定义/公式**：骨盆/髋关键点世界 y 的峰峰值：

  $$\text{pelvisBob}=\max_i y_\text{hips} - \min_i y_\text{hips}$$

- **量纲**：m。
- **参考区间**：`[文献]` 正常步行骨盆竖直位移约 **4–5 cm**（Perry 2010；Winter 称重心起伏 ~4.5 cm，与骨盆接近）。契约 0.04–0.06 m。
- **判定阈值**：优秀 0.040–0.060；合格 0.030–0.070；不合格 <0.020（僵直）或 >0.090（弹跳）。
- **lab 采样**：`trace.frames[].joints.hips[1]` 峰峰值。

### 2.7 `pelvisSway` · 骨盆左右摆（峰峰值）

- **定义/公式**：骨盆相对根节点（rootPos）的侧向偏移的峰峰值（转到角色局部系，去掉整体位移与朝向变化）：

  $$\text{lat}_i=\big((\text{hips}_i-\text{rootPos}_i)\cdot \hat r(\text{rootYaw}_i)\big),\qquad \text{pelvisSway}=\max_i \text{lat}_i-\min_i \text{lat}_i$$

  $\hat r$ = 角色右侧单位向量（由 `rootYaw` 得到）。
- **量纲**：m。
- **参考区间**：`[文献]` 骨盆侧向位移约 **2–4 cm**（Perry 2010；常与髋外展/重心转移一起讨论）。
- **判定阈值**：优秀 0.020–0.040；合格 0.015–0.050；不合格 <0.008（左右不分）或 >0.070（大幅摇摆）。
- **lab 采样**：`trace.frames[].joints.hips`、`rootPos`、`rootYaw`（`lab/src/metrics.js` 的 `toLocal()`）。

### 2.8 `hipShoulderYaw` · 髋-肩反向扭转（峰峰值）

- **定义/公式**：髋部左右关节连线朝向角与肩部左右关节连线朝向角之差（度），取峰峰值：

  $$\Delta_i = \operatorname{atan2}(x_{\text{shoulderR}}-x_{\text{shoulderL}}, z_{\text{shoulderR}}-z_{\text{shoulderL}})-\operatorname{atan2}(x_{\text{hipR}}-x_{\text{hipL}}, z_{\text{hipR}}-z_{\text{hipL}}),\quad \text{p2p}(\Delta)$$

- **量纲**：度（°）。
- **参考区间**：`[文献]` 骨盆绕竖轴旋转约 ±4°、胸廓反向旋转约 ±6–8°，两者之和（髋-肩反扭）约 **6–12°**（Perry 2010）。
- **判定阈值**：优秀 6–12；合格 4–15；不合格 <2（上下身一体）或 >20（过度扭）。
- **lab 采样**：`trace.frames[].joints.hipL/hipR` 与 `shoulderL/shoulderR`。
  - ⚠️ **CONTRACT §4 的 `joints` 字段没有 hipL/hipR/shoulderL/shoulderR**；lab 实际 trace 里已额外输出（`lab/src/main.js` `pushTrace`）。需要把扩展字段写进契约，否则第三方实现无法算此指标。

### 2.9 `armSwingRange` · 上臂前后摆幅

- **定义/公式**：手相对髋的前向（局部 z）位移峰峰值（lab 实现），或肩关节屈伸角峰峰值：

  $$\text{armSwingRange}=\max_s \operatorname{p2p}\big((\text{hand}_s-\text{hips})\cdot \hat f(\text{rootYaw})\big)$$

  $\hat f$ = 角色前方单位向量。取左右手较大者。
- **量纲**：度（契约单位；lab 实现用相对位移 p2p 近似"摆幅"，量纲是 m，两者不同——见下）。
- **参考区间**：`[文献]` 正常步行肩关节前后摆幅约 **25–40°**（Perry 2010；与对侧腿反相）。
- **判定阈值**：优秀 25–40；合格 20–45；不合格 <10（夹臂）或 >55（甩臂）。
- **lab 采样**：`trace.frames[].joints.handL/handR` + `hips` + `rootYaw`。
  - ⚠️ **口径坑**：`metrics.js` 用"手相对髋前向位移的峰峰值（m）"当 `armSwingRange`，单位不是度；要么乘 `180/(π·armLen)` 换算成角度，要么契约把该字段改为"相对位移（m）"。跨候选比较前必须统一。

### 2.10 `kneeFlexAtContact` · 触地瞬间膝屈曲角

- **定义/公式**：脚接触上升沿那一帧的**膝屈曲角**（0°=完全伸直）。lab 的关节角定义为"髋-膝-足夹角"（伸直=180°），故 `flex = 180° − angle`；对左右两侧所有触地事件取平均。
- **量纲**：度（°）。
- **参考区间**：`[文献]` 初始触地时膝屈约 **5–10°**（Kadaba 1990；Winter 2009）。
- **判定阈值**：优秀 5–10；合格 3–15；不合格 <0（反屈）或 >22（屈膝砸地）。
- **lab 采样**：`trace.frames[i].angles.kneeL/kneeR`（接触上升沿帧）。
  - ⚠️ `angles` 不在 CONTRACT §4 里；lab 已额外输出（`hipL/hipR/kneeL/kneeR/ankleL/ankleR/elbowL/elbowR`）。

### 2.11 `maxKneeFlexSwing` · 摆动相最大膝屈

- **定义/公式**：该脚 `contact=false` 的所有帧中，膝屈曲角的最大值（摆动中期最大）。
- **量纲**：度（°）。
- **参考区间**：`[文献]` 摆动相膝最大屈曲约 **55–70°**（Kadaba 1990；Winter 2009 常引 ~60–65°）。
- **判定阈值**：优秀 55–70；合格 50–75；不合格 <40（直腿甩）或 >90（过度折叠）。
- **lab 采样**：`trace.frames[].angles.kneeL/kneeR`，条件 `contact=false`。

### 2.12 `ankleAtToeOff` · 离地瞬间踝跖屈

- **定义/公式**：脚接触下降沿（站立→摆动）那一帧的踝跖屈角（跖屈为正）。
- **量纲**：度（°）。
- **参考区间**：`[文献]` 离地时踝跖屈约 **15–25°**（Kadaba 1990；Winter 2009）。
- **判定阈值**：优秀 15–25；合格 12–30；不合格 <5（蹬地不足）或 >40（过度跖屈）。
- **lab 采样**：`trace.frames[i].angles.ankleL/ankleR`（接触下降沿帧）。

### 2.13 `jerkRMS` · 平滑度（jerk 三阶差分）★上次缺失项

- **定义/公式**：对 8 个关节角序列（`kneeL/R, hipL/R, ankleL/R, elbowL/R`）做三阶前向差分（jerk，角加加速度），求全局 RMS，再取 log10 压缩量级（lab 实现）：

  $$j_i=\frac{a_i-3a_{i-1}+3a_{i-2}-a_{i-3}}{\Delta t^3}\ \ [\deg/s^3],\qquad \text{jerkRMS}=\log_{10}\Big(\sqrt{\tfrac1N\sum j_i^2}+1\Big)$$

  $\Delta t = 1/60$ s（契约 trace.dt）。`+1` 避免 log(0)。**数值越小越平滑**。
- **量纲**：log10(deg/s³)（无量纲化后的对数值；原始量纲 deg/s³）。
- **参考区间**：**无公认的人体步态 jerk 标准区间**（文献只把它当平滑度/最小 jerk 控制假说，Flash & Hogan 1985。可直接引用的是"人类运动趋向最小 jerk"，不是具体数值）。`[工程阈值]` 由本项目实现标定：
  - 平滑正弦关节角（A≈30°、1 Hz）三阶导数幅度 ≈7.4e3 deg/s³、RMS≈5.2e3 → `jerkRMS≈3.7`；因此 **3.5–4.5 属于"正常平滑"** 的经验区间。
  - 有 popping/抖动时 RMS 常 >1e5 → `jerkRMS > 5`。
- **判定阈值**：优秀 ≤4.0；合格 ≤4.8；不合格 >4.8（待 CMU 重算数据校准）。
- **lab 采样**：`trace.frames[].angles.*`（8 个角）三阶差分 / `Δt³`；实现见 `lab/src/metrics.js` 的 `computeJerkRMS`。
  - 注意：① 接触判据错误会让关节角在接触帧跳变，jerk 假性升高；② 只比较同一 `trace.dt`；若某实现输出 30 Hz trace，jerk 数值不可与 60 Hz 比。

### 2.14 `popMax` · 状态切换尖峰（角加速度峰值）★上次缺失项

- **定义/公式**：对同一组关节角序列做二阶差分（角加速度），取全局最大绝对值：

  $$\text{popMax}=\max_i\Big|\frac{a_i-2a_{i-1}+a_{i-2}}{\Delta t^2}\Big|\ \ [\deg/s^2]$$

  对应"状态机/检索切换瞬间的抽搐"峰值，越小越好。
- **量纲**：deg/s²。
- **参考区间**：**无公认人体区间**；正常步行的关节角二阶导数峰值量级 ~1e3 deg/s²（30° 幅度、1 Hz 正弦 ≈1.2e3）。`[工程阈值]`：优秀 ≤2000；合格 ≤4000；不合格 >4000（出现明显跳变/抽搐）。
- **判定阈值**：同上。
- **lab 采样**：`trace.frames[].angles.*` 二阶差分 / `Δt²`（`computePopMax`）。
  - 注意：S4（启停）/S2（变速）**专门用来暴露切换尖峰**，S1 通常较低；比较时按场景分列。

### 2.15 `latToTarget` · 朝向响应延迟 ★上次缺失项

- **定义/公式**：**仅在"指令确实变化之后"计时**：从朝向指令发生变化的那一帧起，到角色实际朝向与目标朝向误差首次 **<5°** 的时间（ms）。**如果场景开始时朝向误差就 <5°，则该项记 null / 0，不参与评分**。
- **量纲**：ms。
- **参考区间**：无固定文献值，取决于 `turnRate` 与转角。理论下限（无超调、恒速转）：
  $$t_\text{理想}=\frac{|\Delta\text{heading}|-5°}{\text{turnRate}}\times 1000$$
  S3（0→90°，turnRate 90°/s）→ **944 ms**；若候选有起步/减速延迟，实测 1000–1300 ms 属正常。
- **判定阈值**（以 S3 90° 转为例）：优秀 ≤1100；合格 ≤1400；不合格 >1800（或转向方向错误/超调 >15° 不回正）。
- **lab 采样**：`trace.frames[].cmd.heading` 与 `rootYaw`。
  - **契约必须明确**（建议写进 CONTRACT §3 或 §5）：*"指令变化"= `cmd.heading` 数值发生变化的那一帧*；只在变化后计时；每帧重复 setCommand 相同值**不得重置**计时。lab 目前 `metrics.js` 用"误差首次 >8° 的帧"近似"指令变化"，对 S3 有效，但对 S5（±35° 连续正弦）会误把起点当变化 → 需改为基于 `cmd.heading` 差分。

### 2.16 `speedErr` · 稳态速度误差 ★上次缺失项

- **定义/公式**：稳态段（指令给出后 ≥1 s）实际前进速度与指令速度之差：

  $$\text{speedErr}=\overline{v}_\text{actual}-\overline{v}_\text{cmd},\qquad v_\text{actual}\ \text{由 } \Delta\text{rootPos}/\Delta t\ \text{算}$$

  保留符号（正=比指令快）。评分用绝对值。
- **量纲**：m/s。
- **参考区间**：无文献区间；理想=0。`[工程阈值]`：优秀 |e|≤0.05；合格 |e|≤0.15；不合格 >0.30（明显跟不上/超速）。**S2 变速场景**应分速度段统计（现为 1.4→1.0→1.6 各 3 s，注意取 `metricsSince(3)` 时窗口会覆盖后两段，段内误差需另行分段算），否则均值会抵消误差。
- **判定阈值**：同上。
- **lab 采样**：`trace.frames[].cmd.speed` + `rootPos` 差分（`lab/src/metrics.js` 取 `t > t0+1.0 s` 的尾段）。
  - 注意：S4 有停车段，`speedErr` 只应在"行进子段"统计；否则停车帧会把均值拉低，产生虚假"低速误差"。

### 2.17 性能指标（`fps / cpuMs / gpuMs / animMs / memMB`）

- **定义**：页面自测（不入 trace）：
  - `fps`：实际渲染帧率（页面 rAF 计数）；评测环境下可能被显示通路限制（见 `docs/31` 的 60→30 Hz 坑）。
  - `cpuMs`：本帧动画+提交的 CPU 耗时（页面自己的计时，非外部采样）。
  - `gpuMs`：`EXT_disjoint_timer_query_webgl2` 查询的 GPU 时间；**取不到必须返回 `null`**（契约"尽力"），不能编造。
  - `animMs`：纯动画求解耗时（检索/混合/IK），**硬门槛 ≤1.0 ms**（CONTRACT §6）。
  - `memMB`：`performance.memory.usedJSHeapSize / 1MB`（Chrome 才可用）。
- **判定**：`animMs` 是**硬门槛**（§6），其余为参考；`fps` 只在同机同环境、同场景下比较，且建议 3 次取中位数。
- **lab 采样**：页面内部计时（`lab/src/main.js`），`getMetrics()` 返回；`gpuMs` 当前未实现 → 建议返回 `null` 占位（评测器已兼容 null，但**字段缺失**会被判 invalid）。

---

## 3. 场景 × 指标矩阵（哪些场景比什么）

| 指标 | S1 匀速 | S2 变速 | S3 转向 | S4 启停 | S5 绕桩 |
|---|---|---|---|---|---|
| footSlide | ★主 | ○ | ○ | ○ | ★主 |
| contactRatio（双支撑） | ★主 | ○ | ○ | ✗（含站立段，不可比） | ○ |
| cadence | ★主 | ○ | ○ | ✗（含停走） | ○ |
| strideLen | ★主 | ○（分段） | ○ | ✗ | ○ |
| footClearance | ★主 | ○ | ○ | ○ | ★主 |
| pelvisBob / Sway | ★主 | ○ | ○ | ✗ | ○ |
| hipShoulderYaw | ★主 | ○ | ○ | ✗ | ★主 |
| armSwingRange | ★主 | ○ | ○ | ○ | ○ |
| knee/ankle 角 | ★主 | ○ | ○ | ○ | ○ |
| jerkRMS | ★主 | ○ | ○ | ○ | ★主 |
| popMax | ○ | ★主（变速切换） | ○ | ★主（启停切换） | ○ |
| latToTarget | —（无变化） | — | ★主 | — | ★主（每次 heading 变化） |
| speedErr | ★主 | ★主（分段） | ○ | ○（仅行进段） | ○ |
| fps/animMs | ★主 | ★主 | ★主 | ★主 | ★主 |

★主 = 该场景的主要判据；○ = 可看；✗ = 该场景下指标不可比/无意义。

---

## 4. 已知口径坑与待办（给 lead / 实现者）

1. ~~`contactRatio` 语义错位~~ **已修（2026-11-20）**：`metrics.js` 现为 `contactRatio = doubleSupport`。
2. ~~`footSlide` 平均 vs RMS~~ **已修**：`footSlideMmPerSec` 现为 RMS（契约口径）。
3. ~~`armSwingRange` 量纲~~ **已修**：现在输出角度（°）。
4. **trace 扩展字段未入契约**：`angles.*`、`joints.hipL/hipR/shoulderL/shoulderR/chest` 是 lab 计算指标的依赖，但 CONTRACT §4 没列 → 第三方实现无法复现指标。建议并入 §4。
5. **`latToTarget` 判定规则**：改为"`cmd.heading` 变化帧起算"，并规定每帧重复相同 setCommand 不重置（S5 连续正弦命令必须能测）。lab 现用"误差首次 >8°"近似，S3 有效，S5 可能误判起点。
6. **`gpuMs` 必须是 `null` 而非缺字段**：已实现（`getMetrics()` 返回 `gpuMs: null`）；评测器把"缺字段"判 invalid，`null` 合法。
7. **参考区间来源**：`gait_ref.json` 作废期间，`tools/report.mjs` 默认用 CONTRACT §3 区间；等 assets 重算后，用 `node tools/report.mjs --ref assets/dist/ref/gait_ref.json` 显式切换。
8. **S4 已改为分窗**（2026-11-20 最终版）：一次跑 8 s（走 0–3.2 / 停 3.2–6.0 / 6.0 再走），用 `metricsRange` 取 **S4a 1.5–3.0（稳定行走）/ S4b 4.5–5.8（已停稳）/ S4c 6.0–6.4（重启瞬态）** 三窗，各出一行结果。**S4a 的滑移/速度误差可与 S4b 对比；S4c 只观察起步响应，滑移/速度误差不要跨场景比。** S4b 站立时候选不自报 contact → `footSlide`/`cadence` 无样本（可以 null，不判 invalid）。
9. **评测窗口统一为 `metricsSince(3)`**（lead 指定）：跳过入场过渡。注意它对 S2（9 s）只覆盖 t=3–9（后两段）、S5（12 s）只覆盖最后 9 s；跨场景的聚合均值只作参考。评测器会同时记录 `windowFrames`（底线 ≥120）与 `metricsSource`。
10. **S2 场景定义与契约不一致**：CONTRACT §5 仍写 `1.4→0.8→1.8`，但 lab 动作库只覆盖 walk/run（0.85/1.0/1.15 rate 变体），已按 lead 指示改为 `1.4→1.0→1.6`；契约文本待同步。
11. ~~**`DT=1/60` 硬编码 vs 高刷屏 trace**~~ **已修（2026-11-20）**：lab `metrics.js` 改为由 trace 时间戳推 dt（`(t_last-t_first)/(n-1)`，`detectContacts` 的速度也用同一 dt）→ 120 Hz 下 `footSlide`/`jerk`/`pop` 不再有 2× 偏差。最终数据即修正后口径；三次全量运行中位数见 §4.14。
12. **`metricsSince(3)` 对 S4 的副作用**（历史）：旧 6 s S4 的 t=3–6 窗口含"停车→再走"瞬态，曾把滑移放大到 1599 mm/s；现已改为 S4a/S4b/S4c 分窗解决，旧数字作废。
13. ~~**`strideLen` 的 off-by-one**~~ **已修（2026-11-20，lead 改）**：lab `metrics.js` 现为 `strideLen = dist / steps`（旧的 `dist/(steps-1)` 已改掉）。修正后 S1 多次运行稳定：**A 0.384 / A2 0.849 / B 0.702 / C 0.702 m/步**（重复性 ±1%）；归一化 `strideLen/1.809`（身高 1.809 m）= **0.212 / 0.469 / 0.388 / 0.388**。报告 §4.3.1 的"窗口 vs 全程"仍差 >15%，是**全程含 0–3 s 起步过渡（低速步）**所致，不是公式问题 → S1 步幅以窗口值为准。
14. **单次运行噪声（写 DECISION 前必看）**：`cadence`/`strideLen`/`contactRatio` 重复性好（±1–2%）；但 **`footSlide` 单次波动 ±10–15%，C 在 S2/S5 上更大**（三次全量：`S2/C` 360/350/916、`S5/C` 588/675/471 mm/s；C 换帧时相不同会改变接触/滑移模式）。**DECISION 数字建议用 3 次中位数**；S1 三次重复：A 120/99/96、A2 99/121/100、B 159/160/159、C 247/246/246 mm/s。
15. **`animMs` 最大值口径（双口径）**：评测驱动每帧采样 `LAB.api.stats()`，记录**全程 max** 与**稳态 max（t≥3 s）**。硬门槛按**稳态 max ≤1.0 ms** 判（与指标窗口一致，排除启动 warmup）；全程 max 保留在 `animMsMax` 供核对。实测 C 的 S1 全程 max 1.10–1.40 ms 出现在 t≈0.12 s 的 warmup，稳态 max 0.40–0.80 ms → 判通过。

---

## 5. 引用表

1. **Perry, J., & Burnfield, J. M. (2010).** *Gait Analysis: Normal and Pathological Function* (2nd ed.). Slack. —— 步行速度、步频、步长/步幅、支撑相与双支撑、骨盆运动、髋肩反扭、摆臂、关节角度的正常值主要出处。
2. **Winter, D. A. (2009).** *Biomechanics and Motor Control of Human Movement* (4th ed.). Wiley. —— 重心/骨盆位移、关节角时序、步态周期划分。
3. **Winter, D. A. (1992).** Foot trajectory in human gait: a precise and multifactorial motor control task. *Journal of Biomechanics*, 25(1), 45–53. —— 最小趾离地高度（约 1.1–1.7 cm）。
4. **Kadaba, M. P., Ramakrishnan, H. K., & Wootten, M. E. (1990).** Measurement of lower extremity kinematics during level walking. *Journal of Orthopaedic Research*, 8(3), 383–392. —— 下肢关节角正常值（触地膝屈、摆动最大膝屈、离地踝跖屈）。
5. **Bohannon, R. W. (1997).** Comfortable and maximum walking speed of adults aged 20–79 years: reference values and determinants. *Age and Ageing*, 26(1), 15–19. —— 舒适步行速度 ~1.2–1.4 m/s。
6. **Flash, T., & Hogan, N. (1985).** The coordination of arm movements: an experimentally confirmed mathematical model. *Journal of Neuroscience*, 5(7), 1688–1703. —— 最小 jerk（平滑度）概念来源；**不提供步态 jerk 数值区间**。
7. **CMU Graphics Lab Motion Capture Database**（mocap.cs.cmu.edu，NSF EIA-0196217 资助；BVH 转换版 by Bruce Hahne/cgspeed）。—— 本项目计划用于重算实测参考区间的数据源。引用要求：*"The data used in this project was obtained from mocap.cs.cmu.edu."*
8. **本项目实测（2026-11-20）**：lab `walk` clip 自然速度 1.162 m/s、步幅 ≈0.78 m、髋高 0.934 m、30 帧 @30 fps（来源 `docs/99-暂停交接.md` §2）；**样本有限，仅作交叉验证**。`assets/dist/ref/gait_ref.json` 为调试中途产物，**作废勿用**。

---

## 6. 版本记录

| 版本 | 日期 | 变更 |
|---|---|---|
| v1 | 2026-11-20 | 首版：补齐 CONTRACT §3 全部 21 项指标的定义/量纲/参考区间/判定/采样路径；重点补 `strideLen`、`jerkRMS`、`popMax`、`latToTarget`、`speedErr`；标注 gait_ref.json 作废；列出 8 条口径坑。 |
