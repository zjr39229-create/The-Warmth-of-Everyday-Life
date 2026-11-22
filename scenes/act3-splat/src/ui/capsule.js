// 回复胶囊（**最终确认版语义**）：手机**正下方**的一条可输入透明毛玻璃胶囊。
//
// 语义（用户逐条确认过，不要再"自由发挥"）：
//   · 手机**屏内**是原版 QQ UI：普通输入行 + 蓝色发送键，**不做**展开/收起/逐字占位；
//   · 玩家该打字时，手机微微上台（main.js 的 KB_MOTION），同时**手机正下方**浮入这条胶囊：
//       - 宽度从短胶囊 → 展开成完整输入框（0.5 × 视口宽）；
//       - 展开后**水平居中**；纵向 = "手机下边缘与窗口下边缘的中点"；
//       - 世界锚定：纵向每帧由**手机机身的投影下边缘**算出（随相机/持机呼吸一起走），不写死 px；
//       - **没有箭头、没有引线、没有提示文案** —— 它就是一个输入框：光标 + 你打的字；
//   · 回车后：胶囊从长变短 + 下沉淡出，手机降回标准位置；之后看回复、点击、手机按原流程下降。
//
// 位置公式（每帧，CSS px；没有一处写死的屏幕坐标）：
//     fullW = 0.5 × 视口宽
//     w(p)  = fullW × (widthFrom + (1 − widthFrom) × p)     // p: 0 短 → 1 满宽
//     cx    = W / 2                                          // 水平居中
//     cy    = (phoneBottom + H) / 2 + sinkPx × out           // 手机下边缘 ↔ 窗口下边缘 的中点
//   phoneBottom = 机身 bbox 八角投影后的最大 y（phone3d.bodyBottomPx()）。
//   因为来自投影，相机推拉/手持微晃时它自己跟着手机走（跟随误差见验收探针）。
//
// 时间曲线：复用 `UI_ANIM`（260ms / cubic-bezier(.22,.61,.36,1) = CSS 变量 --kb-ease），
// 与屏内键盘弹起、手机上浮**同一条**。进度由 **state.t 求值**（不是 wall clock），
// 所以 `advanceTo(t)` 能精确复现 0/60/120/180/260ms 任意中途帧（静帧就是这么来的）。
import { UI_ANIM } from '../gfx/screen.js';
import { cssBezierEase, clamp01 } from '../core/tween.js';

/** 胶囊的静态参数（全部是"相对视口"的比例，不是写死的屏幕坐标） */
export const CAPSULE = {
  wFrac: 0.50,        // 展开后占**视口宽**的一半
  widthFrom: 0.26,    // 出现起点 = 满宽的 26%：先一条短胶囊，再长开
  hFactor: 0.045,     // 高 = 视口宽 × 0.045（1280 → 58px）
  hMin: 44, hMax: 76,
  sink: 26,           // 收起时下沉的距离（CSS px 基准，按视口高度等比）
};

const EASE = cssBezierEase(UI_ANIM.ease);

