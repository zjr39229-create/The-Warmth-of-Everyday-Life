// 第三幕 · 市井烟火 —— 主接线：加载 → 机位/演员 → 外壳协议 → 分镜时间轴 → 渲染循环。
// 选型：裸 WebGL2（无 three）。点云 137 万点 + 手机点云 + 全屏后期（DOF/bloom/分级/光柱）。
import { makeGL, FBO, program, uniforms, fullscreenTriVAO, drawFullscreen, unbind } from './gfx/gl.js';
import { Camera, horizontalFwd } from './core/camera.js';
import { CAM, LOOK, GFX, TIME, DEBUG, EASE, META, PHONE, PHOTO } from './core/params.js';
import { Tweens, damp, clamp, clamp01, lerp } from './core/tween.js';
import { emit, on, AUDIO } from './core/bus.js';
import * as msg from './core/msg.js';
import { PointCloud, decodePoints } from './gfx/points.js';
import { Sky } from './gfx/sky.js';
import { Post } from './gfx/post.js';
import { PhoneScreen } from './gfx/screen.js';
import { Phone, SCREEN } from './scene/phone.js';
import { LightShafts } from './scene/lightshafts.js';
import { Bubbles } from './ui/bubbles.js';
import { ReplyBar } from './ui/input.js';
import { Title } from './ui/title.js';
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
  phoneDrop: 0,
  phoneDissolve: 0,
};

const tweens = new Tweens();
let gl, caps, triVAO, post, sky, shafts, sceneCloud, phone, phoneScreen, bubbles, replybar, titleUi, hud;
let camera;
let running = false;
let rafId = 0;
let lastNow = 0;
let simTime = 0;

// ---------------------------------------------------------------- 载入
function loadPoints(url) {
  return fetch(url, { cache: 'force-cache' }).then(async (res) => {
    if (!res.ok) throw new Error('points.bin HTTP ' + res.status);
    const total = Number(res.headers.get('content-length')) || 0;
    if (!res.body || !res.body.getReader) {
      const buf = await res.arrayBuffer();
      msg.sendProgress(1);
      return buf;
    }
    const reader = res.body.getReader();
    const chunks = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      if (total) msg.sendProgress(Math.min(0.99, (got / total) * 0.99));
    }
    const out = new Uint8Array(got);
    let o = 0;
    for (const c of chunks) { out.set(c, o); o += c.length; }
    return out.buffer;
  });
}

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

// ---------------------------------------------------------------- 分镜
function schedule(when, fn) {
  state.events.push({ when, fn, done: false });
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
  ch.dofStrength = GFX.dofStrength * 1.05;
  ch.maxCoc = GFX.dofMaxCoc * 1.15;
  ch.exposure = LOOK.exposure * 0.985;
  ch.bright = 0.62;
  ch.screenOp = 1;
  ch.bubbleOp = 1;
  ch.parYaw = 0;
  ch.parPitch = 0;
  ch.phoneDrop = 0;
  ch.phoneDissolve = 0;
  phone.drop = 0;
  phone.dissolve = 0;
  tweens.clear();
  tweens.add(ch, 'bright', 1.0, 0.5, EASE.outCubic);
  emit(AUDIO.ENTER, {});
  schedule(TIME.enter, showBubble1);
  schedule(TIME.msg2, showBubble2);
  schedule(TIME.input, showReply);
  if (!running) startLoop();
}

function showBubble1() {
  state.phase = 'messages';
  if (phoneScreen) phoneScreen.chatShow(b1, true);
  emit(AUDIO.BUBBLE, { index: 1 });
}
function showBubble2() {
  if (phoneScreen) phoneScreen.chatShow(b2, true);
  phone.shake = 1.0;
  emit(AUDIO.BUZZ, {});
  emit(AUDIO.BUBBLE, { index: 2 });
}

function showReply() {
  state.phase = 'typing';
  state.typingAt = state.t;
  replybar.show();
  if (phoneScreen) { phoneScreen.showKeyboard(true); phoneScreen.setKeyboardText(''); }
}

