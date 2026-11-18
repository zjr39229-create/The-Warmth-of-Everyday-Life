// 代理阴影调参台的 schema —— 纯数据，面板本体是 dev/tuner.js。
// 加一个可调项 = 加一行；导出走 tuner.js 的 [复制 JSON]，贴回 config.js 的 shadow 段即可。
//
// 四个旋钮各管一件事：
//   strength  亮处最多压多暗（比例）
//   minDelta  暗处至少要暗多少（绝对亮度差）—— 这是"看不看得出来"的真正判据
//   pool      贴地接触暗区（不看光线方向，平视也读得出来）
//   soft      影子边缘的软硬
import { CONFIG } from '../core/config.js';

export const SHADOW_SCHEMA = {
  groups: [
    {
      name: '主开关',
      items: [
        { type: 'note',
          text: '只要 NPC 存在（可见 + 淡入完成）就一定有影子，不按镜头挑。\n要单独关掉某个物件，在 props.json 里给它写 "shadow": 0（老板就是这样关的）。' },
        { path: 'shadow.enabled', label: '启用', type: 'check',
          hint: '关掉等于 ?pshadow=0：完全不做阴影，用来干净 A/B' },
        { path: 'shadow.maxNpc', label: '投影人数上限', min: 0, max: 4, step: 1, fmt: 0,
          hint: '安全阀，不是挑选：只要 NPC 存在就一定有影子；这个只决定着色器最多装几具（0 = 关）' },
        { path: 'shadow.rayLen', label: '沿光回溯', min: 0.5, max: 4, step: 0.05, fmt: 2, unit: 'm',
          hint: '点在这条光线的多远之内还算被这串骨头挡住' },
      ],
    },
    {
      name: '压暗量（自适应对比度）',
      items: [
        { type: 'note',
          text: '影子看不看得出来，取决于它和周围的绝对亮度差，不是压暗比例。\n亮处（吃面提亮变暖时）按 strength 压就够了；暗处按比例压完只剩几个色阶，\n于是补到 minDelta 为止 —— 两边都不会过火。' },
        { path: 'shadow.strength', label: '相对压暗上限', min: 0, max: 1, step: 0.01, fmt: 2,
          hint: '1 = 亮处也能压到全黑；0.85 ≈ 保留 15%' },
        { path: 'shadow.minDelta', label: '最小亮度差', min: 0, max: 0.25, step: 0.002, fmt: 3,
          hint: '线性亮度差。0.035 ≈ 中灰上十几级色阶；调到 0 就退回"纯比例压暗"' },
      ],
    },
    {
      name: '贴地接触暗区（人）',
      items: [
        { type: 'note',
          text: '近垂直的灯照出来，影子本来缩在脚底；平视时整块躲在腿后面，等于没有。\n这一层不看光线方向，只回答"人和地接触了没有"。' },
        { path: 'shadow.pool.on', label: '启用', type: 'check' },
        { path: 'shadow.pool.radius', label: '半径', min: 0.1, max: 1.6, step: 0.02, fmt: 2, unit: 'm',
          hint: '水平半径；太小会缩进鞋底看不见，太大会像地上贴了个圆' },
        { path: 'shadow.pool.height', label: '作用高度', min: 0.05, max: 1.2, step: 0.02, fmt: 2, unit: 'm',
          hint: '只压落脚平面之上这么高的点（桌面上方的东西不会被拖黑）' },
      ],
    },
    {
      name: '静物接触影（凳 / 桌 / 碗 / 碟 …）',
      items: [
        { type: 'note',
          text: '每件静物按自己的 bbox 生成一条暗斑，落在它自己的落脚平面上 ——\n所以"碗放在桌上"和"人站在街上"是同一段代码。新物件不用改代码。' },
        { path: 'shadow.props.on', label: '启用', type: 'check' },
        { path: 'shadow.props.scale', label: '半径倍率', min: 0.4, max: 2.0, step: 0.02, fmt: 2,
          hint: '半径 = 水平半宽 × 它。小于 1 = 只压最贴着的那一圈' },
        { path: 'shadow.props.minRadius', label: '最小半径', min: 0.01, max: 0.3, step: 0.005, fmt: 3, unit: 'm' },
        { path: 'shadow.props.maxRadius', label: '最大半径', min: 0.2, max: 2.0, step: 0.05, fmt: 2, unit: 'm' },
      ],
    },
    {
      name: '边缘',
      items: [
        { path: 'shadow.soft', label: '软边', min: 0.02, max: 0.5, step: 0.01, fmt: 2, unit: 'm' },
      ],
    },
  ],
};

/** 每帧状态：直接把着色器里真实的 NPC 数 / 胶囊数 / 各自的包围球报出来，
 *  免得"调了半天参数，其实那个 NPC 根本没进投影"。 */
export function makeShadowStatus(proxy) {
  if (!proxy) return '（没有代理阴影实例）';
  return () => {
    const s = proxy.stats();
    const cfg = CONFIG.shadow;
    const skip = (cfg.skip || []).join(', ') || '（无）';
    const circles = s.circles.map((c) => `r${c.r}×${c.k}`).join('  ') || '—';
    return [
      `NPC <b>${s.npc}</b> 具 / 胶囊 <b>${s.caps}</b>　接触暗斑 <b>${s.pools}</b> 条`,
      `包围球 ${circles}`,
      `${proxy.enabled ? '启用' : '⚠ 已关'}　strength ${s.strength.toFixed(2)}　minDelta ${s.minDelta.toFixed(3)}`,
      `贴地暗区 ${s.pool[0] ? '开' : '关'}　r ${s.pool[1]} m　h ${s.pool[2]} m`,
      `不投影：${skip}`,
    ].join('\n');
  };
}
