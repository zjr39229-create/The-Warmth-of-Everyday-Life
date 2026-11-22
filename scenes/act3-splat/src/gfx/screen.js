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

/**
 * 屏内逻辑画布：412 × 892（与参考图 1200×2670 同比例，2.913×）。
 * 所有屏内尺寸一律按这套逻辑像素写，matrix3d 缩放到实际屏幕像素；
 * 必须与 `scene/phone.js` 的 SCREEN 物理尺寸（68.7 × 148.8 mm）同比例，
 * 否则单应会把内容拉扁（cssH 由 cssW × h/w 反算）。
 */
export const LOGIC = { w: 412, h: 892 };
/** 参考图实测的纵向分区（逻辑 px）：状态栏 / 头部 / 消息 / 输入行 / 图标行 / 输入法工具栏 / 键盘 / 安全区 */
export const ZONES = { bar: 34, head: 46, composer: 100, ime: 290, safe: 37 };

/**
 * UI 动效的唯一参数源（构造时把时长/缓动写进 #screen 的 CSS 变量，styles.css 只读变量）：
 * 屏内只剩键盘升降 / 聊天区让位（"键盘弹起"不再是 display 一刀切）。
 *
 * ⚠️ 屏内输入行是**原版 QQ UI**：普通输入框 + 蓝色发送键，没有展开/收缩、没有逐字占位。
 * 曾经那套"输入胶囊 150→297 展开 + 占位逐字渐显"是误解 —— 用户要的胶囊是**手机外部**的
 * 世界锚定提示浮层（src/ui/capsule.js）。这里保留的 `animMs` / `ease` 就是给外部胶囊复用的
 * 同一支时间曲线（它按 state.t 求值，见 capsule.js），所以屏内键盘和屏外胶囊同进同出。
 * 单位：ms。
 */
export const UI_ANIM = {
  kb: 260,        // 屏内键盘升降
  animMs: 260,    // 外部回复胶囊：出现（展开）/消失（反向收缩）同一支
  ease: 'cubic-bezier(.22,.61,.36,1)', // = CSS 变量 --kb-ease
};

// ---------------------------------------------------------------- 线性图标
// 1.7px 描边、currentColor，与 act1 QQ 的图标语言一致；全部内联，不引资源。
const svg = (body, box = 24) =>
  `<svg viewBox="0 0 ${box} ${box}" fill="none" stroke="currentColor" stroke-width="1.7" ` +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

const ICO = {
  back: svg('<path d="M14.8 5 7.6 12l7.2 7"/>'),
  help: svg('<circle cx="12" cy="12" r="8.6"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .9-1 1.7"/><circle cx="12" cy="17" r=".85" fill="currentColor" stroke="none"/>'),
  headset: svg('<path d="M4.8 14.4v-2.2a7.2 7.2 0 0 1 14.4 0v2.2"/><rect x="2.9" y="12.4" width="3.6" height="5.6" rx="1.7"/><rect x="17.5" y="12.4" width="3.6" height="5.6" rx="1.7"/>'),
  menu: svg('<path d="M4 7.4h16M4 12h16M4 16.6h16"/>'),
  mic: svg('<rect x="9.2" y="3.4" width="5.6" height="10.2" rx="2.8"/><path d="M6.4 11.4a5.6 5.6 0 0 0 11.2 0M12 17v3.4"/>'),
  image: svg('<rect x="3.6" y="5" width="16.8" height="14" rx="3"/><circle cx="8.6" cy="10" r="1.5"/><path d="m4.6 16.4 4.6-4.2 3.4 3.1 2.7-2.4 4.1 3.6"/>'),
  camera: svg('<path d="M4.2 8.4h3.1l1.3-2h6.8l1.3 2h3.1v9.4a1.8 1.8 0 0 1-1.8 1.8H6a1.8 1.8 0 0 1-1.8-1.8z"/><circle cx="12" cy="13" r="3.2"/>'),
  wave: svg('<path d="M4 12h1.6M7 8.6v6.8M10 5.8v12.4M13 8v8M16 9.6v4.8M19 11.2v1.6"/>'),
  smile: svg('<circle cx="12" cy="12" r="8.4"/><path d="M8.9 14.2c.8 1.1 1.9 1.7 3.1 1.7s2.3-.6 3.1-1.7M9.4 9.6h.01M14.6 9.6h.01"/>'),
  plus: svg('<path d="M12 4.6v14.8M4.6 12h14.8"/>'),
  grid: svg('<rect x="4.2" y="4.2" width="6.2" height="6.2" rx="2"/><rect x="13.6" y="4.2" width="6.2" height="6.2" rx="2"/><rect x="4.2" y="13.6" width="6.2" height="6.2" rx="2"/><rect x="13.6" y="13.6" width="6.2" height="6.2" rx="2"/>'),
  down: svg('<path d="m6.6 9.8 5.4 5.2 5.4-5.2"/>'),
  shift: svg('<path d="M12 4.4 4.4 12.2h3.9v6.2h7.4v-6.2h3.9z"/>'),
  del: svg('<path d="M9.4 4.8h7.2a3.2 3.2 0 0 1 3.2 3.2v8a3.2 3.2 0 0 1-3.2 3.2H9.4L3.6 12z"/><path d="m9.8 9.6 4.8 4.8M14.6 9.6l-4.8 4.8"/>'),
  enter: svg('<path d="M19 5v7a3 3 0 0 1-3 3H6.4"/><path d="m10.4 11.4-4.2 3.6 4.2 3.6"/>'),
};
const WAVEBAR = '<span class="wavebar"><u></u><u></u><u></u><u></u><u></u><u></u><u></u><u></u><u></u></span>';

