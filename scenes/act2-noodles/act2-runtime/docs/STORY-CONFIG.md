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
| 改状态 1 的镜头限制 | `states[0].look.*`（**面板**：`?tune=stage`） |
| 改暗角脉冲 | `states[0].vig.pulse.{amp,periodSec,shape}` |
| 改蒸汽三档 | `steam.steps[]` / `steam.afterLastBite` |
| 改亮/暖的斜率 | `battery.map.anchors[1].at`（见 §3） |

### 2.1 视角限制：软边界 + 越界指数阻尼（2026-11-20 起）

不再是"到点撞墙"。每个状态的 `look` 里有：

| 字段 | 含义 |
|---|---|
| `comfortDeg` | 抬头**软边界**：超过它之后输入开始衰减 |
| `comfortDownDeg` | 低头软边界（= `pitchMinDeg` 表示向下不设软区） |
| `edgeK` | 指数阻尼系数（1/°）：超出 x° 时输入 × `e^(-edgeK·x)` |
| `pitchMinDeg` / `pitchMaxDeg` | **数学安全边界**（fwd 与 UP 平行会退化），不是手感线 |
| `overshootDeg` | 仅在 `edgeK = 0`（旧模式）时当硬帽用 |

`edgeK = 0` → 完全退回旧行为（硬帽 + 回漂），所以默认模式不受影响。

**调参**：`?tune=stage` → 面板顶部下拉选 S0 / S1 / S2S3 → 拖滑条（下一帧生效）→
[预览这一段] 直接用这一段的视角手感试（只改表现层，不动剧情/电量/闸门）→
[复制 JSON] 把 `look: {...}` 贴回 `story-data.js`。
S2S3 是同一组参数，面板会把 S2 的值自动同步到 S3。
实测渐近线（160 px/次连续推）：S0 停在 ≈17°、S1 ≈48°、S2 直到硬边界附近。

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
