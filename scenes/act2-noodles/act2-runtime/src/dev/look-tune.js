// 镜头（LookController）调参台的 schema —— 纯数据。
// 加一个可调项 = 加一行；面板与导出都跟着走，不需要改 tuner.js，也不需要改 main.js。
//
// 单位约定：
//   * config 里角度一律存弧度；这里 item.scale = π/180，UI 显示度，导出还原成弧度；
//   * 俯仰符号：+ 抬头、− 低头（见 View.basis：fwd.y = −sin(pitch)，世界 Y 向下）。
import { CONFIG } from '../core/config.js';

const D2R = Math.PI / 180;

export const LOOK_SCHEMA = {
  groups: [
    {
      name: '灵敏度 / 平滑过渡',
      items: [
        { path: 'look.sens', label: '灵敏度', min: 0.0004, max: 0.006, step: 0.00005, fmt: 5, unit: 'rad/px',
          hint: '每像素转多少弧度；FOV 收窄时会按比例自动放慢' },
        { path: 'look.smoothTime', label: '平滑·基准', min: 0, max: 0.30, step: 0.005, fmt: 3, unit: 's',
          hint: '临界阻尼的"重量"，0 = 立刻跟随（S1）' },
        { path: 'look.smoothTimeFast', label: '平滑·大动作', min: 0, max: 0.30, step: 0.005, fmt: 3, unit: 's',
          hint: '甩视角时用的短时间常数' },
        { path: 'look.fastSpeed', label: '快档阈值·角速度', min: 60, max: 2000, step: 10, fmt: 0, unit: '°/s' },
        { path: 'look.fastRange', label: '快档阈值·剩余角', min: 1, max: 60, step: 1, fmt: 0, unit: '°' },
        { path: 'look.maxStep', label: 'dt 上限', min: 0.01, max: 0.1, step: 0.005, fmt: 3, unit: 's',
          hint: '切后台/掉帧回来时，一帧最多吃掉多少时间' },
      ],
    },
    {
      name: '越界回拽（全局默认）',
      items: [
        { type: 'note',
          text: '⚠ 2026-11-20：硬边界（pitchMin / pitchMax / 最多超出）已**全部删除**；\n'
              + '输入永远 1:1，边界只表现为一股把目标角拽回软边界的力。\n'
              + '第二幕四段各自的参数在 ?tune=stage 里调；这里改的是**默认模式**的底数。\n'
              + '默认全 0 = 只有 ±89.5° 的数学夹子（和第一幕最终做法一致）。' },
        { path: 'look.pitchComfort', label: '抬头软边界', min: 0, max: 89, step: 0.5, fmt: 1, unit: '°', scale: D2R,
          hint: '超过它开始被拽回。定稿 ≈40°' },
        { path: 'look.pitchDownComfort', label: '低头软边界', min: -89, max: 0, step: 0.5, fmt: 1, unit: '°', scale: D2R },
        { path: 'look.pullUpRate', label: '抬头 · 回拽 r0', min: 0, max: 20, step: 0.1, fmt: 1, unit: '°/s',
          hint: '0 = 不设阻力。第一幕那个 1.4/s ≈ r0 3.5 × k 0.4' },
        { path: 'look.pullUpK', label: '抬头 · 陡度 k', min: 0, max: 1.2, step: 0.005, fmt: 3, unit: '1/°',
          hint: '越大越"防快甩"' },
        { path: 'look.pullRestDeg', label: '停靠余量', min: 0, max: 8, step: 0.1, fmt: 1, unit: '°',
          hint: '拽到软边界外侧这么多度就停；0 = 一直拽到边界上' },
      ],
    },
    {
      name: '静止晃动（相机）',
      items: [
        { type: 'note',
          text: '⚠ 亚像素的相机位移在硬边点云上会变成"整帧噪声"（见 README 实测表）。\n想让它被读成"镜头在呼吸"，幅度通常要到 10 px 量级。',
          warn: true },
        { path: 'look.sway.enabled', label: '启用', type: 'check' },
        { path: 'look.sway.breathHz', label: '呼吸频率', min: 0.02, max: 1.0, step: 0.01, fmt: 2, unit: 'Hz' },
        { path: 'look.sway.breathAmp', label: '呼吸幅度(俯仰)', min: 0, max: 0.8, step: 0.01, fmt: 2, unit: '°' },
        { path: 'look.sway.driftHz.0', label: '漂移频率 A', min: 0.01, max: 0.5, step: 0.005, fmt: 3, unit: 'Hz' },
        { path: 'look.sway.driftHz.1', label: '漂移频率 B', min: 0.01, max: 0.5, step: 0.005, fmt: 3, unit: 'Hz' },
        { path: 'look.sway.driftAmp.0', label: '漂移幅度·偏航', min: 0, max: 1.5, step: 0.01, fmt: 2, unit: '°' },
        { path: 'look.sway.driftAmp.1', label: '漂移幅度·俯仰', min: 0, max: 1.5, step: 0.01, fmt: 2, unit: '°' },
        { path: 'look.sway.tremorHz', label: '手颤频率', min: 1, max: 20, step: 0.5, fmt: 1, unit: 'Hz' },
        { path: 'look.sway.tremorAmp', label: '手颤幅度', min: 0, max: 0.1, step: 0.002, fmt: 3, unit: '°' },
        { path: 'look.sway.idleSpeed', label: '静止判定·速度', min: 1, max: 120, step: 1, fmt: 0, unit: '°/s' },
        { path: 'look.sway.idleDelay', label: '静止多久开始', min: 0, max: 3, step: 0.05, fmt: 2, unit: 's' },
        { path: 'look.sway.fadeIn', label: '淡入', min: 0.05, max: 3, step: 0.05, fmt: 2, unit: 's' },
        { path: 'look.sway.fadeOut', label: '淡出', min: 0.05, max: 3, step: 0.05, fmt: 2, unit: 's' },
      ],
    },
  ],
};

