// 第一幕 · 唯一组合根 App（契约 §2 / §11 / §15.6）
//
// 职责（且仅此）：
//   1. **唯一组合根**：调用 assemble.createParts() 装配全部模块；任何其它文件不得 new 主子系统；
//   2. **唯一 rAF**：整个第一幕只有这一条 requestAnimationFrame 链；每帧严格按契约 §2 的顺序推进；
//   3. **异常隔离**：每个子系统调用点独立 try/catch —— 任何模块抛异常都不得中断 rAF，
//      只累加 errorCount/errors[name]，首错打印一次（避免每帧刷屏）；
//   4. **生命周期**：preload/activate/pause 消息（§11.2）+ `?preload=1` / `?autoplay=1` /
//      页面可见性暂停；`#start.show` / `#boot` / `#enterBtn` / `#view` / `#phone` / `#act-subs` /
//      `#act1-ring` 的 DOM 契约（§11.1；#start/#boot 的状态类名由 ui.js 唯一写）；
//   5. **测试钩子**：window.__TEST（§10，含全部兼容别名由 testapi.js 提供）+ window.__READY；
//   6. resize / snapshot() / dispose()。
//
// 不变量：
//   · 每帧必须收敛的量（boot 看门狗/性能统计/帧计数）在任何 early-return 之前更新；
//   · 唯一时间裁决点是 director.update（时钟在它内部推进；director 缺失时才由 App 直接 clock.update）；
//   · 暂停/页面隐藏只停"时间推进"，**绝不销毁 WebGL**（不 display:none canvas、不重建 renderer）；
//   · 热路径零 new：每帧不创建对象/闭包（try/catch 内联、性能环形缓冲复用）。
//
// 调试开关（URL）：?preload=1 预载冻结 t=0；?autoplay=1 跳过启动层；?debug=1 调试面板/出站日志；
//   ?dpr= 转交手机层（手机 RT 上限）；?sun=manual、?phone=0、?screen=0 等仍由各模块自行读取。

import { PHASE, Lifecycle } from './lifecycle.js';
import { PostPort, ShellMessageRouter } from './msg.js';
import { SPAWN, resetPlayerPose, assemblyStatus, PENDING_MODULES } from './meta.js';
import { createTestApi, NARRATIVE_STATE } from './testapi.js';
import { bumpShake } from '../show/camera.js';
import { LookMeter, blendedFocusMeters, DOF_PROBE } from './dofFocus.js';

const DEFAULT_DPR = 0; // 0 = 不干预（沿用设备 DPR；手机层自己读 ?dpr=）

export class App {
  /**
   * @param {object} opts
   * @param {HTMLCanvasElement} opts.canvas  #view（主 WebGL 画布；绝不能被 display:none）
   * @param {URLSearchParams} [opts.params]
   * @param {Function} [opts.partsFactory] 接线表（默认懒加载 assemble.createParts；纯 node 单测注入 fake）
   * @param {Window} [opts.win]
   * @param {Document} [opts.doc]
   */
  constructor({ canvas = null, params = null, partsFactory = null, win = null, doc = null } = {}) {
    this.win = win || (typeof window !== 'undefined' ? window : null);
    this.doc = doc || (typeof document !== 'undefined' ? document : null);
    this.canvas = canvas || this._el('view');
    this.params = params || this._parseParams();

    this._partsFactory = partsFactory;
    this.parts = null;
    this.port = new PostPort({
      target: PostPort.resolveTarget(this.win),
      debug: this.params.get('debug') === '1',
    });
    this.router = new ShellMessageRouter({
      onPreload: (payload) => this.onPreload('shell'),
      onActivate: (payload) => this.onActivate('shell'),
      onPause: (payload) => this.onPause('shell'),
      onResume: (payload) => this.onResume('shell'),
      onMute: (payload) => this.onMute(payload),
      onSeek: (payload) => this.onSeek(payload),
    });

    this.lifecycle = new Lifecycle({
      autoplay: this.params.get('autoplay') === '1',
      hooks: {
        onReset: (reason) => this._onReset(reason),
        onBegin: (reason) => this._onBegin(reason),
        onPause: (reason) => this._onPause(reason),
        onResume: (reason) => this._onResume(reason),
        onDispose: (reason) => this._onDispose(reason),
      },
    });

    // 运行状态
    this.frames = 0;
    this._presentationDt = 0;
    this._nextFallFrame = null;
    this._fallLightPosition = { x: 0, y: 0, z: 0 };
    this.fps = 0;
    this.avgMs = 0;
    this.cpuMs = 0; // rAF 回调内 CPU 成本（EMA，ms）
    this.time = 0;                 // 真实时间累加（秒，仅用于噪声/调试，不参与剧情）
    this.errorCount = 0;
    this.errors = null;            // { stepName: count }
    this.pageErrors = [];          // 全局 uncaught error 消息（字符串）
    this.contextLoss = 0;          // webglcontextlost 次数（必须 0）
    this.booted = false;
    this.started = false;          // 是否已 start()（装配完成）
    this.disposed = false;
    this.dpr = Number(this.params.get('dpr')) || DEFAULT_DPR;
    this.preloadMode = this.params.get('preload') === '1';
    this.autoplay = this.params.get('autoplay') === '1';

    this._lastNow = 0;
    this._bootStart = 0;
    this._bootHiddenPromise = null;
    this._sceneWarmState = 'idle';
    this._lightTick = 0;
    this._lastChunkCount = -1;
    this._tripActive = false;
    this._hidden = false;
    this._rafId = 0;
    this._testApi = null;
    this._listeners = [];          // [ [target, type, fn] ]，dispose 时统一解绑

    // 碰撞事件日志（第二轮：撞墙/撞边/台阶/落地的取证面；最近 32 条，供 __TEST.bumpLog）
    this.bumpLog = [];
    this._bumpSeq = 0;
    // post finale 转发状态（{p, black}；render-visual 接口缺失时完全 no-op）
    this._finale = { p: 0, black: false };
    // R14：收尾 2s 固定 + 3s 渐隐（trip 全黑后由 app 计黑场时长；render 的 post HUD 用）
    this._blackT = 0;
    this._blackWas = false;
    // R15：自动对焦距离源（真实前方距离 10–15Hz 节流；手机抬起时代码会跳过强算）
    this._lookMeter = new LookMeter();
    this._lookMeters = DOF_PROBE.fallback;
    this._dofFocus = { lookMeters: DOF_PROBE.fallback, phoneMeters: null, phoneK: 0, dofStrength: 0.005, api: null };
    // R14：消息到达 ripple（post.setMessagePulse；render 接口缺失时 no-op）
    this._msgPulse = null;
    this._msgPulseUnsub = null;
    this._msgPulseCooldown = 0;
    this._lastMessagePulseId = 0;   // phone-control：id 变化 = 一次新消息（不用 app 重复判定）

    // 性能环形缓冲（零分配）
    this._perf = {
      ring: new Float32Array(120),
      idx: 0,
      count: 0,
      avgMs: 0,
      fps: 0,
      reset() { this.idx = 0; this.count = 0; this.avgMs = 0; this.fps = 0; },
    };
  }

