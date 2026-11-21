// 纺锤形光斑 + 光晕的 Canvas 叠加层。
// 为什么用 Canvas：SVG 一个 path 只有一个 opacity，做不出“沿线透明度连续变化”的
// 纺锤光斑；逐段拆 SVG 会变成几百个 DOM 节点。Canvas 里用一张径向渐变精灵 stamp，
// 按切线拉伸成纺锤，再叠一层更大的低透明度做光晕，一次 clear + 几十次 drawImage 就够。
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function makeSprite(size = 128, hardness = 0.25) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.10, 'rgba(255,253,246,0.82)');
  g.addColorStop(hardness, 'rgba(255,250,238,0.42)');
  g.addColorStop(0.55, 'rgba(255,247,230,0.14)');
  g.addColorStop(1, 'rgba(255,244,222,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, size, size);
  return c;
}

export class LightSheet {
  constructor(host, anchor) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'light-sheet';
    this.canvas.setAttribute('aria-hidden', 'true');
    if (anchor && anchor.parentNode === host) host.insertBefore(this.canvas, anchor);
    else host.append(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.sprite = makeSprite(128, 0.30);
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
   * 一个元素（线或斗拱）上的一串光斑。
   * @param {Array<{x:number,y:number}>} points 屏幕折线
   * @param {Array<number>} cum 累计长度
   * @param {Array} spots SpotField 的光斑
   * @param {number} baseWidth 线的屏幕像素宽度
   * @param {(u:number)=>{x:number,y:number,tx:number,ty:number}} locate 定位函数
   * @param {object} opt {lengthScale, thicknessScale, gain}
   */
  drawSpots(points, spots, baseWidth, opt = {}) {
    if (!points || points.length < 2 || !spots || !spots.length) return;
    const { ctx, sprite } = this;
    const total = opt.total || 1;
    const locate = opt.locate;
    const gain = opt.gain ?? 1;
    const thickBase = clamp(baseWidth * 1.2 + 0.8, 1.2, 5.5) * (opt.thickness ?? 1);
    for (const spot of spots) {
      if (spot.alpha <= 0.01) continue;
      const p = locate(spot.u);
      if (!p) continue;
      // 远端透视压缩处线段只有几个像素：不在这里堆光斑（否则消失点会聚成一团星芒）
      if (Math.hypot(p.tx, p.ty) < 4) continue;
      const angle = Math.atan2(p.ty, p.tx);
      const halfLen = clamp(spot.size * total * 1.2, 2.5, total * 0.10) * (opt.length ?? 1);
      let thick = thickBase * (spot.heavy ? 1.7 : 1.0) * (0.75 + spot.size * 6);
      // 保纺锤的细长比：太厚就压回去，避免变成一块短棒
      thick = Math.min(thick, halfLen / 1.8);
      const a = spot.alpha * spot.amp * gain;
      // 光晕：更大更淡的一层
      this.stamp(p.x, p.y, angle, halfLen * 2.0, thick * 2.8, a * 0.30);
      // 纺锤本体：沿切线拉长的径向渐变
      this.stamp(p.x, p.y, angle, halfLen * 1.15, thick * 1.15, a * 0.95);
      // 中心更亮的一小团（仍是径向渐变，不会出现硬边矩形）
      this.stamp(p.x, p.y, angle, halfLen * 0.75, thick * 0.75, a * 0.85);
    }
  }

  stamp(x, y, angle, halfLen, halfThick, alpha) {
    const { ctx, sprite } = this;
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(halfLen / 0.5, halfThick / 0.5);
    // 精灵本身是 2*size 的圆；用 2*目标半长作为绘制框
    ctx.drawImage(sprite, -0.5, -0.5, 1, 1);
    ctx.restore();
  }

  end() {
    this.ctx.globalCompositeOperation = 'source-over';
  }
}
