// 手机屏幕 DOM 单应贴合：把手机本地屏幕矩形的四角投影到屏幕像素，
// 解 3×3 单应 → CSS matrix3d（第一幕 ScreenOverlay 的数学，重写一份）。
// 屏幕内容永远是 DOM（清晰可读），手机本体是点云。
export const solveHomography = (w, h, dst) => {
  const src = [[0, 0], [w, 0], [w, h], [0, h]];
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i];
    const [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const n = 8;
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
    }
    if (Math.abs(A[piv][col]) < 1e-12) return null;
    if (piv !== col) { [A[piv], A[col]] = [A[col], A[piv]]; [b[piv], b[col]] = [b[col], b[piv]]; }
    const d = A[col][col];
    for (let c = col; c < n; c++) A[col][c] /= d;
    b[col] /= d;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = A[r][col];
      if (!f) continue;
      for (let c = col; c < n; c++) A[r][c] -= f * A[col][c];
      b[r] -= f * b[col];
    }
  }
  return b;
};

const applyMat4 = (m, v) => [
  m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12],
  m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13],
  m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14],
];

export class PhoneScreen {
  constructor(parent, { w = 0.0722, h = 0.1567, cssW = 280 } = {}) {
    this.w = w;
    this.h = h;
    this.cssW = cssW;
    this.cssH = Math.round(cssW * (h / w)); // 与屏幕物理比例一致（避免单应拉伸内容）
    this.el = document.createElement('div');
    this.el.id = 'screen';
    this.el.innerHTML = `
      <img id="screenPhoto" class="photo-main" src="./media/photo-placeholder.jpg" alt="">
      <img id="screenPhotoGlow" class="photo-glow" src="./media/photo-placeholder.jpg" alt="" aria-hidden="true">
      <div class="photo-vignette"></div>
      <div class="photo-grain"></div>
      <div class="screen-bar"><span id="screenTime">16:42</span><span>5G&nbsp;&nbsp;▮</span></div>
      <button class="notice" hidden><small>消息　·　刚刚</small><strong>林小雨</strong>晚上吃夜宵来不来？</button>
      <div class="screen-head" id="screenHead">林小雨</div>
      <div class="screen-caption" id="screenCaption"></div>
      <div class="screen-glare"></div>
      <div class="screen-chat" id="screenChat"></div>
      <div class="screen-kb" id="screenKb">
        <div class="kb-text" id="kbText"></div>
        <div class="kb-rows">
          <div class="kb-row"><i data-k="q">Q</i><i data-k="w">W</i><i data-k="e">E</i><i data-k="r">R</i><i data-k="t">T</i><i data-k="y">Y</i><i data-k="u">U</i><i data-k="i">I</i><i data-k="o">O</i><i data-k="p">P</i></div>
          <div class="kb-row"><i data-k="a">A</i><i data-k="s">S</i><i data-k="d">D</i><i data-k="f">F</i><i data-k="g">G</i><i data-k="h">H</i><i data-k="j">J</i><i data-k="k">K</i><i data-k="l">L</i></div>
          <div class="kb-row"><i data-k="backspace" class="wide2">⌫</i><i data-k="z">Z</i><i data-k="x">X</i><i data-k="c">C</i><i data-k="v">V</i><i data-k="b">B</i><i data-k="n">N</i><i data-k="m">M</i><i data-k="send" class="wide2 send">发送</i></div>
          <div class="kb-row"><i data-k="space" class="wide6">空格</i></div>
        </div>
      </div>
    `;
    this.el.style.width = this.cssW + 'px';
    this.el.style.height = this.cssH + 'px';
    // 机身实体层（CSS 圆角矩形，压在屏幕下面）：给手机一个"连续平滑的外轮廓"，
    // 盖住点云机身的齿状边缘；粒子溶解时随 dissolve 淡出，让粒子露出来。
    this.bodyW = this.cssW * 1.077;
    this.bodyH = this.cssH * 1.022;
    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'phone-body';
    this.bodyEl.style.width = this.bodyW + 'px';
    this.bodyEl.style.height = this.bodyH + 'px';
    this.bodyOpacity = 1;
    parent.appendChild(this.bodyEl);
    parent.appendChild(this.el);
    this.img = this.el.querySelector('#screenPhoto');
    this.imgGlow = this.el.querySelector('#screenPhotoGlow');
    this.caption = this.el.querySelector('#screenCaption');
    this.glare = this.el.querySelector('.screen-glare');
    this.kb = this.el.querySelector('#screenKb');
    this.kbText = this.el.querySelector('#kbText');
    this.chatEl = this.el.querySelector('#screenChat');
    this.kb.onpointerdown = (e) => {
      const keyEl = e.target.closest('[data-k]');
      if (!keyEl) return;
      e.preventDefault();
      this.flashKey(keyEl.dataset.k);
      if (this.onKey) this.onKey(keyEl.dataset.k);
    };
    this.brightness = 1;
    this.opacity = 1;
    this.visible = false;
    this.grade = true; // 相机成像处理（对比度/暗角/颗粒/高光晕）；?photoGrade=0 关
    this.chatPhotoUrl = './media/photo-placeholder.jpg';
  }