  // ================================================================ 生命周期入口
  /** 装配所有模块 + 挂监听 + 开唯一 rAF。幂等。 */
  start() {
    if (this.started || this.disposed) return this;
    this.started = true;
    this._bootStart = nowMs();

    // 0) 全局错误捕获（越早越好；pageerror 门禁依赖它区分"模块异常被隔离"与"未捕获错误"）
    this._onWindowError = (ev) => {
      const msg = ev && (ev.message || (ev.error && ev.error.message) || 'unknown error');
      if (this.pageErrors.length < 64) this.pageErrors.push(String(msg));
    };
    this._onUnhandled = (ev) => {
      const r = ev && ev.reason;
      if (this.pageErrors.length < 64) this.pageErrors.push('unhandledrejection: ' + String(r && r.message ? r.message : r));
    };
    this._listen(this.win, 'error', this._onWindowError);
    this._listen(this.win, 'unhandledrejection', this._onUnhandled);

    // 1) 装配（异常隔离：装配失败也继续渲染兜底帧，不是白屏）
    if (typeof this._partsFactory !== 'function') {
      this._countError('assemble', new Error('partsFactory missing'));
    }
    if (typeof this._partsFactory === 'function') try {
      this.parts = this._partsFactory({
        canvas: this.canvas,
        params: this.params,
        doc: this.doc,
        win: this.win,
        port: this.port,
      });
    } catch (e) {
      this.parts = null;
      this._countError('assemble', e);
    }

    // 2) 模块级接线（不产生状态，只挂回调）
    this._wireParts();

    // 3) DOM 契约 + 监听
    this._wireDom();

    // 4) 测试钩子 + 就绪标志（先于第一帧：外壳探针/脚本可能在任何时刻轮询）
    const api = this.testApi();
    if (this.win) {
      try { this.win.__TEST = api; } catch (e) { /* 环境不允许时忽略 */ }
      try { this.win.__READY = true; } catch (e) { /* noop */ }
    }
    if (this.win) this.router.attach(this.win);

    // 5) 唯一 rAF
    this._lastNow = nowMs();
    this._schedule();
    return this;
  }

  /** @returns {object|undefined} window.__TEST */
  testApi() {
    if (this._testApi) return this._testApi;
    const parts = this.parts || {};
    this._testApi = createTestApi({
      parts: {
        ...parts,
        cfg: { chunk: 24, floorH: 4.2 },
        sky: parts.sky || null,
      },
      hooks: {
        getFrames: () => this.frames,
        getPageErrors: () => this.pageErrors,
        getContextLost: () => this.contextLoss,
        getPerf: () => this.getPerf(),
        getAppSnapshot: () => this.snapshot(),
        booted: () => this.booted,
        hideUI: () => this.hideUI(),
        showUI: () => this.showUI(),
        setQuality: (v) => this.setQuality(v),
        resetPerf: () => this._perf.reset(),
        getBumps: () => this.bumpLog,
        getFeel: () => (this.parts && this.parts.player && typeof this.parts.player.snapshotFeel === 'function'
          ? this.parts.player.snapshotFeel() : null),
        forceBump: (kind, intensity, nx, nz) => this._dispatchBumps([{
          kind: kind || 'wall', intensity: Number.isFinite(intensity) ? intensity : 0.6,
          normal: { x: Number.isFinite(nx) ? nx : -1, z: Number.isFinite(nz) ? nz : 0 }, t: 0,
        }]),
      },
    });
    return this._testApi;
  }

  // ================================================================ 帧循环
  _schedule() {
    if (this.disposed) return;
    const raf = this.win && typeof this.win.requestAnimationFrame === 'function'
      ? this.win.requestAnimationFrame.bind(this.win)
      : null;
    if (raf) this._rafId = raf((now) => this.tick(now));
    else if (typeof setTimeout === 'function') this._rafId = setTimeout(() => this.tick(nowMs()), 16);
  }

  /** 唯一 rAF 回调。无论内部发生什么，都必须继续调度下一帧。 */
  tick(now) {
    if (this.disposed) return;
    const t0 = nowMs();
    try {
      this._tickBody(now);
    } catch (e) {
      this._countError('tick', e);
    } finally {
      // CPU tick 成本（QA 口径：>6ms 要报）；EMA 平滑，避免抖动
      const spent = nowMs() - t0;
      this.cpuMs = this.cpuMs ? this.cpuMs + (spent - this.cpuMs) * 0.05 : spent;
      this._schedule();
    }
  }

