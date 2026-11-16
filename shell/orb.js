// shell/orb.js — 光球（住在外壳覆盖层，不住在任何一幕里）
//
// 契约 v0.1 §3：光球由外壳渲染，位置由外壳维护，所以能跨越幕边界连续飞行。
// 实现是 2D canvas + 预渲染辉光贴图（加法混合），不做真实光照：
//   光球 = 核心 + 辉光 + 拖尾 + 地面亮斑贴图。
// 所有动画（飞、吸附、脉冲）都挂在**外壳的唯一 rAF** 上（shell.js 每帧调 update），
// 只有 demo 的等待用 setTimeout 分段（不影响渲染时钟）。
//
// 对外接口（与契约同名，多了几个调试用的小接口）：
//   orb.show({ pos, space, scale })
//   orb.flyTo(target, { duration, ease, arc })
//   orb.attachTo(anchorId) / orb.detach()
//   orb.pulse(intensity)
//   orb.setLightPatch(radius, color)
//   orb.hide() / orb.setAlpha(a) / orb.setTint([r,g,b]) / orb.setVisible(v)
//   orb.registerAnchor(id, [x,y]) / orb.unregisterAnchor(id)
//   orb.demo()            ← 自带动画 demo：沿路径飞 + 吸附，不需要三幕配合
//   orb.setProjector(fn)  ← space:'world' 时用：fn([x,y,z]) -> [x,y] | null
//
// 坐标：屏幕坐标 = CSS px，左上原点（和 iframe 视口一致，因为覆盖层是 fixed inset:0）。

const TAU = Math.PI * 2;

export const EASES = {
  linear: (t) => t,
  inCubic: (t) => t * t * t,
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  outQuart: (t) => 1 - Math.pow(1 - t, 4),
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
};

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

// 预渲染一张"辉光贴图"：径向 alpha 曲线，纯白偏暖，颜色由 drawImage 的 globalAlpha 与 tint 控制。
// 这样做比每帧 createRadialGradient 平滑、便宜，也天然就是"贴图"。
function makeHaloSprite(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0.0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.055, 'rgba(255,252,244,0.98)');
  grd.addColorStop(0.12, 'rgba(255,245,224,0.80)');
  grd.addColorStop(0.22, 'rgba(255,236,204,0.44)');
  grd.addColorStop(0.38, 'rgba(255,226,182,0.18)');
  grd.addColorStop(0.62, 'rgba(255,216,166,0.055)');
  grd.addColorStop(1.0, 'rgba(255,205,150,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  return c;
}

// 核心：比辉光更小、边缘更硬，中心纯白，外面留一点点暖色溢出
function makeCoreSprite(size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0.0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.16, 'rgba(255,254,250,1)');
  grd.addColorStop(0.30, 'rgba(255,248,232,0.92)');
  grd.addColorStop(0.46, 'rgba(255,241,214,0.35)');
  grd.addColorStop(0.70, 'rgba(255,232,196,0.06)');
  grd.addColorStop(1.0, 'rgba(255,228,190,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  return c;
}

// 压暗垫底：亮场景（白墙）里，纯加法辉光会被白底吃掉；先垫一圈很淡的暗晕，
// 光球才有"浮在空气里"的对比（act1 自己的 beacon 也是这个做法）。
function makeShadowSprite(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0.0, 'rgba(0,0,0,0.34)');
  grd.addColorStop(0.22, 'rgba(0,0,0,0.30)');
  grd.addColorStop(0.42, 'rgba(0,0,0,0.17)');
  grd.addColorStop(0.68, 'rgba(0,0,0,0.06)');
  grd.addColorStop(1.0, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  return c;
}

// 地面亮斑贴图：椭圆柔光（在 draw 时按 y 压扁），表示"光球照亮的那块地面"
function makePatchSprite(size = 256) {  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0.0, 'rgba(255,241,214,0.55)');
  grd.addColorStop(0.28, 'rgba(255,234,196,0.34)');
  grd.addColorStop(0.58, 'rgba(255,226,180,0.12)');
  grd.addColorStop(0.82, 'rgba(255,220,170,0.035)');
  grd.addColorStop(1.0, 'rgba(255,216,160,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  return c;
}

