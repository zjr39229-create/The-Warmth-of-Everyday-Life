# Lab 运行时契约（供评测 harness 与各候选实现共用）

页面：`lab/index.html`，由 `tools/serve.mjs` 以 no-store 静态服务（默认端口 8311）。
所有候选在**同一场景、同一相机、同一角色**下并排/切换运行，以便公平比较。

## 1. 全局对象

```js
window.LAB = {
  version: 1,
  ready: false,                 // 资源加载完、可交互时置 true
  candidates: [ { id, label, note } ],   // 静态清单
  api: {
    select(id),                         // 切到某候选（会 reset 该候选）
    setCommand(cmd),                    // 见 §2
    command(),                          // 当前指令快照
    reset(),                            // 所有候选归零到 t=0
    step(dt),                           // 【可选】固定步长推进（评测用，engine 内部同一函数）
    getMetrics(),                       // 见 §3
    getTrace(),                         // 见 §4
    startTrace(), stopTrace(),
    setPaused(bool),                    // 暂停（截图用）
    snapshotCamera(name),               // "side" | "front" | "back" | "top" | "track"
    setQuality(q)                       // "low" | "mid" | "high"（只影响点大小/分辨率，不影响动画逻辑）
  }
}
```

## 2. 指令（cmd）—— 所有候选必须吃同一份输入

```js
{ speed: 0..2.2,        // m/s，0 = 停
  heading: -180..180,   // 目标朝向（相对初始朝向，度，右正）；候选内部自己限速度转
  turnRate: 90,         // 度/秒，允许的最大转向角速度
  gaze: [x,y,z] | null, // 世界注视点（可选；只有感知叠加层会响应）
  ground: {slopeDeg: 0} // 可选：地面坡度
}
```

## 3. 指标（getMetrics）—— 统一口径，见 docs/30-METRICS.md

```js
{
  id, t,                    // 已运行秒数
  fps, cpuMs, gpuMs,        // cpuMs = 本帧动画+提交的 CPU 时间；gpuMs 尽力（EXT_disjoint_timer_query_webgl2）
  animMs,                   // 纯动画求解耗时（MM 检索 + 混合 + IK）
  memMB,                    // performance.memory.usedJSHeapSize（尽力）
  // 步态几何（世界空间，米）
  footSlideMmPerSec,        // 支撑相脚在地面上的滑移速度 RMS（越小越好；<30 mm/s 视为优秀）
  contactRatio,             // 双脚支撑期占比（人走 ~0.20-0.25 双支撑）
  cadence,                  // 步/分钟（人走 100-120）
  strideLen,                // 步幅（m/步）
  footClearance,            // 摆动相最小离地高度（m，人 ~0.01-0.03）
  pelvisBob,                // 骨盆竖直起伏峰峰值（m，人走 ~0.04-0.06）
  pelvisSway,               // 骨盆左右摆峰峰值（m，人走 ~0.02-0.04）
  hipShoulderYaw,           // 髋-肩反向扭转峰峰值（度，人走 ~6-12）
  armSwingRange,            // 上臂前后摆幅（度，人走 ~25-40）
  kneeFlexAtContact,        // 触地瞬间膝屈曲角（度，人 ~5-10）
  maxKneeFlexSwing,         // 摆动相最大膝屈（度，人 ~55-70）
  ankleAtToeOff,            // 离地瞬间踝跖屈（度，人 ~15-25）
  jerkRMS,                  // 关节角三阶差分 RMS（平滑度；越小越好）
  popMax,                   // 状态切换瞬间的最大角加速度峰值（度/s²，越小越好）
  latToTarget,              // 从指令给下到朝向误差 <5° 的时间（ms）
  speedErr                 // 稳态速度误差（m/s）
}
```

## 4. 轨迹（getTrace）—— 逐帧数组，供离线画图/算分

```js
{
  dt: 1/60,
  frames: [{
    t,
    cmd,                          // 当帧指令
    joints: {                     // 世界/模型空间关键点，统一单位米
      hips:[x,y,z], head:[x,y,z],
      footL:[x,y,z], footR:[x,y,z],
      kneeL:[x,y,z], kneeR:[x,y,z],
      handL:[x,y,z], handR:[x,y,z]
    },
    rootPos:[x,y,z], rootYaw,      // 根节点世界位姿
    contactL: bool, contactR: bool, // 由候选自报的接触状态（用于算滑移/占比）
    state: "walk"|"run"|"idle"|"..." // 候选自报状态（MM 里就是当前选中帧的标签）
  }]
}
```

## 5. 评测场景脚本（harness 照此驱动，候选不得内建）

| # | 名称 | 指令序列 |
|---|---|---|
| S1 | 匀速直走 | speed=1.4, heading=0，持续 6 s |
| S2 | 变速 | speed 1.4→0.8→1.8，各 3 s |
| S3 | 转向 | heading 0→90（turnRate 90°/s），3 s 后回 0 |
| S4 | 启停 | 走 2 s → speed=0 停 2 s → 再走 |
| S5 | 绕桩 | heading 按 sin 摆 ±35°，周期 4 s，共 12 s（考验导航响应） |

每场景 30 s 内跑完；每场景开始前 `reset()`。

## 6. 判定

- **硬门槛**：890M 核显 / 60 fps 目标下，`animMs ≤ 1.0 ms`（全部候选都要过）。
- 真实感按 §3 指标与人参考区间的偏差打分（见 docs/30-METRICS.md 的评分表）。
- 感知/适应能力按场景通过率打分（S1–S5 全过 + 坡度/注视可选加分）。
