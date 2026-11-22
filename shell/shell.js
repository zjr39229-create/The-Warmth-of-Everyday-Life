// shell/shell.js — 外壳主控：iframe 生命周期 + 转场 + 光球 + 圆环 + 唯一的 rAF
//
// 契约 v0.1 §2：外壳职责 = 生命周期（load/activate/deactivate/destroy）、场景容器、
// 覆盖层（wash/orb/subtitle/cursor）、预载队列（第一轮未实现，见 README）、唯一时钟。
//
// 三幕现状（v1 实测）：
//   · act1 是自包含单文件，自带 #boot 呼吸点与 #start「点击进入」；#start.show = 可交互
//   · act2 自带 #load「载入点云…」，load 完成后 display:none
//   · act3 自带 #pick「选择 points.bin」，points.bin 拉取完成后 display:none
// 三幕都没有 postMessage 接口，所以 v1 用「同源 iframe 探针」判断是否就绪：
// 探针只在**外壳侧**轮询场景 DOM，不改 scenes/** 任何文件；同时把契约 §4 的消息协议
// 完整实现好，等三幕接上就能零改动切换。
//
// 转场序列（验收路径）：进入 act1 → 黑 → act2 → 白 → act3 → 黑场结束。
// 纯色掩体期间才换幕；未就绪就延长纯色（wash 的 next 可以返回 Promise），
// 所以全程不会露出任何加载条。

import { Wash } from './wash.js';
import { Orb } from './orb.js';
import { Cursor } from './cursor.js';
import { AudioBus } from './audio.js';
import { InteractBridge } from './interact.js';
import { CameraUI } from './camera.js';
// 契约 §2/§3：字幕层与第一幕共用同一份 shared/subtitle-core.js（STYLES 纯数据 + 逐帧驱动）
import { SubtitleLayer, STYLES, CORE_VERSION } from '../shared/subtitle-core.js';

const $ = (sel) => document.querySelector(sel);
const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

const params = new URLSearchParams(location.search);
const DEV = params.get('dev') === '1';
// 剧情驱动模式（契约 §4/§5）：默认 auto=1，完全听场景的 transition / end 消息推进；
// ?auto=0 时退回脚本/dev 控制（场景消息只记录不执行），方便单独调试某一幕。
const AUTO = params.get('auto') !== '0';
// 目标幕未 ready 时，黑场「期望延长」窗口。超过这个时间只记日志/dev 提示，**绝不揭开露加载条**。
const READY_SOFT_MS = 5000;

/**
 * 场景消息里的时间统一成 ms。
 * 契约写的是 ms，但首幕实际发的是秒（duration:1.8）——<50 视为秒，兼容两种写法。
 */
function normMs(v, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return n < 50 ? Math.round(n * 1000) : Math.round(n);
}

// ---------------------------------------------------------------------------
// 三幕配置
// ---------------------------------------------------------------------------
const ACTS = {
  act1: {
    id: 'act1',
    short: '第一幕',
    title: '第一幕 · 白夜教学楼',
    url: '../scenes/act1-phone/act1-scene/index.html',
    timeout: 60000, // 软渲染下首帧很慢；本地实测 ~34s
    // #start.show 且 #boot 已经淡出 = 世界已建好、进入按钮真正可点。
    // 注意：act1 新构建（8/12 WIP）会在 boot 淡出前先 showStartOverlay，
    // 只看 #start.show 会过早判就绪，所以必须同时看 #boot。
    ready: (doc) => {
      const start = doc.querySelector('#start');
      if (!start || !start.classList.contains('show')) return false;
      const boot = doc.querySelector('#boot');
      if (boot) {
        const cs = getComputedStyle(boot);
        const gone = boot.classList.contains('gone') && parseFloat(cs.opacity || '1') < 0.05;
        if (cs.display !== 'none' && !gone) return false;
      }
      return true;
    },
    failed: () => false,
  },
  act2: {
    id: 'act2',
    short: '第二幕',
    title: '第二幕 · 夜市点云',
    url: '../scenes/act2-noodles/act2-runtime/',
    timeout: 45000,
    // #load 是 act2 自己的加载遮罩，display:none = 点云与面条已就绪
    ready: (doc) => {
      const el = doc.querySelector('#load');
      return !!el && getComputedStyle(el).display === 'none';
    },
    failed: (doc) => {
      const err = doc.querySelector('#err');
      const load = doc.querySelector('#load');
      return !!((err && err.textContent.trim()) || (load && /失败/.test(load.textContent || '')));
    },
  },
  act3: {
    id: 'act3',
    short: '第三幕',
    title: '第三幕 · 梧桐大道',
    url: '../scenes/act3-splat/viewer.html',
    timeout: 45000,
    // #pick 是 act3 的「选择 points.bin」遮罩，自动 fetch 成功后隐藏
    ready: (doc) => {
      const el = doc.querySelector('#pick');
      return !!el && getComputedStyle(el).display === 'none';
    },
    failed: (doc) => {
      const pick = doc.querySelector('#pick');
      return !!(pick && /shader|error/i.test(pick.textContent || '') && pick.textContent.length > 40);
    },
  },
};
const ORDER = ['act1', 'act2', 'act3'];
const NEXT = { act1: 'act2', act2: 'act3', act3: null };

// 场景调试参数透传白名单：外壳 URL 上带这些参数时，自动拼到各幕 iframe 的 URL 上。
// 例：shell/index.html?glass=0 → act1 iframe: index.html?glass=0（A/B 不用改代码）
const FORWARD_KEYS = ['glass', 'phone', 'screen', 'debug', 'preload', 'hud', 'prompt', 'sun', 'camera', 'chargeSec', 'chargeAuto', 'highlight', 'demo'];
function withSceneParams(url) {
  const sp = new URLSearchParams();
  for (const k of FORWARD_KEYS) {
    if (params.has(k)) sp.set(k, params.get(k));
  }
  const q = sp.toString();
  if (!q) return url;
  return url + (url.includes('?') ? '&' : '?') + q;
}

/**
 * 生成 iframe 的 URL。预载的幕额外带 `preload=1`（契约 §5）：
 * 场景支持后只加载不出声不出图，等外壳发 activate 再开始。
 * 目前三幕都忽略未知参数，行为不变。
 */
// 缓存击穿：场景 URL 永远带本次会话的版本号，避免浏览器启发式缓存旧 index.html
// （用户反馈"反复加载还是旧行为"的常见原因：7.6MB 的 index.html 被磁盘缓存复用）
const CACHE_TAG = 'v=' + Date.now().toString(36);

function sceneUrl(url, { preload = false } = {}) {
  let u = withSceneParams(url);
  if (preload) u += (u.includes('?') ? '&' : '?') + 'preload=1';
  u += (u.includes('?') ? '&' : '?') + CACHE_TAG;
  return u;
}

// ---------------------------------------------------------------------------
// 元素 + 覆盖层
// ---------------------------------------------------------------------------
const stageEl = $('#stage');
const wash = new Wash($('#wash'));
const orb = new Orb($('#orb'));
const cursor = new Cursor($('#cursor'));
const audio = new AudioBus();
const subtitleLayer = $('#subtitle');
// 字幕：与第一幕同一份 core（逐帧驱动，不自己开 rAF；update 挂在外壳唯一 tick 上）
const subs = new SubtitleLayer({ host: subtitleLayer, zIndex: 'auto', max: 4, rootId: 'shell-subs' });
// 明度自适应（用户硬指令：不要描边）：act1 亮背景用深墨字；act2/3 暗背景用浅字。
// 外壳在 iframe 之上，hei 的 multiply 无效 → 在 subtitle() 里强制 overrides.render='alpha'。
subs.setLumaSampler(() => (state.current === 'act1' ? 0.72 : 0.18));
const startcard = $('#startcard');
const startStatus = $('#startStatus');
const enterBtn = $('#enterBtn');
const devpanel = $('#devpanel');
const devstate = $('#devstate');
const devlog = $('#devlog');
const devbtn = $('#devbtn');
const fatal = $('#fatal');

// ---------------------------------------------------------------------------
// 状态
// ---------------------------------------------------------------------------
const state = {
  current: null,
  busy: false, // 转场 / 演示进行中
  entered: false,
  demoBusy: false,
  ended: false, // 全剧结束态（仅 endShow 置 true；snapshot/验收读数需要初值）
};
const entries = new Map();
const logs = [];