// ---------------------------------------------------------------- 状态栏图标
// 系统栏只有 34 逻辑 px 高，线性图标（1.7px 描边）在这个尺寸会糊成灰线，
// 所以这几个是**实心**的：信号格 / 双卡无服务 / 电池（含 57 电量数字）。
// 尺寸在 styles.css 的 .sb-* 段（15×12 / 26×12，参考图 1200px 截图实测后按 2.91 折算）。
const SB = {
  // 左侧通知角标：蓝色网格 + 白色小机器人（参考图 9:44 右边那个图标）
  app:
    '<svg viewBox="0 0 16 16" aria-hidden="true">' +
    '<path d="M4.2 9.1h7.6v3.4a1.1 1.1 0 0 1-1.1 1.1H5.3a1.1 1.1 0 0 1-1.1-1.1z" fill="currentColor"/>' +
    '<path d="M5.5 8.2a2.5 2.5 0 0 1 5 0z" fill="currentColor"/>' +
    '<circle cx="6.5" cy="7.3" r=".55" fill="#2f5c86"/><circle cx="9.5" cy="7.3" r=".55" fill="#2f5c86"/>' +
    '<path d="M4.6 6.6 3.4 5.5M11.4 6.6l1.2-1.1" stroke="currentColor" stroke-width=".9" stroke-linecap="round"/>' +
    '</svg>',
  // 主卡信号：4 格递增（当前满格）
  sig:
    '<svg viewBox="0 0 15 12" aria-hidden="true">' +
    '<rect x="0" y="7.6" width="2.9" height="4.4" rx=".9"/>' +
    '<rect x="4" y="5.4" width="2.9" height="6.6" rx=".9"/>' +
    '<rect x="8" y="2.9" width="2.9" height="9.1" rx=".9"/>' +
    '<rect x="12" y="0" width="2.9" height="12" rx=".9"/>' +
    '</svg>',
  // 副卡：信号格 + 叉（先描一圈底色做镂空，再描前景色，小尺寸也读得清）
  sigOff:
    '<svg viewBox="0 0 15 12" aria-hidden="true" opacity=".6">' +
    '<rect x="0" y="7.6" width="2.9" height="4.4" rx=".9"/>' +
    '<rect x="4" y="5.4" width="2.9" height="6.6" rx=".9"/>' +
    '<rect x="8" y="2.9" width="2.9" height="9.1" rx=".9"/>' +
    '<rect x="12" y="0" width="2.9" height="12" rx=".9"/>' +
    '<path d="m9.7 7.2 4.4 4.4m0-4.4-4.4 4.4" fill="none" stroke="#101013" stroke-width="2.2" stroke-linecap="round"/>' +
    '<path d="m9.7 7.2 4.4 4.4m0-4.4-4.4 4.4" fill="none" stroke="currentColor" stroke-width=".9" stroke-linecap="round"/>' +
    '</svg>',
};

