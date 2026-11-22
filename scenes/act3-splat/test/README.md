# act3-splat · 验收集（5 条命令）

> 来源：`.tmp/act3-rework/04-gates-audit.md`（35 个脚本 → 10 个文件 / 5 条命令）。
> 原则：**一条命令 = 一类唯一的失败信号**；只打印不判定的脚本全部退役到
> `../tools/legacy-tests/`（见那里的 README）。本目录只保留会真红的门禁 + 2 个人审工具。

## 跑之前

```powershell
cd E:\Integration\scenes\act3-splat
node tools/build-local.mjs     # 改过 src/ 就必须重建 viewer-local.js（C1 开头会校验 mtime）
```

所有命令都必须经过全局浏览器串行锁（避免多个 chrome 抢 CPU 导致计时/像素判据失真）：

```powershell
pwsh -NoProfile -File E:\Integration\_work\tools\run-browser-test.ps1 -Name <name> -TimeoutSec <n> -Command "<cmd>"
```

**端口**：5 条命令全部自带 http server（`listen(0)`，只服 act3 根目录或仓库根目录），
不依赖 8123 / 8124 / 8134。需要打已有服务时用显式环境变量（`ACT3_URL` / `SHELL_URL`），
脚本里没有再写死的默认端口。

## 5 条命令（串行）

实测（2026-11-22，无浏览器争用，src 快照 `main.js 90f2d6…` / `screen.js 5cea68…`，
1280×720、cards=0 基础态）：**5 条合计 82.1 s**（不含 `node tools/build-local.mjs` 的 0.5 s）。
审计报告里的 3.5–4.5 min 是按"每页 4.6 s × 页数"推的，实测冷启动比那快得多。

| # | 命令 | 唯一负责的失败信号 | 实测耗时 |
|---|---|---|---|
| **C1** | `node test/avenue-stills.mjs` | 演出流程 / 布局 / 拱廊几何 / 点云任何一处坏 | 16.8 s |
| **C2** | `node test/frost-map.mjs` | 标题毛玻璃坐标系坏了（uv、逐字形对位、视差刚性、bloom 污染） | 14.9 s |
| **C3** | `node test/line-noise.mjs; node test/poke.mjs` | 标题段"线 / 光斑 / 叶浪"的呈现与交互坏了 | 21.0 s |
| **C4** | `node test/shell-e2e.mjs` | 外壳跨幕协议/集成坏了（iframe 加载、真键盘、点击→标题） | 12.3 s |
| **C5** | `node test/bench.mjs 1280x720` | 性能回退：标题段稳态 <55 fps 或 worstFrame >33 ms | 17.1 s |

一条条复制：

```powershell
pwsh -NoProfile -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act3-c1 -TimeoutSec 300 -Command "cd 'E:\Integration\scenes\act3-splat'; node test/avenue-stills.mjs"
pwsh -NoProfile -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act3-c2 -TimeoutSec 300 -Command "cd 'E:\Integration\scenes\act3-splat'; node test/frost-map.mjs"
pwsh -NoProfile -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act3-c3 -TimeoutSec 300 -Command "cd 'E:\Integration\scenes\act3-splat'; node test/line-noise.mjs; node test/poke.mjs"
pwsh -NoProfile -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act3-c4 -TimeoutSec 200 -Command "cd 'E:\Integration\scenes\act3-splat'; node test/shell-e2e.mjs"
pwsh -NoProfile -File E:\Integration\_work\tools\run-browser-test.ps1 -Name act3-c5 -TimeoutSec 200 -Command "cd 'E:\Integration\scenes\act3-splat'; node test/bench.mjs 1280x720"
```

## 每条命令的判定信号（红了先看这里）

### C1 `avenue-stills.mjs`（吸收 curb-composition + avenue-coverage）
- **开头**：`viewer-local.js` 的 mtime 必须 ≥ `src/` 里最新文件，否则 fail 并提示
  `node tools/build-local.mjs`（防"绿着测旧包"）。
- 第一段走 **自带 http 的 `/offline/`**（`offline=true` + `points.bin` 返回 500）：
  必须加载的是 `viewer-local.js`；坏 bin 提示"文件大小不符"；选对 bin 后 `#pick` 隐藏。
- 第二段完整流程（时间锚点相对 `clickT`）：white-hold → notice → messages → 打字 →
  `#screen` 2 个 `.chat-bubble.on` → `#replybar` 激活但**不可见**（`.on`+`.kb-hidden`，按
  `getComputedStyle` 判实际可见度）→ 屏内 `.screen-composer` 才是可见输入 UI（`#screen.kb-on`）→
  sent → raise →
  `#echo` 光球在屏内 → title；`#print-reply` / `#print-photo` 正确；
  首字墨高 ≥ 视口 1/3；拱廊几何 30 条（4 拱/14 marks/7 strings、柱垂直、半圆、
  消失点 <0.15、三级线宽/透明度递减、16:9 开口比 1.5±.05 且净高≥5.3 m）；
  右侧线组不压标题；`.resonance` 出现→2.6 s 内消失；
  点云 detail 开关不开洞（3 组姿态）；32 s 后仍 title 且未发 end；
  390×844 竖屏 4 字形都在屏内且顺序对；坏图被拒、GIF 换图成功；`pageerror=[]`。
