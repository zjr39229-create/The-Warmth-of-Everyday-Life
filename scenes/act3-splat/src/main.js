// 第三幕 · 市井烟火 —— 主接线：加载 → 机位/演员 → 外壳协议 → 分镜时间轴 → 渲染循环。
// 选型：裸 WebGL2（无 three）。点云 137 万点街景 + **真模型手机（GLB，独立 #phone WebGL 上下文）**
// + 全屏后期（DOF/bloom/分级/光柱）。
// 机身只有一条路径：`src/gfx/phone3d.js`。旧的"点云机身兜底"（scene/phone.js）已彻底摘掉——
// 它会在 GLB 加载失败时静默顶上，用户看到的就是"模型后面还留着一层粒子"，且呼吸/上浮全部失效。
// 现在 GLB 拉不下来就 **fail loud**（console.error + #err + #pickText 可见提示），不再假装正常。
import { makeGL, FBO, program, uniforms, fullscreenTriVAO, drawFullscreen, unbind } from './gfx/gl.js';
import { Camera, horizontalFwd } from './core/camera.js';
import { CAM, LOOK, GFX, TIME, DEBUG, EASE, META, PHONE, PHOTO } from './core/params.js';
import { Tweens, damp, clamp, clamp01, lerp, cssBezierEase } from './core/tween.js';
import { emit, on, AUDIO } from './core/bus.js';
import * as msg from './core/msg.js';
import { PointCloud, decodePoints } from './gfx/points.js';
import { Sky } from './gfx/sky.js';
import { Post } from './gfx/post.js';
import { PhoneScreen, UI_ANIM } from './gfx/screen.js';
import { AvenueLight, SUN } from './scene/avenue-light.js';
import { loadAvenue } from './scene/load-avenue.js';
import { Bubbles } from './ui/bubbles.js';
import { ReplyBar } from './ui/input.js';
import { ReplyCapsule } from './ui/capsule.js';
import { Title } from './ui/avenue.js';
import { Hud } from './ui/hud.js';
import { TEXT, makeAnchors, bezier } from './play/act3.js';

const $ = (id) => document.getElementById(id);
const canvas = $('c');
const elPick = $('pick');
const elErr = $('err');
const elUi = $('ui');

const state = {
  phase: 'idle', // idle | entering | messages | typing | sent | tap | raise | title | end
  t: 0,
  started: false,
  paused: false,
  ended: false,
  auto: DEBUG.autoplay,
  typingAt: Infinity,
  tapAt: Infinity,
  clickT: null,
  sentText: null,
  events: [],
  orb: null,
  orbHidden: false,
  ready: false,
  assetBytes: 0,
  frames: 0,
  fps: 0,
  size: [0, 0],
  css: [1280, 720],
  dpr: 1,
};

const ch = {
  pitch: CAM.entryPitch,
  focus: GFX.focusEntry,
  dofStrength: GFX.dofStrength,
  maxCoc: GFX.dofMaxCoc,
  exposure: LOOK.exposure,
  bright: 1.0,
  screenOp: 1.0,
  bubbleOp: 1.0,
  parYaw: 0,
  parPitch: 0,
  // 持机微晃 / 标题呼吸的**振幅包络**（0..1）：状态切换时阻尼渐入渐出。
  // 直接按 phase 开关会让 sin(t) 的当前值在切换帧整体接上去 ——
  // notice→messages 那一帧等于给相机 0.1° 的 yaw/pitch 瞬移，进入标题那一帧等于 9mm 的
  // 相机位置瞬移；两者都会让画面（包括手机和屏外胶囊）整体"跳一下"。
  swayAmt: 0,
  breathAmt: 0,
  phoneDrop: 0,
  phoneDissolve: 0,
};

const tweens = new Tweens();
let gl, caps, triVAO, post, sky, shafts, sceneCloud, phone, phoneScreen, bubbles, replybar, capsule, titleUi, hud;
let replyInput = null;   // 真实 <input id="reply">（胶囊/屏内文字的唯一真相；避免每帧 getElementById）
// 真模型机身（GLB）：唯一路径。null 只有两种合法情况：?phone=0（不显示机身）或 GLB 加载失败
// （失败时 fail loud，见 boot()；机身不再有第二套画法）。
let phone3d = null;
let phoneFailReason = null;
let camera, pendingPhoto, pendingActivation = false;
let running = false;
let rafId = 0;
let lastNow = 0;
let simTime = 0;

/** fail loud：机身不可用时把原因同时写进 console / #err / #pickText / HUD，绝不静默降级 */
function failLoud(reason, err) {
  phoneFailReason = reason;
  console.error('[act3] ' + reason, err || '');
  const errEl = $('err');
  if (errEl) {
    errEl.textContent = reason + (err && (err.message || err) ? '\n' + (err.message || err) : '');
    errEl.style.display = 'block';
  }
  const pick = $('pickText');
  if (pick) pick.textContent = '手机模型未能加载：' + reason;
  const hudEl = $('hud');
  if (hudEl) hudEl.dataset.phoneError = reason;
  const ph = $('phone');
  if (ph) ph.style.display = 'none'; // 不留一张空的 300×150 画布在那儿
}

/**
 * 无 WebGL 机身时的"姿态替身"：只提供 center()/axes()，让 play/act3.js 的锚点与
 * 光球轨迹仍然有世界坐标（?phone=0 / 加载失败时用来把流程走完，但画面上没有机身）。
 * 数学与 gfx/phone3d.js 的 center()/axes() 逐字一致，改一处要改两处。
 */
function makePoseStub(cam, opts = {}) {
  const dist = opts.dist ?? PHONE.dist;
  const low = opts.low ?? PHONE.low;
  const tilt = opts.tilt ?? 0.32;
  return {
    kind: 'none',
    dist, low, tilt,
    camera: cam,
    loaded: false,
    drop: 0, dissolve: 0, shake: 0,
    visible: false,
    /** 轻震请求（真机身由 phone3d 做包络；替身只记数，保证调用点不用分支） */
    buzz(v = 1) { this.shake = v; },
    center() {
      const { fwd, up } = cam.basis();
      const p = cam.pos;
      return [
        p[0] + fwd[0] * dist + up[0] * low,
        p[1] + fwd[1] * dist + up[1] * low,
        p[2] + fwd[2] * dist + up[2] * low,
      ];
    },
    axes() {
      const { fwd, up } = cam.basis();
      const n = norm3([-fwd[0] + up[0] * tilt, -fwd[1] + up[1] * tilt, -fwd[2] + up[2] * tilt]);
      const x = norm3(cross3(up, n));
      const y = cross3(n, x);
      return { x, y, n };
    },
    update() {},
    cameraBasis: null,
    stats() { return { kind: 'none', reason: phoneFailReason }; },
  };
}
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm3 = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

// ---------------------------------------------------------------- 手机机身运动（2b / 3）
// 所有量都由主循环时间参数 `state.t` 求值，**不靠 CSS transition**：
// 因此 advanceTo(t) 快进到任意时刻都能复现同一帧（测试可以抓中途帧）。
//
// 2b 切应用（相机/照片窗口 → 聊天窗口）的窗口级转场，四拍：
//   ① 0.00–0.12s 当前窗口缩小一圈（1 → 0.94），四周露出桌面；
//   ② 0.12–0.40s 相机/视口窗口加速左移（1.06 × 屏宽，inOutCubic：先加速后迅速减速）；
//   ③ 0.18s 起新窗口以**相同尺寸**（0.94）延迟加速入场（outCubic 减速到 0）；
//   ④ 0.30–0.46s 两者在减速中匹配到真实大小（新窗口 0.94 → 1.0）。
const WIN_SWITCH = {
  dur: 0.46,
  shrink: 0.12,
  camStart: 0.12,
  camEnd: 0.40,
  appDelay: 0.18,
  appEnd: 0.46,
  settleFrom: 0.30,
  curScale: 0.94,   // ① "缩小一圈" = 6%
  appScale: 0.94,   // ③ "相同尺寸"
  travel: 1.06,     // 位移 = 1.06 × 屏宽（完全出画）
  curFadeFrom: 0.32,
  curFade: 0.75,
};

