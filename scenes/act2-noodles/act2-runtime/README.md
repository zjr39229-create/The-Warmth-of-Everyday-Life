# 第二幕运行时 · 人间烟火

> **新人先读 [`../第二幕交接.md`](../第二幕交接.md)** —— 全局地图、进度、待办、踩坑清单都在那儿。
> 本文件是**按时间追加的工程日志**（2000+ 行），适合查"某个东西为什么是现在这样"，不适合当入门。

点云互动场景第二幕：小吃街夜摊。玩家坐在座位上、不移动，只能转头；
插充电宝"回心力"，吃三碗面（每口推进一态、世界亮一点），聆听摊上的人，把电量攒到 60%；
到 60% 解锁【拿起手机】→ 相机页取景 → 快门 → 泛白 → 白场，把照片交给第三幕。

> **入口（2026-11-21 起）**：不带参数 = 正片（情节层默认开）；`?tune=nointeraction` = 旧版第二幕（吃三口 + 凝视）。
>
> **时长与电量盘子（2026-11-22 导演重排，目标 1:30）**：充电 3 s 1% · 三口闸门 = 电量 1% / 10% / 40%
> · 每口 +5% · 加料 2×0.5% · 抽纸 5×0.2% · 聆听每段 3%（5 段 15%）· 解锁只看电量 60%。
> 数值只在 `src/core/story-data.js` 一处，说明在 `docs/STORY-CONFIG.md` §3 / §5，
> 分段账在 [`../第二幕交接.md`](../第二幕交接.md) §10。

## 启动

```bat
:: 仓库根目录
启动第二幕.bat
```

等价于：

```bash
# 仓库根目录；dev_serve.py 一律发 Cache-Control: no-store，改完刷新就是新版
python tools/dev_serve.py --port 8137 --bind 127.0.0.1
# 浏览器打开 http://127.0.0.1:8137/scenes/act2-noodles/act2-runtime/
```

首屏要拉 34 个 bin / 约 33.7 MB 点云（Cache API 命中后二次进入明显更快），首次 3–6 秒。

## 操作

| 操作 | 效果 |
|---|---|
| 点击画面 | 锁定鼠标（`ESC` 退出） |
| 移动鼠标 | 转头，准星固定在正中 |
| 对准面碗 + 鼠标左键 | 吃一口，共三口（**没有 E 键**，交互一律左键） |
| 电量到 60% 后对准手机 + 左键 | 拿起手机 → 相机页 → 快门 → 泛白 → 白场（旧版这里是对准灶口【凝视】） |

指针锁定被浏览器拒绝时，退回「按住左键拖动」也能转视角。

## URL 调试参数

| 参数 | 作用 |
|---|---|
| （不带参数） | 情节层开（正片默认） |
| `?tune=nointeraction` | 情节层关 = 旧版第二幕 |
| `?tune=interaction` / `?tune=stage` | 情节层开（stage 还挂分阶段视角台） |
| `?listen=0` | 关掉【聆 听】（只影响**没有情节层**的模式；正片的聆听是剧情的一部分，不受它管） |
| `?listen=always` | 正片里也放开聆听的叙事闸门（不用先充电/吃面就能听，其余照旧；调试用） |
| `?demo=1` | 旧版冒烟：自动跑完三口 + 凝视 + 结尾 |
| `?state=0..3` | 直接锁定面条某一态 |
| `?tour=1` | 每 1.6 s 轮播四态 |
| `?pitch=-48&yaw=50.6` | 固定机位出图 |
| `?lean=0..1` | 锁定弯腰姿态（1 = 吃面 P3） |
| `?fovLag=N` | 吃面时 FOV 比身体慢半拍的时间常数（默认 0.22 s；**0 = 和身体同步**，A/B 用） |
| `?pin=0..1` | 临时钉住"焦点钉死"权重（配合 `?story=0`：正片里 STORY 每帧会把它写回状态值；S1 = 1） |
| `?steam=0..1` | 蒸汽强度强制值（回归脚本的 A3 单帧用 `?steam=1`） |
| `?steamDepth=0` | 诊断：关掉蒸汽的软粒子遮挡/in-scatter |
| `?steamFlip=1` | 诊断：翻转蒸汽的深度采样方向 |
| `?steamDebug=1` | 诊断：把蒸汽的遮挡率直接输出成灰图 |
| `?gaze=1` | 跳过三口，直接跑结尾 |
| `?gazeEnd=1` | 定格在推镜终点（单帧看落点） |
| `?speed=N` | 时间缩放 |
| `?sens=N` | 鼠标灵敏度（弧度/像素） |
| `?dot=N` `?size=N` | 强制所有物件点径上限 / 全局点径倍率。⚠ 2026-11-22 起 `?size=` 已被 `LOOK.particles` **每帧覆盖**（`stage.js` 每帧按角色写 `uSizeMul`），实际上不再生效；点径请用 `?dot=`（走 `userData.dotPx`）或新的 `?sizeScene/?sizeProp/?sizeNpc` |
| `?mute=1` | 关音频 |
| `?bedFx=0` | 背景音旁路"闷 / 噪点 / 抖动"质感链（听原声，A/B 用） |
| `?bedXfade=0` | 背景音循环接缝不做交叉淡化（整段硬循环，A/B 用） |
| `?post=0` | 关后期与 bloom，严格直出（A/B 对比用） |
| `?bloom=0` | 走离屏合成但不加 bloom |
| `?bloomStrength=N` | bloom 强度。**正片默认 0.30**（`main.js` 构造/configure 时传入：`bloomOff ? 0 : 0.30`）。`gfx/post.js` 的 `params.strength = 0.25` 只是构造默认值，正片里每帧都被 main 的值覆盖 —— 查"默认多少"请看 main，不要看 post.js 那个数。0.15 克制 / 0.30 正片 / 0.40 偏强 |
| `?bloomThr / ?bloomKnee / ?bloomRadius / ?bloomWide` | bloom 细节：亮部阈值 0.88 / 膝宽 0.16 / 模糊半径 1.2 / 宽晕权重 0.25 |
| `?freeze=1` | 冻结时间（drift/呼吸不动），保证同机位对比图逐像素可比 |
| `?hud=1` | **显示**左上 HUD（fps / 电量 / 状态 / Bloom / 曲线 / 点数）。2026-11-22 起**默认隐藏**（正式演出不挂 debug 读数）；`?hud=0` 仍兼容（本来就是隐藏，老出图脚本不用改）。外壳运行时还会额外注入 `#hud{display:none!important}`（`shell/shell.js`），两条路都藏 |
| `?world=mid\|p99\|open\|old` | 亮度档：open = 默认（曝光 1.05）；mid/p99 = 降曝光档；old = 改前暗世界（只给 A/B） |
| `?curve=0..1` | 胶片 S 曲线强度：0 关 / 0.25 弱 / **0.30 正片默认** / 0.65 强（只压暗中间调与暗部）。默认值在 `gfx/post.js` 的 `params.curve = 0.30`；⚠ 同一文件里 `uCurve` uniform 的初值写的是 0.45，那是**每帧被 `configure()` 覆盖掉的死值**，别拿它当默认（历史：0.45 → 0.18 → 0.30） |
| `?rolloff=0` `?rolloffKnee=0.9` | 关高光柔滚降 / 调滚降膝点（>1.0 不再硬切白） |
| `?table=old` | 回退到上一版手搓绿桌 `T01_table_lit.bin`（同几何同点位，只差反照率）。**默认是扫描绿桌**（2026-11-19 起） |
| `?table=green` | 同 `?table=old` 的旧别名（保留兼容） |
| `?table=flat` | 白桌·无纹理版 `T01_table_lit_white_flat.bin`：桌面纹理 A/B 的 before |
| `?table=scan` | 默认值的显式写法（以前必须敲它才看得到扫描桌，现在等价于不写） |
| `?outline=0` | B 对照：关掉可交互物的白 1px outline（同机位 A/B） |
| `?highlight=<id>` | B 调试：强制点亮某个可交互物（`bowl` / `steam`），模拟光球吸附 |
| `?prompt=0` | 外壳接管字幕层时关掉第二幕本地提示文案（宋体兜底） |
| `?steamIntensity=N` | 蒸汽浓度倍率，默认 1.0；1.4 = +40% 对比版（不设默认） |
| `?chargeSec=N` | C：充满所需真实秒数（默认 120 = 2 分钟；0 = 接上后立即到点） |
| `?chargeAuto=1` | C 调试/出图：boot 后自动开始充电（不用点） |
| `?camera=1` | 第三批调试：直接进入相机取景页（跳过 C） |
| `?cameraShot=1` | 第三批调试：进相机 1.6s 后自动按快门 |
| `?tune=pink` / `?tune=place` | **任意静物摆位台**：下拉选中哪件就调哪件（u/v 沿桌面两轴 + **高度 z** + 绝对朝向），[复制 JSON] 里的 `at` 直接贴回 `props.json` |
| **W/A/S/D + Q/E**（在 `?tune=place` / `?tune=npcplace` 里） | **观察镜头**：W/S 前后、A/D 左右（都跟着**当前视角**，转身就是新方向）、Q/E 升降、Shift 加速（×3）、**R 归零**。只挪「看」的位置 —— 写的是 `config.js` 里的 `OBS_SHIFT`，**不在任何 schema 路径上**，所以 [复制 JSON] 里没有它、`CONFIG.eyeShift` 那三个数也一点不动（用户原话：只服务于观察 NPC 和静物，不服务于导出那套）。上限：水平 12 m、上下 +6 / −1.4 m |
| `?tune=child` | 幼童调参台（朝向 / 坐姿 / 手 / 光影对比 / 影子倍率），**自动带上动作状态标识** |
| `?tune=npcplace`（别名 `?tune=auntie`） | **蒙皮 NPC 的摆位台**：下拉选任一具 → u/v + 绝对朝向，实时可见；下半部分“动作”那一组按**选中那具正在跑的动作**渲染（阿姨 = 擦柜台/发呆/看客人，卫衣 = 插兜/掏手机），加新动作只要在 `dev/motion-tune.js` 登记一段。选中谁记得住（`localStorage`），也可以用 `?npc=npc_hoodie` 直接指定；面板第一行印「当前：谁 / 哪个动作 / schema 版本」。下拉框最后一项 **「用户（镜头）」** = 调玩家自己的眼位（同样 u/v/z 三根轴，写 `CONFIG.eyeShift` 并立刻 `applyShift`），不必再开 `?tune=place`；两处都是 **±4 m / 上下 ±2 m**（2026-11-20 从 ±1.5 放宽，原来的范围挪不到街对面）。`sit` 那三具现在也有**腿**那一组（坐高 / 屁股后退 / 脚往前伸 / 双脚外张 / 膝盖外张 / 脚踝离地） |
| `?mhud=child` | 只挂「他现在在演什么」的实时标识（发呆 / 吃手指 / 四处张望），不起面板 |
| `?pick=1` | 只开准星拾取：按 P 把准星对着的场景点打出来（修场景点云用） |
| `?tune=lit` / `?tune=refl` / `?tune=dof` / `?tune=vig` / `?tune=veh` | 静物受光 / 地面湿反射 / 景深 / 暗角 / 校车起点 的调参台 |
| `?pshadow=0` / `?pshadow=2` | 关掉代理阴影（干净 A/B）/ 诊断视图（遮挡率画成品红） |
| `?veh=lit\|old` | 校车用运行时受光的孪生版 / 退回大运 |
| `?dof=0` / `?vig=0` | 关景深 / 关暗角。⚠ **正片里 `?vig=0` 无效**（情节层每帧下发 `on:true`，见下节）；`?dof=0` 有效（`CONFIG.dof.enabled=false`，情节层只决定"这一段想不想开"、不覆盖 URL 的一票否决）。干净 A/B 请用 `?tune=dof` / `?tune=vig`（情节层关）或 `?tune=nointeraction` |

> 世界亮度恒定（设计 §5.4）。**曝光保持 1.05 不动，画面"调暗"走合成阶段的胶片 S 曲线**
> （`gfx/post.js` 的 `uCurve`）：亮部（招牌/灯箱）保持原亮度，只压地面与暗部。

### 景深 / 暗角：正片里哪些 URL 参数真的有效（2026-11-22 核实）

**两条通路**：全局默认在 `src/core/config.js`（`dof` / `vig` 段）；**情节层的段表在
`src/core/story-data.js` 的 `states[].dof` / `states[].vig`（S0 / S1 / S2 / S3 各一套）**，
`StoryLayer.apply()` **每帧**把段值写回 `CONFIG.dof` / `CONFIG.vig` 再下发。
所以"URL 改 CONFIG"这件事，只要字段也在段表里，就会被每帧覆盖回去。

| 参数 | 正片（不带参数） | 原因 |
|---|---|---|
| `?dof=0` | ✅ 有效 | 关的是 `CONFIG.dof.enabled`；`on` 故意**不在** `story.js` 的 `DOF_FIELDS` 里（段表的 `on` 只表示"这一段想不想开"） |
| `?dof=2` | ✅ 有效 | 极限档只把 `rad` 传给 `PostFX`，段表不下发 `rad` |
| `?dofDbg=1` | ✅ 有效 | 段表 `setDofParams()` 不传 `dbg` |
| `?dofMode=auto\|bowl\|fixed` | ✅ 有效 | `mode` 不在 `DOF_FIELDS`（焦点策略由 `gfx/stage.js` 每帧读） |
| `?dofMax=N` | ❌ 被每帧覆盖 | 四段都写了 `maxCoc`（9 / 8 / 7 / 7） |
| `?dofSmooth=N` | ❌ 被每帧覆盖 | 四段都写了 `smooth`（0.40 / 0.26 / 0.20 / 0.20） |
| `?dofFar=N` | ❌ 被每帧覆盖 | 四段都写了 `farDist`（4.0 / 10 / 10 / 10） |
| `?dofBloom=1` | ❌ 被每帧覆盖 | 段表下发 `bloom: !!CONFIG.dof.bloom`，而 `?dofBloom` 只传给 `PostFX`、不写回 CONFIG |
| `?pin=0..1` | ❌ 被每帧覆盖 | `pin` / `pinDist` 在 `DOF_FIELDS` 里；只有 `?story=0`（情节层关）才有效 |
| `?vig=0` | ❌ 被每帧覆盖（**≠关暗角**） | `story.js` 每帧 `setVignette({ on: true, strength })`，`on:true` 直接盖掉 URL 的关 |
| `?vigStr=N` / `?vigIn=N` | ❌ 被每帧覆盖 | 强度来自段表 `strength.from/to`，`inner` 四段都写了（0.60 / 0.85 / 0.85 / 0.85） |
| `?vigOut=N` | ✅ 有效 | 段表透传 `outer: config.vig.outer` |
| `?vigDbg=1` | ✅ 有效 | 段表不传 `dbg` |
| `?vig=css` | ⚠ 会压两层 | 它只把 DOM 那层渐变打开（`#vig` 的 opacity），**shader 暗角仍由段表开着** → 两层叠加。当"旧观感基准"看可以，**别当成"关 shader 暗角"** |
| `?curve=` / `?bloomStrength=` | ✅ 有效 | 走 `post.configure()` 一次性写入，段表不碰这两个 |

**结论 / 调参口径**：

- 想现场看这些值怎么变 → `?tune=dof` / `?tune=vig`：这两个 `?tune=<子系统>` 会**把情节层关掉**
  （见 `main.js` 的 `STORY_MODE`），所以面板上每个旋钮都真生效、`pushDof()` 也不会被覆盖；
- 想在**正片**里调（要剧情在跑）→ `?tune=stage`：它编辑的是 `states[i].dof / .vig` **数据表本身**
  （S2 改动会同步到 S3），拖一下下一帧就生效，改完 [复制 JSON] 贴回 `story-data.js`；
- 只改全局底数 → 改 `config.js` 的 `dof` / `vig`，注意**段表里写了的字段**会盖住它，改之前先看
  `story-data.js` 那四段有没有同名键。

### 观感系统集中层（`core/look-tuning.js`）· 2026-11-22 新增（在飞）

把"要反复和导演对齐的观感量"收到一处：`LOOK.dof / LOOK.particles / LOOK.post` 三组默认值 +
`applyLookTuning(CONFIG, QS)` 在 boot 最前面（QS 解析后、子系统构造前）灌进 `CONFIG`。
所以下面这些参数**只改 URL 就能现场覆盖，不用改代码**；不带参数时用 `LOOK` 里的默认值。

**景深（物理光圈）**：`LOOK.dof`

| 参数 | 默认 | 作用 | 正片里有效？ |
|---|---:|---|---|
| `?physical=0/1` | 1 | `1` = 薄透镜算 CoC 上限（`c = f²/(N(s−f))` 再按传感器高换算成像素）；`0` = 只用手调 `maxCoc` | ✅（不在段表里） |
| `?fstop=N` | 1.8 | 光圈值，越小越虚 | ✅ |
| `?focal=N` | 42 | 等效焦距 mm | ✅ |
| `?sensorH=N` | 24 | 传感器高 mm（全画幅 24） | ✅ |
| `?bokeh=0/1` | 1 | `1` = 16 tap 黄金角圆盘（有 bokeh 形状）；`0` = 4 邻域软模糊（省一点、无形） | ✅ |
| `?dofMax=N` | 26 | 艺术上限（900p 归一化像素），物理 CoC 再大也被这里夹住 | ❌ 正片被段表覆盖（见上一节） |
| `?dofNearK / ?dofFarK / ?dofBase` | 0.55 / 1.8 / 0.04 | 近/远侧曲线倍率、对焦点残留虚化 | ❌ 正片被段表覆盖 |
| `?dofRad=N` | 1.0 | 半径总倍率 | ⚠ **未接线**：写进 `CONFIG.dof.rad`，但 `main.js` 给 `PostFX` 传的是 `?dof=2 ? 1.8 : 1`，没人读 `CONFIG.dof.rad` |

> 口径提醒：物理 CoC 在 f/1.8、焦点 0.62 m 下算出来约 60+ px，远大于段表的艺术上限（7–9），
> 所以**正片观感几乎不变** —— 物理光圈真起作用是在 `?tune=dof`（情节层关、没有段表夹子）或
> 用 `?fstop=4` 这类小光圈往下压的时候。想看"物理到底改了什么"，配 `?dofDbg=1` 读 CoC 图。

**粒子尺度 / 运动**：`LOOK.particles`（由 `stage.js` 每帧按角色写 uniform）

| 参数 | 默认 | 作用 |
|---|---:|---|
| `?sizeBase=N` | 1.1 | 点径全局倍率（原 `uSizeMul` 的底数） |
| `?sizeScene=N` / `?sizeProp=N` / `?sizeNpc=N` | 1.0 / 1.35 / 1.0 | 场景 / 静物 / NPC 的点径倍率（静物调大一点，读得出是什么） |
| `?dotScene=N` / `?dotProp=N` / `?dotNpc=N` | 1.0 / 1.15 / 1.0 | 逐件 `dotPx` 上限再乘的角色倍率 |
| `?sceneDrift=N` / `?propDrift=N` / `?npcDrift=N` | 1.0 / 0.55 / 0.22 | 漂移强度按角色取倍率（"所有东西都参与粒子流动"，但强度分级） |
| `?driftAmp=N` / `?driftBreath=N` / `?driftNear=N` | 0.012 / 0.006 / 0.18 | 基础幅度（米）/ 慢呼吸附加幅度 / 近景保留比例 |

**后期（完整栈）**：`LOOK.post` → `post.setExtras()`

| 参数 | 默认 | 作用 |
|---|---:|---|
| `?grain=N` | 0.030 | 胶片颗粒（0 = 关） |
| `?ca=N` | 0.16 | 径向色散（只作用在边缘） |
| `?grade=N` | 0.35 | 色彩分级总强度（0 = 退回原观感） |
| `?contrast=N` / `?sat=N` / `?temp=N` | 1.06 / 1.05 / 0.02 | 对比 / 饱和 / 色温（正 = 偏暖） |
| `?bloomStrength=N` | 0.30 | 泛光（和 `main.js` 同一路，默认已统一到 0.30） |

> 这批参数**没有**调参台（`?tune=look` 只在 `look-tuning.js` 的头注释里写过，`dev/mount-tuners.js`
> 里还没有这一块）—— 现在只能改 URL 或直接改 `LOOK` 默认值。

### 已就绪但**尚未接线**的模块（2026-11-22）

这两个文件是另一条支线先落地的模块，`main.js` **还没有 import 它们**，所以对现有行为零影响：

| 文件 | 内容 | 状态 |
|---|---|---|
| `src/scene/camera-physics.js` | 手持物理相机（竖直身体弹簧 + 两段阻尼臂 + 转身滚转 + 手持噪声，纯数学、Node 可测） | 模块就绪，未接线 |
| `src/scene/skip.js` | "跳过当前等待"注册表（五种时基各自注册 `fastForward`，带极简"点击跳过"提示） | 模块就绪，未接线 |

接线时的入口/接口写在两个文件头注释里；**别把它们的参数当成已可用的 URL 开关**。

### 正式演出（不带任何参数）屏幕上会出现什么 · debug UI 审计（2026-11-22）

结论先说：**默认是干净的**——唯一的"调试读数"HUD 已改成默认隐藏，所有调参面板都是参数门控。

| 元素 | CSS 选择器 | 默认可见？ | 出现条件 |
|---|---|---|---|
| 画布 | `#c` | ✅ | 永远（场景本体） |
| **debug HUD**（fps / 电量 / 状态 / Bloom / 曲线 / 点数） | `#hud` | ❌ **隐藏** | `?hud=1` 才 `display`（`main.js`：`QS.get('hud') !== '1'` 就藏）。外壳另注入 `#hud{display:none!important}`（`shell/shell.js`，DEV 模式除外）→ 双保险 |
| 交互提示（宋体"吃 面"等） | `#prompt` | ❌ | 聚焦到可交互物时加 `.on`（`opacity:0 → 1`）；`?prompt=0` 可由外壳接管字幕层 |
| 锁定提示（"点击画面锁定视角 · ESC 退出"） | `#lock` | ⚠ standalone 可见 | 指针未锁定时显示，锁定后 `body.locked` 隐藏；**嵌在 iframe 里时 `main.js` 直接 `display:none`**（正式演出由外壳接管光标） |
| 加载遮罩 | `#load` | ✅ 启动期，就绪后隐藏 | boot 末尾 `display:none`；**同时是就绪探针**（门禁/外壳都靠它） |
| 错误面板 | `#err` | ❌ | 只在 `error` / `unhandledrejection` 时写入文本（无背景、无边框，空的时候不可见）；**是失败探针** |
| 白场/色块 | `#wash` | ❌ | `opacity:0`，只有 director 的 `wash` 步骤会写 |
| 旧 DOM 暗角 | `#vig` | ❌ | `opacity:0`（暗角已在 shader 里）；只有 `?vig=css` 才露出来 |
| 台词层 | `#dlgstack` | ❌ | 初始为空，NPC 台词时才插 `.dlgline` |
| 调参面板 | `#tuner`（通用面板，绝大多数 `?tune=*` 都用它）/ `#wk`（`?tune=walk`）/ `#gc`（`?gait=check`）/ `#motion-hud`（`?mhud=child`）/ `#rigpanel`（`?rig=debug`） | ❌ | **全部参数门控**：`?tune=*`、`?mood=1`、`?mhud=child`、`?gait=check\|legs`、`?rig=debug`（`dev/mount-tuners.js` 只在这些条件成立时才 `import`） |

**门禁依赖的 #id**（改 DOM 前先看这里）：`test/*.mjs` 只用 **`#load`**（`display:none` = 就绪）和
`accept-act2.mjs` 的 `#load` 文本（失败原因）；外壳同样读 `#load` / `#err`。
`test/shot-x12.mjs` 里还引用了 `#prompt` 与 `#dlg` —— **`#dlg` 这个元素从来不存在**（index.html 里是 `#dlgstack`），
那份出图脚本自身已坏，别把它当 DOM 契约。

> 想恢复旧行为只要 `?hud=1`；`?hud=0` 仍然兼容（隐藏，本来就是隐藏）。
> 如果以后再加常驻读数，请照这次的约定：**默认隐藏 + URL 才开**，别让它出现在正片里。

## 代码结构

```
src/
├─ main.js            启动编排：状态机（eat → steam → ending）、输入、焦点、调试参数
│                     （调参台接线已经搬去 dev/mount-tuners.js，见下）
├─ core/config.js     全部参数：RIG、姿态、吃面节奏、gaze、结尾、dof/vig/refl/阴影/幼童…
├─ core/look-tuning.js 观感参数集中层（LOOK.dof 物理光圈 / LOOK.particles 粒子尺度 / LOOK.post 后期栈
│                     + 全部 URL 覆盖，见"观感系统集中层"一节；2026-11-22 新增）
├─ core/bus.js        事件总线
├─ core/assetcache.js 缓存：内容哈希 + assetVersion + 尺寸台账自证（见"缓存自愈"）
├─ gfx/materials.js   点云着色器 + 蒸汽着色器 + 代理阴影（胶囊 / 静物 OBB / 接触暗斑）
├─ gfx/stage.js       View（相机模型）+ Stage（每帧 uniform）+ PostFX 接入
├─ gfx/view-math.js   视线数学（basis / bearingTo 互逆；无 three 依赖，node 可测）
├─ core/npc-aim.js    NPC 瞄准点高度：读骨架 Head 按人算（无 three 依赖，node 可测）
├─ gfx/post.js        后期：离屏 RT / bloom / 高光滚降 / 胶片 S 曲线 / 暗角
├─ gfx/dof.js         景深：CoC 预过滤 + **16 tap 黄金角圆盘** gather（`?bokeh=0` 退回 4 邻域软模糊）
├─ gfx/reflection.js  地面湿反射：运行时 envmap 查表（跟着吃面提亮走）
├─ scene/layout.js    props.json → 场景对象；按 clarity 控制可见性
├─ scene/proxy-shadow.js 每帧算投射体：NPC 胶囊 / 静物 OBB / 接触暗斑
├─ scene/placement.js 摆位工具：凳子 / 任意静物摆位 + 准星拾取（依赖注入，不认剧情）
├─ scene/child-rig.js 幼童的实时覆盖：朝向 / 坐高 / 手 / 光值 / 影子倍率（同上，依赖注入）
├─ scene/interactions.js 交互注册表 + NPC 台词：碗/蒸汽/纸巾/料碟/充电/手机 + 台词与锚点跟随
├─ scene/vehicle.js   后街车辆（大运 / 校车）：路径、淡入淡出、车底影
├─ scene/camera-physics.js 手持物理相机（弹簧/阻尼臂/滚转/噪声，纯数学）—— **已就绪未接线**
├─ scene/skip.js      跳过当前等待的注册表（五套时基各自快进）—— **已就绪未接线**
├─ scene/noodles.js   BinNoodles：四态加载与交叉过渡
├─ scene/dialogue.js  NPC 台词（世界锚点，见"技术债"）
├─ rig/               骨架 / 实例 / 残影 / IK / motions（sit 27 KB、walk、stir）
├─ play/director.js   时间轴引擎：aim / ramp / wash / emit / dolly / parallel
├─ dev/tuner.js       通用调参面板（滑条 + 存快照 + 复制 JSON），所有面板共用
├─ dev/mount-tuners.js **所有 ?tune=* / ?mhud=* / ?mood=* 的挂载点**（依赖注入，不碰启动流程）
├─ dev/*-tune.js      各子系统 schema（纯数据）：look / mood / npc / shadow / lit / refl / seat / place / veh / dof / vig / child
└─ dev/motion-hud.js  动作状态标识（?mhud=child）
test/               director 7 项 + audio 10 项断言（node 直接跑）；shot-*.mjs 是出图脚本
tools/              bake_rig.py / bake_props_lit.py（烘焙）/ squash_region.py（压平场景块）/
                    surface_quality.py（表面质量指标）/ gen_asset_manifest.py（尺寸台账）
```

