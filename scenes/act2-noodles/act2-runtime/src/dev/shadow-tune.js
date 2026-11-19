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
      ],
    },
    {
      name: '压暗量（人和静物共用）',
      items: [
        { type: 'note',
          text: '人和静物走的是**同一条**压暗公式，所以两者的深浅天然一致、会自然融在一起。\n往下三个滑条同时作用于人和静物 —— 想让影子整体更实就压低"最小亮度差".' },
        { path: 'shadow.strength', label: '相对压暗上限', min: 0, max: 1, step: 0.01, fmt: 2,
          hint: '1 = 亮处也能压到全黑；0.85 ≈ 保留 15%' },
        { path: 'shadow.minDelta', label: '最小亮度差', min: 0, max: 0.25, step: 0.002, fmt: 3,
          hint: '线性亮度差。0.04 ≈ 中灰上十几级色阶；调到 0 就退回"纯比例压暗"' },
        { path: 'shadow.soft', label: '边缘软硬', min: 0.02, max: 0.5, step: 0.005, fmt: 3, unit: 'm',
          hint: '胶囊（人）影子的边缘宽度，静物的边缘另见下面"边缘渐变"' },
      ],
    },
    {
      name: '人的影子（胶囊）',
      items: [
        { path: 'shadow.maxNpc', label: '投影人数上限', min: 0, max: 7, step: 1, fmt: 0,
          hint: '安全阀，不是挑选：只要 NPC 存在就一定有影子；这个只决定着色器最多装几具（0 = 关）。\n超了控制台会响一次 warn，__act2.shadow.stats().dropped.npc 里能看到被丢的 id' },
        { path: 'shadow.rayLen', label: '沿光回溯', min: 0.5, max: 4, step: 0.05, fmt: 2, unit: 'm',
          hint: '点在这条光线的多远之内还算被这串骨头挡住' },
      ],
    },
    {
      name: '静物的影子（体积投影）',
      items: [
        { type: 'note',
          text: '每个静物是一个 OBB：影子 = 盒子的体积沿光线投到承接面上，\n所以纸巾盒和椅子是不同大小、不同形状的两个影，不是两圈圆。' },
        { path: 'shadow.props.on', label: '启用', type: 'check',
          hint: '关掉 = 静物完全不投影（人和场景影不受影响），用来干净 A/B' },
        { path: 'shadow.obb.soft', label: '边缘渐变', min: 0.01, max: 0.6, step: 0.005, fmt: 3, unit: 'm',
          hint: '贴边最深、往外越来越浅（人影的软边就是这个观感）' },
        { path: 'shadow.obb.inflate', label: '影子大小', min: -0.15, max: 0.35, step: 0.005, fmt: 3, unit: 'm',
          hint: '盒子往外胀 / 往里收，直接改影子轮廓大小；负值收一圈' },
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
      name: '静物投影（形状）',
      items: [
        { type: 'note',
          text: '每个静物是一个 OBB：影子 = 盒子的体积沿光线投到承接面上，\n所以纸巾盒和椅子是不同大小、不同形状的两个影，不是两圈圆。' },
        { path: 'shadow.props.on', label: '启用', type: 'check',
          hint: '关掉 = 静物完全不投影（人和场景影不受影响），用来干净 A/B' },
        { path: 'shadow.obb.soft', label: '边缘渐变', min: 0.01, max: 0.6, step: 0.005, fmt: 3, unit: 'm',
          hint: '贴边最深、往外越来越浅。越大越像"散开"，越小越像"剪影"' },
        { path: 'shadow.obb.inflate', label: '影子大小', min: -0.15, max: 0.35, step: 0.005, fmt: 3, unit: 'm',
          hint: '盒子往外胀 / 往里收，直接改影子轮廓大小；负值收一圈' },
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
    // 体型比例：胶囊半径按"这具几何高度/1.76"缩放（幼童 ≈0.55，成人 =1.00）。
    const ks = (s.k || []).map((v) => v.toFixed(2)).join('  ') || '—';
    // 预算：任何一项"用满/超出"都要显眼，否则加物件时影子会无声消失
    const b = s.budget || { npc: 7, caps: 70, obb: 24 };
    const dN = s.dropped ? s.dropped.npc.length : 0;
    const dO = s.dropped ? s.dropped.obb.length : 0;
    const budgetLine = dN || dO
      ? `⚠ 超预算被丢：${dN ? dN + ' 具 NPC' : ''}${dN && dO ? ' / ' : ''}${dO ? dO + ' 件静物' : ''}`
      : `预算 人 ${s.npc}/${b.npc}　胶囊 ${s.caps}/${b.caps}　静物 ${s.obbs}/${b.obb}`;
    return [
      `NPC <b>${s.npc}</b> 具 / 胶囊 <b>${s.caps}</b>　静物投射体 <b>${s.obbs}</b>　接触暗斑 ${s.pools}`,
      budgetLine,
      `包围球 ${circles}`,
      `体型缩放 k ${ks}`,
      `${proxy.enabled ? '启用' : '⚠ 已关'}　strength ${s.strength.toFixed(2)}　minDelta ${s.minDelta.toFixed(3)}`,
      `贴地暗区 ${s.pool[0] ? '开' : '关'}　r ${s.pool[1]} m　h ${s.pool[2]} m`,
      `不投影：${skip}`,
    ].join('\n');
  };
}