// 3 键盘上浮：时长/曲线与屏内键盘（含外部回复胶囊）同一支 —— screen.js 的 UI_ANIM 是唯一参数源。
//
// ⚠️ liftM 为什么是 0.024 而不是 0.009：胶囊的纵向位置是用户定死的公式
//      cy = (手机机身投影下边缘 + 视口底) / 2
//    而 1280×720 下机身下边缘只到 y≈706（离窗口底 13.85px），58px 高的胶囊按这个
//    中点会横跨 684…742 —— 既压住屏幕下沿、又有 22px 溢出窗口（实测，见
//    .tmp/act3-print/capsule3/report.json 的 outsidePhone / rect）。
//    反解"胶囊整块可见 + 不压屏幕"需要 phoneBottom ≤ H − h − 2×margin = 720−58−12 = 650，
//    即手机还得再抬 ~56px ≈ 14.5mm —— 所以键盘弹起时上浮量取 24mm（比原来的 9mm 多 15mm）。
//    上浮本身是用户要的"手机微微上台"，曲线仍是同一条 UI_ANIM，不产生跳位。
const KB_MOTION = { dur: UI_ANIM.kb / 1000, ease: UI_ANIM.ease, liftM: 0.024 };

/** 与 CSS cubic-bezier 同解（core/tween.js 唯一实现；胶囊与键盘共用同一条 --kb-ease） */
const EASE_KB = cssBezierEase(KB_MOTION.ease);

// 3 呼吸/键盘/切应用的运动状态（每帧由 updatePhoneMotion / updateAppSwitch 求值）
const motion = {
  breathOn: false,
  kbOn: false,
  kbT0: -1,
  kbFrom: 0,
  kbLift: 0,
  kick: 0,
  appActive: false,
  appT0: -1,
};
let winLayers = null; // { desktop, cam, app, wallpaper, root } —— 2b 的窗口层（运行时建在 #screen 里）

// ---------------------------------------------------------------- 载入

function resize(force = false) {
  const cw = Math.max(2, document.documentElement.clientWidth || window.innerWidth || 1280);
  const chh = Math.max(2, document.documentElement.clientHeight || window.innerHeight || 720);
  const dpr = Math.min(window.devicePixelRatio || 1, GFX.dprMax) * GFX.scale;
  const W = Math.max(2, Math.floor(cw * dpr));
  const H = Math.max(2, Math.floor(chh * dpr));
  if (!force && W === state.size[0] && H === state.size[1]) return;
  state.size = [W, H];
  state.css = [cw, chh];
  state.dpr = dpr;
  canvas.width = W;
  canvas.height = H;
  canvas.style.width = cw + 'px';
  canvas.style.height = chh + 'px';
  if (post) post.resize(W, H);
  if (shafts) shafts.resize(W, H);
  if (camera) camera.fov = CAM.fov;
}

// ---------------------------------------------------------------- 2b 窗口层 / 3 机身运动
/**
 * 2b · 在 `#screen` 里搭两层"应用窗口" + 一层桌面（只搬现有节点，不改 UI 文案/样式）：
 *   · cam 窗口 = 相机/照片应用的可见内容（壁纸照片 + 暗角/颗粒/说明）；
 *   · app 窗口 = 聊天应用的可见内容（头图 + 聊天流 + 输入区 + 键盘）；
 *   · desktop = 桌面（同一张照片虚化压暗，作为"缩小一圈"露出来的底）。
 * 状态栏/通知/反光/Home 条留在窗口层之外（系统 UI 不跟着窗口动）。
 */
function installAppWindows() {
  if (!phoneScreen || !phoneScreen.el) return null;
  const el = phoneScreen.el;
  if (el.__winLayers) { winLayers = el.__winLayers; return winLayers; }
  const take = (sels) => sels.map((s) => el.querySelector(s)).filter(Boolean);
  const desktop = document.createElement('div');
  desktop.className = 'win-desktop';
  desktop.style.cssText = 'position:absolute;inset:0;z-index:0;overflow:hidden;' +
    'background:radial-gradient(120% 92% at 50% 18%,#34353d 0%,#1e1f24 56%,#0d0e12 100%);';
  const wallpaper = document.createElement('img');
  wallpaper.className = 'win-wallpaper';
  wallpaper.alt = '';
  wallpaper.style.cssText = 'position:absolute;inset:-9%;width:118%;height:118%;object-fit:cover;' +
    'filter:blur(16px) brightness(.56) saturate(.86);opacity:.95;';
  wallpaper.src = (phoneScreen.img && phoneScreen.img.src) || './media/photo-placeholder.jpg';
  desktop.appendChild(wallpaper);

  const cam = document.createElement('div');
  cam.className = 'win-cam';
  cam.style.cssText = 'position:absolute;inset:0;z-index:2;overflow:hidden;' +
    'background:#141415;border-radius:inherit;transform-origin:50% 50%;will-change:transform,opacity;' +
    'box-shadow:0 0 0 1px rgba(255,255,255,.06), 0 14px 30px rgba(0,0,0,.5);';
  const app = document.createElement('div');
  app.className = 'win-app';
  app.style.cssText = 'position:absolute;inset:0;z-index:3;overflow:hidden;' +
    'background:var(--qq-bg,#0f0f11);transform-origin:50% 50%;will-change:transform,opacity;display:none;';

  // 插到最前面：系统 UI（状态栏/通知/反光/Home 条）仍在窗口层之上
  el.insertBefore(app, el.firstChild);
  el.insertBefore(cam, app);
  el.insertBefore(desktop, cam);
  for (const node of take(['.photo-main', '.photo-glow', '.photo-vignette', '.photo-grain', '.screen-caption'])) cam.appendChild(node);
  for (const node of take(['.screen-head', '.screen-chat', '.screen-composer', '.screen-ime'])) app.appendChild(node);
  // 系统 UI 必须压在窗口层之上（窗口是 z2/z3 的定位元素；这几层原本是 auto，会被窗口背景盖住）
  const bar = el.querySelector('.screen-bar');
  if (bar) bar.style.zIndex = '6';
  const glare = el.querySelector('.screen-glare');
  if (glare) glare.style.zIndex = '5';

  winLayers = { desktop, cam, app, wallpaper, el };
  el.__winLayers = winLayers;
  return winLayers;
}