## 点径规则（渲染的核心约束）

```
点径 = clamp(3 × 屏上间距, 1.1 × 屏上间距, 每物件 dotPx)
屏上间距 = 焦距 × 该点世界尺寸 ÷ 深度
```

- 下界保证**不漏孔**：采样不够密时，引擎拒绝把点画得更细（只会"没变细"，不会碎）；
- 上界给每件东西自己的粗细：面条 5 px、碗 9 px、桌面 14 px；
- 于是"近处细、远处粗"是自动的。

## 数据从哪来

`data/*.bin` 由 `act2-scene/tools/embed_model_v2.py` 从 `act2-assets/obj/*.obj` 采样，
16 字节/点：`xyz f32×3 + rgb u8×3 + size u8`。

主角桌（A1）改由本目录的 `tools/bake_props_lit.py` 烘焙：在 v2 采样基础上加了
**环境光嵌入**（从 `data/scene.bin` 在该桌位置投影一张 equirect 环境图 → SH 漫反射 +
反射方向上的塑料 sheen）、简化 AO、2.5 mm 近景重采样；同一份采样同时输出绿/白两版
（同 seed、同抽稀，点位完全一致，A/B 只差颜色）。

A1-fix（2026-11-12）再补两件事，都在同一个烘焙里：
- **碗的接触阴影/AO**：从 `data/B01_bowl.bin` 实测碗底心 / 平面半径 / 高度，
  再按主光方向投圆柱阴影 + 碗底边缘的接触 AO 环；运行时不再用 `scene/shadow.js`
  的解析圆柱（那套手填坐标 + 无接触环，换白桌后能看出"影子和碗分离"）。
- **桌面纹理**：反照率上加低频污渍/磨损（~40cm）+ 中频斑块（~13cm）+ 每点颗粒，
  保持点云像素风；`?table=flat` 是无纹理版，只用于 A/B。

```bash
# 在 act2-runtime/ 下
python tools/bake_props_lit.py \
    --obj ../act2-assets/obj/T01_FoldingTable.obj \
    --scene data/scene.bin --extra data/B01_bowl.bin \
    --place 3.162,1.176,-0.223,44.5 --spacing 0.0025 --cull \
    --bowl data/B01_bowl.bin --shadow-strength 0.62 --contact-strength 0.55 \
    --texture-strength 1.0 \
    --out data/T01_table_lit.bin \
    --out-white data/T01_table_lit_white.bin \
    --out-white-flat data/T01_table_lit_white_flat.bin \
    --white-base 0.30,0.29,0.26 --refl-gain 2.2 \
    --report data/T01_table_lit.json

# 顶面光照梯度验收图（不是截图；把烘焙色投到 2D 网格再低通）
python tools/table_gradient.py --place 3.162,1.176,-0.223,44.5 \
    --before data/T01_table.bin --after data/T01_table_lit.bin \
    --after-white data/T01_table_lit_white.bin --out shots/a1-top-gradient.png
```

> 重烘任何一个**同名** bin 之后，先跑 `python tools/gen_asset_manifest.py` 再刷新页面：
> 运行时的缓存层拿 `assets.json` 里的字节数做校验，对不上会警告并拒绝写缓存
> （见下面「缓存自愈（尺寸台账）」）。

`props.json` 支持两种坐标：世界烘死（`at:[0,0,0]`）与本地坐标 + `at/yaw` 变换。
A1 拍板（2026-11-12）：**默认白桌**（`props.json` 的 T01 → `T01_table_lit_white.bin`）；
`?table=green` 载入绿桌版回退（同几何同点位、只差反照率），等用户实机看过再决定删不删绿版。

## A3 蒸汽（粒子半透明 + 遮挡 + 参与光照合成）

- 两层粒子（`CONFIG.steam`：hot 520 / cool 900），速度/尺寸/寿命分层；
- 蒸汽单独一个 `stage.steamScene` → `PostFX.steamRT`（pre-multiplied alpha），再合回 sceneRT，
  顺序在 **bloom 之前**（参与辉光）；
- 软粒子遮挡：片元采样 `sceneRT.depthTexture`（与点云同一套线性深度映射），按
  `sceneZ - steamZ` 做 `smoothstep` → 被柜台/遮挡物挡住的汽消失，交界面柔和；
- in-scatter：采样场景色混入汽，避免纯加白；
- 浓度滑块 `CONFIG.steam.intensity`（默认 1.0，`?steamIntensity=1.4` 出 +40% 对比版，不设默认）；
- 验收图与门禁数字见 `shots/a3/README.md`（`sign_edge_energy_on_off` 0.864、
  `steam_self_edge_frac` 0.890、蒸汽新增 ≥0.98 纯白 0.0003%）。

## B 交互注册表 + 白 outline

- `src/scene/interact.js`：注册表（`register/update/highlight/anchors/activate/outlineItems`），
  焦点由视线夹角自动判定，动作走 `onActivate` 回调，注册表本身不碰状态机；
- `src/gfx/outline.js` + `post.js` 合成段：把 focus ∪ highlight 的点云物件用**共享 uniform** 的
  mask 材质重画到剪影 RT，再在合成里做「外扩 − mask」→ 1 物理像素白线 + 微弱 sin 闪烁；
- 第二幕不再画准星/光标（`#cross` 已删，鼠标白环由外壳统一提供）；提示文案改宋体，
  `#prompt` 只是本地兜底，外壳接管时用 `?prompt=0` 关掉；
- 运行时接口（外壳/光球）：`window.__interact.anchors()` 给屏幕坐标、
  `highlight(id,on)` 点亮、`activate()` 触发焦点、`window` 事件 `act2-focus` 给字幕层；
  详见 `shots/b/README.md`；

### 技术债：NPC 台词走场景侧 `DialogueLabel`（局部偏离统一字幕层）
第二幕 NPC 台词用场景侧 `src/scene/dialogue.js`（世界锚点跟随镜头 + 出现 0.4s 淡入上飘 +
鼠标离开停留 1.0s 再 0.5s 淡出 + ±2mm 漂浮）。原因：外壳 `shared/subtitle-core.js` 目前缺
**世界锚点跟随 / 离开停留 / 上飘消失** 三项能力。将来若要统一字幕，需把这三项加进
`shared/subtitle-core.js`，再删掉本文件的 `DialogueLabel`；**这条局部偏离不要扩散到第三幕**。
> 将来统一字幕时，**把第三幕的标题/气泡也纳入同一体系**（否则两边各一套会越走越散）。

### 后街车辆的可见性（重要）
后街车辆**只在玩家抬头视角可见**（`pitch≈-8°` 一带；默认 startPitch=−48° 是俯身看碗，此时
后街完全在画面外，**不是没做车**）。因此：
- 车辆必须**和声音配对**（远去的车声），否则低头吃面的玩家永远不知道有车经过；
- **不要用默认俯身机位截图验收"车没做"**；验收机位：`?pitch=-8&yaw=20`。
- 当前路径（Lead 拍板 B）：`from (0, 0.625, 4.0) → to (9, 0.679, 4.0)`，
  y 按地面公式 `y=1.129+0.006x−0.126z`，ease-in（起步略慢、出画前不减速）。
- 验收图/数字：`shots/b/`（outline 2542 px、线宽中位数 1.0 px；蒸汽 +40% 变化 1.9% 像素）。

## C 充电宝 / 手机时间线

> ⚠ **2026-11-19：这出交互暂时停用**（`CONFIG.charge.enabled = false`）。
> 手机和充电宝现在就是桌面上两件**普通静态静物**，都走运行时受光 + AO：
> - `data/C_powerbank_v2_ao.bin`（20,345 点 / 精修充电宝，见上一节）、
> - `data/C_k100_phone_lit_ao.bin`（26,158 点 / 由 `make_props_c.py --out-phone-lit` 生成）。
>
> 停用后：手机**常显**（`props.json` 的 `PHN.visible` 改成 true）、没有充电时间线、没有粒子高光、
> 充电宝不再是交互物；「拿起手机 → 相机页」保留，一开局就能点。
> 恢复只需把 `CONFIG.charge.enabled` 改回 true，下面这套东西原样都在。

- 资产：`tools/make_props_c.py` 生成两件**本地坐标**道具（x 宽 / y 进深 / z 桌面法向，原点=底面中心）：
  - `data/C_powerbank.bin`：占位充电宝，140×68×16 mm **中灰塑料**圆角方块 + USB-A/USB-C 银框口 + 顶面 LED 电量窗 + 电源键，16.5k 点；
  - `data/C_k100_phone.bin`：k100.glb 离线采样（**只读 act1**），**162.91 mm（1:1）**，48.2k 点；albedo 按第一幕
    `TUNE_WHITE` 映射（白背板/铝框/银倒角/相机平台），并且**屏幕朝下扣在充电宝上**——桌前看到的是白色背板，
    和第一幕同一部白手机；第三批"拿起来"时再翻转露屏幕；
  - 手机屏幕物理尺寸 **72.73×157.49 mm（宽高比 0.4618，取自 GLB 屏幕面）**；
- `src/scene/charge.js`：**独立状态机**（不塞 director）：`idle → attach(手机接上) → slide(右移 8.5 cm) → charging → ready`；
  计时用 `performance.now()` 绝对时间（不吃 `?speed` 的 dt），`?chargeSec=N` 改秒数、`?chargeAuto=1` 自动开始；
- 移动只改 `uOrigin`，且在同一帧 `stage.frame` 之前更新 → outline 的 mask 与主渲染不会差一帧；
- 到点后：两者上方白色粒子高光（加法混合的 sparkle，420 点，`depthTest=false` 覆盖层），
  `phone` 交互项 enable（`anchors()` 从这一刻开始返回）；
- **不引入亮度变化**：时间线不碰 exposure/fog/curve，只做局部高光（见 `shots/c/README.md` 的 charging/ready 中位 luma 对照，Δ0.00027）。
- **第三批接口/状态机草图**（抽纸/凳子/料碟/点 NPC/相机页转场，只设计不实现）：`BATCH3.md`。

## 相机页转场（第三批第一项，完整链路已跑通；节奏待重做）

- 设计/时序/职责：`CAMERA_TRANSITION.md`（Lead + shell-orchestrator 已确认契约）；
  ⚠ 那份文档的**时长表已按代码校准过**（2026-11-22），但"结尾转场要重做"是**已定的待办**，见文件头。
- `src/scene/camera.js`：独立状态机（用 `performance.now()` 的绝对时间，不吃 `?speed`）：
  `idle → picking(900ms) → camera(玩家操作) → shutter → birds(500ms) → dark(180ms) → whiteout(1000ms) → exit`；
  picking 的 900 ms **写死在代码里**（`clamp01((now - t0) / 900)`），没有 URL 可调；
  shutter 段：白闪 160 ms 衰减、**350 ms 后**转 birds；**shutter 起算到 `act2-camera-exit` 共 2030 ms**
  （350 + 500 + 180 + 1000）；从"点击拿起手机"算起全程 ≈ 2930 ms（900 + 2030）；
  手机在眼前 **0.34 m、略偏右下、屏幕略转向一侧**（这样相机页里看得到手机本体，不只是取景框）；
  手机位相机每帧渲到 **phoneRT（480×1039，按手机屏幕物理 72.73×157.49 mm ≈ 0.4618，不是 16:9）**；
- **取景渲染用它自己的投影参数**：`applyUniforms(view, …, {w:RT_W,h:RT_H})` → focal 用 RT 高度、
  W/H 用 RT 尺寸（之前复用主视口导致画面纵向拉伸，已修）；
- 手机屏幕是 `sampler2D phoneRT` 的 quad（**真实场景第二次渲染，没有假画面**）；
- **取景基必须是右手系**：`right = fwd × up`（和 `View.basis()` 同约定）。⚠ `uBasis` 的**第 0 列是手机自身
  的局部 +x**，屏幕朝向观众时它指向观众**左侧** —— 直接拿它当 `uRight`，渲进 `phoneRT` 的照片就是左右
  镜像的（2026-11-22 导演报的"拿起手机后世界左右颠倒"）。判据/推导收在 `src/scene/viewfinder-basis.js`
  （铁律 ①②③），`test/viewfinder-basis.test.mjs` 钉死；
  屏幕 quad 的 `uFlipX` 也不写死，按 `dot(手机局部+x, 观众 right) < 0` 每帧现算；
  排障：`__act2.camera.viewfinderInfo(__act2.view)` → `handedness` 必须 **+1**（-1 = 镜像）、`sameAsPhoneX` 应 < 0；
- **背景失焦（相机页）**：`post.js` 合成里 `uDof`（相机页 0..1）在**手机屏幕矩形之外**做 5 tap 十字模糊
  （半径 = `uDofTexel × (1 + 3.9 × uDof)`），屏幕矩形内保持清晰 —— 所以"背景虚、手机屏锐"。
  它不是世界那套 CoC 景深：相机页激活时 `stage.js` 会 **关掉世界景深**（`setDofEnabled(false)`），
  避免"屏幕外均匀模糊 + 深度虚化"糊两层；
- 快门：`act2-shutter` 事件 / canvas 左键 / `__act2.camera.shutter()` 幂等（`state!=='camera'` 时 no-op），
  冻结 + 160ms 白闪（`post.js` 的 `uFlash`）+ 把那一帧读回成 JPEG dataURL；
  ⚠ **没有 E 键**：`camera.js` 与 `main.js` 都不监听键盘 E（`KeyE` 只出现在 `?tune=*` 的观察镜头里），
  相机页的入口只有"点击"和外壳转发的 `act2-shutter`；
- 事件：`act2-camera-enter {screenRect, aspect, rt, cornerRadius}`、`act2-shot {t, frozen, photo, rt, aspect}`、
  `act2-whiteout {}`、`act2-camera-exit {next:'act3', cut:'hard'}`；
- 已验证：A1 机位 `screenRect ≈ (581,273,165,366)` CSS px（640×360 下 ≈ (288,170,94,209)），
  photo dataURL ≈ 110–121 KB；真实流程（C ready → activate phone）截图 `shots/camera/cam-realflow.png` 看得到手机本体+屏幕取景；
- **已做**：背景失焦、粒子鸟群、压黑、泛白、`act2-whiteout` / `act2-camera-exit`（全链路）；
- **待办（用户已决定"以后专门设计"，本轮不改）**：鸟群的取点策略、压黑/泛白的节奏与时长、
  整体转场时长（现在 2.03 s 偏快，文档旧稿里的 1.2 s / 0.4 s 是在描述一版**没有实现**的节奏）。
  重做时以 `CAMERA_TRANSITION.md` 头部的待办清单为入口。

回归：
```bash
python -m http.server 8124 --bind 127.0.0.1   # 仓库根
pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act2-visual -Command "node test/shot-a3.mjs"
pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act2-visual -Command "node test/shot-c.mjs"
python tools/regress_metrics.py --a3-dir shots/a3 --b-dir shots/b --out shots/regress.json
```

## 已知未完成

- **蒸汽**：A3 已重做并过门禁（两层 ≈1420 粒子 + 场景深度软粒子遮挡 + in-scatter，见 `gfx/materials.js`）；推镜终点构图仍偏差；
- **面条近景**：仍是 2.2 mm 采样，计划改 1.0 mm + 点径 5；
- **第三轮资产未接入**：12 段面条、新汤面、挑面动画（6 个 GLB）还在 `act2-assets` 里；
- 街景 LOD（距离抽稀 + 尺寸补偿）未移植；音频素材未到，全程静音。

### 场景点云的局部修整（`tools/squash_region.py`）
拍照重建会把街上某件立着的杂物也建进 `scene.bin`，从坐姿看过去就是"一坨错位的黑粒子"。
这个工具按**地面坐标**（`u,v,h`，不是世界 xyz）切一个盒子，把里面的点**压平**：
只改高度、不动水平位置和颜色，压完再按 `--thin` 去重到和地面接近的密度
（否则一块 0.8 m 高的东西塌下来，局部会变成地面密度的好几倍，读成实心黑斑）。
默认只压 `h > 0.05` 的点，地板不会被碰。

2026-11-18 用它压掉了座位背后那块暗色方块（U 3.50–5.35 / V −2.05–−0.80 / h 0.05–0.90，
6,114 点 → 1,407 点，全部落到 h=0.003）。回退：`git checkout HEAD~1 -- data/scene.bin`。

**实测的副作用（下次别照抄这个参数）**：压平只改高度，颜色跟着被压平的那 1,407 个点走——
它们带的是物体自己的暗色，所以这块斑比紧邻地面**暗约三成**（lum 25.4 vs 36.7）。
几何上是干净的（盒内 h∈[0.02,0.90) 现在是 0 点），但它不会"消失"，只会从一坨立体黑块
变成一块暗斑。密度别拿来当判据：这块地采样本身极不均匀，环带换个取法能量出 1,309 也能
量到 4,106 点/m²。更稳的做法见下面的"下一步"。

**底面没什么好拟合的（量出来的）**：`h=0` 不是估的，是烘出来的解析平面——座位周围
R=3 m 内 97,206 点、R=6 m 内 249,590 点的 `|h| < 0.01 mm`；局部 TLS 平面拟合坡度
`0.000 m/m`、残差 σ < 1 mm，`|r| > 5 cm` 的只占 3.6%（这些才是台阶/井盖/杂物）。
所以"离开平面的点"直接就是 `h > 0.03`，不需要 RANSAC。再往外（R>12 m）真实街面开始下沉
（p1 = −0.125 m），全场景 h 跨 −14.7..+13.6 m，**全局单一平面不存在**。

**下一步（还没做）**：`pickScene` 现在返回的是"命中点 ±1 m 圆盘的外接盒"，会把 5 m 高的
雨棚和对面楼一起框进来（实测 box h −2.83..5.34），拿它当压平盒必然过量删除；应该改成
以命中点为种子做 0.06 m 体素洪泛，返回**连通体**的 bbox。扫描侧同理：`r > τ` 的候选点还要
排除 props 的 OBB 与 NPC 胶囊（`proxy-shadow` 已经在算这两样），再做连通体，才是"无主几何"。

### 缓存自愈（尺寸台账 `assets.json`）

缓存键 = `props.json` 内容哈希 + 手写 `assetVersion`。只重烘**同名** bin（内容变了、路径没变）时
它不变，改动就一直读不到——2026-11-18 为这个坑栽了四遍，最后一次是：换版本号那一下
Cache API miss，请求被浏览器 HTTP 缓存直接满足，**旧字节被写进了新版本的键里**，之后怎么刷新
都是旧的（`pruneCache` 只清别的版本，清不到它）。

现在多一道保险：`tools/gen_asset_manifest.py` 生成 `assets.json`（每个 bin 的字节数），
`loadBin` 拿到字节后先对尺寸——

- 缓存命中但尺寸不符 → 判旧字节，删条目、重新下载（**不需要改版本号就能自愈**）；
- 下载回来尺寸不符 → 台账过期（改完 bin 忘了重生成），警告并且**拒绝写缓存**（防止把毒存住）。

```bash
python tools/gen_asset_manifest.py           # 改完任何 bin 就跑一次
python tools/gen_asset_manifest.py --check    # 提交前校验
```

没有 `assets.json` 时是软失败，行为与改前一致。`?nocache=1` 仍然是最硬的开关（连 Cache API 一起绕过）。
台账里存的是**字节数**不是哈希：21 MB 每次进页面算 sha 太重，而"重烘同名 bin"几乎必然改尺寸；
真要更强校验，把 `sizes` 的值换成 `{bytes, hash}` 即可（运行时的 `wantBytes()` 留了扩展位）。

自愈链路的验收（CDP，2026-11-18）：先正常 boot 写满缓存 → 手工把 `scene.bin` 的缓存条目
替换成 1,000 字节 → 刷新 → 日志出现 `stale:1`、`miss:1`、字节数 21,524,688，HUD 仍是 1,341,063 点。


## 已知问题（接受，不改）

- **左大灯箱过曝**（画面左侧那块白色灯箱）：**采样时就烧进去了**——`scene.bin` 里该区域
  中位 luma 0.959、15.2% 的通道在原始采样时就是 255。后处理的高光滚降只能把残留色斑
  拉开一点层次，**恢复不出内容**。重采 `scene.bin` 成本太高且会牵动整条烘焙链，本轮接受。
  若最终画面里它太抢眼，便宜的替代方案是：运行时在灯箱位置贴一张**预渲染灯箱面片**
  （朝相机的 quad），不动点云——先记着，**不在本轮做**。
- 右侧小灯箱（中位 luma 0.81）原始数据有内容，中档曲线 + 高光滚降下可读。



## 背街车辆（A 方案）与场景数据限制
本场景为**局部表面扫描**，无采集到后街路面。车辆置于玩家**背街带**（车道 z∈[−3.9,−0.5]，中心线 z=−2.2，x=12→−2），
并配合车流声（udio play/stop car_pass）；后街车道的真实还原需要**场景源工程重排**（B1，后续任务）。
详见 docs/第二幕-空间布局.md §2.2。


## 手机渲染（PBR 默认启用）
- 桌面/拿起/相机页的手机是 **PBR 网格**（GLTFLoader + envmap PMREM 反射），**不是点云**；点云手机仅在 PBR 失败时兜底显示。
- 调试开关：?pbrOff=1 关闭 PBR（此时**回退点云手机**，用于对照/排障）；?freeze=1 截图取证时 PBR 会**同步加载**后再渲染，保证 freeze 图里手机存在。
- 性能：1280×720 下 PBR on/off 稳态 ~60fps（干净机器 −0.2%）；GLB 懒加载（ready 后 1.2s，不拖入场）。
- 校准结论：PBR 手机与点云手机的屏幕 bbox 中心差 0.9%/1.8%、宽度比 1.063（**用屏幕空间分割**；THREE.Box3().setFromObject 因 GLB 内含超大辅助节点会得到错误 bbox，**不要再试 3D bbox**）。

> ⚠ **2026-11-19 更正：主管线里真正看得见的是点云手机，不是 PBR 网格。**
> `stage.camera` 只为了 three 能渲染而存在，**从未跟 `view` 同步**；而且点云写的是**线性深度**
> （`z = (z-0.1)/(far-0.1)*2-1`），网格写的是透视深度，两者共用一张深度缓冲 ——
> 实测把相机摆正后网格仍被桌面整片遮住。所以 PBR 网格只在**相机页的独立 RT** 里出图。
> 由此两条硬约束：
> 1. **不要因为"PBR 已启用"就隐藏点云手机**（`pts.visible=false`）——那等于桌面上没有手机；
> 2. **要显示手机必须写 `pr.visible`**，只写 `pts.visible` 没用：`props.json` 的旧写法 `bin`
>    会被归一成 `clips.default`，走的是 layout 的多帧分支，那里每帧按 `pr.visible` 重算。
>    这就是"点了充电宝、手机不出现"的根因（charge.js 的 `start()` 已按此修）。

### 可见性/开关类状态：每帧统一裁决
**任何“可见性/开关”类状态，都要有一个“每帧统一裁决”的地方；分散在多个入口做门控一定会漏。**
（本轮第 3 次踩坑：手机点云可见性、音乐 bus 增益、drift 覆盖。入口会越加越多、总有漏的；统一在 loop 里裁决一次最可靠。）


## 交接状态（act2-runtime 封板，2026-11-14）

### 当前 build
- 静态 ES module site，无构建步骤；入口 `scenes/act2-noodles/act2-runtime/index.html`，由仓库根 `python -m http.server 8124` 服务；
- three.js r187（vendored，`vendor/three/`）+ 自定义点云着色器 + 后处理；
- 验收脚本：`E:\Integration\_work\tools\run-browser-test.ps1 -Name act2-visual -Command "node test/xxx.mjs"`（串行锁 + 真实 GPU）。

### 已实现（可用）
- **入场**：activate 门控 5.6s 眩晕恢复；`?preload=1` 不跑 rAF；
  - **入场钟按帧间隔累加，不读墙钟**（2026-11-17 修）：以前 `t = (now - t0)`，而 `t0` 刻在第一帧
    `update()` 里、首帧的重活（shader 编译 / 21MB 点云上传）在它之后才发生 —— 首帧卡 1.2s，入场
    就跳掉 1.2s，黑场平台（0~0.8s）整段上不了屏。现在每帧最多推进 50ms，卡顿只会"停一下"。
    另外 boot 末尾会**预热渲染一帧再清成黑场**，把首帧开销从入场账上挪走。
  - `start()` 带 reset：**重进第二幕会重播入场**（以前只播一次）。
  - `activate`/`resume` 都会复位 `loopPaused`：以前 `pause` 过一次再 `activate` 会永久停帧，
    画面卡在入场最暗最糊的那一帧（用户实测复现过）。
- **点云场景/道具**：所有点道具按 `dotRatio`（目标 1.30–1.35，禁止固定像素）；drift 逐物件（道具 0 / 桌面 1）；
- **手机（PBR 默认启用）**：GLTFLoader + PMREM 环境（`assets/env_ground.png`、envmap）；懒加载 ready 后 1.2s；拿起/翻转/相机页/快门全通；照片 `rt=480×1039`、dataURL >60KB；`?pbrOff=1` 回退点云；
- **NPC 台词**：多行队列（上限 3、各自 born/fade/remove、不依赖 focus）；NPC 无提示大字，`silent` 不发 focus 事件；
- **背街车辆（A 方案）**：车道 z∈[−3.9,−0.5]、中心线 z=−2.2、x 12→−2；深色路面 + 路缘 + 车底暗部 + 车灯竖向倒影 + 尾灯红；车流声起止 + pan（x 12→−2 ↔ pan −0.8→+0.8）；
- **相机/转场**：`act2-camera-enter → act2-shot → act2-whiteout → act2-camera-exit`。

