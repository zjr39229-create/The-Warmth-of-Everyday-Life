# src/audio —— 第一幕音频（双后端）

> 契约：`docs/ACT1-REWRITE-CONTRACTS.md` §9 / §11.8；设计：`docs/ACT1-DESIGN-v2.md` §9。
> 写作用域：本目录 + `test/unit/audio-cues.mjs` + `.tmp/audio-*`。

## 职责

把「演出意图」翻译成声音，且**只做这一件事**：

- 嵌入外壳（iframe）时：**0 个自建 AudioContext**，只发 `audio` postMessage（外壳唯一总线）；
- standalone（file://）时：自建程序化 WebAudio（无版权素材），峰值预算 ≤ **-3 dBFS**；
- 两种模式对外是**同一个** `AudioEngine` 接口，调用方（Director / impact / app）不需要分支。

## 接口（稳定面）

```js
import { AudioEngine, inShell } from './audio/index.js';

const audio = new AudioEngine({ embedded: inShell() }); // App 唯一组合根里 new
audio.unlock();                    // 首次用户手势（#enterBtn click / App._onBegin）；embedded no-op
audio.update(dt, { clock, player, world, orb, phone }); // 每帧；app tick 第 15 步（subtitles 之后、render 之前）
audio.cue(name, opts);             // 事件；未知 cue 只记录不抛
audio.setMuted(bool);
audio.snapshot();                  // 可序列化：backend/audioContextCount/messageCount/triggered/skipped/errors...
```

### 嵌入后端（`embedded.js`）

- 只发 `{v:1, type:'audio', act:'act1', seq, payload:{bus:'sfx', id, action:'play', gain, fade, pan?}}`；
- 可用素材仅 `act1_footsteps` / `act1_bump` / `act1_phone_unlock`（`shell/audio.js:28-31`）；
  其余 cue（notify / trip / lowbatt-* / tension-peak / orb-ping / door）**静默**并计入 `snapshot().skipped`；
- **绝不**发 `act1_tension` 的 `gain`（会关掉外壳 150s 自动爬升；`send()` 会拒绝并记账）；
- 所有消息按序记录在 `window.__act1AudioMessages`（环形 400 条，`droppedMessages` 计数）。

### standalone 后端（`standalone.js`）

- 只在 `unlock()`（真实用户手势）里建 **1 个** AudioContext；`?preload=1` 不建；
- 链：voice → bus(bgm/ambient/ui/sfx) → compressor(-12dB,2.5:1) → limiter(-3dB,20:1) → master(-3dB) → destination；
- 床：灯管嗡鸣（progress 越高越低越暗 + 偶发闪烁）、走廊空响、窗缝风、远处城市低频、张力低频、光球嗡鸣、
  85–120s 极简和声垫；程序化 IR 混响（楼梯/走廊空间感）；
- 事件：QQ 提示（两声铃 + 双震动，高频连发自动降增益）、解锁摩擦、低电量 20/10/5/1%、
  三种脚步（走廊/地毯/楼梯，随速度与 pan）、软闷响撞击、绊倒（金属+风+落地+0.4s 黑场静音）、黑场 stinger、UI 轻触；
- 页面隐藏 `suspend()`、回前台 `resume()`；任何失败只记账（`errors/lastError`），不抛不阻塞 rAF。

## cue 映射（唯一表：`cues.js`）

| cue | 调用方（现状） | embedded | standalone |
|---|---|---|---|
| `notify` | director 三段过场 | 静默（`act1_msg_in` 未交付） | QQ 两声铃 + 双震动 |
| `impact` | actors/impact.js:123 | `act1_bump` 0.9 | 软闷响（74Hz body + 低通噪声） |
| `trip` | director `_maybeTrip` | 静默（`act1_trip` 未交付） | 金属 3 泛音 + 风 + 落地 + 黑场静音 |
| `lowbatt-20/10/5/1` | director `_pumpBatteryCues` | 静默（`act1_lowbatt` 未交付） | 2–3 声递降提示 |
| `tension-peak` | director（drained） | 静默（不覆盖外壳 tension） | 低频上扬 1.8s |
| `footstep` | **engine 自动计步**（也可手动 cue） | `act1_footsteps` 0.45 | 三材质，随速度/pan |
| `orb-ping` | orb（可选） | 静默 | 660→990Hz 空间提示 |
| `door` | world/doors（可选） | 静默 | 门轴 + 轻响 |
| `unlock` | phone-control（可选） | `act1_phone_unlock` 0.8 | 摩擦 + 解锁"嗒" |
| `stinger` / `ui` / `touch` / `swipe` | trip/outro、手机 UI（可选） | 静默 | 合成 |

自动脚步：`update()` 按玩家水平位移计步（stride 0.62–1.05m，速度平滑 <0.45m/s 不计），
材质由 `world.isOnStairs(x,z,feet)`（→楼梯）/ `world.isInRoom(x,z)`（→地毯）/ 默认走廊判定。
不需要各 WS 自己数步；要接管时 `new AudioEngine({ autoFootsteps:false })` 后自行 `cue('footstep')`。

## 接线（core-integration 已完成的部分）

`src/app/assemble.js:237`：`new AudioEngine({ embedded, window: win })`；
`src/app/app.js:324`：tick 第 15 步 `audio.update(dt, {clock,player,world,orb,phone})`；
`src/app/app.js:587`：`_onBegin()` 里 `audio.unlock()`（即 `#enterBtn` click / 外壳 activate）；
`src/app/app.js:534`：`setMuted`；`testapi.js:230`：`__TEST.audio`。

## 已知缺口（需要 Lead 决策，不在本模块能修）

嵌入模式没有 `notify / trip / lowbatt / tension-peak / orb-ping / door` 的真实素材 → 这些 cue 在外壳里**静默**
（`snapshot().skipped` 可观测）。补齐方式二选一：
1. 外壳把新素材加入 `shell/audio.js` 的 `ASSET_IDS`（外壳侧改动，需另行授权）；
2. 接受外壳自带 `_playProcedural` 兜底 → 在 `cues.js` 给对应 cue 填 `embed:{id:'act1_msg_in',...}` 即可（一行/条）。

## 验证

```bash
# 纯 node（206 断言，含 FakeAudioContext 增益范围/无 ctx 断言）
node test/unit/audio-cues.mjs

# 浏览器（全局串行锁；embedded iframe + standalone 真实点击 unlock）
pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name audio-verify ^
  -Command "node scenes/act1-phone/act1-scene/.tmp/audio-verify.mjs"
# → .tmp/audio-verify-report.json（36 检查：embedded AudioContext 构造=0/访问=0、消息 v/act/seq 序列；
#    standalone 恰好 1 ctx、masterGain=0.7079=-3dBFS、13 cue 全通、0 pageerror）
```
