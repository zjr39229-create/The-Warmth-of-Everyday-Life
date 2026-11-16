import * as THREE from 'three';
import { setLookOverride } from './phone/overrideLog.js';
import { CFG } from './config.js';
import { env } from './env.js';
import { Engine } from './render/engine.js';
import { Post } from './render/post.js';
import { Sky } from './render/sky.js';
import { Dust } from './render/particles.js';
import { World } from './world/stream.js';
import { createGuide } from './world/guide.js';
import { Player } from './player.js';
import { Input } from './input.js';
import { UI } from './ui.js';
import { PhoneLayer } from './phone/PhoneLayer.js';
import { ScreenOverlay } from './phone/ScreenOverlay.js';
import { mountPhoneUI } from './phone/ui/mount.js';
import { story } from './phone/story.js';
import { ClockLayer } from './props/clock.js';
import { Outro } from './phone/outro.js';
import { Orb } from './world/orb.js';
import { Narrative } from './phone/narrative.js';
import { messages } from './phone/messages.js';
import { Actors } from './actors/index.js';
import { Subtitles } from './ui/subtitles.js';

const params = new URLSearchParams(location.search);
const DEBUG = params.get('debug') === '1';

// ---------------------------------------------------------------------------
// boot
// ---------------------------------------------------------------------------
const canvas = document.getElementById('view');
const engine = new Engine(canvas);
const post = new Post(engine.renderer);
engine.post = post;
post.resize(engine.internalWidth, engine.internalHeight);

const sky = new Sky(engine.renderer);
sky.update(env.state, 0, true);
engine.scene.background = sky.rt.texture;
engine.scene.backgroundIntensity = 1;

const dust = new Dust(engine.renderer, engine.scene);
dust.setViewportHeight(engine.internalHeight);
window.addEventListener('resize', () => dust.setViewportHeight(engine.internalHeight));

const world = new World(engine.scene);
// 红色数码管钟（第一幕核心视觉锚点，全场唯一饱和色）
const ledClock = new ClockLayer({ scene: engine.scene, story });
const player = new Player(engine.camera, world);
const input = new Input(canvas);

// 出生：四层教室内部，第 3/4 排之间的过道、靠窗一侧，面朝讲台（西）。
// 尺寸依据（rooms.js + props.js）：
//   第 3 排椅子碰撞盒到 x = 12.17，第 4 排桌子从 x = 13.68 开始 → 过道 1.51m 宽
//   玩家半径 0.45，所以 x 的可站区间是 [12.62, 13.23]，取正中 12.92
//   z = 20.8：B 区桌阵中部，靠近窗户那面（+Z）
// 注意：这条过道沿 Z 延伸，所以朝西（讲台）走会被前排名椅子挡住，横向移动是通畅的。
const SPAWN = { cx: 0, cz: 0, f: 4, xOff: 0.92, zOff: 8.8, yaw: Math.PI / 2, pitch: -0.55 };
player.setPose(
  (SPAWN.cx + 0.5) * CFG.chunk + SPAWN.xOff,
  SPAWN.f * CFG.floorH,
  (SPAWN.cz + 0.5) * CFG.chunk + SPAWN.zOff,
  SPAWN.yaw,
  SPAWN.pitch
);

