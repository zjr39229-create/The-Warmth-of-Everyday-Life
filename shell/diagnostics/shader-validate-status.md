# 诊断存档：`THREE.WebGLProgram ... VALIDATE_STATUS false`（D3D11）

> 给 act1-phone 定位用。结论先说：
> 1. **这次报错只在一份旧构建 + 独显处于 Eco/离线状态的时间窗里抓到过**（2026-11-12 17:06，1280×720，ANGLE/D3D11）。
>    同一段日志里紧跟出现 `CONTEXT_LOST_WEBGL: loseContext` ×2 → `THREE.WebGLRenderer: Context Lost.` ×2。
> 2. **act1 17:27 重建之后，用 640×360 / 1280×720、外壳内 / 单独跑、加载 act2 并发、`?glass=0` 全部复测：`VALIDATE_STATUS` 0 次命中。**
> 3. 外壳侧**没有任何跨幕共享 renderer / program / material 的路径**：外壳页面只有 2D canvas，每个幕是独立 iframe（独立 document → 独立 WebGL 上下文），跨 frame 只传 JSON `postMessage`（见文末）。
> 4. `?glass=0` 会让 **X3595 警告消失**；但 `VALIDATE_STATUS` 在重建后的构建里本来就复现不到，所以它和 glass 开/关不是一对一关系。

---

## 1. 原始 console 原文（历史命中）

采集条件：2026-11-12 17:06，外壳 `shell/index.html?dev=1`（act1 唯一 iframe），Chrome headless
`--use-angle=d3d11`（RTX 5060 设备当时处于离线/Eco 切换期），viewport 1280×720。
日志文件：当时一轮 `diag.mjs` 的完整 stdout（本机 temp，已粘贴关键段）。共 **16 条 `Shader Error`**（1 条 `0` + 15 条 `1282`）。

### 1.1 首次出现的完整原文（`[error]` 消息本身是这块文本）

```
THREE.WebGLProgram: Shader Error 0 - VALIDATE_STATUS false

Material Name: 
Material Type: ShaderMaterial

Program Info Log: 

```

紧接着的 console 条目：

```
[warning] WebGL: INVALID_OPERATION: useProgram: program not valid
[error] THREE.WebGLProgram: Shader Error 1282 - VALIDATE_STATUS false

Material Name: 
Material Type: ShaderMaterial

Program Info Log: 

```

> 注意：`Material Name` 为空、`Program Info Log` 为空、着色器编译日志为空——不是 shader 语法错误；
> `Shader Error 0` = 首次 `gl.getError()` 为 0，`1282` = `GL_INVALID_OPERATION`（后续 program 已失效，
> `useProgram` 持续报 `program not valid`）。16 条是同一批 program 在 validate 时批量失败。

### 1.2 同一段日志里的上下文（按时间顺序）

```
[log]   [glass] mode = static strength = 1
[log]   [phone] loaded in 324ms, 104358 tris, screen_area=true
[error] THREE.WebGLProgram: Shader Error 0 - VALIDATE_STATUS false        ← 从这里开始，连续 16 条
...
[log]   [shell] 已注入 act1（探针 + 圆环 + 消息协议就绪）
[log]   [shell] act1 就绪（0.0s）
[log]   [shell] activate(act1)                                              ← iframe display:none → block
[log]   [shell] 进入第一幕
[log]   act1 active
[warning] WebGL: CONTEXT_LOST_WEBGL: loseContext: context lost               ×2
[log]   THREE.WebGLRenderer: Context Lost.                                    ×2
[log]   THREE.WebGLRenderer: Context Restored.
[warning] WebGL: INVALID_OPERATION: delete: object does not belong to this context   ×40+
...
[warning] WebGL: INVALID_ENUM: beginQuery: invalid target / endQuery ...      ×多
[warning] THREE.WebGLProgram: Program Info Log: (77,12-86): warning X3595: gradient instruction used in a loop with varying iteration; partial derivatives may have undefined value
...
[log]   THREE.WebGLRenderer: Context Restored.
```

> 关键旁证：`activate` 正是外壳把 iframe 从 `display:none` 改成 `display:block` 的时刻，
> 紧接着两个 WebGL 上下文（act1 的 `#view` 主渲染器 + `#phone` 手机层渲染器）都报了 context lost。
> 之后满屏 `delete: object does not belong to this context` / `beginQuery: invalid target` 都是上下文丢失后的典型残响。
> 当时独显确实处于 Eco/离线切换期（Lead 17:09 确认独显刚恢复）。

---

## 2. 重建后复测矩阵（全部 `VALIDATE_STATUS = 0`）

Chrome headless + `--use-angle=d3d11 --enable-gpu --disable-gpu-sandbox`，
renderer 自检均为 `ANGLE (NVIDIA, NVIDIA GeForce RTX 5060 Laptop GPU ..., D3D11)`。