function doSend(text) {
  if (state.sentText !== null) return;
  state.sentText = text;
  state.phase = 'sent';
  replybar.hide();
  if (phoneScreen) phoneScreen.showKeyboard(false);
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
  schedule(state.t + 0.30, () => phoneScreen && phoneScreen.chatShow(dots, true));
  schedule(state.t + TIME.replyDelay, showFriendReply);
  schedule(state.t + TIME.tapDelay, showTapPrompt);
}

function showFriendReply() {
  if (phoneScreen) phoneScreen.chatSetText(dots, TEXT.friend3);
  else bubbles.setText(dots, TEXT.friend3);
  phone.shake = 0.85;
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
  if (phoneScreen) phoneScreen.showKeyboard(false);
  $('tapHint').classList.remove('on');
  emit(AUDIO.PHONE_DOWN, {});
  state.events = state.events.filter((e) => !e.done);
  // 抬头 + 对焦拉开
  tweens.add(ch, 'pitch', CAM.pitch, TIME.raiseDur, EASE.inOutCubic);
  tweens.add(ch, 'focus', GFX.focusStreet, TIME.raiseDur * 1.1, EASE.inOutCubic);
  tweens.add(ch, 'dofStrength', 0.0015, TIME.raiseDur * 0.9, EASE.inOutCubic);
  tweens.add(ch, 'maxCoc', 0.0022, TIME.raiseDur * 0.9, EASE.inOutCubic);
  tweens.add(ch, 'exposure', LOOK.exposure * 1.045, TIME.raiseDur, EASE.outCubic);
  tweens.add(ch, 'bubbleOp', 0, 0.9, EASE.outCubic);
  tweens.add(ch, 'screenOp', 0, 0.42, EASE.inCubic);
  tweens.add(ch, 'bright', 0.18, 0.35, EASE.inCubic);
  tweens.add(phone, 'drop', 1.0, 1.0, EASE.inCubic);
  schedule(state.t + 0.15, () => tweens.add(phone, 'dissolve', 1.0, 1.5, EASE.outCubic));
  schedule(state.t + 0.6, () => { if (phoneScreen) phoneScreen.chatHideAll(); else if (bubbles) bubbles.hideAll(); });
  schedule(state.t + TIME.orbDelay, spawnOrb);
  schedule(state.t + TIME.titleDelay, showTitle);
  schedule(state.t + TIME.titleDelay + 2.2 * TIME.orbHideAt, hideOrb);
  schedule(state.t + TIME.endDelay, endShow);
}

function spawnOrb() {
  state.orb = { t0: state.t, ...anchors };
  const p0 = camera.project(anchors.orbFrom, state.css[0], state.css[1]);
  if (!p0.behind) msg.sendOrbSpawn(p0.x, p0.y);
  emit(AUDIO.ORB, {});
}

function updateOrb() {
  if (!state.orb || state.orbHidden) return;
  const u = clamp01((state.t - state.orb.t0) / TIME.orbDur);
  const e = EASE.inOutSine(u);
  const p = bezier(state.orb.orbFrom, state.orb.orbCtrl, state.orb.orbTo, e);
  const pr = camera.project(p, state.css[0], state.css[1]);
  if (!pr.behind) msg.sendOrbProject(pr.x, pr.y);
}

function hideOrb() {
  if (state.orbHidden) return;
  state.orbHidden = true;
  // 兜底：先飞出画面（老外壳没有 orb:hide 时也不会留在画面上），再请求淡出
  msg.sendOrbFlyTo(state.css[0] * 1.35, state.css[1] * 0.30, 700, { arc: 0.08 });
  setTimeout(() => msg.sendOrbHide(), 160);
}

function showTitle() {
  if (state.phase === 'title') return;
  state.phase = 'title';
  // 世界先整体压暗（0.5s，与标题同步）：走 post exposure，而不是只降手机屏亮度
  tweens.add(ch, 'exposure', LOOK.exposure * 1.045 * 0.72, 0.5, EASE.outCubic);
  titleUi.show();
}