  /** 一帧：契约 §2 的严格顺序（异常隔离，每步独立） */
  _tickBody(now) {
    const nowMsValue = Number.isFinite(now) ? now : nowMs();
    let dt = (nowMsValue - this._lastNow) / 1000;
    this._lastNow = nowMsValue;
    if (!Number.isFinite(dt) || dt < 0) dt = 0;
    const frameMs = dt * 1000;
    if (dt > 0.1) dt = 0.1;   // 契约 §2：clamp(0, 0.1)
    this.time += dt;
    this.frames++;

    // 0) 每帧必须收敛的量：boot 看门狗 / 性能统计（必须在任何 early-return 之前）
    if (!this._hidden) this._pushFrameTime(frameMs);
    this._bootWatchdog(nowMsValue);

    const p = this.parts;
    if (!p) return;
    if (this._hidden) return;

    // 外壳暂停仍保留渲染，供既有遮罩/淡入协议使用。
    if (this._renderOnly()) {
      this._renderOnlyFrame(dt);
      return;
    }

    // 1) clock.update(now) —— 纯推进；时间唯一控制器（director.update 内部也会推进，幂等）
    if (p.clock && typeof p.clock.update === 'function') {
      try { p.clock.update(nowMsValue, dt); } catch (e) { this._countError('clock', e); }
    }

    // 2) phoneControl.preUpdate(dt) → camShare（鼠标拆分的唯一发生点）
    let share = null;
    if (p.control && typeof p.control.preUpdate === 'function') {
      try { share = p.control.preUpdate(dt); } catch (e) { this._countError('control.preUpdate', e); }
    }

    // 3) player.update(dt, input, share) —— 只做物理与基础视角（鼠标残量消费）
    if (p.player && typeof p.player.update === 'function') {
      try { p.player.update(dt, p.input, share); } catch (e) { this._countError('player.update', e); }
    }

    // 3b) 碰撞事件（撞墙/撞边/上台阶/落地/贴墙）→ cameraFX.bump + phone.shake + audio cue
    //     放在 player.update 之后、camera.update 之前：本帧的 bump 立刻参与镜头/手机包络。
    if (p.player && typeof p.player.takeBumps === 'function') {
      try { this._dispatchBumps(p.player.takeBumps()); } catch (e) { this._countError('player.bumps', e); }
      if (typeof p.player.clearBumps === 'function') p.player.clearBumps();
    }

    // 4) phoneControl.postUpdate(dt, player) —— pitch→phoneIn/姿态/清晰度/DOF（唯一写入口）
    if (p.control && typeof p.control.postUpdate === 'function') {
      try { p.control.postUpdate(dt, p.player); } catch (e) { this._countError('control.postUpdate', e); }
    }

    // 4b) R15 自动对焦：真实 lookMeters（10–15Hz 节流，world.segmentBlocked 步进+二分）
    //     → render 新接口 setAutoFocus/setDofFocus（防御调用，等 render 冻结签名）；
    //     旧 setDofBaseline 保持兼容（自带 mix），trip/cameraFX 的直写覆盖仍优先。
    this._updateDofFocus(dt);

    // 5) world.update(pos) —— 流式加载（预算内）
    if (p.trip?.state !== 'hold' && p.world && typeof p.world.update === 'function' && p.player) {
      try { p.world.update(p.player.pos.x, p.player.pos.y, p.player.pos.z); } catch (e) { this._countError('world.update', e); }
    }

    // R14：消息 ripple 订阅（只绑一次）
    if (!this._msgPulseBound) { this._msgPulseBound = true; this._bindMessagePulse(); }

    // 6) director.update(dt) —— 剧情/演出的唯一裁决点（消息/过场/env+post 曲线/摔倒判定）
    if (p.director && typeof p.director.update === 'function') {
      try { p.director.update(dt, nowMsValue); } catch (e) { this._countError('director.update', e); }
    }

    // 7) orb.update(dt, {player, clock})
    if (p.orb && typeof p.orb.update === 'function') {
      try { p.orb.update(dt, { player: p.player, camera: p.engine ? p.engine.camera : null, clock: p.clock }); } catch (e) { this._countError('orb.update', e); }
    }

    // 8) guidance.update(dt, {orb, path, player}) —— 唯一写灯入口
    //    ctx.orb：world-guidance 的 setOrb 兼容面（方向灯/路线读取）；ctx.path 为旧兼容字段。
    if (p.guidance && typeof p.guidance.update === 'function') {
      try {
        p.guidance.update(dt, { player: p.player, orb: p.orb || null, path: p.orb ? p.orb.path : null });
      } catch (e) { this._countError('guidance.update', e); }
    }

    // 8.5) R8：NPC 粒子参与环境光照（每帧 env.state → pedestrians.setLighting）
    if (p.pedestrians && typeof p.pedestrians.setLighting === 'function' && p.env && p.env.state) {
      try { p.pedestrians.setLighting(p.env.state); } catch (e) { this._countError('pedestrians.setLighting', e); }
    }

    // 9) pedestrians.update(dt, ctx) → 本帧撞击事件；交给 impact.trigger 编排（唯一演出编排点）
    if (p.pedestrians && typeof p.pedestrians.update === 'function') {
      let impacts = null;
      try {
        impacts = p.pedestrians.update(dt, {
          player: p.player, input: p.input, world: p.world,
          camera: p.engine ? p.engine.camera : null, clock: p.clock, messages: p.messages,
          t: p.clock ? p.clock.t : 0,
          paused: this.lifecycle.phase === PHASE.PAUSED,
          tripActive: this._tripActive,
          phase: p.director ? p.director.phase : 'run',
        });
      } catch (e) { this._countError('pedestrians.update', e); }
      if (impacts && impacts.length) this._dispatchImpacts(impacts);
    }

    // 10) impact.update(dt) —— 撞人编排的计时器（若该实现自带 update）
    if (p.impact && typeof p.impact.update === 'function') {
      try { p.impact.update(dt); } catch (e) { this._countError('impact.update', e); }
    }

    // 10b) 撞击 3D 世界空间文字：悬浮/漂浮/面向相机/淡出（scene 内渲染，参与 DOF/fog）
    if (p.impactText && typeof p.impactText.update === 'function') {
      try { p.impactText.update(dt, { camera: p.engine ? p.engine.camera : null }); }
      catch (e) { this._countError('impactText.update', e); }
    }

    // 11) camera：trip 接管标志每帧裁决（true 时 CameraFX 跳过撞击叠加），再叠撞人包络
    this._tripActive = !!(p.trip && p.trip.active);
    if (p.camera && typeof p.camera.setTripActive === 'function') {
      try { p.camera.setTripActive(this._tripActive); } catch (e) { this._countError('camera.setTripActive', e); }
    }
    if (p.camera && typeof p.camera.update === 'function') {
      try { p.camera.update(dt); } catch (e) { this._countError('camera.update', e); }
    }

    // 12) trip.update(dt) —— 若 trip.active：完全接管相机（最后一帧覆写）
    if (p.trip && typeof p.trip.update === 'function') {
      try { p.trip.update(dt); } catch (e) { this._countError('trip.update', e); }
    }

    // 12b) R4 接线：trip 超长坠落依赖的 fall 楼梯/竖井预热（world-guidance API，防御 no-op）
    this._updateFallPrep(dt);

    // 12b) post finale 曲线（render-visual 提供的可选接口：{p, black}）
    //      只做防御转发；trip/outro 内部对手机屏幕/机身的写入口保持不变（app 不双写）。
    this._updateFinale();

    // 12c) R14：电池 HUD（随电量；全黑后 2s 固定 + 3s 渐隐由 render 的 post HUD 完成）
    this._updateBatteryHud(dt);

    // 12d) R14：消息径向 ripple（所有消息，含 noise/story）
    this._updateMessagePulse(dt, nowMsValue);

    // 13) subtitles.update(dt) —— 用本帧最终相机投影
    if (p.subtitles && typeof p.subtitles.update === 'function') {
      try { p.subtitles.update(dt); } catch (e) { this._countError('subtitles.update', e); }
    }

    // 14) 手机渲染层（姿态/抖动/屏幕遮盖；只读 control 快照）
    if (p.phone) {
      const device = p.phone.device, screen = p.phone.screen;
      if (device && typeof device.update === 'function') {
        try { device.update(dt, { player: p.player, control: p.control, clock: p.clock, env: p.env }); } catch (e) { this._countError('device.update', e); }
      }
      void screen;
    }

    // 15) audio.update(dt, ctx) —— 失败静默降级（模块内部保证；App 再隔离一次）
    if (p.audio && typeof p.audio.update === 'function') {
      try { p.audio.update(dt, { clock: p.clock, player: p.player, world: p.world, orb: p.orb, phone: p.phone }); }
      catch (e) { this._countError('audio.update', e); }
    }

    // 16) 数码管钟（18:30 → 20:30，时间的纯函数）
    if (p.ledClock && typeof p.ledClock.update === 'function') {
      try { p.ledClock.update(dt); } catch (e) { this._countError('ledClock', e); }
    }

    // 17) 环境光/灯池/天空/尘埃（每 3 帧刷新一次灯池，不是每帧）
    if (p.trip?.state !== 'hold') this._updateEnvironment(dt);

    // 18) 渲染
    this._renderFrame(dt);

    // 19) 画质分级（唯一降级裁决点，用本帧耗时）
    if (p.quality && typeof p.quality.update === 'function') {
      try {
        p.quality.update(dt, {
          frameMs,
          calls: p.post && p.post.stats ? p.post.stats.calls : 0,
          triangles: p.post && p.post.stats ? p.post.stats.triangles : 0,
        });
      } catch (e) { this._countError('quality.update', e); }
    }

  }

  // ---------------------------------------------------------------- 帧内子步骤
  /** 撞人事件分发：impact 编排优先（Lead 2026-11-17 接口：逐条 trigger），否则降级为镜头包络 */
  _dispatchImpacts(impacts) {
    const p = this.parts;
    if (!p) return;
    const impact = p.impact;
    if (impact && typeof impact.trigger === 'function') {
      for (let i = 0; i < impacts.length; i++) {
        const ev = impacts[i] || {};
        try {
          impact.trigger({ anchor: ev.anchor || null, intensity: ev.intensity == null ? 1 : ev.intensity, pedId: ev.pedId == null ? ev.ped : null });
        } catch (e) { this._countError('impact.trigger', e); }
      }
      return;
    }
    if (impact && typeof impact.handle === 'function') {
      try { impact.handle(impacts); return; } catch (e) { this._countError('impact.handle', e); }
    }
    if (p.camera && typeof p.camera.impact === 'function') {
      const ev = impacts[0];
      try { p.camera.impact({ intensity: (ev && ev.intensity) || 1, anchor: (ev && ev.anchor) || null }); }
      catch (e) { this._countError('camera.impact', e); }
    }
  }