/** 把窗口转场进度 p（秒，相对 t0）落成一次 DOM 状态；纯函数式，advanceTo 可复现 */
function applyWindowState(p) {
  if (!winLayers) return;
  const SW = phoneScreen ? phoneScreen.cssW : 412;
  const { cam, app } = winLayers;
  // ① 缩小一圈（露出桌面）
  let curScale = 1 - (1 - WIN_SWITCH.curScale) * EASE.outCubic(clamp01(p / WIN_SWITCH.shrink));
  // ② 相机/视口窗口加速左移（inOutCubic：先加速，末段迅速减速出画）
  let curDx = 0;
  if (p > WIN_SWITCH.camStart) {
    const q = clamp01((p - WIN_SWITCH.camStart) / (WIN_SWITCH.camEnd - WIN_SWITCH.camStart));
    curDx = -WIN_SWITCH.travel * SW * EASE.inOutCubic(q);
    curScale -= 0.04 * EASE.inCubic(q);
  }
  const curOp = 1 - WIN_SWITCH.curFade * clamp01((p - WIN_SWITCH.curFadeFrom) / 0.14);
  // ③ 新窗口以相同尺寸延迟加速入场 → ④ 减速匹配真实大小
  let appDx = WIN_SWITCH.travel * SW;
  let appScale = WIN_SWITCH.appScale;
  if (p >= WIN_SWITCH.appDelay) {
    const q = clamp01((p - WIN_SWITCH.appDelay) / (WIN_SWITCH.appEnd - WIN_SWITCH.appDelay));
    appDx = WIN_SWITCH.travel * SW * (1 - EASE.outCubic(q));
    const q2 = clamp01((p - WIN_SWITCH.settleFrom) / (WIN_SWITCH.dur - WIN_SWITCH.settleFrom));
    appScale = WIN_SWITCH.appScale + (1 - WIN_SWITCH.appScale) * EASE.outCubic(q2);
  }
  // 机身反冲（切应用时手被"顶"一下）：**已删除**。
  // 旧版这里是 `motion.kick = Math.sin(Math.PI * cur)` —— 460ms 转场内机身沿视线多抬 2.2mm（≈7.9px）、
  // 低头 0.010rad，用户读成"换 APP 到 QQ 时手机往上额外跳一下"。窗口转场是屏幕内的 DOM 动画，
  // 机身没有理由跟着被顶；现在转场只动窗口层，机身只剩持机摆动（见 phone3d 的 MOTION）。
  // kick 字段保留为 0：stats() / phoneMotion() 的读数与旧探针都不破。
  motion.kick = 0;

  cam.style.display = '';
  cam.style.transform = `translate3d(${curDx.toFixed(3)}px,0,0) scale(${curScale.toFixed(5)})`;
  cam.style.opacity = String(Math.max(0, Math.min(1, curOp)));
  if (p >= WIN_SWITCH.appDelay) {
    app.style.display = '';
    app.style.transform = `translate3d(${appDx.toFixed(3)}px,0,0) scale(${appScale.toFixed(5)})`;
    app.style.opacity = '1';
  } else {
    app.style.display = 'none';
  }
}

/** 回到"还没切应用"的初始窗口状态（重播/首帧用） */
function resetAppWindows() {
  motion.kick = 0;
  motion.appActive = false;
  motion.appT0 = -1;
  if (!winLayers) return;
  const { cam, app } = winLayers;
  cam.style.display = '';
  cam.style.transform = '';
  cam.style.opacity = '';
  app.style.display = 'none';
  app.style.transform = '';
  app.style.opacity = '';
  // 回到"照片应用"这一屏：聊天内容先藏起来（重播/首帧；正式流程里 openChat 才打开）
  winLayers.el.classList.remove('chat-on');
  holdCamPhoto(false);
}

// 转场期间相机窗口必须"还有画面"：`chat-on` 一加上，styles.css 的
// `#screen .photo-main { display:none !important }` 立刻生效（avenue.css 里
// `#screen:not(.chat-on) .photo-main{display:block!important}` 失效），
// 于是正在被推出画面的相机窗口变成一块纯黑的玻璃 —— 读起来就是"切应用黑屏闪一下"。
// 做法：转场期间用内联 !important 把照片按住，窗口完全出场后（updateAppSwitch 收尾）再放开。
// 内联 !important 是作者级里优先级最高的一档，能盖住样式表里的 !important。
const CAM_PHOTO_SEL = ['.photo-main', '.photo-glow'];
function holdCamPhoto(on) {
  if (!winLayers || !winLayers.cam) return;
  for (const sel of CAM_PHOTO_SEL) {
    const el = winLayers.cam.querySelector(sel);
    if (!el) continue;
    if (on) el.style.setProperty('display', 'block', 'important');
    else el.style.removeProperty('display');
  }
}

/** 2b：开始切应用（相机/照片窗口 → 聊天窗口）。t0 = 主循环时刻（秒） */
function startAppSwitch(t0) {
  if (!phoneScreen) return;
  installAppWindows();
  motion.appActive = true;
  motion.appT0 = t0;
  if (winLayers) {
    const src = phoneScreen.img && phoneScreen.img.src;
    if (src && winLayers.wallpaper) winLayers.wallpaper.src = src;
  }
  // 新窗口的内容（聊天）立刻准备好，但窗口本体在画外，等 0.18s 才入场
  phoneScreen.el.classList.add('chat-on');
  holdCamPhoto(true);   // 相机窗口在出场过程中还得看得见照片
  applyWindowState(0);
}

/** 每帧推进窗口转场；p 由 state.t 求值，advanceTo 快进时同样成立 */
function updateAppSwitch(t) {
  if (!motion.appActive) return;
  const p = t - motion.appT0;
  applyWindowState(p);
  if (p >= WIN_SWITCH.dur - 1e-6) {
    motion.appActive = false;
    motion.kick = 0;
    holdCamPhoto(false);  // 相机窗口已出画 → 照片回到"藏起来"的状态
    if (winLayers) {
      winLayers.cam.style.display = 'none';
      winLayers.cam.style.transform = '';
      winLayers.cam.style.opacity = '';
      winLayers.app.style.display = '';
      winLayers.app.style.transform = '';
      winLayers.app.style.opacity = '';
    }
  }
}

const HANDHELD_PHASES = new Set(['entering', 'notice', 'messages', 'typing', 'sent', 'tap']);

/** 3：把键盘开合、呼吸开关、切应用反冲写进机身（每帧，主循环时间驱动） */
function updatePhoneMotion() {
  const handheld = state.started && !state.ended && HANDHELD_PHASES.has(state.phase);
  motion.breathOn = handheld;
  const target = motion.kbOn ? 1 : 0;
  const p = motion.kbT0 >= 0 ? clamp01((state.t - motion.kbT0) / KB_MOTION.dur) : 1;
  motion.kbLift = clamp01(motion.kbFrom + (target - motion.kbFrom) * EASE_KB(p));
  if (phone3d) {
    phone3d.kbLift = motion.kbLift;
    phone3d.breathOn = handheld;
    phone3d.kick = motion.kick;
  }
}

/** 3：开/关键盘 —— 同时改机身的上浮目标（同一支时间曲线） */
function setKeyboard(on) {
  if (!phoneScreen) return;
  phoneScreen.showKeyboard(on);
  const next = !!on;
  if (next === motion.kbOn) return;
  motion.kbFrom = motion.kbLift;
  motion.kbOn = next;
  motion.kbT0 = state.t;
}

function resetPhoneMotion() {
  motion.kbOn = false;
  motion.kbT0 = -1;
  motion.kbFrom = 0;
  motion.kbLift = 0;
  motion.kick = 0;
  motion.breathOn = false;
  if (phone3d) {
    phone3d.kbLift = 0;
    phone3d.kick = 0;
    phone3d.breathOn = false;
    // 轻震也归零（重播）：否则旧包络会带进新一轮的第一帧
    phone3d.shake = 0;
    phone3d.shakeAmp = 0;
    if (phone3d._buzz) { phone3d._buzz.amp = 0; phone3d._buzz.w1 = 0; phone3d._buzz.w2 = 0; }
  }
  resetAppWindows();
}

// ---------------------------------------------------------------- 分镜
function schedule(when, fn, opts) {
  state.events.push({ when, fn, done: false, skippable: !!(opts && opts.skippable) });
}

// 点击屏幕跳过“林小雨消息等待”：每次点击只把**最早**的一条可跳过事件提前执行，
// 所以连点会依次跳过「第二条消息 → 朋友回复 → 点击放下手机」的等待。
function skipWaits() {
  if (state.phase !== 'messages' && state.phase !== 'sent') return false;
  let pick = null;
  for (const ev of state.events) {
    if (ev.done || !ev.skippable || ev.when <= state.t) continue;
    if (!pick || ev.when < pick.when) pick = ev;
  }
  if (!pick) return false;
  pick.done = true;
  try { pick.fn(); } catch (e) { console.error('[act3] skip', e); }
  return true;
}