function endShow() {
  if (state.ended) return;
  state.ended = true;
  state.phase = 'end';
  // 标题段结束：场景亮度慢速恢复（1.1s，比出现慢）
  tweens.add(ch, 'exposure', LOOK.exposure * 1.045, 1.1, EASE.outCubic);
  msg.sendEnd();
}

// ---------------------------------------------------------------- 主循环
function step(dt) {
  if (state.paused) return;
  const d = dt * TIME.speed;
  state.t += d;
  tweens.update(d);
  // 粒子散开期间把对焦拉回近处：否则 DOF 会把散开的点糊成一块半透明卡片
  if (phone && phone.dissolve > 0.02 && phone.dissolve < 0.98) {
    ch.focus = Math.max(0.32, Math.min(ch.focus, 0.55));
    ch.dofStrength = Math.min(ch.dofStrength, 0.0015);   // 关掉近景 DOF，否则机身深度突变会糊成一块矩形
  }
  runEvents();
  phone.update(d, state.t);
  updateOrb();
  updateCamera(d);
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
  if (state.phase === 'title' || state.phase === 'end') {
    const tx = (mouse.x / Math.max(1, state.css[0]) - 0.5) * 2;
    const ty = (mouse.y / Math.max(1, state.css[1]) - 0.5) * 2;
    ch.parYaw = damp(ch.parYaw, clamp(tx, -1, 1) * CAM.parallaxYaw, 3.2, dt);
    ch.parPitch = damp(ch.parPitch, clamp(-ty, -1, 1) * CAM.parallaxPitch, 3.0, dt);
  } else {
    ch.parYaw = damp(ch.parYaw, 0, 5, dt);
    ch.parPitch = damp(ch.parPitch, 0, 5, dt);
  }
  // 持机微晃（只有低头阶段）
  const phoneish = ['entering', 'messages', 'typing', 'sent', 'tap'].includes(state.phase);
  const swayYaw = phoneish ? Math.sin(state.t * 0.43) * 0.10 : 0;
  const swayPitch = phoneish ? Math.sin(state.t * 0.61 + 1.2) * 0.14 : 0;
  setCamera();
  camera.eyeTransition(META.pos[1], CAM.eyeH, state.t);   // 0.6s 拾起→站起（?eyeh=0 自动跳过）
  camera.yaw += swayYaw;
  camera.pitch += swayPitch;
}

