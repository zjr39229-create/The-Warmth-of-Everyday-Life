// 跨幕字幕核心（缝合契约 §2/§3/§4）—— 全片唯一的一份字幕发射器
//
// 归属：act1-actors（第一幕演出层）。第一幕与外壳（二/三幕）共用本文件。
//
// 【2026-11-12 用户美术指令后的形态】
//   · **没有任何描边 / 阴影 / 发光**（用户："不要描边，看不清再想办法，描边最掉价了"）
//   · 可读性靠**明度自适应**：宿主可注入 luma 采样器，字幕按背后画面局部亮度自动选深/浅色
//   · 撞人文字（hei）= **遮罩 + 正片叠底**：文字作为深色墨层压进画面（mix-blend-mode: multiply），
//     不是"白色图层浮在上面"；背景太暗时自动退成 alpha 浅色字（否则正片叠底会消失）
//   · 动效降速去游戏感：**没有缩放/回弹/旋转/漂移**，只做位移 + 透明度，ease-out，life 加长
//
// 数据：STYLES 是**纯数据**（字体/字号/曲线关键帧/时间轴），不含任何 DOM 操作
// 渲染：SubtitleLayer 逐帧驱动（transform / opacity / filter），不依赖 rAF，由宿主每帧调 update(dt)
// 依赖：零依赖（不 import three）。世界坐标投影可选 camera 或 project(x,y,z) 函数
//
// 用法（第一幕，ESM）：
//   import { SubtitleLayer, STYLES } from '../../../../shared/subtitle-core.js';
//   const subs = new SubtitleLayer({ zIndex: 3, camera: engine.camera });
//   subs.setLumaSampler((x, y) => 0..1);   // 可选：明度自适应 / 正片叠底回退
//   subs.emit({ text: '小心点', anchor: { x, y, z }, style: 'hei' });
//   subs.update(dt);
//
// 用法（外壳）：同一个文件、同一个类，但**不能用 multiply**（iframe 内容不参与 CSS 混合），
//   外壳只走 alpha + 由 payload 指定 tone；详见 shared/SHELL-PATCH.md。

export const CORE_VERSION = '1.1.0';

// ---------------------------------------------------------------------------
// 纯数据：两套风格
//   曲线 = [[t, value], ...]（t ∈ 0..1，平滑插值）
//   注意：scale 恒 1、rot 恒 0、drift 0 —— 用户要求"不要夸张强调弹跳和缩放"
// ---------------------------------------------------------------------------
export const STYLES = {
  hei: {
    id: 'hei',
    label: '第一幕·黑体（撞人文字）：遮罩 + 正片叠底，慢速上浮，无弹跳',
    render: 'multiply',                  // multiply = 文字作为墨层压进画面；背景太暗时自动退 alpha
    ink: 'rgb(24,26,30)',                // 正片叠底的墨色（固定深色）
    fallbackInkBelow: 0.34,              // 背景亮度低于此值 → 正片叠底会看不见，改走 alpha 浅色
    toneLight: 'rgba(250,250,252,0.93)', // alpha 模式（暗背景）
    toneDark: 'rgba(14,16,20,0.93)',     // alpha 模式（亮背景但需要反色时）
    fontFamily: '"Source Han Sans SC","Noto Sans SC","PingFang SC","Microsoft YaHei","SimHei",sans-serif',
    fontWeight: 900,
    size: 96,                            // px @ 720p 基准，运行时按 innerHeight/720 缩放
    letterSpacing: '-0.015em',
    life: 1.8,                           // 秒（原 1.05，按用户要求 ×1.7）
    scale: [[0, 1], [1, 1]],             // 不缩放
    rot: [[0, 0], [1, 0]],               // 不旋转
    drift: 0,                            // 不横向漂移
    rise: [[0, 0], [0.28, -16], [1, -64]],   // 纯上浮，慢
    opacity: [[0, 0], [0.28, 1], [0.70, 0.96], [1, 0]],
    blur: [[0, 0.6], [0.55, 0.3], [1, 2.6]], // 只有极淡的柔边，不是发光
    track: 0.12,                         // 前 12% 跟随世界锚点，之后锁屏
    stagger: 0,                          // 不做逐字弹出
    popChar: 0,
    charRise: 0,
    edgeAlpha: 0.55,
  },
  song: {
    id: 'song',
    label: '第二幕·宋体（对白）：慢、温和、纯透明度淡出，无描边无阴影',
    render: 'alpha',                     // 外壳/二幕：正常 alpha，颜色按背景明度自适应
    tone: 'auto',                        // auto = 用 luma 采样器选深/浅；宿主也可传 tone:'light'|'dark'
    toneLight: 'rgba(253,248,238,0.94)',
    toneDark: 'rgba(18,20,24,0.92)',
    fontFamily: '"Songti SC","STSong","SimSun","Noto Serif SC","Source Han Serif SC",serif',
    fontWeight: 600,
    size: 48,
    letterSpacing: '0.10em',
    life: 3.6,                           // 秒（原 2.4，×1.5）
    scale: [[0, 1], [1, 1]],
    rot: [[0, 0], [1, 0]],
    drift: 0,
    rise: [[0, 0], [0.30, -6], [1, -24]],
    opacity: [[0, 0], [0.22, 0.92], [0.72, 0.90], [1, 0]],
    blur: [[0, 3], [0.22, 0.3], [0.75, 1.0], [1, 4]],
    track: 0.25,
    stagger: 60,                         // 逐字只做透明度错开（无缩放/位移）
    popChar: 0,
    charRise: 0,
    edgeAlpha: 0.6,
  },
};

