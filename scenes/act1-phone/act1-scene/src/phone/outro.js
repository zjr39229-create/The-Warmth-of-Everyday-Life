// 第一幕 · 收尾黑场（屏幕先黑 → 手机剪影 → 场景熄灯 → 交接第二幕）
//
// 职责（单一裁决点）：
//   1) 结束黑场的唯一时间轴：trip 硬切之后、或正常电量耗尽之后，只在这里推进"手机→场景→黑"；
//   2) 屏幕与机身只经 device.setScreenFade(v) / device.setSelfEmission(v)（契约 §15.4）驱动；
//      旧 PhoneLayer / ScreenOverlay（尚无 device API）时降级到本文件的 finale 适配器
//      （DOM 黑幕只盖屏幕 + toneMappingExposure 做剪影），并在 snapshot() 里标 native=false；
//   3) 交接：embedded（window.parent !== window）只发一条 transition；standalone 三态：
//      ?next= / window.__ACT1_END_URL → location.href；都没有 → body.act1-ended 全黑停留；
//   4) post.fade 的唯一写者（recon S-06：trip 不再写 fade，两写者会靠 tick 顺序碰巧正确）。
//
// 接口：
//   new Outro({ phone | device, post, screenUI, now? })
//   outro.start(nextUrl?, { fast?, screenFade?, selfEmission? }) → boolean（幂等：已开始返回 false）
//   outro.update(dt)                       // 真实时间推进（performance.now，不累加 dt；低帧率不拖长）
//   outro.done / outro.started / outro.t / outro.mode / outro.snapshot() / outro.reset()
//   isEmbedded() / TRANSITION / applyPhoneFinale(device, screenUI)
//
// 不变量：
//   · transition 消息只发一次，payload 数字冻结：duration 1.8（秒）→ verify-story 归一化 1800ms，
//     hold 1200（毫秒），next 恒为 'act2'（外壳契约 §11.4；改任一数字 = 门禁红）；
//   · **不再逐帧写 screen DOM opacity**（recon S-02 根因）：屏幕/机身的可见性只有一个写入口；
//   · embedded 判据只能是 window.parent !== window（契约 §9 唯一被外壳认可的判据）；
//   · post.fade 只在本模块写；trip 只写相机/DOF/曝光，交接时不写 fade；
//   · reset() 后所有 post/手机状态恢复，可重复跑（单测按 10 次循环验证）。
//
// 调试：?next=<url>、window.__ACT1_END_URL（仅 standalone）；node 单测 test/unit/trip-timeline.mjs。

import { clamp01, finite } from '../core/math.js';

// ---------------- 黑场时序（秒）
// 正常收尾：屏幕先黑（0.45s）→ 机身剪影（0.5s 起、0.9s）→ 场景熄灯（0.5s 起、1.4s）→ 2.4s 交接
const T_NORMAL = Object.freeze({
  screen: 0.45, phoneStart: 0.5, phone: 0.9, sceneStart: 0.5, scene: 1.4, end: 2.4,
});

// 绊倒直坠：屏幕已由 trip 在坠落末段压黑，这里接手机身剪影并**硬切**场景
// （0.10s 黑场；摔下去切黑不够快就会暴露成 bug）。end 0.6s → 全黑里留 0.6s 黑屏残影再交接。
const T_FAST = Object.freeze({
  screen: 0.18, phoneStart: 0.02, phone: 0.38, sceneStart: 0, scene: 0.1, end: 0.6,
});

// 外壳契约 §11.4：数字不可改（verify-story.mjs:229 硬断言归一化 1800 / 1200）
export const TRANSITION = Object.freeze({
  v: 1,
  type: 'transition',
  act: 'act1',
  payload: Object.freeze({ to: 'black', duration: 1.8, hold: 1200, next: 'act2' }),
});

/** 唯一被外壳认可的"是否嵌在外壳里"判据（契约 §9 / recon 05 §2.1） */
export function isEmbedded() {
  return typeof window !== 'undefined' && !!(window.parent && window.parent !== window);
}

export function buildTransitionMessage() {
  return { v: TRANSITION.v, type: TRANSITION.type, act: TRANSITION.act, payload: { ...TRANSITION.payload } };
}

// ---------------- 手机收尾适配器（屏幕/机身唯一写入口）
// 同一个 device 只建一次：trip 与 outro 拿到的是同一个写入口，不会出现两份 DOM 黑幕。
const FINALE = new WeakMap();