### 未完成 / 交接事项
1. **P3 地面湿反射（2026-11-18 已改成运行时）**：
   - 现在是 `gfx/reflection.js` + `POINT_VERT` 里的实时 envmap 查表，**不再是"加载时烘进点色"**。
     原因：烘死的反射不吃 exposure / mood，第二幕"吃面提亮变暖"那一段它的相对占比会一路掉到看不见；
   - 场景 bin 没有法线，但地面法线就是世界 up（常量）→ 反射方向解析算，**不需要 G-buffer，也不做 SSR**；
   - env 仍是 `assets/env_ground.png`（`tools/make_env_ground.py` 在玩家眼位投的 256×128 equirect）；
     ⚠ 它的 v 轴是 **row 0 = 地平线、row 64 = 天顶**，row > 64 是空的，所以着色器把 v 钳在 `[0, 0.49]`；
   - 读数：`window.__act2.refl.stats`（`ready / stage / gain`）；`?refl=0` 关、`?refl=2` 诊断视图、`?tune=refl` 调参；
   - 已知边界：**映不了会动的东西**（NPC / 车）。要那个得上屏幕空间 SSR 或镜像点叠加，属后续。
2. **马路语义（数据限制，已明写）**：场景是局部表面扫描，未采集到后街路面；车辆暂放玩家背街带 z≈−2.2 并配车流声；真实后街车道需 **B1 场景源工程重排**（后续任务）。见 `docs/第二幕-空间布局.md`。
3. **车辆造型**：当前“远景剪影”（投影车长约 120px，验收区间 100–180px）；轮拱/车窗已加强，近看仍偏方块——要近景需重做 v5 模型（非阻塞）。
4. **NPC 台词内容**：7 句短台词 + 3 行队列已通；扩写/语气停顿属内容迭代。
5. **光照专项**（白灯箱过曝高光滚降）由光照组负责，不在本目录。

### 调试开关（URL 参数）
| 参数 | 含义 |
|---|---|
| `?pbrOff=1` | 关闭 PBR 手机，回退点云手机（对照/排障） |
| ~~`?pbrPhone=1`~~ | ❌ **代码里没有这个参数**（2026-11-22 核对：`main.js` 只读 `?pbrOff`）。PBR 手机本来就是默认，要回点云用 `?pbrOff=1` |
| `?freeze=1` | 只渲染 3 帧后停（截图取证；PBR 同步加载） |
| `?preload=1` | 预载不启动，等 activate（独立打开时自动失效，否则会冻在待机帧） |
| `?noIntro=1` | 跳过入场 |
| `?hud=0` | 隐藏 HUD |
| `?camera=1` / `?cameraShot=1` | 直接进取景 / 1.6s 后自动快门（控制台 `__act2.camera.viewfinderInfo(__act2.view)` 看取景基手性，`handedness` 必须是 +1） |
| `?vehicleNow=1` | 车立即出场 |
| `?hide=ID1,ID2` | 隐藏指定道具 |
| `?drift=N` | 缩放逐点漂浮（1=默认；0=完全静止；2=两倍幅度）。A/B 手感用 |
| `?sway=1` / `?sway=0` | 强制开/关相机静止晃动（默认关，原因见下） |
| `?tune=npc` | NPC 点阵 / 残影调参台（滑条实时生效，[复制 JSON] 贴回 config.js 即落盘） |
| `?trail=debug` / `?trail=0` | 拖尾出纯品红定位图 / 关掉拖尾（调这个效果先看定位图） |
| `?tune=1` | 镜头调参台：平滑 / 俯仰极限（含橡皮筋软限）/ 静止晃动全可调，改完点 [复制 JSON] |
| `?mood=1` | 亮度 / 温暖程度调参台：三口的「前中后」+ 蒸汽转场起终共 11 个关键帧，实时读数 + 实时接管 |
| `?litTest=1` | 双轨验收探针：桌上并排两个球，左=烘焙色 / 右=运行时受光（`&litOnly=baked\|runtime` 同位置 A/B） |
| `?npcLit=all\|<id>` | 把 NPC 换成运行时受光的孪生资产（`data/rig/*_lit.bin`，20 B/点：反照率+法线） |
| `?pshadow=0` | 关掉代理阴影（NPC 骨头胶囊在地面/桌面投的接触影） |
| `?pshadow=2` | 代理阴影诊断视图：把遮挡率直接画成品红，确认影子落在哪、盖了多大一片 |
| `?tune=shadow` | 代理阴影调参台：相对压暗 / 最小亮度差 / 贴地暗区 / 软边，改完 [复制 JSON] 贴回 `config.shadow` |
| `?bright=N` / `?warmth=N` / `?lift=N` | 直接锁死三通道（走 override，不吃时间轴），静态出图用 |
| `?refl=0` | 关闭地面湿反射 |
| `?veh=bus\|lit\|old` | 后街那辆车：默认校车（烘死色）/ 运行时受光版 / 回到原大运 |
| `?tune=veh` | 校车起点调参台：起点后延 / 横移 / 车速，终点固定，改完 [复制 JSON] |
| `?refl=2` | 地面湿反射诊断视图：把反射的贡献叠成品红 |
| `?tune=refl` | 地面湿反射调参台：增益 / 上限 / 贴地高度 / 距离衰减 / 湿度 |
| `?tune=lit` | 静物受光调参台：整体亮度 / 环境光 / 方向项（全局倍率，乘在每件 props.json 的底数上） |
| `?tune=shift` | 桌上一组东西 + 人眼位的整体平移（沿桌子自己的宽/深两轴，米） |
| `?tune=seat` | 孩子那张米色凳子的摆位（沿**桌宽 / 桌深**两条场景轴 + 朝向）；导出 JSON 里的 `stool.at` 抄回 props.json 的 S02_D |
| `?tune=pink`（同 `?tune=place`） | **任意静物**的摆位台：下拉框选中场景里任何一件静物 → 显示/收起 + 沿**桌宽 / 桌深**两条场景轴的位置 + **高度 z（沿世界 UP）** + 绝对朝向；导出 JSON 里的 `pink.at` 抄回 props.json 对应那条。按 P / [拾取准星] 可切到准星最近的那件 |
| `?tune=child` | 幼童 NPC：正面朝向 / 坐姿三个米数 / 光影对比（含**脸/侧·脸/顶**实时读数）/ 影子倍率（自动附带动作标识） |
| `?mhud=child` | 只要幼童的**动作状态标识**（头顶浮窗：现在演哪一段 / 手挪了几 cm、屏幕上几 px / 头转了几度 + 强制某一态的按钮），不带调参面板 |
| ~~`?shadow=0`~~ | ❌ **代码里没有这个参数**（2026-11-22 核对：`main.js` 不读 `?shadow`）。要关影子用 `?pshadow=0`（代理阴影）或 `?tune=shadow` 面板的 A/B 按钮 |
| `?rig=old` | 光照 rig 旧版对照（**有**：`gfx/lightrig.js` 读 `?rig`；`?rig=debug` 另开蒙皮面板） |
| `?pitch=..&yaw=..` | 固定机位 |
| `?gaze=1` / `?gazeEnd=1` | 抬头看街 / 固定落点 |
| `?steam=N` / `?steamDebug=1` | 蒸汽强度 / 调试 |
| `?chargeSec=N` / `?chargeAuto=1` | 充电时长 / 自动充电 |
| `?highlight=ID` | 强制点亮某交互（outline） |
| `?demo=1` / `?tour=1` | 演示 / 巡览 |
| `?phoneClose=1` / `?phoneFov=N` | 手机近景机位 / 收窄 FOV |
| `?mute=1` | 静音 |
| `?sens=N` / `?lean=N` / `?curve=N` | 灵敏度 / 倾身 / 曲线覆盖 |

### 代理阴影（NPC 投在场景点上的接触影）
点云没有面，所以这里没有阴影贴图这条路。做法是**解析胶囊**：每根骨头一个（`CONFIG.shadow.bones`，共 10 个/人），
每帧从骨骼矩阵算出胶囊两端的世界坐标写进一组**所有材质共享的 uniform**，顶点着色器里判断"这个点是不是在某根骨头
沿光线方向的背后"。人走路、抬手、坐下，影子自动跟着变，不需要每帧重烘。

四个必须记住的点：

1. **只要 NPC 存在，就一定有影子。** 早先按"在不在画面里 → 离眼睛远近"挑前 `maxNpc` 个，
   镜头一转选中的集合就变了 —— 表现是影子忽有忽无（用户第一眼就抓到了）。
   现在**不看相机**：可见 + 淡入完成就投，只按 id 稳定排序取前 `maxNpc` 个（那个上限是安全阀，不是挑选）。
   排除只有三种：不可见、还没淡入、`props.json` 里写了 `"shadow": 0`。
   老板（`npc_boss`）就是第四种情况 —— 柜台把他整个人挡死了，影子只会出现在柜台里侧，永远看不见，
   与其往地面投一块错位的暗斑，不如直接关掉。
2. **方向用 `sign`，不用 `key`。** `key` 是掠射的（`dot(key,up)≈0`），会在地面上投出一条水平长条；
   `sign` 的 `dot(sign,up)≈-0.895` 才是"从上往下"的那盏。
3. **早退用世界 up，不能用相机 up。** 顶点里的 `uUp` 跟着俯仰一起歪，拿它算"水平距离"的话，
   抬头/低头时早退球会被压扁 —— 低头的吃面视角正好中招。所以另给一个 `uShUp`（= `RIG.up`）。
   （另外早退球是**每具 NPC 一个**：胶囊在 uniform 里按 NPC 分段，每具 10 个槽。
   于是"每具都给影子"的代价是每点 4 次点积，而不是 40 次胶囊求交。）
4. **压暗量是自适应的。** 影子"看不看得出来"取决于它和周围的**绝对亮度差**，不是压暗比例：

   ```
   want = min( max(lum × strength, minDelta), lum )     // lum = 该点当前亮度
   c   *= 1 - occ × want / lum
   ```

   亮的地方（吃面时提亮变暖的场面）按 `strength` 压就够了，不再额外加黑；
   暗的地方（黑地面）按比例压完只剩几个色阶，就补到 `minDelta` 为止。两边都不会过火。
   还有一条顺序约束：**压暗必须放在所有加法项之后**（地面光池是 `c += 暖光`），
   否则影子每帧都会被那层暖光重新填满 —— 参数怎么加都看不出来。

此外还有一层**接触暗斑**（`CONFIG.shadow.pool` / `.props`）：近垂直的灯照出来，影子本来就缩在脚底，
平视时整块躲在腿后面等于没有 —— 这一层不看光线方向，只回答"谁和谁接触了"，所以任何机位都读得出来。

**每个投射物一条记录**（中心 + 半径 + 它自己的落脚平面）：
人站在街上（平面 h=0）、碗放在桌上（平面 h≈0.44）、凳子落地（h=0）走的是**同一段代码**。
静物的暗斑由加载后缓存的本地 bbox 每帧现算，所以手机被拿起、车开走，影子跟着走；
新加一件静物**不改代码**，要关就在 `props.json` 里写 `"shadow": 0`。

⚠ 老的 `gfx/groundshadow.js`（把静物 OBB 烘进 scene 点色）已经**删除**：
它烘的是点色，而地面光池是运行时 `c += 暖光`，加法在压暗之后 → 影子每帧被重新填满
（凳子/桌子脚下一条影都看不见，就是用户反馈的那个问题）。两条路不许同时开。

`?pshadow=2` 是诊断视图（遮挡率直接画成品红），`?tune=shadow` 是调参台。

### 站姿 NPC：`stand` 动作 + NPC 摆位台（`npc_auntie`）

第 6 具蒙皮 NPC（包子阿姨，1.72 m / 20 骨 / 10 mm = 35,302 点）。她**不坐着**，站在柜台后
做三件事，按 `sequence` 轮播：**擦柜台 9 s → 站着发呆 5 s → 转头看客人 5 s**。

- 动作在 `src/rig/motions/stand.js`，注册名 `stand`。改轮播就是改 props 里的
  `motion.params.sequence`，或者在 `?tune=npcplace` 面板上拖"三段时长"。
- **转头方向固定朝她的右手边**（客人那一侧）。模型空间里正面是 −Y、右手边是 −X，
  绕 +Z 转正角会转向 +X = 她的左边，所以参数写"向右多少度"、内部统一取负。
- 脚是钉死的：踝关节固定在绑定姿势的位置，只让腿去追上身；不钉的话躯干一前倾人就原地滑步。
  ⚠ 这个"钉"要用**模型空间的踝位置**（`sk.pos(Foot)`），不能用 `rig.json` 里的 `rest.p` ——
  那是**父级相对**偏移（Foot.L 实测 `(0,0,0.374)`），直接当目标会把髋到踝压到 0.49 m（腿全长 0.78 m），
  人会一直半蹲。阿姨站在柜台后、腿被挡着，这个 bug 过了两天才被卫衣小伙暴露出来。
- 两只手的落点都是 **IK 目标**（`solveArm`），相对胸腔算，所以换身高/换体型不用改数值。

摆位用 **`?tune=npcplace`**（别名 `?tune=auntie` 直接选中她）：

```
https://…/act2-noodles/act2-runtime/index.html?noIntro=1&tune=auntie
```

面板里选人 → 拖 u/v（沿场景两条轴）+ 绝对朝向，画面实时跟着动；[对准它] 把镜头转过去；
调完 [复制 JSON]，把 `at` / `yaw` 抄回 `props.json` 的 `npc_auntie` 那一条。

为什么不能像静物那样用 `?tune=place`：静物的位姿只活在 `uOrigin/uBasis` 两个 uniform 上，
而蒙皮 NPC 的 `uOrigin` **每帧**被 `layout.updateFrames` 用 `instance.origin` 覆盖 —— 
只改 uniform 下一帧就被打回原样。`src/scene/npc-place.js` 因此同时改**数据源**
（`pr.at` / `pr.yaw`）和**运行期副本**（`instance.baseOrigin/fwd` + `uBasis`）。

### 煮面阿姨（`npc_noodle_cook`）· `cook` 动作：煮面 / 放下勺子 / 等面 / 环视镜头

接替老板的煮面位（老板 `visible:false` 留档，删掉那一行就回来）。1.76 m / 20 骨 /
10 mm ≈ 27,766 点（含勺子 286 点），受光版。

四段轮播，`props.json` 的 `motion.params.sequence` 或 `?tune=cook` 面板上改：

| 段 | 默认 | 做什么 |
|---|---|---|
| `stir` | 9 s | 右手在锅上方画圈搅锅（和老板同一套算法）、左手撑台、前倾看锅 |
| `putDown` | 1.2 s | 手从锅上收回柜台沿（"放下勺子"），勺子朝向松开 |
| `wait` | 2 s | 发呆，手搭在柜台沿 |
| `look` | 4.4 s | 转头**看玩家镜头**，绕镜头方位左右偏 ±18° |

- 动作在 `src/rig/motions/cook.js`（注册名 `cook`）。轮播状态机和阿姨的 `stand` 共用
  `motions/sequence.js`；"把勺尖指向锅心"和 `stir` 共用 `motions/ladle.js`。
- **环视中心不是写死的方向**：`src/rig/look.js` 每帧用 `rig/eye.js` 的 `currentEye()`
  （main.js 开机时 `setEyeSource(() => view.eye)`）算"镜头在她哪一侧"，绕这个方位左右偏。
  玩家走到哪一侧她就看哪一侧；拿不到镜头（离线/探针）才退回固定角 `lookFallback`。
  中心还会先夹到 `±(lookYawMax − lookSweep)`，保证"左右各偏"永远有地方摆、不会被上限削平。
- **转头顺序是有讲究的**：先拧躯干（Chest 22%）→ 再解手臂 IK → 最后转脖子和头（34% / 44%）。
  反过来的话，手会跟着胸腔一起甩出去，搭在柜台上的手会在台面上滑一段。
- 锅心 `potZ = 0.95`（比老板的 0.78 高 17 cm）：她的勺只有 0.40 m，锅心压在 0.78 时
  手腕会落到柜台台面（1.18）以下，画面上只剩一个"断在柜台沿上的手腕"。抬到 0.95＋handRise 0.32 → 手腕
  1.27，拳头和小臂都在台面之上。**勺子在柜台线以下看不见，这是已知且可接受的。**
- 手画的圈默认 `radius 0.09`（18 cm 直径）：老板那套 0.033 在 4 m 外只有 10 px，看不出在搅。
  前倾 13° 是为了给胳膊腾地方（她的肩到手全长只有 0.50 m，不前倾就只能画 3 cm）。
  面板状态行会报「右手离地」和「够不着」——低于 1.18 或够不着时调 `potZ` / `lean`。
- 烘焙：`tools/bake_rig.py --id npc_noodle_cook --glb …/noodle_cook/npc_noodle_cook.glb
  --neutral data/rig/neutral_noodle_cook.json --lit`，其余（`spacing 0.01` / `baseScale 0.76` /
  `occlusion 0.12` / `cutBelow 0` / 挂件勺子）都在 `data/npc_bake.json` 的条目里。
  ⚠ `cutBelow` 必须是 0 —— 她的绑定姿势手在 z≈0.89，切到 1.12 会把**手和小臂一起切掉**
  （老板当年就是这么切的，所以他没有手）；柜台遮挡交给运行时的 `cutBelowModel: 1.12`
  （那个是**蒙皮之后**按姿势切的，手抬到 1.31 时不会被切）。
  ⚠ 必须带 `--neutral …neutral_noodle_cook.json`（空表）：默认的 `neutral.json` 会把
  已经 A-pose 的手臂再转 74°，直接穿进身体。

摆位/动作一体调参台 **`?tune=cook`**（就是 `?tune=npcplace` 强制选中她）：

```
https://…/act2-noodles/act2-runtime/index.html?noIntro=1&tune=cook
```

上半是摆位（u/v/Z/绝对朝向 + [对准它]），下半是 `cook` 自己的旋钮（锅心高度、手高、
圈的半径/速度、前倾、放手位置、环视幅度/速度/上限）。调完 [复制 JSON] 抄回
`props.json` 的 `npc_noodle_cook`。

### 黄袄姑娘（`npc_yellow_jacket`）· 坐 S02_B，`seat` 动作：发呆 / 双手手机 / 转头说话

1.60 m / 23 骨（20 标准 + 3 节马尾）/ 13 mm = 14,252 点 / 受光轨。坐在 `S02_B` 那把
空的米色矮凳上，`yaw 52` 和玩家同向、正对煮面阿姨（实测她朝前方向与"她→锅"的夹角约 8°）。

三段轮播（`props.json` 的 `motion.params.sequence`，或面板的「轮播节奏」那一组）：

| 段 | 默认 | 做什么 |
|---|---|---|
| `idle` | 10 s | 前倾 16°、双手搭腿、**望着煮面阿姨**（角度每帧现算，见下） |
| `gaze` | **24 s** | 先左右张望 6.2 s，再转头朝**蓝袄小伙那头**停住 **16.3 s** 做交谈状；转过去时**少转 28°**，不盯死他（见下） |
| `phone` | 10 s | 前倾低头，**左手先掏出手机，右手 `phoneBothDelay` 0.35 s 后跟上**，双手捧手机打字 |

一段 44 s，`gaze` 占 **54.5%**（2026-11-21 用户要求"交谈段至少一半"；原来是 14/12/18，只占 27%）。
⚠ 光把 `gaze` 改长是不够的：张望那一段默认是**把关键帧铺满整段**，段一长就变成慢动作摆头。
所以两具都开了 `gazePace: 1` —— 张望按关键帧自己的秒数跑（6.2 s），多出来的时间**全给"转头看着他停住"**。
面板上叫「张望·节奏（0=铺满整段）」。

**段序是和他的段位逐段对齐的**（不是按"1/2/3"的直觉排的）。蓝袄小伙那边
`sequence = [phone 10, gaze 24, phone 10]` + `syncTo: npc_yellow_jacket`（段相位直接用**她的**
`inst.time`），所以两边的段边界天然重合；但 `syncTo` 只对**时间**，不看段名 ——
要"他看我的时候我也在看他"，两边的段长必须**逐段相等**（10/24/10），并且**同一个下标放同一个动作**。
她原来写成 `[idle 14, phone 12, gaze 18]`，于是他的 `gaze`（下标 1）落在她的 `phone` 上，
两个人永远互相错过（实测两侧 `segT` 完全一致、段名却对不上）。改成 `[idle 10, gaze 24, phone 10]`
之后两侧同刻都是 `gaze@1`，才是对话。⚠ 以后改这两根时长滑条要**两边一起改**，
周期不一致 `seat.js` 会在控制台警告。

**「转头和他说活」沿用「望着煮面阿姨」那一套，但少转 28°。** `"talkNpc": "npc_blue_hoodie"`
让说话段每帧取他的头骨位置算 yaw/pitch（和 `lookNpc` 同一套 `lookTarget`），然后
`talkNpcInset: 28` 把算出来的偏航**朝中线收掉 28°** —— 他因此落在她视野中线偏 28° 的位置
（"视野中心左右 30° 内"，读起来是在听而不是瞪着）。实测：他对她的方位约 75°，她实际转 47°，
残差正好 28°。以前这里是一个写死的 `talkYaw: 28`，看起来"几乎没转头"（28° 对这个方位差太远）。
面板上是「交谈·少转多少」：0 = 正视，20–30 = 在听；总转角还受「看向·最多转」（`lookYawMax` 75）限制。

**「望着煮面阿姨」不是写死的抬头角。** `props` 里写 `"lookNpc": "npc_noodle_cook"`，
`rig/eye.js` 多了一路 `lookTarget(id)`（main.js 注入：按 id 取那具 NPC 的**头骨**在世界里的位置，
变换与 `uBasis` 同序），`seat.js` 每帧算「她的头 → 那个人（+`lookNpcUp` 0.10 m 到脸）」的
yaw/pitch 再拆给 Spine/Neck/Head。阿姨挪位、换人、换动作，下一帧自己就跟上：
实测把煮面阿姨的世界坐标挪 +0.5 m，她这一段的读数从 `转头 -0.7° / 抬 15.8°` 变成
`-7.3° / 13.4°`。调参台状态行会把这行实时读数印出来（`望着 npc_noodle_cook 转头 … 抬 …`）。
`lookNpcW` 拖到 0 就退回原来的固定低头角。

- 动作和前一位厚袄小伙**共用 `src/rig/motions/seat.js`**，加了两组开关，默认值保证他逐帧不变：
  * 双手手机：`phoneBothW`（右手往手机上凑多少，0 = 他原来的单手看）、`phoneBothDelay`
    （右手晚多久，同时抬会像机械臂）、`phoneR2Side/Up`（右手落点相对手机中心的偏移）、
    `phoneTypeAmp/Hz`（两只手反相的拇指小幅抖动）。
    实测：进入 `phone` 段 0.3–0.6 s 时左手已到 0.6–0.8、右手还是 0 —— 这就是"随后跟上"。
  * 交谈：`talkMode=1` 时最后一段**不追镜头眼位**，改成朝模型空间的固定角 `talkYaw`
    （+ = 她的左手边，28° 正对左边的客人）。`talkMode=0` 就是他的旧行为（每帧拿
    `rig/eye.js` 的当前眼位算"头 → 眼睛"，镜头一挪他就跟着看）。
    为什么先做固定角：旁边的 NPC 自己也会动，而且交互后面才设计 —— 等真做交互时把
    `talkYaw` 换成"对准那个人的头"即可，接口就是这一处。
- **座位是椅子推导的，不是手写 at**：`props` 里写 `"seat": { "id": "S02_B", "back": 0.3593, "side": -0.0078 }`，
  `layout._applySeatRef()` 用 `at = 凳心 + 朝前 × back + 右手边 × side` 算出来。凳子和人是一对，谁被拖动都带着另一个走。
  ⚠ 别手动改 `at`（会被覆盖），要挪她就拖凳子或者改 `back` / `side`。
  这两个数就是"屁股坐在凳面上的哪儿"：`back` 是凳心→脚底，`back − hipBack` 就是屁股离凳心的前后距离
  （当前 0.3593 − 0.35 = **9 mm**，几乎正坐；一开始是 0.4188 → 69 mm，人就坐在凳沿上）。
  `side` 是沿她自己右手边的横移（面板上的 `u` 是沿店面轴，两者差 38°，换算见 2026-11-20 那次：u 0.06 → back −0.0595 / side −0.0078）。
  **拖「绝对朝向」也不会把自己甩出凳子**：`scene/npc-place.js` 的 `apply()` 遇到带 `seat` 的
  NPC 会按**新朝向**从椅子重算锚点（`seatAnchor()`）—— 不这样的话人绕着脚底转，转 180° 屁股
  离凳心 0.70 m，画面上就是"坐在空气里"（2026-11-20 实测过）。厚袄小伙也走这条，一起受益。
- **「双脚外张」和「膝盖外张」是两个参数**（2026-11-20 拆开的，对所有 NPC 都适用）：
  `footOut` 动的是**脚的位置**（米）；`kneeOut` 0..1 只掰**膝的朝向**（0 = 膝朝正前方，
  1 = 膝朝她自己那一侧的外侧），踝目标一点不动 —— 实测 `kneeOut` 0→1 时
  `Foot.L` 的世界坐标逐位不变（`[0.06, -0.015, 0.065]`），膝从 `(0.10, -0.01, 0.38)`
  甩到 `(0.31, 0.13, 0.19)`。实现是 `ik.js` 的 `solveLeg(..., kneeOut)`：把"膝朝前"的
  pole 朝**外侧**插值（用 0..1 权重而不是角度 —— 角度在"髋→踝"接近竖直时会翻面）。
  五个用腿的动作（sit / seat / stand / loiter / walk）都吃这个参数，默认 0 = 旧行为逐帧不变。
- 烘焙：`tools/bake_rig.py --id npc_yellow_jacket --glb …/act2_yellow_jacket/yellow_jacket_act2_color0_v001.glb
  --neutral …/neutral_rest.json --spacing 0.013 --lit`（空表：他的绑定姿势本来就是低 A-pose，
  用成人那份 `neutral.json` 会把手再转 74°）。
  受光预报 p50 0.425 / p90 0.699 / clip>0.95 **0.0%**，和现役几位同档。
- 资产侧两条已知差异（都不影响这一版）：袖根修形是**形态键 + 驱动器**（点云管线不会带上，
  她坐姿手臂外展小，影响很小）；`SleeveLift` 之外整网格只有 1 个连通块，马尾根和帽兜是焊住的，
  小角度转头没事、大角度会拽帽子。
- ⚠ **影子槽位到顶了**：她正好是第 8 具投 NPC 影子的（`MAX_SH_NPC = 8`）。
  再多一具就要同时抬 `MAX_SH_NPC` 和 `MAX_SHADOW`（见上面那张表），否则第 9 具静默没有影子。

摆位/动作一体调参台 **`?tune=npcplace`**（下拉选「黄袄姑娘」，或直接 `?npc=npc_yellow_jacket`）：

```
https://…/act2-noodles/act2-runtime/index.html?noIntro=1&tune=npcplace&npc=npc_yellow_jacket
```

### 蓝袄小伙（`npc_blue_hoodie`）· 坐 S02_A，和她的时间轴**严格配对**

