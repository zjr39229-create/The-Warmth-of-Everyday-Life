// shell/interact.js —— 第二幕交互桥（act2 `window.__interact`，同源直调）
//
// act2-visual 的接口（v1）：
//   const it = window.__interact;                       // boot 后才有，需要轮询
//   it.anchors()                                        // [{id,label,worldPos,screenPos:{x,y,z,visible}}]
//   it.highlight(id, true/false)                        // 可交互物白 outline（enabled=false 时为 no-op）
//   it.clearHighlights() / it.highlight(null,false)     // 全清，返回被清 id
//   it.activate()                                       // 等价 E 键（外壳 v1 不接管）
//   iframe.contentWindow 上的 'act2-focus' 事件         // detail={id,label}，id=null 表示离开
//
// 外壳职责：
//   · 轮询 __interact 出现（不要假设和 iframe load 同时可用）；
//   · 缓存 anchors 的屏幕坐标（CSS px），供光球吸附 / 字幕定位；
//   · 聚焦变化回调给外壳字幕层（宋体）；
//   · 吸附时成对调 highlight，离开/切幕时 clearHighlights，避免 outline 残留。
//
// 注意：全部逻辑只在**外壳侧**，不改 scenes/**。

export class InteractBridge {
  constructor({ log = () => {}, onAnchors = null, onFocus = null, onCamera = null } = {}) {
    this.log = log;
    this.onAnchors = onAnchors;
    this.onFocus = onFocus;
    this.onCamera = onCamera;
    this.iframe = null;
    this.win = null;
    this.it = null;
    this.ready = false;
    this.timedOut = false;
    this.anchorsList = [];
    this.anchorMap = new Map();
    this.focus = null;
    this.highlighted = new Set();
    this.cameraActive = false;
    this._pollTimer = null;
    this._anchorTimer = null;
    this._focusHandler = null;
    this._cameraHandlers = null;
    this._stopped = false;
  }

  /** 轮询到 __interact 为止；返回是否成功 */
  async start(iframe, { pollMs = 200, timeout = 12000, anchorPollMs = 500 } = {}) {
    this.stop();
    this._stopped = false;
    this.iframe = iframe;
    try {
      this.win = iframe.contentWindow;
    } catch (e) {
      this.log('[interact] 拿不到 contentWindow: ' + e);
      this.timedOut = true;
      return false;
    }
    const t0 = performance.now();
    while (!this._stopped && performance.now() - t0 < timeout) {
      try {
        const it = this.win.__interact;
        if (it && typeof it.anchors === 'function') {
          this.it = it;
          this.ready = true;
          this._focusHandler = (e) => {
            const detail = (e && e.detail) || null;
            this.focus = detail;
            if (this.onFocus) this.onFocus(detail);
          };
          this.win.addEventListener('act2-focus', this._focusHandler);
          // 相机页事件（act2-whiteout / camera-exit 等）：同源直听
          this._cameraHandlers = {};
          for (const name of ['act2-camera-enter', 'act2-shot', 'act2-whiteout', 'act2-camera-exit', 'act2-charge-ready']) {
            const fn = (e) => {
              const detail = (e && e.detail) || {};
              if (name === 'act2-camera-enter') this.cameraActive = true;
              if (name === 'act2-camera-exit') this.cameraActive = false;
              if (this.onCamera) this.onCamera(name.replace(/^act2-/, ''), detail);
            };
            this._cameraHandlers[name] = fn;
            this.win.addEventListener(name, fn);
          }
          this.refreshAnchors();
          this._resyncCamera();
          this._anchorTimer = setInterval(() => this.refreshAnchors(), anchorPollMs);
          this.log(`[interact] act2 __interact 已就绪（${Math.round(performance.now() - t0)}ms）`);
          return true;
        }
      } catch (e) {
        /* 跨文档瞬间/刷新中，继续轮询 */
      }
      await new Promise((r) => setTimeout(r, pollMs));
    }
    if (!this._stopped) {
      this.timedOut = true;
      this.log('[interact] __interact 轮询超时，保留场景自带 prompt');
    }
    return false;
  }

  refreshAnchors() {
    if (!this.it) return [];
    try {
      // act2 与外壳 viewport 相同，anchors() 默认取 innerWidth/innerHeight；不传参最稳
      const list = this.it.anchors() || [];
      this.anchorsList = list;
      this.anchorMap.clear();
      for (const a of list) {
        if (!a || !a.id || !a.screenPos) continue;
        if (a.screenPos.visible === false) continue;
        this.anchorMap.set(a.id, { ...a, x: a.screenPos.x, y: a.screenPos.y });
      }
      if (this.onAnchors) this.onAnchors(this.anchorsList, this.anchorMap);
      // 相机取景框随手机呼吸摆动：同一次轮询里刷新 screenRect（±3px）
      if (this.cameraActive) this.refreshCameraRect();
    } catch (e) {
      this.log('[interact] anchors() 失败: ' + e);
    }
    return this.anchorsList;
  }