// 屏内输入框占位文字（**不做逐字渐显** —— 原版 QQ 的输入框就是一行静态占位）。
// 旧实现把占位拆成 <i> 序列做"逐字渐显"，那是"屏内胶囊"误解的一部分，已撤回。
const PH = '直接打字回复…';

// ---------------------------------------------------------------- 键盘布局
// 参考图实测：10 / 9 / 9 / 6 四行；键帽 37×45，横向间隙 3，行距 13。
// data-k 的键会走 onKey（写回真实 <input id="reply">，main.js 那条链路）；
// data-mod 的键（shift / 123 / 中英 / 换行）只改屏内视觉状态，不写输入框。
const LETTER = (rows) => rows.map(([k, hint]) => ({ k, t: k.toUpperCase(), hint }));

const LAYOUT = {
  abc: [
    LETTER([['q', '1'], ['w', '2'], ['e', '3'], ['r', '4'], ['t', '5'], ['y', '6'], ['u', '7'], ['i', '8'], ['o', '9'], ['p', '0']]),
    LETTER([['a', '-'], ['s', '/'], ['d', ':'], ['f', ';'], ['g', '('], ['h', ')'], ['j', '~'], ['k', '"'], ['l', "'"]]),
    [{ mod: 'shift', cls: 'shift', ico: ICO.shift }]
      .concat(LETTER([['z', '@'], ['x', '#'], ['c', '$'], ['v', '%'], ['b', '&'], ['n', '*'], ['m', '?']]))
      .concat([{ k: 'backspace', cls: 'del', ico: ICO.del }]),
    [
      { mod: 'num', t: '符号' }, { mod: 'num', t: '123' },
      { k: ',', t: '，' }, { k: 'space', cls: 'space', html: WAVEBAR },
      { mod: 'lang', html: '<span class="kb-lang"><b>中</b><u>英</u></span>' },
      { mod: 'enter', html: ICO.enter },
    ],
  ],
  num: [
    '1234567890'.split('').map((c) => ({ k: c, t: c })),
    '@#$%&*()-+'.split('').map((c) => ({ k: c, t: c })),
    [{ mod: 'shift', cls: 'shift', ico: ICO.shift }]
      .concat('，。？！：；“'.split('').map((c) => ({ k: c, t: c })))
      .concat([{ k: 'backspace', cls: 'del', ico: ICO.del }]),
    [
      { mod: 'num', t: 'ABC' }, { mod: 'num', t: '123', cls: 'on' },
      { k: ',', t: '，' }, { k: 'space', cls: 'space', html: WAVEBAR },
      { mod: 'lang', html: '<span class="kb-lang"><b>中</b><u>英</u></span>' },
      { mod: 'enter', html: ICO.enter },
    ],
  ],
};

function keyHTML(k) {
  const cls = ['key'];
  if (k.k && k.k.length > 1) cls.push('w-' + k.k);
  if (k.mod) cls.push('mod');
  if (k.cls) cls.push(k.cls);
  const attr = k.k ? ` data-k="${k.k}"` : k.mod ? ` data-mod="${k.mod}"` : '';
  // 图标键（shift/退格/换行）不显示提示；字符键可带上方小号提示（参考图的数字 / 符号行）
  const out =
    (k.ico ? '' : (k.hint ? `<em>${k.hint}</em>` : '')) +
    (k.ico || k.html || (k.t ? `<span class="t">${k.t}</span>` : ''));
  return `<i class="${cls.join(' ')}"${attr}>${out}</i>`;
}

function rowsHTML(layer) {
  return LAYOUT[layer]
    .map((row) => `<div class="kb-row">${row.map(keyHTML).join('')}</div>`)
    .join('');
}

// 参考图时间戳（08:33 / 08:49）的落点：第 1 条气泡前、我发的照片前
const STAMP_AT = { 0: '08:33', 2: '08:49' };

