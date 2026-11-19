// 屏幕内 1px 鼠标圆环（规格 A2；层序 #act1-ring z=7，介于 .screen-overlay(6) 与 .so-glass(8) 之间）
//
// 归属：act1。外层已有全片唯一圆环（shell/cursor.js，未锁跟随、锁时钉中心），
// 所以这里只在"玩手机（handheld）"时画**屏幕内环**，并通过 postMessage 让外壳隐藏全局环：
//   { v:1, type:'cursor', payload:{ visible:false } }  → 隐藏外壳环（由 control 发）
//   { v:1, type:'cursor', payload:{ visible:true  } }  → 恢复外壳环
// 独立运行（file:// 双击，没有外壳）时，这里自己画全局环兜底。
//
// 规格（与 shell/index.html #cursor 完全一致，切进/切出手机不能"换一个光标"）：
//   22×22px、border:1px solid rgba(255,255,255,.92)、border-radius:50%、pointer-events:none。
//
// 2026-11-17 精修：坐标 clamp 进屏幕矩形（越界不再画到手机外面）、只在数值变化时写 style
// （静止时零 DOM 写入）、元素引用缓存、无每帧分配。
const RING_CSS = `
#act1-ring{position:fixed;left:0;top:0;width:0;height:0;z-index:7;pointer-events:none;will-change:transform;display:none}
#act1-ring i{position:absolute;left:0;top:0;width:22px;height:22px;margin:-11px 0 0 -11px;display:block;
  border-radius:50%;border:1px solid rgba(255,255,255,.92);
  filter:drop-shadow(0 0 1px rgba(0,0,0,.55))}
#act1-ring.on{display:block}
#act1-edge-hint{position:fixed;left:0;top:0;height:1px;z-index:7;pointer-events:none;
  background:linear-gradient(90deg,rgba(255,255,255,0),rgba(255,255,255,.55),rgba(255,255,255,0));
  opacity:0;transition:opacity .12s linear}
`;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class ScreenCursor {
  constructor() {
    if (!document.getElementById('act1-ring')) {
      const st = document.createElement('style');
      st.id = 'act1-ring-style';
      st.textContent = RING_CSS;
      document.head.appendChild(st);
      this.el = document.createElement('div');
      this.el.id = 'act1-ring';
      this.el.innerHTML = '<i></i>';
      document.body.appendChild(this.el);
    } else {
      this.el = document.getElementById('act1-ring');
    }
    this._ring = this.el.firstElementChild || null;
    if (!document.getElementById('act1-edge-hint')) {
      this.hintEl = document.createElement('div');
      this.hintEl.id = 'act1-edge-hint';
      document.body.appendChild(this.hintEl);
    } else {
      this.hintEl = document.getElementById('act1-edge-hint');
    }
    this.visible = false;
    this.x = 0;
    this.y = 0;
    this._dirty = true;
    // 上次写入值（只在变化时碰 style，静止镜头下零写入）
    this._lastOn = null;
    this._lastTx = '';
    this._lastOp = '';
    this._lastScale = '';
    this._lastHint = '';
  }

  /** mode: 'hidden' | 'screen' | 'global'；cursor = CSS px；alpha = 0..1 连续透明度 */
  update(mode, cursor, embedded = false, alpha = 1, hint = 0, rect = null) {
    // 上沿提示线：跟随手机屏幕矩形上沿（"再推就要抬头了"）
    if (this.hintEl) {
      const hv = rect && hint > 0.01 ? Math.min(0.8, hint * 0.65) : 0;
      const hintCss = rect
        ? `left:${rect.x.toFixed(1)}px;top:${rect.y.toFixed(1)}px;width:${rect.w.toFixed(1)}px;opacity:${hv.toFixed(3)}`
        : `opacity:0`;
      if (hintCss !== this._lastHint) {
        this._lastHint = hintCss;
        this.hintEl.style.left = rect ? rect.x.toFixed(1) + 'px' : '0';
        this.hintEl.style.top = rect ? rect.y.toFixed(1) + 'px' : '0';
        this.hintEl.style.width = rect ? rect.w.toFixed(1) + 'px' : '0';
        this.hintEl.style.opacity = String(hv);
      }
    }

    const show = mode !== 'hidden' && alpha > 0.02;
    // 嵌入外壳时：screen 模式画自己的环（外壳环已被隐藏）；global 模式交给外壳环，自己不画
    const draw = show && (mode === 'screen' || !embedded);
    if (this._lastOn !== draw) {
      this._lastOn = draw;
      this.el.classList.toggle('on', draw);
      this.visible = draw;
    }
    if (!draw) return;

    const opCss = String(Math.min(1, Math.max(0, alpha)));
    if (opCss !== this._lastOp) { this._lastOp = opCss; this.el.style.opacity = opCss; }
    // 半径也随 alpha 轻微收敛（0.96~1），避免出现/消失太生硬
    const s = 0.96 + 0.04 * Math.min(1, Math.max(0, alpha));
    const scCss = s.toFixed(3);
    if (scCss !== this._lastScale && this._ring) {
      this._lastScale = scCss;
      this._ring.style.transform = `scale(${scCss})`;
    }
    if (cursor && Number.isFinite(cursor.x) && Number.isFinite(cursor.y)) {
      let cx = cursor.x;
      let cy = cursor.y;
      // clamp 进屏幕矩形（屏幕外不再画环：环是"在屏幕内"的光标，不是全局光标）
      if (rect && rect.w > 2 && rect.h > 2) {
        cx = clamp(cx, rect.x, rect.x + rect.w);
        cy = clamp(cy, rect.y, rect.y + rect.h);
      }
      const tx = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0)`;
      if (tx !== this._lastTx) {
        this._lastTx = tx;
        this.el.style.transform = tx;
        this.x = cx;
        this.y = cy;
      }
    }
  }

  /** App.dispose 用：移除环/提示线（共享 <style> 保留，重建实例会复用） */
  dispose() {
    try { if (this.el && this.el.parentNode) this.el.parentNode.removeChild(this.el); } catch (e) { /* 忽略 */ }
    try { if (this.hintEl && this.hintEl.parentNode) this.hintEl.parentNode.removeChild(this.hintEl); } catch (e) { /* 忽略 */ }
    this.el = null;
    this._ring = null;
    this.hintEl = null;
    this.visible = false;
    return this;
  }
}
