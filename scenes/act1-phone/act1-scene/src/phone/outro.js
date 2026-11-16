// 第一幕结束的黑场转场。
//
// 顺序是有意的：
//   手机屏幕先黑 → 手机本体变成不发光的剪影 → 场景熄灯 → 交接给第二幕。
// 如果反过来（场景先黑、手机后黑），玩家会觉得手机是个外挂 UI；
// 手机先黑、世界后黑，才是"世界熄灯了，而我还拿着它"。

const T_SCREEN = 0.45; // 屏幕内容黑掉
const T_PHONE_START = 0.5;
const T_PHONE = 0.9; // 手机本体降到剪影
const T_SCENE_START = 0.5;
const T_SCENE = 1.4; // 场景熄灯
const T_END = 2.4; // 交接

// 绊倒 → 直坠之后用"快黑场"：摔下去不能慢慢熄灯，要在 0.9 秒内切黑。
const FAST = {
  screen: 0.18, phoneStart: 0.12, phone: 0.45, sceneStart: 0.1, scene: 0.55, end: 0.9,
};

export class Outro {
  constructor({ phone, post, screenUI }) {
    this.phone = phone;
    this.post = post;
    this.screenUI = screenUI;
    this.t = -1;
    this.done = false;
    this.nextUrl = null;
    this._origExposure = post.exposureScale;
    this._origSat = post.satScale ?? 1.02;
    this.tl = { screen: T_SCREEN, phoneStart: T_PHONE_START, phone: T_PHONE, sceneStart: T_SCENE_START, scene: T_SCENE, end: T_END };
  }

  get started() {
    return this.t >= 0;
  }

  /**
   * opts.fast：绊倒直坠专用的快黑场（0.9s）。
   * 不传时完全保持原来的 2.4s 黑场（正常电量耗尽的收尾）。
   */
  start(nextUrl, opts = {}) {
    if (this.t >= 0) return;
    this.tl = opts.fast ? { ...FAST } : { screen: T_SCREEN, phoneStart: T_PHONE_START, phone: T_PHONE, sceneStart: T_SCENE_START, scene: T_SCENE, end: T_END };
    this.t = 0;
    this._startAt = performance.now();
    this.nextUrl = nextUrl || null;
    this.post.fadeLock = true;
  }

  update(dt) {
    if (this.t < 0 || this.done) return;
    // ★ 用真实时间推进：低帧率下（无头 0.5fps）用累加 dt 会把 0.9 秒的快黑场拖成十几秒，
    //   摔下去"切黑不够快"就会暴露成 bug。memory 第 13 节同款教训。
    this.t = (performance.now() - this._startAt) / 1000;
    const t = this.t;
    const cl = (v) => Math.min(1, Math.max(0, v));

    // 1) 屏幕内容黑掉
    if (this.screenUI) this.screenUI.el.style.opacity = String(1 - cl(t / this.tl.screen));

    // 2) 手机本体失去自发光，只剩轮廓
    if (this.phone) {
      this.phone.renderer.toneMappingExposure = 1.05 * (1 - 0.85 * cl((t - this.tl.phoneStart) / this.tl.phone));
    }

    // 3) 场景熄灯：整体压暗 + 曝光下降 + 掉饱和，比单纯乘 0 更像"灯灭了"
    const k3 = cl((t - this.tl.sceneStart) / this.tl.scene);
    this.post.fade = 1 - k3;
    this.post.exposureScale = this._origExposure * (1 - 0.55 * k3);
    this.post.satScale = this._origSat * (1 - 0.45 * k3);

    if (t >= this.tl.end) this._finish();
  }

  _finish() {
    this.done = true;
    this.post.fade = 0;
    window.dispatchEvent(new CustomEvent('act1:end'));

    // ★ 缝合契约 §4：嵌在外壳 iframe 里时，用 postMessage 通知外壳"该转场了"，
    //   由外壳起黑场、在黑场里加载/切换第二幕（全程无加载条）。
    //   独立双击 index.html 时（没有 parent）保留原来的 URL 跳转作为兜底。
    const embedded = !!(window.parent && window.parent !== window);
    if (embedded) {
      const nextAct = this.nextUrl && /act3/i.test(this.nextUrl) ? 'act3' : 'act2';
      try {
        window.parent.postMessage({
          v: 1,
          type: 'transition',
          act: 'act1',
          payload: { to: 'black', duration: 1.8, hold: 1200, next: nextAct },
        }, '*');
        return;
      } catch (e) {
        console.warn('[outro] postMessage failed, fallback to url', e);
      }
    }

    if (this.nextUrl) {
      location.href = this.nextUrl;
    } else {
      // 没有配置下一幕时，停在全黑，等宿主页面接管
      document.body.classList.add('act1-ended');
    }
  }
}