export class ReplyCapsule {
  /**
   * @param {{el:HTMLElement, onTap?:()=>void}} opts
   */
  constructor({ el, onTap = null } = {}) {
    this.el = el;
    this.onTap = onTap;
    this.textEl = el.querySelector('.cap-text');
    this.caretEl = el.querySelector('.cap-caret');
    this.text = '';
    // 动画 = 一条**时间轴分段表**（每次 show/hide 追加一段），p / out 都由 _stateAt(t) 求值。
    // 不用"dir + 是否完成"的状态机：那样到位即锁死，advanceTo() 往回快进读 60/120ms 中途帧会全读成 1。
    this.segs = [];          // [{ t0, dur, from, to }]
    this.p = 0;              // 宽度进度 0..1
    this.out = 0;            // 下沉进度 0..1（只有收起段 >0）
    this.want = 'off';       // 意图 on | off（显隐看它，不看 p —— p=0 的第一帧也要能点）
    this.visible = false;
    this.geom = null;        // 验收探针读
    this.anim = { animMs: UI_ANIM.animMs, ease: UI_ANIM.ease, widthFrom: CAPSULE.widthFrom, wFrac: CAPSULE.wFrac };
    this._lastDraw = { w: -1, h: -1, x: -1, y: -1, op: -1 };
    if (onTap) {
      // pointerdown 而不是 click：保住 <input> 的焦点流转（交给 onTap 显式 focus 真实 input）
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.onTap();
      });
    }
  }

  /** 已输入文字（与真实 <input id="reply"> 同步；由 main.js 每帧喂进来） */
  setText(v) {
    const s = String(v == null ? '' : v);
    if (s === this.text) return;
    this.text = s;
    if (this.textEl) this.textEl.textContent = s;
    this.el.classList.toggle('has-text', s.length > 0);
  }

  /** 出现：与屏内键盘弹起 / 手机上浮同一时刻（t = state.t） */
  show(t) {
    const { p } = this._stateAt(t);
    if (p >= 0.999 && this.want === 'on') return;
    this.want = 'on';
    this._push(t, p, 1);
    this.el.classList.add('on', 'hit');
    this.el.setAttribute('aria-hidden', 'false');
  }

  /** 回车发送：从长变短 + 下沉淡出（同一支时长/曲线） */
  hide(t) {
    const { p } = this._stateAt(t);
    if (p <= 0.001 && this.want !== 'on') return;
    this.want = 'off';
    this._push(t, p, 0);
    this.el.classList.remove('hit');   // 一按回车就不可点（正在消失的东西不该吃点击）
    this.el.setAttribute('aria-hidden', 'true');
  }

  reset() {
    this.segs.length = 0;
    this.want = 'off';
    this.p = 0;
    this.out = 0;
    this.visible = false;
    this.el.classList.remove('on', 'hit');
    this.el.style.opacity = '0';
    this.el.setAttribute('aria-hidden', 'true');
  }

  _push(t0, from, to) {
    this.segs.push({ t0, dur: Math.max(1, UI_ANIM.animMs) / 1000, from, to });
    if (this.segs.length > 8) this.segs.splice(0, this.segs.length - 8);
  }

  /**
   * 进度 = state.t 的**纯函数**：按时间轴分段表求值（往回 seek 也拿得到当时的中间值）。
   * @returns {{p:number,out:number}}
   */
  _stateAt(t) {
    if (!this.segs.length) return { p: 0, out: 0 };
    let p = this.segs[0].from;
    let out = 0;
    for (const s of this.segs) {
      if (t < s.t0) break;
      const isOut = s.to < s.from;
      if (t >= s.t0 + s.dur) {
        p = s.to;
        out = isOut ? 1 : 0;
        continue;
      }
      const e = EASE(clamp01((t - s.t0) / s.dur));
      return { p: s.from + (s.to - s.from) * e, out: isOut ? e : 0 };
    }
    return { p, out };
  }

  /** 当前阶段（只读，探针/报告用）：in | out | on | off */
  get phase() {
    if (!this.segs.length) return 'off';
    if (this.p <= 0.001) return 'off';
    if (this.p >= 0.999) return 'on';
    return this.want === 'off' ? 'out' : 'in';
  }

  /** 展开后的满宽（CSS px）= 0.5 × 视口宽 */
  static fullWidth(W) { return W * CAPSULE.wFrac; }
  /** 胶囊高（CSS px） */
  static height(W) {
    return Math.round(Math.max(CAPSULE.hMin, Math.min(CAPSULE.hMax, W * CAPSULE.hFactor)));
  }

  /**
   * 每帧：推进进度 → 按投影算位置 → 落 DOM。
   * @param {number} t 主循环时间（秒）
   * @param {{W:number,H:number,phoneBottom:number}} geo 视口尺寸 + 机身投影下边缘（CSS px）
   */
  update(t, geo) {
    const st = this._stateAt(t);
    this.p = st.p;
    this.out = st.out;
    if (this.p <= 0.001 && this.want !== 'on') {
      this.visible = false;
      this.el.classList.remove('on', 'hit');
      return;
    }
    if (this.want === 'on' && !this.el.classList.contains('on')) this.el.classList.add('on');
    if (!geo || geo.W < 4 || geo.H < 4) return;
    this._place(geo);
    this.visible = true;
  }

  /** 视口 + 手机下边缘 → 胶囊矩形（水平居中 / 纵向中点 / 收起时下沉） */
  _place(geo) {
    const W = geo.W, H = geo.H;
    const phoneBottom = Number.isFinite(geo.phoneBottom) ? geo.phoneBottom : H * 0.72;
    const fullW = ReplyCapsule.fullWidth(W);
    const w = fullW * (CAPSULE.widthFrom + (1 - CAPSULE.widthFrom) * this.p);
    const h = ReplyCapsule.height(W);
    const cx = W / 2;                                       // ① 水平居中
    const mid = (phoneBottom + H) / 2;                      // ② 手机下边缘 ↔ 窗口下边缘 的中点
    const cy = mid + this.out * this._sinkPx(H);            // ③ 收起时下沉
    this.geom = { W, H, phoneBottom, cx, cy, w, h, fullW, mid, p: this.p, out: this.out };
    const d = this._lastDraw;
    if (Math.abs(w - d.w) > 0.05) { d.w = w; this.el.style.width = w.toFixed(2) + 'px'; }
    if (Math.abs(h - d.h) > 0.05) { d.h = h; this.el.style.height = h.toFixed(2) + 'px'; }
    if (Math.abs(cx - d.x) > 0.05 || Math.abs(cy - d.y) > 0.05) {
      d.x = cx; d.y = cy;
      // 不写 rotate：它要"水平居中"（手机会自转，胶囊不会）
      this.el.style.transform = `translate3d(${cx.toFixed(2)}px,${cy.toFixed(2)}px,0) translate(-50%,-50%)`;
    }
    const op = clamp01(this.p);
    if (Math.abs(op - d.op) > 0.004) { d.op = op; this.el.style.opacity = op.toFixed(3); }
  }

  _sinkPx(H) { return CAPSULE.sink * Math.max(0.7, Math.min(1.6, H / 720)); }

  /** 验收探针：矩形 / 宽度 / 中心 / 距手机下边缘 / 与公式的残差 */
  probe() {
    const r = this.el.getBoundingClientRect();
    const g = this.geom;
    const rect = {
      x: +r.x.toFixed(2), y: +r.y.toFixed(2), w: +r.width.toFixed(2), h: +r.height.toFixed(2),
      cx: +(r.x + r.width / 2).toFixed(2), cy: +(r.y + r.height / 2).toFixed(2),
      right: +(r.x + r.width).toFixed(2), bottom: +(r.y + r.height).toFixed(2),
    };
    const base = {
      on: this.el.classList.contains('on'), p: +this.p.toFixed(4), out: +this.out.toFixed(4),
      phase: this.phase, text: this.text, rect, visible: this.visible,
      animMs: UI_ANIM.animMs, ease: UI_ANIM.ease,
    };
    if (!g) return base;
    const targetCy = (g.phoneBottom + g.H) / 2;
    return {
      ...base,
      W: +g.W.toFixed(2), H: +g.H.toFixed(2),
      fullW: +g.fullW.toFixed(2), fullWOverViewport: +(g.fullW / g.W).toFixed(4),
      w: +g.w.toFixed(2), wOverFullW: +(g.w / g.fullW).toFixed(4),
      phoneBottom: +g.phoneBottom.toFixed(2),
      gapToPhone: +(g.cy - g.phoneBottom).toFixed(2),   // 胶囊中心离手机下边缘多远
      gapToBottom: +(g.H - g.cy).toFixed(2),            // 胶囊中心离窗口下边缘多远
      targetCy: +targetCy.toFixed(2),
      followErrPx: +(rect.cy - (targetCy + g.out * this._sinkPx(g.H))).toFixed(3), // 与公式残差
      centerOffsetPx: +(rect.cx - g.W / 2).toFixed(2),  // 水平居中误差
    };
  }
}

export default ReplyCapsule;
