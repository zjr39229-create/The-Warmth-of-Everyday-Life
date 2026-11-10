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
  }

  get started() {
    return this.t >= 0;
  }

  start(nextUrl) {
    if (this.t >= 0) return;
    this.t = 0;
    this.nextUrl = nextUrl || null;
    this.post.fadeLock = true;
  }

  update(dt) {
    if (this.t < 0 || this.done) return;
    this.t += dt;
    const t = this.t;
    const cl = (v) => Math.min(1, Math.max(0, v));

    // 1) 屏幕内容黑掉
    if (this.screenUI) this.screenUI.el.style.opacity = String(1 - cl(t / T_SCREEN));

    // 2) 手机本体失去自发光，只剩轮廓
    if (this.phone) {
      this.phone.renderer.toneMappingExposure = 1.05 * (1 - 0.85 * cl((t - T_PHONE_START) / T_PHONE));
    }

    // 3) 场景熄灯：整体压暗 + 曝光下降 + 掉饱和，比单纯乘 0 更像"灯灭了"
    const k3 = cl((t - T_SCENE_START) / T_SCENE);
    this.post.fade = 1 - k3;
    this.post.exposureScale = this._origExposure * (1 - 0.55 * k3);
    this.post.satScale = this._origSat * (1 - 0.45 * k3);

    if (t >= T_END) this._finish();
  }

  _finish() {
    this.done = true;
    this.post.fade = 0;
    window.dispatchEvent(new CustomEvent('act1:end'));
    if (this.nextUrl) {
      location.href = this.nextUrl;
    } else {
      // 没有配置下一幕时，停在全黑，等宿主页面接管
      document.body.classList.add('act1-ended');
    }
  }
}