function runEvents() {
  for (const ev of state.events) {
    if (ev.done) continue;
    if (state.t >= ev.when) {
      ev.done = true;
      try { ev.fn(); } catch (e) { console.error('[act3] event', e); }
    }
  }
  if (state.events.length > 64) state.events = state.events.filter((e) => !e.done);
}

function setCamera() {
  camera.pos = entryPos;
  camera.yaw = baseYaw + ch.parYaw;
  camera.pitch = ch.pitch + ch.parPitch;
  camera.fov = CAM.fov;
}

function startShow() {
  if (state.started) return;
  state.started = true;
  state.paused = false;
  state.phase = 'entering';
  state.t = 0;
  state.events.length = 0;
  ch.pitch = CAM.entryPitch;
  ch.focus = GFX.focusEntry;
  ch.dofStrength = GFX.dofStrength;
  ch.maxCoc = GFX.dofMaxCoc * 1.15;
  ch.exposure = LOOK.exposure * 0.985;
  ch.bright = 0.62;
  ch.screenOp = 1;
  ch.bubbleOp = 1;
  ch.parYaw = 0;
  ch.parPitch = 0;
  ch.swayAmt = 0;
  ch.breathAmt = 0;
  ch.phoneDrop = 0;
  ch.phoneDissolve = 0;
  phone.drop = 0;
  phone.dissolve = 0;
  phone.shake = 0;
  phone.visible = true;
  resetPhoneMotion();
  if (capsule) capsule.reset();
  tweens.clear();
  tweens.add(ch, 'bright', 1.0, 0.5, EASE.outCubic);
  emit(AUDIO.ENTER, {});
  schedule(0.85, () => document.body.classList.remove('white-hold'));
  schedule(0.85 + TIME.enter, () => {
    state.phase = 'notice';
    phoneScreen.notice.hidden = false;
    phone.buzz(0.65);
    emit(AUDIO.BUZZ, {});
    if (state.auto) schedule(state.t + 0.45, openChat);
  });
  if (!running) startLoop();
}

function openChat() {
  if (state.phase !== 'notice') return;
  phoneScreen.notice.hidden = true;
  // 2b：不是一刀切切类，而是窗口级转场（相机/照片窗口 → 聊天窗口），由主循环时间驱动
  startAppSwitch(state.t);
  showBubble1();
  schedule(state.t + TIME.msg2 - TIME.enter, showBubble2, { skippable: true });
  schedule(state.t + TIME.input - TIME.enter, showReply);
}

function showBubble1() {
  state.phase = 'messages';
  if (phoneScreen) phoneScreen.chatShow(b1, true);
  emit(AUDIO.BUBBLE, { index: 1 });
}
function showBubble2() {
  if (phoneScreen) phoneScreen.chatShow(b2, true);
  phone.buzz(1.0);
  emit(AUDIO.BUZZ, {});
  emit(AUDIO.BUBBLE, { index: 2 });
}

function showReply() {
  state.phase = 'typing';
  state.typingAt = state.t;
  replybar.show();
  // 3：键盘弹起 → 整机随同一支曲线自然上浮（setKeyboard 内部同步机身目标）
  setKeyboard(true);
  // 外部提示胶囊：与键盘弹起 / 手机上浮**同一时刻、同一条曲线**（UI_ANIM.animMs + --kb-ease）
  if (capsule) capsule.show(state.t);
  if (phoneScreen) phoneScreen.setKeyboardText('');
}

function doSend(text) {
  if (state.phase !== 'typing' || state.sentText !== null || !text.trim()) return;
  state.sentText = text;
  state.phase = 'sent';
  replybar.hide();
  // 3：回车发送 = 键盘收起 → 整机按同一支曲线下降回标准位置（之后点击才 drop 下沉）
  setKeyboard(false);
  // 外部胶囊：同一条曲线反向收缩 + 淡出
  if (capsule) capsule.hide(state.t);
  // 我发的图片消息（第二幕照片）+ 文字，进聊天流
  const photoMsg = phoneScreen ? phoneScreen.chatAddPhoto(phoneScreen.chatPhotoUrl) : null;
  const mine = phoneScreen
    ? phoneScreen.chatAdd({ text, mine: true })
    : bubbles.add({ text, world: anchors.mine, mine: true, bob: 0.6 });
  schedule(state.t + 0.10, () => {
    if (phoneScreen) phoneScreen.chatShow(photoMsg, true);
  });
  schedule(state.t + 0.18, () => {
    if (phoneScreen) phoneScreen.chatShow(mine, true);
    else bubbles.show(mine);
    emit(AUDIO.SEND, { text });
  });
  // 打点气泡必须在玩家两条消息之后才创建，否则它在 DOM 里排在前面，
  // 朋友回复复用它就会出现在“自己气泡的最后”（旧 bug）。现在按真 QQ 顺序追加在末尾。
  schedule(state.t + 0.30, () => {
    if (!phoneScreen) return;
    dots = phoneScreen.chatAdd({ typing: true });
    phoneScreen.chatShow(dots, true);
  });
  schedule(state.t + TIME.replyDelay, showFriendReply, { skippable: true });
  schedule(state.t + TIME.tapDelay, showTapPrompt, { skippable: true });
}

function showFriendReply() {
  // 竞态：发送后 0.3s 内点跳过时打点气泡还没建，这里补建，避免朋友回复没有落点
  if (!dots && phoneScreen) { dots = phoneScreen.chatAdd({ typing: true }); phoneScreen.chatShow(dots, true); }
  if (phoneScreen) phoneScreen.chatSetText(dots, TEXT.friend3);
  else bubbles.setText(dots, TEXT.friend3);
  phone.buzz(0.85);
  emit(AUDIO.BUZZ, {});
  emit(AUDIO.BUBBLE, { index: 3 });
}

function showTapPrompt() {
  state.phase = 'tap';
  state.tapAt = state.t;
  $('tapHint').classList.add('on');
}

function putPhoneDown() {
  if (state.phase !== 'tap') return;
  state.phase = 'raise';
  state.clickT = state.t;
  setKeyboard(false);
  $('tapHint').classList.remove('on');
  emit(AUDIO.PHONE_DOWN, {});
  state.events = state.events.filter((e) => !e.done);
  // 抬头 + 对焦拉开
  tweens.add(ch, 'pitch', CAM.pitch, TIME.raiseDur, EASE.inOutCubic);
  tweens.add(ch, 'focus', GFX.focusStreet, TIME.raiseDur * 1.1, EASE.inOutCubic);
  // aperture stays fixed; only focus is pulled from the phone to the street, so
  // 'blurred background at entry' and 'blurred phone / sharp street at the end'
  // both fall out of the same thin-lens model.
  ch.dofStrength = GFX.dofStrength;
  ch.maxCoc = GFX.dofMaxCoc;
  tweens.add(ch, 'exposure', LOOK.exposure * 1.045, TIME.raiseDur, EASE.outCubic);
  tweens.add(ch, 'bubbleOp', 0, 0.9, EASE.outCubic);
  tweens.add(ch, 'screenOp', 0, 0.42, EASE.inCubic);
  tweens.add(ch, 'bright', 0.18, 0.35, EASE.inCubic);
  // 定稿：不再让粒子散开。手机自然下沉 + 屏幕淡出，随后从画面里撤掉。
  tweens.add(phone, 'drop', 1.0, 0.95, EASE.inOutCubic);
  schedule(state.t + 1.05, () => { phone.visible = false; });
  schedule(state.t + 0.6, () => { if (phoneScreen) phoneScreen.chatHideAll(); else if (bubbles) bubbles.hideAll(); });
  schedule(state.t + TIME.orbDelay, spawnOrb);
  schedule(state.t + TIME.titleDelay, showTitle);
  schedule(state.t + TIME.orbDelay + TIME.orbDur, hideOrb);
}