// ---------------------------------------------------------------------------
// 纯函数
// ---------------------------------------------------------------------------
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const clamp01 = (v) => clamp(v, 0, 1);

/** 关键帧数组 [[t, v], ...] 采样；ease=true 时用 smoothstep 段内插值 */
export function sampleKeys(keys, t, ease = true) {
  if (!keys || !keys.length) return 0;
  if (t <= keys[0][0]) return keys[0][1];
  const n = keys.length;
  if (t >= keys[n - 1][0]) return keys[n - 1][1];
  for (let i = 0; i < n - 1; i++) {
    const [t0, v0] = keys[i];
    const [t1, v1] = keys[i + 1];
    if (t >= t0 && t <= t1) {
      const u = (t - t0) / Math.max(1e-6, t1 - t0);
      return v0 + (v1 - v0) * (ease ? u * u * (3 - 2 * u) : u);
    }
  }
  return keys[n - 1][1];
}

/** 世界坐标 → CSS 像素（手写 mat4，不依赖 three） */
export function projectWorld(camera, x, y, z) {
  const W = (typeof window !== 'undefined' ? window.innerWidth : 1280);
  const H = (typeof window !== 'undefined' ? window.innerHeight : 720);
  if (!camera || !camera.matrixWorldInverse || !camera.projectionMatrix) {
    return { x: W * 0.5, y: H * 0.5, visible: false };
  }
  const e = camera.matrixWorldInverse.elements;
  const p = camera.projectionMatrix.elements;
  const cx = e[0] * x + e[4] * y + e[8] * z + e[12];
  const cy = e[1] * x + e[5] * y + e[9] * z + e[13];
  const cz = e[2] * x + e[6] * y + e[10] * z + e[14];
  const cw = e[3] * x + e[7] * y + e[11] * z + e[15];
  const px = p[0] * cx + p[4] * cy + p[8] * cz + p[12] * cw;
  const py = p[1] * cx + p[5] * cy + p[9] * cz + p[13] * cw;
  const pw = p[3] * cx + p[7] * cy + p[11] * cz + p[15] * cw;
  if (pw <= 1e-5) return { x: W * 0.5, y: H * 0.5, visible: false };
  const ndcX = px / pw, ndcY = py / pw;
  return { x: (ndcX * 0.5 + 0.5) * W, y: (-ndcY * 0.5 + 0.5) * H, visible: true };
}

const STYLE_ID = 'subtitle-core-style';
const CSS_TEXT = `
  .subtitle-core-root{
    overflow:hidden; pointer-events:none;
  }
  .subtitle-core-root .act-sub-line{
    position:absolute; left:0; top:0;
    transform-origin:50% 100%;
    white-space:nowrap; line-height:1.05;
    pointer-events:none; opacity:0;
    will-change:transform, opacity, filter;
    backface-visibility:hidden;
  }
  .subtitle-core-root .act-sub-ch{
    display:inline-block;
    will-change:opacity;
  }`;

