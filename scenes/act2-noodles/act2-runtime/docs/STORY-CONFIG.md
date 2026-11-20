# 第二幕 · 情节交互数据表手册（STORY-CONFIG v2）

> 数据在 [`src/core/story-data.js`](../src/core/story-data.js)（纯数据、无 import）；
> 执行层在 [`src/core/story.js`](../src/core/story.js)（`StoryLayer`）。
> **完整的交互设计与任务分解在 `E:\Grade2\竞赛\零杯\肥鱼记忆库\第二幕交互规划.md`**，
> 这份只回答一个问题：**我想改一件事，改哪个字段。**
>
> 自检：`node test/story-states.test.mjs`（156 项）

---

## 0. 怎么跑（专属渠道）

| 模式 | URL | 行为 |
|---|---|---|
| **默认**（NPC 施工用） | `index.html` | 情节层**不创建**，与改前完全一致 |
| **情节交互** | `index.html?tune=interaction` | 创建 `StoryLayer`：电量/状态/闸门/聆听/蒸汽全部生效 |
| **分阶段视角调参** | `index.html?tune=stage` | 情节层 **+ 视角调参台**（S0 / S1 / S2S3 三选一） |
| 出图/调试 | `?tune=interaction&noIntro=1&hud=0&speed=10` | 跳过入场、关 HUD、10 倍速跑流程 |

- 总开关只有一处：`main.js` 的 `const STORY_MODE = QS.get('tune') === 'interaction' || QS.get('tune') === 'stage'`。
  NPC 改完想转正，把它改成 `true`（或写进 `CONFIG`）即可，**别处不用动**。
- 运行时读数：`__act2.story.info()` → `{battery, state, preview, bites, bright, steam, gates, transitionReady, listenDone}`。
- `?tune=interaction` / `?tune=stage` 已加进 `dev/mount-tuners.js` 的 `TUNE_NAMED`，**不会**弹 LOOK 面板。
- 情节模式会强制打开 `CONFIG.charge.enabled`（心力只有充电宝一个入口），默认模式不动它。

---

## 1. 表结构一览

| 字段 | 管什么 | 谁读 |
|---|---|---|
| `entry` | 入场事件名、电量起点 | 状态机 |
| `stateBlend` | 状态之间的渐变窗口 | 状态机 |
| `advance` | 状态推进条件（吃满一口） | 状态机 |
| `states[]` | 四状态的表现参数（视角/景深/暗角/音频）+ 该态可用交互 | look / dof / post / audio |
| `battery` | 充放电收支、**电量→亮暖的一次函数**、吃满系数 | 电量系统 / 亮度 |
| `gates[]` | 谁在什么时候可用（含转场交互） | 交互注册表 |
| `gateSchema` | 条件 DSL 的字段说明 | 文档 / 校验 |
| `actTransition` | 转场交互（占位：凝视） | 转场负责人 |
| `listen` | 聆听槽位、镜头、电量 | 聆听模块 |
| `steam` | 蒸汽三档 | 蒸汽 |
| `ui` | 电量显示占位 | UI |

---

## 2. 我想改 X → 改哪里

| 我想… | 改这里 |
|---|---|
| 让第一口更早/更晚解锁 | `gates[id=bowl-1].when` 里的 `batteryAtLeast` / `sinceEntrySec` |
| 改口与口之间的冷却 | `gates[bowl-2/3].when[].sinceBiteEndSec` |
| 改充电速度 | `battery.charge.ratePerSec`（0.25 = 320 s 到 80%） |
| 改一口面加多少心力 | `battery.gains.bite.amount` |
| 改聆听每段加多少 | `battery.gains.listen.total`（按槽数均分） |
| 加/减一段聆听 | `listen.slots[]` 增删一行（电量自动均分） |
| 换转场交互的表现 | `actTransition.impl` / `onTrigger` / `label` |
| 改"多少电量才解锁转场" | `gates[id=transition].when[].batteryAtLeast` |
| 改状态 1 的镜头限制 | `states[0].look.*`（**面板**：`?tune=stage`，见 §2.1） |
| 调"越界有多沉" | `states[].look.pullUpR`（回拽速率 1/s；第一幕原值 1.4） |
| 让某一段的左右能转更远 | `states[].look.softYawDeg`（半宽；360 = 不限） |
| 改暗角脉冲 | `states[0].vig.pulse.{amp,periodSec,shape}` |
| 改蒸汽三档 | `steam.steps[]` / `steam.afterLastBite` |
| 改亮/暖的斜率 | `battery.map.anchors[1].at`（见 §3） |

### 2.1 视角限制：软边界 + 线性弹簧（2026-11-20 第四版）

**导演口径**：不要硬边界、"操作感必须 1:1"，而且**不能有天花板**
（"再使劲也只多推一点点"= 一堵看不见的墙）。前三版都被否掉：
第一版是硬夹；第二版是指数衰减**输入**（推 100 px 画面只走 0.4 px）；
第三版是指数**力**（平衡点会饱和：120°/s→13.9°、1500°/s→20.2°）。

