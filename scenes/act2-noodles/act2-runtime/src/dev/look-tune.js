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
      name: '抬头阻尼（照第一幕）',
      items: [
        { type: 'note',
          text: '越过"舒适上限"不是撞墙：每帧朝舒适区回漂"回漂速率"的比例，\n最多只能超出"最多超出"那么多。能硬顶上去，一松劲就自己滑回来。' },
        { path: 'look.pitchComfort', label: '舒适抬头上限', min: 0, max: 85, step: 0.5, fmt: 1, unit: '°', scale: D2R,
          hint: '越过后开始回漂。第一幕 ≈40°' },
        { path: 'look.pitchOvershoot', label: '最多超出', min: 0, max: 80, step: 0.5, fmt: 1, unit: '°', scale: D2R,
          hint: '能硬顶到的最大仰角 = 舒适上限 + 这个值（不会超过绝对上限 85°）。第一幕是 0.85 rad ≈ 48.7°' },
        { path: 'look.pitchReturn', label: '回漂速率', min: 0, max: 6, step: 0.1, fmt: 1, unit: '/s',
          hint: '1.4 = 第一幕原值（约 0.7 s 衰减到 1/e，1~2 s 滑回舒适区）；0 = 退回硬夹' },
        { path: 'look.pitchMin', label: '低头极限', min: -89, max: 0, step: 0.5, fmt: 1, unit: '°', scale: D2R,
          hint: '低头是硬夹（第一幕也没有低头阻尼）' },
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
