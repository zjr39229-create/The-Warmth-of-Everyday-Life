# 怎么改第二幕（只改 JSON，不改代码）

> 2026-11-16 · 对应 `props.schemaVersion = 2`
> 原则：**数据驱动 > 代码分支**。如果你发现某件事必须改 `.js` 才能做，那是缺失的能力，补接口而不是补 `if`。

---

## 1. 加 / 移动一样东西 → `props.json`

```json
{
  "id": "npc_stand_02",
  "space": "local",              // local = 用 at + yaw 变换；world = bin 已是世界坐标
  "at": [4.5, 0.463, 5.5],       // 局部原点（脚底中心）的世界坐标
  "yaw": 160.0,                  // 绕 UP 的朝向角（度）
  "dotPx": 9,                    // 点径上限（像素）
  "role": "npc",                 // 运行时渲染分类
  "lintRole": "npc_street",      // 可选：烘焙/lint 阈值（不写则退回 role）
  "darken": 0.82,                // 可选：点云整体压暗
  "bin": "./data/npc/npc_stand_02.bin"
}
```

- **换资产**：只改 `bin`（或 `clips` 里的 `bins`），位置不动。
- **多帧动画**：用 `clips`（见下节）。
- **调试隐藏**：`?hide=npc_boss,npc_walk_01`（记在 `layout.hidden`，不会被剧情通道重新点亮）。

---

## 2. 多段动画 / 单次动作 → `props.json` 的 `clips`

```json
"clips": {
  "cook":    { "bins": ["…f00.bin", "…"], "frameSec": 0.125, "loop": true },
  "look_up": { "bins": ["…lu00.bin", "…"], "frameSec": 0.125, "loop": false, "onEnd": "cook" }
}
```

| 字段 | 含义 |
|---|---|
| `frameSec` | 每帧停留秒数；24 帧 × 0.125 = 3 s 循环 |
| `loop` | `false` 时播到末帧停住，并 `emit('clip:end', {id, clip})` |
| `onEnd` | 可选；播完后自动切到这个 clip（如 `look_up` → `cook`）。切换有 0.12 s 交叉 |
| `fadeSec` | 预留（>0 目前只警告，按硬切处理） |

**触发一次动作**（不碰 `main.js`）：

```js
layout.playClip('npc_boss', 'look_up', { restart: true });
```

**监听播完**：

```js
on('clip:end', ({ id, clip }) => { /* … */ });
```

调试：`?clip=npc_boss:look_up` 播一次；`?clipFast=1` 压帧间隔（headless 截图用）。

> 旧写法 `"bins": [...] + "frameSec": 0.25` 仍然有效，等价于 `clips.default`，不用迁移。

---

## 3. 台词 → `data/npc_dialogue.json`

三种写法都认，**加 NPC 台词不用改代码**：

```json
{
  "npc_stand_01": "老板，再来瓶冰的？",

  "npc_walk_01": ["今晚热得很嘛。", "走，去前头看看。"],

  "npc_boss": {
    "lines": ["来咯——", "慢慢吃，不着急。"],
    "gapMs": 2600,
    "angle": 12,
    "anchorDy": 1.25,
    "once": false
  }
}
```

| 字段 | 默认 | 含义 |
|---|---|---|
| `lines` | — | 多行会按 `gapMs` 逐条出，不叠在一起 |
| `gapMs` | 0 | 0 = 一次全出；2600 ≈ 每行停留 3.2 s 的节奏 |
| `angle` | 12 | 视线的聚焦夹角阈值（度） |
| `anchorDy` | 1.25 | 台词锚点在脚底之上多少米（沿 UP） |
| `once` | false | 只触发一次 |

> 注册逻辑只认 `id` 以 `npc_` 开头的物件与数据形状；**删除某个 NPC 的台词条目 = 他不说话**。
> `props.json` 里没有的 NPC，台词条目不生效（不报错）。

---

## 4. 阶段流转 → `src/core/config.js` 的 `CONFIG.story`

```js
story: {
  initial: 'eat',
  transitions: [
    { from: 'eat', on: 'eat:free', when: 'all-bites', to: 'steam' },
    { from: '*',   on: 'ending:begin',                 to: 'ending' },
  ],
},
```

- `from: '*'` = 任意阶段。
- `when: 'all-bites'` = `state.bites >= CONFIG.eat.bites`；不写 = 无条件。
- 阶段变化会发 `phase:enter`（总线）与 `act2-phase`（浏览器事件）。
- 调试：`?phaseLog=1` 打印每次转移。

> 加新阶段：往数组里加一条 + 在 `main.js` 的 `advancePhase` 里加一个 `when` 分支（这是唯一的代码位置）。

---

## 5. 时间轴 / 结尾步骤 → `src/core/config.js`

`CONFIG.ending.steps` 是数据，`director` 支持这些 `type`：

| type | 参数 | 作用 |
|---|---|---|
| `parallel` | `steps[]` | 并行跑子步骤 |
| `dolly` | `at, dur, dist, dy` | 沿视线推到 `refs[at]` 前方 dist 米 |
| `aim` | `at, dur` | 只转视线 |
| `ramp` | `channel, to, dur` | 插值任意通道（`steam` / `lean` / `fog` …） |
| `wash` | `color, dur` | 全屏色块 |
| `emit` | `name` | 发总线事件 |
| `wait` | `dur` | 空等 |