第四版回到**第一幕那条逻辑**（`player.js:377`，虽然当年没被赋过值）：

```js
targetPitch -= (targetPitch - plim.max) * Math.min(1, r * dt);   // 第一幕原式
```

写成微分方程就是**一阶线性弹簧**，有闭式解，一帧精确推进：

```
dE/dt = ω − r·E          E = 越界量（度）、ω = 手的输入速度（度/秒）、r = 回拽速率（1/秒）
E(t)  = E* + (E0 − E*)·e^(−r·t)          E* = ω / r
```

三个直接后果，正好是导演要的：

| 性质 | 数学 | 手感 |
|---|---|---|
| **没有天花板** | `E* = ω/r` 是线性的 | 手快 10 倍就远 10 倍；想更收敛就降灵敏度 |
| **松手就弹回** | `e^(−r·t)` 指数衰减 | 先快后慢，像有根皮筋在拽 |
| **边界之内零阻力** | `E ≤ 0` 时没有力 | 软边界内是纯 1:1 |

唯一剩下的硬夹是 **±89.5°**（`fwd` 与 `UP` 平行会让 `right = cross(fwd,UP)` 退化成
零向量、整个投影 NaN）。它只夹**目标**、永不夹输出，而且只在"用力甩"时才够得到。

每个状态的 `look` 字段（**四项平滑/快档也在这里，每段一套**）：

| 字段 | 含义 | 单位 |
|---|---|---|
| `softUpDeg` / `softDownDeg` | 抬头 / 低头**软边界**（弹簧起点，不是极限） | ° |
| `softYawDeg` | 左右**软边界**的半宽，围绕"进入第二幕时的朝向"对称；`360` = 不设窗口 | ° |
| `pullUpR` / `pullDownR` / `pullYawR` | 三个轴的回拽速率 `r`（0 = 该轴不设阻力） | 1/s |
| `sensScale` | 基准灵敏度倍率；**降它=手速降=平衡点一起降**（防快甩的正道） | × |
| `smoothTime` | 相机追目标的时间常数（恒定，不随越界变化） | s |
| `smoothTimeFast` | 手一快就切到这个时间常数 | s |
| `fastSpeed` / `fastRange` | 切快档的两个阈值（角速度 / 剩余角） | °/s / ° |
| `maxStep` | dt 上限 | s |

全局（`CONFIG.look`，只作为**默认值**；情节层每一态都会覆盖它们）：
`pitchComfort` / `pitchDownComfort`（40° / −60°）、`pull*R`（0）、
`pitchGuardDeg`（89.5°）、`smoothTime` / `smoothTimeFast` / `fastSpeed` / `fastRange` / `maxStep`。

**默认模式（非情节层）**：所有 `pull*R` 都是 0 → 只有 ±89.5° 的数学夹，
和第一幕最终做法完全一致（第一幕的"重量"来自相机臂，我们的来自 smoothTime）。

三条不可动摇的约定（改代码时别破坏，测试会拦）：

1. **`look()` 里不许出现与越界有关的系数。** 1:1 是这套模型的立身之本；
   一旦乘上衰减，就退回第二版那个"看不见的墙"。
2. **力和输入必须放进同一个解析解**（`relaxAxis`）。"先加输入再减力"在 60 fps 下
   会出锯齿或粘边——第三版实测过两种。
3. **硬夹只夹目标、永不夹输出。** 夹输出（`view.yaw = base ± range`）会留下
   "反向拖半屏画面才动"的橡皮筋死区 —— 第一版 yaw 就是这么坏掉的（实测 397 px）。

**调参**：`?tune=stage` → 顶部下拉选 S0 / S1 / S2S3 → 拖滑条（下一帧生效）→
[预览这一段] 只切表现层（不动剧情/电量/闸门）→ [抬头 → 左右 同步] 一次改两个轴 →
[复制 JSON] 把 `look: {...}` 贴回 `story-data.js`。S2S3 同一组参数，自动同步。
面板顶部每帧给出**"推得住"读数**：慢推 60°/s 与快甩 400°/s 分别会停在哪（绝对角度）。

实测（S0 抬头：软边界 **−20°**、`r = 9.9`、`sensScale 0.15` —— 导演 2026-11-20 定稿值）：

| 手的输入速度 | 平衡点（越界） | 绝对角度 | 逐帧抖动 |
|---:|---:|---:|---:|
| 60°/s（慢慢看） | 6.1° | **−13.9°** | 0.000° |
| 120°/s | 12.1° | −7.9° | 0.000° |
| 400°/s（用力甩） | 40.4° | **20.4°** | 0.000° |

快甩/慢推 = 400/60 ≈ **6.7×**（线性），而不是上一版的 1.45×（饱和）。
松手：从 20.4° 以 r=9.9 指数回落，0.5 s 时画面还在 −6.2°（平滑时间常数 0.35 s），
3 s 落回软边界 −20°。
同样 10 px 输入，在软边界内和边界外给出的角度**完全一致**（0.17189°）。