1.70 m / 20 骨 / 13 mm = 14,612 点 / 受光轨。坐在 `S02_A` 那把米色凳上（**原来那具粗糙的
`npc_phone_01` 从这里撤掉了**），`yaw 52` 和旁边两位同向、面朝灶台。

三段轮播（按用户口述的动作，顺序是 **玩手机 → 说话 → 玩手机**，注意第一段和第三段同名）：

| 段 | 默认 | 做什么 |
|---|---|---|
| `phone` | 10 s | 前倾 16°、**左手**举手机低头看，右手一直搭在腿上（`phoneBothW 0`） |
| `gaze` | **24 s** | 略回正（`leanUp` 5°）、转头**朝黄袄姑娘**做交谈状：张望 6.2 s + 停住看她 **15.5 s**（`gazePace: 1`，见上节） |
| `phone` | 10 s | 同上，又把手机掏出来玩 |

两处新机制（都只在 `props` 里填两个字段，不用改代码）：

1. **`syncTo: "npc_yellow_jacket"` —— 时间轴配对。**
   「我的第 2 段必须和她的第 2 段同时发生」这种要求，**不能**靠"两个实例都从 0 开始数秒"这种巧合：
   任何一边先创建、被 pause、被冻结，两段就会慢慢错开，而且越跑越明显。
   现在 `seat.js` 的 `_seqTime()` 在给了 `syncTo` 时**直接读那一具实例的 `time`** 当自己的段相位
   （呼吸 / 摇摆 / 打字相位仍用各自的 `inst.time`，免得两个人连呼吸都同步）。
   两边 `sequence` 的秒数必须一样（都是 44 s：10 / 24 / 10），周期不一致会在控制台警告一次。
   实测：他 `segT` 2.176 / 5.195 / 12.92，她 2.184 / 5.202 / 12.927 —— 差 7 ms，正好一帧（他先更新、读她上一帧的时间），恒定不累积。
   验收口径不是"看起来差不多"，而是**他的 `gaze` 段里她的 `variant` 也一定是 `gaze`**（2026-11-20 之前段序错位时这里就是错的）。
2. **`talkNpc: "npc_yellow_jacket"` —— 说话段朝"那个人"，不写死角度。**
   和 `lookNpc` 同一套：每帧取她的**头骨**世界位置（`rig/eye.js` 的 `lookTarget`），
   换算成"他的头 → 她的脸"的 yaw/pitch，再按 `gazeTwist`(0.4) / `gazeTwistMax`(30°) 拆给躯干和脖子/头。
   她低头玩手机时头会动，他的视线跟着动 —— 实测两次采样 `aimTalk.yaw` 从 −71.7° 变到 −82.9°（她低头/抬头）。
   `talkNpc` 为空才退回固定角 `talkYaw`（她那具现在就是这么用的）。
   **他也"少转 10°"**：`talkNpcInset: 10` 把算出来的偏航朝中线收掉 10°，
   她因此落在他视野中心偏 10° 处（实测：她对他的方位 −82.6°，他实际转 −72.6°，差正好 10°），
   不是瞪着看。面板上是「交谈·少转多少」，和她的那一根是同一条链路。

- **座位同样由椅子推导**：`"seat": { "id": "S02_A", "back": 0.36, "side": 0 }`，
  `back − hipBack = 0.01 m` → 屁股几乎正落在凳心上（实测骨盆与凳面中心：水平 10 mm / 垂直 80 mm）。
  凳子一动他跟着动，**别手改 `at`**。
- 腿的参数起手照厚袄小伙那一套，用户 2026-11-20 在面板上定稿成
  `seatH 0.38 / hipBack 0.35 / footY −0.05 / footOut 0.2 / kneeOut 0.3 / ankleZ 0.065`：
  **脚往回收了 3.5 cm**（−0.085 → −0.05，脚更贴凳子、坐得更稳），
  **膝盖外张 0.3**（脚的位置没动，只把膝掰开一点，坐下来不夹腿）。细调仍在面板里。
- 烘焙：`python tools/bake_rig.py --id npc_blue_hoodie --glb
  …/blue_hoodie_character_work/delivery/act2_blue_hoodie/blue_hoodie_act2_color0_v004.glb
  --neutral …/neutral_rest.json --spacing 0.013 --lit`
  （`neutral_rest.json` 是**空表**：GLB 自带低 A-pose，用成人那份 `neutral.json` 会把手再转 74°）。
- 撤掉 `npc_phone_01` 时顺手改了两处引用：`data/npc_dialogue.json` 的台词键、`story-data.js` 的
  `listen.slots` 里的 `guest-2`，都指向 `npc_blue_hoodie` —— 台词和音频槽位没变，只是换了人。
  音频文件 `listen_guest_2.ogg` 还是原来那条，要不要换声音由音频那边定。

**聆听的"窗口播放"（2026-11-21）**：槽的 `audio` 可以写成 `{ src, from, dur, gain }`，
表示"只播原文件的 [from, from+dur) 这一段"。实现走 `audio/web-audio.js` 的
`playWindow`（`AudioBufferSourceNode.start(when, offset, duration)`），**不是** `<audio>` + `currentTime` ——
后者要服务器发 HTTP Range(206)：`dev_serve.py` 和 `python -m http.server` 都不发，
实测 `seekable` 恒为 `[0,0]`，`currentTime = 1` 会被静默夹回 0（"从第 1 秒播"变"从 0 播"）。
WebAudio 拿到的是整段解码后的 PCM，偏移/时长都在本地算，跟服务器无关；解码结果按 src 缓存。
窗口只影响播放，音频字节不处理；`?mute=1` 走 NullBackend，节拍照走（静默听完 dur 秒）。
五段真素材（gain 是 2026-11-22 MIX 台定稿，按"外放 + 耳机 + 场地扩声"调了四轮，比最初 +14 dB 左右）：
阿姨第 1 段 = `audio/listen_auntie_1_a.wav`（源 `煮面_拼接_50秒.wav` 50 s，播 0.5–9.0 s，
`gain 3.9`、进 0.2 / 出 0.3 s）；阿姨第 2 段 = `audio/listen_auntie_2_a.wav`（源 16 s，播 1.0–11.0 s，
`gain 4.5`、进 0.25 / 出 0.35 s）；黄袄+蓝袄第 1 段 = `audio/listen_pair_1_a.wav`（源 `聆听1_期刊会议.wav`
正好 7.0000 s，整段播 0–7.0 s，`gain 3.4`、进 0.2 / 出 0.35 s）；第 2 段 = `audio/listen_pair_2_a.wav`
（源 `聆听2_0_16计算.wav` 24 s，播 3.0–23.0 s，`gain 3.5`、进 0.2 / 出 0.25 s）；小孩 =
`audio/listen_child_1_a.wav`（源 `小孩哥喊妈妈1.wav` 是 **16-bit PCM** 7.0187 s，整段播 0–7.0 s，
`gain 0.9`、进 0.3 / 出 0.3 s —— 0–1.10 s 是底噪、人声 1.10 s 才起，所以淡入可以长到 0.3 s 而不碰人声）。
（2026-11-22 四轮定稿：`1.7/2.2/1.4/2.1/1.35` → 为"笔记本外放比耳机轻"齐平到 `2.5/2.5/2.45/2.5/1.4` →
按内容拉开到 `3.2/3.8/2.6/3.1/1.4` → 场地实测再抬一档到 **`3.9/4.5/3.4/3.5/0.9`**。
四段成人对白现在都顶在"峰值还剩 2–3 dB"的位置；小孩从 1.4 砍到 0.9，因为它是五段里原始电平最高的，
场地扩声里最扎的就是它。）
**`pair-1` / `auntie-2` 的"嗡嗡"（2026-11-22，两轮）**：这两条素材 70% 的能量在 50 Hz 以下、最强峰在 **11 Hz**，
第一轮据此在播放侧挂了一级 **60 Hz 高通**（8–45 Hz −23 dB、语音带 0.0 dB）。**第二轮复测证明那一级是白挂的**：
A 加权下 20–50 Hz 本来就在 **−96 dB**（"能量占比"不是"听感占比"），真链路渲染里它让 **A 加权总电平只变
−0.00 dB** —— 导演拖 freq/Q 时"没变化"是对的。**滤波已从这两条槽里撤掉，MIX 台上的"低切 / 低切 Q"两行也删了**。
嗡嗡的真源头不在这两条素材里（`pair-1` 的可听能量 52% 在 0.8–1.6 kHz，和普通房间没区别）：第二幕自己的床
85% 可听能量在 100–800 Hz，外壳 TEMP_MAP 又把同一个 `act1_roomtone` 用 0.8 / 1.12 两个速率各放一遍
（它那 86 Hz 的稳态音被拆成 69 + 97 Hz）。滤波能力本身没删（`playWindow` 的 `filter` 还在，嗦面那三口在用）。
淡入淡出按切口实测电平定：切点落在台词之外的安静处就短给，落进内容就给到"再多会吃掉内容"为止
（第 2 段的出不能过半秒，0.5 s 斜坡会压到 10.50–10.58 s 那句最响的话；`pair-1` 尾巴被截在话中间，
末样本 −26.3 dBFS，所以要 0.35 s 才收得干净；`pair-2` 的 3.0 s 切在话中间，0.2 s 到满不挡 3.25 s 的重音）。
`gain` 只表达**响度关系**，不用来补电平 —— 但**量法要小心**：这五段是左右不相关的间距录音
（L·R 相关 +0.44 / +0.29 / +0.10 / +0.11 / +0.39），mono `(L+R)/2` 各自掉 1.5 / 1.9 / 2.6 / 2.6 / 1.6 dB，
混着比会偏一两 dB。统一用**等能量 `sqrt((L²+R²)/2)`** 量，五段出声是
−41.92 / −39.33 / −39.75 / −39.30 / −40.59 dB：阿姨第 1 段比第 2 段轻（导演要求），`pair-1` 低 0.4 dB，
`pair-2` 与阿姨第 2 段差 0.03 dB（等响），小孩落在阿姨两段中间（中点 −40.62，实测 −40.59）。
槽的 `audio` 支持 `{ src, from, dur, gain, fadeIn, fadeOut }` —— 淡入淡出也是数据，按切口位置决定。

**【聆 听】"有时候不出现"的根因（2026-11-21 修，可复现）**

症状：大多数时候正常，偶尔某一具（这次是**小孩**）完全点不到 —— 白框和"聆 听"都不出来，
其它一切都正常，刷新一次又好了。

根因在"注册"这一步，两层叠在一起：

1. `layout.load()` 对**单件失败是容忍**的（网络抖一下 / 有人正在重烘那个 bin → 404：
   它留一条 `pts=null` 的占位记录继续建别的，见 layout.js ②）；
2. 聆听的交互项**只在开机登记一次**，而且 `!rec.pts` 直接 `continue`。
   于是那一刻还没进场景的那具 NPC，它的【聆 听】**永远不会**被注册 ——
   而 `listenInfo()` 只看规则、不看有没有交互项，还会报"可听"（最容易把人带偏的读数）。

复现方式：把 `child_01_lit.bin` 打成 404（`.tmp/serve8139.py` 就是这么写的）——
小孩消失、`interact.items` 里没有 `listen:child-1`，其余照常。

现在的三条防线：

| 位置 | 修法 |
|---|---|
| `scene/layout.js` | 单件失败**重试一次**（`_retryFailed`）：重新取字节、把占位记录**原地**换掉（`items` 顺序不变）。偶发失败直接自愈 —— 实测"第一次 404、第二次正常"能自己恢复 |
| `core/story.js` | `_syncListenItems()` **每帧补登记**（`pendingListenPairs` 只扫缺的，稳态零开销）：晚到的 NPC 也能补上；缺谁就 `console.warn` 一次，并把 `layout.failed` 一起打出来 |
| `core/listen-rules.js` | 新增原因码 `noitem`：没有交互项的槽**不再报"可听"**；`listenInfo()` 多一个 `missing: ['child-1']` |

排查口诀：**先看 `__act2.listen.listenInfo().missing`**（空 = 都登记上了），
再看 `__act2.layout.failed`（谁没载进来），最后才看 `rows[].reason`（规则为什么不让点）。
`?listenDbg=1` 会把每个槽"亮/灭 + 原因"的每一次变化打到控制台。

**嗦面音效（2026-11-21）**：三口各一段原声窗口，数据在 `src/core/eat-config.js` 的 `EAT.audio.takes`
（纯数据、不 import three，node 自检能直读），时间轴由 `src/play/eat-timeline.js` 推（纯函数 + 单测）。

| 口 | 文件 · 窗口 | 时长 | gain | 淡入/淡出 | 修音 | 声音锁压到 |
|---|---|---|---|---|---|---|
| 1 | `eat_slurp_a.wav` 3.0–6.0 s | 3.000 | 0.33 | 0.80 / 0.65（cos） | 软压缩 + **highshelf 4 kHz −6 dB** | 4.90 s |
| 2 | `eat_slurp_a.wav` 6.0–14.272 s | 8.272 | 0.40 | 0.90 / 1.40（cos） | 软压缩 + **highshelf 4 kHz −6 dB** | 8.87 s（咀嚼比镜头长） |
| 3 | `eat_slurp_b.wav` 12.0–16.981 s | 4.981 | 0.50 | 0.80 / 1.10（cos） | **highshelf 4 kHz −3 dB**（减半） | 5.58 s |

三条规则（导演口径）：**① 音效等低头到位（`EAT.in = 0.6 s`）才起**，不是一点【吃面】就响；
**② 粒子消失总时长 = 嗦面那一段，三口统一 3 s**（`EAT.particleSec`，第 2、3 口后面的咀嚼不该让料继续消失）；
**③ 声音锁压到 `max(回正结束, 最后一段声音结束)`，再松 0.6 s**。
音效走 `playWindow({exempt:true})` —— 和聆听同一条通道（直连 master，不被自己压）；环境压到 `duckTo 0.45`。

**"太炸"的修正（2026-11-21 第二次听感反馈）**：导演说第 3 口舒服、第 1、2 口炸。实测原因不是平均电平
（三口等能量都配到 −35 dB），而是**高频和动态**：1、2 口的 >4 kHz 能量占 **8.7 % / 8.8 %**，第 3 口只有 **1.9 %**
—— 湿哒哒的水声/齿音在同样电平下就是刺。修法**全在播放侧**（文件不动）：
`gain` 下调（0.29→0.24 / 0.37→0.30；2026-11-22 MIX 台又整体抬到 0.33 / 0.40 / 0.50）+ 新增 **`tame` 软压缩**（超过 −26 dB 才压，1.4:1，安静段一点不动，
所以咀嚼还在）+ 淡入淡出加长并换**余弦曲线**（`fadeShape:'cos'`，起收没有折角）。
第三次反馈（"第 2 口还有点炸，淡入淡出还要更明显"）再加两样**播放侧**手段：
`playWindow` 新增 **`filter`**（BiquadFilter 串在 source 与 gain 之间；第 1、2 口 `highshelf 4 kHz −6 dB`，
第 3 口同一条曲线只降一半 `−3 dB`；>4 kHz 能量占比 8.7 %→3.1 % / 8.8 %→3.3 % / 1.9 %→1.4 %），
淡入淡出再拉长（见上表）。第 3 口不挂软压缩 —— 它的动态本来就是对的。
现场旋钮：`?eatFx=0` 关掉软压缩+滤波做 A/B，`?eatFade=1.5` 把三口淡入淡出整体乘系数。
一条曲线 = 基础增益 × 淡入淡出 × 软压缩，纯函数在 `src/audio/envelope.js`，用 `setValueCurveAtTime`
落到 GainNode；`playWindow` 的三个可选参数 `fadeShape` / `tame` / `filter` 不传就完全是旧行为。
最终 100 ms 电平：1 口 −33.5 / −35.4、2 口 −32.8 / −35.9、3 口 −31.2 / −33.0（峰值 / 90 分位）——
1、2 口比"舒服的"第 3 口再低 1.5~2.5 dB。

**车辆经过的音效（2026-11-21）**：校车驶过身后时播 `audio/bus_pass_a.wav` 的 1.0–7.0 s（源正好 7.00 s）。
走同一个 `playWindow`，不走外壳那条 `bus:'street'`（shell 总线表里没有，一直被丢）。
对齐由 `scene/vehicle-audio.js` 现算：让音频最响的 100 ms 窗（文件 4.70 s）落在"车正好在用户正后方"
那一刻（默认路径 = 开动后 4.6 s）；音量每 3 趟循环 20% / 95% / 60%。`?vehicleNow=1` 立刻开一趟，
`?vehAudio=0` 关掉，`__vehicleAudio` 看当次读数。

**背景音（bed）✅ 已接真素材（2026-11-21）**：
- **素材**：`audio/bed_street_a.wav` = `素材\音频素材\1-JBZ\白噪音最终版.wav` **原样复制 + ASCII 改名**
  （SHA256 一致，20,688,974 B；48 kHz / 16-bit / 立体声 / **107.75 s**，RMS −43.2 dBFS，重心 665 Hz）。
  20.7 MB 的 wav 进 git 了 —— 嫌大就让音频同学导 ogg 改 `src` 一行，**别自己转码**。
- **循环**：`audio.json` 每条 bed 一个 `loopXfade`（秒）+ 可选 `offset`/`dur` 窗口。
  `street` 是 **offset 0 / dur 106.5 / xfade 2.0 → 周期 104.5 s**。
  为什么有窗口：素材最后 1.25 s 有一段 −17 dB 的爆点 + 10 ms 收零 + 40 ms 静音（编辑器残留），
  整段循环会把它也循环进去 —— 窗口是**播放参数**，文件不动。
  做法不是 `src.loop = true`（硬接），而是每段各起一个 BufferSource、下一段早 `xfade` 秒开始、
  两头 `sin/cos` **等功率**交叉；任何时刻只留两段，后台标签页漏几帧也不断。
  实测（真素材拼 330 s）：接缝那一步的跳变 **0.00020**（整段 99.9 分位 0.0122），接缝前后 100 ms 窗
  的 RMS 与邻居同量级 —— 没有咔、没有洞。`?bedXfade=0` 听接缝本身。
- **电平**：素材 −43.2 × gain **2.0** × master 0.8 ⇒ 出声 **≈ −39 dBFS**（和聆听对白同量级，
  被声音锁压到 0.30 后是 −49）。峰值 0.472 × 2.0 × 0.8 = 0.755，不削顶。
- **S0 的"闷 + 噪点"**：`audio.json` 的 `quality` 段，三段全是**播放侧**参数（Biquad / WaveShaper / 振荡器），
  文件一个字节不动：
  | 段 | 干什么 | 缺省（clarity 0 → 1） |
  |---|---|---|
  | `lowpass.freq/q/stages` | 模糊的主旋钮 | 800 Hz → 18 kHz（等比插值；S0 实际 935 Hz），Q 0.8，**串 2 级**（24 dB/oct） |
  | `crush.bits/mix` | 噪点的主旋钮（量化误差 = 从原声里长出来的噪声） | **8.5 bit / 干湿 0.45** → 16 bit / 0 |
  | `flutter.rate/depth` | 极慢音量晃（≈5 s 一次，眩晕感） | 0.19 Hz / 0.12 → 0 |
  为什么 2 级：这段素材重心才 665 Hz，一级 935 Hz 只压到 315 Hz（"闷一点"），两级才到 240 Hz 附近。
  实测（同一段 12 s，排掉素材自身起伏）：S0 过零率 924/s、RMS −43.38；S3 过零率 2862/s、RMS −44.17
  —— 闷是 3 倍差距，**电平只差 0.8 dB**（能量都在 500 Hz 以下，滤波器不碰），所以换档不会突然变响。
  加进去的量化噪声 −62 dBFS（比 bed 低 18.6 dB）。
  换档时截止频率按 `quality.fade` 爬 1.2 s，不会"啪"地打开。`?bedFx=0` 整条旁路；
  `?tune=bed` 挂 16 条滑条 + 四条 bed 各自音量 + S0..S3 预览，`[复制 JSON]` 整段贴回 `audio.json`。
- 内存：这条 107.75 s 立体声解码成 float32 ≈ **41 MB**（4 条都到齐最多 ≈ 185 MB）；
  启动日志会打每条 bed 的时长和总占用。

**音量台（MIX）**：`src/dev/mix-console.js` —— 挂不挂**只有一个开关**：
`core/config.js` 里的 `dev.mixConsole`（现在是 **`false`** = 已从默认界面摘掉；想再调就改回 `true`，
或者 URL 加 `?mix=1`，都不用动 `main.js`）。
URL 还可以反向临时关掉：`?mix=0`；`?hud=0`（出图 / 验收）默认也不开。层级是"先总后分"：

- **总控**（`CONFIG.mix`，直接作用于**全部**声音）：
  `master` 总音量（乘在引擎 master 上，1 = 现状）、
  `duck` 总压低（乘在每一次声音锁的压低量上 —— 聆听和吃面都走这一条）、
  `fade` 总淡化（乘在**所有**淡入淡出时长上：bed 斜坡 / 声音锁进出 / 吃面·聆听切口 / 公交进出场）。
- **分段**：背景音（音量 / 淡入淡出 / 闷 / 噪点 / 晃）、
  吃面（**三口各自**的音量·淡入·淡出 + 环境压低）、
  聆听（**五段各自**的音量 + 切口软硬 + 压低/压入/放开）、
  公交（总音量 + **三趟各自** + 进出场）。
- **立刻播放**：每条都有 ▶（聆听每段、吃面每口、公交每趟；背景音是 ▶ S0 / ▶ S3 切 clarity）。
  吃面和聆听的 ▶ 会**照着正片一起做声音锁**（压 → 播 → 放），所以"环境压低/压入/放开"能直接用耳朵对。
- 每个滑条下面一行小字是"配得不好 / 配得好"（小：… ｜ 大：…）。
- 改完自动存 `localStorage`（刷新不丢）；`[复制 JSON]` 输出按文件分组的参数块
  （`audio.json` / `eat-config.js` / `story-data.js` / `config.js`），交给 DSH 落盘；`[重置]` 回默认。
- 摘掉面板：把 `config.js` 的 `dev.mixConsole` 改成 `false`（一处，回滚也是它）。
  `localStorage` 里的存档（`act2.mix.v1`）不影响正片 —— 正片读的是 `story-data.js` / `audio.json` 里的值。
- 面板里**没有**低频滤波这一组：`pair-1` / `auntie-2` 原来挂的 60 Hz 高通实测对 A 加权总电平只有
  −0.00 dB（见下一条），2026-11-22 已连同台子上的"低切 / 低切 Q"两行一起撤掉。
- 影子：`npc_phone_01` 走了、他进来，场上投 NPC 影子的仍是 **8 具**（正好 `MAX_SH_NPC`），没有溢出。

调参台（他的旋钮全在「动作：坐·发呆 / 玩手机 / 张望」那一组，共 51 行，含三段时长与四根躯干时间轴）：

```
https://…/act2-noodles/act2-runtime/index.html?noIntro=1&tune=npcplace&npc=npc_blue_hoodie
```

### 头/躯干四条小时间轴（黄袄姑娘 + 蓝袄小伙，2026-11-20）

用户的原话，一条一条落下来的：
①「这两 NPC 同时快速地身体回正（略微前倾），然后又同时快速地下去（前倾）」
②「结束交谈之后，低头的时间是完全同步的」
③「抬头看阿姨的抬头的过渡时间 +0.8 s」
④「他们在低头前的最后都有一个向左摆头的动作，这个动作还是一模一样的」
根因不是 `syncTo`（那个是对的），而是**这几路角度全搭在同一个换段插值上**：
`seat.js` 的 `lean` / `down` / `turn` 走的是 `sequenceBlend`（0.6 s）那条通用淡入，段边界一到两具一起变。

一共四路，取值都由 `props` 给（面板上都能拖）：

| 路 | 参数 | 管什么 | 小伙 | 姑娘 |
|---|---|---|---|---|
| 躯干回正 | `leanUpSmooth` / `leanUpDelay` | 进张望段、`lean → leanUp` 直起来 | 0 s / 1 s | **0.8 s** / 1 s |
| 躯干下倾 | `leanDownSmooth` / `leanDownDelay` | 出张望段、`leanUp → lean` 趴回去 | **2.5 s** / 2 s | 0 s / **3.5 s** |
| 低头 | `headLowSmooth` / `headLowDelay` | 说话结束低头看手机 | **0.8 s** / 1.3 s | 0 s / **1.6 s** |
| 抬头 | `headUpSmooth` / `headUpDelay` | 玩手机结束、抬眼看阿姨 | —（0 = 不启用） | 0 s / **1.4 s** |
| 摆头 | `turnSmooth` / `turnDelay` | 说话结束、把头摆回正前方 | **0.2 s** / 1.1 s | 0 s / **1.2 s** |

（"延迟 / 时长"：延迟从**段边界**算，时长是**绝对总时长** —— 用户说的"再 +0.6 s"是
在原来 0.6 s 的基础上加，所以填 1.2。）

- **摆头和低头只接管一个方向**：低头只管"目标比换段那一刻更深"，抬头有自己的一对；
  摆头只管**归位**（|转头角| 变小），张望 / 转过去说话那一下仍走 0.6 s 的换段插值。
  这样"摆出去"和"摆回来"可以各是各的速度，不会互相牵连。
- 躯干那一路的实现是 `_leanEnvelope(tc)`：**周期时刻的纯函数**（走一遍段表累加过渡），
  不存状态 —— 暂停 / 冻结 / 换 `syncTo` 对象都不用重置；段短到过渡走不完时剩下的角
  **带进下一段**（按实际值递推），环接缝上不跳。
- 头这三路（低头 / 抬头 / 摆头）走的是 `_rampK(tc, start, dur, delay)`：只接管**进度**，
  值仍是 `lerp(换段那一帧的实际值, 这一段的目标, k)`。为什么不接管绝对值：她张望段末尾的
  低头角/转头角是 `lookW`、`gazeKeys` 现算的（3.4° / −10.8°），不是 `props` 里某个常数，
  用目标角当起点会在边界上跳一下。用"进度"两条都对得上，而且起点天然连续。
- **所有 `Smooth` 都是 0 = 退回旧行为**（走 `sequenceBlend`）：厚袄小伙（`npc_winter_jacket`）
  一个字段都没加，实测 `_leanEnvelope()` 返回 `null`、前倾还是老曲线，逐帧不变。
- 延迟是从**段边界**算的，所以只有两具段边界重合（`syncTo`）时"她比他晚 0.8 s"才成立；
  解除配对后这些数就退化成"各自段边界后多久"。