// 手机图层：独立 canvas + 独立渲染器，挂在相机下（手持）
const phone = params.get('phone') === '0' ? null : new PhoneLayer(engine.camera);
if (phone) phone.input = input; // 玩手机模式要能释放 / 重新获取指针锁
if (phone) phone.world = world;  // 交互状态机用 world.isOnStairs() 判定楼梯段
// 入场时手机是收起来的：等抬头动画结束再"替玩家按一下 Q"弹出来
if (phone) { phone.setRaise(0); phone.raise = 0; }
// 屏幕 DOM 贴合层（S4）：每帧把界面用单应矩阵贴到屏幕四角
const screenUI = phone && params.get('screen') !== '0' ? new ScreenOverlay(phone) : null;
// 把 QQ 界面挂进屏幕容器（?screen=test 时容器不存在，挂到测试图上会报错）
if (screenUI && screenUI.ui) mountPhoneUI(screenUI.ui);
// S7：电量归零后的黑场转场（结束时可跳到第二幕）
const outro = new Outro({ phone, post, screenUI });
// 光球（引路者，不是旧的"神秘光点"）：变量名沿用 beacon，避免别处引用失效
const beacon = new Orb(engine.scene);
const narrative = new Narrative({ story, phone, player, input, beacon, camera: engine.camera });
if (phone) phone.narrative = narrative; // PhoneInteraction 的 lookOverride 看门狗需要 s 过场状态
// 无限向下的收尾：楼梯保证（world.ensureStairAhead）+ 绊倒/直坠黑场（outro fast）
narrative.world = world;
narrative.outro = outro;
// 演出层：行人灰影 / 撞人镜头 / 字幕发射器 / 绊倒运镜（act1-actors）
const subs = new Subtitles({ zIndex: 3, camera: engine.camera });
const actors = new Actors({
  scene: engine.scene, camera: engine.camera, world, player,
  phone, post, env, narrative, outro, engine, subtitles: subs,
});
narrative.onTrip = (n) => actors.beginTrip(n);
window.__ACTORS = actors;
// 走廊灯亮度的唯一写入口（A2）：sensor 基础亮度 + 引导亮度在此合成并平滑写色。
// C 阶段会在这里长成"图寻路 + 逐灯点亮 + 雾封 + 空气墙"。
const guide = createGuide({ world, player, env });
// 光球接线：注入玩家/寻路/世界/剧情。
// 注意：**不要**在这里接 onStairEnter 触发摔倒——trip 的唯一入口是
// narrative.update 里的 `battery<=1 && world.isOnStairs(...)`（用户要求"只有一种触发方式"）。
// 2026-11-14 删除遗留接线 `beacon.onStairEnter = () => narrative.triggerTrip('stair')`：
// 它会绕过电量判据，和 narrative 的判据形成"双触发"隐患。
beacon.bind({ player, guide, world, narrative });
window.addEventListener('resize', () => { if (phone) phone.resize(); if (screenUI) screenUI.update(); });

// 用户 2026-11-13（#4 裁决 + U14）：删掉开场"抬头动画 / 镜头锁"。
// 开局就是可交互的第一人称：淡入完成后直接解禁输入，不写 lookOverride、不锁 pitch。
// 手机按 phoneIn 曲线随低头连续出现；初始 pitch 放在 -30°（观感上"手机就在手里"）。
const SPAWN_PITCH = -Math.PI / 6; // -30°
let playStarted = false;
function beginIntro() {
  // 不再有镜头动画；只把初始视角放在 -30°（一次性设置，之后完全由鼠标控制）
  player.pitch = SPAWN_PITCH;
  player.targetPitch = SPAWN_PITCH;
}

const ui = new UI({ onStart: beginIntro });

input.enabled = true;
input.onLockChange = (locked) => {
  ui.setLocked(locked);
  // 偶发丢锁（点手机时可能触发）：立刻给出"点击画面 继续"的提示
  try { document.body.classList.toggle('lock-lost', !locked && ui.started); } catch (e) { /* 忽略 */ }
};
// 任何点击都能重新拿到 pointer lock（不只 canvas；手机是独立 canvas/DOM 层）
document.addEventListener('click', () => {
  if (ui.started && !input.locked) input.lock();
});
input.onFirstInteract = () => {
  // 拿到 pointer lock 的最初几帧会有一次"光标归位"的跳变：吃掉它，并复位初始 pitch
  if (input.consumeMouse) input.consumeMouse();
  player.pitch = SPAWN_PITCH;
  player.targetPitch = SPAWN_PITCH;
};

document.getElementById('enterBtn').addEventListener('click', () => {
  ui.started = true;
  input.lock();
});
document.getElementById('start').addEventListener('click', () => {
  if (!ui.started) return;
  input.lock();
});
// after Esc (pointer unlocked) clicking the canvas resumes walking
canvas.addEventListener('click', () => {
  if (ui.started && !input.locked) input.lock();
});