  /**
   * 碰撞事件分发（第二轮用户需求 9：撞墙/撞边/台阶/落地都要有镜头与手机的"质量感"反馈）。
   *   · cameraFX.bump(kind,intensity,normal)  —— actors-show 的方向性冲击包络（wall/ledge/stepUp/land）；
   *   · cameraFX.contact(intensity,normal)    —— 持续贴墙的低频接触 rumble（scrape，不重复起振）；
   *   · phone.device.shake(amp,dur)           —— 用 camera.bumpShake(kind,intensity) 的同一套数值，
   *                                              保证"相机抖多少、手机抖多少"一致；
   *   · audio.cue：落地用 'impact'（闷响），撞墙/撞边用 'touch'（只在中高强度时，避免刷屏）。
   * camfx.bump 尚未落地的老构建才降级用 impact 小包络（不伪造新实现）；异常全部隔离。
   */
  _dispatchBumps(bumps) {
    const p = this.parts;
    if (!p || !bumps || !bumps.length) return;
    const camfx = p.camera;
    const device = p.phone && p.phone.device;
    const audio = p.audio;
    for (let i = 0; i < bumps.length; i++) {
      const ev = bumps[i];
      if (!ev) continue;
      const kind = ev.kind || 'wall';
      const intensity = Number.isFinite(ev.intensity) ? ev.intensity : 0.3;
      const nx = ev.normal && Number.isFinite(ev.normal.x) ? ev.normal.x : 0;
      const nz = ev.normal && Number.isFinite(ev.normal.z) ? ev.normal.z : 0;
      const normal = { x: nx, y: 0, z: nz };

      // 取证日志（环形；__TEST.bumpLog / snapshot.bumps 可读）
      this.bumpLog.push({ seq: ++this._bumpSeq, kind, intensity: +intensity.toFixed(3), nx, nz, t: ev.t });
      if (this.bumpLog.length > 32) this.bumpLog.shift();

      // 1) 镜头反馈
      if (camfx && kind === 'scrape' && typeof camfx.contact === 'function') {
        try { camfx.contact(intensity, normal); } catch (e) { this._countError('camera.contact', e); }
      } else if (camfx && typeof camfx.bump === 'function') {
        // R4：重量感已由玩家的"虚拟身体 + 两段臂"物理承担（player._bodyImpulse）；
        // 这里只保留 **小比例** 相机包络（20–35%），避免相机自身大加速度与身体物理打架。
        const camScale = kind === 'land' ? 0.35 : 0.22;
        try { camfx.bump(kind, intensity * camScale, normal); } catch (e) { this._countError('camera.bump', e); }
      } else if (camfx && typeof camfx.impact === 'function' && kind !== 'scrape') {
        // 降级（老 camfx 没有 bump）：把碰撞轻重映射成小强度镜头包络，远小于"被人撞"（默认 1.0）
        const map = kind === 'land' ? 0.25 + 0.45 * intensity
          : kind === 'ledge' ? 0.18 + 0.30 * intensity
            : kind === 'stepDown' ? 0.15 + 0.25 * intensity
              : 0.12 + 0.22 * intensity;   // wall / 其它
        try { camfx.impact({ intensity: Math.min(0.75, map) }); }
        catch (e) { this._countError('camera.impact(bump)', e); }
      }

      // 2) 手机晃动（与镜头同一套强度映射）
      if (device && typeof device.shake === 'function' && kind !== 'scrape') {
        const sh = typeof bumpShake === 'function' ? bumpShake(kind, intensity) : { amp: 0.10 + 0.42 * intensity, dur: 0.16 + 0.22 * intensity };
        if (sh && sh.amp > 0.02) {
          try { device.shake(sh.amp, sh.dur); } catch (e) { this._countError('device.shake(bump)', e); }
        }
      }

      // 3) 音效（可选；音频模块缺失/静默降级都不影响）
      if (audio && typeof audio.cue === 'function') {
        try {
          if (kind === 'land' && intensity >= 0.45) audio.cue('impact', { soft: true, gain: 0.35 + 0.45 * intensity });
          else if ((kind === 'wall' || kind === 'ledge') && intensity >= 0.55) audio.cue('touch', { gain: 0.25 + 0.35 * intensity });
        } catch (e) { this._countError('audio.cue(bump)', e); }
      }
    }
  }

  /**
   * R4：fall 楼梯/竖井持续预热（world-guidance 冻结接口；模块未上线时静默 no-op）。
   *   · 每帧 world.preloadShaft({floors:24,budgetMsPerFrame:4}) → world 内部非阻塞按预算建层；
   *   · t≈100–110s 或 drained 时 world.ensureFallStair({x,z,feet,dirX,dirZ}) 标记坠落列；
   *   · world.fallInfo() 只读存 __APP/_fallInfoRead 供 QA/trip 对齐（不写 trip 参数）。
   */
  _updateFallPrep(dt = 0) {
    const p = this.parts;
    const world = p && p.world;
    if (!world) return;
    if (!this._fallPrep) {
      this._fallPrep = { ensured: false, preloadCalls: 0, readyFloors: 0, errors: 0, nextTryAt: 0, api: null, target: null };
    }
    const prep = this._fallPrep;
    // 持续井道预载（world 内部非阻塞按帧预算推进；幂等）
    if (typeof world.preloadShaft === 'function') {
      try {
        const r = world.preloadShaft({ floors: 24, budgetMsPerFrame: 4 });
        prep.preloadCalls++;
        if (r && Number.isFinite(r.ready)) prep.readyFloors = r.ready;
      } catch (e) { prep.errors++; }
    }
    const clock = p.clock;
    const t = clock && Number.isFinite(clock.t) ? clock.t : null;
    const battery = clock && Number.isFinite(clock.battery) ? clock.battery : null;
    const due = (t !== null && t >= 60) || (battery !== null && battery <= 5);
    if (due && (t === null || t >= prep.nextTryAt || prep.nextTryAt === 0)) {
      prep.nextTryAt = (t === null ? 0 : t) + 0.5;   // ~0.5s 节流（forceStair 首次同步重建 8–30ms，不能每帧）
      const pl = p.player;
      if (pl) {
        const dirX = -Math.sin(pl.yaw), dirZ = -Math.cos(pl.yaw);
        try {
          let res = null;
          if (typeof world.forceStairNearPlayer === 'function') {
            prep.api = 'forceStairNearPlayer';
            res = world.forceStairNearPlayer({ x: pl.pos.x, z: pl.pos.z, feet: pl.feet, dirX, dirZ, preferCurrent: true, floors: 24, budgetMsPerFrame: 4 });
          } else if (typeof world.ensureFallStair === 'function') {
            prep.api = 'ensureFallStair';
            res = world.ensureFallStair({ x: pl.pos.x, z: pl.pos.z, feet: pl.feet, dirX, dirZ, maxCols: 1 });
          }
          if (res && res.ok !== false) {
            prep.ensured = true;
            prep.target = res.target || null;
            this._fallInfo = res;
            if (p.trip && res) { try { p.trip.fallInfo = res; } catch (e) { prep.errors++; } }
            // 光球/引导：world 侧 fall 列/路线已就绪，orb 沿既有 world 路线引导（不新增 API）
          }
        } catch (e) { prep.errors++; this._countError('fall.ensureStair', e); }
      }
    }
    if (typeof world.fallInfo === 'function') {
      try { this._fallInfoRead = world.fallInfo(); } catch (e) { /* 可选 */ }
    }
  }
  /**
   * R15：自动对焦距离源。
   *   · lookMeters = 相机沿视线中心到场景实际表面的距离（LookMeter 10–15Hz 节流；无命中 9m）；
   *   · phoneMeters = 手机屏幕到相机的真实距离（device.focusDistance）；
   *   · phoneK = control.pose.phoneIn（0 看路 → 1 看手机），dofStrength = control.pose.dofStrength。
   * 接口优先级：post.setAutoFocus({...}) → post.setDofFocus({...}) → 旧 post.setDofBaseline(focus, strength)（兼容）。
   * 单写者：只此一处写 DOF 基线；trip/cameraFX 在之后直写 post.dof 仍覆盖（优先级最高）。
   */
  _updateDofFocus(dt) {
    const p = this.parts;
    const post = p && p.post;
    if (!post) return;
    const pose = p.control && p.control.pose ? p.control.pose : null;
    const phoneK = pose && Number.isFinite(pose.phoneIn) ? Math.max(0, Math.min(1, pose.phoneIn)) : 0;
    const dofStrength = pose && Number.isFinite(pose.dofStrength) ? pose.dofStrength : 0.005;
    let phoneMeters = null;
    try {
      const device = p.phone && p.phone.device;
      if (device && Number.isFinite(device.focusDistance) && device.focusDistance > 0) phoneMeters = device.focusDistance;
    } catch (e) { /* 可选 */ }
    // 真实前方距离（节流；phoneK 高时 LookMeter 直接跳过重算）
    let sample = null;
    try {
      sample = this._lookMeter.update(dt, p.world, p.engine ? p.engine.camera : null, { phoneK });
      this._lookMeters = sample.value;
    } catch (e) { this._countError('lookMeter.update', e); }
    const lookMeters = Number.isFinite(this._lookMeters) ? this._lookMeters : DOF_PROBE.fallback;
    const payload = { lookMeters, phoneMeters, phoneK, dofStrength };
    try {
      if (typeof post.setAutoFocus === 'function') {
        this._dofFocus = { ...payload, api: 'setAutoFocus' };
        post.setAutoFocus(payload);
      } else if (typeof post.setDofFocus === 'function') {
        this._dofFocus = { ...payload, api: 'setDofFocus' };
        post.setDofFocus(payload);
      } else if (typeof post.setDofBaseline === 'function') {
        const focus = blendedFocusMeters(lookMeters, phoneMeters, phoneK);
        this._dofFocus = { ...payload, focus, api: 'setDofBaseline' };
        this._dofBaseline = post.setDofBaseline(focus, dofStrength);
      }
    } catch (e) { this._countError('post.setAutoFocus', e); }
  }

