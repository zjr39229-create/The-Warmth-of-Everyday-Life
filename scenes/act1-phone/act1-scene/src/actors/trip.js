// 绊倒 → 楼梯间直坠 → **希区柯克变焦** → 冲击帧硬切黑（第一幕收尾运镜 · 确定性时间轴）
//
// 入口（两条路径，最终都落到 begin）：
//   · 新架构：show/director.js 判定（t≥120 且 world.isOnStairs）→ trip.begin({ reason:'stairs', t }）
//   · 调试/旧路径：testapi.narrative.triggerTrip() → trip.begin({reason,t})
//
// ---------------------------------------------------------------------------
// 第二轮（用户优化 8）口径：**强化视觉冲击力 + 下降更久 + 硬切黑 + 手机硬切隐形**
//   0.00–0.42s  失衡顿挫（U16：先顿一下、摇一下告诉玩家要摔）
//   0.42–0.76s  踏空/重心过渡（stumble）
//   0.76–3.28s  加速直坠 + **dolly zoom**：相机下落/前冲 ↔ FOV 反向拉大（58°→100°）
//               + yaw 旋转 + roll 大角度滚转叠加；后期 finale p 0→1（径向拉丝/暗角收拢）
//   3.28s       冲击帧：**硬切黑**（post.setFinale({p:1,black:1}) 像素级全黑）
//               + 手机同一帧硬切隐形（finale.hardCut()：黑屏+自发光 0+硬隐藏）
//   3.28s–      黑场保持到外壳 transition（payload 1800/1200/act2 一个字不改，由 outro 发）
//
// 手机：**全程保持可见**（不再 fade）；硬切前不做任何淡出（用户："不要让手机图形淡出"）。
// 落差 15m（≈3.5 层）比旧版 8.5m 更久更有质量；g 由 dropAtCut/fallSpan 反解 = 2·drop/span²。
//
// ---------------------------------------------------------------------------
// 职责：
//   1) 时间轴（真实时间，不用累加 dt；同 t 必得同画面 = 纯函数）；
//   2) 相机接管：player.update 之后每帧**覆写** camera.position/rotation/**fov**，并把 player 高度同步给灯池/雾/阴影；
//   3) 手机：可见性由 applyPhoneFinale 适配器唯一驱动 —— 坠落全程可见，冲击帧一次 hardCut；
//   4) 后期：DOF/曝光/饱和**写绝对值**（不累加）；finale 层只经 post.setFinale({p,black}) 驱动，不碰 post.fade（outro 唯一写者）；
//   5) 不穿墙：沿用旧楼梯井路径解析（平台踏空 → 第二跑 → 中平台北缘 → 竖直井道），无楼梯时退化 flat；
//   6) 不推进剧情、不出字幕；黑场交接全部交给 outro（payload 冻结）；
//   7) 兜底：任何异常 / 时间轴超时 → 冻结姿态 + 硬切黑 + 强制 outro 交接（绝不软锁）。
//
// 接口：
//   new Trip({ camera, player, post, phone|device, outro, world, subtitles?, camfx?, screenUI?, now?, params?, preset? })
//   trip.begin(arg?)   // arg = { stairInfo?, reason?, t? } → true=已接管
//   trip.update(dt)    // dt 仅为签名兼容；时间用 now() 与 begin 时刻的差值
//   trip.active / trip.state('idle'|'fall'|'hold') / trip.phase('idle'|'stagger'|'fall'|'black')
//   trip.t / trip.snapshot() / trip.getStats() / trip.reset()
//
// 兼容：export class TripDirector（兼容别名）+ export const TRIP_PRESETS；
// ?trip=v1|v2|v3 只是**调试变体**，默认 v1 是唯一成片时间轴。
//
// 不变量：
//   · 相机姿态（含 fov）只由 t 决定（纯函数）；两次运行逐帧一致；
//   · 只有 trip 在 fall 期间写相机/fov/DOF/曝光；cut 之后相机冻结；
//   · post.fade 的写者自始至终只有 outro；trip 只写 post.setFinale（叠加层）；
//   · 手机可见性只经 applyPhoneFinale：坠落全程可见，冲击帧一次 hardCut（幂等）；
//   · 全部收敛量在 early-return 之前更新；异常/超时必须有交接。
//
// 调试开关：?trip=<preset>；trip.snapshot()/getStats() 可序列化。

import { CFG } from '../config.js';
import { finite } from '../core/math.js';
import { clamp01, sampleKeys } from './util.js';
import { setLookOverride } from '../phone/overrideLog.js';
import { impactSample } from './cameraFX.js';
import { STAIR_FALL_SLOT } from '../world/stair.js';
import { applyPhoneFinale } from '../phone/outro.js';

const DEFAULT_PRESET = 'v1';
const FOOT_OFFSET = CFG.eyeHeight;
const LANDING_Z = 14.68;         // 楼梯口（走廊中心 z=12 + 2.68）
const FOV_EPS = 1e-3;
// dolly zoom 前导：stumble 段先把 FOV 抬到 fovAdd*FOV_LEAD，fall 段从同一值续起
// （用户/QA：trip 全程 camera.fov 必须单调非降，stagger→fall 交界不许回弹）
const FOV_LEAD = 0.06;