function noopFinale() {
  const api = {
    setScreenFade() {},
    setSelfEmission() {},
    hardCut() {},
    attachScreen() {},
    reset() {},
    snapshot() { return { screenFade: 0, selfEmission: 1, hardHidden: false, native: false, legacyCover: false }; },
  };
  return api;
}
const NULL_FINALE = noopFinale();

/**
 * 取得（或创建）某台手机的收尾写入口。
 * 新架构（phone-visual 的 device）：直接转发 setScreenFade / setSelfEmission / setHardHidden。
 * 旧 PhoneLayer：没有这些方法 → 降级：
 *   · 屏幕：在 .screen-overlay 里垫一层黑色 div（z=9：压 UI(1)/玻璃(8)、被灰尘(10)压住）；
 *   · 机身：renderer.toneMappingExposure = 1.05 * (0.15 + 0.85 * v)（旧 outro 同口径）。
 * @returns {{setScreenFade(v:number):void,setSelfEmission(v:number):void,hardCut():void,
 *            attachScreen(el:any):void,reset():void,snapshot():object}}
 */
export function applyPhoneFinale(device, screenUI) {
  if (!device || (typeof device !== 'object' && typeof device !== 'function')) return NULL_FINALE;
  let api = FINALE.get(device);
  if (!api) {
    api = createFinale(device);
    FINALE.set(device, api);
  }
  if (screenUI) api.attachScreen(screenUI);
  return api;
}

function createFinale(device) {
  const hasNativeScreen = typeof device.setScreenFade === 'function';
  const hasNativeEmit = typeof device.setSelfEmission === 'function';
  const hasNativeHidden = typeof device.setHardHidden === 'function';
  const renderer = device.renderer || null;
  const legacyExposure = !!renderer && Number.isFinite(renderer.toneMappingExposure);
  const BASE_EXPOSURE = 1.05;

  let screenUI = null;
  let cover = null;
  let screenFade = 0;
  let selfEmission = 1;
  let hardHidden = false;
  let calls = 0;

  function ensureCover() {
    if (cover || !screenUI || !screenUI.el) return cover;
    if (typeof document === 'undefined' || !document.createElement) return null;
    const el = document.createElement('div');
    el.className = 'so-black';           // 旧构建的行内兜底：不依赖 page.html（层序同 .so-ui/.so-glass 之间）
    el.style.cssText = 'position:absolute;inset:0;z-index:9;pointer-events:none;background:#000;'
      + 'border-radius:30px;opacity:0;display:none;';
    screenUI.el.appendChild(el);
    cover = el;
    return cover;
  }

  return {
    get native() { return hasNativeScreen && hasNativeEmit; },
    attachScreen(el) { if (el) screenUI = el; },

    setScreenFade(v) {
      const k = clamp01(finite(v, 1));
      screenFade = k;
      calls++;
      if (hasNativeScreen) { device.setScreenFade(k); return; }
      const el = ensureCover();
      if (!el) return;
      el.style.opacity = String(k);
      el.style.display = k > 0.001 ? '' : 'none';
    },

    setSelfEmission(v) {
      const k = clamp01(finite(v, 1));
      selfEmission = k;
      calls++;
      if (hasNativeEmit) { device.setSelfEmission(k); return; }
      if (legacyExposure) renderer.toneMappingExposure = BASE_EXPOSURE * (0.15 + 0.85 * k);
    },

    /**
     * 终局硬切（优化 8）：瞬时 屏幕黑 + 机身剪影 + 硬隐藏（停止渲染/DOM 全隐）。
     * 手机"同时硬切隐形、画面进入全黑"，不再有淡出。幂等；trip 在冲击帧调一次即可。
     */
    hardCut() {
      calls++;
      screenFade = 1;
      selfEmission = 0;
      hardHidden = true;
      if (hasNativeScreen) { try { device.setScreenFade(1); } catch (e) { /* 硬切优先 */ } }
      if (hasNativeEmit) { try { device.setSelfEmission(0); } catch (e) { /* 硬切优先 */ } }
      if (hasNativeHidden) { try { device.setHardHidden(true); } catch (e) { /* 硬切优先 */ } return; }
      // 旧 PhoneLayer 降级：黑幕拉满 + 曝光压到剪影（做不到"立即消失"，但同帧变黑）
      const el = ensureCover();
      if (el) { el.style.opacity = '1'; el.style.display = ''; }
      if (legacyExposure) renderer.toneMappingExposure = BASE_EXPOSURE * 0.15;
    },

    reset() {
      screenFade = 0;
      selfEmission = 1;
      hardHidden = false;
      if (hasNativeHidden) { try { device.setHardHidden(false); } catch (e) { /* 忽略 */ } }
      if (hasNativeScreen) device.setScreenFade(0);
      if (hasNativeEmit) device.setSelfEmission(1);
      if (legacyExposure) renderer.toneMappingExposure = BASE_EXPOSURE;
      if (cover && cover.parentNode) cover.parentNode.removeChild(cover);
      cover = null;
    },

    snapshot() {
      return {
        screenFade: +screenFade.toFixed(3),
        selfEmission: +selfEmission.toFixed(3),
        hardHidden: !!hardHidden,
        native: hasNativeScreen && hasNativeEmit,
        nativeHidden: hasNativeHidden,
        hasScreenApi: hasNativeScreen,
        hasEmissionApi: hasNativeEmit,
        legacyCover: !!cover,
        calls,
      };
    },
  };
}