// WebGL 上下文丢失计数（只记录，不 preventDefault；用于验收「加载→activate 期间 0 次」）
const contextLoss = { total: 0, restored: 0, byAct: {}, events: [] };
// 第二幕交互桥（window.__interact）：null 表示当前没有 act2 在播
let interact = null;
let interactAnchorIds = new Set();
let lastAct2Focus = null;
// 剧情消息统计（验收「本次转场由 scene 消息触发」用）
const sceneStats = { transitions: 0, ends: 0, lastTransition: null, lastEndAt: null };
// 预载统计（契约 §5）：转场时目标幕是否已 ready
const preloadStats = { attempts: 0, hits: 0, misses: 0, notReady: {}, last: null, startedAt: {} };
// 照片跨幕（act2 相机页 → 外壳中转 → act3）
// 协议：场景→外壳 {type:'photo', payload:{dataURL|url, mime, width, height, ts}}
//       外壳→act3 同 payload + {from:'act2'}
let scenePhoto = null;
let scenePhotoFrom = null;
const photoStats = { received: 0, forwarded: 0, last: null };
// 相机取景 UI（act2 相机页，见 shell/camera.js）
let cameraUI = null;
const cameraState = { active: false, screenRect: null, aspect: null, shot: false, exited: false };
// 注意：DOM 已解析（module defer），这里直接建 UI；onShutter 函数声明会提升
cameraUI = new CameraUI({ root: $('#camera-overlay'), onShutter: () => requestCameraShutter(), log });

/** 照片跨幕中转：act2 相机页 → 外壳 → act3 */
function storePhoto(payload = {}, from = 'act2') {
  // act2 实测 `act2-shot.detail.photo` 是 dataURL 字符串；兼容对象形式（协议定义）
  // 契约 §2.1 写的是 `dataUrl`，历史/实测有 `dataURL`、`photo` 字符串三种写法，统一兼容。
  const pv = payload.photo;
  const photoObj = pv && typeof pv === 'object' ? pv : null;
  const dataURL = (typeof pv === 'string' && pv.startsWith('data:') ? pv : '')
    || payload.dataUrl || payload.dataURL || (photoObj && (photoObj.dataUrl || photoObj.dataURL)) || '';
  const url = payload.url || (photoObj && photoObj.url) || '';
  if (!dataURL && !url) return false;
  scenePhoto = {
    dataURL: dataURL || undefined,
    url: url || undefined,
    mime: payload.mime || (photoObj && photoObj.mime) || (dataURL.startsWith('data:image/png') ? 'image/png' : 'image/jpeg'),
    width: payload.width || (photoObj && photoObj.width) || null,
    height: payload.height || (photoObj && photoObj.height) || null,
    ts: payload.ts || Date.now(),
  };
  scenePhotoFrom = from || 'act2';
  photoStats.received++;
  photoStats.last = { from: scenePhotoFrom, at: Date.now(), bytes: scenePhoto.dataURL ? scenePhoto.dataURL.length : 0, width: scenePhoto.width, height: scenePhoto.height };
  log(`[photo] 收到 ${scenePhotoFrom} 照片（${scenePhoto.mime}${scenePhoto.width ? ` ${scenePhoto.width}×${scenePhoto.height}` : ''}）`);
  if (state.current === 'act3') forwardPhotoTo('act3');
  updateHud();
  return true;
}

function forwardPhotoTo(actId) {
  if (!scenePhoto || actId !== 'act3') return false;
  const payload = { ...scenePhoto, from: scenePhotoFrom };
  const ok = send(actId, 'photo', payload);
  if (ok) {
    photoStats.forwarded++;
    log(`[photo] 转给 act3（from=${scenePhotoFrom}, ${photoStats.forwarded} 次）`);
  }
  return ok;
}

/** 外壳快门按钮 → act2 contentWindow 的 act2-shutter 事件（同源直发） */
function requestCameraShutter() {
  const entry = entries.get('act2');
  if (!entry || entry._destroyed) {
    log('[camera] 没有 act2，忽略快门');
    return false;
  }
  try {
    const win = entry.iframe.contentWindow;
    const CE = win.CustomEvent || window.CustomEvent;
    win.dispatchEvent(new CE('act2-shutter'));
    log('[camera] 外壳快门 → act2-shutter');
    return true;
  } catch (e) {
    log('[camera] 快门事件发送失败: ' + e);
    return false;
  }
}

/** act2 相机页事件（InteractBridge 同源监听后转进来） */
function handleAct2Camera(name, detail = {}) {
  if (name === 'camera-enter') {
    cameraState.active = true;
    cameraState.screenRect = detail.screenRect || null;
    cameraState.aspect = detail.aspect || null;
    cameraState.shot = false;
    cameraState.exited = false;
    if (cameraUI) cameraUI.show(detail);
    log(`[camera] enter rect=${JSON.stringify(detail.screenRect)} aspect=${detail.aspect}`);
  } else if (name === 'camera-rect') {
    // 手机呼吸 ±3px：按 __act2.camera.screenRect(view) 的最新值重对齐（不重置 shot）
    cameraState.screenRect = detail.screenRect || cameraState.screenRect;
    cameraState.aspect = detail.aspect || cameraState.aspect;
    if (cameraUI) cameraUI.updateRect(detail);
  } else if (name === 'shot') {
    cameraState.shot = true;
    if (detail.photo || detail.dataURL || detail.url) storePhoto(detail, 'act2');
    if (cameraUI) cameraUI.onShot(detail);
    // 快门后 350ms 鸟群四散（act2 camera 时间线里的 birds 段）：接 particles_scatter
    setTimeout(() => audio.play({ bus: 'sfx', id: 'particles_scatter', gain: 0.75, fade: 100 }), 350);
    log('[camera] shot（画面冻结）');
  } else if (name === 'whiteout') {
    if (cameraUI) cameraUI.whiteout();
    audio.play({ bus: 'sfx', id: 'whoosh_white', gain: 0.9, fade: 120 });
    load('act3', { preload: true });
    log('[camera] whiteout → whoosh_white + 强制预载 act3');
  } else if (name === 'camera-exit') {
    cameraState.active = false;
    cameraState.exited = true;
    if (cameraUI) cameraUI.hide();
    const next = detail.next || 'act3';
    log(`[camera] exit → ${next}（cut=${detail.cut || 'hard'}）`);
    if (next === 'act3') {
      // 照片的实际转发在 activate('act3') 里统一做一次（避免 exit/activate 各发一次）
      if (!state.busy && !wash.busy) {
        go('act3', { to: 'white', duration: 300, hold: 0, outDuration: 1 }).catch((e) => log('[camera] exit 转场失败: ' + e));
      } else {
        log('[camera] 退出时正忙，忽略转场（应在 whiteout 后由主流程接管）');
      }
    }
  } else if (name === 'charge-ready') {
    // C 充电完成（act2-visual 提供的事件；文案待 Lead 定，先用轻提示占位）
    log(`[camera] charge-ready：${detail.id || 'phone'}`);
  }
  updateHud();
}
function log(msg) {
  const line = `[${new Date().toLocaleTimeString('zh-CN', { hour12: false })}] ${msg}`;
  logs.push(line);
  if (logs.length > 40) logs.shift();
  console.log('[shell]', msg);
  if (devlog) devlog.textContent = logs.slice(-8).join('\n');
}

function setPointer(auto) {
  const enable = !!auto && !state.busy && wash.opacity < 0.5;
  for (const e of entries.values()) {
    e.iframe.style.pointerEvents = enable && e.id === state.current ? 'auto' : 'none';
  }
}

function setStatus(text) {
  if (startStatus) startStatus.textContent = text || '';
}

/**
 * 重新核对指针锁状态：iframe 被销毁/隐藏时，它的 pointerlockchange 不会再传回来，
 * 圆环不能一直钉在中心。这里主动扫一遍现存的 iframe document。
 */
function refreshPointerLock() {
  let locked = false;
  for (const e of entries.values()) {
    try {
      if (!e._destroyed && e.iframe.contentDocument && e.iframe.contentDocument.pointerLockElement) locked = true;
    } catch (err) {
      /* 忽略跨域/已销毁 */
    }
  }
  cursor.setLocked(locked);
  return locked;
}