// debug params
if (DEBUG) document.body.classList.add('debug');
const debugEl = document.getElementById('debug');

// ---------------------------------------------------------------------------
// main loop
// ---------------------------------------------------------------------------
let last = performance.now();
let time = 0;
let frames = 0;
let booted = false;
let startShown = false;
let bootStart = performance.now();
let lastChunkCount = -1;
const perf = { frames: [], fps: 0, avgMs: 0 };
const cpu = { world: 0, player: 0, lights: 0, post: 0, frame: 0 };
let lightTick = 0;

const _clock = null; // kept for reference; the loop uses performance.now()

function tick() {
  const now = performance.now();
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.1) dt = 0.1;
  time += dt;

  // world streaming
  const tA = performance.now();
  world.update(player.pos.x, player.pos.y, player.pos.z);
  guide.update(dt, {
    state: narrative.state,
    beat: narrative.currentBeat,
    targetPos: narrative.targetPos,
    fastWalk: narrative.fastWalk,
  });
  // 低电量紧迫度（0 满电 → 1 没电），引导可据此收窄灯流
  guide.setUrgency(story.storyTime);
  if (world.chunks.size !== lastChunkCount || world.stats.lastBuilt > 0) {
    engine.shadowDirty = true;
    lastChunkCount = world.chunks.size;
    world.stats.lastBuilt = 0;
  }
  const tB = performance.now();
  // 淡入完成 → 解禁输入（没有镜头动画、没有 lookOverride、没有 pitch 锁）
  if (!playStarted && (post.fade > 0.95 || performance.now() - bootStart > 6000)) {
    playStarted = true;
    if (player.lookOverride) setLookOverride(player, 'boot-intro-clear', null);
    input.keysEnabled = true;
  }
  // 手机必须在 player 之前更新：它要设置 player.pitchLimit
  if (phone) phone.update(dt, player);
  // 未确认消息只影响视野，不影响移动速度
  player.speedScale = 1;
  player.update(dt, input);
  const tC = performance.now();

  // 消息调度：过场期间暂停推送
  messages.update(dt, { paused: narrative.state === 1 });
  // 未确认消息 → 视野椭圆（平滑过渡，不要瞬间收缩/放开）
  const wantFocus = story.visionRadius;
  post.focus += (wantFocus - post.focus) * (1 - Math.exp(-2.2 * dt));
  // 电量 10% 以下：画面量化成 4 档，越接近 0 越强
  post.setStoryTime(story.storyTime);   // 位深下降跟时间曲线（用户指令：不跟电量读数）

  // 剧情链：电量报警开始第一段，之后靠光点推进
  story.floor = [15, 10, 4][narrative.beat] ?? 0;
  narrative.maybeStart(dt);
  narrative.update(dt);
  // 亮场景（黄昏白墙）→ 冷白光点 + 重暗边；暗场景 → 金色光点
  const bright = Math.min(1, Math.max(0, (env.elevation + 3) / 10));
  beacon.update(dt, engine.camera, bright);

  // S6：故事时钟。电量是唯一的时间压力，同时驱动昼夜。
  // ?sun=manual 时保留太阳滑杆调试（不接管 env）。
  story.update(dt, {
    using: phone ? phone._use > 0.5 : false,
    walking: Math.hypot(player.vel.x, player.vel.z) > 0.4,
  });
  if (params.get('sun') !== 'manual' && !story.dead) {
    const want = story.sunT;
    if (Math.abs(want - env.sunT) > 0.0006) env.setT(want);
  }
  // 钟面时间跟随 story 的手机时钟（18:30 → 20:30）
  ledClock.update(dt);

  // S7：电量归零 → 黑场转场。
  // 下一幕地址：?next=... 或宿主页面提前设置的 window.__ACT1_END_URL
  if (story.dead && !outro.started) {
    outro.start(params.get('next') || window.__ACT1_END_URL || null);
  }
  outro.update(dt);

  // S3：手机跟着场景光照走，并把景深对焦拉到手机上
  // 手持和玩手机用两档景深：手持稍弱（还看得清路），玩手机加深（背景彻底糊掉）
  if (phone) {
    phone.tintLight(env.state);
    const pr = phone.raise;   // 举起程度
    const pu = phone._use;    // 玩手机程度
    const ix = phone.ix;      // 交互状态机（规格 v1）：手机/背景清晰度由它给
    if (ix && !ix.legacy) {
      const cp = ix.clarityPhone; // 1 = 对焦手机，0 = 手机虚、背景清晰
      post.dof.focusDistance = (ix.dofFocus != null)
        ? ix.dofFocus
        : 5.0 + (phone.focusDistance - 5.0) * cp;
      post.dof.strength = 0.005 + 0.016 * cp;
      post.dof.maxCoc = 0.006 + 0.008 * cp;
    } else {
      post.dof.focusDistance = 5.0 + (phone.focusDistance - 5.0) * pr;
      post.dof.strength = 0.008 + 0.003 * pr + 0.009 * pu;
      post.dof.maxCoc = 0.007 + 0.002 * pr + 0.005 * pu;
    }
  }

  // 演出层（行人/撞人/字幕/绊倒）：必须在 player.update 之后、DOF 赋值之后、post.render 之前
  actors.update(dt);

  // environment / lights (light pools refresh a few times per second, not each frame)
  engine.syncEnvLighting(player.pos, env.state);
  if ((lightTick++ % 3) === 0) {
    engine.updateWindowLights(world, player.pos);
    engine.updateLampPool(world, player.pos);
  }
  engine.updateInteriorFill(engine.camera, player.pos, env.state);
  sky.update(env.state, time);
  dust.update(engine.camera, dt, env.state);
  if (engine.scene.background !== sky.rt.texture) engine.scene.background = sky.rt.texture;
  const tD = performance.now();

  // render
  post.render(engine.scene, engine.camera, dt, engine);
  if (phone) phone.render();
  if (screenUI) screenUI.update();
  const tE = performance.now();
  cpu.world += (tB - tA - cpu.world) * 0.05;
  cpu.player += (tC - tB - cpu.player) * 0.05;
  cpu.lights += (tD - tC - cpu.lights) * 0.05;
  cpu.post += (tE - tD - cpu.post) * 0.05;
  cpu.frame += (tE - tA - cpu.frame) * 0.05;
  frames++;

  // frame stats
  if (frames > 30) {
    perf.frames.push(dt * 1000);
    if (perf.frames.length > 120) perf.frames.shift();
    const avg = perf.frames.reduce((a, b) => a + b, 0) / perf.frames.length;
    perf.avgMs = avg;
    perf.fps = 1000 / avg;
  }

  // boot sequence
  if (!booted && frames > 2 && world.pending() < 90) {
    booted = true;
    ui.hideBoot();
    setTimeout(() => ui.showStartOverlay(), 250);
    startShown = true;
  }
  if (!booted && now - bootStart > 9000) {
    booted = true;
    ui.hideBoot();
    ui.showStartOverlay();
  }

  if (DEBUG && frames % 20 === 0) {
    const info = engine.renderer.info;
    debugEl.textContent =
      `fps ${perf.fps.toFixed(1)}  ms ${perf.avgMs.toFixed(2)}\n` +
      `res ${post.width}x${post.height}  css ${window.innerWidth}x${window.innerHeight}\n` +
      `calls ${info.render.calls}  tris ${(info.render.triangles / 1000).toFixed(0)}k\n` +
      `chunks ${world.numChunks()} pending ${world.pending()}\n` +
      `pos ${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(1)}, ${player.pos.z.toFixed(1)}  floor ${player.floor ?? '-'}\n` +
      `elev ${env.elevation.toFixed(1)}  lamp ${env.state.lampPower.toFixed(2)}\n` +
      (phone
        ? `phone ${phone.ready ? 'ok' : phone.error ? 'ERR' : 'loading'}  tris ${(phone.triangles / 1000).toFixed(1)}k  raise ${phone.raise.toFixed(2)}  use ${phone._use.toFixed(2)}${phone._using ? '(E)' : ''}  E:${phone._canUse ? 'ready' : '--'}  spd ${(player.speedScale ?? 1).toFixed(2)}`
        : 'phone off');
  }

  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------------------
