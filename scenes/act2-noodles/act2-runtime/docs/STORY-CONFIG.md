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
| 调"越界有多沉" | `states[].look.pullUpRate`（整体多重）+ `.pullUpK`（快甩顶多远） |
| 让某一段的左右能转更远 | `states[].look.softYawDeg`（半宽；360 = 不限） |
| 改暗角脉冲 | `states[0].vig.pulse.{amp,periodSec,shape}` |
| 改蒸汽三档 | `steam.steps[]` / `steam.afterLastBite` |
| 改亮/暖的斜率 | `battery.map.anchors[1].at`（见 §3） |

### 2.1 视角限制：软边界 + 回拽力（2026-11-20 第三版 "V3"）

**导演口径：没有硬边界，而且"操作感必须 1:1"。** 前两版都被否掉了：
第一版是硬夹（撞墙），第二版是指数衰减**输入**（推 100 px 画面只走 0.4 px，
体感是"鼠标坏了"，本质还是墙）。第三版换掉机制：

```
输入：target 永远 1:1 —— 1 px 就是 sens·1 px，与越界无关
回拽：越过软边界后，目标角每秒被拽回  r0·(e^(k·(e − rest)) − 1)  度
           e     = 越界度数（超过软边界多少）
           r0    = 回拽强度（度/秒）：小小越界时拽多快
           k     = 陡度（1/°）：越往上拽得越狠 —— 这就是"防快甩"
           rest  = 停靠余量（度）：拽到软边界外侧这么多度就停，不再往里拽
平衡点：推得动 vs 拽得回 →  e* = rest + ln(1 + ω/r0) / k       ω = 手的输入速度
唯一硬夹：±89.5°（fwd 与 UP 平行 → 投影 NaN 的数学兜底，只夹目标）
```

公式与积分器在 `src/scene/look-limit.js`（纯函数、有单测）。**积分必须用解析解**
（`relaxAxis`）：这只力是指数的，越界 20° 时已达 10000°/s，60 fps 整帧欧拉积分
会退化成"粘在边界上推不动"或"每帧 20° 锯齿"——两种都实测到过。

每个状态的 `look` 字段：

| 字段 | 含义 | 单位 |
|---|---|---|
| `softUpDeg` / `softDownDeg` | 抬头 / 低头**软边界**（阻力起点，不是极限） | ° |
| `softYawDeg` | 左右**软边界**的半宽，围绕"进入第二幕时的朝向"对称；`360` = 不设窗口 | ° |
| `pullUpRate` / `pullUpK` | 抬头回拽强度 `r0` / 陡度 `k` | °/s / 1/° |
| `pullDownRate` / `pullDownK` | 低头同上（默认 0 = 低头不设阻力，碗在 −48°） | °/s / 1/° |
| `pullYawRate` / `pullYawK` | 左右同上（窗口 360 时无意义，设 0） | °/s / 1/° |
| `pullRestDeg` | 停靠余量：拽到软边界外多少度就停 | ° |
| `sensScale` / `smoothTime` | 基准灵敏度倍率 / 基准时间常数（**不随越界变化**） | × / s |

全局（`CONFIG.look`，不随状态变）：

| 字段 | 含义 | 默认 |
|---|---|---|
| `pitchComfort` / `pitchDownComfort` | 默认模式的软边界 | 40° / −60° |
| `pullRestDeg` | 默认模式的停靠余量 | 0.5° |
| `pitchGuardDeg` | ±90° 数学安全线（唯一硬夹） | 89.5° |
| `smoothTimeFast` / `fastSpeed` / `fastRange` | 快档平滑（手一快就切短时间常数） | 0.09 s / 800°/s / 15° |
| `maxStep` | dt 上限 | 0.05 s |

**默认模式（非情节层）**：所有 `pull*` 都是 0 → 只有 ±89.5° 的数学夹，
和第一幕最终做法一致（第一幕也是"角度 1:1 + 硬夹在 ±89°，重量来自相机臂"）。

三条不可动摇的约定（改代码时别破坏，测试会拦）：

1. **`look()` 里不许出现与越界有关的系数。** 1:1 是这套模型的全部立身之本；
   一旦乘上衰减，就退回第二版那个"看不见的墙"。
2. **力和输入必须放进同一个解析解。** "先加输入再减力"在 60 fps 下必然出锯齿或粘边。
3. **硬夹只夹目标、永不夹输出。** 夹输出（`view.yaw = base ± range`）会留下
   "反向拖半屏画面才动"的橡皮筋死区 —— 第一版 yaw 就是这么坏掉的（实测 397 px）。

**调参**：`?tune=stage` → 顶部下拉选 S0 / S1 / S2S3 → 拖滑条（下一帧生效）→
[预览这一段] 只切表现层（不动剧情/电量/闸门）→ [抬头 → 左右 同步] 一次改两个轴 →
[复制 JSON] 把 `look: {...}` 贴回 `story-data.js`。S2S3 同一组参数，自动同步。
面板顶部每帧给出**"推得住"读数**：慢推 120°/s 与快甩 1500°/s 分别会停在哪
（已经换算成绝对角度）——想压小就加 `k`，想让整体更沉就加 `r0`。

实测（S0 抬头，软边界 4°，`r0 3.5 / k 0.40`，停靠余量 1°）：

| 手的输入速度 | 停在哪 | 逐帧抖动 |
|---:|---:|---:|
| 120°/s（慢慢看） | **13.9°** | 0.000° |
| 600°/s | 17.9° | 0.000° |
| 1500°/s（用力甩） | **20.2°** | 0.000° |

松手后从 20.2° 回到 5.0°（= 软边界 4° + 停靠余量 1°）：0.1 s → 17.1°、
0.5 s → 8.0°、2 s → 5.2°（先快后慢的弹性，不是匀速滑）。
同样 10 px 输入，在软边界内和边界外给出的角度**完全一致**（0.51566°）。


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
