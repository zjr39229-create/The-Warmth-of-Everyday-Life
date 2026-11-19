# 《市井烟火·百味人间》第一幕

暮色里的教学楼、追着人走的消息、往下延伸的楼梯。这一幕由观众自己走完；不需要读完所有消息，手机里的事和眼前这条路可以同时发生。

## 试玩

- 用桌面浏览器打开 `index.html`，无需服务器或联网。独立试玩在第一幕黑场结束，不启动第二幕。
- 点击「进入教学楼」，用 **WASD / 方向键** 移动、鼠标转身。**Esc** 释放鼠标，再点击画面恢复。
- **滚轮向上抬起、向下放回**。抬起后，移动鼠标操作屏幕；按住左键上下拖动浏览，聊天中右拖返回，任务消息左拖露出操作。

## 构建与验证

在本目录执行（需要已安装本幕 `package.json` 的依赖）：

```powershell
node build.mjs --minify
node test/run-all.mjs --only=node
pwsh -File ../../../_work/tools/run-browser-test.ps1 -Name act1-light -Command 'node test/e2e/light-occlusion.mjs'
pwsh -File ../../../_work/tools/run-browser-test.ps1 -Name act1-visual -Command 'node test/e2e/polish-review.mjs index.html .tmp/visual-review 2 1280 --visual'
```

浏览器抽查使用真实键鼠和跳时检查指定节拍。可加 `--handoff` 用独立 iframe 验证转场消息，不启动真实 shell。试玩默认自适应画质；在地址末尾加 `?quality=2` 可锁高档。演出意图见 `docs/ACT1-DESIGN-v2.md`，运行边界见 `docs/ACT1-REWRITE-CONTRACTS.md`。

## 回滚镜头、雾与脱手转场（2026-11-19）

本地快照 `.tmp/before-motion-4445833.tar` 包含改动前的源码、文档、测试、README 和独立演出，也保留了当时未提交的工作。在本目录执行 `tar -xf .tmp/before-motion-4445833.tar` 会用快照覆盖对应文件。只想对照旧版时，请解压到空目录，打开其中的 `index.html`（MD5 `4445833E98DE65C92C763C582DC66581`）。

## 回滚建模与白色校准（上一轮）

本地快照 `.tmp/before-model-22a61f3.tar` 保存了本轮开始时的源码、测试、文档及独立演出，包含当时尚未提交的修改。旧版演出的 MD5 为 `22A61F34B3FABC074882CAE7D66CFB12`。

仅预览旧演出时，在本目录运行以下命令，然后打开 `.tmp/model-previous/index.html`。

```powershell
New-Item -ItemType Directory -Force .tmp/model-previous | Out-Null
tar -xf .tmp/before-model-22a61f3.tar -C .tmp/model-previous index.html
```

需要撤回本轮且这些文件上没有后续改动要保留时，在本目录恢复以下文件。

```powershell
tar -xf .tmp/before-model-22a61f3.tar index.html README.md docs/ACT1-DESIGN-v2.md src/env.js src/render/post.js src/phone/device.js src/phone/screen.js test/unit/render-curves.mjs src/world/corridor_props.js src/world/kit.js src/world/props.js src/world/rooms.js src/world/special.js src/world/stair.js
Remove-Item -LiteralPath src/world/profiles.js
```

## 回滚上一轮光照与交互迭代

- 直接打开 `.tmp/act1-before-visual-348104f.html` 看上一版；MD5 为 `348104F4A01235989AC4BD5B62A147DB`。
- 上一轮的源码本来就未提交。若要精确恢复而且没有之后要保留的修改，在仓库根目录先按下面小节把第一幕的 tracked 文件恢复到移交基线，再执行 `git apply scenes/act1-phone/act1-scene/.tmp/pre-visual-348104f.patch`。把 `.tmp/pre-visual-polish-review.mjs` 复制回 `test/e2e/polish-review.mjs`，再把旧演出备份复制回 `index.html` 以保持字节完全一致。最后只移除本轮新增的 `src/render/shadowFallback.js`、`test/e2e/light-occlusion.mjs`，不清理其他目录。

## 回滚到移交前

- 只看旧演出：打开本机 `.tmp/act1-before-88fffc3.html`，它是旧 `index.html` 的逐字节备份（8,779,144 bytes，MD5 `A3CEDF7ED8F45038405EB2822D0FBA0B`）。
- 撤回本轮第一幕改动：确认没有后续修改要保留后，在仓库根目录运行 `git restore --source=88fffc3b053bbad26e48d52532e1ef530d439220 --worktree -- scenes/act1-phone/act1-scene`。若要恢复精确的交接前文件集，再单独移除本轮新增的 `test/e2e/polish-review.mjs`；不需要清理其他目录。
