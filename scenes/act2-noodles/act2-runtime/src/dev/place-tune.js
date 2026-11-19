// 「任意静物摆位」调参台的 schema（?tune=pink / ?tune=place）—— 纯数据，面板本体是 dev/tuner.js。
//
// 一开始是给粉色凳子做的，现在扩展成通用的位置工具：
// 下拉框选中场景里**任意一件静物**，然后用同样的 u/v/yaw 三个旋钮摆它。
//
// ★ u/v 不是世界 x/z：店面场景的"东西向 / 南北向"和世界坐标差约 45°（桌子 yaw 44.5°）。
//   拖"左右"却斜着走是这里最容易踩的坑（2026-11-18 在米色凳上踩过一次），
//   所以两条轴直接用**桌子自己的两条轴**（`applyShift` 那套 `_shiftDirW/_shiftFwdW`）：
//     u = 桌宽方向（原来拼桌那张的方向）
//     v = 桌深方向（正 = 往柜台/远处，负 = 往玩家怀里收）
//
// 导出（[复制 JSON]）：pink.at 是**算出来的世界坐标**，由 main.js 的 decorate 补上：
//   { "pink": { "sel": "pink_stool", "on": true, "u": 0.12, "v": -0.05, "yaw": 62,
//               "at": [4.4206, 0.9235, 1.8467] } }
// 定稿流程：把 at / yaw 抄回 props.json 里那条，再把 config 的 u/v 归零（yaw 保持同一值）。
import { CONFIG } from '../core/config.js';

/** @param {() => string[]} idsFn 返回"场景里所有可摆的静物 id"（由 main.js 注入） */
export function makePlaceSchema(idsFn) {
  return {
    groups: [
      {
        name: '选中物件',
        items: [
          { type: 'note',
            text: '下拉框里是场景中所有可摆的静物（不含蒙皮 NPC 与多帧动画）。\n' +
                  '换一件之后 u/v 归零、朝向自动取它**当前**的角度 —— 也就是"不拖就不动"。\n' +
                  '选中后按 P（或点 [拾取准星 P]）可以把准星最近的那件换过来。' },
          { type: 'select', path: 'pink.sel', label: '物件', options: () => idsFn(),
            hint: '想调哪件就选哪件；改名看 props.json 里的 id' },
          { path: 'pink.on', label: '显示', type: 'check',
            hint: '收起当前选中的这件（连同它的 OBB 影子一起消失），用来和"没有它"对比' },
        ],
      },
      {
        name: '位置（沿桌子自己的两条轴，米）',
        items: [
          { type: 'note',
            text: 'u / v 沿**桌子自己的两条轴**，不是世界 x/z —— 场景和世界坐标差约 45°。\n' +
                  '拖 u 是"横着挪"，拖 v 是"往柜台 / 往怀里挪"。影子会跟着走。\n' +
                  '范围 ±8 m（够摆到街对面）。拖到大概位置后，点一下滑条按 ← / → 微调 5 mm。' },
          { path: 'pink.u', label: '沿桌宽 u', min: -8.0, max: 8.0, step: 0.005, fmt: 3, unit: 'm',
            hint: '正 = 往原来拼桌那一侧（远离桌面中心）；键盘 ← / → 每次 5 mm' },
          { path: 'pink.v', label: '沿桌深 v', min: -8.0, max: 8.0, step: 0.005, fmt: 3, unit: 'm',
            hint: '正 = 往柜台/凳子那一排走（远），负 = 往玩家怀里收（近）；键盘 ← / → 每次 5 mm' },
          { path: 'pink.z', label: '高度 z', min: -0.30, max: 0.40, step: 0.001, fmt: 3, unit: 'm',
            hint: '沿**世界 UP**（真正的竖直方向，不是世界 y —— 地面有 7° 倾角）。' +
                  '桌面上那五件（碗/料碟/纸巾/手机/充电宝）就靠它抬到不陷进桌面' },
        ],
      },
      {
        name: '朝向',
        items: [
          { path: 'pink.yaw', label: '绕竖轴', min: 0, max: 360, step: 1, fmt: 0, unit: '°',
            hint: '绝对朝向（度）：选中物件时会自动取它当前的角度，所以不拖它就不动' },
        ],
      },
    ],
  };
}

/** 每帧读数：选中哪件 / 世界位置 / 沿两条轴的偏移 / 离地高度 / 到眼睛距离 / 受光与投影状态。
 *  "离地高度"不是 0 就说明位置算错了（不该往地里或天上飘）。 */
export function makePlaceStatus(info) {
  return () => {
    const i = info();
    if (!i || !i.ok) return '⚠ 没有选中任何可摆物件（props.json 里有 pink_stool 吗？）';
    const [x, y, z] = i.at;
    const lines = [
      `<b>${i.id}</b>  at (${x.toFixed(3)}, ${y.toFixed(3)}, ${z.toFixed(3)})`,
      `桌宽 ${i.u >= 0 ? '+' : ''}${i.u.toFixed(3)}　桌深 ${i.v >= 0 ? '+' : ''}${i.v.toFixed(3)}　高度 ${i.z >= 0 ? '+' : ''}${(i.z || 0).toFixed(3)} m`,
      `离地 ${i.h.toFixed(3)} m　到眼睛 ${i.dist.toFixed(2)} m　朝向 ${(i.yaw || 0).toFixed(0)}°　${i.on ? '在场景里' : '⚠ 已收起'}`,
      `${i.lit ? '运行时受光' : '⚠ 走烘焙色'}　${i.shadow ? '吃投影' : '⚠ 不吃投影'}　共 ${i.count} 件可摆`,
    ];
    return lines.join('\n');
  };
}
