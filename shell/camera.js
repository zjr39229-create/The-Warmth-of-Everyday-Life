// shell/camera.js —— 第二幕相机页的取景框 / 快门 / 过渡 UI（外壳层 DOM）
//
// 分工（见 act2-visual 的 CAMERA_TRANSITION.md）：
//   · 场景：真实的两次渲染（手机位相机 phoneRT + 主相机 DOF/bloom），手机屏幕里就是取景结果；
//   · 外壳：取景框/网格/快门按钮/宋体提示/白场转场/第三幕预载（脚本本文件只管 UI 与事件）。
//
// 事件（act2 iframe contentWindow，外壳同源直听，见 interact.js）：
//   act2-camera-enter { screenRect:{x,y,w,h}, aspect }
//   act2-shot         { t, frozen:true, photo?: {dataURL|url,mime,width,height,ts} }
//   act2-whiteout     {}
//   act2-camera-exit  { next:'act3', cut:'hard' }
// 外壳→场景：
//   act2-shutter 事件（快门按钮点击时 dispatch 到 contentWindow）
//
// 坐标：screenRect 为 CSS px、原点左上，与 anchors() 同一坐标系。取景框精确对齐、不外扩；
// 框外再画 1px 白色 hairline（+暗投影保证亮场景可见），内部三等分网格。

export class CameraUI {
  constructor({ root, onShutter = null, log = () => {} } = {}) {
    this.root = root;
    this.onShutter = onShutter;
    this.log = log;
    this.visible = false;
    this.rect = null;
    this.aspect = null;
    this.shot = false;
    this._built = false;
    this._els = {};
  }

  _build() {
    if (this._built || !this.root) return;
    this._built = true;
    const root = this.root;
    root.innerHTML = '';
    const el = (cls, tag = 'div') => {
      const node = document.createElement(tag);
      node.className = cls;
      root.appendChild(node);
      return node;
    };
    this._els.hairline = el('cam-hairline');
    this._els.corners = ['tl', 'tr', 'bl', 'br'].map((k) => el(`cam-corner ${k}`));
    this._els.grid = el('cam-grid');
    this._els.hint = el('cam-hint');
    this._els.shutter = el('cam-shutter', 'button');
    this._els.shutter.setAttribute('aria-label', '快门');
    this._els.shutter.innerHTML = '<span></span>';
    this._els.flash = el('cam-flash');
    this._els.shutter.addEventListener('click', () => {
      if (this.shot) return;
      this.log('[camera] UI 快门点击');
      if (this.onShutter) this.onShutter();
    });
  }

  /** @param {{screenRect:{x,y,w,h}, aspect?:number, cornerRadius?:number, hint?:string}} detail */
  show(detail = {}, { reset = true } = {}) {
    if (!this.root) return;
    this._build();
    const r = detail.screenRect;
    if (!r || !(r.w > 0) || !(r.h > 0)) {
      this.log('[camera] enter 没有有效 screenRect，跳过取景框');
      return;
    }
    this.rect = { x: r.x, y: r.y, w: r.w, h: r.h };
    this.aspect = detail.aspect || r.w / r.h;
    this.visible = true;
    if (reset) this.shot = false;
    this.root.classList.add('on');

    const { hairline, corners, grid, shutter, hint, flash } = this._els;
    Object.assign(hairline.style, {
      left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px`,
      borderRadius: `${detail.cornerRadius || 0}px`,
    });
    const arms = 26;
    const pos = [
      ['tl', r.x, r.y, 1, 1],
      ['tr', r.x + r.w - arms, r.y, -1, 1],
      ['bl', r.x, r.y + r.h - arms, 1, -1],
      ['br', r.x + r.w - arms, r.y + r.h - arms, -1, -1],
    ];
    for (const c of corners) {
      const p = pos.find((q) => c.classList.contains(q[0]));
      Object.assign(c.style, { left: `${p[1]}px`, top: `${p[2]}px`, width: `${arms}px`, height: `${arms}px` });
    }
    // 三等分网格
    grid.innerHTML = '';
    for (let i = 1; i <= 2; i++) {
      const v = document.createElement('i');
      v.className = 'v';
      v.style.left = `${r.x + (r.w * i) / 3}px`;
      v.style.top = `${r.y}px`;
      v.style.height = `${r.h}px`;
      grid.appendChild(v);
      const h = document.createElement('i');
      h.className = 'h';
      h.style.top = `${r.y + (r.h * i) / 3}px`;
      h.style.left = `${r.x}px`;
      h.style.width = `${r.w}px`;
      grid.appendChild(h);
    }
    // 快门：放在屏幕右侧外一点（不挡取景），按视口夹住
    const sw = 48;
    const sx = Math.min(window.innerWidth - sw - 18, Math.max(18, r.x + r.w + 26));
    const sy = Math.min(window.innerHeight - sw - 18, Math.max(18, r.y + r.h * 0.5 - sw / 2));
    Object.assign(shutter.style, { left: `${sx}px`, top: `${sy}px`, width: `${sw}px`, height: `${sw}px` });
    hint.style.left = `${r.x}px`;
    hint.style.top = `${Math.max(8, r.y - 34)}px`;
    if (reset) {
      hint.textContent = detail.hint || '取 景 　·　 点 击 快 门';
      flash.classList.remove('on');
      this.log(`[camera] 取景框 ${Math.round(r.w)}×${Math.round(r.h)} @(${Math.round(r.x)},${Math.round(r.y)}) aspect=${this.aspect.toFixed(2)}${detail.cornerRadius ? ` r=${detail.cornerRadius}` : ''}`);
    }
  }

  /** 手机有 ±3px 呼吸：按最新 screenRect 重新对齐（不重置 shot 状态） */
  updateRect(detail = {}) {
    if (!this.visible) return;
    this.show(detail, { reset: false });
  }

  /** 场景已按快门：闪一下、收起快门、保留取景框 */
  onShot(detail = {}) {
    if (!this.visible) return;
    this.shot = true;
    if (this._els.flash) {
      this._els.flash.classList.add('on');
      setTimeout(() => this._els.flash && this._els.flash.classList.remove('on'), 140);
    }
    if (this._els.shutter) this._els.shutter.classList.add('shot');
    if (this._els.hint) this._els.hint.textContent = '快 门 　·　 处 理 中';
    this.log(`[camera] shot UI 冻结${detail.frozen === false ? '（场景未冻结）' : ''}`);
  }

  whiteout() {
    if (this._els.hint) this._els.hint.textContent = '转 场 中';
    if (this._els.shutter) this._els.shutter.classList.add('shot');
  }

  hide() {
    this.visible = false;
    this.shot = false;
    if (this.root) this.root.classList.remove('on');
    if (this._els.flash) this._els.flash.classList.remove('on');
    this.log('[camera] UI 收起');
  }

  state() {
    return { visible: this.visible, rect: this.rect, aspect: this.aspect, shot: this.shot };
  }
}