// ---------------------------------------------------------------------------
// 场景 iframe 生命周期
// ---------------------------------------------------------------------------
function instrument(entry) {
  if (entry.instrumented) return;
  let doc;
  try {
    doc = entry.iframe.contentDocument;
  } catch (e) {
    console.warn('[shell] 拿不到 iframe document（不同源？请用 serve.ps1 起服务）', e);
    return;
  }
  if (!doc || !doc.head) return;
  entry.instrumented = true;

  // ① 圆环光标：把 mousemove/pointerlock 监听注入到同源 iframe
  cursor.observeDocument(doc);

  // ② 隐藏场景自带系统光标（外壳统一画白色圆环）。运行时注入，不改场景文件。
  try {
    const style = doc.createElement('style');
    style.id = 'shell-injected-cursor';
    style.textContent = 'html,body,body *{cursor:none !important}';
    (doc.head || doc.documentElement).appendChild(style);
    entry.cursorStyle = style;
  } catch (e) {
    console.warn('[shell] 注入隐藏光标样式失败', e);
  }

  // ③ 场景窗口尺寸变化（iframe 布局变化）时让 orb 重新量尺寸
  try {
    doc.defaultView && doc.defaultView.addEventListener('resize', () => orb.resize());
  } catch (e) {
    /* ignore */
  }

  // ④ 演示模式：隐藏场景自带的调试 HUD（运行时装一段样式，不改 scenes/** 文件）。
  //    dev 模式保留，方便对照 scene 自己的读数。
  if (!DEV) {    const hideHud = {
      act2: '#hud{display:none!important}',
      act3: '#hud,#fps,#bar{display:none!important}',
    }[entry.id];
    if (hideHud) {
      try {
        const s = doc.createElement('style');
        s.id = 'shell-presentation';
        s.textContent = hideHud;
        (doc.head || doc.documentElement).appendChild(s);
      } catch (e) {
        /* ignore */
      }
    }
  }

  // ④ 契约 §4：等待场景主动发 ready（有的话会提前结束探针轮询）
  log(`已注入 ${entry.id}（探针 + 圆环 + 消息协议就绪）`);

  // ④b 场景内点击也算用户手势：解锁外壳 AudioContext（iframe 同源，activation 会向上传播）
  try {
    doc.addEventListener(
      'pointerdown',
      () => {
        if (audio.running) {
          if (state.current && audio.act !== state.current) audio.sceneEnter(state.current);
          return;
        }
        audio.unlock().then((ok) => {
          if (ok && state.current && audio.act !== state.current) audio.sceneEnter(state.current);
        });
      },
      { passive: true }
    );
  } catch (e) {
    /* ignore */
  }

  // ⑤ WebGL 上下文丢失计数（验收用：加载→activate 期间必须是 0）。
  //    用 document 上的捕获监听，画布是后面动态创建的也能抓到；只记录、不 preventDefault。
  try {
    const onLost = (ev) => {
      contextLoss.total++;
      contextLoss.byAct[entry.id] = (contextLoss.byAct[entry.id] || 0) + 1;
      const el = ev && ev.target ? ev.target : {};
      const target = String(el.id || el.className || el.tagName || 'canvas');
      contextLoss.events.push({ act: entry.id, type: 'lost', target, t: Math.round(performance.now()) });
      log(`⚠ ${entry.id} webglcontextlost（${target}）`);
    };
    const onRestored = (ev) => {
      contextLoss.restored++;
      const el = ev && ev.target ? ev.target : {};
      const target = String(el.id || el.className || el.tagName || 'canvas');
      contextLoss.events.push({ act: entry.id, type: 'restored', target, t: Math.round(performance.now()) });
      log(`${entry.id} webglcontextrestored（${target}）`);
    };
    doc.addEventListener('webglcontextlost', onLost, true);
    doc.addEventListener('webglcontextrestored', onRestored, true);
    entry._ctxHandlers = { onLost, onRestored };
  } catch (e) {
    /* ignore */
  }
}

function finishReady(entry, ok, note = '') {
  if (entry._readyResolved) return;
  entry._readyResolved = true;
  entry.ready = !!ok;
  if (note) entry.error = note;
  if (ok) send(entry.id, 'preload');
  entry.resolveReady({ id: entry.id, ready: !!ok, timedOut: entry.timedOut, error: entry.error });
  updateHud();
}

async function waitReady(entry) {
  const cfg = ACTS[entry.id];
  const t0 = performance.now();
  while (!entry._readyResolved) {
    if (entry._destroyed) return;
    let doc = null;
    try {
      doc = entry.iframe.contentDocument;
    } catch (e) {
      /* ignore */
    }
    if (doc && doc.body) {
      try {
        if (cfg.failed && cfg.failed(doc)) {
          entry.timedOut = false;
          finishReady(entry, false, '场景自报失败');
          log(`${entry.id} 自报失败：${entry.error}`);
          return;
        }
        if (cfg.ready(doc)) {
          finishReady(entry, true);
          log(`${entry.id} 就绪（${((performance.now() - t0) / 1000).toFixed(1)}s）`);
          return;
        }
      } catch (e) {
        /* 探针偶发异常不致命 */
      }
    }
    if (performance.now() - t0 > (cfg.timeout || 45000)) {
      entry.timedOut = true;
      finishReady(entry, false, '就绪探测超时');
      log(`${entry.id} 就绪探测超时（${((cfg.timeout || 45000) / 1000).toFixed(0)}s），走兜底继续`);
      return;
    }
    await sleep(120);
  }
}

/**
 * 第二幕交互桥（act2 `window.__interact`）：
 *   · activate(act2) 后轮询到 __interact 出现；
 *   · 缓存 anchors 的 screenPos，注册成光球锚点；
 *   · 监听 iframe window 的 'act2-focus'，用外壳字幕层（宋体）渲染 label；
 *   · 吸附 highlight 成对 / 离开时 clearHighlights，避免 outline 残留。
 */
function stopInteract() {
  if (orb.attached && interactAnchorIds.has(orb.attached)) orb.detach();
  clearFocusSubtitle();
  if (cameraUI) cameraUI.hide();
  cameraState.active = false;
  if (interact) {
    const cleared = interact.clearHighlights();
    log(`[interact] 停止 act2 交互桥${cleared && cleared.length ? `（清掉 highlight: ${cleared.join(',')}）` : ''}`);
    interact.stop();
    interact = null;
  }
  interactAnchorIds = new Set();
  lastAct2Focus = null;
}

function hideAct2ScenePrompt(entry) {
  try {
    const doc = entry.iframe.contentDocument;
    if (!doc || doc.getElementById('shell-interact-style')) return;
    // 外壳接管提示后隐藏场景自带 prompt（白框提示）；#lock 的「点击锁定视角」保留
    const s = doc.createElement('style');
    s.id = 'shell-interact-style';
    s.textContent = '#prompt{display:none!important}';
    (doc.head || doc.documentElement).appendChild(s);
    log('[interact] 已隐藏 act2 场景自带 #prompt（外壳字幕层接管）');
  } catch (e) {
    /* ignore */
  }
}

function handleAct2Anchors(list, map) {
  const nextIds = new Set(map.keys());
  for (const [id, a] of map) orb.registerAnchor(id, [a.x, a.y]);
  for (const id of interactAnchorIds) {
    if (!nextIds.has(id)) orb.unregisterAnchor(id);
  }
  interactAnchorIds = nextIds;
}

function handleAct2Focus(detail) {
  lastAct2Focus = detail || null;
  clearFocusSubtitle();
  if (!detail || !detail.id) return;
  emitFocusPrompt();
  log(`[interact] act2-focus：${detail.id}「${detail.label || ''}」→ 外壳宋体字幕`);
}

function startAct2Interact(entry) {
  stopInteract();
  const bridge = new InteractBridge({
    log,
    onAnchors: handleAct2Anchors,
    onFocus: handleAct2Focus,
    onCamera: handleAct2Camera,
  });
  interact = bridge;
  bridge
    .start(entry.iframe)
    .then((ok) => {
      if (ok) hideAct2ScenePrompt(entry);
      else log('[interact] __interact 未就绪，保留场景 prompt（不影响画面）');
      updateHud();
    })
    .catch((e) => log('[interact] start 失败: ' + e));
}

/**
 * 外壳驱动的光球吸附（第二幕）：orb 飞到交互物 + act2 侧白 outline 点亮。
 * 场景通过 {type:'orb:attach', payload:{id}} 也可以走这里。
 */
async function attachOrb(id, opts = {}) {
  if (!id) return false;
  if (interact && interact.ready && interact.anchor(id)) {
    const a = interact.anchor(id);
    orb.registerAnchor(id, [a.x, a.y]);
    const ok = await orb.attachTo(id, opts);
    if (ok) interact.highlight(id, true);
    log(`[interact] orb 吸附 ${id}，highlight=${ok}`);
    return ok;
  }
  log(`[interact] attachOrb(${id})：act2 交互桥未就绪/无该锚点，回退纯光球吸附`);
  return orb.attachTo(id, opts);
}

function detachOrb() {
  if (interact && interact.ready) interact.clearHighlights();
  orb.detach();
  updateHud();
  return true;
}

 /**
 * 显示/隐藏某一幕的 iframe。
 *
 * 重要：**不要用 display:none / visibility:hidden 隐藏**。
 * 实测（D3D11 + 显卡模式切换/Eco）里，`display:none` 的 iframe 在切回 `display:block` 的瞬间
 * 可能丢 WebGL 上下文，表现为 `VALIDATE_STATUS false` + `useProgram: program not valid`。
 * 这里统一用 `opacity:0 + pointer-events:none + z-index:0`，iframe 始终参与合成、上下文不重建。
 */
function setFrameVisible(entry, visible) {
  const f = entry && entry.iframe;
  if (!f || entry._destroyed) return;
  f.style.visibility = 'visible';
  f.style.opacity = visible ? '1' : '0';
  f.style.zIndex = visible ? '1' : '0';
  f.style.pointerEvents = visible && !state.busy && wash.opacity < 0.5 ? 'auto' : 'none';
}