function parseRGB(color) {
  if (Array.isArray(color)) return color.slice(0, 3);
  if (typeof color !== 'string') return [255, 236, 200];
  const s = color.trim();
  if (s[0] === '#') {
    let hex = s.slice(1);
    if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
    const n = parseInt(hex, 16);
    if (!Number.isNaN(n)) return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const m = s.match(/rgba?\(([^)]+)\)/i);
  if (m) {
    const parts = m[1].split(',').map((v) => parseFloat(v));
    if (parts.length >= 3) return parts.slice(0, 3);
  }
  const named = { white: [255, 255, 255], black: [0, 0, 0], gold: [255, 214, 140] };
  return named[s.toLowerCase()] || [255, 236, 200];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

export class Orb {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.halo = makeHaloSprite(256);
    this.core = makeCoreSprite(128);
    this.shadow = makeShadowSprite(256);
    this.patchSprite = makePatchSprite(256);

    this.w = 0;
    this.h = 0;
    this.dpr = 1;

    this.x = 0;
    this.y = 0;
    this.tx = 0;
    this.ty = 0;
    this.scale = 1;

    this.alpha = 0;
    this.alphaTarget = 0;
    this.visible = false;
    this.space = 'screen';
    this.worldPos = null;
    this.projector = null;

    this.pulseEnergy = 0;
    this.attachFlash = 0;
    this.attached = null;
    this.anchors = new Map();
    this._history = [];

    this._flight = null;
    this._t = 0;
    this._demoToken = 0;
    this._demoRunning = null;

    this.patch = { radius: 210, rgb: [255, 238, 205], alpha: 0.11, yOff: 148 };
    this.tint = [255, 240, 208];
    this.backdrop = 0.3; // 亮场景里的暗晕强度（0 = 关）

    this.resize();
  }

  // ---------------------------------------------------------------- 基础
  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.dpr = dpr;
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  get position() {
    return [this.x, this.y];
  }

  setVisible(v) {
    this.visible = !!v;
    if (!v) this.ctx.clearRect(0, 0, this.w, this.h);
  }

  setProjector(fn) {
    this.projector = typeof fn === 'function' ? fn : null;
  }

  setTint(color) {
    this.tint = parseRGB(color);
  }

  setBackdrop(v) {
    this.backdrop = Math.max(0, Math.min(1, Number(v) || 0));
  }

  setAlpha(a, { instant = false } = {}) {
    this.alphaTarget = clamp01(a);
    if (instant) this.alpha = this.alphaTarget;
    if (this.alphaTarget > 0) this.visible = true;
  }

  /** 契约 §3：show({ pos: [x,y,z], space: 'screen'|'world' }) */
  show({ pos = null, space = 'screen', scale = 1, alpha = 1, instantAlpha = false } = {}) {
    if (pos) {
      if (space === 'world') {
        this.space = 'world';
        this.worldPos = pos.slice(0, 3);
        const p = this._project();
        if (p) {
          this.x = p[0];
          this.y = p[1];
        }
      } else {
        this.space = 'screen';
        this.worldPos = null;
        this.x = pos[0];
        this.y = pos[1];
      }
    }
    this.scale = scale;
    this.visible = true;
    this.alphaTarget = clamp01(alpha);
    if (instantAlpha) this.alpha = this.alphaTarget;
    this.tx = this.x;
    this.ty = this.y;
    return this;
  }

  hide({ instant = false } = {}) {
    this.alphaTarget = 0;
    if (instant) {
      this.alpha = 0;
      this.visible = false;
      this.ctx.clearRect(0, 0, this.w, this.h);
      this._needsClear = false;
    }
    return this;
  }

  /** 场景通过 orb:project 每帧回报屏幕坐标时用（不做插值，直接落位） */
  moveTo(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return this;
    this.x = x;
    this.y = y;
    if (this._flight) this._settleFlight();
    this.visible = true;
    if (this.alphaTarget <= 0) this.alphaTarget = 1;
    return this;
  }

  pulse(intensity = 1) {
    // 用户要求：光球不要"脉动/缩放"的强调动画（严肃主题）。保留 API 兼容旧调用，但不再改变视觉。
    return this;
  }

  setLightPatch(radius, color) {
    if (typeof radius === 'number' && radius > 0) this.patch.radius = radius;
    if (color) this.patch.rgb = parseRGB(color);
    return this;
  }

  registerAnchor(id, pos) {
    this.anchors.set(id, { id, pos: pos.slice(0, 2) });
    return this;
  }

  unregisterAnchor(id) {
    this.anchors.delete(id);
  }

  // ---------------------------------------------------------------- 飞行 / 吸附
  /**
   * 用户要求：飞行慢、ease-in-out、不要夸张弧线/回弹。
   * @param opts { duration, ease, arc } 实际时长 = duration × 1.7；arc 夹在 ±0.04 内（默认 0）
   */
  flyTo(target, { duration = 1600, ease = 'inOutCubic', arc = 0 } = {}) {
    let to = null;
    if (Array.isArray(target)) to = [target[0], target[1]];
    else if (target && target.anchorId && this.anchors.has(target.anchorId)) {
      to = this.anchors.get(target.anchorId).pos;
    } else if (target && Number.isFinite(target.x) && Number.isFinite(target.y)) {
      to = [target.x, target.y];
    }
    if (!to) {
      console.warn('[orb] flyTo: 无法解析目标', target);
      return Promise.resolve(false);
    }

    // 上一个飞行如果还在路上，直接落位并 resolve
    if (this._flight) {
      this._settleFlight();
    }

    const from = [this.x, this.y];
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const dist = Math.hypot(dx, dy) || 1;
    // 弧线只保留很轻的偏移（±0.04），默认直线 —— 去掉夸张强调
    const arcAmt = Math.max(-0.04, Math.min(0.04, Number(arc) || 0));
    const nx = -dy / dist;
    const ny = dx / dist;
    const control = [
      (from[0] + to[0]) / 2 + nx * dist * arcAmt,
      (from[1] + to[1]) / 2 + ny * dist * arcAmt,
    ];

    this.visible = true;
    if (this.alpha <= 0.01) this.alphaTarget = Math.max(this.alphaTarget, 1);
    this.tx = to[0];
    this.ty = to[1];
    // 用户要求飞行慢 1.5–2×：统一乘 1.7，场景给的 duration 也按比例放慢
    const dur = Math.max(1, Number(duration) || 1600) * 1.7;

    return new Promise((resolve) => {
      this._flight = {
        from,
        to,
        control,
        t: 0,
        duration: dur,
        ease: EASES[ease] || EASES.inOutCubic,
        resolve,
      };
    });
  }

  _settleFlight() {
    const f = this._flight;
    if (!f) return;
    this.x = f.to[0];
    this.y = f.to[1];
    this._flight = null;
    f.resolve(true);
  }

  attachTo(anchorId, { duration = 900 } = {}) {
    const a = this.anchors.get(anchorId);
    if (!a) {
      console.warn('[orb] attachTo: 没有注册锚点', anchorId);
      return Promise.resolve(false);
    }
    return this.flyTo(a.pos, { duration, ease: 'inOutCubic', arc: 0 }).then(() => {
      this.attached = anchorId;
      // 去弹跳：不做吸附闪光/回弹，只保留静态细环
      this.attachFlash = 0;
      return true;
    });
  }

  detach() {
    this.attached = null;
    return this;
  }

  // ---------------------------------------------------------------- 每帧
  update(dt) {
    this._t += dt;

    // world 空间：每帧用场景给的投影函数换算
    if (this.space === 'world' && this.projector) {
      const p = this._project();
      if (p) {
        this.x = p[0];
        this.y = p[1];
      }
    }

    // 飞行插值
    if (this._flight) {
      const f = this._flight;
      f.t += (dt * 1000) / f.duration;
      const k = clamp01(f.t);
      const e = f.ease(k);
      const inv = 1 - e;
      this.x = inv * inv * f.from[0] + 2 * inv * e * f.control[0] + e * e * f.to[0];
      this.y = inv * inv * f.from[1] + 2 * inv * e * f.control[1] + e * e * f.to[1];
      if (k >= 1) {
        this.x = f.to[0];
        this.y = f.to[1];
        this._flight = null;
        f.resolve(true);
      }
    } else if (this.attached && this.anchors.has(this.attached)) {
      // 吸附后跟随锚点（锚点可以被场景刷新）
      const a = this.anchors.get(this.attached);
      this.x += (a.pos[0] - this.x) * Math.min(1, dt * 12);
      this.y += (a.pos[1] - this.y) * Math.min(1, dt * 12);
    }

    // alpha 平滑：放慢淡入淡出（用户要求"淡出慢一点"）
    this.alpha += (this.alphaTarget - this.alpha) * (1 - Math.exp(-3.2 * dt));
    if (this.alphaTarget <= 0 && this.alpha < 0.012) {
      this.alpha = 0;
      this.visible = false;
    }
    if (this.alphaTarget > 0) this.visible = true;

    // 不再有脉冲/吸附闪光（pulse 为兼容 no-op）
    this.pulseEnergy = 0;

    // 拖尾轨迹
    if (this.visible && this.alpha > 0.02) {
      const last = this._history[this._history.length - 1];
      if (!last || Math.hypot(last.x - this.x, last.y - this.y) > 1.2) {
        this._history.push({ x: this.x, y: this.y });
        if (this._history.length > 16) this._history.shift();
      }
    }
  }

  _project() {
    if (!this.worldPos || !this.projector) return null;
    try {
      const p = this.projector(this.worldPos);
      if (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])) return p;
    } catch (e) {
      /* 场景的投影函数出错不能拖垮外壳 */
    }
    return null;
  }

  // ---------------------------------------------------------------- 渲染
  render() {
    const ctx = this.ctx;
    if (!this.visible || this.alpha < 0.012) {
      if (this._needsClear !== false) {
        ctx.clearRect(0, 0, this.w, this.h);
        this._needsClear = false;
      }
      return;
    }
    this._needsClear = true;
    ctx.clearRect(0, 0, this.w, this.h);

    const a = this.alpha;
    // 去掉脉冲强调：所有半径/透明度都不再随 pulse 变化
    const pulse = 0;
    const x = this.x;
    const y = this.y;
    const scale = this.scale;
    const [tr, tg, tb] = this.tint;

    ctx.save();

    // 0) 亮场景压暗垫底（source-over，先于所有加法层）
    if (this.backdrop > 0) {
      const sr = (168 + 56 * pulse) * scale;
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = a * this.backdrop;
      ctx.drawImage(this.shadow, x - sr, y - sr, sr * 2, sr * 2);
    }

    ctx.globalCompositeOperation = 'lighter';

    // 1) 地面亮斑（贴图 + 压扁）
    if (this.patch.alpha > 0) {
      const pr = this.patch.radius * scale * (1 + pulse * 0.12);
      const [pr_, pg_, pb_] = this.patch.rgb;
      const px = x;
      const py = y + this.patch.yOff * scale;
      ctx.save();
      ctx.translate(px, py);
      ctx.scale(1, 0.36);
      ctx.globalAlpha = this.patch.alpha * a * (0.85 + pulse * 0.25);
      ctx.drawImage(this._tinted(this.patchSprite, pr_, pg_, pb_), -pr, -pr, pr * 2, pr * 2);
      ctx.restore();
    }

    // 2) 拖尾（越旧越淡）
    for (let i = 0; i < this._history.length; i++) {
      const h = this._history[i];
      const k = (i + 1) / this._history.length; // 0 旧 → 1 新
      const rr = 26 * scale * (0.35 + 0.65 * k);
      ctx.globalAlpha = a * 0.055 * k * k;
      ctx.drawImage(this.halo, h.x - rr, h.y - rr, rr * 2, rr * 2);
    }

    // 3) 外层辉光
    const haloR = (112 + 52 * pulse) * scale;
    ctx.globalAlpha = a * (0.6 + 0.35 * pulse);
    ctx.drawImage(this._tinted(this.halo, tr, tg, tb), x - haloR, y - haloR, haloR * 2, haloR * 2);

    // 4) 核心
    const coreR = (11 + 3.4 * pulse) * scale;
    ctx.globalAlpha = Math.min(1, a * 1.05);
    ctx.drawImage(this.core, x - coreR * 3.2, y - coreR * 3.2, coreR * 6.4, coreR * 6.4);

    // 5) 吸附闪光环 + 吸附后常驻细环
    if (this.attachFlash > 0) {
      const p = this.attachFlash;
      const rr = (10 + 54 * p) * scale;
      ctx.globalAlpha = a * (1 - p) * 0.85;
      ctx.strokeStyle = 'rgba(255,250,238,1)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x, y, rr, 0, TAU);
      ctx.stroke();
    }
    if (this.attached) {
      ctx.globalAlpha = a * 0.38;
      ctx.strokeStyle = 'rgba(255,248,234,0.9)';
      ctx.lineWidth = 1;
      const rr = 20 * scale;
      ctx.beginPath();
      ctx.arc(x, y, rr, 0, TAU);
      ctx.stroke();
    }

    ctx.restore();
  }

  // 给预渲染贴图染色（缓存，避免每帧重画 tint 的贴图）
  _tinted(sprite, r, g, b) {
    if (r === 255 && g === 255 && b === 255) return sprite;
    const key = `${sprite.width}_${r}_${g}_${b}`;
    if (!this._tintCache) this._tintCache = new Map();
    if (this._tintCache.has(key)) return this._tintCache.get(key);
    const c = document.createElement('canvas');
    c.width = sprite.width;
    c.height = sprite.height;
    const g2 = c.getContext('2d');
    g2.drawImage(sprite, 0, 0);
    g2.globalCompositeOperation = 'multiply';
    g2.fillStyle = `rgb(${r},${g},${b})`;
    g2.fillRect(0, 0, c.width, c.height);
    // multiply 会把白色区域乘成目标色，但透明区也会被填 → 用 destination-in 保留 alpha
    g2.globalCompositeOperation = 'destination-in';
    g2.drawImage(sprite, 0, 0);
    this._tintCache.set(key, c);
    return c;
  }

  // ---------------------------------------------------------------- 自带 demo
  /** 沿路径飞行 + 两次吸附，不需要三幕配合。返回 Promise。 */
  async demo() {
    if (this._demoRunning) return this._demoRunning;
    const token = ++this._demoToken;
    const alive = () => token === this._demoToken;
    const w = this.w || window.innerWidth;
    const h = this.h || window.innerHeight;

    const run = (async () => {
      this.registerAnchor('demo-a', [w * 0.27, h * 0.45]);
      this.registerAnchor('demo-b', [w * 0.72, h * 0.52]);
      this.registerAnchor('demo-c', [w * 0.53, h * 0.3]);

      this.show({ pos: [w * 0.12, h * 0.66], instantAlpha: true });
      this.setAlpha(0);
      this.setAlpha(1);
      await sleep(420);
      if (!alive()) return;

      await this.flyTo([w * 0.4, h * 0.55], { duration: 1500, arc: 0 });
      if (!alive()) return;
      await sleep(180);

      await this.flyTo({ anchorId: 'demo-a' }, { duration: 1400, arc: 0 });
      if (!alive()) return;
      await this.attachTo('demo-a');
      if (!alive()) return;
      await sleep(850);

      this.detach();
      await this.flyTo({ anchorId: 'demo-b' }, { duration: 1700, arc: 0 });
      if (!alive()) return;
      await this.attachTo('demo-b');
      if (!alive()) return;
      await sleep(850);

      this.detach();
      await this.flyTo({ anchorId: 'demo-c' }, { duration: 1300, arc: 0 });
      if (!alive()) return;
      await sleep(320);
      if (!alive()) return;

      await this.flyTo([w * 0.5, h * 0.46], { duration: 800, ease: 'inOutSine', arc: 0 });
      if (!alive()) return;
      this.setAlpha(0);
      await sleep(500);
      this.setVisible(false);
    })();

    this._demoRunning = run;
    try {
      await run;
    } finally {
      if (this._demoRunning === run) this._demoRunning = null;
    }
  }

  stopDemo() {
    this._demoToken++;
    this._demoRunning = null;
    this._settleFlight();
    return this;
  }
}
