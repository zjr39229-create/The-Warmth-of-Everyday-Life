# 点云道具自查工具（通用，任何一幕可用）

把"粒子散不散"从感觉变成可测量的三条判据，出图 + 出报告 + 直接 PASS/FAIL。
第三幕的 U18 就是靠它定位到"道具继承场景漂移"这个根因的。

## 判据（通用验收，2026-11-13 lead 定）

| # | 判据 | 阈值 | 含义 |
|---|---|---|---|
| 1 | 抠图 bbox 外组件数 | **= 0** | 形状轮廓之外不能有游离点 |
| 2 | 连通域数量 | **≤ 点数的 1%** | 不碎成一片散点（点之间连续） |
| 3 | 点径/点距一致性 | **(max-min)/p50 ≤ 5%** | 同类点径统一，不出现"毛边" |
| 附加 | 程序侧轮廓外点 | **= 0**（`stats.pointsOutside1mm`） | 生成阶段就没有越界点 |

## 用法（第三幕手机，已跑通）

```powershell
# 1) 探针：隔离渲染 + 截图 + 采集统计
node tools/pointcloud-selftest/probe.mjs `
  --url http://127.0.0.1:8123/scenes/act3-splat/viewer.html `
  --query "scene=0&hud=0" --shot enter `
  --isolate "flatbg=1&post=0&rays=0&dof=0&bloom=0&screen=0" `
  --hide "phone=0" `
  --stats "window.__act3.phoneStats()" `
  --out _work/shots/selftest-act3-phone

# 2) 出报告（PASS/FAIL + 标注图）
python tools/pointcloud-selftest/report.py --dir _work/shots/selftest-act3-phone --name "act3 手机"
```

产物（`--out` 目录）：`isolated.png`（道具单独）、`without.png`（无道具对照）、`probe.json`、
`report.md` / `report.json`、`report_annotated.png`（bbox + 越界组件标红）。

## 第二幕 / 其他道具怎么接

**方案 A（推荐）：给页面加一个"隔离渲染"开关**（第三幕叫 `?flatbg=1`）：
- 不画天空、清屏用固定底色（黑或洋红）；
- 关后期（post=0 / 关 DOF·bloom·光柱）；
- 只画被检道具（其它场景点云、DOM 层关掉）。

有了它，探针直接 `--isolate "flatbg=1&post=0&..."` 即可，抠图是精确的。

**方案 B（不改代码）：用房子的差分模式**
```powershell
node tools/pointcloud-selftest/probe.mjs --query "..." --shot ... --hide "<隐藏道具的 query>" --out ...
python tools/pointcloud-selftest/report.py --dir ... --mode diff
```
注意：差分对齐要求"道具与背景颜色差异足够大"，同色区域会出现假洞（第三幕最早遇到过）。

**点径一致性需要页面的统计 hook**（可选，没有就标 N/A）：
在 `window.__xxx` 暴露一个函数，返回：

```js
{ count, sizeOverSpacing: { min, p50, max },   // 每个点的 屏幕点径 / 屏幕点距
  pointsOutside1mm,                            // 可选：生成阶段越界点数
  maxOutsideBody_mm }                          // 可选
```
第三幕实现见 `src/scene/phone.js` 的 `Phone.stats()`：遍历 16B 记录 → 投影 → 用与 shader 相同的
`uDotRatio` 公式算点径，除以该点的屏幕投影间距。

也可以先用 `--count` 手动传点数，只跑判据 1/2。

## 已知坑（第三幕踩过的）

- **道具继承了场景的全局漂移**（`p += uDrift * 0.010 * 波动`）：近景道具必须 `drift = 0`，
  否则每个点每帧抖 ±1cm（0.26m 处 ±33px），bbox 会明显偏大、连通域暴涨。先用本工具量 bbox 与连通域最容易发现。
- 渲染截图要**关 DOF**（`dof=0`）：近景道具被 DOF 糊了之后粒子会连成片，判据会失真。
- 若页面用的是洋红底，本工具会自动识别（`mode=magenta`）；黑底走亮度阈值。