  /** 手机屏幕内键盘：显隐 / 已输入文字 / 按键按下反馈 */
  showKeyboard(on) {
    this.el.classList.toggle('kb-on', !!on);
    // 真键盘仍可用（input 保持可聚焦），但屏幕外输入条不再可见，避免"像在操作网页"
    if (!on) this.setKeyboardText('');
  }

  setKeyboardText(t) {
    if (!this.kbText) return;
    const v = String(t || '');
    this.kbText.textContent = v;
    this.kbText.classList.toggle('has', v.length > 0);
    this.kbText.dataset.len = String(v.length);
  }

  flashKey(k) {
    if (!k) return;
    const key = String(k).toLowerCase();
    const els = this.el.querySelectorAll('[data-k]');
    for (const el of els) {
      if (el.dataset.k !== key) continue;
      el.classList.add('down');
      clearTimeout(el._t);
      el._t = setTimeout(() => el.classList.remove('down'), 110);
      return;
    }
  }

  /* ---------- 屏内聊天（消息在手机屏幕里，不是浮在画面空气里） ---------- */
  chatAdd({ text = '', mine = false, typing = false } = {}) {
    const el = document.createElement('div');
    el.className = 'chat-bubble' + (mine ? ' mine' : '') + (typing ? ' typing' : '');
    if (typing) el.innerHTML = '<i></i><i></i><i></i>';
    else el.textContent = text;
    this.chatEl.appendChild(el);
    this.chatEl.scrollTop = this.chatEl.scrollHeight;
    return el;
  }

  /** 图片消息（第二幕照片作为"我刚发的照片"出现在聊天流里，而不是整屏壁纸） */
  chatAddPhoto(url, { mine = true } = {}) {
    const el = document.createElement('div');
    el.className = 'chat-bubble photo' + (mine ? ' mine' : '');
    const im = document.createElement('img');
    im.alt = '照片';
    im.src = url || this.chatPhotoUrl || './media/photo-placeholder.jpg';
    el.appendChild(im);
    this.chatEl.appendChild(el);
    this.el.classList.add('chat-on');
    this.chatEl.scrollTop = this.chatEl.scrollHeight;
    return el;
  }

  chatShow(el, on = true) {
    if (!el) return;
    el.classList.toggle('on', !!on);
    if (on) this.chatEl.scrollTop = this.chatEl.scrollHeight;
  }

  chatSetText(el, text) {
    if (!el) return;
    el.classList.remove('typing');
    el.textContent = text;
    el.classList.add('on');
    this.chatEl.scrollTop = this.chatEl.scrollHeight;
  }

  chatHideAll() {
    for (const el of this.chatEl.querySelectorAll('.chat-bubble')) el.classList.remove('on');
  }

  setGrade(on) {
    this.grade = !!on;
    this.el.classList.toggle('graded', this.grade);
  }

