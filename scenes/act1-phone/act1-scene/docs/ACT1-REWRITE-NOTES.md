# 第一幕重构笔记 v2（Lead 交付说明）

> 会话：2026-11-17 接手第一幕全权重写。基线：`git tag baseline-act1-rework-20261117-145517`（HEAD 69134a4）。
> 设计依据：`docs/ACT1-DESIGN-v2.md`；架构契约：`docs/ACT1-REWRITE-CONTRACTS.md`；
> 侦察证据：`_work/act1-rework/recon/01–05`；计划：`_work/act1-rework/PLAN.md`。

## 1. 这次重构做了什么（一句话）

把"靠 140 个补丁长出来的一帧"改成"**一个有唯一真相源、可 seek 重建、可分级降载的演出系统**"：
ShowClock/Director 成为唯一时间裁决点；PhoneControl 成为唯一交互模型；Orb 成为位置唯一拥有者；
Guidance 成为唯一写灯入口；Device/Screen 成为手机姿态与屏幕的唯一写者；Trip/Outro 成为收尾唯一运镜。
其余资产（白模教学楼生成、K100 GLB、DOM QQ 屏、后期链、字幕 core、行人/撞人素材）保留并升级。

## 2. 目录与模块（v2）

```
src/core/       math.js clock.js rng.js events.js               纯函数地基（node 可测）
src/show/       scenario.js director.js camera.js              剧本数据 / 时间轴导演 / 撞人镜头包络
src/app/        app.js assemble.js lifecycle.js msg.js testapi.js 组合根/接线表/生命周期/线协议/__TEST
src/phone/      control.js messages.js device.js screen.js     交互模型/消息 store/手机视觉/DOM 屏
                GlassGlare.js ScreenCursor.js ui/** page.html   玻璃反射/屏内环/QQ UI/骨架
src/world/      stream.js topo.js layout.js kit.js …           无限教学楼（保留）
                guidance.js lampRig.js                          路线灯/雾封/空气墙（唯一写灯）
                orb.js orbRoute.js orbGuide.js orbLogic.js      光球（位置唯一拥有者 + AI 状态机）
src/actors/     pedestrians.js impact.js lines.js               灰影行人/撞人编排/台词
                trip.js                                         绊倒直坠运镜
src/ui/         subtitles.js                                    字幕薄封装（继承 shared/subtitle-core.js）
src/audio/      engine.js embedded.js standalone.js cues.js     双后端音频（外壳总线 / standalone 程序化）
src/render/     post.js quality.js postfx/** fog.js sky.js …    后期/色彩曲线/画质分级
```

**唯一写者表**（违反=回归）：时间=ShowClock+Director；消息计划=Director；phoneIn/光标/份额=PhoneControl；
手机姿态/屏幕淡出/剪影=PhoneDevice；相机=Player(基础)+CameraFX(叠加)+Trip(接管)；光球位置=Orb；
灯亮度=Guidance/lampRig；剧情色彩=Director→post.applyStory；画质=Quality；trip 状态=Trip。

## 3. 关键结构决策（为什么这样改）

| 决策 | 取代的旧问题 | 证据 |
|---|---|---|
| ShowClock + `seek(t)` 纯时间轴；剧情只按 t 触发 | story.js/narrative.js 两套时钟、messages 累加 dt、位置依赖剧情 | recon 03 S-16/S-17/S-49–54 |
| Director 成为 env/post 唯一写入口 | main.js 里 focus/sun/quantize 多处写、PhoneLayer speedScale 被覆盖 | S-01/S-10 |
| PhoneControl 单模型（固定角度 + camShare 保底 + 光标顶部区） | U1→U39 六轮回归、双状态机/CTX_TABLE/liftAcc/armed 死码 | recon 02 §3.3 S1/S4/S5/S12 |
| 删除 Q/E、legacy 分支、回退开关 | `?phoneUse=e` / `?phoneAim=old` 双实现 | R09/R12 |
| Orb 位置唯一拥有者（topo 游标 + 程序化窗口 + 等待/被看见才飞） | narrative 写 beacon.pos、FINAL 26m 死码、穿墙/瞬移 | S-05、U3/U10/U28/U30/U31 |
| 光球后置绘制（DOF 之后，深度遮挡） | "光球被景深糊掉"历史已知问题 | 记忆 §9/§14-1 |
| Guidance 唯一写灯（fixture 顶点色）+ 空气墙只封身后/侧后 | 三个写者（guide/engine/stream） | S-14 |
| Trip 期间手机演出显式化（device.setScreenFade/setSelfEmission） | 旧版靠 phoneIn 冻结"碰巧正确" | S-08/S-12 |
| Outro 唯一黑场写者、transition payload 冻结 1.8s/1200ms | outro 与 screen 双写屏幕透明度、fade 双写 | S-02/S-06 |
| Post applyStory 单曲线 + drained 冻结 | uSat 恒 1.02（没黑白化）、uFocus 由未读驱动、120s 后仍变 | R32/CO-01/CO-07 |
| Quality 分级（帧时间滞回 + dwell） | 旧版无降级路径、显存/共享 GPU 现场 | PF-01/PF-06 |
| Audio 双后端（inShell 守卫） | act1 原先 0 音频 | AU-01…AU-10 |
| __TEST 兼容别名（story/narrative/beacon/…） | 只读门禁 fullflow/standalone/pointerlock 直接调旧 API | recon 05 附录C |

