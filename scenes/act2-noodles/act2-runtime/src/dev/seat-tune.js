// 孩子那张米色凳子的摆位调参台（?tune=seat）—— 纯数据，面板本体是 dev/tuner.js。
//
// 为什么单独做一个：凳子摆在"原来拼桌那块空地"上，位置对不对只有眼睛知道，
// 而空地四周是桌子外沿、两张有人坐的凳子、柜台，靠数值推不出来。
// 所以这里给两个平面滑条 + 一个朝向，拖到满意 → [复制 JSON]。
//
// ★ 两条轴是**场景自己的轴**（桌宽 / 桌深，yaw 44.5°），不是世界 x/z。
//   早先版本用的是"世界 X 投到地面"那条轴，和桌宽差 45°，拖"左右"会斜着走 —— 已改。
//
// 导出的 JSON 长这样（stool.at 是**算出来的世界坐标**，由 main.js 的 decorate 补上）：
//   { "stool": { "id": "S02_D", "u": 0.12, "v": -0.05, "yaw": 0,
//                "at": [3.71, 1.125, 0.15] } }
// 把 at 抄回 props.json 的 S02_D，再把 config 里的 u/v/yaw 归零 —— 以后就按 at 摆。
import { CONFIG } from '../core/config.js';

export const SEAT_SCHEMA = {
  groups: [
    {
      name: '位置（沿桌子的两条轴，米）',
      items: [
        { type: 'note',
          text: 'u / v 沿**桌子自己的两条轴**，不是世界 x/z：\n' +
                'u = 桌宽（也就是原来拼桌那张的方向），v = 桌深（离人远近）。\n' +
                '原来那块空地大约 ±0.30 m（桌宽）× ±0.60 m（桌深），以基准位为中心；\n' +
                '拖出这个范围就会压到桌子外沿或旁边两张凳子。\n' +
                '凳子影子会跟着走 —— 影子对不上就说明位置还没落好。' },
        { path: 'stool.u', label: '沿桌宽 u', min: -2.0, max: 2.0, step: 0.005, fmt: 3, unit: 'm',
          hint: '正 = 往原来拼桌那一侧（远离桌面中心）' },
        { path: 'stool.v', label: '沿桌深 v', min: -2.0, max: 2.0, step: 0.005, fmt: 3, unit: 'm',
          hint: '正 = 往柜台/凳子那一排走（远），负 = 往玩家怀里收（近）' },
      ],
    },
    {
      name: '朝向',
      items: [
        { path: 'stool.yaw', label: '绕竖轴', min: 0, max: 360, step: 1, fmt: 0, unit: '°',
          hint: '圆凳转不转看不出来；将来换成方凳 / 高凳时才有用' },
      ],
    },
  ],
};

/** 每帧读数：世界位置 / 沿两条轴的偏移 / 离地高度 / 到眼睛的距离。
 *  "离地高度"不是 0 就说明位置算错了（不该往地里或天上飘）。 */
export function makeSeatStatus(info) {
  return () => {
    const i = info();
    if (!i || !i.ok) return '⚠ 场景里找不到这张凳子（props.json 里没有这个 id？）';
    const [x, y, z] = i.at;
    const pk = typeof window !== 'undefined' ? window.__lastPick : null;
    const lines = [
      `<b>${i.id}</b>  at (${x.toFixed(3)}, ${y.toFixed(3)}, ${z.toFixed(3)})`,
      `桌宽 ${i.u >= 0 ? '+' : ''}${i.u.toFixed(3)}　桌深 ${i.v >= 0 ? '+' : ''}${i.v.toFixed(3)} m　离地 ${i.h.toFixed(3)} m`,
      `到眼睛 ${i.dist.toFixed(2)} m　朝向 ${(CONFIG.stool.yaw || 0).toFixed(0)}°`,
    ];
    if (pk) {
      lines.push(`拾取 hit (${pk.hit.join(', ')})　h ${pk.hitH} m　距 ${pk.dist} m`);
    } else {
      lines.push('把准星对着目标、按 P（或点 [拾取准星 P]）');
    }
    return lines.join('\n');
  };
}
