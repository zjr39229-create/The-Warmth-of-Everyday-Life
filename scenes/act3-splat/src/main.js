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
import { AvenueLight, SUN } from './scene/avenue-light.js';
import { loadAvenue } from './scene/load-avenue.js';
import { Bubbles } from './ui/bubbles.js';
import { ReplyBar } from './ui/input.js';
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
  phoneDrop: 0,
  phoneDissolve: 0,
};

const tweens = new Tweens();
let gl, caps, triVAO, post, sky, shafts, sceneCloud, phone, phoneScreen, bubbles, replybar, titleUi, hud;
let phone3d = null;   // 真模型机身（GLB）；null = 点云兜底
let camera, pendingPhoto, pendingActivation = false;
let running = false;
let rafId = 0;
let lastNow = 0;
let simTime = 0;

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
  ch.phoneDrop = 0;
  ch.phoneDissolve = 0;
  phone.drop = 0;
  phone.dissolve = 0;
  phone.visible = true;
  tweens.clear();
  tweens.add(ch, 'bright', 1.0, 0.5, EASE.outCubic);
  emit(AUDIO.ENTER, {});
  schedule(0.85, () => document.body.classList.remove('white-hold'));
  schedule(0.85 + TIME.enter, () => {
    state.phase = 'notice';
    phoneScreen.notice.hidden = false;
    phone.shake = 0.65;
    emit(AUDIO.BUZZ, {});
    if (state.auto) schedule(state.t + 0.45, openChat);
  });
  if (!running) startLoop();
}

function openChat() {
  if (state.phase !== 'notice') return;
  phoneScreen.notice.hidden = true;
  phoneScreen.el.classList.add('chat-on');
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
  if (state.phase !== 'typing' || state.sentText !== null || !text.trim()) return;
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
  // 点云版签名是 update(dt, time)、真模型版是 update(dt, camera, css)；两者都不读多余实参
  phone.update(d, camera, state.css);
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
  // 持机微晃（只有低头阶段）
  const phoneish = ['entering', 'messages', 'typing', 'sent', 'tap'].includes(state.phase);
  const swayYaw = phoneish ? Math.sin(state.t * 0.43) * 0.10 : 0;
  const swayPitch = phoneish ? Math.sin(state.t * 0.61 + 1.2) * 0.14 : 0;
  setCamera();
  camera.eyeTransition(META.pos[1], CAM.eyeH, state.t);   // 0.6s 拾起→站起（?eyeh=0 自动跳过）
  const breathing = state.phase === 'title' ? Math.sin(state.t * 0.45) * 0.009 : 0;
  camera.pos = [entryPos[0] - ch.parYaw * 0.024 + breathing, camera.pos[1], entryPos[2]];
  camera.yaw += swayYaw;
  camera.pitch += swayPitch;
}

/**
 * 屏幕四角的两条数据来源（只有一个是真的）：
 *   · 真模型：GLB `screen_area` 的四角（z=+4.325mm，±36.365/±78.745 mm）→ 世界 → 投影；
 *   · 点云兜底：phone.model × 逻辑矩形。
 * 两种情况都只喂 `gfx/screen.js` 的单应，屏幕内容仍是 DOM（412×892 逻辑像素）。
 */
function syncScreen() {
  if (!phoneScreen) return;
  const [W, H] = state.css;
  if (phone3d && phone3d.loaded) phoneScreen.updateFromWorldCorners(camera, W, H, phone3d.screenCorners());
  else phoneScreen.update(camera, W, H, phone.model);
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
      syncScreen();
      if (phoneScreen.setBodyOpacity) phoneScreen.setBodyOpacity(Math.max(0, 1 - phone.dissolve * 5.5));
    }
  }
  if (bubbles) bubbles.update(W, H, state.t, ch.bubbleOp);   // 已不使用（消息在手机屏内）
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
  // 手机点云（仅兜底路径）：道具不吃鼠标扰动（贴在手里，被推会散成一片）。
  // 真模型不在这条管线里画（独立 canvas，见 renderFrame 末尾的 phone3d.render）。
  if (!phone3d && GFX.phoneOn && phone.visible !== false) phone.draw({ ...pass, pokes: null });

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

  // 机身：优先真模型（同一份 k100.glb + 独立 #phone canvas）。载入失败才回退点云。
  // 动态 import 是故意的：three 拉不进来时必须能兜底到点云，而不是让整个主模块加载失败。
  let screenDims = { w: SCREEN.w, h: SCREEN.h };
  if (GFX.phoneOn) {
    try {
      const mod = await import('./gfx/phone3d.js');
      phone3d = new mod.Phone3D($('phone'), { camera, dist: PHONE.dist, low: PHONE.low, tilt: 0.32 });
      await phone3d.load('./assets/k100.glb');
      // 屏幕常量冻结：物理 72.73 × 157.49 mm（GLB 的 GEO-screen-preview），逻辑 412×892
      screenDims = { w: mod.SCREEN_M.w, h: mod.SCREEN_M.h };
    } catch (e) {
      console.warn('[act3] 真模型不可用，回退点云机身：', e && (e.message || e));
      phone3d = null;
    }
  }
  phone = phone3d || new Phone(gl, camera, { dist: PHONE.dist, low: PHONE.low, tilt: PHONE.tilt, style: PHONE.style, dim: PHONE.dim, density: PHONE.density, rimSize: PHONE.rimSize, rimGain: PHONE.rimGain });
  // 真模型模式不要 CSS 机身实体层（.phone-body 会在真机身外面多贴一块灰板）
  phoneScreen = new PhoneScreen(elUi, phone3d
    ? { w: screenDims.w, h: screenDims.h, cssW: 412, body: false }
    : { w: screenDims.w, h: screenDims.h });
  phoneScreen.setGrade(PHOTO.grade);
  phoneScreen.notice = phoneScreen.el.querySelector('.notice');
  phoneScreen.notice.onclick = openChat;
  titleUi = new Title($('coda'));
  if(pendingPhoto)receivePhoto(pendingPhoto);
  else phoneScreen.setPhoto('./media/photo-placeholder.jpg');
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
  syncScreen();

  anchors = makeAnchors(phone);
  // 消息必须在手机屏幕里（聊天界面），不再用画面级世界气泡
  b1 = phoneScreen.chatAdd({ text: TEXT.friend1 });
  b2 = phoneScreen.chatAdd({ text: TEXT.friend2 });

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
    // 真模型：包围盒 8 角 + 屏幕四角（世界 → 投影）；点云：逐点投影（老路径）
    if (phone3d && phone3d.loaded) return phone3d.extent(camera, state.css[0], state.css[1]);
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
    if (phone3d && phone3d.loaded) return { hits: 0, sample: [], note: 'glb 机身无点云散点' };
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
    if (phone3d && phone3d.loaded) return phone3d.stats();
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























