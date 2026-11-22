# legacy-tests · 已退役的第三幕取证脚本（25 个）

这里是从 `../../test/` 移出来的历史脚本：**全部零断言、只会打印**（另有两个靠
`process.exitCode` 表达的旧门禁：`photo-test.mjs` / `u18-probe.mjs`，其覆盖点已被
`test/avenue-stills.mjs` 与 C4/C5 吸收）。它们不再是验收的一部分，只做留档/应急取证。

## 为什么退役

审计（`.tmp/act3-rework/04-gates-audit.md`）结论：35 个脚本里只有 5 条能真正抓到回归，
其余 30 个是过去两轮开发的现场取证工具。验收已收敛到 `test/README.md` 里的 5 条命令。

## 覆盖点被谁吸收（速查）

| 脚本 | 原覆盖 | 现归属 |
|---|---|---|
| `verify-act3.mjs` | 全流程 + 真键盘 + fps + build md5 | 流程→C1/C4；fps→C5；md5/gpu 已搬进 C5 `BENCH` 行 |
| `photo-test.mjs` | 照片接收 4 判据 | C1（坏图=false / 换图 / postMessage / 旧 src 保持） |
| `u18-probe.mjs` | 手机点云统计 | 人工复核（`fields` 缺口，见审计 §8-3） |
| `perf-probe.mjs` | 两档 fps + GL caps | fps→C5；GL caps 属一次性环境摸底 |
| `frost-look.mjs` | t=20 一帧合成 + POP | 合成→`test/flow-stills.mjs`；POP→C2 |
| `title-contrast*.mjs` / `title-probe.mjs` | 标题 opacity/rect/对比 | C2 + C1 + `test/shots.mjs` |
| `highlight-probe.mjs` | 高光占比/p99（实际没算） | 无（若需要，C5 加两行直方图更便宜） |
| `edge-probe.mjs` | 手机边框三变体 | C1（`#screen`/竖屏重排） |
| `entry-eye-probe.mjs` | 拾起→站立 0.6 s 过渡 | 无自动替代（审计 §8-5） |
| `keyboard-probe.mjs` | 屏内键盘逐键点击 | 无自动替代（审计 §8-2） |
| `chat-probe.mjs` / `chat-diag.mjs` / `chat-debug.mjs` | 聊天层位置/样式/时序 | C1（气泡数 / replybar 状态） |
| `dissolve-*.mjs` | 放下手机→粒子溶解 | C1（raise 帧 + `#echo`）；分镜由 `shots.mjs` 出 |
| `photo-fixture-probe.mjs` / `photo-msg-probe.mjs` / `phone-photo-probe.mjs` | 照片呈现取证 | C1（`#print-photo` src + naturalWidth + 换图） |
| `capture-photo-fixture.mjs` | 生成 `test/fixtures/act2-photo.json` | 文档化工具步骤；会写仓库文件，**绝不能当门禁跑** |
| `canvas-only.mjs` / `phone-extent-debug.mjs` / `debug.mjs` | 一次性诊断 | C1 已带 `pageerror=[]` |

## 注意

- **端口仍是旧的**：这些脚本里 `ACT3_URL` 默认 8123 / 8124，`SHELL_URL` 默认 8123。
  要用就先起服务并显式传 `ACT3_URL`；它们不参与验收，所以没有做端口统一。
- 路径已按新位置修过（`ROOT` 多一层 `..`，playwright 的 `createRequire` 路径改成
  `../../../act1-phone/...`），`node --check` 全部通过；但 MIME / fixture / 端口等
  行为保持退役时的原样，不保证在当前 src 下仍然"有意义"。
- `test/fixtures/act2-photo.json` 仍留在 `test/`，C1/C2 都在用。