- 实测曲线（每 0.25 s 采一次 `_leanEnvelope(tc)`，`lean` 16 / `leanUp` 5）：

  ```
  t   14.00 14.25 14.50 14.75 15.00 15.25 15.50 15.75 16.00
  她    16    16    16    16   14.86 11.32  7.38  5.08   5     ← 14.8 起、1 s
  他    16  14.28 10.50  6.72    5     5     5     5     5     ← 14.0 起、1 s

  t   26.00 26.25 26.50 27.00 28.00 28.50 29.00 29.50 30.00 30.50
  她     5   5.16  5.61  7.18 11.67 13.82 15.39   16     16    16  ← 26.0 起、3.5 s
  他     5     5     5     5     5   5.47  6.72 10.50  14.28   16  ← 28.5 起、2 s
  ```
- 低头实测（真实播放，每 0.3 s 采一次 `debugState().down`）：

  ```
  t     26.17 26.48 26.80 27.10 27.41 27.72 28.04 28.36
  她      4.84 10.10 17.93 25.60 30.91    32    32    32   ← 26.0 起、1.6 s
  他        18    18    18 19.89 24.28 29.10 31.91    32   ← 26.8 起、1.3 s
  ```
- 面板：`?tune=npcplace` 里「动作：坐·发呆 / 玩手机 / 张望」那组新开了四小段 ——
  躯干四根（`躯干·回正过渡 / 回正延后 / 下倾过渡 / 下倾延后`）、低头两根、抬头两根、
  摆头两根。写的都是当前选中那具的 `motion.p`，导出的 JSON 会连着这些数一起带出去。
- 实现细节（以后再加通道照抄）：`debugState()` 的 `lean` / `down` / `turn` 读的是
  `_lastHead`（**每帧**写）；`_prevHead` 只在换段那一刻冻结，是插值起点，**别拿它当"当前值"用**
  （踩过一次：对表时两具都读出上一段的值，看起来像"改了没生效"）。
- ⚠ 还留在 0.6 s 的通道：手（举手机 / 放回腿上）和 `pitch`（抬眼的俯仰）。
  她现在是"先转头 → 再低头"，手也是先举起来、躯干再过 3.5 s 才趴下去。
  真觉得"手比身子快"，要动的是 `phoneBothDelay` 或者再开一条手的时间轴 ——
  **别改 `sequenceBlend`**（它管着全部换段）。

### NPC 台词的接口（只留口，不写词）

台词有三个入口，都是数据驱动，加 NPC **不用改 `main.js`**：

1. `data/npc_dialogue.json` —— 按 id 集中写（字符串，或 `{lines, gapMs, angle, anchorDy, once}`）；
2. `props.json` 里那一具的 `"dialogue": {…}` —— 和资产一起走，复制一份 props 就把台词带走；
3. 两边都空着 —— 这个 NPC 只是**不说话**，别的照常。

优先级 ① > ②。注册条件是 **`rec.isRig`**（蒙皮 NPC）而不再是"id 以 `npc_` 开头"——
以前用前缀判断，`child_01` 这种命名不一致的就永远注册不上；现在 `child_01` 和 `npc_auntie`
都只差一句台词就能开口。想验证接口通了，往上面任一处加一句再看能不能弹出即可。

### 幼童 NPC（`child_01`）

第 4 具蒙皮 NPC，约 0.98 m，22 骨（比成人多 `Toe.L/R`），坐在 `S02_D` 米色圆凳上。
资产来自外包交付的 `child_poseable_v002.glb`（121,604 顶点、`COLOR_0` 是 **u16 VEC4** 顶点色，
无贴图、自包含），烘焙走受光轨：

```
python tools/bake_rig.py --id child_01 --glb <交付>.glb \
  --neutral data/rig/neutral_child.json --spacing 0.009 --lit \
  --out data/rig/child_01_lit.bin \
  --skin-out data/rig/child_01_lit.skin.bin --rig-out data/rig/child_01_lit.rig.json
```

**四个非显然的点**（都是踩过才知道的）：

1. `neutral_child.json` 是**空对象**。这份模型交付时就是低 A-pose（上臂下垂约 20°），
   成人那份 `neutral.json` 会把 `UpperArm` 再转 74°，套上去手臂直接折进身体。
2. **坐 0.30 m 凳子时脚是悬空的**，不能按"脚踩地"设 `ankleZ`。幼童腿全长 0.367 m，
   髋在 0.36、凳面 0.30 → 脚踝自然落在 0.19 m 高（离地 12 cm 左右晃着）。
   一开始按踩地设 `ankleZ=0.063`，腿被迫伸直，看起来像站着 —— 这是最容易搞错的一处。
   定稿是 `ankleZ: 0.115`（比自然位置再低一点，膝盖有一点弯，读起来才像"坐着晃腿"）。
3. `at` 是**脚底**（模型原点），骨盆在模型空间 `(0, hipBack, seatH)`、y 是"后"，
   所以 `at = 凳心 + 朝玩家方向 × hipBack`。写成"凳心 + 0.28"（成人数据约定）会让骨盆离开凳面。
4. 影子胶囊半径按体型自动缩：`proxy-shadow._scale()` 用**绑定姿势几何包围盒的 z 高度 / 1.76**，
   成人落在 ±6% 的中性带里返回**精确 1.0**（保证现有观感一像素不变），幼童 0.979 → k≈0.55；
   `props.json` 里用 `"shadowScale": 0.5` 显式盖掉（数据优先，改体型不用重烘 bin）。

**三个动作**（`props.motion.params.sequence`，面板上叫「动作标识」）：
`发呆 12 s → 吃手指 9 s → 发呆 12 s → 四处张望 10 s`，43 s 一轮。
段与段之间有 0.35 s 的手/头**目标点插值**（`SitMotion._stepSequence`），不是瞬移。
坐着的人速度为 0，所以残影不会出（这是设计上顺带好处）。

手部最终定稿（2026-11-19 用户调参）：

| 参数 | 值 | 作用 |
|---|---|---|
| `fingerHand` | `L` | **左手**吃手（右手全程自然放着，两只手同时动会像在鼓掌） |
| `restThigh` / `restThighUp` / `restThighFwd` / `restThighSide` | 0.95 / 0.05 / 0.08 / 0.1 | 发呆与张望时两只手都放在大腿上，不再悬在胸前 |
| `elbowBend` | 20 | IK 之后再折一个肘角（度）。0 = 完全照 IK 解，这时手放大腿是一条直线，看着像断的 |
| `shadowScale` | 0.5 | 影子胶囊半径 + 脚底暗斑都按它缩 |

调这块用 `?tune=child`（会**自动带上** `?mhud=child` 的动作状态标识 —— 调朝向和光的时候
本来就得同时看见他此刻在演什么；`?mhud=child` 也可以单独开，只挂标识不起面板）。

⚠ **影子预算是硬上限。** 2026-11-19 把 NPC 通道从 4 抬到 **7**（留 3 具余量）、静物 OBB 从 16 抬到 **24**，
并且把"撞上上限"从**静默丢弃**改成**响一次 warn** —— 以前多出来的那个物件会无声地没有影子，排查极费劲。
2026-11-20 接入灰外套小伙（周）时又抬了一档：场上已经是 **11 具蒙皮 NPC**，8 早就满了 ——
按 id 字典序排在后面的 `npc_winter_jacket` / `npc_yellow_jacket` **一直在没影子的状态**，
这次一并修好（预算 12，留 1 具余量）。

| 通道 | 宏 | 上限 | 2026-11-20 实测（11 具 NPC） | 撞上会怎样 |
|---|---|---|---|---|
| NPC（每具一个包围球） | `MAX_SH_NPC` | **12** | 9–10 | 第 13 具不投（按 id 稳定排序，被挤掉的是字典序靠后的） |
| 骨头胶囊（每具 10 个 + 伞面 + 余量 = 12 槽） | `MAX_SHADOW` | **144** | 91 | 内层循环按 `SHADOW_STRIDE` 截断 |
| 贴地暗斑（每具一个） | `MAX_SH_POOL` | **24** | 9 | 多出来的 NPC 没有脚底暗斑（影子还在，只是不"坐"在地上） |
| 静物 OBB | `MAX_SH_OBB` | **24** | 18 | 超出的静物完全没有影子 |

（"9–10"是因为实测那一刻有 1 具还没淡入；满员 11 具里老板写了 `shadow: 0`，所以上限需求是 10。）
抬到 12 之后帧数没往下掉：同一机位反复测都在 200–240 fps 区间（抬之前也是这个区间）——
着色器里每具的循环按它**实际有几个胶囊**提前 break，抬上限只是多几次空转。

撞上时的**三道提示**（都只响一次，不会刷屏）：

1. 控制台 `[shadow] NPC 影子上限 N 具，超出的被跳过：<id, id>`（静物同理）；
2. `__act2.shadow.stats().dropped` 里列出被丢掉的具体 id；
3. `?tune=shadow` 面板顶部那行会从「预算 人 4/7 …」变成红色的「⚠ 超预算被丢：…」。

- 15 件可见静物里只有 15 个进着色器：`BUS` 被「承接面高度」闸门（`bottomH < −0.5`）剔掉了 ——
  它跑在后街，那条路面比 `h=0` 平面低 1.25 m，属于正常现象，不是漏算。
- 抬 NPC 上限要**同时**改 `MAX_SH_NPC` 和 `MAX_SHADOW`（= `MAX_SH_NPC × SHADOW_STRIDE`），
  `SHADOW_STRIDE` 现在是 12（10 根骨头 + 撑伞那具的伞面 + 余量）。只抬一个会变成"有 slot 没胶囊"或反过来。
- `MAX_VERTEX_UNIFORM_VECTORS` 实测 4095（`stage` 启动时会低于 512 就 warn 一次）：
  70 胶囊 + 24 OBB 大约吃 320 组，仍在预算内，但这是**桌面**的数字，别指望低端集显。

### 幼童的实时覆盖（`scene/child-rig.js`）

朝向 / 坐高 / 手 / 光值 / 影子倍率的实现都在这个模块里，`main.js` 只做一次注入：

```js
const child = makeChildRig({ layout, stoolPos, getLook: () => look });
```

仍是 getter 的原因和摆位器一样（`look` 是 const 且在更靠后的行才初始化）。

这两条**必须守住**（模块头也写了一遍）：

1. **锚点是屁股，不是脚。** 骨架里骨盆在模型空间 `(0, hipBack, seatH)`、模型原点在脚底，
   所以"改朝向"如果只动 `uBasis`，转的是脚那个点、屁股会绕圈跑。做法是反的：先把骨盆钉在
   座面正上方，再由它反推模型原点写回 `at/origin` ⇒ 转朝向绕屁股转、改脚时脚动屁股不动。
2. **受光 uniform 写一次就生效。** NPC 的 `shadowReceive=false`，`stage` 每帧不会覆盖
   `uLitGain / uLDir / uLEnv / uLSheen`；静物那条路是每帧按 `litProp` 覆盖的，两者互不影响。

面板读数怎么用：`?tune=child` 里的「屁股↔凳心」水平距离应恒为 0（真的坐在上面）、
高度应等于座面 + 厚度（0.36 = 0.30 + 0.06）；「肘角」180° 是完全伸直 —— 手放大腿时 IK
会把手臂解成一条直线，用 `elbowBend` 才折得回来。


### 会走的 NPC：按位置实时算的环境光（`gfx/litfield.js`）

**问题**（2026-11-21，奶奶引入时暴露）：受光轨里环境项 `uLEnv` 是**建材质时写一次**的常量，
来源是 props 的 `litAmb`；而 11 具蒙皮 NPC 一条 `litAmb` 都没写 ⇒ `uLEnv` 恒等于 0，
"周围一片的反弹光"这一项对 NPC 根本不存在。站着不动的看不出来（他们都在灶台亮区，
key/sign 够用），但一个要走 5 米、从暗巷走进灯下的人就藏不住了 —— 她在暗处和灯下一样亮。

**做法**（不烘、按位置实时算）：

```
env(p) = 灶台暖弹 × 1/(1+(d/R)²)  +  招牌天光 × 1/(1+(d/Rs)²)
```

`d` = 到 `RIG.practical.position` 的世界距离，颜色/强度全部取自 `lightrig.js` 的实测 rig
（换 `?rig=old` 时这里跟着换），衰减形状和着色器里的 `uLPracF` 同族。逐帧在
`stage.applyUniforms` 里算（一具一次，成本可忽略），并顺带写半球（`uLEnvUp/Down/uLHem`）、
水平方向性（`uLEnvAzK`）和**接触暗部**（`uLGndK/uLGndR`，着色器里按逐点离地高度压环境项）。
接触暗部是"她站在地上/坐在凳子上"的关键线索：不压的话脚和屁股下面永远是亮的。

怎么开：

| 位置 | 写什么 |
|---|---|
| `props.json` 那一具 | `"litLive": true`（吃 `CONFIG.litLive`）或 `"litLive": {…}`（逐件覆盖，缺键从全局补） |
| 全局默认 | `CONFIG.litLive`（`?tune=lit` 最下面一组，拖了立刻生效 —— 逐件覆盖用的是 `Object.create` 挂在它上面，所以全局改了那一具也跟着变） |
| 关掉（A/B） | 面板上的「启用」取消，或 `pts.userData.litCfg.on = false`（会把 env/半球/接触暗部/高光**一起**回退） |

实测（奶奶座位，`fa-off` vs `fa-on`，同机位逐区域平均亮度）：胸 +8.7% / 髋 +8.7% /
小腿 +3.1%（下半身同时被接触暗部压着，所以低于上半身）。她沿路线走一遍时环境值
0.256 → 0.29（+13%）—— 她的路基本是**平行**店面前排走的、离灶台恒在 4.7–5.5 m，
所以这条路线上的位置差异本来就不大；真要更大的"走进灯里"的感觉，改 `lampRange` 或
给 `litLive` 加逐段数据，不要动 key/sign（那两项是全场统一的，动了她就不合群了）。

★ 目前只有奶奶开了（`props.json`）；其余 10 具仍是 `uLEnv = 0` 的老样子 ——
要一起开就把 `litLive: true` 加上去，代码一行不用改。


### 卫衣小伙（`npc_hoodie`）· 闲站 + 掏手机

第 7 具蒙皮 NPC（1.70 m / 20 骨 / 13 mm = 15,182 点 / 受光轨）。站在阿姨擦抹布的摊位旁边，
背对街、面朝摊位发呆；两段行为轮播：

```
双手插兜发呆 12 s  →  左手掏出手机、低头看 14 s  （右手全程留在兜里）
```

资产来源 `hoodie_character_work/delivery/act2_hoodie/hoodie_act2_color0_v002.glb`
（COLOR_0 = u16 VEC4，77,019 顶点全带色；GLB 是 Y-up，`glb_pose.py` 转成我们的 Z-up / 面朝 −Y）。
烘焙**必须**用随附的 `neutral_rest.json`（空表）—— 他自己的绑定姿势就是低 A-pose，
用成人那份 `neutral.json` 会再转 74°，手直接压到胯下。

四个非显然的点：

1. **新骨架不能照抄老动作，但也不用重写动作代码。** 他这 20 根骨的**命名和父子级**与现役角色
   完全一致，但**静置朝向（roll）**是按这个角色重布的（我量过：躯干差 0.6–10°、肩 96°、上臂 89°、上腿 180°）。
   所以 `sk.rotate(bone, 局部轴, …)` 那套会摆到别处去；而 `rotateWorld()`（模型空间轴）+ IK 目标点是
   **roll 无关**的 —— `loiter.js` 全程只用这两样，换骨架直接能跑。
2. **插兜不是"手垂下来"，是把手钉在兜里。** 目标点 = 胸腔 + 前 14.5 cm + 下 29 cm，
   跟着呼吸/前倾一起走；卫衣的袋鼠兜正好在那儿。用 `solveArm` 把手腕解到那个点，
   手就"陷"进兜里，读起来才是插兜。**定稿收得更里**（前 0.075 / 外 0.10）：手腕落在兜口、
   手背被衣服前片挡住，比伸到 14.5 cm 更像真插兜 —— 见下面的定稿参数。
3. **手机是独立的一小块点云**（`scene/handprop.js`），不是烘进网格的挂件：
   他"掏出来 / 收回去"需要手机能消失，蒙在网格里做不到。朝向锁在**模型空间**
   （`space: 'model'`）而不是手骨空间：屏幕该朝哪儿取决于"举在胸口看"，和手腕 roll 无关。
   位姿在 props.json 的 `handProp` 里调（offset 米 / euler 度）。
4. **影子槽位跟着抬了一档**：`MAX_SH_NPC` 7→**8**、`MAX_SHADOW` 70→**96**（stride 仍是 12）。
   他是第 7 具投影，当时的 7 已经**正好卡满**——多出来的那具会静默没有影子。
   （2026-11-20 接入灰外套小伙时人数到了 11，这一档又抬到 12 / 144，见下面「影子预算」那张表。）

摆位用 **`?tune=npcplace`**（下拉选「卫衣小伙」，或者直接 `?tune=npcplace&npc=npc_hoodie`）：
拖 u/v、拖朝向、点[对准它]，导出后把 `at` / `yaw` 抄回 props.json。
选过谁会被记住（`localStorage: act2.npcPlace.sel`），下次打开就是他那套旋钮 ——
以前默认**写死**阿姨，于是每次进来看到的都是"擦柜台 / 发呆 / 看客人"，很像"改成卫衣没生效"。

**定稿（2026-11-20，用户从面板导出的那套）**：`at [7.6477, 1.2253, −0.2264] / yaw 20°`，
loiter 十个参数 `pocketFwd 0.075 · pocketUp −0.255 · pocketSide 0.10 · phoneFwd 0.27 ·
phoneUp −0.09 · phoneSide 0.06 · headDown 6 · phoneDown 30 · phoneTurn 5 · lean 3`，
轮播仍是 12 s / 14 s。两点别被误导：

- 面板里的 `u 0.245 / v −1.155 / z −0.02` 是**相对占位点 `[7.0, 1.078, 0.75]` 的增量**，
  抄进 props 的 `at` 已经是算好的世界坐标 —— 别再拿 u/v 重算一遍（会叠加两次）。
- 脚底离地 **−0.02 m**：他故意把人压了 2 cm 让脚踩实，所以摆位台会显示「⚠ 不在地面」，
  这是预期状态，不是摆歪了。
- props.json 的内容变了 → 缓存版本跟着变，**第一次刷新会把 38 MB 点云重下一遍**（之后照常命中缓存）。

### 橙袄姑娘（`npc_orange_coat`）· 站在蓝袄小伙左手边 · 双手插兜

1.60 m / 20 骨 / 受光轨 / **10 mm = 23,915 点**（478 KB）。GLB 在仓库外：
`orange_coat_character_work/delivery/act2_orange_coat/orange_coat_act2_color0_v001.glb`
（88,133 顶点 / 156,811 三角 / `COLOR_0` = **线性** u16 VEC4 / 无内嵌贴图 / 低 A-pose，上臂离竖直 23°）。
重烘一条命令（其余参数在 `data/npc_bake.json` 的 `npc_orange_coat` 条目里）：

```
python tools/bake_rig.py --id npc_orange_coat \
  --glb "E:/Grade2/竞赛/零杯/orange_coat_character_work/delivery/act2_orange_coat/orange_coat_act2_color0_v001.glb" \
  --spacing 0.01 --lit \
  --out data/rig/npc_orange_coat_lit.bin \
  --skin-out data/rig/npc_orange_coat_lit.skin.bin \
  --rig-out data/rig/npc_orange_coat_lit.rig.json
```

三件必带（已经写进 npc_bake.json，只记 `--id` + `--glb` 就不会漏）：

- `neutral = rig/neutral_apose.json`（空表）—— GLB 自己就是低 A-pose，套成人 `neutral.json` 会把手再转 74°；
- `vcLinear2srgb: true` —— `COLOR_0` 是线性 u16，不转会**整体暗 2 倍**；
- `height: 1.6` —— GLB 天生 1.600 m（不像乐谦 0.977 / 奶奶 0.9806 那种"单位不是米"的坑），写死一遍防以后重导出换单位。

**这个资产的验收数据**（2026-11-21）：交付件就是这条管线的产物 —— 我另跑了一次**不带 height**
的（借别的 id，`--spacing 0.01 --lit`），产物与交付方的 `color0_10mm.bin` / `.skin.bin`
**SHA-256 逐字节一致**；本条目加了 `height: 1.6` 做精确定高，重烘是 **23,915 点**（差 5 个采样点，
肉眼无差）。`COLOR_0` 烘法与"原贴图烘法"逐点对齐（|ΔRGB| mean 0.91/255，p95 4.0，无系统偏置）；
法线 \|n\| = 1.0000、径向朝外 77%（躯干 83%），比包子阿姨（70%）还干净；蒙皮权重和恒 255、≤4 骨、
脚部主导骨 100%、头部 99.9%；重复位置只 0.05%（单层薄壳，没有内衬双打）；两脚 min z 0.0000 / 0.0004，
脚尖朝 −y（围巾 mean y −0.143）→ 坐标系和脚底都对。⚠ 交付 GLB 里还躺着一个 42 顶点的 icosphere
（「棱角球」，原点处 2 m 直径、无材质）：`bake_rig` 只取带 skin 的那一张网格，不会带进来 —— 上面的
"逐字节一致"就是这么验的。

**位置**：`at` 是**暂定占位** = 蓝袄小伙脚下 + 屏幕左 0.75 m（水平，实测脚底离地 0.000，
最近的东西就是他，0.75 m，其余 0.9 m 内没有别的物件）。用户待会自己摆：

```
?tune=npcplace&npc=npc_orange_coat      ← 直接选中她，下拉框里叫「橙袄姑娘」
```

**动作**：`loiter`，但 sequence **只留插兜一段**（`[["pocket", 24]]`）。她的 `phone` 段要举手机，
而这条没有 `handProp` —— 切进 phone 会举着一只空手。要开就在 **props 的 sequence 里加一段
`["phone", 14]`**（摆位台的「轮播节奏」只列**已经存在**的段，创建不出来），同时给这条补一个
`handProp`（照抄 `npc_hoodie` 的 `attach/euler` 再按她的手调）。插兜点沿用卫衣小伙定稿的那组
（前 0.075 / 下 0.255 / 外 0.1）：她的肩→腕 0.4707 m，目标离肩 0.381 m，余量 8 cm，够得着。

**光照**：她是全场**最亮也最饱和**的一个 —— 袄 mean RGB (216,137,38)、亮部饱和 0.52
（现有 NPC 0.08–0.30）、整体 p50 66（阿姨 27.6 / 奶奶 35 / 周 59）。夜里她会很跳；
嫌抢戏就给 props 那条加 `"litGain": 0.85`（饺子盘就是这么压的），**不用重烘**。

### 灰外套小伙（`npc_zhou`）· 坐 S02_C，`seat` 动作：语音输入 / 低头看手机

第 11 具蒙皮 NPC（20 骨 / 85,902 顶点 / 171,840 三角 / `COLOR_0` = u16 VEC4 / 无贴图）。
GLB 在**仓库外**：`E:/Grade2/竞赛/零杯/zhou_character_work/delivery/act2_zhou/zhou_act2_color0_v001.glb`。
重烘就一条命令（其余参数在 `data/npc_bake.json` 的 `npc_zhou` 条目里）：

```
python tools/bake_rig.py --id npc_zhou \
  --glb <上面那个 glb> --neutral <同目录 neutral_rest.json> --lit \
  --out data/rig/npc_zhou_lit.bin --skin-out data/rig/npc_zhou_lit.skin.bin \
  --rig-out data/rig/npc_zhou_lit.rig.json
```

**比例是烘的时候修的**（交付模型髋/身高 46.7%，比卫衣小伙矮 4.3 pp，读成"壮实"）。为此给
`bake_rig.py` 加了两个**通用**旋钮，写进 `npc_bake.json` 的实例条目后重烘自动生效：

| 旋钮 | 作用 | 为什么必须这样 |
|---|---|---|
| `height: 1.68`（`--height`） | 把**最终身高**钉到米数，工具自己算缩放 | 比 `--scale 1.6324` 好记，而且是在拉伸**之后**量的，写多少就是多少 |
| `legStretch: {k: 1.12, band: [0.37, 0.51]}`（`--leg-stretch` / `--stretch-band`） | 只沿 z 把腿拉长 12%：脚底不动、过渡带（占身高的 37%–51%）用 smoothstep 收口、躯干整体上移 | 均匀缩放改不了比例；过渡带正好藏在衣摆下；骨头的 z 走同一映射，`ibm` 由 `Mn` 反算 ⇒ **中立姿势逐点不变**，不会被预变形 |

修完：髋 **46.7% → 49.4%**、踝 0.105 m、身高 1.68 m、脚底 z≈0。侧效应只有一个：鞋/脚踝那 6 cm
也跟着拉高 12%（约 7 mm），看不出来。

- 点云 **22,610 点 @10 mm**（受光轨，452 KB）。⚠ 交付里那份 `smoke_10mm_*.bin` 只有 8,053 点，
  等效间距其实约 17 mm —— 是对方跑的时候没吃到 10 mm，**以我们这条命令为准**。
- **坐在 S02_C 那把米色凳上**（原来那具粗糙的 `npc_sit_01` 已从这里撤掉）。位置用**椅子推导**：
  `"seat": { "id": "S02_C", "back": 0.36, "side": 0 }` → `layout._applySeatRef()` 算出 at；
  凳子在 `?tune=place` 里被拖动、或在 `?tune=npcplace` 里转他的朝向，屁股都自动留在凳面上
  （`scene/npc-place.js` 的 `seatAnchor()` 按新朝向重算锚点）。
- **两个状态**（用户口述，`seat` 的 `voice` / `phone` 两段轮播：**24 s / 16 s**）：
  ① 略前倾、左手把手机举到**脸边**、目视前方（语音输入）、右手搭腿；
  ② 略前倾、左手把手机放低到**胸前**、缓缓低头看屏幕、右手搭腿。
  两段共用同一条"左手举手机"链路（`phoneW` / 换段插值 / 肘弯 / 手翻），**只有目标点不同** ——
  所以换段时手是端着手机在两套目标点之间移动的，不会瞬移。
- **2026-11-20 第二轮的四条定稿**（都在面板上能改）：
  1. 语音段**手不上下晃**：`voiceSpeakAmp` / `voiceNod` 默认 **0**（第一版做了 6 mm 起伏，用户说不要）。
     呼吸感本来就自带 —— 手机目标挂在胸腔上，胸腔一起伏它就轻轻动 ≈ 1 mm。
  2. **放下手臂慢一点**：`handDownSmooth 1.6 s`（以前跟换段插值走 0.6 s，看着像手一下掉了）。
  3. **低头和放手同步**：`headLowSmooth` 也填 **1.6**、`headLowDelay` 填 **0**（以前是延后 1.0 s、
     用 1.2 s）—— 两条曲线从同一个段边界起算、同样长，读起来是「手机放下来的同时头也低下去」。
     实测采样：手机目标从 0.883 → 0.635 m 与低头 2.6° → 32° 在 1.6 s 内同时走完。
  4. **「手·肘角」**（`phoneElbow`，大臂与小臂的夹角，0 = 关）：两骨 IK 里肘角由**手到肩的距离**
     唯一决定，所以这根滑条实际是把手机目标沿「肩 → 手机」方向推到该角度对应的距离上，
     方向仍归「手机·往前/往外/上下」管。**它填的是解 IK 时的角，之后「手·肘弯」还会再折一次**
     ⇒ 实测 ≈ 填的值 − 肘弯。用户定稿 **`phoneElbow 92` + `elbowBend 14`** → 实测 **78°**
     （一开始不填时是 40°，手贴脸、肘很夹）。`debugState().elbowDeg` 是实测口径。
  5. **摆位与朝向**：`yaw 35`（和旁边那排一样面朝柜台），`at` 仍由 S02_C 推（`[4.9012, 1.1413, 0.142]`）。
  6. **语音段留了一点呼吸感**：`voiceSpeakAmp 0.005 m` / `voiceSpeakHz 0.3`（0.3 Hz 的极慢浮动，
     不是"说话抖动"），`voiceNod 0`。