  /** 从 act2 的 __act2.camera.screenRect(view) 读最新取景矩形（CSS px） */
  refreshCameraRect() {
    if (!this.win) return null;
    try {
      const cam = this.win.__act2 && this.win.__act2.camera;
      if (!cam) return null;
      // 只在真正的 camera 状态读：picking 过渡里的 screenRect 是中间值（aspect 会畸变）
      if (cam.state != null && cam.state !== 'camera') return null;
      const r = typeof cam.screenRect === 'function' ? cam.screenRect(this.win.__act2.view) : null;
      if (!r || !(r.w > 0) || !(r.h > 0)) return null;
      const detail = {
        screenRect: { x: r.x, y: r.y, w: r.w, h: r.h },
        aspect: r.w / r.h,
        cornerRadius: r.cornerRadius || cam.cornerRadius || 0,
      };
      if (this.onCamera) this.onCamera('camera-rect', detail);
      return detail;
    } catch (e) {
      return null;
    }
  }

  /** 若 act2 在 bridge 就绪前就已经进了 camera 状态（预载时提前 0.9s enter），补发一次 enter */
  _resyncCamera() {
    if (!this.win) return false;
    try {
      const cam = this.win.__act2 && this.win.__act2.camera;
      if (!cam || cam.state !== 'camera') return false;
      const detail = this.refreshCameraRect();
      if (!detail) return false;
      this.cameraActive = true;
      if (this.onCamera) this.onCamera('camera-enter', detail);
      return true;
    } catch (e) {
      return false;
    }
  }

  anchor(id) {
    return this.anchorMap.get(id) || null;
  }

  ids() {
    return [...this.anchorMap.keys()];
  }

  highlight(id, on = true) {
    if (!this.it) return false;
    try {
      const ok = !!this.it.highlight(id, !!on);
      if (ok) {
        if (on) this.highlighted.add(id);
        else this.highlighted.delete(id);
      }
      return ok;
    } catch (e) {
      this.log('[interact] highlight 失败: ' + e);
      return false;
    }
  }

  clearHighlights() {
    if (!this.it) return [];
    try {
      if (typeof this.it.clearHighlights === 'function') {
        const cleared = this.it.clearHighlights() || [];
        this.highlighted.clear();
        return cleared;
      }
      let ok = false;
      try {
        ok = !!this.it.highlight(null, false);
      } catch (e) {
        /* 老版本没有全清入口 */
      }
      if (!ok) for (const id of [...this.highlighted]) this.highlight(id, false);
      const cleared = [...this.highlighted];
      this.highlighted.clear();
      return cleared;
    } catch (e) {
      this.log('[interact] clearHighlights 失败: ' + e);
      return [];
    }
  }

  activate() {
    if (!this.it) return false;
    try {
      return !!this.it.activate();
    } catch (e) {
      return false;
    }
  }

  stop() {
    this._stopped = true;
    if (this._anchorTimer) {
      clearInterval(this._anchorTimer);
      this._anchorTimer = null;
    }
    if (this.win && this._focusHandler) {
      try {
        this.win.removeEventListener('act2-focus', this._focusHandler);
      } catch (e) {
        /* ignore */
      }
    }
    this._focusHandler = null;
    if (this.win && this._cameraHandlers) {
      for (const [name, fn] of Object.entries(this._cameraHandlers)) {
        try {
          this.win.removeEventListener(name, fn);
        } catch (e) {
          /* ignore */
        }
      }
    }
    this._cameraHandlers = null;
    if (this.ready) {
      try {
        this.clearHighlights();
      } catch (e) {
        /* ignore */
      }
    }
    this.ready = false;
    this.it = null;
    this.focus = null;
    this.highlighted.clear();
  }

  state() {
    return {
      ready: this.ready,
      timedOut: this.timedOut,
      ids: this.ids(),
      focus: this.focus,
      highlighted: [...this.highlighted],
      anchors: this.anchorsList.map((a) => ({
        id: a.id,
        label: a.label,
        x: a.screenPos ? +a.screenPos.x.toFixed(1) : null,
        y: a.screenPos ? +a.screenPos.y.toFixed(1) : null,
        visible: a.screenPos ? a.screenPos.visible !== false : false,
      })),
    };
  }
}
