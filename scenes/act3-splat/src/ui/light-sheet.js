// 沿折线画“纺锤光斑”的 Canvas 叠加层。
// 不再用“拉伸椭圆”近似直线：光斑沿折线取一小段，按 sin 曲线生成两端闭合的纺锤形带子，
// 再沿弦向叠一层线性渐变（中间亮、两端透明），所以曲线、拱、环上都是顺着线走的纺锤。
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// 诊断开关：?spotAll=1 时把所有光斑按满亮度画出，用来检查曲线上的纺锤形状
const SPOT_ALL = typeof location !== 'undefined' && /[?&]spotAll=1/.test(location.search);

function makeSprite(size = 96) {
  // 仅用于“亮核”的柔和圆点，保持纺锤主体由几何生成
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,252,240,0.55)');
  g.addColorStop(1, 'rgba(255,246,226,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, size, size);
  return c;
}

// 按累计长度取折线上的点
export function pointAtDistance(points, cum, d) {
  const total = cum[cum.length - 1] || 1;
  const target = clamp(d, 0, total);
  let lo = 0, hi = cum.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= target) lo = mid; else hi = mid;
  }
  const a = points[lo], b = points[Math.min(points.length - 1, lo + 1)];
  const seg = Math.max(1e-6, cum[lo + 1] - cum[lo]);
  const t = clamp((target - cum[lo]) / seg, 0, 1);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export class LightSheet {
  constructor(host, anchor) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'light-sheet';
    this.canvas.setAttribute('aria-hidden', 'true');
    if (anchor && anchor.parentNode === host) host.insertBefore(this.canvas, anchor);
    else host.append(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.core = makeSprite(96);
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
  }

  resize(width, height, dpr = 1) {
    this.w = width;
    this.h = height;
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(width * dpr));
    this.canvas.height = Math.max(1, Math.round(height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  begin() {
    const { ctx } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.globalCompositeOperation = 'lighter';
  }

  /**
   * 沿折线画一组光斑。
   * @param {Array<{x:number,y:number}>} pts 屏幕折线
   * @param {Array<number>} cum 累计长度
   * @param {Array} spots SpotField 光斑
   * @param {number} baseWidth 线在屏幕上的像素宽度
   * @param {object} opt {vis0, vis1, gain, thickness, length}
   */
  drawSpots(pts, cum, spots, baseWidth, opt = {}) {
    if (!pts || pts.length < 2 || !spots || !spots.length) return;
    const total = cum[cum.length - 1] || 1;
    const vis0 = opt.vis0 ?? 0;
    const vis1 = opt.vis1 ?? 1;
    const gain = opt.gain ?? 1;
    // 书写/延伸进度：只有画到的部分才长光斑，新出现的边缘淡入
    const limit = opt.limit ?? 1;
    const baseThick = clamp(baseWidth * 1.2 + 0.8, 1.2, 5.5) * (opt.thickness ?? 1);
    for (const spot of spots) {
      if (spot.alpha <= 0.012) continue;
      if (spot.u > limit) continue;
      const edgeFade = Math.min(1, Math.max(0, (limit - spot.u) / 0.12));
      const u = vis0 + (vis1 - vis0) * spot.u;
      const d0 = u * total;
      let halfLen = clamp(spot.size * total * 1.2, 3, total * 0.06) * (opt.length ?? 1);
      if (opt.maxHalf) halfLen = Math.min(halfLen, opt.maxHalf);
      if (halfLen < 4) continue;   // 透视压缩到极短的远端不再放光斑
      const thick = Math.min(baseThick * (spot.heavy ? 1.7 : 1.0) * (0.75 + spot.size * 6), halfLen / 1.6);
      const alpha = (SPOT_ALL ? clamp(spot.amp * gain, 0, 1) : clamp(spot.alpha * spot.amp * gain, 0, 1)) * edgeFade * (opt.fade ?? 1) * (opt.spotFade ? opt.spotFade(spot.u) : 1);
      this.spindle(pts, cum, d0, halfLen, thick * 2.6, alpha * 0.30);   // 光晕
      this.spindle(pts, cum, d0, halfLen, thick, alpha * 0.95);        // 纺锤本体
      const p = pointAtDistance(pts, cum, d0);
      const r = Math.max(1.2, thick * 0.55);
      this.ctx.save();
      this.ctx.globalAlpha = clamp(alpha * 0.7, 0, 1);
      this.ctx.drawImage(this.core, p.x - r, p.y - r, r * 2, r * 2);
      this.ctx.restore();
    }
  }

  // 沿折线 d0±halfLen 的纺锤带子（宽度按 sin 曲线收口），用弦向渐变做明暗
  spindle(pts, cum, d0, halfLen, thickness, alpha) {
    const { ctx } = this;
    const steps = 10;
    const centre = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      centre.push(pointAtDistance(pts, cum, d0 - halfLen + 2 * halfLen * t));
    }
    const half = thickness * 0.5;
    const left = [], right = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const a = centre[Math.max(0, i - 1)], b = centre[Math.min(steps, i + 1)];
      let tx = b.x - a.x, ty = b.y - a.y;
      const len = Math.hypot(tx, ty) || 1;
      tx /= len; ty /= len;
      const w = half * Math.pow(Math.sin(Math.PI * clamp(t, 0, 1)), 0.85);
      left.push({ x: centre[i].x - ty * w, y: centre[i].y + tx * w });
      right.push({ x: centre[i].x + ty * w, y: centre[i].y - tx * w });
    }
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(left[0].x, left[0].y);
    for (let i = 1; i <= steps; i++) ctx.lineTo(left[i].x, left[i].y);
    for (let i = steps; i >= 0; i--) ctx.lineTo(right[i].x, right[i].y);
    ctx.closePath();
    const c0 = centre[0], c1 = centre[steps];
    const g = ctx.createLinearGradient(c0.x, c0.y, c1.x, c1.y);
    g.addColorStop(0, 'rgba(255,252,240,0)');
    g.addColorStop(0.32, 'rgba(255,252,240,' + (alpha * 0.45).toFixed(3) + ')');
    g.addColorStop(0.5, 'rgba(255,255,250,' + alpha.toFixed(3) + ')');
    g.addColorStop(0.68, 'rgba(255,252,240,' + (alpha * 0.45).toFixed(3) + ')');
    g.addColorStop(1, 'rgba(255,252,240,0)');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();
  }

  end() {
    this.ctx.globalCompositeOperation = 'source-over';
  }
}
