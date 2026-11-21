// 逐字「卡片」表演层（?cards=1 才启用，默认观感不变）：
//   · 每个字一个独立卡片（DOM matrix3d），鼠标靠近 → 沿自己的法线略微浮起 + 透视转向“看向”鼠标；
//   · 卡片背后一层毛玻璃面板（走 gfx/frost-layer.js，和标题同一套真实模糊），
//     15Hz 闪烁淡入 + 竖轴翻转入场，并且和卡片一起朝鼠标；
//   · 鼠标离开一会儿 → 字回到纸面原位（w→0 时四角与 pin() 完全重合），面板闪烁淡出。
// 数学：纸面坐标 (px,py) → 世界点由 Title 提供（与 pin 同一套 curb.point），
// 卡片四角 = 中心 + 旋转后的半轴 + 法线浮起 → camera.project → 单应 → matrix3d。
import { solveHomography } from '../gfx/screen.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return mul(a, 1 / l); };
const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
const smooth = v => { const t = clamp01(v); return t * t * (3 - 2 * t); };
// 绕单位轴旋转（Rodrigues）
const rot = (v, axis, angle) => {
  const c = Math.cos(angle), s = Math.sin(angle);
  const k = cross(axis, v), d = dot(axis, v) * (1 - c);
  return [v[0] * c + k[0] * s + axis[0] * d, v[1] * c + k[1] * s + axis[1] * d, v[2] * c + k[2] * s + axis[2] * d];
};
// 鼠标到屏幕四边形（TL,TR,BR,BL）的距离：在框内 = 0，否则到最近边的距离
const quadDistance = (q, x, y) => {
  if (!q) return 1e9;
  let pos = 0, neg = 0, best = 1e9;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4];
    const ex = b[0] - a[0], ey = b[1] - a[1];
    const L2 = ex * ex + ey * ey || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / L2));
    const dx = x - (a[0] + ex * t), dy = y - (a[1] + ey * t);
    best = Math.min(best, Math.hypot(dx, dy));
    const cr = ex * (y - a[1]) - ey * (x - a[0]);
    if (cr > 1e-6) pos++; else if (cr < -1e-6) neg++;
  }
  return (pos && neg) ? best : 0;
};

// 3×3 单应（纸面→屏幕）求逆，用来把鼠标反投影回纸面
const inv3 = m => {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  const s = 1 / det;
  return [A * s, -(b * i - c * h) * s, (b * f - c * e) * s,
    B * s, (a * i - c * g) * s, -(a * f - c * d) * s,
    C * s, -(a * h - b * g) * s, (a * e - b * d) * s];
};

// 手感参数（预览期的初值，全部可单点调）
export const CARDS = {
  margin: 10,         // 卡片窗口比字形盒每边多留的纸面 px（防止笔画被窗口切掉）
  reach: 26,          // CSS px：鼠标离字形四边形边缘多近开始激活（0 = 压在字上）
  hysteresis: 1.6,    // 退出距离 = reach × 该值（避免边界上来回抖）
  releaseDelay: 0.8,  // 离开后等待多久开始回落（s）
  release: 0.5,       // 回落时间（s）
  attack: 0.34,       // 浮起/转向的进入时间（s）
  maxTilt: 10,        // 最大转向角（度）——点到为止
  follow: 0.42,       // 目标方向阻尼时间常数（s）：鼠标动得再快也不会甩
  tiltTau: 0.30,      // 转角阻尼时间常数（s）：松手/停下都是缓慢停住
  float: 0.062,       // 沿卡片法线浮起（世界 m，正 = 朝观众）
  rise: 0.016,        // 额外向上抬（世界 m，竖直方向）
  pad: 8,             // 面板比字卡四周大多少（纸面 px）
  depth: 0.062,       // 面板在字卡背后的距离（世界 m）
  panelMilk: 0.06,    // 亚克力：几乎是纯模糊，只有一点奶白
  panelGain: 0.32,    // 亚克力板被光打亮的程度（0 = 纯模糊）
  panelOpacity: 0.70,
  panelRadius: 0.16,  // 圆角半径 = 边长 × 该值（圆角正方形）
  panelRim: 1.8,      // 亮边宽度（纸面 px）
  flickerHz: 15,      // 面板闪烁频率
  flickerDepth: 0.35, // 闪烁“暗”相位只掉这么多亮度（装饰，不是频闪）
  flip: 0.95,         // 面板翻转入场时长（s）
  flipAngle: 45,      // 入场翻转角度（度）——不是 180° 从背后翻过来
  flipAxis: 'y',      // 'y' = 绕卡片竖轴翻入（'x' = 绕横轴）
  scale: 2,           // 面板遮罩光栅倍率
};

