// 静物受光调参台（?tune=lit）—— 纯数据 schema，面板本体是 dev/tuner.js。
//
// 这些旋钮都是**全局倍率**，乘在每件物件自己的底数上（props.json 的 litAmb/litDir/litGain）：
//   gain  整体亮度
//   env   环境光（局部环境 SH 的等效项）—— 静物贴地、旁边是亮店面，这一项通常是大头
//   dir   方向项（rig 的 key/sign）。⚠ 点云没有背面剔除，圆柱的前后两层点叠在同一像素上，
//         这一项调大就会出现椒盐噪点；0.4~0.6 是安全区（但 2026-11-19 起它才决定"明暗区分"，
//         所以默认抬到了 0.85，配 hemi 一起用）。
//   hemi  把"一整块常量环境光"拆成"朝上/朝下两种环境色"，按法线插值 —— 这一项才管暗面的深浅。
//   ao    逐点 AO（tools/bake_ao.py 烘的第 21 字节），只乘环境项。
//   bounce 桌面反弹光（真光源，位置/亮度跟桌面和 mood 走）。
//
// 调完 [复制 JSON] 贴回来，我把它写进 CONFIG.litProp（要逐件微调就写进 props.json）。
import { CONFIG } from '../core/config.js';

export const LIT_SCHEMA = {
  groups: [
    {
      name: '静物受光（全局倍率）',
      items: [
        { type: 'note',
          text: '只作用于"受光 + 接收阴影"的物件（桌、凳、以后的小件）。\n每件自己的底数在 props.json 的 litAmb / litDir / litGain。' },
        { path: 'litProp.gain', label: '整体亮度', min: 0, max: 3, step: 0.02, fmt: 2 },
        { path: 'litProp.env', label: '环境光', min: 0, max: 4, step: 0.02, fmt: 2,
          hint: '静物的主光源其实是"周围一片的反弹光"。偏暗先拉这个；但调太大会把暗面抬平' },
        { path: 'litProp.dir', label: '方向项', min: 0, max: 2, step: 0.02, fmt: 2,
          hint: '"顶部亮/侧面暗"的对比主要靠它。调太大前后面点会打架出椒盐噪点' },
        { path: 'litProp.sheen', label: '环境镜面', min: 0, max: 3, step: 0.02, fmt: 2,
          hint: '桌面那层"靠招牌一侧亮"来自这里（envmap 反射）。0 = 完全平色' },
      ],
    },
    {
      name: '暗面深浅（半球环境）',
      items: [
        { type: 'note',
          text: '以前环境光是一整块常量：朝天面和朝下的一样亮，所以暗面没有深浅。\n现在按法线和世界 up 的夹角在"朝上色/朝下色"之间插值。\nmix=0 就完全回到旧观感（用于 A/B）。' },
        { path: 'litProp.hemi.on', label: '启用', type: 'check' },
        { path: 'litProp.hemi.mix', label: '混合权重', min: 0, max: 1, step: 0.02, fmt: 2,
          hint: '0 = 常量环境（旧行为），1 = 纯半球' },
        { path: 'litProp.hemi.up', label: '朝上 · 倍率', min: 0.4, max: 2.2, step: 0.02, fmt: 2,
          hint: '朝天的面吃这么多环境光（天光/招牌光）' },
        { path: 'litProp.hemi.down', label: '朝下 · 倍率', min: 0.05, max: 1.2, step: 0.02, fmt: 2,
          hint: '朝下的面吃这么多（地面反弹，暗面就靠它压深）。up/down 的平均≈1 才不会整体变亮/变暗' },
        { path: 'litProp.hemi.azK', label: '环境水平方向性', min: 0, max: 0.8, step: 0.01, fmt: 2,
          hint: '★ 这是"暗部有没有深浅"的关键：上下半球只分朝天/朝下，竖直面（圆柱侧面）的 N·up=0，' +
                '整个侧面会是一个亮度。这一项让"朝店面那侧"比"朝暗街那侧"亮，侧面才有过渡。0 = 关' },
      ],
    },
    {
      name: '收尾（交界软硬 / 高光）',
      items: [
        { type: 'note',
          text: '这两项改的是"手感"不是"结构"，放在最后调。' },
        { path: 'litProp.wrap', label: '明暗交界软化', min: 0, max: 0.6, step: 0.01, fmt: 2,
          hint: '0 = 硬切（旧行为）。点云本身是硬方块，交界再硬切就像剪纸；0.2 左右自然' },
        { path: 'litProp.specK', label: '高光强度', min: 0, max: 1.2, step: 0.02, fmt: 2,
          hint: '0 = 关。高光是"读形体"的关键：圆柱/圆角靠一条沿曲率走的高光才有圆润感' },
        { path: 'litProp.specP', label: '高光锐度', min: 6, max: 90, step: 1, fmt: 0,
          hint: '越大越紧。逐点粗糙度大的物件（喷塑垃圾桶）会自动变钝，跟这个值相乘' },
      ],
    },
    {
      name: '接触暗部（逐点 AO）',
      items: [
        { type: 'note',
          text: 'AO 是离线烘进 bin 第 21 字节的（tools/bake_ao.py），只乘环境项、不动直射光。\n烘的时候有 0.45 的下限，凹槽不会死黑。' },
        { path: 'litProp.ao', label: 'AO 强度', min: 0, max: 1, step: 0.02, fmt: 2,
          hint: '0 = 完全不吃 AO（回到 2026-11-19 之前）' },
      ],
    },
    {
      name: '桌面反弹（真光源）',
      items: [
        { type: 'note',
          text: '位置 = T01 桌面中心，颜色 = 桌面反照率，强度每帧 × mood.bright ——\n所以吃面提亮时反弹光跟着变强，不是写死的常数。' },
        { path: 'litProp.bounce.on', label: '启用', type: 'check' },
        { path: 'litProp.bounce.gain', label: '强度', min: 0, max: 2, step: 0.02, fmt: 2 },
        { path: 'litProp.bounce.falloff', label: '衰减半径', min: 0.3, max: 4, step: 0.05, fmt: 2, unit: 'm' },
      ],
    },
    {
      name: '分解视图 / 阴影图',
      items: [
        { type: 'note',
          text: '分解视图把光照拆开单独看（0 = 正常）：\n1 环境　2 直射　3 AO　4 阴影可见度　5 半球因子　6 桌面反弹\n"暗面还是平"到底是哪一项的问题，切一下就知道了。' },
        { path: 'litProp.dbg', label: '分解视图', min: 0, max: 6, step: 1, fmt: 0,
          hint: '也可以用 URL：?litdbg=1..6' },
        { path: 'shadow.map.bias', label: '阴影偏移', min: 0, max: 0.02, step: 0.0005, fmt: 4,
          hint: '小了会自己投自己（痤疮），大了影子会从物件底下脱开' },
        { path: 'shadow.map.soft', label: '阴影软边', min: 0.5, max: 4, step: 0.1, fmt: 1,
          hint: 'PCF 采样半径（纹素）。现在是固定半径，PCSS 之后会变成"近硬远软"' },
      ],
    },
  ],
};

