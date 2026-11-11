# 第二幕运行时 · 人间烟火

点云互动场景第二幕：小吃街夜摊。玩家坐在座位上、不移动，只能转头；
吃三碗面（三口），每吃一口世界亮一点；吃完后灶口蒸汽持续升起，
凝视蒸汽即推镜转场，最后停在白屏。

## 启动

```bat
:: 仓库根目录
启动第二幕.bat
```

等价于：

```bash
python -m http.server 8123 --bind 127.0.0.1
# 浏览器打开 http://127.0.0.1:8123/act2-runtime/
```

首屏要下载约 21 MB 点云（`data/scene.bin`），2–5 秒白屏正常。

## 操作

| 操作 | 效果 |
|---|---|
| 点击画面 | 锁定鼠标（`ESC` 退出） |
| 移动鼠标 | 转头，准星固定在正中 |
| 对准面碗 + `E` | 吃一口，共三口 |
| 吃完后抬头、对准灶口 + `E` | 凝视 → 5.5 s 推镜 → 蒸汽升满 → 泛白收尾 |

指针锁定被浏览器拒绝时，退回「按住左键拖动」也能转视角。

## URL 调试参数

| 参数 | 作用 |
|---|---|
| `?demo=1` | 自动跑完三口 + 凝视 + 结尾 |
| `?state=0..3` | 直接锁定面条某一态 |
| `?tour=1` | 每 1.6 s 轮播四态 |
| `?pitch=-48&yaw=50.6` | 固定机位出图 |
| `?lean=0..1` | 锁定弯腰姿态（1 = 吃面 P3） |
| `?steam=0..1` | 蒸汽强度强制值 |
| `?gaze=1` | 跳过三口，直接跑结尾 |
| `?gazeEnd=1` | 定格在推镜终点（单帧看落点） |
| `?speed=N` | 时间缩放 |
| `?sens=N` | 鼠标灵敏度（弧度/像素） |
| `?dot=N` `?size=N` | 强制所有物件点径上限 / 全局点径倍率 |
| `?mute=1` | 关音频 |

## 代码结构

```
src/
├─ main.js          接线：状态机（eat → steam → ending）、输入、焦点、调试参数
├─ core/config.js   全部参数：RIG、姿态、吃面节奏、gaze、结尾步骤
├─ core/bus.js      事件总线
├─ gfx/materials.js 点云着色器 + 蒸汽着色器
├─ gfx/stage.js     View（相机模型）+ Stage（每帧 uniform）
├─ scene/layout.js  props.json → 场景对象；按 clarity 控制可见性
├─ scene/noodles.js BinNoodles：四态加载与交叉过渡
├─ scene/shadow.js  碗的接触阴影烘进桌面点色
├─ play/director.js 时间轴引擎：aim / ramp / wash / emit / dolly / parallel
└─ play/demo.js     ?demo=1 的调度脚本
test/               director 7 项 + audio 10 项断言（node 直接跑）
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
16 字节/点：`xyz f32×3 + rgb u8×3 + size u8`。换资产重跑采样即可，不用改代码：

```bash
python act2-scene/tools/embed_model_v2.py act2-assets/obj/T01_FoldingTable.obj \
       --spacing 0.004 --place 3.162,1.176,-0.223,44.5 --cull --out act2-runtime/data/T01_table.bin
```

`props.json` 支持两种坐标：世界烘死（`at:[0,0,0]`）与本地坐标 + `at/yaw` 变换。

## 已知未完成

- **蒸汽观感**：粒子偏少（260 点）、近看会穿帮（关深度测试）、推镜终点构图差；
- **面条近景**：仍是 2.2 mm 采样，计划改 1.0 mm + 点径 5；
- **第三轮资产未接入**：12 段面条、新汤面、挑面动画（6 个 GLB）还在 `act2-assets` 里；
- 街景 LOD（距离抽稀 + 尺寸补偿）未移植；音频素材未到，全程静音。