// ---------------------------------------------------------------------------
// 渲染层
// ---------------------------------------------------------------------------
export class SubtitleLayer {
  /**
   * @param {object} opts
   *  host     容器元素（默认 document.body）。
   *  zIndex   容器层级（数字或 'auto'）。第一幕必须 3（低于手机 5）；外壳交给 #subtitle。
   *  camera   three 相机实例（可选，用于世界坐标锚点）
   *  project  (x,y,z)=>({x,y,visible}) 投影函数（可选，优先于 camera）
   *  luma     (x,y)=>(0..1) 背景明度采样器（可选；用于明度自适应与 multiply 回退）
   *  max      同屏最多几条（默认 3）
   *  rootId   容器 id（默认 'act-subs'）
   */
  constructor({ host = null, zIndex = 3, camera = null, project = null, luma = null, max = 3, rootId = 'act-subs' } = {}) {
    this.host = host || (typeof document !== 'undefined' ? document.body : null);
    this.camera = camera;
    this._projectFn = typeof project === 'function' ? project : null;
    this._lumaFn = typeof luma === 'function' ? luma : null;
    this.max = Math.max(1, max | 0);
    this.lines = [];
    this.enabled = true;
    this._viewScale = 1;
    this._seq = 0;

    this.root = document.createElement('div');
    this.root.id = rootId;
    this.root.className = 'subtitle-core-root';
    this.root.style.position = this.host === document.body ? 'fixed' : 'absolute';
    Object.assign(this.root.style, {
      left: '0', top: '0', width: '100%', height: '100%',
      overflow: 'hidden', pointerEvents: 'none',
      zIndex: String(zIndex),
      contain: 'layout style',
    });
    this.host.appendChild(this.root);
    this._injectStyle();
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this._onResize);
      this._onResize();
    }
  }

  /** 注入/更新背景明度采样器（宿主没有就退化成常量 0.5 → 只用默认色） */
  setLumaSampler(fn) {
    this._lumaFn = typeof fn === 'function' ? fn : null;
  }

  /** 宿主自己算投影时注入 */
  setProject(fn) {
    this._projectFn = typeof fn === 'function' ? fn : null;
  }

  _injectStyle() {
    if (typeof document === 'undefined') return;
    if (document.getElementById(STYLE_ID)) return;
    const st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = CSS_TEXT;
    document.head.appendChild(st);
  }

  _onResize = () => {
    this._viewScale = clamp((typeof window !== 'undefined' ? window.innerHeight : 720) / 720, 0.5, 2.2);
  };

  get count() {
    return this.lines.length;
  }

  /**
   * 发射一条字幕。
   * @param {object} o
   *  text / anchor / screen / style / life / delay / id / overrides
   *  tone     'auto'|'light'|'dark'：alpha 模式的字色（auto 用 luma 采样）
   */
  emit({ text, anchor = null, screen = null, style = 'hei', life = 0, delay = 0, id = null, tone = null, overrides = null } = {}) {
    if (!text || !this.enabled || typeof document === 'undefined') return null;
    if (style && style.id) style = style.id;
    const base = STYLES[style] || STYLES.hei;
    const profile = overrides ? { ...base, ...overrides } : base;
    if (id != null) this.remove(id);

    const el = document.createElement('div');
    el.className = `act-sub-line act-sub-${base.id}`;
    const fs = profile.size * this._viewScale;
    el.style.fontFamily = profile.fontFamily;
    el.style.fontWeight = String(profile.fontWeight);
    el.style.fontSize = `${fs.toFixed(1)}px`;
    el.style.letterSpacing = profile.letterSpacing;
    // 用户明确要求：不要描边、阴影、发光
    el.style.textShadow = 'none';
    el.style.webkitTextStroke = '0';
    el.style.textStroke = '0';

    const chars = [];
    for (const ch of Array.from(String(text))) {
      const span = document.createElement('span');
      span.className = 'act-sub-ch';
      span.textContent = ch === ' ' ? '\u00a0' : ch;
      el.appendChild(span);
      chars.push(span);
    }
    this.root.appendChild(el);

    // 量一次尺寸，之后所有运动都在屏幕像素里算（避免每帧 reflow）
    const rect = el.getBoundingClientRect();
    const rec = {
      id, el, chars, profile, styleId: base.id,
      life: life > 0 ? life : profile.life,
      age: -(delay || 0),
      anchor: screen ? null : anchor,
      screen: screen || null,
      frozen: null,
      w: rect.width || fs * Array.from(String(text)).length,
      h: rect.height || fs,
      render: profile.render === 'multiply' ? 'multiply' : 'alpha',
      tone: tone || profile.tone || 'auto',
      toneAt: -1e9,
      toneVal: 0.5,
      driftDir: 0,
    };
    this._applyTone(rec, true);
    this.lines.push(rec);
    while (this.lines.length > this.max) this._remove(this.lines[0]);
    return rec;
  }

  emitBurst({ anchor = null, screen = null, lines = [], style = 'hei', gap = 0.12, life = 0, tone = null } = {}) {
    const out = [];
    lines.forEach((ln, i) => {
      out.push(this.emit({
        text: typeof ln === 'string' ? ln : ln.text,
        anchor, screen,
        style: (typeof ln === 'object' && ln.style) || style,
        life: (typeof ln === 'object' && ln.life) || life,
        delay: (typeof ln === 'object' && ln.delay !== undefined) ? ln.delay : i * gap,
        id: (typeof ln === 'object' && ln.id !== undefined) ? ln.id : null,
        tone: (typeof ln === 'object' && ln.tone) || tone,
      }));
    });
    return out;
  }

  remove(id) {
    const i = this.lines.findIndex((L) => L.id === id);
    if (i >= 0) this._remove(this.lines[i]);
  }

  update(dt) {
    if (!this.lines.length) return;
    dt = Math.min(dt || 0, 0.1);
    const needsCam = this.lines.some((L) => L.anchor && L.anchor.z !== undefined && L.age >= 0);
    if (needsCam) this._syncCamera();

    for (let i = this.lines.length - 1; i >= 0; i--) {
      const L = this.lines[i];
      L.age += dt;
      if (L.age < 0) {
        L.el.style.visibility = 'hidden';
        continue;
      }
      L.el.style.visibility = '';
      if (L.age >= L.life) {
        this._remove(L);
        continue;
      }
      this._apply(L);
    }
  }

  _syncCamera() {
    const cam = this.camera;
    if (!cam || !cam.matrixWorld || !cam.projectionMatrix) return;
    try {
      cam.updateMatrixWorld(true);
      if (cam.matrixWorldInverse && cam.matrixWorldInverse.copy) {
        cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
      }
    } catch (e) { /* 只读相机不该炸 */ }
  }

  project(x, y, z) {
    if (this._projectFn) return this._projectFn(x, y, z);
    return projectWorld(this.camera, x, y, z);
  }

  _anchorScreen(L, t) {
    const profile = L.profile;
    const W = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const H = typeof window !== 'undefined' ? window.innerHeight : 720;
    if (L.screen) return { x: L.screen.x, y: L.screen.y };
    if (!L.anchor) return { x: W * 0.5, y: H * 0.58 };
    const a = L.anchor;
    if (a.z === undefined) return { x: a.x, y: a.y };
    const track = profile.track ?? 0.1;
    if (L.frozen && t > track) return L.frozen;
    const pos = this.project(a.x, a.y, a.z);
    if (t > track) L.frozen = pos;
    return pos;
  }

  /** 背景明度 → 字色/混合模式（明度自适应；multiply 在暗背景自动退 alpha） */
  _applyTone(L, force = false) {
    const p = L.profile;
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    if (!force && now - L.toneAt < 0.2) return;
    L.toneAt = now;

    let luma = 0.5;
    if (this._lumaFn) {
      const t = clamp01(L.age / L.life);
      const pos = this._anchorScreen(L, Math.max(0, t));
      try { luma = clamp01(this._lumaFn(pos.x, pos.y)); } catch (e) { luma = 0.5; }
    }
    L.toneVal = luma;

    let useLight;
    if (L.tone === 'light') useLight = true;
    else if (L.tone === 'dark') useLight = false;
    else useLight = luma < 0.5;

    if (L.render === 'multiply') {
      // 正片叠底：亮背景 → 深墨色压进画面；暗背景 → 换成 alpha 浅色（否则完全看不见）
      if (luma >= (p.fallbackInkBelow ?? 0.34)) {
        L.el.style.mixBlendMode = 'multiply';
        L.el.style.color = p.ink || 'rgb(24,26,30)';
        L.el.dataset.render = 'multiply';
        return;
      }
      L.el.style.mixBlendMode = 'normal';
      L.el.style.color = p.toneLight;
      L.el.dataset.render = 'alpha-light';
      return;
    }
    L.el.style.mixBlendMode = 'normal';
    L.el.style.color = useLight ? p.toneLight : p.toneDark;
    L.el.dataset.render = useLight ? 'alpha-light' : 'alpha-dark';
  }

  _apply(L) {
    const p = L.profile;
    const t = clamp01(L.age / L.life);
    const sc = sampleKeys(p.scale, t, true);
    const op = sampleKeys(p.opacity, t, true);
    const bl = sampleKeys(p.blur, t, true);
    const rot = sampleKeys(p.rot, t, true);
    const rise = sampleKeys(p.rise, t, true) * this._viewScale;
    const pos = this._anchorScreen(L, t);
    const W = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const H = typeof window !== 'undefined' ? window.innerHeight : 720;

    let alpha = op;
    let x = pos.x + (p.drift || 0) * this._viewScale * t;
    let y = pos.y;
    if (x < -L.w * 0.5 || x > W + L.w * 0.5 || y < -L.h || y > H + L.h) {
      x = clamp(x, W * 0.10, W * 0.90);
      y = clamp(y, H * 0.12, H * 0.92);
      alpha *= p.edgeAlpha ?? 0.6;
    }

    const tx = x - L.w * 0.5;
    const ty = y - L.h - 8 * this._viewScale + rise;
    // 用户要求：不缩放、不旋转，只有位移 + 透明度
    let tf = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0)`;
    if (Math.abs(sc - 1) > 1e-4) tf += ` scale(${sc.toFixed(3)})`;
    if (Math.abs(rot) > 1e-4) tf += ` rotate(${rot.toFixed(2)}deg)`;
    L.el.style.transform = tf;
    L.el.style.opacity = alpha.toFixed(3);
    L.el.style.filter = bl > 0.05 ? `blur(${bl.toFixed(2)}px)` : 'none';

    this._applyTone(L);

    // 逐字：只做透明度错开，不做弹出/缩放
    const stagger = (p.stagger || 0) / 1000;
    const cd = 0.08;
    const n = L.chars.length;
    for (let i = 0; i < n; i++) {
      const c = L.chars[i];
      const ct = stagger > 0 ? clamp01((L.age - i * stagger) / cd) : 1;
      c.style.opacity = ct.toFixed(3);
      if ((p.popChar || 0) !== 0 || (p.charRise || 0) !== 0) {
        c.style.transform =
          `translateY(${((1 - ct) * (p.charRise || 0) * this._viewScale).toFixed(1)}px) ` +
          `scale(${(1 + (1 - ct) * (p.popChar || 0)).toFixed(3)})`;
      } else {
        c.style.transform = '';
      }
    }
  }

  _remove(L) {
    const i = this.lines.indexOf(L);
    if (i >= 0) this.lines.splice(i, 1);
    if (L.el && L.el.parentNode) L.el.parentNode.removeChild(L.el);
  }

  setVisible(v) {
    this.enabled = !!v;
    this.root.style.display = this.enabled ? '' : 'none';
    if (!this.enabled) this.clear();
  }

  setEnabled(v) { this.setVisible(v); }

  clear() {
    for (const L of this.lines.slice()) this._remove(L);
    this.lines.length = 0;
  }

  getStats() {
    return this.lines.map((L) => ({
      text: L.chars.map((c) => c.textContent).join(''),
      style: L.styleId,
      age: +L.age.toFixed(2),
      life: L.life,
      z: this.root.style.zIndex,
      render: L.render,
      blend: L.el.style.mixBlendMode,
      color: L.el.style.color,
      luma: +L.toneVal.toFixed(2),
    }));
  }

  dispose() {
    if (typeof window !== 'undefined') window.removeEventListener('resize', this._onResize);
    this.clear();
    if (this.root.parentNode) this.root.parentNode.removeChild(this.root);
  }
}

if (typeof globalThis !== 'undefined') {
  globalThis.SubtitleCore = { CORE_VERSION, STYLES, SubtitleLayer, projectWorld, sampleKeys, clamp, clamp01 };
}
