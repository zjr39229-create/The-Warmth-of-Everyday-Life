# test/gpu — 真实 GPU 下的「串珠(banded beads)」取证 + before/after 判定

本目录只有两个脚本 + 本文档。目的：给 **post 管线改写** 造一把可复现的尺子。

| 文件 | 作用 |
|---|---|
| `capture.mjs` | 真 GPU 启动 → 逐时间点 pose-lock → 截图 PNG → PNG 像素上跑 bead 指标 → 稳态帧时间/调用量 → `report.json` + `summary.md` |
| `compare.mjs` | 把两组 `capture` 产物（before/after 目录）按 t 配对，算亮度一致性、多尺度 SSIM、bead/dash 回归，给 PASS/FAIL |
| `README.md` | 本文件 |

`ROOT = scenes/act1-phone/act1-scene`。产物默认写 `ROOT/.tmp/rewrite-baseline/<tag>/`（`.tmp/` 已 gitignore）。

---

## 1. 用法

```bash
cd scenes/act1-phone/act1-scene

# 基线（改动前构建）：dpr1.5 有头 / dpr1.5 无头 / dpr1 无头
node test/gpu/capture.mjs --url=.tmp/rewrite-baseline/builds/before-HEAD.html --tag=baseline      --dpr=1.5 --headed
node test/gpu/capture.mjs --url=.tmp/rewrite-baseline/builds/before-HEAD.html --tag=baseline-dpr15 --dpr=1.5
node test/gpu/capture.mjs --url=.tmp/rewrite-baseline/builds/before-HEAD.html --tag=baseline-dpr1  --dpr=1

# 暗场补充（串珠在这个配置下对比度最高，主口径 beads 才有信号）
node test/gpu/capture.mjs --url=.tmp/rewrite-baseline/builds/before-HEAD.html --tag=baseline-dark --dpr=1 --quality=0 --fog=off --times=30,70,95

# after：定稿后同参数跑一遍，然后
node test/gpu/compare.mjs --before=.tmp/rewrite-baseline/baseline-dpr1 --after=.tmp/rewrite-baseline/after-dpr1
```

参数（全部有默认值，见 `capture.mjs` 头部注释）：
`--url --out --tag --dpr=1|1.25|1.5 --headed --width --height --times=30,45,70,95
--quality=0|1|2|auto --fog=on|off --pose=x,y,z,yaw,pitch --settle=<ms> --frames=<n>`

**A/B 铁律**：before 与 after 必须 `--dpr`、`--quality`、`--fog`、`--times`、`--pose`、`--headed` 全一致。
`compare.mjs` 会检查两版 tier / 内部分辨率是否相同，不同会判 FAIL。

---

## 2. 截图协议（为什么这样拍）

每个时间点都完整重跑一遍 **pose-lock**：

1. `clock.pause()` → `freezeHandheld(true)` → `seek(t)` → `clock.pause()`；
2. `quality.auto = false` + `setQuality(N)`（**每张截图前都钉死档位**，否则自适应跳档会让
   before/after 的 `resScale` 不同，视觉差异无法归因）；
3. `setPose(x,y,z,yaw,pitch)` + `skipFade()`；
4. `post.fogEnabled = (--fog)`；
5. 等 2 帧 + `--settle`(默认 150ms) + **收敛等待**：轮询 `post.dof._smoothStrength/_smoothMaxCoc/
   _smoothFocus` 三次不动且 `post.dof._speed < 0.05`（最多 90 帧），不收敛会写进 `warnings`。

第 5 步不是可选项：DOF 的平滑用真实 dt 做指数逼近，镜头瞬移还会把 `_speed` 顶起来触发动态模糊。
**实测同一参数两次运行，一次拍到「糊成一团的钟面」（dash=10）一次拍到「清晰的串珠」（dash≈800）**，
就是这个引起的。加了收敛等待后同一姿态重复 3 次：dash 823/810/819、meanLum 0.58189/0.58201/0.58188。