function spawnOrb() {
  state.orb = { t0: state.t, ...anchors };
  emit(AUDIO.ORB, {});
}

function updateOrb() {
  if (!state.orb || state.orbHidden) return;
  const u = clamp01((state.t - state.orb.t0) / TIME.orbDur);
  const e = EASE.inOutSine(u);
  const p = bezier(state.orb.orbFrom, state.orb.orbCtrl, state.orb.orbTo, e);
  const pr = camera.project(p, state.css[0], state.css[1]);
  const echo = $('echo');
  echo.hidden = pr.behind || pr.x < -130 || pr.x > state.css[0] + 130;
  if (!echo.hidden) {
    echo.style.transform = 'translate(' + pr.x + 'px,' + pr.y + 'px) scale(' + clamp(3.6 / pr.z, 0.68, 1.45) + ')';
    echo.style.opacity = String(0.86 + 0.1 * Math.sin(state.t * 18) + 0.04 * Math.sin(state.t * 31));
  }
}

function hideOrb() {
  if (state.orbHidden) return;
  state.orbHidden = true;
  // 兜底：先飞出画面（老外壳没有 orb:hide 时也不会留在画面上），再请求淡出
  $('echo').hidden = true;
}

function showTitle() {
  if (state.phase === 'title') return;
  state.phase = 'title';
  titleUi.show(state.t,state.sentText,TEXT.friend3);
}

async function receivePhoto(url) {
  pendingPhoto=url;
  if(!phoneScreen)return false;
  const accepted=await phoneScreen.setPhoto(url);
  if(accepted)titleUi.setPhoto(url);
  if(accepted && winLayers && winLayers.wallpaper) winLayers.wallpaper.src = url;
  return accepted;
}


// ---------------------------------------------------------------- 主循环
function step(dt) {
  if (state.paused) return;
  const d = dt * TIME.speed;
  state.t += d;
  tweens.update(d);
  // 粒子散开期间把对焦拉回近处：否则 DOF 会把散开的点糊成一块半透明卡片
  runEvents();
  updateCamera(d);
  // 2b/3：窗口转场 + 机身呼吸/上浮（都只读 state.t，advanceTo 可确定性复现）
  updateAppSwitch(state.t);
  updatePhoneMotion();
  // 手机在标题段 visible=false：彻底跳过（不 pose、不同步相机、不写 DOM）——C5 帧率
  if (phone.visible !== false) phone.update(d, camera, state.css, state.t);
  updateOrb();
  // 自动演出（截图 / --autoplay）：替玩家打字与点击
  if (state.auto) {
    if (state.phase === 'typing' && state.sentText === null && state.t > state.typingAt + 1.0) {
      doSend('好');
    } else if (state.phase === 'tap' && state.t > state.tapAt + 1.0) {
      putPhoneDown();
    }
  }
  updateDOM();
}

function updateCamera(dt) {
  // 视差：只在标题之后
  if (state.started) {
    const tx = (mouse.x / Math.max(1, state.css[0]) - 0.5) * 2;
    const ty = (mouse.y / Math.max(1, state.css[1]) - 0.5) * 2;
    ch.parYaw = damp(ch.parYaw, clamp(tx, -1, 1) * CAM.parallaxYaw, 3.2, dt);
    ch.parPitch = damp(ch.parPitch, clamp(-ty, -1, 1) * CAM.parallaxPitch, 3.0, dt);
  } else {
    ch.parYaw = damp(ch.parYaw, 0, 5, dt);
    ch.parPitch = damp(ch.parPitch, 0, 5, dt);
  }
  // 持机微晃（只有低头阶段）：**振幅用 damp 渐入渐出**，切换帧不把 sin(t) 的当前值整体接上
  const phoneish = ['entering', 'messages', 'typing', 'sent', 'tap'].includes(state.phase);
  ch.swayAmt = damp(ch.swayAmt, phoneish ? 1 : 0, 4.0, dt);
  ch.breathAmt = damp(ch.breathAmt, state.phase === 'title' ? 1 : 0, 2.5, dt);
  const swayYaw = Math.sin(state.t * 0.43) * 0.10 * ch.swayAmt;
  const swayPitch = Math.sin(state.t * 0.61 + 1.2) * 0.14 * ch.swayAmt;
  setCamera();
  camera.eyeTransition(META.pos[1], CAM.eyeH, state.t);   // 0.6s 拾起→站起（?eyeh=0 自动跳过）
  const breathing = Math.sin(state.t * 0.45) * 0.009 * ch.breathAmt;
  camera.pos = [entryPos[0] - ch.parYaw * 0.024 + breathing, camera.pos[1], entryPos[2]];
  camera.yaw += swayYaw;
  camera.pitch += swayPitch;
}

/**
 * 屏幕四角的唯一数据来源：GLB `GEO-screen-preview` 真正显示面的四角（±36.365/±78.745 mm，z=+4.31）
 * → world → 投影。旧的"点云兜底口径 phone.model × 逻辑矩形"已删除——没有 GLB 就没有屏幕，
 * 而不是把屏幕贴到一个不存在的点云机身上。
 */
function syncScreen() {
  if (!phoneScreen) return;
  const [W, H] = state.css;
  if (!phone3d || !phone3d.loaded) { phoneScreen.hide(); return; }
  phoneScreen.updateFromWorldCorners(camera, W, H, phone3d.screenCorners());
  // 机身投影下边缘（CSS px）：外部胶囊的"手机下边缘"。来自投影 → 相机/持机微晃自动跟随。
  const pb = phone3d.bodyBottomPx ? phone3d.bodyBottomPx(camera, W, H) : null;
  phoneScreen.phoneBottomPx = pb == null ? null : pb;
}

function updateDOM() {
  const [W, H] = state.css;
  // 手机屏内键盘：文字与输入框同步（物理键盘 / IME / 屏幕点按同一真相）
  if (phoneScreen && state.phase === 'typing') {
    phoneScreen.setKeyboardText(replyInput ? replyInput.value : '');
  }
  if (phoneScreen) {
    // 溶解一开始就淡出屏幕 DOM（否则会读成"半透明卡片"，盖住粒子散开）
    const dis = phone.dissolve || 0;
    const screenFade = Math.max(0, 1 - dis * 12);
    if (!GFX.phoneOn || !GFX.screenOn || ch.screenOp * screenFade <= 0.01 || dis > 0.08) phoneScreen.hide();
    else {
      phoneScreen.brightness = Math.min(1.18, ch.bright * 1.10);
      phoneScreen.opacity = ch.screenOp;
      syncScreen();
      if (phoneScreen.setBodyOpacity) phoneScreen.setBodyOpacity(Math.max(0, 1 - phone.dissolve * 5.5));
    }
  }
  if (bubbles) bubbles.update(W, H, state.t, ch.bubbleOp);   // 已不使用（消息在手机屏内）
  // 外部回复胶囊：位置每帧现算 —— cx = W / 2（水平居中）、
  // cy = (手机机身投影下边缘 + H) / 2（手机下边缘与窗口下边缘的中点）。
  // 两个输入都来自投影（syncScreen 写下的 phoneBottomPx + 视口尺寸），没有写死的屏幕坐标。
  // 动画进度按 state.t 求值 → advanceTo() 可以精确复现任意中途帧。
  if (capsule) {
    if (state.phase === 'typing') capsule.setText(replyInput.value);
    const pb = phoneScreen && phoneScreen.visible ? phoneScreen.phoneBottomPx : null;
    capsule.update(state.t, pb == null ? null : { W, H, phoneBottom: pb });
  }
  if (state.phase === 'title') titleUi.update(camera, W, H, state.t);
  if (titleUi && titleUi.frostShapes) titleUi.frostShapes(post.frost);
  else post.frost.clear();
}

