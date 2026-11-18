// 静物受光调参台（?tune=lit）—— 纯数据 schema，面板本体是 dev/tuner.js。
//
// 三个旋钮是**全局倍率**，乘在每件物件自己的底数上（props.json 的 litAmb/litDir/litGain）：
//   gain  整体亮度
//   env   环境光（局部环境 SH 的等效项）—— 静物贴地、旁边是亮店面，这一项通常是大头
//   dir   方向项（rig 的 key/sign）。⚠ 点云没有背面剔除，圆柱的前后两层点叠在同一像素上，
//         这一项调大就会出现椒盐噪点；0.4~0.6 是安全区。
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
          hint: '静物的主光源其实是"周围一片的反弹光"。偏暗先拉这个' },
        { path: 'litProp.dir', label: '方向项', min: 0, max: 2, step: 0.02, fmt: 2,
          hint: '管"顶部亮/侧面暗"的对比。调大出椒盐噪点，0.4~0.6 是安全区' },
        { path: 'litProp.sheen', label: '环境镜面', min: 0, max: 3, step: 0.02, fmt: 2,
          hint: '桌面那层"靠招牌一侧亮"来自这里（envmap 反射）。0 = 完全平色' },
      ],
    },
  ],
};

/** 每帧状态：现在有几件静物在跑运行时受光、倍率是多少 */
export function makeLitStatus(layout) {
  return () => {
    let n = 0;
    for (const r of (layout && layout.items) || []) {
      if (r.pts && r.pts.userData && r.pts.userData.litEnv0) n++;
    }
    const L = CONFIG.litProp || {};
    return [
      `受光静物 <b>${n}</b> 件`,
      `gain ${(L.gain ?? 1).toFixed(2)}　env ${(L.env ?? 1).toFixed(2)}　dir ${(L.dir ?? 1).toFixed(2)}　sheen ${(L.sheen ?? 1).toFixed(2)}`,
    ].join('\n');
  };
}
