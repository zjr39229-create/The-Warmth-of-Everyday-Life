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
        { path: 'npc.fill.layers', label: '补层数（实心）', min: 0, max: 8, step: 1, fmt: 0,
          hint: 'NPC 本来只有一层壳，点径一压小就漏背景。补层把同一份点云往身体里推几层填洞；0 = 空心' },
        { path: 'npc.fill.dist', label: '补层深度', min: 0.005, max: 0.2, step: 0.005, fmt: 3, unit: 'm' },
        { path: 'npc.fill.jitter', label: '补层横向抖动', min: 0, max: 0.05, step: 0.001, fmt: 3, unit: 'm',
          hint: '让副本落进点与点之间的缝里；只推深不横抖是补不了洞的' },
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
      name: '粒子拖尾（身上的粒子散落到身后）',
      items: [
        { type: 'note',
          text: '每个点有自己的相位：位置 = 当前姿势 − 运动方向 × (相位 × 距离)，\n透明度 = sin(相位·π) —— 缓慢出现、缓慢消失，回到起点时已经看不见。\n颜色就是这个人的原色；普通 alpha 混合，不会像加法那样叠成白色。' },
        { path: 'npc.ghost.enabled', label: '开启', type: 'check' },
        { path: 'npc.ghost.slots', label: '出生帧数', min: 0, max: 8, step: 1, fmt: 0,
          hint: '环形缓冲几格：越多，粒子的出生时刻越密。0 = 关掉拖尾' },
        { path: 'npc.ghost.life', label: '粒子寿命', min: 0.2, max: 3, step: 0.05, fmt: 2, unit: 's',
          hint: '从缓慢出现到完全消失要多久' },
        { path: 'npc.ghost.drift', label: '原地小幅位移', min: 0, max: 0.2, step: 0.005, fmt: 3, unit: 'm',
          hint: '粒子脱离本体后，在出生点附近自己飘多远' },
        { path: 'npc.ghost.rise', label: '上浮', min: 0, max: 0.15, step: 0.005, fmt: 3, unit: 'm' },
        { path: 'npc.ghost.select', label: '参与比例', min: 0.05, max: 1, step: 0.01, fmt: 2,
          hint: '越小越稀；1.0 会和本体一样密' },
        { path: 'npc.ghost.size', label: '粒子点径', min: 0.2, max: 1.5, step: 0.05, fmt: 2 },
        { path: 'npc.ghost.alpha', label: '整体不透明度', min: 0, max: 1, step: 0.01, fmt: 2,
          hint: '颜色与本体完全一致（不提亮），这里只改透明度' },
      ],
    },
    {
      name: '拖尾随机化（去掉"太规整"）',
      items: [
        { type: 'note',
          text: '同一格里所有粒子的年龄、大小、亮度原本完全一样 → 看起来是一层整齐的壳。\n下面五个抖动把每一颗都错开；全部为 0 就回到"整批同步"。' },
        { path: 'npc.ghost.ageJitter', label: '年龄错开', min: 0, max: 0.8, step: 0.01, fmt: 2,
          hint: '出生/消失时刻的抖动（占寿命的比例）；0.3 ≈ 每颗错开 30% 寿命' },
        { path: 'npc.ghost.alphaJitter', label: '亮度抖动', min: 0, max: 1, step: 0.01, fmt: 2 },
        { path: 'npc.ghost.sizeJitter', label: '大小抖动', min: 0, max: 0.9, step: 0.01, fmt: 2 },
        { path: 'npc.ghost.driftJitter', label: '漂移量抖动', min: 0, max: 1, step: 0.01, fmt: 2 },
        { path: 'npc.ghost.birthJitter', label: '出生位置抖动', min: 0, max: 0.1, step: 0.002, fmt: 3, unit: 'm',
          hint: '让粒子不要完全贴着体表，散开一点点' },
      ],
    },
    {
      name: '暗面提亮（观众坐在暗处看人）',
      items: [
        { type: 'note',
          text: '夜景里背光面只剩 rig 的环境光（约为正面的 1/8），烘进 bin 的颜色几乎是黑的。\n'
              + '这里在最终线性色上做一次**只在暗部生效的乘法**：乘法保色相，\n'
              + '加法会把不同颜色的衣服洗成同一个灰。0 = 完全关（回到原色）。' },
        { path: 'npc.ambLift.lift', label: '暗部提亮', min: 0, max: 4, step: 0.05, fmt: 2,
          hint: '暗面最多乘多少。2.2 ≈ 暗面亮 3.2 倍。亮面（被招牌照到的半边）完全不动' },
        { path: 'npc.ambLift.lo', label: '起效亮度', min: 0, max: 0.3, step: 0.005, fmt: 3,
          hint: '线性亮度低于它 = 吃满提亮。夜景的暗面大约在 0.02–0.08 之间' },
        { path: 'npc.ambLift.hi', label: '失效亮度', min: 0.02, max: 0.6, step: 0.005, fmt: 3,
          hint: '高于它 = 完全不提亮。调到比起效亮度还低会自动夹住' },
        { path: 'npc.ambLift.curve', label: '过渡曲率', min: 0.5, max: 4, step: 0.05, fmt: 2,
          hint: '1 = 线性过渡；2 以上只压最暗的那一小块，中间调几乎不动（更保曝光）' },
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
    const shown = rec.trail ? rec.trail.visibleLayers : 0;
    const G = N.ghost;
    const driftSpeed = (G.drift ?? 0) / Math.max(0.05, G.life ?? 1);
    return [
      `${rec.pr.id}  速度 <b>${(inst.speed || 0).toFixed(2)}</b> m/s  状态 <b>${inst.state}</b>`,
      `散射 <b>${(strength * N.scatter).toFixed(2)}</b>   拖尾 <b>${shown}</b> 格 · 不透明度 <b>${((G.alpha ?? 0) * strength).toFixed(2)}</b>`,
      `拖尾漂移 <b>${driftSpeed.toFixed(3)}</b> m/s（= 位移 ${(G.drift ?? 0).toFixed(2)} m ÷ 寿命 ${(G.life ?? 0).toFixed(2)} s）`,
      `点径 <b>${N.dotPx.toFixed(1)}</b> px（下限 = 点间距 × 1.1，压到底也不会漏孔）`,
    ].join('\n');
  };
}
