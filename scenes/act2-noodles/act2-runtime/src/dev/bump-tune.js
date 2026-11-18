// 桌面「粗糙 / 颗粒感」调参台（?tune=bump）。
//
// 每一档都是**单独烘的真 bin**，下拉切换整套几何（同一批点位，只差反照率与法线）。
// 不用着色器插值：试过 22 字节双法线实时插值，半档会让桌面 sheen 扫过一条亮反射带，
// 亮度先升后降，反而看不出糙不糙。真烘焙才是所见即所得。
//
// 两个轴都在这组预设里，因为实测单靠 --tex-bump 在桌面上几乎看不出来：
//   contrast —— 反照率反差（污渍/磨损有多明显）  ← 视觉上主导
//   bump     —— 贴图推到法线的微扰（颗粒的明暗起伏）
//
// 调完 [复制 JSON] 贴回来，我按选中的预设重烘 20 字节发布版，
// 这些临时 bin（.gitignore 里的 T01_green_p*.bin）就可以删掉。
import { CONFIG } from '../core/config.js';

/** 预设。id 就是下拉的值，也是临时 bin 的后缀（T01_green_<id>.bin）。
 *  p3 直接复用发布版 T01_green_rt.bin —— 也就是你觉得"过了"的那一档。 */
export const BUMP_VARIANTS = [
  { id: 'p0', mm: 0.0, contrast: 1.0, bin: './data/T01_green_p0.bin',
    label: 'p0　干净：反照率 1.0×　无 bump' },
  { id: 'p1', mm: 0.0, contrast: 1.35, bin: './data/T01_green_p1.bin',
    label: 'p1　轻：反照率 1.35×　无 bump' },
  { id: 'p2', mm: 2.5, contrast: 1.55, bin: './data/T01_green_p2.bin',
    label: 'p2　中：反照率 1.55×　bump 2.5 mm' },
  { id: 'p3', mm: 4.0, contrast: 1.8, bin: './data/T01_green_rt.bin',
    label: 'p3　当前发布版：反照率 1.8×　bump 4.0 mm' },
];

export const BUMP_SCHEMA = {
  groups: [
    {
      name: '桌面颗粒感',
      items: [
        { type: 'note',
          text: '第一项改了立刻生效（运行时点径）；后两项是预烘的档位，切下去是那档真实的渲染。\n'
              + '实测 bump 0→3.5 mm 与反照率 1.0→1.8× 在画面上都只差 1~3%，\n'
              + '真正让人觉得"糙"的是下面这个点径比：点径太小时点间露缝、背景透上来就是麻点。' },
        { path: 'table.dotRatio', label: '点径比（主要杠杆）', min: 1.0, max: 2.2, step: 0.05, fmt: 2,
          hint: '屏幕点径 / 点距。1.25 = 点刚好相接（会露缝）；1.4~1.6 填实但细节还在；2.0 以上开始糊。' },
        { path: 'bump.preset', label: '颗粒档位', type: 'select',
          options: BUMP_VARIANTS.map((v) => ({ value: v.id, label: v.label })) },
      ],
    },
  ],
};

/** 每帧状态：当前预设 + 点亮了几件几何（应该是 1 件） */
export function makeBumpStatus(layout, ids) {
  return () => {
    const cur = String((CONFIG.bump && CONFIG.bump.preset) || 'p3');
    let on = 0;
    for (const id of ids) {
      const r = layout.getRec(id);
      if (r && r.pts && r.pts.visible) on++;
    }
    const v = BUMP_VARIANTS.find((x) => x.id === cur);
    const tail = v ? `反照率 ${v.contrast.toFixed(2)}×　bump ${v.mm.toFixed(1)} mm` : '未知档位';
    const dr = Number((CONFIG.table && CONFIG.table.dotRatio) ?? 0);
    return [
      `当前 <b>${cur}</b>　${tail}`,
      `点径比 <b>${dr.toFixed(2)}</b>　点亮几何 <b>${on}</b> / ${ids.length} 档`,
    ].join('\n');
  };
}
