# 第一幕 · 性能预算与监控协议（PERF.md）

> 硬性要求（用户会话指令 #2）：**任意渲染都要先摸清机器性能状态、时刻监督负载；
> 优先 dGPU；共用 GPU 时必须串行+记录争用。**
> 本文是第一幕的预算表与取证方法。任何"看起来更流畅/更卡"的说法都必须带本文口径的数字。

## 1. 机器基线（2026-11-17 实测）

| 项 | 值 |
|---|---|
| CPU | AMD Ryzen AI 9 HX 370（12C/24T） |
| RAM | 31GB（llama-server 退出后空闲 ~16GB；争用态曾只剩 3.9GB） |
| dGPU | NVIDIA RTX 5060 Laptop 8GB（会话中 llama-server 曾以 Vulkan -ngl 99 占用 6.6GB；15:03 退出） |
| iGPU | AMD Radeon 890M（备用；浏览器自检要求 NVIDIA 才认为"真 GPU"） |
| Chrome | `C:\Program Files\Google\Chrome\Application\chrome.exe`（D3D11/ANGLE） |
| Node / esbuild | v24.17.0 / 0.25.10（构建热 ~0.22s） |
| Blender | 可用（本机）——非第一幕运行期依赖 |

## 2. 旧版基线（canonical `A0361AC7…`，recon 04）

- 1280×720（内部 **1050×591**）：**p50 8.4ms / 111.7fps**；GPU **1.63ms**（scene 0.89 + post 0.75）；
  CPU tick **3.2ms**；整帧只占 60fps 预算 29%。
- 640×360（内部 900×506）：GPU 1.44ms / CPU 3.42ms；1920×1080（内部 1440×810）：GPU 2.67ms。
- **方法学铁律**：headless 的 rAF 被合成器钉在 ~119fps，关掉整段 post 仍 8.46ms
  → **fps 差分无效**，必须看 GPU timer query 逐段 + `cpu.frame`（且采样前清空累加器）。
- 门禁基线：verify-all 7/7、round2 PASS、narrative-timing PASS、stairs-mix 8/8、static-safety PASS、
  stairs-predicate PASS；orb-motion FAIL（根因=玩家卡在楼梯平台门口，非光球）。
- 共享 GPU 状态漂移：同代码两次可差 2–3×；llama 退出前后数据不可直接比 → 每次报告必须带争用标签。

## 3. 预算（1280×720 / 60fps = 16.7ms）

| 项 | 预算 | 旧版实测 | 采集方式 |
|---|---|---|---|
| GPU 总 | ≤ 8 ms | 1.63 | GPU timer query（scene/gi/fog/comp/aa/expo/dof/bloom/final 逐段） |
| scene pass | ≤ 4 ms | 0.89 | 同上 |
| post 总 | ≤ 3 ms | 0.75 | 同上 |
| CPU tick | ≤ 6 ms | 3.2 | app `cpu.frame` 平滑值 |
| 手机独立 renderer | ≈1.2 ms | — | phone 段计时/差分 |
| 玻璃反射回读 | ≈0.7 ms | 0.1–0.2（提交） | GlassGlare 内部采样 |
| DOM 层（单应/UI） | ≈0.5 ms | — | screen.update 采样 |
| draw calls | ≤ 300 | ~68（旧） | `renderer.info` |
| triangles | ≤ 400k | ~54k（旧场景）+ 104k 手机 | `renderer.info` |
| 长帧（>33ms）占比 | < 1% | — | 滚动窗口 |

## 4. 监控协议（每次渲染必做）

1. **跑前**：`Get-Process chrome` 确认无残留；`nvidia-smi --query-gpu=utilization.gpu,memory.used,temperature.gpu,clocks.sm --format=csv`；
   记录 `chrome baseline`（>4 → CONTENDED）。
2. **跑中**：`_work/act1-rework/tools/perf-monitor.ps1`（每 ~1s 采 GPU/CPU/RAM/chrome 进程），
   与浏览器测试同起同停；页面内 `quality.snapshot()` / `__TEST.getPerf()` 采帧时间。
3. **跑后**：输出 JSON + markdown 到 `_work/act1-rework/verify/perf/`，字段含
   `{gpu, driver, chromeBaseline, contended, timingReliable, res, tier, p50Ms, p95Ms, p99Ms, fps, gpuMs, cpuMs, calls, tris}`。
4. **口径**：任何"提升/退化"必须给同一分辨率、同一设备、同一争用状态的 A/B；否则只写绝对数字。
5. **降级路径**：`render/quality.js` 是唯一裁决点（帧时间滚动窗口 + 1.2s/3s hold + dwell）；
   手动 `?quality=0|1|2` 强制；`tier0` 内部 756×426 + GI/DOF 关 + fog 24 步。
   **任何新视觉特性必须登记它在 tier0/1/2 下的行为**。

## 5. 本会话的实测登记

| 时机 | 版本 | 分辨率 | GPU | 结果 | 争用 |
|---|---|---|---|---|---|
| 15:01–15:04 | 旧 canonical | 1280×720 | RTX 5060 | p50 8.4ms / GPU 1.63ms | 15:03 前 llama 在（不可比） |
| M1 切换后 | 新 app .tmp/m1 | 640×360 | RTX 5060 | 见 `verify/` 报告 | 记录中 |
| 终版 | canonical 新构建 | 1280×720 | RTX 5060 | 目标 p50 ≥58fps / p95 ≥50fps | 见最终报告 |

## 6. 复现命令

```powershell
# 浏览器（唯一正确跑法：全局串行锁 + 6 核亲和 + 收残留）
pwsh -File E:\Integration\_work\tools\run-browser-test.ps1 -Name perf -TimeoutSec 900 -Command "node scenes/act1-phone/act1-scene/test/perf/act1-perf.mjs"

# 外部采样（与上条并行，从另一个终端）
pwsh -File E:\Integration\_work\tools\perf-monitor.ps1 -Name act1-perf -MaxSec 120
```