function renderFrame() {
  if (!gl) return;
  const [W, H] = state.size;
  const time = state.t;
  gl.clearColor(0, 0, 0, 1);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, W, H);
  if (W < 4 || H < 4) return;

  // 光柱先算（半分辨率，独立 RT）
  let raysTex = null;
  const postOn = GFX.postOn;

  post.beginScene([0, 0, 0, 1]);
  // 天空（不写深度；?flatbg=1 时跳过天空，留洋红底给抠图检查）
  gl.disable(gl.BLEND);
  gl.enable(gl.DEPTH_TEST);
  gl.depthMask(false);
  gl.disable(gl.CULL_FACE);
  if (!DEBUG.flatBg) sky.draw({ camera, W, H, time });
  // 场景点云
  gl.depthMask(true);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LESS);
  const pokes = pokeData();
  const pass = {
    camera, W, H, time, dpr: state.dpr, sizeMul: 1.12, fogOn: LOOK.fogOn, look: LOOK,
    drift: 1.0, wind: 1.5, pokes,
  };
  if (GFX.sceneOn) sceneCloud.draw(pass);
  // 手机机身不在点云管线里：GLB 走独立 #phone canvas（见 renderFrame 末尾 phone3d.render）。
  // 这里原有一条 `if (!phone3d) phone.draw(...)` 的点云机身（138 万点里的道具），
  // 它就是用户看到的"模型后面还留着一层粒子"——已彻底删除，不再有第二套机身画法。

  if (postOn && LOOK.raysOn && shafts) raysTex = shafts.render(camera,W,H,post.rt.depthTex,LOOK.rayAmount);
  // 后期合成到画布
  unbind(gl);
  gl.viewport(0, 0, W, H);
  gl.disable(gl.BLEND);
  const gfx = postOn ? { ...GFX } : { ...GFX, dofOn: false, bloomOn: false };
  const look = postOn
    ? { ...LOOK, exposure: ch.exposure }
    : { exposure: 1, lift: 0, contrast: 1, saturation: 1, curve: 0, grain: 0, vignette: 0, shoulder: 0, warmWhite: [1, 1, 1], warmTint: [0, 0, 0] };
  post.render(camera, look, gfx, time, {
    focus: ch.focus,
    dofStrength: ch.dofStrength,
    maxCoc: ch.maxCoc,
    raysTex,
    raysAmount: raysTex ? 1.0 : 0,
  });

  // 手机真模型：独立 WebGL 上下文画在自己的 canvas 上（z=5，压在后期成片之上）。
  // 场景 DOF/bloom 拍不到它 → 虚化与压暗走 CSS filter（与第一幕 screen.js 的 blur 同思路）。
  if (phone3d) {
    if (GFX.phoneOn && phone.visible !== false) {
      const defocus = Math.abs(ch.focus - phone3d.dist);          // 焦点离手机多远（m）
      phone3d.setLook({
        // ch.bright 是整场明度（入场 0.62→1.0）；放下时它会掉到 0.18，机身不能跟着全黑，
        // 给一个 0.55 的地板，让"沉下去 + 虚化"仍然看得见机身轮廓。
        bright: Math.max(ch.bright, 0.55),
        saturate: postOn ? LOOK.saturation : 1,
        blur: defocus * 2.6 + phone3d.drop * 3.4,                 // 放下 / 抬头后明显虚化
        opacity: 1 - phone3d.drop * 0.55,                         // 1.05s 后 visible=false，再彻底撤掉
      });
      phone3d.render(postOn ? ch.exposure : 1.0);
    } else {
      phone3d.hideCanvas();
    }
  }
}

function loop(now) {
  rafId = requestAnimationFrame(loop);
  const dt = Math.min(0.05, Math.max(0.0001, (now - lastNow) / 1000));
  lastNow = now;
  step(dt);
  renderFrame();
  state.frames++;
  if (state.frames % 20 === 0) updateHud();
}

function startLoop() {
  if (running) return;
  running = true;
  lastNow = performance.now();
  rafId = requestAnimationFrame(loop);
}

function stopLoop() {
  running = false;
  if (rafId) cancelAnimationFrame(rafId);
  rafId = 0;
}

function pause() {
  state.paused = true;
  stopLoop();
}
function resume() {
  state.paused = false;
  if (state.started) startLoop();
}

function updateHud() {
  if (!hud || !DEBUG.hud) return;
  const st = {
    phase: state.phase,
    t: state.t.toFixed(2),
    focus: ch.focus.toFixed(2),
    dof: ch.dofStrength.toFixed(2),
    pitch: camera.pitch.toFixed(1),
  };
  hud.set([
    `act3  ${st.phase}  t=${st.t}s`,
    `pitch ${st.pitch}°  focus ${st.focus}m  dof ${st.dof}`,
    `canvas ${state.size[0]}×${state.size[1]}  dpr ${state.dpr.toFixed(2)}`,
    `points ${sceneCloud ? sceneCloud.count.toLocaleString() : '-'}`,
    `orb ${state.orb ? 'fly' : '-'}  bubbles ${bubbles ? bubbles.items.length : 0}`,
  ]);
}

// ---------------------------------------------------------------- 视差鼠标 + 扰动
const mouse = { x: 1280 / 2, y: 720 / 2 };

// 终景的鼠标扰动：只有光标“划过”的地方被拉扯出一小片波纹。
// 每槽记录位置、划动方向、速度与年龄；着色器里按窄半径衰减 + 快速阻尼回摆，
// 因此是一道跟着鼠标走的窄带偏移，不是整幅画面一起推。只在标题阶段开启。
const POKE_MAX = 6;
const pokes = [];
const pokeBuf = new Float32Array(POKE_MAX * 4); // 渲染像素：x, y, 半径, 年龄
const pokeAmp = new Float32Array(POKE_MAX);
const pokeDir = new Float32Array(POKE_MAX * 2); // 划动方向的屏幕向量
let lastPoke = { x: -1e9, y: -1e9, t: -1e9, dx: 0, dy: 0 };

function pushPoke(x, y, power = 1, force = false) {
  if (state.phase !== 'title') return 0;
  const t = state.t;
  const dx = x - lastPoke.x, dy = y - lastPoke.y, dist = Math.hypot(dx, dy);
  // 只有明显划动才触发（细碎抖动不拉扯）；同一帧里补上最小间隔，避免速度除零
  if (!force && dist < 6) return 0;
  const dt = Math.max(1 / 240, t - lastPoke.t);
  const speed = dist / dt; // CSS px/s
  let ux = lastPoke.dx, uy = lastPoke.dy;
  if (dist > 0.5) { ux = dx / dist; uy = dy / dist; }
  if (!ux && !uy) { ux = 1; uy = 0; }
  const amp = Math.max(0, Math.min(1.0, power * (0.10 + speed / 2600)));
  if (amp < 0.03) return 0;
  pokes.push({ x, y, t, amp, r: 54, dx: ux, dy: uy });
  while (pokes.length > POKE_MAX) pokes.shift();
  lastPoke = { x, y, t, dx: ux, dy: uy };
  return pokes.length;
}

/** 打包成着色器 uniform：坐标换算到渲染像素（左上原点、y 向下） */
function pokeData() {
  let n = 0;
  const k = (state.size[0] || 1) / Math.max(1, state.css[0]);
  for (const p of pokes) {
    const age = state.t - p.t;
    if (age < -0.01 || age > 2.4) continue;
    const i = n++;
    pokeBuf[i * 4] = p.x * k;
    pokeBuf[i * 4 + 1] = p.y * k;
    pokeBuf[i * 4 + 2] = p.r * k;
    pokeBuf[i * 4 + 3] = Math.max(0, age);
    pokeAmp[i] = p.amp;
    pokeDir[i * 2] = p.dx;
    pokeDir[i * 2 + 1] = p.dy;
  }
  return { n, xyra: pokeBuf, amp: pokeAmp, dir: pokeDir };
}