- `seat.js` 为此新增了 **`voice` 变体**（只多了一条分支 + 九根旋钮，另外三具不排这一段就逐帧不变）：
  `voicePhoneFwd/Side/Up`（手机举到脸边的目标点）、`voiceHeadDown/Turn`、`voiceLean`、
  `voiceSpeakAmp/Hz` + `voiceNod`（说话时手和头的微小起伏，**默认 0**，见上面第 1 条）。
  面板上它和「手机·往前/往外/上下」是**两套并列的滑条**，各自管自己那一段。
- 腿部几何按用户要求「参考蓝袄小伙」抄的：`seatH 0.38 / hipBack 0.35 / footY −0.05 /
  footOut 0.2 / kneeOut 0.3`。唯一改了的是 `ankleZ 0.105` = **他自己**的踝高
  （蓝袄那双鞋是 0.065，直接抄会让脚陷进地里 4 cm）。
  **「腿·双脚外张」和「腿·膝盖外张」是两根独立滑条**，一根只挪脚、一根只掰膝，没有合并。
- 摆位：`?tune=npcplace&npc=npc_zhou`（下拉框里叫「灰外套小伙」）。
  最终 `at [4.9012, 1.1413, 0.142] / yaw 35` —— at 是由 S02_C 推出来的（凳子一动它自己跟），
  yaw 35 = 和旁边那排一样面朝柜台（从玩家席位看是他的侧后背影）。
- **明暗**：反照率 p50 68/255，和卫衣小伙（54）同档；但他上身是低反差灰白绒面，**背对灯火只剩轮廓**。
  要提亮就在 props 那条加 `"litGain": 1.15`（乘在受光结果上）或 `"ambLift": {...}`（暗面提亮），
  两者都是数据、不用改代码。
- 已知的两个小毛病（不影响接入）：GLB 层面喉结/领口有一处 **5 mm 的孔**（28 条边界边，被领子挡着）；
  第 40 帧"抬臂时袄子腰部下垂"的**形态键**不在点云里（`bake_rig.py` 不评估形态键）——
  实测静止姿势位移 0，只有抬臂那一帧外套两侧差 2.8 cm，所以别给他做举手的动作就不会露。

### 交互注册表 + 台词（`scene/interactions.js`）

「哪些东西能点、点了发生什么、NPC 说什么」全在这个模块里。它只管**注册**和**锚点跟着谁走**，
不碰状态机 —— 能不能吃面、什么时候能点【拿起手机】，由调用方传进去的回调决定（旧版的凝视走 `startGaze`）。

| 导出 | 负责 |
|---|---|
| `registerTableInteractions` | 碗 / 蒸汽 / 纸巾盒 / 料碟（返回 `paperBurst` / `saucerFx` 两个特效给 loop 驱动） |
| `makeNpcTalk` | 读台词、给"有台词的蒙皮 NPC"注册交互、每帧把锚点拉到人身上、驱动气泡淡入淡出 |
| `registerChargeInteractions` | 充电宝 / 手机（现在默认停用，`CONFIG.charge.enabled` / `.pickup` 打开即恢复） |
| `runDialogueTest` | `?dlgTest=<id>`：给该 NPC 播三条示例台词 |

**台词数据怎么填、优先级、以及"为什么不再按 `npc_` 前缀注册"** 见上面的
「NPC 台词的接口（只留口，不写词）」，这里只补模块这一侧的三条：

- **注册条件是 `rec.isRig`**（蒙皮 NPC），不看 id 前缀；
- **锚点每帧都要重算，且必须在 `interact.update()` 之前。** `interact.register` 会把 anchor clone 一份冻住，
  走路 NPC 走出 10 m 后焦点锥还留在出生点 —— 表现是"看着空地也亮白框、看着人反而不亮"；
- 调试句柄 `window.__talk`：`__talk.label.say(['一句话'], 锚点)` 手动试台词、`__talk.followers` 看有几具在跟。

#### 准心判定：锚点在哪、圈有多大（2026-11-22 定稿）

判定只有一条式子（`scene/interact.js` 的 `Interactables.update`）：

```
亮 ⟺ 视线方向(fwd) 与「眼 → 该件的 anchor」的夹角 ≤ 该件的 angle（度）
```

`fwd` 就是屏幕正中心（外壳的 `#cursor` 是 22 px 的圈、`margin:-11px` 精确居中，和相机轴同一条线）。
所以命中区在屏幕上是**一个圆**：半径 = `focal · tan(angle)`，1280×720 / fov 50 时 `focal = 772 px`。

| 阈值 | 屏幕半径 | 用在哪 |
|---|---|---|
| 8° | **108 px** | 碗 / 纸巾盒 / 料碟 |
| 10° | 136 px | 充电宝 / 手机 |
| 12° | **164 px** | NPC（台词 + 聆听） |
| 7° | 95 px | 灶口蒸汽 |

**这个圈比物件本身大得多**（碗在 720p 只有 104 px 高），所以"圆心在哪"几乎决定了手感：

- **桌面三件**：anchor = 点云包围盒**中心**，偏移量在 `CONFIG.aim`（`bowl 0.047 / tissue 0.043 / saucer 0.006`）。
  ⚠ 这是**唯一**一处：`scene/interactions.js` 注册时读它，`main.js` 的 `refreshAnchors()`（调参台拖滑条
  重钉锚点）也读它。2026-11-22 之前这两处各抄了一遍 `0.09/0.07/0.03`，圆心挂在碗沿上 ——
  表现是"瞄到碗上方一整碗的空气也亮、往下 14 px 就掉出去"（导演原话："准心并没有对准他，反而偏高"）。
- **NPC**：高度按人算，读骨架里的 Head（瞄准 = 头骨 + 0.07 m，台词 = 头骨 + 0.15 m），代码 `core/npc-aim.js`。
  写死常数时，坐着的孩子（头骨 0.71 m）判定圈整个飘在他头顶 0.44 m 处 —— 盯着脸看反而不亮。
- 换资产（重新烘点云）要重量一次 `CONFIG.aim`：圆心偏 1 cm，屏幕上就偏 ~11 px。

#### 可交互提示框：贴在物件下方、缓慢跟随（2026-11-22 第二版）

`#prompt`（宋体 + 1px 边框那行字，`index.html`）原来用 CSS 钉在**屏幕底部 16%**，
与物件完全无关 —— 导演报"充电宝在左上半屏、【充 电】却在右下角"。
现在的规则是**跟物件，但慢慢地跟**（`main.placePrompt()`，每帧一次）：

- **位置 = 物件屏幕外接框的「下沿」+ 14 px**。外接框来自 `Interactables.screenBounds()`：
  它把**点云自己的采样点**（每具几何第一次用到时等距缓存最多 1024 个）投到屏幕上取上下左右沿。
  ⚠ 2026-11-22 之前投的是 `geometry.boundingBox` 的 8 个角 —— 对扁的东西这是错的：碗是个
  0.20×0.10×0.20 的盘，盒子里有 6 个角落在**空气**里（min-y 配 max-z 这种组合不存在），
  投出来比碗大一倍（实测 461 px vs 真实的 252 px），提示框于是挂在碗下方 100 多 px 的空桌上。
  换成投点云后 `screenBounds` 的上下沿与真实点范围只差 1 px；
- **缓慢移动**：真正画出来的位置每帧朝目标做指数插值（`PROMPT_TAU = 0.22 s`，帧率无关），
  镜头一转字是飘过去的；第一次出现 / 换了一件东西（目标跳 > 260 px）直接到位，不从别处飞过来；
- **淡入淡出**：`#prompt` 的 opacity 过渡 0.55 s；隐藏期间不做插值，
  所以下次出现是从正确位置淡进来，不会先闪一下老位置；
- 横向夹在视口里、纵向不许压到底部那行"点击画面锁定视角"（`PROMPT_BOTTOM_SAFE = 64 px`）；
- 尺寸：**22 px 宋体 / 14×34 内边距 / 边框 .26 + 外发光**（实测框 141×65；第一版 102×48）。

外壳那条路径（`shell.js` 的 `emitFocusPrompt`）也读 `anchors()[].screenBox`，
没有 `screenBox`（第一幕 / 第三幕）就退回旧口径"锚点上方 30 px"。
`?prompt=0` 仍然整块关掉（外壳接管字幕时用）。



`View.basis()` 的 `fwd = (sin y·cos p, −sin p, cos y·cos p)` —— 俯仰是绕**世界 Y** 转的；
而本场景的点云是斜的（`UP` 与世界 −Y 差 **7.19°**）。旧的 `bearingTo()` 却用 `d·UP` 量仰角，
于是 `basis(bearingTo(p))` **并不指向 p**：对准桌面时偏 3.9°，朝向正对倾斜方向时偏满 7.2°。

- 玩家感觉不到：鼠标 → `look` → `view.pitch` → `basis` 是一条闭环，**瞄准和高亮判定都是自洽的**；
- 偏的是**反推朝向**的那几处：视角限制的圆心（`story._centerFor`）、`director` 的 `aim`/`dolly`、
  `?phoneClose`、调参台的[圆心=当前朝向]。以前"圆心对准面碗"其实差了半个头，软边界也跟着歪。
- 现在 `bearingTo` 是 `basis` 的**严格逆运算**，数学都在 `src/gfx/view-math.js`（纯 JS、不 import three），
  浏览器里的 `View` 和无头剧情台的 `View` 都调它 —— 以前是两份手抄的拷贝，注释写着"改了一个记得同步另一个"。
  `test/view-math.test.mjs` 用 1152 个方向逐点验证往返误差为 0，并把"旧公式偏多少"钉成断言。


### 奶奶（`npc_grandma`）· 整场坐在孩子旁边（2026-11-21 定稿：走路全部取消）

第 11 具蒙皮 NPC（1.65 m / 22 骨含 Toe.L/R / 11 mm = **18,055 点** / 受光轨）。
模型来自 GPT 交付的 `grandmother_poseable_v005.glb`（Tripo 网格 + 内嵌 2048² 贴图，无 `COLOR_0`），
`bake_rig.py` 直接读内嵌贴图烘（和阿姨同一条 `_mat_texture` → mip2 通道）。

**这一条最容易踩的坑：资产原始单位只有 0.9806 m**（Tripo 原样，和乐谦同一类）。
98 cm 的奶奶站在 1.72 m 的阿姨旁边会立刻穿帮。修法不是改模型，而是烘焙参数：

```bash
# data/npc_bake.json 的 npc_grandma 里已经写好 height/neutral/spacing，所以只要 --id 和 --glb
python tools/bake_rig.py --id npc_grandma \
    --glb .../grandmother_poseable_v005.glb \
    --out data/rig/npc_grandma_lit.bin \
    --skin-out data/rig/npc_grandma_lit.skin.bin \
    --rig-out data/rig/npc_grandma_lit.rig.json --lit
```

`--height` 在**采样之前**缩放（`bake_rig.py:505`），所以点数、`ankleZ`、腿长会一起按最终身高重算：
落地实测 `Hips z 0.8002` / `ankleZ 0.1171` / 腿长（髋→踝）0.685 / 身高 1.649。
`neutral` 必须是 `neutral_apose.json`（空表）—— GLB 自己就是 A-pose（上臂离竖直 17.5°），
套成人 `neutral.json` 会把手臂再转 74° 折进身体。

**坐在 0.30 m 米色圆凳上的坐姿（用 `seat` 实测过一轮，参数可直接抄）：**

| 量 | 值 | 说明 |
|---|---|---|
| `seatH` | 0.38 | 髋关节离地 = 凳面 0.30 + 0.08（和旁边四个成人一致） |
| `hipBack` | 0.35 | 模型原点（脚底）在凳心正前方 0.35 m，髋正好落在凳心 |
| `ankleZ` | 0.1166 | 她自己的踝高（= rig 的 0.1171，差 0.5 mm 是 IK 收敛）→ 鞋底 delta 0，贴地 |
| `ankleY` | 0.20 | 脚在髋前面 0.15 m（模型 y 正 = 后） |
| 膝 | z 0.358 | 大腿近水平（髋 0.38 → 膝 0.358），小腿向后斜下约 40° |
| 头顶 | ≈ 1.21 m | 坐高（站姿 1.65） |

换 0.45 m 的粉色凳子时：`seatH 0.53`、屈膝从 79.5° 张开到 104.6°（脚仍然贴地）。

两个已知限制：抬臂超过 35–40° 时腋下会成「蝙蝠翼」（袖子与衣身是同一个曲面，没有布料解算，
GPT 这轮只收拢了 ~0.9% 身高）；贴图自带烘焙阴影，接进受光轨后偏暗就用 `litGain` 单独压。

**动作（`src/rig/motions/grandma.js`，2026-11-21 重写）**

用户原话：「做不出来算了，把之前奶奶的所有走路全部取消；奶奶一直坐在旁边的凳子，不要面朝孩子，
整体面朝店面，角度微微向孩子倾斜」。所以这条 motion 里**没有位移**：走路 / 让行排点 / 收步 /
转身 / 坐下过渡全部删掉，只剩「坐着」和「那一套抚摸」。

| 状态 | 内容 | 关键实现 |
|---|---|---|
| `seated`（整场） | 两个变体轮播：① **略微前倾 + 双手搭腿发呆** 9 s；② **略微前倾 + 扭头环顾**（+32° 看孩子那侧 → −30° 看街那侧 → 回正，每个角停 1.6 s） | 环顾是**关键帧表**（`gazeKeys`），整段时长由它自己算；两个变体的差别只在头上，所以不需要"两套姿势互相淡化"，不会有换段跳变 |
| `patTurn` | 听完孩子那段之后：扭头看他（+42°，胸口再带 8°） | 0.6 s；头/前倾/手三条权重各走各的曲线 |
| `patReach` | 左手从他背后**绕过去** | 0.8 s；二次贝塞尔路径，控制点往外/往前鼓 0.12 m —— 直线插值会让手从自己大腿里穿过去 |
| `patStroke` | 在后背上**上下抚摸两次**（0.08 m × 2） | 手腕沿 `strokeTarget + strokeDown × u` 走，IK 逐帧跟 |
| `patBack` | 收手、头也回正 | 0.9 s；回正之后接着发呆 |

朝向 **yaw 360**（= 正对店面，店面 +z 是 0°）。2026-11-21 第四版是 348°（再朝孩子那侧偏 12°、
"身子朝店、略略侧过去"），第五版按用户在摆位台里拖出来的值改成 360°，那 12° 的侧身就不做了。

**为什么前倾不是"俯身"**：她坐在孩子的**侧面**，前倾是朝店面方向压、并不朝孩子 ——
够到他后背靠的是**把胳膊伸出去**（这也正是用户说的「伸出左手绕到后方」）。
`leanPat` 45° 时实测肩→手 **0.439 m** / 臂展 0.477 m（余量 3.8 cm），overshoot 0；
面板里现在写的是 **10°**（用户导出值），那个组合差 **12.6 cm** 够不到 —— 见下面「够不着」那节。

**抚摸的旋钮（2026-11-21 第五版：分成「贴在背上」和「绕行」两组）**

第一条先说清楚是怎么"摸到脸上"的：`strokeTarget` 是**手腕**的目标，手掌还从小臂那头
再往外出 **0.21 m**（Hand 骨的绑定长度）。目标原来在 0.74 m 高（≈ 他的下巴），
手掌自然就顶到脸上了。现在：

| 量 | 值 | 为什么 |
|---|---|---|
| `strokeTarget` | `[4.75, 0.762, −1.44]`（约 0.52 m 高） | 手腕压在"想摸的位置 − 一个手掌"，手掌落在他的后背上；同时放到他**背侧**，从正面看手是被他挡住的 |
| `leanPat` | 45° | 手臂要弯起来（实测肩→手 0.327 / 臂展 0.477，肘约 100°），肘才有行程可调 |
| `strokeLen` | 0.08 m | 一下的长度（`strokeDown` 的方向 × 这个长度） |
| `tgtUp` | 0 | 目标的活旋钮（世界 UP 方向，负 = 压低）。`strokeTarget` 是数组、不进滑条 |

**两组旋钮，别混**（用户 2026-11-21：「你只给了绕行过程中的极值，没给真正抚摸时手、肘的位置角度」）。
面板里就是照着这两段分的，中间有 `—— 抚摸·… ——` / `—— 绕行·… ——` 的分隔条：

① **抚摸：手已经贴在他背上、在滑的那一段**（`patStroke`，权重 w = 1）

| 旋钮 | 含义 | 状态行读数 |
|---|---|---|
| `strokeIn` | 手腕沿「她 → 他」的水平方向再压进多少（m；负 = 离开/悬空） | `肩→手` 会跟着变（压进去就更远） |
| `strokeSide` | 往**她的左手边**横移多少（m；负 = 往他头顶那侧） | — |
| `tgtUp` | 目标抬高（m） | `抚摸时手腕离地` |
| `strokeArmWrap` | **抚摸时**大臂与肩膀的水平夹角（度，**−130…130**，正 = 往身后、负 = 甩到身前） | `大臂环绕 x°` |
| `strokeElbowDrop` | **抚摸时**肘相对"肩→腕"的高度（m，负 = 压低） | `肘相对 −x cm` / `肘离地` |
| `patShoulder` | **大臂水平摆角**（水平面内，绕竖直轴转肩；正 = 往她的左手边 = 孩子那侧） | `大臂水平 x°`（0 = 正前 / ±180 = 正后） |
| `patElbow` | **小臂相对大臂的水平角**（枢轴在肘；正 = 往她的左手边折） | `小臂相对大臂 x°`（水平面内） |
| `handRollPat` | 手掌**绕小臂轴自转**（滚转） | — |
| `strokePalmBend` | 手腕**上下折**（俯仰）：让掌心贴平他的背 / 立起来 | — |
| `strokePalmTurn` | 手掌**绕竖轴转**（偏航）：掌心朝他的头侧 / 脚侧 | — |
| `strokeLen` / `strokeCount` / `strokeDownT` / `strokeUpT` | 一下多长 / 几下 / 往下多久 / 回位多久 | — |

② **绕行：手还在路上**（`patReach` 去、`patBack` 回，w 由 0 渐入/渐出）

| 旋钮 | 含义 | 状态行读数 |
|---|---|---|
| `arcOut / arcBack / arcDown` | 路径中间点往哪绕：她的左侧 / 身后 / 下方 —— "从后面下面绕过去"就是这三个 | — |
| `armWrap` | 路上大臂与肩膀的水平夹角（0 = 肘朝下外，**−130…130**） | `大臂环绕 x°` |
| `elbowDrop` | 路上肘相对"肩→腕"的高度（m，负 = 压低 = 从下面钻） | `肘相对 −x cm` |

两组的肘旋钮**分开存**，`_patPole()` 按 w 在两组之间插值 ⇒ 路上一个姿势、贴上背另一个姿势，
中间不会跳。手掌三维（滚转/俯仰/偏航）分别是 `handRollPat` / `strokePalmBend` / `strokePalmTurn`。

⚠ 两条几何限制（实测，别再往这个方向死拖）:

1. 手伸得远时，"肩→腕"轴基本朝前，肘只能在**垂直于这条轴的圆**上转（半径由臂长和距离定死）。
   所以肘能到的最"后"位置大约就是与肩平齐 —— 想让它真的绕到她身后，必须先把手臂弯起来
   （前倾多一点、或把目标拉近），肘的圆才变大。面板状态行报的 `大臂环绕` 就是这个实测角。
2. 两条肘旋钮会互相"吃"：`elbowDrop` 是沿竖直方向压，压到 ±0.95·h（h = 肘圆半径）就顶死，
   这时再转 `armWrap` 效果只剩一点（实测 `armWrap` 从 55 拖到 110，实测环绕角只从 −49° 到 −45°）。
   要两维都灵敏，先把手臂弯曲量（前倾 / 目标距离）调到合适的位置。

**收手是原路返回**：`patBack` 用同一条曲线（腿 → 身后偏下 → 后背）倒着走，不从身上穿回来。

**「⏸ 暂停」（调参台，2026-11-21 用户要求）**：面板「动作」组最上面、紧挨着「▶ 演一遍抚摸」的那一个勾。

它做的不是"把动画停掉"，而是 **`dt` 归零、姿势照常每帧重算**：

- 相位 / 抚摸进度 / 呼吸 / 重心全都不走了（`t`、`tPh`、`_strokeT` 冻结）；
- 但每一项姿态仍然是"当前参数算出来的"，所以**暂停之后拖旋钮照样看得见变化** ——
  想停在抚摸的某一帧上慢慢调手位、肘角、手掌朝向，就靠这个；
- 暂停中点「演一遍抚摸」无效（否则会卡在 patTurn 第 0 帧，看着像坏了）；
- ⚠ 它**不会写进导出**：注册表里那条带 `noExport: true`，`motionSnapshot()` 会跳过它 ——
  否则"暂停着导出 → 贴回 props → 一启动她就僵住"，而且看不出来为什么。

为什么必须这么实现：`RigInstance.update()` 每帧先 `sk.reset()` 再 `motion.apply()`，
所以"不摆姿势"等于每帧都被打回 A-pose。暂停只能靠"dt = 0 但照摆"。

**调参台的按钮（`type: 'button'`）**：`dev/tuner.js` 支持按钮条目，动作组里加一行就能起演
（`motion.triggerPat()` 是这次加的公开方法，演出中调用无效、演完自动回发呆）：

```js
{ type: 'button', label: '演一遍抚摸', run: (m) => m.triggerPat() },
```

**她坐的凳子 `S_grandma`**（白色小圆凳 0.30 m，复用 `S02_lit_ao.bin`，**不新增资产**）：

```
凳心 = (5.2667, 1.3798, −1.7327)   ← props 里 S_grandma.at（第五版：用户 u 0.02 / v −0.17 挪过 0.171 m）
她的 at = 凳心 + 朝前(yaw 360°) × hipBack 0.35 = (5.267, 1.3361, −1.3854)
```

净空（第五版）：到 `pink_stool_4` **0.60 m**、到 S02_D 凳心 0.61 m、到孩子 0.62 m。
她现在是 `"seat": { "id": "S_grandma", "back": 0.35 }` —— **凳子一动她就跟着动**
（`layout._applySeatRef`），props 里那条 `at` 只是快照，别手改。

⚠ **够不着是因为 `leanPat` 太小 + `strokeIn` 的方向，不是凳子**（2026-11-21 实测，别照上一版的猜测改）：
`leanPat 10°` 时肩→手 0.606 m；`leanPat 5°` + `strokeIn 0.2`（`strokeIn` 正 = 往**他的后背**压进，
也就是把目标推远）时 **0.794 m**，而臂展只有 0.477 m ⇒ 面板印「⚠ 还差 32 cm」，手掌停在他后背外面。
同一个人、同一个 `strokeTarget`，`leanPat 45°` + `strokeIn 0` 时是 **0.421 / 0.477**（overshoot 0）。
**沿 `u`（沿店面）挪凳子几乎没用**（实测沿 u 挪 13 cm，肩→手只从 0.606 变 0.609）；
真要靠位置解决，得沿 **v（朝柜台/远离玩家）** 逼近十几厘米。

⚠ **「够不着」还会让肘的两根旋钮看起来是坏的**：`solveArm` 里肘只能绕"肩→腕"轴转，
那个圆的半径 `h = √(L1² − a²)` 随手臂伸直而趋零。实测：
肩→手 0.794 m → **h = 2.4 cm**（拖 `strokeArmWrap` −80°→+80°，实测环绕角只动 3°）；
肩→手 0.421 m → **h = 11.4 cm**（同样 −80°→+80°，实测环绕角摆 **38°**）。
所以面板现在直接印「肘圆半径 x cm」，**< 6 cm 会跟着告警**：
想让肘旋钮好使，先把肩→手压到 ≤ 0.42 m（前倾更多、或把目标往她那边拉）。

**两个"水平面关节角"旋钮（`patShoulder` / `patElbow`，2026-11-21 用户要求）**：
上面那两根（`*ArmWrap`）是"肘在垂直于手臂的圆上转哪边"，这两根才是**关节本身的角度** ——
而且**两个角都在水平面里**（用户第一版拿到的是竖直平面里的抬/压角，当场纠正：
「我期待的参数是水平面里面的角度」）。做法：在 IK 解出姿势之后，把关节**绕竖直轴**再转一次
（枢轴分别是肩 / 肘，0 = 完全不动，所以不拖就不改变任何现有画面）：

| 旋钮 | 含义 | 实测（同一帧；基线：大臂水平 **68.8°**、小臂相对大臂 **0.7°**、离目标 6 cm、手腕离地 0.600 m） |
|---|---|---|
| `patShoulder` | 大臂在水平面里摆（正 = 往她的左手边 = 孩子那侧） | +40° ⇒ 大臂水平 68.8° → **108.8°**、小臂相对大臂不变、**手腕离地仍 0.600**（纯水平摆）、离目标 6 → **30 cm** |
| `patElbow` | 小臂相对大臂的水平折角（枢轴在肘） | +40° ⇒ 0.7° → **40.7°**；−40° ⇒ **−39.3°**（对称）；手腕离地仍 0.600、离目标 16 cm |
| 任意一根 | 转的是关节 ⇒ 手会离开 `strokeTarget` | 状态行印「⚠ 手腕离目标 xx cm」 |

旋钮转多少、实测角就变多少（+40 ⇒ +40.0 / +40.7），所以"拖到读数等于目标角"是准的。
抬/压（竖直平面）不在这两根里：用前倾 `leanPat`、`strokeElbowDrop`、`tgtUp`。

⚠ **教训（`sk.pos()` 不刷新 `world`）**：这两根旋钮第一次实现时"拖了完全没反应"，读数却一直是 170°。
原因是 `sk.rotateWorld()` 是「先 `update()` 再改四元数」，所以转完那一下 `sk.pos()` 读到的还是**转之前**
的矩阵。凡是"先转关节、紧接着量位置"的代码，量之前必须补一次 `sk.update()`
（`_measureArm` / `_measureAngles` 现在都补了）。别用"读数没变"去判断"旋钮没接上"。