let pointer = { x: -1e4, y: -1e4, seen: false };
if (typeof window !== 'undefined') {
  window.addEventListener('pointermove', e => { pointer.x = e.clientX; pointer.y = e.clientY; pointer.seen = true; }, { passive: true });
}

export class GlyphCards {
  constructor(title) {
    this.title = title;
    this.el = title.el;
    this.cards = [];
    this.enabled = false;
    this.mouse = pointer;
  }

  // 纸面矩形 + 每个字的纸面位置来自 Title.layout()（和 maskRect 一样用 transform:none 实测）
  layout(rects, glyphs, viewBox, contentW, svgH, maskRect, paperW, paperH) {
    this.paperW = paperW; this.paperH = paperH;
    this.enabled = false;
    for (const card of this.cards) card.el.remove();
    this.cards = [];
    const ns = 'http://www.w3.org/2000/svg';
    const vbW = viewBox[0], vbH = viewBox[1];
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      const M = CARDS.margin;
      const win = { x: r.x - M, y: r.y - M, w: r.w + 2 * M, h: r.h + 2 * M };
      const el = document.createElement('div');
      el.className = 'glyph-card';
      el.style.width = win.w + 'px';
      el.style.height = win.h + 'px';
      const wrap = document.createElement('div');
      wrap.style.cssText = 'position:absolute;left:0;top:0;width:' + paperW + 'px;height:' + paperH + 'px;'
        + 'transform-origin:0 0;transform:translate(' + (-win.x) + 'px,' + (-win.y) + 'px)';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 ' + vbW + ' ' + vbH);
      svg.setAttribute('width', contentW);
      svg.setAttribute('height', svgH);
      svg.style.cssText = 'position:absolute;left:' + maskRect.x + 'px;top:' + maskRect.y + 'px;overflow:visible';
      const g = document.createElementNS(ns, 'g');
      g.setAttribute('transform', glyphs[i].transform);
      const t = document.createElementNS(ns, 'text');
      t.setAttribute('x', glyphs[i].x); t.setAttribute('y', glyphs[i].y);
      t.setAttribute('text-anchor', 'middle');
      t.textContent = glyphs[i].ch;
      g.append(t); svg.append(g); wrap.append(svg); el.append(wrap);
      this.el.append(el);
      this.cards.push({
        i, el, g, t,
        rect: r, win, cx: win.x + win.w / 2, cy: win.y + win.h / 2,
        w: 0, age: 0, nearAt: -9, tilt: 0, panelAlpha: 0, dist: 1e9,
      });
    }
    this.enabled = true;
  }

  weight() {
    let m = 0;
    for (const c of this.cards) m = Math.max(m, c.w);
    return m;
  }

  /**
   * @param {object} o
   *  camera, W, H（CSS px）, time, dt
   *  corners: 纸面四角屏幕坐标 [[x,y]×4]（和 frost quad 同一组）
   *  map(px,py) → 世界点（含 float/sway）
   *  layer: FrostLayer；ink: 题签整体透明度
   */
  update(o) {
    if (!this.enabled) return;
    const { camera, W, H, time, dt, corners, map, layer, ink } = o;
    const Hs = solveHomography(this.paperW, this.paperH, corners);
    const Hm = Hs ? (Hs.length === 9 ? Hs : [Hs[0], Hs[1], Hs[2], Hs[3], Hs[4], Hs[5], Hs[6], Hs[7], 1]) : null;
    const Hinv = Hm && inv3(Hm);
    const mouse = this.mouse;
    const paperOf = (x, y) => {
      if (!Hinv) return null;
      const px = Hinv[0] * x + Hinv[1] * y + Hinv[2], py = Hinv[3] * x + Hinv[4] * y + Hinv[5], pw = Hinv[6] * x + Hinv[7] * y + Hinv[8];
      if (Math.abs(pw) < 1e-9) return null;
      return { x: px / pw, y: py / pw };
    };
    const aimPaper = mouse.seen ? paperOf(mouse.x, mouse.y) : null;
    const aimWorld = aimPaper ? map(
      Math.max(-400, Math.min(this.paperW + 400, aimPaper.x)),
      Math.max(-400, Math.min(this.paperH + 400, aimPaper.y)),
    ) : null;
    const maxAngle = CARDS.maxTilt * Math.PI / 180;
    const flick = t => (Math.floor(t * CARDS.flickerHz) % 2 === 0 ? 1 : 0);

    for (const card of this.cards) {
      const P0r = camera.project(map(card.cx, card.cy), W, H);
      card.screen = [P0r.x, P0r.y];
      card.dist = mouse.seen
        ? quadDistance(card.lastQuad, mouse.x, mouse.y)
        : 1e9;
      if (!card.lastQuad) card.dist = mouse.seen ? Math.hypot(mouse.x - P0r.x, mouse.y - P0r.y) : 1e9;
      const near = card.dist < CARDS.reach * (card.w > 0 ? CARDS.hysteresis : 1);
      // 进入/回落状态机
      if (near) { card.nearAt = time; card.w = Math.min(1, card.w + dt / CARDS.attack); }
      else if (time - card.nearAt > CARDS.releaseDelay) card.w = Math.max(0, card.w - dt / CARDS.release);
      if (card.w <= 0.0001) { card.w = 0; card.age = 0; } else card.age += dt;
      const w = smooth(card.w);

      // 卡片平面：中心 + 单位纸面轴 + 法线
      const P0 = map(card.cx, card.cy);
      const Ax = mul(sub(map(card.cx + 1, card.cy), map(card.cx - 1, card.cy)), 0.5);
      const Ay = mul(sub(map(card.cx, card.cy + 1), map(card.cx, card.cy - 1)), 0.5);
      let N = unit(cross(Ax, Ay));
      if (dot(N, sub(camera.pos, P0)) < 0) N = mul(N, -1);   // 法线永远朝向观众

      const X0 = unit(Ax);
      const Y0 = unit(cross(N, X0));
      // 目标法线：朝鼠标点转（角度上限 maxTilt），方向与角度都做指数阻尼 ——
      // 鼠标停住、移开、权重回落，三者都会“慢慢停”，没有硬停。
      let Zt = N;
      let target = 0;
      if (aimWorld) {
        const aim = sub(aimWorld, P0);
        const len = Math.hypot(aim[0], aim[1], aim[2]);
        if (len > 1e-6) {
          const dirRaw = mul(aim, 1 / len);
          const kf = 1 - Math.exp(-dt / Math.max(1e-3, CARDS.follow));
          card.aimDir = card.aimDir
            ? unit(add(card.aimDir, mul(sub(dirRaw, card.aimDir), kf)))
            : dirRaw;
          const full = Math.acos(Math.max(-1, Math.min(1, dot(N, card.aimDir))));
          target = Math.min(maxAngle, full) * w;
        }
      }
      const kt = 1 - Math.exp(-dt / Math.max(1e-3, CARDS.tiltTau));
      card.tiltNow = card.tiltNow == null ? target : card.tiltNow + (target - card.tiltNow) * kt;
      if (card.tiltNow > 1e-4 && card.aimDir) {
        const axis0 = cross(N, card.aimDir);
        if (Math.hypot(axis0[0], axis0[1], axis0[2]) > 1e-6) Zt = rot(N, unit(axis0), card.tiltNow);
      }
      card.tilt = Math.acos(Math.max(-1, Math.min(1, dot(N, Zt)))) * 180 / Math.PI;
      const Xt = unit(sub(X0, mul(Zt, dot(X0, Zt))));
      const Yt = cross(Zt, Xt);
      const apply = v => add(add(mul(Xt, dot(v, X0)), mul(Yt, dot(v, Y0))), mul(Zt, dot(v, N)));
      const lift = mul(Zt, CARDS.float * w);
      lift[1] += CARDS.rise * w;
      const hw = card.win.w / 2, hh = card.win.h / 2;
      const quad = [];
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const p = add(add(P0, apply(add(mul(Ax, hw * sx), mul(Ay, hh * sy)))), lift);
        const q = camera.project(p, W, H);
        quad.push([q.x, q.y]);
      }
      card.lastQuad = quad;
      const M = solveHomography(card.win.w, card.win.h, quad);
      card.el.style.transform = M
        ? 'matrix3d(' + [M[0], M[3], 0, M[6], M[1], M[4], 0, M[7], 0, 0, 1, 0, M[2], M[5], 0, 1].join(',') + ')'
        : 'none';
      card.el.style.opacity = (ink * (w > 0.002 ? 1 : 0)).toFixed(3);
      card.el.style.visibility = w > 0.002 ? 'visible' : 'hidden';
      // 纸面原字让位（w→0 时两者四角完全重合，交叉淡入无跳变）
      if (card.paperG) card.paperG.style.opacity = (1 - w).toFixed(3);

      // ---- 第二层毛玻璃面板 ----
      const id = 'card-' + card.i;
      if (!layer) continue;
      if (w <= 0.002) { layer.remove(id); card.panelAlpha = 0; continue; }
      const entry = Math.min(1, card.age / Math.max(0.01, CARDS.flip));
      const easeOut = 1 - Math.pow(1 - entry, 3);
      const flipAngle = (1 - easeOut) * (CARDS.flipAngle * Math.PI / 180);
      // 圆角正方形：边长取卡片两向的较大者
      const side = Math.max(card.win.w, card.win.h) + 2 * CARDS.pad;
      const hw2 = side / 2, hh2 = side / 2;
      const P0b = sub(P0, mul(Zt, CARDS.depth));
      const axisFlip = CARDS.flipAxis === 'x' ? Xt : Yt;
      const pquad = [];
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        let off = add(mul(Ax, hw2 * sx), mul(Ay, hh2 * sy));
        off = rot(apply(off), axisFlip, flipAngle);
        const p = add(P0b, off);
        const q = camera.project(p, W, H);
        pquad.push([q.x, q.y]);
      }
      const env = 0.55 + 0.45 * smooth(entry);
      const entering = card.age < CARDS.flip + 0.12;
      const leaving = !near && card.w < 0.999;
      // 闪烁只是“装饰”：最暗也只掉 flickerDepth，主体是淡入
      const flickV = 1 - CARDS.flickerDepth * (1 - Math.min(1, flick(time)));
      card.panelAlpha = w * env * (entering || leaving ? flickV : 1);
      layer.set(id, {
        size: [2 * hw2, 2 * hh2],
        quad: pquad,
        opacity: CARDS.panelOpacity * card.panelAlpha,
        milk: CARDS.panelMilk,
        gain: CARDS.panelGain,
        scale: CARDS.scale,
        rebuild: !card.maskBuilt || card.maskW !== Math.round(2 * hw2) || card.maskH !== Math.round(2 * hh2),
        draw: (ctx, w2, h2, sc) => {
          // 亚克力板：低 alpha 的“体” + 斜向反光带 + 亮切割边（边=更强的玻璃）
          const R = CARDS.panelRadius * Math.min(w2, h2);
          const pad = 1.5 * sc;
          const plate = () => {
            ctx.beginPath();
            ctx.moveTo(pad + R, pad);
            ctx.arcTo(w2 - pad, pad, w2 - pad, h2 - pad, R);
            ctx.arcTo(w2 - pad, h2 - pad, pad, h2 - pad, R);
            ctx.arcTo(pad, h2 - pad, pad, pad, R);
            ctx.arcTo(pad, pad, w2 - pad, pad, R);
            ctx.closePath();
          };
          ctx.filter = 'blur(' + (1.5 * sc) + 'px)';
          plate(); ctx.fillStyle = 'rgba(255,255,255,0.40)'; ctx.fill();
          const g = ctx.createLinearGradient(pad, pad, w2 - pad, h2 - pad);
          g.addColorStop(0, 'rgba(255,255,255,0.26)');
          g.addColorStop(0.42, 'rgba(255,255,255,0.04)');
          g.addColorStop(1, 'rgba(255,255,255,0.30)');
          plate(); ctx.fillStyle = g; ctx.fill();
          ctx.filter = 'none';
          plate();
          ctx.lineWidth = CARDS.panelRim * sc;
          ctx.strokeStyle = 'rgba(255,255,255,0.92)';
          ctx.stroke();
        },
      });
      card.maskBuilt = true;
      card.maskW = Math.round(2 * hw2);
      card.maskH = Math.round(2 * hh2);
    }
  }

  // 调试出口（预览脚本读它）
  state() {
    return this.cards.map(c => ({
      ch: c.t.textContent, w: +c.w.toFixed(3), tiltDeg: +c.tilt.toFixed(2),
      screen: c.screen ? [+c.screen[0].toFixed(1), +c.screen[1].toFixed(1)] : null,
      distPx: Math.round(c.dist), panelAlpha: +c.panelAlpha.toFixed(3),
      quad: c.el.style.transform.slice(0, 24),
    }));
  }
}