window.addEventListener('mousemove', (e) => {
  mouse.x = e.clientX;
  mouse.y = e.clientY;
  pushPoke(e.clientX, e.clientY);
});

// 点击放下手机 / 点击聚焦输入框
window.addEventListener('pointerdown', (e) => {
  if (skipWaits()) return;
  if (state.phase === 'tap') {
    putPhoneDown();
  } else if (state.phase === 'typing' && e.target !== $('reply')) {
    replybar.focus();
  }
}, true);

// ---------------------------------------------------------------- 启动
let entryPos = [0, 0, 0];
let baseYaw = 0;
let anchors = null;
let b1, b2, dots;

// 机身 GLB 的地址：http/外壳下就是 viewer.html 旁边的 assets/k100.glb。
// 离线包（file://）由 tools/build-local.mjs 把 GLB 内联成 data: URL 写进 window.__ACT3_GLB_DATAURL__，
// 否则 file:// 的 fetch 会被 CORS 拦掉（这正是"双击打开只剩粒子层"的根因）。
const GLB_REL = './assets/k100.glb';
function glbUrl() {
  const inline = typeof window !== 'undefined' && window.__ACT3_GLB_DATAURL__;
  return inline || GLB_REL;
}

async function boot() {
  const { gl: g, caps: c } = makeGL(canvas);
  gl = g; caps = c;
  triVAO = fullscreenTriVAO(gl);
  post = new Post(gl, triVAO, caps);
  sky = new Sky(gl, triVAO);
  sky.sunDir = SUN;
  sky.setPalette(LOOK.grade === 'day' ? 'day' : LOOK.grade === 'dusk' ? 'dusk' : LOOK.grade === 'paledusk' ? 'paledusk' : 'pale');

  camera = new Camera();
  const fwdH = horizontalFwd(META.yaw);
  entryPos = [
    META.pos[0] + fwdH[0] * CAM.forward - fwdH[2] * CAM.sidewalk,
    META.pos[1] + CAM.eyeH,   // eyeH default 0; ?eyeh=1.328 for A/B only
    META.pos[2] + fwdH[2] * CAM.forward + fwdH[0] * CAM.sidewalk,
  ];
  baseYaw = META.yaw + CAM.yawOffset;
  setCamera();

  resize(true);
  msg.onMessage(handleMessage);
  msg.installDebug();

  const buf = await loadAvenue(msg.sendProgress);
  $('pickText').textContent = '点云就绪 · 正在准备街景';
  $('pickPct').textContent = '';
  await new Promise(resolve => setTimeout(resolve, 0));
  shafts = new AvenueLight(gl,triVAO,caps,buf);
  const dec = decodePoints(buf);
  sceneCloud = new PointCloud(gl, { buffer: dec.buffer, count: dec.count });
  state.assetBytes = buf.byteLength;

  // 机身：**只有真模型一条路径**（同一份 k100.glb + 独立 #phone canvas）。
  // 旧的"载入失败回退点云"已删除：它会让用户看到"模型后面还有一层粒子"，并且呼吸/键盘上浮全部失效。
  // 现在失败 = fail loud，画面上不会出现任何替身机身。
  let screenDims = { w: 72.73 / 1000, h: 157.49 / 1000 };
  if (GFX.phoneOn) {
    try {
      const mod = await import('./gfx/phone3d.js');
      phone3d = new mod.Phone3D($('phone'), { camera, dist: PHONE.dist, low: PHONE.low, tilt: 0.32 });
      await phone3d.load(glbUrl());
      // 屏幕常量冻结：物理 72.73 × 157.49 mm（GLB 的 GEO-screen-preview），逻辑 412×892
      screenDims = { w: mod.SCREEN_M.w, h: mod.SCREEN_M.h };
    } catch (e) {
      phone3d = null;
      failLoud(
        'GLB 机身加载失败（' + (e && (e.message || e)) + '）——本幕只有真模型一条机身路径，不再回退点云',
        e,
      );
    }
  }
  phone = phone3d || makePoseStub(camera);
  // 没有机身时不保留一张全屏的空 WebGL 画布（多一个合成层）+ 不显示机身实体层
  if (!phone3d && $('phone')) $('phone').style.display = 'none';
  // 真模型模式不要 CSS 机身实体层（.phone-body 会在真机身外面多贴一块灰板）
  phoneScreen = new PhoneScreen(elUi, phone3d
    ? { w: screenDims.w, h: screenDims.h, cssW: 412, body: false }
    : { w: screenDims.w, h: screenDims.h, body: !GFX.phoneOn });
  phoneScreen.setGrade(PHOTO.grade);
  // 2a：把 GLB 实测的显示面圆角半径下发给 DOM 屏幕（矩形四角的"突起"就收进模型圆角里）
  if (phone3d && phone3d.displayInfo) {
    const di = phone3d.displayInfo();
    if (di && di.rCss) phoneScreen.setDisplayRadius(di.rCss);
  }
  phoneScreen.notice = phoneScreen.el.querySelector('.notice');
  phoneScreen.notice.onclick = openChat;
  titleUi = new Title($('coda'));
  if(pendingPhoto)receivePhoto(pendingPhoto);
  else phoneScreen.setPhoto('./media/photo-placeholder.jpg');
  phoneScreen.setCaption('刚刚 · 夜市');
  // 2b：窗口层（桌面 / 相机窗口 / 聊天窗口）——只搬节点，不动 UI 文案与样式
  installAppWindows();
  // 屏内键盘点按 → 写回真输入框（与物理键盘共用 input 事件链）
  phoneScreen.onKey = (k) => {
    if (state.phase !== 'typing' || state.sentText !== null) return;
    const inp = $('reply');
    if (k === 'send') { replybar.commit(); return; }
    if (k === 'backspace') inp.value = inp.value.slice(0, -1);
    else inp.value += (k === 'space' ? ' ' : k);
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    phoneScreen.setKeyboardText(inp.value);
  };
  // 物理键盘也点亮屏内对应键（纯视觉反馈，不抢输入）
  window.addEventListener('keydown', (e) => {
    if (!phoneScreen || state.phase !== 'typing') return;
    if (e.key.length === 1) phoneScreen.flashKey(e.key);
    else if (e.key === 'Backspace') phoneScreen.flashKey('backspace');
    else if (e.key === 'Enter') phoneScreen.flashKey('send');
  });
  syncScreen();

  anchors = makeAnchors(phone);
  // 消息必须在手机屏幕里（聊天界面），不再用画面级世界气泡
  b1 = phoneScreen.chatAdd({ text: TEXT.friend1 });
  b2 = phoneScreen.chatAdd({ text: TEXT.friend2 });

  replyInput = $('reply');
  replybar = new ReplyBar({
    el: $('replybar'),
    input: replyInput,
    hintEl: $('replyHint'),
    camera,
    onSend: doSend,
  });
  replybar.setAnchor(anchors.reply);
  // 屏外那条 `#replybar` 只保留"真 <input> 的作用"（IME / 物理键盘的事件源），**永远不显示**：
  // 可见的输入 UI 有两件 —— 手机**屏内**的原版 QQ 输入行 + 手机**屏外**的提示胶囊（#capsule）。
  // 旧实现忘了这层：replybar.show() 后它以 left:0/top:0 贴在视口左上角，看起来像"胶囊跑到左上"。
  $('replybar').classList.add('kb-hidden');
  $('replyHint').textContent = TEXT.hint;
  $('reply').placeholder = TEXT.replyPlaceholder;

  // 外部回复胶囊：手机**正下方**的可输入浮层（位置每帧由 updateDOM 按投影算）
  capsule = new ReplyCapsule({
    el: $('capsule'),
    onTap: () => replybar.focus(),   // 点胶囊 = 聚焦真实 <input>（与 replybar 同一行为）
  });

  hud = new Hud($('hud'));
  document.body.classList.toggle('hud', DEBUG.hud);

  resize(true);
  // 首帧
  try { step(0); } catch (e) { console.error(e); }
  renderFrame();
  // 隐藏就绪探针 → 上报 ready
  elPick.style.display = 'none';
  state.ready = true;
  msg.sendReady(state.assetBytes);
  updateHud();

  const shell = msg.inShell();
  if (DEBUG.bench) {
    state.auto = true;
    startShow();
    advanceTo(9.5);
    startLoop();
  } else if (DEBUG.shot || Number.isFinite(DEBUG.t)) {
    state.auto = true;
    startShow();
    const target = DEBUG.shot ? (SHOT_T[DEBUG.shot] ?? 1.0) : DEBUG.t;
    advanceTo(target);
    stopLoop();
    renderFrame();
  } else if (pendingActivation || (!shell && !DEBUG.preloadParam) || DEBUG.autoplay) {
    setTimeout(() => startShow(), 120);
  } else {
    // iframe 预载：等外壳 activate；先把首帧画好（尺寸为 0 时跳过）
    renderFrame();
  }
  window.addEventListener('resize', () => resize());
}