/** activate 后把键盘焦点交给当前幕（第三幕需要直接打字；失败无副作用） */
function focusScene(entry) {
  if (!entry || entry._destroyed) return;
  try {
    entry.iframe.focus({ preventScroll: true });
  } catch (e) {
    /* ignore */
  }
  try {
    if (entry.iframe.contentWindow) entry.iframe.contentWindow.focus();
  } catch (e) {
    /* ignore */
  }
}

function load(actId, { preload = false } = {}) {
  const exist = entries.get(actId);
  if (exist) return exist.readyPromise;
  if (!ACTS[actId]) return Promise.reject(new Error(`未知幕: ${actId}`));

  const cfg = ACTS[actId];
  const iframe = document.createElement('iframe');
  iframe.className = 'scene-frame';
  iframe.id = `frame-${actId}`;
  iframe.title = cfg.title;
  // ⚠ pointer-lock 必须显式授权：iframe 内的 requestPointerLock() 没有这条 permission
  // policy 会静默失败 → input.locked 恒 false → 第一幕鼠标永远无法转头/抬头（用户实测 bug）。
  iframe.setAttribute('allow', 'fullscreen; autoplay; encrypted-media; pointer-lock');
  iframe.setAttribute('allowfullscreen', '');
  // 隐藏加载：opacity:0（不是 display:none），见 setFrameVisible 注释
  iframe.style.visibility = 'visible';
  iframe.style.opacity = '0';
  iframe.style.zIndex = '0';
  iframe.style.pointerEvents = 'none';
  const targetUrl = sceneUrl(cfg.url, { preload });
  iframe.src = targetUrl;
  stageEl.appendChild(iframe);

  const entry = {
    id: actId,
    iframe,
    ready: false,
    timedOut: false,
    preload: !!preload,
    instrumented: false,
    ended: false,
    progress: 0,
    error: '',
    _readyResolved: false,
    _destroyed: false,
    resolveReady: null,
    readyPromise: null,
  };
  entry.readyPromise = new Promise((res) => {
    entry.resolveReady = res;
  });
  entries.set(actId, entry);

  iframe.addEventListener(
    'load',
    () => {
      if (entry._destroyed) return;
      // U8：act1 起始层必须在它淡入前就隐藏（不能等 activate；否则会和外壳起始页叠一层）
      if (actId === 'act1') hideAct1StartOverlay(entry);
      try {
        instrument(entry);
      } catch (e) {
        console.warn('[shell] instrument 失败', e);
      }
      // 契约 §5：预载 = 只加载 + 待机帧；显式通知场景冻结时间轴（?preload=1 之外的双保险）
      if (preload) send(actId, 'preload');
      waitReady(entry);
    },
    { once: true }
  );
  iframe.addEventListener('error', () => {
    finishReady(entry, false, 'iframe 加载失败');
    log(`${actId} iframe 加载失败`);
  });

  log(`load(${actId}${preload ? ' · preload' : ''}) → ${targetUrl}`);
  updateHud();
  return entry.readyPromise;
}

/** 后台预载下一幕（契约 §5）：opacity:0 的 iframe，不激活 */
function preloadNext(actId) {
  const next = NEXT[actId];
  if (!next || entries.has(next)) return false;
  preloadStats.attempts++;
  preloadStats.startedAt[next] = performance.now();
  log(`后台预载 ${next}（隐藏 iframe，preload=1，不激活）`);
  load(next, { preload: true }).then((r) => {
    const dt = Math.round(performance.now() - preloadStats.startedAt[next]);
    if (r && r.ready) {
      log(`预载 ${next} ready（${dt}ms）`);
      preloadStats[next] = { ready: true, ms: dt };
    } else {
      log(`预载 ${next} 未在超时内 ready（${dt}ms）——转场时用黑场兜底`);
      preloadStats[next] = { ready: false, ms: dt };
    }
    updateHud();
  });
  return true;
}

/** 当前幕稳定后延迟一点再预载，避免和当前幕启动抢带宽/GPU */
function schedulePreload(actId) {
  setTimeout(() => {
    if (state.current === actId) preloadNext(actId);
  }, 450);
}

async function activate(actId) {
  if (!ACTS[actId]) throw new Error(`未知幕: ${actId}`);
  if (!entries.has(actId)) await load(actId);
  const entry = entries.get(actId);
  if (!entry) throw new Error(`activate 前必须 load: ${actId}`);
  await entry.readyPromise;
  if (entry._destroyed) return entry;
  if (!entry.ready) {
    log(`${actId} 未就绪（${entry.error || 'timeout'}）——仍然揭示，见 README 的兜底说明`);
  }

  // 其它幕退居后台（隐藏不销毁；销毁由 go() 转场结束后统一做）
  if (actId !== 'act2') stopInteract();
  for (const [id, e] of entries) {
    if (id === actId) continue;
    setFrameVisible(e, false);
    send(id, 'pause');
  }

  setFrameVisible(entry, true);
  state.current = actId;
  cursor.setEnabled(true); // 切幕自动恢复全局环（act1 进 HANDHELD 后会再发 cursor:false）
  send(actId, 'activate');
  focusScene(entry);
  if (actId === 'act1') autoStartAct1(); // 外壳统一唯一启动层：隐藏 act1 起始 UI 并替用户开始
  if (actId === 'act3') forwardPhotoTo('act3');
  document.body.dataset.act = actId;
  document.title = `缝合演出 · ${ACTS[actId].short}`;
  refreshPointerLock();
  if (audio.running) audio.sceneEnter(actId);
  if (actId === 'act2') startAct2Interact(entry);
  schedulePreload(actId);
  log(`activate(${actId})`);
  updateHud();
  return entry;
}

function deactivate(actId) {
  const entry = entries.get(actId);
  if (!entry) return false;
  send(actId, 'pause');
  setFrameVisible(entry, false);
  if (state.current === actId) state.current = null;
  cursor.setEnabled(true); // 防某幕没恢复：离开时兜底
  refreshPointerLock();
  log(`deactivate(${actId})`);
  updateHud();
  return true;
}

function destroy(actId) {
  const entry = entries.get(actId);
  if (!entry) return false;
  if (actId === 'act2') stopInteract();
  entry._destroyed = true;
  send(actId, 'pause');
  try {
    entry.iframe.remove();
  } catch (e) {
    /* ignore */
  }
  entries.delete(actId);
  if (state.current === actId) state.current = null;
  cursor.setEnabled(true); // 销毁时兜底恢复全局环
  refreshPointerLock();
  log(`destroy(${actId})`);
  updateHud();
  return true;
}

// ---------------------------------------------------------------------------
// 转场
// ---------------------------------------------------------------------------
async function flash(color = 'black', { duration = 900, hold = 450, outDuration = null } = {}) {
  if (state.busy || wash.busy || state.demoBusy) {
    log('转场/demo 进行中，忽略 flash');
    return false;
  }
  state.busy = true;
  document.body.classList.add('is-transitioning');
  setPointer(false);
  try {
    await wash.transition({ to: color, duration, hold, outDuration });
  } catch (e) {
    console.error('[shell] flash 失败', e);
  } finally {
    state.busy = false;
    document.body.classList.remove('is-transitioning');
    setPointer(true);
    updateHud();
    flushPendingScene();
  }
  return true;
}

/**
 * 切幕：纯色盖住 → 加载并激活目标幕 → 纯色揭开 → 销毁上一幕。
 * @param {'act1'|'act2'|'act3'} actId
 * @param {object} opts { to:'black'|'white', duration, hold, outDuration, stay }
 */