⚠ 这个位置是第三版，前两版的原因记一下，省得下次又试一遍：

| 版本 | 做法 | 结果 |
|---|---|---|
| ① 原位置 | 离孩子 0.817 m（旧版"走过去"的落点） | 上臂 + 小臂只有 **0.477 m**，坐着怎么倾都够不到后背 |
| ② 正后方 | 沿"凳心 → 后背"挪近 0.30 / 0.36 m | 够到了（前倾要 46°+），但两个人的头在玩家视角里叠在一起，读起来不是"坐在旁边" |
| ③ **侧面（现在）** | 挪到 (5.16, −1.60)，前倾只需 18° | 并排坐的构图，肩一前压手就够到 |

**她什么时候开始摸**：`props.json` 里那一具写了

```json
"cue": { "when": "end", "onListen": "child-1" }
```

`when: "end"` = **听完那一刻**直接把 `inst.walkInAt` 写成当前时间（`src/rig/walk-in.js`）。
`when` 不写或写 `"plan"` 才是老那套「按街道让行排一个出发时刻」—— 现在场上没有走路进场的 NPC 了，
那套排点还留着（`traffic.js` / `grandma-timing.js` + `test/walk-in.test.mjs` 都在，以后要加"走过来的人"直接能用）。

调试：`__act2.walkIn.info()` 看登记与决策，`__act2.walkIn.start({slot:'child-1',dur:7})` + `.end(...)` 手动走一遍，
`inst.gmPatAt = inst.time` 直接起演（换一个时刻值就会再演一次）；
`inst.motion.debugState()` 给出当前状态 / 变体内进度 / 环顾角 / 前倾 / 够不到的米数 / 肩到手与臂长。
调参台：`?tune=npcplace&npc=npc_grandma`（「动作：坐着发呆 / 环顾 / 摸两下」那一组，**全部滑条逐帧读，改完立刻生效**）。

**位置驱动实时环境光**见上面「会走的 NPC」一节（她 `litLive: true`，只有她这一具有）。

### 2026-11-19 新接入的静物

| 物件 | id | 资产 | 关键点 |
|---|---|---|---|
| 粉色圆凳 ×4 | `pink_stool` … `pink_stool_4` | `pink_stool_lit.bin`（**同一份资产**复用四份摆位） | 运行时受光 + OBB 投影；摆位用 `?tune=pink`（选中谁调谁） |
| 一盘饺子 | `dumpling_plate` | `dumpling_plate_lit.bin` | 刻意做细：2.0 mm 采样 / `dotRatio` 1.2；**单独压暗** `litGain 0.8` |
| 绿色垃圾桶 | `bin_green` | `bin_green_lit.bin` | B 档 18 mm；喷塑哑光 `--rough 0.78` |
| 扫描绿桌 | `T01` | `T01_green_rt.bin`（309k 点 + 2048² 贴图） | **默认桌面**；`?table=old` 回退到上一版 |

几条踩过的：

- **绿桌是 Tripo 扫描件**（贴图 + 实时光影），不是手搓的几何。颗粒感一开始靠反照率做，会脏；
  改成 `--tex-bump` 把颗粒搬到**法线微扰**上，颜色才干净。定稿是 p1（反差 1.35、无 bump）。
- `?table=green` 从上线起就是坏的：它和默认白桌**同时在场、共面 z-fighting**。现在
  默认 = 扫描绿桌，`?table=old` = 上一版手搓绿桌，`?table=green` 只是它的旧别名（保留兼容）。
- **饺子要单独压暗**：它躺在一片提亮过的桌面上，用全局 `litProp.gain` 会整盘发白、看不出是饺子，
  所以 `props.json` 里给这一条单独的 `litGain: 0.8`。
- 垃圾桶是第一个用到**粗糙度**的静物资产：`bake_local_lit.py` 为此补了 `rough` / `metal` 通道
  （`--rough 0.78`），镜面高光才有"喷塑"那种散的感觉，而不是塑料。

### 静物光影（2026-11-19：AO / 半球环境 / 反弹光 / 点溅射阴影）
用户的第一轮反馈是"明暗区分不明显、暗面没有深浅、投影是一块圆斑"。三处对应改动：

1. **逐点 AO**（`tools/bake_ao.py` → bin 记录内 **offset 19**，0-based，即**第 20 个字节**）。
   点云自己做遮挡体：体素栅格 + 余弦加权半球射线。两个坑：
   * 射线必须**沿法线抬起 1.5 个体素**，否则薄壳自己挡自己（纯平面会算出 AO≈0.66，应为 1.0）；
   * 凹面（碗底）解析 AO 会低到 0.2，直接乘上去整件发黑 —— 烘的时候有 **0.45 的下限**。
   格式**不涨字节**：还是 20 B/点 —— 把原来那 2 个字节（rough, metal）挤进 1 个
（高 6 位 rough、低 2 位 metal），腾出来的那个给 AO；`props.json` 里写 `"ao": 1` 区分
这两种 20 B 布局。老 bin 没有这个字段，仍然按 (rough, metal) 原样解释 —— 逐字节不变。

   **字节口径（以 `scene/layout.js` 的读取代码为准，别再数错）**：一条记录 20 B，下标 0–19；
   `offset 18`（第 19 个字节）= `rough6 << 2 | metal2`，`offset 19`（第 20 个字节）= **AO u8**
   （`aoBuf[i] = u8[o + 19]`）。烘的时候 `tools/bake_ao.py` 也是 `out[:, 19] = ao`
   （`REC_IN = REC_OUT = 20`）。⚠ 两个代码文件里都有**历史笔误**：
   `layout.js` 头注释写"第 21 字节（AO）"（记录只有 20 B，没有第 21 个字节），
   `bake_ao.py` 文档串写"输出 21 B"（实际 `REC_OUT = 20`，不涨字节）。
   这些是注释错误、不影响运行；**以本段和读取代码为准**。
2. **半球环境 + 桌面反弹光**。环境项从"一整块常量 `uLEnv`"变成
   `mix(down, up, 0.5+0.5·N·up) × AO`；另外把 T01 桌面当**真光源**（位置=桌面中心，
   强度每帧 × mood.bright），物件底面/内侧终于有反弹光。`?tune=lit` 四组滑条可调。
   同时把 `litProp.env 0.6→0.5 / dir 0.58→0.85`：原来环境是方向项的两倍多，暗面被抬平了。
3. **点溅射阴影图**（`gfx/shadowmap.js`，P3）。让静物用自己的**点集**沿光线正交投影到
   1024² float RT，承接面投影进去比深度 + 4 tap PCF —— 影子就是物件自己的剪影
   （凳子的四条腿、圆柱垃圾桶、椭圆盘子）。OBB 盒子投影降级成回退（`?smap=0` 回退，
   `?obb=1` 强制盒子做 A/B，`?pshadow=2` 看遮挡率）。代价 240 → 205 fps。

⚠ **阴影的乘法位置**：受光物件的阴影只能衰减**直射项**（`litShade()` 里，留 15% 残余）。
早期是把最终色整体乘系数，结果"物件被自己的顶面挡住"会把下半截刷成死黑 —— 实测米色凳就是这样。
场景点云（烘焙色）没有直射/环境之分，继续走整体压暗 + 自适应对比度。


### 调参台的挂载点（`dev/mount-tuners.js`）

`?tune=*` / `?mhud=*` / `?mood=*` 这十几块面板的**接线**不在 `main.js` 里，而在 `src/dev/mount-tuners.js`：
`main.js` 只留一句 `await mountTuners({...})`，把启动期已经造好的对象与闭包（CONFIG / layout / look /
摆位器 / 幼童覆盖 / 各种 push 函数）作为依赖注进去。

⚠ **「动作（未知）· 这个动作（undefined）没有开放调参项」= 动作类没写 `this.name`，不是缓存。**
`makeMotionGroups()` 是拿 `motion.name` 去 `dev/motion-tune.js` 的注册表里找旋钮的，
名字缺了整组都找不到，而人照常演、状态行也照常印（名字是另从 `props.json` 读的）——
所以看起来像"改了半天没反应"。**任何新动作的第一行都写 `this.name = 'xxx';`**
（`grandma.js` 2026-11-21 改写时漏了这一行，用户当场看到的就是这块提示）。

⚠ **整页起不来（`window.__act2` 是 undefined、控制台一条日志都没有）= 先查语法，别先怀疑缓存。**
2026-11-21 21:19 真事：`rig/instance.js` 里写了 `L && L.in ?? 0.5` ——
**`??` 不能和 `&&` / `||` 直接混写**（V8 报 `Unexpected token '??'`，就算左边加了括号也不行，
必须把 `&&` 那半边也括起来：`(L && L.in) ?? 0.5`，或者干脆 `(L?.in ?? 0.5)`）。
后果是**所有 import 这个文件的模块一起解析失败**（`layout.js`、`npc-place.js`、`child-rig.js`…），
页面白屏、`window.__act2` 不存在、连 `[boot]` 日志都没有。
怎么一眼定位（`node --check` 对 ESM **不可靠**，它会按 CJS 解析、报不出来）：

```powershell
# 遍历 src 下所有 .js，用真正的 ESM 解析器找语法错误（会打印文件名）
node --experimental-vm-modules -e "const fs=require('fs'),vm=require('vm'),path=require('path');
const walk=d=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);
if(e.isDirectory())walk(p);else if(e.name.endsWith('.js')){try{new vm.SourceTextModule(fs.readFileSync(p,'utf8'),{identifier:p})}
catch(err){console.log(p,err.message)}}}};walk('src');"
```

⚠ **改完调参台的模块，普通刷新可能不生效。** 面板是一堆**动态 import** 的模块
（`./npc-place-tune.js`、`./motion-tune.js` …），浏览器有时会继续用旧的 —— 于是出现"面板换了一半"：
`mount-tuners.js` 是新的、`npc-place-tune.js` 还是旧的，面板上每个滑条都停在**最小值**
（旧 schema 读的是已经不存在的字段，`resolve` 失败就当 0）。
`python -m http.server` **不发 `Cache-Control`**，Chrome 就按"启发式新鲜度"直接用缓存、不回头问服务器，
所以"普通刷新拿到的还是旧代码"是常态。现在的对策：

1. **所有 dev 模块走 `dev/fresh-import.js` 的 `importFresh()`**：先 `HEAD` 拿 `Last-Modified`，
   拼进 `import` 的 query —— 文件一变 URL 就变，模块缓存自然失效（不用改版本号）。
   ⚠ 2026-11-20 才修掉的真 bug：它原来写的是 `fetch('./npc-place-tune.js')`，
   而 **`fetch()` 的相对路径是按"页面"解析的，不是按本模块** —— 路径变成
   `/scenes/act2-noodles/act2-runtime/npc-place-tune.js` → 404 → `r.ok === false` → 悄悄退回普通 import。
   换句话说"强制取新"**一次都没生效过**，用户两次报"还是老面板"就是这么来的。
   现在一律 `new URL(path, import.meta.url)` 拼绝对 URL。
   **怎么确认自己看的是新版**：`?tune=npcplace` 面板第一行印着 `schema 11-20 00:18`
   （= 那份 schema 文件的 `Last-Modified`）；印「无版本」= 这是缓存里的旧模块。
2. **入口本身也带版本号**：`index.html` 用 `import('./src/main.js?v=' + Date.now())`，
   `main.js` 里的 `mount-tuners.js` / `dev/panel.js` 也走 `importFresh`。
   补这两处是因为只修 dev 模块会留下"新 schema + 旧接线"这种最难查的半更新。
3. `tuner.js` 里路径解析不到的滑条会**标红加 ⚠ 并禁用**，提示"多半是页面还跑着旧模块，硬刷新一次"。
   以前它静默读成 0，看起来像"参数被清空了"，非常难查。
4. `tuner.js` 的 `onChange` 统一包了 `try/catch`：回调抛异常会显示在面板状态行上，
   不会再"静默停在改了一半的样子"（右下角那行小字根本没人看见）。
   `destroy()` 现在会停掉自己的 `requestAnimationFrame` 循环 —— 以前每次重建面板都漏一条永不退出的 rAF。


- 加一块新面板 = `dev/` 里加一个 schema，再在 `mount-tuners.js` 里加一段，**不碰启动流程**；
- 所有回调直接读写**同一个 CONFIG 对象**（不复制、不序列化），所以"拖一下下一帧就变"逐字保留；
- 面板标题、`window.__*Tuner` 调试句柄、URL 参数名全部沿用 —— 出图与验收脚本不用改。

### 摆位工具（`scene/placement.js`）

「凳子在哪 / 任意静物摆哪 / 准星打到了什么」这三件事共用一套数学，但和剧情毫无关系，
所以拆成了独立模块。`main.js` 这边只剩一次构造：

```js
const place = makePlacementTools({
  layout, view, canvas,
  getLook: () => look,          // getter：look 是 const，且在更靠后的行才初始化（TDZ）
  axes: () => ({ u: _shiftDirW, v: _shiftFwdW }),   // 桌面两条轴，boot 里才算出来
});
```

两个必须知道的约定：

1. **全仓库只有一套"桌面轴"定义**（`applyShift` 那段按桌子朝向算出的桌宽/桌深）。
   摆位器不自己定义 —— 世界 X/Z 投到地面那条轴和桌宽差 45°，拖"左右"会斜着走（踩过）。
2. `makePlacement` 的基准是物件的 **`uOrigin`**，不是 `pr.at`：世界坐标烘死的物件（桌、路）
   `at` 是 `[0,0,0]`，只有 `uOrigin` 才是"这件东西现在在哪"。改完 uOrigin 必须同步 `pr.at`，
   否则 PBR 手机 / 交互锚点 / 充电时间线会和外面对不上。

`?tune=seat`（凳子）、`?tune=pink` / `?tune=place`（任意静物）、`?pick=1`（准星拾取）都走这里。

### 观察镜头（W/A/S/D · Q/E）—— 只看，不进 JSON
默认机位是低头看碗的（俯角 48°），要调的人和物经常在画外；以前只能改 `?eye=` 再刷新。
2026-11-20 起两块摆位台（`?tune=place` / `?tune=npcplace`）都带一个**观察用镜头**：

| 键 | 作用 |
|---|---|
| W / S | 沿**当前视角中央**的水平方向前后（转身就是新方向；俯仰不参与，低头抬头不影响速度） |
| A / D | 左右（屏幕右 = `cross(fwd, UP)`，和 `gfx/stage.js` 的 `View.basis()` 里 `cross(fwd, up)` **同一个顺序**） |
| Q / E | 升 / 降（沿世界 `UP`） |
| Shift | 加速 ×3（1.2 → 3.6 m/s） |
| R / [镜头归零] | 回真实眼位 |

四条硬约定：

1. **`OBS_SHIFT` 故意不放进 `CONFIG`**（就是个裸 `THREE.Vector3`，见 `core/config.js`）。
   `openTuner` 的 `collect()` 只按 schema 路径取值 ⇒ [复制 JSON] 里永远没有它。
   这直接来自用户的要求：「这套只服务于观察 NPC 和静物，不服务于真正调参数返回 JSON 那套」。
2. **不碰 `CONFIG.eyeShift`**。那是「用户（镜头）」那组滑条，要抄回 config 的值；
   验过：把镜头往后拉 1.75 m、抬高 1.75 m，导出的 `eyeShift` 仍然是 `{along:0.01, across:-0.29, up:0}`。
3. **方向跟视角**（`view.yaw`，由 `look.update()` 每帧写）：转个身再按 W，走的就是新方向。
   一开始做成"固定朝摊子"的绝对坐标前进，用户改成现在这样；
   `__viewDolly.setMode('fixed')` 一行就能切回老行为做对比。
4. **"右"只认一处定义**：`cross(fwd, UP)`。第一版写成 `cross(UP, fwd)`（正好反号），D 往左走 ——
   这种"哪边是右"的符号问题，永远从 `View.basis()` 抄，不要自己再推一遍。

实现：`dev/view-dolly.js`（键盘 + 每帧积分）→ `postureEye()` 里的 `+OBS_SHIFT` → `view.eye`。
`mountTuners` 里只挂一次（两块共用），换选中项时面板会整块重建、但偏移不跟着重建
（否则每换一个人就跳回原机位）。控制台句柄：`__viewDolly.reset()` / `.offset.toArray()` / `.setMode('fixed')`。
状态行的读数**固定按初始朝向**那套轴算（标明「相对初始朝向」），这样"是不是回到原位了"不用跟着转头重算。

### 调参台的「暂时保存」
每一块调参台（`?tune=1` / `?tune=npc` / `?tune=shadow` / `?mood=1`）底部都有四个按钮：

| 按钮 | 作用 |
|---|---|
| [复制 JSON] | 把当前参数导出成与 config 同形的 JSON（复制到剪贴板 + 打印到控制台） |
| [存快照] | 把当前这一版存进浏览器（localStorage），**重置和刷新页面都不会丢** |
| [恢复快照 月-日 时:分] | 取回上次存的快照；没存过就是灰的 |
| [重置默认] | 回到**面板打开时**的值；重置前会自动留一份，于是右边会冒出 [撤销重置] |

所以"先调好一版 → 存快照 → 继续试 → 试坏了点重置 → 恢复快照"这条路是通的，
不需要每次把 JSON 贴来贴去。快照按面板分开存（key = `act2.tune.<面板标题>`），互不覆盖。

### 工程经验
**任何“可见性/开关”类状态，都要有一个“每帧统一裁决”的地方；分散在多个入口做门控一定会漏。**

**硬边点云上，“相机动”和“粒子动”是完全不同的两件事（2026-11-18）。**
我们的点是 1–3 px 的硬方块、无抗锯齿、写深度，所以相机只要挪 0.05 px，全屏就有 1–4% 的点跨过像素边界整块亮灭。实测（1280×720，逐帧像素差，255 制）：

| 状态 | 招牌带 | 左墙 | 桌面 |
|---|---|---|---|
| 相机静止 + 粒子静止 | 0.00 | 0.00 | 0.00 |
| 相机 sway 开（±0.25°，约 1–2 px / 16 s） | 2.74 | 2.18 | 3.14 |
| 相机静止 + 粒子漂（0.012 m） | 3.12 | 2.65 | 3.67 |

两行的数字差不多，**观感却完全不同**：相机动是“整片画面在震”，粒子动是“墨迹在漂”。
判据也很清楚——前者能把整帧做**整体平移**对齐（bestShift ≠ 0），后者怎么平移都对齐不上。
所以默认取舍是：**相机静止，活气全交给 CONFIG.drift**（与 `feature/reference` 的 ParticleField 一致）。
真要做“会呼吸的镜头”，幅度得大到能被读成“运动”（≥1°/1–2 s），亚像素级的相机漂移只会变成噪声。

### NPC 的点阵质感（只有蒙皮 NPC 吃，静态道具保持“刚”）
静态道具的硬边像素是对的——墙、桌、碗本来就是物质；人不行，同一套硬方块 + 9 px 点径会读成“贴上去的像素”。
所有参数集中在 `CONFIG.npc`，`?tune=npc` 有滑条，调完 [复制 JSON] 贴回来就落盘：

| 参数 | 作用 | 默认 |
|---|---|---|
| `dotPx` | 点径上限（px） | 10 |
| `round` | 圆点 / 方块（圆点少吃 21% 覆盖，要配更大点径） | 圆点 |
| `grain` | 每个像素 ±5%×它 的亮度噪声（颗粒之间“松”开） | 1.0 |
| `fill.*` | 深层补点：同一份点云横向抖一点、沿视线推进几层，把“空心”补实 | 3 层 / 5 cm / ±1.2 cm |
| `drift` | 漂浮 = `CONFIG.drift.amp × 它`（人的微动比环境小一个量级） | 0.22 |
| `scatter` | 运动时按概率逐像素丢弃（墨点被风带散） | 0.45 |
| `ghost.*` | 粒子拖尾：出生即冻结在世界坐标、原地小幅位移后消失；颜色与本体一致 | 8 格 / 1.2 s / 35% 点 |

两条实测出来的硬约束，改参数前先看：
1. **NPC 只有一层壳**（3.1k–9.4k 点，屏幕间距 3.8–9.3 px），点径一压小就漏背景 ——
   所以有 `fill.*`：同一份几何再画几层，每层横向抖一点（让副本落进点缝里）+ 沿视线推进几厘米。
   只推深是补不了洞的（同一像素、同样大小，被前层完全挡住），**必须横向抖**。
   真要“内里也有点”还是得加密烘焙（L2），`fill` 只是视觉上的实心。
2. **粒子拖尾必须"出生即冻结"**：环形缓冲存 K 份**骨骼矩阵 + 原点**（4×(N·K) 纹理），
   粒子按哈希固定绑一格 → 出生位置 = **出生那一格的姿势** + 那一格的原点。
   只冻结原点是不够的：躯干只有平移，看着对；**手臂/腿相对身体自己在动**，粒子会继续跟着摆。
   一格被覆盖时 age 归 0、alpha = sin(0) = 0，所以看不见跳变。
   颜色与本体完全一致（不提亮）。
   `?trail=debug` 出纯品红定位图，`?trail=0` 关掉——**调这个效果必须先看定位图**。
   ⚠ 踩过的坑：拖尾材质的 `uBasis` 忘了抄本体，等于单位矩阵，模型空间"上"是 +z、
   世界"上"是 −y，整份点云被放平摊在地上，表现为"粒子全堆在脚下"。

### 步态：真人片段（`motion.name = "gait"`，2026-11-21）

**为什么换掉正弦步态**（`walk.js` 留着做 A/B，`?gait=old` 一键切回）：
它的**节奏**是对的（0.74 m/s、92 步/分、步长 0.49 m、duty 0.6 —— 都在人区间），
但**关节幅度是缩小版**：`armSwing 12°`（人 25–40）、髋肩 3–4°（人 6–12）、膝范围 28–30°（人 55–70）、
`stepH 0.06 m`（人抬脚峰值 0.10–0.15）。这几项跟走多快无关，是"每根骨各自一条正弦 + IK 只解膝角"
这个机制决定的，调参调不出来（zzh-lab 把同一份 `walk.js` 搬进去当候选 A，1.4 m/s 实测 227 步/分、
摆臂 7°、髋肩 3°、膝范围 28°）。

**数据**：CMU Graphics Lab Motion Capture Database（`mocap.cs.cmu.edu`，NSF EIA-0196217）25 条片段、
1623 帧、1.76 MB，许可允许使用/再分发、**要求署名**（片尾/README 需写那句 citation）。
经 `zzh-lab` 的重定向产物（xbot 67 骨 / 30 fps / `q.f32` + `hips.f32`）二次转换到我们 22 骨。

**管线 `tools/retarget_cmu_act2.py`（离线，可复跑）**：

| 存什么 | 为什么 |
|---|---|
| `*.q.f32` = 相对各自 rest 的**模型空间旋转增量** Δ | 我们 20 骨（`npc_walk_01` 那类）和 22 骨（多 `Toe.L/R`）并存，每具 `rig.json` 的 rest roll 还不一样；存增量 → 运行时 `w = Δ · w_rest`，一套数据服务所有骨架 |
| `*.dir.f32` = 上臂/前臂**方向**（4 个通道） | xbot 的绑定姿势是 **T-pose**，我们的 rest 是低 A-pose（上臂离竖直只差 14°）。实测 Δ 中位 **80.5°**，直接套上会把手臂转过 90°、看着像抱着胳膊（2026-11-21 首测就是这样）。方向与 rest 无关，手臂段改用最短弧 |
| `*.hips.f32` = 髋位移，**按腿长归一化** | 各具角色腿长不同，运行时乘回自己的腿长，步幅自动按身材缩放 |
| `contactL/R`、`naturalSpeed`、`cadence`、`phase` | 脚锁/指标要用的派生量，离线算好，运行期零开销 |

**运行时 `src/rig/motions/gait.js`**：
1. **相位与根位移同源**：`rate = speed / 片段自然速度`，`phase += dt × 片段周期率 × rate`，
   `travel += speed × dt`。两条不同源就是脚滑的根源（旧的"位移推相位"是靠钉死踝换取步真）。
2. **逐帧贴地**：竖直方向不抄片段的髋曲线，而是把"当前最低的脚"压回它在 rest 里的高度 ——
   骨盆起伏由**支撑腿的膝盖角**反推，不是另一条正弦。
3. 手臂走方向通道、手指（Hand）继承小臂局部姿态。
4. 风格七参（`lean / armSwingAmp / sway / headDown / toeOut / strideBias / groundRef`）默认全 0/1，
   **不写参数就是 mocap 原样**；写了按模型空间沿骨链累加。
5. **回环接缝修正**（`seamFix`，2026-11-21）：库里每条片段的首尾都不严格相接（`index.json` 的
   `seamDeg`，6°–20°），播到相位 1→0 会跳一下 —— 奶奶用的 `cmu_slowwalk_16_33`（缝 9.1°）
   实测**左脚踝单帧抬高 97 mm**，每 2 s 一次，看着就是"走路绊了一下"。现在把这点误差按相位
   摊到整个循环（`Q(φ) = Δ(φ) · slerp(I, Δ(1)⁻¹Δ(0), φ)`），接缝两侧同值 → 连续；
   实测稳态里脚的单帧位移从 **97 mm 降到 ≤ 9 mm**（黑袄 6.3 mm，乐谦那一段没采到 walk 帧）。
   关掉：`gait.p.seamFix = false`（回到按数据原样播）。

**时间错位（走廊只有 0.6 m 宽）**：`path.cycle` + `path.win = [a, b]`。
一轮 `cycle` 秒，这具只在 `[a,b)` 里出现并走完一趟，其余时间隐身（fade=0）。
两具的窗口不重叠 → 永远不会同时在线，也就没有"相向穿模"。
开机状态由**窗口**决定（`RigInstance.initWindow`）：窗口里 = 从 fade=0 淡入开始走，
窗口外 = 直接隐身等 —— 不是"先站在出生点再淡掉"。

**现在的位置**（2026-11-21 03:0x）：

| 项 | leqian | blackblue |
|---|---|---|
| 片段 | `cmu_walk_02_02`（1.50 m/s / 122 步/分 / 缝 7.5°） | `cmu_walk_07_01`（1.32 / 111 / 缝 15.4°） |
| 速度 / rate | **自动**实测 1.02 m/s / 1 | **自动**实测 0.90 m/s / 1 |
| 窗口 | `[0, 11)` / cycle 22 | `[11, 22)` / cycle 22 |
| 路径 | 6.83 m | 6.861 m（起点 = 乐谦终点，终点不动） |
| 脚底 | 踝 0.109 = `ankleZ`，逐帧压回 | 同 |

### 不上场时「一个像素都不画」（2026-11-21 修）

用户报的「NPC 不走路的时候粒子没消干净、还在出生点待命」有两个真因，**都不是淡出数学**：