// test / capture API
// ---------------------------------------------------------------------------
window.__TEST = {
  get ready() { return true; },
  get frames() { return frames; },
  get story() { return story; },
  get input() { return input; },
  get ui() { return ui; },
  get narrative() { return narrative; },
  get beacon() { return beacon; },
  get messages() { return messages; },
  get env() { return env; },
  get booted() { return booted; },
  get world() { return world; },
  get player() { return player; },
  get post() { return post; },
  get engine() { return engine; },
  get phone() { return phone; },
  setSun(t) { env.setT(t); sky.update(env.state, time, true); },
  setPose(x, y, z, yaw, pitch) {
    player.setPose(x, y, z, yaw ?? player.yaw, pitch ?? player.pitch);
    // 传输入口必须同时安放光球游标，否则 walkPath 仍从旧位置派生（room-exit 门禁曾因此 5/5 红）
    if (beacon && typeof beacon.reseatTo === 'function') beacon.reseatTo(player);
  },
  teleport(cx, cz, f, yaw = -Math.PI / 2, pitch = 0.01, dx = 0, dz = 0) {
    const x = (cx + 0.5) * CFG.chunk + dx;
    const z = (cz + 0.5) * CFG.chunk + dz;
    const y = f * CFG.floorH;
    player.setPose(x, y, z, yaw, pitch);
    if (beacon && typeof beacon.reseatTo === 'function') beacon.reseatTo(player);
  },
  lookAt(x, y, z) {
    const dx = x - player.pos.x, dy = y - (player.feet + player.eyeHeight), dz = z - player.pos.z;
    const yaw = Math.atan2(-dx, -dz);
    const pitch = Math.atan2(dy, Math.hypot(dx, dz));
    player.setPose(player.pos.x, player.feet, player.pos.z, yaw, pitch);
  },
  /** teleport into the nearest loaded chunk of a given world type */
  gotoType(type, inset = 0.5) {
    let best = null;
    for (const rec of world.chunks.values()) {
      if (rec.type !== type) continue;
      const dx = rec.wx - player.pos.x, dz = rec.wz - player.pos.z;
      const d = dx * dx + dz * dz;
      if (!best || d < best.d) best = { rec, d };
    }
    if (!best) return null;
    const r = best.rec;
    player.setPose(r.wx + inset, r.f * CFG.floorH, r.wz, -Math.PI / 2, 0.01);
    return { cx: r.cx, cz: r.cz, f: r.f, type: r.type };
  },
  typesAround() {
    const m = {};
    for (const rec of world.chunks.values()) m[rec.type] = (m[rec.type] || 0) + 1;
    return m;
  },
  chunkInfo(cx, cz, f) {
    const rec = world.chunks.get(cx + ',' + cz + ',' + f);
    return rec ? { type: rec.type, cx, cz, f, genMs: rec.genMs, windows: rec.windows.length, fixtures: rec.fixtures.length } : null;
  },
  freezeHandheld(b) { player.frozenHandheld = b; },
  setViewMode(m) { post.finalMat.uniforms.uViewMode.value = m; },
  setFogEnabled(b) { post.fogEnabled = !!b; },
  // raycast into the merged world meshes (for debugging geometry, in page)
  pick(px, py) {
    const ndc = new THREE.Vector2((px / window.innerWidth) * 2 - 1, -(py / window.innerHeight) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, engine.camera);
    const meshes = [];
    for (const rec of world.chunks.values()) {
      if (rec.meshes) for (const m of rec.meshes) meshes.push(m);
    }
    const hits = ray.intersectObjects(meshes, false);
    if (!hits.length) return null;
    const h = hits[0];
    return {
      x: +h.point.x.toFixed(2), y: +h.point.y.toFixed(2), z: +h.point.z.toFixed(2),
      d: +h.distance.toFixed(2),
      mat: (h.object.material && h.object.material.name) || null,
      n: h.face ? [+h.face.normal.x.toFixed(2), +h.face.normal.y.toFixed(2), +h.face.normal.z.toFixed(2)] : null,
    };
  },
  setLook(o = {}) {
    if (o.exposure !== undefined) post.exposureScale = o.exposure;
    if (o.fogSigma !== undefined) post.fog.sigmaScale = o.fogSigma;
    if (o.fogSun !== undefined) post.fog.sunScale = o.fogSun;
    if (o.fogAmb !== undefined) post.fog.ambScale = o.fogAmb;
    if (o.lamp !== undefined) engine.lampScale = o.lamp;
    if (o.rect !== undefined) engine.rectScale = o.rect;
    if (o.gi !== undefined) post.giEnabled = !!o.gi;
    if (o.giAmount !== undefined) post.giAmount = o.giAmount;
    if (o.aoAmount !== undefined) post.aoAmount = o.aoAmount;
    if (o.grain !== undefined) post.grain = o.grain;
    if (o.vignette !== undefined) post.vignette = o.vignette;
    if (o.sat !== undefined) post.satScale = o.sat;
    if (o.hemi !== undefined) engine.hemiScale = o.hemi;
    if (o.bloom !== undefined) post.bloomEnabled = !!o.bloom;
    if (o.bloomStrength !== undefined) post.bloomStrength = o.bloomStrength;
    if (o.bloomThreshold !== undefined) post.bloom.setThreshold(o.bloomThreshold);
    if (o.auto !== undefined) post.finalMat.uniforms.uAutoStrength.value = o.auto;
    if (o.autoMin !== undefined) post.exposure.minExposure = o.autoMin;
    if (o.autoMax !== undefined) post.exposure.maxExposure = o.autoMax;
    if (o.sun !== undefined) engine.sunScale = o.sun;
  },
  hideUI() {
    for (const id of ['start', 'sun', 'boot']) {
      const el = document.getElementById(id);
      if (el) { el.style.display = 'none'; }
    }
  },
  showUI() {
    for (const id of ['start', 'sun', 'boot']) {
      const el = document.getElementById(id);
      if (el) { el.style.display = ''; }
    }
  },
  skipFade() { post.fade = 1; },
  resetPerf() { perf.frames.length = 0; },
  getPerf() {
    return {
      fps: perf.fps, avgMs: perf.avgMs,
      internal: [post.width, post.height], css: [window.innerWidth, window.innerHeight],
      calls: post.stats ? post.stats.calls : 0,
      triangles: post.stats ? post.stats.triangles : 0,
      chunks: world.numChunks(), pending: world.pending(),
      types: countTypes(world),
      player: { x: player.pos.x, y: player.feet, z: player.pos.z, yaw: player.yaw, pitch: player.pitch },
      elev: env.elevation,
      gpu: post.profiler ? post.profiler.stats : {},
      cpu: { world: +cpu.world.toFixed(2), player: +cpu.player.toFixed(2), lights: +cpu.lights.toFixed(2), post: +cpu.post.toFixed(2), frame: +cpu.frame.toFixed(2) },
    };
  },
  async waitFrames(n) {
    const start = frames;
    await new Promise((resolve) => {
      const check = () => (frames - start >= n ? resolve() : requestAnimationFrame(check));
      check();
    });
  },
  async waitChunks(maxFrames = 400) {
    let n = 0;
    while ((world.pending() > 0 || world.numChunks() < 100) && n < maxFrames) {
      await new Promise((r) => requestAnimationFrame(r));
      n++;
    }
    return { frames: n, chunks: world.numChunks(), pending: world.pending() };
  },
};

function countTypes(w) {
  const m = {};
  for (const rec of w.chunks.values()) m[rec.type] = (m[rec.type] || 0) + 1;
  return m;
}

// start!
ui.showStartOverlay();
requestAnimationFrame(tick);
window.__READY = true;