默认姿态＝暗场走廊（老探针 g16–g20 的同一机位）：
`x=27, y=16.8, z=12.0, yaw=-π/2, pitch=-0.02`（4 层楼面，朝走廊纵深）。

---

## 3. 指标

### 3.1 `beads`（验收主口径，严格按任务定义）

PNG 由 **Chrome 页面内解码**（`data:` URL → `Image` → canvas → `getImageData`），不引第三方 PNG 库。
逐像素亮度 `lum = (0.2126R + 0.7152G + 0.0722B)/255`（sRGB 直接加权）。3×3 邻域（**含中心像素，9 个样本**，
边界 clamp 复制）的 `mean9` / `median9`，同时满足：

```
lum >= max(0.055, 2.2 * median9)   且   lum >= 1.8 * mean9   且   mean9 < 0.45
```

记 1 个 bead。输出 `beads`、`beadsPerMegapixel`、16×16 `heatmap`、`meanLum`/`medianLum`。

### 3.2 补充诊断（**不是**验收口径，只为在默认配置下也能做 A/B）

| 键 | 定义 | 为什么需要 |
|---|---|---|
| `diagnostics.dash` | `mean8(8 邻域, 不含中心) < 0.55` 且 `v >= 1.10*mean8` 且 `v-mean8 >= 0.015` | **默认配置（tier2 + fog on）下串珠只有约 1.2× 的局部反差**，主口径 2.2× 根本数不到（beads=0）。dash 数得到，且能区分 before/after（见 §5 校准） |
| `diagnostics.beadsRelaxed` | 把 2.2×median/1.8×mean 放宽到 1.6×/1.6×，阈值下限 0.10，暗区门槛不变 | 暗场配置下的中间口径 |
| `lumP` | p01/p05/p50/p95/p99 亮度分位数 | Lead 要的亮度一致性判据 |

### 3.3 perf

每个时间点 pose-lock 后丢 15 帧预热，再采 120 个原始 `rAF` 间隔，报 `fps.p50/p90/mean`（并附 `msP50`），
`aggregate.avgFpsAllFrames` 是全部时间点所有帧并池后的 fps 均值（与 per-time `fps.mean` 同口径）。
调用量取 `__TEST.post.stats.calls/triangles`（见 §6），读数时刻的 `engine.renderer.info.render` 另存 `infoRender`。

### 3.4 compare.mjs

- `meanDiffPct`（相对 1% 判据）、`lumP` 差、`fracPixelsDiffOver1pct`、`maxAbsDiff`；
- **多尺度 SSIM**：11×11 高斯窗（σ=1.5），1x（像素级）+ 2x/4x（box 降采样后结构级），
  每个尺度各给「全局」和「去边缘掩码」两份。去边缘掩码 = 两图 3×3 梯度都 < `--edgeThr`(默认 0.035)，
  这样「把明暗交界上的串珠修掉」不会被当成画面变了；
- `beads / dash / beadsRelaxed` 的 before→after 变化、tier 与内部分辨率是否一致、fps 是否退化 > 3%；
- 17×17… 实际是 16×16 分块 SSIM 热力图（`blockSsim`），用于定位差异落在画面哪一块。

---

## 4. 本机事实（AMD Radeon 890M / ANGLE D3D11，2026-11-21 实测）

- 渲染器：`ANGLE (AMD, AMD Radeon(TM) 890M Graphics (0x0000150E) Direct3D11 vs_5_0 ps_5_0, D3D11)`
  —— 真 GPU，不是 SwiftShader。`capture.mjs` 启动时**双重复检**（空白页 + 业务页面 canvas），
  命中 `swiftshader|llvmpipe|software` 直接 `exit 2`，不静默降级。
