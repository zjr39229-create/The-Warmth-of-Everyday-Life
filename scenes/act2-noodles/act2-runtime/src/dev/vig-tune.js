// 暗角调参台（?tune=vig）—— 纯数据 schema，面板本体是 dev/tuner.js。
//
// 暗角在合成 shader 里（gfx/post.js 的 COMPOSITE_FRAG 第 6 段），不再是 index.html
// 那层 DOM 渐变。形状是**恰好内接于屏幕的椭圆**：等值线穿过四条边的中点，随宽高比伸缩。
//
// 尺子（很重要，滑块上标的都是这个）：
//     0     = 画面中心
//     1.0   = 屏幕四边中点（椭圆正好贴边）
//     √2    = 四角 ≈ 1.414
// 所以 inner 1.1 / outer 2.0 的意思是"从边外一点开始压，压满的位置在四角之外"——
// 四角只得到 smoothstep 的一部分，正好是"一点点"。
//
// ?vigDbg=1（或面板按钮）把暗角强度本身画出来：白 = 压满，黑 = 不动，
// 一眼就能看出椭圆有没有贴边。
import { CONFIG } from '../core/config.js';

const SQRT2 = Math.SQRT2;

export const VIG_SCHEMA = {
  groups: [
    {
      name: '形状 / 强度',
      items: [
        { type: 'note',
          text: '等值线是恰好内接屏幕的椭圆 —— 不是圆。\n'
              + '尺子：四边中点 = 1.0，四角 = 1.414。形状随宽高比自动伸缩。' },
        { path: 'vig.on', label: '暗角开', type: 'check' },
        { path: 'vig.strength', label: '强度', min: 0, max: 1, step: 0.01, fmt: 2,
          hint: '压满处最多压掉这么多。四角实际压多少看状态栏' },
        { path: 'vig.inner', label: '内半径', min: 0, max: 2, step: 0.01, fmt: 2,
          hint: '1.0 = 屏幕边缘；>1 表示边外才开始压（只在四角附近动）' },
        { path: 'vig.outer', label: '外半径', min: 0.2, max: 3, step: 0.01, fmt: 2,
          hint: '压满的位置。1.414 = 四角；>1.414 表示四角也压不满（更柔）' },
      ],
    },
    {
      name: '中心 / 颜色',
      items: [
        { path: 'vig.centerX', label: '中心 X', min: 0, max: 1, step: 0.005, fmt: 3,
          hint: '0 = 左边，0.5 = 正中，1 = 右边' },
        { path: 'vig.centerY', label: '中心 Y', min: 0, max: 1, step: 0.005, fmt: 3,
          hint: '0 = 画面底边，0.5 = 正中，1 = 顶边' },
        { path: 'vig.tint.0', label: '暖黑 R', min: 0, max: 0.2, step: 0.001, fmt: 3 },
        { path: 'vig.tint.1', label: '暖黑 G', min: 0, max: 0.2, step: 0.001, fmt: 3 },
        { path: 'vig.tint.2', label: '暖黑 B', min: 0, max: 0.2, step: 0.001, fmt: 3,
          hint: 'R>G>B = 暖黑；三个都给 0 就是纯黑' },
      ],
    },
  ],
};

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / Math.max(1e-6, b - a)));
  return t * t * (3 - 2 * t);
};

/** 每帧状态：四边中点 / 四角各压掉多少（和 shader 同一个公式、同一把尺子） */
export function makeVigStatus() {
  return () => {
    const V = CONFIG.vig || {};
    const st = V.strength ?? 0;
    const inner = V.inner ?? 1.1;
    const outer = Math.max(V.outer ?? 2, inner + 1e-3);
    const at = (d) => smoothstep(inner, outer, d) * st;
    const vEdge = at(1.0);        // 四边中点
    const vCorner = at(SQRT2);    // 四角
    const lines = [
      `四边中点 <b>${(vEdge * 100).toFixed(1)}%</b>　四角 <b>${(vCorner * 100).toFixed(1)}%</b>`,
      `画面中心 0%（椭圆中心永远不动）`,
    ];
    if (V.css) lines.push('<span class="warn">当前走 CSS 那层（?vig=css）：这个面板不生效</span>');
    else if (inner >= outer) {
      lines.push('<span class="warn">内半径 ≥ 外半径：过渡带反了，会变成硬切</span>');
    }
    if (!V.on) lines.push('<span class="warn">已关：勾上"暗角开"</span>');
    if (vCorner < 0.01) lines.push('四角不到 1%，基本看不见 —— 想看见就把 outer 调小或 strength 调大');
    return lines.join('\n');
  };
}