async function go(actId, { to = 'black', duration = 900, hold = 0, outDuration = null, stay = false } = {}) {
  if (!ACTS[actId]) return false;
  if (state.busy || wash.busy || state.demoBusy) {
    log('转场/demo 进行中，忽略 go(' + actId + ')');
    return false;
  }
  if (state.current === actId) {
    log('已经在 ' + actId);
    return false;
  }

  state.busy = true;
  document.body.classList.add('is-transitioning');
  setPointer(false);
  const from = state.current;
  if (from === 'act2') stopInteract();
  // 转场开始：旧幕音频淡出（契约 §8 骨架；没有真实素材时也有占位声床）
  if (audio.running) audio.sceneExit(from, { fade: Math.min(1200, Math.max(300, duration || 900)) });

  // 预载命中统计：wash 开始前目标幕是否已经 ready
  const preEntry = entries.get(actId);
  const preloadedReady = !!(preEntry && preEntry.ready);
  preloadStats.transitions = (preloadStats.transitions || 0) + 1;
  if (preloadedReady) preloadStats.hits++;
  else {
    preloadStats.misses++;
    if (preEntry) preloadStats.notReady[actId] = (preloadStats.notReady[actId] || 0) + 1;
  }
  let waitMs = 0;

  try {
    await wash.transition({
      to,
      duration,
      hold,
      stay,
      outDuration,
      // 全实期间才换幕；这里 await 加载/激活，wash 会保持全实（hold 自动延长）
      next: async () => {
        const t0 = performance.now();
        await load(actId);
        await activate(actId);
        waitMs = Math.round(performance.now() - t0);
      },
    });
  } catch (e) {
    console.error('[shell] 转场失败', e);
    try {
      await activate(actId);
    } catch (e2) {
      console.error('[shell] 兜底激活失败', e2);
    }
    wash.clear();
  } finally {
    preloadStats.last = {
      actId,
      from,
      preloadedReady,
      preloadAttempted: !!preEntry,
      waitMs,
      hit: preloadedReady,
      at: Date.now(),
    };
    log(
      `转场 ${from}→${actId}：${preloadedReady ? '预载命中' : '未命中'}，黑场里等待 ${waitMs}ms` +
        `（累计 hits=${preloadStats.hits} misses=${preloadStats.misses}）`
    );
    if (from && from !== actId) {
      // 上一幕已不可见，销毁以释放 WebGL 上下文与显存
      destroy(from);
    }
    state.busy = false;
    document.body.classList.remove('is-transitioning');
    setPointer(true);
    updateHud();
    flushPendingScene();
  }
  return true;
}

/** 黑场结束：切黑并停住 */
async function endShow() {
  if (state.busy || wash.busy || state.demoBusy) return false;
  state.busy = true;
  document.body.classList.add('is-transitioning');
  setPointer(false);
  if (audio.running) {
    audio.sceneExit(state.current, { fade: 1400 });
    audio.stopAll(1400);
  }
  stopInteract();
  try {
    await wash.transition({ to: 'black', duration: 1600, hold: 600, stay: true });
    log('全剧结束（黑场保持）');
  } finally {
    state.busy = false;
    state.ended = true; // 全剧结束态（验收/调试读数；end 消息已消费）
    document.body.classList.remove('is-transitioning');
    setPointer(false); // wash 全实，不该再点到 iframe
    updateHud();
    flushPendingScene();
  }
  return true;
}

// ---------------------------------------------------------------------------
// 进入流程
// ---------------------------------------------------------------------------
async function start() {
  if (state.entered) return;
  state.entered = true;
  setStatus('正在进入第一幕…');
  enterBtn.disabled = true;
  // U8：不要把外壳起始页提前淡出——先让 act1 load/activate（届时注入隐藏它的 #start），
  // 再淡出外壳层；这样无论 act1 自己的起始层多早淡入，都被外壳不透明层盖住，不会双层。
  try {
    // 起始页点击 = 用户手势：在这里解锁外壳唯一的 AudioContext
    await audio.unlock();
    const ready = await load('act1');
    await activate('act1');
    if (audio.running) audio.sceneEnter('act1');
    startcard.classList.add('leaving');
    setTimeout(() => {
      startcard.classList.add('gone');
      startcard.style.display = 'none';
    }, 900);
    document.body.classList.add('entered');
    if (!ready.ready) setStatus('第一幕未在超时内就绪，可回开发控制台手动重试');
    log('进入第一幕');
  } catch (e) {
    console.error(e);
    state.entered = false;
    startcard.classList.remove('leaving');
    startcard.classList.remove('gone');
    enterBtn.disabled = false;
    setStatus('进入失败：' + (e && e.message ? e.message : e));
  }
}

// ---------------------------------------------------------------------------
// 光球 demo
// ---------------------------------------------------------------------------
async function ensureAnyAct() {
  if (state.current) return true;
  if (!state.entered) {
    await start();
    return !!state.current;
  }
  await load('act1');
  await activate('act1');
  return !!state.current;
}

async function orbDemo() {
  if (state.demoBusy) return false;
  if (!(await ensureAnyAct())) return false;
  state.demoBusy = true;
  try {
    log('光球 demo：路径飞行 + 两次吸附');
    await orb.demo();
  } finally {
    state.demoBusy = false;
    orb.setVisible(false);
  }
  return true;
}

/**
 * 验收用的"光球跨幕"演示：
 *   act1 里出现 → 飞向画面中心 → 黑场压下来（光球在纯黑里仍然可见）
 *   → 黑场中换到 act2 → 光球从黑里重新亮起 → 白场揭开 → 飞向吸附点。
 * 这不是真正的跨幕合成（iframe 无法共享 WebGL），只是外壳覆盖层在纯色里保持连续。
 */
async function orbAcrossDemo() {
  if (state.busy || state.demoBusy) {
    log('忙，忽略光球跨幕 demo');
    return false;
  }
  try {
    if (state.current !== 'act1') {
      if (!(await ensureAnyAct())) return false;
      if (state.current !== 'act1') await go('act1', { to: 'black', duration: 650 });
      if (state.current !== 'act1') return false;
    }
  } catch (e) {
    console.error('[shell] 光球跨幕 demo 准备失败', e);
    return false;
  }

  state.demoBusy = true;
  document.body.classList.add('is-transitioning');
  setPointer(false);
  const W = () => window.innerWidth;
  const H = () => window.innerHeight;
  const from = state.current;
  try {
    orb.registerAnchor('act2-phone', [W() * 0.5, H() * 0.55]);
    orb.registerAnchor('act1-far', [W() * 0.74, H() * 0.42]);

    // 1) 第一幕里出现
    orb.show({ pos: [W() * 0.64, H() * 0.66], instantAlpha: true });
    orb.setAlpha(1);
    orb.pulse(1.3);
    log('光球 demo：第一幕出现');
    await sleep(420);
    await orb.flyTo([W() * 0.48, H() * 0.52], { duration: 1500, arc: 0 });
    orb.pulse(0.9);

    // 2) 飞向黑场：wash 在 orb 下面，所以黑下来以后光球仍可见
    log('光球 demo：飞向黑场');
    await wash.transition({
      to: 'black',
      duration: 1200,
      hold: 0,
      outDuration: 1500,
      next: async () => {
        // 黑场全实：光球变暗、移到 act2 的开场位置（alpha 低，看不出跳变）
        orb.setAlpha(0);
        await orb.flyTo([W() * 0.5, H() * 0.46], { duration: 700, ease: 'inOutSine' });
        await load('act2');
        await activate('act2');
        // 旧幕已经不可见，立刻销毁，省掉 demo 期间同时跑 act1 WebGL 的开销
        if (from) destroy(from);
        await sleep(320);
        // 在黑暗里重新亮起来 —— 这一段是验收里"第二幕开头从黑里亮起"
        orb.setAlpha(1);
        orb.pulse(1.7);
        log('光球 demo：黑场里在 act2 重新亮起');
        await sleep(2200);
      },
    });

    // 3) 白场揭开后：光球漂向可交互物并吸附
    addAnchorHint();
    orb.setAlpha(1);
    await orb.flyTo([W() * 0.4, H() * 0.5], { duration: 1400, arc: 0 });
    orb.pulse(0.8);
    await orb.flyTo({ anchorId: 'act2-phone' }, { duration: 1600, arc: 0 });
    await orb.attachTo('act2-phone', { duration: 700 });
    log('光球 demo：吸附到 act2 手机（演示锚点）');
    await sleep(1300);
    orb.detach();
    orb.hide();
  } catch (e) {
    console.error('[shell] 光球跨幕 demo 失败', e);
  } finally {
    if (from && from !== state.current) destroy(from);
    state.demoBusy = false;
    document.body.classList.remove('is-transitioning');
    setPointer(true);
    updateHud();
    flushPendingScene();
  }
  return true;
}

function addAnchorHint() {
  // 演示锚点没有真实场景物体，这里给一个极淡的提示环（纯 dev 演示，不参与正式流程）
  if (document.getElementById('anchorHint')) return;
  const el = document.createElement('div');
  el.id = 'anchorHint';
  el.textContent = '演示吸附点';
  el.style.cssText =
    'position:fixed;left:50%;top:55%;transform:translate(-50%,-50%);z-index:39;' +
    'color:rgba(255,255,255,.28);font:11px/1.6 -apple-system,"Microsoft YaHei",sans-serif;' +
    'letter-spacing:.3em;pointer-events:none;white-space:nowrap;';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 5200);
}

// ---------------------------------------------------------------------------
// 字幕（契约 §2/§3/§4）：shared/subtitle-core.js 逐帧驱动（CORE_VERSION 1.1.0）
// 用户美术指令：无描边/无阴影/无缩放回弹；明度自适应（亮底深字、暗底浅字）。
// 外壳不能 multiply（iframe 不参与父文档混合）→ hei 一律 overrides.render='alpha'。
// ---------------------------------------------------------------------------
const FOCUS_PROMPT_OVERRIDES = { rise: [[0, 0], [1, -10]], life: 3.6 };
let lastFocusSubId = null;
let lastFocusPrompt = null; // { id, text, screenPos, lifeMs }