- 红色含义：上述**任一**断言 → 演出/布局/几何/点云回归。

### C2 `frost-map.mjs`
- shader uv 与页面单应 5 点差 ≤0.006；逐字形纸面 `|dx|,|dy|≤1.2`、`|dw|,|dh|≤2.5`；
  4 个鼠标姿态下屏幕空间最佳位移 ≤2 px、spread ≤2、IoU≥0.6；
  毛玻璃 on/off 的 `outsideMean≤2.5` 且 `insideMean>10×outside`；`pageerror=[]`。
- 红色含义：毛玻璃坐标系（uv/字形对位/视差/bloom 污染）坏了。

### C3 `line-noise.mjs` + `poke.mjs`
- line-noise：reveal 前无光斑（占画布面积比 <0.05%）；早期 < 稳态的 85%；稳态 >0.4%；
  7 线 / 14 斗拱 / 21 组 / spawns>0 / 每线≥3 个光斑；u 位移 ∈(0.01,0.45) 至少 5 条；
  alpha min<0.25 & max>0.6；画布 bright>0.02% 面积、halo>1.5×bright、alpha 桶数≥5；
  无 `.glow-veil`、只 1 个 `.light-sheet`；hover 后某线 >2.5×底亮度、最亮 >3×；
  glint 长度 >40；斗拱/柱波纹可点亮；衰减只降不抖且至少回落 30% 的回落距离；
  fade mask 三值 [0]<0.02 [2]<0.02 [1]>0.95。
- poke：手机段 poke=0；title 段 pokeCount>0；带内 bandPct>4；
  **带外变化 ≤ 带内变化的 20%**（相对判据）；concentration>0.5；
  t=22.7 与无扰动参照页相比：带内残差 < 拨动时的 25%、不再集中在带内、max 差 ≤ 拨动时 40%；真实 pointermove 使 `pokeData().n>0`；errors=[]。
- 红色含义：装饰线/光斑的呈现或指针交互坏了（不是几何/流程）。

### C4 `shell-e2e.mjs`
- `shell/index.html` → `Shell.activate('act3')` → iframe 内 `__act3.ready()`；
  ready 消息 >0 且带 payload；progress ≥1 且带 payload；iframe 内真键盘 `typed==='好'`；
  Enter → phase `tap`；点击 → phase `title`；pageerror/console error 为空。
- **只记录不判**：`orb:spawn` / `orb:project` / `orb:hide` / `end` ——
  当前 `src/main.js` 只实现 `ready/progress/input`（`msg.js` 的 `sendOrb*` / `sendEnd`
  没有被调用），脚本把它们写进 `gaps` 字段。这是产品缺口，不是测试能修的。
- 红色含义：外壳集成链（iframe 加载 / 真键盘 / 点击放下手机→标题）坏了。

### C5 `bench.mjs 1280x720`
- `?bench=1` 就绪后先预热 70 帧，然后 `advanceTo(16.2)` 把**测量窗口挪到标题段稳态**
  （旧版停在 t≈9.5–15.7，采的是 raise→title 过渡）；5 s 内 `phase` 必须是 `title`。
- 判定：`fps>=55 && worstFrameMs<=33`；`DSH_CHROME_COUNT>4` 时标记 `contended` 并跳过判定
  （run-browser-test.ps1 会设置这个变量）。
- 测的是**点云基础路径 + cards=0**（与 C1/C2/C3 的观察面一致；逐字卡片层与正在并入的
  手机真模型层各算一条独立预算，见 `bench.mjs` 头注）。要看生产路径就把 `ACT3_URL` 指到
  仓库根服务的 `/scenes/act3-splat/viewer.html`。
- 留痕：一行 `BENCH {...}`，含 `viewer.html` / `points.bin` / `src/main.js` 的 md5、
  `gpu`、canvas、phase、t、contended、pass。
- 注意：判据只看 `DSH_CHROME_COUNT`（看不到用户自己开的 Edge 等 GPU 占用）。本机实测
  57.1–58.0 fps 连过 4 次；机器上同时有别的浏览器/GPU 负载时会掉到 54 左右（会红）。
  先确认是不是外部争用，再怀疑性能回退。
- 红色含义：标题段性能回退（或 bench 窗口没落在 title）。

## 人审工具（不进取收集合，不参与判定）

| 文件 | 用途 |
|---|---|
| `test/shots.mjs` | 九个分镜一键出 `?shot=` 图（默认 640×360；`both` 出无后期对照） |
| `test/flow-stills.mjs` | 1440×810 四个时刻的 canvas / DOM / 合成图（唯一"canvas+DOM 真观感"证据） |

两者也自带 server；`shots.mjs` 支持 `ACT3_URL` 指向已有服务。

## 模块（不单独跑）

- `test/curb-composition.mjs` — 拱廊几何 30 条，被 C1 调用。
- `test/avenue-coverage.mjs` — 点云 detail 开洞，被 C1 调用。

## 已退役

`../tools/legacy-tests/` 里有 25 个历史取证脚本（零断言、只打印）。它们只做留档，
端口仍沿用旧默认值（8123/8124），不属于验收。