- **`--dpr` 不改变内部分辨率**！`engine.desiredInternalSize()` = `clamp(round(innerWidth*0.82), 900, 1440)`，
  `renderer.setPixelRatio(1)`。1280×720 CSS → 内部 1050×591（tier2）/ 903×508（tier1）/ 756×426（tier0）。
  `--dpr` 只影响 ①截图输出像素（dpr1.5 → 1920×1080 截图，由 1050×591 放大）②页面 `?dpr=` 透传给手机层 RT 上限。
  所以 **beads/dash 的绝对值不能跨 dpr 比较**，`beadsPerMegapixel` 也只能同类比。
- **自适应画质在本机会掉到 tier 0**：tier2 下平均帧时间约 24–33ms > `DOWN_AVG_MS=17.5`，`quality.js` 1.2s
  持续超标就降档，实测进入后几秒内 2→1→0（内部分辨率 756×426）。所以 A/B 必须 `--quality` 强制同档。
  真实玩家在这台机器上看到的是 **tier0**（也正是串珠最明显的档位）。
- 帧时间双峰：p50 常出现 20/30/60 三档（20 ≈ 50ms、30 ≈ 33ms、60 ≈ 16.7ms），同一配置不同运行
  mean fps 波动 ±15%。p50/p90 都要看，别只看 mean。
- **headed 比 headless 慢**（同一构建 dpr1.5：有头 mean 33.6fps vs 无头 38.5fps）。A/B 必须同模式。

---

## 5. 当前构建（before-HEAD）的实测结论

构建快照：`before-HEAD.html` = `git HEAD:./index.html`，md5 `1B7D178DA73E289DFF1570AAFB5D7264`，
5911543 B（与 Lead 备份的 `index-v1.html` 字节相同）。改动前的 `src/render/post.js` 也存为 `before-post.js`。

主口径（tier2 + fog on，canonical 暗场走廊机位，dpr1，最终一轮）：

| t | beads | dash | meanLum | p05 | p50 | p99 | fps p50 | fps p90 | fps mean |
|---|---|---|---|---|---|---|---|---|---|
| 30 | 0 | 205 | 0.7511 | 0.5641 | 0.7610 | 0.9453 | 30.0 | 60.2 | 37.0 |
| 45 | 0 | 142 | 0.7044 | 0.4985 | 0.7136 | 0.9199 | 29.9 | 60.2 | 33.3 |
| 70 | 0 | 623 | 0.5849 | 0.3515 | 0.5870 | 0.8720 | 30.0 | 60.2 | 36.6 |
| 95 | 0 | 5104 | 0.2583 | 0.0784 | 0.2311 | 0.6860 | 29.9 | 60.2 | 32.7 |

（整段 476 帧并池平均 fps 34.9；dpr1.5 三组见 `.tmp/rewrite-baseline/*/report.json`）

> 重复性：同一构建同一姿态连拍 3 次 dash 823/810/819、meanLum 0.58189/0.58201/0.58188；
> 跨 session 单拍 810。**不同 session 之间 dash 绝对值有 ±5~10% 浮动**（chunk 流式状态/颗粒相位），
> 所以 before/after 判定要看「是否大幅下降」（例：HEAD 614~823 → WIP 126，约 1/5），不要拿个位数当阈值。

- **主口径 beads 在默认配置下恒为 0**：串珠在 tier2 + fog on 时确实存在于渲染结果里（钟面/窗框上有
  肉眼可见的虚线状亮点，见 `.tmp/rewrite-baseline/*/` 的 2x 裁剪图），但局部反差只有约 1.2×（实测
  暗区 `v/mean8` 的 p99.9=1.108、max=1.253），达不到验收定义的 2.2×median。
  能数到 beads 的只有暗场/低档位配置（例：同机位 tier0+fog off 时 dash≈17300；老探针 `g16-00-dark-base.png`
  上主口径 beads=151）。
- dash 的 before/after 校准：同一姿态/tier/dpr，**HEAD 614**（另一轮 754–823）vs **WIP 改写 126**（约 1/5）。