  /** R14：电池图标 HUD 接线（render-visual 的 post.setBatteryHud 可选接口，缺失 no-op） */
  _updateBatteryHud(dt) {
    const p = this.parts;
    if (!p || !p.post || typeof p.post.setBatteryHud !== 'function') return;
    const blackNow = !!(this._finale && this._finale.black);
    this._blackT = blackNow ? (this._blackT + Math.max(0, Number(dt) || 0)) : 0;
    this._blackWas = blackNow;
    const battery = p.clock && Number.isFinite(p.clock.battery) ? p.clock.battery : 21;
    const level = Math.max(0, Math.min(1, (battery - 1) / 20));
    try {
      p.post.setBatteryHud({
        level, pct: battery,
        blackT: this._blackT,
        visible: true,
      });
    } catch (e) { this._countError('post.setBatteryHud', e); }
  }

  /** R14：消息 ripple 唯一事件源 = phone-control.lastMessagePulse（render 端按 id 去重）。
   *  不再订阅 messages（否则每条消息会双脉冲）；ack/open/seek 重建不会触发 control pulse。 */
  _bindMessagePulse() {
    // 保留方法名给装配/测试调用；无订阅副作用（事件源在 _updateMessagePulse 里每帧读取）。
  }

  /**
   * R14：消息 ripple 接线。圆心 = 手机屏幕在画面上的中心（device.screenQuad().center，CSS px → UV 0..1）；
   * 每帧把 {since, center} 传给 post.setMessagePulse（render 侧按真实时间做从外向内收缩一次）。
   */
  _updateMessagePulse(dt, nowMsValue) {
    const p = this.parts;
    const pulse = p && p.control && p.control.lastMessagePulse;
    if (!pulse || !Number.isFinite(pulse.id)) return;
    // render-visual 冻结接口：原样每帧传 control pulse，render 内部按 id 去重（同 id 只触发一次）
    if (p.post && typeof p.post.setMessagePulse === 'function') {
      try { p.post.setMessagePulse(pulse); }
      catch (e) { this._countError('post.setMessagePulse', e); }
    }
    // snapshot 只读镜像
    this._msgPulse = {
      id: pulse.id, kind: pulse.kind, groupId: pulse.groupId,
      at: pulse.at, strength: pulse.strength,
      since: (Number(nowMsValue) || 0) / 1000,
    };
  }

  /** R14：拆消息订阅（dispose/seek 用） */
  _unbindMessagePulse() {
    if (typeof this._msgPulseUnsub === 'function') {
      try { this._msgPulseUnsub(); } catch (e) { /* ignore */ }
    }
    this._msgPulseUnsub = null;
    this._msgPulse = null;
  }

  /**
   * post finale 曲线防御转发（render-visual 接口：post.setFinale({p, black})）。
   * p = 0..1 终局强度，black = **0..1 数值**（1=像素级全黑；不要传 boolean —— post 只认 Number.isFinite）。
   *
   * 单写者原则（2026-11-17 跨 WS 修复）：**trip 是 finale 的唯一写者**。
   * trip 在 active 期间每帧 `post.setFinale({p, black:0..1})`，冲击帧写 {p:1, black:1}；
   * App 若在此之后再写一次（哪怕只是想"转发"），就会把 trip 的 black=1 覆盖回 0
   * （历史 bug：boolean 被 Number.isFinite 判定丢成 0，硬切帧实际不黑）。
   * 因此：只要装配了 trip 模块，App 一律不碰 setFinale，只在"没有 trip"的降级环境
   * 里发一次中性数值 (0,0) 保证后期层不至于停在脏值。
   */
  _updateFinale() {
    const p = this.parts;
    if (!p || !p.post || typeof p.post.setFinale !== 'function') return;
    const f = this._finale;
    if (p.trip) {
      // trip 自持 writer；App 只读它的状态进 snapshot（见 snapshot().finale / trip.snapshot()）。
      const snap = (() => { try { return typeof p.trip.snapshot === 'function' ? p.trip.snapshot() : null; } catch (e) { return null; } })();
      if (snap && Number.isFinite(snap.finaleP)) f.p = snap.finaleP;
      if (snap && Number.isFinite(snap.finaleBlack)) f.black = snap.finaleBlack;
      else if (snap && Number.isFinite(snap.blackStartT) && Number.isFinite(snap.t)) {
        f.black = snap.t >= snap.blackStartT ? 1 : 0;
      }
      return; // ★ 关键：绝不第二次调用 post.setFinale
    }
    // 降级（trip 模块缺失）：发中性数值，绝不臆造剧情黑场
    f.p = 0;
    f.black = 0;
    try { p.post.setFinale(f); } catch (e) { this._countError('post.setFinale', e); }
  }

  _updateEnvironment(dt) {
    const p = this.parts;
    if (!p || !p.engine) return;
    const eng = p.engine;
    let pos = p.player ? p.player.pos : { x: 0, y: 0, z: 0 };
    if (p.trip?.state === 'fall' && eng.camera) {
      const eye = eng.camera.position;
      pos = this._fallLightPosition;
      pos.x = eye.x; pos.y = eye.y - (p.player?.eyeHeight ?? 1.6); pos.z = eye.z;
    }
    const envState = p.env ? p.env.state : null;
    try { eng.syncEnvLighting(pos, envState); } catch (e) { this._countError('engine.syncEnvLighting', e); }
    if ((this._lightTick++ % 3) === 0) {
      if (p.world) {
        try { eng.updateWindowLights(p.world, pos); } catch (e) { this._countError('engine.updateWindowLights', e); }
        try { eng.updateLampPool(p.world, pos); } catch (e) { this._countError('engine.updateLampPool', e); }
      }
    }
    if (p.world && p.world.chunks && p.world.chunks.size !== this._lastChunkCount) {
      this._lastChunkCount = p.world.chunks.size;
      try { eng.shadowDirty = true; } catch (e) { /* noop */ }
    }
    if (p.sky && typeof p.sky.update === 'function') {
      try { p.sky.update(envState, this.time); } catch (e) { this._countError('sky.update', e); }
    }
    if (p.dust && typeof p.dust.update === 'function') {
      try { p.dust.update(eng.camera, dt, envState); } catch (e) { this._countError('dust.update', e); }
    }
    if (eng.scene && p.sky && p.sky.rt && eng.scene.background !== p.sky.rt.texture) {
      try { eng.scene.background = p.sky.rt.texture; } catch (e) { /* noop */ }
    }
  }