function clearFocusSubtitle() {
  if (lastFocusSubId) {
    try {
      subs.remove(lastFocusSubId);
    } catch (e) {
      /* ignore */
    }
    lastFocusSubId = null;
  }
  lastFocusPrompt = null;
}

/**
 * @param {object} o
 *   text, style:'hei'|'song', life（毫秒；不传/0 → 用 STYLES 默认 hei 1.8s / song 3.6s）,
 *   screenPos:{x,y}, worldPos:[x,y,z], id（同 id 替换旧行）, delay（秒，负数=从动画中段开始）,
 *   tone:'light'|'dark'|'auto'（默认走 luma 采样，act1 亮 → 深字，act2/3 暗 → 浅字）,
 *   overrides（覆盖 STYLES 字段；hei 强制 render:'alpha'）
 */
function subtitle({ style = 'hei', text = '', life = 0, screenPos = null, worldPos = null, id = null, delay = 0, overrides = null, tone = null } = {}) {
  if (!text) return null;
  const isSong = style === 'song';
  const ov = isSong ? overrides || null : { render: 'alpha', ...(overrides || {}) };
  const common = {
    text,
    style: isSong ? 'song' : 'hei',
    life: life > 0 ? life / 1000 : 0, // 0 = core 用风格默认（hei 1.8 / song 3.6）
    id: id == null ? null : String(id),
    delay,
    tone: tone || null,
    overrides: ov,
  };
  if (screenPos && Number.isFinite(screenPos.x) && Number.isFinite(screenPos.y)) {
    return subs.emit({ ...common, screen: { x: screenPos.x, y: screenPos.y } });
  }
  if (Array.isArray(worldPos) && worldPos.length === 3) {
    return subs.emit({ ...common, anchor: { x: worldPos[0], y: worldPos[1], z: worldPos[2] } });
  }
  return subs.emit({ ...common, screen: { x: window.innerWidth / 2, y: window.innerHeight * 0.58 } });
}

/** 切幕/结束时清空字幕（通常有 wash 纯色掩护，不必手动清） */
function clearSubtitles() {
  subs.clear();
  lastFocusSubId = null;
  lastFocusPrompt = null;
}

function emitFocusPrompt({ delay = 0 } = {}) {
  if (!lastAct2Focus || !lastAct2Focus.id) return;
  // 只显示场景给的人类可读 label；空 label 不弹字幕。禁止回退到 id——
  // id 是内部标识（如 npc_walk_01），绝不能出现在用户画面/截图里。
  const text = (lastAct2Focus.label || '').trim();
  if (!text) return;
  const a = interact ? interact.anchor(lastAct2Focus.id) : null;
  // 贴在物件的**下方**（act2 的 anchors() 会带 screenBox）；没有 screenBox（第一幕 / 第三幕）
  // 就退回旧口径"锚点上方 30 px"。
  // 2026-11-22：第二幕导演要"提示统一放在交互物下方"，场景自带的 #prompt 已经这么做了，
  // 外壳这条字幕也跟上，两处显示才一致。
  const box = a && a.screenBox;
  const yDown = box && box.visible ? box.y1 + 18 : (a ? a.y + 34 : null);
  const screenPos = a ? { x: a.x, y: Math.min(window.innerHeight - 26, yDown) } : null;
  lastFocusSubId = `act2-focus-${lastAct2Focus.id}`;
  lastFocusPrompt = { id: lastFocusSubId, text, screenPos, lifeMs: 3600 };
  subtitle({
    style: 'song',
    text: lastFocusPrompt.text,
    life: lastFocusPrompt.lifeMs,
    screenPos,
    id: lastFocusSubId,
    delay,
    tone: 'light',
    overrides: FOCUS_PROMPT_OVERRIDES,
  });
}

/** 焦点不离开时续帧（同一张表/同一套曲线，delay 从动画中段接上，保持提示常显） */
function refreshFocusPrompt() {
  if (!lastAct2Focus || !lastAct2Focus.id || !lastFocusSubId) return;
  const line = subs.lines.find((L) => L.id === lastFocusSubId);
  if (!line) {
    emitFocusPrompt();
    return;
  }
  if (line.age > line.life * 0.55) {
    emitFocusPrompt({ delay: -(line.life * 0.55) });
  }
}

// ---------------------------------------------------------------------------
// 消息协议（契约 §4）—— 三幕接上后零改动
// ---------------------------------------------------------------------------
let seq = 0;
let pendingSceneTransition = null; // 转场忙时排队的场景 transition
let pendingSceneEnd = false; // 转场忙时排队的场景 end

function envelope(type, payload, act) {
  return { v: 1, type, act: act || state.current, seq: ++seq, payload: payload || {} };
}

function send(actId, type, payload) {
  const entry = entries.get(actId);
  if (!entry || entry._destroyed) return false;
  try {
    entry.iframe.contentWindow.postMessage(envelope(type, payload, actId), '*');
    return true;
  } catch (e) {
    return false;
  }
}

function findEntryBySource(source) {
  for (const e of entries.values()) {
    try {
      if (e.iframe.contentWindow === source) return e;
    } catch (err) {
      /* ignore */
    }
  }
  return null;
}

/**
 * 执行场景请求的转场（contract §4）。
 * 关键行为：go() 的 wash.next 会 await 目标幕 ready，所以**黑场自动延长**——
 * 期间 wash 保持全实，目标幕的加载 UI 被纯色盖住，绝不会出现加载条（契约 §5）。
 * 超过 READY_SOFT_MS 只打日志，继续等。
 */
async function runSceneTransition(fromAct, nextAct, opts) {
  const t0 = performance.now();
  const soft = setTimeout(() => {
    if (state.busy || wash.busy) {
      log(`⚠ ${fromAct}→${nextAct}：黑场已延长 >${READY_SOFT_MS / 1000}s（等 ready；继续纯色，不显示加载条）`);
    }
  }, READY_SOFT_MS);
  try {
    const ok = await go(nextAct, opts);
    log(`剧情转场 ${fromAct}→${nextAct} ${ok ? '完成' : '被忽略'}（含黑场等待 ${Math.round(performance.now() - t0)}ms）`);
  } finally {
    clearTimeout(soft);
  }
}

/** 转场/演示结束后，把排队中的场景消息补执行 */
function flushPendingScene() {
  if (pendingSceneTransition) {
    const job = pendingSceneTransition;
    pendingSceneTransition = null;
    setTimeout(() => runSceneTransition(job.from, job.next, job.opts), 0);
    return;
  }
  if (pendingSceneEnd) {
    pendingSceneEnd = false;
    setTimeout(() => endShow(), 0);
  }
}

window.addEventListener('message', (ev) => {
  const data = ev.data;
  if (!data || data.v !== 1 || typeof data.type !== 'string') return;
  const entry = findEntryBySource(ev.source);
  const act = entry ? entry.id : data.act;
  const p = data.payload || {};
  if (entry) entry.msgCount = (entry.msgCount || 0) + 1;

  switch (data.type) {
    case 'ready':
      if (entry) {
        if (!entry.ready) {
          entry.ready = true;
          finishReady(entry, true);
        }
        log(`收到 ${act} ready`);
      }
      break;
    case 'progress':
      if (entry) entry.progress = Number(p.p) || 0;
      break;
    case 'transition': {
      if (!AUTO) {
        log(`[auto=0] 忽略 ${act} 的 transition（${p.to || 'black'} → ${p.next || NEXT[act] || '?'}）`);
        break;
      }
      const next = p.next || NEXT[act];
      if (!next || !ACTS[next]) {
        log(`transition：未知目标幕 ${String(p.next)}，忽略`);
        break;
      }
      const opts = {
        to: p.to || 'black',
        duration: normMs(p.duration, 900),
        hold: normMs(p.hold, 0),
        outDuration: p.outDuration == null ? null : normMs(p.outDuration, null),
      };
      sceneStats.transitions++;
      const busyNow = state.busy || wash.busy || state.demoBusy;
      sceneStats.lastTransition = {
        from: act,
        next,
        to: opts.to,
        duration: opts.duration,
        hold: opts.hold,
        queued: !!busyNow,
        t: Date.now(),
      };
      if (busyNow) {
        pendingSceneTransition = { from: act, next, opts };
        log(`收到 ${act} transition → ${next}；当前忙，排队等本轮结束`);
        break;
      }
      runSceneTransition(act, next, opts);
      break;
    }
    case 'subtitle':
      subtitle(p);
      break;
    case 'photo':
      // act2 相机页把照片交给外壳，转幕时再由外壳转给 act3（跨幕中转）
      storePhoto(p, act);
      break;
    case 'audio':
      // 契约 §8 骨架：场景只能通过消息请求播放，外壳持唯一 AudioContext/总线
      audio.handle(p).catch((e) => console.warn('[audio] handle 失败', e));
      break;
    case 'orb:spawn':
      orb.show({
        pos: [p.x ?? window.innerWidth / 2, p.y ?? window.innerHeight / 2],
        space: p.space || 'screen',
        scale: p.scale || 1,
      });
      break;
    case 'orb:flyTo':
      orb.flyTo([p.x, p.y], { duration: p.duration ?? 1600, ease: p.ease, arc: p.arc });
      break;
    case 'orb:attach':
      attachOrb(p.id, { duration: p.duration ?? 900 });
      break;
    case 'orb:hide':
      // 场景要求收起光球（第三幕结尾等）；比 flyTo 飞出画面更干净
      orb.hide();
      log(`收到 ${act} orb:hide → 光球收起`);
      break;
    case 'orb:project':
      // 场景每帧回报光球屏幕坐标（当光球挂在场景内时）
      if (Number.isFinite(p.x) && Number.isFinite(p.y)) orb.moveTo(p.x, p.y);
      break;
    case 'input':
      cursor.setLocked(!!p.locked);
      break;
    case 'cursor':
      // HANDHELD（玩手机）时隐藏全局环，避免"屏幕内一个环 + 窗口里另一个环"
      cursor.setEnabled(typeof p.visible === 'boolean' ? p.visible : true);
      log(`[cursor] ${act} → ${cursor.enabled ? '显示全局环' : '隐藏全局环（HANDHELD）'}`);
      updateHud();
      break;
    case 'end':
      if (entry) entry.ended = true;
      if (!AUTO) {
        log(`[auto=0] 忽略 ${act} 的 end`);
        break;
      }
      sceneStats.ends++;
      sceneStats.lastEndAt = Date.now();
      if (state.busy || wash.busy || state.demoBusy) {
        pendingSceneEnd = true;
        log('收到 end；当前忙，排队等本轮结束');
        break;
      }
      log(`${act} 报告结束 → 黑场`);
      endShow();
      break;
    default:
      /* 未知消息忽略 */
      break;
  }
});