/** 每帧状态：现在有几件静物在跑运行时受光、倍率是多少 */
export function makeLitStatus(layout) {
  return () => {
    let n = 0, ao = 0;
    for (const r of (layout && layout.items) || []) {
      if (r.pts && r.pts.userData && r.pts.userData.litEnv0) {
        n++;
        if (r.pr && r.pr.ao) ao++;
      }
    }
    const L = CONFIG.litProp || {};
    const H = L.hemi || {};
    return [
      `受光静物 <b>${n}</b> 件（其中 ${ao} 件带 AO）`,
      `gain ${(L.gain ?? 1).toFixed(2)}　env ${(L.env ?? 1).toFixed(2)}　dir ${(L.dir ?? 1).toFixed(2)}　sheen ${(L.sheen ?? 1).toFixed(2)}`,
      `hemi ${H.on === false ? '关' : '开'} ${(H.mix ?? 0).toFixed(2)}　up ${(H.up ?? 1).toFixed(2)} / down ${(H.down ?? 1).toFixed(2)}　AO ${(L.ao ?? 1).toFixed(2)}`,
      `反弹 ${(L.bounce && L.bounce.on === false) ? '关' : '开'}　gain ${((L.bounce && L.bounce.gain) ?? 0).toFixed(2)}`,
    ].join('\n');
  };
}
