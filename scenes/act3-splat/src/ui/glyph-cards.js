// 逐字「卡片」表演层（?cards=1 才启用，默认观感不变）：
//   · 每个字一个独立卡片（DOM matrix3d），鼠标靠近 → 沿自己的法线略微浮起 + 透视转向“看向”鼠标；
//   · 鼠标离开一会儿 → 字回到纸面原位（w→0 时四角与 pin() 完全重合，且很低权重时与
//     纸面原字做极短交叉交接，回位过程没有任何像素突变）。
//   · 定稿：不再有第二层毛玻璃面板（面板已整体移除）。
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
  maxTilt: 5,         // 最大转向角（度）——点到为止，够看出“要转过去”
  follow: 0.09,       // 目标方向平滑时间常数（s）：跟得很快，只做基本平滑
  tiltTau: 0.07,      // 转角平滑时间常数（s）
  float: 0.062,       // 沿卡片法线浮起（世界 m，正 = 朝观众）
  rise: 0.016,        // 额外向上抬（世界 m，竖直方向）
  handoff: 0.03,      // w 低于这个值时卡片/原字交叉交接（保证回位无跳变）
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
        w: 0, age: 0, nearAt: -9, tilt: 0, dist: 1e9,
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
   *  ink: 题签整体透明度
   */
  update(o) {
    if (!this.enabled) return;
    const { camera, W, H, time, dt, corners, map, ink } = o;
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
      // 卡片与原字的交接：在 w 很低（两者几乎重合）时做极短交叉淡入，
      // 而不是 0/1 硬切 —— 回位最后一帧不会有任何像素突变。
      // 用原始 w（不是 smooth 后的 T）算交接窗口：窗口只有 w<3%，
      // 此时卡片和原字的位置差不到 1px，交叉淡入期间不会看到双影。
      const hand = smooth(Math.min(1, card.w / Math.max(1e-4, CARDS.handoff)));
      card.el.style.opacity = (ink * hand).toFixed(4);
      card.el.style.visibility = hand > 0.001 ? 'visible' : 'hidden';
      if (card.paperG) card.paperG.style.opacity = (1 - hand).toFixed(4);

    }
  }

  // 调试出口（预览脚本读它）
  state() {
    return this.cards.map(c => ({
      ch: c.t.textContent, w: +c.w.toFixed(3), tiltDeg: +c.tilt.toFixed(2),
      screen: c.screen ? [+c.screen[0].toFixed(1), +c.screen[1].toFixed(1)] : null,
      distPx: Math.round(c.dist),
      quad: c.el.style.transform.slice(0, 24),
    }));
  }
}