  /**
   * 换手机屏幕照片（第二幕相机页 → 外壳 → photo 消息）。
   * 关键：**先解码完成再替换**，避免闪一下旧占位图；解码失败保留当前图（不变白）。
   * @returns {Promise<boolean>} 是否替换成功
   */
  setPhoto(url) {
    if (!url) return Promise.resolve(false);
    const token = (this._photoToken = (this._photoToken || 0) + 1);
    return new Promise((resolve) => {
      const probe = new Image();
      probe.decoding = 'async';
      probe.onload = () => {
        if (token !== this._photoToken) return resolve(false); // 被更新的请求覆盖
        this.img.src = url;
        if (this.imgGlow) this.imgGlow.src = url; // 高光晕层（同一张图，模糊后 screen 叠加）
        this.chatPhotoUrl = url;
        // 已经出现的"图片消息"气泡同步换成新照片
        for (const im of this.el.querySelectorAll('.chat-bubble.photo img')) im.src = url;
        this.el.classList.add('has-photo');
        resolve(true);
      };
      probe.onerror = () => {
        // 解码失败：保留占位图，不把屏幕刷白
        console.warn('[screen] photo 解码失败，保留占位图');
        resolve(false);
      };
      probe.src = url;
    });
  }

  setCaption(text) {
    this.caption.textContent = text || '';
  }

  /**
   * @param {import('../core/camera.js').Camera} camera
   * @param {number} W CSS 宽 @param {number} H CSS 高
   * @param {Float32Array} model 手机本地 → 世界 4×4（列主序）
   * @returns {boolean} 是否可见
   */
  update(camera, W, H, model) {
    const hw = this.w / 2, hh = this.h / 2;
    const local = [[-hw, hh, 0.0006], [hw, hh, 0.0006], [hw, -hh, 0.0006], [-hw, -hh, 0.0006]];
    const bw = 0.074, bh = 0.152;   // 机身世界尺寸（与 phone.js BODY 一致）
    const bLocal = [[-bw / 2, bh / 2, 0.0002], [bw / 2, bh / 2, 0.0002], [bw / 2, -bh / 2, 0.0002], [-bw / 2, -bh / 2, 0.0002]];
    const dst = [];
    const bdst = [];
    for (const v of local) {
      const p = applyMat4(model, v);
      const pr = camera.project(p, W, H);
      if (pr.behind) { this.hide(); return false; }
      dst.push([pr.x, pr.y]);
    }
    for (const v of bLocal) {
      const p = applyMat4(model, v);
      const pr = camera.project(p, W, H);
      if (pr.behind) { this.hide(); return false; }
      bdst.push([pr.x, pr.y]);
    }
    const Hm = solveHomography(this.cssW, this.cssH, dst);
    const Hb = solveHomography(this.bodyW, this.bodyH, bdst);
    if (!Hm || !Hb) { this.hide(); return false; }
    this.bodyEl.style.display = '';
    this.bodyEl.style.transform =
      `matrix3d(${Hb[0]},${Hb[3]},0,${Hb[6]},` +
      `${Hb[1]},${Hb[4]},0,${Hb[7]},` +
      `0,0,1,0,` +
      `${Hb[2]},${Hb[5]},0,1)`;
    this.bodyEl.style.opacity = String(Math.max(0, Math.min(1, this.bodyOpacity)));
    this.el.style.display = '';
    this.el.style.transform =
      `matrix3d(${Hm[0]},${Hm[3]},0,${Hm[6]},` +
      `${Hm[1]},${Hm[4]},0,${Hm[7]},` +
      `0,0,1,0,` +
      `${Hm[2]},${Hm[5]},0,1)`;
    this.el.style.filter = `brightness(${this.brightness.toFixed(3)})`;
    this.el.style.opacity = String(this.opacity);
    this.visible = true;
    // 反光随视角轻微变化（不用真的 PBR，够看）
    const g = Math.max(0, 1 - Math.abs(camera.yaw) * 0.0);
    this.glare.style.opacity = String(0.75 + 0.25 * g);
    return true;
  }

  hide() {
    if (this.el.style.display !== 'none') this.el.style.display = 'none';
    if (this.bodyEl) this.bodyEl.style.display = 'none';
    this.visible = false;
  }

  /** 粒子溶解时淡出机身实体层（0=完全露出点云粒子，1=实体） */
  setBodyOpacity(a) {
    this.bodyOpacity = Math.max(0, Math.min(1, a));
    if (this.bodyEl) this.bodyEl.style.opacity = String(this.bodyOpacity);
  }
}