export class PhoneScreen {
  // 物理尺寸默认值 = 真机屏幕面（GLB `GEO-screen-preview` 实测 72.73 × 157.49 mm）。
  // 旧的 68.7 × 148.8 比真机小 5.5%，贴上去会露边框，已删除。
  // `body:false` = 机身由真模型（gfx/phone3d.js）画，不再需要 CSS 实体层。
  constructor(parent, { w = 0.07273, h = 0.15749, cssW = LOGIC.w, body = true } = {}) {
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
      <div class="screen-bar">
        <span class="sb-left">
          <span id="screenTime" class="sb-time">9:44</span>
          <i class="sb-app" aria-hidden="true">${SB.app}</i>
          <span class="sb-more" aria-hidden="true"><u></u><u></u><u></u></span>
        </span>
        <span class="sb-right">
          <span class="sb-rate" aria-label="28.2 KB/s"><b>28.2</b><u>KB/s</u></span>
          <b class="sb-5g">5G</b>
          <i class="sb-sig" aria-hidden="true">${SB.sig}</i>
          <i class="sb-sig sb-sig-off" aria-hidden="true">${SB.sigOff}</i>
          <i class="sb-batt" style="--lvl:.57" aria-label="电量 57%"><u></u><b>57</b></i>
        </span>
      </div>
      <button class="notice" hidden><small>消息　·　刚刚</small><strong>林小雨</strong>晚上吃夜宵来不来？</button>
      <div class="screen-head" id="screenHead">
        <i class="sh-back">${ICO.back}</i>
        <b class="sh-badge">3</b>
        <span class="sh-title">林小雨</span>
        <i class="sh-help">${ICO.help}</i>
        <span class="sh-tools"><i class="sh-ico">${ICO.headset}</i><i class="sh-ico">${ICO.menu}</i></span>
      </div>
      <div class="screen-caption" id="screenCaption"></div>
      <div class="screen-glare"></div>
      <div class="screen-chat" id="screenChat">
        <div class="chat-sys">对方撤回了一条消息<b></b></div>
      </div>
      <div class="screen-composer">
        <div class="composer-row">
          <div class="composer-input">
            <div class="composer-text kb-text" id="kbText"></div>
            <div class="composer-ph" id="composerPh" aria-hidden="true">${PH}</div>
          </div>
          <div class="composer-send" data-k="send">发送</div>
        </div>
        <div class="composer-ico">
          <i class="ico">${ICO.mic}</i><i class="ico">${ICO.image}</i><i class="ico">${ICO.camera}</i>
          <i class="ico">${ICO.wave}</i><i class="ico">${ICO.smile}</i><i class="ico">${ICO.plus}</i>
        </div>
      </div>
      <div class="screen-ime" id="screenKb">
        <div class="ime-bar">
          <i class="ime-grid">${ICO.grid}</i>
          <span class="ime-say"><i class="ime-mic">${ICO.mic}</i>点击说话</span>
          <i class="ime-down">${ICO.down}</i>
        </div>
        <div class="kb-rows">${rowsHTML('abc')}</div>
      </div>
      <div class="screen-home"></div>
    `;
    this.el.style.width = this.cssW + 'px';
    this.el.style.height = this.cssH + 'px';
    // 2a：显示面圆角（逻辑 px）由 main.js 从 GLB 实测值下发（setDisplayRadius）。
    // 未下发时沿用 styles.css 的 20px 兜底；下发后内联值覆盖 CSS，屏幕可见轮廓与模型显示面同一条圆角弧。
    this.cornerRadius = null;
    // 机身实体层（CSS 圆角矩形，压在屏幕下面）：给点云机身一个"连续平滑的外轮廓"，
    // 盖住点云机身的齿状边缘；粒子溶解时随 dissolve 淡出，让粒子露出来。
    // 真模型（GLB）模式下不建这一层（否则会在真机身外面多贴一块灰板）。
    this.hasBody = !!body;
    this.bodyW = this.cssW * 1.077;
    this.bodyH = this.cssH * 1.022;
    this.bodyEl = null;
    this.bodyOpacity = 1;
    if (this.hasBody) {
      this.bodyEl = document.createElement('div');
      this.bodyEl.className = 'phone-body';
      this.bodyEl.style.width = this.bodyW + 'px';
      this.bodyEl.style.height = this.bodyH + 'px';
      parent.appendChild(this.bodyEl);
    }
    parent.appendChild(this.el);
    this.img = this.el.querySelector('#screenPhoto');
    this.imgGlow = this.el.querySelector('#screenPhotoGlow');
    this.caption = this.el.querySelector('#screenCaption');
    this.glare = this.el.querySelector('.screen-glare');
    this.kb = this.el.querySelector('#screenKb');
    this.kbRows = this.el.querySelector('.kb-rows');
    this.kbText = this.el.querySelector('#kbText');
    this.sendBtn = this.el.querySelector('.composer-send');
    this.composerInput = this.el.querySelector('.composer-input');
    this.composerPh = this.el.querySelector('#composerPh');
    // 动画参数只在这里落一次：CSS 用 var(--kb-dur)/var(--kb-ease) 读，探针读同一份值
    this.el.style.setProperty('--kb-dur', UI_ANIM.kb + 'ms');
    this.el.style.setProperty('--kb-ease', UI_ANIM.ease);
    // 外部提示胶囊（src/ui/capsule.js）的四角来源：每帧把投影后的屏幕四角（CSS px）写在这里。
    // 胶囊的位置/缩放/角度全部由它算，**不写死屏幕坐标**。
    this.quadPx = null;   // [[x,y] ×4]：TL / TR / BR / BL
    this.quadScale = 0;   // px per 逻辑 px（= 投影后屏幕高 / LOGIC.h）
    this.el.__screen = this; // 调试/验收句柄（驱动 showKeyboard / 读状态），不参与演出逻辑
    this.chatEl = this.el.querySelector('#screenChat');
    this._kbText = '';
    this.layer = 'abc';
    this.shift = false;
    // 屏内键盘点按：只有 data-k 的键写回真输入框（onKey 由 main.js 挂），
    // data-mod 的键只切屏内状态（shift 大小写 / 123 层 / 中英），不碰输入框。
    const onDown = (e) => {
      const modEl = e.target.closest('[data-mod]');
      const keyEl = e.target.closest('[data-k]');
      if (!modEl && !keyEl) return;
      e.preventDefault(); // 保住焦点：否则 mousedown 默认行为会把焦点从 <input> 移走
      if (modEl) { this._onMod(modEl.dataset.mod); return; }
      const k = keyEl.dataset.k;
      this.flashKey(k);
      // shift 只影响"送出去的那个字符"（data-k 仍是小写，物理键盘点灯照旧）；
      // 打出一个大写后自动复位，与真机一致。onKey 的契约没变：还是"要插入的一个字符"。
      if (this.shift && k.length === 1 && k >= 'a' && k <= 'z') {
        if (this.onKey) this.onKey(k.toUpperCase());
        this._setShift(false);
        return;
      }
      if (this.onKey) this.onKey(k);
    };
    this.kb.onpointerdown = onDown;
    this.el.querySelector('.composer-send').onpointerdown = onDown;
    this.brightness = 1;
    this.opacity = 1;
    this.visible = false;
    this.grade = true; // 相机成像处理（对比度/暗角/颗粒/高光晕）；?photoGrade=0 关
    this.chatPhotoUrl = './media/photo-placeholder.jpg';
    this._msgCount = 0;
  }

  _setShift(on) {
    this.shift = !!on;
    this.kb.classList.toggle('shift-on', this.shift);
  }

  /** 屏内修饰键：只改视觉状态，不写输入框 */
  _onMod(mod) {
    if (mod === 'shift') {
      this._setShift(!this.shift);
      this.flashEl(this.kb.querySelector('[data-mod="shift"]'));
      return;
    }
    if (mod === 'num') {
      this.layer = this.layer === 'abc' ? 'num' : 'abc';
      this.kbRows.innerHTML = rowsHTML(this.layer);
      this.kb.classList.toggle('layer-num', this.layer === 'num');
      return;
    }
    if (mod === 'lang') {
      this.kb.classList.toggle('lang-cn');
      this.flashEl(this.kb.querySelector('[data-mod="lang"]'));
      return;
    }
    this.flashEl(this.kb.querySelector('[data-mod="' + mod + '"]'));
  }

  /**
   * 手机屏幕内键盘：显隐 / 已输入文字 / 按键按下反馈。
   * 显隐只切一个 kb-on 类：键盘上滑、聊天区让位由 styles.css 的 transition 用同一条曲线
   * 插值（`--kb-dur` / `--kb-ease`），这里不做逐帧写 style 的动画，也不存在 display 一刀切。
   * ⚠️ 屏内输入行本身**没有**展开/收缩（原版 QQ UI）；屏外的提示胶囊由 src/ui/capsule.js
   * 用同一支 `UI_ANIM.animMs` / `--kb-ease` 按 state.t 求值，所以两者同进同出。
   */
  showKeyboard(on) {
    const next = !!on;
    const cur = this.el.classList.contains('kb-on');
    if (next === cur) {
      if (!next) this.setKeyboardText(''); // 幂等调用仍保持"收起时清空屏内文字"
      return;
    }
    this.el.classList.toggle('kb-on', next);
    // 真键盘仍可用（input 保持可聚焦），但屏幕外输入条不再可见，避免"像在操作网页"
    if (!next) this.setKeyboardText('');
  }

  /** 动效参数（验收探针与 reporting 读这一份，避免和 CSS 各写一套） */
  get kbAnim() {
    return {
      duration: UI_ANIM.kb, easing: UI_ANIM.ease,
      capsuleMs: UI_ANIM.animMs,
    };
  }

  setKeyboardText(t) {
    const v = String(t || '');
    const prev = this._kbText;
    this._kbText = v;
    if (this.kbText) {
      this.kbText.textContent = v;
      this.kbText.classList.toggle('has', v.length > 0);
      this.kbText.dataset.len = String(v.length);
    }
    // 有字 → 发送键从禁用态（#12b7f5 @35%）变成实色
    if (this.sendBtn) this.sendBtn.classList.toggle('ready', v.trim().length > 0);
    // 屏内按键高亮跟**真实 <input> 的值**同步：不只 keydown / 点按会闪，
    // 任何来源（物理键盘、输入法、外部写值）只要字符增减一位，就点亮对应的键。
    // flashKey 的语义不变（仍然只负责"点亮那个键"）。
    if (prev === v || !this.el.classList.contains('kb-on')) return;
    if (v.length === prev.length + 1 && v.startsWith(prev)) {
      const ch = v.slice(-1);
      this.flashKey(ch === ' ' ? 'space' : ch); // 空格键的 data-k 是 space，不是空格字符
    } else if (prev.length === v.length + 1 && prev.startsWith(v)) {
      this.flashKey('backspace');
    }
  }

  flashEl(el) {
    if (!el) return;
    el.classList.add('down');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('down'), 110);
  }

  flashKey(k) {
    if (!k) return;
    const key = String(k).toLowerCase();
    const els = this.el.querySelectorAll('[data-k]');
    for (const el of els) {
      if (el.dataset.k !== key) continue;
      this.flashEl(el);
      return;
    }
  }

  /* ---------- 屏内聊天（消息在手机屏幕里，不是浮在画面空气里） ----------
   * DOM 结构（样式全在 styles.css 的 #screen .chat-* 段）：
   *   .chat-bubble[.mine][.typing][.photo]
   *     .cb-time              居中时间戳（只在参考图那两个落点出现）
   *     .cb-row
   *       .cb-ava             头像位（我方在右）
   *       .cb-body > .cb-text 气泡本体
   * 顺序仍由 appendChild 决定（main.js 的 chatAdd 调用顺序 = 到达顺序）。
   */
  _makeRow({ mine = false, typing = false, photo = false } = {}) {
    const el = document.createElement('div');
    el.className = 'chat-bubble' + (mine ? ' mine' : '') + (typing ? ' typing' : '') + (photo ? ' photo' : '');
    const time = STAMP_AT[this._msgCount];
    el.innerHTML =
      (time ? `<div class="cb-time">${time}</div>` : '') +
      '<div class="cb-row"><div class="cb-ava"></div><div class="cb-body"><span class="cb-text"></span></div></div>';
    this._msgCount++;
    return el;
  }

  /**
   * 聊天流「只从上往下追加」的滚动策略（与 styles.css 的 .screen-chat 顶部对齐配套）。
   *
   * QQ 的方向是：已有消息原地不动，新消息出现在最后一条**下方**。所以追加后**默认不滚**：
   * 每次 `scrollTop = scrollHeight` 会把整段往上顶，读起来就是"最新一条从最下面被推进来"，
   * 与真实行为相反。只有内容真的超过可视高度、最新一条被裁掉时，才把**容器**（不是整页）
   * 滚到刚好看得见它，且只滚差额，不动已有气泡的视觉位置（能不动就不动）。
   *
   * 用 offsetTop 而不是 getBoundingClientRect：.screen-chat 是 absolute 定位（=offsetParent），
   * 偏移量是布局 px，不受单应 matrix3d 缩放/手机呼吸的影响。
   */
  _chatReveal(el) {
    const box = this.chatEl;
    if (!box) return;
    const over = box.scrollHeight - box.clientHeight;
    if (over <= 0) { if (box.scrollTop !== 0) box.scrollTop = 0; return; }
    if (!el) return;
    const top = el.offsetTop;
    const bottom = top + el.offsetHeight + 8; // 底部留 8px（与 padding-bottom 同量级）
    const shownBottom = box.scrollTop + box.clientHeight;
    if (bottom > shownBottom) box.scrollTop = Math.min(bottom - box.clientHeight, over);
    else if (top < box.scrollTop) box.scrollTop = Math.max(0, top - 4);
  }

  chatAdd({ text = '', mine = false, typing = false } = {}) {
    const el = this._makeRow({ mine, typing });
    const t = el.querySelector('.cb-text');
    if (typing) t.innerHTML = '<i></i><i></i><i></i>';
    else t.textContent = text;
    this.chatEl.appendChild(el);
    this._chatReveal(el);
    return el;
  }

  /** 图片消息（第二幕照片作为"我刚发的照片"出现在聊天流里，而不是整屏壁纸） */
  chatAddPhoto(url, { mine = true } = {}) {
    const el = this._makeRow({ mine, photo: true });
    const im = document.createElement('img');
    im.alt = '照片';
    im.src = url || this.chatPhotoUrl || './media/photo-placeholder.jpg';
    el.querySelector('.cb-body').appendChild(im);
    this.chatEl.appendChild(el);
    this.el.classList.add('chat-on');
    this._chatReveal(el);
    return el;
  }

  chatShow(el, on = true) {
    if (!el) return;
    el.classList.toggle('on', !!on);
    if (on) this._chatReveal(el);
  }

  chatSetText(el, text) {
    if (!el) return;
    el.classList.remove('typing');
    const t = el.querySelector('.cb-text');
    if (t) t.textContent = text;
    else el.textContent = text;
    el.classList.add('on');
    // 打点气泡换成朋友回复：同一个元素、同一个位置（顶部锚定），只换内容高度。
    this._chatReveal(el);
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
   * 2a · 显示面圆角：main.js 从 GLB `GEO-screen-preview` 实测的圆角半径（逻辑 px）下发到这里。
   * 屏幕是矩形 DOM，模型显示面是圆角矩形；矩形四角必然盖住模型的圆角缺口（角部"突起"）。
   * 把同一个半径写成 `border-radius`（配合 styles.css 的 overflow:hidden），可见轮廓就与显示面
   * 同一条圆角弧 —— 这也是"考虑前盖玻璃倒角导致的角部内缩"的落点（半径里已含安全内缩量）。
   * @param {number} rCss 逻辑 px（元素未变换的坐标系）
   */
  setDisplayRadius(rCss) {
    if (!Number.isFinite(rCss) || rCss <= 0 || rCss > this.cssW * 0.5) return false;
    this.cornerRadius = rCss;
    this.el.style.borderRadius = rCss.toFixed(2) + 'px';
    return true;
  }

  /**
   * 点云机身路径：四角由 model 矩阵 × 逻辑矩形算出。
   * @param {import('../core/camera.js').Camera} camera
   * @param {number} W CSS 宽 @param {number} H CSS 高
   * @param {Float32Array} model 手机本地 → 世界 4×4（列主序）
   * @returns {boolean} 是否可见
   */
  update(camera, W, H, model) {
    const hw = this.w / 2, hh = this.h / 2;
    const local = [[-hw, hh, 0.0006], [hw, hh, 0.0006], [hw, -hh, 0.0006], [-hw, -hh, 0.0006]];
    const corners = local.map((v) => applyMat4(model, v));
    let bodyCorners = null;
    if (this.bodyEl) {
      const bw = 0.074, bh = 0.152;   // 机身世界尺寸（与 phone.js BODY 一致）
      const bLocal = [[-bw / 2, bh / 2, 0.0002], [bw / 2, bh / 2, 0.0002], [bw / 2, -bh / 2, 0.0002], [-bw / 2, -bh / 2, 0.0002]];
      bodyCorners = bLocal.map((v) => applyMat4(model, v));
    }
    return this.updateFromWorldCorners(camera, W, H, corners, bodyCorners);
  }

  /**
   * 真模型路径 / 唯一的数据入口：**世界坐标**的屏幕四角（TL/TR/BR/BL，米）。
   * 2a：四角由 `phone3d.screenCorners()` 从**真正显示面** `GEO-screen-preview` 取
   * （局部 ±36.365, ±78.745, 前表面 +0.01 mm → 世界）；不再用空节点 `screen_area`。
   * @param {import('../core/camera.js').Camera} camera
   * @param {number} W @param {number} H
   * @param {number[][]} corners 世界四角（米）
   * @param {number[][]|null} [bodyCorners] 机身四角（仅点云兜底用；GLB 模式传 null）
   * @returns {boolean} 是否可见
   */
  updateFromWorldCorners(camera, W, H, corners, bodyCorners = null) {
    const dst = [];
    for (const p of corners) {
      const pr = camera.project(p, W, H);
      if (pr.behind) { this.hide(); return false; }
      dst.push([pr.x, pr.y]);
    }
    let Hb = null;
    if (this.bodyEl && bodyCorners) {
      const bdst = [];
      for (const p of bodyCorners) {
        const pr = camera.project(p, W, H);
        if (pr.behind) { this.hide(); return false; }
        bdst.push([pr.x, pr.y]);
      }
      Hb = solveHomography(this.bodyW, this.bodyH, bdst);
    }
    const Hm = solveHomography(this.cssW, this.cssH, dst);
    if (!Hm || (this.bodyEl && !Hb)) { this.hide(); return false; }
    if (Hb) {
      this.bodyEl.style.display = '';
      this.bodyEl.style.transform =
        `matrix3d(${Hb[0]},${Hb[3]},0,${Hb[6]},` +
        `${Hb[1]},${Hb[4]},0,${Hb[7]},` +
        `0,0,1,0,` +
        `${Hb[2]},${Hb[5]},0,1)`;
      this.bodyEl.style.opacity = String(Math.max(0, Math.min(1, this.bodyOpacity)));
    }
    this.el.style.display = '';
    this.el.style.transform =
      `matrix3d(${Hm[0]},${Hm[3]},0,${Hm[6]},` +
      `${Hm[1]},${Hm[4]},0,${Hm[7]},` +
      `0,0,1,0,` +
      `${Hm[2]},${Hm[5]},0,1)`;
    this.el.style.filter = `brightness(${this.brightness.toFixed(3)})`;
    this.el.style.opacity = String(this.opacity);
    this.visible = true;
    // 外部提示胶囊的数据源：投影后的四角（CSS px）+ 每逻辑 px 的像素数。
    // 胶囊不读"屏幕的 CSS 位置"，只读这四个角 —— 相机/持机微晃都自动跟着走。
    this.quadPx = dst;
    this.quadScale = Math.hypot(dst[3][0] - dst[0][0], dst[3][1] - dst[0][1]) / LOGIC.h;
    // 反光随视角轻微变化（不用真的 PBR，够看）
    const g = Math.max(0, 1 - Math.abs(camera.yaw) * 0.0);
    this.glare.style.opacity = String(0.75 + 0.25 * g);
    return true;
  }

  hide() {
    if (this.el.style.display !== 'none') this.el.style.display = 'none';
    if (this.bodyEl) this.bodyEl.style.display = 'none';
    this.visible = false;
    this.quadPx = null;
    this.quadScale = 0;
  }

  /** 粒子溶解时淡出机身实体层（0=完全露出点云粒子，1=实体） */
  setBodyOpacity(a) {
    this.bodyOpacity = Math.max(0, Math.min(1, a));
    if (this.bodyEl) this.bodyEl.style.opacity = String(this.bodyOpacity);
  }
}
