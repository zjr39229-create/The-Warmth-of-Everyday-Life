# 第二幕 · 第三批交互 接口/状态机草图（只做设计，不实现）

> 前置：B 的 `Interactables`（`window.__interact`）与 C 的独立时间线已落地。
> 第三批全部沿用同一契约：`register({id, points, anchor, angle, label, enabled, onActivate})`；
> 白 1px outline 由场景后处理统一画；光标/字幕由外壳；**不做硬 gate**（互不锁死，
> 优先级靠光球先吸充电宝来表达）。新增事件都用 `window` CustomEvent，外壳同源监听。

## 0. 总览与建议排期

| # | 交互 | 权重 | 资产 | 依赖 | 状态机 |
|---|---|---|---|---|---|
| 1 | **相机页转场** | **最高（第二幕出口）** | k100 已有；屏幕 UI 建议外壳 2D | C 完成 + 外壳 UI | `ready → pick → camera → shutter → white → exit` |
| 2 | 抽纸 | 中 | 程序化占位（盒+纸巾） | 无 | `idle → pull → out` |
| 3 | 料碟/加小料 | 中 | 程序化占位（小碟+酱） | 面条材质接口 | `idle → serve → done` |
| 4 | 移动凳子 | 中低 | 需圆塑料凳模型（Astra/占位圆柱） | 无 | `idle → move → placed` |
| 5 | 点 NPC 看对话 | 低（等 NPC 资产） | CC0 人物（未到） | 角色资产 + 字幕 | `idle → talk → back` |

建议顺序：**相机页（先打通出口）→ 抽纸/料碟（占位便宜）→ 凳子 → NPC（等资产）**。

## 1. 相机页转场（第二幕出口）

**触发**：C 充好电（`phone.enabled=true`）+ 玩家看手机 → `E 拿 起 手 机`。
**流程**：
1. `picking`（~0.8s）：手机从桌面抬到相机前（位置/朝向 lerp，屏幕先保持暗）；
2. `camera`：屏幕亮 → 相机取景页（2D 覆盖层，外壳画：取景框/快门/提示，宋体）；
3. `shutter`：点击/E → 白闪（0.2s）+ 快门音；
4. `white`：画面推到白（复用 A3 的 ending 白场），**出口交给外壳/第三幕**。

**接口**：
- 场景侧：`interact id='phone'` 的 `onActivate` → `window` 事件 `act2-phone-pickup`（现在已有占位）；
- 外壳：监听 pickup → 淡出场景提示、画相机 UI；用户按快门 → `postMessage({type:'orb'}|'act2-shutter')` 给场景；
- 场景：收到 shutter → 播白闪 → 事件 `act2-camera-exit`（`detail:{at:'camera'}`）；外壳收到后做跨幕转场（黑/白→第三幕），不要等场景自己切幕；
- 相机页里的"相册/翻页"等 UI 全部由外壳 2D 做，场景只负责 3D 手机与白闪——避免点云里写字。

**风险**：director 是单序列，白闪/取景相机必须走独立 timeline（同 C 的做法）；手机抬高时 `uOrigin/uBasis` 与 outline mask 同帧更新；外壳 UI 与场景白闪的时序要有一次握手（pickup ack / shutter ack）。

## 2. 抽纸

- 资产：程序化占位（纸盒 90×90×60 mm + 3 张抽纸薄片）；真模到位后换 bin。
- 交互：id `tissue`，label `E　　抽 纸`；activate → 一张纸从盒口抽出（0.6s，纸片 lerp + 轻微摆动），可重复 3 次；
- 状态机：`idle → pulling(0.6s) → out(0.4s) → idle`（剩余张数减一，用完禁用）；
- 事件：`act2-tissue`（`detail:{left}`），音效交给音频层；无世界亮度变化。

## 3. 料碟 / 加小料

- 资产：程序化占位（小碟 80 mm + 酱料色块）；真模后替换。
- 交互：id `saucer`，label `E　　加 小 料`；activate → 碟子移到碗边（0.8s）→ 触发面条颜色/配料变化（面条已有四态，可复用 `noodles.setState` 或加"加料"第五态）；
- 状态机：`idle → serve(0.8s) → done`（一次性，disable 后 quote 提示改文案）；
- 事件：`act2-seasoning`（`detail:{kind}`）；需要面条模块暴露一个"加料"接口（现只有 setState）。

## 4. 移动凳子

- 资产：圆塑料凳（高/矮两种），没有真模先用圆柱占位；id `stool`。
- 交互：重点不是点击而是"移动"——建议 v1 用 **点击切换两个预设位置**（桌边/桌下），带 0.9s 缓动；v2 再考虑对准后拖拽（mouse drag 会与视角锁定冲突，需外壳配合）；
- 状态机：`idle → moving(0.9s) → placed → idle`；可反复；
- 注意：凳子点云较大，移动改 `uOrigin`；outline mask 共享 uniform，同帧同步。

## 5. 点 NPC 看对话

- 资产：CC0 人物（未到），先占位（简化点云人形 + 名字牌由外壳 2D 画）；
- 交互：id `npc_<i>`，label `E　　搭 话`；activate → 相机轻推近 NPC（0.7s）+ 锁定玩家输入，字幕由外壳宋体逐行显示，E/点击推进，结束回位；
- 状态机：`idle → approach(0.7s) → talk(line n) → back(0.6s) → idle`；对话数据放 `data/npc_dialogue.json`；
- 事件：`act2-npc-talk`（`detail:{id, lines, line}`）→ 外壳字幕层；外壳回 `act2-npc-next` 推进；
- 风险：相机推近与 director 冲突 → 独立 timeline（同 C）；对话期间禁用其它 interact 的 focus。

## 通用约定（三批共用）

- **id 冻结**：`bowl/steam/powerbank/phone` 不变；新增 `tissue/saucer/stool/npc_*`；
- 每个交互一个**独立状态机文件**（`scene/<name>.js`），main 只接线，不扩 director；
- 所有移动只改 `uOrigin`（本地坐标道具）并在 `stage.frame` 前更新；
- 字幕/光标/相机页 UI 归外壳，场景只做 3D + 事件；
- 不做硬 gate：交互彼此并行，优先级由光球引导与场景构图表达。