function updateDOM() {
  const [W, H] = state.css;
  // 手机屏内键盘：文字与输入框同步（物理键盘 / IME / 屏幕点按同一真相）
  if (phoneScreen && state.phase === 'typing') {
    phoneScreen.setKeyboardText($('reply').value);
  }
  if (phoneScreen) {
    // 溶解一开始就淡出屏幕 DOM（否则会读成"半透明卡片"，盖住粒子散开）
    const dis = phone.dissolve || 0;
    const screenFade = Math.max(0, 1 - dis * 12);
    if (!GFX.phoneOn || !GFX.screenOn || ch.screenOp * screenFade <= 0.01 || dis > 0.08) phoneScreen.hide();
    else {
      phoneScreen.brightness = Math.min(1.18, ch.bright * 1.10);
      phoneScreen.opacity = ch.screenOp;
      phoneScreen.update(camera, W, H, phone.model);
      phoneScreen.setBodyOpacity(Math.max(0, 1 - phone.dissolve * 5.5));
    }
  }
  if (bubbles) bubbles.update(W, H, state.t, ch.bubbleOp);   // 已不使用（消息在手机屏内）
  if (replybar) replybar.update(W, H);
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
  const raysAllowed = postOn && LOOK.raysOn && (state.phase === 'raise' || state.phase === 'title' || state.phase === 'end');
  if (raysAllowed) {
    raysTex = shafts.render(camera, W, H, time, LOOK.rayAmount);
  }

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
  const pass = {
    camera, W, H, time, dpr: state.dpr, sizeMul: 1.12, fogOn: LOOK.fogOn, look: LOOK,
    drift: 1.0, wind: 1.5,
  };
  if (GFX.sceneOn) sceneCloud.draw(pass);
  // 手机点云
  if (GFX.phoneOn && phone.dissolve < 1) phone.draw(pass);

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

// ---------------------------------------------------------------- 视差鼠标
const mouse = { x: 1280 / 2, y: 720 / 2 };
window.addEventListener('mousemove', (e) => {
  mouse.x = e.clientX;
  mouse.y = e.clientY;
});

// 点击放下手机 / 点击聚焦输入框
window.addEventListener('pointerdown', (e) => {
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

async function boot() {
  const { gl: g, caps: c } = makeGL(canvas);
  gl = g; caps = c;
  triVAO = fullscreenTriVAO(gl);
  post = new Post(gl, triVAO, caps);
  sky = new Sky(gl, triVAO);
  shafts = new LightShafts(gl, triVAO, caps);
  sky.setPalette(LOOK.grade === 'day' ? 'day' : LOOK.grade === 'dusk' ? 'dusk' : LOOK.grade === 'paledusk' ? 'paledusk' : 'pale');

  camera = new Camera();
  const fwdH = horizontalFwd(META.yaw);
  entryPos = [
    META.pos[0] + fwdH[0] * CAM.forward,
    META.pos[1] + CAM.eyeH,   // eyeH default 0; ?eyeh=1.328 for A/B only
    META.pos[2] + fwdH[2] * CAM.forward,
  ];
  baseYaw = META.yaw + CAM.yawOffset;
  setCamera();

  resize(true);
  msg.onMessage(handleMessage);
  msg.installDebug();

  const buf = await loadPoints('./points.bin');
  const dec = decodePoints(buf);
  sceneCloud = new PointCloud(gl, { buffer: dec.buffer, count: dec.count });
  state.assetBytes = buf.byteLength;

  phone = new Phone(gl, camera, { dist: PHONE.dist, low: PHONE.low, tilt: PHONE.tilt, style: PHONE.style, dim: PHONE.dim, density: PHONE.density, rimSize: PHONE.rimSize, rimGain: PHONE.rimGain });
  phoneScreen = new PhoneScreen(elUi, { w: SCREEN.w, h: SCREEN.h });
  phoneScreen.setGrade(PHOTO.grade);
  phoneScreen.setPhoto('./media/photo-placeholder.jpg');
  phoneScreen.setCaption('刚刚 · 夜市');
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
  phoneScreen.update(camera, state.css[0], state.css[1], phone.model);

  anchors = makeAnchors(phone);
  // 消息必须在手机屏幕里（聊天界面），不再用画面级世界气泡
  b1 = phoneScreen.chatAdd({ text: TEXT.friend1 });
  b2 = phoneScreen.chatAdd({ text: TEXT.friend2 });
  dots = phoneScreen.chatAdd({ typing: true });

  replybar = new ReplyBar({
    el: $('replybar'),
    input: $('reply'),
    hintEl: $('replyHint'),
    camera,
    onSend: doSend,
  });
  replybar.setAnchor(anchors.reply);
  $('replyHint').textContent = TEXT.hint;
  $('reply').placeholder = TEXT.replyPlaceholder;

  titleUi = new Title($('title'));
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
  } else if ((!shell && !DEBUG.preloadParam) || DEBUG.autoplay) {
    setTimeout(() => startShow(), 120);
  } else {
    // iframe 预载：等外壳 activate；先把首帧画好（尺寸为 0 时跳过）
    renderFrame();
  }
  window.addEventListener('resize', () => resize());
}

function advanceTo(target) {
  let guard = 0;
  while (state.t < target && guard++ < 60 * 120) {
    step(1 / 60);
  }
  renderFrame();
}

function handleMessage(type, payload) {
  switch (type) {
    case 'preload':
      break;
    case 'activate':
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
        if (photo) phoneScreen.setPhoto(photo);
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
  enter: 0.55,
  msg1: 1.6,
  msg2: 3.1,
  typing: 3.9,
  sent: 5.2,
  reply: 5.9,
  tap: 6.4,
  raise: 7.4,
  title: 11.2,
  end: 12.0,
};

// 调试接口（截图 / e2e 用）
window.__act3 = {
  get state() { return state; },
  get camera() { return camera; },
  get anchors() { return anchors; },
  get params() { return { CAM, LOOK, GFX, TIME }; },
  advanceTo,
  sendText: (t) => doSend(t),
  click: () => putPhoneDown(),
  setPhoto: (url) => phoneScreen.setPhoto(url),
  jump(name) {
    state.auto = true;
    startShow();
    advanceTo(SHOT_T[name] ?? 1.0);
    stopLoop();
    renderFrame();
  },
  phoneExtent() {
    const f32 = new Float32Array(phone.raw);
    const W = state.css[0], H = state.css[1];
    let minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
    for (let i = 0; i < f32.length; i += 4) {
      const m = phone.model;
      const x = f32[i], y = f32[i+1], z = f32[i+2];
      const wx = m[0]*x + m[4]*y + m[8]*z + m[12];
      const wy = m[1]*x + m[5]*y + m[9]*z + m[13];
      const wz = m[2]*x + m[6]*y + m[10]*z + m[14];
      const pr = camera.project([wx, wy, wz], W, H);
      if (pr.behind) continue;
      if (pr.x < minx) minx = pr.x; if (pr.x > maxx) maxx = pr.x;
      if (pr.y < miny) miny = pr.y; if (pr.y > maxy) maxy = pr.y;
    }
    const corners = [[-1,1,0],[1,1,0],[1,-1,0],[-1,-1,0]].map(([sx,sy]) => {
      const m = phone.model; const x = sx*SCREEN.w/2, y = sy*SCREEN.h/2, z = 0.0006;
      return camera.project([m[0]*x+m[4]*y+m[8]*z+m[12], m[1]*x+m[5]*y+m[9]*z+m[13], m[2]*x+m[6]*y+m[10]*z+m[14]], W, H);
    });
    return { count: phone.rawCount, minx, maxx, miny, maxy, screenCorners: corners.map(c => [Math.round(c.x), Math.round(c.y)]) };
  },
  phoneOutliers(limit = 8) {
    // 找出投影 x 落在屏幕左缘以左超过 18px 的点，打印其本地坐标/尺寸码，定位"轮廓外散点"
    const f32 = new Float32Array(phone.raw);
    const u8 = new Uint8Array(phone.raw);
    const W = state.css[0], H = state.css[1];
    const m = phone.model;
    const out = [];
    for (let i = 0, k = 0; i < f32.length; i += 4, k++) {
      const x = f32[i], y = f32[i+1], z = f32[i+2];
      const pr = camera.project([
        m[0]*x + m[4]*y + m[8]*z + m[12],
        m[1]*x + m[5]*y + m[9]*z + m[13],
        m[2]*x + m[6]*y + m[10]*z + m[14],
      ], W, H);
      if (pr.behind) continue;
      const projSpan = camera.focal(H) * Math.exp(-7.824046 + (u8[k*16+15] & 127) / 126 * 5.703782) / pr.z;
      const half = projSpan * 1.35 * 1.12 * 0.5;
      if (pr.x - half < 500) {
        out.push({ k, local: [x, y, z].map(v => +v.toFixed(4)), screen: [+pr.x.toFixed(1), +pr.y.toFixed(1)], code: u8[k*16+15], half: +half.toFixed(1) });
        if (out.length >= limit) break;
      }
    }
    return { hits: out.length, sample: out };
  },
  phoneStats() {
    return phone.stats(camera, state.size[1], { dpr: state.dpr, sizeMul: phone.style === 'shaded' ? 1.0 : 1.12 });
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























