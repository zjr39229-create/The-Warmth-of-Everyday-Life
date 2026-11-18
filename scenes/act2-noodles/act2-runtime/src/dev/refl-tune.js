// 地面湿反射调参台的 schema —— 纯数据，面板本体是 dev/tuner.js。
// 加一个可调项 = 加一行；导出走 [复制 JSON]，贴回 config.js 的 refl 段即可。
//
// 三个旋钮其实只有一件事要判断：**湿地上"招牌的暖光"够不够，有没有糊成一片**。
//   maxI/gain  整体亮度（先调 gain，maxI 是硬上限）
//   band       只碰离地多近的点：大了墙根会一起亮，小了地面会有一圈缝
//   wetBase    湿度底噪：越接近 1 越像"整条街都湿"，越小越像"几处水洼"
import { CONFIG } from '../core/config.js';

export const REFL_SCHEMA = {
  groups: [
    {
      name: '主开关',
      items: [
        { type: 'note',
          text: '只作用于贴地的场景点（离地 < band）。反射在顶点里实时查表，\n所以它吃 exposure / mood —— 吃面段提亮时自己会变强。' },
        { path: 'refl.enabled', label: '启用', type: 'check',
          hint: '关掉等于 ?refl=0：完全不加反射，用来干净 A/B' },
        { path: 'refl.gain', label: '总增益', min: 0, max: 8, step: 0.05, fmt: 2,
          hint: 'env 是夜景（均值 ~0.07），×3 才看得见；先调这个' },
        { path: 'refl.maxI', label: '强度上限', min: 0, max: 0.5, step: 0.005, fmt: 3,
          hint: 'P3 定稿 0.22。再高就会把地面推成一块发光的板' },
      ],
    },
    {
      name: '落点',
      items: [
        { path: 'refl.band', label: '贴地高度', min: 0.01, max: 0.25, step: 0.005, fmt: 3, unit: 'm',
          hint: '只碰离地这么近的点；大了墙根/桌沿会跟着亮' },
        { path: 'refl.falloff', label: '距离衰减', min: 2, max: 20, step: 0.5, fmt: 1, unit: 'm',
          hint: '超过这么远反射归零（只留近景湿漉漉）' },
        { path: 'refl.wetBase', label: '湿度底噪', min: 0, max: 1, step: 0.01, fmt: 2,
          hint: '1 = 整条街都湿；0.55 = 干湿相间（默认）' },
      ],
    },
  ],
};

/** 每帧状态：envmap 有没有真的加载进来 —— 没加载就调什么都不会变。 */
export function makeReflStatus(refl) {
  if (!refl) return '（没有反射实例）';
  return () => {
    const s = refl.stats || {};
    const size = s.size ? s.size.join('×') : '—';
    return [
      `env ${s.ready ? '<b>已加载</b> ' + size : '⚠ ' + (s.stage || '?')}`,
      `${s.enabled ? '启用' : '⚠ 已关'}　gain ${(s.gain ?? 0).toFixed(2)}`,
      `贴地 ${(CONFIG.refl.band ?? 0).toFixed(3)} m　衰减 ${(CONFIG.refl.falloff ?? 0).toFixed(1)} m　湿度 ${(CONFIG.refl.wetBase ?? 0).toFixed(2)}`,
    ].join('\n');
  };
}
