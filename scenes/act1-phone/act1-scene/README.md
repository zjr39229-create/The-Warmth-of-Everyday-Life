# 《市井烟火·百味人间》第一幕

暮色里的教学楼、追着人走的消息、往下延伸的楼梯。这一幕由观众自己走完；不需要读完所有消息，手机里的事和眼前这条路可以同时发生。

## 试玩

- 用桌面浏览器打开 `index.html`，无需服务器或联网。独立试玩在第一幕黑场结束，不启动第二幕。
- 点击「进入教学楼」，用 **WASD / 方向键** 移动、鼠标转身。**Esc** 释放鼠标，再点击画面恢复。
- **滚轮向下抬起、向上放回**。抬起后，移动鼠标操作屏幕；按住左键上下拖动浏览，聊天中右拖返回，任务消息左拖露出操作。

## 头颈与握持试样

从开场向教室门口走两步，停下向两侧扫视，再抬起手机。抬到一半时反向滚轮，最后完整抬起点进会话。用 `index.html?motion=legacy` 可对照上一版运动。

- 身体计算一份步态与碰撞输入。头颈有独立支撑弹簧和眼位转轴，取景方向仍由鼠标控制。肩臂负责手机位移，躯干在快速扫视后才逐步跟上。
- 滚轮设定握持高度，临界阻尼保留反向时的当前速度。手腕沿肩部可达弧线运动，肘部由固定臂长解算；接近阅读位置才把屏幕转向眼位，使用屏幕世界距离换焦。
- 第一版使用现有机身和程序化肩肘腕姿态，后续实拍可以用来校准脚步、转腕和换焦的时序。本轮入口与覆盖到的原始文件备份在仓库根 `.tmp/act1-before-grip.tar`，复原后新增的 `src/phone/grip.js` 无入口引用。

## 构建与验证

老电视镜头在第一幕默认启用。入场光球停在教室门外，实体核心进入场景深度和 HDR 泛光，横向星芒只从深度上可见的核心生成。坠落期间剧情和物理继续按实时更新，画面、手机和屏幕共同逐段降到 12 fps，落点硬切保持即时。本轮改动前的快照位于仓库根 `.tmp/act1-before-crt.tar`。

鱼眼使用满屏超扫，景深使用固定孔径采样与 HDR 预滤波。光球的 256 像素立方体阴影每秒最多更新 15 次，实体光核被墙挡住时，门洞内可见的几何和雾气仍由同一盏点光照亮。本轮回滚包位于仓库根 `.tmp/act1-before-lens-light-full.tar`。

间接光在半分辨率沿真实场景的几何代理追踪一次反射，按世界空间位置与法线验证历史和重建边界。AO 从合成中估算的环境填充量扣除，窗影、光球的直射和星芒各自使用独立的遮挡。雾的采样深度连续变化，每条视线在可见表面处结束。本轮改动前的快照位于仓库根 `.tmp/act1-before-gi-rebuild.tar`。

修正光照管线引入的异常亮斑：雾里光球的立方体阴影原点改为光源世界坐标（`PointLightShadow` 不写 `shadow.matrix`，旧写法恒得世界原点，光球被墙挡住时雾中仍会亮出不该有的光斑/漏光）；方向光自定义 PCF 在阴影相机视锥外按 three 语义返回全亮、边界淡向亮（旧写法返回全阴影，会在贴图边界压出一条没有遮挡者的暗带）。改完需 `node build.mjs --minify` 重建 `index.html`。

白模轮廓上（门框 / 窗框 / 墙面横线 / 道具剪影）的亮斑与虚线，根因是 **HDR 场景 pass 没有硬件 MSAA**：单采样硬边在同分辨率的 FXAA 下无法恢复亚像素覆盖，最终 pass 放大（低画质档内部 0.72x）后这些边缘被"珠串化"。现在 `sceneRT` 开 4x MSAA（`post.msaaSamples` 可调，0 关闭；保留 `depthTexture`，GI/雾/DOF 的深度消费不变），另外半分辨率 GI 解析在轮廓/细线处不再淡到 0（改用通过校验的样本归一化、全被拒时回退最近有效 texel），接触阴影保持连续。同机位、同会话 A/B 证据见 `.tmp/bug-hunt2/msaa-ab.png`（samples 0 → 4）。改完需 `node build.mjs --minify` 重建 `index.html`。

浏览器验收必须跑在**真实 GPU** 上：`test/_browser.mjs` 现在只要拿到硬件渲染器就直接使用（AMD/Intel/NVIDIA 都行），只有检测到 SwiftShader/llvmpipe 这类软件光栅化器才回退。旧规则要求 NVIDIA，导致在 AMD/Intel 机器上所有验收都静默跑在 SwiftShader 上，只在真实 GPU 出现的渲染缺陷全部漏检。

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

## 后期管线 v2（本轮重写，2026-11-21）

- 说明文档：[docs/渲染管线-v2.md](docs/渲染管线-v2.md)（帧图、不变量 I1–I6、串珠为何不可能、真 GPU A/B 与性能数字）。
- 新增 `src/render/pipeline/`：`graph.js`（HDR 目标池 / 权威开关 / 分辨率策略 / 消毒）、`composite.js`、`optical.js`、`pyramid.js`、`bokeh.js`、`final.js`。`src/render/post.js` 变薄为编排层，公开面与旧版逐项兼容。
- 关键不变量：**单源取样**（final 只读一张已解算 HDR）、**显式降采样**（不依赖 RT 的隐式 mip）、**夹逼上采样**（½ 分辨率缓冲不得把暗像素顶亮）、**开关权威**（外部写过的 `post.dofEnabled` 等不再被 `setQualityTier` 覆盖）。
- 证据工具：[test/gpu/README.md](test/gpu/README.md) —— `capture.mjs`（真 GPU 取证 + 串珠/虚线指标 + 帧率，命中 SwiftShader 直接退出 2）与 `compare.mjs`（before/after 配对判定）。
- 验收口径：真 GPU（非 SwiftShader）+ 同姿态 + 同 tier + 确定性时钟。之前「验收在软件光栅化器上跑」的盲区已在 `test/_browser.mjs` 修掉。
- 回滚：`git tag pre-pipeline-rewrite`；`git checkout pre-pipeline-rewrite -- scenes/act1-phone/act1-scene`。
- 已知既有失败（与渲染无关，HEAD 上同样失败）：`test/e2e/phone.mjs` 的 `pitch=-66° → phoneIn>0.9`、`test/e2e/round2-trip-finale.mjs` 的 trip 触发。