| 时间 | act1 构建 | 场景 | viewport | `VALIDATE_STATUS` | 其它 |
| --- | --- | --- | --- | --- | --- |
| 17:06（历史） | 旧构建（`835b996` 之前） | 外壳 iframe | 1280×720 | **16 次** | `CONTEXT_LOST_WEBGL`×2 + Context Lost/Restored |
| 17:49 | `35dbcd2`(7,455,632) | 外壳（仅 act1）/ `?glass=0` / 单独跑 / 并发加载 act2 / 切幕 | 640×360 | **0** | 无 context lost 事件；X3595 仅 1 次 |
| 17:52 | `35dbcd2`(7,455,632) | 外壳 act1 进入后 13s / 外壳 `?glass=0` / 单独 act1 | 1280×720 | **0** | 玻璃默认时 X3595×1；`?glass=0` 时 0 条 |
| 17:54 | 工作区 `34C00528…`(7,455,869) | 外壳 act1 进入后 12s / 外壳 `?glass=0` | 1280×720 | **0** | 玻璃默认 X3595×1；`?glass=0` 0 条 |

> 测试期间 act1-phone 仍在重建产物（17:54:12 又变成 7,457,021 字节），上表按测时的文件哈希/大小记录。
> 要复测最新构建，跑：
>
> ```powershell
> pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name shell `
>   -Command "node <diagnostics>/diag-shader3.mjs"
> ```

### `?glass=0` 结论

- **X3595（`gradient instruction used in a loop ...`）消失** —— 它来自玻璃反射那套 shader；关掉 glass 就不再编译。
- **`VALIDATE_STATUS false` 在重建后的构建里本来就复现不到**（无论 glass 开/关），所以不能把这条错误归因给 glass；
  历史那一轮里它和 X3595 同场出现，更像是同一个 GPU/上下文状态问题（device 切换/上下文丢失）下的两种表现。

---

## 3. 外壳的 WebGL 上下文模型（确认：没有任何跨幕共享）

- `shell/index.html` / `shell.js`：**只有 2D canvas**（`#orb`，`orb.js` 全部 `getContext('2d')`），
  外壳页面自己**不创建 WebGL 上下文**、不加载 three、不 import 任何幕的模块。
- 每个幕 = **一个独立 `<iframe class="scene-frame">`**（`shell.js` 的 `load(actId)` 创建），
  src 指向该幕自己的页面。iframe 是独立 browsing context / document，三幕各自 new 自己的 `THREE.WebGLRenderer`。
- 幕之间唯一的通信是 `postMessage` 的 JSON 信封（`activate`/`pause`/`ready`/`progress`/`transition`/`subtitle`/`orb:*`…），
  **WebGL 对象（program/buffer/texture/material）过不了帧边界**，也不存在“renderer A 的 program 给 renderer B 用”的代码路径。
- 转场时短暂同时存在两个 iframe（旧幕在 wash 下、新幕隐藏加载），但仍是两个独立 document、两套独立上下文；
  wash 揭开后旧 iframe `remove()`，浏览器回收其上下文。
- **act1 自己内部有 2 个 WebGL 上下文**：`#view`（主 Engine 渲染器）与 `#phone`（PhoneLayer 渲染器，
  GlassGlare 用它的 PMREM/反射图，再把像素画到 2D canvas）。这属于 act1 文档内部，不是外壳共享。
- 外壳对 iframe 唯一的 WebGL 相关动作：创建时 `display:none`（在隐藏状态下 boot），`activate` 时 `display:block`。
  历史日志里的 context lost 就发生在这个 `display:none → block` 时刻。

### 给 act1-phone 的建议

1. 不要在“外壳跨幕共享渲染器”这个方向上找：外壳没有这条路径（见上）。
2. 若还想复现 `VALIDATE_STATUS`，最有价值的对照实验是：**把 act1 放进一个 `display:none` 的 iframe 里 boot，等 ready 后再 `display:block`**
   —— 这正是外壳唯一的差异条件；同时挂 `webglcontextlost/restored` 监听并把事件和 GPU device 状态一起记日志。
3. 历史日志的证据指向 **上下文丢失/设备切换**（16 条 validate 失败 + 后续 context lost + delete/beginQuery 残响），
   而不是 shader 语法错误或跨上下文 program 复用；X3595 是独立的 warnings-only 问题，`?glass=0` 可关掉。

---

## 4. 复现命令（本机）

```powershell
# 静态服务（仓库根；本机 8134）
node <temp>\static-server.mjs 8134 E:\Integration

# 诊断脚本（经 wrapper 串行 + 钉核；默认脚本内 1280×720 + d3d11）
pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name shell -TimeoutSec 600 `
  -Command "node <temp>\diag-shader3.mjs"
```

脚本内 `?glass=0` 的加法（外壳当前不自动透传场景参数）：

```js
// 先 Shell.load 之前
Shell.ACTS.act1.url += '?glass=0';
await Shell.start();
```