加新类型：`director.register('名字', (p, ctx, step) => …)`，**不用改 `director.js`**。

---

## 6. 画面参数（后期）→ URL 或 `post.configure`

| 参数 | 默认 | 说明 |
|---|---|---|
| `?dither=0` | 1 | 暗部抖动；关掉回到原观感 |
| `?fiber=0.5` | 0 | 纸纤维 |
| `?warmShift=0.5` | 0 | 暗部暖色抬升 |
| `?curve=0.25` | 0.45 | 胶片 S 曲线 |
| `?bloomStrength=0.4` | 0.25 | bloom |
| `?post=0` | — | 严格直出（无后期） |

改默认值：`src/gfx/post.js` 的 `PostFX` 构造函数 `params`。

---

## 7. 加一个 NPC（程序化角色 / rig）

> 2026-11-17 起，NPC 不再用「烘 N 帧 → 运行时切帧」，而是**一份静态点云 + 骨架 + 运行时动作**。
> 帧烘入口 `bake_npc.py` 对 props 里带 `rig` 的实例会**自动 SKIP**（见 `tools/bake_npc.py` 的 main）。

1. 把 GLB 放进 `scenes/act2-noodles/act2-assets/m1_npc_vehicle/npc/<variant>/`
2. **先在 `props.json` 加一条**（`bake_rig.py --id` 要读它的 `at/yaw`）：

```json
{
  "id": "npc_stand_02",
  "space": "local",
  "at": [4.5, 0.463, 5.5],
  "yaw": 160.0,
  "dotPx": 9,
  "role": "npc",
  "rig": "./data/rig/npc_stand_02.rig.json",
  "bin": "./data/rig/npc_stand_02.bin",
  "skin": "./data/rig/npc_stand_02.skin.bin",
  "motion": { "name": "walk", "params": { "stride": 0.62, "speed": 0.62 } }
}
```

3. 烘三件：

```powershell
python tools/bake_rig.py --id npc_stand_02 `
  --glb ../act2-assets/m1_npc_vehicle/npc/human_vest_v001/human_vest_v001.glb `
  --out data/rig/npc_stand_02.bin `
  --skin-out data/rig/npc_stand_02.skin.bin `
  --rig-out data/rig/npc_stand_02.rig.json
```

4. 调参：`?rig=debug` 打开调参台（滑条实时改 motion.params，复制 JSON 贴回 `props.json`）

### 现有 motion

| name | 适用 | 关键参数 |
|---|---|---|
| `walk` | 街上走（要 `path`） | `stride/speed/duty/stepH/pocket` |
| `sit` | 坐凳子（`variant: phone \| eat`） | `seatH/hipBack/handFwd/handUp` |
| `stir` | 老板搅锅 + 抬头 | `radius/hz/handRise/tipR/lookUpEvery` |

> **不要**手改 `data/rig/*.bin`。三件必须由 `bake_rig.py` 一起产出，否则关节索引/权重对不上。
> 旧帧动画（`clips` + `bake_npc.py`）仍然有效，但现在没有 NPC 用它；若将来给非 NPC 做多帧特效再回来。

### 改完资产记得动 `assetVersion`

`props.json` 顶层的 `assetVersion` 是缓存的总开关：

```json
"schemaVersion": 2,
"assetVersion": "2026-11-17a",
```

运行时用「`props.json` 的内容哈希 + `assetVersion`」当缓存版本（见 `src/core/assetcache.js`）。
**只重烘同名 bin（内容变了、路径没变）时必须手动改这个字段**，否则浏览器会继续用旧缓存。
加物件 / 改 `bin` 路径不用管——哈希自己会变。

---

## 9. 加载与缓存（不用改，但要知道）

首屏是 113 个 bin / 约 40 MB。相关代码都在 `src/core/assetcache.js`：

| 行为 | 默认 | 开关 |
|---|---|---|
| 并发取 bin | 6 路 | `?par=N`（`?par=1` = 退回串行） |
| 本地缓存（Cache API） | 开 | `?nocache=1` 关掉 |
| 同一 bin 被多件共用（如 `S02.bin`） | 只下一次 | — |

- 缓存键是 `__act2cache/<版本>/<url>`，**不依赖服务器发不发 `Cache-Control`**，所以换托管也不用改。
- 浏览器不支持 Cache API（例如用 `http://192.168.x.x` 打开，非安全上下文）会自动降级成普通 `fetch`，行为与改前一致。
- 验收：控制台看 `[load] … 缓存命中 N / 下载 M（X MB）`，或读 `window.__act2Cache`。
  第二次进入应该是「命中 129 / 下载 0（0.0 MB）」。
- 缓存内容损坏 / 想整盘清掉：控制台执行 `await caches.delete('act2-assets')` 再刷新。

---

## 8. 三条硬规矩

1. **不要按 id/名字写分支**。`if (id === 'npc_boss')` 这类代码一旦出现，就说明该能力没做成数据。
2. **新字段必须有默认值**。旧 JSON 不写新字段也要能跑（先加，不删）。
3. **每个视觉改动带 URL 开关**，A/B 出图能一键关掉。