## 4. 回滚（硬性要求 1）

```powershell
# 完整回滚到本会话开始（含构建产物；其它幕/公共文件不受影响，只回滚 act1 路径）
pwsh -File E:\Integration\_work\act1-rework\baseline\RESTORE.ps1
# 或手动：
git -C E:\Integration restore --source=baseline-act1-rework-20261117-145517 --worktree -- scenes/act1-phone
git -C E:\Integration clean -fd -- scenes/act1-phone
# 需要整个仓库回滚（慎用，会动到其它幕）：git reset --hard baseline-act1-rework-20261117-145517
```
镜像备份：`_work/act1-rework/baseline/repo-main-20261117-145517.bundle`（git bundle，784MB）
+ `tracked-tree-20261117-145517.zip`（329MB，tracked 树快照）。
canonical 旧 md5：`A0361AC7A4055BEADB6E0DE43BFA9CA9`（构建前记录在 `baseline/perf/build-chain.json`）。

## 5. 遗留/清理清单（M2 前）

- 旧实现文件在切换后删除：`phone/PhoneInteraction.js`、`phone/narrative.js`、`phone/story.js`、
  `phone/PhoneLayer.js`、`phone/ScreenOverlay.js`、`phone/overrideLog.js`、`world/beacon.js`、
  `world/guide.js|guidePath.js|guideState.js`（若新 guidance 已覆盖）、`actors/shadows.js|index.js|cameraFX.js`、
  `actors/corridorGate.js`（判据迁入 pedestrians 后）。
- `world/stream.js` 的 `ensureStairAhead/rebuildColumn/setCoplanarFix` 兼容面保留或按 fullflow 需要确认。
- 旧测试脚本：保留约 35 个可信门禁、重写 5 个、废弃 9 个（清单见 recon 02 §6）。
- `__TEST` 旧字段别名保留（只读门禁依赖），但不再作为真相源。
- 统一 DEBUG 全局：`__TEST/__ACTORS/__QQ/__APP/__GUIDE/__PHONE/__HOMOG/__GLASS/__LAMP_RIG/__act1AudioMessages`，
  其余一次性 `__IX_*` 随旧文件删除。

## 6. 与设计文档的差异（有意为之，已在 DESIGN v2 §14 记录）

1. 取消"电量<10% 自动快走"（用户 2026-11-13 第二轮指令：不再自动摔倒/快走/倒计时；留底 `肥鱼scene1memory.txt:724`）。
2. 过场不锁输入、不切镜头：只做"消息走普通队列 + 视线轻拉 + 震动/提示音 + 光球反应"（U5 硬要求）。
3. 光球楼梯口"下沉/向下指"只是姿态，不改变路径推进（避免退回"飞到点等你"）。
4. 手机楼梯右偏 22°、清晰度由静止/移动决定（手机交互规格 v1 §B；旧实现缺失，本次补齐）。
5. uFocus 由时间为主（未读 ≤20% 叠加），t≥120 冻结（C9 裁决）。

## 7. 证据索引（验收时逐条核对）

- 设计/契约：`docs/ACT1-DESIGN-v2.md`、`docs/ACT1-REWRITE-CONTRACTS.md`
- 旧版基线截图：`_work/act1-rework/baseline/shots-canonical/`（15 张，1280×720，canonical 旧构建）
- 新版截图/录屏：`_work/act1-rework/verify/`（qa-perf 产出）
- 性能：`_work/act1-rework/baseline/perf/`（旧版）、`verify/perf/`（新版）；报告见 04-baseline-perf.md
- 单元/门禁：`test/unit/**`、`test/run-all.mjs`、`_work/act1-rework/verify/results.json`
- 只读门禁：`shell/verify-*.json`（act1-standalone/pointerlock/story/devconsole/subtitles/fullflow）
