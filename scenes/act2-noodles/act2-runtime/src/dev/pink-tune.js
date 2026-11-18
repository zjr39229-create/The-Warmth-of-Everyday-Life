// 粉色凳子的摆位调参台（?tune=pink）—— 纯数据，面板本体是 dev/tuner.js。
//
// ★ 为什么 u/v 不叫 x/y：店面场景的"东西向 / 南北向"和世界 x/z 差 45°（桌子 yaw 44.5°）。
//   拖"左右"却斜着走是这里最容易踩的坑（2026-11-18 在米色凳子上已经踩过一次），
//   所以两条轴直接用**桌子自己的两条轴**（`applyShift` 那套 `_shiftDirW/_shiftFwdW`）：
//     u = 桌宽方向（原来拼桌那张的方向）
//     v = 桌深方向（正 = 往柜台/远处，负 = 往玩家怀里收）
//
// 导出（[复制 JSON]）：pink.at 是**算出来的世界坐标**，由 main.js 的 decorate 补上。
//   { "pink": { "id": "pink_stool", "on": true, "u": 0.12, "v": -0.05, "yaw": 30,
//               "at": [4.21, 1.36, -1.01] } }
// 定稿流程：把 at 抄回 props.json 的 pink_stool，再把 config 里的 u/v/yaw 归零。
import { CONFIG } from '../core/config.js';

export const PINK_SCHEMA = {
  groups: [
    {
      name: '显示',
      items: [
        { type: 'note',
          text: '收起时整件（连同它的 OBB 影子）一起消失，用来和"没有这张凳子"的画面对比。\n' +
                '凳子吃的是运行时受光 + 静物体积投影，和桌面小件同一条通道。' },
        { path: 'pink.on', label: '摆在场景里', type: 'check',
          hint: '关掉 = 暂时收起来（OBB 影子也会跟着消失）' },
      ],
    },
    {
      name: '位置（沿桌子自己的两条轴，米）',
      items: [
        { type: 'note',
          text: 'u / v 沿**桌子自己的两条轴**，不是世界 x/z —— 场景和世界坐标差约 45°，\n' +
                '拖 u 是"横着挪"，拖 v 是"往柜台/往怀里挪"。\n' +
                '影子会跟着走：影子对不上就说明位置还没落好。' },
        { path: 'pink.u', label: '沿桌宽 u', min: -2.5, max: 2.5, step: 0.005, fmt: 3, unit: 'm',
          hint: '正 = 往原来拼桌那一侧（远离桌面中心）' },
        { path: 'pink.v', label: '沿桌深 v', min: -2.5, max: 2.5, step: 0.005, fmt: 3, unit: 'm',
          hint: '正 = 往柜台/凳子那一排走（远），负 = 往玩家怀里收（近）' },
      ],
    },
    {
      name: '朝向',
      items: [
        { path: 'pink.yaw', label: '绕竖轴', min: 0, max: 360, step: 1, fmt: 0, unit: '°',
          hint: '凳面是圆的，转它主要看凳子腿的朝向；以后换方凳/高凳时更有用' },
      ],
    },
  ],
};

/** 每帧读数：世界位置 / 沿两条轴的偏移 / 离地高度 / 到眼睛的距离 / 高矮。
 *  "离地高度"不是 0 就说明位置算错了（不该往地里或天上飘）。 */
export function makePinkStatus(info) {
  return () => {
    const i = info();
    if (!i || !i.ok) return '⚠ 场景里找不到这张凳子（props.json 里没有 pink_stool？）';
    const [x, y, z] = i.at;
    const cfg = CONFIG.pink || {};
    const rec = (typeof window !== 'undefined' && window.__act2 && window.__act2.pink)
      ? window.__act2.pink.rec : null;
    const lines = [
      `<b>${i.id}</b>  at (${x.toFixed(3)}, ${y.toFixed(3)}, ${z.toFixed(3)})`,
      `桌宽 ${i.u >= 0 ? '+' : ''}${i.u.toFixed(3)}　桌深 ${i.v >= 0 ? '+' : ''}${i.v.toFixed(3)} m　离地 ${i.h.toFixed(3)} m`,
      `到眼睛 ${i.dist.toFixed(2)} m　朝向 ${(cfg.yaw || 0).toFixed(0)}°　${i.on ? '在场景里' : '⚠ 已收起'}`,
    ];
    if (rec && rec.pts) {
      const bs = rec.pts.userData && rec.pts.userData.shadowReceive ? '吃投影' : '⚠ 不吃投影';
      const lt = rec.mat && rec.mat.defines && 'LIT' in rec.mat.defines ? '运行时受光' : '⚠ 走烘焙色';
      lines.push(`${lt}　${bs}　${rec.pts.visible === false ? '⚠ 不可见' : '可见'}`);
    }
    return lines.join('\n');
  };
}
