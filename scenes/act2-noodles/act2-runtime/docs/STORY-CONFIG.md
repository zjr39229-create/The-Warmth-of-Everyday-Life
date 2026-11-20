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
| 调"越界有多沉" | `states[].look.{aUp,aDown,aYaw}`（陡）+ `{wSens,dSmooth}`（作用在谁身上） |
| 让某一段的左右能转更远 | `states[].look.comfortYawDeg`（半宽；360 = 不限） |
| 改暗角脉冲 | `states[0].vig.pulse.{amp,periodSec,shape}` |
| 改蒸汽三档 | `steam.steps[]` / `steam.afterLastBite` |
| 改亮/暖的斜率 | `battery.map.anchors[1].at`（见 §3） |

### 2.1 视角限制：软边界 + 越界阻尼（2026-11-20 第二版）

**导演口径：没有硬边界。** 一堵墙卡住视野是不能接受的，所以上一版的
`pitchMinDeg` / `pitchMaxDeg` / `overshootDeg` / `yawRangeDeg` 四个"硬夹"字段
**已经全部删除**；代码里也不再有任何"到点就不动"的分支。

现在三轴（上 / 下 / 左右）共用一套模型，公式在 `src/scene/look-edge.js`（纯函数、有单测）：

```
t       = e^(−a × 越界度数)          越界 = 现在角度 − 软边界（°），< 0 时视为 0
灵敏度  = 基准灵敏度 × (1 − wSens · (1 − t))
惯性    = 平滑时间常数 + dSmooth · (1 − t)     （加在快档混音之后，见下方约定 3）
回漂    = 目标角每帧朝软边界滑回 r × 越界量     （r = 0 表示不回拽）
```

每个状态的 `look` 字段：

| 字段 | 含义 | 单位 |
|---|---|---|
| `comfortDeg` / `comfortDownDeg` | 抬头 / 低头**软边界**（阻力起点，不是极限） | ° |
| `comfortYawDeg` | 左右**软边界**的半宽，围绕"进入第二幕时的朝向"对称；`360` = 不设窗口 | ° |
| `aUp` / `aDown` / `aYaw` | `e^(−a·x)` 里的 **a**，分轴 | 1/° |
| `wSens` | 指数作用在"灵敏度"上的权重，1 = 增量整体衰减 | 0..1 |
| `dSmooth` | 指数作用在"平滑时间常数"上的增量 | s |
| `sensScale` / `smoothTime` | 该状态的基准灵敏度倍率 / 基准时间常数 | × / s |

全局（`CONFIG.look`，不随状态变，面板"回漂/封顶"组）：

| 字段 | 含义 | 默认 |
|---|---|---|
| `pitchReturn` | 抬头回漂速率（第一幕逻辑） | 1.0 /s |
| `edgeReturnDown` / `edgeReturnYaw` | 低头 / 左右回漂速率 | 0（不回拽） |
| `edgeSmoothCap` | 平滑时间常数上限（超过 ≈0.4 s 主观上像掉帧） | 0.35 s |
| `edgeStSlew` | 惯性变化限速，防方向反转时"顿一下" | 2.0 s/s |
| `edgeBarrierStartDeg` / `edgeGuardDeg` | ±90° 数学兜底的起点 / 渐近上限 | 80° / 89.5° |

**±90° 那件事**：`fwd` 与 `UP` 平行会让 `right = cross(fwd, UP)` 退化成零向量、
整个投影 NaN，所以必须挡在 90° 之前。挡的方式是**渐近位置映射**
（`barrierAdvance`：把越过 80° 的裸角度映射成 `80 + L(1−e^(−E/L))`），
不是夹：位置永不等于 89.5°，往回走是原速，正常交互根本碰不到。
只有脚本给定的角度（`bearingTo` 正上方会返回恰好 ±90°）会撞到 `_guardPitch` 的数值兜底。

三条不可动摇的约定（改代码时别破坏，测试会拦）：

1. **只夹目标、永不夹输出。** 夹输出（`view.yaw = base ± range`）会留下
   "反向拖半个屏幕画面才动"的橡皮筋死区 —— 第一版 yaw 就是这么坏掉的（S0 实测 397 px）。
2. **阻尼只作用在"往外推"的方向。** 往回拉永远全速，否则叫卡死不叫阻尼。
3. **惯性增量必须加在快档混音之后。** 加在前面会被 `smoothTimeFast` 抹掉，
   恰好在"最需要阻力"的快速外推时失效。

**调参**：`?tune=stage` → 面板顶部下拉选 S0 / S1 / S2S3 → 拖滑条（下一帧生效）→
[预览这一段] 直接用这一段的视角手感试（只改表现层，不动剧情/电量/闸门）→
[三轴 a 同步] 一次改三个 a → [复制 JSON] 把 `look: {...}` 贴回 `story-data.js`。
S2S3 是同一组参数，面板会把 S2 的值自动同步到 S3。
面板顶部有每帧实时读数（三轴的越界量 / a / t / 实际灵敏度 / 实际惯性）——
"阻尼到底作用在谁身上"看那里。

实测（每帧 160 px 连推 2 s，然后松手 2 s）：

| 段 | 软边界 | 推 2 s 停在哪 | 松手 2 s 回到 |
|---|---:|---:|---:|
| S0 抬头 | 4° | 17.0° | 6.2°（回漂在拽） |
| S0 左右 | ±30° | 49.4° | 50.1°（`edgeReturnYaw=0`，不回拽） |
| S1 抬头 | 26° | 48.1° | 29.4° |
| S1 左右 | ±80° | 113.5° | 114.3° |
| S2 抬头 | 40° | 69.9° | 44.3° |
| S2 左右 | 不限 | 不限 | 不限 |

反推 1 px：画面**下一帧**就动（旧实现要还清 397 px）。同样 10 px 输入，
往回走的角度是往外走的 **276 倍**（往外被衰减、往回全速）。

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