// ---------------- Outro
const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class Outro {
  constructor({
    phone = null, device = null, post = null, screenUI = null, screen = null,
    port = null, params = null, now = null,
  } = {}) {
    // 兼容两种装配：phone 直接是 device（旧 main.js），或 { device, screen } 捆绑（新 app/assemble.js）
    const bundle = phone && typeof phone === 'object' && (phone.device || phone.screen) ? phone : null;
    this.device = device || (bundle ? bundle.device : phone) || null;
    this.phone = this.device;                       // 旧字段名（测试/调试直接读）
    this.screenUI = screenUI || screen || (bundle ? bundle.screen : null) || null;
    this.port = port || null;                       // 新架构：PostPort（seq 唯一持有者，契约 §11.4）
    this._params = params || null;
    this.post = post || null;
    this.finale = applyPhoneFinale(this.device, this.screenUI);
    this._now = typeof now === 'function' ? now : nowMs;

    this.t = -1;              // <0 = 未开始
    this.done = false;
    this.fast = false;
    this.mode = null;         // null | 'embedded' | 'url' | 'ended'
    this.nextUrl = null;
    this.sent = 0;
    this.error = null;
    this.tl = { ...T_NORMAL };
    this._fromScreen = 1;
    this._fromEmission = 0.15;
    this._base = null;
    this._startAt = 0;
    this._origExposure = post && Number.isFinite(post.exposureScale) ? post.exposureScale : 1;
    this._origSat = post && Number.isFinite(post.satScale) ? post.satScale : 1.02;
  }

  get started() { return this.t >= 0; }

  /**
   * 开始黑场。幂等：已开始（t>=0）返回 false。
   * @param {string|null} nextUrl standalone 跳转地址（null 时从 ?next= / __ACT1_END_URL 解析）
   * @param {{fast?:boolean,screenFade?:number,selfEmission?:number}} opts
   *        fast：绊倒直坠专用；screenFade/selfEmission：trip 硬切时已到达的手机状态（交接起点）
   */
  start(nextUrl, opts = {}) {
    if (this.t >= 0) return false;
    this.fast = !!opts.fast;
    this.tl = this.fast ? { ...T_FAST } : { ...T_NORMAL };
    this._fromScreen = clamp01(finite(opts.screenFade, 1));
    this._fromEmission = clamp01(finite(opts.selfEmission, 0.15));
    this.nextUrl = nextUrl || this._resolveNextUrl();
    this._base = this.post ? {
      fade: this.post.fade,
      fadeLock: this.post.fadeLock,
    } : null;
    this.t = 0;
    this._startAt = this._now();
    if (this.post) this.post.fadeLock = true;
    return true;
  }

  update(dt) { // eslint-disable-line no-unused-vars —— 时间用真实时钟，dt 只为调用点兼容
    if (this.t < 0 || this.done) return;
    this.t = Math.max(0, (this._now() - this._startAt) / 1000);
    try {
      this._apply(this.t);
    } catch (e) {
      // 黑场任何异常都不能卡住交接：记下来，继续按时间轴走
      this.error = String(e && e.message ? e.message : e);
    }
    if (this.t >= this.tl.end) this._finish();
  }

  _apply(t) {
    const tl = this.tl;
    const f = this.finale;

    // ① 屏幕内容先黑（0 正常 → 1 全黑）
    const screen = this.fast
      ? this._fromScreen
      : clamp01(t / tl.screen);
    f.setScreenFade(screen);

    // ② 机身失去自发光，只剩轮廓（1 正常 → 0 剪影）
    const kPhone = clamp01((t - tl.phoneStart) / tl.phone);
    const emission = this.fast
      ? this._fromEmission * (1 - kPhone)
      : 1 - 0.85 * kPhone;
    f.setSelfEmission(emission);

    // ③ 场景熄灯：整体渐隐（fade 的唯一写者）+ 曝光/饱和下压；fast 已由 trip 交付黑场，不动曝光
    if (!this.post) return;
    const kScene = clamp01((t - tl.sceneStart) / tl.scene);
    this.post.fade = 1 - kScene;
    this.post.fadeLock = true;
    if (!this.fast) {
      this.post.exposureScale = this._origExposure * (1 - 0.55 * kScene);
      this.post.satScale = this._origSat * (1 - 0.45 * kScene);
    }
  }

  _finish() {
    if (this.done) return;
    this.done = true;
    if (this.post) {
      this.post.fade = 0;
      this.post.fadeLock = true;
    }
    try {
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent('act1:end'));
      }
    } catch (e) { /* 事件只是可选通知 */ }

    // 契约 §11.4：embedded 只发这一条；payload 每次新建，防止被宿主改写
    //   新架构：经 App 的 PostPort（唯一 seq 持有者，信封含 act/seq）；
    //   旧装配：直接 window.parent.postMessage（信封形状与 PostPort 一致）。
    const payload = { ...TRANSITION.payload };
    if (this.port && typeof this.port.transition === 'function') {
      let ok = false;
      try { ok = !!this.port.transition(payload); } catch (e) { this.error = String(e && e.message ? e.message : e); }
      if (ok) {
        this.mode = 'embedded';
        this.sent++;
        return;
      }
      // port 无 target（standalone）或投递失败 → 继续走本地兜底
    }
    if (isEmbedded()) {
      this.mode = 'embedded';
      try {
        window.parent.postMessage(buildTransitionMessage(), '*');
        this.sent++;
        return;
      } catch (e) {
        this.error = String(e && e.message ? e.message : e);
        // 发不出去时退回 standalone 兜底，绝不软锁
      }
    }

    if (this.nextUrl) {
      this.mode = 'url';
      try {
        if (typeof location !== 'undefined') location.href = this.nextUrl;
      } catch (e) { this.error = String(e && e.message ? e.message : e); }
      return;
    }

    // 没有下一幕：全黑停留（page.html 的 .act1-ended 提供"第一幕·完"残影）
    this.mode = 'ended';
    try {
      if (typeof document !== 'undefined' && document.body) document.body.classList.add('act1-ended');
    } catch (e) { /* ignore */ }
  }

  _resolveNextUrl() {
    let url = null;
    try {
      if (this._params && typeof this._params.get === 'function') url = this._params.get('next');
    } catch (e) { url = null; }
    try {
      if (!url && typeof location !== 'undefined' && location.search) {
        url = new URLSearchParams(location.search).get('next');
      }
    } catch (e) { url = null; }
    if (!url && typeof window !== 'undefined' && window.__ACT1_END_URL) url = window.__ACT1_END_URL;
    return url || null;
  }

  /** 测试/重播：把黑场与 post/手机状态恢复到开始前（可重复 start） */
  reset() {
    this.finale.reset();
    if (this.post) {
      if (this._base) {
        this.post.fade = finite(this._base.fade, 1);
        this.post.fadeLock = !!this._base.fadeLock;
      }
      // 曝光/饱和恢复到**构造时**的基准（不是 start 时刻：trip 可能已把它们压暗，S-06 同类陷阱）
      if (Number.isFinite(this._origExposure)) this.post.exposureScale = this._origExposure;
      if (Number.isFinite(this._origSat)) this.post.satScale = this._origSat;
    }
    this.t = -1;
    this.done = false;
    this.fast = false;
    this.mode = null;
    this.nextUrl = null;
    this.sent = 0;
    this.error = null;
    this.tl = { ...T_NORMAL };
    this._base = null;
    this._startAt = 0;
  }

  /** 可序列化快照（测试断言用） */
  snapshot() {
    return {
      started: this.started,
      done: !!this.done,
      t: +Math.max(0, this.t).toFixed(3),
      fast: this.fast,
      mode: this.mode,
      nextUrl: this.nextUrl,
      sent: this.sent,
      embedded: this.port ? !!this.port.embedded : isEmbedded(),
      hasPort: !!this.port,
      hasDevice: !!this.device,
      timeline: { ...this.tl },
      post: this.post ? {
        fade: +finite(this.post.fade, 0).toFixed(3),
        fadeLock: !!this.post.fadeLock,
        exposureScale: Number.isFinite(this.post.exposureScale) ? +this.post.exposureScale.toFixed(4) : null,
        satScale: Number.isFinite(this.post.satScale) ? +this.post.satScale.toFixed(4) : null,
      } : null,
      phone: this.finale.snapshot(),
      error: this.error,
    };
  }
}