## 6. `window.__TEST` 实测面（写脚本前先看这节）

可用且好用：

- `__TEST.clock.pause()/t`、`__TEST.seek(t)`、`__TEST.freezeHandheld(true)`、`__TEST.setPose(x,y,z,yaw,pitch)`、
  `__TEST.skipFade()`、`__TEST.waitFrames(n)`、`__TEST.waitChunks(maxFrames)`、`__TEST.setQuality(n|'auto')`；
- `__TEST.post.width/height/baseWidth/baseHeight/resScale/qualityTier/fogEnabled/giEnabled/dofEnabled/
  bloomEnabled/aaEnabled/fade` —— 任务里猜的 `post.width/height/resScale/qualityTier` **确实存在**；
- `__TEST.post.stats.calls/triangles/geometries/textures`（post.js 在场景 pass 后从 `renderer.info.render` 抄的）；
- `__TEST.post.dof._smoothStrength/_smoothMaxCoc/_smoothFocus/_speed`（收敛等待靠它）；
- `__TEST.quality.tier/auto/forced`、`__TEST.engine.renderer`、`__TEST.getPerf()`（fps/avgMs/internal/css/calls/
  triangles/dpr）；
- `__TEST.narrative.state`、`__TEST.story.*`、`__TEST.pedestrians.autoSpawn`。

坑：

1. `engine.renderer.info` 每帧在 post 开头 `reset()` 且不重复 reset，**读的时刻不同数不同**（会读到半帧）。
   要稳定值用 `post.stats`（场景 pass 口径），别用裸 `renderer.info`。
2. 相机瞬移后世界 chunk 还在流式生成：同一姿态连拍时 `calls` 会在 26~127、三角 98k~327k 之间跳
   （新区域还没生成完）。第一张图前必须 `waitChunks(200)`，否则会拍到空场景。
3. `post.dof` 的平滑/相机速度、`post.fade`、自动曝光、GI 时域历史都需要**真实 dt**收敛，光 `waitFrames`
   在前几帧是拿不到稳定画面的（见 §2）。
4. **没有**「等画面稳定」的现成 API，本脚本自己轮询 DOF 状态量。
5. 1x 像素级 SSIM 在本工程**到不了 0.97**：同构建同姿态两次独立运行实测
   1x 0.9459 / 去边缘 0.9545 / 2x 0.9573 / 4x 0.9712，meanLum 差 0.07%、dash 差 1.1%。
   原因是场景自带动画胶片颗粒(uGrain)/dither/时域 GI/浮点抖动。验收请用「相对噪声地板（-0.01）」
   或看 2x/4x，而不是绝对 0.97（`compare.mjs` 已内置该噪声地板常量）。
6. `--quality=auto` 会跳档，不要用于 A/B；`?quality=2` 与 `setQuality(2)` 都在每张截图前执行。

---

## 7. 目录

```
.tmp/rewrite-baseline/
├── builds/               before-HEAD.html（=git HEAD 构建）、before-post.js、current-*.html（WIP 快照，作废）
├── baseline/             ★ 主基线：dpr1.5 + headed，times 30/45/70/95
├── baseline-dpr15/       同上但 headless（核对 headed/headless 差异）
├── baseline-dpr1/        dpr1 headless
├── baseline-dark/        补充：quality=0 + fog=off（主口径 beads 有信号的暗场）
├── rep2/ rep3/           同一构建重复运行（噪声地板校准：dash 819/810，SSIM 0.9459）
└── probe-*/ smoke*/      取证过程中的探针（可删）
```

`report.json` 每张图都带：`file / imagePixels / beads / beadsPerMegapixel / diagnostics / lumP / heatmap /
fps{p50,p90,mean,msP50} / calls / triangles / infoRender / locked{tier,internal,resScale,fogEnabled} /
settle{frames,converged} / state{post,stats,canvas,css,dpr}`。