/**
 * 快进到任意时刻（确定性：只按 dt 累积 state.t，不读墙钟）。
 * @param {number} target 目标时间（秒）
 * @param {number} [dt=1/60] 步长；验收要落在"某事件后 60ms"这类精确时刻时可以传更小的 dt
 */
function advanceTo(target, dt = 1 / 60) {
  let guard = 0;
  const stepDt = Math.max(1e-4, dt);
  while (state.t < target && guard++ < 60 * 120) {
    step(stepDt);
  }
  renderFrame();
}

function handleMessage(type, payload) {
  switch (type) {
    case 'preload':
      break;
    case 'activate':
      if (!state.ready) { pendingActivation = true; msg.sendInput(false); break; }
      resize(true);
      renderFrame();
      msg.sendInput(false); // 本幕不锁指针，外壳圆环自由跟随
      if (state.started) {
        // 从 pause/deactivate 回来：恢复循环（v1 外壳会销毁再重建，这是给 v2 预载队列兜底）
        state.paused = false;
        startLoop();
      } else {
        startShow();
      }
      break;
    case 'pause':
      pause();
      break;
    case 'resume':
      resume();
      break;
    case 'seated':
      break;
    case 'photo':
      // 第二幕相机页拍的照片：{ dataURL } | { url } | { blobUrl } | { src }
      if (payload) {
        const photo = payload.dataURL || payload.url || payload.blobUrl || payload.src;
        if (photo) receivePhoto(photo);
      }
      break;
    case 'mute':
      break;
    case 'seek':
      if (Number.isFinite(payload && payload.t)) advanceTo(payload.t);
      break;
    default:
      break;
  }
}

// 截图/调试时间点
const SHOT_T = {
  enter: 1.1, msg1: 1.95, msg2: 3.85, typing: 4.7, sent: 5.8,
  reply: 7.1, tap: 7.5, raise: 9, title: 15.5, end: 24,
};

// 调试接口（截图 / e2e 用）
window.__act3 = {
  get state() { return state; },
  get camera() { return camera; },
  get anchors() { return anchors; },
  get params() { return { CAM, LOOK, GFX, TIME }; },
  get phone() { return phone; },
  get phone3d() { return phone3d; },
  skip: () => skipWaits(),
  advanceTo,
  render: renderFrame,
  snapshot() { renderFrame(); return document.querySelector('#c').toDataURL('image/png'); },
  sendText: (t) => doSend(t),
  click: () => putPhoneDown(),
  // 扰动通道（截图/回归用）：poke 坐标是视口 CSS px；返回当前活跃扰动数
  poke: (x, y, power = 1) => pushPoke(x, y, power, true),
  pokeData,
  get pokeCount() { return pokes.length; },
  setPhoto: receivePhoto,
  jump(name) {
    state.auto = true;
    startShow();
    advanceTo(SHOT_T[name] ?? 1.0);
    stopLoop();
    renderFrame();
  },
  phoneExtent() {
    // 只有真模型一条口径：包围盒 8 角 + 显示面四角（世界 → 投影）
    if (phone3d && phone3d.loaded) return phone3d.extent(camera, state.css[0], state.css[1]);
    return { kind: 'none', reason: phoneFailReason, screenCorners: [] };
  },
  phoneOutliers() {
    // 点云机身已删除 → 不存在"轮廓外散点"这一类问题；保留探针名只为兼容旧测试脚本
    return { hits: 0, sample: [], note: phone3d && phone3d.loaded ? 'glb 机身无点云散点' : '无机身（' + (phoneFailReason || '?phone=0') + '）' };
  },
  phoneStats() {
    if (phone3d && phone3d.loaded) return phone3d.stats();
    return { kind: 'none', reason: phoneFailReason, loaded: false };
  },
  // 2a/2b/3 的验收面：显示面几何、呼吸/上浮、窗口转场状态
  displayInfo() {
    return phone3d && phone3d.displayInfo ? phone3d.displayInfo() : null;
  },
  phoneMotion() {
    const d = phone3d && phone3d.displayInfo ? phone3d.displayInfo() : null;
    return {
      breathOn: motion.breathOn,
      breath: phone3d ? phone3d.stats().breath : { x: 0, y: 0, rollDeg: 0, dxMm: 0, dyMm: 0 },
      kbOn: motion.kbOn,
      kbLift: +motion.kbLift.toFixed(4),
      kbLiftM: +(KB_MOTION.liftM * motion.kbLift).toFixed(5),
      kbCurve: { dur: KB_MOTION.dur, ease: KB_MOTION.ease },
      kick: +motion.kick.toFixed(4),
      appSwitch: {
        active: motion.appActive,
        t0: motion.appT0,
        dur: WIN_SWITCH.dur,
        progress: motion.appT0 >= 0 ? +clamp01((state.t - motion.appT0) / WIN_SWITCH.dur).toFixed(4) : 0,
        curScale: WIN_SWITCH.curScale, appScale: WIN_SWITCH.appScale, travel: WIN_SWITCH.travel,
        state: winLayers ? {
          cam: winLayers.cam.style.transform, camOpacity: winLayers.cam.style.opacity,
          app: winLayers.app.style.transform, appDisplay: winLayers.app.style.display,
        } : null,
      },
      display: d,
    };
  },
  get winLayers() { return winLayers; },
  get capsule() { return capsule; },
  /** 外部回复胶囊的验收面：矩形 / 宽度 / 中心 / 与手机下边缘的距离 / 与公式的残差 */
  capsuleProbe() {
    if (!capsule) return null;
    const out = capsule.probe();
    const q = phoneScreen && phoneScreen.quadPx;
    out.screenQuad = q ? q.map((p) => [+p[0].toFixed(1), +p[1].toFixed(1)]) : null;
    out.anim = { animMs: UI_ANIM.animMs, ease: UI_ANIM.ease, widthFrom: 0.50 * 0.26, wFrac: 0.5 };
    return out;
  },
  messages: () => msg.messages(),
  ready: () => state.ready,
};

boot().catch((e) => {
  console.error(e);
  elErr.textContent = '启动失败：' + (e && (e.stack || e.message) || e);
  const t = $('pickText');
  if (t) t.textContent = '载入失败';
});























