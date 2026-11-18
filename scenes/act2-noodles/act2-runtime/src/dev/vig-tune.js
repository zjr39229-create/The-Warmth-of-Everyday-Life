// 暗角调参台（?tune=vig）—— 纯数据 schema，面板本体是 dev/tuner.js。
//
// 暗角现在在合成 shader 里（gfx/post.js 的 COMPOSITE_FRAG 第 6 段），不再是 index.html
// 那层 DOM 渐变。所以这里调的是"径向距离的两个半径 + 强度 + 暖黑"，
// 而不是 CSS 里那种写死的色标。
//
// 距离 d 归一化到"四角 = 1.0"（16:9 时边中点 ≈ 0.87），所以：
//   inner 0.72 / outer 1.18  = 只在四角压，边中点点到为止；
//   inner 0.4               = 从画面中部就开始压（会很重）。
// 状态栏实时算出"四角压掉百分之几"，比盯着滑块猜准。
//
// ?vig=css 可以回退到旧的 DOM 渐变做 A/B —— 那种情况下这个面板不生效（状态栏会提示）。
import { CONFIG } from '../core/config.js';

export const VIG_SCHEMA = {
  groups: [
    {
      name: '形状 / 强度',
      items: [
        { type: 'note',
          text: '纵横比校正的椭圆：超宽屏不会被拉成扁椭圆。\n距离按"四角 = 1.0"归一化，状态栏实时算压掉多少。' },
        { path: 'vig.on', label: '暗角开', type: 'check' },
        { path: 'vig.strength', label: '强度', min: 0, max: 1, step: 0.01, fmt: 2,
          hint: '四角最多压掉这么多。0.30 ≈ 四角压 20%，属于"有一点点"' },
        { path: 'vig.inner', label: '内半径', min: 0, max: 1.4, step: 0.01, fmt: 2,
          hint: '超过这个半径才开始压。0.72 = 画面中部完全不动' },
        { path: 'vig.outer', label: '外半径', min: 0.2, max: 2, step: 0.01, fmt: 2,
          hint: '到这里压满。1.0 = 四角，1.2 = 四角之外才满（更柔）' },
      ],
    },
    {
      name: '中心 / 颜色',
      items: [
        { path: 'vig.centerX', label: '中心 X', min: 0, max: 1, step: 0.005, fmt: 3,
          hint: '0 = 左边，0.5 = 正中，1 = 右边' },
        { path: 'vig.centerY', label: '中心 Y', min: 0, max: 1, step: 0.005, fmt: 3,
          hint: '0 = 画面底边，0.5 = 正中，1 = 顶边。想让桌面少被压就往上挪' },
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

/** 每帧状态：四角 / 边中点各压掉多少（按当前纵横比算，和 shader 里的公式一致） */
export function makeVigStatus(post) {
  return () => {
    const V = CONFIG.vig || {};
    const w = (post && post.w) || 16, h = (post && post.h) || 9;
    const a = Math.max(0.2, w / Math.max(1, h));
    const cornerLen = 0.5 * Math.hypot(a, 1);
    const st = V.strength ?? 0;
    const at = (d) => smoothstep(V.inner ?? 0.72, Math.max(V.outer ?? 1.18, (V.inner ?? 0.72) + 1e-3), d) * st;
    const vCorner = at(1.0);                    // 四角
    const vEdge = at((0.5 * a) / cornerLen);    // 左右边中点
    const lines = [
      `四角压 <b>${(vCorner * 100).toFixed(1)}%</b>　边中点 <b>${(vEdge * 100).toFixed(1)}%</b>`,
      `画面中心 0%（椭圆中心永远不动）`,
    ];
    if (V.css) lines.push('<span class="warn">当前走 CSS 那层（?vig=css）：这个面板不生效</span>');
    else if ((V.inner ?? 0) >= (V.outer ?? 1)) {
      lines.push('<span class="warn">内半径 ≥ 外半径：过渡带反了，会变成硬切</span>');
    }
    if (!V.on) lines.push('<span class="warn">已关：勾上"暗角开"</span>');
    return lines.join('\n');
  };
}