  _renderFrame(dt) {
    const p = this.parts;
    if (!p) return;
    this._presentationDt += dt;
    const fall = p.trip?.state === 'fall' ? p.trip.fallU : 0;
    if (fall > 0.08) {
      const progress = Math.max(0, Math.min(1, (fall - 0.08) / 0.82));
      const step = 1 / (60 - 48 * progress * progress * (3 - 2 * progress));
      if (this._nextFallFrame !== null && p.trip.t + 0.42 * dt < this._nextFallFrame) return;
      this._nextFallFrame = Math.max(p.trip.t, (this._nextFallFrame ?? p.trip.t) - 0.45 * dt) + step;
    } else {
      this._nextFallFrame = null;
    }
    dt = this._presentationDt;
    this._presentationDt = 0;
    const eng = p.engine;
    if (eng && typeof eng.prepareShadows === 'function') eng.prepareShadows(p.orb?.light);
    if (p.post && typeof p.post.render === 'function' && eng) {
      try { p.post.render(eng.scene, eng.camera, dt, eng); } catch (e) { this._countError('post.render', e); }
    } else if (eng && eng.renderer) {
      try { eng.renderer.render(eng.scene, eng.camera); } catch (e) { this._countError('renderer.render', e); }
    }
    const phone = p.phone;
    if (phone) {
      if (phone.device && typeof phone.device.render === 'function') {
        try { phone.device.render(); } catch (e) { this._countError('device.render', e); }
      }
      if (phone.screen && typeof phone.screen.update === 'function') {
        try { phone.screen.update(dt); } catch (e) { this._countError('screen.update', e); }
      }
    }
  }

  /** 暂停/隐藏时的最小帧：保持 WebGL 画面（时钟不动、逻辑不推），绝不销毁上下文 */
  _renderOnlyFrame(dt) {
    const p = this.parts;
    if (!p) return;
    this._renderFrame(dt);
    // 暂停期间仍要收敛的量：fade/autoExposure 等后期内部计时由 post.render 自己处理；
    // 这里不再调用任何带 dt 的剧情模块。
  }

  _renderOnly() {
    return this.lifecycle.phase === PHASE.PAUSED;
  }

  // ================================================================ boot / 启动层
  /** boot 看门狗：加载完成（或 9s 超时兜底）→ 隐藏 #boot → 显示 #start → lifecycle.ready() */
  _bootWatchdog(nowMsValue) {
    if (this.booted) return;
    const p = this.parts;
    const pending = p && p.world && typeof p.world.pending === 'function' ? p.world.pending() : 0;
    const loaded = this.frames > 5 && pending === 0;
    const timeout = nowMsValue - this._bootStart > 9000;
    if (!loaded && !timeout) return;
    // Include meshes outside the opening camera's frustum before accepting input.
    if (loaded && !timeout && p?.post?.prewarmScene && p.engine) {
      if (this._sceneWarmState === 'idle') {
        this._sceneWarmState = 'pending';
        Promise.resolve().then(() => p.post.prewarmScene(p.engine.scene, p.engine.camera))
          .catch((e) => this._countError('post.prewarmScene', e))
          .finally(() => { this._sceneWarmState = 'done'; });
      }
      if (this._sceneWarmState === 'pending') return;
    }
    this.booted = true;
    const ui = p && p.ui;
    try {
      if (ui && typeof ui.hideBoot === 'function') ui.hideBoot();
      else this._hideBootFallback();
    } catch (e) { this._countError('ui.hideBoot', e); this._hideBootFallback(); }

    // 启动层：外壳会隐藏 #start（CSS 注入），standalone 才真的可见可点。
    // 契约（recon 05 §2.4）：#start 必须在就绪时带 .show（外壳探针硬判据）——autoplay 也不能例外。
    setTimeout(() => {
      if (this.disposed) return;
      try {
        // ?autoplay=1 跳过启动层（外壳不在 FORWARD_KEYS 里转发 autoplay，故与探针无冲突）
        if (!this.autoplay) {
          if (ui && typeof ui.showStartOverlay === 'function') ui.showStartOverlay();
          else this._showStartFallback();
        }
      } catch (e) { this._countError('ui.showStartOverlay', e); }
    }, 330);

    // 预载模式：只渲染待机帧（clock 不 start）；否则 ready（autoplay 会在 ready 里直接开播）
    try { this.lifecycle.ready(); } catch (e) { this._countError('lifecycle.ready', e); }
    // 预载模式：显式 reset 到第 0 帧待机（clock 不 start、不推进）——契约 §11.10
    if (this.preloadMode && !this.autoplay && !this.lifecycle.started) {
      try { this.onPreload('preload-param'); } catch (e) { this._countError('preload-param', e); }
    }
  }

  _hideBootFallback() {
    const boot = this._el('boot');
    if (!boot) return;
    boot.classList.add('gone');
    setTimeout(() => { if (boot) boot.style.display = 'none'; }, 1400);
  }

  _showStartFallback() {
    const start = this._el('start');
    if (start) start.classList.add('show');
  }

  // ================================================================ 生命周期事件
  /** 点「进入」/ 外壳 activate / ?autoplay=1 的唯一开播入口。幂等。 */
  begin(source = 'enter') {
    if (this.disposed) return false;
    const changed = this.lifecycle.activate(source);
    return changed;
  }

  /** 外壳 activate：首次开播；重入不重置；暂停中恢复（契约 §11.2） */
  onActivate(source = 'shell') {
    if (this.disposed) return false;
    if (!this.lifecycle.started) {
      // 首次：确保从第 0 帧开始（预载模式可能把时钟置于待机）
      const p = this.parts;
      if (p && p.clock && this.preloadMode) { try { p.clock.seek(0); p.clock.pause(); } catch (e) { /* noop */ } }
    }
    return this.begin(source);
  }

  /** 外壳 preload：reset 到第 0 帧待机（已开播时 no-op，保护正在演的场） */
  onPreload(source = 'shell') {
    if (this.disposed) return false;
    const did = this.lifecycle.preload(source);
    if (did) this._onReset(source);
    return did;
  }

  /** 外壳 pause：停时间推进，不销毁 WebGL */
  onPause(source = 'shell') {
    if (this.disposed) return false;
    return this.lifecycle.pause(source);
  }

  /** 外壳 resume（外壳从不发；幂等实现） */
  onResume(source = 'shell') {
    if (this.disposed) return false;
    return this.lifecycle.resume(source);
  }

  /** 外壳 mute（外壳从不发；音频模块存在时转发） */
  onMute(payload = {}) {
    const p = this.parts;
    const muted = !(payload && payload.muted === false);
    if (p && p.audio && typeof p.audio.setMuted === 'function') {
      try { p.audio.setMuted(muted); return true; } catch (e) { this._countError('audio.setMuted', e); }
    }
    return false;
  }

  /** 外壳 seek（外壳从不发；调试/测试可能直接调） */
  onSeek(payload = {}) {
    const api = this.testApi();
    return api.seek(payload && Number.isFinite(Number(payload.t)) ? Number(payload.t) : Number(payload) || 0);
  }

  // 生命周期钩子 ------------------------------------------------------------
  /** preload 重置：回到第 0 帧待机（pose/时钟/演出状态全部复位；不 start 时钟） */
  _onReset(reason) {
    const p = this.parts;
    if (!p) return;
    try { resetPlayerPose(p.player); } catch (e) { this._countError('resetPose', e); }
    try {
      if (p.clock) { p.clock.seek(0); p.clock.pause(); }
    } catch (e) { this._countError('resetClock', e); }
    if (p.control && typeof p.control.seek === 'function') { try { p.control.seek(0); } catch (e) { this._countError('control.seek', e); } }
    if (p.camera && typeof p.camera.reset === 'function') { try { p.camera.reset(); } catch (e) { this._countError('camera.reset', e); } }
    if (p.trip && typeof p.trip.reset === 'function') { try { p.trip.reset(); } catch (e) { this._countError('trip.reset', e); } }
    if (p.orb && typeof p.orb.hide === 'function') { try { p.orb.hide(); } catch (e) { this._countError('orb.hide', e); } }
    if (p.messages && typeof p.messages.seek === 'function') { try { p.messages.seek(0, null); } catch (e) { /* 调试路径 */ } }
    this._msgPulse = null; this._blackT = 0;
    if (p.guidance && typeof p.guidance.seek === 'function') { try { p.guidance.seek(0); } catch (e) { this._countError('guidance.seek', e); } }
    // R4：回看/重开时清 fall 预热状态（world-guidance 契约：seek 到早于预热时间必须 clearFallState）
    if (p.world && typeof p.world.clearFallState === 'function') { try { p.world.clearFallState(); } catch (e) { /* 可选 */ } }
    this._fallPrep = null;
    this._fallInfo = null;
    if (p.subtitles && typeof p.subtitles.clear === 'function') { try { p.subtitles.clear(); } catch (e) { /* noop */ } }
    if (p.input) { try { p.input.keys.clear(); p.input.enabled = false; p.input.keysEnabled = false; } catch (e) { /* noop */ } }
    this._tripActive = false;
    // ui 状态复位：重新显示启动层（若已过 boot）
    if (this.booted && !this.lifecycle.started) {
      try { if (p.ui) { p.ui.showStartOverlay && p.ui.showStartOverlay(); p.ui.started = false; } } catch (e) { /* noop */ }
    }
    void reason;
  }