// ---------------------------------------------------------------------------
// 开发控制台
// ---------------------------------------------------------------------------
function updateHud() {
  if (!devstate) return;
  const lines = [];
  lines.push(`幕      ${state.current || '—'}${state.busy ? ' （转场中）' : ''}${state.demoBusy ? '  demo' : ''}`);
  lines.push(`mode    ${AUTO ? 'auto=1 · 场景消息驱动' : 'auto=0 · 脚本/dev 控制'}`);
  lines.push(`wash    ${wash.opacity.toFixed(2)}  ${wash.busy ? wash.phase : 'idle'}  ${wash.color}`);
  const loaded = [...entries.values()].map((e) => {
    const tag = e._destroyed ? 'dead' : e.ready ? 'ready' : e._readyResolved ? 'timeout' : 'loading';
    return `${e.id}:${tag}`;
  });
  lines.push(`iframe  ${loaded.length ? loaded.join('  ') : '—'}`);
  lines.push(`orb     ${orb.visible ? 'on' : 'off'}  alpha ${orb.alpha.toFixed(2)}  ${orb.attached ? 'attach:' + orb.attached : 'free'}`);
  lines.push(`cursor  ${cursor.enabled ? 'ring' : 'off'}  ${cursor.locked ? 'locked' : 'free'}`);
  lines.push(`ctxlost ${contextLoss.total} (restored ${contextLoss.restored})`);
  const aud = audio.state();
  lines.push(`audio   ${aud.running ? 'on' : aud.unlocked ? 'suspended' : '—'}  act=${aud.act || '-'}  nodes=${aud.active.length}`);
  const tot = (preloadStats.hits || 0) + (preloadStats.misses || 0);
  lines.push(`preload hits ${preloadStats.hits || 0}/${tot}  last=${preloadStats.last ? (preloadStats.last.hit ? 'hit' : 'miss') + '/' + preloadStats.last.waitMs + 'ms' : '—'}`);
  const is = interact ? interact.state() : null;
  lines.push(`interact ${is ? (is.ready ? 'ready' : is.timedOut ? 'timeout' : 'wait') + ' ids=[' + is.ids.join(',') + '] hl=[' + is.highlighted.join(',') + ']' : '—'}`);
  devstate.textContent = lines.join('\n');
  if (devbtn) devbtn.textContent = `DEV · ${state.current || '—'}`;
  if (fatal) fatal.style.display = 'none';
}

function setDevOpen(open) {
  if (!devpanel) return;
  devpanel.classList.toggle('open', !!open);
  if (devbtn) devbtn.classList.toggle('active', !!open);
}

async function handleAction(action, btn) {
  const act = btn && btn.dataset ? btn.dataset.act : null;
  const to = btn && btn.dataset ? btn.dataset.to || 'black' : 'black';
  try {
    switch (action) {
      case 'start':
        await start();
        break;
      case 'go':
        await go(act, { to, duration: 900, hold: 150 });
        break;
      case 'flash':
        await flash(to, { duration: 900, hold: 450 });
        break;
      case 'end':
        await endShow();
        break;
      case 'orb':
        await orbDemo();
        break;
      case 'orbAcross':
        await orbAcrossDemo();
        break;
      case 'orbPulse':
        orb.pulse(1.6);
        break;
      case 'orbHide':
        orb.hide();
        break;
      case 'cursor':
        toggleCursor();
        break;
      case 'act1enter':
        clickAct1Enter();
        break;
      case 'reload':
        location.reload();
        break;
      case 'subtitle':
        subtitle({ style: 'hei', text: '白色 outline + 微弱闪烁 = 可点击', life: 2200, screenPos: { x: window.innerWidth / 2, y: window.innerHeight * 0.4 } });
        break;
      case 'audioBed':
        await audio.unlock();
        audio.sceneEnter(state.current || 'act1');
        break;
      case 'audioUI':
        await audio.unlock();
        audio.play({ bus: 'ui', id: 'ui_ring', gain: 0.8, fade: 10 });
        break;
      case 'audioSfx':
        await audio.unlock();
        audio.play({ bus: 'sfx', id: 'whoosh_white', gain: 0.85, fade: 60 });
        break;
      case 'audioStop':
        audio.stopAll(300);
        if (state.current) audio.sceneExit(state.current, { fade: 300 });
        break;
      case 'audioMute':
        audio.mute(!audio.muted);
        break;
      case 'orbAttach':
        await attachOrb((btn && btn.dataset && btn.dataset.id) || 'bowl', { duration: 700 });
        break;
      case 'orbDetach':
        detachOrb();
        break;
      default:
        break;
    }
  } catch (e) {
    console.error('[shell] 操作失败', action, e);
    log(`操作失败 ${action}: ${e && e.message ? e.message : e}`);
  }
}

function toggleCursor() {
  const on = !cursor.enabled;
  cursor.setEnabled(on);
  for (const e of entries.values()) {
    if (e.cursorStyle) e.cursorStyle.disabled = !on;
  }
  document.body.classList.toggle('ring-off', !on);
  log(`圆环光标 ${on ? '开' : '关'}（关时恢复场景自带光标）`);
}

function clickAct1Enter() {
  const e = entries.get('act1');
  if (!e) {
    log('act1 还没加载');
    return false;
  }
  try {
    const btn = e.iframe.contentDocument.getElementById('enterBtn');
    if (btn) {
      btn.click();
      log('已替 act1 点「点击进入」（非用户手势 → 指针锁可能被浏览器拒绝，属预期；画面会继续）');
      return true;
    }
  } catch (err) {
    console.error(err);
  }
  log('act1 里没找到 #enterBtn');
  return false;
}

/**
 * U8：隐藏 act1 自带起始层。必须尽早注入（iframe load 时），
 * 否则 act1 的 #start.show 会在 1.4s 淡入，而外壳起始页还要 0.9s 才消失 → 双层。
 * display:none + visibility/opacity 一起压，防止 act1 后续样式把层重新显示。
 */
function hideAct1StartOverlay(entry) {
  if (!entry || entry._destroyed) return false;
  try {
    const doc = entry.iframe.contentDocument;
    if (!doc || !doc.head) return false;
    if (!doc.getElementById('shell-hide-act1-start')) {
      const st = doc.createElement('style');
      st.id = 'shell-hide-act1-start';
      st.textContent =
        '#start{display:none!important;visibility:hidden!important;opacity:0!important;pointer-events:none!important}';
      doc.head.appendChild(st);
    }
    return true;
  } catch (err) {
    console.warn('[shell] hideAct1StartOverlay 失败', err);
    return false;
  }
}

/**
 * 启动层唯一化：外壳模式下 act1 自己的「点击进入」不显示、不接指针，
 * 由外壳「进入」这一次真实点击直接开始第一幕（用户只需点一次）。
 * 保留程序化 click 以触发现有 UI.start/beginIntro；指针锁随后可由用户在画面里点一下恢复。
 */
