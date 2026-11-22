# ACT1 电池 HUD 锚点与 R14-V 视觉接口

> 渲染侧唯一实现：`scenes/act1-phone/act1-scene/src/render/pipeline/final.js`
> 接线（已由 core 防御调用）：`src/app/app.js::_updateBatteryHud` → `post.setBatteryHud({level, pct, blackT, visible})`
> 本文件供其它幕/其它 owner 对齐锚点与接口，不改变 act1 之外代码。

## 1. 锚点（Battery HUD）

| 项 | 值 |
|---|---|
| 坐标口径 | **屏幕自上而下 UV**（0..1，原点左上，x 向右、y 向下；鱼眼/黑边之前） |
| 图标中心（屏幕目标） | 屏幕自上而下 UV **(0.93, 0.07)**（post 每帧用 lensMapUV 反算源锚点） |
| shader 内锚点 | final.js 的 `vUv` 是 y 向上（GL），故 shader 中为 `(0.905, 1-0.088) = (0.905, 0.912)` |
| 图标主体 | **60 × 22 px @720p**（半宽 30 / 半高 11），随分辨率按 `uResolution.y/720` 缩放（0.8–1.5） |
| 外框线宽 | ≈ 2.4 px @720p（随缩放） |
| 正极凸起 | 右侧 4.6 × 8.4 px @720p，距主体 2.6 px |
| 内胆边距 | 4 px @720p；电量填充从左向右按 `level`（0..1） |
| 颜色 | 浅白灰 `vec3(0.90,0.92,0.94)`；`level < 0.30` 渐变为暖红 `vec3(1.0,0.46,0.36)`（0.30→0.12 过渡，满红约 85% 混入） |
| 绘制阶段 | final pass：**鱼眼空间**（用 `duv` 采样，参与轻微镜头弯曲）；在 `uFinaleBlack` 硬黑之后叠加，故全黑段可见 |

> 换算公式（给 3D/其它幕）：`uv = (0.905, 0.088)`；NDC `= (uv.x*2-1, 1-uv.y*2) = (0.81, 0.824)`。
> 1280×720 像素中心 `= (1158.4, 63.4)`。尺寸 `60×22 px @720p`。

## 2. 接口（已冻结）

```js
// 每帧调用（app 已接线；接口缺失时 app 走 no-op）
post.setBatteryHud({
  level,    // 0..1 手机电量（app: (clock.battery-1)/20 clamp）
  pct,      // 可选：0..100 原始电量（仅快照/调试）
  blackT,   // finale 全黑开始后的秒数（app 内部 _blackT；非黑场传 0）
  visible,  // false → 立即隐藏；默认 true
});
post.batteryHudSnapshot(); // {level,pct,blackT,alpha,visible}
```

- **时序**由 `blackT` 决定：`blackT<=2s` → alpha=1（固定显示）；`2s..5s` → 线性渐隐到 0；`>5s` → 消失。
- 第一幕结束/转场延迟由 core 用同一 `blackT` 计时（渲染侧不做场景切换）。
- 下坠/setFinale `p` 阶段保持显示（只要 `visible` 且 alpha>0）。

## 3. 相关 R14-V 效果（同文件，参数可调）

| 效果 | 参数（post 侧） | 说明 |
|---|---|---|
| 鱼眼/bodycam | `post.lens = {k1:0.115, k2:0.018, scale:0.925, border:0.028, corner:0.055}` | 宽高比校正恒定径向畸变；`border/corner` 为占画面高度比例（SDF 对称黑边+圆角，无 wobble） |
| 边缘色散 | 像素空间径向：边缘 ~1.15px @720p（`rn²` 平滑） | 中心无色边、随半径增强、不随时间变化 |
| 消息 ripple | `post.setMessagePulse({id?,kind?,groupId?,at?,since|age?,center?,strength?})` | 纯径向 UV 位移（无新颜色），从外向内收缩一次，≤1.3s，幅度 ≈0.0042 UV（峰值 ≤5px） |
| 电池 HUD | 见上 | 黑边/圆角遮罩在 HUD 之后 → 黑边仍为黑 |