// ---------------------------------------------------------------- 时间轴预设
// 时间轴口径（第二轮）：成片 v1 总 3.2–4.0s；fall = cut - pre - stumble 为"更久的下降"；
// 冲击帧硬切黑（black=1 当帧全黑）；fadeDur 只用于 post 参数恢复的调度，不再靠它淡出画面。
// R14：全黑后**固定 5s**（电池图标 2s 固定 + 3s 渐隐）再交给 outro；trip 期间保持黑场。
export const BLACK_HOLD_SEC = 5.0;
export const TRIP_PRESETS = Object.freeze({
  v1: Object.freeze({
    label: '希区柯克变焦·硬切黑',
    pre: 0.42,             // 失衡顿挫（U16）
    stumble: 0.34,         // 重心过渡
    cut: 3.96,             // 冲击帧（硬切黑）＝ pre + stumble + fall 3.20s
    total: 4.14,           // = cut + fadeDur（黑场保持到外壳 transition）
    fadeDur: 0.18,
    // Round4 用户 8：终局至少穿过 20 层+（≈84–100m）。
    //   fall 3.20s 不变量级 → g = 2·drop/span² ≈ 18.75 m/s²，末速 ≈ 60 m/s（速度是表现力）
    dropAtCut: 96.0,       // ≈22.9 层 ×4.2m（20–24 层区间；3.5 层 → 22.9 层）
    fallbackDrop: 15.0,    // world.fallInfo/preloadShaft 不可用时的安全落差（不进虚空）
    fovAdd: 62,            // dolly zoom：FOV 58° → 120°（与相机下落/前冲反向）
    fovCurve: 1.35,        // FOV 增量随坠落进度加速
    dollyFwd: 0.78,        // 前冲（米，沿井道方向；限制在井内，不穿北墙）
    yawSpin: 0.55,         // 旋转（rad）
    rollSpin: 3.7,         // 滚转叠加（rad，≈212°；切黑前只露最后几帧）
    pitchA: -0.90, pitchMid: -1.18, pitchEnd: -1.42,
    focusEnd: 0.55, motion: 1.0, coc: 2.0, exp: 0.72,
    finaleCurve: 1.55,     // post.setFinale 的 p 曲线（0→1）
    fallbackSec: 5.9,      // 兜底/看门狗时长（> total，含井道预载兜底）
  }),
  // ---- 以下仅调试对照，不参与成片验收 ----
  v2: Object.freeze({
    label: '失重翻滚·更晕（调试）',
    pre: 0.44, stumble: 0.34, cut: 4.06, total: 4.26, fadeDur: 0.20,
    dropAtCut: 18.0, fallbackDrop: 15.0,
    fovAdd: 55, fovCurve: 1.25, dollyFwd: 0.55,
    yawSpin: 1.15, rollSpin: 5.6,
    pitchA: -0.82, pitchMid: -1.22, pitchEnd: -1.50,
    focusEnd: 0.40, motion: 0.8, coc: 2.4, exp: 0.64,
    finaleCurve: 1.35, fallbackSec: 5.3,
    hang: 0.16, pitchWobble: 0.10,
  }),
  v3: Object.freeze({
    label: '短促冲击（调试）',
    pre: 0.34, stumble: 0.28, cut: 2.62, total: 2.80, fadeDur: 0.16,
    dropAtCut: 11.0,
    fovAdd: 30, fovCurve: 1.5, dollyFwd: 0.30,
    yawSpin: 0.35, rollSpin: 1.6,
    pitchA: -0.95, pitchMid: -1.25, pitchEnd: -1.44,
    focusEnd: 0.60, motion: 1.0, coc: 2.0, exp: 0.74,
    finaleCurve: 1.8, fallbackSec: 4.0,
  }),
});

export const FALLBACK_SEC = 4.8;   // 兼容旧测试/文档的兜底常量；实际用 preset.fallbackSec

const round3 = (v) => (Number.isFinite(v) ? +v.toFixed(3) : null);
const finPose = (p) => !!p
  && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)
  && Number.isFinite(p.pitch) && Number.isFinite(p.yaw) && Number.isFinite(p.roll)
  && Number.isFinite(p.fov);