function autoStartAct1() {
  const e = entries.get('act1');
  if (!e || e._destroyed) return false;
  try {
    const doc = e.iframe.contentDocument;
    if (!doc) return false;
    hideAct1StartOverlay(e);
    const btn = doc.getElementById('enterBtn');
    if (btn && !btn.disabled) {
      btn.click();
      log('外壳统一启动：已隐藏 act1 起始层并替用户开始');
      return true;
    }
  } catch (err) {
    console.warn('[shell] autoStartAct1 失败', err);
  }
  return false;
}

function wireDev() {
  if (!DEV) return;
  document.body.classList.add('dev');
  setDevOpen(true);
  devbtn && devbtn.addEventListener('click', () => setDevOpen(!devpanel.classList.contains('open')));
  const close = $('#devClose');
  close && close.addEventListener('click', () => setDevOpen(false));
  for (const btn of document.querySelectorAll('#devpanel [data-action]')) {
    btn.addEventListener('click', () => handleAction(btn.dataset.action, btn));
  }
  const rel = $('#devReload');
  rel && rel.addEventListener('click', () => location.reload());
  window.addEventListener('keydown', (e) => {
    if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    switch (e.code) {
      case 'Digit1':
        go('act1', { to: 'black', duration: 900, hold: 150 });
        break;
      case 'Digit2':
        go('act2', { to: 'black', duration: 900, hold: 150 });
        break;
      case 'Digit3':
        go('act3', { to: 'white', duration: 900, hold: 150 });
        break;
      case 'KeyB':
        flash('black');
        break;
      case 'KeyW':
        flash('white');
        break;
      case 'KeyO':
        orbDemo();
        break;
      case 'KeyP':
        orbAcrossDemo();
        break;
      case 'KeyC':
        toggleCursor();
        break;
      case 'Backquote':
        setDevOpen(!devpanel.classList.contains('open'));
        break;
      default:
        break;
    }
  });
}

// ---------------------------------------------------------------------------
// 唯一的 rAF（契约 §2.5）
// ---------------------------------------------------------------------------
let last = performance.now();
let fpsFrames = 0;
let fpsAcc = 0;
let fps = 0;
let hudTick = 0;

function tick(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;

  wash.update(now);
  orb.update(dt);
  orb.render();
  cursor.tick();
  subs.update(dt);
  refreshFocusPrompt();
  audio.tick(now);

  fpsFrames++;
  fpsAcc += dt;
  hudTick += dt;
  if (fpsAcc >= 0.5) {
    fps = fpsFrames / fpsAcc;
    fpsFrames = 0;
    fpsAcc = 0;
  }
  if (hudTick >= 0.5) {
    hudTick = 0;
    updateHud();
    if (devstate && fps) {
      /* fps 由状态行外单独显示，见 devbtn */
    }
  }
  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------------------
// 启动
// ---------------------------------------------------------------------------
enterBtn && enterBtn.addEventListener('click', start);
// 任意用户手势兜底解锁 AudioContext（起始页之外，比如直接在场景里点）
function unlockAudioFromGesture() {
  if (audio.running) {
    if (state.current && audio.act !== state.current) audio.sceneEnter(state.current);
    return;
  }
  audio.unlock().then((ok) => {
    if (ok && state.current && audio.act !== state.current) audio.sceneEnter(state.current);
  }).catch(() => {});
}
window.addEventListener('pointerdown', unlockAudioFromGesture, { passive: true });
// 全局 UI 点击：圆环"嗒"一声（真实素材 ui_ring；音频未解锁时静默）
window.addEventListener('pointerdown', () => {
  if (!audio.running) return;
  audio.play({ bus: 'ui', id: 'ui_ring', gain: 0.45, fade: 15 });
}, { passive: true });
window.addEventListener('keydown', unlockAudioFromGesture);
window.addEventListener('resize', () => {
  orb.resize();
  if (cursor.locked) cursor.move(window.innerWidth / 2, window.innerHeight / 2);
  updateHud();
});

// ?autostart=1：跳过外壳起始页（截图/自动化用；场景自己的"点击进入"仍然需要一次真实点击）
if (params.get('autostart') === '1') {
  setTimeout(() => start(), 0);
}
if (params.get('dev') !== '1' && params.has('dev') === false) {
  // 默认不给 dev 按钮添乱
}

wireDev();
requestAnimationFrame(tick);
updateHud();
log('shell 已启动（' + (DEV ? 'dev 模式' : '正常模式') + '）');

// 暴露给自动化 / 开发控制台
const Shell = {
  version: '0.1.0',
  ACTS,
  ORDER,
  NEXT,
  FORWARD_KEYS,
  AUTO,
  READY_SOFT_MS,
  withSceneParams,
  wash,
  orb,
  cursor,
  audio,
  state,
  entries,
  contextLoss,
  sceneStats,
  preloadStats,
  load,
  activate,
  deactivate,
  destroy,
  go,
  flash,
  start,
  endShow,
  orbDemo,
  orbAcrossDemo,
  attachOrb,
  detachOrb,
  getInteract: () => interact,
  audioBus: audio,
  playAudio: (id, opts = {}) => audio.play({ bus: opts.bus || 'sfx', id, gain: opts.gain ?? 1, fade: opts.fade ?? 0, loop: opts.loop }),
  cameraUI,
  requestCameraShutter,
  getPhoto: () => scenePhoto,
  setPhoto: (p) => storePhoto(p, p && p.from ? p.from : 'external'),
  photoStats,
  subs,
  subtitleCoreVersion: CORE_VERSION,
  subtitleStyles: STYLES,
  clearFocusSubtitle,
  clearSubtitles,
  subtitle,
  send,
  clickAct1Enter,
  toggleCursor,
  log,
  /** 调试读数 */
  snapshot() {
    return {
      current: state.current,
      ended: state.ended,
      busy: state.busy,
      demoBusy: state.demoBusy,
      auto: AUTO,
      readySoftMs: READY_SOFT_MS,
      pendingScene: { transition: pendingSceneTransition ? pendingSceneTransition.next : null, end: pendingSceneEnd },
      wash: { opacity: wash.opacity, busy: wash.busy, phase: wash.phase, color: wash.color },
      orb: { visible: orb.visible, alpha: orb.alpha, x: orb.x, y: orb.y, attached: orb.attached, demoRunning: !!orb._demoRunning, scale: orb.scale, pulse: orb.pulseEnergy, flying: !!orb._flight },
      cursor: { enabled: cursor.enabled, locked: cursor.locked, x: cursor.x, y: cursor.y },
      entries: [...entries.values()].map((e) => ({
        id: e.id,
        ready: e.ready,
        timedOut: e.timedOut,
        ended: e.ended,
        error: e.error,
        opacity: e.iframe ? e.iframe.style.opacity : '',
      })),
      // 验收：加载→activate 期间这里必须是 total=0
      contextLoss: {
        total: contextLoss.total,
        restored: contextLoss.restored,
        byAct: { ...contextLoss.byAct },
        events: contextLoss.events.slice(-12),
      },
      // 剧情消息：transitions>0 且 lastTransition 有值 = 转场由场景推动（不是测试脚本调 Shell.go）
      sceneStats: { ...sceneStats },
      // 契约 §8 骨架：唯一 AudioContext + 四条总线
      audio: audio.state(),
      // 契约 §5 预载：转场时目标幕是否已 ready（hitRate 给报告用）
      preload: {
        attempts: preloadStats.attempts,
        hits: preloadStats.hits,
        misses: preloadStats.misses,
        transitions: preloadStats.transitions || 0,
        hitRate:
          (preloadStats.hits || 0) + (preloadStats.misses || 0) > 0
            ? +((preloadStats.hits || 0) / ((preloadStats.hits || 0) + (preloadStats.misses || 0))).toFixed(3)
            : null,
        next: NEXT[state.current] ? preloadStats[NEXT[state.current]] || null : null,
        last: preloadStats.last,
        notReady: { ...preloadStats.notReady },
      },
      // 第二幕交互桥（window.__interact）：anchors/高亮/focus
      interact: interact ? interact.state() : null,
      act2Focus: lastAct2Focus,
      // 字幕：与第一幕共用 shared/subtitle-core.js（便于验收两套同源）
      subtitles: { coreVersion: CORE_VERSION, count: subs.count, styles: Object.keys(STYLES), lastFocusSubId },
      // 相机页（act2）/照片跨幕中转
      camera: { ...cameraState, ui: cameraUI ? cameraUI.state() : null },
      photo: { received: photoStats.received, forwarded: photoStats.forwarded, has: !!scenePhoto, from: scenePhotoFrom, last: photoStats.last },
      // 当前幕实际加载的 URL（带透传参数），方便确认 A/B 参数生效
      sceneUrls: Object.fromEntries([...entries.values()].map((e) => [e.id, e.iframe ? e.iframe.getAttribute('src') : ''])),
      fps,
    };
  },
};
window.Shell = Shell;
