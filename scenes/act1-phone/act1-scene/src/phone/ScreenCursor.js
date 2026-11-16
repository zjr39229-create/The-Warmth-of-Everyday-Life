// 屏幕内鼠标圆环（规格 A2：1px 白色圆环，clamp 在手机屏幕矩形内）
//
// 归属：act1-phone。外层已有全片唯一圆环（shell/cursor.js，未锁跟随、锁时钉中心），
// 所以这里只在"玩手机（handheld）"时画**屏幕内环**，并通过 postMessage 让外壳隐藏全局环：
//   { v:1, type:'cursor', payload:{ visible:false } }  → 隐藏外壳环
//   { v:1, type:'cursor', payload:{ visible:true  } }  → 恢复外壳环
// 独立运行（file:// 双击，没有外壳）时，这里自己画全局环兜底。
//
// 层序：圆环挂在 body 上、z-index 7（#phone 5 < .screen-overlay 6 < 圆环 7 < 外壳环 50）。
// 规格允许"屏幕之上、玻璃反光之上"，这样最简单也最清晰。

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
  }

  /** mode: 'hidden' | 'screen' | 'global'；cursor = CSS px；alpha = 0..1 连续透明度 */
  update(mode, cursor, embedded, alpha = 1, hint = 0, rect = null) {
    // 上沿提示线：跟随手机屏幕矩形上沿（"再推就要抬头了"）
    if (this.hintEl && rect && hint > 0.01) {
      this.hintEl.style.left = rect.x + 'px';
      this.hintEl.style.top = rect.y + 'px';
      this.hintEl.style.width = rect.w + 'px';
      this.hintEl.style.opacity = String(Math.min(0.8, hint * 0.65));
    } else if (this.hintEl) {
      this.hintEl.style.opacity = '0';
    }
    const show = mode !== 'hidden' && alpha > 0.02;
    // 嵌入外壳时：screen 模式画自己的环（外壳环已被隐藏）；global 模式交给外壳环，自己不画
    const draw = show && (mode === 'screen' || !embedded);
    this.el.classList.toggle('on', draw);
    if (!draw) return;
    this.el.style.opacity = String(Math.min(1, Math.max(0, alpha)));
    // 半径也随 alpha 轻微收敛（0.96~1），避免出现/消失太生硬
    const s = 0.96 + 0.04 * Math.min(1, Math.max(0, alpha));
    this.el.firstChild && (this.el.firstChild.style.transform = `scale(${s.toFixed(3)})`);
    if (cursor && Number.isFinite(cursor.x) && Number.isFinite(cursor.y)) {
      this.x = cursor.x;
      this.y = cursor.y;
      this.el.style.transform = `translate3d(${this.x.toFixed(1)}px, ${this.y.toFixed(1)}px, 0)`;
    }
  }
}