其他两段的定稿值：

| 段 | 软边界 上/下/左右 | `r` 上/左右 | 灵敏度 | 平滑 | 慢推 60°/s（抬头） |
|---|---|---|---:|---:|---:|
| S0 | −20 / −50 / ±20 | 9.9 / 8 | 0.15 | 0.35 | **−13.9°** |
| S1 | 10 / −60 / ±35 | 3 / 2 | 0.40 | 0.26 | 30.0° |
| S2·S3 | 35 / −70 / 不限 | 1.4 / 0 | 0.70 | 0.16 | 77.9° |


---

## 3. 电量 → 亮/暖：一次函数（重点）

```js
map: {
  mode: 'linear',
  anchors: [
    { at: 0,  bright: 0.700, warmth: 0.000, lift: 0.000 },   // 现在的入场观感
    { at: 70, bright: 1.010, warmth: 0.250, lift: 0.180 },   // 现在"第三口面结束"的观感
  ],
}
```

代码用两个锚点现算斜率，不落盘：

```
bright = 0.700 + 0.004428571 × B
warmth = 0.000 + 0.003571429 × B
lift   = 0.000 + 0.002571429 × B
```

| B(%) | 0 | 12 | 30 | 60 | 70 | 100 |
|---|---:|---:|---:|---:|---:|---:|
| bright | 0.700 | 0.753 | 0.833 | 0.966 | **1.010** | 1.143 |
| warmth | 0.000 | 0.043 | 0.107 | 0.214 | **0.250** | 0.357 |
| lift | 0.000 | 0.031 | 0.077 | 0.154 | **0.180** | 0.257 |

- **70 是映射标签，不是"第三口吃完那一刻的实际电量"**（那时只有 ~30%）。
  想让"第三口结束就达到现在的暖度"，把 `anchors[1].at` 从 70 改成 30，**代码一行不用动**。
- `mode: 'curve'` + `keys[]` 是留给以后的扩展位（关键帧），现在不用。

**吃满系数**（叠加在上面三个值上，乘法）：

```js
biteFactor: { amp: 0.06, rampTo: 'eat:done', holdTo: 'eat:free', releaseSec: 1.3,
              appliesTo: ['bright', 'warmth', 'lift'] }
```

点击【吃面】→ 3.6 s 涨到 ×1.06 → 保持到 5.2 s（镜头回正）→ 1.3 s 落回 1.0。

---

## 4. 条件 DSL

`gates[].when` 是**数组，全部满足才解锁**：

| 条件 | 含义 |
|---|---|
| `batteryAtLeast: v` | 电量 ≥ v（%） |
| `sinceEntrySec: v` | 入场动画结束后 ≥ v 秒 |
| `sinceBiteEndSec: v, of: n` | 第 n 口结束（`eat:free`）后 ≥ v 秒 |
| `stateAtLeast: 'sN'` | 当前状态 ≥ 该 id（按 `states` 顺序） |
| `steamAtLeast: v` | 蒸汽 ≥ v（0..1） |

加一种新条件 = 加一个 evaluator 分支；**表的结构不变**。

---

## 5. 不变式（自检守的就是这些）

1. 状态顺序 `s0→s3`、bite `0→3`，且参数**逐级放开**（后一态不能更受限）。
2. `s0` 俯角必须 ≤ −48°（碗在那儿，否则吃不到）。
3. 三口面各有一道闸门、id 唯一、条件字段都在 `gateSchema` 里。
4. 充电算术：`ratePerSec × 320 = 80`、`× 120 = 30`。
5. 电量收支：三口 12 + 加料 0.5 + 聆听 18 ≈ 30%。
6. 线性映射：两锚点、斜率、6 个取点数值（改锚点会连带失败，提醒同步文档）。
7. 聆听槽指向的 NPC 必须在 `props.json` 里且是蒙皮 NPC。
8. 状态音频清晰度必须能点亮 `audio.json` 的 4 条 bed。
9. 转场交互：`item` 与 `actTransition.interactId` 一致，且同时要求电量 60% 与蒸汽满。

---

## 6. 与代码的边界

- 表**只描述**，不含逻辑；默认模式下它没有任何运行时影响。
- 接线之后，唯一真相是这张表：**`CONFIG.mood.keys` 的 b1pre…b3post 退场**（只保留 `steamEnd` 给结尾推镜）。
  ⚠ 现在两者并存：`StoryLayer.apply()` 每帧在 director 之后写 `channels.bright/warmth/lift`，
  所以情节模式下 story 赢；但 `ending` 之后本层停写，交给结尾的 `mood → steamEnd`。
- 总开关 `?tune=interaction`；每个视觉改动仍然可以单独 `?dof=0 / ?vig=0 / ?post=0` 关掉做 A/B。
