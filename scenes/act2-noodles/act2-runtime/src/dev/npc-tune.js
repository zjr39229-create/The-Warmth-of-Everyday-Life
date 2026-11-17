// NPC 点阵质感调参台的 schema（?tune=npc）—— 纯数据，面板本体还是 dev/tuner.js。
// 加一个可调项 = 加一行；导出走 tuner 的 [复制 JSON]，与 CONFIG 同形，粘回 config.js 即落盘。
//
// 这一组参数只作用于 kind === 'npc' 的蒙皮点云：
//   * 静态道具（墙 / 桌 / 碗 / 凳）不受影响 —— 它们"刚"是对的；
//   * 所有滑块都直接改 CONFIG.npc，main 里 channels.npc 就是同一个对象引用，
//     下一帧 stage.applyUniforms 就读到新值，不需要重启。
import { CONFIG } from '../core/config.js';

export const NPC_SCHEMA = {
  groups: [
    {
      name: '点阵质感',
      items: [
        { type: 'note',
          text: '点径下限由"相邻点间距 × 1.1"兜底（防止漏孔），\n所以往小拖到底也不会把人打散，只是看起来更细。' },
        { path: 'npc.dotPx', label: '点径上限', min: 1, max: 12, step: 0.1, fmt: 1, unit: 'px',
          hint: 'props 里原来给 9。实测 9→7.5 还实心，6 以下开始漏背景（间距下界是按方块推的）' },
        { path: 'npc.round', label: '圆点', type: 'check',
          hint: '方块 = 像素贴片感，圆点 = 颗粒感。圆点少吃 21% 覆盖，要配更大的点径' },
        { path: 'npc.grain', label: '颗粒亮度噪声', min: 0, max: 2, step: 0.05, fmt: 2,
          hint: '每个像素 ±5%×这个值。0 = 老板块，1 = 颗粒之间"松"开' },
      ],
    },
    {
      name: '生命力（逐点漂浮）',
      items: [
        { type: 'note',
          text: 'NPC 的漂浮 = 场景幅度 × 「漂浮比例」。\n人的微动要比环境小一个量级，否则整张脸像隔着水看。' },
        { path: 'npc.drift', label: '漂浮比例', min: 0, max: 1, step: 0.01, fmt: 2,
          hint: '相对 CONFIG.drift.amp 的倍数；0 = 人完全不动（会重新变"硬"）' },
        { path: 'drift.amp', label: '场景漂浮幅度', min: 0, max: 0.03, step: 0.0005, fmt: 4, unit: 'm',
          hint: '全体粒子的基础幅度（世界单位，米），NPC 也跟着这个走' },
        { path: 'drift.breathAmp', label: '慢呼吸附加', min: 0, max: 0.02, step: 0.0005, fmt: 4, unit: 'm' },
        { path: 'drift.spatial.0', label: '空间相干·X', min: 0, max: 1.5, step: 0.01, fmt: 2,
          hint: '越大相邻点越同相 → 像"流动"；小了就变成每点各走各的"沸腾"' },
        { path: 'drift.spatial.1', label: '空间相干·Y', min: 0, max: 1.5, step: 0.01, fmt: 2 },
        { path: 'drift.spatial.2', label: '空间相干·Z', min: 0, max: 1.5, step: 0.01, fmt: 2 },
      ],
    },
    {
      name: '运动散射（走起来像墨被吹散）',
      items: [
        { path: 'npc.scatter', label: '散射强度', min: 0, max: 1, step: 0.01, fmt: 2,
          hint: '满强度时最多丢一半像素（再高就变半透明了，会破坏不透明点云）' },
        { path: 'npc.speedMin', label: '起效速度', min: 0, max: 2, step: 0.01, fmt: 2, unit: 'm/s',
          hint: '低于它完全不动（坐着、搅锅的 NPC 就是 0）' },
        { path: 'npc.speedFull', label: '满强度速度', min: 0.1, max: 3, step: 0.01, fmt: 2, unit: 'm/s',
          hint: '走路约 1.2 m/s' },
      ],
    },
    {
      name: '残影（流星）',
      items: [
        { type: 'note',
          text: '加法混合的淡影：只加光、不写深度，所以不会和雾/蒸汽/地面反射打架。\n只有速度 > 起效速度的人才出残影，静止时严格为 0。' },
        { path: 'npc.ghost.count', label: '层数', min: 0, max: 8, step: 1, fmt: 0,
          hint: '上限 8（MAX_SLOTS），超出不生效；0 = 关掉残影' },
        { path: 'npc.ghost.life', label: '时长', min: 0.02, max: 0.8, step: 0.01, fmt: 2, unit: 's',
          hint: '0.35 s × 0.62 m/s ≈ 身后 22 cm' },
        { path: 'npc.ghost.alpha', label: '最亮一层', min: 0, max: 1, step: 0.01, fmt: 2,
          hint: '往后的层按 k² 递减，尾巴自然收住' },
        { path: 'npc.ghost.gain', label: '提亮增益', min: 0.5, max: 4, step: 0.05, fmt: 2,
          hint: '加法混合的颜色倍率。衣服本来就暗，1.0 几乎看不见；太高会在身后糊成一片白' },
      ],
    },
  ],
};

/** 每帧状态行：直接告诉你"现在走路的那个人"实际拿到了多少散射 / 几层残影。 */
export function makeNpcStatus(layout) {
  return () => {
    const rigs = layout.items.filter((i) => i.isRig);
    if (!rigs.length) return '还没有蒙皮 NPC';
    // 优先显示"正在动的那个人"，没有就显示第一个，方便一边拖滑条一边看
    const rec = rigs.find((i) => (i.instance.speed || 0) > 0.01) || rigs[0];
    const inst = rec.instance;
    const N = CONFIG.npc;
    const kSpeed = Math.min(1, Math.max(0, ((inst.speed || 0) - N.speedMin) /
      Math.max(1e-3, N.speedFull - N.speedMin)));
    const strength = kSpeed * (inst.fade ?? 1);
    const shown = rec.trail ? rec.trail.slots.filter((s) => s.pts.visible).length : 0;
    return [
      `${rec.pr.id}  速度 <b>${(inst.speed || 0).toFixed(2)}</b> m/s  状态 <b>${inst.state}</b>`,
      `散射 <b>${(strength * N.scatter).toFixed(2)}</b>   残影 <b>${shown}</b> 层 · 最亮 <b>${(N.ghost.alpha * strength).toFixed(2)}</b>`,
      `点径 <b>${N.dotPx.toFixed(1)}</b> px（下限 = 点间距 × 1.1，压到底也不会漏孔）`,
    ].join('\n');
  };
}