  /** 点「进入」/ activate 首次：clock.start + 输入解禁 + 音频 unlock + cursor 消息 */
  _onBegin(reason) {
    const p = this.parts;
    if (!p) { this.started = true; return; }
    try { if (p.director && typeof p.director.begin === 'function') p.director.begin(); } catch (e) { this._countError('director.begin', e); }
    try {
      if (p.clock && !p.clock.started) p.clock.start();
      else if (p.clock && p.clock.paused) p.clock.resume();
    } catch (e) { this._countError('clock.start', e); }
    if (p.input) {
      try { p.input.enabled = true; p.input.keysEnabled = true; } catch (e) { /* noop */ }
      // 在用户手势（#enterBtn/#start 的 click）里直接请求指针锁：这一次最可能成功；
      // 失败（无手势/环境限制）也由 Input 的点击自愈 + pointerlockerror 降级重试兜住。
      if (typeof p.input.lock === 'function') { try { p.input.lock(); } catch (e) { /* noop */ } }
    }
    try {
      if (p.player) { p.player.pitch = SPAWN.pitch; p.player.targetPitch = SPAWN.pitch; }
    } catch (e) { /* noop */ }
    if (p.audio && typeof p.audio.unlock === 'function') { try { p.audio.unlock(); } catch (e) { /* 静默降级 */ } }
    if (p.ui) { try { p.ui.started = true; } catch (e) { /* noop */ } }
    this.started = true;
    void reason;
  }

  _onPause(reason) {
    const p = this.parts;
    if (!p) return;
    if (p.director && typeof p.director.setPaused === 'function') { try { p.director.setPaused(true); } catch (e) { this._countError('director.setPaused', e); } }
    else if (p.clock && typeof p.clock.pause === 'function') { try { p.clock.pause(); } catch (e) { /* noop */ } }
    if (p.input) { try { p.input.keys.clear(); } catch (e) { /* noop */ } }
    void reason;
  }

  _onResume(reason) {
    const p = this.parts;
    if (!p) return;
    if (p.director && typeof p.director.setPaused === 'function') { try { p.director.setPaused(false); } catch (e) { this._countError('director.setPaused', e); } }
    else if (p.clock && typeof p.clock.resume === 'function') { try { p.clock.resume(); } catch (e) { /* noop */ } }
    void reason;
  }

  _onDispose(reason) {
    this.disposed = true;
    if (this._rafId && this.win && typeof this.win.cancelAnimationFrame === 'function') {
      try { this.win.cancelAnimationFrame(this._rafId); } catch (e) { /* noop */ }
    }
    this._rafId = 0;
    this.router.detach();
    this._unlistenAll();
    const p = this.parts;
    if (p) {
      if (typeof p.unmountPhoneUI === 'function') { try { p.unmountPhoneUI(); } catch (e) { /* noop */ } }
      for (const key of ['audio', 'quality', 'impactText']) {
        const mod = p[key];
        if (mod && typeof mod.dispose === 'function') { try { mod.dispose(); } catch (e) { /* noop */ } }
      }
      if (p.control && typeof p.control.dispose === 'function') { try { p.control.dispose(); } catch (e) { /* noop */ } }
    }
    void reason;
  }

  // ================================================================ DOM
  _wireParts() {
    const p = this.parts;
    if (!p) return;
    // UI：唯一开播入口回调（#enterBtn / #start 的点击由 ui.js 内部监听）
    if (p.ui) {
      try { p.ui.onStart = () => this.begin('enterBtn'); } catch (e) { this._countError('ui.onStart', e); }
    }
    // input：锁状态 → UI 提示；首次拿到锁 → 吃掉一次跳变、复位初始 pitch
    if (p.input) {
      try {
        p.input.onLockChange = (locked) => {
          try { if (p.ui) p.ui.setLocked(locked); } catch (e) { /* noop */ }
          try {
            if (this.doc && this.doc.body) {
              this.doc.body.classList.toggle('lock-lost', !locked && this.lifecycle.started);
            }
          } catch (e) { /* noop */ }
        };
        p.input.onFirstInteract = () => {
          try { p.input.consumeMouse(); } catch (e) { /* noop */ }
          try { if (p.player) { p.player.pitch = SPAWN.pitch; p.player.targetPitch = SPAWN.pitch; } } catch (e) { /* noop */ }
        };
      } catch (e) { this._countError('input.wire', e); }
    }
    // 手机层拿到 port（cursor 消息的唯一出口）
    if (p.control) { try { p.control.port = this.port; } catch (e) { /* noop */ } }
  }

  _wireDom() {
    const doc = this.doc;
    if (!doc) return;
    // 指针锁自愈：任何点击都能重新拿到 pointer lock（不只 canvas；手机是独立 canvas/DOM 层）
    this._onDocClick = () => {
      const p = this.parts;
      if (!p || !p.input) return;
      if (this.lifecycle.started && !p.input.locked && p.input.enabled) {
        try { p.input.lock(); } catch (e) { /* noop */ }
      }
    };
    this._listen(doc, 'click', this._onDocClick);

    // 页面隐藏暂停（真实暂停时钟；恢复时按 lifecycle 状态决定是否继续）
    this._onVisibility = () => {
      const hidden = !!doc.hidden;
      const p = this.parts;
      if (hidden) {
        this._hidden = true;
        if (p && p.clock && typeof p.clock.pause === 'function' && this.lifecycle.started) {
          try { p.clock.pause(); } catch (e) { /* noop */ }
        }
      } else {
        const was = this._hidden;
        this._hidden = false;
        if (was) {
          this._lastNow = nowMs();
          this._perf.reset();
        }
        if (was && p && p.clock && typeof p.clock.resume === 'function' && this.lifecycle.phase === PHASE.PLAYING) {
          try { p.clock.resume(); } catch (e) { /* noop */ }
        }
      }
    };
    this._listen(doc, 'visibilitychange', this._onVisibility);

    // resize
    this._onResize = () => this.resize();
    this._listen(this.win, 'resize', this._onResize);

    // WebGL 上下文丢失计数（只记录，不 preventDefault —— 与外壳同语义）
    const canvas = this.canvas || this._el('view');
    if (canvas && typeof canvas.addEventListener === 'function') {
      this._listen(canvas, 'webglcontextlost', () => { this.contextLoss++; });
    }

    // debug 面板
    if (this.params.get('debug') === '1' && doc.body) {
      try { doc.body.classList.add('debug'); } catch (e) { /* noop */ }
    }
  }

  resize() {
    const p = this.parts;
    if (!p) return;
    if (p.engine && typeof p.engine.resize === 'function') { try { p.engine.resize(); } catch (e) { this._countError('engine.resize', e); } }
    const iw = p.engine ? p.engine.internalWidth : 0;
    const ih = p.engine ? p.engine.internalHeight : 0;
    if (p.post && typeof p.post.resize === 'function' && iw) { try { p.post.resize(iw, ih); } catch (e) { this._countError('post.resize', e); } }
    if (p.dust && typeof p.dust.setViewportHeight === 'function') { try { p.dust.setViewportHeight(ih); } catch (e) { /* noop */ } }
    if (p.phone) {
      const device = p.phone.device, screen = p.phone.screen;
      if (device && typeof device.resize === 'function') { try { device.resize(); } catch (e) { this._countError('device.resize', e); } }
      if (screen && typeof screen.resize === 'function') { try { screen.resize(); } catch (e) { this._countError('screen.resize', e); } }
    }
    if (p.quality && typeof p.quality.onResize === 'function') { try { p.quality.onResize(); } catch (e) { /* noop */ } }
  }