const systemNow = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class Trip {
  constructor({
    camera, player, post, phone = null, device = null, outro = null, world = null,
    subtitles = null, camfx = null, screenUI = null, screen = null, now = null, params = null, preset = null,
  } = {}) {
    this.camera = camera;
    this.player = player;
    this.post = post || null;
    // 兼容两种装配：phone 直接是 device（旧 actors/index.js），或 { device, screen } 捆绑（新 app/assemble.js）
    const bundle = phone && typeof phone === 'object' && (phone.device || phone.screen) ? phone : null;
    this.device = device || (bundle ? bundle.device : phone) || null;
    this.screenUI = screenUI || screen || (bundle ? bundle.screen : null) || null;
    this.outro = outro;
    this.world = world;
    this.subtitles = subtitles;
    this.camfx = camfx;

    this._now = typeof now === 'function' ? now : systemNow;
    this._params = params || (typeof location !== 'undefined' && location.search
      ? new URLSearchParams(location.search) : null);

    const asked = preset || (this._params && this._params.get ? this._params.get('trip') : null);
    this.presetName = TRIP_PRESETS[asked] ? asked : DEFAULT_PRESET;
    this.preset = TRIP_PRESETS[this.presetName];

    this.state = 'idle';        // idle | fall | hold
    this.mode = 'stair';        // stair | shaft | flat
    this.t = 0;
    this._startAt = 0;
    this._reason = null;
    this.start = null;
    this.stair = null;
    this.path = null;
    this.base = null;
    this._pose = { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, fov: CFG.fov };   // 复用：热路径零分配
    this.cutT = null;
    this.cutValues = null;
    this.outroStarted = false;
    this.outroAt = null;           // = cutT + BLACK_HOLD_SEC（黑场后延迟交接）
    this.emergency = null;
    this.errors = 0;
    // 手机（第二轮：坠落全程可见，冲击帧一次 hardCut；不再有淡出）
    this.screenFade = 0;
    this.selfEmission = 1;
    this.phoneCut = false;
    this.finale = null;
    // 后期 finale 叠加层（render-visual 的 post.setFinale）
    this.finaleP = 0;
    this.finaleBlack = 0;
    this.dollyU = 0;
    this.fallbackSec = this.preset.fallbackSec || FALLBACK_SEC;
    this._postRestored = true;
    this._watchdog = null;
    this._fovApplied = null;
  }

  get active() { return this.state !== 'idle'; }

  /** 'stagger'（失衡）| 'fall'（直坠+dolly zoom）| 'black'（硬切黑/等第二幕） */
  get phase() {
    if (!this.active) return 'idle';
    if (this.state === 'hold' || this.t >= this.preset.cut) return 'black';
    return this.t < (this.preset.pre || 0) ? 'stagger' : 'fall';
  }

  get total() { return this.preset.total; }

  /** 坠落进度 0..1（dolly zoom / finale p 的归一化输入） */
  get fallU() {
    const P = this.preset;
    const span = Math.max(1e-4, P.cut - (P.pre || 0) - P.stumble);
    return clamp01((this.t - (P.pre || 0) - P.stumble) / span);
  }

  // ---------------------------------------------------------------- 生命周期
  /** 开始绊倒。幂等：已激活时返回 true。 */
  begin(arg = null) {
    if (this.active) return true;
    const P = this.preset;
    this._resetVolatile();
    this.state = 'fall';
    this._startAt = this._now();
    this.t = 0;
    this._reason = arg && typeof arg === 'object' && arg.reason ? String(arg.reason) : null;

    const cam = this.camera;
    const p = this.player;
    if (!cam || !cam.position || !cam.rotation || !p) {
      this.start = { x: 0, y: FOOT_OFFSET, z: 0, yaw: 0, pitch: 0, fov: CFG.fov };
      this._emergency('no-camera-or-player');
      return true;
    }

    this.start = {
      x: finite(cam.position.x, 0),
      y: finite(cam.position.y, FOOT_OFFSET),
      z: finite(cam.position.z, 0),
      yaw: finite(cam.rotation?.y, finite(p.yaw, 0)),
      pitch: finite(cam.rotation?.x, finite(p.pitch, 0)),
      roll: finite(cam.rotation?.z, 0),
      fov: finite(cam.fov, CFG.fov),
    };
    this._fovApplied = this.start.fov;

    // 相机脚本接管期间不参与鼠标 / lookOverride；同时把 pitch 压到"手机在画面内"的角度
    try { setLookOverride(p, 'trip-takeover-clear', null); } catch (e) { /* 可选日志 */ }
    this._pitchBefore = {
      pitch: Number.isFinite(p.pitch) ? p.pitch : 0,
      targetPitch: Number.isFinite(p.targetPitch) ? p.targetPitch : (Number.isFinite(p.pitch) ? p.pitch : 0),
    };
    p.targetYaw = this.start.yaw;
    if (p.vel && typeof p.vel.set === 'function') p.vel.set(0, 0, 0);
    if ('vy' in p) p.vy = 0;
    if ('walkSpeedMul' in p) p.walkSpeedMul = 1;

    this.stair = this._resolveStair(this._readStairInfo(arg));
    this.mode = this._pickMode();
    // Round4：超长坠落依赖 world-guidance 的井道分帧预载（fallInfo/preloadShaft）；
    // 接口缺失/未就绪 → 用 fallbackDrop 安全兜底（不进虚空）。
    this._setupWorldFall();
    this._buildPath();

    // 后期基准：每帧写绝对值（不是累乘），避免和 cameraFX / outro 的写入口叠加累积
    const post = this.post;
    const dof = post && post.dof;
    this.base = {
      focus: finite(dof && dof.focusDistance, 5.0),
      strength: finite(dof && dof.strength, 0.008),
      maxCoc: finite(dof && dof.maxCoc, 0.007),
      motion: finite(dof && dof.motionBlur, 0.3),
      exposure: finite(post && post.exposureScale, 1),
      sat: finite(post && post.satScale, 1.02),
      fade: finite(post && post.fade, 1),
      fadeLock: !!(post && post.fadeLock),
    };

    // 手机：坠落全程保持可见（不淡出）；冲击帧才 hardCut
    this.finale = applyPhoneFinale(this.device, this.screenUI);
    this._phoneVisible();
    this._phoneHold(true);

    // 后期 finale 叠加层：begin 时清零（p=0/black=0）
    this._applyFinale(0, 0);

    // trip 期间不推进剧情、不出字幕（清掉残留标语）
    if (this.subtitles && typeof this.subtitles.clear === 'function') {
      try { this.subtitles.clear(); } catch (e) { /* 字幕层可选 */ }
    }
    this._setCamfxTrip(true);
    this._armWatchdog();
    return true;
  }

  /** 每帧推进（player.update 之后、post.render 之前）。时间来自真实时钟，dt 只为签名兼容。 */
  update(dt) { // eslint-disable-line no-unused-vars
    if (!this.active) return;
    this.t = Math.max(0, (this._now() - this._startAt) / 1000);
    try {
      this._step(this.t);
    } catch (e) {
      this.errors++;
      this._emergency('exception:' + (e && e.message ? e.message : e));
    } finally {
      // 新 app（app.js step 12）不单独推进 outro：黑场交接由 trip 带着走到 done。
      // 旧 main.js 也会自己调 outro.update —— 那只是重复同一次绝对时间求值（幂等）。
      this._pumpOutro(dt);
    }
  }

  _pumpOutro(dt) {
    const o = this.outro;
    if (!o || typeof o.update !== 'function') return;
    try { o.update(dt); } catch (e) { this.errors++; }
  }

  /** 测试/重播：恢复 post/相机 fov/手机，回到 idle；可再次 begin（单测按重复循环验证）。 */
  reset() {
    this._clearWatchdog();
    if (this.finale) {
      try { this.finale.reset(); } catch (e) { /* 手机可选 */ }
    }
    // 若 phone-visual 的硬隐藏接口存在，先解除（否则下一次 trip 手机永远不见）
    this._hardHidden(false);
    this._phoneHold(false);
    // 恢复接管前的视线状态（手机在画面内的临时 pitch 不能泄漏）
    if (this._pitchBefore && this.player) {
      if (Number.isFinite(this._pitchBefore.pitch)) this.player.pitch = this._pitchBefore.pitch;
      if (Number.isFinite(this._pitchBefore.targetPitch)) this.player.targetPitch = this._pitchBefore.targetPitch;
    }
    this._pitchBefore = null;
    // fov 恢复（dolly zoom 不能泄漏到下一幕/下一轮）
    this._restoreFov();
    // finale 叠加层复位（render-visual 提供；缺 API 时也把状态归零）
    this._resetFinale();
    this._restorePost(true);
    this._setCamfxTrip(false);
    this.state = 'idle';
    this.t = 0;
    this._startAt = 0;
    this.cutT = null;
    this.cutValues = null;
    this.outroStarted = false;
    this.emergency = null;
    this.errors = 0;
    this._reason = null;
    this.base = null;
    this._postRestored = true;
    this.screenFade = 0;
    this.selfEmission = 1;
    this.phoneCut = false;
    this.finaleP = 0;
    this.finaleBlack = 0;
    this.dollyU = 0;
    this._fovApplied = null;
  }

  // ---------------------------------------------------------------- 内部：时间轴
  _step(t) {
    const P = this.preset;
    if (this.state === 'hold') {
      this._applyFrozen();
      // 黑场保持到外壳 transition：每帧断言 finale black=1（幂等；不碰 post.fade）
      this._applyFinale(1, 1);
      if (!this._postRestored && this.cutT != null && t >= this.cutT + P.fadeDur) {
        this._restorePost();
        this._postRestored = true;
      }
      // R14：黑场保持 5s 后再交接到第二幕（trip 继续保证 black=1）
      if (!this.outroStarted && this.outroAt != null && t >= this.outroAt) this._startOutro();
      return;
    }
    if (t >= (this.fallbackSec || FALLBACK_SEC)) { this._emergency('watchdog'); return; }
    if (t >= P.cut) { this._cut(t); return; }
    this._syncWorldFall();

    const pose = this._poseAt(t);
    if (!finPose(pose)) throw new Error('non-finite pose');
    this.dollyU = this._dollyU(t);
    this._applyPose(pose);
    this._applyPost(t);
    this._applyFinale(this._finaleProgress(t), 0);
    // 手机全程可见：不做任何 fade/hardCut（硬切只在 _cut）
  }

  _cut(t) {
    if (this.cutT == null) {
      this.cutT = t;
      this.cutValues = this._safePose(this.preset.cut);
      this._applyPose(this.cutValues);
      // 冲击帧同一帧：手机硬切隐形 + 后期像素级全黑
      this._hardCutPhone();
      this._applyFinale(1, 1);
      this.state = 'hold';
      // R14：不立刻交接，先保持全黑 5s（render 的电池 HUD 完成 2s 固定 + 3s 渐隐）
      this.outroAt = t + BLACK_HOLD_SEC;
      this._clearWatchdog();
    }
    this._applyFrozen();
    this._applyFinale(1, 1);
  }

  /** 异常/超时兜底：冻结当前可见姿态 → 手机硬切 + 全黑 → 立刻交接 */
  _emergency(reason) {
    this.emergency = this.emergency || String(reason);
    try {
      if (this.state !== 'hold') {
        this.cutT = this.cutT == null ? finite(this.t, 0) : this.cutT;
        this.cutValues = this._safePose(Math.min(finite(this.t, 0), this.preset.cut));
        this.state = 'hold';
        try { this._applyPose(this.cutValues); } catch (e) { this.errors++; }
        try { this._hardCutPhone(); } catch (e) { this.errors++; }
      }
      try { this._applyFinale(1, 1); } catch (e) { this.errors++; }
    } catch (e) {
      this.errors++;
    } finally {
      try {
        this._startOutro();
      } catch (e) {
        // 交接路径本身失败也不能让 rAF 抛：至少把画面锁黑
        this.errors++;
        try {
          if (this.post && typeof this.post.setFinale === 'function') this.post.setFinale({ p: 1, black: 1 });
          else if (this.post) { this.post.fade = 0; this.post.fadeLock = true; }
        } catch (e2) { /* ignore */ }
      }
      this._clearWatchdog();
    }
  }

  _startOutro() {
    if (this.outroStarted) return;
    this.outroStarted = true;
    if (this.outro && typeof this.outro.start === 'function') {
      // 先让 outro 记录它开始前的 post 基准（fade/fadeLock），再交接；
      // fast 快速黑场 + 交接 payload 全部由 outro 负责（1800/1200/act2 冻结）。
      // 注意：post.fade/fadeLock 的唯一写者是 outro，trip 不碰（第二轮 finale 层只写 setFinale）。
      this.outro.start(null, {
        fast: true,
        screenFade: this.screenFade,
        selfEmission: this.selfEmission,
      });
      return;
    }
    // 没有 outro（纯逻辑测试/宿主降级）：直接黑场，保证不会留一帧可见画面
    if (this.post) {
      if (typeof this.post.setFinale === 'function') this.post.setFinale({ p: 1, black: 1 });
      this.post.fade = 0;
      this.post.fadeLock = true;
    }
  }

  /** 兜底计时器：时间轴时间到达 fallbackSec 时强制交接（rAF 冻住也有效）。 */
  _armWatchdog() {
    this._clearWatchdog();
    if (typeof setTimeout !== 'function') return;
    const limit = Math.max(1.0, this.fallbackSec || FALLBACK_SEC);
    const arm = (ms) => {
      this._watchdog = setTimeout(() => {
        this._watchdog = null;
        if (!this.active || this.state === 'hold') return;
        const elapsed = Math.max(0, (this._now() - this._startAt) / 1000);
        if (elapsed >= limit) {
          this.t = Math.max(this.t, elapsed);
          this._emergency('timeout');
          return;
        }
        arm(Math.min(1000, Math.max(100, Math.ceil((limit - elapsed) * 1000))));
      }, ms);
      if (this._watchdog && typeof this._watchdog.unref === 'function') this._watchdog.unref();
    };
    arm(Math.ceil(limit * 1000));
  }

  _clearWatchdog() {
    if (this._watchdog && typeof clearTimeout === 'function') clearTimeout(this._watchdog);
    this._watchdog = null;
  }

  // ---------------------------------------------------------------- 内部：相机/后期/手机
  _applyPose(pose) {
    const cam = this.camera;
    cam.position.set(pose.x, pose.y, pose.z);
    cam.rotation.set(pose.pitch, pose.yaw, pose.roll);
    // dolly zoom 的 FOV 通道：每帧写 camera.fov；post 用当前 fov 投影（render-visual 已适配）
    if (Number.isFinite(pose.fov)) {
      const cur = finite(cam.fov, this._fovApplied == null ? pose.fov : this._fovApplied);
      if (Math.abs(pose.fov - cur) > FOV_EPS) {
        cam.fov = pose.fov;
        if (typeof cam.updateProjectionMatrix === 'function') cam.updateProjectionMatrix();
        this._fovApplied = pose.fov;
      } else if (!Number.isFinite(cam.fov)) {
        cam.fov = pose.fov;
        if (typeof cam.updateProjectionMatrix === 'function') cam.updateProjectionMatrix();
        this._fovApplied = pose.fov;
      }
    }
    const p = this.player;
    if (!p) return;
    if (p.pos) {
      p.pos.y = pose.y - FOOT_OFFSET;
      p.feet = p.pos.y;
    }
    if ('viewFeet' in p) p.viewFeet = p.pos ? p.pos.y : pose.y - FOOT_OFFSET;
    if ('vy' in p) p.vy = 0;
    this.device?.setReleaseTime?.(this.t);

  }

  _applyFrozen() {
    if (this.cutValues) this._applyPose(this.cutValues);
  }

  _restoreFov() {
    const cam = this.camera;
    if (!cam) return;
    const f = this.start && Number.isFinite(this.start.fov) ? this.start.fov : CFG.fov;
    try {
      cam.fov = f;
      if (typeof cam.updateProjectionMatrix === 'function') cam.updateProjectionMatrix();
    } catch (e) { /* 相机可选 */ }
    this._fovApplied = f;
  }

  _applyPost(t) {
    const post = this.post;
    if (!post || !this.base) return;
    const P = this.preset;
    const u = clamp01(t / 0.32);
    const dof = post.dof;
    if (dof) {
      const m0 = this.base.motion;
      const pm = this.mode === 'flat' ? 0.6 : P.focusEnd;
      dof.focusDistance = this.base.focus + (pm - this.base.focus) * u;
      dof.strength = Math.max(0.001, this.base.strength * (1 + 0.5 * u));
      dof.maxCoc = this.base.maxCoc * (1 + (P.coc - 1) * u);
      // ★ 绝对值写（不是 +=）：cameraFX 的累加曾把 motionBlur 顶到 1 永不回落（recon S-03）
      dof.motionBlur = m0 + (P.motion - m0) * u;
    }
    post.exposureScale = this.base.exposure * (1 - (1 - P.exp) * u);
    post.satScale = this.base.sat * (1 - 0.25 * u);
  }

  /** 全黑后把 trip 写过的后期参数还原到 begin 基准（fade/finale 保持黑） */
  _restorePost(hard = false) {
    const post = this.post;
    if (!post || !this.base) return;
    const dof = post.dof;
    if (dof) {
      dof.focusDistance = this.base.focus;
      dof.strength = Math.max(0.001, this.base.strength);
      dof.maxCoc = this.base.maxCoc;
      dof.motionBlur = this.base.motion;
    }
    post.exposureScale = this.base.exposure;
    post.satScale = this.base.sat;
    if (hard) {
      post.fade = this.base.fade;
      post.fadeLock = this.base.fadeLock;
    }
  }

  // ---------------------------------------------------------------- 内部：后期 finale 叠加层
  /** p：0..1 终局强度；black：0..1 硬黑（render-visual 的 post.setFinale 契约） */
  _applyFinale(p, black) {
    const post = this.post;
    const pv = clamp01(finite(p, 0));
    const bv = clamp01(finite(black, 0));
    this.finaleP = pv;
    this.finaleBlack = bv;
    if (!post) return;
    if (typeof post.setFinale === 'function') {
      try { post.setFinale({ p: pv, black: bv }); } catch (e) { this.errors++; }
      return;
    }
    // 降级（render-visual 的 finale 层未就绪）：硬黑至少用 post.fade 兜住像素级全黑
    if (bv >= 1) {
      try { post.fade = 0; post.fadeLock = true; } catch (e) { /* ignore */ }
    }
  }

  _resetFinale() {
    const post = this.post;
    if (!post) return;
    try {
      if (typeof post.resetFinale === 'function') post.resetFinale();
      else if (typeof post.setFinale === 'function') post.setFinale({ p: 0, black: 0 });
    } catch (e) { /* 后期可选 */ }
    this.finaleP = 0;
    this.finaleBlack = 0;
  }

  _dollyU(t) {
    const P = this.preset;
    const span = Math.max(1e-4, P.cut - (P.pre || 0) - P.stumble);
    return Math.pow(clamp01((t - (P.pre || 0) - P.stumble) / span), 1.25);
  }

  _finaleProgress(t) {
    const P = this.preset;
    const span = Math.max(1e-4, P.cut - (P.pre || 0) - P.stumble);
    const u = clamp01((t - (P.pre || 0) - P.stumble) / span);
    return Math.pow(u, P.finaleCurve || 1.55);
  }

  // ---------------------------------------------------------------- 内部：手机（可见 → 硬切）
  /** 坠落开始：保证手机可见（解除上一次的硬隐藏 / 归零黑屏与剪影） */
  _phoneVisible() {
    this.screenFade = 0;
    this.selfEmission = 1;
    this.phoneCut = false;
    this._hardCutDone = false;
    const f = this.finale;
    if (f) {
      // 先 reset 清掉上一轮 hardCut 留下的内部状态（screenFade/hardHidden/legacy cover），再显式置可见
      try { if (typeof f.reset === 'function') f.reset(); } catch (e) { /* 手机可选 */ }
      try { f.setScreenFade(0); f.setSelfEmission(1); } catch (e) { /* 手机可选 */ }
    }
    this._hardHidden(false);
  }

  /** 冲击帧：手机硬切隐形（黑屏 + 自发光 0 + 硬隐藏；幂等，不做淡出） */
  _hardCutPhone() {
    if (this.phoneCut) return;
    this.phoneCut = true;
    this.screenFade = 1;
    this.selfEmission = 0;
    const f = this.finale;
    let done = false;
    try {
      if (f && typeof f.hardCut === 'function') { f.hardCut(); done = true; }
    } catch (e) { this.errors++; }
    if (!done && f) {
      // 降级：等价合成（瞬时黑屏 + 剪影 + 硬隐藏）
      try { f.setScreenFade(1); f.setSelfEmission(0); } catch (e) { this.errors++; }
    }
    this._hardHidden(true);
  }

  _hardHidden(on) {
    const d = this.device;
    if (!d || typeof d.setHardHidden !== 'function') return;
    try { d.setHardHidden(!!on); } catch (e) { /* 手机可选 */ }
  }

  /** 触发时从当前握姿脱手，重播时还给握持控制。 */
  _phoneHold(on) {
    this.device?.setTripHold?.(on, (this.preset.pre || 0) + this.preset.stumble);
  }

  _setCamfxTrip(on) {
    const fx = this.camfx || (this.player && this.player.cameraFX) || null;
    if (!fx || typeof fx.setTripActive !== 'function') return;
    try { fx.setTripActive(!!on); } catch (e) { /* ignore */ }
  }

  // ---------------------------------------------------------------- 内部：楼梯/路径
  _readStairInfo(arg) {
    if (!arg || typeof arg !== 'object') return null;
    if (arg.stairInfo && typeof arg.stairInfo === 'object') return arg.stairInfo;
    if (Array.isArray(arg.targets) || arg.ok !== undefined) return arg;
    return null;
  }

  _floorOf(y) {
    return Math.round((finite(y, FOOT_OFFSET) - FOOT_OFFSET) / CFG.floorH);
  }

  /** 楼梯信息：优先 director/narrative 给的 stairInfo，否则扫 world.chunks 里最近的 stair 区块 */
  _resolveStair(info) {
    const targets = info && Array.isArray(info.targets) ? info.targets : null;
    const t = targets && targets[0];
    if (t && Number.isFinite(t.x)) {
      return {
        ox: t.x,
        f: Number.isFinite(t.f) ? t.f : this._floorOf(this.start ? this.start.y : 0),
        landingZ: Number.isFinite(t.z) ? t.z : LANDING_Z,
      };
    }

    const chunks = this.world && this.world.chunks;
    if (!chunks || typeof chunks.values !== 'function' || !this.player || !this.player.pos) return null;
    let best = null;
    try {
      for (const rec of chunks.values()) {
        if (!rec || rec.type !== 'stair' || !Number.isFinite(rec.wx)) continue;
        const d = Math.hypot(rec.wx - this.player.pos.x, finite(rec.f, 0) * CFG.floorH - this.player.pos.y)
          + Math.abs(finite(rec.wz, 12) - 12);
        if (!best || d < best.d) best = { rec, d };
      }
    } catch (e) {
      return null;
    }
    if (!best) return null;
    return { ox: best.rec.wx, f: finite(best.rec.f, 0), landingZ: LANDING_Z };
  }

  /** 玩家在楼梯口/楼梯间内 → stair / shaft；都不满足 → flat（无楼梯的兜底） */
  _pickMode() {
    const stair = this.stair;
    const s = this.start;
    if (!stair || !s) return 'flat';
    const dx = Math.abs(s.x - stair.ox);
    const dz = Math.abs(s.z - stair.landingZ);
    const dy = Math.abs(s.y - FOOT_OFFSET - stair.f * CFG.floorH);
    const inBay = dx < 2.35 && s.z > stair.landingZ - 0.4 && s.z < stair.landingZ + 8.9;
    const onStairs = dy > 0.8;
    // 已经走进楼梯间（踩在梯段/中平台上）→ 就地落井，避免相机瞬移到楼梯口穿模
    if (inBay && (onStairs || s.z > stair.landingZ + 1.2) && dy < 6.0) return 'shaft';
    if (dx < 9.5 && dz < 9.5 && dy < 3.2) return 'stair';
    return 'flat';
  }

  /**
   * Round4：超长坠落的 world 侧准备（world-guidance 冻结接口）。
   *   ensureFallStair({x,z,feet,dirX,dirZ}) → {ok,column,...}
   *   preloadShaft({cx,floors,budgetMsPerFrame}) → {ok,column,topFloor,floors,ready,pending,done}（同步登记、分帧建）
   *   fallInfo() → {active,column,floor,floors,readyFloors,readyTo,target,done}
   * 接口缺失/未就绪：dropAtCut = min(preset.dropAtCut, fallbackDrop)，绝不进虚空。
   */
  _setupWorldFall() {
    const P = this.preset;
    const s = this.start;
    const w = this.world;
    const fw = {
      api: false, column: null, floors: 0, readyFloors: 0, readyTo: null,
      preload: false, fallback: true, truncated: false, latched: false, dropAtCut: 0,
      fallbackDrop: finite(P.fallbackDrop, 15),
    };
    this.fallWorld = fw;
    this.dropAtCut = Math.min(P.dropAtCut, fw.fallbackDrop);
    fw.dropAtCut = this.dropAtCut;
    if (!w || !s) return;
    let column = null;
    let full = false;
    try {
      if (typeof w.ensureFallStair === 'function') {
        fw.api = true;
        const r = w.ensureFallStair({
          x: s.x, z: s.z,
          feet: finite(this.player && this.player.feet, s.y - CFG.eyeHeight),
          dirX: 0, dirZ: 1,
        });
        if (r && r.ok !== false && Number.isFinite(r.column)) column = r.column;
      }
      const wantFloors = Math.max(20, Math.ceil(P.dropAtCut / CFG.floorH));
      if (column != null && typeof w.preloadShaft === 'function') {
        const pr = w.preloadShaft({ cx: column, floors: wantFloors });
        fw.preload = !!(pr && pr.ok !== false);
        if (Number.isFinite(pr && pr.floors)) fw.floors = pr.floors | 0;
      }
      if (typeof w.fallInfo === 'function') {
        const fi = w.fallInfo();
        if (fi && fi.active) {
          full = true;
          fw.column = Number.isFinite(fi.column) ? fi.column : column;
          fw.floors = (fi.floors | 0) || fw.floors;
          fw.readyFloors = fi.readyFloors | 0;
          fw.readyTo = Number.isFinite(fi.readyTo) ? fi.readyTo : null;
        }
      } else if (column != null && fw.preload) {
        full = true;   // 旧 world：只要有预载入口就按全落差
      }
    } catch (e) { full = false; }
    if (fw.column == null && column != null) fw.column = column;
    fw.fallback = !full;
    this.dropAtCut = full ? P.dropAtCut : Math.min(P.dropAtCut, fw.fallbackDrop);
    fw.dropAtCut = this.dropAtCut;
  }

  _readFallInfo() {
    const w = this.world;
    if (!w || typeof w.fallInfo !== 'function') return null;
    try {
      const fi = w.fallInfo();
      return fi && fi.active ? fi : null;
    } catch (e) { return null; }
  }

  /**
   * 坠落起点（pre+stumble）钉住一次"世界就绪落差"：
   *   · fallInfo 不可用 / 未激活 / readyFloors=0 → 已用 fallbackDrop 安全兜底；
   *   · 就绪 ≥1 层 → 保持全落差（预载队列在 3.2s 坠落中继续建，不会中途进虚空）；
   * 一次性 latch，保证姿态仍是 t 的纯函数（不随帧抖动）。
   */
  _syncWorldFall() {
    const fw = this.fallWorld;
    if (!fw || fw.latched || fw.fallback) return;
    const P = this.preset;
    if (this.t < (P.pre || 0) + P.stumble) return;
    const fi = this._readFallInfo();
    if (!fi) return;
    const ready = fi.readyFloors | 0;
    const floors = (fi.floors | 0) || fw.floors || 0;
    fw.readyFloors = ready;
    fw.readyTo = Number.isFinite(fi.readyTo) ? fi.readyTo : null;
    if (floors > 0) fw.floors = floors;
    // world-guidance 实测：24 层预载在 22 帧≈0.37s 完成（远早于 fall 起点 0.76s）；
    // 若极端情况下到坠落起点仍不足 20 层，按已就绪层数收短（readyTo 语义），不足则 15m 安全兜底。
    if (ready >= 20) {
      // 全落差：20+ 层已就绪，放开 96m 超长坠落
    } else if (ready > 0) {
      this.dropAtCut = Math.max(fw.fallbackDrop, Math.min(P.dropAtCut, ready * CFG.floorH));
      fw.truncated = true;
    } else {
      // 预载尚未产出任何楼板：立即安全收短，绝不进虚空
      this.dropAtCut = Math.min(P.dropAtCut, fw.fallbackDrop);
      fw.fallback = true;
    }
    fw.dropAtCut = this.dropAtCut;
    fw.latched = true;
    fw.latchedAt = round3(this.t);
    this.g = (2 * this.dropAtCut) / (this.fallSpan * this.fallSpan);
    this.endSpeed = this.g * this.fallSpan;
  }

  _buildPath() {
    const P = this.preset;
    const s = this.start;
    this.fallSpan = Math.max(1e-4, P.cut - (P.pre || 0) - P.stumble);
    this.g = (2 * this.dropAtCut) / (this.fallSpan * this.fallSpan);
    this.endSpeed = this.g * this.fallSpan;
    // 井道方向（前冲用）：路径北向（z 增大）；flat 时沿玩家朝向
    this.fwdZ = 1;
    this.fwdX = 0;
    const slotNear = CFG.chunk * 0.5 + STAIR_FALL_SLOT.near;
    const slotFar = CFG.chunk * 0.5 + STAIR_FALL_SLOT.far;
    const slotCenter = (slotNear + slotFar) * 0.5;
    this.fallWallZ = slotFar - 0.20;

    if (this.mode === 'shaft') {
      const L = this.stair.landingZ;
      const zIn = Math.min(slotCenter, Math.max(L + 2.1, s.z));
      this.path = {
        zB: zIn, zC: zIn, zD: slotCenter - 0.1, zE: slotCenter + 0.04,
        xB: this.stair.ox, xC: this.stair.ox, xD: this.stair.ox, xE: this.stair.ox,
      };
      this.y0 = s.y;
      this.yEdge = s.y - 0.22;
      this.ox = this.stair.ox;
      return;
    }

    const ox = this.mode === 'stair' ? this.stair.ox : s.x;
    const L = this.mode === 'stair' ? this.stair.landingZ : s.z;
    // 楼梯局部路径（世界坐标）：楼梯口 → 第二跑 → 中平台北缘 → 竖直井道（x=ox 的井）
    this.path = {
      zB: L + 1.55, zC: slotNear - 0.65, zD: slotCenter - 0.12, zE: slotCenter + 0.04,
      xB: ox + 1.18, xC: ox + 1.18, xD: ox + 0.55, xE: ox + 0.42,
    };
    this.y0 = s.y;
    this.yEdge = s.y - 0.55;
    this.ox = ox;
    if (this.mode === 'flat') {
      // flat：沿玩家朝向"前冲"（three: forward = (-sin yaw, 0, -cos yaw)）
      this.fwdX = -Math.sin(finite(s.yaw, 0));
      this.fwdZ = -Math.cos(finite(s.yaw, 0));
    }
  }

  // ---------------------------------------------------------------- 内部：相机姿态（t 的纯函数，含 fov）
  /** 写入并返回复用的 _pose 对象（热路径零分配）；调用方不得长期持有返回值。 */
  _poseAt(t, out = this._pose) {
    const P = this.preset;
    const s = this.start;
    const path = this.path;
    const pre = P.pre || 0;
    const baseFov = finite(s.fov, CFG.fov);

    // ---- 0 ~ pre：失衡顿挫（U16："需要再顿一下、摇晃一下告诉玩家要摔倒了"）
    //  0~16%   还基本站着；16~50% 倒下去；50~66% **停住**（那一"顿"）；66~86% 想站稳；86~100% 回到 0
    if (t < pre) {
      const u = clamp01(t / pre);
      const dip = sampleKeys([[0, 0], [0.16, 0.15], [0.50, 1.0], [0.66, 0.96], [0.86, 0.32], [1, 0]], u, true);
      const wob = Math.sin(u * Math.PI * 2.4) * dip;          // 左右各摆一次
      out.x = s.x + 0.045 * wob;
      out.y = s.y - 0.10 * dip;
      out.z = s.z + 0.06 * dip;
      out.pitch = s.pitch - 0.16 * dip;
      out.yaw = s.yaw + 0.05 * wob;
      out.roll = (s.roll || 0) * (1 - u) - 0.11 * dip + 0.02 * wob;
      out.fov = baseFov;
      return out;
    }

    const t2 = t - pre;
    const hit = impactSample(t2, 1.7);     // 绊倒第一段复用撞击语言（强度 1.7）
    const st = P.stumble;
    const span = Math.max(1e-4, P.cut - pre - st);
    const uF = clamp01((t2 - st) / span);  // 0..1 整个坠落/变焦进度

    // ---- y：失衡期插值，之后弹道（g = 2·drop/span²，落点速度 = g·span）
    let y;
    if (t2 < st) {
      const u = clamp01(t2 / st);
      const e = u * u * (3 - 2 * u);
      y = s.y + (this.yEdge - s.y) * e + hit.eyeDrop;
    } else {
      const tf = t2 - st;
      let drop;
      if (P.hang) {
        // v2 调试：先失重悬停（等效加速度从 0.15g 爬升），再做自由落体
        const hang = P.hang;
        if (tf < hang) {
          const u = tf / hang;
          drop = 0.5 * this.g * 0.15 * tf * tf * u * 0.5;
        } else {
          const a0 = tf - hang;
          const v0 = this.g * 0.15 * hang * 0.25;
          drop = this.g * 0.15 * hang * hang * 0.125 + v0 * a0 + 0.5 * this.g * a0 * a0;
        }
      } else {
        drop = 0.5 * this.g * tf * tf;
      }
      y = this.yEdge - drop + hit.eyeDrop * Math.exp(-tf / 0.3);
    }

    // ---- x / z：踏空 → 第二跑 → 中平台北缘 → 井道（shaft：原地落井）+ 前冲（dolly）
    const uA = clamp01(t2 / st);
    const eA = uA * uA * (3 - 2 * uA);
    let x;
    let z;
    if (this.mode === 'stair') {
      x = s.x + (path.xB - s.x) * eA;
      z = s.z + (path.zB - s.z) * eA;
      if (t2 >= st) {
        x = sampleKeys([[0, path.xB], [0.22, path.xB], [0.55, path.xD], [1, path.xE]], uF, true);
        z = sampleKeys([[0, path.zB], [0.32, path.zC], [0.53, path.zD], [1, path.zE]], uF, true);
      }
    } else if (this.mode === 'shaft') {
      x = s.x + (path.xB - s.x) * eA;
      z = s.z + (path.zB - s.z) * eA;
      if (t2 >= st) {
        x = path.xB;
        z = sampleKeys([[0, path.zB], [0.39, path.zD], [1, path.zE]], uF, true);
      }
    } else {
      x = s.x + hit.sideX;
      z = s.z;
    }
    x += hit.sideX * 0.6;

    // ---- 前冲（dolly zoom 的"推"）：沿井道/朝向方向推进，限制在井内
    const dollyU = uF * uF;
    const fwd = P.dollyFwd * dollyU;
    x += this.fwdX * fwd;
    z += this.mode === 'flat' ? this.fwdZ * fwd : Math.min(P.dollyFwd, Math.max(0, this.fallWallZ - z)) * dollyU;

    // ---- pitch / yaw / roll：下落 + 旋转 + 滚转叠加（越接近冲击帧越快）
    let pitch;
    let yaw;
    let roll;
    let fov;
    const spinU = Math.pow(uF, 1.9);
    if (t2 < st) {
      pitch = s.pitch + (P.pitchA - s.pitch) * eA + hit.pitch;
      yaw = s.yaw + 0.05 * eA + hit.yaw;
      roll = hit.roll;
      fov = baseFov + P.fovAdd * FOV_LEAD * eA;
    } else {
      pitch = sampleKeys([[0, P.pitchA], [0.45, P.pitchMid], [1, P.pitchEnd]], uF, true)
        + hit.pitch * Math.exp(-7 * (t2 - st));
      yaw = s.yaw + 0.05 + P.yawSpin * spinU;
      roll = hit.roll + P.rollSpin * spinU;
      if (P.pitchWobble) pitch += Math.sin(uF * Math.PI * 2.2) * P.pitchWobble * uF;
      // 坠落时的轻微高频抖动（速度感，越到末段越强）
      roll += Math.sin(t2 * 37) * 0.006 * uF * uF;
      pitch += Math.sin(t2 * 29 + 1.3) * 0.004 * uF * uF;
      // ★ dolly zoom：FOV 与"下落/前冲"反向拉大（空间被拉长）
      //   从 stagger 段结束值（base + add*FOV_LEAD）**续起**，避免交界处回弹（QA 红项）
      const halfRad = Math.PI / 360;
      const startLens = Math.tan((baseFov + P.fovAdd * FOV_LEAD) * halfRad);
      const endLens = Math.tan((baseFov + P.fovAdd) * halfRad);
      // A constant reference size requires focal length proportional to subject distance.
      const approach = dollyU * (1 - startLens/endLens);
      fov = Math.atan(startLens / (1 - approach)) / halfRad;
    }
    out.x = x;
    out.y = y;
    out.z = z;
    out.pitch = pitch;
    out.yaw = yaw;
    out.roll = roll;
    out.fov = fov;
    return out;
  }

  _safePose(t) {
    let pose = null;
    try { pose = this._poseAt(finite(t, 0)); } catch (e) { pose = null; }
    if (finPose(pose)) {
      return {
        x: pose.x, y: pose.y, z: pose.z,
        pitch: pose.pitch, yaw: pose.yaw, roll: pose.roll, fov: pose.fov,
      };
    }
    const s = this.start || { x: 0, y: FOOT_OFFSET, z: 0, yaw: 0, pitch: 0, fov: CFG.fov };
    return {
      x: s.x, y: s.y - 0.6, z: s.z,
      pitch: finite(s.pitch, -0.4) - 0.6,
      yaw: s.yaw,
      roll: 0,
      fov: Math.max(finite(s.fov, CFG.fov), CFG.fov + 12),
    };
  }

  _resetVolatile() {
    this.t = 0;
    this.cutT = null;
    this.cutValues = null;
    this.outroStarted = false;
    this.emergency = null;
    this.errors = 0;
    this.screenFade = 0;
    this.selfEmission = 1;
    this.phoneCut = false;
    this.finaleP = 0;
    this.finaleBlack = 0;
    this.dollyU = 0;
    this._postRestored = false;
    this._pitchBefore = null;
    this._hardCutDone = false;
    this._fovApplied = null;
    this.fallbackSec = this.preset.fallbackSec || FALLBACK_SEC;
  }

  // ---------------------------------------------------------------- 调试/测试
  /** 可序列化快照（单元测试断言时间轴/相机/手机/后期所有关键量） */
  snapshot() {
    const cam = this.camera;
    const post = this.post;
    const P = this.preset;
    return {
      blackHoldSec: BLACK_HOLD_SEC,
      outroAt: this.outroAt,
      outroStarted: this.outroStarted,
      active: this.active,
      state: this.state,
      phase: this.phase,
      mode: this.mode,
      preset: this.presetName,
      reason: this._reason,
      t: round3(this.t),
      cutT: this.cutT == null ? null : round3(this.cutT),
      total: P.total,
      fadeDur: P.fadeDur,
      pre: P.pre,
      fallDuration: round3(P.cut - P.pre),
      fallSpan: round3(this.fallSpan || 0),
      dropAtCut: round3(this.dropAtCut),
      floors: round3((this.dropAtCut || 0) / CFG.floorH),
      g: round3(this.g),
      endSpeed: round3(this.endSpeed),
      fallWorld: this.fallWorld ? {
        api: !!this.fallWorld.api, column: this.fallWorld.column,
        floors: this.fallWorld.floors, readyFloors: this.fallWorld.readyFloors,
        readyTo: this.fallWorld.readyTo, preload: !!this.fallWorld.preload,
        fallback: !!this.fallWorld.fallback, truncated: !!this.fallWorld.truncated, latched: !!this.fallWorld.latched,
        dropAtCut: round3(this.fallWorld.dropAtCut),
      } : null,
      blackStartT: P.cut,
      fullBlackT: round3(P.cut),
      fallU: +this.fallU.toFixed(3),
      dollyU: round3(this.dollyU),
      cam: cam ? {
        x: round3(cam.position.x),
        y: round3(cam.position.y),
        z: round3(cam.position.z),
        pitch: round3(cam.rotation.x),
        yaw: round3(cam.rotation.y),
        roll: round3(cam.rotation.z),
        fov: round3(cam.fov),
      } : null,
      fade: post ? round3(post.fade) : null,
      finaleP: round3(this.finaleP),
      finaleBlack: round3(this.finaleBlack),
      screenFade: round3(this.screenFade),
      selfEmission: round3(this.selfEmission),
      phoneCut: !!this.phoneCut,
      outroStarted: !!this.outroStarted,
      outroDone: !!(this.outro && this.outro.done),
      postRestored: !!this._postRestored,
      errors: this.errors,
      emergency: this.emergency,
      phone: this.finale ? this.finale.snapshot() : null,
    };
  }

  /** 旧测试/调试兼容（actors-trip*.mjs、dbg-outro.mjs 读取这些字段） */
  getStats() {
    const cam = this.camera;
    return {
      active: this.active,
      state: this.state,
      phase: this.phase,
      mode: this.mode,
      preset: this.presetName,
      t: +this.t.toFixed(2),
      cutT: this.cutT == null ? null : +this.cutT.toFixed(2),
      camX: cam ? +cam.position.x.toFixed(2) : null,
      camY: cam ? +cam.position.y.toFixed(2) : null,
      camZ: cam ? +cam.position.z.toFixed(2) : null,
      camRoll: cam ? +cam.rotation.z.toFixed(3) : null,
      camPitch: cam ? +cam.rotation.x.toFixed(3) : null,
      camFov: cam && Number.isFinite(cam.fov) ? +cam.fov.toFixed(2) : null,
      fade: this.post ? +this.post.fade.toFixed(3) : null,
      finaleP: +this.finaleP.toFixed(3),
      finaleBlack: +this.finaleBlack.toFixed(3),
      screenFade: +this.screenFade.toFixed(3),
      selfEmission: +this.selfEmission.toFixed(3),
      phoneCut: !!this.phoneCut,
      outroStarted: !!this.outroStarted,
      end: this.outro ? !!this.outro.done : (this.state === 'hold' && !!this._postRestored),
      errors: this.errors,
    };
  }
}

/** 兼容别名（旧 main.js / actors/index.js / 旧测试仍 new TripDirector） */
export class TripDirector extends Trip {}

export default Trip;