1. **着色器那半颗点**：丢弃条件是 `ph * 0.159155 > uFade`。`ph` 是 float32 的
   `fract(sin(...) * 43758.5)` —— 它**真的会取到 0**（sin×43758 落到整数上，概率约千分之一）。
   `uFade = 0` 时这些点满足 `0 > 0` = false ⇒ **不被丢弃**，于是 15k 个点里剩十几颗
   永远飘在出生点。改成 `>=` 后 `uFade = 0` 全部丢弃，中间值分布不变（逐点溶解观感不变）。
   ⚠ 这段在 GLSL 模板字符串里，注释里不能出现反引号（会把字符串截断，`main.js 载入失败`）。
2. **提交了 8 层看不见的点云**：`fade = 0` 只是"逻辑上隐身"，8 层点云照样每帧提交。
   现在 `layout.updateFrames` 里有一道门：`fade <= 0.002` ⇒ `pts.visible = false`
   （和"该不该亮"分开存：`userData.wantVisible` 归清晰度系统，`fade` 归时间窗，
   两边不再互相覆盖）。同时 `initWindow()` 让"窗口外"开机就是 `state='wait' / fade=0`，
   不再有"全亮站在出生点 1.2 s"的开场。
   ⚠ 那道门**必须同时看 `pr.visible`**：`applyClarity` 对 `visible: false` 的物件是
   `continue`（显隐交给剧情状态机），所以它的 `wantVisible` 永远是 undefined；只看
   wantVisible 会把停用的旧 boss 重新点亮（2026-11-21「又看见老版煮面 boss 的重影」
   就是这道门的锅）。现在每帧读 `pr.visible`，顺带让运行时改 `pr.visible` 的代码立刻生效。
   `npc_boss`（旧版煮面老板）已从 props.json 删除，`data/rig/npc_boss*` 资产留在盘上。

### 调参台 `?tune=walk`（2026-11-21 重写）

旧面板是围绕正弦步态 `walk.js` 的 40 个参数长出来的，换成 `gait` 之后那些字段一个都不存在
（打开了也找不到对象 / 拖什么都不动），所以整块重写（`src/dev/walk-tune.js`，自带 DOM，
不再走 `dev/tuner.js` 的 schema）：

| 组 | 内容 |
|---|---|
| 对象 | 走路的那几具（下拉框；换人整套重建，`?npc=<id>` / localStorage 记选择） |
| 时间周期 | **共用** `cycle`（拖一次改全体）/ 窗口 `[a,b)` / `fadeIn` / `fadeOut` + 本轮进度条 + ⏮ 回到本轮开头（全体一起归零）+ ⏸ 暂停（P） |
| 起点 / 终点 | **街道 u/v** 两条轴 + 离地 `h`，两端各三个滑条，拖完自动反解 `yaw` / `path.length` / `path.dh`；贴地 / 反向 / 对准 / 归零 / 重算街道轴 |
| 步态 | 片段（带自然速度与步频）/ 速度（0=自动）/ 播放倍率 / 步幅偏好 / 前倾 / 摆臂 / 骨盆摆 / 低头 / 外八 / 起走混合 / 逐帧贴地 |
| 镜头 | `W A S D` 平移 · `Q E` 升降 · `Shift` 加速 · `R` 归零（`dev/view-dolly.js`，不进导出） |
| 导出 | [复制 JSON] 出 props.json 那一条的片段（`at` / `yaw` / `motion.params` / `motion.path`） |

**u/v 是街道的轴，不是桌子的**（2026-11-21 修）：一开始直接借了摆位台 `npcPlace.axes()`，
那是**桌子**的两条轴（桌面 yaw 44.5°），和这条走廊差 **86°** —— 拖 u 等于把人往墙上推，
而地面是个无限平面，推出去的人照样"贴地"，看起来就像"坐标算错了"。现在改成走廊自己的轴：
`u = 两具走路 NPC 起点连线`（实测 138.5°，全长 6.86 m），`v = cross(u, UP)`（横向右）。
两具共用一套，所以"拖 u"在谁身上都是"沿街挪"。`applyPath` 里**不许**再读 `npcPlace.axes()`
（旧代码每帧都把它抄回去，等于把街道轴又覆盖掉）。

**周期必须全体相同**（同一个约束的另一半）：两具的窗口是**同一轮里的区间**，轮长不同
= 绝对时间会缓慢错开，迟早同时在线。所以面板里没有"分人的 cycle"，只有一条「共用周期」，
换台时也会强行把全体对齐到 `max(cycle)`（最少破坏：别人已经把窗口拖到 28 s 了，不该被压回 22），
并把窗口夹进 `[0, cycle]`；窗口重叠 / 空档会直接写在面板上（「⚠ 会撞上」「· 空档 8.0 s」）。

两个坑记一下：① 面板自己挂了 dolly，所以 `mount-tuners.js` 的 `DOLLY_TUNES` 里**去掉 `walk`**
（两边各挂一个 = 同一个偏移量改两次 = 两倍速）；② 面板挂载包在 `try/catch` 里 —— 调试工具
再怎么写错，也不该把整幕的 boot 带下去。

**还没做的（按优先级）**：① `idle ↔ move ↔ stop` 三态（库里没有 idle，用 `stand.js` 的呼吸姿势当锚点）；
② 指标探针里已经量出来的三处偏差（见下节）：「髋肩扭转 18°、摆臂 49°、触地膝屈 36°，都超出人参考区间」
—— 这三条是"看着像在赶路"的根源，是 retarget 幅度的活，不是参数能调回来的；③ `?gait=check` 的扩展项
（jerkRMS / popMax / 转身响应）。

### 脚锁与指标探针（2026-11-21）

**`?gait=check`**（`src/dev/gait-check.js`）：左下角常驻面板，4 s 滑窗、4 Hz 出数，绿/黄/红对应
`docs/30-METRICS.md` 的"优秀/合格/不合格"。`window.__gaitCheck.dump()` 出表。量的是：
脚滑(净) / 脚抖(逐帧) / 步频 / 步幅 / 双支撑 / 骨盆起伏 / 骨盆摆 / 髋肩扭转 / 摆臂 / 摆动膝屈 / 触地膝屈 / 速度误差。

两个口径必须分开，否则会得出完全相反的结论：

- **脚滑(净)** = 支撑段内脚踝**净位移 / 时长** → 真正的"在地上蹭"；
- **脚抖(逐帧)** = 段内逐帧 |Δ| 的 RMS → 30 fps 片段在 60 fps 上采样的抖动。

第一版把两者合成一个 RMS，量出 600 mm/s，看着像"滑得很厉害"；分开之后是 **净 100 / 抖 520** ——
也就是说脚没有漂，只是抖。（zzh-lab 的 `docs/30` §2.1 也记了同一件事：他们的 lab 用的是算术平均，
契约要 RMS，两者能差一个数量级。）

**脚锁**（`src/rig/footlock.js`，`motion.params.footLock`）走的是**根锁**不是腿 IK：

> 支撑脚在世界里 = −(模型空间 y) + travel。所以让 travel 跟着"模型空间后退量"走，脚就精确钉住了，
> 姿势一点都不用动。

为什么不用 zzh-lab 的两骨 IK：① 实测支撑脚的平均速度已经和根速度对上（dpy 1.056 vs dtrav 1.032 m/s），
"脚在漂"本来就不存在，IK 没有东西可修；② 逐帧抖动去用 IK 硬钉 = 每帧拽腿 3–5 mm，姿势被抻变形，
实测脚踝还被抬高了 7 cm。换成根锁后：**脚抖 560 → 510 mm/s（−9%），净滑在噪声内不变**（两组各 5 次采样）。

**还差的那一半**：净滑里 **186 mm/s 是横向**（前进方向只有 24 mm/s）。横向来自**骨盆 yaw** 把支撑腿甩起来
—— 根锁治不了（travel 只能沿行进方向）。2026-11-21 已经把骨盆 yaw 压下来了（见下节），
但净滑没跟着降：见"髋 yaw 重分配"那节的实测。

**髋肩扭转的口径**：不要用"骨骼 x 轴的方位角"。骨的 x 轴带 roll/pitch，投到水平面会被别轴污染；
定义是**两条线在水平面上的夹角** —— 髋线 = `UpperLeg.L → UpperLeg.R`（髋关节位置），
肩线 = `Shoulder.L → Shoulder.R`。位置只受父链影响，没有"轴朝向"的歧义。

### 髋 yaw 重分配（retarget 侧，2026-11-21）

`tools/retarget_cmu_act2.py` 新增三个参数，都在**世界系预乘**（`Rz · d`），和现有的 swing 互不干扰：

| 参数 | 默认 | 作用 |
|---|---|---|
| `--hip-yaw` | 0.5 | Hips 的 yaw **保留比例**：压掉的那一半不再甩髋关节 → 支撑脚横向少走 |
| `--spine-keep` | 1.0 | 压掉的髋 yaw 有多少补到 Spine（预乘同角度的逆）→ 肩线/胸廓**原地不动**，支点上移到腰 |
| `--chest-yaw` | 1.0 | 第二道：直接把胸廓 yaw 按比例收，用来把"髋肩扭转"拉进人区间 |

**为什么只改数据就能生效**：运行时的语义是每根骨的**世界朝向**由 `w_target = d · w_rest` 独立给定，
所以改一根骨的 `d` 只影响它自己的世界朝向 + 它子孙的**位置**（位置来自父链 FK）。压 Hips 的 yaw
= 髋关节不再被骨盆甩，腿的世界朝向一点没动。

实测（乐骞，`cmu_walk_02_02`，`?gait=check` 4 s 窗）：

| | 重烘前 | 重烘后 |
|---|---|---|
| 髋肩扭转 | 18.3° ❌ | **11.1° ✅**（人 6–12） |
| 脚抖(逐帧) | 520 mm/s | **465–525 mm/s** |
| 脚滑(净) | 122 mm/s | **115–123 mm/s**（噪声内，没降） |
| 自动速度 | 1.021 m/s | 1.002 m/s（重烘后支撑脚速度略变） |

### 20 骨资产走路：虚拟趾尖 + 走路插兜（2026-11-21，橙袄姑娘）

她（`npc_orange_coat`）是**20 骨**，没有 `Toe.L/R`。两件事为她在 `gait` 里补上：

**① 虚拟趾尖**（`toeLen`）：没有 Toe 骨时，脚掌滚不起来，贴地只能按踝高（0.087）钉。
`_prep` 会合成两个点：`踝 + (0, −toeLen, −ankleZ)`（压到鞋底高度，所以参考高度是 0），
跟着 `Foot` 骨的世界朝向转，**一起进"最深穿透"的计算**。
`toeLen`：`<0` 关、`0` 自动（0.185×腿长 = 0.137 m）、`>0` 指定。22 骨资产不会建这两个点，一个字节不受影响。

实测（`cmu_walk_07_01`，她 0.91 m/s）：趾尖最深 **−8 mm**；关掉是 **−4 mm** —— 两个都不到一个点径
（10 mm），也就是说**她这条片段本来就不插地**，这个机制留着给步频更快、脚尖蹬地的片段用。

**② 走路插兜**（`pocketW`）：腿照常走，**手臂用 IK 按到兜口**（目标是 `Chest + FWD/SIDE/UP` 偏移，
和 `loiter` 同一个算法，所以站着和走着时手落在同一处，切换不跳）。`armSwingAmp` 设 0，不摆臂。
`pocketW < 1` 时和摆臂姿势 slerp，将来要"走两步再把手掏出来"就是拖这个权重。

她的试走配置（`props.json`）：`cmu_walk_07_01`（自动 0.91 m/s）、`length 7.5`、
`pause.near = npc_noodle_cook` + `offset 1.0`（停在煮面阿姨前 1 m）、`dwell 2.0`、`accel 0.8`。
`pause.offset` 是这一轮新加的通用参数（停在目标之前多少米）。
原来的 `loiter` 参数整组搬进 `motion._parkedLoiter`，一行就能还原。

### 橙袄姑娘的窗口期：**等玩家**，不按时间排点（2026-11-21）

以前走路 NPC 的窗口只有一种来源：`path.cycle` + `path.win`（按时间排点，到点自己上场）。
她这一场不是时间，是**玩家干了什么**：

| 什么时候 | 发生什么 | 数据写在哪 |
|---|---|---|
| 听完煮面阿姨第 1 段（`auntie-1`）**+1 s** | 在她**现在的出生点**淡入（1.2 s，淡入期间站着不动），沿街走过来 | `motion.cue { when:'end', onListen:'auntie-1', after:1 }` |
| 走到柜台前 1 m（`pause.at`） | 减速、站定、进**站窗**：发呆（呼吸）+ 每隔一阵向右扭头张望 | `motion.pause.hold` + `motion.stand` |
| 点第 2 段（`auntie-2`）的**瞬间** | 抬头看阿姨（每帧按她的头现算，偏移 `up` 默认 **0**），同时放音频 | `motion.pause.lookAt` |
| 第 2 段**放完** | 头回正 → 0.8 s 后继续走 | `motion.pause.hold.releaseAfter` |
| 走到 `path.length` | 停步 → 淡出 → **再也不会出现** | `path.once` |

```json
"cue": { "when": "end", "onListen": "auntie-1", "after": 1.0 },
"stand": { "breath": 0.9, "breathHz": 0.22, "sway": 0.7, "swayHz": 0.06,
           "dazeSec": 7.0, "lookRight": 42, "lookRightPitch": -3, "headDown": 2,
           "lookRightIn": 0.9, "lookRightSec": 2.4, "lookRightOut": 1.1, "in": 0.6, "out": 0.4 },
"pause": { "near": "npc_noodle_cook", "offset": 1.0, "chance": 1, "decel": 0, "accel": 0.9,
           "hold": { "untilListen": "auntie-2", "releaseAfter": 0.8 },
           "lookAt": { "npc": "npc_noodle_cook", "up": 0, "in": 0.5, "out": 0.9, "yawMax": 80, "pitchMax": 30 } },
"path":  { "length": 7.5, "once": 1, "fadeStand": 1, "dh": -0.02 }
```

三层，各管一件事（都只认数据，没有写死任何人）：

1. **`src/rig/walk-in.js`（聆听事件层）**：`scan()` 除了 `motion.cue` 也认 `pause.hold` / `pause.lookAt`。
   那一槽**开始** → `inst.headLookWant = 1`；**放完** → `headLookWant = 0` + `inst.holdReleaseAt = now + releaseAfter`。
   `cue.after` 是"听完再等多久"。`simulate(slot, kind)` 不点交互也能演一遍（走真正的 `start()`/`end()`）。
2. **`src/rig/instance.js`（状态机 + 站姿叠加层）**：
   * 有 `cue` 的一具开机就是 `wait` + `fade = 0`（不是站在出生点罚站）；
   * `pause` 里加了 `_holdTick()`：驻足时长不是常数，而是**一直站到事件来**
     （没放行时 `dwell` 取 1e3 s → `pauseT` 永远够不着 → gait 停在停步片段、`spScale = 0`）；
   * 淡出结束 → `gone`：永久隐身，**motion 也冻住**（不会在看不见的地方一直 `travel++`）；
   * `_standHead()`：站窗的三件事 —— 呼吸（Spine 60% / Chest 40%）、
     发呆 → 向右扭头 → 停 → 转回（smoothstep 包络），以及抬头看人（每帧 `lookTarget(id)` 现算 yaw/pitch，
     和 `motions/seat.js` 的 `lookNpc` 同一套）。分层 Chest 18% / Neck 42% / Head 40%，
     三个权重（站姿 / 抬头 / 包络）都平滑，所以起步那一下头不会啪一下回正。
   * `path.fadeStand`：淡入那 1.2 s **站着不动** —— "从原地淡入"，不一边显形一边往前迈。
3. **`src/dev/walk-tune.js`（调参台）**：`?tune=walk` → 选她 → 最下面「窗口 / 事件（聆听驱动）」一组：
   ① 第1段听完 / ② 第2段开始 / ③ 第2段结束（三个"演一遍"按钮）+ 出现延迟、站窗放行延时、
   二段终点 `length`、发呆秒数、扭头角/停/进出、呼吸、抬头偏移/抬起/回正，
   还有一行实时状态（"隐身等出现 还有 0.2 s / 站着（6.2 s）/ 抬头权重 1.00"）。

⚠ **共用周期与窗口体检会跳过她**（她没有轮长）：`sharedCycle()` / `refreshWinNote()` 都按
`pr.motion.cue` 过滤，面板上写「事件驱动 orange_coat（等聆听）」。

实测（headless CDP 跑了一遍）：听完 +1.00 s 出现（淡入期间 `travel` 一直是 0）→ 4.4 s 走到停点 →
站住（`standT` 一路涨）→ `standT 9.47 s` 时头**右转 42°** → 第 2 段开始 1.5 s 后头 **−16° / 低 −6.7°**（看阿姨）→
放完 0.8 s 后回 `walk` → 走完 8.5 m 淡出 → `gone`（`travel` 冻在 8.502）。
阿姨第 2 段音频 10 s（`listen_auntie_2_a.wav` 1.0–11.0 s），所以站窗通常有十几秒，取决于玩家什么时候点。

### 贴地修正必须平滑（2026-11-21，用户报"走路一顿一顿"）

现象：身体在**上下**抽（不是脚在滑、也不是根速度抖 —— 前进速度实测恒定 0.98 m/s）。

原因在贴地那一步：

```js
// 旧：用"四根脚骨里最低的原始 z"减一个统一基准
sk.p[hips].z -= (Math.min(footL, footR, toeL, toeR) - groundRef);
```

`min` 几乎永远落在**趾关节**上，而趾关节高度 ≈ 踝高 − 0.14·sin(足部俯仰) —— 俯仰一摆它就快速
上下，于是骨盆被逼着跟着抽。实测骨盆**逐帧**竖直位移：p95 **10 mm**、最大 **24 mm**
（平滑的骨盆起伏一秒才 40 mm ≈ 0.7 mm/帧）。60 fps 片段把俯仰数据变细之后，同一个缺陷更明显。

两处一起改：

1. **换测量**：不用"原始 z 的最小值"，改成"每根脚骨**比自己 rest 低了多少**，取最深的那根"
   （`g.feetRest`）。这才是"穿透地面多深"，不会被趾关节的杠杆运动带跑。
2. **加平滑**：一阶低通 `groundSmooth`（0.05 s）+ 每帧限幅 `groundMaxStep`（3 mm），
   兜住残留台阶。

实测（乐骞，`?gait=check`）：

| | 改前 | 只加平滑 | 换测量 + 平滑 |
|---|---|---|---|
| 骨盆逐帧竖直 p95 | 10 mm | 6.8 mm | **3.0 mm** |
| 骨盆逐帧竖直 max | 24 mm | 14 mm | **6 mm** |
| 骨盆起伏 p2p（参考 0.04–0.06） | 0.061 | 0.027（被抹平了） | **0.039** |
| 脚滑(净) | 218 mm/s | 157 | **85 mm/s** |

只加平滑会把"起伏"和"抖动"一起抹掉（都落在同一频段），所以必须先换测量。

### 三态：idle ↔ move ↔ stop（2026-11-21）

以前到终点是"走到底 → 直接淡出"，看着像边走边化成粒子。现在插了一段真停步：

| 状态 | 谁在管 | 做什么 |
|---|---|---|
| `walk` | `RigInstance` | 到 `length − v·T/2` 就开始收步（T = 停步时长） |
| `stop` | `RigInstance` 计时 + `gait.js` 出姿势 | 姿态源**交叉淡化**到停步片段（`cmu_stop_16_34`/`16_08`，一次性），根速度按 smoothstep 收到 0 |
| `out` / `wait` | `RigInstance` | 淡出/隐身；**保持站定姿势**（`inst.didStop`），不再迈步 |

几个要点：

- **停哪儿是算出来的**：smoothstep 减速走过的距离正好是 `v·T/2`，所以提前这么多开始停，
  他就会**正好停在 `path.length` 上**（实测 travel 9.12 → 9.95，`length = 9.93`）。
- **停步时长默认 = 片段自己的长度**（`motion.stopDuration(speed)`，约 1.7–2.2 s），
  `path.stop` 可以覆盖，写 `0` 就是关掉（退回原来的"走到底直接淡出"）。
- **怎么混两条片段**：两套数据都是"相对 rest 的世界增量"，所以在**增量空间**里逐骨 slerp 就够了
  —— `_deltaInto(clip, x, i, out)` 采一条，`slerp` 混两条。髋位移同样按 `sw` 混。
- **踩过的坑**：第一版只判 `state === 'stop'`，stop 一结束就切回步态片段 —— 结果是"一个站定的人
  突然开始抡腿，一边迈步一边溶解"。现在用 `didStop` 标记，`out`/`wait` 期间一直停在片段末帧。
- **探针只统计 `walk` 段**：停步/淡出期速度本来就在降，混进去会把「根速退 / 脚滑 / 脚抖」全拉红
  （实测停步那 1.7 s 能把 根速退 顶到 0.3）。

调参台 `?tune=walk` 的时间周期组里多了「停步 stop」滑条 + 「停步时长=自动」按钮。

### 路过停顿（`motion.pause`，2026-11-21）

走到某个 NPC 旁边**按概率停一下、停完接着走**，到终点仍然正常淡出（不停步）。

```json
"pause": { "near": "npc_hoodie", "chance": 0.3, "afterGaze": 0.5,
           "dwell": 1.0, "decel": 0, "accel": 0.7,
           "glance": [[0.2, 0.8], [1.5, 2.1]] }
```

**触发口径改成"注视线之后 X 秒"**（用户要的"提前两步停"，2026-11-21）：
`afterGaze` 秒（默认 0.5）是从**注视线亮起**那一刻算的，而注视线在 2.7 m 外就开了 ——
所以减速比"走到 at 再停"早得多。实测：注视线 5.6 m 处亮 → 6.07 m 开始减速 → **停在 6.91 m**，
离灰衣小哥 **1.23 m ≈ 两步**（`afterGaze < 0` 或没有 gaze 时退回旧的"沿路距离"触发）。

**再起步之后再看几眼**：`glance = [[t0,t1], …]`（相对起步的秒数）在这些窗口里**强制**保持注视，
窗口之间强制松开 —— 复用同一套分层转头，于是自然形成"看一眼 → 移开 → 再回头看一眼"。
实测：起步后 gaze 权重 1.0 → 0.60（移开）→ 0.90（回来看）。

- `near` 在 `layout.resolvePathEvents()` 里**投影成沿路距离**（写到内存里的 `pause.at`，不落盘）：
  乐骞这条路 9.93 m，灰衣小哥在 **8.14 m**、侧向 **0.78 m** —— 正好是"路过一个人身边"。
  单独一趟解析的原因：建人的顺序就是 props 顺序，被路过的那具有可能还没建出来。
- 三段：**减速**（`decel`，0 = 用停步片段全长 1.7 s，那一段本来就是"走两步站定"）
  → **驻足**（`dwell`）→ **再起步**（`accel`：从站定混回步态、速度 0→v）。
- 停点自己对齐：减速段前进 `v·decel/2`，所以从 `at − v·decel/2` 开始减速就正好停在 `at`
  （实测停点 8.16 vs 目标 8.14）。
- **再起步那一帧把步态相位对齐到最近的触地帧**（`_snapPhaseToContact`）：此刻姿态权重还全是
  站定姿势，跳变看不见；不对齐的话第一脚会从"抬腿半空"开始，看着像飘。
- 随机是**每趟真随机**（用户口径：自然、每次播都不一样）。要复现就用覆盖、不改数据：
  调参台「触发 = 必停 / 不停」，或 URL `?pause=always|never|<0..1>`。
- 时间账：无停一趟 10.1 s，有停 13.5 s —— 所以乐骞的窗口从 `[0,13)` 放到 `[0,14)`，
  否则停的那一趟会被窗口掐在离终点 0.3 m 处（14→18 还留 4 s）。
- 顺带给乐骞加了 `gaze`（目标 = 灰衣小哥的头）：进 2.7 m 就开始转头（实测约 44°、权重 0.99），
  "看一眼 → 停 / 不停"两种都自然；`speedScale: 1` 保证走路不会因为看人而减速。

### 60 fps 重采样（2026-11-21）

动机：脚抖（逐帧 |Δ| 的 RMS）在 30 fps 片段上是 465–525 mm/s，怀疑是"30 fps 数据 + 60 fps 渲染"
的采样台阶。zzh-lab 的 `assets/raw2/cmu` 存着 **120 fps 原始 BVH**，所以可以重出：

```powershell
# ① 用 zzh-lab 的转换器出 60 fps 的 xbot 片段（把 tools/retarget_cmu.mjs 复制成 _tmp60.mjs，
#    改 OUT_FPS=60、OUT 指到临时目录、末尾那个 /retarget_cmu\.mjs$/ 改成 /_tmp60\.mjs$/）
cd <zzh-lab>; node tools/_tmp60.mjs
# ② 用我们自己的重定向吃那一份 60 fps 的库（--src 指到"假源码树"：assets/dist/MANIFEST.json
#    + assets/dist2/clips-cmu/ = ①的产物）
python tools/retarget_cmu_act2.py --src <临时源码树>
```

实测（乐骞 `cmu_walk_02_02`，4 s 窗）：

| | 30 fps | 60 fps |
|---|---|---|
| 脚抖(逐帧) | 465–525 mm/s | **596 mm/s** |
| 脚滑(净) | 115–123 mm/s | **110 mm/s** |
| 髋肩扭转 | 11.1° | 11.3° |
| 自动速度 | 1.002 m/s | 0.982 m/s（重测支撑脚速度） |
| 库大小 | 0.69 MB | **1.38 MB** |

**结论：假设是错的 —— 脚抖不是采样台阶。** 60 fps 数据下逐帧抖动一点没降（反而略高），
说明那 ~4 mm/帧的脚踝位移是**支撑相里脚本身在动**（前进 211、横向 194 mm/s 各占一半），
不是插值误差。60 fps 仍然留着（数据更细、只多 0.7 MB），但**别指望它降滑移**。
要真降只有一条路：每只脚单独做接触相 IK（zzh-lab 的 `lab/src/ik.js`），代价是姿势会被拽变形 ——
上一轮试过，脚踝被抬高 7 cm，不划算，除非先把"脚为什么在支撑相里动"从数据上查清楚。

⚠ 换库之后**自动速度会变**（0.982 / 0.875 m/s），所以 `speed: 0` 的两具不用改 props；
但窗口余量跟着变：乐骞 10.12/13.00（余 1.68 s）、黑蓝 12.30/14.00（余 **0.50 s**，已经很紧）。

**净滑没降**这件事要记住：说明横向滑移的主因**不是**骨盆 yaw，而更可能是支撑段的**落地/离地那两帧**
（脚跟触地→脚尖离地，脚本身在滚）。要继续压，下一个杠杆是逐脚 IK 或重新审视"支撑相"的定义。

⚠ props.json 内容一变，资产缓存版本就跟着变 —— **第一次刷新会重下 38 MB 点云**（既有设计）。