  hideUI() {
    for (const id of ['start', 'boot', 'debug']) {
      const el = this._el(id);
      if (el) { try { el.style.display = 'none'; } catch (e) { /* noop */ } }
    }
    return true;
  }

  showUI() {
    for (const id of ['start', 'boot', 'debug']) {
      const el = this._el(id);
      if (el) { try { el.style.display = ''; } catch (e) { /* noop */ } }
    }
    return true;
  }

  setQuality(v) {
    const p = this.parts;
    const q = p && p.quality;
    if (!q) return false;
    try {
      if (typeof q.setQuality === 'function') { q.setQuality(v); return true; }
      if (v === 'auto') q.auto = true;
      else if (Number.isFinite(Number(v))) {
        q.auto = false;
        if (typeof q.setTier === 'function') q.setTier(Number(v));
        else q.tier = Number(v);
      }
      return true;
    } catch (e) { this._countError('setQuality', e); return false; }
  }

  _el(id) {
    try { return this.doc ? this.doc.getElementById(id) : null; } catch (e) { return null; }
  }

  _parseParams() {
    try {
      if (typeof location !== 'undefined' && location.search) return new URLSearchParams(location.search);
    } catch (e) { /* noop */ }
    return new URLSearchParams();
  }

  // ================================================================ 性能 / 快照
  _pushFrameTime(ms) {
    const b = this._perf;
    if (b.count < b.ring.length) {
      b.ring[(b.idx + b.count) % b.ring.length] = ms;
      b.count++;
    } else {
      b.ring[b.idx] = ms;
      b.idx = (b.idx + 1) % b.ring.length;
    }
    if (b.count > 0) {
      let sum = 0;
      for (let i = 0; i < b.count; i++) sum += b.ring[i];
      b.avgMs = sum / b.count;
      this.avgMs = b.avgMs;
      this.fps = b.avgMs > 0 ? 1000 / b.avgMs : 0;
    }
  }

  /** 与旧 main.js 的 __TEST.getPerf() 同形状（qa-perf/旧脚本依赖） */
  getPerf() {
    const p = this.parts || {};
    const post = p.post, world = p.world, player = p.player, env = p.env;
    return {
      fps: this.fps,
      avgMs: this.avgMs,
      cpuMs: +this.cpuMs.toFixed(2),
      internal: [post && post.width ? post.width : (p.engine ? p.engine.internalWidth : 0), post && post.height ? post.height : (p.engine ? p.engine.internalHeight : 0)],
      css: [this.win ? this.win.innerWidth : 0, this.win ? this.win.innerHeight : 0],
      calls: post && post.stats ? post.stats.calls : 0,
      triangles: post && post.stats ? post.stats.triangles : 0,
      chunks: world && typeof world.numChunks === 'function' ? world.numChunks() : 0,
      pending: world && typeof world.pending === 'function' ? world.pending() : 0,
      types: this._countTypes(),
      player: player ? { x: player.pos.x, y: player.feet, z: player.pos.z, yaw: player.yaw, pitch: player.pitch } : null,
      elev: env ? env.elevation : 0,
      gpu: post && post.profiler ? post.profiler.stats : {},
      frames: this.frames,
      dpr: this.dpr,
    };
  }

  _countTypes() {
    const m = {};
    const world = this.parts && this.parts.world;
    if (world && world.chunks) for (const rec of world.chunks.values()) m[rec.type] = (m[rec.type] || 0) + 1;
    return m;
  }

  /** 可序列化快照（测试/证据用） */
  snapshot() {
    const p = this.parts;
    return {
      frames: this.frames,
      fps: +this.fps.toFixed(1),
      avgMs: +this.avgMs.toFixed(2),
      cpuMs: +this.cpuMs.toFixed(2),
      phase: this.lifecycle.phase,
      started: this.lifecycle.started,
      booted: this.booted,
      hidden: this._hidden,
      preloadMode: this.preloadMode,
      autoplay: this.autoplay,
      errorCount: this.errorCount,
      errors: this.errors ? { ...this.errors } : {},
      contextLoss: this.contextLoss,
      pageErrors: this.pageErrors.slice(0, 8),
      port: this.port.snapshot(),
      messages: this.router.snapshot(),
      assembly: assemblyStatus(p),
      pendingModules: PENDING_MODULES.map((m) => m.module),
      narrativeState: this._apiSnapshotState(),
      // 第二轮：质量感与碰撞取证面（只读取值快照）
      feel: p && p.player && typeof p.player.snapshotFeel === 'function' ? p.player.snapshotFeel() : null,
      bumps: this.bumpLog.slice(-8),
      finale: { p: +this._finale.p.toFixed(3), black: !!this._finale.black },
      batteryHud: { blackT: +this._blackT.toFixed(3), hasApi: !!(p.post && typeof p.post.setBatteryHud === 'function') },
      messagePulse: this._msgPulse ? { since: this._msgPulse.since, center: this._msgPulse.center, strength: this._msgPulse.strength, kind: this._msgPulse.kind, id: this._msgPulse.id } : null,
      dof: {
        focus: this._dofFocus,
        lookMeter: { value: this._lookMeter.value, samples: this._lookMeter.samples, reason: this._lookMeter.lastReason },
      },
      // R14 联调：render-visual 的 HUD/ripple 快照（接口缺失时 null）
      postHud: (p.post && typeof p.post.batteryHudSnapshot === 'function') ? p.post.batteryHudSnapshot() : null,
      postPulse: (p.post && typeof p.post.pulseSnapshot === 'function') ? p.post.pulseSnapshot() : null,
    };
  }

  _apiSnapshotState() {
    try {
      const api = this._testApi || (this.started ? this.testApi() : null);
      return api && api.narrative ? api.narrative.state : NARRATIVE_STATE.SEARCH;
    } catch (e) { return NARRATIVE_STATE.SEARCH; }
  }

  dispose() {
    this.lifecycle.dispose('app.dispose');
    return this.disposed;
  }

  // ================================================================ 工具
  _listen(target, type, fn) {
    if (!target || typeof target.addEventListener !== 'function') return false;
    try { target.addEventListener(type, fn); this._listeners.push([target, type, fn]); return true; }
    catch (e) { return false; }
  }

  _unlistenAll() {
    const list = this._listeners;
    for (let i = 0; i < list.length; i++) {
      const [target, type, fn] = list[i];
      try { target.removeEventListener(type, fn); } catch (e) { /* noop */ }
    }
    list.length = 0;
  }

  _countError(step, e) {
    this.errorCount++;
    const map = this.errors || (this.errors = {});
    map[step] = (map[step] || 0) + 1;
    if (map[step] === 1) {
      try { console.warn('[act1:app] 子系统异常（已隔离）', step, e && e.message ? e.message : String(e)); } catch (err) { /* noop */ }
    }
  }
}

/**
 * 入口：装配并启动（main.js 只调 `boot()`）。
 *
 * · 传了 partsFactory（测试/自定义接线）→ 同步返回 App；
 * · 否则懒加载 assemble.js（esbuild 打包时会静态内联成同一 IIFE，运行时无额外请求；
 *   纯 node 单测 import 本文件时不会把 THREE/GLB 拖进模块图），返回 Promise<App>。
 */
export function boot(opts = {}) {
  if (typeof opts.partsFactory === 'function') {
    const app = new App(opts);
    app.start();
    return app;
  }
  return import('./assemble.js').then((m) => {
    const app = new App({ ...opts, partsFactory: m.createParts });
    app.start();
    return app;
  });
}

function nowMs() {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
}