const DEG = 180 / Math.PI;

/** 每帧状态行：直接把"相机挪了几个像素"算给用户看 */
export function makeLookStatus(look, view, canvas) {
  return () => {
    const focal = (canvas.height / 2) / Math.tan((view.fov * Math.PI) / 360);
    const pxY = look.swayYaw * focal;
    const pxP = look.swayPitch * focal;
    const s = CONFIG.look.sway;
    const c = CONFIG.look.pitchComfort;
    const over = look.pitchTarget - c;
    const sagLine = over > 1e-4
      ? `<span class="warn">仰角超出舒适区 ${(over * DEG).toFixed(1)}°，回漂中 → ${(c * DEG).toFixed(0)}°</span>`
      : `仰角在舒适区内（上限 ${(c * DEG).toFixed(0)}°）`;
    return [
      `yaw <b>${(look.yaw * DEG).toFixed(2)}°</b>  pitch <b>${(look.pitch * DEG).toFixed(2)}°</b>  fov <b>${view.fov.toFixed(1)}</b>`,
      sagLine,
      `sway 权重 <b>${look.swayWeight.toFixed(2)}</b>  静止 <b>${look.idleTime.toFixed(1)}</b> s`,
      `晃动位移 <b>${pxY.toFixed(2)}</b> / <b>${pxP.toFixed(2)}</b> px  ` +
        `<span class="${(s.enabled && Math.max(Math.abs(pxY), Math.abs(pxP)) < 3) ? 'warn' : ''}">` +
        `${(s.enabled && Math.max(Math.abs(pxY), Math.abs(pxP)) < 3) ? '⚠ 偏小' : ''}</span>`,
      `<span class="${s.enabled ? '' : 'warn'}">${s.enabled ? '' : '相机晃动已关闭'}</span>`,
    ].join('\n');
  };
}
